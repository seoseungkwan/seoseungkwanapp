import { describe, expect, it, vi } from 'vitest'
import { sampleDay } from '@/lib/erp/erp.test.data'
import type { FillJob } from '@/lib/erp/fillJob'
import { PhoneLinkError } from '@/lib/phoneLink/errors'
import type { PhoneOn } from '@/lib/phoneLink/keys'
import type { LinkRow, PhoneServer, PolledMsg } from '@/lib/phoneLink/server'
import { readPcSay } from '@/lib/phoneMemo/messages'
import type { ErpEnd, ErpPull, ErpRun, PcSay, PhoneSealed } from '@/types/phoneMemo'
import { PhoneWorkerError, type PhoneClient } from '@/workers/phoneClient'
import { createErpSession, type ErpPorts, type ErpView } from './erpSession'
import { HOSPITAL, sayOf } from './phone.test.data'

// specs/phone-erp-uis 설계 4 · 6절. 받기와 채우기 이름표를 일부러 다르게 둔다.
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const INSTITUTION = 'a'.repeat(20)
const MIN = 60_000
const NOW = Date.parse('2026-12-24T18:20:00+09:00')
const DAY = '2026-12-24'
const SPAN = { from: DAY, to: DAY }
const PULL_ID = 'c'.repeat(32)
const key = {} as CryptoKey
const sign = {} as CryptoKey
const record = { role: 'phone', stage: 'on', link: LINK, key, sign } as PhoneOn
// 같은 폰에 남아 있는 다른 병원의 짝: 이 계정으로는 서버 줄이 보이지 않는다(REQ-20008)
const OTHER = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const other = { ...record, link: OTHER, key: {}, sign: {} } as PhoneOn

const pull: ErpPull = { id: PULL_ID, ...SPAN, i: 1, of: 1, day: DAY, step: 'income' }
const ready = { id: PULL_ID, ...SPAN }
const run: ErpRun = { id: 'job-1', ...SPAN, days: 1, i: 1, of: 1, day: DAY, step: 'fill' }
const report = { s: 'done', days: 1, cells: 1, skipped: 0, failed: 0, missed: 0, why: 'none' } as const
const end: ErpEnd = { id: run.id, at: NOW, ...SPAN, days: 1, blank: 0, report }
const state = (over: Partial<Extract<PcSay, { k: 'erpState' }>> = {}): PcSay => ({
  k: 'erpState', institution: INSTITUTION, hospital: HOSPITAL, code: null, run: null, end: null, uis: { pull: null, ready: null }, ...over,
})
const job: FillJob = {
  v: 1, id: run.id, hospital: HOSPITAL, source: 'uisarang', madeAt: NOW - 10 * MIN,
  cells: [{ j: 1, box: '환자현황', row: '합계' }],
  days: [{ date: DAY, zero: false, values: ['96'] }],
}
const nums: Extract<PcSay, { k: 'erpNums' }> = {
  k: 'erpNums', ...SPAN, job: JSON.stringify(job, null, 2), whys: [[null]], warns: [], notes: [], uis: { id: PULL_ID, at: job.madeAt },
}

// erpSession.test.ts와 같은 가짜 시계 · 통로. PC 답의 모양은 실제 Worker가 쓰는 검사로 확인한다.
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

