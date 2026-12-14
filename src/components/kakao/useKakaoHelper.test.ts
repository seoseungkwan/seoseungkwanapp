// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBridge } from '@/components/claim/useBridge'
import { BridgeError } from '@/lib/bridge/protocol'
import type { BridgeState } from '@/types/bridge'
import type { KakaoAsk, KakaoReply } from '@/types/kakao'
import type { KakaoScreenMessage, KakaoWorkerMessage } from '@/workers/kakao/messages'
import { useKakaoHelper, useKakaoHelperOn, useKakaoWorker, type KakaoBridge, type KakaoWorkerHandle } from './useKakaoHelper'

// 카톡알림 화면의 도우미 통로(spec kakao-alimtalk design.md 3-4 · 3-5, TASK-10). 통로(useBridge) · Worker는 흉내 낸다.
// 화면은 스트림을 열어 {id} · 오류 번호만 Worker에 넘기고, 같은 표 번호(ticket)의 답만 받는다. 이름 · 차트번호 · 번호는 모두 지어낸 것이다

vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))

class FakeWorker implements KakaoWorkerHandle {
  posted: KakaoScreenMessage[] = []
  private listeners = new Map<string, Set<(event: Event) => void>>()
  postMessage(message: unknown) {
    this.posted.push(message as KakaoScreenMessage)
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(listener)
  }
  removeEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.get(type)?.delete(listener)
  }
  async emit(event: Event) {
    await act(async () => {
      for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener(event)
      await Promise.resolve()
    })
  }
  reply(message: KakaoWorkerMessage) {
    return this.emit(new MessageEvent('message', { data: message }))
  }
}

const stream = vi.fn()
function link(state: BridgeState, helperVersion?: string) {
  vi.mocked(useBridge).mockReturnValue({ state, hello: helperVersion ? { state, helperVersion } : null, stream } as never)
}

const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
const STATUS: KakaoReply = { do: 'status', linked: true, pcTag: '00112233445566aa', sender: '051-***-0000', test: '010-****-1234', sentToday: 1 }
const TODAY = { kind: 'kakao', from: '2026-12-14', to: '2026-12-14' }
const asks = () => stream.mock.calls.map(([, args]) => (args as { ask: KakaoAsk }).ask)
const people = () => asks().filter((ask) => ask.do === 'people')
const APPT = '00000000-0000-4000-8000-000000000a01'
const APPT2 = '00000000-0000-4000-8000-000000000a02'

async function setup() {
  const worker = new FakeWorker()
  const hook = renderHook(() => useKakaoHelper(worker))
  await flush()
  return { worker, hook }
}
/** 그 일(do)을 물은 마지막 표 번호 */
const ticketOf = (worker: FakeWorker, what: string) => worker.posted.filter((m) => m.do === what).at(-1)!.ticket

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T14:20:00+09:00'))
  stream.mockReset()
  vi.mocked(useBridge).mockClear()
  let n = 0
  stream.mockImplementation(async () => ({ id: `s${++n}`, count: 1 }))
  link('ready', '0.21.0')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('AC-11315.3 비트 PC 판정 — 도우미 0.21.0 이상과 이어졌을 때만', () => {
  it.each([
    ['ready', '0.21.0', true],
    ['ready', '0.22.1', true],
    ['ready', '0.20.1', false],
    ['ready', undefined, false],
    ['connecting', '0.21.0', false],
    ['no-extension', undefined, false],
    ['update-helper', '0.21.0', false],
  ] as const)('AC-11315.3: 통로 %s · 도우미 %s → 비트 PC %s', async (state, version, bit) => {
    link(state, version)
    const { hook } = await setup()
    expect(hook.result.current.bit).toBe(bit)
  })

  it('AC-11315.3: 도우미가 0.21.0보다 낮으면 아무것도 묻지 않고(열쇠 상태도) 바로 E-HELPER-OLD로 끝난다. 가린 번호도 없다', async () => {
    link('ready', '0.20.1')
    const { worker, hook } = await setup()
    await act(async () => {
      expect(await hook.result.current.ask({ do: 'ping' })).toEqual({ ok: false, code: 'E-HELPER-OLD' })
      hook.result.current.look([{ chart: '1042', apptId: null }])
    })
    expect(stream).not.toHaveBeenCalled()
    expect(worker.posted).toEqual([])
    expect(hook.result.current.phones).toBeNull()
    expect(hook.result.current.link).toBeNull()
  })

  it('AC-11315.3: 도우미와 이어지지 않았으면 묻지 않고 E-BRIDGE-DISCONNECTED다', async () => {
    link('no-extension')
    const { hook } = await setup()
    await act(async () => expect(await hook.result.current.ask({ do: 'status' })).toEqual({ ok: false, code: 'E-BRIDGE-DISCONNECTED' }))
    expect(stream).not.toHaveBeenCalled()
  })
})

