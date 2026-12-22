// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardPeriod } from '@/types/statsBoard'
import { uisMergeItem, type StatusItem } from '../tabs/statsTabs'
import { ds } from '@/components/ui/classes'
import { PeriodHead } from './PeriodHead'
import { PeriodLine } from './PeriodLine'
import { boardPeriod, periodChoices, type PeriodPick } from './periods'
import { START_VIEW, setUnit, viewPlan, type SpanClock, type ViewNote, type ViewPick, type ViewUnit } from './viewPick'

// 기간 줄(spec stats-board AC-10003.1 · AC-10003.3 — 여러 날은 지금 방식 그대로, spec stats-compare REQ-12603 · REQ-12604 — 두 줄과 안내 줄,
// 시안 docs/mockups/stats-compare .pbox). 첫 줄 보는 쪽 · 칩, 둘째 줄 비교할 쪽.
// 시안 B(ui-mockb AC-17205.1): [이 기간 불러오기](비트 PC만)는 기간 칸에서 머리말 오른쪽 칸(PeriodHead: 기간 글 · 비교 글 · 주 단추)으로 옮겼다

const TODAY = '2026-12-05'
const SAVED_AT = '2026-12-04T23:55:00.000Z' // 한국 시간 12/5 08:55
const at = (pick: PeriodPick, savedAt: string | null = SAVED_AT) => boardPeriod(pick, { today: TODAY, savedAt })

afterEach(cleanup)

const CLOCK: SpanClock = { today: TODAY, open: (day) => new Date(`${day}T00:00:00Z`).getUTCDay() !== 0 }
const viewOf = (unit: ViewUnit): ViewPick => setUnit(START_VIEW, unit, CLOCK)

type Draw = { pick?: PeriodPick; view?: ViewPick; period?: BoardPeriod; canLoad?: boolean; loadedAt?: string | null; notes?: ViewNote[]; status?: StatusItem | null }
function draw(o: Draw = {}) {
  const canLoad = o.canLoad ?? true
  const onView = vi.fn()
  const view = o.view ?? { ...START_VIEW, pick: o.pick ?? { key: 'q30d' } }
  const { container } = render(
    <PeriodLine
      view={view}
      onView={onView}
      clock={CLOCK}
      period={o.period ?? (o.view === undefined ? at(view.pick) : viewPlan(view, CLOCK, null).period)}
      choices={periodChoices({ today: TODAY, savedMonths: ['2026-10', '2026-09'], canCustom: canLoad })}
      loadedAt={o.loadedAt ?? null}
      {...(o.notes === undefined ? {} : { notes: o.notes })}
      {...(o.status === undefined ? {} : { status: o.status })}
    />,
  )
  const line = container.firstElementChild as HTMLElement
  return { onView, onPick: () => onView.mock.calls.map(([next]) => (next as ViewPick).pick), line, rows: [...line.children] as HTMLElement[], select: screen.queryByRole('combobox', { name: '보는 기간' }) as HTMLSelectElement }
}
// 머리말 오른쪽 칸(PeriodHead): 화면은 기간 칸과 같은 기간 · 비트 PC 여부 · 불러오는 중 · 같은 불러오기 함수를 준다
function head(o: { period?: BoardPeriod; canLoad?: boolean; loading?: boolean } = {}) {
  const onLoad = vi.fn()
  const { container } = render(<PeriodHead period={o.period ?? at({ key: 'q30d' })} canLoad={o.canLoad ?? true} loading={o.loading ?? false} onLoad={onLoad} />)
  return { onLoad, container }
}
const names = (group: HTMLElement) => within(group).getAllByRole('button').map((one) => one.textContent)
const on = (group: HTMLElement) => within(group).getAllByRole('button').filter((one) => one.getAttribute('aria-pressed') === 'true').map((one) => one.textContent)

