import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sampleDay } from '@/lib/erp/erp.test.data'
import { PhoneLinkError } from '@/lib/phoneLink/errors'
import type { PhoneOn } from '@/lib/phoneLink/keys'
import type { LinkRow, PolledMsg } from '@/lib/phoneLink/server'
import type { ErpEnd, ErpRun, PcSay, PhoneSealed } from '@/types/phoneMemo'
import { createErpSession, type ErpPorts, type ErpView } from './erpSession'
import { HOSPITAL, sayOf } from './phone.test.data'

// 폰 ERP 화면의 흐름(specs/phone-erp design.md 7절): 짝 · 서버 · Worker · 시계는 가짜. 숫자는 지어낸 값이다

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const NOW = Date.parse('2026-12-23T20:10:00+09:00')
const DAY = '2026-12-23'
const SPAN = { from: DAY, to: DAY }
const MIN = 60_000
const key = {} as CryptoKey
const sign = {} as CryptoKey
const record = { role: 'phone', stage: 'on', link: LINK, key, sign } as PhoneOn

const run: ErpRun = { id: 'job-1', from: DAY, to: DAY, days: 1, i: 1, of: 1, day: DAY, step: 'fill' }
const report = { s: 'done', days: 1, cells: 111, skipped: 0, failed: 0, missed: 0, why: 'none' } as const
const end: ErpEnd = { id: 'job-1', at: NOW, from: DAY, to: DAY, days: 1, blank: 20, report }
const state = (over: Partial<Extract<PcSay, { k: 'erpState' }>> = {}): PcSay => ({ k: 'erpState', institution: '73518246', hospital: HOSPITAL, code: null, run: null, end: null, ...over })

/** 밀린 약속을 다 흘려보낸다 */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

async function setup({ paired = true, old = [] as PcSay[] } = {}) {
  let time = NOW
  let ring: (() => void) | undefined
  let every = 0
  const row = { state: paired ? 'on' : 'off', pcSeen: new Date(NOW).toISOString(), pairedAt: new Date(NOW).toISOString() } as LinkRow
  const says = new Map<string, PcSay>()
  const msgs: PolledMsg[] = []
  let serial = 0
  const put = (say: PcSay) => {
    const body = `pc-${++serial}`
    says.set(body, say)
    msgs.push({ id: serial, iv: 'iv', body })
  }
  old.forEach(put)
  const keys = { phones: vi.fn(async () => (paired ? [record] : [])), drop: vi.fn(async () => undefined) }
  const server = {
    readLink: vi.fn(async () => ({ ...row })),
    send: vi.fn(async () => ++serial),
    poll: vi.fn(async (_link: string, _side: string, after: number) => ({ state: row.state, otherSeen: row.pcSeen, msgs: msgs.filter(({ id }) => id > after) })),
  }
  const client = {
    open: vi.fn(async (_key: CryptoKey, _link: string, msg: PhoneSealed) => structuredClone(says.get(msg.body)!)),
    seal: vi.fn(async () => ({ iv: 'iv', body: 'sealed' })),
    approveErp: vi.fn(async () => ({ iv: 'iv', body: 'approved' })),
    close: vi.fn(),
  }
  const ticks = {
    start: vi.fn((ms: number, cb: () => void) => { every = ms; ring = cb }),
    stop: vi.fn(() => { ring = undefined }),
  }
  const views: ErpView[] = []
  const session = createErpSession({ keys, server, client, ticks, now: () => time } as unknown as ErpPorts, (view) => views.push(view))
  await session.start()
  await settle()
  return {
    session, keys, server, client, ticks, row,
    get view() { return views.at(-1)! },
    get every() { return every },
    /** 시계가 한 번 울린다. seen = 그때 PC가 살아 있나 */
    async tick(ms = 0, seen = true) {
      time += ms
      if (seen) row.pcSeen = new Date(time).toISOString()
      ring?.()
      await settle()
    },
    async reply(say: PcSay, ms = 0) {
      put(say)
      await this.tick(ms)
    },
    /** 폰이 보낸 물음(잠그기 전 글) */
    asks: () => (client.seal.mock.calls as unknown as [CryptoKey, string, unknown][]).map(([, , ask]) => ask),
  }
}
type Setup = Awaited<ReturnType<typeof setup>>

async function shown(say = sayOf([sampleDay(DAY)])): Promise<Setup> {
  const p = await setup()
  await p.reply(state())
  p.session.load(SPAN)
  await settle()
  await p.reply(say)
  return p
}

