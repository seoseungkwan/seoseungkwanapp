// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { wantBackground } from '@/components/claim/bitLane'
import { PARK_IDLE_MS, useBridge } from '@/components/claim/useBridge'
import { BridgeError } from '@/lib/bridge/protocol'
import { listAppts, setApptAuto } from '@/lib/storage/calendar'
import { loadGcalState } from '@/lib/storage/gcal'
import type { BridgeState } from '@/types/bridge'
import type { ApptAuto, CalAppt } from '@/types/calendar'
import type { CalendarWorkerMessage } from '@/workers/calendar/messages'
import { DAYS_POLL_MS, daysRange, findQuery, PAST_POLL_MS, useCalendarWorker, type CalendarWorkerHandle } from './useCalendarWorker'

// 예약 탭 비트 흐름(spec clinic-calendar AC-5905.6·AC-5905.7·AC-5905.8, design.md '흐름'·'다시 읽기').
// 통로(useBridge)·Worker·저장 함수·시계는 흉내 낸다. 화면은 스트림을 열어 {id}·오류 번호만 Worker에 넘기고,
// 찾은 사람·도착 auto·비트 예약 칸·오류 번호만 받는다. 받은 auto는 setApptAuto로 서버에 적는다

// 사람 읽기 뒤 쉼 기준(PARK_IDLE_MS, AC-10039.10)만 진짜 값을 쓴다
vi.mock('@/components/claim/useBridge', async (importOriginal) => ({
  PARK_IDLE_MS: (await importOriginal<typeof import('@/components/claim/useBridge')>()).PARK_IDLE_MS,
  useBridge: vi.fn(),
}))
const CLIENT = vi.hoisted(() => ({ fake: 'client' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => CLIENT }))
vi.mock('@/lib/storage/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/calendar')>()),
  listAppts: vi.fn(),
  setApptAuto: vi.fn(),
}))
// 지난 예약 도착 채우기(AC-10039.8 시험만 씀): 다 채운 상태로 두어 부를 때마다 한 번씩 읽기만 센다
vi.mock('@/lib/storage/gcal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/gcal')>()),
  loadGcalState: vi.fn(),
  setArrivalProgress: vi.fn(),
}))

class FakeWorker implements CalendarWorkerHandle {
  posted: unknown[] = []
  private listeners = new Map<string, Set<(event: Event) => void>>()
  postMessage(message: unknown) {
    this.posted.push(message)
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(listener)
  }
  removeEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.get(type)?.delete(listener)
  }
  /** Worker가 멈춤(스크립트를 못 불러옴) */
  async fail() {
    await act(async () => {
      for (const listener of [...(this.listeners.get('error') ?? [])]) listener(new Event('error', { cancelable: true }))
    })
  }
  async reply(message: CalendarWorkerMessage) {
    await act(async () => {
      for (const listener of [...(this.listeners.get('message') ?? [])]) listener(new MessageEvent('message', { data: message }))
      await vi.advanceTimersByTimeAsync(0)
    })
  }
}

const stream = vi.fn()
function link(state: BridgeState, helperVersion?: string) {
  vi.mocked(useBridge).mockReturnValue({
    state,
    hello: helperVersion ? ({ state, helperVersion } as never) : null,
    helloError: null,
    helperUpdateAvailable: false,
    call: vi.fn(),
    stream,
    onProgress: vi.fn(),
    close: vi.fn(),
    retry: vi.fn(),
  } as never)
}

