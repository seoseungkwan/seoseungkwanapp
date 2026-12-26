// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { madeYear, madeYearTotals } from '@/lib/analytics/freshYear/fixture'
import { firstRows, firstTsv, monthsTsv, shareRows, sharesTsv } from '@/lib/analytics/freshYear/view'
import { CountedStoreError } from '@/lib/storage/counted'
import { readFreshYear, saveFreshYear } from '@/lib/storage/freshYears'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import type { YearBody, YearSaved, YearTotals } from '@/types/freshYear'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsLoaded } from '@/types/stats'
import { groupDefs, groupKey } from '../../treatmentView'
import { useFreshYear, type FreshYear } from './useFreshYear'
import { YearPane, type YearPaneProps } from './YearPane'

// 깊이 보기 [신환 1년] 칸 일곱 · 읽기와 네 번에 나눠 세기(spec fresh-year TASK-4). 숫자와 이름은 지어낸 값이다

vi.mock('@/lib/storage/freshYears', () => ({ readFreshYear: vi.fn(), saveFreshYear: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn() }))

const BODY = madeYear()
const SAVED: YearSaved = { body: BODY, savedAt: '2026-12-26T03:00:00+00:00', hospitalId: 'h-1' }
const copied: string[] = []

beforeEach(() => {
  copied.length = 0
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => void copied.push(text) } })
  vi.mocked(readFreshYear).mockReset().mockResolvedValue(SAVED)
  vi.mocked(saveFreshYear).mockReset().mockImplementation(async (body) => ({ body, savedAt: '2026-12-27T03:00:00+00:00', hospitalId: 'h-1' }))
  vi.mocked(listStatsRxGroups).mockReset().mockImplementation(async () => [...GROUPS])
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const fresh = (over: Partial<FreshYear> = {}): FreshYear => ({ state: 'ready', saved: SAVED, counting: false, step: null, problem: null, newer: null, retry: vi.fn(), count: vi.fn(async () => undefined), ...over })
function draw(over: Partial<YearPaneProps> = {}, state: Partial<FreshYear> = {}) {
  const props: YearPaneProps = { fresh: fresh(state), can: 'yes', busy: false, hospitalName: '가짜의원', onCount: vi.fn(), onToast: vi.fn(), ...over }
  render(<YearPane {...props} />)
  return props
}
const drawBody = (patch: Partial<YearBody>) => draw({}, { saved: { ...SAVED, body: madeYear(patch) } })
const card = (name: string) => screen.getByRole('region', { name })
const rowsOf = (name: string) =>
  within(card(name))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [within(row).getByRole('rowheader').textContent, ...within(row).getAllByRole('cell').map((one) => one.textContent)])

const TALK = '원장님께 보고할 내용'
const YEAR = '신환 한 분의 1년'
const BANDS = '1년 매출이 얼마인 분이 많나'
const FIRST = '처음 온 날 받은 치료마다 1년'
const WHO = '달마다 매출은 어느 분에게서 나왔나'
const TOP = '매출이 몇 분께 몰렸나'
const MONTHS = '처음 온 달마다 성적표'

