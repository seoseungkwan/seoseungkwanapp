// 총투여량(spec inv-bit-out TASK-3, REQ-17702 · AC-17702.1 · AC-17702.2): 통로가 도우미 판을 보고 revenue.days에 qty: true를 더하고,
// 답의 날 단위 처방 줄은 칸 넷 또는 다섯(다섯째 = 총투여량)만 받는다. 확장 길(가짜 Port)과 바로 잇기(가짜 웹소켓) 둘 다 본다.
// 자료(날짜 · 코드 · 숫자)는 모두 지어낸 값이다
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RevenueDayRow, RevenueDaysResult } from '@/types/revenue'
import type { ChromeRuntimeLike, ChunkSink, PortLike } from '@/types/bridge'
import { connectBridge } from './client'
import { BridgeError, checkResult } from './protocol'
import { isRevenueDays } from './revenueResult'
import { MIN_HELPER, QTY_HELPER } from './versions'

class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  private messageFns: ((m: unknown) => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: () => undefined }
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>)
  }
  disconnect() {}
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
  last() {
    return this.sent[this.sent.length - 1]
  }
}

// 가짜 웹소켓(client.test.ts와 같은 모양): 웹이 보낸 글을 모으고 창구의 열림 · 답을 흉내 낸다
class FakeSocket {
  static made: FakeSocket[] = []
  sent: string[] = []
  private isOpen = false
  onopen: ((event: unknown) => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: unknown) => void) | null = null
  constructor() {
    FakeSocket.made.push(this)
  }
  send(text: unknown) {
    if (!this.isOpen) throw new Error('InvalidStateError')
    this.sent.push(text as string)
  }
  close() {}
  open() {
    this.isOpen = true
    this.onopen?.({})
  }
  reply(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) })
  }
  last() {
    return JSON.parse(this.sent[this.sent.length - 1]) as Record<string, unknown>
  }
}

const SINK: ChunkSink = { chunk() {}, end() {}, abort() {} }
const PERIOD = { from: '2026-12-01', to: '2026-12-02' }

function extensionBridge() {
  const ports: FakePort[] = []
  const runtime: ChromeRuntimeLike = {
    connect() {
      const port = new FakePort()
      ports.push(port)
      return port
    },
  }
  let n = 0
  const bridge = connectBridge({ runtime, sink: SINK, newId: () => `req-${++n}` })
  return { bridge, port: ports[0] }
}

/** 확장 길로 그 판의 도우미와 hello를 마친 통로 */
async function readyExtension(helperVersion: string) {
  const t = extensionBridge()
  const hello = t.bridge.hello()
  t.port.reply({
    v: 1,
    id: t.port.last().id,
    type: 'result',
    data: { helperVersion, protocol: 1, extensionVersion: '0.6.0', extensionProtocol: 1 },
  })
  await expect(hello).resolves.toMatchObject({ state: 'ready', helperVersion })
  return t
}

/** 바로 잇기로 그 판의 도우미와 hello를 마친 통로 */
async function readyDirect(helperVersion: string) {
  FakeSocket.made = []
  vi.stubGlobal('WebSocket', FakeSocket)
  let n = 0
  const bridge = connectBridge({ runtime: undefined, sink: SINK, newId: () => `req-${++n}`, direct: 'granted' })
  const socket = FakeSocket.made[0]
  const hello = bridge.hello()
  socket.open()
  socket.reply({ v: 1, id: 'req-1', type: 'result', data: { helperVersion, protocol: 1, link: 'direct' } })
  await expect(hello).resolves.toMatchObject({ state: 'ready', helperVersion })
  return { bridge, socket }
}

const day = (date: string): RevenueDayRow => ({
  date,
  visits: 10,
  newPatients: 1,
  returnVisits: 9,
  total: 1000,
  insurer: 500,
  noncovered: 200,
  copay: 300,
  otherTotal: 0,
  cash: 100,
  card: 900,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
})