const appt = (id: string, over: Partial<CalAppt> = {}): CalAppt => ({
  id,
  day: '2026-11-17',
  start: 570,
  len: 30,
  name: '김○○',
  chart: '10231',
  staffId: 'ga',
  staffName: '한○○',
  staffMark: '가',
  kindId: 'dosu',
  kindName: '도수',
  memo: '허리',
  status: 'auto',
  auto: null,
  origDay: null,
  origStart: null,
  gEventId: null,
  gUpdated: null,
  gTitle: null,
  gColor: null,
  colorFrom: 'app',
  gKeepTitle: false,
  gMoved: false,
  gGone: false,
  gWait: null,
  gWaitAt: null,
  gNote: null,
  gFrom: null,
  gHow: null,
  createdAt: '2026-11-01T00:00:00+00:00',
  ...over,
})
const APPTS = [appt('a1'), appt('a2', { day: '2026-11-18', chart: null, name: '신○○' })]
const GHOST = { key: 'bit-202611181030-0', day: '2026-11-18', start: 630, chart: '25190', name: '오○○' }

type Opts = Parameters<typeof useCalendarWorker>[1]
const WEEK: Opts = { view: 'week', from: '2026-11-16', to: '2026-11-22', appts: APPTS, onAuto: vi.fn() }

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function setup(opts: Partial<Opts> = {}) {
  const worker = new FakeWorker()
  const onAuto = vi.fn()
  const hook = renderHook((o: Opts) => useCalendarWorker(worker, o), { initialProps: { ...WEEK, onAuto, ...opts } })
  return { worker, hook, onAuto }
}

const daysPosts = (worker: FakeWorker) => worker.posted.filter((m) => (m as { type: string }).type === 'days')
const streamsOf = (kind: string) => stream.mock.calls.filter(([, args]) => (args as { kind: string }).kind === kind)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-17T01:40:00Z')) // 한국 11/17 (화) 10:40
  stream.mockReset()
  let n = 0
  stream.mockImplementation(async () => ({ id: `s${++n}`, count: 1 }))
  vi.mocked(listAppts).mockReset().mockResolvedValue([appt('m1', { day: '2026-11-05' })])
  vi.mocked(setApptAuto).mockReset().mockResolvedValue(undefined)
  link('ready', '0.10.0')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AC-5905.8 비트 PC 판정', () => {
  it.each([
    ['ready', '0.10.0', true],
    ['ready', '0.11.2', true],
    ['ready', '0.9.1', false],
    ['ready', undefined, false],
    ['no-extension', undefined, false],
    ['connecting', '0.10.0', false],
    ['update-helper', '0.10.0', false],
  ] as const)('AC-5905.8: 통로 %s · 도우미 %s → 비트 PC %s (CAL_HELPER 0.10.0 이상만)', async (state, version, bit) => {
    link(state, version)
    const { hook } = setup()
    await settle()
    expect(hook.result.current.bit).toBe(bit)
  })

  it('AC-5905.8: 비트 PC가 아니면 비트에 아무것도 묻지 않는다(찾기·days 없음, 비트 예약 칸 없음)', async () => {
    link('no-extension')
    const { worker, hook } = setup()
    await settle(DAYS_POLL_MS * 2)
    act(() => hook.result.current.find('10231'))
    await settle()
    expect(stream).not.toHaveBeenCalled()
    expect(worker.posted).toEqual([])
    expect(hook.result.current.ghosts).toEqual([])
  })
})