async function setup(emr: 'uisarang' | 'bit' = 'uisarang') {
  let time = NOW
  let ring: (() => void) | undefined
  const row = { state: 'on', pcSeen: new Date(NOW).toISOString(), pairedAt: new Date(NOW).toISOString() } as LinkRow
  const says = new Map<string, PcSay>()
  const msgs: PolledMsg[] = []
  let serial = 0
  const keys = { phones: vi.fn(async () => [other, record]), drop: vi.fn(async () => undefined) }
  const server = {
    readLink: vi.fn(async (link: string) => (link === LINK ? { ...row } : null)),
    send: vi.fn<PhoneServer['send']>(async () => ++serial),
    poll: vi.fn(async (_link: string, _side: string, after: number) => ({ state: row.state, otherSeen: row.pcSeen, msgs: msgs.filter(({ id }) => id > after) })),
  }
  const client = {
    open: vi.fn(async (_key: CryptoKey, _link: string, msg: PhoneSealed) => structuredClone(says.get(msg.body)!)),
    seal: vi.fn<PhoneClient['seal']>().mockResolvedValue({ iv: 'iv', body: 'sealed' }),
    approveErp: vi.fn(async () => ({ iv: 'iv', body: 'approved' })),
    close: vi.fn(),
  }
  const ticks = {
    start: vi.fn((_ms: number, cb: () => void) => { ring = cb }),
    stop: vi.fn(() => { ring = undefined }),
  }
  const views: ErpView[] = []
  const ports = { keys, server, client, ticks, now: () => time } as unknown as ErpPorts
  const options = { ...ports, emr }
  const session = createErpSession(options, (view) => views.push(view))
  await session.start()
  await settle()
  return {
    session, server, client, keys,
    get view() { return views.at(-1)! },
    async tick(ms = 0) {
      time += ms
      row.pcSeen = new Date(time).toISOString()
      ring?.()
      await settle()
    },
    async reply(say: PcSay) {
      expect(readPcSay(say)).toStrictEqual(say)
      const body = `pc-${++serial}`
      says.set(body, say)
      msgs.push({ id: serial, iv: 'iv', body })
      await this.tick()
    },
    asks: () => client.seal.mock.calls.map(([, , ask]) => ask),
  }
}

async function load() {
  const p = await setup()
  await p.reply(state())
  p.session.load(SPAN)
  await settle()
  return p
}

async function shown() {
  const p = await load()
  await p.reply(nums)
  expect(p.view.page).toMatchObject({ kind: 'nums', span: SPAN, nums: { job: nums.job } })
  return p
}

describe('의사랑에서 숫자 받기', () => {
  it.each([['wait', 'wait'], ['rx', 'pull']] as const)('AC-20004.5: 다시 열면 상태의 %s 걸음부터 이어 보고 새로 받지 않는다', async (step, kind) => {
    const p = await setup()
    const current = { ...pull, step }
    await p.reply(state({ uis: { pull: current, ready: null } }))
    expect(p.view.page).toMatchObject({ kind, pull: current })
    expect(p.asks()).toStrictEqual([{ k: 'erp' }])
  })

  it('AC-20004.5: 받아 둔 숫자는 그 기간에 kept만 붙여 부르고, 온 쪽지를 숫자로 보인다', async () => {
    const p = await setup()
    await p.reply(state({ uis: { pull: null, ready } }))
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erpNums', ...SPAN, kept: true }])
    await p.reply(nums)
    expect(p.view).toMatchObject({ page: { kind: 'nums', span: SPAN, nums: { job: nums.job, days: [{ date: DAY, filled: 1 }] } }, waiting: null, error: null })
    expect(p.client.approveErp).not.toHaveBeenCalled()
  })

  it('AC-20004.2: erpPull마다 기다림과 네 걸음을 따라가고 마지막 숫자를 보인다', async () => {
    const p = await load()
    for (const step of ['wait', 'income', 'rx', 'wait', 'income', 'rx', 'visits', 'rsv'] as const) {
      const current = { ...pull, step }
      await p.reply({ k: 'erpPull', pull: current })
      expect(p.view.page).toMatchObject({ kind: step === 'wait' ? 'wait' : 'pull', pull: current })
    }
    await p.reply(nums)
    expect(p.view).toMatchObject({ page: { kind: 'nums', nums: { job: nums.job } }, waiting: null, error: null })
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erpNums', ...SPAN }])
  })

  it.each(['wait', 'income'] as const)('AC-20004.5: %s 중 2분마다 상태만 묻고, 다 받았으면 보관한 숫자로 이어 간다', async (step) => {
    const p = await setup()
    const receiving = state({ uis: { pull: { ...pull, step }, ready: null } })
    await p.reply(receiving)
    for (let count = 1; count <= 3; count++) {
      await p.tick(2 * MIN - 1)
      expect(p.asks()).toHaveLength(count)
      await p.tick(1)
      expect(p.asks()).toHaveLength(count + 1)
      expect(p.asks().at(-1)).toStrictEqual({ k: 'erp' })
      if (count < 3) await p.reply(receiving)
    }
    await p.reply(state({ uis: { pull: null, ready } }))
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpNums', ...SPAN, kept: true })
    await p.reply(nums)
    await p.tick(2 * MIN)
    expect(p.asks()).toHaveLength(5)
    expect(p.view.page.kind).toBe('nums')
  })

  it.each(['wait', 'rx'] as const)('AC-20004.4: %s에서 그만 받으면 보이던 받기만 멈추고 날짜 고르기로 돌아간다', async (step) => {
    const p = await load()
    await p.reply({ k: 'erpPull', pull: { ...pull, step } })
    p.session.stop()
    await settle()
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erpNums', ...SPAN }, { k: 'erpStop', id: PULL_ID }])
    await p.reply(state())
    expect(p.view).toMatchObject({ page: { kind: 'home' }, waiting: null, error: null })
    expect(p.client.approveErp).not.toHaveBeenCalled()
  })
})