describe('AC-11315.1 묻기 — contact.targets kind kakao, 표 번호로 답 맞추기', () => {
  it('AC-11315.1: 이어지면 열쇠 상태를 한 번 묻고(from · to = 한국 오늘) Worker에는 {id}와 표 번호만 간다. 답은 link다', async () => {
    const { worker, hook } = await setup()
    expect(stream).toHaveBeenCalledExactlyOnceWith('contact.targets', { ...TODAY, ask: { do: 'status' } })
    expect(worker.posted).toEqual([{ type: 'kakao', ticket: expect.any(Number), do: 'status', targets: { id: 's1' } }])
    expect(Number.isInteger(worker.posted[0]!.ticket)).toBe(true)
    await worker.reply({ type: 'kakao', ticket: worker.posted[0]!.ticket, ok: true, reply: STATUS })
    const { linked, pcTag, sender, test, sentToday } = STATUS as Extract<KakaoReply, { do: 'status' }>
    expect(hook.result.current.link).toEqual({ linked, pcTag, sender, test, sentToday })
  })

  it('AC-11315.4: 답 차례가 바뀌어도 자기 표 번호의 답을 받고, 물은 것(신환 번호 · 보낼 글)은 Worker에 싣지 않는다', async () => {
    const { worker, hook } = await setup()
    const ping = hook.result.current.ask({ do: 'ping' })
    const keep = hook.result.current.ask({ do: 'keep', appt: APPT, phone: null })
    await flush()
    const [a, b] = [ticketOf(worker, 'ping'), ticketOf(worker, 'keep')]
    expect(a).not.toBe(b)
    expect(JSON.stringify(worker.posted)).not.toContain(APPT)
    await worker.reply({ type: 'kakao', ticket: b, ok: true, reply: { do: 'keep', ok: true } })
    await worker.reply({ type: 'kakao', ticket: a, ok: true, reply: { do: 'ping', ok: false, code: 'E-KAKAO-KEY' } })
    expect(await keep).toEqual({ ok: true, reply: { do: 'keep', ok: true } })
    expect(await ping).toEqual({ ok: true, reply: { do: 'ping', ok: false, code: 'E-KAKAO-KEY' } })
  })

  it('AC-11315.4: 스트림이 거절되면 그 오류 번호를, 번호 없는 오류면 E-BRIDGE-REJECTED를 Worker에 싣는다(오류 글은 싣지 않음). Worker의 실패 답은 번호만이다', async () => {
    const { worker, hook } = await setup()
    stream.mockRejectedValueOnce(new BridgeError('E-HELPER-BAD-MESSAGE')).mockRejectedValueOnce(new Error('비밀 글'))
    const first = hook.result.current.ask({ do: 'ping' })
    await flush()
    expect(worker.posted.at(-1)!.targets).toEqual({ code: 'E-HELPER-BAD-MESSAGE' })
    await worker.reply({ type: 'kakao', ticket: worker.posted.at(-1)!.ticket, ok: false, code: 'E-HELPER-BAD-MESSAGE' })
    expect(await first).toEqual({ ok: false, code: 'E-HELPER-BAD-MESSAGE' })
    void hook.result.current.ask({ do: 'ping' })
    await flush()
    expect(worker.posted.at(-1)!.targets).toEqual({ code: 'E-BRIDGE-REJECTED' })
  })

  it.each(['error', 'messageerror'])('AC-11315.4: Worker가 %s로 멈추면 기다리던 물음이 모두 E-ANALYZE-FAILED로 끝난다', async (type) => {
    const { worker, hook } = await setup()
    const all = [hook.result.current.ask({ do: 'ping' }), hook.result.current.ask({ do: 'keep', appt: APPT, phone: null })]
    await flush()
    const event = new Event(type, { cancelable: true })
    await worker.emit(event)
    expect(event.defaultPrevented).toBe(true)
    expect(await Promise.all(all)).toEqual([
      { ok: false, code: 'E-ANALYZE-FAILED' },
      { ok: false, code: 'E-ANALYZE-FAILED' },
    ])
  })

  it('AC-11315.4: Worker를 못 불러온(error) 뒤에 물으면 묻지 않고 바로 E-ANALYZE-FAILED다(끝없이 기다리지 않는다)', async () => {
    const { worker, hook } = await setup()
    await worker.emit(new Event('error', { cancelable: true }))
    stream.mockClear()
    await act(async () => expect(await hook.result.current.ask({ do: 'ping' })).toEqual({ ok: false, code: 'E-ANALYZE-FAILED' }))
    expect(stream).not.toHaveBeenCalled()
  })

  it('AC-11315.4: 화면을 떠나면 기다리던 물음은 실패로 끝난다', async () => {
    const { hook } = await setup()
    const wait = hook.result.current.ask({ do: 'ping' })
    await flush()
    hook.unmount()
    expect(await wait).toEqual({ ok: false, code: 'E-ANALYZE-FAILED' })
  })

  it('AC-11308.1: 열쇠 넣기(link)의 답도 link로 남는다', async () => {
    const { worker, hook } = await setup()
    const linking = hook.result.current.ask({ do: 'link' })
    await flush()
    const reply: KakaoReply = { ...(STATUS as Extract<KakaoReply, { do: 'status' }>), do: 'link', saved: true, sentToday: 0 }
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'link'), ok: true, reply })
    expect(await linking).toEqual({ ok: true, reply })
    expect(hook.result.current.link).toEqual({ linked: true, pcTag: '00112233445566aa', sender: '051-***-0000', test: '010-****-1234', sentToday: 0 })
  })
})