describe('[신환 1년] 세는 줄', () => {
  it('AC-21901.3: 읽는 중 · 읽기 실패 · 아직 센 적 없음', () => {
    draw({}, { state: 'reading', saved: null })
    expect(screen.getByRole('status').textContent).toBe('읽는 중이에요')
    cleanup()
    const { fresh: failed } = draw({}, { state: 'failed', saved: null })
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-READ-FAILED')
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(failed.retry).toHaveBeenCalledTimes(1)
    cleanup()
    draw({}, { saved: null })
    expect(screen.getByText('아직 센 적이 없어요. 비트 PC에서 [비트에서 세기]를 누르면 보여요')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
  })
  it('AC-21901.4, AC-21903.1, AC-21903.5: 어느 기간 숫자인지 · 언제 셌는지 · 매출과 신환의 뜻이 보이고, [다시 세기]를 누를 수 있다. 칸은 일곱이다', () => {
    const { onCount } = draw({}, { newer: '2026-12' })
    expect(document.body.textContent).toContain('2024년 12월 ~ 2026년 11월 숫자예요 2026년 12월 26일에 셌어요')
    expect(document.body.textContent).toContain('매출은 진료비 전체(환자분이 내신 돈 + 공단에서 받는 돈)를 수납한 날로 셌어요. 신환은 비트에서 신환으로 접수한 분이에요')
    expect(document.body.textContent).toContain('2~3분 걸려요. 진료가 한가할 때 눌러 주세요')
    expect(document.body.textContent).toContain('2026년 12월까지 셀 수 있어요')
    fireEvent.click(screen.getByRole('button', { name: '다시 세기' }))
    expect(onCount).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole('region').map((one) => one.getAttribute('aria-label') ?? within(one).getAllByRole('heading')[0]!.textContent)).toEqual([TALK, YEAR, BANDS, TOP, FIRST, WHO, MONTHS])
  })
  it('AC-21903.1, AC-21903.2: 세는 동안 몇 번째인지 보이고, 다른 불러오기가 돌면 누를 수 없고, 비트 PC가 아니면 단추가 없다', () => {
    draw({ busy: true }, { counting: true, step: { now: 2, of: 4 } })
    expect(screen.getByRole('button', { name: '세는 중이에요 (2/4)' }).getAttribute('aria-busy')).toBe('true')
    cleanup()
    draw({}, { counting: true, step: null })
    expect(screen.getByRole('button', { name: '세는 중이에요' })).toBeTruthy()
    cleanup()
    draw({ busy: true })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '다시 세기' }).disabled).toBe(true)
    cleanup()
    draw({ can: 'no' })
    expect(screen.queryByRole('button', { name: '다시 세기' })).toBeNull()
    expect(screen.getByText('비트 PC에서 열면 셀 수 있어요')).toBeTruthy()
    expect(screen.getAllByRole('region')).toHaveLength(7)
  })
  it('AC-21903.4: 막히면 앞에 센 것을 보인 채 오류 카드가 나온다', () => {
    draw({}, { problem: 'E-LIFE-NO-PAYS' })
    expect(screen.getByRole('alert').textContent).toContain('비트에서 환자마다 매출을 읽지 못했어요')
    expect(screen.getAllByRole('region')).toHaveLength(7)
  })
})

describe('[신환 1년] 보는 의원', () => {
  it('AC-21901.5: 보던 의원의 것이 아니면 숫자를 보이지 않는다. 맞으면 그대로 보인다', () => {
    const drawAs = (hospitalId: string) => {
      const props: YearPaneProps = { fresh: fresh(), can: 'no', busy: false, hospitalName: '보는가짜의원', onCount: vi.fn(), onToast: vi.fn() }
      render(
        <ViewingProvider viewing={{ hospitalId, name: '보는가짜의원' }}>
          <YearPane {...props} />
        </ViewingProvider>,
      )
    }
    drawAs('h-2')
    expect(screen.getByText('보는 의원이 바뀌었어요. 화면을 새로 고쳐 주세요')).toBeTruthy()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
    expect(document.body.textContent).not.toContain('숫자예요')
    cleanup()
    drawAs('h-1')
    expect(screen.getAllByRole('region')).toHaveLength(7)
  })
})

