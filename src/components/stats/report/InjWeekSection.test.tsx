// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StatsCard } from '@/components/stats/sections/parts'
import { groupKey } from '@/components/stats/treatmentView'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { addDays, addMonths, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { InjCell, InjCohort, InjCohortCell, InjFate, InjFee, InjWeekMonth, InjWeekPage, InjWeekSaved, InjWeekSavedView, InjWeekSpan, InjWeekView } from '@/types/injWeek'
import type { SavedRevenueDay } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import { injSalesOf } from './injSales'
import { InjWeekSection } from './InjWeekSection'

// 주차별 치료 현황 카드 (spec inj-week REQ-8402 · REQ-8404 · AC-8405.5, design.md §6, 시안 docs/mockups/inj-week 3판).
// 저장본 카드(spec inj-save REQ-8205)와 저장본 아무 묶음 고르기·카드 글 '치료'(spec treat-week REQ-1901 · REQ-1907, design.md §6, 시안 docs/mockups/treat-week 2판).
// 종이 안 글자·모양은 InjWeekPaper 시험이 본다. 여기서는 카드 · 고르기 줄 · 종이 장수 · 종이 아래 글 · 상자 · 인쇄 · 다시 묻기만 본다.
// 달마다 원장님 비교 다음에 원장님별 치료율 한 장, 함께 볼 묶음(처음 = 고른 묶음을 뺀 앞 셋)은 같은 묻기로 더 묻는다(spec treat-rate REQ-2565).
// 종이 글자(묶음 꼬리표 앞말 등)는 treat-week TASK-4 몫이라 단언하지 않고, 종이에서는 묶음 이름·저장 시각·장수만 본다(AC-1901.4는 합친 뒤 TASK-10).
// 이름·숫자는 모두 시험 안에서 지은 가짜다

const TITLE = '주차별 치료 현황'
const DESC = '원장님별로 주마다 신환·재진 치료율과 진료비를 봐요. 비트로 불러온 기간 안의 달만 고를 수 있어요.'
// 한 달 글은 함께 담기와 상관없이 신환 따라가기까지 적는다(treat-cohort AC-2576.2)
const oneCaption = (sheets: number) => `[인쇄]를 누르면 이 종이 ${sheets}장(주차별 현황 · 원장님 비교 · 원장님별 치료율 · 신환 따라가기)이 A4 가로로 나와요.`
const ONE_CAPTION = oneCaption(3)
const TWO_CAPTION = '최근 3달을 고르면 모두 6장이 인쇄돼요.'
const THREE_CAPTION = '최근 3달을 고르면 모두 9장이 인쇄돼요.'
const MEMO = '총평에 직접 덧붙일 말'
const MEMO_HINT = '이 칸은 저장되지 않아요. 인쇄할 때 총평 아래에 들어가요.'
const NO_GROUP_TITLE = '처방 묶음이 없어요'
const NO_GROUP_TEXT = "치료율을 셀 처방 묶음이 있어야 해요. [진료·처방] 탭 '처방 묶음'의 [묶음 고치기]에서 묶음을 만들고 다시 불러오면 보여요."

// ── 가짜 장(InjWeekPage) ──
const cell = (n: number): InjCell => ({ days: n, fresh: 10 * n, freshInj: 8 * n, again: 50 * n, againInj: 30 * n, amount: 1_000_000 * n })
// 그 달 안을 일~토로 자른 주차(1=월 … 6=토 … 7=일). to까지 불러옴
function spansOf(month: string, to: string): InjWeekSpan[] {
  const { from, to: last } = monthRange(month)
  const spans: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    spans.push({ from: start, to: end, loaded: compareYmd(start, to) <= 0 })
    start = addDays(end, 1)
  }
  return spans
}
function fakeMonth(month: string, to = monthRange(month).to): InjWeekMonth {
  const weeks = spansOf(month, to)
  const loaded = weeks.filter((w) => w.loaded).length
  const doctor = { name: '김하늘 원장', weeks: weeks.map((w) => (w.loaded ? cell(1) : null)), total: cell(loaded) }
  return { month, from: `${month}-01`, to, last: monthRange(month).to, weeks, doctors: [doctor], total: cell(loaded) }
}
// 2판 칸(신환 행방·주사한 날 진료비)은 비워 둔다 — 종이 글자는 InjWeekPaper 시험이 본다
const MORE = { fates: [], fees: null }
const fakePage = (month: string): InjWeekPage => ({ month: fakeMonth(month), previous: null, ...MORE })

const RANGE: DateRange = { from: '2026-09-01', to: '2026-11-14' }
const AVAILABLE = ['2026-09', '2026-10', '2026-11']
const FALLBACK = '2026-10' // 범위 안에 다 들어간 마지막 달(Worker 기본 달)

type Ask = ComponentProps<typeof InjWeekSection>['ask']
// 가짜 Worker 묻기: 묻은 달 가운데 available에 있는 달마다 장 하나(달 목록이 비면 기본 달)
function worker({ range = RANGE, available = AVAILABLE, fallback = FALLBACK }: { range?: DateRange; available?: string[]; fallback?: string | null } = {}) {
  return vi.fn<Ask>(async ({ months }) => {
    const asked = months.length === 0 ? (fallback === null ? [] : [fallback]) : months
    return { kind: 'ready', range, available, pages: asked.filter((m) => available.includes(m)).map(fakePage) }
  })
}

const group = (name: string, codes: string[], sortOrder: number): StatsRxGroup => ({ id: `g-${name}`, name, codes, sortOrder })
const DOSU = group('도수', ['D100'], 0)
const JUSA = group('관절 주사', ['J100', 'J200'], 1)
const BLOCK = group('신경차단', ['N100'], 2)
const GROUPS = [DOSU, JUSA, BLOCK]

type Props = ComponentProps<typeof InjWeekSection>
function draw(over: Partial<Props> = {}) {
  const props: Props = { ask: worker(), loads: 1, loadedOn: '2026-12-03', hospitalName: '샘플정형외과', groups: GROUPS, onEditGroups: vi.fn(), ...over }
  const tree = (p: Props) => (
    <StatsCard title="원장님 보고 문장">
      <InjWeekSection {...p} />
    </StatsCard>
  )
  const view = render(tree(props))
  return { props, rerender: (more: Partial<Props>) => view.rerender(tree({ ...props, ...more })) }
}

const part = () => screen.getByRole('heading', { level: 3, name: TITLE }).closest('section')!
const shown = () => screen.findByRole('heading', { level: 3, name: TITLE })
const papers = () => [...document.querySelectorAll('[data-print-inj]')]
const monthGroup = () => within(part()).getByRole('group', { name: '달' })
const prevButton = () => within(monthGroup()).getByRole('button', { name: '앞 달' })
const nextButton = () => within(monthGroup()).getByRole('button', { name: '다음 달' })
const printButton = () => within(part()).getByRole('button', { name: '인쇄' })
const spanButton = (name: '이 달만' | '최근 3달') => within(within(part()).getByRole('group', { name: '인쇄할 달' })).getByRole('button', { name })
const groupSelect = () => within(part()).getByRole('combobox', { name: '치료 묶음' }) as HTMLSelectElement
const optionNames = () => [...groupSelect().options].map((o) => o.textContent)
const valueName = () => groupSelect().selectedOptions[0]?.textContent
// 묶음 칸에서 이름으로 고른다(값 모양은 보지 않는다)
const chooseGroup = (name: string) => {
  const option = [...groupSelect().options].find((o) => o.textContent === name)!
  fireEvent.change(groupSelect(), { target: { value: option.value } })
}
// 종이 머리 묶음 꼬리표의 묶음 이름. 꼬리표 앞말('… 묶음: ')은 종이 몫(treat-week TASK-4)이라 보지 않는다.
// 원장님별 치료율 장은 꼬리표 '묶음: {고른 묶음} · {함께 볼 묶음}…'의 첫 이름(그 장이 보는 고른 묶음)
const paperGroup = (paper: Element) => {
  const chips = [...paper.querySelectorAll('[data-part="chip"]')].map((chip) => chip.textContent ?? '')
  const main = chips.find((text) => text.includes(' 묶음: '))?.split(' 묶음: ')[1]
  return main ?? chips.find((text) => text.startsWith('묶음: '))?.slice('묶음: '.length).split(' · ')[0]
}
// 그 묶음 열쇠로 부른 묻기만(함께 볼 묶음 묻기가 섞여 있다)
const requestsOf = (ask: Ask, g: StatsRxGroup) => vi.mocked(ask).mock.calls.map(([request]) => request).filter((request) => request.group === groupKey(g.codes, g))
const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING
const memo = () => within(part()).queryByRole('textbox', { name: MEMO }) as HTMLTextAreaElement | null

// '맨 위 요약' 고른 값(stats-board AC-10055.4)은 이 브라우저 저장소에 남는다 — 앞 시험의 값이 뒤 시험으로 넘어가지 않게 비운다
beforeEach(() => localStorage.clear())

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete document.documentElement.dataset.printMode
})

describe('AC-8402.1: [보고] 탭 카드', () => {
  it('AC-8402.1: 카드는 h3 제목 · 설명 한 줄이고, Worker 답이 오면 고른 달 종이가 있다', async () => {
    draw()
    await shown()
    expect(within(part()).getByText(DESC)).toBeTruthy()
    await waitFor(() => expect(papers()).toHaveLength(3))
  })

  it.each<[string, InjWeekView]>([
    ['none', { kind: 'none' }],
    ['old-helper', { kind: 'old-helper' }],
  ])('AC-8402.1: Worker 답이 %s이면 카드를 그리지 않는다', async (_name, view) => {
    const ask = vi.fn<Ask>(async () => view)
    draw({ ask })
    await waitFor(() => expect(ask).toHaveBeenCalled())
    await act(async () => undefined)
    expect(screen.queryByRole('heading', { name: TITLE })).toBeNull()
    expect(papers()).toHaveLength(0)
  })
})

describe('AC-8402.2 · AC-1907.6: 고르기 줄(비트 불러옴은 지금 그대로)', () => {
  it('AC-8402.2: 처음 달은 Worker 기본 달(달 목록 없이 묻고 받은 장의 달)이고 ◀ YYYY년 M월 ▶ · 고를 수 있는 달 글이 있다', async () => {
    const { props } = draw()
    await shown()
    expect(vi.mocked(props.ask).mock.calls[0]![0]).toEqual({ months: [], group: groupKey(JUSA.codes, JUSA) })
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    expect(within(part()).getByText('고를 수 있는 달: 비트로 불러온 기간(2026.09.01 ~ 2026.11.14) 안')).toBeTruthy()
    expect(prevButton().getAttribute('aria-disabled')).not.toBe('true')
    expect(nextButton().getAttribute('aria-disabled')).not.toBe('true')
  })

  it('AC-8402.2: 앞 달·다음 달이 available에 없으면 그 단추는 aria-disabled이고 눌러도 묻지 않는다', async () => {
    const ask = worker({ fallback: '2026-11' })
    draw({ ask })
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    expect(nextButton().getAttribute('aria-disabled')).toBe('true')
    const before = ask.mock.calls.length
    fireEvent.click(nextButton())
    await act(async () => undefined)
    expect(ask.mock.calls.length).toBe(before)
    fireEvent.click(prevButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    fireEvent.click(prevButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 9월')).toBeTruthy())
    expect(prevButton().getAttribute('aria-disabled')).toBe('true')
    expect(requestsOf(ask, JUSA).at(-1)).toEqual({ months: ['2026-09'], group: groupKey(JUSA.codes, JUSA) })
  })

  it("AC-8402.2·AC-1907.6: 치료 묶음 고르기는 묶음 이름이고 처음은 이름에 '주사'가 든 첫 묶음(defaultInjGroup), 바꾸면 그 묶음 열쇠로 다시 묻는다", async () => {
    const { props } = draw()
    await shown()
    expect(optionNames()).toEqual(['도수', '관절 주사', '신경차단'])
    expect(valueName()).toBe('관절 주사')
    const before = vi.mocked(props.ask).mock.calls.length
    chooseGroup('신경차단')
    await waitFor(() => expect(vi.mocked(props.ask).mock.calls.slice(before)[0]?.[0]).toEqual({ months: ['2026-10'], group: groupKey(BLOCK.codes, BLOCK) }))
    expect(valueName()).toBe('신경차단')
  })

  it("AC-8402.2: 이름에 '주사'가 든 묶음이 없으면 첫 묶음이다", async () => {
    const { props } = draw({ groups: [DOSU, BLOCK] })
    await shown()
    expect(vi.mocked(props.ask).mock.calls[0]![0].group).toBe(groupKey(DOSU.codes, DOSU))
    expect(groupSelect().selectedOptions[0]!.textContent).toBe('도수')
  })

  it('AC-8402.2: 인쇄할 달 [이 달만][최근 3달]은 aria-pressed이고 처음은 이 달만이다 · [인쇄]가 있다', async () => {
    draw()
    await shown()
    expect(spanButton('이 달만').getAttribute('aria-pressed')).toBe('true')
    expect(spanButton('최근 3달').getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(printButton().getAttribute('aria-disabled')).not.toBe('true')
  })

  it('AC-8402.2·AC-8402.5: 묶음이 없으면 묶음 고르기는 누를 수 없는 묶음 없음 하나이고 묻지 않는다', async () => {
    const { props } = draw({ groups: [] })
    await shown()
    expect(groupSelect().disabled).toBe(true)
    expect([...groupSelect().options].map((o) => o.textContent)).toEqual(['묶음 없음'])
    expect(props.ask).not.toHaveBeenCalled()
  })
})

describe('AC-8402.3 · AC-8405.5 · AC-2565.3: 달마다 종이 세 장(원장님별 치료율 더함)과 종이 아래 글', () => {
  it('AC-8402.3·AC-8405.5·AC-2565.3: 한 달이면 종이 세 장(모두 data-print-inj 종이)과 한 달 글이다', async () => {
    draw()
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    for (const paper of papers()) expect(paper.tagName).toBe('ARTICLE')
    expect(within(part()).getByText(ONE_CAPTION)).toBeTruthy()
  })

  it('AC-8402.3·AC-2565.3: [최근 3달]은 고른 달과 그 앞 두 달 가운데 available에 있는 달(오래된 차례)을 묻고 달마다 세 장, 아홉 장 글이다', async () => {
    const ask = worker({ fallback: '2026-11' })
    draw({ ask })
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    fireEvent.click(spanButton('최근 3달'))
    expect(spanButton('최근 3달').getAttribute('aria-pressed')).toBe('true')
    expect(spanButton('이 달만').getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(papers()).toHaveLength(9))
    expect(requestsOf(ask, JUSA).at(-1)!.months).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(within(part()).getByText(THREE_CAPTION)).toBeTruthy()
  })

  it('AC-8402.3·AC-2565.3: 앞 달이 available에 없으면 빼고 묻고, 두 달이면 여섯 장 글이다', async () => {
    draw()
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(within(part()).getByText(TWO_CAPTION)).toBeTruthy()
    fireEvent.click(spanButton('이 달만'))
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(within(part()).getByText(ONE_CAPTION)).toBeTruthy()
  })
})

describe('AC-8402.4: 직접 덧붙일 말 칸', () => {
  it('AC-8402.4: 종이가 있으면 칸(placeholder)과 저장 안 됨 글이 있다', async () => {
    draw()
    await shown()
    await waitFor(() => expect(memo()).not.toBeNull())
    expect(memo()!.tagName).toBe('TEXTAREA')
    expect(memo()!.getAttribute('placeholder')).toBe('예: 재진 상담 문구 다시 정하기')
    expect(within(part()).getByText(MEMO_HINT)).toBeTruthy()
  })

  it('AC-8402.4: 쓴 글은 묻기(Worker)로 가지 않고 브라우저 저장소에도 두지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { props } = draw()
    await shown()
    await waitFor(() => expect(memo()).not.toBeNull())
    const before = vi.mocked(props.ask).mock.calls.length
    fireEvent.change(memo()!, { target: { value: '재진 상담 문구 다시 정하기' } })
    await act(async () => undefined)
    expect(memo()!.value).toBe('재진 상담 문구 다시 정하기')
    expect(vi.mocked(props.ask).mock.calls.length).toBe(before)
    for (const [request] of vi.mocked(props.ask).mock.calls) expect(Object.keys(request).sort()).toEqual(['group', 'months'])
    expect(setItem).not.toHaveBeenCalled()
  })

  it('AC-8402.4: 쓴 글은 1장 총평에 직접 쓴 말로 바로 실린다(2장에는 없다)', async () => {
    draw()
    await shown()
    await waitFor(() => expect(memo()).not.toBeNull())
    fireEvent.change(memo()!, { target: { value: '재진 상담 문구 다시 정하기' } })
    const [first, second] = papers() as HTMLElement[]
    expect(within(first!).getByText('직접 쓴 말: 재진 상담 문구 다시 정하기')).toBeTruthy()
    expect(within(second!).queryByText(/직접 쓴 말/)).toBeNull()
  })
})

describe('AC-8402.5 · AC-1901.1 · AC-1907.6: 묶음 없음 상자', () => {
  const box = () => within(part()).getByRole('heading', { name: NO_GROUP_TITLE }).parentElement!

  it('AC-8402.5 · AC-10045.6: 불러온 묶음이 없으면 종이 대신 상자 + [묶음 고치기]이고 [인쇄]는 aria-disabled, 직접 쓰는 칸이 없다', async () => {
    const { props } = draw({ groups: [] })
    await shown()
    expect(within(box()).getByText(NO_GROUP_TEXT)).toBeTruthy()
    expect(papers()).toHaveLength(0)
    expect(memo()).toBeNull()
    expect(printButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(within(box()).getByRole('button', { name: '묶음 고치기' }))
    expect(props.onEditGroups).toHaveBeenCalledTimes(1)
  })

  it('AC-8402.5 · AC-10045.6: Worker가 no-group이면 같은 상자이고 [인쇄]를 눌러도 인쇄하지 않는다', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    draw({ ask: vi.fn<Ask>(async () => ({ kind: 'no-group' })) })
    await shown()
    await waitFor(() => expect(within(box()).getByText(NO_GROUP_TEXT)).toBeTruthy())
    expect(papers()).toHaveLength(0)
    expect(printButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(printButton())
    expect(print).not.toHaveBeenCalled()
    expect(document.documentElement.dataset.printMode).toBeUndefined()
  })
})

describe('AC-8402.6 · AC-1907.6: 불러온 기간 밖의 달', () => {
  it('AC-8402.6: 다시 불러와 고른 달이 available에서 빠지면 상자이고 [인쇄]는 aria-disabled, ◀▶는 available 안 가장 가까운 달로 간다', async () => {
    const first = worker()
    const { rerender } = draw({ ask: first })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    const moved = worker({ range: { from: '2026-11-01', to: '2026-12-02' }, available: ['2026-11', '2026-12'], fallback: '2026-11' })
    rerender({ ask: moved, loads: 2 })
    await waitFor(() => expect(within(part()).getByRole('heading', { name: '10월은 불러온 기간 밖이에요' })).toBeTruthy())
    expect(moved.mock.calls[0]![0]).toEqual({ months: ['2026-10'], group: groupKey(JUSA.codes, JUSA) })
    expect(
      within(part()).getByText(
        '지금 불러온 기간은 2026.11.01 ~ 2026.12.02예요. 위 기간 카드에서 10월이 들어가게 고른 뒤 [이 기간 불러오기]를 누르면 보여요. 전월 대비를 보려면 그 앞 달(9월)도 함께 불러와 주세요.',
      ),
    ).toBeTruthy()
    expect(papers()).toHaveLength(0)
    expect(memo()).toBeNull()
    expect(printButton().getAttribute('aria-disabled')).toBe('true')
    expect(prevButton().getAttribute('aria-disabled')).toBe('true')
    expect(nextButton().getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(requestsOf(moved, JUSA).at(-1)!.months).toEqual(['2026-11'])
  })

  it('AC-8402.6: 1월의 앞 달은 그 앞 해 12월이다', async () => {
    const ask = worker({ range: { from: '2026-02-01', to: '2026-03-31' }, available: ['2026-02', '2026-03'], fallback: '2026-03' })
    const first = vi.fn<Ask>(async () => ({ kind: 'ready', range: { from: '2026-01-01', to: '2026-01-31' }, available: ['2026-01'], pages: [fakePage('2026-01')] }))
    const { rerender } = draw({ ask: first })
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 1월')).toBeTruthy())
    rerender({ ask, loads: 2 })
    await waitFor(() => expect(within(part()).getByText(/그 앞 달\(12월\)도 함께 불러와 주세요\.$/)).toBeTruthy())
  })

  it('AC-8402.6: available이 비면 불러온 범위 첫 날의 달을 고른 달로 보고 상자이고 ◀▶ 둘 다 aria-disabled다', async () => {
    draw({ ask: worker({ range: { from: '2026-11-05', to: '2026-11-20' }, available: [], fallback: null }) })
    await shown()
    await waitFor(() => expect(within(part()).getByRole('heading', { name: '11월은 불러온 기간 밖이에요' })).toBeTruthy())
    expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy()
    expect(prevButton().getAttribute('aria-disabled')).toBe('true')
    expect(nextButton().getAttribute('aria-disabled')).toBe('true')
    expect(printButton().getAttribute('aria-disabled')).toBe('true')
    expect(papers()).toHaveLength(0)
  })
})

describe('AC-8402.7: 새로 불러오면 다시 묻기 · 실패', () => {
  it('AC-8402.7: 불러오기 수가 바뀌면 같은 달·묶음으로 다시 묻고, 묻는 동안은 앞 종이를 그대로 둔다', async () => {
    const { rerender } = draw({ groups: GROUPS })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(6))
    let answer: (view: InjWeekView) => void = () => undefined
    const later = vi.fn<Ask>(() => new Promise<InjWeekView>((resolve) => (answer = resolve)))
    rerender({ ask: later, loads: 2 })
    await waitFor(() => expect(later).toHaveBeenCalledTimes(1))
    expect(later.mock.calls[0]![0]).toEqual({ months: ['2026-09', '2026-10'], group: groupKey(JUSA.codes, JUSA) })
    expect(papers()).toHaveLength(6)
    await act(async () => answer({ kind: 'ready', range: RANGE, available: AVAILABLE, pages: [fakePage('2026-10')] }))
    await waitFor(() => expect(papers()).toHaveLength(3))
  })

  it('AC-8402.7: 실패하면 종이 자리에 받은 번호의 오류 카드다', async () => {
    const { rerender } = draw()
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    rerender({ ask: vi.fn<Ask>(async () => Promise.reject({ code: 'E-ANALYZE-TIMEOUT' })), loads: 2 })
    await waitFor(() => expect(within(part()).getByRole('alert').textContent).toContain('오류 번호 E-ANALYZE-TIMEOUT'))
    expect(papers()).toHaveLength(0)
    expect(memo()).toBeNull()
    expect(printButton().getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-8402.7: 모르는 실패(failed 포함)는 E-ANALYZE-FAILED 카드다', async () => {
    draw({ ask: vi.fn<Ask>(async () => Promise.reject(new Error('가짜'))) })
    await shown()
    await waitFor(() => expect(within(part()).getByRole('alert').textContent).toContain('오류 번호 E-ANALYZE-FAILED'))
    expect(papers()).toHaveLength(0)
  })

  it('AC-8402.7: 늦게 온 앞 답은 새 답을 덮지 않는다', async () => {
    let slow: (view: InjWeekView) => void = () => undefined
    const ask = vi.fn<Ask>(({ months }) =>
      months.length === 0
        ? new Promise<InjWeekView>((resolve) => (slow = resolve))
        : Promise.resolve({ kind: 'ready', range: RANGE, available: AVAILABLE, pages: months.map(fakePage) }),
    )
    const { rerender } = draw({ ask })
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    rerender({ ask: worker({ fallback: '2026-11' }), loads: 2 })
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    await act(async () => slow({ kind: 'ready', range: RANGE, available: AVAILABLE, pages: [fakePage('2026-09')] }))
    expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy()
  })
})

describe('AC-8404.1: 인쇄', () => {
  const printCss = () => [...part().querySelectorAll('style')].map((s) => s.textContent ?? '').join('')

  it('AC-8404.1: [인쇄]는 <html data-print-mode="inj-week">를 둔 채 window.print()를 부르고 afterprint에서 표시를 지운다', async () => {
    const seen: (string | undefined)[] = []
    const print = vi.spyOn(window, 'print').mockImplementation(() => void seen.push(document.documentElement.dataset.printMode))
    draw()
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    fireEvent.click(printButton())
    expect(print).toHaveBeenCalledTimes(1)
    expect(seen).toEqual(['inj-week'])
    expect(document.documentElement.getAttribute('data-print-mode')).toBe('inj-week')
    act(() => void window.dispatchEvent(new Event('afterprint')))
    expect(document.documentElement.hasAttribute('data-print-mode')).toBe(false)
  })

  it('AC-8404.1: [인쇄]는 종이마다 높이를 재어 A4 가로 한 쪽(여백 10mm까지 견디게 안쪽 1040×700px)에 들게 줄일 비율 --inj-zoom을 둔다(0.75 아래로는 안 줄임)', async () => {
    vi.spyOn(window, 'print').mockImplementation(() => {})
    draw()
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    const [first, second] = papers() as HTMLElement[]
    const size = (el: HTMLElement, w: number, h: number) => {
      Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => w })
      Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => (el.style.minHeight === '0px' || el.style.minHeight === '0' ? h : Math.max(h, 790)) })
    }
    size(first!, 1120, 790) // 높이가 더 빠듯: 700 / 790
    size(second!, 1120, 1200) // 아주 김: 0.75에서 멈춤
    fireEvent.click(printButton())
    expect(first!.style.getPropertyValue('--inj-zoom')).toBe((700 / 790).toFixed(3))
    expect(second!.style.getPropertyValue('--inj-zoom')).toBe('0.750')
    expect(first!.style.minHeight).toBe('') // 잰 뒤 화면 모양 그대로
  })

  it('AC-8404.1: 인쇄 규칙은 인쇄 때만 · 이름 있는 쪽 @page inj-week A4 가로 · 표시가 있을 때만 종이 밖을 감추고 종이마다 새 쪽이다', async () => {
    draw()
    await shown()
    const css = printCss()
    expect(css).toMatch(/^@media print \{/)
    expect(css).toContain('@page inj-week { size: A4 landscape; margin: 8mm; }')
    expect(css).toContain('html[data-print-mode="inj-week"] body *:not([data-print-inj], [data-print-inj] *, :has([data-print-inj])) { display: none !important; }')
    expect(css).toMatch(/html\[data-print-mode="inj-week"\] :has\(\[data-print-inj\]\) \{[^}]*margin: ?0;[^}]*padding: ?0;[^}]*border: ?0;[^}]*box-shadow: ?none;[^}]*background: ?none;[^}]*gap: ?0;[^}]*max-width: ?none;/)
    expect(css).toMatch(/html\[data-print-mode="inj-week"\] \[data-print-inj\] \{[^}]*page: inj-week;[^}]*break-after: page;[^}]*print-color-adjust: exact;/)
    // 종이를 감싼 칸(옆으로 밀리는 칸 · grid w-max)은 인쇄 때 펼친다 — 아니면 종이가 내용 폭으로 늘어나 쪽 오른쪽이 잘린다(최종 검토)
    expect(css).toMatch(/html\[data-print-mode="inj-week"\] :has\(\[data-print-inj\]\) \{[^}]*display: ?block;[^}]*width: ?auto;[^}]*min-width: ?0;[^}]*overflow: ?visible;/)
    // 종이는 화면 폭(A4 가로 1120px) 그대로 두고 [인쇄]가 잰 비율(--inj-zoom)로 줄여 한 쪽에 넣는다
    expect(css).toMatch(/html\[data-print-mode="inj-week"\] \[data-print-inj\] \{[^}]*zoom: ?var\(--inj-zoom, ?0\.94\);/)
    expect(css).not.toMatch(/\[data-print-inj\] \{[^}]*[^-]width: ?auto/)
    // 규칙 글자에는 HTML로 바뀌는 글자가 없다(서버 그림에서도 그대로 읽힌다)
    expect(css).not.toMatch(/[<>&]/)
  })

  it('AC-8404.1: 종이를 감추는 규칙은 표시가 있을 때만 걸린다(월간 보고서 인쇄는 그대로)', async () => {
    draw()
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    const paperRule = 'html[data-print-mode="inj-week"] [data-print-inj]'
    expect(document.querySelectorAll(paperRule)).toHaveLength(0)
    document.documentElement.dataset.printMode = 'inj-week'
    expect([...document.querySelectorAll(paperRule)]).toEqual(papers())
  })
})

