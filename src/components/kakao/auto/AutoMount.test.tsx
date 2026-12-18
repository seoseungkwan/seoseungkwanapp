// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RoleProvider } from '@/components/shell/role'
import { ViewingProvider } from '@/components/shell/viewing'
import { BridgeError } from '@/lib/bridge/protocol'
import type { KakaoClaim } from '@/lib/storage/kakao'
import type { KakaoMsg, KakaoSettings } from '@/types/kakao'
import type { KakaoScreenMessage } from '@/workers/kakao/messages'
import { OFF_MS, START_MS, TICK_MS, TURN_MS } from './autoLoop'
import { KakaoAuto } from './KakaoAuto'

// 앱 틀 부품 KakaoAuto(spec kakao-alimtalk AC-11312.5 · AC-11311.1 · AC-11312.3, design.md 3-4, TASK-15). 아무것도 그리지 않는다.
// 저장 층 · 병원 정보 · 통로 입구(connectScreenBridge) · Worker만 가짜로 두고 진짜 잇기를 본다(한 차례 판단은 kakaoAuto.test.ts).
// 진짜 Supabase · 도우미 · 솔라피에 붙지 않는다. 이름 · 차트번호 · 꼬리표는 모두 지어낸 것이다

const storage = vi.hoisted(() => ({ tickKakao: vi.fn(), listKakaoDue: vi.fn(), loadKakao: vi.fn(), claim: vi.fn(), report: vi.fn() }))
vi.mock('@/lib/storage/kakao', () => storage)
const clinic = vi.hoisted(() => ({ loadClinicProfile: vi.fn(), loadSignup: vi.fn() }))
vi.mock('@/lib/storage/clinicProfile', () => clinic)
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ fake: 'client' }) }))
const sink = vi.hoisted(() => ({ connectScreenBridge: vi.fn() }))
vi.mock('@/lib/bridge/workerSink', () => sink)

const PC = '00112233445566aa'
const NOW = new Date('2026-12-14T20:00:30+09:00')
const ID = '00000000-0000-4000-8000-000000000001'
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'me',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: PC,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  liveDay: null,
  channelId: null,
  channelName: null,
}
const MSG: KakaoMsg = {
  id: ID,
  person: 'c:1042',
  chart: '1042',
  name: '김하늘',
  day: '2026-12-15',
  stage: 'pre',
  start: 600,
  kinds: '도수',
  template: 'pre',
  dueAt: '2026-12-14T11:00:00+00:00',
  state: 'wait',
  why: null,
  type: null,
  code: null,
  doneAt: null,
  apptId: null,
}
const CLAIM: KakaoClaim = { msg: { ...MSG, state: 'going' }, body: '{환자명}님, {병원명}입니다. {병원전화}', solapiId: null, talk: null }
const REPLY: Record<string, unknown> = {
  status: { do: 'status', linked: true, pcTag: PC, sender: '051-***-0000', test: '010-****-0000', sentToday: 0 },
  send: { do: 'send', sent: true, arrived: false, type: 'LMS', code: null },
  talk: { do: 'talk', sent: true, arrived: true, type: 'ATA', code: null },
}
/** 이 PC 도우미의 판 */
let version = '0.21.0'

/** 가짜 Worker: 화면이 넘긴 스트림 표를 받으면 그 일의 답을 준다(reply가 거짓이면 죽은 Worker) */
class FakeWorker extends EventTarget {
  static made: FakeWorker[] = []
  static broken = false
  got: KakaoScreenMessage[] = []
  terminate = vi.fn()
  constructor(
    readonly url: URL | string,
    readonly options?: unknown,
  ) {
    super()
    FakeWorker.made.push(this)
  }
  postMessage(message: KakaoScreenMessage) {
    this.got.push(message)
    queueMicrotask(() => {
      if (FakeWorker.broken) this.dispatchEvent(new Event('error', { cancelable: true }))
      else this.dispatchEvent(new MessageEvent('message', { data: { type: 'kakao', ticket: message.ticket, ok: true, reply: REPLY[message.do] } }))
    })
  }
}

