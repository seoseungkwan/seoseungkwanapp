import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerBy, installFakeHelper, type HelperEnvelope, type HelperReplies, type HelperScript } from '@/lib/helperLink/fakeHelper.test.data'
import type { UisArgs, UisState } from '@/types/uisDoor'
import { uisErrorOf } from './uisError'
import { connectUis, type UisDoor } from './uisClient'
import { UIS_HELPER_URL } from './uisUrl'

// 의사랑 도우미 통로(spec uis-helper REQ-18107 · 18102). 진짜 127.0.0.1에 붙지 않는다(가짜 창구)

const CLINIC = 'a'.repeat(64)
const HELLO = { helperVersion: '1.1.0', protocol: 1, link: 'direct' }
const SHA = 'b'.repeat(64)
const STATE: UisState = {
  v: 1,
  busy: null,
  fstat: 'unknown',
  erp: { auto: { on: false, hour: 19, minute: 30, days: [1, 2, 3, 4, 5, 6], which: 'today', missed: true }, codes: 3, run: null, runs: [] },
  update: { version: '1.1.0', applying: false },
  quiet: { on: false, due: false },
}
const ok = (data: unknown): HelperReplies => [{ type: 'result', data }]
const bad = (code: string): HelperReplies => [{ type: 'error', code }]
const table = (more: Record<string, HelperReplies | ((e: HelperEnvelope) => HelperReplies)> = {}): HelperScript => ({
  answer: answerBy({ hello: ok(HELLO), 'uis.pair': ok({ paired: true }), 'uis.state': ok(STATE), ...more }),
})

