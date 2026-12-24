import { describe, expect, it, vi } from 'vitest'
import { HOSPITAL, sayOf } from '@/components/erp/phone/phone.test.data'
import type { ErpCmd, ErpPlace } from '@/components/claim/phone/pc/erpRelay'
import { BridgeError } from '@/lib/bridge/protocol'
import { sampleDay } from '@/lib/erp/erp.test.data'
import { ERRORS } from '@/lib/errors'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import { sha256Hex } from '@/lib/phoneMemo/crypto'
import { readPcSay } from '@/lib/phoneMemo/messages'
import type { ErrorCode } from '@/types/errors'
import type { ErpEnd, ErpPull, ErpRun } from '@/types/phoneMemo'
import type { PhoneSealWhat } from '@/types/precheck'
import type { UisPhoneSheet, UisPhoneState } from '@/types/uisDoor'
import { createUisErpRelay } from './uisErpRelay'

// 폰이 시킨 의사랑 ERP 마감일지(specs/phone-erp-uis design.md 5절): 폰 글을 의사랑 도우미의 uis.phone.* 명령으로 바꾸고, 받는 걸음 · 받은 쪽지 · 채운 결과를 돌려준다.
// 도우미 · 시계 · 서버는 가짜이고 숫자는 지어낸 값이다

const A = 'link-a'
const B = 'link-b'
const DAY = '2026-12-23'
const NOW = Date.parse('2026-12-23T20:10:00+09:00')
const PULL_ID = 'c'.repeat(32)
const pull = (change: Partial<ErpPull> = {}): ErpPull => ({ id: PULL_ID, from: DAY, to: DAY, i: 1, of: 1, day: DAY, step: 'wait', ...change })
const run = (change: Partial<ErpRun> = {}): ErpRun => ({ id: 'job-1', from: DAY, to: DAY, days: 1, i: 1, of: 1, day: DAY, step: 'fill', ...change })
const end = (change: Partial<ErpEnd> = {}): ErpEnd => ({ id: 'job-1', at: NOW, from: DAY, to: DAY, days: 1, blank: 3, report: { s: 'done', days: 1, cells: 111, skipped: 0, failed: 0, missed: 0, why: 'none' }, ...change })
const NUMS = sayOf([sampleDay(DAY)])
const JOB = JSON.stringify({ ...(JSON.parse(NUMS.job) as object), source: 'uisarang' })
const SHEET: UisPhoneSheet = { id: PULL_ID, from: DAY, to: DAY, at: NOW, job: JOB, whys: NUMS.whys, warns: [] }
const READY = { id: PULL_ID, from: DAY, to: DAY, at: NOW }
const FILL = { at: '2026-12-23T11:10:00.000Z', nonce: 'n', sig: 's' }
const IDLE: UisPhoneState = { v: 1, institution: 'a'.repeat(20), setup: true, pull: null, sheet: null, fail: null, fill: { v: 1, state: 'none' } }
const running = (change: Partial<ErpRun> = {}): Partial<UisPhoneState> => ({ fill: { v: 1, state: 'run', run: run(change) } })
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