// ── 저장본 카드(spec inj-save REQ-8205 · treat-week REQ-1907, 시안 docs/mockups/inj-save 시안 1 · docs/mockups/treat-week 2판) ──
// 저장본 묻기는 savedAsk(공유 약속)다. 여기서는 카드 글 · 고르기 줄 · 종이 장수·묶음 이름·저장 시각 · 상자 · 오류 카드만 본다
describe('REQ-8205 · REQ-1907: 저장본 카드', () => {
  const ADMIN_DESC = '원장님별로 주마다 신환·재진 치료율과 진료비를 봐요. 그 병원 비트 PC가 저장한 달만 고를 수 있어요.'
  const CLINIC_DESC = '원장님별로 주마다 신환·재진 치료율과 진료비를 봐요. 비트 PC가 저장한 달만 고를 수 있어요.'
  const EMPTY_TITLE = '아직 저장된 치료 현황이 없어요'
  const ADMIN_EMPTY = '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.'
  const CLINIC_EMPTY = '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.'
  const unsavedTitle = (name: string) => `'${name}' 묶음은 아직 저장되지 않았어요`
  const ADMIN_UNSAVED = '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 이 묶음도 최근 3달이 저절로 저장돼요.'
  const CLINIC_UNSAVED = '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 이 묶음도 최근 3달이 저절로 저장돼요.'
  const SAVED_NO_GROUP_TEXT = "치료율을 셀 처방 묶음이 있어야 해요. [진료·처방] 탭 '처방 묶음'에서 묶음을 만들면 다음 저장부터 보여요."
  const ADMIN_NOTE_OCT = '그 병원 비트 PC에서 11월 15일 07:52에 저장한 숫자예요 · 저장된 달: 2026년 9월 ~ 11월'

  // 저장본 한 달: to = 그 달 안 불러온 끝 날, savedAt = updated_at(ISO), grp = 그 줄의 묶음 열쇠(기본은 관절 주사)
  const JUSA_KEY = groupKey(JUSA.codes, JUSA)
  const BLOCK_KEY = groupKey(BLOCK.codes, BLOCK)
  const OLD_KEY = 't0123456789abcdef' // 묶음 처방을 고치기 전 옛 열쇠 — 지금 묶음 누구와도 다르다
  const savedRow = (month: string, savedAt: string, { to, group = '관절 주사', grp = JUSA_KEY }: { to?: string; group?: string; grp?: string } = {}): InjWeekSaved => ({
    month,
    grp,
    group,
    savedAt,
    page: { month: fakeMonth(month, to), previous: null, ...MORE },
  })
  // 관절 주사: 9월·10월은 말일까지, 11월은 14일까지 저장(기본 달 = 말일까지 저장한 가장 새 달 = 10월)
  const SEP = savedRow('2026-09', '2026-10-01T00:10:00+00:00')
  const OCT = savedRow('2026-10', '2026-11-14T22:52:07.123+00:00')
  const NOV = savedRow('2026-11', '2026-11-14T15:30:00Z', { to: '2026-11-14' })
  // 신경차단: 10월(말일까지)·11월(14일까지)만, 저장 시각이 관절 주사와 다르다
  const B_OCT = savedRow('2026-10', '2026-11-13T01:05:00Z', { group: '신경차단', grp: BLOCK_KEY })
  const B_NOV = savedRow('2026-11', '2026-11-14T03:20:00Z', { to: '2026-11-14', group: '신경차단', grp: BLOCK_KEY })
  // 옛 열쇠 줄(8월): 어느 묶음에도 섞이지 않는다
  const OLD_AUG = savedRow('2026-08', '2026-09-01T00:00:00Z', { group: '주사', grp: OLD_KEY })
  // 표 읽기 차례(달, 같은 달은 grp)처럼 묶음이 섞여 온다
  const ROWS = [OLD_AUG, SEP, B_OCT, OCT, B_NOV, NOV]
  // 처방이 빈 묶음: 목록에서 빠진다
  const EMPTY = group('빈 주사', [], 4)
  const view = (rows: InjWeekSaved[], who: InjWeekSavedView['who'] = 'admin', chosen?: string | null): InjWeekSavedView => ({
    who,
    state: { kind: 'ready', rows },
    ...(chosen === undefined ? {} : { chosen }),
  })
  // Worker 묻기는 다른 달을 답한다 — 저장본 카드가 이것을 쓰면 시험이 깨진다
  const elsewhere = () => worker({ range: { from: '2026-01-01', to: '2026-03-31' }, available: ['2026-01', '2026-02', '2026-03'], fallback: '2026-03' })
  const drawSaved = (saved: InjWeekSavedView, over: Partial<Props> = {}) => draw({ ask: elsewhere(), loads: 0, loadedOn: '', saved, ...over })
  const paperRight = (paper: Element) => paper.querySelector('[data-part="band-right"]')!.textContent ?? ''
  const atOctober = async () => {
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    await waitFor(() => expect(papers()).toHaveLength(3))
  }
  // 고르기 줄이 치료 묶음 칸 하나뿐(달·인쇄할 달·[인쇄]·안내 한 줄·직접 쓰는 칸·종이 없음)
  const onlyGroupTool = () => {
    expect(within(part()).getAllByRole('combobox')).toHaveLength(1)
    expect(within(part()).queryByRole('group', { name: '달' })).toBeNull()
    expect(within(part()).queryByRole('group', { name: '인쇄할 달' })).toBeNull()
    expect(within(part()).queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(within(part()).queryByText(/저장한 숫자예요/)).toBeNull()
    expect(memo()).toBeNull()
    expect(papers()).toHaveLength(0)
  }

  it('AC-8205.2·AC-1901.1: 보는 중(관리자)이면 제목 · 관리자 설명이고 Worker 묻기는 쓰지 않는다', async () => {
    const { props } = drawSaved(view(ROWS, 'admin'))
    await shown()
    expect(within(part()).getByText(ADMIN_DESC)).toBeTruthy()
    expect(within(part()).queryByText(DESC)).toBeNull()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(props.ask).not.toHaveBeenCalled()
  })

  it('AC-8205.2·AC-1901.1: 그 병원이면 그 병원 설명이다', async () => {
    drawSaved(view(ROWS, 'clinic'))
    await shown()
    expect(within(part()).getByText(CLINIC_DESC)).toBeTruthy()
    expect(within(part()).queryByText(ADMIN_DESC)).toBeNull()
  })

  it('AC-8205.3·AC-1907.2: 처음 달은 그 묶음이 말일까지 저장한 가장 새 달이고 ◀▶는 그 묶음이 저장된 달 사이만 간다(다른 묶음·옛 열쇠 달은 없음)', async () => {
    drawSaved(view(ROWS))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    expect(prevButton().getAttribute('aria-disabled')).not.toBe('true')
    expect(nextButton().getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    expect(nextButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(prevButton())
    fireEvent.click(prevButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 9월')).toBeTruthy())
    expect(prevButton().getAttribute('aria-disabled')).toBe('true')
    await waitFor(() => expect(papers()).toHaveLength(3))
  })

  it('AC-8205.3: 말일까지 저장한 달이 없으면 처음 달은 가장 새 달이다', async () => {
    drawSaved(view([savedRow('2026-11', '2026-11-14T15:30:00Z', { to: '2026-11-14' })]))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    expect(prevButton().getAttribute('aria-disabled')).toBe('true')
    expect(nextButton().getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-8205.3: 저장본 카드에는 [묶음 고치기]·비트 묶음 없음 상자·기간 밖 상자·고를 수 있는 달 글이 없다', async () => {
    drawSaved(view(ROWS))
    await atOctober()
    expect(within(part()).queryByRole('heading', { name: NO_GROUP_TITLE })).toBeNull()
    expect(within(part()).queryByRole('button', { name: '묶음 고치기' })).toBeNull()
    expect(within(part()).queryByText(/불러온 기간 밖이에요/)).toBeNull()
    expect(within(part()).queryByText(/고를 수 있는 달/)).toBeNull()
  })

  it('AC-8205.3·AC-1907.2: [최근 3달]은 고른 달과 그 앞 두 달 가운데 그 묶음이 저장한 달이고 [인쇄]는 inj-week 그대로다', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    drawSaved(view(ROWS))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    expect(spanButton('이 달만').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(within(part()).getByText(TWO_CAPTION)).toBeTruthy()
    fireEvent.click(nextButton())
    await waitFor(() => expect(papers()).toHaveLength(9))
    expect(within(part()).getByText(THREE_CAPTION)).toBeTruthy()
    expect(papers().map(paperGroup)).toEqual(Array(9).fill('관절 주사'))
    expect(printButton().getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(printButton())
    expect(print).toHaveBeenCalledTimes(1)
    expect(document.documentElement.dataset.printMode).toBe('inj-week')
  })

  it('AC-8205.4·AC-1907.2: 관리자 안내 한 줄은 고른 달 저장 시각(한국 시각)과 그 묶음이 저장된 달 범위이고, 달을 바꾸면 그 달 시각이다', async () => {
    drawSaved(view(ROWS, 'admin'))
    await shown()
    await waitFor(() => expect(within(part()).getByText(ADMIN_NOTE_OCT)).toBeTruthy())
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(part()).getByText('그 병원 비트 PC에서 11월 15일 00:30에 저장한 숫자예요 · 저장된 달: 2026년 9월 ~ 11월')).toBeTruthy())
  })

  it('AC-8205.4: 그 병원 안내 한 줄은 저장 시각과 다시 불러오기 글이다', async () => {
    drawSaved(view(ROWS, 'clinic'))
    await shown()
    await waitFor(() => expect(within(part()).getByText('비트 PC에서 11월 15일 07:52에 저장한 숫자예요 · 이 PC에서 비트를 불러오면 새 숫자로 바뀌어요')).toBeTruthy())
    expect(within(part()).queryByText(/저장된 달:/)).toBeNull()
  })

  it('AC-8205.4: 저장된 달이 해를 넘으면 양쪽 해, 한 달이면 하나다', async () => {
    drawSaved(view([savedRow('2025-12', '2026-01-02T01:00:00Z'), savedRow('2026-01', '2026-02-01T23:15:00Z'), savedRow('2026-02', '2026-03-01T00:00:00Z')]))
    await shown()
    await waitFor(() => expect(within(part()).getByText('그 병원 비트 PC에서 3월 1일 09:00에 저장한 숫자예요 · 저장된 달: 2025년 12월 ~ 2026년 2월')).toBeTruthy())
    cleanup()
    drawSaved(view([SEP]))
    await shown()
    await waitFor(() => expect(within(part()).getByText('그 병원 비트 PC에서 10월 1일 09:10에 저장한 숫자예요 · 저장된 달: 2026년 9월')).toBeTruthy())
  })

  it("AC-8205.5: 종이 세 장 모두 머리 오른쪽 둘째 줄이 '{YYYY-MM-DD HH:mm} 저장'이고 묶음 꼬리표는 저장본 묶음 이름이다", async () => {
    drawSaved(view(ROWS))
    await atOctober()
    for (const paper of papers()) {
      expect(paperRight(paper)).toContain('2026-11-15 07:52 저장')
      expect(paperRight(paper)).not.toContain('불러옴')
      expect(paperGroup(paper)).toBe('관절 주사')
    }
  })

  it('AC-8205.5: 최근 3달이면 장마다 그 달 저장본의 시각·묶음 이름이고, 직접 덧붙일 말 칸·종이 아래 글은 그대로다', async () => {
    drawSaved(view(ROWS))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    fireEvent.click(nextButton())
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(9))
    expect(papers().map(paperRight).map((text) => text.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} 저장/)?.[0])).toEqual([
      '2026-10-01 09:10 저장',
      '2026-10-01 09:10 저장',
      '2026-10-01 09:10 저장',
      '2026-11-15 07:52 저장',
      '2026-11-15 07:52 저장',
      '2026-11-15 07:52 저장',
      '2026-11-15 00:30 저장',
      '2026-11-15 00:30 저장',
      '2026-11-15 00:30 저장',
    ])
    expect(papers().map(paperGroup)).toEqual(Array(9).fill('관절 주사'))
    expect(memo()).not.toBeNull()
    expect(within(part()).getByText(MEMO_HINT)).toBeTruthy()
    fireEvent.change(memo()!, { target: { value: '재진 상담 문구 다시 정하기' } })
    expect(within(papers()[0] as HTMLElement).getByText('직접 쓴 말: 재진 상담 문구 다시 정하기')).toBeTruthy()
  })

  it('AC-8205.6·AC-1907.4: 그 병원은 저장본이 없으면 지금처럼 고르기 줄 없이 상자이고 직접 덧붙일 말 칸·[인쇄]·종이가 없다', async () => {
    drawSaved(view([], 'clinic', BLOCK.id))
    await shown()
    const box = within(part()).getByRole('heading', { level: 4, name: EMPTY_TITLE }).parentElement!
    expect(within(box).getByText(CLINIC_EMPTY)).toBeTruthy()
    expect(within(part()).queryByRole('group', { name: '달' })).toBeNull()
    expect(within(part()).queryByRole('combobox')).toBeNull()
    expect(within(part()).queryByRole('group', { name: '인쇄할 달' })).toBeNull()
    expect(within(part()).queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(memo()).toBeNull()
    expect(papers()).toHaveLength(0)
  })

  it('AC-8205.7: 저장본 읽기에 실패하면 고르기 줄 없이 제목·설명 아래 E-STATS-READ-FAILED 오류 카드다', async () => {
    const { props } = drawSaved({ who: 'admin', state: { kind: 'failed', code: 'E-STATS-READ-FAILED' }, chosen: BLOCK.id })
    await shown()
    expect(within(part()).getByText(ADMIN_DESC)).toBeTruthy()
    expect(within(part()).getByRole('alert').textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    expect(within(part()).queryByRole('group', { name: '달' })).toBeNull()
    expect(within(part()).queryByRole('combobox')).toBeNull()
    expect(within(part()).queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(papers()).toHaveLength(0)
    expect(props.ask).not.toHaveBeenCalled()
  })

  describe('REQ-1907: 저장본 카드에서 아무 묶음이나 골라 바로 보기', () => {
    it.each<InjWeekSavedView['who']>(['admin', 'clinic'])(
      'AC-1907.1: (%s) 고른 묶음 저장본이 있으면 고르기 줄은 달 ◀▶ · 치료 묶음 · 인쇄할 달 · [인쇄] · 안내 한 줄 차례이고, 묶음 칸은 누를 수 있으며 title이 없고 목록은 처방이 든 묶음(묶음 차례)이다',
      async (who) => {
        drawSaved(view(ROWS, who), { groups: [...GROUPS, EMPTY] })
        await atOctober()
        expect(groupSelect().disabled).toBe(false)
        expect(groupSelect().hasAttribute('title')).toBe(false)
        expect(optionNames()).toEqual(['도수', '관절 주사', '신경차단'])
        expect(valueName()).toBe('관절 주사')
        const note = within(part()).getByText(/저장한 숫자예요/)
        const order = [monthGroup(), groupSelect(), within(part()).getByRole('group', { name: '인쇄할 달' }), printButton(), note]
        const tools = monthGroup().parentElement!.parentElement!
        for (const [i, el] of order.entries()) {
          expect(tools.contains(el)).toBe(true)
          if (i > 0) expect(order[i - 1]!.compareDocumentPosition(el) & FOLLOWING).toBeTruthy()
        }
      },
    )

    it("AC-1907.1: 처음 값은 injGroupChoice(목록, chosen) — 고른 묶음 id가 목록에 있으면 그 묶음이고 종이도 그 묶음 저장본이다", async () => {
      drawSaved(view(ROWS, 'admin', BLOCK.id), { groups: [...GROUPS, EMPTY] })
      await atOctober()
      expect(valueName()).toBe('신경차단')
      expect(papers().map(paperGroup)).toEqual(['신경차단', '신경차단', '신경차단'])
      expect(paperRight(papers()[0]!)).toContain('2026-11-13 10:05 저장')
    })

    it.each<[string, string | null | undefined]>([
      ['지운 묶음 id', 'g-지운 묶음'],
      ['처방이 빈 묶음 id', 'g-빈 주사'],
      ['null', null],
      ['없음', undefined],
    ])("AC-1907.1: 고른 묶음이 %s이면 처음 값은 이름에 '주사'가 든 첫 묶음이다", async (_name, chosen) => {
      drawSaved(view(ROWS, 'clinic', chosen), { groups: [...GROUPS, EMPTY] })
      await atOctober()
      expect(valueName()).toBe('관절 주사')
      expect(paperGroup(papers()[0]!)).toBe('관절 주사')
    })

    it("AC-1907.1: 묶음을 골라도 서버에 아무것도 쓰지 않고 '다음 저장부터' 줄·고르기 실패 줄이 없다", async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const setItem = vi.spyOn(Storage.prototype, 'setItem')
      drawSaved(view(ROWS, 'admin', null))
      await atOctober()
      chooseGroup('신경차단')
      await waitFor(() => expect(paperGroup(papers()[0]!)).toBe('신경차단'))
      chooseGroup('도수')
      await waitFor(() => expect(within(part()).getByRole('heading', { level: 4, name: unsavedTitle('도수') })).toBeTruthy())
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(setItem).not.toHaveBeenCalled()
      expect(within(part()).queryByText(/다음 저장부터/)).toBeNull()
      expect(within(part()).queryByRole('status')).toBeNull()
    })

    it('AC-1907.2: 묶음을 고르면 그 자리에서 그 묶음 저장본으로 다시 그린다 — 고른 달이 그 묶음에 있으면 그대로이고 종이 묶음 이름·저장 시각·안내 한 줄은 그 묶음 줄의 것이다', async () => {
      const { props } = drawSaved(view(ROWS, 'admin'))
      await atOctober()
      chooseGroup('신경차단')
      await waitFor(() => expect(paperGroup(papers()[0]!)).toBe('신경차단'))
      expect(valueName()).toBe('신경차단')
      expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy()
      expect(papers()).toHaveLength(3)
      for (const paper of papers()) {
        expect(paperGroup(paper)).toBe('신경차단')
        expect(paperRight(paper)).toContain('2026-11-13 10:05 저장')
      }
      expect(within(part()).getByText('그 병원 비트 PC에서 11월 13일 10:05에 저장한 숫자예요 · 저장된 달: 2026년 10월 ~ 11월')).toBeTruthy()
      // 신경차단은 10월이 가장 옛 저장 달이다
      expect(prevButton().getAttribute('aria-disabled')).toBe('true')
      expect(nextButton().getAttribute('aria-disabled')).not.toBe('true')
      fireEvent.click(nextButton())
      await waitFor(() => expect(paperRight(papers()[0]!)).toContain('2026-11-14 12:20 저장'))
      expect(within(part()).getByText('그 병원 비트 PC에서 11월 14일 12:20에 저장한 숫자예요 · 저장된 달: 2026년 10월 ~ 11월')).toBeTruthy()
      // 다시 관절 주사: 11월은 관절 주사에도 있다
      chooseGroup('관절 주사')
      await waitFor(() => expect(paperGroup(papers()[0]!)).toBe('관절 주사'))
      expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy()
      expect(paperRight(papers()[0]!)).toContain('2026-11-15 00:30 저장')
      expect(prevButton().getAttribute('aria-disabled')).not.toBe('true')
      expect(props.ask).not.toHaveBeenCalled()
    })

    it('AC-1907.2: 고른 달이 그 묶음에 없으면 그 묶음의 기본 달(말일까지 저장된 가장 새 달)이고, 최근 3달도 그 묶음 달만이다', async () => {
      drawSaved(view(ROWS, 'clinic'))
      await atOctober()
      fireEvent.click(prevButton())
      await waitFor(() => expect(within(monthGroup()).getByText('2026년 9월')).toBeTruthy())
      chooseGroup('신경차단')
      await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
      await waitFor(() => expect(paperGroup(papers()[0]!)).toBe('신경차단'))
      expect(within(part()).getByText('비트 PC에서 11월 13일 10:05에 저장한 숫자예요 · 이 PC에서 비트를 불러오면 새 숫자로 바뀌어요')).toBeTruthy()
      fireEvent.click(nextButton())
      await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
      fireEvent.click(spanButton('최근 3달'))
      await waitFor(() => expect(papers()).toHaveLength(6))
      expect(papers().map(paperGroup)).toEqual(Array(6).fill('신경차단'))
      expect(within(part()).getByText(TWO_CAPTION)).toBeTruthy()
    })

    it('AC-1907.2: 그 묶음에 말일까지 저장된 달이 없으면 그 묶음의 가장 새 달이다', async () => {
      drawSaved(view([SEP, OCT, NOV, B_NOV]))
      await atOctober()
      fireEvent.click(prevButton())
      await waitFor(() => expect(within(monthGroup()).getByText('2026년 9월')).toBeTruthy())
      chooseGroup('신경차단')
      await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
      await waitFor(() => expect(paperGroup(papers()[0]!)).toBe('신경차단'))
      expect(prevButton().getAttribute('aria-disabled')).toBe('true')
      expect(nextButton().getAttribute('aria-disabled')).toBe('true')
      expect(within(part()).getByText('그 병원 비트 PC에서 11월 14일 12:20에 저장한 숫자예요 · 저장된 달: 2026년 11월')).toBeTruthy()
    })

    it.each<[InjWeekSavedView['who'], string]>([
      ['admin', ADMIN_UNSAVED],
      ['clinic', CLINIC_UNSAVED],
    ])('AC-1907.3: (%s) 고른 묶음 열쇠의 저장본이 없으면 고르기 줄은 치료 묶음 칸 하나이고 그 아래 아직 저장되지 않은 묶음 상자다', async (who, text) => {
      drawSaved(view(ROWS, who))
      await atOctober()
      chooseGroup('도수')
      const box = await waitFor(() => within(part()).getByRole('heading', { level: 4, name: unsavedTitle('도수') }).parentElement!)
      expect(within(box).getByText(text)).toBeTruthy()
      onlyGroupTool()
      expect(groupSelect().disabled).toBe(false)
      expect(valueName()).toBe('도수')
      expect(groupSelect().compareDocumentPosition(box) & FOLLOWING).toBeTruthy()
      // 다른 묶음을 고르면 AC-1907.1(그 묶음 종이)
      chooseGroup('신경차단')
      await waitFor(() => expect(papers()).toHaveLength(3))
      expect(papers().map(paperGroup)).toEqual(['신경차단', '신경차단', '신경차단'])
      expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy()
      expect(within(part()).queryByRole('heading', { name: unsavedTitle('도수') })).toBeNull()
    })

    it("AC-1907.3: 처음 묶음이 저장 안 된 묶음이면(이름에 '주사'가 든 묶음이 없어 첫 묶음) 바로 상자이고, 저장된 묶음을 고르면 같은 칸 그대로 그 종이다", async () => {
      drawSaved(view(ROWS, 'admin'), { groups: [DOSU, BLOCK] })
      await shown()
      await waitFor(() => expect(within(part()).getByRole('heading', { level: 4, name: unsavedTitle('도수') })).toBeTruthy())
      expect(within(part()).getByText(ADMIN_UNSAVED)).toBeTruthy()
      onlyGroupTool()
      const select = groupSelect()
      chooseGroup('신경차단')
      await waitFor(() => expect(papers()).toHaveLength(3))
      expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy()
      expect(papers().map(paperGroup)).toEqual(['신경차단', '신경차단', '신경차단'])
      expect(groupSelect()).toBe(select)
    })

    it('AC-1907.4: 저장본이 하나도 없으면 관리자는 고르기 줄 = 치료 묶음 칸 하나(같은 목록·처음 값) + 저장 없음 상자다', async () => {
      drawSaved(view([], 'admin', BLOCK.id), { groups: [...GROUPS, EMPTY] })
      await shown()
      onlyGroupTool()
      expect(groupSelect().disabled).toBe(false)
      expect(groupSelect().hasAttribute('title')).toBe(false)
      expect(optionNames()).toEqual(['도수', '관절 주사', '신경차단'])
      expect(valueName()).toBe('신경차단')
      const box = within(part()).getByRole('heading', { level: 4, name: EMPTY_TITLE }).parentElement!
      expect(within(box).getByText(ADMIN_EMPTY)).toBeTruthy()
      expect(groupSelect().compareDocumentPosition(box) & FOLLOWING).toBeTruthy()
      // 골라도 저장 없음 상자 그대로(아직 저장 안 된 묶음 상자가 아님)
      chooseGroup('도수')
      expect(valueName()).toBe('도수')
      expect(within(part()).getByRole('heading', { level: 4, name: EMPTY_TITLE })).toBeTruthy()
      expect(within(part()).queryByRole('heading', { name: unsavedTitle('도수') })).toBeNull()
    })

    it('AC-1907.4: 저장본이 없고 처방이 든 묶음도 없으면 관리자 칸은 누를 수 없는 묶음 없음 하나다', async () => {
      drawSaved(view([], 'admin'), { groups: [EMPTY] })
      await shown()
      onlyGroupTool()
      expect(groupSelect().disabled).toBe(true)
      expect(optionNames()).toEqual(['묶음 없음'])
      expect(within(part()).getByRole('heading', { level: 4, name: EMPTY_TITLE })).toBeTruthy()
    })

    it.each<InjWeekSavedView['who']>(['admin', 'clinic'])(
      'AC-1907.5 · AC-10045.6: (%s) 저장본은 있는데 처방이 든 묶음이 없으면 고르기 줄 = 누를 수 없는 묶음 없음 칸 하나이고 처방 묶음 없음 상자다([묶음 고치기] 없음)',
      async (who) => {
        drawSaved(view(ROWS, who), { groups: [EMPTY] })
        await shown()
        const box = within(part()).getByRole('heading', { level: 4, name: NO_GROUP_TITLE }).parentElement!
        expect(within(box).getByText(SAVED_NO_GROUP_TEXT)).toBeTruthy()
        expect(within(part()).queryByText(NO_GROUP_TEXT)).toBeNull()
        expect(within(part()).queryByRole('button', { name: '묶음 고치기' })).toBeNull()
        onlyGroupTool()
        expect(groupSelect().disabled).toBe(true)
        expect(optionNames()).toEqual(['묶음 없음'])
        expect(groupSelect().compareDocumentPosition(box) & FOLLOWING).toBeTruthy()
      },
    )

    // 처방 묶음 읽기 실패(검토 고침, design.md §12): 통계 화면이 실패 상태와 함께 다시 읽기(retry)를 넘기면 오류 카드 아래 [다시 읽기] 하나
    const GROUP_FAILED = { kind: 'failed', code: 'E-STATS-GROUP-READ-FAILED' } as const

    it.each<InjWeekSavedView['who']>(['admin', 'clinic'])(
      'AC-1907.7: (%s) 실패 상태에 retry가 있으면 고르기 줄 없이 오류 카드 아래 [다시 읽기] 단추 하나이고, 누르면 retry를 한 번 부른다',
      async (who) => {
        const retry = vi.fn()
        const { props } = drawSaved({ who, state: GROUP_FAILED, chosen: null, retry }, { groups: [] })
        await shown()
        const alert = within(part()).getByRole('alert')
        expect(alert.textContent).toContain('오류 번호 E-STATS-GROUP-READ-FAILED')
        const buttons = within(part()).getAllByRole('button')
        expect(buttons.map((button) => button.textContent)).toEqual(['다시 읽기'])
        expect(alert.compareDocumentPosition(buttons[0]!) & FOLLOWING).toBeTruthy()
        expect(within(part()).queryByRole('heading', { name: NO_GROUP_TITLE })).toBeNull()
        expect(within(part()).queryByRole('combobox')).toBeNull()
        expect(within(part()).queryByRole('group', { name: '달' })).toBeNull()
        expect(within(part()).queryByRole('group', { name: '인쇄할 달' })).toBeNull()
        expect(papers()).toHaveLength(0)
        expect(retry).not.toHaveBeenCalled()
        fireEvent.click(buttons[0]!)
        expect(retry).toHaveBeenCalledTimes(1)
        expect(props.ask).not.toHaveBeenCalled()
      },
    )

    it('AC-1907.7: retry가 없으면 지금처럼 오류 카드만이고 단추가 없다(inj-save AC-8205.7)', async () => {
      drawSaved({ who: 'admin', state: GROUP_FAILED, chosen: null }, { groups: [] })
      await shown()
      expect(within(part()).getByRole('alert').textContent).toContain('오류 번호 E-STATS-GROUP-READ-FAILED')
      expect(within(part()).queryAllByRole('button')).toEqual([])
      expect(within(part()).queryByRole('heading', { name: NO_GROUP_TITLE })).toBeNull()
    })
  })
})

describe('AC-1901.1: 카드 글자', () => {
  it("AC-1901.1: 비트 불러온 카드는 h3 '주차별 치료 현황' · 안내 앞말 치료율 · 묶음 칸 이름 '치료 묶음'이다", async () => {
    draw()
    await shown()
    expect(part().querySelector('h3')!.textContent).toBe('주차별 치료 현황')
    expect(within(part()).getByText(DESC)).toBeTruthy()
    expect(groupSelect()).toBeTruthy()
    expect(within(part()).queryByRole('combobox', { name: '주사 묶음' })).toBeNull()
  })

  it("AC-1901.1: 저장본 카드도 같은 제목 · 칸 이름이고, 저장본 없음 상자 제목은 '아직 저장된 치료 현황이 없어요'다", async () => {
    draw({ loads: 0, loadedOn: '', saved: { who: 'admin', state: { kind: 'ready', rows: [] } } })
    await shown()
    expect(part().querySelector('h3')!.textContent).toBe('주차별 치료 현황')
    expect(groupSelect()).toBeTruthy()
    expect(within(part()).getByRole('heading', { level: 4, name: '아직 저장된 치료 현황이 없어요' })).toBeTruthy()
  })

  it("AC-1901.1 · AC-10045.6: 비트 불러옴 묶음 없음 상자는 h4 '처방 묶음이 없어요' + 치료율 글 + [묶음 고치기]다", async () => {
    draw({ groups: [] })
    await shown()
    const box = within(part()).getByRole('heading', { level: 4, name: NO_GROUP_TITLE }).parentElement!
    expect(within(box).getByText(NO_GROUP_TEXT)).toBeTruthy()
    expect(within(box).getByRole('button', { name: '묶음 고치기' })).toBeTruthy()
  })
})

// ── AC-1901.4(treat-week TASK-10, 합친 뒤): 묶음 이름에 '주사'가 없으면 카드 + 진짜 종이(injPaper · InjWeekPaper) 그린 글 전체에 '주사'가 없다 ──
// 종이 칸이 다 그려지게 원장님 둘 · 앞 달 · 신환 행방 · 진료비 · 1회 신환을 채운 장, 집계 중 달, 1회 신환·진료비가 없는 옛 장을 함께 그린다
describe('AC-1901.4: 카드·종이 글 전체에 주사가 없다', () => {
  const SHOCK = group('체외충격파', ['S100'], 3)
  // 처방이 빈 묶음(이름에도 '주사' 없음): 목록에서 빠진다
  const BARE = group('빈 묶음', [], 4)
  const PLAIN = [DOSU, BLOCK, SHOCK]
  const DOSU_KEY = groupKey(DOSU.codes, DOSU)
  const BLOCK_KEY = groupKey(BLOCK.codes, BLOCK)

  // once는 줄 때만(옛 장에는 없다). 원장님 k(1·2)의 주차 칸 = rich(k), 병원 합 = 원장님 합의 합
  const rich = (n: number, once: boolean): InjCell => ({
    days: n,
    fresh: 10 * n,
    freshInj: 8 * n,
    again: 50 * n,
    againInj: 30 * n,
    amount: 1_000_000 * n,
    ...(once ? { once: 3 * n } : {}),
  })
  function richMonth(month: string, { to = monthRange(month).to, once = true }: { to?: string; once?: boolean } = {}): InjWeekMonth {
    const weeks = spansOf(month, to)
    const loaded = weeks.filter((w) => w.loaded).length
    const doctors = ['김하늘 원장', '박바다 원장'].map((name, k) => ({ name, weeks: weeks.map((w) => (w.loaded ? rich(k + 1, once) : null)), total: rich((k + 1) * loaded, once) }))
    return { month, from: `${month}-01`, to, last: monthRange(month).to, weeks, doctors, total: rich(3 * loaded, once) }
  }
  const FATES: InjFate[] = [
    { name: '김하늘 원장', cohort: 40, same: 23, other: 3, none: 14, waiting: 5 },
    { name: '박바다 원장', cohort: 20, same: 5, other: 1, none: 14, waiting: 0 },
  ]
  const FEES: InjFee[] = [
    { name: '김하늘 원장', inj: { n: 500, amount: 40_000_000 }, plain: { n: 200, amount: 9_000_500 } },
    { name: '박바다 원장', inj: { n: 100, amount: 6_000_000 }, plain: { n: 50, amount: 3_250_000 } },
  ]
  // 9월 = 1회 신환을 세기 전 옛 장 · 옛 도우미(진료비 없음), 10월 = 다 채운 장, 11월 = 14일까지(집계 중)
  const richPage = (month: string): InjWeekPage => {
    const old = month === '2026-09'
    const to = month === '2026-11' ? '2026-11-14' : undefined
    return {
      month: richMonth(month, { to, once: !old }),
      previous: richMonth(addMonths(month, -1), { once: !old }),
      fates: FATES,
      fees: old ? null : FEES,
    }
  }
  const richWorker = () =>
    vi.fn<Ask>(async ({ months }) => {
      const asked = months.length === 0 ? ['2026-11'] : months
      return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: asked.filter((m) => AVAILABLE.includes(m)).map(richPage) }
    })
  const richRow = (month: string, grp: string, name: string): InjWeekSaved => ({
    month,
    grp,
    group: name,
    savedAt: '2026-11-14T22:52:07Z',
    page: richPage(month),
  })
  // 도수: 9·10·11월, 신경차단: 10·11월. 체외충격파는 저장 안 됨
  const ROWS = [
    richRow('2026-09', DOSU_KEY, '도수'),
    richRow('2026-10', DOSU_KEY, '도수'),
    richRow('2026-10', BLOCK_KEY, '신경차단'),
    richRow('2026-11', DOSU_KEY, '도수'),
    richRow('2026-11', BLOCK_KEY, '신경차단'),
  ]
  const savedView = (rows: InjWeekSaved[], who: InjWeekSavedView['who'], chosen: string | null = null): InjWeekSavedView => ({ who, state: { kind: 'ready', rows }, chosen })
  const drawSaved = (saved: InjWeekSavedView, groups: readonly StatsRxGroup[] = PLAIN) => draw({ ask: richWorker(), loads: 0, loadedOn: '', groups, saved })

  // 그린 글 전체 = 카드 textContent + 글을 단 속성(aria-label · title · placeholder · alt)
  const drawnText = () => {
    const root = part()
    const attrs = [...root.querySelectorAll('*')].flatMap((el) => ['aria-label', 'title', 'placeholder', 'alt'].map((name) => el.getAttribute(name) ?? ''))
    return [root.textContent ?? '', ...attrs].join('\n')
  }
  const noJusa = () => {
    const text = drawnText()
    expect(text).toContain(TITLE)
    expect(text).not.toContain('주사')
  }
  // 다 채운 장·집계 중 장·옛 장 아홉 장(달마다 1장 · 2장 · 원장님별 치료율)이 다 그려졌는지(1장 표 · 2장 1회 신환 칸 · 진료비 칸까지)
  const sixPapers = async () => {
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(9))
    const text = part().textContent ?? ''
    for (const piece of ['1회 신환 환자', '치료한 날 vs 안 한 날', '신환치료율', '(집계 중)', '이 종이를 저장할 때는 1회 신환을 세지 않았어요.']) expect(text).toContain(piece)
  }

  it("AC-1901.4: 비트 불러옴 — 종이 아홉 장(다 채운 장 · 집계 중 · 옛 장, 원장님별 치료율 포함)과 고르기 줄·직접 덧붙일 말에 '주사'가 없다", async () => {
    draw({ ask: richWorker(), groups: PLAIN })
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    expect(valueName()).toBe('도수')
    await sixPapers()
    fireEvent.change(memo()!, { target: { value: '재진 상담 문구 다시 정하기' } })
    noJusa()
  })

  it("AC-1901.4: 비트 불러옴 — 묶음 없음 상자(묶음 없음 · Worker no-group)와 기간 밖 상자에 '주사'가 없다", async () => {
    draw({ groups: [BARE] })
    await shown()
    expect(within(part()).getByRole('heading', { level: 4, name: NO_GROUP_TITLE })).toBeTruthy()
    noJusa()
    cleanup()
    draw({ ask: vi.fn<Ask>(async () => ({ kind: 'no-group' })), groups: PLAIN })
    await shown()
    await waitFor(() => expect(within(part()).getByRole('heading', { level: 4, name: NO_GROUP_TITLE })).toBeTruthy())
    noJusa()
    cleanup()
    draw({ ask: worker({ range: { from: '2026-11-05', to: '2026-11-20' }, available: [], fallback: null }), groups: PLAIN })
    await shown()
    await waitFor(() => expect(within(part()).getByRole('heading', { name: '11월은 불러온 기간 밖이에요' })).toBeTruthy())
    noJusa()
  })

  it.each<InjWeekSavedView['who']>(['admin', 'clinic'])("AC-1901.4: (%s) 저장본 — 종이 아홉 장과 고르기 줄·안내 한 줄에 '주사'가 없고, 다른 묶음을 골라도 없다", async (who) => {
    drawSaved(savedView(ROWS, who))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    expect(valueName()).toBe('도수')
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    await sixPapers()
    expect(within(part()).getByText(/저장한 숫자예요/)).toBeTruthy()
    noJusa()
    chooseGroup('신경차단')
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(papers().map(paperGroup)).toEqual(Array(6).fill('신경차단'))
    noJusa()
  })

  it.each<InjWeekSavedView['who']>(['admin', 'clinic'])("AC-1901.4: (%s) 저장본은 있는데 처방이 든 묶음이 없으면 묶음 없음 상자에 '주사'가 없다", async (who) => {
    drawSaved(savedView(ROWS, who), [BARE])
    await shown()
    expect(within(part()).getByRole('heading', { level: 4, name: NO_GROUP_TITLE })).toBeTruthy()
    noJusa()
  })

  it.each<InjWeekSavedView['who']>(['admin', 'clinic'])("AC-1901.4: (%s) 저장본이 하나도 없으면 저장 없음 상자에 '주사'가 없다", async (who) => {
    drawSaved(savedView([], who, BLOCK.id))
    await shown()
    expect(within(part()).getByRole('heading', { level: 4, name: '아직 저장된 치료 현황이 없어요' })).toBeTruthy()
    noJusa()
  })

  it.each<InjWeekSavedView['who']>(['admin', 'clinic'])("AC-1901.4: (%s) 아직 저장 안 된 묶음이면 그 상자에 '주사'가 없다", async (who) => {
    drawSaved(savedView(ROWS, who, SHOCK.id))
    await shown()
    await waitFor(() => expect(within(part()).getByRole('heading', { level: 4, name: "'체외충격파' 묶음은 아직 저장되지 않았어요" })).toBeTruthy())
    noJusa()
  })

  it("AC-1901.4: 저장본 읽기 실패 카드에도 '주사'가 없다", async () => {
    drawSaved({ who: 'admin', state: { kind: 'failed', code: 'E-STATS-READ-FAILED' }, chosen: null })
    await shown()
    expect(within(part()).getByRole('alert')).toBeTruthy()
    noJusa()
  })
})

// ── treat-print: 원장님 여럿이면 장이 늘고 종이 아래 글은 장 수(spec treat-print REQ-2554) ──
const NAMES = ['김하늘 원장', '박바다 원장', '이구름 원장', '정바람 원장', '최들판 원장', '한바위 원장']
// 원장님 n명인 가짜 장(이름·숫자 지어냄)
function crowdPage(month: string, n: number): InjWeekPage {
  const base = fakeMonth(month)
  const doctors = Array.from({ length: n }, (_, k) => ({ ...base.doctors[0]!, name: NAMES[k]! }))
  return { month: { ...base, doctors }, previous: null, ...MORE }
}
// 달마다 원장님 수를 정한 가짜 Worker 묻기
function crowdWorker(counts: Record<string, number>) {
  return vi.fn<Ask>(async ({ months }) => {
    const asked = months.length === 0 ? [FALLBACK] : months
    return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: asked.filter((m) => AVAILABLE.includes(m)).map((m) => crowdPage(m, counts[m] ?? 1)) }
  })
}
const sheetKinds = () => papers().map((paper) => paper.getAttribute('data-sheet'))
const bandTitles = () => papers().map((paper) => paper.querySelector('[data-part="band"] h4')?.textContent)