/** 12월 1~2일 답. dayCodes는 그대로 넣는다(모양 시험용) */
const answer = (dayCodes: unknown): Record<string, unknown> => ({ days: [day('2026-12-01'), day('2026-12-02')], codes: [], dayCodes })
const FIVE: RevenueDaysResult = {
  days: [day('2026-12-01'), day('2026-12-02')],
  codes: [],
  dayCodes: [
    ['2026-12-01', 'INJ01', 3, 9000, 0.6],
    ['2026-12-01', 'PAT02', 2, 4000, null],
    ['2026-12-02', 'INJ01', 1, null, 63.5],
  ],
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(BridgeError)
    return (e as BridgeError).code
  }
  throw new Error('거절되지 않았다')
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AC-17702.1 통로가 도우미 판을 보고 revenue.days에 qty: true를 더한다', () => {
  it.each([QTY_HELPER, '0.28.1', '0.30.0', '1.0.0'])('AC-17702.1 확장 길 · 도우미 %s(0.28.0 이상)면 args에 qty: true를 더해 보낸다', async (version) => {
    const t = await readyExtension(version)
    const args = { ...PERIOD }
    void t.bridge.call('revenue.days', args)
    expect(t.port.last()).toEqual({ v: 1, id: 'req-2', cmd: 'revenue.days', args: { from: '2026-12-01', to: '2026-12-02', qty: true } })
    // 부른 쪽의 인자 객체는 고치지 않는다
    expect(args).toEqual(PERIOD)
  })

  it.each(['0.27.0', '0.27.99', '0.9.30', MIN_HELPER])('AC-17702.1 확장 길 · 도우미 %s(0.28.0 미만)면 args를 그대로 보낸다(qty 열쇠 없음)', async (version) => {
    const t = await readyExtension(version)
    void t.bridge.call('revenue.days', PERIOD)
    const sent = t.port.last()
    expect(sent).toEqual({ v: 1, id: 'req-2', cmd: 'revenue.days', args: { from: '2026-12-01', to: '2026-12-02' } })
    expect(Object.hasOwn(sent.args as object, 'qty')).toBe(false)
  })

  it('AC-17702.1 바로 잇기 · 도우미 0.28.0이면 qty: true, 0.27.0이면 그대로다', async () => {
    const fresh = await readyDirect(QTY_HELPER)
    void fresh.bridge.call('revenue.days', PERIOD)
    expect(fresh.socket.last()).toEqual({ v: 1, id: 'req-2', cmd: 'revenue.days', args: { ...PERIOD, qty: true } })
    const old = await readyDirect('0.27.0')
    void old.bridge.call('revenue.days', PERIOD)
    expect(old.socket.last()).toEqual({ v: 1, id: 'req-2', cmd: 'revenue.days', args: PERIOD })
  })

  it('AC-17702.1 다른 명령(claim.dates · bit.check)에는 판이 높아도 qty를 더하지 않는다', async () => {
    const t = await readyExtension(QTY_HELPER)
    void t.bridge.call('claim.dates', PERIOD)
    expect(t.port.last().args).toEqual(PERIOD)
    void t.bridge.call('bit.check', {})
    expect(t.port.last().args).toEqual({})
  })

  it('AC-17702.1 다시 hello로 판이 바뀌면 그 뒤 부르기는 새 판을 따른다', async () => {
    const t = await readyExtension('0.27.0')
    const again = t.bridge.hello()
    t.port.reply({ v: 1, id: t.port.last().id, type: 'result', data: { helperVersion: QTY_HELPER, protocol: 1, extensionVersion: '0.6.0', extensionProtocol: 1 } })
    await again
    void t.bridge.call('revenue.days', PERIOD)
    expect(t.port.last().args).toEqual({ ...PERIOD, qty: true })
  })

  it('AC-17702.1 판이 0.28.0 이상일 때 칸 다섯인 답을 검사해 그대로 돌려준다', async () => {
    const t = await readyExtension(QTY_HELPER)
    const p = t.bridge.call('revenue.days', PERIOD)
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: FIVE })
    await expect(p).resolves.toEqual(FIVE)
  })

  it('AC-17702.1·AC-17702.2 다섯째 칸이 틀린 답은 통로가 E-BRIDGE-BAD-REPLY로 거절한다', async () => {
    const t = await readyExtension(QTY_HELPER)
    const p = t.bridge.call('revenue.days', PERIOD)
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: answer([['2026-12-01', 'INJ01', 3, 9000, -1]]) })
    expect(await codeOf(p)).toBe('E-BRIDGE-BAD-REPLY')
  })
})