function setup(place: Partial<ErpPlace> = {}) {
  let time = NOW
  let tick: (() => void) | null = null
  const ticks = { start: vi.fn((_ms: number, fn: () => void) => void (tick = fn)), stop: vi.fn(() => void (tick = null)) }
  /** 도우미: now = 지금 모습(오류면 못 읽음), 명령마다 던질 오류 */
  const helper = { now: IDLE as UisPhoneState | Error | Promise<UisPhoneState>, fails: {} as Record<string, Error>, sheet: SHEET, onNums: () => undefined as void, onFill: () => undefined as void }
  const pc = { memoBusy: false, read: vi.fn(async (): Promise<ErpPlace> => ({ hospital: HOSPITAL, settings: null, ...place })) }
  const calls: { cmd: string; args: Record<string, unknown> }[] = []
  const call = vi.fn(async (cmd: string, args: Record<string, unknown>): Promise<unknown> => {
    calls.push({ cmd, args })
    if (helper.fails[cmd]) throw helper.fails[cmd]
    switch (cmd) {
      case 'uis.phone.state': {
        const now = await helper.now
        if (now instanceof Error) throw now
        return now
      }
      case 'uis.phone.nums':
        helper.onNums()
        return { id: PULL_ID }
      case 'uis.phone.sheet':
        return helper.sheet
      case 'uis.phone.fill':
        helper.onFill()
        return { started: true }
      case 'uis.phone.stop':
      case 'uis.phone.drop':
        return {}
      default:
        throw new Error(`모르는 명령 ${cmd}`)
    }
  })
  const said: { link: string; what: PhoneSealWhat; about: string }[] = []
  const onRun = vi.fn()
  const relay = createUisErpRelay({
    call: call as never,
    ticks,
    read: pc.read,
    ready: () => true,
    memoBusy: () => pc.memoBusy,
    reading: () => false,
    say: async (link, what, about) => {
      // 폰이 받는 모양이 아니면 폰이 통째로 버린다
      if (readPcSay(what) === null) throw new Error(`모양이 틀린 글: ${JSON.stringify(what)}`)
      said.push({ link, what, about })
    },
    onRun,
    now: () => time,
  })
  const set = (change: Partial<UisPhoneState>) => void (helper.now = { ...IDLE, ...change })
  const send = async (cmd: ErpCmd, link = A) => {
    relay.handle(link, cmd)
    await flush()
  }
  const last = () => said.at(-1)?.what
  const kinds = (link = A) => said.filter((one) => one.link === link).map(({ what }) => what.k)
  const count = (cmd: string) => calls.filter((one) => one.cmd === cmd).length
  const fire = async (later = 3000) => {
    time += later
    tick?.()
    await flush()
  }
  /** 숫자를 부르고 도우미가 기다리는 모습까지 */
  const ask = async (link = A) => {
    helper.onNums = () => set({ pull: pull() })
    await send({ k: 'erpNums', from: DAY, to: DAY }, link)
  }
  /** 받아 둔 숫자를 폰에 보내고 그 쪽지의 해시를 준다 */
  const shown = async (link = A) => {
    set({ sheet: READY })
    await send({ k: 'erpNums', from: DAY, to: DAY, kept: true }, link)
    return sha256Hex(JOB)
  }
  return { relay, helper, pc, calls, said, onRun, ticks, set, send, last, kinds, count, fire, ask, shown, pass: (ms: number) => void (time += ms) }
}
const failed = (code: string, about: string) => ({ k: 'error', code, about })

describe('상태(erp)', () => {
  it('AC-20004.5: 병원 표시 · 이름 · 끝 결과와 받아 둔 숫자를 알린다. 할 일이 없으면 도우미에 더 묻지 않는다', async () => {
    const t = setup()
    t.set({ sheet: { ...READY, at: NOW + 1 }, fill: { v: 1, state: 'end', end: end() } })
    await t.send({ k: 'erp' })
    expect(t.last()).toEqual({ k: 'erpState', institution: 'a'.repeat(20), hospital: HOSPITAL, code: null, run: null, end: end(), uis: { pull: null, ready: { id: PULL_ID, from: DAY, to: DAY } } })
    await t.fire()
    expect(t.count('uis.phone.state')).toBe(1)
    expect(t.relay.busy()).toBe(false)
  })

  it.each([
    ['코드 설정을 한 번도 안 함', { setup: false }, {}, 'E-PHONE-ERP-SETUP'],
    ['병원 이름을 못 읽음', {}, { hospital: '' }, 'E-PHONE-ERP-NAME'],
    ['둘 다', { setup: false }, { hospital: '' }, 'E-PHONE-ERP-SETUP'],
  ])('AC-20005.3: %s이면 상태에 그 번호를 싣고, 숫자를 불러도 받지 않는다', async (_, now, place, code) => {
    const t = setup(place)
    t.set(now)
    await t.send({ k: 'erp' })
    expect(t.last()).toMatchObject({ k: 'erpState', code })
    await t.send({ k: 'erpNums', from: DAY, to: DAY })
    expect(t.last()).toEqual(failed(code, 'erpNums'))
    expect(t.count('uis.phone.nums')).toBe(0)
  })

  it('AC-20005.3: 병원 이름을 읽다 실패하면 그 번호로 답한다', async () => {
    const t = setup()
    t.pc.read.mockRejectedValue(new ErpStorageError('E-ERP-SETTINGS-READ'))
    await t.send({ k: 'erpNums', from: DAY, to: DAY })
    expect(t.last()).toEqual(failed('E-ERP-SETTINGS-READ', 'erpNums'))
    expect(t.count('uis.phone.nums')).toBe(0)
  })
})