let p: Setup
describe('여는 길', () => {
  it('AC-19401.2: 짝이 없으면 짝짓기 화면으로 가고 아무것도 보내지 않는다', async () => {
    p = await setup({ paired: false })
    expect(p.view.page).toEqual({ kind: 'pair' })
    expect(p.server.send).not.toHaveBeenCalled()
  })

  it('AC-19401.3: 짝이 있으면 날짜 고르기에서 상태를 묻고, 답이 오면 병원 이름을 안다', async () => {
    p = await setup()
    expect(p.view).toMatchObject({ page: { kind: 'home', span: null }, waiting: 'erp', info: null })
    expect(p.asks()).toEqual([{ k: 'erp' }])
    await p.reply(state())
    expect(p.view).toMatchObject({ page: { kind: 'home' }, waiting: null, info: { institution: '73518246', hospital: HOSPITAL, code: null }, error: null })
  })

  it.each(['E-PHONE-ERP-SETUP', 'E-PHONE-ERP-HELPER'])('AC-19402.5 · AC-19406.1: PC가 %s를 알리면 숫자를 부르지 못하고, 1분마다 다시 물어 풀리면 이어 간다', async (code) => {
    p = await setup()
    await p.reply(state({ code }))
    expect(p.view.info!.code).toBe(code)
    p.session.load(SPAN)
    await settle()
    expect(p.asks()).toEqual([{ k: 'erp' }])
    await p.tick(30_000)
    expect(p.asks()).toHaveLength(1)
    await p.tick(31_000)
    expect(p.asks()).toHaveLength(2)
    expect(p.view.waiting).toBeNull()
    await p.reply(state())
    expect(p.view.info!.code).toBeNull()
  })

  it('AC-19401.5: PC 연락이 2분을 넘으면 답 없음, 다시 연락하면 저절로 날짜 고르기로 돌아가 상태를 다시 묻는다', async () => {
    p = await setup()
    await p.reply(state())
    await p.tick(3 * MIN, false)
    expect(p.view.page).toEqual({ kind: 'away' })
    await p.tick(MIN)
    expect(p.view).toMatchObject({ page: { kind: 'home' }, waiting: 'erp' })
    expect(p.asks()).toHaveLength(2)
  })

  it('AC-19401.6: PC는 연락되는데 2분 안에 답이 없으면 E-PHONE-ERP-OLD, 그 뒤 PC를 새로 고쳐 답이 오면 저절로 풀린다', async () => {
    p = await setup()
    await p.tick(MIN)
    expect(p.view.error).toBeNull()
    await p.tick(MIN + 1000)
    expect(p.view).toMatchObject({ page: { kind: 'home' }, waiting: null, error: 'E-PHONE-ERP-OLD' })
    await p.tick(MIN)
    expect(p.asks()).toHaveLength(2)
    // 다시 묻는 동안에도 안내는 그대로 둔다
    expect(p.view.error).toBe('E-PHONE-ERP-OLD')
    await p.reply(state())
    expect(p.view).toMatchObject({ error: null, info: { hospital: HOSPITAL } })
  })

  it('AC-19405.2: 처음 물음보다 앞선 글(지난 한 시간)은 지금 상태로 보지 않는다', async () => {
    p = await setup({ old: [{ k: 'erpEnd', end }, { k: 'erpRun', run }] })
    await p.tick()
    expect(p.view.page).toEqual({ kind: 'home', span: null })
    expect(p.client.open).not.toHaveBeenCalled()
  })

  it('AC-19401.2: PC에서 짝을 끊으면 열쇠를 지우고 짝짓기 화면으로 간다', async () => {
    p = await setup()
    p.row.state = 'off'
    await p.tick()
    expect(p.keys.drop).toHaveBeenCalledWith('phone', LINK)
    expect(p.view.page).toEqual({ kind: 'pair' })
  })

  it('AC-19401.5: 서버를 못 읽으면 번호를 보이고, 다시 읽히면 지운다', async () => {
    p = await setup()
    await p.reply(state())
    p.server.poll.mockRejectedValueOnce(new PhoneLinkError('E-PHONE-LINK'))
    await p.tick()
    expect(p.view.error).toBe('E-PHONE-LINK')
    await p.tick()
    expect(p.view.error).toBeNull()
  })
})

