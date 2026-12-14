// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { KakaoStorageError, listKakaoDue, listKakaoLog, loadKakao, startKakao, tickKakao } from '@/lib/storage/kakao'
import type { KakaoMsg, KakaoSettings } from '@/types/kakao'
import { KAKAO_POLL_MS, useKakao } from './useKakao'

// 카톡알림 화면 자료 읽기(spec kakao-alimtalk AC-11301.4, design.md 3-4, TASK-10). 저장 층 · 시계는 흉내 낸다. 이름 · 차트번호는 지어낸 것이다

vi.mock('@/lib/storage/kakao', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/kakao')>()),
  listKakaoDue: vi.fn(),
  listKakaoLog: vi.fn(),
  loadKakao: vi.fn(),
  startKakao: vi.fn(),
  tickKakao: vi.fn(),
}))

const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'rec',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: null,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  liveDay: null,
  channelId: null,
  channelName: null,
}
const msg = (id: string, over: Partial<KakaoMsg> = {}): KakaoMsg => ({
  id,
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
  ...over,
})
const DUE = [msg('m1')]
const done = (id: string, at: string) => msg(id, { state: 'rec', doneAt: at })
const LOG = [done('d1', '2026-12-14T00:10:00+00:00'), done('d2', '2026-12-14T00:10:00+00:00'), msg('d3', { state: 'cancel', doneAt: '2026-12-14T01:00:00+00:00' })]

const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
let hidden = false