describe('숫자 받기(erpNums)', () => {
  it('AC-20004.6: 폰이 부른 기간과 병원 이름으로 받기를 시키고 지금 걸음을 바로 알린다. 숫자 계산은 하지 않는다', async () => {
    const t = setup()
    await t.ask()
    expect(t.calls.find(({ cmd }) => cmd === 'uis.phone.nums')?.args).toEqual({ from: DAY, to: DAY, hospital: HOSPITAL })
    expect(t.last()).toEqual({ k: 'erpPull', pull: pull() })
    expect(t.said.at(-1)?.about).toBe('erpNums')
    expect(t.ticks.start).toHaveBeenCalledExactlyOnceWith(3000, expect.any(Function))
    expect(t.relay.busy()).toBe(true)
    // 카드의 채우는 중 글은 채울 때만이다
    expect(t.onRun).not.toHaveBeenCalledWith(expect.objectContaining({ from: DAY }))
  })

  it('AC-20004.6: 3초마다 묻되 걸음 · 날이 바뀔 때만 보내고, 다 받으면 도우미가 만든 쪽지를 그대로 보낸다', async () => {
    const t = setup()
    await t.ask()
    for (let i = 0; i < 20; i++) await t.fire()
    expect(t.kinds()).toEqual(['erpPull'])
    t.set({ pull: pull({ step: 'income' }) })
    await t.fire()
    await t.fire()
    expect(t.kinds()).toEqual(['erpPull', 'erpPull'])
    t.set({ sheet: READY })
    await t.fire()
    expect(t.calls.at(-1)).toEqual({ cmd: 'uis.phone.sheet', args: { id: PULL_ID } })
    expect(t.last()).toEqual({ k: 'erpNums', from: DAY, to: DAY, job: JOB, whys: NUMS.whys, warns: [], notes: [], uis: { id: PULL_ID, at: NOW } })
    // 끝났으면 더 묻지 않는다
    const asked = t.count('uis.phone.state')
    await t.fire()
    expect(t.count('uis.phone.state')).toBe(asked)
    expect(t.relay.busy()).toBe(false)
  })

  it.each([
    ['E-AUTO-BUSY', 'E-PHONE-UIS-BUSY'],
    ['E-AUTO-LOCKED', 'E-PHONE-UIS-LOCKED'],
    ['E-AUTO-NOT-IDLE', 'E-PHONE-UIS-IDLE'],
    ['E-PHONE-ERP-SETUP', 'E-PHONE-ERP-SETUP'],
    ['E-AUTO-UIS-LOGIN', 'E-AUTO-UIS-LOGIN'],
    // 통로 번호의 글은 비트 · 확장 이야기라 폰에 그대로 보이지 않는다
    ['E-BRIDGE-DISCONNECTED', 'E-PHONE-UIS-OLD'],
    ['E-HELPER-MISSING', 'E-PHONE-UIS-OLD'],
  ])('AC-20004.6 · AC-20004.7: 도우미가 %s로 거절하면 폰에는 %s다', async (code, shown) => {
    const t = setup()
    t.helper.fails['uis.phone.nums'] = new BridgeError(code)
    await t.send({ k: 'erpNums', from: DAY, to: DAY })
    expect(t.last()).toEqual(failed(shown, 'erpNums'))
    expect(t.relay.busy()).toBe(false)
  })

  it.each([
    ['E-AUTO-UIS-LOGIN', 'E-AUTO-UIS-LOGIN'],
    ['E-AUTO-NOT-IDLE', 'E-PHONE-UIS-IDLE'],
    ['E-AUTO-LOCKED', 'E-PHONE-UIS-LOCKED'],
    ['E-AUTO-UIS-SCREEN-MENU', 'E-AUTO-UIS-SCREEN'],
  ])('AC-20004.7: 받다가 %s로 끝나면 폰에 %s를 알린다', async (code, shown) => {
    const t = setup()
    await t.ask()
    t.set({ fail: { ...READY, code } })
    await t.fire()
    expect(t.last()).toEqual(failed(shown, 'erpNums'))
    expect(t.relay.busy()).toBe(false)
  })

  it.each([
    ['E-AUTO-NO-VALUES', 'E-PHONE-UIS-NONE'],
    ['E-AUTO-CANCELLED', 'E-PHONE-UIS-STOPPED'],
    ['E-AUTO-UIS-FORMAT', 'E-PHONE-UIS-PULL'],
    ['E-AUTO-UIS-WRONG-DAY', 'E-PHONE-UIS-PULL'],
    ['E-AUTO-PIPE-BAD', 'E-PHONE-UIS-PULL'],
    ['E-AUTO-UIS-BACKUP', 'E-PHONE-UIS-BACKUP'],
    ['E-AUTO-UIS-WINDOW', 'E-PHONE-UIS-WINDOW'],
    ['E-AUTO-UIS-SLOW', 'E-PHONE-UIS-SLOW'],
  ])('AC-20004.7: 글이 PC의 [자료 불러오기]를 말하는 번호 %s은 폰에서 할 일을 말하는 %s로 알린다', async (code, shown) => {
    const t = setup()
    await t.ask()
    t.set({ fail: { ...READY, code } })
    await t.fire()
    expect(t.last()).toEqual(failed(shown, 'erpNums'))
    expect(ERRORS[shown as ErrorCode]?.fix).not.toMatch(/자료 불러오기|받은 데까지/)
  })

  it('AC-20004.6: 앞에 남은 다른 받기의 실패 · 쪽지는 이번 받기의 것이 아니다. 도우미가 다시 켜져 받기가 사라졌으면 답 없음이다', async () => {
    const t = setup()
    await t.ask()
    t.set({ sheet: { ...READY, id: 'd'.repeat(32) }, fail: { ...READY, id: 'e'.repeat(32), code: 'E-AUTO-LOCKED' } })
    await t.fire()
    expect(t.last()).toEqual(failed('E-PHONE-UIS-OLD', 'erpNums'))
    expect(t.count('uis.phone.sheet')).toBe(0)
  })

  it('AC-20004.6: 도우미가 60초 답이 없으면 그만 기다린다', async () => {
    const t = setup()
    await t.ask()
    t.helper.now = new BridgeError('E-BRIDGE-DISCONNECTED')
    await t.fire(30_000)
    expect(t.kinds()).toEqual(['erpPull'])
    await t.fire(31_000)
    expect(t.last()).toEqual(failed('E-PHONE-UIS-OLD', 'erpNums'))
    expect(t.relay.busy()).toBe(false)
  })

  it('AC-20004.5: 다시 연 폰이 상태를 물으면 받는 중인 걸음이 오고, 그 뒤 걸음과 숫자도 받는다', async () => {
    const t = setup()
    t.set({ pull: pull({ step: 'rx' }) })
    t.relay.resume()
    await flush()
    expect(t.said).toEqual([])
    expect(t.relay.busy()).toBe(true)
    await t.send({ k: 'erp' }, B)
    expect(t.last()).toMatchObject({ k: 'erpState', uis: { pull: pull({ step: 'rx' }), ready: null } })
    t.set({ sheet: READY })
    await t.fire()
    expect(t.kinds(B)).toEqual(['erpState', 'erpNums'])
  })

  it('AC-20004.5: 받아 둔 숫자를 달라면 새로 받지 않고 그 쪽지를 준다. 치웠거나 기간이 다르면 다시 불러오라고 한다', async () => {
    const t = setup()
    await t.shown()
    expect(t.last()).toMatchObject({ k: 'erpNums', from: DAY, to: DAY, job: JOB, uis: { id: PULL_ID, at: NOW } })
    await t.send({ k: 'erpNums', from: '2026-12-22', to: DAY, kept: true })
    expect(t.last()).toEqual(failed('E-PHONE-ERP-CHANGED', 'erpNums'))
    t.set({})
    await t.send({ k: 'erpNums', from: DAY, to: DAY, kept: true })
    expect(t.last()).toEqual(failed('E-PHONE-ERP-CHANGED', 'erpNums'))
    expect(t.count('uis.phone.nums')).toBe(0)
  })

  it('AC-20004.5: 다른 날 고르기로 닫으면 도우미의 그 쪽지를 치우고, 폰에는 아무 글도 보내지 않는다', async () => {
    const t = setup()
    await t.send({ k: 'erpDrop', id: PULL_ID })
    expect(t.calls).toEqual([{ cmd: 'uis.phone.drop', args: { id: PULL_ID } }])
    t.helper.fails['uis.phone.drop'] = new BridgeError('E-AUTO-BUSY')
    await t.send({ k: 'erpDrop', id: PULL_ID })
    expect(t.said).toEqual([])
  })

  it('AC-20004.4: 받는 중 멈추면 도우미의 그 받기를 멈추고, 받는 중이 아닌 상태를 알린다. 늦게 온 걸음 · 실패는 보내지 않는다', async () => {
    const t = setup()
    await t.ask()
    await t.send({ k: 'erpStop', id: PULL_ID })
    expect(t.calls).toContainEqual({ cmd: 'uis.phone.stop', args: { id: PULL_ID } })
    expect(t.last()).toMatchObject({ k: 'erpState', uis: { pull: null, ready: null } })
    t.set({ fail: { ...READY, code: 'E-AUTO-CANCELLED' } })
    await t.fire()
    expect(t.kinds()).toEqual(['erpPull', 'erpState'])
    expect(t.relay.busy()).toBe(false)
  })

  it.each([
    ['E-AUTO-UIS-LEFT', 'E-AUTO-UIS-LEFT'],
    ['E-AUTO-UIS-SAVE-FILE', 'E-AUTO-UIS-SAVE'],
  ])('AC-20004.4: 멈춘 받기를 도우미가 접다가 엑셀이 남았을 수 있으면(%s) 늦게라도 그 폰에 알리고 그만 본다', async (code, shown) => {
    const t = setup()
    await t.ask()
    await t.send({ k: 'erpStop', id: PULL_ID })
    expect(t.kinds()).toEqual(['erpPull', 'erpState'])
    expect(t.relay.busy()).toBe(true)
    await t.fire()
    expect(t.kinds()).toEqual(['erpPull', 'erpState'])
    t.set({ fail: { ...READY, code } })
    await t.fire()
    expect(t.last()).toEqual(failed(shown, 'erpNums'))
    expect(t.relay.busy()).toBe(false)
    const asks = t.calls.length
    await t.fire()
    expect(t.calls.length).toBe(asks)
    // 폰을 다시 열어도 보인다
    await t.send({ k: 'erp' }, B)
    expect(t.kinds(B)).toEqual(['erpState', 'error'])
  })

  it('AC-20004.4: 멈추자마자 엑셀이 남았다는 답이면 상태 뒤에 알린다', async () => {
    const t = setup()
    await t.ask()
    t.set({ fail: { ...READY, code: 'E-AUTO-UIS-LEFT' } })
    await t.send({ k: 'erpStop', id: PULL_ID })
    expect(t.kinds()).toEqual(['erpPull', 'erpState', 'error'])
    expect(t.relay.busy()).toBe(false)
  })

  it('AC-20004.4: 다른 기기를 잇는 도우미 창은 받는 중 · 채우는 중에만 미룬다', async () => {
    const t = setup()
    expect(t.relay.holds?.()).toBe(false)
    await t.ask()
    expect(t.relay.holds?.()).toBe(false)
    t.set({ pull: pull({ step: 'rx' }) })
    await t.fire()
    expect(t.relay.holds?.()).toBe(true)
    t.set(running())
    await t.fire()
    expect(t.relay.holds?.()).toBe(true)
  })

  it('AC-20004.4: 멈추는 사이 다 받아졌으면 그 숫자를 치워 다시 뜨지 않게 한다', async () => {
    const t = setup()
    await t.ask()
    t.set({ sheet: READY })
    await t.send({ k: 'erpStop', id: PULL_ID })
    expect(t.count('uis.phone.drop')).toBe(1)
  })
})