describe('AC-5905.6 비트 찾기', () => {
  it('AC-5905.6: find(q)는 contact.targets {kind: calfind, from = to = 한국 오늘, q}를 열고 {id}를 find에 실어 보낸다. found가 오면 그 q의 결과다', async () => {
    const { worker, hook } = setup()
    await settle()
    act(() => hook.result.current.find('김○'))
    await settle()
    expect(stream).toHaveBeenCalledWith('contact.targets', { kind: 'calfind', from: '2026-11-17', to: '2026-11-17', q: '김○' })
    const sent = worker.posted.find((m) => (m as { type: string }).type === 'find') as { targets: unknown }
    expect(sent).toEqual({ type: 'find', targets: { id: expect.any(String) } })
    const rows = [{ chart: '10231', name: '김○○', sex: '여' as const, age: 61, last: '2026-11-10' }]
    await worker.reply({ type: 'found', rows, more: false })
    expect(hook.result.current.found).toEqual({ q: '김○', rows, more: false })
  })

  it('AC-5905.6: 스트림이 거절되면 오류 번호를 find에 싣고, Worker 오류는 그 q의 오류 번호다', async () => {
    stream.mockImplementation(async (_cmd: string, args: { kind: string }) => {
      if (args.kind === 'calfind') throw new BridgeError('E-HELPER-BAD-MESSAGE')
      return { id: 'd1', count: 1 }
    })
    const { worker, hook } = setup()
    await settle()
    act(() => hook.result.current.find('10231'))
    await settle()
    expect(worker.posted.at(-1)).toEqual({ type: 'find', targets: { code: 'E-HELPER-BAD-MESSAGE' } })
    await worker.reply({ type: 'error', op: 'find', code: 'E-HELPER-BAD-MESSAGE' })
    expect(hook.result.current.found).toEqual({ q: '10231', code: 'E-HELPER-BAD-MESSAGE' })
  })

  it('AC-5905.6: find(null)은 결과를 지우고, 그 뒤에 온 앞 찾기 답은 버린다', async () => {
    const { worker, hook } = setup()
    await settle()
    act(() => hook.result.current.find('김○'))
    await settle()
    act(() => hook.result.current.find(null))
    await worker.reply({ type: 'found', rows: [], more: false })
    expect(hook.result.current.found).toBeNull()
  })

  it.each([
    ['chart', '10231', '10231'],
    ['chart', ' 10231 ', '10231'],
    ['chart', '12345678901', null],
    ['chart', '', null],
    ['name', '김', null],
    ['name', ' 김○ ', '김○'],
    ['name', '김%', null],
    ['name', '김_', null],
    ['name', '김[', null],
    ['name', '김1', null],
    ['name', '가'.repeat(21), null],
  ] as const)('AC-5905.6: findQuery(%s, "%s") → %s (이름 두 글자 이상·LIKE 글자 없음, 차트번호 숫자 1~10자리)', (field, text, q) => {
    expect(findQuery(field, text)).toBe(q)
  })
})

