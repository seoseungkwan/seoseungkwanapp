// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveFile } from '@/components/patients/saveFile'
import { blankSources } from '@/components/stats/board/collect'
import { collectRevenue } from '@/components/stats/board/collect/revenue'
import { boardPeriod } from '@/components/stats/board/periods'
import { pickRange } from '@/components/stats/periodPick'
import type { RevenueInput } from '@/components/stats/revenueView'
import { eachDay, todayInKorea, weekdayOf } from '@/lib/analytics/dates'
import { uisRevenueCodes } from '@/lib/analytics/uisCaps'
import { saveUisPlan } from '@/lib/storage/uisarang'
import type { DateRange } from '@/types/dates'
import type { SavedRevenueDay } from '@/types/revenue'
import type { StatsLoaded } from '@/types/stats'
import type { UisPlan } from '@/types/uisarang'
import type { UisCoverage, UisMergeReply } from '@/types/uisMerge'
import { AnalyzeError } from '@/workers/runAnalysis'
import { boardCovers, copyText, NO_COVERAGE, uisBoardOf, uisRevenueShown, useUisMerge, type UisMergeAsk, type UisMergedNumbers } from './useUisMerge'

// 통계 탭 의사랑 합치기 상태(spec uis-merge TASK-16, design.md §6-4 · §5-2): 합치기 → 창 메모리 숫자 · 주사치료 현황 문(onMerged) → 저장(saveUisPlan) → 저장 숫자 다시 읽기(onSaved),
// 합본 받기(바이트는 saveFile에만), 보드 덮개 · 매출 처방 금액 입력(c4 두 번 막기). Worker · 저장 · 내려받기는 모두 가짜이고 숫자 · 코드 · 파일 이름은 이 파일에서 지어낸 값이다

vi.mock('@/lib/storage/uisarang', () => ({ saveUisPlan: vi.fn() }))
vi.mock('@/components/patients/saveFile', () => ({ saveFile: vi.fn() }))

const NOV = { from: '2026-11-01', to: '2026-11-30' }
const WORKED = eachDay(NOV).filter((day) => weekdayOf(day) !== 7)
const HM = /^([01]\d|2[0-3]):[0-5]\d$/

const coverage = (over: Partial<UisCoverage> = {}): UisCoverage => ({
  kinds: { rxlog: [NOV], paid: [NOV], dayppl: [NOV], daysum: [NOV], paysum: [] },
  rxPeriods: [NOV],
  codes: 3,
  worked: WORKED,
  range: NOV,
  ...over,
})
// 저장 계획: 파일 0(처방 기록) → stats 한 줄, 파일 1(환자별 수납) → periods 한 줄. 모양만 보는 가짜(검사는 saveUisPlan 몫)
const PLAN = {
  stats: [{ files: [0], covered: NOV, days: [] }],
  revenue: [],
  periods: [{ files: [1], kind: 'rx', from: NOV.from, to: NOV.to, payload: { v: 1, rows: [], total: null } }],
  refused: [],
} as unknown as UisPlan
const VIEW = { range: NOV, covered: NOV, quality: 'valid', checks: { noChart: 0, duplicate: 0, noFirst: 0 }, months: [], days: [] } as unknown as StatsLoaded
const RX_AMOUNT = 1_000_000

function reply(over: Partial<UisMergeReply> = {}): UisMergeReply {
  return {
    files: [
      { status: 'read', kind: 'rxlog', covered: NOV },
      { status: 'read', kind: 'paid', covered: NOV },
    ],
    notices: [],
    coverage: coverage(),
    codes: ['A100', 'B200', 'C300'],
    range: NOV,
    save: PLAN,
    rxPeriods: [{ ...NOV, payload: { v: 1, rows: [{ code: 'A100', name: '가짜 도수', qty: 10, amount: RX_AMOUNT }], total: RX_AMOUNT } }],
    codeDays: [['2026-11-03', 'A100', 4]],
    view: VIEW,
    ...over,
  }
}

const file = (name: string) => new File([new Uint8Array([1, 2, 3])], name)
const FILES = [file('가짜_처방기록_11월.xls'), file('가짜_수납_11월.xls')]