describe('채우기(erpFill)', () => {
  it('AC-20005.5: 도우미에는 본 쪽지의 해시와 폰 서명만 보낸다. 쪽지 글 · 숫자는 싣지 않는다', async () => {
    const t = setup()
    const h = await t.shown()
    t.helper.onFill = () => t.set(running({ step: 'open', i: 0, of: 0, day: null }))
    await t.send({ k: 'erpFill', h, ...FILL })
    expect(t.calls.find(({ cmd }) => cmd === 'uis.phone.fill')?.args).toEqual({ h, link: A, ...FILL })
    expect(JSON.stringify(t.calls)).not.toContain(HOSPITAL)
    expect(t.last()).toEqual({ k: 'erpRun', run: run({ step: 'open', i: 0, of: 0, day: null }) })
    expect(t.onRun).toHaveBeenLastCalledWith({ from: DAY, to: DAY })
    expect(t.relay.busy()).toBe(true)
  })

  it('AC-20005.5: 도우미의 모습에 아직 없으면 창 여는 중으로 알리고 기다린다. 묻기 전에 벌써 끝났으면 그 결과를 준다', async () => {
    const t = setup()
    const h = await t.shown()
    await t.send({ k: 'erpFill', h, ...FILL })
    expect(t.last()).toEqual({ k: 'erpRun', run: { id: 'job-1', from: DAY, to: DAY, days: 1, i: 0, of: 0, day: null, step: 'open' } })
    await t.fire()
    expect(t.relay.busy()).toBe(true)
    await t.fire(30_000)
    expect(t.last()).toMatchObject({ k: 'erpEnd', end: { id: 'job-1', report: null } })

    const fast = setup()
    await fast.shown()
    fast.helper.onFill = () => fast.set({ fill: { v: 1, state: 'end', end: end() } })
    await fast.send({ k: 'erpFill', h, ...FILL })
    expect(fast.kinds()).toEqual(['erpNums', 'erpEnd'])
    expect(fast.relay.busy()).toBe(false)
  })

  it('AC-20005.5: 쪽지를 보낸 뒤 이 쪽이 다시 열렸어도 도우미가 쥔 쪽지면 채우고 이어 본다', async () => {
    const t = setup()
    t.helper.onFill = () => t.set(running())
    await t.send({ k: 'erpFill', h: 'a'.repeat(64), ...FILL })
    expect(t.last()).toEqual({ k: 'erpRun', run: run() })
    expect(t.relay.busy()).toBe(true)
  })

  it('AC-20006.2: 이 쪽이 다시 열린 뒤 채우기가 묻기 전에 끝났어도 그 결과를 바로 준다. 앞 채우기의 결과는 아니다', async () => {
    const t = setup()
    t.helper.onFill = () => t.set({ fill: { v: 1, state: 'end', end: end() } })
    await t.send({ k: 'erpFill', h: 'a'.repeat(64), ...FILL })
    expect(t.last()).toEqual({ k: 'erpEnd', end: end() })
    expect(t.relay.busy()).toBe(false)
    const old = setup()
    old.helper.onFill = () => old.set({ fill: { v: 1, state: 'end', end: end({ at: NOW - 1 }) } })
    await old.send({ k: 'erpFill', h: 'a'.repeat(64), ...FILL })
    expect(old.said).toEqual([])
  })

  it('AC-20004.5: 끝난 채우기보다 먼저 받아 둔 다른 숫자는 상태에 싣지 않는다(결과를 가리지 않게). 그 채우기의 숫자와 뒤에 받은 숫자는 싣는다', async () => {
    const t = setup()
    const uis = async (sheet: UisPhoneState['sheet'], over: ErpEnd) => {
      t.set({ sheet, fill: { v: 1, state: 'end', end: over } })
      await t.send({ k: 'erp' })
      return (t.last() as { uis: { ready: unknown } }).uis.ready
    }
    expect(await uis({ ...READY, at: NOW - 1 }, end())).toBeNull()
    expect(await uis({ ...READY, at: NOW - 1 }, end({ id: PULL_ID }))).toEqual({ id: PULL_ID, from: DAY, to: DAY })
    expect(await uis({ ...READY, at: NOW + 1 }, end())).toEqual({ id: PULL_ID, from: DAY, to: DAY })
  })

  it('AC-20005.5: 걸음이 바뀔 때만 알리고, 끝나면 결과를 한 번 보낸 뒤 더 묻지 않는다', async () => {
    const t = setup()
    const h = await t.shown()
    t.helper.onFill = () => t.set(running())
    await t.send({ k: 'erpFill', h, ...FILL })
    await t.fire()
    t.set(running({ step: 'save' }))
    await t.fire()
    t.set({ fill: { v: 1, state: 'end', end: end() } })
    await t.fire()
    await t.fire()
    expect(t.kinds()).toEqual(['erpNums', 'erpRun', 'erpRun', 'erpEnd'])
    expect(t.last()).toEqual({ k: 'erpEnd', end: end() })
    expect(t.onRun).toHaveBeenLastCalledWith(null)
    expect(t.relay.busy()).toBe(false)
  })

  it.each([
    ['E-PHONE-ERP-CHANGED', 'E-PHONE-ERP-CHANGED'],
    ['E-PHONE-SIGN', 'E-PHONE-ERP-SIGN'],
    ['E-PHONE-NOT-PAIRED', 'E-PHONE-NOT-PAIRED'],
    ['E-AUTO-BUSY', 'E-PHONE-UIS-BUSY'],
    ['E-ERP-OPEN', 'E-PHONE-UIS-OPEN'],
  ])('AC-20005.5: 도우미가 %s로 거절하면 폰에는 %s이고 채우는 중이 아니다', async (code, shown) => {
    const t = setup()
    const h = await t.shown()
    t.helper.fails['uis.phone.fill'] = new BridgeError(code)
    await t.send({ k: 'erpFill', h, ...FILL })
    expect(t.last()).toEqual(failed(shown, 'erpFill'))
    expect(t.relay.busy()).toBe(false)
    expect(t.onRun).toHaveBeenLastCalledWith(null)
  })

  it('AC-20005.5: 답만 못 받았으면 도우미에 다시 물어 채우는 중이면 이어 보고, 물어도 모르면 결과 모름이다', async () => {
    const t = setup()
    const h = await t.shown()
    t.helper.fails['uis.phone.fill'] = new BridgeError('E-BRIDGE-DISCONNECTED')
    t.set(running())
    await t.send({ k: 'erpFill', h, ...FILL })
    expect(t.last()).toEqual({ k: 'erpRun', run: run() })
    expect(t.relay.busy()).toBe(true)

    const lost = setup()
    await lost.shown()
    lost.helper.fails['uis.phone.fill'] = new BridgeError('E-BRIDGE-DISCONNECTED')
    lost.helper.now = new BridgeError('E-BRIDGE-DISCONNECTED')
    await lost.send({ k: 'erpFill', h, ...FILL })
    expect(lost.last()).toMatchObject({ k: 'erpEnd', end: { id: 'job-1', from: DAY, to: DAY, days: 1, report: null } })
  })

  it('AC-20005.5: 채우다 60초 답이 없으면 결과 모름으로 끝낸다', async () => {
    const t = setup()
    const h = await t.shown()
    t.helper.onFill = () => t.set(running())
    await t.send({ k: 'erpFill', h, ...FILL })
    t.helper.now = new BridgeError('E-BRIDGE-DISCONNECTED')
    await t.fire(61_000)
    expect(t.last()).toMatchObject({ k: 'erpEnd', end: { id: 'job-1', report: null } })
  })

  it('AC-20006.4: 채우는 중 멈추면 도우미의 그 채우기에만 알리고 끝까지 본다', async () => {
    const t = setup()
    const h = await t.shown()
    t.helper.onFill = () => t.set(running())
    await t.send({ k: 'erpFill', h, ...FILL })
    await t.send({ k: 'erpStop', id: 'job-1' })
    expect(t.calls.at(-1)).toEqual({ cmd: 'uis.phone.stop', args: { id: 'job-1' } })
    expect(t.relay.busy()).toBe(true)
    t.set({ fill: { v: 1, state: 'end', end: end({ report: { ...end().report!, s: 'stopped' } }) } })
    await t.fire()
    expect(t.last()).toMatchObject({ k: 'erpEnd', end: { report: { s: 'stopped' } } })
  })
})