describe('폰 한 대로 여러 병원', () => {
  it('AC-20008.2: 로그인한 병원의 짝으로만 묻고 보내며, 다른 병원의 짝은 지우지 않는다', async () => {
    const p = await shown()
    p.session.fill()
    await settle()
    expect(p.server.send.mock.calls.map(([link]) => link)).toEqual([LINK, LINK, LINK])
    expect(p.server.poll.mock.calls.every(([link]) => link === LINK)).toBe(true)
    expect(p.client.seal.mock.calls.every(([used, link]) => used === key && link === LINK)).toBe(true)
    expect(p.keys.drop).not.toHaveBeenCalled()
  })
})

describe('보던 숫자와 승인', () => {
  it('AC-20004.5: 다른 날 고르기는 보던 받기 이름표로 한 번만 치운다', async () => {
    const p = await shown()
    p.session.home(SPAN)
    await settle()
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erpNums', ...SPAN }, { k: 'erpDrop', id: PULL_ID }])
    expect(p.view).toMatchObject({ page: { kind: 'home' }, waiting: null })
    expect(p.client.approveErp).not.toHaveBeenCalled()
  })

  it('AC-20005.2 · AC-20004.5: 본 쪽지 글과 병원 표시로 승인하고 채우기가 끝나야 받은 숫자를 치운다', async () => {
    const p = await shown()
    p.session.fill()
    await settle()
    expect(p.client.approveErp).toHaveBeenCalledExactlyOnceWith({ key, sign, link: LINK, institution: INSTITUTION, job: nums.job })
    expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', { iv: 'iv', body: 'approved' })
    await p.reply({ k: 'erpRun', run })
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erpNums', ...SPAN }])
    await p.reply({ k: 'erpEnd', end })
    expect(p.view.page).toMatchObject({ kind: 'end', end })
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpDrop', id: PULL_ID })
    p.session.home()
    await settle()
    expect(p.asks()).toHaveLength(3)
  })

  it('AC-20006.4: 채우기 멈추기는 받기 대신 화면에 보이던 채우기 이름표를 보낸다', async () => {
    const p = await shown()
    p.session.fill()
    await settle()
    await p.reply({ k: 'erpRun', run })
    p.session.stop()
    await settle()
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpStop', id: run.id })
    expect(p.view).toMatchObject({ page: { kind: 'run', run }, waiting: 'erpStop' })
    await p.reply({ k: 'erpEnd', end: { ...end, report: { ...report, s: 'stopped' } } })
    expect(p.view).toMatchObject({ page: { kind: 'end' }, waiting: null })
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpDrop', id: PULL_ID })
  })

  it('AC-20006.3: ERP 로그인 필요는 숫자를 치우지 않고 다시 하기로 같은 쪽지를 보여 준다', async () => {
    const p = await shown()
    p.session.fill()
    await settle()
    await p.reply({ k: 'erpEnd', end: { ...end, report: { ...report, s: 'login', days: 0, cells: 0 } } })
    expect(p.view.page.kind).toBe('login')
    p.session.retry()
    await settle()
    // 메모리에서 바로 돌아가거나, 도우미에 남은 쪽지만 다시 청할 수 있다.
    if (p.asks().length > 2) {
      expect(p.asks().slice(2)).toStrictEqual([{ k: 'erpNums', ...SPAN, kept: true }])
      await p.reply(nums)
    }
    expect(p.view).toMatchObject({ page: { kind: 'nums', nums: { job: nums.job } }, waiting: null })
    expect(p.client.approveErp).toHaveBeenCalledTimes(1)
  })
})

