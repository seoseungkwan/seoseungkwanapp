// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GcalFrame } from '@/components/gcalSettings/frame/GcalFrame'
import { ScheduleToolbar } from '@/components/schedule/ScheduleToolbar'
import { ds } from '@/components/ui/classes'
import { TODAY as SCHEDULE_TODAY } from '@/lib/schedule/schedule.test.data'
import { DEFAULT_CAL_SETTINGS, type CalAppt, type CalKind, type CalStaff } from '@/types/calendar'
import { CalendarToolbar, type CalView } from './CalendarToolbar'
import { TimeGrid, type TimeGridProps } from './rows/TimeGrid'

// 시안 B 예약 · 내 일정 (ui-mockb REQ-17206, design.md §5 예약 · 내 일정, notes/gap.md 3-4, 시안 docs/mockups/ui-glow/b calendar()).
// 머리: eyebrow → 32px 제목 바로 옆 ‹ › [오늘] / 오른쪽 일·주·월 나눔 단추 · 예약 설정 그림 단추 · [+ 예약 더하기].
// 예약 칸: 옅은 바탕 + 왼쪽 3px 색 줄, 첫 줄 이름 · 차트번호, 둘째 줄 종류 · 분. 칸마다 data-slot + --col(요일 차례) · --row(시각 칸, 20까지).
// 이 주 합계가 예약표 카드 안 맨 위 줄인 것(AC-17206.2)은 화면 전체를 그리는 CalendarScreen.test.tsx에 있다. 이름은 ○○로 가린 가짜, 차트번호는 지어낸 값

afterEach(cleanup)

const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
const hasAll = (el: Element, classes: string) => {
  const own = classesOf(el)
  return tokens(classes).filter((c) => !own.includes(c))
}
const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()
// 폰에서만 바뀌는 클래스(max-…)는 내 일정에서 빼 쓴다 — 견줄 때도 뺀다
const pc = (classes: string) => tokens(classes).filter((c) => !c.startsWith('max-')).join(' ')

function drawCalendar(view: CalView = 'week', from = '2026-11-16', to = '2026-11-21') {
  render(<CalendarToolbar view={view} from={from} to={to} onView={vi.fn()} onToday={vi.fn()} onPrev={vi.fn()} onNext={vi.fn()} onAdd={vi.fn()} />)
  const h1 = screen.getByRole('heading', { level: 1 })
  const row = h1.parentElement!
  const block = row.parentElement!
  const root = h1.closest('[data-rise]') as HTMLElement | null
  return { h1, row, block, root }
}

describe('AC-17206.1: 예약 머리 — 제목 32px 바로 옆 ‹ › [오늘], 오른쪽 일/주/월 나눔 단추 · 예약 설정 그림 단추 · [+ 예약 더하기]', () => {
  it.each(['day', 'week', 'month'] as const)('AC-17206.1: %s 보기 제목은 headline-page(32px)이고 같은 줄 바로 뒤에 [이전] [다음] [오늘] 차례다', (view) => {
    const range = { day: ['2026-11-17', '2026-11-17'], week: ['2026-11-16', '2026-11-21'], month: ['2026-11-01', '2026-11-30'] }[view]
    const { h1, row } = drawCalendar(view, range[0], range[1])
    expect(classesOf(h1)).toContain('text-headline-page')
    expect(classesOf(h1)).not.toContain('text-headline')
    const unit = { day: '날', week: '주', month: '달' }[view]
    const prev = screen.getByRole('button', { name: `이전 ${unit}` })
    const next = screen.getByRole('button', { name: `다음 ${unit}` })
    const today = screen.getByRole('button', { name: '오늘' })
    expect([...row.children]).toEqual([h1, prev, next, today])
    expect(hasAll(prev, ds.iconButton), '이전 = ds.iconButton').toEqual([])
    expect(hasAll(next, ds.iconButton), '다음 = ds.iconButton').toEqual([])
    expect(hasAll(today, ds.button.compact), '오늘 = ds.button.compact').toEqual([])
  })

  it('AC-17206.1: 오른쪽 칸(제목 묶음 밖, 그 뒤)에 보기 나눔 단추(ds.seg) → 예약 설정 그림 단추(같은 링크) → 주 단추 [+ 예약 더하기](data-sheen) 차례다', () => {
    const { block, root } = drawCalendar()
    expect(root, '머리 뿌리 data-rise').not.toBeNull()
    const group = screen.getByRole('group', { name: '보기' })
    const gear = screen.getByRole('link', { name: '예약 설정' })
    const add = screen.getByRole('button', { name: '예약 더하기' })
    for (const tool of [group, gear, add]) {
      expect(root!.contains(tool)).toBe(true)
      expect(block.contains(tool)).toBe(false)
      expect(follows(block, tool)).toBe(true)
    }
    expect(follows(group, gear)).toBe(true)
    expect(follows(gear, add)).toBe(true)
    expect(group.parentElement).toBe(gear.parentElement)
    expect(gear.parentElement).toBe(add.parentElement)

    expect(hasAll(group, ds.seg.track), '보기 = ds.seg.track').toEqual([])
    const views = within(group).getAllByRole('button')
    expect(views.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['일', 'false'],
      ['주', 'true'],
      ['월', 'false'],
    ])
    expect(hasAll(views[1]!, `${ds.seg.item} ${ds.seg.on}`)).toEqual([])
    expect(hasAll(views[0]!, `${ds.seg.item} ${ds.seg.off}`)).toEqual([])

    expect(gear.getAttribute('href')).toBe('/settings/google-calendar?tab=colors')
    expect(hasAll(gear, ds.iconButton), '예약 설정 = ds.iconButton').toEqual([])
    expect(hasAll(add, ds.button.primary), '예약 더하기 = ds.button.primary').toEqual([])
    expect(add.hasAttribute('data-sheen')).toBe(true)
  })

  it('AC-17206.1: eyebrow "예약 · 주 보기"는 제목 위에 있고 data-type · --chars(글자 수 + 2)로 쳐진다', () => {
    const { block, row } = drawCalendar()
    const eyebrow = [...block.children].find((el) => el !== row) as HTMLElement
    expect(eyebrow.tagName).toBe('P')
    expect(eyebrow.textContent).toBe('예약　·　주 보기')
    expect(eyebrow.hasAttribute('data-type')).toBe(true)
    expect(eyebrow.style.getPropertyValue('--chars')).toBe(String([...'예약　·　주 보기'].length + 2))
    expect(follows(eyebrow, row)).toBe(true)
  })
})