describe('AC-11301.5 환자 탭이 쥔 통로를 함께 쓰기(useKakaoHelperOn)', () => {
  const LINK = { state: 'ready', hello: { state: 'ready', helperVersion: '0.21.0' }, stream } as unknown as KakaoBridge
  async function shared(link: KakaoBridge = LINK, worker = new FakeWorker()) {
    const hook = renderHook((props: KakaoBridge) => useKakaoHelperOn(props, worker), { initialProps: link })
    await flush()
    return { worker, hook }
  }

  it('AC-11301.5: 받은 통로로 묻고 받은 Worker로 답을 받는다. 자기 통로(useBridge)는 열지 않는다', async () => {
    const { worker, hook } = await shared()
    expect(useBridge).not.toHaveBeenCalled()
    expect(hook.result.current.bit).toBe(true)
    expect(stream).toHaveBeenCalledExactlyOnceWith('contact.targets', { ...TODAY, ask: { do: 'status' } })
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'status'), ok: true, reply: STATUS })
    expect(hook.result.current.link).toMatchObject({ linked: true, sentToday: 1 })
  })

  it('AC-11301.5: 환자 Worker의 다른 답(표 번호가 같은 것 포함)은 그냥 지나치고, 물음은 자기 답이 올 때까지 기다린다', async () => {
    const { worker, hook } = await shared()
    const done = vi.fn()
    const ping = hook.result.current.ask({ do: 'ping' })
    void ping.then(done)
    await flush()
    const ticket = ticketOf(worker, 'ping')
    for (const other of [
      { type: 'views', followup: null, recall: null, codes: {}, counts: null },
      { type: 'marked', key: 'v|r|20261103|1042', ok: true, counts: null },
      { type: 'excel', ticket, ok: false, code: 'E-PATIENTS-EXCEL' },
    ]) {
      await worker.emit(new MessageEvent('message', { data: other }))
    }
    expect(done).not.toHaveBeenCalled()
    await worker.reply({ type: 'kakao', ticket, ok: true, reply: { do: 'ping', ok: true, code: null } as KakaoReply })
    expect(await ping).toEqual({ ok: true, reply: { do: 'ping', ok: true, code: null } })
  })

  it('AC-11301.5: 떠났다 다시 열어도(환자 Worker는 그대로) 표 번호가 겹치지 않아 앞 화면의 늦은 답을 받지 않는다', async () => {
    const { worker, hook } = await shared()
    const before = worker.posted.map((m) => m.ticket)
    hook.unmount()
    const again = await shared(LINK, worker)
    const now = worker.posted.slice(before.length).map((m) => m.ticket)
    expect(now).toHaveLength(1)
    expect(before).not.toContain(now[0])
    await worker.reply({ type: 'kakao', ticket: before[0]!, ok: true, reply: STATUS })
    expect(again.hook.result.current.link).toBeNull()
  })

  it('AC-11301.5: 통로가 나중에 이어지면 그때 열쇠 상태를 묻는다. 이어지지 않은 동안은 비트 PC가 아니다', async () => {
    const { hook } = await shared({ ...LINK, state: 'no-extension', hello: null })
    expect(hook.result.current).toMatchObject({ bit: false, link: null, phones: null })
    expect(stream).not.toHaveBeenCalled()
    hook.rerender(LINK)
    await flush()
    expect(hook.result.current.bit).toBe(true)
    expect(asks()).toEqual([{ do: 'status' }])
  })
})