describe('숫자', () => {
  it('AC-19402.1: 고른 날을 부르고 온 숫자를 보인다', async () => {
    p = await shown()
    expect(p.asks()).toContainEqual({ k: 'erpNums', from: DAY, to: DAY })
    expect(p.view).toMatchObject({ page: { kind: 'nums', span: SPAN, nums: { hospital: HOSPITAL } }, waiting: null, error: null })
  })

  it('AC-19402.1: 기다리지 않은 숫자나 고른 날이 아닌 숫자는 보이지 않는다', async () => {
    p = await setup()
    await p.reply(state())
    await p.reply(sayOf([sampleDay(DAY)]))
    expect(p.view.page.kind).toBe('home')
    p.session.load(SPAN)
    await settle()
    await p.reply(sayOf([sampleDay('2026-12-22')]))
    expect(p.view).toMatchObject({ page: { kind: 'home', span: SPAN }, waiting: 'erpNums' })
  })

  it('AC-19402.2: 여러 날을 기다리는데 같은 짝을 쓰는 다른 화면이 부른 하루치가 와도 그 숫자로 보지 않는다', async () => {
    p = await setup()
    await p.reply(state())
    p.session.load({ from: '2026-12-22', to: DAY })
    await settle()
    await p.reply(sayOf([sampleDay(DAY)]))
    expect(p.view).toMatchObject({ page: { kind: 'home' }, waiting: 'erpNums' })
    await p.reply(sayOf([sampleDay('2026-12-22'), sampleDay(DAY)]))
    expect(p.view.page).toMatchObject({ kind: 'nums', nums: { id: 'job-1' } })
  })

  it('AC-19402.5: 숫자를 못 받으면 까닭 번호를 보이고 고른 날은 그대로다', async () => {
    p = await setup()
    await p.reply(state())
    p.session.load(SPAN)
    await settle()
    await p.reply({ k: 'error', code: 'E-PHONE-ERP-SETUP', about: 'erpNums' })
    expect(p.view).toMatchObject({ page: { kind: 'home', span: SPAN }, waiting: null, error: 'E-PHONE-ERP-SETUP' })
    // 청구메모 쪽 오류는 이 화면의 것이 아니다
    await p.reply({ k: 'error', code: 'E-PHONE-GONE', about: 'edit' })
    expect(p.view.error).toBe('E-PHONE-ERP-SETUP')
  })

  it('AC-19401.6: 숫자는 4분까지 기다리고, 넘으면 상태부터 다시 묻는다. PC가 답하면 바쁨, 그것도 없으면 옛 화면이다', async () => {
    p = await setup()
    await p.reply(state())
    p.session.load(SPAN)
    await settle()
    await p.tick(4 * MIN)
    expect(p.view.waiting).toBe('erpNums')
    await p.tick(1000)
    expect(p.view.waiting).toBe('erp')
    expect(p.asks().at(-1)).toEqual({ k: 'erp' })
    await p.reply(state())
    expect(p.view).toMatchObject({ page: { kind: 'home', span: SPAN }, waiting: null, error: 'E-PHONE-BUSY' })
    p.session.load(SPAN)
    await settle()
    await p.tick(4 * MIN + 1000)
    await p.tick(2 * MIN + 1000)
    expect(p.view).toMatchObject({ waiting: null, error: 'E-PHONE-ERP-OLD' })
  })
})