function fakeAsk(over: Partial<UisMergeAsk> = {}) {
  return {
    merge: vi.fn<UisMergeAsk['merge']>(async () => reply()),
    hapbon: vi.fn<UisMergeAsk['hapbon']>(async () => ({ bytes: new Uint8Array([9, 9]).buffer, fileName: '의사랑합본_20261101-20261130.xlsx' })),
    ...over,
  }
}

function draw(ask: UisMergeAsk = fakeAsk()) {
  const onMerged = vi.fn()
  const onSaved = vi.fn()
  const view = renderHook(() => useUisMerge({ ask, today: '2026-12-05', onMerged, onSaved }))
  return { view, onMerged, onSaved }
}

beforeEach(() => {
  vi.mocked(saveUisPlan).mockResolvedValue({ failed: [] })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('useUisMerge — 합치기 · 저장 · 주사치료 현황 문 (AC-11109.3 · AC-11112.1 · AC-11112.5 · AC-11116.1)', () => {
  it('AC-11109.3·AC-11116.1: 합치기가 끝나면 onMerged를 한 번(지금 시각 HH:MM · 오늘) 부르고 coverage · 코드 · 합친 범위 · 처방량 · 건수를 든다', async () => {
    const ask = fakeAsk()
    const { view, onMerged } = draw(ask)
    expect(view.result.current.merged).toBe(false)
    expect(view.result.current.numbers).toBeNull()
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.result).not.toBeNull())
    expect(ask.merge).toHaveBeenCalledTimes(1)
    expect(vi.mocked(ask.merge).mock.calls[0]![0]).toEqual(FILES)
    expect(onMerged).toHaveBeenCalledTimes(1)
    const at = onMerged.mock.calls[0]![0] as { nowHm: string; on: string }
    expect(at.nowHm).toMatch(HM)
    expect(at.on).toBe(todayInKorea())
    const { numbers, mergedAt, merged, codes } = view.result.current
    expect(merged).toBe(true)
    expect(mergedAt).toBe(at.nowHm)
    expect(codes).toEqual(['A100', 'B200', 'C300'])
    expect(numbers).toEqual({ coverage: coverage(), codes: ['A100', 'B200', 'C300'], range: NOV, rxPeriods: reply().rxPeriods, codeDays: reply().codeDays })
  })

  it('AC-11109.3: 덮은 날이 없는 답(view null — 처방 목록만)이면 onMerged를 부르지 않고(통계 메모리 그대로) 처방 코드만 든다', async () => {
    const ask = fakeAsk({ merge: vi.fn(async () => reply({ view: null, range: null, coverage: coverage({ range: null, worked: [] }), save: { stats: [], revenue: [], periods: [], refused: [] } })) })
    const { view, onMerged, onSaved } = draw(ask)
    act(() => view.result.current.take([file('가짜_처방목록.xls')]))
    await waitFor(() => expect(view.result.current.result).not.toBeNull())
    expect(onMerged).not.toHaveBeenCalled()
    expect(view.result.current.codes).toEqual(['A100', 'B200', 'C300'])
    expect(view.result.current.numbers?.range).toBeNull()
    // 창 메모리에 처방 목록이 있으니 합본은 받을 수 있다
    expect(view.result.current.merged).toBe(true)
    // 보낼 것이 없으면 저장하지 않고 다시 읽지도 않는다
    expect(saveUisPlan).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-11112.1: 저장 계획을 saveUisPlan으로 보낸 뒤 저장된 것이 있으면 onSaved를 한 번 부르고, 결과 줄은 넣은 파일 이름 · Worker 결과 · 저장 못 함 아님이다', async () => {
    const { view, onSaved, onMerged } = draw()
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.result).not.toBeNull())
    expect(saveUisPlan).toHaveBeenCalledWith(PLAN)
    expect(onSaved).toHaveBeenCalledTimes(1)
    // 주사치료 현황 문(onMerged)은 저장보다 먼저 열린다
    expect(onMerged.mock.invocationCallOrder[0]).toBeLessThan(onSaved.mock.invocationCallOrder[0]!)
    const result = view.result.current.result!
    expect(result.files).toEqual([
      { name: '가짜_처방기록_11월.xls', result: reply().files[0], failed: false },
      { name: '가짜_수납_11월.xls', result: reply().files[1], failed: false },
    ])
    expect(result.coverage).toEqual(coverage())
    expect(result.today).toBe('2026-12-05')
    expect(view.result.current.error).toBeNull()
    expect(view.result.current.busy).toBe(false)
  })

  it('AC-11112.5: 저장이 실패하면 그 파일만 저장 못 함이고 합친 자료는 그대로이며, [다시 저장]은 실패한 줄만 다시 보낸다', async () => {
    vi.mocked(saveUisPlan).mockResolvedValueOnce({ failed: [1] })
    const { view, onSaved } = draw()
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.result).not.toBeNull())
    expect(view.result.current.result!.files.map((one) => one.failed)).toEqual([false, true])
    expect(view.result.current.merged).toBe(true)
    expect(view.result.current.numbers?.range).toEqual(NOV)
    expect(onSaved).toHaveBeenCalledTimes(1) // 파일 0은 저장됐다
    act(() => view.result.current.retrySave())
    await waitFor(() => expect(view.result.current.result!.files.map((one) => one.failed)).toEqual([false, false]))
    expect(vi.mocked(saveUisPlan).mock.calls[1]![0]).toEqual({ stats: [], revenue: [], periods: PLAN.periods, refused: [] })
    expect(onSaved).toHaveBeenCalledTimes(2)
    expect(view.result.current.numbers?.range).toEqual(NOV)
  })

  it('AC-11112.5: 모두 저장 못 하면 onSaved를 부르지 않는다', async () => {
    vi.mocked(saveUisPlan).mockResolvedValueOnce({ failed: [0, 1] })
    const { view, onSaved } = draw()
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.result).not.toBeNull())
    expect(view.result.current.result!.files.every((one) => one.failed)).toBe(true)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-11109.5·AC-11108.10: 합치기가 실패하면 번 전체 오류 번호이고 앞 합친 자료 · 합친 시각은 그대로다', async () => {
    const merge = vi.fn<UisMergeAsk['merge']>(async () => reply())
    const { view, onMerged } = draw(fakeAsk({ merge }))
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.result).not.toBeNull())
    const before = view.result.current.numbers
    const at = view.result.current.mergedAt
    merge.mockRejectedValueOnce(new AnalyzeError('E-UIS-MERGE-BIG'))
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.error).toBe('E-UIS-MERGE-BIG'))
    expect(view.result.current.result).toBeNull()
    expect(view.result.current.numbers).toBe(before)
    expect(view.result.current.mergedAt).toBe(at)
    expect(view.result.current.merged).toBe(true)
    expect(onMerged).toHaveBeenCalledTimes(1)
    expect(view.result.current.busy).toBe(false)
  })

  it('AC-11102.1: 읽는 동안 reading = 넣은 파일 수 · busy이고 다시 넣기 · 합본 받기는 무시한다', async () => {
    let finish: (value: UisMergeReply) => void = () => undefined
    const merge = vi.fn<UisMergeAsk['merge']>(() => new Promise((resolve) => (finish = resolve)))
    const ask = fakeAsk({ merge })
    const { view } = draw(ask)
    act(() => view.result.current.take(FILES))
    expect(view.result.current.reading).toBe(2)
    expect(view.result.current.busy).toBe(true)
    act(() => view.result.current.take([file('가짜_또.xls')]))
    act(() => view.result.current.getHapbon())
    expect(merge).toHaveBeenCalledTimes(1)
    expect(ask.hapbon).not.toHaveBeenCalled()
    await act(async () => finish(reply()))
    await waitFor(() => expect(view.result.current.busy).toBe(false))
    expect(view.result.current.reading).toBeNull()
  })
})