describe('다시 연 폰: 못 본 결과와 받아 둔 숫자', () => {
  // 의사랑 도우미의 채우기 이름표는 그 숫자의 받기 이름표와 같다
  const over: ErpEnd = { ...end, id: PULL_ID }
  const untouched = (s: 'blocked' | 'stopped' | 'login', why: 'readOnly' | 'none' = 'none'): ErpEnd => ({ ...over, report: { ...report, s, days: 0, cells: 0, why } })
  async function reopened(end: ErpEnd) {
    const p = await setup()
    await p.reply(state({ end, uis: { pull: null, ready } }))
    return p
  }

  it.each([
    ['막힘', untouched('blocked', 'readOnly')],
    ['멈춤', untouched('stopped')],
    ['결과 모름', { ...over, report: null }],
  ])('AC-20006.2: 칸을 바꾸지 못하고 끝난 채우기(%s)는 받아 둔 숫자보다 결과를 먼저 보이고, 그 숫자는 치운다', async (_, end) => {
    const p = await reopened(end)
    expect(p.view.page).toStrictEqual({ kind: 'end', end })
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erpDrop', id: PULL_ID }])
  })

  it('AC-20004.5: 앞에서 닫은 결과면 그 뒤에 물어도 다시 띄우지 않는다', async () => {
    const p = await reopened(untouched('blocked', 'readOnly'))
    p.session.home()
    await settle()
    p.session.recheck()
    await settle()
    await p.reply(state({ end: untouched('blocked', 'readOnly') }))
    expect(p.view.page.kind).toBe('home')
  })

  it('AC-20006.3: 채우는 중에 다시 연 폰도 ERP 로그인이 필요하면 다시 하기로 도우미가 쥔 숫자를 청한다', async () => {
    const p = await setup()
    await p.reply(state({ run: { ...run, id: PULL_ID } }))
    await p.reply({ k: 'erpEnd', end: untouched('login') })
    expect(p.view.page).toMatchObject({ kind: 'login', target: 'erp' })
    p.session.retry()
    await settle()
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpNums', ...SPAN, kept: true })
  })

  it('AC-20004.5: 채우는 중에 보이는 다른 숫자는 날짜가 같아도 채우는 숫자로 여기지 않는다', async () => {
    const p = await setup()
    await p.reply(state({ run, uis: { pull: null, ready } }))
    await p.reply({ k: 'erpEnd', end })
    expect(p.view.page).toStrictEqual({ kind: 'end', end })
    expect(p.asks()).toStrictEqual([{ k: 'erp' }])
  })

  it('AC-20004.5: ERP 로그인 안내를 닫으면 그 숫자도 치운다', async () => {
    const p = await reopened(untouched('login'))
    expect(p.view.page.kind).toBe('login')
    p.session.home()
    await settle()
    expect(p.view.page).toStrictEqual({ kind: 'home', span: null })
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpDrop', id: PULL_ID })
  })
})