describe('채우기', () => {
  it('AC-19403.2: 본 쪽지 글 그대로를 폰 Worker에 맡겨 서명한 글만 보낸다', async () => {
    p = await shown()
    const { job } = sayOf([sampleDay(DAY)])
    p.session.fill()
    p.session.fill() // 두 번 눌러도 하나
    await settle()
    expect(p.client.approveErp).toHaveBeenCalledExactlyOnceWith({ key, sign, link: LINK, institution: '73518246', job })
    expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', { iv: 'iv', body: 'approved' })
    expect(p.view.waiting).toBe('erpFill')
  })

  it('AC-19405.1: 진행이 오면 걸음을 보이고, 멈추기를 보낸 뒤에는 끝이 올 때까지 기다린다', async () => {
    p = await shown()
    p.session.fill()
    await settle()
    await p.reply({ k: 'erpRun', run: { ...run, step: 'open', day: null } })
    expect(p.view).toMatchObject({ page: { kind: 'run', run: { step: 'open' } }, waiting: null })
    p.session.stop()
    await settle()
    expect(p.asks().at(-1)).toEqual({ k: 'erpStop', id: 'job-1' })
    await p.reply({ k: 'erpRun', run }, 5 * MIN)
    expect(p.view).toMatchObject({ page: { kind: 'run', run: { step: 'fill' } }, waiting: 'erpStop', error: null })
    await p.reply({ k: 'erpEnd', end: { ...end, report: { ...report, s: 'stopped' } } })
    expect(p.view).toMatchObject({ page: { kind: 'end' }, waiting: null })
  })

  it.each([
    ['E-PHONE-ERP-CHANGED', 'home'],
    ['E-PHONE-ERP-SIGN', 'home'],
    ['E-PHONE-BUSY', 'nums'],
    ['E-PHONE-ERP-OPEN', 'nums'],
  ])('AC-19403.3 · AC-19403.6: 채우지 못한 까닭 %s를 보인다', async (code, page) => {
    p = await shown()
    p.session.fill()
    await settle()
    await p.reply({ k: 'error', code, about: 'erpFill' })
    expect(p.view).toMatchObject({ page: { kind: page, span: SPAN }, waiting: null, error: code })
  })

  it('AC-19405.5: 채우기에 2분 답이 없으면 상태를 묻고, 하는 중도 끝도 아니면 결과 모름이다', async () => {
    p = await shown()
    p.session.fill()
    await settle()
    await p.tick(2 * MIN + 1000)
    expect(p.view.waiting).toBe('erp')
    await p.reply(state())
    expect(p.view).toMatchObject({ page: { kind: 'end', end: { ...SPAN, report: null } }, waiting: null })
  })

  it('AC-19405.5: 채우기에 답이 없던 사이 시작돼 있었으면 진행을 보인다', async () => {
    p = await shown()
    p.session.fill()
    await settle()
    await p.tick(2 * MIN + 1000)
    await p.reply(state({ run }))
    expect(p.view.page).toEqual({ kind: 'run', run })
  })

  it('AC-19405.5: 다른 쪽지의 진행 · 결과는 내가 시킨 것으로 보지 않는다(기다리는 중 · 되묻는 중)', async () => {
    const other = { ...end, id: 'job-0' }
    p = await shown()
    p.session.fill()
    await settle()
    // 앞서 다른 기기가 시킨 채우기의 끝이 늦게 온다
    await p.reply({ k: 'erpEnd', end: other })
    await p.reply({ k: 'erpRun', run: { ...run, id: 'job-0' } })
    expect(p.view).toMatchObject({ page: { kind: 'nums' }, waiting: 'erpFill' })
    await p.tick(2 * MIN + 1000)
    await p.reply(state({ end: other }))
    expect(p.view).toMatchObject({ page: { kind: 'end', end: { id: 'job-1', ...SPAN, report: null } }, waiting: null })

    p = await shown()
    p.session.fill()
    await settle()
    await p.tick(2 * MIN + 1000)
    await p.reply(state({ run: { ...run, id: 'job-0' } }))
    expect(p.view.page).toMatchObject({ kind: 'end', end: { id: 'job-1', report: null } })

    p = await shown()
    p.session.fill()
    await settle()
    await p.tick(2 * MIN + 1000)
    await p.reply(state({ end: { ...end, at: NOW - 181 * MIN } }))
    expect(p.view.page).toMatchObject({ kind: 'end', end: { id: 'job-1', report } })
  })

  it('AC-19403.2: 서명이나 보내기가 안 되면 번호를 보이고 다시 누를 수 있다', async () => {
    p = await shown()
    p.server.send.mockRejectedValueOnce(new PhoneLinkError('E-PHONE-LINK'))
    p.session.fill()
    await settle()
    expect(p.view).toMatchObject({ page: { kind: 'nums' }, waiting: null, error: 'E-PHONE-LINK' })
  })
})