describe('AC-11302.6 가린 번호 찾기(look) — 차트 100개씩, 이미 물은 것은 다시 묻지 않음', () => {
  const rows = (count: number) => Array.from({ length: count }, (_, i) => ({ chart: String(1000 + i), apptId: null }))

  it('AC-11302.6: 차트 250개는 100 · 100 · 50으로 나눠 차례로 묻고, 답이 오는 대로 쌓인다', async () => {
    const { worker, hook } = await setup()
    act(() => hook.result.current.look(rows(250)))
    for (const size of [100, 100, 50]) {
      await flush()
      const ask = people().at(-1) as Extract<KakaoAsk, { do: 'people' }>
      expect(ask.charts).toHaveLength(size)
      expect(ask.appts).toEqual([])
      const [chart] = ask.charts as [string]
      await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'people'), ok: true, reply: { do: 'people', people: [{ chart, name: '김○늘', mask: '010-****-1101', kind: 'm' }], kept: [] } })
    }
    expect(people()).toHaveLength(3)
    expect([...hook.result.current.phones!.people.keys()]).toEqual(['1000', '1100', '1200'])
  })

  it('AC-11302.6: 같은 줄을 다시 주면 묻지 않는다. 신환(차트번호 없음)은 예약 id로 이 PC에 넣은 번호를 묻고, 숫자가 아닌 차트번호는 묻지 않는다', async () => {
    const { worker, hook } = await setup()
    const list = [
      { chart: '1042', apptId: APPT2 },
      { chart: null, apptId: APPT },
      { chart: null, apptId: null },
      { chart: 'A-7', apptId: null },
      { chart: '1042', apptId: null },
    ]
    act(() => hook.result.current.look(list))
    await flush()
    expect(people()).toEqual([{ do: 'people', charts: ['1042'], appts: [APPT] }])
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'people'), ok: true, reply: { do: 'people', people: [], kept: [{ apptId: APPT, mask: '010-****-7777' }] } })
    expect(hook.result.current.phones!.kept.get(APPT)).toBe('010-****-7777')
    act(() => hook.result.current.look(list))
    await flush()
    expect(people()).toHaveLength(1)
  })

  it('AC-11302.6: 실패하면 다음에 줄을 줄 때 다시 묻는다', async () => {
    const { worker, hook } = await setup()
    act(() => hook.result.current.look(rows(1)))
    await flush()
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'people'), ok: false, code: 'E-HELPER-NO-BIT' })
    act(() => hook.result.current.look(rows(1)))
    await flush()
    expect(people()).toHaveLength(2)
  })

  it('AC-11302.6: 신환 번호를 넣으면(keep) 그 예약만 다시 물어 가린 번호가 보인다', async () => {
    const { worker, hook } = await setup()
    const keeping = hook.result.current.ask({ do: 'keep', appt: APPT, phone: null })
    await flush()
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'keep'), ok: true, reply: { do: 'keep', ok: true } })
    await keeping
    await flush()
    expect(people()).toEqual([{ do: 'people', charts: [], appts: [APPT] }])
  })

  it('AC-11302.6: 번호를 지우면(답에 그 예약이 없으면) 전에 보이던 가린 번호도 사라진다', async () => {
    const { worker, hook } = await setup()
    act(() => hook.result.current.look([{ chart: null, apptId: APPT }]))
    await flush()
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'people'), ok: true, reply: { do: 'people', people: [], kept: [{ apptId: APPT, mask: '010-****-7777' }] } })
    void hook.result.current.ask({ do: 'keep', appt: APPT, phone: null })
    await flush()
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'keep'), ok: true, reply: { do: 'keep', ok: true } })
    await flush()
    await worker.reply({ type: 'kakao', ticket: ticketOf(worker, 'people'), ok: true, reply: { do: 'people', people: [], kept: [] } })
    expect(hook.result.current.phones!.kept.has(APPT)).toBe(false)
  })
})