describe('AC-2554.1 · AC-2554.2 · AC-2554.3 · AC-2565.2 · AC-2565.3: 원장님 여럿이면 장이 늘고 종이 아래 글은 장 수', () => {
  it('AC-2554.1 · AC-2554.2 · AC-2565.3 · AC-2596.1: 원장님 4명 한 달이면 종이 6장(요약 · 원장님 표 · 비교 둘 · 원장님별 치료율 · 신환 따라가기)이고 글은 6장이다', async () => {
    draw({ ask: crowdWorker({ '2026-10': 4 }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(sheetKinds()).toEqual(['summary', 'rooms', 'compare-a', 'compare-b', 'rates', 'cohort'])
    expect(within(part()).getByText(oneCaption(6))).toBeTruthy()
  })

  it('AC-2554.1 · AC-2554.2 · AC-2565.3: 원장님 둘 이하 한 달은 종이 3장(week · compare · rates)이고 글은 3장이다', async () => {
    draw({ ask: crowdWorker({ '2026-10': 2 }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(sheetKinds()).toEqual(['week', 'compare', 'rates'])
    expect(within(part()).getByText(ONE_CAPTION)).toBeTruthy()
  })

  it('AC-2554.1 · AC-2554.3 · AC-2565.2 · AC-2565.3 · AC-2596.1: 최근 3달은 달 차례대로 그 달 1장 장들 → 2장 장들 → 원장님별 치료율(→ 셋 이상이면 신환 따라가기)이고, 글은 달마다 장 수의 합(3 + 6 + 6 = 15장)이다', async () => {
    draw({ ask: crowdWorker({ '2026-08': 1, '2026-09': 1, '2026-10': 4, '2026-11': 4 }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(15))
    expect(sheetKinds()).toEqual([
      'week',
      'compare',
      'rates',
      'summary',
      'rooms',
      'compare-a',
      'compare-b',
      'rates',
      'cohort',
      'summary',
      'rooms',
      'compare-a',
      'compare-b',
      'rates',
      'cohort',
    ])
    expect(bandTitles().map((title) => title?.slice(0, 9))).toEqual([
      '2026년 9월 ',
      '2026년 9월 ',
      '2026년 9월 ',
      '2026년 10월',
      '2026년 10월',
      '2026년 10월',
      '2026년 10월',
      '2026년 10월',
      '2026년 10월',
      '2026년 11월',
      '2026년 11월',
      '2026년 11월',
      '2026년 11월',
      '2026년 11월',
      '2026년 11월',
    ])
    expect(within(part()).getByText('최근 3달을 고르면 모두 15장이 인쇄돼요.')).toBeTruthy()
  })
})

// ── treat-rate: 함께 볼 묶음 · 원장님별 치료율 장(spec treat-rate REQ-2565, design.md 'InjWeekSection.tsx') ──
const SHOCK = group('체외충격파', ['S100'], 3)
const PT = group('물리치료', ['P100'], 4)
const BARE = group('빈 묶음', [], 5)
const FIVE = [DOSU, JUSA, BLOCK, SHOCK, PT]
const keyOf = (g: StatsRxGroup) => groupKey(g.codes, g)
// 묶음마다 다른 율: 신환 10명 중 f명 · 재진 50명 중 a명(원장님 한 분 = 병원 전체)
function ratePage(month: string, f: number, a: number): InjWeekPage {
  const m = fakeMonth(month)
  const total = { ...m.total, fresh: 10, freshInj: f, again: 50, againInj: a }
  return { month: { ...m, doctors: [{ ...m.doctors[0]!, total }], total }, previous: null, ...MORE }
}
const RATES: Readonly<Record<string, readonly [number, number]>> = {
  [keyOf(JUSA)]: [8, 30],
  [keyOf(DOSU)]: [5, 20],
  [keyOf(BLOCK)]: [2, 10],
  [keyOf(SHOCK)]: [1, 5],
  [keyOf(PT)]: [9, 45],
}
// 묶음 열쇠마다 다른 숫자를 답하는 가짜 Worker 묻기. over = 그 묶음만 다른 답
function rateWorker(over: Readonly<Record<string, Ask>> = {}) {
  return vi.fn<Ask>(async (request) => {
    const special = over[request.group]
    if (special !== undefined) return special(request)
    const [f, a] = RATES[request.group] ?? [0, 0]
    const asked = request.months.length === 0 ? [FALLBACK] : request.months
    return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: asked.filter((m) => AVAILABLE.includes(m)).map((m) => ratePage(m, f, a)) }
  })
}
const extraGroup = () => within(part()).queryByRole('group', { name: '함께 볼 묶음' })
const extraButtons = () => within(extraGroup()!).getAllByRole('button')
const extraButton = (name: string) => within(extraGroup()!).getByRole('button', { name })
const pressedOf = () => extraButtons().map((button) => button.getAttribute('aria-pressed'))
const ratePapers = () => papers().filter((paper) => paper.getAttribute('data-sheet') === 'rates')
// 원장님별 치료율 장 표: 머리 첫 줄 묶음 이름들 · 이름 줄의 칸 글(비율 + 분자/분모)
const rateGroups = (paper: Element) => [...paper.querySelectorAll('thead tr:first-child th')].slice(1).map((th) => th.textContent)
const rateCells = (paper: Element, name: string) => {
  const row = [...paper.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('td')?.textContent === name)!
  return [...row.querySelectorAll('[data-part="rate-cell"]')].map((td) => td.textContent)
}
const DASHES = ['–', '–']

describe('AC-2565.1: 함께 볼 묶음 단추 무리', () => {
  it('AC-2565.1: 처방 든 묶음이 둘 이상이면 고르기 줄 인쇄할 달 뒤 · [인쇄] 앞에 무리(role group, 이름 함께 볼 묶음) — 고른 묶음을 뺀 처방 든 묶음마다 누름 단추가 묶음 차례, 처음은 앞 셋이 눌림', async () => {
    draw({ ask: rateWorker(), groups: [...FIVE, BARE] })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(valueName()).toBe('관절 주사')
    expect(extraButtons().map((button) => button.textContent)).toEqual(['도수', '신경차단', '체외충격파', '물리치료'])
    expect(pressedOf()).toEqual(['true', 'true', 'true', 'false'])
    expect(extraButtons().map((button) => button.getAttribute('aria-disabled'))).toEqual([null, null, null, 'true'])
    expect(within(extraGroup()!).getByText('함께 볼 묶음', { selector: 'span' })).toBeTruthy()
    const spanGroup = within(part()).getByRole('group', { name: '인쇄할 달' })
    expect(spanGroup.compareDocumentPosition(extraGroup()!) & FOLLOWING).toBeTruthy()
    expect(extraGroup()!.compareDocumentPosition(printButton()) & FOLLOWING).toBeTruthy()
  })

  it('AC-2565.1: 셋이 눌렸으면 안 눌린 단추는 눌러도 바뀌지 않고, 하나를 끄면 누를 수 있게 되어 눌린다', async () => {
    draw({ ask: rateWorker(), groups: FIVE })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    fireEvent.click(extraButton('물리치료'))
    expect(pressedOf()).toEqual(['true', 'true', 'true', 'false'])
    expect(extraButton('물리치료').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(extraButton('신경차단'))
    expect(pressedOf()).toEqual(['true', 'false', 'true', 'false'])
    expect(extraButtons().map((button) => button.getAttribute('aria-disabled'))).toEqual([null, null, null, null])
    fireEvent.click(extraButton('물리치료'))
    expect(pressedOf()).toEqual(['true', 'false', 'true', 'true'])
    expect(extraButton('신경차단').getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-2565.1: 고른 묶음을 바꾸면 함께 볼 묶음은 다시 처음 규칙(그 묶음을 뺀 앞 셋)이다', async () => {
    draw({ ask: rateWorker(), groups: FIVE })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    fireEvent.click(extraButton('도수'))
    fireEvent.click(extraButton('물리치료'))
    expect(pressedOf()).toEqual(['false', 'true', 'true', 'true'])
    chooseGroup('도수')
    expect(extraButtons().map((button) => button.textContent)).toEqual(['관절 주사', '신경차단', '체외충격파', '물리치료'])
    expect(pressedOf()).toEqual(['true', 'true', 'true', 'false'])
  })

  it.each<[string, StatsRxGroup[]]>([
    ['처방 든 묶음 하나', [DOSU]],
    ['처방 든 묶음 하나 + 빈 묶음', [DOSU, BARE]],
    ['묶음 없음', []],
  ])('AC-2565.1: %s이면 함께 볼 묶음 무리가 없다', async (_name, groups) => {
    draw({ ask: rateWorker(), groups })
    await shown()
    if (groups.length > 0) await waitFor(() => expect(papers()).toHaveLength(3))
    expect(extraGroup()).toBeNull()
  })
})

describe('AC-2565.2: 함께 볼 묶음 더 묻기 · 원장님별 치료율 장', () => {
  it('AC-2565.2: (비트 불러옴) 눌린 묶음마다 같은 달로 ask를 한 번씩 더 부르고, 원장님 비교 다음 원장님별 치료율 장 칸은 그 묶음 답의 숫자다', async () => {
    const ask = rateWorker()
    draw({ ask })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(papers().map((paper) => paper.getAttribute('data-sheet'))).toEqual(['week', 'compare', 'rates'])
    const rates = ratePapers()[0]!
    expect(rateGroups(rates)).toEqual(['관절 주사', '도수', '신경차단'])
    await waitFor(() => expect(rateCells(ratePapers()[0]!, '병원 전체')).toEqual(['80.0%8/10', '60.0%30/50', '50.0%5/10', '40.0%20/50', '20.0%2/10', '20.0%10/50']))
    expect(rateCells(ratePapers()[0]!, '김하늘 원장')).toEqual(rateCells(ratePapers()[0]!, '병원 전체'))
    const requests = ask.mock.calls.map(([request]) => request)
    expect(requests).toHaveLength(3)
    expect(requests[0]).toEqual({ months: [], group: keyOf(JUSA) })
    expect(requests.slice(1)).toEqual(expect.arrayContaining([{ months: ['2026-10'], group: keyOf(DOSU) }, { months: ['2026-10'], group: keyOf(BLOCK) }]))
  })

  it('AC-2565.2: 단추를 끄면 그 묶음 칸이 빠지고, 다시 켜면 같은 달·같은 불러오기라 다시 묻지 않는다', async () => {
    const ask = rateWorker()
    draw({ ask })
    await shown()
    await waitFor(() => expect(rateCells(ratePapers()[0]!, '병원 전체')).toHaveLength(6))
    await waitFor(() => expect(rateCells(ratePapers()[0]!, '병원 전체')[2]).toBe('50.0%5/10'))
    const before = ask.mock.calls.length
    fireEvent.click(extraButton('도수'))
    expect(rateGroups(ratePapers()[0]!)).toEqual(['관절 주사', '신경차단'])
    expect(within(ratePapers()[0] as HTMLElement).getByText('묶음: 관절 주사 · 신경차단')).toBeTruthy()
    fireEvent.click(extraButton('도수'))
    expect(rateGroups(ratePapers()[0]!)).toEqual(['관절 주사', '도수', '신경차단'])
    expect(rateCells(ratePapers()[0]!, '병원 전체')[2]).toBe('50.0%5/10')
    await act(async () => undefined)
    expect(ask.mock.calls.length).toBe(before)
  })

  it('AC-2565.2: 최근 3달이면 눌린 묶음마다 같은 달 목록으로 묻고, 달마다 1장 · 2장 · 원장님별 치료율 차례다', async () => {
    const ask = rateWorker()
    draw({ ask })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(9))
    expect(papers().map((paper) => paper.getAttribute('data-sheet'))).toEqual(['week', 'compare', 'rates', 'week', 'compare', 'rates', 'week', 'compare', 'rates'])
    // 원장님 다섯 이하라 신환 따라가기를 같은 장에 함께 담는다(treat-cohort AC-2575.2)
    expect(ratePapers().map((paper) => paper.getAttribute('aria-label'))).toEqual([
      '2026년 9월 원장님별 치료율 · 신환 따라가기',
      '2026년 10월 원장님별 치료율 · 신환 따라가기',
      '2026년 11월 원장님별 치료율 · 신환 따라가기',
    ])
    const three = ['2026-09', '2026-10', '2026-11']
    await waitFor(() => expect(requestsOf(ask, DOSU).at(-1)).toEqual({ months: three, group: keyOf(DOSU) }))
    expect(requestsOf(ask, BLOCK).at(-1)).toEqual({ months: three, group: keyOf(BLOCK) })
    await waitFor(() => {
      for (const paper of ratePapers()) expect(rateCells(paper, '병원 전체').slice(2)).toEqual(['50.0%5/10', '40.0%20/50', '20.0%2/10', '20.0%10/50'])
    })
  })

  it('AC-2565.2: 그 묶음 답이 실패 · 준비 안 됨 · 그 달 없음이면 그 묶음 칸은 – 이고 고른 묶음 칸은 그대로다', async () => {
    const ask = rateWorker({
      [keyOf(DOSU)]: async () => Promise.reject(new Error('가짜')),
      [keyOf(BLOCK)]: async () => ({ kind: 'no-group' }),
      [keyOf(SHOCK)]: async () => ({ kind: 'ready', range: RANGE, available: AVAILABLE, pages: [] }),
    })
    draw({ ask, groups: FIVE })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    await waitFor(() => expect(requestsOf(ask, SHOCK)).toHaveLength(1))
    await act(async () => undefined)
    expect(rateGroups(ratePapers()[0]!)).toEqual(['관절 주사', '도수', '신경차단', '체외충격파'])
    expect(rateCells(ratePapers()[0]!, '병원 전체')).toEqual(['80.0%8/10', '60.0%30/50', ...DASHES, ...DASHES, ...DASHES])
    expect(within(part()).queryByRole('alert')).toBeNull()
  })

  it('AC-2565.2: (저장본) 눌린 묶음마다 그 묶음 열쇠 줄의 savedAsk로 묻는다 — Worker 묻기 없음, 저장 안 된 묶음은 –, 서버·저장소에 쓰지 않는다', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const row = (g: StatsRxGroup, f: number, a: number): InjWeekSaved => ({ month: '2026-10', grp: keyOf(g), group: g.name, savedAt: '2026-11-14T22:52:07Z', page: ratePage('2026-10', f, a) })
    const { props } = draw({ ask: worker(), loads: 0, loadedOn: '', saved: { who: 'admin', state: { kind: 'ready', rows: [row(JUSA, 8, 30), row(BLOCK, 2, 10)] } } })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(rateGroups(ratePapers()[0]!)).toEqual(['관절 주사', '도수', '신경차단'])
    await waitFor(() => expect(rateCells(ratePapers()[0]!, '병원 전체')).toEqual(['80.0%8/10', '60.0%30/50', ...DASHES, '20.0%2/10', '20.0%10/50']))
    expect(within(ratePapers()[0] as HTMLElement).getByText('2026-11-15 07:52 저장')).toBeTruthy()
    expect(props.ask).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
  })
})

// ── treat-cohort: 카드 — 원장님별 치료율 장에 신환 따라가기 · 종이 아래 글(spec treat-cohort REQ-2576, design.md §8) ──
// 장의 cohort는 Worker 숫자에 기대지 않고 시험 안에서 손으로 짓는다(칸 글은 cohort-revisit AC-2584.2 예와 같은 숫자)
describe('REQ-2576: 카드 — 장 차례 · 신환 따라가기 · 종이 아래 글', () => {
  const OCT_CELL: InjCohortCell = { fresh: 84, back: 61, visits: 402, grpVisits: 190, grpFresh: 63, grpFirst: 57, span: 2958, grpSpan: 1537, firstBack: 31, firstRepeat: 84, firstGap: 410 }
  const OCT_TEXTS = ['84명', '57명 (67.9%)', '61명 (72.6%)', '318번', '133번 (41.8%)', '9.3일', '63명 (75.0%)첫날 57 · 나중 6']
  // 작은 표(cohort-repeat AC-2594.4 예와 같은 숫자)
  const OCT_REPEAT = ['57명', '31명 (54.4%)', '84번', '2.7번', '13.2일']
  // 다른 묶음(도수)의 장 칸 — 묶음 고르기(AC-2584.5 · AC-2596.1)
  const DOSU_CELL: InjCohortCell = { fresh: 20, back: 10, visits: 60, grpVisits: 30, grpFresh: 12, grpFirst: 8, span: 400, grpSpan: 100, firstBack: 5, firstRepeat: 9, firstGap: 60 }
  const DOSU_TEXTS = ['20명', '8명 (40.0%)', '10명 (50.0%)', '40번', '22번 (55.0%)', '10.0일', '12명 (60.0%)첫날 8 · 나중 4']
  const DOSU_REPEAT = ['8명', '5명 (62.5%)', '9번', '1.8번', '12.0일']
  // 큰 표 칸 이름 여덟(cohort-repeat AC-2594.1) · 작은 표 칸 이름 여섯(AC-2594.3)
  const columnsOf = (g: string) => ['원장님', '신환', `첫날 '${g}'`, '다시 온 신환', '재진 횟수', `재진 중 '${g}'`, '평균 재진 간격', `'${g}' 전환율`]
  const repeatColumnsOf = (g: string) => ['원장님', `첫날 '${g}' 신환`, `다시 '${g}' 받은 신환`, `다시 받은 '${g}'`, '1명 평균', `다음 '${g}'까지`]
  // 10월 신환을 11월 말일까지 다 센 것 · 11월 14일까지만 센 것(집계 중)
  const DONE: InjCohort = { to: '2026-11-30', last: '2026-11-30', doctors: [{ name: '김하늘 원장', cell: OCT_CELL }], total: OCT_CELL }
  const PARTIAL: InjCohort = { ...DONE, to: '2026-11-14' }
  const DOSU_DONE: InjCohort = { ...DONE, doctors: [{ name: '김하늘 원장', cell: DOSU_CELL }], total: DOSU_CELL }
  const withCohort = (month: string, cohort: InjCohort | undefined): InjWeekPage => ({ ...fakePage(month), ...(cohort === undefined ? {} : { cohort }) })
  // 장마다 같은 cohort를 싣는 가짜 Worker 묻기
  const cohortWorker = (cohort: InjCohort) =>
    vi.fn<Ask>(async ({ months }) => {
      const asked = months.length === 0 ? [FALLBACK] : months
      return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: asked.filter((m) => AVAILABLE.includes(m)).map((m) => withCohort(m, cohort)) }
    })
  // 묶음 열쇠마다 다른 cohort를 싣는 가짜 Worker 묻기
  const groupWorker = (cohorts: Record<string, InjCohort>) =>
    vi.fn<Ask>(async ({ months, group }) => {
      const asked = months.length === 0 ? [FALLBACK] : months
      return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: asked.filter((m) => AVAILABLE.includes(m)).map((m) => withCohort(m, cohorts[group])) }
    })
  const savedCohortRow = (cohort: InjCohort | undefined): InjWeekSaved => ({
    month: '2026-10',
    grp: keyOf(JUSA),
    group: '관절 주사',
    savedAt: '2026-11-14T22:52:07Z',
    page: withCohort('2026-10', cohort),
  })
  const savedCard = (who: InjWeekSavedView['who'], cohort: InjCohort | undefined) =>
    draw({ ask: worker(), loads: 0, loadedOn: '', groups: [JUSA], saved: { who, state: { kind: 'ready', rows: [savedCohortRow(cohort)] } } })
  const ADMIN_MISSING = '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.'
  const CLINIC_MISSING = '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.'
  const MISSING_TITLE = '이 달은 신환 따라가기 숫자가 아직 없어요'

  const cohortOf = (paper: Element) => paper.querySelector<HTMLElement>('section[data-part="cohort"]')
  const cohortRows = (section: Element) => [...section.querySelectorAll('[data-part="cohort-table"] tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
  const cohortColumns = (section: Element) => [...section.querySelectorAll('[data-part="cohort-table"] thead th')].map((th) => th.textContent)
  const missingBox = (section: Element) => section.querySelector('[data-part="cohort-missing"]')
  const repeatRows = (section: Element) => [...section.querySelectorAll('[data-part="cohort-repeat-table"] tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
  const repeatColumns = (section: Element) => [...section.querySelectorAll('[data-part="cohort-repeat-table"] thead th')].map((th) => th.textContent)
  const repeatTitle = (section: Element) => section.querySelector('[data-part="cohort-repeat"] h4')?.textContent

  it('AC-2576.1 · AC-2596.1: (비트 불러옴) 주차별 현황 → 원장님 비교 → 원장님별 치료율 장이고, 그 장 안 신환 따라가기 절은 그 장 cohort의 큰 표 · 작은 표다(집계 중이면 한 줄)', async () => {
    draw({ ask: cohortWorker(PARTIAL), groups: [JUSA] })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(sheetKinds()).toEqual(['week', 'compare', 'rates'])
    const rates = papers()[2]!
    expect(rates.getAttribute('aria-label')).toBe('2026년 10월 원장님별 치료율 · 신환 따라가기')
    const section = cohortOf(rates)!
    expect(section.getAttribute('aria-label')).toBe('신환 따라가기')
    expect(cohortColumns(section)).toEqual(columnsOf('관절 주사'))
    expect(cohortRows(section)).toEqual([
      ['김하늘 원장', ...OCT_TEXTS],
      ['병원 전체', ...OCT_TEXTS],
    ])
    expect(section.querySelector('[data-part="cohort-partial"]')?.textContent).toBe('11월 14일까지 센 숫자예요. 11월이 끝나면 굳어요.')
    expect(missingBox(section)).toBeNull()
    // AC-2596.1: 큰 표 아래 작은 표
    expect(repeatTitle(section)).toBe("첫날 '관절 주사' 받은 신환 — 다시 '관절 주사' 하러 왔나")
    expect(repeatColumns(section)).toEqual(repeatColumnsOf('관절 주사'))
    expect(repeatRows(section)).toEqual([
      ['김하늘 원장', ...OCT_REPEAT],
      ['병원 전체', ...OCT_REPEAT],
    ])
  })

  it("AC-2576.1: (비트 불러옴) 장에 cohort가 없으면 그 병원(clinic) 글의 '아직 없어요' 상자다", async () => {
    draw({ groups: [JUSA] })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    const section = cohortOf(papers()[2]!)!
    expect(missingBox(section)?.querySelector('h4')?.textContent).toBe(MISSING_TITLE)
    expect(missingBox(section)?.querySelector('p')?.textContent).toBe(CLINIC_MISSING)
    expect(section.querySelector('[data-part="cohort-table"]')).toBeNull()
  })

  it.each<InjWeekSavedView['who']>(['admin', 'clinic'])('AC-2576.1 · AC-2596.1: (저장본 %s) 장에 cohort가 있으면 신환 따라가기 큰 표 · 작은 표이고 서버·저장소에 아무것도 쓰지 않는다', async (who) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { props } = savedCard(who, DONE)
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(sheetKinds()).toEqual(['week', 'compare', 'rates'])
    const section = cohortOf(papers()[2]!)!
    expect(cohortRows(section)).toEqual([
      ['김하늘 원장', ...OCT_TEXTS],
      ['병원 전체', ...OCT_TEXTS],
    ])
    expect(repeatRows(section)).toEqual([
      ['김하늘 원장', ...OCT_REPEAT],
      ['병원 전체', ...OCT_REPEAT],
    ])
    expect(section.querySelector('[data-part="cohort-partial"]')).toBeNull()
    expect(missingBox(section)).toBeNull()
    expect(props.ask).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
  })

  it.each<[InjWeekSavedView['who'], string]>([
    ['admin', ADMIN_MISSING],
    ['clinic', CLINIC_MISSING],
  ])("AC-2576.1: (저장본 %s) 장에 cohort가 없으면(이 기능 전 저장본) 표 대신 '아직 없어요' 상자이고 글은 그 카드의 who 글이다", async (who, text) => {
    savedCard(who, undefined)
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    const section = cohortOf(papers()[2]!)!
    expect(missingBox(section)?.querySelector('h4')?.textContent).toBe(MISSING_TITLE)
    expect(missingBox(section)?.querySelector('p')?.textContent).toBe(text)
    expect(section.querySelector('[data-part="cohort-table"]')).toBeNull()
    expect(section.querySelector('[data-part="cohort-partial"]')).toBeNull()
    expect(section.querySelector('[data-part="cohort-note"]')).toBeNull()
  })

  it("AC-2584.5 · AC-2596.1: (비트 불러옴) '치료 묶음'을 다른 묶음으로 고르면 신환 따라가기 두 표의 묶음 이름 글과 숫자가 그 묶음 장의 것이다", async () => {
    draw({ ask: groupWorker({ [keyOf(JUSA)]: DONE, [keyOf(DOSU)]: DOSU_DONE }), groups: [DOSU, JUSA] })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(cohortColumns(cohortOf(papers()[2]!)!)).toEqual(columnsOf('관절 주사'))
    expect(cohortRows(cohortOf(papers()[2]!)!)[0]).toEqual(['김하늘 원장', ...OCT_TEXTS])
    chooseGroup('도수')
    await waitFor(() => expect(cohortColumns(cohortOf(papers()[2]!)!)).toEqual(columnsOf('도수')))
    expect(cohortRows(cohortOf(papers()[2]!)!)).toEqual([
      ['김하늘 원장', ...DOSU_TEXTS],
      ['병원 전체', ...DOSU_TEXTS],
    ])
    expect(cohortOf(papers()[2]!)!.querySelector('[data-part="cohort-note"]')?.textContent).toContain("재진 중 '도수' = 그중 '도수' 묶음 처방을 받은 날")
    expect(repeatTitle(cohortOf(papers()[2]!)!)).toBe("첫날 '도수' 받은 신환 — 다시 '도수' 하러 왔나")
    expect(repeatColumns(cohortOf(papers()[2]!)!)).toEqual(repeatColumnsOf('도수'))
    expect(repeatRows(cohortOf(papers()[2]!)!)).toEqual([
      ['김하늘 원장', ...DOSU_REPEAT],
      ['병원 전체', ...DOSU_REPEAT],
    ])
  })

  it.each<InjWeekSavedView['who']>(['admin', 'clinic'])(
    "AC-2584.5 · AC-2596.1: (저장본 %s) '치료 묶음'을 다른 묶음으로 고르면 그 묶음 저장본의 신환 따라가기 두 표이고 서버·저장소에 아무것도 쓰지 않는다",
    async (who) => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const setItem = vi.spyOn(Storage.prototype, 'setItem')
      const dosuRow: InjWeekSaved = { ...savedCohortRow(DOSU_DONE), grp: keyOf(DOSU), group: '도수' }
      const { props } = draw({
        ask: worker(),
        loads: 0,
        loadedOn: '',
        groups: [DOSU, JUSA],
        saved: { who, state: { kind: 'ready', rows: [savedCohortRow(DONE), dosuRow] } },
      })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(3))
      expect(cohortRows(cohortOf(papers()[2]!)!)[0]).toEqual(['김하늘 원장', ...OCT_TEXTS])
      expect(repeatRows(cohortOf(papers()[2]!)!)[0]).toEqual(['김하늘 원장', ...OCT_REPEAT])
      chooseGroup('도수')
      await waitFor(() => expect(cohortColumns(cohortOf(papers()[2]!)!)).toEqual(columnsOf('도수')))
      expect(cohortRows(cohortOf(papers()[2]!)!)).toEqual([
        ['김하늘 원장', ...DOSU_TEXTS],
        ['병원 전체', ...DOSU_TEXTS],
      ])
      expect(repeatColumns(cohortOf(papers()[2]!)!)).toEqual(repeatColumnsOf('도수'))
      expect(repeatRows(cohortOf(papers()[2]!)!)).toEqual([
        ['김하늘 원장', ...DOSU_REPEAT],
        ['병원 전체', ...DOSU_REPEAT],
      ])
      expect(props.ask).not.toHaveBeenCalled()
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(setItem).not.toHaveBeenCalled()
    },
  )

  it('AC-2576.1: 원장님 여섯이면 원장님별 치료율 장 다음에 신환 따라가기 장(data-sheet="cohort") 하나가 더 있다', async () => {
    draw({ ask: crowdWorker({ '2026-10': 6 }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(7))
    expect(sheetKinds()).toEqual(['summary', 'rooms', 'rooms', 'compare-a', 'compare-b', 'rates', 'cohort'])
    const [rates, cohort] = papers().slice(-2)
    expect(rates!.getAttribute('aria-label')).toBe('2026년 10월 원장님별 치료율')
    expect(cohortOf(rates!)).toBeNull()
    expect(cohort!.getAttribute('aria-label')).toBe('2026년 10월 신환 따라가기')
    expect(cohortOf(cohort!)).not.toBeNull()
  })

  it('AC-2576.2 · AC-2596.1: 한 달 글은 함께 담기와 상관없이 그 달 장 수 + (… · 신환 따라가기)이고, 여러 달이면 지금처럼 장 수 합 글이다', async () => {
    draw({ ask: crowdWorker({ '2026-09': 1, '2026-10': 6, '2026-11': 5 }) })
    await shown()
    // 10월(원장님 여섯, 따로 한 장) = 7장
    await waitFor(() => expect(papers()).toHaveLength(7))
    expect(within(part()).getByText(oneCaption(7))).toBeTruthy()
    // 11월(원장님 다섯, 셋 이상이라 따로 한 장) = 7장
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    await waitFor(() => expect(papers()).toHaveLength(7))
    expect(sheetKinds().slice(-2)).toEqual(['rates', 'cohort'])
    expect(within(part()).getByText(oneCaption(7))).toBeTruthy()
    // 최근 3달 = 3 + 7 + 7
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(17))
    expect(within(part()).getByText('최근 3달을 고르면 모두 17장이 인쇄돼요.')).toBeTruthy()
    expect(within(part()).queryByText(/신환 따라가기\)이 A4 가로로/)).toBeNull()
  })
})

// ── doctor-check: '원장님' 체크 칸(spec doctor-check REQ-2741 · REQ-2742, design.md §2, 시안 docs/mockups/doctor-pick/notes.md).
// doctor-pick(한 분만 보기) · doctor-skip(한 분 빼고 보기)의 '원장님' 고르기 칸 시험을 체크 칸으로 바꿨다 — 한 분만 체크 = 한 분만 보기, 몇 분만 풂 = 빼고 보기 ──
describe('REQ-2741 · REQ-2742: 원장님 체크 칸', () => {
  const KIM = '김하늘 원장'
  const PARK = '박바다 원장'
  const LEE = '이구름 원장'
  const JUNG = '정바람 원장'
  const BOX_TEXT = '다른 달을 고르거나 원장님을 더 체크하면 보여요.'
  // 신환 따라가기 칸: 원장님마다 신환 수가 다르다(k번째 원장님 = 10 × (k + 1)명), 병원 전체 = 합
  const cohortCell = (fresh: number): InjCohortCell => ({ fresh, back: 0, visits: fresh, grpVisits: 0, grpFresh: 0, grpFirst: 0, span: 0, grpSpan: 0, firstBack: 0, firstRepeat: 0, firstGap: 0 })
  // 달마다 원장님 이름을 정한 장: k번째 원장님 총합 = cell(k + 1)(총 진료비 (k + 1),000,000원), 병원 합 = 원장님 합
  function namedPage(month: string, names: readonly string[]): InjWeekPage {
    const base = fakeMonth(month)
    const doctors = names.map((name, k) => ({ name, weeks: base.weeks.map((w) => (w.loaded ? cell(k + 1) : null)), total: cell(k + 1) }))
    const n = (names.length * (names.length + 1)) / 2
    const cohort: InjCohort = {
      to: monthRange(addMonths(month, 1)).to,
      last: monthRange(addMonths(month, 1)).to,
      doctors: names.map((name, k) => ({ name, cell: cohortCell(10 * (k + 1)) })),
      total: cohortCell(10 * n),
    }
    return { month: { ...base, doctors, total: cell(n) }, previous: null, ...MORE, cohort }
  }
  // 달마다 원장님 이름을 정한 가짜 Worker 묻기(묶음 열쇠와 상관없이 같은 이름)
  const namedWorker = (names: Readonly<Record<string, readonly string[]>>) =>
    vi.fn<Ask>(async ({ months }) => {
      const asked = months.length === 0 ? [FALLBACK] : months
      return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: asked.filter((m) => AVAILABLE.includes(m)).map((m) => namedPage(m, names[m] ?? [KIM])) }
    })
  const doctorGroup = () => within(part()).queryByRole('group', { name: '원장님' })
  const doctorBoxes = () => within(doctorGroup()!).getAllByRole('checkbox') as HTMLInputElement[]
  const doctorBox = (name: string) => within(doctorGroup()!).getByRole('checkbox', { name }) as HTMLInputElement
  // 체크 칸 글(이름) 차례와 체크된 이름 · 누를 수 없는 이름
  const boxNames = () => doctorBoxes().map((box) => box.closest('label')?.textContent)
  const checkedNames = () => doctorBoxes().filter((box) => box.checked).map((box) => box.closest('label')?.textContent)
  const lockedNames = () => doctorBoxes().filter((box) => box.disabled).map((box) => box.closest('label')?.textContent)
  const toggle = (name: string) => fireEvent.click(doctorBox(name))
  const chipsOf = (paper: Element) => [...paper.querySelectorAll('[data-part="chip"]')].map((chip) => chip.textContent)
  const kpisOf = (paper: Element) => [...paper.querySelectorAll('[data-part="kpi"]')].map((kpi) => [kpi.querySelector('[data-part="kpi-label"]')?.textContent, kpi.querySelector('[data-part="kpi-value"]')?.textContent])
  const roomsOf = (paper: Element) => [...paper.querySelectorAll('[data-part="room"]')].map((room) => room.getAttribute('aria-label'))
  const rowNames = (paper: Element, part: string) => [...paper.querySelectorAll(`[data-part="${part}"] tbody tr`)].map((tr) => tr.querySelector('td')?.textContent)
  const cohortFresh = (paper: Element) => [...paper.querySelectorAll('[data-part="cohort-table"] tbody tr')].map((tr) => tr.querySelectorAll('td')[1]?.textContent)
  const reviewLead = (paper: Element) => paper.querySelector('[data-part="review"] li')?.textContent
  const missingBox = (M: number, name: string) => within(part()).queryByRole('heading', { level: 4, name: `${M}월에는 ${name} 진료가 없어요` })
  const pickedBox = (M: number) => within(part()).queryByRole('heading', { level: 4, name: `${M}월에는 고른 원장님 진료가 없어요` })
  const KPI_LABELS = ['신환 관절 주사 치료율', '재진 관절 주사 치료율', '1회 신환율', '하루 재진', '일평균 진료비', '1회 진료비', '총 진료비']
  // '맨 위 요약' 병원 전체(stats-board AC-10055.1): 이름 앞말 '병원 '
  const HOSPITAL_KPI_LABELS = ['병원 신환 관절 주사 치료율', '병원 재진 관절 주사 치료율', '병원 1회 신환율', '하루 재진', '일평균 진료비', '1회 진료비', '병원 총 진료비']
  // '맨 위 요약' 무리(stats-board AC-10055.3)와 그 단추
  const kpiGroup = () => within(part()).queryByRole('group', { name: '맨 위 요약' })
  const kpiButton = (name: '병원 전체' | '체크한 원장님만') => within(kpiGroup()!).getByRole('button', { name })
  const pressedKpi = () => within(kpiGroup()!).getAllByRole('button').filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent)

  it("AC-2741.1: 이름이 둘 이상이면 '치료 묶음' 칸 바로 뒤에 이름표 '원장님'과 이름마다 체크 칸(글 = 이름, 장 차례 · 줄 차례로 한 번씩) — 처음은 모두 체크, 고르기 칸(select)은 없다", async () => {
    draw({ ask: namedWorker({ '2026-09': [LEE, PARK], '2026-10': [PARK, KIM], '2026-11': [KIM, LEE] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    const fieldset = doctorGroup()!
    expect(fieldset.tagName).toBe('FIELDSET')
    expect(groupSelect().closest('label')!.nextElementSibling).toBe(fieldset)
    expect(fieldset.firstElementChild?.textContent).toBe('원장님')
    expect(boxNames()).toEqual([PARK, KIM])
    expect(checkedNames()).toEqual([PARK, KIM])
    expect(lockedNames()).toEqual([])
    for (const box of doctorBoxes()) expect(box.closest('label')!.parentElement).toBe(fieldset)
    // '원장님' 고르기 칸(전체 · 한 분만 보기 · 한 분 빼고 보기)은 없다 — 고르기 칸은 '치료 묶음' 하나
    expect(within(part()).queryByRole('combobox', { name: '원장님' })).toBeNull()
    expect(within(part()).getAllByRole('combobox')).toEqual([groupSelect()])
    expect(within(part()).queryByText('한 분 빼고 보기')).toBeNull()
    // 최근 3달: 9월 장 → 10월 장 차례
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(boxNames()).toEqual([LEE, PARK, KIM])
    expect(checkedNames()).toEqual([LEE, PARK, KIM])
  })

  it('AC-2741.1: 보이는 장 모두 원장님 한 분이면 체크 칸 줄이 없다(최근 3달이어도) — 둘 이상이 보이면 생긴다', async () => {
    draw({ ask: namedWorker({ '2026-09': [KIM], '2026-10': [KIM], '2026-11': [PARK, KIM] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(doctorGroup()).toBeNull()
    expect(within(part()).queryAllByRole('checkbox')).toEqual([])
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(doctorGroup()).toBeNull()
    // 11월(원장님 둘)이 보이면 칸이 생긴다
    fireEvent.click(spanButton('이 달만'))
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    await waitFor(() => expect(doctorGroup()).not.toBeNull())
    expect(boxNames()).toEqual([PARK, KIM])
    expect(checkedNames()).toEqual([PARK, KIM])
  })

  it("AC-2742.1 · AC-2741.2: 모두 체크면 종이는 지금 '전체'와 한 글자도 다르지 않다 — 풀었다가 다시 체크하면 처음 종이 글 그대로", async () => {
    draw({ ask: namedWorker({ '2026-10': [PARK, KIM] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    const before = papers().map((paper) => paper.textContent)
    expect(chipsOf(papers()[0]!)[2]).toBe('원장님 2명 통합')
    toggle(PARK)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM}만 보기`))
    expect(checkedNames()).toEqual([KIM])
    toggle(PARK)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe('원장님 2명 통합'))
    expect(checkedNames()).toEqual([PARK, KIM])
    expect(papers().map((paper) => paper.textContent)).toEqual(before)
  })

  it("AC-2742.3 · AC-2741.2 · AC-10055.3: 한 분만 체크면 1장 · 2장 · 원장님별 치료율 · 신환 따라가기가 한 분만 보기와 같다('{X}만 보기' · 요약 칸 · 총평 앞말 '{X}: ' · 표 줄 X + '병원 전체') — 요약 칸은 처음 '병원 전체', [체크한 원장님만]이면 X 합", async () => {
    draw({ ask: namedWorker({ '2026-10': [PARK, KIM, LEE] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    toggle(PARK)
    toggle(LEE)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM}만 보기`))
    expect(sheetKinds()).toEqual(['week', 'compare', 'rates'])
    // '맨 위 요약' 처음 값 [병원 전체](AC-10055.3): 요약 칸은 병원 이름 · 병원 합(박바다 + 김하늘 + 이구름 = cell(6) = 6,000,000원)
    expect(kpisOf(papers()[0]!).map(([label]) => label)).toEqual(HOSPITAL_KPI_LABELS)
    expect(kpisOf(papers()[0]!).at(-1)).toEqual(['병원 총 진료비', '6,000,000원'])
    fireEvent.click(kpiButton('체크한 원장님만'))
    await waitFor(() => expect(kpisOf(papers()[0]!).at(-1)).toEqual(['총 진료비', '2,000,000원']))
    const [week, compare, rates] = papers()
    expect(kpisOf(week!).map(([label]) => label)).toEqual(KPI_LABELS)
    // 김하늘 = 둘째 줄 → 총합 cell(2) = 2,000,000원(병원 6,000,000원이 아님)
    expect(kpisOf(week!).at(-1)).toEqual(['총 진료비', '2,000,000원'])
    expect(roomsOf(week!)).toEqual([`${KIM} · 10월 주차별 관절 주사 치료 현황`])
    expect(reviewLead(week!)).toMatch(new RegExp(`^${KIM}: `))
    expect(chipsOf(compare!)[2]).toBe(`${KIM}만 보기`)
    expect(compare!.querySelector('[data-part="side"]')).toBeNull()
    expect(chipsOf(rates!)[2]).toBe(`${KIM}만 보기`)
    expect(rowNames(rates!, 'rates')).toEqual([KIM, '병원 전체'])
    expect(rowNames(rates!, 'cohort-table')).toEqual([KIM, '병원 전체'])
    // 신환 따라가기 신환: 김하늘 20명 · 병원 전체 60명(병원 모든 신환)
    expect(cohortFresh(rates!)).toEqual(['20명', '60명'])
  })

  it("AC-2742.4 · AC-10055.3: 둘 이상 체크하고 몇 분을 풀면 빼고 보기 — 꼬리표 '{뺀 이름들} 빼고 보기'(이름 목록 차례 · ' · '), 숫자 · 표 줄은 체크한 원장님만 + '병원 전체'(병원 그대로) — 요약 칸은 처음 '병원 전체', [체크한 원장님만]이면 남은 합", async () => {
    draw({ ask: namedWorker({ '2026-10': [PARK, KIM, LEE, JUNG] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    // 한 분만 풀면 doctor-skip 한 분 빼고 보기와 같다
    toggle(KIM)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`))
    // 남은 셋(박바다 · 이구름 · 정바람) — 장 수도 남은 원장님 기준
    expect(sheetKinds()).toEqual(['summary', 'rooms', 'compare-a', 'compare-b', 'rates', 'cohort'])
    expect(reviewLead(papers()[0]!)).toMatch(new RegExp(`^${KIM} 빼고: `))
    // 푼 차례(정바람 → 김하늘)와 상관없이 꼬리표 · 앞말은 이름 목록 차례
    toggle(JUNG)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} · ${JUNG} 빼고 보기`))
    expect(checkedNames()).toEqual([PARK, LEE])
    expect(sheetKinds()).toEqual(['week', 'compare', 'rates'])
    // '맨 위 요약' 처음 값 [병원 전체](AC-10055.3): 요약 칸은 병원 이름 · 병원 합(넷 = cell(10) = 10,000,000원)
    expect(kpisOf(papers()[0]!).map(([label]) => label)).toEqual(HOSPITAL_KPI_LABELS)
    expect(kpisOf(papers()[0]!).at(-1)).toEqual(['병원 총 진료비', '10,000,000원'])
    fireEvent.click(kpiButton('체크한 원장님만'))
    await waitFor(() => expect(kpisOf(papers()[0]!).at(-1)).toEqual(['총 진료비', '4,000,000원']))
    const [week, compare, rates] = papers()
    expect(kpisOf(week!).map(([label]) => label)).toEqual(KPI_LABELS)
    // 남은 합 = 박바다 cell(1) + 이구름 cell(3) = 4,000,000원(병원 10,000,000원이 아님)
    expect(kpisOf(week!).at(-1)).toEqual(['총 진료비', '4,000,000원'])
    expect(roomsOf(week!)).toEqual([`${PARK} · 10월 주차별 관절 주사 치료 현황`, `${LEE} · 10월 주차별 관절 주사 치료 현황`])
    expect(reviewLead(week!)).toMatch(new RegExp(`^${KIM} · ${JUNG} 빼고: `))
    expect(chipsOf(compare!)[2]).toBe(`${KIM} · ${JUNG} 빼고 보기`)
    expect(rowNames(compare!, 'side')).toEqual([PARK, LEE])
    expect(chipsOf(rates!)[2]).toBe(`${KIM} · ${JUNG} 빼고 보기`)
    expect(rowNames(rates!, 'rates')).toEqual([PARK, LEE, '병원 전체'])
    expect(rowNames(rates!, 'cohort-table')).toEqual([PARK, LEE, '병원 전체'])
    // 신환 따라가기 신환: 박바다 10명 · 이구름 30명 · 병원 전체 100명(뺀 원장님까지 병원 모든 신환)
    expect(cohortFresh(rates!)).toEqual(['10명', '30명', '100명'])
  })

  it('AC-2742.2 · AC-2742.3 · AC-2742.4: 최근 3달이면 달마다 그 달 사정대로 — 그 달 뺀 이름이 없으면 전체와 같고, 그 달 체크한 분이 하나면 한 분만 보기, 둘 이상이면 빼고 보기', async () => {
    draw({ ask: namedWorker({ '2026-09': [PARK, LEE], '2026-10': [PARK, KIM, LEE], '2026-11': [KIM, LEE] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    fireEvent.click(nextButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 11월 주차별 치료 현황'))
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(12))
    // 함께 볼 묶음 답(원장님별 치료율 칸)까지 받은 뒤 9월 종이 글을 잰다
    await act(async () => undefined)
    const septemberBefore = papers()
      .filter((paper) => paper.querySelector('[data-part="band"] h4')?.textContent?.startsWith('2026년 9월'))
      .map((paper) => paper.textContent)
    expect(boxNames()).toEqual([PARK, LEE, KIM])
    toggle(KIM)
    // 9월(김하늘 없음) = 전체 그대로 3장 · 10월(박바다 · 이구름) = '김하늘 원장 빼고 보기' 3장 · 11월(이구름 하나) = '이구름 원장만 보기' 3장
    await waitFor(() => expect(papers()).toHaveLength(9))
    expect(papers().map((paper) => chipsOf(paper)[2])).toEqual([
      '원장님 2명 통합',
      '원장님 2명',
      '원장님 2명',
      `${KIM} 빼고 보기`,
      `${KIM} 빼고 보기`,
      `${KIM} 빼고 보기`,
      `${LEE}만 보기`,
      `${LEE}만 보기`,
      `${LEE}만 보기`,
    ])
    expect(papers().slice(0, 3).map((paper) => paper.textContent)).toEqual(septemberBefore)
    expect(within(part()).getByText('최근 3달을 고르면 모두 9장이 인쇄돼요.')).toBeTruthy()
  })

  it('AC-2741.2: 체크가 하나만 남으면 그 칸은 누를 수 없고(눌러도 그대로) 다른 칸을 다시 체크하면 풀 수 있다 · 여럿을 함께 다시 체크할 수 있다', async () => {
    draw({ ask: namedWorker({ '2026-10': [PARK, KIM, LEE] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    toggle(PARK)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK} 빼고 보기`))
    expect(lockedNames()).toEqual([])
    toggle(KIM)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${LEE}만 보기`))
    expect(checkedNames()).toEqual([LEE])
    expect(lockedNames()).toEqual([LEE])
    expect(doctorBox(LEE).disabled).toBe(true)
    toggle(LEE)
    await act(async () => undefined)
    expect(checkedNames()).toEqual([LEE])
    expect(chipsOf(papers()[0]!)[2]).toBe(`${LEE}만 보기`)
    // 다른 칸을 다시 체크하면 풀 수 있다
    toggle(PARK)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`))
    expect(lockedNames()).toEqual([])
    toggle(KIM)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe('원장님 3명 통합'))
    expect(checkedNames()).toEqual([PARK, KIM, LEE])
    // 이름이 둘이면 하나를 풀면 남은 하나는 누를 수 없다
    cleanup()
    draw({ ask: namedWorker({ '2026-10': [PARK, KIM] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    toggle(KIM)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK}만 보기`))
    expect(lockedNames()).toEqual([PARK])
  })

  it('AC-2741.3: 달 · 이 달만/최근 3달 · 치료 묶음을 바꾸거나 새로 불러와도 새 이름 목록에서 뺀 이름은 그대로 빼고 새로 생긴 이름은 체크 — 서버 · 저장소에 쓰지 않는다', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { rerender } = draw({ ask: namedWorker({ '2026-09': [LEE, KIM], '2026-10': [PARK, KIM], '2026-11': [PARK, LEE] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    toggle(PARK)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM}만 보기`))
    // 치료 묶음을 바꿈 → 그대로
    chooseGroup('신경차단')
    await waitFor(() => expect(paperGroup(papers()[0]!)).toBe('신경차단'))
    expect(checkedNames()).toEqual([KIM])
    expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM}만 보기`)
    // 새로 불러옴 → 그대로
    rerender({ loads: 2 })
    await act(async () => undefined)
    expect(checkedNames()).toEqual([KIM])
    // 최근 3달(9월 · 10월): 새로 생긴 이구름은 체크, 박바다는 그대로 뺌 — 9월(박바다 없음)은 전체 그대로, 10월은 김하늘만
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(boxNames()).toEqual([LEE, KIM, PARK])
    expect(checkedNames()).toEqual([LEE, KIM])
    expect(papers().map((paper) => chipsOf(paper)[2])).toEqual(['원장님 2명 통합', '원장님 2명', '원장님 2명', `${KIM}만 보기`, `${KIM}만 보기`, `${KIM}만 보기`])
    // 11월(박바다 · 이구름): 박바다는 그대로 뺌 → 이구름만(마지막 하나라 누를 수 없음)
    fireEvent.click(spanButton('이 달만'))
    fireEvent.click(nextButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 11월 주차별 치료 현황'))
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${LEE}만 보기`))
    expect(boxNames()).toEqual([PARK, LEE])
    expect(checkedNames()).toEqual([LEE])
    expect(lockedNames()).toEqual([LEE])
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
  })

  it('AC-2741.3: 새 이름 목록이 모두 뺀 이름이면 모두 체크로 돌아가고(칸이 없어져도 같다), 새 목록에 없는 뺀 이름은 그 목록 종이에 들지 않고 돌아오면 그대로 뺀다', async () => {
    draw({ ask: namedWorker({ '2026-09': [PARK, LEE], '2026-10': [PARK, KIM, LEE], '2026-11': [PARK] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    // 10월에서 박바다 · 이구름을 풀고(김하늘만) 9월(박바다 · 이구름 — 모두 뺀 이름)로 → 모두 체크 · 전체, 10월로 돌아와도 모두 체크
    toggle(PARK)
    toggle(LEE)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM}만 보기`))
    fireEvent.click(prevButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 9월 주차별 치료 현황'))
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe('원장님 2명 통합'))
    expect(checkedNames()).toEqual([PARK, LEE])
    fireEvent.click(nextButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 10월 주차별 치료 현황'))
    expect(checkedNames()).toEqual([PARK, KIM, LEE])
    expect(chipsOf(papers()[0]!)[2]).toBe('원장님 3명 통합')
    // 박바다를 풀고 11월(박바다 하나 — 칸 없음)로 → 모두 체크로, 10월로 돌아와도 모두 체크
    toggle(PARK)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK} 빼고 보기`))
    fireEvent.click(nextButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 11월 주차별 치료 현황'))
    await waitFor(() => expect(doctorGroup()).toBeNull())
    expect(chipsOf(papers()[0]!)[2]).toBe('원장님 1명')
    fireEvent.click(prevButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 10월 주차별 치료 현황'))
    expect(checkedNames()).toEqual([PARK, KIM, LEE])
    expect(chipsOf(papers()[0]!)[2]).toBe('원장님 3명 통합')
    // 김하늘을 풀고 9월(김하늘 없음)로 → 모두 체크 · 전체, 10월로 돌아오면 김하늘은 그대로 뺌
    toggle(KIM)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`))
    fireEvent.click(prevButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 9월 주차별 치료 현황'))
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe('원장님 2명 통합'))
    expect(checkedNames()).toEqual([PARK, LEE])
    fireEvent.click(nextButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 10월 주차별 치료 현황'))
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`))
    expect(checkedNames()).toEqual([PARK, LEE])
  })

  it("AC-2742.5: 그 달 체크한 분이 없으면 종이 대신 상자 — 체크한 분이 하나면 '{M}월에는 {X} 진료가 없어요', 둘 이상이면 '{M}월에는 고른 원장님 진료가 없어요' · 인쇄 · 장 수에 들지 않는다", async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    draw({ ask: namedWorker({ '2026-09': [LEE, KIM], '2026-10': [PARK, KIM], '2026-11': [PARK, JUNG] }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(3))
    fireEvent.click(nextButton())
    await waitFor(() => expect(bandTitles()[0]).toBe('2026년 11월 주차별 치료 현황'))
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(9))
    expect(boxNames()).toEqual([LEE, KIM, PARK, JUNG])
    // 이구름 · 김하늘을 풀면 체크는 박바다 · 정바람(둘) → 9월은 상자 '고른 원장님'
    toggle(LEE)
    toggle(KIM)
    await waitFor(() => expect(papers()).toHaveLength(6))
    const box = pickedBox(9)!
    expect(box).toBeTruthy()
    expect(box.parentElement?.querySelector('p')?.textContent).toBe(BOX_TEXT)
    expect(box.closest('[data-print-inj]')).toBeNull()
    expect(box.parentElement?.querySelector('[data-print-inj]')).toBeNull()
    // 상자는 9월 자리(10월 종이 앞), 10월은 박바다만 · 11월(뺀 이름 없음)은 전체
    expect(box.compareDocumentPosition(papers()[0]!) & FOLLOWING).toBeTruthy()
    expect(papers().map((paper) => chipsOf(paper)[2])).toEqual([`${PARK}만 보기`, `${PARK}만 보기`, `${PARK}만 보기`, '원장님 2명 통합', '원장님 2명', '원장님 2명'])
    expect(within(part()).getByText('최근 3달을 고르면 모두 6장이 인쇄돼요.')).toBeTruthy()
    expect(pickedBox(10)).toBeNull()
    fireEvent.click(printButton())
    expect(print).toHaveBeenCalledTimes(1)
    expect([...document.querySelectorAll('html[data-print-mode="inj-week"] [data-print-inj]')]).toEqual(papers())
    // 정바람도 풀면 체크는 박바다 하나 → 상자 제목 '{M}월에는 박바다 원장 진료가 없어요'
    toggle(JUNG)
    await waitFor(() => expect(missingBox(9, PARK)).toBeTruthy())
    expect(pickedBox(9)).toBeNull()
    expect(missingBox(9, PARK)!.parentElement?.querySelector('p')?.textContent).toBe(BOX_TEXT)
    // 김하늘을 다시 체크하면 9월은 김하늘만 보기(상자 없음)
    toggle(KIM)
    await waitFor(() => expect(papers()).toHaveLength(9))
    expect(missingBox(9, PARK)).toBeNull()
    expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM}만 보기`)
  })

  it('AC-2742.6: 몇 분을 뺀 상태면 장 수는 그린 종이마다 injSheetCount의 합이고 종이 아래 글 · [인쇄]로 나오는 종이도 화면에 보이는 종이 그대로다', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    draw({ ask: crowdWorker({ '2026-10': 4 }) })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(within(part()).getByText(oneCaption(6))).toBeTruthy()
    // 넷 가운데 둘을 풀면 남은 둘 기준 3장
    toggle(NAMES[1]!)
    toggle(NAMES[3]!)
    await waitFor(() => expect(papers()).toHaveLength(3))
    expect(sheetKinds()).toEqual(['week', 'compare', 'rates'])
    expect(within(part()).getByText(oneCaption(3))).toBeTruthy()
    expect(papers().map((paper) => paper.querySelector('[data-part="foot"] p:last-child')?.textContent)).toEqual(['1 / 3', '2 / 3', '3 / 3'])
    fireEvent.click(printButton())
    expect(print).toHaveBeenCalledTimes(1)
    expect([...document.querySelectorAll('html[data-print-mode="inj-week"] [data-print-inj]')]).toEqual(papers())
    // 하나만 남기면 한 분 기준 3장
    toggle(NAMES[0]!)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${NAMES[2]!}만 보기`))
    expect(papers()).toHaveLength(3)
    expect(within(part()).getByText(oneCaption(3))).toBeTruthy()
  })

  it("AC-2741.1 · AC-2741.3 · AC-2742.3 · AC-2742.4: 저장본 카드에도 체크 칸이 있고 체크한 원장님만 — 묻기 · 서버 · 저장소에 쓰지 않는다", async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const row: InjWeekSaved = { month: '2026-10', grp: keyOf(JUSA), group: '관절 주사', savedAt: '2026-11-14T22:52:07Z', page: namedPage('2026-10', [PARK, KIM, LEE]) }
    const { props } = draw({ ask: worker(), loads: 0, loadedOn: '', groups: [JUSA], saved: { who: 'admin', state: { kind: 'ready', rows: [row] } } })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(boxNames()).toEqual([PARK, KIM, LEE])
    toggle(KIM)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`))
    expect(rowNames(papers()[2]!, 'rates')).toEqual([PARK, LEE, '병원 전체'])
    toggle(LEE)
    await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK}만 보기`))
    expect(rowNames(papers()[2]!, 'rates')).toEqual([PARK, '병원 전체'])
    expect(props.ask).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
  })

  // 통계 탭 원장님 체크 칸(spec stats-board REQ-10044 AC-10044.8, design.md §28 화면 잇기): 통계 화면이 위 체크 줄의 뺀 목록을 skip prop으로 넘기면
  // 종이는 자기 '원장님' 체크 줄을 그리지 않고 dropped 대신 그 목록을 쓴다 — 그 달 뺀 이름 = skip ∩ 그 달 이름, 한 분 남으면 ctx.only, 둘 이상이면 ctx.skip,
  // 남은 이름이 없으면 AC-2742.5 상자(모두 체크로 되돌리지 않음). skip prop이 없으면 지금 그대로(위 시험들)
  describe('AC-10044.8: 위 체크 칸의 뺀 목록(skip prop)', () => {
    it("AC-10044.8: skip prop을 주면(빈 목록이어도) 자기 '원장님' 체크 줄이 없고, 빈 목록이면 종이는 모두 체크와 한 글자도 다르지 않다 — prop을 떼면 자기 줄이 돌아온다", async () => {
      const ask = namedWorker({ '2026-10': [PARK, KIM] })
      const { rerender } = draw({ ask })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(3))
      const before = papers().map((paper) => paper.textContent)
      expect(doctorGroup()).not.toBeNull()
      rerender({ skip: [] })
      await waitFor(() => expect(doctorGroup()).toBeNull())
      expect(within(part()).queryAllByRole('checkbox')).toEqual([])
      expect(papers().map((paper) => paper.textContent)).toEqual(before)
      rerender({ skip: undefined })
      await waitFor(() => expect(doctorGroup()).not.toBeNull())
      expect(checkedNames()).toEqual([PARK, KIM])
    })

    it('AC-10044.8: 그 달 뺀 이름 = skip ∩ 그 달 이름(종이에 없는 이름은 버림) — 하나 빼면 빼고 보기(ctx.skip), 한 분만 남으면 한 분만 보기(ctx.only), 바꾸면 그 자리에서 다시 그린다', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const setItem = vi.spyOn(Storage.prototype, 'setItem')
      const { rerender, props } = draw({ ask: namedWorker({ '2026-10': [PARK, KIM, LEE] }), skip: [KIM, '최노을 원장'] })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(3))
      expect(doctorGroup()).toBeNull()
      expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`)
      expect(rowNames(papers()[2]!, 'rates')).toEqual([PARK, LEE, '병원 전체'])
      rerender({ skip: [LEE, KIM] })
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK}만 보기`))
      expect(rowNames(papers()[2]!, 'rates')).toEqual([PARK, '병원 전체'])
      rerender({ skip: [] })
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe('원장님 3명 통합'))
      const calls = vi.mocked(props.ask).mock.calls.length
      rerender({ skip: [PARK] })
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK} 빼고 보기`))
      // 체크를 바꿔도 다시 묻지 않고 서버 · 저장소에 쓰지 않는다
      expect(vi.mocked(props.ask).mock.calls.length).toBe(calls)
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(setItem).not.toHaveBeenCalled()
    })

    it('AC-10044.8: 그 달 남은 이름이 없으면 AC-2742.5 상자이고 모두 체크로 되돌리지 않는다 — 종이 전체에 남은 분이 하나면 그 이름, 없으면 고른 원장님', async () => {
      const { rerender } = draw({ ask: namedWorker({ '2026-09': [LEE], '2026-10': [PARK, KIM] }), skip: [PARK, KIM] })
      await shown()
      await waitFor(() => expect(pickedBox(10)).toBeTruthy())
      expect(papers()).toHaveLength(0)
      expect(pickedBox(10)!.parentElement?.querySelector('p')?.textContent).toBe(BOX_TEXT)
      expect(doctorGroup()).toBeNull()
      // 최근 3달(9월 이구름 · 10월 박바다 · 김하늘): 남은 분은 이구름 하나 → 10월 상자 제목은 그 이름, 9월은 뺀 이름이 없어 전체
      fireEvent.click(spanButton('최근 3달'))
      await waitFor(() => expect(missingBox(10, LEE)).toBeTruthy())
      expect(pickedBox(10)).toBeNull()
      expect(papers().length).toBeGreaterThan(0)
      expect(papers()).toHaveLength(3)
      expect(chipsOf(papers()[0]!)[2]).toBe('원장님 1명')
      expect(missingBox(10, LEE)!.compareDocumentPosition(papers()[0]!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
      // 김하늘을 다시 넣으면(skip에서 뺌) 10월은 김하늘만 보기
      rerender({ skip: [PARK] })
      await waitFor(() => expect(missingBox(10, LEE)).toBeNull())
      expect(papers().slice(-3).map((paper) => chipsOf(paper)[2])).toEqual([`${KIM}만 보기`, `${KIM}만 보기`, `${KIM}만 보기`])
    })
  })

  // 보고 탭 체크 줄에 종이 원장님도(spec stats-board REQ-10054 AC-10054.2, design.md §34): onDoctors를 주면 보이는 장의 원장님 이름 목록이 정해지거나
  // 바뀔 때 그 목록으로 부른다(글이 그대로면 다시 부르지 않음), 내려가면 빈 목록. skip prop이 있든 없든 같다. onDoctors가 없으면 지금 그대로(위 시험들)
  describe('AC-10054.2: 종이 원장님 알리기(onDoctors)', () => {
    const named = (calls: readonly (readonly [string[]])[]) => calls.map(([names]) => names).filter((names) => names.length > 0)
    const savedOf = (names: readonly string[]): InjWeekSavedView => ({
      who: 'admin',
      state: { kind: 'ready', rows: [{ month: '2026-10', grp: keyOf(JUSA), group: '관절 주사', savedAt: '2026-11-14T22:52:07Z', page: namedPage('2026-10', names) }] },
    })

    it('AC-10054.2: 저장본 종이에 원장님 셋이면 그 셋(장 차례)으로 한 번 부르고, 같은 자료로 다시 그리거나 새 onDoctors 함수를 줘도 더 부르지 않는다 — 내려가면 빈 목록', async () => {
      const seen = vi.fn<(names: string[]) => void>()
      const saved = savedOf([PARK, KIM, LEE])
      const { rerender } = draw({ ask: worker(), loads: 0, loadedOn: '', groups: [JUSA], saved, onDoctors: (names) => seen(names) })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(6))
      expect(named(seen.mock.calls)).toEqual([[PARK, KIM, LEE]])
      // 장이 없을 때 부른 빈 목록은 따로 센다(이름 있는 부르기 앞에만)
      expect(seen.mock.calls.slice(0, -1).every(([names]) => names.length === 0)).toBe(true)
      const calls = seen.mock.calls.length
      rerender({ onDoctors: (names) => seen(names) })
      rerender({ onDoctors: (names) => seen(names), saved: savedOf([PARK, KIM, LEE]) })
      fireEvent.click(spanButton('최근 3달'))
      fireEvent.click(spanButton('이 달만'))
      await act(async () => undefined)
      expect(papers()).toHaveLength(6)
      expect(seen.mock.calls.length).toBe(calls)
      cleanup()
      expect(seen).toHaveBeenLastCalledWith([])
      expect(named(seen.mock.calls)).toEqual([[PARK, KIM, LEE]])
    })

    it('AC-10054.2: 달을 바꿔 원장님이 바뀌면 새 목록으로 한 번 부른다', async () => {
      const seen = vi.fn<(names: string[]) => void>()
      draw({ ask: namedWorker({ '2026-09': [LEE, JUNG], '2026-10': [PARK, KIM] }), onDoctors: seen })
      await shown()
      await waitFor(() => expect(named(seen.mock.calls)).toEqual([[PARK, KIM]]))
      fireEvent.click(prevButton())
      await waitFor(() => expect(named(seen.mock.calls)).toEqual([[PARK, KIM], [LEE, JUNG]]))
      expect(seen).toHaveBeenLastCalledWith([LEE, JUNG])
      fireEvent.click(nextButton())
      await waitFor(() => expect(named(seen.mock.calls)).toEqual([[PARK, KIM], [LEE, JUNG], [PARK, KIM]]))
    })

    it('AC-10054.2: skip prop이 있어도(종이에서 빼도) 보이는 장의 원장님 모두로 부른다 — skip을 바꿔도 다시 부르지 않는다', async () => {
      const seen = vi.fn<(names: string[]) => void>()
      const { rerender } = draw({ ask: namedWorker({ '2026-10': [PARK, KIM, LEE] }), skip: [KIM], onDoctors: seen })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(3))
      expect(doctorGroup()).toBeNull()
      expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`)
      expect(named(seen.mock.calls)).toEqual([[PARK, KIM, LEE]])
      rerender({ skip: [KIM, LEE] })
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK}만 보기`))
      expect(named(seen.mock.calls)).toEqual([[PARK, KIM, LEE]])
    })
  })

  // 1장 '맨 위 요약' 고르기(spec stats-board REQ-10055, design.md §35, 시안 docs/mockups/inj-kpi-hospital): 보이는 장에서 실제로 뺀 원장님이 있으면
  // '인쇄할 달' 칸 바로 뒤에 무리 '맨 위 요약' — [병원 전체](처음 값) · [체크한 원장님만]. 병원 전체면 1장 요약 칸만 병원 합 · 앞말 '병원 '.
  // 고른 값은 이 브라우저 저장소 'ssk-stats-inj-kpi'('hospital' · 'picked')에 누를 때만 쓴다
  describe('REQ-10055: 맨 위 요약 고르기', () => {
    const KPI_KEY = 'ssk-stats-inj-kpi'
    // 1장에서 요약 칸을 뺀 글(머리 띠 · 원장님 표 · 총평 · 그래프 · 계산 글)
    const textWithoutKpis = (paper: Element) => {
      const copy = paper.cloneNode(true) as Element
      for (const kpi of copy.querySelectorAll('[data-part="kpi"]')) kpi.remove()
      return copy.textContent
    }
    const totalKpi = () => kpisOf(papers()[0]!).at(-1)
    // 넷(박바다 cell(1) · 김하늘 cell(2) · 이구름 cell(3) · 정바람 cell(4)) — 병원 합 cell(10), 김하늘 · 정바람을 빼면 남은 합 cell(4)
    const FOUR = { '2026-10': [PARK, KIM, LEE, JUNG] }
    const dropTwo = async () => {
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(6))
      toggle(KIM)
      toggle(JUNG)
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} · ${JUNG} 빼고 보기`))
    }
    const savedThree = (): InjWeekSavedView => ({
      who: 'admin',
      state: { kind: 'ready', rows: [{ month: '2026-10', grp: keyOf(JUSA), group: '관절 주사', savedAt: '2026-11-14T22:52:07Z', page: namedPage('2026-10', [PARK, KIM, LEE]) }] },
    })

    it('AC-10055.3: 뺀 이름이 없으면 무리가 없다 — 모두 체크 · skip prop 빈 목록 · 종이에 없는 이름만 뺌(요약 칸은 지금 그대로 병원)', async () => {
      const { rerender } = draw({ ask: namedWorker({ '2026-10': [PARK, KIM, LEE] }) })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(6))
      expect(kpiGroup()).toBeNull()
      expect(within(part()).queryByText('맨 위 요약')).toBeNull()
      rerender({ skip: [] })
      await act(async () => undefined)
      expect(kpiGroup()).toBeNull()
      rerender({ skip: ['최노을 원장'] })
      await act(async () => undefined)
      expect(kpiGroup()).toBeNull()
      expect(kpisOf(papers()[0]!).map(([label]) => label)).toEqual(HOSPITAL_KPI_LABELS)
      // 하나 빼면 생기고, 다시 비우면 없어진다
      rerender({ skip: [KIM] })
      await waitFor(() => expect(kpiGroup()).not.toBeNull())
      rerender({ skip: [] })
      await waitFor(() => expect(kpiGroup()).toBeNull())
    })

    it("AC-10055.3: 빼면 '인쇄할 달' 칸 바로 뒤에 무리(이름표 '맨 위 요약' + 누름 단추 둘 [병원 전체] · [체크한 원장님만], 인쇄할 달과 같은 모양) — 처음은 [병원 전체]가 눌림", async () => {
      draw({ ask: namedWorker(FOUR) })
      await dropTwo()
      const group = kpiGroup()!
      expect(within(part()).getByRole('group', { name: '인쇄할 달' }).parentElement!.nextElementSibling).toBe(group)
      expect(group.nextElementSibling).toBe(within(part()).getByRole('group', { name: '함께 볼 묶음' }))
      expect(group.textContent).toBe('맨 위 요약병원 전체체크한 원장님만')
      expect(group.firstElementChild?.textContent).toBe('맨 위 요약')
      expect(group.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
      expect(within(group).getAllByRole('button').map((button) => button.textContent)).toEqual(['병원 전체', '체크한 원장님만'])
      expect(pressedKpi()).toEqual(['병원 전체'])
      expect(kpiButton('체크한 원장님만').getAttribute('aria-pressed')).toBe('false')
      expect(kpiButton('병원 전체').parentElement!.className).toBe(ds.segment.group)
      expect(kpiButton('병원 전체').className).toBe(`${ds.segment.button} ${ds.segment.on}`)
      expect(kpiButton('체크한 원장님만').className).toBe(`${ds.segment.button} ${ds.segment.off}`)
      expect(spanButton('이 달만').className).toBe(kpiButton('병원 전체').className)
      expect(spanButton('최근 3달').className).toBe(kpiButton('체크한 원장님만').className)
    })

    it('AC-10055.3 · AC-10055.2: [병원 전체]면 요약 칸은 병원 이름 · 병원 합, [체크한 원장님만]이면 남은 합 · 앞말 없음 — 요약 칸 밖 1장 · 2장 · 원장님별 치료율 · 신환 따라가기 글은 두 고르기에서 같다', async () => {
      draw({ ask: namedWorker(FOUR) })
      await dropTwo()
      // 함께 볼 묶음 답(원장님별 치료율 칸)까지 받은 뒤 잰다
      await act(async () => undefined)
      expect(sheetKinds()).toEqual(['week', 'compare', 'rates'])
      expect(kpisOf(papers()[0]!).map(([label]) => label)).toEqual(HOSPITAL_KPI_LABELS)
      expect(totalKpi()).toEqual(['병원 총 진료비', '10,000,000원'])
      expect(roomsOf(papers()[0]!)).toEqual([`${PARK} · 10월 주차별 관절 주사 치료 현황`, `${LEE} · 10월 주차별 관절 주사 치료 현황`])
      expect(reviewLead(papers()[0]!)).toMatch(new RegExp(`^${KIM} · ${JUNG} 빼고: `))
      const week = textWithoutKpis(papers()[0]!)
      const rest = papers()
        .slice(1)
        .map((paper) => paper.textContent)
      fireEvent.click(kpiButton('체크한 원장님만'))
      await waitFor(() => expect(totalKpi()).toEqual(['총 진료비', '4,000,000원']))
      expect(pressedKpi()).toEqual(['체크한 원장님만'])
      expect(kpisOf(papers()[0]!).map(([label]) => label)).toEqual(KPI_LABELS)
      expect(textWithoutKpis(papers()[0]!)).toBe(week)
      expect(papers().map((paper) => paper.textContent).slice(1)).toEqual(rest)
      // 다시 [병원 전체]
      fireEvent.click(kpiButton('병원 전체'))
      await waitFor(() => expect(totalKpi()).toEqual(['병원 총 진료비', '10,000,000원']))
      expect(pressedKpi()).toEqual(['병원 전체'])
      expect(textWithoutKpis(papers()[0]!)).toBe(week)
    })

    it('AC-10055.3: 통계 화면처럼 skip prop을 줄 때도 같다 — 처음 [병원 전체] 병원 합, [체크한 원장님만]이면 남은 합, 한 분만 남아도 같고 [인쇄] 종이는 화면 종이 그대로', async () => {
      const print = vi.spyOn(window, 'print').mockImplementation(() => {})
      const { rerender } = draw({ ask: namedWorker(FOUR), skip: [KIM, JUNG] })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(3))
      expect(doctorGroup()).toBeNull()
      expect(pressedKpi()).toEqual(['병원 전체'])
      expect(totalKpi()).toEqual(['병원 총 진료비', '10,000,000원'])
      fireEvent.click(kpiButton('체크한 원장님만'))
      await waitFor(() => expect(totalKpi()).toEqual(['총 진료비', '4,000,000원']))
      // 한 분만 남김(ctx.only) — 고른 값은 그대로
      rerender({ skip: [KIM, JUNG, LEE] })
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${PARK}만 보기`))
      expect(pressedKpi()).toEqual(['체크한 원장님만'])
      expect(totalKpi()).toEqual(['총 진료비', '1,000,000원'])
      fireEvent.click(kpiButton('병원 전체'))
      await waitFor(() => expect(totalKpi()).toEqual(['병원 총 진료비', '10,000,000원']))
      fireEvent.click(printButton())
      expect(print).toHaveBeenCalledTimes(1)
      expect([...document.querySelectorAll('html[data-print-mode="inj-week"] [data-print-inj]')]).toEqual(papers())
      expect(kpisOf(papers()[0]!).at(-1)).toEqual(['병원 총 진료비', '10,000,000원'])
    })

    it('AC-10055.3: 저장본 종이(관리자 보기)에서도 칸이 보이고 같게 동작한다 — 묻기 · 서버에는 아무것도 하지 않는다', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const { props } = draw({ ask: worker(), loads: 0, loadedOn: '', groups: [JUSA], saved: savedThree() })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(6))
      expect(kpiGroup()).toBeNull()
      toggle(KIM)
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`))
      expect(within(part()).getByRole('group', { name: '인쇄할 달' }).parentElement!.nextElementSibling).toBe(kpiGroup())
      expect(pressedKpi()).toEqual(['병원 전체'])
      // 병원 합 cell(6), 남은 합 박바다 cell(1) + 이구름 cell(3)
      expect(totalKpi()).toEqual(['병원 총 진료비', '6,000,000원'])
      fireEvent.click(kpiButton('체크한 원장님만'))
      await waitFor(() => expect(totalKpi()).toEqual(['총 진료비', '4,000,000원']))
      expect(props.ask).not.toHaveBeenCalled()
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it("AC-10055.4: 누르면 저장소 'ssk-stats-inj-kpi'에 'picked' · 'hospital'을 쓰고, 그릴 때는 쓰지 않는다", async () => {
      const setItem = vi.spyOn(Storage.prototype, 'setItem')
      draw({ ask: namedWorker(FOUR) })
      await dropTwo()
      expect(setItem).not.toHaveBeenCalled()
      fireEvent.click(kpiButton('체크한 원장님만'))
      await waitFor(() => expect(pressedKpi()).toEqual(['체크한 원장님만']))
      expect(setItem).toHaveBeenCalledTimes(1)
      expect(localStorage.getItem(KPI_KEY)).toBe('picked')
      fireEvent.click(kpiButton('병원 전체'))
      await waitFor(() => expect(pressedKpi()).toEqual(['병원 전체']))
      expect(setItem).toHaveBeenCalledTimes(2)
      expect(localStorage.getItem(KPI_KEY)).toBe('hospital')
    })

    it("AC-10055.4: 저장소에 'picked'가 있으면 처음부터 [체크한 원장님만](저장본 종이도), 다른 값이면 [병원 전체]", async () => {
      localStorage.setItem(KPI_KEY, 'picked')
      draw({ ask: namedWorker(FOUR) })
      await dropTwo()
      expect(pressedKpi()).toEqual(['체크한 원장님만'])
      expect(totalKpi()).toEqual(['총 진료비', '4,000,000원'])
      cleanup()
      draw({ ask: worker(), loads: 0, loadedOn: '', groups: [JUSA], saved: savedThree() })
      await shown()
      await waitFor(() => expect(papers()).toHaveLength(6))
      toggle(KIM)
      await waitFor(() => expect(chipsOf(papers()[0]!)[2]).toBe(`${KIM} 빼고 보기`))
      expect(pressedKpi()).toEqual(['체크한 원장님만'])
      expect(totalKpi()).toEqual(['총 진료비', '4,000,000원'])
      cleanup()
      localStorage.setItem(KPI_KEY, 'everything')
      draw({ ask: namedWorker(FOUR) })
      await dropTwo()
      expect(pressedKpi()).toEqual(['병원 전체'])
      expect(totalKpi()).toEqual(['병원 총 진료비', '10,000,000원'])
    })

    it('AC-10055.4: 저장소 읽기가 던지면 [병원 전체], 쓰기가 던져도 화면은 고른 값으로 바뀐다', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      draw({ ask: namedWorker(FOUR) })
      await dropTwo()
      expect(pressedKpi()).toEqual(['병원 전체'])
      expect(totalKpi()).toEqual(['병원 총 진료비', '10,000,000원'])
      fireEvent.click(kpiButton('체크한 원장님만'))
      await waitFor(() => expect(totalKpi()).toEqual(['총 진료비', '4,000,000원']))
      expect(pressedKpi()).toEqual(['체크한 원장님만'])
      fireEvent.click(kpiButton('병원 전체'))
      await waitFor(() => expect(totalKpi()).toEqual(['병원 총 진료비', '10,000,000원']))
    })
  })
})

// ── 1장 맨 위 돈 세 칸 = 매출 탭(spec stats-board REQ-10056 AC-10056.4, design.md §36): loadSales가 준 매출 날 줄로 장마다 매출 탭 셈 ──
describe('REQ-10056: 맨 위 돈 세 칸 = 매출 탭(loadSales)', () => {
  const SALES_FOOT = '맨 위 병원 진료비 세 칸(일평균 진료비 · 1회 진료비 · 병원 총 진료비) = 매출 탭과 같은 셈(진료의가 없는 돈도 넣어요 · 일평균 = ÷ 진료한 날 · 1회 = ÷ 접수 건수)'
  const KIM = '김하늘 원장'
  const PARK = '박바다 원장'
  // 원장님 둘(김하늘 cell(1) · 박바다 cell(2)), 병원 합 cell(3) — 지금 돈 세 칸: 3,000,000 ÷ 3일 · 3,000,000 ÷ (30 + 150) · 3,000,000
  function salesMonth(month: string, to = monthRange(month).to): InjWeekMonth {
    const base = fakeMonth(month, to)
    const doctors = [KIM, PARK].map((name, k) => ({ name, weeks: base.weeks.map((w) => (w.loaded ? cell(k + 1) : null)), total: cell(k + 1) }))
    return { ...base, doctors, total: cell(3) }
  }
  const PLAIN = [
    ['일평균 진료비', '1,000,000원'],
    ['1회 진료비', '16,666원'],
    ['병원 총 진료비', '3,000,000원'],
  ]
  // 앞 달이 있는 장. 11월은 RANGE 끝 날(11-14)까지 불러온 덜 불러온 달
  const salesPage = (month: string): InjWeekPage => ({ month: salesMonth(month, month === '2026-11' ? RANGE.to : undefined), previous: salesMonth(addMonths(month, -1)), ...MORE })
  const salesWorker = () =>
    vi.fn<Ask>(async ({ months }) => {
      const asked = months.length === 0 ? [FALLBACK] : months
      return { kind: 'ready', range: RANGE, available: AVAILABLE, pages: asked.filter((m) => AVAILABLE.includes(m)).map(salesPage) }
    })
  // 매출 날 줄: from ~ to 날마다 1,000,000 + 날 차례 × 1,234원 · 접수 10 + 날 차례 % 3건, 일요일은 쉬는 날(접수 0 · 금액 0)
  function salesRows(from: string, to: string): SavedRevenueDay[] {
    const rows: SavedRevenueDay[] = []
    for (let date = from, i = 0; compareYmd(date, to) <= 0; date = addDays(date, 1), i++) {
      const sunday = weekdayOf(date) === 7
      const total = sunday ? 0 : 1_000_000 + i * 1_234
      const money = { total, insurer: total, noncovered: 0, copay: 0, otherTotal: 0, cash: 0, card: total, transfer: 0, receivableIn: 0 }
      rows.push({ date, visits: sunday ? 0 : 10 + (i % 3), newPatients: 0, returnVisits: 0, ...money, unconfirmed: false, splitUnconfirmed: false, dayCodes: true, roughTotal: null })
    }
    return rows
  }
  // 그 달 매출 탭 셈을 종이 글자로
  const salesMoney = (rows: readonly SavedRevenueDay[], month: string) => {
    const sales = injSalesOf(rows, monthRange(month))!
    return [
      ['일평균 진료비', formatWon(sales.daily)],
      ['1회 진료비', formatWon(sales.perVisit!)],
      ['병원 총 진료비', formatWon(sales.total)],
    ]
  }
  const weekPapers = () => papers().filter((paper) => paper.getAttribute('data-sheet') === 'week')
  const moneyOf = (paper: Element) =>
    [...paper.querySelectorAll('[data-part="kpi"]')].slice(4).map((kpi) => [kpi.querySelector('[data-part="kpi-label"]')?.textContent, kpi.querySelector('[data-part="kpi-value"]')?.textContent])
  const footOf = (paper: Element) => paper.querySelector('[data-part="foot"]')?.textContent ?? ''
  const settle = async () => {
    for (let i = 0; i < 5; i++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
  }

  it('AC-10056.4: 답이 오면 1장 요약 칸 돈 셋이 매출 탭 셈이고 계산 글 끝에 한 문장 — loadSales는 앞 달 첫 날 ~ 그 달 끝 날로 한 번', async () => {
    const rows = salesRows('2026-09-01', '2026-10-31')
    const loadSales = vi.fn(async () => rows)
    draw({ ask: salesWorker(), loadSales })
    await shown()
    await waitFor(() => expect(weekPapers()).toHaveLength(1))
    await waitFor(() => expect(moneyOf(weekPapers()[0]!)).toEqual(salesMoney(rows, '2026-10')))
    expect(salesMoney(rows, '2026-10')).not.toEqual(PLAIN)
    expect(footOf(weekPapers()[0]!)).toContain(` · ${SALES_FOOT}`)
    expect(loadSales).toHaveBeenCalledTimes(1)
    expect(loadSales).toHaveBeenCalledWith({ from: '2026-09-01', to: '2026-10-31' })
  })

  // 돈 세 칸 대비 글: '전월 대비 ' + 그 달 · 앞 달 매출 탭 셈의 늘어난 몫(종이 rel과 같은 글 — 소수 한 자리)
  const deltaOf = (paper: Element) => [...paper.querySelectorAll('[data-part="kpi"]')].slice(4).map((kpi) => kpi.querySelector('[data-part="kpi-delta"]')?.textContent)
  const grow = (now: number, before: number) => {
    const d = ((now - before) / before) * 100
    return `전월 대비 ${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}%`
  }
  const salesDelta = (rows: readonly SavedRevenueDay[], month: string) => {
    const now = injSalesOf(rows, monthRange(month))!
    const before = injSalesOf(rows, monthRange(addMonths(month, -1)))!
    return [grow(now.daily, before.daily), grow(now.perVisit!, before.perVisit!), grow(now.total, before.total)]
  }

  it('AC-10056.4: 돈 세 칸 대비는 앞 달(9월)도 매출 탭 셈으로 견준다', async () => {
    const rows = salesRows('2026-09-01', '2026-10-31')
    draw({ ask: salesWorker(), loadSales: vi.fn(async () => rows) })
    await shown()
    await waitFor(() => expect(moneyOf(weekPapers()[0]!)).toEqual(salesMoney(rows, '2026-10')))
    expect(deltaOf(weekPapers()[0]!)).toEqual(salesDelta(rows, '2026-10'))
    expect(deltaOf(weekPapers()[0]!)).not.toContain('전월 대비 –')
  })

  it("AC-10056.4: 앞 달(9월) 매출 날이 하루 빠지면 10월 돈 세 칸 값은 매출 탭 셈이고 대비는 모두 '–'(종이 숫자와 섞지 않음)", async () => {
    const rows = salesRows('2026-09-01', '2026-10-31').filter((row) => row.date !== '2026-09-10')
    draw({ ask: salesWorker(), loadSales: vi.fn(async () => rows) })
    await shown()
    await waitFor(() => expect(moneyOf(weekPapers()[0]!)).toEqual(salesMoney(rows, '2026-10')))
    expect(deltaOf(weekPapers()[0]!)).toEqual(['전월 대비 –', '전월 대비 –', '전월 대비 –'])
  })

  it("AC-10056.4: 원장님 체크를 풀어도 '맨 위 요약' 병원 전체면 매출 탭 셈, [체크한 원장님만]이면 지금 그대로(남은 원장님 합 · 계산 글 문장 없음)", async () => {
    const rows = salesRows('2026-09-01', '2026-10-31')
    draw({ ask: salesWorker(), loadSales: vi.fn(async () => rows) })
    await shown()
    await waitFor(() => expect(moneyOf(weekPapers()[0]!)).toEqual(salesMoney(rows, '2026-10')))
    fireEvent.click(within(within(part()).getByRole('group', { name: '원장님' })).getByRole('checkbox', { name: PARK }))
    await waitFor(() => expect(within(part()).queryByRole('group', { name: '맨 위 요약' })).not.toBeNull())
    expect(moneyOf(weekPapers()[0]!)).toEqual(salesMoney(rows, '2026-10'))
    expect(footOf(weekPapers()[0]!)).toContain(SALES_FOOT)
    fireEvent.click(within(within(part()).getByRole('group', { name: '맨 위 요약' })).getByRole('button', { name: '체크한 원장님만' }))
    await waitFor(() => expect(moneyOf(weekPapers()[0]!).at(-1)).toEqual(['총 진료비', '1,000,000원']))
    expect(footOf(weekPapers()[0]!)).not.toContain(SALES_FOOT)
  })

  it.each([
    ['그 달 하루 매출 줄 없음', () => vi.fn(async () => salesRows('2026-09-01', '2026-10-31').filter((row) => row.date !== '2026-10-15'))],
    ['읽기 거부', () => vi.fn(async (): Promise<SavedRevenueDay[]> => Promise.reject(new Error('read')))],
    ['읽기 던짐', () => vi.fn((): Promise<SavedRevenueDay[]> => { throw new Error('read') })],
    ['배열이 아닌 답', () => vi.fn(async () => undefined as unknown as SavedRevenueDay[])],
  ])('AC-10056.4: (%s) 지금 그대로 — 돈 세 칸은 원장님 합, 계산 글 문장 없음, 오류 글 없음', async (_name, make) => {
    const loadSales = make()
    draw({ ask: salesWorker(), loadSales })
    await shown()
    await waitFor(() => expect(weekPapers()).toHaveLength(1))
    await waitFor(() => expect(loadSales).toHaveBeenCalled())
    await settle()
    expect(moneyOf(weekPapers()[0]!)).toEqual(PLAIN)
    expect(footOf(weekPapers()[0]!)).not.toContain(SALES_FOOT)
    expect(within(part()).queryByRole('alert')).toBeNull()
  })

  it('AC-10056.4: salesRevision이 바뀌면 다시 부르고, loadSales가 없으면 부르지 않고 지금 그대로', async () => {
    const rows = salesRows('2026-09-01', '2026-10-31')
    const loadSales = vi.fn(async () => rows)
    const { rerender } = draw({ ask: salesWorker(), loadSales, salesRevision: 0 })
    await shown()
    await waitFor(() => expect(loadSales).toHaveBeenCalledTimes(1))
    rerender({ salesRevision: 1 })
    await waitFor(() => expect(loadSales).toHaveBeenCalledTimes(2))
    expect(loadSales).toHaveBeenLastCalledWith({ from: '2026-09-01', to: '2026-10-31' })
    await waitFor(() => expect(moneyOf(weekPapers()[0]!)).toEqual(salesMoney(rows, '2026-10')))
    cleanup()
    draw({ ask: salesWorker() })
    await shown()
    await waitFor(() => expect(weekPapers()).toHaveLength(1))
    await settle()
    expect(moneyOf(weekPapers()[0]!)).toEqual(PLAIN)
    expect(footOf(weekPapers()[0]!)).not.toContain(SALES_FOOT)
  })

  it('AC-10056.4: 최근 3달 — span은 8월 1일 ~ 11월 14일, 11월(14일까지 불러옴)은 매출이 13일까지라 지금 그대로이고 같은 답의 9월 · 10월 장은 매출 탭 셈', async () => {
    const rows = salesRows('2026-08-01', '2026-11-13')
    const loadSales = vi.fn(async () => rows)
    draw({ ask: salesWorker(), loadSales })
    await shown()
    await waitFor(() => expect(weekPapers()).toHaveLength(1))
    fireEvent.click(nextButton())
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(weekPapers()).toHaveLength(3))
    await waitFor(() => expect(loadSales).toHaveBeenLastCalledWith({ from: '2026-08-01', to: '2026-11-14' }))
    await waitFor(() => expect(moneyOf(weekPapers()[0]!)).toEqual(salesMoney(rows, '2026-09')))
    expect(moneyOf(weekPapers()[1]!)).toEqual(salesMoney(rows, '2026-10'))
    expect(moneyOf(weekPapers()[2]!)).toEqual(PLAIN)
    expect(footOf(weekPapers()[2]!)).not.toContain(SALES_FOOT)
  })
})