// ── 예약 칸 · 떨어짐 ───────────────────────────────────────────

const STAFF: CalStaff[] = [
  { id: 'ga', name: '한○○', mark: '가', color: 'blueberry' },
  { id: 'won', name: '원장님', mark: '원', color: 'graphite' },
]
const KINDS: CalKind[] = [
  { id: 'dosu', name: '도수', len: 30, color: null, words: ['도수'] },
  { id: 'inj', name: '주사', len: 10, color: 'flamingo', words: ['주사'] },
]
const SETTINGS = { ...DEFAULT_CAL_SETTINGS, kinds: KINDS, staff: STAFF } // 08:00–20:00
const WEEK = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21']
const TODAY = '2026-11-17'

const appt = (over: Partial<CalAppt>): CalAppt => ({
  id: '',
  day: TODAY,
  start: 540,
  len: 30,
  name: '',
  chart: null,
  staffId: 'ga',
  staffName: '한○○',
  staffMark: '가',
  kindId: 'dosu',
  kindName: '도수',
  memo: '',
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

const APPTS: CalAppt[] = [
  appt({ id: 'a-came', start: 570, chart: '10231', name: '김○○', auto: 'came' }), // 09:30 → 08:00부터 9칸
  appt({ id: 'a-late', day: '2026-11-20', start: 1080, chart: '10457', name: '박○○' }), // 18:00 → 60칸(20까지)
  appt({ id: 'a-inj', day: '2026-11-18', start: 620, len: 10, chart: '30117', name: '송○○', staffId: 'won', staffName: '원장님', staffMark: '원', kindId: 'inj', kindName: '주사' }),
  appt({ id: 'a-new', day: '2026-11-16', start: 480, name: '신○○' }), // 차트번호 없는 신환, 08:00 → 0칸
]
const GHOSTS = [{ key: 'g1', day: '2026-11-19', start: 660, chart: '25190', name: '오○○' }]

function renderGrid(over: Partial<TimeGridProps> = {}) {
  const props: TimeGridProps = {
    days: WEEK,
    settings: SETTINGS,
    appts: APPTS,
    ghosts: GHOSTS,
    allday: [],
    today: TODAY,
    nowMin: null,
    onSlot: vi.fn(),
    onAppt: vi.fn(),
    onGhost: vi.fn(),
    onAllDay: vi.fn(),
    onDay: vi.fn(),
    ...over,
  }
  return render(<TimeGrid {...props} />)
}
const block = (name: RegExp) => screen.getByRole('button', { name })

describe('AC-17206.3: 예약 칸 — 옅은 색 바탕 + 왼쪽 3px 색 줄, 첫 줄 이름 · 차트번호, 둘째 줄 종류 · 분', () => {
  it('AC-17206.3: 칸은 옅은 색 바탕 · 그 색 글자 · 왼쪽 3px 색 줄뿐이다(둘레 테두리 · 둘레 고리 없음)', () => {
    renderGrid()
    const came = block(/^10231 김○○/)
    const own = classesOf(came)
    for (const c of ['bg-cal-blueberry-soft', 'text-cal-blueberry-on', 'border-cal-blueberry', 'border-l-3']) expect(own, c).toContain(c)
    expect(own.filter((c) => c === 'border' || /^ring(-\d)?$/.test(c))).toEqual([])
  })

  it('AC-17206.3: 주 보기 칸은 이름 → 차트번호가 첫 줄, 줄을 바꿔 종류 (표시) → 길이가 둘째 줄이다(도착 표시는 이름 앞 그대로)', () => {
    renderGrid()
    const came = block(/^10231 김○○/)
    expect(text(came)).toBe('김○○ 10231 도수 (가) 30분')
    const name = within(came).getByText('김○○')
    const chart = within(came).getByText('10231')
    const kind = within(came).getByText('도수 (가)')
    const br = came.querySelector('br')
    expect(br, '둘째 줄로 바꿈').not.toBeNull()
    expect(follows(name, chart)).toBe(true)
    expect(follows(chart, br!)).toBe(true)
    expect(follows(br!, kind)).toBe(true)
    expect(classesOf(name)).toContain('font-semibold')
    const mark = within(came).getByTitle('왔음')
    expect(follows(mark, name)).toBe(true)
  })

  it('AC-17206.3: 한 줄만 들어가는 짧은 칸(10분)은 줄을 바꾸지 않고 같은 차례로 잇는다', () => {
    renderGrid()
    const inj = block(/^30117 송○○/)
    expect(inj.querySelector('br')).toBeNull()
    expect(text(inj)).toBe('송○○ 30117 주사 (원) 10분')
  })

  it('AC-17206.3: 차트번호 없는 신환은 이름 다음 바로 종류다', () => {
    renderGrid()
    expect(text(block(/^신○○/))).toBe('신○○ 도수 (가) 30분')
  })

  it('AC-17206.3: 일 보기 칸도 첫 줄 이름 · 차트번호, 둘째 줄 종류 (표시) · 시간 · 길이 · 메모다', () => {
    renderGrid({ days: [TODAY], appts: [appt({ id: 'd1', start: 570, chart: '10231', name: '김○○', memo: '허리 · 3회차' })], ghosts: [] })
    const day = block(/^10231 김○○/)
    expect(text(day)).toBe('김○○ 10231 도수 (가) 09:30–10:00 · 30분 · 허리 · 3회차')
    const br = day.querySelector('br')
    expect(br).not.toBeNull()
    expect(follows(within(day).getByText('10231'), br!)).toBe(true)
    expect(follows(br!, within(day).getByText('도수 (가)'))).toBe(true)
  })
})

describe('AC-17206.4: 예약표를 처음 그리면 칸마다 data-slot과 열(--col) · 시각 칸(--row, 20까지) 차례로 위에서 떨어진다', () => {
  it('AC-17206.4: 날 칸마다 --col = 보이는 요일 차례(0부터)다', () => {
    const { container } = renderGrid()
    const cols = [...container.querySelectorAll<HTMLElement>('[data-slot-day]')]
    expect(cols.map((el) => [el.dataset.slotDay, el.style.getPropertyValue('--col')])).toEqual(WEEK.map((day, i) => [day, String(i)]))
  })

  it('AC-17206.4: 예약 칸 · 비트 예약 칸 · 고쳐야 할 칸마다 data-slot이 있고 --row = 보이는 첫 시각부터 10분 칸 수(20까지)다', () => {
    const { container } = renderGrid({
      google: {
        ctx: { kinds: KINDS, staff: STAFF, look: { cancel: 'tomato', change: 'graphite', offColor: 'grape', offWord: 'off' } } as never,
        fixes: [{ id: 'f1', day: '2026-11-21', start: 600, len: 30, allDay: false, gTitle: '외근', gColor: null }],
        waiting: new Set<string>(),
        send: true,
      } as never,
    })
    const blocks = [...container.querySelectorAll<HTMLElement>('[data-block]')]
    expect(blocks.map((el) => el.dataset.block).sort()).toEqual(['appt', 'appt', 'appt', 'appt', 'fix', 'ghost'])
    for (const el of blocks) expect(el.hasAttribute('data-slot'), el.getAttribute('aria-label') ?? '').toBe(true)
    const row = (el: HTMLElement) => el.style.getPropertyValue('--row')
    expect(row(block(/^10231 김○○/))).toBe('9')
    expect(row(block(/^10457 박○○/))).toBe('20')
    expect(row(block(/^30117 송○○/))).toBe('14')
    expect(row(block(/^신○○/))).toBe('0')
    expect(row(screen.getByRole('button', { name: /^비트 예약 11:00/ }))).toBe('18')
    expect(row(screen.getByRole('button', { name: '고쳐야 할 구글 예약 · 외근' }))).toBe('12')
    // 떨어지는 칸의 열은 그 날 칸 --col을 물려받는다
    expect(block(/^30117 송○○/).closest<HTMLElement>('[data-slot-day]')!.style.getPropertyValue('--col')).toBe('2')
  })

  it('AC-17206.4: 더하기 자리 · 지금 선 같은 안내는 떨어지지 않는다(data-slot 없음)', () => {
    const { container } = renderGrid({ nowMin: 600, draft: { day: TODAY, start: 660, len: 30, editing: false, warn: false } })
    const slots = [...container.querySelectorAll('[data-slot]')]
    expect(slots.every((el) => el.hasAttribute('data-block'))).toBe(true)
  })
})

describe('AC-17206.5: 내 일정 머리는 예약과 같은 모양이다', () => {
  it.each(['day', 'week', 'month'] as const)('AC-17206.5: %s 보기 — 제목 headline-page 바로 옆 [이전] [다음] [오늘], 오른쪽 보기 나눔 단추 → [일정 추가](data-sheen)', (view) => {
    render(<ScheduleToolbar view={view} anchor={SCHEDULE_TODAY} onToday={vi.fn()} onStep={vi.fn()} onView={vi.fn()} onAdd={vi.fn()} />)
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(classesOf(h1)).toContain('text-headline-page')
    const unit = { day: '날', week: '주', month: '달' }[view]
    const prev = screen.getByRole('button', { name: `이전 ${unit}` })
    const next = screen.getByRole('button', { name: `다음 ${unit}` })
    const today = screen.getByRole('button', { name: '오늘' })
    const row = h1.parentElement!
    expect([...row.children]).toEqual([h1, prev, next, today])
    expect(hasAll(prev, pc(ds.iconButton))).toEqual([])
    expect(hasAll(today, pc(ds.button.compact))).toEqual([])

    const block = row.parentElement!
    const eyebrow = [...block.children].find((el) => el !== row) as HTMLElement
    expect(eyebrow.textContent).toBe(`내 일정　·　${{ day: '일', week: '주', month: '월' }[view]} 보기`)
    expect(eyebrow.hasAttribute('data-type')).toBe(true)
    expect(h1.closest('[data-rise]')).not.toBeNull()

    const group = screen.getByRole('group', { name: '보기' })
    const add = screen.getByRole('button', { name: '일정 추가' })
    for (const tool of [group, add]) {
      expect(block.contains(tool)).toBe(false)
      expect(follows(block, tool)).toBe(true)
    }
    expect(follows(group, add)).toBe(true)
    expect(hasAll(group, ds.seg.track)).toEqual([])
    expect(hasAll(add, pc(ds.button.primary))).toEqual([])
    expect(add.hasAttribute('data-sheen')).toBe(true)
  })

  it('AC-17206.5: 구글 캘린더 설정 머리도 같은 틀 — 제목 headline-page, 안 메뉴는 시안 나눔 단추(ds.seg)이고 지금 칸만 눌려 있다', () => {
    render(
      <GcalFrame tab="colors" firstRun={false} onTab={vi.fn()} closedTabs={['rules']}>
        <p>안쪽 화면</p>
      </GcalFrame>,
    )
    expect(classesOf(screen.getByRole('heading', { level: 1, name: '설정' }))).toContain('text-headline-page')
    const group = screen.getByRole('group', { name: '구글 캘린더 안 메뉴' })
    expect(hasAll(group, ds.seg.track)).toEqual([])
    const subs = within(group).getAllByRole('button') as HTMLButtonElement[]
    expect(subs.map((b) => [b.textContent, b.getAttribute('aria-pressed'), b.disabled])).toEqual([
      ['잇기', 'false', false],
      ['시행자·종류', 'true', false],
      ['맞춤 방법', 'false', true],
    ])
    expect(hasAll(subs[1]!, `${ds.seg.item} ${ds.seg.on}`)).toEqual([])
    expect(hasAll(subs[0]!, `${ds.seg.item} ${ds.seg.off}`)).toEqual([])
  })
})