describe('의사랑 로그인과 오류 번호', () => {
  it.each(['E-AUTO-UIS-LEFT', 'E-AUTO-UIS-SAVE'])('AC-20004.4: 그만둔 뒤 늦게 온 %s(엑셀이 남았을 수 있음)은 날짜 고르기 위에 보이고, 다른 늦은 실패는 버린다', async (code) => {
    const p = await load()
    await p.reply({ k: 'erpPull', pull })
    p.session.stop()
    await settle()
    await p.reply(state())
    await p.reply({ k: 'error', about: 'erpNums', code: 'E-AUTO-UIS-READ' })
    expect(p.view.error).toBeNull()
    await p.reply({ k: 'error', about: 'erpNums', code })
    expect(p.view).toMatchObject({ page: { kind: 'home', span: SPAN }, waiting: null, error: code })
  })

  it('AC-20004.7: 받는 중 의사랑 통계 로그인이 풀리면 다시 하기로 같은 날을 새로 받는다', async () => {
    const p = await load()
    await p.reply({ k: 'erpPull', pull })
    await p.reply({ k: 'error', about: 'erpNums', code: 'E-AUTO-UIS-LOGIN' })
    expect(p.view).toMatchObject({ page: { kind: 'login' }, waiting: null, error: null })
    p.session.retry()
    await settle()
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erpNums', ...SPAN }, { k: 'erpNums', ...SPAN }])
  })

  it.each(['E-PHONE-UIS-LOCKED', 'E-PHONE-UIS-IDLE', 'E-PHONE-UIS-BUSY', 'E-AUTO-UIS-READ'])('AC-20004.7: 도우미 오류 번호 %s 그대로 보인다', async (code) => {
    const p = await load()
    if (code === 'E-PHONE-UIS-IDLE') await p.reply({ k: 'erpPull', pull: { ...pull, step: 'wait' } })
    if (code === 'E-AUTO-UIS-READ') await p.reply({ k: 'erpPull', pull })
    await p.reply({ k: 'error', about: 'erpNums', code })
    expect(p.view).toMatchObject({ page: { kind: 'home', span: SPAN }, waiting: null, error: code })
  })

  it('AC-20004.7: 연결을 기다리는 PC가 없으면 E-PHONE-UIS-NO-PC다', async () => {
    const p = await setup()
    await p.reply(state())
    p.server.send.mockRejectedValueOnce(new PhoneLinkError('E-PHONE-NO-PC'))
    p.session.recheck()
    await settle()
    expect(p.view.error).toBe('E-PHONE-UIS-NO-PC')
  })

  it('AC-20004.7: 연락은 되지만 상태 답이 2분 넘게 없으면 E-PHONE-UIS-OLD다', async () => {
    const p = await setup()
    await p.tick(2 * MIN + 1)
    expect(p.view.error).toBe('E-PHONE-UIS-OLD')
  })

  it('AC-20004.7: Worker가 글을 풀지 못하면 E-PHONE-UIS-BAD다', async () => {
    const p = await setup()
    p.client.open.mockRejectedValueOnce(new PhoneWorkerError('E-PHONE-BAD'))
    await p.reply(state())
    expect(p.view.error).toBe('E-PHONE-UIS-BAD')
  })

  it.each([
    ['E-PHONE-ERP-LOST', 'E-PHONE-UIS-LOST'],
    ['E-PHONE-ERP-OPEN', 'E-PHONE-UIS-OPEN'],
  ])('AC-20006.2: 채우기 오류 번호를 바꿔 보인다 (%s → %s)', async (code, expected) => {
    const p = await shown()
    p.session.fill()
    await settle()
    await p.reply({ k: 'error', about: 'erpFill', code })
    expect(p.view.error).toBe(expected)
  })
})

it('AC-20007.2: 비트는 상태 · 숫자 · 승인 · 멈추기 글이 그대로이고 다른 날 고르기와 끝에 치우는 글이 없다', async () => {
  const p = await setup('bit')
  await p.reply({ k: 'erpState', institution: '73518246', hospital: HOSPITAL, code: null, run: null, end: null })
  const bit = sayOf([sampleDay(DAY)])
  expect(bit).not.toHaveProperty('uis')
  for (let i = 0; i < 2; i++) {
    p.session.load(SPAN)
    await settle()
    await p.reply(bit)
    expect(p.view.page).toMatchObject({ kind: 'nums', nums: { job: bit.job } })
    if (i === 0) p.session.home(SPAN)
  }
  p.session.fill()
  await settle()
  expect(p.client.approveErp).toHaveBeenCalledExactlyOnceWith({ key, sign, link: LINK, institution: '73518246', job: bit.job })
  expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', { iv: 'iv', body: 'approved' })
  await p.reply({ k: 'erpRun', run })
  p.session.stop()
  await settle()
  await p.reply({ k: 'erpEnd', end })
  expect(p.view.page).toStrictEqual({ kind: 'end', end })
  expect(p.asks().map((ask) => JSON.stringify(ask))).toEqual([
    '{"k":"erp"}',
    '{"k":"erpNums","from":"2026-12-24","to":"2026-12-24"}',
    '{"k":"erpNums","from":"2026-12-24","to":"2026-12-24"}',
    '{"k":"erpStop","id":"job-1"}',
  ])
  expect(p.server.send).toHaveBeenCalledTimes(5)
})