describe('useUisMerge — 합본 받기 (AC-11113.1 · AC-11113.2 · AC-11113.6)', () => {
  it('AC-11113.2: [의사랑 합본 받기]는 오늘 · 지금 시각으로 Worker에 묻고, 받은 바이트를 받자마자 saveFile에만 넘기고 상태에는 파일 이름만 둔다', async () => {
    const bytes = new Uint8Array([7, 7, 7]).buffer
    const ask = fakeAsk({ hapbon: vi.fn(async () => ({ bytes, fileName: '의사랑합본_20261101-20261130.xlsx' })) })
    const { view } = draw(ask)
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.merged).toBe(true))
    await waitFor(() => expect(view.result.current.busy).toBe(false))
    vi.mocked(saveUisPlan).mockClear()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    act(() => view.result.current.getHapbon())
    await waitFor(() => expect(view.result.current.hapbon.saved).toBe('의사랑합본_20261101-20261130.xlsx'))
    const asked = vi.mocked(ask.hapbon).mock.calls[0]![0]
    expect(asked.today).toBe(todayInKorea())
    expect(asked.nowHm).toMatch(HM)
    expect(saveFile).toHaveBeenCalledTimes(1)
    expect(vi.mocked(saveFile).mock.calls[0]![0]).toBe(bytes)
    expect(vi.mocked(saveFile).mock.calls[0]![1]).toBe('의사랑합본_20261101-20261130.xlsx')
    expect(view.result.current.hapbon).toEqual({ saved: '의사랑합본_20261101-20261130.xlsx', error: null })
    // 바이트는 상태 어디에도 남지 않고 서버로 가는 것이 없다
    const held = (value: unknown, seen = new Set<unknown>()): boolean => {
      if (value === bytes) return true
      if (value === null || typeof value !== 'object' || seen.has(value)) return false
      seen.add(value)
      return Object.values(value).some((one) => held(one, seen))
    }
    expect(held(view.result.current)).toBe(false)
    expect(saveUisPlan).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('AC-11113.6: 받기가 실패하면 그 번호이고 다시 누를 수 있다', async () => {
    const hapbon = vi.fn<UisMergeAsk['hapbon']>(async () => {
      throw new AnalyzeError('E-ANALYZE-TIMEOUT')
    })
    const { view } = draw(fakeAsk({ hapbon }))
    act(() => view.result.current.take(FILES))
    await waitFor(() => expect(view.result.current.merged).toBe(true))
    await waitFor(() => expect(view.result.current.busy).toBe(false))
    act(() => view.result.current.getHapbon())
    await waitFor(() => expect(view.result.current.hapbon.error).toBe('E-ANALYZE-TIMEOUT'))
    expect(view.result.current.busy).toBe(false)
    expect(saveFile).not.toHaveBeenCalled()
    hapbon.mockResolvedValueOnce({ bytes: new Uint8Array([1]).buffer, fileName: '의사랑합본_20261101-20261130.xlsx' })
    act(() => view.result.current.getHapbon())
    await waitFor(() => expect(view.result.current.hapbon).toEqual({ saved: '의사랑합본_20261101-20261130.xlsx', error: null }))
    expect(hapbon).toHaveBeenCalledTimes(2)
  })

  it('AC-11113.1: 합친 자료가 없으면 받지 않는다', () => {
    const ask = fakeAsk()
    const { view } = draw(ask)
    act(() => view.result.current.getHapbon())
    expect(ask.hapbon).not.toHaveBeenCalled()
    expect(view.result.current.hapbon).toEqual({ saved: null, error: null })
  })
})