describe('AC-5905.7 도착 auto·비트 예약 칸', () => {
  it('AC-5905.7: 기간을 그리면 contact.targets {kind: calday, 그 기간}을 열어 days에 그 기간 예약(셈에 쓰는 일곱 칸만)과 now를 싣는다', async () => {
    vi.mocked(listAppts).mockResolvedValue(APPTS)
    const { worker } = setup()
    await settle()
    expect(listAppts).toHaveBeenCalledWith(CLIENT, '2026-11-16', '2026-11-22')
    expect(streamsOf('calday')).toEqual([['contact.targets', { kind: 'calday', from: '2026-11-16', to: '2026-11-22' }]])
    const [sent] = daysPosts(worker) as { now: number; appts: object[]; targets: unknown }[]
    expect(sent.now).toBe(Date.parse('2026-11-17T01:40:00Z'))
    expect(sent.targets).toEqual({ id: expect.any(String) })
    expect(sent.appts).toEqual([
      { id: 'a1', day: '2026-11-17', start: 570, len: 30, chart: '10231', status: 'auto', auto: null },
      { id: 'a2', day: '2026-11-18', start: 570, len: 30, chart: null, status: 'auto', auto: null },
    ])
    expect(JSON.stringify(sent)).not.toMatch(/김○○|허리|한○○/)
  })

  it('AC-5905.7: 받은 auto는 하나씩 setApptAuto(id, auto, 셈한 자리)로 서버에 적고, 적힌 것만 onAuto로 알린다. 비트 예약 칸은 ghosts다', async () => {
    vi.mocked(listAppts).mockResolvedValue(APPTS)
    vi.mocked(setApptAuto).mockImplementation(async (_c, id) => {
      if (id === 'a2') throw new Error('failed')
    })
    const { worker, hook, onAuto } = setup()
    await settle()
    const auto: [string, ApptAuto][] = [
      ['a1', 'came'],
      ['a2', 'noshow'],
      ['gone', 'noshow'], // 보낸 목록에 없는 id: 자리를 모르니 적지 않는다
    ]
    await worker.reply({ type: 'days', from: '2026-11-16', to: '2026-11-22', auto, ghosts: [GHOST] })
    expect(setApptAuto).toHaveBeenCalledWith(CLIENT, 'a1', 'came', { day: '2026-11-17', start: 570 })
    expect(setApptAuto).toHaveBeenCalledWith(CLIENT, 'a2', 'noshow', { day: '2026-11-18', start: 570 })
    expect(setApptAuto).toHaveBeenCalledTimes(2)
    expect(onAuto).toHaveBeenCalledWith([['a1', 'came']])
    expect(hook.result.current.ghosts).toEqual([GHOST])
  })

  it('AC-5905.7: 일·주 보기도 days 직전에 서버에서 새로 읽는다 — 화면이 숨어 있는 동안 다른 PC가 옮긴 예약을 옛 자리로 셈하지 않는다(검토 고침)', async () => {
    // 화면 목록(opts.appts)은 a1이 오늘 09:30인 옛 것, 서버는 금요일 14:00으로 옮겨진 것
    vi.mocked(listAppts).mockResolvedValue([appt('a1', { day: '2026-11-20', start: 840, origDay: '2026-11-17', origStart: 570 })])
    const { worker } = setup()
    await settle()
    const [sent] = daysPosts(worker) as { appts: { id: string; day: string; start: number }[] }[]
    expect(sent.appts).toEqual([{ id: 'a1', day: '2026-11-20', start: 840, len: 30, chart: '10231', status: 'auto', auto: null }])
    await worker.reply({ type: 'days', from: '2026-11-16', to: '2026-11-22', auto: [['a1', 'noshow']], ghosts: [] })
    expect(setApptAuto).toHaveBeenCalledWith(CLIENT, 'a1', 'noshow', { day: '2026-11-20', start: 840 })
  })

  it('AC-5905.7: 60초마다 부를 때도 매번 새로 읽는다', async () => {
    const { worker } = setup()
    await settle()
    const first = vi.mocked(listAppts).mock.calls.length
    await settle(DAYS_POLL_MS)
    expect(vi.mocked(listAppts).mock.calls.length).toBe(first + 1)
    expect(daysPosts(worker)).toHaveLength(2)
  })

  it('AC-5905.7: 오늘이 든 기간을 보는 동안 60초마다 다시 부른다', async () => {
    const { worker } = setup()
    await settle()
    expect(daysPosts(worker)).toHaveLength(1)
    await settle(DAYS_POLL_MS)
    expect(daysPosts(worker)).toHaveLength(2)
    await settle(DAYS_POLL_MS)
    expect(daysPosts(worker)).toHaveLength(3)
  })

  it('AC-5905.7: 오늘이 없는 기간은 그릴 때 한 번만 부르고, 기간을 바꾸면 새 기간으로 다시 부른다. 앞 기간의 비트 예약 칸은 보이지 않는다', async () => {
    const { worker, hook, onAuto } = setup({ from: '2026-11-23', to: '2026-11-29' })
    await settle()
    await worker.reply({ type: 'days', from: '2026-11-23', to: '2026-11-29', auto: [], ghosts: [{ ...GHOST, day: '2026-11-24' }] })
    await settle(DAYS_POLL_MS * 2)
    expect(daysPosts(worker)).toHaveLength(1)
    expect(hook.result.current.ghosts).toHaveLength(1)
    hook.rerender({ ...WEEK, onAuto })
    await settle()
    expect(hook.result.current.ghosts).toEqual([])
    expect(streamsOf('calday').at(-1)).toEqual(['contact.targets', { kind: 'calday', from: '2026-11-16', to: '2026-11-22' }])
    expect(daysPosts(worker)).toHaveLength(2)
  })

  it('AC-5905.7: 예약을 아직 못 읽었으면(appts null) 기다렸다가 읽은 뒤에 부른다', async () => {
    const { worker, hook, onAuto } = setup({ appts: null })
    await settle()
    expect(daysPosts(worker)).toHaveLength(0)
    hook.rerender({ ...WEEK, onAuto })
    await settle()
    expect(daysPosts(worker)).toHaveLength(1)
  })

  it('AC-5905.7: 월 보기는 그 달 중 오늘까지(calday 범위 안)를 묻고, 도착 셈에 쓸 예약은 listAppts로 그 기간만 읽는다', async () => {
    const { worker } = setup({ view: 'month', from: '2026-10-26', to: '2026-12-06', appts: null })
    await settle()
    expect(listAppts).toHaveBeenCalledWith(CLIENT, '2026-10-26', '2026-11-17')
    expect(streamsOf('calday')).toEqual([['contact.targets', { kind: 'calday', from: '2026-10-26', to: '2026-11-17' }]])
    const [sent] = daysPosts(worker) as { appts: { id: string }[] }[]
    expect(sent.appts.map((a) => a.id)).toEqual(['m1'])
  })

  it.each([
    ['week', '2026-11-16', '2026-11-22', { from: '2026-11-16', to: '2026-11-22' }],
    ['day', '2026-11-20', '2026-11-20', { from: '2026-11-20', to: '2026-11-20' }],
    ['week', '2026-09-07', '2026-09-13', null], // 모두 오늘−62일보다 앞
    ['week', '2026-09-14', '2026-09-20', { from: '2026-09-16', to: '2026-09-20' }], // 오늘−62일 = 9/16
    ['week', '2027-02-15', '2027-02-21', { from: '2027-02-15', to: '2027-02-17' }], // 오늘+92일 = 2/17
    ['week', '2027-02-22', '2027-02-28', null],
    ['month', '2026-10-26', '2026-12-06', { from: '2026-10-26', to: '2026-11-17' }], // 월은 오늘까지
    ['month', '2026-11-30', '2027-01-03', null],
  ] as const)('AC-5905.7: daysRange(%s, %s~%s, 오늘 11/17) → %j (calday 범위: 오늘−62일 ~ 오늘+92일, 42일까지)', (view, from, to, range) => {
    expect(daysRange(view, from, to, '2026-11-17')).toEqual(range)
  })

  it('AC-5905.7: daysRange는 42일을 넘으면 42일로 자른다', () => {
    expect(daysRange('month', '2026-09-28', '2026-11-08', '2026-11-30')).toEqual({ from: '2026-09-29', to: '2026-11-08' })
    const r = daysRange('week', '2026-11-01', '2026-12-31', '2026-11-17')!
    expect(r.from).toBe('2026-11-01')
    expect(r.to).toBe('2026-12-12')
  })

  it('AC-5904.3: Worker 오류(days)는 오류 번호뿐이고 서버에 아무것도 적지 않는다', async () => {
    const { worker, onAuto } = setup()
    await settle()
    await worker.reply({ type: 'error', op: 'days', code: 'E-BRIDGE-BAD-REPLY' })
    expect(setApptAuto).not.toHaveBeenCalled()
    expect(onAuto).not.toHaveBeenCalled()
  })
})