describe('짝 · 다른 일', () => {
  it('AC-20004.6: 도우미가 짝 창을 띄운 동안에는 바쁨이고 도우미를 부르지 않는다', async () => {
    const t = setup()
    t.pc.memoBusy = true
    for (const cmd of [{ k: 'erp' }, { k: 'erpNums', from: DAY, to: DAY }, { k: 'erpFill', h: 'a'.repeat(64), ...FILL }] as ErpCmd[]) {
      await t.send(cmd)
      expect(t.last()).toEqual(failed('E-PHONE-UIS-BUSY', cmd.k))
    }
    expect(t.calls).toEqual([])
  })

  it('AC-20001.4: 끊긴 기기에는 더 보내지 않고, 자리를 떠나면 늦게 온 답을 버린다', async () => {
    const t = setup()
    await t.ask()
    await t.send({ k: 'erp' }, B)
    t.relay.forget(A)
    t.set({ sheet: READY })
    await t.fire()
    expect(t.kinds(A)).toEqual(['erpPull'])
    expect(t.kinds(B)).toEqual(['erpState', 'erpNums'])

    let answer!: (state: UisPhoneState) => void
    t.helper.now = new Promise((resolve) => (answer = resolve))
    t.relay.handle(A, { k: 'erp' })
    await flush()
    t.relay.dispose()
    answer(IDLE)
    await flush()
    expect(t.kinds(A)).toEqual(['erpPull'])
  })
})