async function setup(desk = false) {
  const hook = renderHook(() => useKakao(desk))
  await settle()
  return hook
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-14T14:20:00+09:00'))
  hidden = false
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'))
  vi.mocked(tickKakao).mockReset().mockResolvedValue(SETTINGS)
  vi.mocked(startKakao).mockReset().mockResolvedValue(SETTINGS)
  vi.mocked(loadKakao).mockReset().mockResolvedValue({ settings: SETTINGS, templates: [...DEFAULT_TEMPLATES] })
  vi.mocked(listKakaoDue).mockReset().mockResolvedValue(DUE)
  vi.mocked(listKakaoLog).mockReset().mockResolvedValue(LOG)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('AC-11301.4 시작 — 설정 줄이 없는 의원', () => {
  it('AC-11301.4: 원장이 처음 열면 startKakao를 한 번 부르고 자료를 읽어 ready다', async () => {
    vi.mocked(tickKakao).mockResolvedValueOnce(null)
    const { result } = await setup()
    expect(startKakao).toHaveBeenCalledTimes(1)
    expect(result.current.status).toBe('ready')
    expect(result.current.data).toMatchObject({ settings: SETTINGS, due: DUE })
    expect(result.current.data!.templates.map((t) => t.id)).toEqual(['ok', 'pre', 'day', 'inj', 'late', 'fu'])
  })

  it('AC-11301.4: 데스크가 먼저 열면 시작하지 않고 notStarted다. 원장이 시작한 뒤 1분 안에 저절로 보인다', async () => {
    vi.mocked(tickKakao).mockResolvedValue(null)
    const { result } = await setup(true)
    expect(result.current.status).toBe('notStarted')
    expect(result.current.data).toBeNull()
    expect(startKakao).not.toHaveBeenCalled()
    expect(loadKakao).not.toHaveBeenCalled()
    vi.mocked(tickKakao).mockResolvedValue(SETTINGS)
    await settle(KAKAO_POLL_MS)
    expect(startKakao).not.toHaveBeenCalled()
    expect(result.current.status).toBe('ready')
  })

  it('AC-11301.4: 이미 시작한 의원이면 startKakao를 부르지 않는다', async () => {
    await setup()
    expect(startKakao).not.toHaveBeenCalled()
  })
})

describe('AC-11302.1 읽는 것 — 앞 7일 보낼 줄, 오늘 기록한 수', () => {
  it('AC-11302.1: 지난 시각 줄 정리(tick, 보내는 PC 표시 없이) 뒤에 오늘부터 7일 뒤까지 보낼 줄과 오늘 기록을 읽는다. 오늘 기록한 수에 취소는 빠진다', async () => {
    const { result } = await setup()
    expect(tickKakao).toHaveBeenCalledWith(null)
    expect(vi.mocked(tickKakao).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(listKakaoDue).mock.invocationCallOrder[0]!)
    expect(listKakaoDue).toHaveBeenCalledExactlyOnceWith('2026-12-21')
    expect(listKakaoLog).toHaveBeenCalledExactlyOnceWith('2026-12-14', '2026-12-14')
    expect(result.current.data).toMatchObject({ done: 2, usual: null, until: '2026-12-21' })
    expect(result.current.data!.now.getTime()).toBe(new Date('2026-12-14T14:20:00+09:00').getTime())
  })

  it('AC-11302.7: 앞 7일에 보낼 줄이 없으면 1년 뒤까지 더 읽는다(가장 이른 오실 날을 처음 날로 보이려고)', async () => {
    const far = [msg('m9', { dueAt: '2027-02-01T11:00:00+00:00', day: '2027-02-02' })]
    vi.mocked(listKakaoDue).mockImplementation(async (to) => (to === '2026-12-21' ? [] : far))
    const { result } = await setup()
    expect(vi.mocked(listKakaoDue).mock.calls).toEqual([['2026-12-21'], ['2027-12-15']])
    expect(result.current.data).toMatchObject({ due: far, until: '2027-12-15' })
  })

  it('AC-11303.2: 오늘 한도로 멈췄으면 지난 7일 하루 평균(반올림)을 하루에 한 번만 읽는다. 이어서 보내기를 눌렀으면 읽지 않는다', async () => {
    const paused = { ...SETTINGS, pausedDay: '2026-12-14' }
    vi.mocked(tickKakao).mockResolvedValue(paused)
    vi.mocked(loadKakao).mockResolvedValue({ settings: paused, templates: [] })
    const week = Array.from({ length: 395 }, (_, i) => done(`w${i}`, `2026-12-${String(7 + (i % 7)).padStart(2, '0')}T03:00:00+00:00`))
    vi.mocked(listKakaoLog).mockImplementation(async (from) => (from === '2026-12-14' ? LOG : week))
    const { result } = await setup()
    expect(listKakaoLog).toHaveBeenCalledWith('2026-12-07', '2026-12-13')
    expect(result.current.data!.usual).toBe(56)
    await settle(KAKAO_POLL_MS)
    expect(vi.mocked(listKakaoLog).mock.calls.filter(([from]) => from === '2026-12-07')).toHaveLength(1)
    expect(result.current.data!.usual).toBe(56)
    vi.mocked(loadKakao).mockResolvedValue({ settings: { ...paused, pausedDay: null, resumedDay: '2026-12-14' }, templates: [] })
    await settle(KAKAO_POLL_MS)
    expect(result.current.data!.usual).toBeNull()
  })
})

describe('다시 읽기 (design.md 3-4)', () => {
  it('AC-11302.1: 보이는 동안 1분마다 다시 읽고, 숨은 탭은 읽지 않다가 다시 보이면 바로 읽는다', async () => {
    await setup()
    expect(loadKakao).toHaveBeenCalledTimes(1)
    await settle(KAKAO_POLL_MS)
    expect(loadKakao).toHaveBeenCalledTimes(2)
    hidden = true
    await settle(KAKAO_POLL_MS * 3)
    expect(loadKakao).toHaveBeenCalledTimes(2)
    hidden = false
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await settle()
    expect(loadKakao).toHaveBeenCalledTimes(3)
  })

  it('AC-11304.1: version은 줄이 바뀌었을 때만 오른다(보낸 기록 판이 자기 기간을 다시 읽을 때)', async () => {
    const { result } = await setup()
    const first = result.current.data!.version
    await settle(KAKAO_POLL_MS)
    expect(result.current.data!.version).toBe(first)
    vi.mocked(listKakaoDue).mockResolvedValue([msg('m1', { state: 'skip' })])
    await act(() => result.current.refresh())
    expect(result.current.data!.version).toBe(first + 1)
    expect(result.current.data!.due[0]!.state).toBe('skip')
  })

  it('AC-11301.4: 처음 읽기가 실패하면 failed고 refresh로 다시 읽는다. 읽은 뒤의 실패는 앞 자료를 그대로 둔다', async () => {
    vi.mocked(tickKakao).mockRejectedValueOnce(new KakaoStorageError('offline'))
    const { result } = await setup()
    expect(result.current).toMatchObject({ status: 'failed', data: null })
    await act(() => result.current.refresh())
    expect(result.current.status).toBe('ready')
    vi.mocked(loadKakao).mockRejectedValueOnce(new KakaoStorageError('failed'))
    await act(() => result.current.refresh())
    expect(result.current.status).toBe('ready')
    expect(result.current.data!.due).toEqual(DUE)
  })

  it('AC-11307.3: 저장한 설정 · 문구는 바로 쓰이고, 그때 오가던 옛 읽기가 덮지 않는다', async () => {
    const { result } = await setup()
    let answer!: (value: Awaited<ReturnType<typeof loadKakao>>) => void
    vi.mocked(loadKakao).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const reading = result.current.refresh()
    await settle()
    const next = { ...SETTINGS, preAt: '19:00' }
    const added = { id: 'mine1', name: '새 문구', body: '안녕하세요', solapiId: null, talk: null, builtin: false, sort: 2 }
    act(() => {
      result.current.setSettings(next)
      result.current.putTemplate({ ...DEFAULT_TEMPLATES[0]!, name: '확정' })
      result.current.putTemplate(added)
    })
    await act(async () => {
      answer({ settings: SETTINGS, templates: [...DEFAULT_TEMPLATES] })
      await reading
    })
    expect(result.current.data!.settings.preAt).toBe('19:00')
    expect(result.current.data!.templates).toHaveLength(DEFAULT_TEMPLATES.length + 1)
    expect(result.current.data!.templates.find((t) => t.id === 'ok')!.name).toBe('확정')
    expect(result.current.data!.templates.map((t) => t.sort)).toEqual([...result.current.data!.templates.map((t) => t.sort)].sort((a, b) => a - b))
  })

  it('AC-11328.2: 지운 문구는 바로 목록에서 빠지고, 지우기 전에 떠난 읽기가 되살리지 않는다', async () => {
    const { result } = await setup()
    const mine = { id: 'mine1', name: '새 문구', body: '안녕하세요', solapiId: null, talk: null, builtin: false, sort: 9 }
    act(() => result.current.putTemplate(mine))
    let answer!: (value: Awaited<ReturnType<typeof loadKakao>>) => void
    vi.mocked(loadKakao).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const reading = result.current.refresh()
    await settle()
    act(() => result.current.dropTemplate('mine1'))
    expect(result.current.data!.templates.map(({ id }) => id)).toEqual(DEFAULT_TEMPLATES.map(({ id }) => id))
    await act(async () => {
      answer({ settings: SETTINGS, templates: [...DEFAULT_TEMPLATES, mine] })
      await reading
    })
    expect(result.current.data!.templates.some(({ id }) => id === 'mine1')).toBe(false)
  })

  it('AC-11301.4: 화면을 떠나면 더 읽지 않는다', async () => {
    const hook = await setup()
    hook.unmount()
    await settle(KAKAO_POLL_MS * 2)
    expect(loadKakao).toHaveBeenCalledTimes(1)
  })
})