// 저절로 올리기가 통로를 바라는 동안(stats-board REQ-10039 AC-10039.8, design.md 24절) 보이는 예약 탭은 60초 다시 읽기를 건너뛴다 —
// 그래야 예약 탭도 2분 뒤 쉬고, 저절로 올리기가 도는 동안 다시 깨지 않는다. 숨은 탭은 저절로 올리기가 돌지 않으므로 지금처럼 읽는다
describe('AC-10039.8 통로 바람이 있으면 60초 다시 읽기를 건너뜀', () => {
  let wants: (() => void) | null = null
  const setVisibility = (value: DocumentVisibilityState) =>
    Object.defineProperty(document, 'visibilityState', { value, configurable: true })

  beforeEach(() => {
    setVisibility('visible')
    vi.mocked(loadGcalState).mockReset().mockResolvedValue({ arrivalUntil: null, arrivalDone: true } as never)
  })
  afterEach(() => {
    wants?.()
    wants = null
    setVisibility('visible')
  })

  it('AC-10039.8: 바람이 있고 탭이 보이는 중이면 도착 auto 60초 다시 읽기를 건너뛰고, 바람을 거두면 다시 읽는다', async () => {
    const { worker } = setup()
    await settle()
    expect(daysPosts(worker)).toHaveLength(1)
    // 사람 읽기(기간을 그릴 때의 첫 읽기) 뒤 2분이 지난 뒤부터 건너뛴다(AC-10039.10)
    await settle(PARK_IDLE_MS)
    expect(daysPosts(worker)).toHaveLength(3)
    const reads = vi.mocked(listAppts).mock.calls.length
    wants = wantBackground()
    await settle(DAYS_POLL_MS * 3)
    expect(daysPosts(worker)).toHaveLength(3)
    expect(vi.mocked(listAppts).mock.calls.length).toBe(reads)
    expect(streamsOf('calday')).toHaveLength(3)
    wants()
    wants = null
    await settle(DAYS_POLL_MS)
    expect(daysPosts(worker)).toHaveLength(4)
  })

  it('AC-10039.8: 바람이 있어도 탭이 숨어 있으면 지금처럼 60초마다 읽는다(비트 창에 가린 접수 PC의 도착 auto)', async () => {
    const { worker } = setup()
    await settle()
    wants = wantBackground()
    setVisibility('hidden')
    await settle(DAYS_POLL_MS * 2)
    expect(daysPosts(worker)).toHaveLength(3)
  })

  it('AC-10039.8: 바람이 있어도 기간을 바꿀 때의 첫 읽기와 사람이 누른 찾기는 그대로다', async () => {
    const { worker, hook, onAuto } = setup()
    await settle()
    wants = wantBackground()
    hook.rerender({ ...WEEK, onAuto, from: '2026-11-23', to: '2026-11-29' })
    await settle()
    expect(daysPosts(worker)).toHaveLength(2)
    expect(streamsOf('calday').at(-1)).toEqual(['contact.targets', { kind: 'calday', from: '2026-11-23', to: '2026-11-29' }])
    act(() => hook.result.current.find('10231'))
    await settle()
    expect(streamsOf('calfind')).toHaveLength(1)
  })

  it('AC-10039.8: 지난 예약 도착 채우기 60초 시계도 바람이 있고 보이는 중이면 건너뛰고, 숨으면 읽는다', async () => {
    setup({ past: { on: true, onDone: vi.fn() } })
    await settle()
    expect(loadGcalState).toHaveBeenCalledTimes(1)
    // 사람 읽기(기간을 그릴 때의 첫 읽기) 뒤 2분이 지난 뒤부터 건너뛴다(AC-10039.10)
    await settle(PARK_IDLE_MS)
    expect(loadGcalState).toHaveBeenCalledTimes(3)
    wants = wantBackground()
    await settle(PAST_POLL_MS * 2)
    expect(loadGcalState).toHaveBeenCalledTimes(3)
    setVisibility('hidden')
    await settle(PAST_POLL_MS)
    expect(loadGcalState).toHaveBeenCalledTimes(4)
  })

  // 마지막 검토 뒤 고침(TASK-47): 사람이 낸 비트 읽기(기간을 바꿀 때의 첫 읽기·찾기)가 2분 안에 있었으면 바쁜 접수 PC라 어차피 쉬지 않는다 —
  // 그동안은 60초 다시 읽기를 건너뛰지 않아 도착 auto를 멈추지 않는다
  it('AC-10039.10: 바람이 있고 보이는 중이어도 기간을 그릴 때의 첫 읽기가 2분 안이면 60초 다시 읽기를 하고, 2분이 지나면 건너뛴다', async () => {
    const { worker } = setup()
    await settle()
    wants = wantBackground()
    expect(daysPosts(worker)).toHaveLength(1)
    await settle(DAYS_POLL_MS)
    expect(daysPosts(worker)).toHaveLength(2)
    await settle(DAYS_POLL_MS * 2)
    expect(daysPosts(worker)).toHaveLength(2)
  })

  it('AC-10039.10: 기간을 바꾼 첫 읽기 뒤 2분 동안은 다시 60초마다 읽는다', async () => {
    const { worker, hook, onAuto } = setup({ view: 'day', from: '2026-11-18', to: '2026-11-18' })
    await settle(PARK_IDLE_MS)
    wants = wantBackground()
    expect(daysPosts(worker)).toHaveLength(1)
    hook.rerender({ ...WEEK, onAuto })
    await settle()
    expect(daysPosts(worker)).toHaveLength(2)
    await settle(DAYS_POLL_MS)
    expect(daysPosts(worker)).toHaveLength(3)
    await settle(DAYS_POLL_MS * 2)
    expect(daysPosts(worker)).toHaveLength(3)
  })

  it('AC-10039.10: 사람이 누른 찾기도 사람 읽기다 — 찾은 뒤 2분 동안은 60초 다시 읽기를 하고, 그 뒤 건너뛴다', async () => {
    const { worker, hook } = setup()
    await settle()
    await settle(PARK_IDLE_MS)
    wants = wantBackground()
    await settle(DAYS_POLL_MS)
    expect(daysPosts(worker)).toHaveLength(3)
    act(() => hook.result.current.find('10231'))
    await settle()
    expect(streamsOf('calfind')).toHaveLength(1)
    await settle(DAYS_POLL_MS)
    expect(daysPosts(worker)).toHaveLength(4)
    await settle(DAYS_POLL_MS * 2)
    expect(daysPosts(worker)).toHaveLength(4)
  })

  it('AC-10039.10: 지난 예약 도착 채우기 60초 시계도 사람 읽기 뒤 2분 동안은 건너뛰지 않는다', async () => {
    setup({ past: { on: true, onDone: vi.fn() } })
    await settle()
    wants = wantBackground()
    expect(loadGcalState).toHaveBeenCalledTimes(1)
    await settle(PAST_POLL_MS)
    expect(loadGcalState).toHaveBeenCalledTimes(2)
    await settle(PAST_POLL_MS * 2)
    expect(loadGcalState).toHaveBeenCalledTimes(2)
  })
})