let doors: UisDoor[] = []
function open(script: HelperScript = table(), more: Partial<Parameters<typeof connectUis>[0]> = {}) {
  const helper = installFakeHelper(script)
  let n = 0
  const door = connectUis({ clinic: CLINIC, direct: 'granted', allowPrompt: false, newId: () => `id-${n++}`, ...more })
  doors.push(door)
  return { helper, door }
}
/** 포트를 받는 가짜 Worker */
function worker() {
  const got: unknown[] = []
  let port: MessagePort | null = null
  return {
    got,
    port: () => port!,
    postMessage(message: unknown, transfer: Transferable[]) {
      expect(message).toEqual({ type: 'uis-port' })
      port = transfer[0] as MessagePort
      port.onmessage = (event: MessageEvent) => got.push(event.data)
    },
  }
}
const settle = () => vi.advanceTimersByTimeAsync(20)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
})
afterEach(() => {
  for (const door of doors) door.close()
  doors = []
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('REQ-18107 잇기', () => {
  it('AC-18107.1: UIS_HELPER_URL 하나로 열고 hello → uis.pair 차례로 맞춘 뒤에야 ready다', async () => {
    const { helper, door } = open()
    expect(door.state()).toBe('connecting')
    await expect(door.call('uis.state', {})).rejects.toMatchObject({ code: 'E-BRIDGE-REJECTED' })
    await settle()
    expect(helper.sockets.map((s) => s.url)).toEqual([UIS_HELPER_URL])
    expect(helper.last().sent.map((e) => [e.v, e.cmd, e.args])).toEqual([
      [1, 'hello', {}],
      [1, 'uis.pair', { clinic: CLINIC }],
    ])
    expect(door.state()).toBe('ready')
    expect(door.version()).toBe('1.1.0')
  })

  it.each([
    ['prompt', false, 'no-helper'],
    ['denied', true, 'not-allowed'],
    [null, true, 'no-helper'],
  ] as const)('AC-18107.4: 크롬 허용 %s · 묻기 %s면 창구를 열지 않고 %s다', async (direct, allowPrompt, want) => {
    const { helper, door } = open(table(), { direct, allowPrompt })
    await settle()
    expect(helper.sockets).toHaveLength(0)
    expect(door.state()).toBe(want)
  })

  it('AC-18107.4: 사용자가 누른 때(allowPrompt)는 prompt여도 열고 그동안 asking이다', async () => {
    const { helper, door } = open({ ...table(), connect: 'hold' }, { direct: 'prompt', allowPrompt: true })
    expect(door.state()).toBe('asking')
    helper.last().open()
    await settle()
    expect(door.state()).toBe('ready')
  })

  it('AC-18107.1: 도우미가 없으면(열리기 전 끝) no-helper이고 저절로 다시 붙지 않는다', async () => {
    const { helper, door } = open({ connect: 'fail' })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(door.state()).toBe('no-helper')
    expect(helper.sockets).toHaveLength(1)
  })

  it.each(['1.0.6', '0.9.9'])('AC-18107.6: 도우미 판 %s이면 old-helper이고, 새 판으로 바뀔 수 있게 창구를 놓았다가 뒤에 다시 본다', async (helperVersion) => {
    const { helper, door } = open(table({ hello: ok({ ...HELLO, helperVersion }) }))
    await settle()
    expect(door.state()).toBe('old-helper')
    expect(helper.last().phase).toBe('closed')
    expect(helper.cmds()).not.toContain('uis.pair')
    helper.script(table())
    await vi.advanceTimersByTimeAsync(61_000)
    expect(door.state()).toBe('ready')
  })

  it.each([
    { ...HELLO, link: 'extension' },
    { helperVersion: '1.1.0', protocol: 1 },
    { ...HELLO, clinicName: '가짜의원' },
  ])('AC-18107.1: hello 모양이 다르면(%j) 쓰지 않는다', async (hello) => {
    const { helper, door } = open(table({ hello: ok(hello) }))
    await settle()
    expect(door.state()).toBe('disconnected')
    expect(helper.cmds()).not.toContain('uis.pair')
  })

  it('AC-18102.2: 다른 병원 것이면 other-clinic이고 창구를 닫고 다시 붙지 않는다', async () => {
    const { helper, door } = open(table({ 'uis.pair': bad('E-UIS-OTHER-CLINIC') }))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(door.state()).toBe('other-clinic')
    expect(helper.sockets).toHaveLength(1)
    expect(helper.last().phase).toBe('closed')
    await expect(door.call('uis.state', {})).rejects.toMatchObject({ code: 'E-UIS-OTHER-CLINIC' })
  })

  it('AC-18107.1: 다른 창이 쓰는 중이면 몇 번 다시 붙어 보고 busy다. 그 창이 닫히면 저절로 이어진다', async () => {
    const helper = installFakeHelper({ connect: 'open' })
    const door = connectUis({ clinic: CLINIC, direct: 'granted', allowPrompt: false })
    doors.push(door)
    const refuse = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(1)
      helper.last().reply({ v: 1, id: '', type: 'error', code: 'E-BRIDGE-BUSY' })
      await vi.advanceTimersByTimeAsync(ms)
    }
    for (let i = 0; i < 9; i++) await refuse(3100)
    expect(door.state()).toBe('busy')
    helper.script(table())
    await vi.advanceTimersByTimeAsync(31_000)
    expect(door.state()).toBe('ready')
  })

  it('AC-18107.1: 이어진 뒤 끊기면 기다리던 것을 끝내고 스스로 다시 붙는다(새 판으로 바뀐 때)', async () => {
    const { helper, door } = open(table({ 'uis.state': 'hold' }))
    const seen: string[] = []
    door.onState((s) => seen.push(s))
    await settle()
    const wait = expect(door.call('uis.state', {})).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    helper.last().drop()
    await wait
    expect(door.state()).toBe('disconnected')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(door.state()).toBe('ready')
    expect(helper.sockets).toHaveLength(2)
    expect(seen).toEqual(['ready', 'disconnected', 'connecting', 'ready'])
  })

  it('AC-18107.1: close 뒤에는 다시 붙지 않는다', async () => {
    const { helper, door } = open()
    await settle()
    helper.last().drop()
    door.close()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(helper.sockets).toHaveLength(1)
    await expect(door.call('uis.state', {})).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
  })
})

describe('REQ-18118 조용한 쪽(로그인 없음)', () => {
  const KEY = 'e'.repeat(64)

  it('AC-18118.2: hello → 열쇠 받기 → 그 열쇠의 병원으로 짝짓기 차례다', async () => {
    const clinic = vi.fn(async () => CLINIC)
    const { helper, door } = open(table({ 'uis.key': ok({ key: KEY }) }), { clinic })
    await settle()
    expect(helper.last().sent.map((e) => [e.cmd, e.args])).toEqual([
      ['hello', {}],
      ['uis.key', { key: 'read' }],
      ['uis.pair', { clinic: CLINIC }],
    ])
    expect(clinic).toHaveBeenCalledExactlyOnceWith(KEY)
    expect(door.state()).toBe('ready')
  })

  it('AC-18118.2: 열쇠가 없거나 병원을 모르면(거절 · 던짐) 짝짓지 않고 끝난다', async () => {
    for (const [key, clinic] of [['', async () => CLINIC], [KEY, async () => null], [KEY, () => Promise.reject(new Error('x'))]] as const) {
      const { helper, door } = open(table({ 'uis.key': ok({ key }) }), { clinic })
      await vi.advanceTimersByTimeAsync(120_000)
      expect(door.state()).toBe('other-clinic')
      expect(helper.cmds()).not.toContain('uis.pair')
      expect(helper.sockets).toHaveLength(1)
    }
  })

  it('AC-18118.7: 화면은 맡기고 확인하지만 Worker 포트로는 열쇠 명령을 못 부른다', async () => {
    const { helper, door } = open(table({ 'uis.key': ok({ key: SHA }) }))
    await settle()
    await expect(door.call('uis.key', { key: 'state' })).resolves.toEqual({ key: SHA })
    const mine = worker()
    door.attach(mine)
    mine.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.key', args: { key: 'read' } })
    await vi.waitFor(() => expect(mine.got).toEqual([{ type: 'error', ticket: 1, code: 'E-BRIDGE-REJECTED' }]))
    expect(helper.cmds().filter((cmd) => cmd === 'uis.key')).toHaveLength(1)
  })

  it.each([{}, { key: 'short' }, { key: null }, { key: SHA, clinic: '가짜' }])('AC-18118.7: 열쇠 답 모양이 다르면(%j) 거절한다', async (data) => {
    const { door } = open(table({ 'uis.key': ok(data) }))
    await settle()
    await expect(door.call('uis.key', { key: 'state' })).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
  })
})

describe('REQ-18107 화면이 받는 것', () => {
  it('AC-18107.3: uis.state는 정한 칸만 받는다', async () => {
    const { door } = open()
    await settle()
    await expect(door.call('uis.state', {})).resolves.toEqual(STATE)
  })

  it.each([
    { ...STATE, patient: '가짜' },
    { ...STATE, busy: 'other' },
    { ...STATE, erp: { ...STATE.erp, runs: [{ date: '2026-12-21', chart: '1' }] } },
    { ...STATE, erp: { ...STATE.erp, auto: { ...STATE.erp.auto, days: [0] } } },
    { ...STATE, quiet: undefined },
    [],
  ])('AC-18107.3: 모양이 다른 상태 답(%#)은 거절한다', async (state) => {
    const { door } = open(table({ 'uis.state': ok(state) }))
    await settle()
    await expect(door.call('uis.state', {})).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-18107.3: 화면은 환자 자료 명령(uis.pull.next · uis.store.load)과 맞추기 명령을 부를 수 없다', async () => {
    const { helper, door } = open()
    await settle()
    const before = helper.cmds().length
    for (const cmd of ['uis.pull.next', 'uis.store.load', 'uis.store.save', 'hello', 'uis.pair', 'nope']) {
      await expect(door.call(cmd as 'uis.state', {}), cmd).rejects.toMatchObject({ code: 'E-BRIDGE-REJECTED' })
    }
    expect(helper.cmds()).toHaveLength(before)
  })

  it('AC-18107.3: 화면이 부른 명령에 조각이 오면 거절한다(환자 자료가 화면으로 새지 않는다)', async () => {
    const { door } = open(table({ 'uis.state': [{ type: 'chunk', seq: 0, data: '가짜 줄' }] }))
    await settle()
    await expect(door.call('uis.state', {})).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-18107.3: 코드 설정 저장은 payload 글자로 보내고 {saved:true}만 받는다', async () => {
    const { helper, door } = open(table({ 'uis.erp.codes.save': ok({ saved: true }) }))
    await settle()
    const codes = { v: 1, counts: {}, sales: {}, etcNames: { etc1: '', etc2: '', etc3: '', etc4: '' } } as const
    await expect(door.saveCodes(codes)).resolves.toEqual({ saved: true })
    expect(helper.last().sent.at(-1)!.args).toEqual({ payload: JSON.stringify({ codes }) })
  })
})

describe('REQ-18107 Worker 포트', () => {
  it('AC-18107.3: 환자 자료 답은 포트로만 간다 — 조각 → 끝, 순서가 어긋나면 오류', async () => {
    const { door } = open(
      table({
        'uis.store.load': [
          { type: 'chunk', seq: 0, data: '{"data":' },
          { type: 'chunk', seq: 1, data: 'null}' },
          { type: 'end', count: 2, bytes: 13, sha256: SHA },
        ],
        'uis.pull.next': [{ type: 'chunk', seq: 1, data: 'x' }],
      }),
    )
    await settle()
    const w = worker()
    door.attach(w)
    w.port().postMessage({ type: 'ask', ticket: 7, cmd: 'uis.store.load', args: { name: 'index' } })
    await vi.waitFor(() => expect(w.got).toHaveLength(3))
    expect(w.got).toEqual([
      { type: 'chunk', ticket: 7, seq: 0, data: '{"data":' },
      { type: 'chunk', ticket: 7, seq: 1, data: 'null}' },
      { type: 'end', ticket: 7, count: 2, bytes: 13, sha256: SHA },
    ])
    w.got.length = 0
    w.port().postMessage({ type: 'ask', ticket: 'n', cmd: 'uis.pull.next', args: { pull: 'c'.repeat(32) } })
    await vi.waitFor(() => expect(w.got).toEqual([{ type: 'error', ticket: 'n', code: 'E-BRIDGE-BAD-REPLY' }]))
  })

  it('AC-18107.3: 숫자 답 · 보내기 답 · 오류 번호도 표(ticket)를 붙여 간다', async () => {
    const { helper, door } = open(
      table({ 'uis.pull.start': ok({ pull: 'c'.repeat(32) }), 'uis.store.save': ok({ saved: true }), 'uis.pull.rx': bad('E-AUTO-PIPE-BAD') }),
    )
    await settle()
    const w = worker()
    door.attach(w)
    w.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.pull.start', args: {} })
    w.port().postMessage({ type: 'ask', ticket: 2, cmd: 'uis.store.save', payload: '{"name":"index","part":0,"parts":1,"data":""}' })
    w.port().postMessage({ type: 'ask', ticket: 3, cmd: 'uis.pull.rx', args: { pull: 'c'.repeat(32), from: '2026-12-01', to: '2026-12-02' } })
    await vi.waitFor(() => expect(w.got).toHaveLength(3))
    expect(w.got).toEqual([
      { type: 'result', ticket: 1, data: { pull: 'c'.repeat(32) } },
      { type: 'result', ticket: 2, data: { saved: true } },
      { type: 'error', ticket: 3, code: 'E-AUTO-PIPE-BAD' },
    ])
    expect(helper.last().sent.find((e) => e.cmd === 'uis.store.save')!.args).toEqual({ payload: '{"name":"index","part":0,"parts":1,"data":""}' })
  })

  it.each([
    { type: 'ask', ticket: 1, cmd: 'hello', args: {} },
    { type: 'ask', ticket: 1, cmd: 'uis.pair', args: { clinic: CLINIC } },
    { type: 'ask', ticket: 1, cmd: 'nope', args: {} },
    { type: 'ask', ticket: 1, cmd: 'uis.store.save', args: {} },
    { type: 'ask', ticket: 1, cmd: 'uis.pull.next' },
  ])('AC-18107.3: Worker의 잘못된 부탁(%j)은 도우미에 가지 않고 거절된다', async (ask) => {
    const { helper, door } = open()
    await settle()
    const before = helper.cmds().length
    const w = worker()
    door.attach(w)
    w.port().postMessage(ask)
    await vi.waitFor(() => expect(w.got).toEqual([{ type: 'error', ticket: 1, code: 'E-BRIDGE-REJECTED' }]))
    expect(helper.cmds()).toHaveLength(before)
  })

  it('AC-18107.3: Worker 둘을 붙여도 답이 섞이지 않고, 끊겼다 이어져도 같은 포트를 쓴다', async () => {
    const { helper, door } = open(table({ 'uis.store.list': ok({ items: [] }) }))
    await settle()
    const [a, b] = [worker(), worker()]
    door.attach(a)
    door.attach(b)
    a.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.store.list', args: {} })
    b.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.pull.next', args: { pull: 'c'.repeat(32) } })
    await vi.waitFor(() => expect(a.got).toEqual([{ type: 'result', ticket: 1, data: { items: [] } }]))
    expect(b.got).toEqual([])
    helper.last().drop()
    await vi.waitFor(() => expect(b.got).toEqual([{ type: 'error', ticket: 1, code: 'E-BRIDGE-DISCONNECTED' }]))
    await vi.advanceTimersByTimeAsync(3_000)
    b.port().postMessage({ type: 'ask', ticket: 2, cmd: 'uis.store.list', args: {} })
    await vi.waitFor(() => expect(b.got.at(-1)).toEqual({ type: 'result', ticket: 2, data: { items: [] } }))
  })

  it('AC-18105.3: 불러오던 Worker를 떼면(죽음) 그 불러오기를 도우미에 닫는다 — 이미 닫았거나 다른 Worker 것이면 보내지 않는다', async () => {
    const PULL = 'c'.repeat(32)
    const { helper, door } = open(table({ 'uis.pull.start': ok({ pull: PULL }), 'uis.pull.close': ok({}) }))
    await settle()
    const closes = () => helper.last().sent.filter((e) => e.cmd === 'uis.pull.close').map((e) => e.args)
    const [dead, other, done] = [worker(), worker(), worker()]
    const [detachDead, detachOther, detachDone] = [door.attach(dead), door.attach(other), door.attach(done)]
    dead.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.pull.start', args: {} })
    await vi.waitFor(() => expect(dead.got).toHaveLength(1))
    detachOther()
    await settle()
    expect(closes()).toEqual([])
    detachDead()
    await vi.waitFor(() => expect(closes()).toEqual([{ pull: PULL }]))
    done.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.pull.start', args: {} })
    await vi.waitFor(() => expect(done.got).toHaveLength(1))
    done.port().postMessage({ type: 'ask', ticket: 2, cmd: 'uis.pull.close', args: { pull: PULL } })
    await vi.waitFor(() => expect(done.got).toHaveLength(2))
    detachDone()
    await settle()
    expect(closes()).toHaveLength(2)
  })

  it('AC-18105.3: 불러오기를 여는 답이 오기 전에 떼도, 답이 오면 바로 닫는다', async () => {
    const PULL = 'd'.repeat(32)
    const { helper, door } = open(table({ 'uis.pull.start': 'hold', 'uis.pull.close': ok({}) }))
    await settle()
    const w = worker()
    const detach = door.attach(w)
    w.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.pull.start', args: {} })
    await vi.waitFor(() => expect(helper.cmds()).toContain('uis.pull.start'))
    detach()
    const asked = helper.last().sent.find((e) => e.cmd === 'uis.pull.start')!
    helper.last().reply({ v: 1, id: asked.id, type: 'result', data: { pull: PULL } })
    await vi.waitFor(() => expect(helper.last().sent.at(-1)).toMatchObject({ cmd: 'uis.pull.close', args: { pull: PULL } }))
    expect(w.got).toEqual([])
  })

  it('AC-18107.3: 뗀 Worker에는 더 보내지 않는다', async () => {
    const { helper, door } = open(table({ 'uis.store.list': 'hold' }))
    await settle()
    const w = worker()
    const detach = door.attach(w)
    w.port().postMessage({ type: 'ask', ticket: 1, cmd: 'uis.store.list', args: {} })
    await vi.waitFor(() => expect(helper.cmds()).toContain('uis.store.list'))
    detach()
    helper.last().drop()
    await settle()
    expect(w.got).toEqual([])
  })
})

describe('오류 번호 줄이기', () => {
  it.each([
    ['E-AUTO-UIS-SCREEN-MENU', 'E-AUTO-UIS-SCREEN'],
    ['E-AUTO-UIS-SAVE-FILE', 'E-AUTO-UIS-SAVE'],
    ['E-AUTO-BUSY', 'E-AUTO-BUSY'],
    ['E-BRIDGE-DISCONNECTED', 'E-BRIDGE-DISCONNECTED'],
    ['E-AUTO-PULL-ROW', 'E-UIS-PULL'],
    ['이상한 글', 'E-UIS-PULL'],
  ])('AC-18107.1: %s → %s', (from, to) => {
    expect(uisErrorOf(from)).toBe(to)
  })
})

describe('REQ-20002 폰을 이어 주는 쪽의 통로(clinic: null)', () => {
  const HOST = { window: false, do: [] }
  const SAY: UisArgs['phone.hostSay'] = { login: 'needed', say: { v: 1, devices: [], wait: false, adding: false, run: null, erp: null, working: false, code: null } }

  it('AC-20002.3: 병원을 모르는 채 hello만 하고 ready다. 로그인 소식은 짝 앞에도 보낸다', async () => {
    const { helper, door } = open(table({ 'phone.hostSay': ok(HOST) }), { clinic: null })
    await settle()
    expect(door.state()).toBe('ready')
    expect(helper.cmds()).toEqual(['hello'])
    await expect(door.call('phone.hostSay', SAY)).resolves.toEqual(HOST)
  })

  it('AC-20002.3: pair가 병원 확인이다. 다른 병원이면 번호로 끝나고 통로는 그대로라 까닭을 알릴 수 있다', async () => {
    const { helper, door } = open(table({ 'uis.pair': bad('E-UIS-OTHER-CLINIC'), 'phone.hostSay': ok(HOST) }), { clinic: null })
    await settle()
    await expect(door.pair(CLINIC)).rejects.toMatchObject({ code: 'E-UIS-OTHER-CLINIC' })
    expect(door.state()).toBe('ready')
    await expect(door.call('phone.hostSay', SAY)).resolves.toEqual(HOST)
    helper.script(table())
    await expect(door.pair(CLINIC)).resolves.toBeUndefined()
    expect(helper.last().sent.filter((e) => e.cmd === 'uis.pair').map((e) => e.args)).toEqual([{ clinic: CLINIC }, { clinic: CLINIC }])
  })

  it('AC-20002.1: 끊기면 스스로 다시 붙는다(짝은 부르는 쪽이 다시 맺는다)', async () => {
    const { helper, door } = open(table(), { clinic: null })
    await settle()
    helper.last().drop()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(door.state()).toBe('ready')
    expect(helper.last().sent.map((e) => e.cmd)).toEqual(['hello'])
  })
})