describe('AC-17702.2 답 검사: dayCodes 줄은 칸 넷 또는 다섯', () => {
  it('AC-17702.2 칸 넷(옛 도우미 · qty 없이 부름)은 지금처럼 받는다', () => {
    expect(isRevenueDays(answer([['2026-12-01', 'INJ01', 3, 9000], ['2026-12-02', 'INJ01', 1, null]]))).toBe(true)
  })

  it.each([0, 0.2, 2.5, 63.5, 1234.567, 1_000_000_000, null])('AC-17702.2 다섯째 칸이 %j(null 또는 0 이상 10억 이하 유한한 수)면 받는다', (qty) => {
    expect(isRevenueDays(answer([['2026-12-01', 'INJ01', 3, 9000, qty]]))).toBe(true)
    expect(checkResult('revenue.days', answer([['2026-12-01', 'INJ01', 3, 9000, qty]]))).toBe(true)
  })

  it('AC-17702.2 칸 다섯인 줄 여럿(금액 null · 총투여량 null 섞임)을 받는다', () => {
    expect(isRevenueDays(FIVE)).toBe(true)
  })

  it.each([
    ['음수', -1],
    ['작은 음수', -0.001],
    ['10억 넘음', 1_000_000_000.5],
    ['NaN', Number.NaN],
    ['무한', Number.POSITIVE_INFINITY],
    ['글자 숫자', '3'],
    ['차트번호 글자', '900001'],
    ['참거짓', true],
    ['객체', {}],
    ['목록', []],
    ['undefined', undefined],
  ])('AC-17702.2 다섯째 칸이 %s면 거부한다', (_label, qty) => {
    expect(isRevenueDays(answer([['2026-12-01', 'INJ01', 3, 9000, qty]]))).toBe(false)
  })

  it.each([
    ['칸 여섯', ['2026-12-01', 'INJ01', 3, 9000, 1, 2]],
    ['칸 여섯(이름)', ['2026-12-01', 'INJ01', 3, 9000, 1, '가상환자01']],
    ['칸 셋', ['2026-12-01', 'INJ01', 3]],
  ])('AC-17702.2 줄 칸이 넷 · 다섯이 아니면(%s) 거부한다', (_label, row) => {
    expect(isRevenueDays(answer([row]))).toBe(false)
  })

  it('AC-17702.2 칸 다섯이어도 앞 넷 검사는 그대로다(날짜 · 코드 · 건수 · 금액)', () => {
    expect(isRevenueDays(answer([['2026-12-03', 'INJ01', 3, 9000, 1]]))).toBe(false)
    expect(isRevenueDays(answer([['2026-12-01', 'INJ 01', 3, 9000, 1]]))).toBe(false)
    expect(isRevenueDays(answer([['2026-12-01', 'INJ01', -3, 9000, 1]]))).toBe(false)
    expect(isRevenueDays(answer([['2026-12-01', 'INJ01', 3, 1.5, 1]]))).toBe(false)
    expect(isRevenueDays(answer([['2026-12-01', 'INJ01', 3, 9000, 1], ['2026-12-01', 'INJ01', 1, 10, 1]]))).toBe(false)
  })
})
