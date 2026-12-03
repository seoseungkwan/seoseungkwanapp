// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StatsCard } from '@/components/stats/sections/parts'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { InjCell, InjWeekMonth, InjWeekPage, InjWeekPick, InjWeekSaved, InjWeekSavedView, InjWeekSpan, InjWeekView } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'
import { InjWeekSection } from './InjWeekSection'

// 주차별 주사치료 현황 카드 (spec inj-week REQ-8402 · REQ-8404 · AC-8405.5, design.md §6, 시안 docs/mockups/inj-week 3판).
// 저장본 카드(spec inj-save REQ-8205)와 관리자 보는 의원 '주사 묶음' 고르기(spec inj-group REQ-8304, 시안 docs/mockups/inj-group 시안 1).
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

// ── 저장본 카드(spec inj-save REQ-8205, design.md §4, 시안 docs/mockups/inj-save 시안 1) ──
// 저장본 묻기는 savedAsk(공유 약속)다. 여기서는 카드 글 · 고르기 줄 · 종이 머리 · 상자 · 오류 카드만 본다
describe('REQ-8205: 저장본 카드', () => {
  const ADMIN_DESC = '원장님별로 주마다 신환·재진 주사율과 진료비를 봐요. 그 병원 비트 PC가 저장한 달만 고를 수 있어요.'
  const CLINIC_DESC = '원장님별로 주마다 신환·재진 주사율과 진료비를 봐요. 비트 PC가 저장한 달만 고를 수 있어요.'
  const EMPTY_TITLE = '아직 저장된 주사치료 현황이 없어요'
  const ADMIN_EMPTY = '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.'
  const CLINIC_EMPTY = '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.'

  // 저장본 한 달: to = 그 달 안 불러온 끝 날, savedAt = updated_at(ISO), grp = 저장할 때 쓴 묶음 열쇠(기본은 지금 묶음 누구와도 다른 옛 열쇠)
  const OLD_KEY = 't0123456789abcdef'
  const savedRow = (month: string, savedAt: string, { to, group = '주사', grp = OLD_KEY }: { to?: string; group?: string; grp?: string } = {}): InjWeekSaved => ({
    month,
    grp,
    group,
    savedAt,
    page: { month: fakeMonth(month, to), previous: null, ...MORE },
  })
  // 9월·10월은 말일까지, 11월은 14일까지 저장(기본 달 = 말일까지 저장한 가장 새 달 = 10월)
  const SEP = savedRow('2026-09', '2026-10-01T00:10:00+00:00')
  const OCT = savedRow('2026-10', '2026-11-14T22:52:07.123+00:00')
  const NOV = savedRow('2026-11', '2026-11-14T15:30:00Z', { to: '2026-11-14', group: '관절 주사', grp: groupKey(JUSA.codes, JUSA) })
  const ROWS = [SEP, OCT, NOV]
  const view = (rows: InjWeekSaved[], who: InjWeekSavedView['who'] = 'admin'): InjWeekSavedView => ({ who, state: { kind: 'ready', rows } })
  // Worker 묻기는 다른 달을 답한다 — 저장본 카드가 이것을 쓰면 시험이 깨진다
  const elsewhere = () => worker({ range: { from: '2026-01-01', to: '2026-03-31' }, available: ['2026-01', '2026-02', '2026-03'], fallback: '2026-03' })
  const drawSaved = (saved: InjWeekSavedView, over: Partial<Props> = {}) => draw({ ask: elsewhere(), loads: 0, loadedOn: '', saved, ...over })
  const paperRight = (paper: Element) => paper.querySelector('[data-part="band-right"]')!.textContent ?? ''

  it('AC-8205.2: 보는 중(관리자)이면 제목 · 관리자 설명이고 Worker 묻기는 쓰지 않는다', async () => {
    const { props } = drawSaved(view(ROWS, 'admin'))
    await shown()
    expect(within(part()).getByText(ADMIN_DESC)).toBeTruthy()
    expect(within(part()).queryByText(DESC)).toBeNull()
    await waitFor(() => expect(papers()).toHaveLength(2))
    expect(props.ask).not.toHaveBeenCalled()
  })

  it('AC-8205.2: 그 병원이면 그 병원 설명이다', async () => {
    drawSaved(view(ROWS, 'clinic'))
    await shown()
    expect(within(part()).getByText(CLINIC_DESC)).toBeTruthy()
    expect(within(part()).queryByText(ADMIN_DESC)).toBeNull()
  })

  it('AC-8205.3: 처음 달은 말일까지 저장한 가장 새 달이고 ◀▶는 저장된 달 사이만 간다', async () => {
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
    await waitFor(() => expect(papers()).toHaveLength(2))
  })

  it("AC-8205.3: 말일까지 저장한 달이 없으면 처음 달은 가장 새 달이다", async () => {
    drawSaved(view([savedRow('2026-11', '2026-11-14T15:30:00Z', { to: '2026-11-14' })]))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    expect(prevButton().getAttribute('aria-disabled')).toBe('true')
    expect(nextButton().getAttribute('aria-disabled')).toBe('true')
  })

  it("AC-8205.3: 주사 묶음 고르기는 누를 수 없고 고른 달 저장본의 묶음 이름 하나이며 title은 '저장할 때 쓴 묶음이에요'다", async () => {
    drawSaved(view(ROWS))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    expect(groupSelect().disabled).toBe(true)
    expect(groupSelect().getAttribute('title')).toBe('저장할 때 쓴 묶음이에요')
    expect([...groupSelect().options].map((o) => o.textContent)).toEqual(['주사'])
    fireEvent.click(nextButton())
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
    expect([...groupSelect().options].map((o) => o.textContent)).toEqual(['관절 주사'])
  })

  it('AC-8205.3: 처방 묶음이 없어도 저장본을 그리고 [묶음 고치기]·묶음 없음 상자·기간 밖 상자·고를 수 있는 달 글이 없다', async () => {
    drawSaved(view(ROWS), { groups: [] })
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(2))
    expect(within(part()).queryByRole('heading', { name: NO_GROUP_TITLE })).toBeNull()
    expect(within(part()).queryByRole('button', { name: '묶음 고치기' })).toBeNull()
    expect(within(part()).queryByText('묶음 없음')).toBeNull()
    expect(within(part()).queryByText(/불러온 기간 밖이에요/)).toBeNull()
    expect(within(part()).queryByText(/고를 수 있는 달/)).toBeNull()
  })

  it('AC-8205.3: [최근 3달]은 고른 달과 그 앞 두 달 가운데 저장된 달이고 [인쇄]는 inj-week 그대로다', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined)
    drawSaved(view(ROWS))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    expect(spanButton('이 달만').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(4))
    expect(within(part()).getByText(TWO_CAPTION)).toBeTruthy()
    fireEvent.click(nextButton())
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(within(part()).getByText(THREE_CAPTION)).toBeTruthy()
    expect(printButton().getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(printButton())
    expect(print).toHaveBeenCalledTimes(1)
    expect(document.documentElement.dataset.printMode).toBe('inj-week')
  })

  it('AC-8205.4: 관리자 안내 한 줄은 고른 달 저장 시각(한국 시각)과 저장된 달 범위이고, 달을 바꾸면 그 달 시각이다', async () => {
    drawSaved(view(ROWS, 'admin'))
    await shown()
    await waitFor(() => expect(within(part()).getByText('그 병원 비트 PC에서 11월 15일 07:52에 저장한 숫자예요 · 저장된 달: 2026년 9월 ~ 11월')).toBeTruthy())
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

  it("AC-8205.5: 종이 두 장 모두 머리 오른쪽 둘째 줄이 '{YYYY-MM-DD HH:mm} 저장'이고 묶음 꼬리표는 저장본 묶음 이름이다", async () => {
    drawSaved(view(ROWS))
    await shown()
    await waitFor(() => expect(papers()).toHaveLength(2))
    for (const paper of papers()) {
      expect(paperRight(paper)).toContain('2026-11-15 07:52 저장')
      expect(paperRight(paper)).not.toContain('불러옴')
      expect(within(paper as HTMLElement).getByText('주사 묶음: 주사')).toBeTruthy()
    }
  })

  it('AC-8205.5: 최근 3달이면 장마다 그 달 저장본의 시각·묶음 이름이고, 직접 덧붙일 말 칸·종이 아래 글은 그대로다', async () => {
    drawSaved(view(ROWS))
    await shown()
    await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
    fireEvent.click(nextButton())
    fireEvent.click(spanButton('최근 3달'))
    await waitFor(() => expect(papers()).toHaveLength(6))
    expect(papers().map(paperRight).map((text) => text.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} 저장/)?.[0])).toEqual([
      '2026-10-01 09:10 저장',
      '2026-10-01 09:10 저장',
      '2026-11-15 07:52 저장',
      '2026-11-15 07:52 저장',
      '2026-11-15 00:30 저장',
      '2026-11-15 00:30 저장',
    ])
    expect(within(papers()[4] as HTMLElement).getByText('주사 묶음: 관절 주사')).toBeTruthy()
    expect(within(papers()[0] as HTMLElement).getByText('주사 묶음: 주사')).toBeTruthy()
    expect(memo()).not.toBeNull()
    expect(within(part()).getByText(MEMO_HINT)).toBeTruthy()
    fireEvent.change(memo()!, { target: { value: '재진 상담 문구 다시 정하기' } })
    expect(within(papers()[0] as HTMLElement).getByText('직접 쓴 말: 재진 상담 문구 다시 정하기')).toBeTruthy()
  })

  it.each<[InjWeekSavedView['who'], string]>([
    ['admin', ADMIN_EMPTY],
    ['clinic', CLINIC_EMPTY],
  ])('AC-8205.6: 저장본이 없으면(%s) 고르기 줄 없이 상자이고 직접 덧붙일 말 칸·[인쇄]·종이가 없다', async (who, text) => {
    drawSaved(view([], who))
    await shown()
    const box = within(part()).getByRole('heading', { level: 4, name: EMPTY_TITLE }).parentElement!
    expect(within(box).getByText(text)).toBeTruthy()
    expect(within(part()).queryByRole('group', { name: '달' })).toBeNull()
    expect(within(part()).queryByRole('combobox')).toBeNull()
    expect(within(part()).queryByRole('group', { name: '인쇄할 달' })).toBeNull()
    expect(within(part()).queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(memo()).toBeNull()
    expect(papers()).toHaveLength(0)
  })

  it('AC-8205.7: 저장본 읽기에 실패하면 고르기 줄 없이 제목·설명 아래 E-STATS-READ-FAILED 오류 카드다', async () => {
    const { props } = drawSaved({ who: 'admin', state: { kind: 'failed', code: 'E-STATS-READ-FAILED' } })
    await shown()
    expect(within(part()).getByText(ADMIN_DESC)).toBeTruthy()
    expect(within(part()).getByRole('alert').textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    expect(within(part()).queryByRole('group', { name: '달' })).toBeNull()
    expect(within(part()).queryByRole('combobox')).toBeNull()
    expect(within(part()).queryByRole('button', { name: '인쇄' })).toBeNull()
    expect(papers()).toHaveLength(0)
    expect(props.ask).not.toHaveBeenCalled()
  })
  describe('REQ-8304: 관리자 보는 의원 카드의 주사 묶음 고르기', () => {
    const PICK_TITLE = '고르면 다음 저장부터 그 묶음으로 세어요'
    const FAILED_LINE = '저장할 주사 묶음을 바꾸지 못했어요. 인터넷 연결을 확인하고 다시 골라 주세요. 오류 번호 E-INJ-GROUP-SAVE-FAILED'
    const ADMIN_NOTE_OCT = '그 병원 비트 PC에서 11월 15일 07:52에 저장한 숫자예요 · 저장된 달: 2026년 9월 ~ 11월'
    const pendingLine = (name: string) => `다음 저장부터 '${name}' 묶음으로 세어요 · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요`
    // 목록에서 빠지는 묶음: 아직 저장 안 함(id 없음) · 처방이 빔
    const UNSAVED: StatsRxGroup = { id: null, name: '새 주사', codes: ['X100'], sortOrder: 3 }
    const EMPTY = group('빈 주사', [], 4)
    const pickOf = (over: Partial<InjWeekPick> = {}): InjWeekPick => ({ groups: [...GROUPS, UNSAVED, EMPTY], chosen: null, choose: vi.fn(async () => true), ...over })
    const viewPick = (rows: InjWeekSaved[], pick: InjWeekPick, who: InjWeekSavedView['who'] = 'admin'): InjWeekSavedView => ({ who, state: { kind: 'ready', rows }, pick })
    const optionNames = () => [...groupSelect().options].map((o) => o.textContent)
    const valueName = () => groupSelect().selectedOptions[0]?.textContent
    const pending = () => within(part()).queryByText(/^다음 저장부터 '/)
    const failedLine = () => within(part()).queryByRole('status')
    const atOctober = async () => {
      await shown()
      await waitFor(() => expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy())
      await waitFor(() => expect(papers()).toHaveLength(2))
    }
    // 결과를 시험이 정하는 choose
    function deferredChoose() {
      let settle: (ok: boolean) => void = () => undefined
      const choose = vi.fn<InjWeekPick['choose']>(() => new Promise<boolean>((resolve) => (settle = resolve)))
      return { choose, settle: (ok: boolean) => settle(ok) }
    }

    it("AC-8304.1: 칸은 누를 수 있고 title은 '고르면 다음 저장부터 그 묶음으로 세어요', 목록은 id 있고 처방 든 묶음(묶음 차례)이며 고른 묶음이 없으면 값은 기본 규칙 묶음이다", async () => {
      drawSaved(viewPick(ROWS, pickOf()))
      await atOctober()
      expect(groupSelect().disabled).toBe(false)
      expect(groupSelect().getAttribute('title')).toBe(PICK_TITLE)
      expect(optionNames()).toEqual(['도수', '관절 주사', '신경차단'])
      expect(valueName()).toBe('관절 주사')
    })

    it('AC-8304.1: 고른 묶음 id가 목록에 있으면 그 묶음이 값이고, 목록에 없으면(지워짐·저장 안 함·처방 빔) 기본 규칙 묶음이다', async () => {
      const { rerender } = drawSaved(viewPick(ROWS, pickOf({ chosen: BLOCK.id })))
      await atOctober()
      expect(valueName()).toBe('신경차단')
      for (const chosen of ['g-지운 묶음', EMPTY.id]) {
        rerender({ saved: viewPick(ROWS, pickOf({ chosen })) })
        await waitFor(() => expect(valueName()).toBe('관절 주사'))
      }
    })

    it('AC-8304.1: 목록이 비면 누를 수 없는 묶음 없음 하나이고 다음 저장 줄이 없으며 종이는 그대로다', async () => {
      drawSaved(viewPick(ROWS, pickOf({ groups: [UNSAVED, EMPTY], chosen: EMPTY.id })))
      await atOctober()
      expect(groupSelect().disabled).toBe(true)
      expect(optionNames()).toEqual(['묶음 없음'])
      expect(pending()).toBeNull()
      expect(within(papers()[0] as HTMLElement).getByText('주사 묶음: 주사')).toBeTruthy()
    })

    it('AC-8304.1: 그 병원 화면(pick이 와도)은 잠긴 저장 묶음 칸이고, 읽기 실패 카드에는 칸이 없다', async () => {
      drawSaved(viewPick(ROWS, pickOf(), 'clinic'))
      await atOctober()
      expect(groupSelect().disabled).toBe(true)
      expect(groupSelect().getAttribute('title')).toBe('저장할 때 쓴 묶음이에요')
      expect(optionNames()).toEqual(['주사'])
      expect(pending()).toBeNull()
      cleanup()
      drawSaved({ who: 'admin', state: { kind: 'failed', code: 'E-STATS-READ-FAILED' }, pick: pickOf() })
      await shown()
      expect(within(part()).getByRole('alert').textContent).toContain('오류 번호 E-STATS-READ-FAILED')
      expect(within(part()).queryByRole('combobox')).toBeNull()
    })

    it('AC-8304.2: 다른 묶음을 고르면 칸을 잠시 잠그고 choose(id)를 부르며, 참이면 그 묶음이 값이고 종이·달·인쇄는 그대로다', async () => {
      const { choose, settle } = deferredChoose()
      const pick = pickOf({ choose })
      const { rerender } = drawSaved(viewPick(ROWS, pick))
      await atOctober()
      fireEvent.change(groupSelect(), { target: { value: BLOCK.id } })
      expect(choose).toHaveBeenCalledTimes(1)
      expect(choose).toHaveBeenCalledWith(BLOCK.id)
      await waitFor(() => expect(groupSelect().disabled).toBe(true))
      expect(valueName()).toBe('신경차단')
      // 성공이면 통계 화면이 새 chosen을 내린 뒤 참을 준다
      rerender({ saved: viewPick(ROWS, { ...pick, chosen: BLOCK.id }) })
      await act(async () => settle(true))
      await waitFor(() => expect(groupSelect().disabled).toBe(false))
      expect(valueName()).toBe('신경차단')
      expect(failedLine()).toBeNull()
      expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy()
      expect(papers()).toHaveLength(2)
      expect(within(papers()[0] as HTMLElement).getByText('주사 묶음: 주사')).toBeTruthy()
      expect(printButton().getAttribute('aria-disabled')).not.toBe('true')
    })

    it('AC-8304.2: 거짓이면 앞 값으로 돌아가고 고르기 줄 끝(안내 한 줄 다음, 줄 폭 전체)에 실패 줄(role=status, negative 글)이 다음 고르기까지 보인다', async () => {
      const choose = vi.fn<InjWeekPick['choose']>().mockResolvedValueOnce(false).mockResolvedValue(true)
      drawSaved(viewPick(ROWS, pickOf({ choose })))
      await atOctober()
      fireEvent.change(groupSelect(), { target: { value: DOSU.id } })
      const line = await waitFor(() => {
        const found = failedLine()
        expect(found).not.toBeNull()
        return found!
      })
      expect(line.textContent).toBe(FAILED_LINE)
      for (const c of ['basis-full', 'text-caption', 'text-negative']) expect(line.classList.contains(c), c).toBe(true)
      expect(line.parentElement!.lastElementChild).toBe(line)
      const note = within(part()).getByText(ADMIN_NOTE_OCT)
      expect(note.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(valueName()).toBe('관절 주사')
      expect(groupSelect().disabled).toBe(false)
      expect(within(monthGroup()).getByText('2026년 10월')).toBeTruthy()
      expect(papers()).toHaveLength(2)
      expect(printButton().getAttribute('aria-disabled')).not.toBe('true')
      // 다음 고르기에서 지운다
      fireEvent.change(groupSelect(), { target: { value: BLOCK.id } })
      expect(failedLine()).toBeNull()
      expect(choose).toHaveBeenLastCalledWith(BLOCK.id)
      await waitFor(() => expect(groupSelect().disabled).toBe(false))
      expect(failedLine()).toBeNull()
    })

    it("AC-8304.3: 값 묶음 열쇠가 고른 달 저장본 grp와 다르면 안내 한 줄 다음에 다음 저장 줄(줄 폭 전체·caption·accent-strong)이고, 같으면 없으며 종이는 저장본 그대로다", async () => {
      const { rerender } = drawSaved(viewPick(ROWS, pickOf()))
      await atOctober()
      // 10월 저장본은 옛 열쇠 · 값 묶음은 관절 주사
      const line = within(part()).getByText(pendingLine('관절 주사'))
      expect(line.previousElementSibling?.textContent).toBe(ADMIN_NOTE_OCT)
      for (const c of ['basis-full', 'text-caption', 'text-accent-strong']) expect(line.classList.contains(c), c).toBe(true)
      expect(within(papers()[0] as HTMLElement).getByText('주사 묶음: 주사')).toBeTruthy()
      // 11월 저장본은 관절 주사 열쇠 — 같으면 없다
      fireEvent.click(nextButton())
      await waitFor(() => expect(within(monthGroup()).getByText('2026년 11월')).toBeTruthy())
      expect(pending()).toBeNull()
      // 다른 묶음을 고르면 그 이름으로 보인다
      rerender({ saved: viewPick(ROWS, pickOf({ chosen: BLOCK.id })) })
      await waitFor(() => expect(within(part()).getByText(pendingLine('신경차단'))).toBeTruthy())
      expect(within(papers()[0] as HTMLElement).getByText('주사 묶음: 관절 주사')).toBeTruthy()
    })

    it('AC-8304.4: 저장본이 없으면 고르기 줄은 주사 묶음 칸 하나이고 고른 묶음이 있으면 다음 저장 줄, 그 아래 저장 없음 상자는 그대로다', async () => {
      drawSaved(viewPick([], pickOf({ chosen: BLOCK.id })))
      await shown()
      expect(groupSelect().disabled).toBe(false)
      expect(groupSelect().getAttribute('title')).toBe(PICK_TITLE)
      expect(optionNames()).toEqual(['도수', '관절 주사', '신경차단'])
      expect(valueName()).toBe('신경차단')
      expect(within(part()).getAllByRole('combobox')).toHaveLength(1)
      expect(within(part()).queryByRole('group', { name: '달' })).toBeNull()
      expect(within(part()).queryByRole('group', { name: '인쇄할 달' })).toBeNull()
      expect(within(part()).queryByRole('button', { name: '인쇄' })).toBeNull()
      expect(memo()).toBeNull()
      expect(papers()).toHaveLength(0)
      const line = within(part()).getByText(pendingLine('신경차단'))
      const box = within(part()).getByRole('heading', { level: 4, name: EMPTY_TITLE }).parentElement!
      expect(within(box).getByText(ADMIN_EMPTY)).toBeTruthy()
      expect(groupSelect().compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(line.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('AC-8304.4: 저장본이 없고 고른 묶음이 없으면 다음 저장 줄이 없고, 고르기 실패는 같은 실패 줄이다 · 그 병원 화면은 고르기 줄이 없다', async () => {
      const choose = vi.fn<InjWeekPick['choose']>(async () => false)
      drawSaved(viewPick([], pickOf({ choose })))
      await shown()
      expect(valueName()).toBe('관절 주사')
      expect(pending()).toBeNull()
      fireEvent.change(groupSelect(), { target: { value: BLOCK.id } })
      await waitFor(() => expect(failedLine()?.textContent).toBe(FAILED_LINE))
      expect(choose).toHaveBeenCalledWith(BLOCK.id)
      expect(valueName()).toBe('관절 주사')
      cleanup()
      drawSaved(viewPick([], pickOf({ chosen: BLOCK.id }), 'clinic'))
      await shown()
      expect(within(part()).queryByRole('combobox')).toBeNull()
      expect(pending()).toBeNull()
      expect(within(part()).getByText(CLINIC_EMPTY)).toBeTruthy()
    })
  })
})