const runtime = { connect: vi.fn() }
const stream = vi.fn()
const close = vi.fn()
let cookie = ''

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  cookie = ''
  version = '0.21.0'
  FakeWorker.made = []
  FakeWorker.broken = false
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => cookie, set: () => {} })
  vi.stubGlobal('chrome', { runtime })
  vi.stubGlobal('Worker', FakeWorker)
  storage.tickKakao.mockResolvedValue(SETTINGS)
  storage.listKakaoDue.mockResolvedValueOnce([MSG]).mockResolvedValue([])
  storage.loadKakao.mockResolvedValue({ settings: SETTINGS, templates: [{ id: 'pre', talk: null }] })
  storage.claim.mockResolvedValueOnce(CLAIM).mockResolvedValue(null)
  storage.report.mockResolvedValue(true)
  clinic.loadClinicProfile.mockResolvedValue({ displayName: '가나정형외과의원', phone: '0510000000' })
  clinic.loadSignup.mockResolvedValue({ name: '가입 이름', phone: null })
  let streams = 0
  stream.mockImplementation(async () => ({ id: `s${++streams}`, count: 1 }))
  sink.connectScreenBridge.mockImplementation(() => ({
    hello: vi.fn(async () => ({ state: 'ready', helperVersion: version, helperUpdateAvailable: false })),
    call: vi.fn(),
    stream,
    close,
  }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

describe('KakaoAuto', () => {
  it.each([
    ['원장', false],
    ['데스크', true],
  ])('AC-11312.5: %s 화면에서 같은 일을 한다 — 차지 → 도우미(contact.targets kind kakao) → 적기, 그리고 아무것도 그리지 않는다', async (_, desk) => {
    const { container } = render(
      desk ? (
        <RoleProvider desk>
          <KakaoAuto />
        </RoleProvider>
      ) : (
        <KakaoAuto />
      ),
    )
    await pass(START_MS)
    expect(storage.listKakaoDue).toHaveBeenCalledWith('2026-12-14')
    expect(storage.claim.mock.calls).toEqual([[PC], [PC]])
    const ask = (what: object) => ['contact.targets', { kind: 'kakao', from: '2026-12-14', to: '2026-12-14', ask: what }]
    expect(stream.mock.calls).toEqual([
      ask({ do: 'status' }),
      ask({ do: 'send', id: ID, text: '{환자명}님, 가나정형외과의원입니다. 051-000-0000', name: '김하늘' }),
    ])
    expect(storage.report).toHaveBeenCalledExactlyOnceWith(ID, PC, { sent: true, arrived: false, type: 'LMS', code: null })
    expect(storage.tickKakao.mock.calls).toEqual([[null], [PC]])
    // 새 kakao Worker 하나를 통로와 함께 만들고 함께 닫는다. 크롬 묻는 창은 띄우지 않는다
    expect(FakeWorker.made).toHaveLength(1)
    const [worker] = FakeWorker.made
    expect(String(worker!.url)).toMatch(/\/src\/workers\/kakao\.worker\.ts(\?|$)/)
    expect(worker!.options).toEqual({ type: 'module' })
    // 뒤에서 도는 일이라 '다른 창'이면 다시 붙지 않는다(specs/bridge-busy AC-16102.3)
    expect(sink.connectScreenBridge).toHaveBeenCalledExactlyOnceWith({ runtime, worker, allowPrompt: false, retryBusy: false })
    expect(worker!.got).toEqual([
      { type: 'kakao', ticket: 1, do: 'status', targets: { id: 's1' } },
      { type: 'kakao', ticket: 2, do: 'send', targets: { id: 's2' } },
    ])
    expect(close).toHaveBeenCalledTimes(1)
    expect(worker!.terminate).toHaveBeenCalledTimes(1)
    expect(container.innerHTML).toBe('')
  })

  it('AC-11326.2: 이은 문구의 줄은 카톡(talk)으로 보내고 ATA로 적는다. 이은 문구가 있는데 도우미가 0.23.0보다 낮으면 차지하지 않는다', async () => {
    const talk = { channelId: 'KA01PF_fake', vars: { 이름: '환자명' }, title: null, sub: null }
    storage.loadKakao.mockResolvedValue({ settings: SETTINGS, templates: [{ id: 'pre', talk: null }, { id: 'fu', talk }] })
    storage.claim.mockReset().mockResolvedValueOnce({ ...CLAIM, solapiId: 'KA01TP_fake', talk }).mockResolvedValue(null)
    storage.listKakaoDue.mockReset().mockResolvedValue([MSG])
    const low = render(<KakaoAuto />)
    await pass(START_MS)
    expect(storage.claim).not.toHaveBeenCalled()
    low.unmount()
    version = '0.23.0'
    render(<KakaoAuto />)
    await pass(START_MS)
    expect(stream.mock.calls.at(-1)).toEqual([
      'contact.targets',
      { kind: 'kakao', from: '2026-12-14', to: '2026-12-14', ask: { do: 'talk', id: ID, channel: 'KA01PF_fake', template: 'KA01TP_fake', vars: [['이름', '{환자명}']], name: '김하늘' } },
    ])
    expect(storage.report).toHaveBeenCalledExactlyOnceWith(ID, PC, { sent: true, arrived: true, type: 'ATA', code: null })
  })

  it('AC-11312.5: 시각이 안 된 줄 · 보내지 않기 줄만 있으면 차지하지 않는다', async () => {
    storage.listKakaoDue.mockReset().mockResolvedValue([
      { ...MSG, dueAt: '2026-12-14T11:30:00+00:00' },
      { ...MSG, state: 'skip' },
      { ...MSG, state: 'going' },
    ])
    render(<KakaoAuto />)
    await pass(START_MS)
    expect(storage.claim).not.toHaveBeenCalled()
  })

  it('AC-11312.5: 표시 이름이 없으면 가입 이름을 쓰고, 병원 정보를 못 읽거나 이름이 없으면 차지하지 않는다', async () => {
    clinic.loadClinicProfile.mockResolvedValue(null)
    const { unmount } = render(<KakaoAuto />)
    await pass(START_MS)
    expect(JSON.stringify(stream.mock.calls[1])).toContain('{환자명}님, 가입 이름입니다. ')
    unmount()
    for (const [profile, signup] of [
      ['failed', { name: '가입 이름', phone: null }],
      [null, null],
    ]) {
      storage.claim.mockReset().mockResolvedValue(CLAIM)
      storage.listKakaoDue.mockReset().mockResolvedValue([MSG])
      clinic.loadClinicProfile.mockResolvedValue(profile)
      clinic.loadSignup.mockResolvedValue(signup)
      const view = render(<KakaoAuto />)
      await pass(START_MS)
      expect(storage.claim).not.toHaveBeenCalled()
      view.unmount()
    }
  })

  it('AC-11312.5: 통로가 거절하거나 Worker가 죽으면 결과를 적지 않고 조용히 닫는다', async () => {
    stream.mockImplementation(async (_cmd: string, { ask }: { ask: { do: string } }) => {
      if (ask.do === 'send') throw new BridgeError('E-BRIDGE-DISCONNECTED')
      return { id: 's1', count: 1 }
    })
    const first = render(<KakaoAuto />)
    await pass(START_MS)
    expect(storage.claim).toHaveBeenCalledTimes(1)
    first.unmount()

    FakeWorker.broken = true
    storage.claim.mockReset().mockResolvedValue(CLAIM)
    storage.listKakaoDue.mockReset().mockResolvedValue([MSG])
    const { container } = render(<KakaoAuto />)
    await pass(START_MS)
    expect(storage.claim).not.toHaveBeenCalled()
    expect(storage.report).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledTimes(2)
    expect(FakeWorker.made.every((worker) => worker.terminate.mock.calls.length === 1)).toBe(true)
    expect(container.innerHTML).toBe('')
  })

  it('AC-11312.5: 보는 중(앱 틀 안 · 보기 쿠키만 있을 때 둘 다)에는 설정도 읽지 않는다', async () => {
    const { unmount } = render(
      <ViewingProvider viewing={{ hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라의원' }}>
        <KakaoAuto />
      </ViewingProvider>,
    )
    await pass(START_MS + TICK_MS)
    unmount()
    cookie = 'ssk_view=33333333-3333-4333-8333-333333333333'
    render(<KakaoAuto />)
    await pass(START_MS + TICK_MS)
    expect(storage.tickKakao).not.toHaveBeenCalled()
    expect(FakeWorker.made).toHaveLength(0)
  })

  it('AC-11311.1: 기록만 · 안 켠 의원은 Worker와 통로를 만들지 않고, 안 켠 의원은 30분에 한 번만 읽는다', async () => {
    storage.tickKakao.mockResolvedValue({ ...SETTINGS, mode: 'rec' })
    const first = render(<KakaoAuto />)
    await pass(START_MS + TICK_MS)
    expect(storage.tickKakao).toHaveBeenCalledTimes(2)
    first.unmount()
    storage.tickKakao.mockReset().mockResolvedValue(null)
    render(<KakaoAuto />)
    await pass(START_MS + OFF_MS - TURN_MS)
    expect(storage.tickKakao).toHaveBeenCalledTimes(1)
    expect(storage.listKakaoDue).not.toHaveBeenCalled()
    expect(clinic.loadClinicProfile).not.toHaveBeenCalled()
    expect(FakeWorker.made).toHaveLength(0)
    expect(sink.connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-11311.1: 비트 PC가 아니어도(확장 · 바로 잇기 허용 없음) 5분마다 시각이 된 줄 처리는 부르고, 떠나면 멈춘다', async () => {
    vi.stubGlobal('chrome', undefined)
    const { unmount } = render(<KakaoAuto />)
    await pass(START_MS + TICK_MS)
    expect(storage.tickKakao.mock.calls).toEqual([[null], [null]])
    expect(sink.connectScreenBridge).not.toHaveBeenCalled()
    unmount()
    await pass(OFF_MS)
    expect(storage.tickKakao).toHaveBeenCalledTimes(2)
  })
})