// 예약 더하기 판 '카톡 안내'(spec kakao-alimtalk AC-11316.1 · AC-11316.2, TASK-13). 통로가 하나라 도우미 kakao 물음도 예약 Worker로 주고받고 표 번호(ticket)로 맞춘다
describe('AC-11316.2 카톡 안내 물음', () => {
  const KEEP = { do: 'keep', appt: '00000000-0000-4000-8000-000000000001', phone: '01012345678' } as const
  const PEOPLE = { do: 'people' as const, charts: ['1042'], appts: [] }
  const asksOf = (worker: FakeWorker) => worker.posted.filter((m) => (m as { type: string }).type === 'kakao')

  it.each([
    ['ready', '0.21.0', true],
    ['ready', '0.20.1', false],
    ['connecting', '0.21.0', false],
    ['no-extension', undefined, false],
  ] as const)('AC-11316.2: 통로 %s · 도우미 %s → 카톡 안내 비트 PC %s (0.21.0 이상만)', async (state, version, bit) => {
    link(state, version)
    const { hook } = setup()
    await settle()
    expect(hook.result.current.kakaoBit).toBe(bit)
  })

  it('AC-11316.2: 물음은 contact.targets {kind: kakao, from = to = 오늘, ask}로만 가고, Worker에는 표 번호 · 무슨 일인지 · 스트림 id만 간다(번호 없음)', async () => {
    link('ready', '0.21.0')
    const { worker, hook } = setup()
    await settle()
    const answer = hook.result.current.askKakao(KEEP)
    await settle()
    expect(streamsOf('kakao')).toEqual([['contact.targets', { kind: 'kakao', from: '2026-11-17', to: '2026-11-17', ask: KEEP }]])
    expect(asksOf(worker)).toEqual([{ type: 'kakao', ticket: 1, do: 'keep', targets: { id: expect.any(String) } }])
    expect(JSON.stringify(worker.posted)).not.toContain('01012345678')
    await worker.reply({ type: 'kakao', ticket: 1, ok: true, reply: { do: 'keep', ok: true } })
    expect(await answer).toEqual({ ok: true, reply: { do: 'keep', ok: true } })
  })

  it('AC-11316.2: 답 차례가 바뀌어도 표 번호로 맞추고, 찾기 · 도착 셈 결과를 건드리지 않는다', async () => {
    link('ready', '0.21.0')
    const { worker, hook, onAuto } = setup()
    await settle()
    const first = hook.result.current.askKakao(PEOPLE)
    const second = hook.result.current.askKakao(KEEP)
    await settle()
    await worker.reply({ type: 'kakao', ticket: 99, ok: false, code: 'E-ANALYZE-FAILED' })
    await worker.reply({ type: 'kakao', ticket: 2, ok: true, reply: { do: 'keep', ok: false } })
    await worker.reply({ type: 'kakao', ticket: 1, ok: true, reply: { do: 'people', people: [], kept: [] } })
    expect([await first, await second]).toEqual([
      { ok: true, reply: { do: 'people', people: [], kept: [] } },
      { ok: true, reply: { do: 'keep', ok: false } },
    ])
    expect(hook.result.current.found).toBeNull()
    expect(onAuto).not.toHaveBeenCalled()
  })

  it.each([
    ['no-extension', undefined, 'E-BRIDGE-DISCONNECTED'],
    ['ready', '0.20.1', 'E-HELPER-OLD'],
  ] as const)('AC-11316.2: 통로 %s · 도우미 %s이면 묻지 않고 %s로 끝낸다', async (state, version, code) => {
    link(state, version)
    const { hook } = setup()
    await settle()
    expect(await hook.result.current.askKakao(KEEP)).toEqual({ ok: false, code })
    expect(streamsOf('kakao')).toEqual([])
  })

  it('AC-11316.2: 스트림이 거절되면 그 번호를 Worker에 싣고 답으로 끝낸다', async () => {
    link('ready', '0.21.0')
    stream.mockImplementation(async (_cmd: string, args: { kind: string }) => {
      if (args.kind === 'kakao') throw new BridgeError('E-HELPER-BAD-MESSAGE')
      return { id: 'd1', count: 1 }
    })
    const { worker, hook } = setup()
    await settle()
    const answer = hook.result.current.askKakao(PEOPLE)
    await settle()
    expect(asksOf(worker)).toEqual([{ type: 'kakao', ticket: 1, do: 'people', targets: { code: 'E-HELPER-BAD-MESSAGE' } }])
    await worker.reply({ type: 'kakao', ticket: 1, ok: false, code: 'E-HELPER-BAD-MESSAGE' })
    expect(await answer).toEqual({ ok: false, code: 'E-HELPER-BAD-MESSAGE' })
  })

  it('AC-11316.2: Worker가 멈추거나 화면을 떠나면 기다리던 물음은 실패로 끝난다(멈춰 있지 않음)', async () => {
    link('ready', '0.21.0')
    const { worker, hook } = setup()
    await settle()
    const broken = hook.result.current.askKakao(PEOPLE)
    await settle()
    await worker.fail()
    expect(await broken).toEqual({ ok: false, code: 'E-ANALYZE-FAILED' })
    expect(await hook.result.current.askKakao(PEOPLE)).toEqual({ ok: false, code: 'E-ANALYZE-FAILED' })

    const again = setup()
    await settle()
    const left = again.hook.result.current.askKakao(PEOPLE)
    await settle()
    again.hook.unmount()
    expect(await left).toEqual({ ok: false, code: 'E-ANALYZE-FAILED' })
  })
})