describe('[신환 1년] 칸', () => {
  it('AC-21904.1: 신환 한 분의 1년', () => {
    draw()
    expect(card(YEAR).textContent).toContain('2024년 12월 ~ 2025년 11월 신환 120명')
    expect(rowsOf(YEAR)).toEqual([
      ['처음 온 날', '50,000원', '24.9%', '1.0일'],
      ['30일 안', '100,003원', '49.9%', '3.0일'],
      ['90일 안', '150,000원', '74.9%', '5.0일'],
      ['180일 안', '180,000원', '89.9%', '6.0일'],
      ['1년 안', '200,007원', '100.0%', '8.0일'],
    ])
    expect(card(YEAR).textContent).toContain('처음 온 날 뒤로 1년 동안 다시 안 오신 신환은 36명(30.0%)이에요')
  })
  it('AC-21904.2: 1년 매출이 얼마인 분이 많나', () => {
    draw()
    expect(within(card(BANDS)).getAllByRole('listitem').map((one) => one.textContent)).toEqual(['5만 원 미만12명10.0%', '5만 ~ 10만 원24명20.0%', '10만 ~ 30만 원60명50.0%', '30만 ~ 50만 원12명10.0%', '50만 ~ 100만 원6명5.0%', '100만 원 이상6명5.0%'])
  })
  it('AC-21904.3, AC-21905.2, AC-21907.1: 셀 것이 없으면 그렇게 말한다', () => {
    drawBody({ months: BODY.months.map((one) => ({ ...one, n: 0, sums: one.sums.map((sum) => (sum === null ? null : 0)), days: one.days.map((n) => (n === null ? null : 0)), once: one.once === null ? null : 0 })), bands: [0, 0, 0, 0, 0, 0], first: [], top: { people: 0, sum: 0, tops: [] } })
    for (const name of [YEAR, BANDS]) expect(card(name).textContent).toContain('1년이 다 지난 신환이 아직 없어요')
    expect(card(FIRST).textContent).toContain('처음 온 날 받은 치료로 나눌 만큼 신환이 아직 모이지 않았어요')
    expect(within(card(FIRST)).queryByRole('button')).toBeNull()
    expect(card(TOP).textContent).toContain('아직 매출이 있는 분이 적어서 나눌 수 없어요')
  })
  it('AC-21905.1, AC-21905.2: 처음 온 날 받은 치료마다 1년 표와 표 복사', async () => {
    draw()
    expect(rowsOf(FIRST)).toEqual([
      ['주사', '60명', '150,001원', '6.0일', '33.3%'],
      ['도수치료', '24명', '900,000원', '20.0일', '4.1%'],
      ['묶음에 든 처방 없음', '40명', '30,000원', '1.7일', '40.0%'],
    ])
    expect(card(FIRST).textContent).toContain('한 분이 여러 치료를 받으셨으면 여러 줄에 들어가요. 그 치료를 해서 매출이 늘었다는 뜻은 아니에요. 신환이 20명 안 되는 치료는 안 보여요')
    fireEvent.click(within(card(FIRST)).getByRole('button', { name: '표 복사' }))
    await waitFor(() => expect(copied).toEqual([firstTsv(firstRows(BODY))]))
  })
  it('AC-21906.1, AC-21906.2: 달마다 매출이 어느 분에게서 나왔는지. 새 달이 위, 맨 위는 열두 달', async () => {
    draw()
    const rows = rowsOf(WHO)
    expect(rows).toHaveLength(13)
    expect(rows[0]).toEqual(['열두 달', '1억 1,000만 원', '10.0%1,100만 원', '30.0%3,300만 원', '60.0%6,600만 원'])
    expect(rows[1]).toEqual(['2026년 11월', '0원', '–0원', '–0원', '–0원'])
    expect(rows[2]).toEqual(['2026년 10월', '1,000만 원', '10.0%100만 원', '30.0%300만 원', '60.0%600만 원'])
    expect(within(card(WHO)).getAllByRole('columnheader').map((one) => one.textContent)).toEqual(['달', '매출', '그 달 신환', '1년 안에 처음 오신 분', '그보다 먼저 오신 분'])
    fireEvent.click(within(card(WHO)).getByRole('button', { name: '표 복사' }))
    await waitFor(() => expect(copied).toEqual([sharesTsv(shareRows(BODY))]))
  })
  it('AC-21907.1: 매출이 몇 분께 몰렸나', () => {
    draw()
    expect(rowsOf(TOP)).toEqual([
      ['위 1%', '5명', '1,100만 원', '10.0%'],
      ['위 5%', '25명', '3,300만 원', '30.0%'],
      ['위 10%', '50명', '5,500만 원', '50.0%'],
      ['위 20%', '100명', '7,700만 원', '70.0%'],
      ['위 50%', '250명', '1억 450만 원', '95.0%'],
    ])
    expect(card(TOP).textContent).toContain('2025년 12월 ~ 2026년 11월에 매출이 있는 분 500명')
  })
  it('AC-21908.1, AC-21908.2: 처음 온 달마다 성적표. [한 분당 온 날]을 누르면 온 날로 바뀌고, 표 복사는 늘 둘 다다', async () => {
    draw()
    const rows = rowsOf(MONTHS)
    expect(rows).toHaveLength(24)
    expect(rows[0]).toEqual(['2026년 11월', '8명', '60,000원', '–', '–', '–', '–'])
    expect(rows[23]).toEqual(['2024년 12월', '10명', '50,000원', '100,003원', '150,000원', '180,000원', '200,007원'])
    fireEvent.click(within(card(MONTHS)).getByRole('button', { name: '한 분당 온 날' }))
    expect(rowsOf(MONTHS)[23]).toEqual(['2024년 12월', '10명', '1.0일', '3.0일', '5.0일', '6.0일', '8.0일'])
    expect(card(MONTHS).textContent).toContain('–는 아직 그만큼 안 지났거나 신환이 없는 달이에요')
    fireEvent.click(within(card(MONTHS)).getByRole('button', { name: '표 복사' }))
    await waitFor(() => expect(copied).toEqual([monthsTsv(BODY)]))
  })
  it('AC-21909.1: 원장님께 보고할 내용과 글 복사', async () => {
    draw()
    expect(within(card(TALK)).getAllByRole('listitem')).toHaveLength(7)
    fireEvent.click(within(card(TALK)).getByRole('button', { name: '글 복사' }))
    await waitFor(() => expect(copied[0]!.split('\n').slice(0, 2)).toEqual(['가짜의원 · 2026년 11월 30일까지', '· 2024년 12월 ~ 2025년 11월에 처음 오신 신환 120명은 1년 동안 한 분당 매출이 200,007원이에요. 처음 온 날 매출은 50,000원이에요.']))
  })
})

