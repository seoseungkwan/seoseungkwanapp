// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StatsCard } from '@/components/stats/sections/parts'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { InjCell, InjWeekMonth, InjWeekPage, InjWeekSpan, InjWeekView } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'
import { InjWeekSection } from './InjWeekSection'

// 주차별 주사치료 현황 카드 (spec inj-week REQ-8402 · REQ-8404 · AC-8405.5, design.md §6, 시안 docs/mockups/inj-week 3판).
// 종이 안 글자·모양은 InjWeekPaper 시험이 본다. 여기서는 카드 · 고르기 줄 · 종이 장수 · 종이 아래 글 · 상자 · 인쇄 · 다시 묻기만 본다.
// 이름·숫자는 모두 시험 안에서 지은 가짜다

const TITLE = '주차별 주사치료 현황'
const DESC = '원장님별로 주마다 신환·재진 주사율과 진료비를 봐요. 비트로 불러온 기간 안의 달만 고를 수 있어요.'
const ONE_CAPTION = '[인쇄]를 누르면 이 종이 두 장(주차별 현황 · 원장님 비교)이 A4 가로로 나와요(원장님이 넷 이상이면 더 늘어요).'
const TWO_CAPTION = '최근 3달을 고르면 한 달에 두 장씩, 네 장이 인쇄돼요.'
const THREE_CAPTION = '최근 3달을 고르면 한 달에 두 장씩, 여섯 장이 인쇄돼요.'
const MEMO = '총평에 직접 덧붙일 말'
const MEMO_HINT = '이 칸은 저장되지 않아요. 인쇄할 때 총평 아래에 들어가요.'
const NO_GROUP_TITLE = '처방 묶음이 없어요'
const NO_GROUP_TEXT = "'주사'로 볼 처방 묶음이 있어야 주사율을 셀 수 있어요. [처방] 탭 '묶음별 추세'의 [묶음 고치기]에서 주사 묶음을 만들고 다시 불러오면 보여요."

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
const groupSelect = () => within(part()).getByRole('combobox', { name: '주사 묶음' }) as HTMLSelectElement
const memo = () => within(part()).queryByRole('textbox', { name: MEMO }) as HTMLTextAreaElement | null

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
    await waitFor(() => expect(papers()).toHaveLength(2))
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