describe('보드 덮개를 켤 때 (AC-11109.4 · AC-11110.7)', () => {
  const numbers = (range: UisMergedNumbers['range']): UisMergedNumbers => ({ coverage: coverage({ range }), codes: ['A100'], range, rxPeriods: [], codeDays: [] })
  const period = boardPeriod({ key: 'last' }, { today: '2026-12-05', savedAt: null }) // 11월 한 달

  it('AC-11109.4: 보는 범위가 합친 범위 안에 다 들 때만 Worker 보드가 답한다(밖 · 걸침은 아님)', () => {
    expect(boardCovers(NOV, NOV)).toBe(true)
    expect(boardCovers(NOV, { from: '2026-11-03', to: '2026-11-20' })).toBe(true)
    expect(boardCovers(NOV, { from: '2026-10-27', to: '2026-11-25' })).toBe(false)
    expect(boardCovers(NOV, { from: '2026-12-01', to: '2026-12-04' })).toBe(false)
    expect(boardCovers(null, NOV)).toBe(false)
  })

  it('AC-18113.2: 자료 불러오기로 받은 날(known)이 있으면 그 덩어리 하나가 보는 범위를 다 덮을 때만 답한다', () => {
    const known = [{ from: '2026-09-01', to: '2026-09-30' }, { from: '2026-11-01', to: '2026-11-30' }]
    const merged = { from: '2026-09-01', to: '2026-11-30' }
    expect(boardCovers(merged, NOV, known)).toBe(true)
    expect(boardCovers(merged, { from: '2026-10-01', to: '2026-10-31' }, known)).toBe(false)
    expect(boardCovers(merged, { from: '2026-09-20', to: '2026-11-05' }, known)).toBe(false)
    const held = (days: DateRange[]) => ({ ...numbers(merged), coverage: coverage({ range: merged, known: days }) })
    expect(uisBoardOf(held(known), { loads: 1, period, lastDay: '2026-12-04' })).not.toBeNull()
    expect(uisBoardOf(held([known[0], { from: '2026-11-02', to: '2026-11-30' }]), { loads: 1, period, lastDay: '2026-12-04' })).toBeNull()
  })

  it('AC-11109.4·AC-11110.7: 합친 자료가 없거나 · 불러온 것이 없거나 · 보는 범위를 덮지 않으면 보드 덮개가 없다(지금 의사랑 글)', () => {
    expect(uisBoardOf(null, { loads: 1, period, lastDay: '2026-12-04' })).toBeNull()
    expect(uisBoardOf(numbers(NOV), { loads: 0, period, lastDay: '2026-12-04' })).toBeNull()
    expect(uisBoardOf(numbers({ from: '2026-11-02', to: '2026-11-30' }), { loads: 1, period, lastDay: '2026-12-04' })).toBeNull()
    const on = uisBoardOf(numbers(NOV), { loads: 1, period, lastDay: '2026-12-04' })
    expect(on).not.toBeNull()
    expect(on!.caps).toMatchObject({ pay: true, rxAmount: true, payNote: `${period.name} 일일수입통계 아래쪽 표가 없어요.` })
  })

  it('AC-11109.4: 비어 있는 덮은 날은 합친 범위 · 날 · 코드가 없다', () => {
    expect(NO_COVERAGE).toEqual({ kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 0, worked: [], range: null })
  })
})