const GROUPS: readonly StatsRxGroup[] = [
  { id: 'a', name: '주사치료', codes: ['KK061'], sortOrder: 0 },
  { id: 'b', name: '이름만 다른 같은 묶음', codes: ['KK061'], sortOrder: 1 },
  { id: 'c', name: '물리치료', codes: ['MM010'], sortOrder: 2 },
]
const KEY = groupKey(['KK061'])
const TOTALS: YearTotals = { ...madeYearTotals(), first: [{ ...BODY.first[0]!, id: KEY }, BODY.first[2]!] }
const SPAN = { from: '2024-12', to: '2026-11' }
type Ask = Parameters<typeof useFreshYear>[0]
const answer = (year: StatsLoaded['year'], quality: StatsLoaded['quality'] = 'valid') => ({ quality, year }) as StatsLoaded
const hook = (over: Partial<Ask> = {}) => {
  const load = vi.fn<Ask['load']>(async ({ year }) => answer(year.part === 3 ? TOTALS : 'more'))
  return { load, ...renderHook((props: Partial<Ask>) => useFreshYear({ on: true, today: '2026-12-27', groups: GROUPS, load, ...over, ...props }), { initialProps: {} }) }
}

describe('읽기와 세기', () => {
  it('AC-21901.2: 누르기 전에는 읽지 않고, 한 번 읽으면 옮겼다 와도 다시 읽지 않는다', async () => {
    const { result, rerender } = hook({ on: false })
    expect(readFreshYear).not.toHaveBeenCalled()
    rerender({ on: true })
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    rerender({ on: false })
    rerender({ on: true })
    expect(readFreshYear).toHaveBeenCalledTimes(1)
  })
  it('AC-21903.1, AC-21903.6, AC-21903.8: 여섯 달씩 차례로 네 번 읽고, 쓰인 묶음 이름만 붙여 저장한다. 묶음은 처음 읽은 것 그대로다', async () => {
    const { result, load, rerender } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    const done: ((view: StatsLoaded) => void)[] = []
    load.mockImplementation(() => new Promise((resolve) => void done.push(resolve)))
    let running!: Promise<void>
    act(() => void (running = result.current.count()))
    for (const part of [0, 1, 2, 3]) {
      await waitFor(() => expect(load).toHaveBeenCalledTimes(part + 1))
      expect([result.current.counting, result.current.step]).toEqual([true, { now: part + 1, of: 4 }])
      rerender({ groups: [] })
      await act(async () => done[part]!(answer(part === 3 ? TOTALS : 'more')))
    }
    await act(async () => await running)
    expect(load.mock.calls.map(([ask]) => ask)).toEqual(
      [['2024-12-01', '2025-05-31'], ['2025-06-01', '2025-11-30'], ['2025-12-01', '2026-05-31'], ['2026-06-01', '2026-11-30']].map(([from, to], part) => ({ range: { from, to }, year: { ...SPAN, part }, groups: groupDefs(GROUPS) })),
    )
    const body = { v: 1, ...TOTALS, names: { [KEY]: '주사치료' } }
    expect(saveFreshYear).toHaveBeenCalledExactlyOnceWith(body)
    expect(result.current).toMatchObject({ counting: false, step: null, problem: null, saved: { body, hospitalId: 'h-1' } })
  })
  it('AC-21903.4: 어느 조각에서 막혀도 번호를 남기고 저장하지 않으며 앞에 센 것을 그대로 둔다. 다시 누르면 처음부터 센다', async () => {
    const { result, load } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    const fail = async (code: string, calls: number) => {
      load.mockClear()
      await act(async () => await result.current.count())
      expect([result.current.problem, result.current.saved, result.current.counting, result.current.step, load.mock.calls.length]).toEqual([code, SAVED, false, null, calls])
    }
    load.mockResolvedValueOnce(answer(null))
    await fail('E-LIFE-NO-PAYS', 1)
    load.mockResolvedValueOnce(answer('more')).mockResolvedValueOnce(answer('more', 'incomplete'))
    await fail('E-BIT-DATA-UNSURE', 2)
    load.mockResolvedValueOnce(answer('more')).mockResolvedValueOnce(answer('more')).mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'E-STATS-TOO-BIG' }))
    await fail('E-COURSE-TOO-BIG', 3)
    // 마지막 조각인데 합계가 없으면 센 것이 아니다
    load.mockImplementationOnce(async () => answer('more')).mockImplementationOnce(async () => answer('more')).mockImplementationOnce(async () => answer('more')).mockImplementationOnce(async () => answer('more'))
    await fail('E-ANALYZE-FAILED', 4)
    expect(saveFreshYear).not.toHaveBeenCalled()
    vi.mocked(saveFreshYear).mockRejectedValueOnce(new CountedStoreError('E-COURSE-SAVE-FAILED'))
    await fail('E-COURSE-SAVE-FAILED', 4)
    expect(load.mock.calls[0]![0].year.part).toBe(0)
    await act(async () => await result.current.count())
    expect(result.current.problem).toBeNull()
  })
  it('AC-21903.4, AC-21903.8: 저장된 묶음이 없으면 화면의 묶음으로 세고, 둘 다 없으면 세지 않는다', async () => {
    const { result, load, rerender } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    vi.mocked(listStatsRxGroups).mockResolvedValue([])
    await act(async () => await result.current.count())
    expect(load.mock.lastCall![0].groups).toEqual(groupDefs(GROUPS))
    rerender({ groups: null })
    load.mockClear()
    await act(async () => await result.current.count())
    expect([result.current.problem, load.mock.calls.length]).toEqual(['E-COURSE-NO-GROUPS', 0])
  })
  it('AC-21903.5: 저장된 것보다 더 새 달까지 셀 수 있으면 그 달을 준다', async () => {
    const { result, rerender } = hook()
    await waitFor(() => expect(result.current.saved).toEqual(SAVED))
    expect(result.current.newer).toBeNull()
    rerender({ today: '2027-01-01' })
    expect(result.current.newer).toBe('2026-12')
  })
})