describe('이어 보기', () => {
  it('AC-19405.2: 다시 열었을 때 채우는 중이면 진행, 3시간 안에 끝났으면 결과를 보인다', async () => {
    p = await setup()
    await p.reply(state({ run, end }))
    expect(p.view.page).toEqual({ kind: 'run', run })
    p = await setup()
    await p.reply(state({ end: { ...end, at: NOW - 179 * MIN } }))
    expect(p.view.page.kind).toBe('end')
    p = await setup()
    await p.reply(state({ end: { ...end, at: NOW - 181 * MIN } }))
    expect(p.view.page.kind).toBe('home')
  })

  it('AC-19405.2: 채우는 중에는 1분마다 상태를 물어, PC 청구 탭을 새로 고쳤어도 끝을 안다', async () => {
    p = await setup()
    await p.reply(state({ run }))
    await p.tick(MIN + 1000)
    expect(p.asks()).toHaveLength(2)
    expect(p.view.waiting).toBeNull()
    await p.reply(state({ end }))
    expect(p.view.page).toEqual({ kind: 'end', end })
  })

  it('AC-19405.2: 멈추기를 기다리는 사이 PC 청구 탭을 새로 고쳤어도 상태를 다시 물어 끝을 안다', async () => {
    p = await setup()
    await p.reply(state({ run }))
    p.session.stop()
    await settle()
    await p.tick(MIN + 1000)
    expect(p.asks().at(-1)).toEqual({ k: 'erp' })
    expect(p.view.waiting).toBe('erpStop')
    await p.reply(state({ end }))
    expect(p.view).toMatchObject({ page: { kind: 'end', end }, waiting: null })
  })

  it('AC-19405.3: 끝 화면은 그 뒤 PC를 꺼도 그대로 있고, 다른 날을 고르려 하면 답 없음을 알린다', async () => {
    p = await setup()
    await p.reply(state({ end }))
    await p.tick(5 * MIN, false)
    expect(p.view.page.kind).toBe('end')
    p.session.home()
    await p.tick(0, false)
    expect(p.view.page.kind).toBe('away')
  })

  it('AC-19405.5: 채우는 중이었는데 PC가 하는 일도 끝도 없다고 하면 결과 모름이다', async () => {
    p = await setup()
    await p.reply(state({ run }))
    await p.tick(MIN + 1000)
    await p.reply(state())
    expect(p.view.page).toMatchObject({ kind: 'end', end: { ...SPAN, report: null } })
  })

  it('AC-19405.5: 채우는 중이었는데 PC가 다른 쪽지의 끝이나 진행을 말하면 결과 모름이다', async () => {
    for (const later of [{ end: { ...end, id: 'job-2' } }, { run: { ...run, id: 'job-2' } }]) {
      p = await setup()
      await p.reply(state({ run }))
      await p.tick(MIN + 1000)
      await p.reply(state(later))
      expect(p.view.page).toMatchObject({ kind: 'end', end: { id: 'job-1', report: null } })
    }
  })

  it('AC-19405.2: 다시 열 때 첫 물음에 답을 못 받았어도, 저절로 다시 물어 온 끝 결과를 보인다', async () => {
    p = await setup()
    await p.reply({ k: 'error', code: 'E-PHONE-BUSY', about: 'erp' })
    expect(p.view).toMatchObject({ page: { kind: 'home' }, waiting: null, error: 'E-PHONE-BUSY' })
    await p.tick(MIN + 1000)
    await p.reply(state({ end }))
    expect(p.view.page).toEqual({ kind: 'end', end })
  })

  it('AC-19405.3: 닫은 결과가 한 번 더 와도 다시 뜨지 않고, 부르던 숫자는 그대로 기다린다', async () => {
    p = await setup()
    await p.reply(state({ end }))
    p.session.home()
    p.session.load(SPAN)
    await settle()
    await p.reply({ k: 'erpEnd', end })
    expect(p.view).toMatchObject({ page: { kind: 'home', span: SPAN }, waiting: 'erpNums' })
  })

  it('AC-19405.3: 다른 날 채우기를 누르면 날짜 고르기로 가고, 같은 결과를 다시 띄우지 않는다', async () => {
    p = await setup()
    await p.reply(state({ end }))
    p.session.home()
    expect(p.view).toMatchObject({ page: { kind: 'home', span: null }, info: { hospital: HOSPITAL } })
    await p.tick(3 * MIN, false)
    await p.tick()
    await p.reply(state({ end }))
    expect(p.view.page.kind).toBe('home')
    await p.tick(3 * MIN, false)
    await p.tick()
    await p.reply(state({ end: { ...end, at: NOW + 1 } }))
    expect(p.view.page.kind).toBe('end')
  })

  it('AC-19405.6: 로그인이 풀려 끝났으면 [다시 하기]가 같은 날 숫자를 다시 부른다', async () => {
    p = await setup()
    await p.reply(state({ end: { ...end, report: { ...report, s: 'login', days: 0, cells: 0 } } }))
    p.session.retry()
    await settle()
    expect(p.asks().at(-1)).toEqual({ k: 'erpNums', from: DAY, to: DAY })
    expect(p.view).toMatchObject({ page: { kind: 'home', span: SPAN }, waiting: 'erpNums' })
  })

  it('AC-19402.6: 화면을 떠나면 묻기와 Worker를 멈추고 늦게 온 답을 버린다', async () => {
    p = await setup()
    p.session.close()
    const last = p.view
    await p.reply(state())
    expect(p.view).toBe(last)
    expect(p.client.close).toHaveBeenCalled()
    expect(p.ticks.stop).toHaveBeenCalled()
  })
})

beforeEach(() => vi.clearAllMocks())

describe('phone-memo REQ-19119 기다림 줄이기', () => {
  it('AC-19119.2 ERP 마감도 답을 기다리는 동안 1초, 답이 오면 5초마다 묻는다', async () => {
    p = await setup()
    expect(p.every).toBe(1000)
    await p.reply(state())
    expect(p.every).toBe(5000)
  })
})