describe('매출 처방 금액 입력 바꿔 넣기 — c4 두 번 더하지 않음 (AC-11110.6)', () => {
  const TODAY = '2026-12-05'
  const LAST_DAY = '2026-12-04'
  const period = boardPeriod({ key: 'last' }, { today: TODAY, savedAt: null })
  const range = pickRange(TODAY, { kind: 'month', unit: 'day', month: '2026-11' }, false)
  const GROUP = { id: 'g1', name: '가짜 도수치료', codes: ['A100'], sortOrder: 0 }
  const numbers: UisMergedNumbers = { coverage: coverage(), codes: ['A100'], range: NOV, rxPeriods: reply().rxPeriods, codeDays: [['2026-11-03', 'A100', 4], ['2026-11-04', 'A100', 6]] }
  // 의사랑 저장 날 줄: 날 단위 처방 줄 없이 저장됨(sales_days.day_codes 거짓)
  const uisDay = (date: string): SavedRevenueDay => ({
    date,
    visits: 40,
    newPatients: 3,
    returnVisits: 37,
    total: 2_000_000,
    insurer: 900_000,
    noncovered: 700_000,
    copay: 400_000,
    otherTotal: 0,
    cash: 600_000,
    card: 1_400_000,
    transfer: 0,
    receivableIn: 0,
    unconfirmed: false,
    splitUnconfirmed: false,
    dayCodes: false,
  })
  const shownOf = (days: SavedRevenueDay[]) => ({ state: 'ready' as const, days, codes: [], monthCodes: [], noDayCodes: false })
  const slice = (revenue: { days: readonly SavedRevenueDay[]; codes: RevenueInput['codes']; monthCodes: RevenueInput['monthCodes']; noDayCodes: boolean }) => {
    const input: RevenueInput = { range, lastDay: LAST_DAY, days: revenue.days, codes: revenue.codes, monthCodes: revenue.monthCodes, groups: [GROUP], noDayCodes: revenue.noDayCodes }
    return collectRevenue({ ...blankSources(period), clinic: { name: '', emr: 'uisarang', hours: null }, rxGroups: [GROUP], revenue: input })
  }
  const treatment = (one: ReturnType<typeof slice>) => one.treatments!.find((line) => line.name === GROUP.name)!

  it('AC-11110.6: 그대로 넣으면 c4가 두 번 더해지는 모양이다(시험 자료 확인)', () => {
    const raw = uisRevenueCodes({ rxPeriods: numbers.rxPeriods, codeDays: numbers.codeDays, range: NOV, months: ['2026-11'], coverage: numbers.coverage, today: '2026-12-05' })
    expect(treatment(slice({ ...shownOf(WORKED.map(uisDay)), ...raw })).amount).toBe(2 * RX_AMOUNT)
  })

  it('AC-11110.6: 의사랑 날 줄(dayCodes 거짓)이 있어도 치료별 매출(c4)은 처방량 총액 한 번 · 건수 한 번이고, 처방 단가(c9) 그 달 · cRX 코드 금액도 남는다', () => {
    const shown = uisRevenueShown(shownOf(WORKED.map(uisDay)), numbers, { view: period.range, lastDay: LAST_DAY })
    const one = slice(shown)
    expect(treatment(one)).toMatchObject({ amount: RX_AMOUNT, count: 10 })
    expect(one.codes).toEqual([{ code: 'code:A100', count: 10, amount: RX_AMOUNT }])
    const novAt = one.prices!.months.indexOf('2026-11')
    expect(novAt).toBeGreaterThanOrEqual(0)
    expect(one.prices!.series[0]!.values[novAt]).toBe(Math.floor(RX_AMOUNT / 10))
    expect(shown.noDayCodes).toBe(false)
    // 매출 날 숫자는 그대로다(날 단위 처방 표시만 켬)
    expect(shown.days.map((row) => row.total)).toEqual(WORKED.map(() => 2_000_000))
  })

  it('AC-11110.6: 그 달 매출 날 줄이 하나도 없어도(환자별 수납 · 매출 합계를 아직 안 넣음) c4는 한 번이다', () => {
    const shown = uisRevenueShown(shownOf([]), numbers, { view: period.range, lastDay: LAST_DAY })
    expect(treatment(slice(shown)).amount).toBe(RX_AMOUNT)
    expect(slice(shown).codes).toEqual([{ code: 'code:A100', count: 10, amount: RX_AMOUNT }])
  })

  it('AC-11110.6: 처방량이 보는 범위를 못 덮으면 처방 금액은 빈 목록이다(카드는 노란 글 상자가 막음)', () => {
    const gap: UisMergedNumbers = { ...numbers, rxPeriods: [], coverage: coverage({ rxPeriods: [] }) }
    const shown = uisRevenueShown(shownOf(WORKED.map(uisDay)), gap, { view: period.range, lastDay: LAST_DAY })
    expect(shown.codes).toEqual([])
    expect(shown.monthCodes).toEqual([])
  })
})

describe('처방 코드 복사 (AC-11101.5)', () => {
  it('AC-11101.5: 받은 글을 그대로 클립보드에 쓴다', async () => {
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await copyText('A100,B200,C300')
    expect(writeText).toHaveBeenCalledWith('A100,B200,C300')
  })

  it('AC-11101.5: 클립보드가 없거나 쓰기가 거절되면 거절한다(부품이 실패 알림을 띄움)', async () => {
    vi.stubGlobal('navigator', {})
    await expect(new Promise<void>((done) => done(copyText('A100')))).rejects.toBeDefined()
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('막힘'))) } })
    await expect(copyText('A100')).rejects.toBeDefined()
  })
})