describe('AC-10003.1 기간 줄 차례', () => {
  it('AC-10003.1 · AC-12603.1 · AC-17205.1: 첫 줄은 `보는 기간` · 고르기 · 범위 · 저장본 칩, 둘째 줄은 `비교할 기간` · 비교 글 차례이고 [이 기간 불러오기]는 이 칸에 없다', () => {
    const { line } = draw()
    const text = line.textContent ?? ''
    expect(within(line).queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    const parts = ['보는 기간', '11/5–12/4', '비트 PC 저장본 12/5 08:55', '비교할 기간', '지난 30일(10/6–11/4)과 비교']
    const seen = parts.map((part) => text.indexOf(part))
    expect(seen.every((at) => at >= 0)).toBe(true)
    expect([...seen].sort((a, b) => a - b)).toEqual(seen)
    expect(text).not.toContain('집계 중')
    expect(text).not.toContain('아직 세는 중')
  })

  it('AC-10003.1: 고르기 목록은 기간 목록 그대로이고 지금 기간이 골라져 있다', () => {
    const { select } = draw({ pick: { key: 'last' } })
    expect([...select.options].map((option) => option.textContent)).toEqual([
      '최근 7일',
      '최근 30일',
      '최근 90일',
      '최근 12달',
      '이번 달',
      '지난달',
      '올해 누적',
      '2026년 10월',
      '2026년 9월',
      '직접 고르기',
    ])
    expect(select.value).toBe('last')
    const months = select.querySelector('optgroup')!
    expect(months.label).toBe('저장본에 있는 달')
    expect([...months.querySelectorAll('option')].map((option) => option.value)).toEqual(['m2026-10', 'm2026-09'])
  })

  it('AC-10003.1 · AC-10037.5: 이번 달이면 `이번 달은 아직 세는 중`이 붙는다', () => {
    const { line } = draw({ pick: { key: 'this' } })
    expect(line.textContent).toContain('12/1–12/4')
    expect(line.textContent).toContain('11월(11/1–11/4)과 비교 · 이번 달은 아직 세는 중')
    expect(line.textContent).not.toContain('집계 중')
  })

  it('AC-10003.1: 다른 기간을 고르면 onPick으로 그 기간을 준다', () => {
    const { select, onPick } = draw()
    fireEvent.change(select, { target: { value: 'm2026-09' } })
    expect(onPick().at(-1)).toEqual({ key: 'm2026-09' })
    fireEvent.change(select, { target: { value: 'ytd' } })
    expect(onPick().at(-1)).toEqual({ key: 'ytd' })
  })

  it('AC-10003.1: 직접 고르기는 날짜 두 칸이 열리고, 맞는 날짜면 onPick(custom)이다', () => {
    const { select, onPick } = draw()
    fireEvent.change(select, { target: { value: 'custom' } })
    expect(onPick()).toEqual([])
    const from = screen.getByLabelText('시작 날짜') as HTMLInputElement
    const to = screen.getByLabelText('끝 날짜') as HTMLInputElement
    expect([from.value, to.value]).toEqual(['2026-11-05', '2026-12-04'])
    expect(to.max).toBe('2026-12-04')
    fireEvent.change(from, { target: { value: '2026-10-03' } })
    expect(onPick().at(-1)).toEqual({ key: 'custom', from: '2026-10-03', to: '2026-12-04' })
    fireEvent.change(to, { target: { value: '2026-09-01' } })
    expect(screen.getByRole('alert').textContent).toBe('끝 날짜가 시작 날짜보다 앞이에요.')
    expect(onPick()).toHaveLength(1)
  })

  it('AC-10003.1: 직접 고른 기간이면 날짜 두 칸이 그 범위로 열려 있다', () => {
    draw({ pick: { key: 'custom', from: '2026-10-03', to: '2026-11-12' }, canLoad: true })
    expect((screen.getByLabelText('시작 날짜') as HTMLInputElement).value).toBe('2026-10-03')
    expect((screen.getByLabelText('끝 날짜') as HTMLInputElement).value).toBe('2026-11-12')
  })

  it('AC-10003.1: [이 기간 불러오기](머리말 칸)는 비트 PC에서만 있고 누르면 onLoad다', () => {
    const { onLoad } = head()
    fireEvent.click(screen.getByRole('button', { name: '이 기간 불러오기' }))
    expect(onLoad).toHaveBeenCalledTimes(1)
    cleanup()
    head({ canLoad: false })
    draw({ canLoad: false })
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    expect(screen.queryByRole('option', { name: '직접 고르기' })).toBeNull()
  })

  it('AC-10003.1·AC-10027.7: 불러오는 동안 단추는 `불러오는 중…`으로 막히고(기다림 표시) 다시 눌러도 부르지 않는다', () => {
    const { onLoad } = head({ loading: true })
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    const button = screen.getByRole('button', { name: '불러오는 중…' })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('AC-10027.7 · AC-17205.1: 머리말 칸은 기간 글(굵게) · 비교 글 · 단추 차례이고 단추는 빛줄기(data-sheen) 주 단추다', () => {
    const { container } = head()
    const text = container.textContent ?? ''
    const seen = ['11/5–12/4', '지난 30일(10/6–11/4)과 비교', '이 기간 불러오기'].map((part) => text.indexOf(part))
    expect(seen.every((one) => one >= 0)).toBe(true)
    expect([...seen].sort((a, b) => a - b)).toEqual(seen)
    expect(screen.getByText('11/5–12/4').tagName).toBe('B')
    const button = screen.getByRole('button', { name: '이 기간 불러오기' })
    expect(button.hasAttribute('data-sheen')).toBe(true)
    // 폰(768px 미만)에서만 꽉 찬 폭(mobile-ui AC-18703.1) — PC 모양은 주 단추 그대로
    expect(button.className).toBe(`${ds.button.primary} max-md:self-stretch max-md:w-full`)
  })
})

describe('AC-10003.3 저장본 칩', () => {
  it('AC-10003.3: 저장본으로 그리면 칩은 `● 비트 PC 저장본 {M/D HH:MM}`(한국 시간)이다', () => {
    draw()
    const chip = screen.getByText('비트 PC 저장본 12/5 08:55')
    expect(chip.parentElement!.querySelector('[aria-hidden="true"]')).not.toBeNull() // ● 점
  })

  it('AC-10003.3: 이 기기에서 불러온 자료로 그리면 칩은 `이 창에 불러왔어요 · 오늘 {HH:MM}`이다', () => {
    draw({ period: at({ key: 'q30d' }, null), loadedAt: '15:20' })
    expect(screen.getByText('이 창에 불러왔어요 · 오늘 15:20')).toBeTruthy()
    expect(screen.queryByText(/비트 PC 저장본/)).toBeNull()
  })

  it('AC-10003.3: 저장본도 불러온 자료도 없으면 칩이 없다', () => {
    const { line } = draw({ period: at({ key: 'q30d' }, null), loadedAt: null })
    expect(line.textContent).not.toContain('저장본')
    expect(line.textContent).not.toContain('불러왔어요')
  })
})

// 의사랑 합친 자료(spec uis-merge REQ-11111, design.md §6-3, 시안 index.html pline() · .sitem).
// 의사랑이면 화면이 loadedAt={null}(비트 칩 없음)과 status={uisMergeItem(...)}을 준다. 칩 자리 뒤에 가는 줄 + 점 + 굵은 이름 + 글 + 흐린 뒷글
describe('AC-11111 기간 줄 의사랑 합친 자료', () => {
  const uis = (period: BoardPeriod, status: StatusItem) => draw({ period, canLoad: false, loadedAt: null, status })
  const NOV_PERIOD = at({ key: 'last' }, null)
  const itemOf = () => screen.getByText('의사랑 합친 자료').parentElement as HTMLElement
  const dotOf = (item: HTMLElement) => item.querySelector('i[aria-hidden="true"]') as HTMLElement

  it('AC-11111.1: 의사랑이면 상태 하나 `의사랑 합친 자료`가 범위 글 뒤에 있고 비트 칩(`이 창에 불러왔어요 · …`)은 없다', () => {
    const { line } = uis(NOV_PERIOD, uisMergeItem({ state: 'none', missing: [], mergedAt: null }))
    const text = line.textContent ?? ''
    expect(text).toContain('의사랑 합친 자료')
    expect(text.indexOf('11/1–11/30')).toBeLessThan(text.indexOf('의사랑 합친 자료'))
    expect(text).not.toContain('불러왔어요')
    expect(text).not.toContain('저장본')
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    expect(screen.getAllByText('의사랑 합친 자료')).toHaveLength(1)
    // 칩 자리와 같이 앞에 가는 세로 줄이 있다(시안 .vsep)
    expect(itemOf().previousElementSibling?.getAttribute('aria-hidden')).toBe('true')
  })

  it('AC-11111.1: status를 주지 않거나 null이면 지금 그림 그대로다(상태 칸 없음 · 비트 칩 그대로)', () => {
    const { line } = draw({ period: at({ key: 'q30d' }, null), loadedAt: '15:20' })
    expect(line.textContent).not.toContain('의사랑 합친 자료')
    expect(screen.getByText('이 창에 불러왔어요 · 오늘 15:20')).toBeTruthy()
    cleanup()
    const again = draw({ period: at({ key: 'q30d' }, null), loadedAt: null, status: null })
    expect(again.line.textContent).not.toContain('의사랑 합친 자료')
  })

  it('AC-11111.2: 겹치는 합친 범위가 없으면 빈(회색) 점 + `아직 넣지 않았어요` + 회색 ` · 엑셀을 넣으면 원장님별·나이대·재방문 등이 보여요`', () => {
    uis(NOV_PERIOD, uisMergeItem({ state: 'none', missing: [], mergedAt: null }))
    const item = itemOf()
    expect(item.textContent).toBe('의사랑 합친 자료 아직 넣지 않았어요 · 엑셀을 넣으면 원장님별·나이대·재방문 등이 보여요')
    expect(screen.getByText('의사랑 합친 자료').tagName).toBe('B')
    const rest = screen.getByText(' · 엑셀을 넣으면 원장님별·나이대·재방문 등이 보여요', { normalizer: (one) => one })
    expect(rest.className).toContain('text-st-muted')
    expect(dotOf(item).className).toContain('bg-faint')
    expect(dotOf(item).className).toContain('rounded-full')
  })

  it('AC-11111.3: 다 합쳤으면 초록 점 + `이 창에 합쳤어요` + ` · 오늘 {HH:MM}`', () => {
    uis(NOV_PERIOD, uisMergeItem({ state: 'ok', missing: [], mergedAt: '14:20' }))
    const item = itemOf()
    expect(item.textContent).toBe('의사랑 합친 자료 이 창에 합쳤어요 · 오늘 14:20')
    expect(screen.getByText(' · 오늘 14:20', { normalizer: (one) => one }).className).toContain('text-st-muted')
    expect(dotOf(item).className).toContain('bg-positive')
  })

  it('AC-11111.4: 일부만이면 노란 점 + `일부만 있어요` + ` · {모자란 이름들} 엑셀이 없어요`(시안 예)', () => {
    uis(NOV_PERIOD, uisMergeItem({ state: 'part', missing: ['paid', 'rxqty'], mergedAt: '14:20' }))
    const item = itemOf()
    expect(item.textContent).toBe('의사랑 합친 자료 일부만 있어요 · 환자별 수납·처방량 엑셀이 없어요')
    expect(dotOf(item).className).toContain('bg-warning')
  })
})

describe('REQ-12603 두 줄', () => {
  const unitGroup = () => screen.getByRole('group', { name: '얼마씩 볼까요' })

  it('AC-12603.1 · AC-12601.1 · AC-17704.1: 처음은 여러 날 · 최근 30일 · 바로 앞이고 단위 단추가 다섯이다(한 해 더함)', () => {
    const { rows } = draw()
    expect(rows).toHaveLength(2)
    expect(names(unitGroup())).toEqual(['여러 날', '하루', '한 주', '한 달', '한 해'])
    expect(on(unitGroup())).toEqual(['여러 날'])
    const rel = screen.getByRole('group', { name: '비교할 기간' })
    expect(names(rel)).toEqual(['바로 앞', '작년 같은 때'])
    expect(on(rel)).toEqual(['바로 앞'])
  })

  it.each([
    ['day', '날', ['전날', '지난주 같은 요일', '작년 같은 요일'], '지난주 같은 요일', '12/4 (금)', '11/27 (금)'],
    ['week', '주', ['지난주', '작년 같은 주'], '지난주', '11/30–12/4 주', '11/23–11/27 주'],
    ['month', '달', ['지난달', '작년 같은 달'], '지난달', '12월 (1–4일)', '11월 (1–4일)'],
  ] as const)('AC-12603.1: %s이면 이름표 · 날짜 단추 · 자주 쓰는 비교가 시안 글자다', (unit, word, rels, first, a, b) => {
    const { rows, select } = draw({ view: viewOf(unit) })
    expect(select).toBeNull()
    expect(rows[0]!.textContent).toContain(`보는 ${word}`)
    expect(rows[1]!.textContent).toContain(`비교할 ${word}`)
    expect(within(rows[0]!).getByRole('button', { name: `보는 ${word} 고르기, 지금 ${a}` })).toBeTruthy()
    expect(within(rows[1]!).getByRole('button', { name: `비교할 ${word} 고르기, 지금 ${b}` })).toBeTruthy()
    const quick = within(rows[1]!).getByRole('group', { name: '자주 쓰는 비교' })
    expect(names(quick)).toEqual(rels)
    expect(on(quick)).toEqual([first])
  })

  it('AC-12603.1: 단위 단추 · 자주 쓰는 비교를 누르면 바뀐 고르기를 준다', () => {
    const { onView } = draw()
    fireEvent.click(screen.getByRole('button', { name: '한 달' }))
    expect(onView).toHaveBeenLastCalledWith(viewOf('month'))
    cleanup()
    const day = draw({ view: viewOf('day') })
    fireEvent.click(screen.getByRole('button', { name: '전날' }))
    expect(day.onView.mock.lastCall![0]).toMatchObject({ unit: 'day', day: { a: '2026-12-04', rel: 'prev' } })
  })

  it('AC-12603.2: 최근 12달 · 올해 누적이면 [바로 앞 | 작년 같은 때]가 없고, 작년 같은 때를 누르면 비교 글이 작년이다', () => {
    draw({ pick: { key: 'ytd' } })
    expect(screen.queryByRole('group', { name: '비교할 기간' })).toBeNull()
    cleanup()
    draw({ pick: { key: 'q12m' } })
    expect(screen.queryByRole('group', { name: '비교할 기간' })).toBeNull()
    cleanup()
    const { onView } = draw()
    fireEvent.click(screen.getByRole('button', { name: '작년 같은 때' }))
    expect(onView.mock.lastCall![0]).toMatchObject({ unit: 'many', cmp: 'year' })
    cleanup()
    const { rows } = draw({ view: { ...START_VIEW, cmp: 'year' } })
    expect(rows[1]!.textContent).toContain('작년 같은 때(2025년 11/5–12/4)와 비교')
  })

  it('AC-12603.2: 작년과 겹치는 직접 고르기면 작년 같은 때가 막혀 있다', () => {
    draw({ pick: { key: 'custom', from: '2025-01-01', to: '2026-11-30' } })
    expect((screen.getByRole('button', { name: '작년 같은 때' }) as HTMLButtonElement).disabled).toBe(true)
    expect(on(screen.getByRole('group', { name: '비교할 기간' }))).toEqual(['바로 앞'])
  })

  it('AC-12603.4 · AC-17205.1: [이 기간 불러오기]는 머리말 주 단추라 이 창에 없는 쪽이 있을 때도 늘 파란 단추다', () => {
    head()
    expect(screen.getByRole('button', { name: '이 기간 불러오기' }).className).toContain('bg-action ')
    expect(screen.getByRole('button', { name: '이 기간 불러오기' }).className).not.toContain('bg-accent ')
  })
})

describe('REQ-12604 안내 줄', () => {
  it('AC-12604.1: 안내가 있으면 줄마다 글을 그대로 적고 [이 기간 불러오기]는 굵다. 없으면 자리도 없다', () => {
    const notes: ViewNote[] = [
      { tone: 'warn', text: '비교할 주는 아직 이 창에 없어요. [이 기간 불러오기]를 누르면 나머지 비교까지 다 보여요 (금방 끝나요).' },
      { tone: 'info', text: '이번 주는 아직 안 끝나서 두 주 모두 월~금만 세요.' },
    ]
    const { rows } = draw({ view: viewOf('week'), notes })
    const list = screen.getByRole('status')
    expect(rows[2]).toBe(list)
    expect(within(list).getAllByRole('listitem', { hidden: true }).map((one) => one.textContent)).toEqual(notes.map((note) => note.text))
    expect(list.querySelector('b')!.textContent).toBe('[이 기간 불러오기]')
    cleanup()
    draw({ view: viewOf('week') })
    expect(screen.queryByRole('status')).toBeNull()
  })
})

// ── stats-restore REQ-17704 한 해 + 그래프 칸(시안 docs/mockups/stats-restore ④) ──
// 오늘 2026-12-21, 끝난 날 12-20(시안 날짜). 일요일은 쉰다. 날짜는 모두 지어낸 값이다
describe('REQ-17704 한 해 + 그래프 칸(stats-restore)', () => {
  const DEC: SpanClock = { today: '2026-12-21', open: (day) => new Date(`${day}T00:00:00Z`).getUTCDay() !== 0 }
  const YEAR_NOTE = '한 해 합계 카드는 비트 PC에서 [이 기간 불러오기]를 누르면 보여요.'
  const GRAIN_NOTE = '한 해는 월별로 나눠요 · 한 달을 볼 때는 일별·주별을 골라요'
  function drawAt(unit: ViewUnit, o: { loadedAt?: string | null; status?: StatusItem | null; view?: ViewPick } = {}) {
    const onView = vi.fn()
    const view = o.view ?? setUnit(START_VIEW, unit, DEC)
    const { container } = render(
      <PeriodLine
        view={view}
        onView={onView}
        clock={DEC}
        period={viewPlan(view, DEC, null).period}
        choices={periodChoices({ today: DEC.today, savedMonths: [], canCustom: true })}
        loadedAt={o.loadedAt ?? null}
        {...(o.status === undefined ? {} : { status: o.status })}
      />,
    )
    const line = container.firstElementChild as HTMLElement
    return { onView, line, rows: [...line.children] as HTMLElement[] }
  }
  const grainGroup = () => screen.queryByRole('group', { name: '그래프 칸' })
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement

  it('AC-17704.1: [한 해] — `보는 해` · ◀ 2026년 ▶ · `1/1–12/20`, `비교할 해` · 2025년 · [작년] 하나뿐(바꿀 수 없음)', () => {
    const { rows } = drawAt('year')
    expect(on(screen.getByRole('group', { name: '얼마씩 볼까요' }))).toEqual(['한 해'])
    expect(rows[0]!.textContent).toContain('보는 해')
    expect(within(rows[0]!).getByRole('button', { name: '보는 해 고르기, 지금 2026년' }).textContent).toBe('2026년')
    expect(rows[0]!.textContent).toContain('1/1–12/20')
    expect(within(rows[0]!).getByRole('button', { name: '보는 해 하나 뒤로' })).toHaveProperty('disabled', true)
    expect(within(rows[0]!).getByRole('button', { name: '보는 해 하나 앞으로' })).toHaveProperty('disabled', false)
    expect(rows[1]!.textContent).toContain('비교할 해')
    const b = within(rows[1]!).getByRole('button', { name: '비교할 해 고르기, 지금 2025년' }) as HTMLButtonElement
    expect(b.textContent).toBe('2025년')
    expect(b.disabled).toBe(true)
    expect(within(rows[1]!).getByRole('button', { name: '비교할 해 하나 앞으로' })).toHaveProperty('disabled', true)
    expect(within(rows[1]!).getByRole('button', { name: '비교할 해 하나 뒤로' })).toHaveProperty('disabled', true)
    const quick = within(rows[1]!).getByRole('group', { name: '자주 쓰는 비교' })
    expect(names(quick)).toEqual(['작년'])
    expect(on(quick)).toEqual(['작년'])
  })

  it('AC-17704.1: 단위 줄의 [한 해]를 누르면 한 해 고르기를 준다', () => {
    const { onView } = drawAt('many')
    fireEvent.click(button('한 해'))
    expect(onView.mock.lastCall![0]).toMatchObject({ unit: 'year', year: { a: '2026', rel: 'year', b: null } })
  })

  it('AC-17704.5: 한 달 — `그래프 칸` [일별](처음) · [주별] 고를 수 있고 [월별]은 막힘, 시안 글이 있고 [주별]을 누르면 그 칸을 준다', () => {
    const { rows, onView } = drawAt('month')
    const group = grainGroup()!
    expect(rows[2]!.contains(group)).toBe(true)
    expect(rows[2]!.textContent).toContain('그래프 칸')
    expect(rows[2]!.textContent).toContain(GRAIN_NOTE)
    expect(names(group)).toEqual(['일별', '주별', '월별'])
    expect(on(group)).toEqual(['일별'])
    expect(within(group).getAllByRole('button').map((one) => (one as HTMLButtonElement).disabled)).toEqual([false, false, true])
    fireEvent.click(within(group).getByRole('button', { name: '주별' }))
    expect(onView.mock.lastCall![0]).toMatchObject({ unit: 'month', grain: 'week' })
  })

  it('AC-17704.5: 한 해 — [월별]만 눌려 있고 [일별] · [주별]은 막힘. 여러 날 · 하루 · 한 주에는 그래프 칸 줄이 없다', () => {
    drawAt('year')
    const group = grainGroup()!
    expect(on(group)).toEqual(['월별'])
    expect(within(group).getAllByRole('button').map((one) => (one as HTMLButtonElement).disabled)).toEqual([true, true, false])
    for (const unit of ['many', 'day', 'week'] as const) {
      cleanup()
      const { rows } = drawAt(unit)
      expect(grainGroup()).toBeNull()
      expect(rows).toHaveLength(2)
    }
  })

  it('AC-17704.4: 한 해 보기를 이 창에서 불러오기 전이면 기간 칸 아래 `한 해 합계 카드는 …`([이 기간 불러오기] 굵게)이고, 불러온 뒤 · 한 달 보기에는 없다', () => {
    drawAt('year')
    const list = screen.getByRole('status')
    expect(within(list).getAllByRole('listitem', { hidden: true }).map((one) => one.textContent)).toContain(YEAR_NOTE)
    expect(list.querySelector('b')!.textContent).toBe('[이 기간 불러오기]')
    cleanup()
    drawAt('year', { loadedAt: '10:20' })
    expect(document.body.textContent).not.toContain('한 해 합계 카드는')
    cleanup()
    drawAt('month')
    expect(document.body.textContent).not.toContain('한 해 합계 카드는')
  })
})