describe('AC-8402.2: 고르기 줄', () => {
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
    expect(ask.mock.calls.at(-1)![0]).toEqual({ months: ['2026-09'], group: groupKey(JUSA.codes, JUSA) })
  })

  it("AC-8402.2: 주사 묶음 고르기는 묶음 이름이고 처음은 이름에 '주사'가 든 첫 묶음, 바꾸면 그 묶음 열쇠로 다시 묻는다", async () => {
    const { props } = draw()
    await shown()
    expect([...groupSelect().options].map((o) => o.textContent)).toEqual(['도수', '관절 주사', '신경차단'])
    expect(groupSelect().selectedOptions[0]!.textContent).toBe('관절 주사')
    fireEvent.change(groupSelect(), { target: { value: [...groupSelect().options][2]!.value } })
    await waitFor(() => expect(vi.mocked(props.ask).mock.calls.at(-1)![0].group).toBe(groupKey(BLOCK.codes, BLOCK)))
    expect(groupSelect().selectedOptions[0]!.textContent).toBe('신경차단')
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
    await waitFor(() => expect(papers()).toHaveLength(2))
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

describe('AC-8402.3 · AC-8405.5: 달마다 종이 두 장과 종이 아래 글', () => {
  it('AC-8402.3·AC-8405.5: 한 달이면 종이 두 장(둘 다 data-print-inj 종이)과 한 달 글이다', async () => {
    draw()
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(2))
    for (const paper of papers()) expect(paper.tagName).toBe('ARTICLE')
    expect(within(part()).getByText(ONE_CAPTION)).toBeTruthy()
  })

  it('AC-8402.3: [최근 3달]은 고른 달과 그 앞 두 달 가운데 available에 있는 달(오래된 차례)을 묻고 달마다 두 장, 여섯 장 글이다', async () => {
    const ask = worker({ fallback: '2026-11' })
    draw({ ask })
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    fireEvent.click(spanButton('최근 3달'))
    expect(spanButton('최근 3달').getAttribute('aria-pressed')).toBe('true')
    expect(spanButton('이 달만').getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(ask.mock.calls.at(-1)![0].months).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(within(part()).getByText(THREE_CAPTION)).toBeTruthy()
  })

  it('AC-8402.3: 앞 달이 available에 없으면 빼고 묻고, 두 달이면 네 장 글이다', async () => {
    draw()
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(4))
    expect(within(part()).getByText(TWO_CAPTION)).toBeTruthy()
    fireEvent.click(spanButton('이 달만'))
    await waitFor(() => expect(papers()).toHaveLength(2))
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

describe('AC-8402.5: 묶음 없음 상자', () => {
  const box = () => within(part()).getByRole('heading', { name: NO_GROUP_TITLE }).parentElement!

  it('AC-8402.5: 불러온 묶음이 없으면 종이 대신 상자 + [묶음 고치기]이고 [인쇄]는 aria-disabled, 직접 쓰는 칸이 없다', async () => {
    const { props } = draw({ groups: [] })
    await shown()
    expect(within(box()).getByText(NO_GROUP_TEXT)).toBeTruthy()
    expect(papers()).toHaveLength(0)
    expect(memo()).toBeNull()
    expect(printButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(within(box()).getByRole('button', { name: '묶음 고치기' }))
    expect(props.onEditGroups).toHaveBeenCalledTimes(1)
  })

  it('AC-8402.5: Worker가 no-group이면 같은 상자이고 [인쇄]를 눌러도 인쇄하지 않는다', async () => {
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

describe('AC-8402.6: 불러온 기간 밖의 달', () => {
  it('AC-8402.6: 다시 불러와 고른 달이 available에서 빠지면 상자이고 [인쇄]는 aria-disabled, ◀▶는 available 안 가장 가까운 달로 간다', async () => {
    const first = worker()
    const { rerender } = draw({ ask: first })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(2))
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
    await waitFor(() => expect(papers()).toHaveLength(2))
    expect(moved.mock.calls.at(-1)![0].months).toEqual(['2026-11'])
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
    await waitFor(() => expect(papers()).toHaveLength(2))
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(4))
    let answer: (view: InjWeekView) => void = () => undefined
    const later = vi.fn<Ask>(() => new Promise<InjWeekView>((resolve) => (answer = resolve)))
    rerender({ ask: later, loads: 2 })
    await waitFor(() => expect(later).toHaveBeenCalledTimes(1))
    expect(later.mock.calls[0]![0]).toEqual({ months: ['2026-09', '2026-10'], group: groupKey(JUSA.codes, JUSA) })
    expect(papers()).toHaveLength(4)
    await act(async () => answer({ kind: 'ready', range: RANGE, available: AVAILABLE, pages: [fakePage('2026-10')] }))
    await waitFor(() => expect(papers()).toHaveLength(2))
  })

  it('AC-8402.7: 실패하면 종이 자리에 받은 번호의 오류 카드다', async () => {
    const { rerender } = draw()
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(2))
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
    await waitFor(() => expect(papers()).toHaveLength(2))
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
    await waitFor(() => expect(papers()).toHaveLength(2))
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
    await waitFor(() => expect(papers()).toHaveLength(2))
    const paperRule = 'html[data-print-mode="inj-week"] [data-print-inj]'
    expect(document.querySelectorAll(paperRule)).toHaveLength(0)
    document.documentElement.dataset.printMode = 'inj-week'
    expect([...document.querySelectorAll(paperRule)]).toEqual(papers())
  })
})