describe('AC-11315.4 useKakaoWorker — Worker 하나를 만들고 떠나면 끝낸다', () => {
  it('AC-11315.4: 처음 그릴 때는 null, 그 뒤 모듈 Worker 하나고 떠나면 terminate한다', () => {
    const terminate = vi.fn()
    const made = vi.fn()
    vi.stubGlobal(
      'Worker',
      class {
        constructor(url: URL, options: WorkerOptions) {
          made(String(url), options)
        }
        terminate = terminate
      },
    )
    const seen: unknown[] = []
    const hook = renderHook(() => {
      const worker = useKakaoWorker()
      seen.push(worker)
      return worker
    })
    expect(seen[0]).toBeNull()
    expect(hook.result.current).not.toBeNull()
    expect(made).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/workers\/kakao\.worker\.ts/), { type: 'module' })
    hook.unmount()
    expect(terminate).toHaveBeenCalledTimes(1)
  })
})

describe('AC-15003.5 환자에게 보내기는 도우미 0.25.0부터', () => {
  const PATIENT = { do: 'patient', id: '00000000-0000-4000-8000-000000000a01', chart: '1042', channel: 'KA01PF_fake', template: 'KA01TP_fake', vars: [['이름', '{환자명}']] } as const satisfies KakaoAsk

  it.each([
    ['0.25.0', true],
    ['0.26.0', true],
    ['0.24.0', false],
  ] as const)('AC-15003.5: 도우미 %s → patient %s', async (version, patient) => {
    link('ready', version)
    const { hook } = await setup()
    expect(hook.result.current).toMatchObject({ bit: true, patient })
  })

  it('AC-15003.5: 낮은 도우미에는 patient를 묻지 않고 E-HELPER-OLD다', async () => {
    link('ready', '0.24.0')
    const { hook } = await setup()
    stream.mockClear()
    await act(async () => expect(await hook.result.current.ask({ ...PATIENT, vars: [...PATIENT.vars] })).toEqual({ ok: false, code: 'E-HELPER-OLD' }))
    expect(stream).not.toHaveBeenCalled()
  })
})
