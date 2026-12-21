import { describe, expect, it } from 'vitest'
import { addDays, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { pickRange } from '../periodPick'
import { readSpan, rangeOf } from '../view'
import { boardPeriod, monthPeriodKey, periodText, statsChoiceOf, wantOf, type PeriodPick } from './periods'
import {
  calendarMonth,
  canYear,
  cmpOf,
  grainChoices,
  graphGrainOf,
  hasManyRels,
  needsLoad,
  openDays,
  relValue,
  setA,
  setB,
  setCmp,
  setGrain,
  setMany,
  setRel,
  setUnit,
  sideValue,
  sidesOf,
  spanCalendar,
  spanPickOf,
  SPAN_RELS,
  START_VIEW,
  stepValue,
  UNITS,
  unitWord,
  viewNotes,
  viewPlan,
  type NotesInput,
  type SpanClock,
  type SpanUnit,
  type ViewPick,
} from './viewPick'
import { yearAgoOf } from './yearAgo'

// 얼마씩 볼지와 비교할 쪽 고르기(spec stats-compare TASK-2). 시안(docs/mockups/stats-compare)과 같은 날로 본다:
// 오늘 2026-12-12 (토), 어제 12-11 (금), 이번 주 = 12-07 월요일. 일요일과 11월 3일(화)을 쉰 날로 둔 지어낸 자료다

const TODAY = '2026-12-12'
const REST = '2026-11-03'
const saved = eachDay({ from: '2025-12-12', to: '2026-12-11' })
  .filter((day) => weekdayOf(day) !== 7)
  .map((day) => ({ day, totals: { patients: day === REST ? 0 : 80 } }))
const clock: SpanClock = { today: TODAY, open: openDays(saved, null) }
const open = (unit: SpanUnit, view: ViewPick = START_VIEW) => setUnit(view, unit, clock)
const values = (view: ViewPick, unit: SpanUnit) => [sideValue(view, unit, 'a', clock), sideValue(view, unit, 'b', clock)]
const plan = (view: ViewPick, savedAt: string | null = null) => viewPlan(view, clock, savedAt)

describe('AC-12602.1 쉰 날', () => {
  it('AC-12602.1: 저장된 범위 안에서 환자가 없거나 줄이 없으면 쉰 날이다', () => {
    expect(['2026-12-11', '2026-12-06', REST].map(clock.open)).toEqual([true, false, false])
  })

  it('AC-12602.1: 저장된 범위 밖은 휴진 요일로 보고, 병원 정보를 모르면 일요일만 쉰다', () => {
    const on = { open: 540, close: 1080, lunchFrom: null, lunchTo: null }
    const hours = [on, on, null, on, on, on, null] // 수 · 일 휴진
    expect(['2024-05-01', '2024-05-02', '2024-05-05'].map(openDays(saved, hours))).toEqual([false, true, false])
    expect(['2024-05-01', '2024-05-05'].map(openDays([], null))).toEqual([true, false])
  })

  it('AC-12602.1: 저장된 줄이 한 달 내내 없는 달은 아직 안 불러온 달이라 요일로 본다', () => {
    const gap = openDays([...saved, { day: '2025-03-03', totals: { patients: 50 } }], null)
    expect(['2025-03-03', '2025-07-01', '2025-07-06'].map(gap)).toEqual([true, true, false])
  })
})

describe('REQ-12601 얼마씩 볼지와 비교할 쪽', () => {
  it('AC-12601.1: 처음은 여러 날 · 최근 30일 · 바로 앞이고 기간 · 읽기 · 저장본 열쇠가 지금과 같다', () => {
    const pick: PeriodPick = { key: 'q30d' }
    expect(START_VIEW).toMatchObject({ unit: 'many', pick, cmp: 'prev' })
    const period = boardPeriod(pick, { today: TODAY, savedAt: 'at' })
    expect(plan(START_VIEW, 'at')).toEqual({
      unit: 'many',
      choice: statsChoiceOf(pick, TODAY),
      want: wantOf(pick, TODAY),
      period,
      askPrev: period.prev,
      savedPrev: period.prev,
      sides: null,
      base: null,
    })
  })

  it('AC-12601.2: 단위를 처음 누르면 하루 = 마지막 진료한 날 ↔ 지난주 같은 요일, 한 주 = 이번 주 ↔ 지난주, 한 달 = 이번 달 ↔ 지난달', () => {
    expect(values(open('day'), 'day')).toEqual(['2026-12-11', '2026-12-04'])
    expect(values(open('week'), 'week')).toEqual(['2026-12-07', '2026-11-30'])
    expect(values(open('month'), 'month')).toEqual(['2026-12', '2026-11'])
    // 월요일 아침(어제 = 일요일)이면 토요일, 달 1일이면 지난달
    const monday: SpanClock = { today: '2026-12-07', open: clock.open }
    expect(sideValue(setUnit(START_VIEW, 'day', monday), 'day', 'a', monday)).toBe('2026-12-05')
    expect(sideValue(START_VIEW, 'week', 'a', monday)).toBe('2026-11-30')
    expect(sideValue(START_VIEW, 'month', 'a', { today: '2026-12-01', open: clock.open })).toBe('2026-11')
  })

  it('AC-12601.3: 빠른 고르기가 눌려 있으면 보는 쪽을 옮길 때 따라 옮긴다', () => {
    const moved = setA(open('week'), 'week', '2026-10-26', clock)
    expect(values(moved, 'week')).toEqual(['2026-10-26', '2026-10-19'])
    expect(moved.week?.rel).toBe('prev')
    const year = setA(setRel(open('month'), 'month', 'year', clock), 'month', '2026-10', clock)
    expect(values(year, 'month')).toEqual(['2026-10', '2025-10'])
  })

  it('AC-12601.4: 직접 고른 비교할 쪽은 그대로 있고, 보는 쪽과 같아지면 첫째 빠른 고르기로 돌아간다', () => {
    const direct = setB(open('week'), 'week', '2026-10-19', clock)
    expect(direct.week).toEqual({ a: '2026-12-07', rel: null, b: '2026-10-19' })
    expect(values(setA(direct, 'week', '2026-11-30', clock), 'week')).toEqual(['2026-11-30', '2026-10-19'])
    expect(setA(direct, 'week', '2026-10-19', clock).week).toEqual({ a: '2026-10-19', rel: 'prev', b: null })
    const day = setB(open('day'), 'day', '2026-11-20', clock)
    expect(setA(day, 'day', '2026-11-20', clock).day).toEqual({ a: '2026-11-20', rel: 'prev', b: null })
  })

  it('AC-12601.5: 직접 고른 값이 빠른 고르기와 같으면 그 단추가 눌린다', () => {
    expect(setB(open('day'), 'day', '2026-12-10', clock).day?.rel).toBe('prev')
    expect(setB(open('day'), 'day', '2025-12-12', clock).day?.rel).toBe('year')
    expect(setB(open('month'), 'month', '2025-12', clock).month?.rel).toBe('year')
    expect(setB(open('month'), 'month', '2026-12', clock)).toEqual(open('month')) // 보는 쪽과 같은 값은 못 고른다
  })

  it('AC-12601.6: 단위를 오가도 고른 두 쪽과 여러 날 기간이 그대로다', () => {
    const many = setCmp(setMany(START_VIEW, { key: 'q90d' }), 'year')
    const week = setB(open('week', many), 'week', '2026-10-19', clock)
    const back = setUnit(setUnit(open('day', week), 'many', clock), 'week', clock)
    expect(values(back, 'week')).toEqual(['2026-12-07', '2026-10-19'])
    expect(back).toMatchObject({ pick: { key: 'q90d' }, cmp: 'year' })
  })

  it('AC-12601.7: 전날 = 바로 앞 진료한 날, 지난주 같은 요일 = 7일 앞, 작년 = 364일 앞(같은 요일) · 12달 앞', () => {
    expect(relValue('day', '2026-12-07', 'prev', clock)).toBe('2026-12-05')
    expect(relValue('day', '2026-11-04', 'prev', clock)).toBe('2026-11-02')
    expect(relValue('day', '2026-12-11', 'week', clock)).toBe('2026-12-04')
    expect(relValue('day', '2026-12-11', 'year', clock)).toBe('2025-12-12')
    expect(weekdayOf('2025-12-12')).toBe(weekdayOf('2026-12-11'))
    expect(relValue('week', '2026-12-07', 'year', clock)).toBe('2025-12-08')
    expect(relValue('month', '2026-11', 'year', clock)).toBe('2025-11')
  })
})

describe('REQ-12602 날짜 규칙', () => {
  it('AC-12602.2: 하루는 쉰 날을, 비교할 쪽은 보는 날도 건너뛰고 어제 뒤 · 2020년 앞은 막힌다', () => {
    expect(stepValue('day', '2026-12-07', -1, null, clock)).toBe('2026-12-05')
    expect(stepValue('day', '2026-12-10', 1, '2026-12-11', clock)).toBeNull()
    expect(stepValue('day', '2026-12-09', 1, '2026-12-10', clock)).toBe('2026-12-11')
    expect(stepValue('day', '2026-12-11', 1, null, clock)).toBeNull()
    expect(stepValue('week', '2026-12-07', 1, null, clock)).toBeNull()
    expect(stepValue('month', '2020-01', -1, null, clock)).toBeNull()
    expect(stepValue('day', '2020-01-01', -1, null, clock)).toBeNull()
    expect(relValue('month', '2020-08', 'year', clock)).toBeNull()
  })

  it('AC-12602.2: 작년이 없는 달까지 옮기면 앞에 보던 상대를 그대로 둔다', () => {
    const year = setRel(open('month'), 'month', 'year', clock)
    const far = setA(setA(year, 'month', '2021-01', clock), 'month', '2020-12', clock)
    expect(far.month).toEqual({ a: '2020-12', rel: null, b: '2020-01' })
    expect(setA(open('month'), 'month', '2020-01', clock).month).toEqual({ a: '2020-01', rel: null, b: '2026-11' })
  })

  it('AC-12602.3: 안 끝난 주 · 달이 끼면 두 쪽 모두 같은 날 수까지만 센다', () => {
    const week = sidesOf(open('week'), 'week', clock)
    expect(week).toMatchObject({ cut: true, a: { range: { from: '2026-12-07', to: '2026-12-11' } }, b: { range: { from: '2026-11-30', to: '2026-12-04' } } })
    const month = sidesOf(open('month'), 'month', clock)
    expect(month).toMatchObject({ cut: true, a: { range: { from: '2026-12-01', to: '2026-12-11' } }, b: { range: { from: '2026-11-01', to: '2026-11-11' } } })
    const whole = sidesOf(setA(open('month'), 'month', '2026-11', clock), 'month', clock)
    expect(whole).toMatchObject({ cut: false, a: { range: { to: '2026-11-30' } }, b: { range: { to: '2026-10-31' } } })
  })

  it('AC-12602.3: 보는 쪽이 짧은 달이면 비교할 이번 달도 그 날 수까지다', () => {
    const late: SpanClock = { today: '2026-12-31', open: clock.open }
    const view = setB(setA(setUnit(START_VIEW, 'month', late), 'month', '2026-02', late), 'month', '2026-12', late)
    expect(sidesOf(view, 'month', late)).toMatchObject({ cut: true, a: { range: { from: '2026-02-01', to: '2026-02-28' } }, b: { range: { from: '2026-12-01', to: '2026-12-28' } } })
  })

  it('AC-12602.4: 비교할 쪽이 보는 쪽보다 뒤여도 된다', () => {
    const view = setB(setA(open('week'), 'week', '2026-10-19', clock), 'week', '2026-11-30', clock)
    const { choice, period } = plan(view)
    expect(period).toMatchObject({ name: '10/19 주', prevName: '11/30 주', range: { from: '2026-10-19', to: '2026-10-25' }, prev: { from: '2026-11-30', to: '2026-12-06' } })
    expect(readSpan(rangeOf(TODAY, choice, false))).toEqual({ from: '2026-10-19', to: '2026-12-06' })
  })

  it('AC-12602.5: 이름 — 하루 · 주(월요일 날짜) · 달, 올해가 아니면 해를 앞에 붙인다', () => {
    const names = (unit: SpanUnit, a: string, b: string) => {
      const { a: one, b: two } = sidesOf(setB(setA(open(unit), unit, a, clock), unit, b, clock), unit, clock)
      return [one.name, one.long, two.name, two.long]
    }
    expect(names('day', '2026-12-11', '2025-12-12')).toEqual(['12/11 (금)', '12/11 (금)', '2025년 12/12 (금)', '2025년 12/12 (금)'])
    expect(names('week', '2026-12-07', '2025-12-08')).toEqual(['12/7 주', '12/7–12/11 주', '2025년 12/8 주', '2025년 12/8–12/12 주'])
    expect(names('month', '2026-12', '2025-12')).toEqual(['12월', '12월 (1–11일)', '2025년 12월', '2025년 12월 (1–11일)'])
    expect(names('month', '2026-11', '2026-10')).toEqual(['11월', '11월', '10월', '10월'])
  })

  it('AC-12602.6: 두 쪽이 저장본 달과 같은 날이면 그 달 열쇠, 자른 달 · 하루 · 주는 직접 고른 기간이다', () => {
    const month = plan(setA(open('month'), 'month', '2026-11', clock), 'at')
    expect(month).toMatchObject({ period: { key: 'm2026-11', savedAt: 'at', span: 'month', partial: false }, savedPrev: { from: '2026-10-01', to: '2026-10-31' }, base: { period: { key: 'm2026-10' } } })
    expect(month.want).toEqual(wantOf({ key: 'm2026-11' }, TODAY))
    expect(month.base?.want).toEqual(wantOf({ key: 'm2026-10' }, TODAY))
    // 이번 달(1–11일)은 그 달 저장본과 같은 날이고, 비교할 11월 1–11일은 11월 저장본이 아니다
    expect(plan(open('month'))).toMatchObject({ period: { key: 'm2026-12' }, savedPrev: { from: '2026-11-01', to: '2026-11-11' }, base: { want: { kind: 'custom' }, period: { key: 'custom' } } })
    expect(plan(open('week'))).toMatchObject({ want: { kind: 'custom' }, savedPrev: null, period: { key: 'custom', span: 'week' } })
    expect(plan(open('day'))).toMatchObject({ want: { kind: 'custom' }, savedPrev: null, period: { key: 'custom', span: 'day' } })
  })
})

describe('AC-12605.2 · AC-12607.1 훅에 줄 고르기', () => {
  it('AC-12605.2: 다 찬 달은 달 고르기, 자른 달 · 주 · 하루는 그 날들이고 Worker에는 고른 상대로 묻는다', () => {
    const full = plan(setA(open('month'), 'month', '2026-11', clock))
    // 한 달은 작년 같은 달도 둔다(stats-restore AC-17701.6 year)
    expect(full.choice).toEqual({ kind: 'against', of: { kind: 'month', unit: 'day', month: '2026-11' }, base: { from: '2026-10-01', to: '2026-10-31', name: '10월' }, name: '11월', year: true })
    expect(full.askPrev).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(plan(open('month')).choice).toMatchObject({ of: { kind: 'custom', from: '2026-12-01', to: '2026-12-11' } })
  })

  it('AC-12603.5: 하루 · 한 주 · 한 달의 이름이 화면 자료에도 그대로 간다(직접 고른 기간이라고 부르지 않는다)', () => {
    for (const unit of ['day', 'week', 'month'] as const) {
      const { period, choice, base } = plan(open(unit))
      expect(rangeOf(TODAY, choice, false).name).toBe(period.name)
      expect(rangeOf(TODAY, base!.choice, false).name).toBe(base!.period.name)
    }
    expect(rangeOf(TODAY, plan(setCmp(START_VIEW, 'year')).choice, false).name).toBe('최근 30일')
  })

  it('AC-12607.1: 비교할 쪽은 비교 없는 그 날들만의 기간이다', () => {
    const { base } = plan(open('week'))
    expect(base).toMatchObject({ pair: true, period: { name: '11/30 주', range: { from: '2026-11-30', to: '2026-12-04' }, prev: null, span: 'week' } })
    expect(readSpan(rangeOf(TODAY, base!.choice, false))).toEqual({ from: '2026-11-30', to: '2026-12-04' })
  })

  it('AC-12603.2: 여러 날 · 작년 같은 때 — 비교 이름과 날이 작년이고, 합계는 바로 앞으로 물어 바꿔 끼운다', () => {
    const { period, choice, askPrev, savedPrev, base } = plan(setCmp(START_VIEW, 'year'))
    expect(period).toMatchObject({ key: 'q30d', prevName: '작년 같은 때', prev: { from: '2025-11-12', to: '2025-12-11' }, vs: 'year' })
    expect(askPrev).toEqual({ from: '2026-10-13', to: '2026-11-11' })
    expect(savedPrev).toEqual(askPrev)
    expect(choice).toMatchObject({ kind: 'against', of: '30d' })
    expect(base).toMatchObject({ pair: false, period: { range: { from: '2025-11-12', to: '2025-12-11' }, prev: null } })
    expect(base?.period.span).toBeUndefined()
  })

  it('AC-12603.2: 최근 12달 · 올해 누적은 고르기가 없고, 작년과 겹치는 직접 고르기는 작년을 못 고른다', () => {
    expect([{ key: 'q12m' }, { key: 'ytd' }, { key: 'last' }].map((pick) => hasManyRels(pick as PeriodPick))).toEqual([false, false, true])
    const wide: PeriodPick = { key: 'custom', from: '2025-06-01', to: '2026-11-30' }
    expect(canYear(wide, TODAY)).toBe(false)
    for (const pick of [wide, { key: 'q12m' }, { key: 'ytd' }] as PeriodPick[]) {
      const view = setCmp(setMany(START_VIEW, pick), 'year')
      expect(cmpOf(view, TODAY)).toBe('prev')
      expect(plan(view)).toEqual(plan({ ...view, cmp: 'prev' }))
    }
  })

  it('AC-12603.5: 탭 줄 오른쪽 기간 글', () => {
    expect(periodText(plan(open('week')).period)).toBe('12/7 주 · 11/30 주와 비교')
    expect(periodText(plan(open('day')).period)).toBe('12/11 (금) · 12/4 (금)과 비교')
  })
})

describe('AC-12603.3 달력', () => {
  it('AC-12603.3: 한 주 — 월요일 시작 줄 하나가 단추이고 보는 주 · 비교할 주 · 쉰 날을 가린다', () => {
    const view = setB(open('week'), 'week', '2026-10-19', clock)
    expect(calendarMonth(view, 'week', 'b', clock)).toBe('2026-10')
    const shown = spanCalendar(view, 'week', 'b', '2026-12', clock)
    expect(shown).toMatchObject({ title: '2026년 12월', prev: '2026-11', next: null })
    expect(shown.rows.map((row) => row.week?.value)).toEqual(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
    expect(shown.rows.map((row) => row.week?.disabled)).toEqual([false, true, true, true, true]) // 12/7 = 보는 주, 그 뒤는 아직 안 온 주
    expect(shown.rows[1]!.week).toMatchObject({ mark: 'a', label: '12/7 주' })
    expect(shown.rows[0]!.days.map((day) => day.out)).toEqual([true, false, false, false, false, false, false])
    expect(shown.rows[0]!.days.at(-1)).toMatchObject({ text: '6', off: true })
    expect(spanCalendar(view, 'week', 'a', '2026-10', clock).rows.find((row) => row.week?.mark === 'b')?.week?.disabled).toBe(false)
  })

  it('AC-12603.3: 하루 — 쉰 날 · 아직 안 온 날은 흐리고 막힌다', () => {
    const { rows } = spanCalendar(open('day'), 'day', 'a', '2026-12', clock)
    const cells = new Map(rows.flatMap((row) => row.days).map((cell) => [cell.value, cell]))
    expect(cells.get('2026-12-06')).toMatchObject({ disabled: true, off: true, label: '12/6 (일)' })
    expect(cells.get('2026-12-12')).toMatchObject({ disabled: true, off: true })
    expect(cells.get('2026-12-11')).toMatchObject({ disabled: false, mark: 'a' })
    expect(cells.get('2026-12-04')?.mark).toBe('b')
    expect(rows.every((row) => row.week === null && row.days.length === 7)).toBe(true)
  })

  it('AC-12603.3: 한 달 — 열두 달 한 해씩 넘기고 2020년 ~ 올해만', () => {
    const view = open('month')
    const now = spanCalendar(view, 'month', 'b', '2026-11', clock)
    expect(now).toMatchObject({ title: '2026년', prev: '2025-11', next: null })
    expect(now.rows[0]!.days.map((cell) => cell.text)).toHaveLength(12)
    expect(now.rows[0]!.days.filter((cell) => !cell.disabled)).toHaveLength(11) // 12월은 보는 달
    expect(spanCalendar(view, 'month', 'a', '2020-05', clock).prev).toBeNull()
    expect(spanCalendar(view, 'day', 'a', '2020-01', clock).prev).toBeNull()
  })
})

describe('REQ-12604 안내 줄', () => {
  const ALL = { settled: true, now: true, cmp: true }
  const input = (view: ViewPick, more: Partial<NotesInput> = {}): NotesInput => ({
    plan: plan(view),
    reach: ALL,
    source: 'load',
    far: false,
    closed: false,
    worked: { a: 5, b: 5 },
    cards: { all: 15, empty: 9 },
    ...more,
  })
  const texts = (view: ViewPick, more: Partial<NotesInput> = {}) => viewNotes(input(view, more)).map((note) => note.text)
  const wholeWeeks = setA(open('week'), 'week', '2026-11-30', clock)

  it('AC-12604.1: 안 끝난 주 · 달은 며칠까지 세는지 적는다', () => {
    expect(texts(open('week'))).toEqual(['이번 주는 아직 안 끝나서 두 주 모두 월~금만 세요.'])
    expect(texts(open('month'))).toEqual(['이번 달은 아직 안 끝나서 두 달 모두 1~11일만 세요.'])
    expect(texts(wholeWeeks)).toEqual([])
    const tuesday: SpanClock = { today: '2026-12-08', open: clock.open }
    const one = viewPlan(setUnit(START_VIEW, 'week', tuesday), tuesday, null)
    expect(viewNotes(input(START_VIEW, { plan: one })).map((note) => note.text)).toEqual(['이번 주는 아직 안 끝나서 두 주 모두 월요일만 세요.'])
    const second: SpanClock = { today: '2026-12-02', open: clock.open }
    const first = viewPlan(setUnit(START_VIEW, 'month', second), second, null)
    expect(viewNotes(input(START_VIEW, { plan: first })).map((note) => note.text)).toEqual(['이번 달은 아직 안 끝나서 두 달 모두 1일만 세요.'])
  })

  it('AC-12604.2: 비트 PC에서 한쪽이 이 창에 없으면 불러오기 안내가 어림 시간과 함께 있다', () => {
    const year = setRel(wholeWeeks, 'week', 'year', clock)
    const load = { reach: { settled: true, now: true, cmp: false } }
    expect(texts(year, load)).toEqual(['비교할 주는 아직 이 창에 없어요. [이 기간 불러오기]를 누르면 나머지 비교까지 다 보여요 (30초쯤 걸려요).'])
    expect(texts(wholeWeeks, load)[0]).toContain('(금방 끝나요)')
    expect(texts(setB(wholeWeeks, 'week', '2025-03-03', clock), load)[0]).toContain('(1분쯤 걸려요)')
    expect(texts(wholeWeeks, { reach: { settled: true, now: false, cmp: false } })[0]).toMatch(/^보는 주는 아직 이 창에 없어요\./)
    expect(texts(setCmp(START_VIEW, 'year'), load)[0]).toMatch(/^비교할 기간은 아직/)
    expect(needsLoad(input(year, load))).toBe(true)
    expect(viewNotes(input(year, load))[0]!.tone).toBe('warn')
  })

  it('AC-12604.2: 읽는 중 · 여러 날 바로 앞에서는 없고, 둘 다 있으면 파란 단추가 아니다', () => {
    expect(texts(wholeWeeks, { reach: { settled: false, now: false, cmp: false } })).toEqual([])
    expect(texts(START_VIEW, { reach: { settled: true, now: false, cmp: false } })).toEqual([])
    expect(needsLoad(input(START_VIEW, { reach: { settled: true, now: false, cmp: false } }))).toBe(false)
    expect(needsLoad(input(wholeWeeks))).toBe(false)
    expect(needsLoad(input(wholeWeeks, { source: 'away', reach: { settled: true, now: false, cmp: false } }))).toBe(false)
  })

  it('AC-12604.2: 너무 먼 상대 · 의사랑은 그 까닭을 적는다', () => {
    const none = { reach: { settled: true, now: true, cmp: false } }
    expect(texts(wholeWeeks, { ...none, far: true })).toEqual(['비교할 주가 2년 넘게 떨어져 있어서 날마다 저장된 숫자만 비교해요.'])
    expect(texts(wholeWeeks, { ...none, source: 'merge' })).toEqual(['비교할 주는 이 창에서 합친 엑셀에 없어요. 엑셀을 더 넣어 합치면 나머지 비교까지 보여요.'])
  })

  it('AC-12604.3: 안 불러온 컴퓨터 — 빈 카드 수를 세어 적고, 비교할 쪽만 없으면 비교 없이 보인다고 적는다', () => {
    expect(texts(wholeWeeks, { source: 'away', reach: { settled: true, now: false, cmp: false } })).toEqual([
      '이 컴퓨터에는 날마다 저장된 숫자만 있어서 이 탭 카드 15개 가운데 9개는 비어 있어요. 비트 컴퓨터에서 [이 기간 불러오기]를 누르면 다 보여요.',
    ])
    expect(texts(setA(open('month'), 'month', '2026-11', clock), { source: 'away', reach: { settled: true, now: true, cmp: false } })).toEqual([
      '비교할 달은 날마다 저장된 숫자만 있어서 비교 없이 보이는 카드가 있어요. 비트 컴퓨터에서 [이 기간 불러오기]를 누르면 다 보여요.',
    ])
    expect(texts(wholeWeeks, { source: 'away', reach: { settled: true, now: false, cmp: false }, cards: { all: 12, empty: 0 } })).toEqual([])
  })

  it('AC-12604.4: 비교할 날이 쉰 날이면 알리고, 불러오라는 말은 하지 않는다', () => {
    const view = setRel(setA(open('day'), 'day', addDays(REST, 7), clock), 'day', 'week', clock)
    expect(sideValue(view, 'day', 'b', clock)).toBe(REST)
    const closed = { closed: true, reach: { settled: true, now: true, cmp: false } }
    expect(texts(view, closed)).toEqual(['11/3 (화)는 쉰 날이라 비교할 숫자가 없어요. 다른 날을 골라 주세요.'])
    expect(needsLoad(input(view, closed))).toBe(false)
  })

  it('AC-12604.5: 진료한 날 수가 다르고 둘 다 1일 이상이면 적는다', () => {
    const view = setB(wholeWeeks, 'week', '2026-10-05', clock)
    expect(texts(view, { worked: { a: 6, b: 4 } })).toEqual(['진료한 날이 10/5 주는 4일, 11/30 주는 6일로 달라요.'])
    expect(texts(view, { worked: { a: 6, b: 0 } })).toEqual([])
    expect(texts(view, { worked: { a: 6, b: 6 } })).toEqual([])
    const month = setA(open('month'), 'month', '2026-11', clock)
    expect(texts(month, { worked: { a: 25, b: 24 } })).toEqual(['진료한 날이 10월은 24일, 11월은 25일로 달라요.'])
  })
})

describe('AC-17602 한 달로 볼 때 작년 같은 날들(rx-pick-yoy)', () => {
  it('AC-17602.1: 이번 달(어제까지)은 작년 같은 날들, 다 찬 달은 작년 그달, 2월 29일은 28일이다', () => {
    const now = plan(open('month'))
    expect(now.period.range).toEqual({ from: '2026-12-01', to: '2026-12-11' })
    expect(now.period.yoy).toEqual({ from: '2025-12-01', to: '2025-12-11' })
    expect(plan(setA(open('month'), 'month', '2026-10', clock)).period.yoy).toEqual({ from: '2025-10-01', to: '2025-10-31' })
    expect(plan(setA(open('month'), 'month', '2024-02', clock)).period.yoy).toEqual({ from: '2023-02-01', to: '2023-02-28' })
  })

  it('AC-17602.1: 하루 · 한 주로 보면 작년 같은 날들이 없다(null)', () => {
    expect(plan(open('day')).period.yoy).toBeNull()
    expect(plan(open('week')).period.yoy).toBeNull()
  })

  it('AC-17602.2: 보는 쪽 · 비교할 쪽 · 불러올 것은 그대로다', () => {
    const oct = plan(setA(open('month'), 'month', '2026-10', clock))
    expect(oct.period).toMatchObject({ key: 'm2026-10', range: { from: '2026-10-01', to: '2026-10-31' }, prev: { from: '2026-09-01', to: '2026-09-30' }, span: 'month' })
    expect(oct.askPrev).toEqual({ from: '2026-09-01', to: '2026-09-30' })
    expect(oct.want).toEqual(wantOf({ key: 'm2026-10' } as PeriodPick, TODAY))
    expect(oct.choice).toMatchObject({ kind: 'against', of: { kind: 'month', unit: 'day', month: '2026-10' }, base: { from: '2026-09-01', to: '2026-09-30' } })
    expect(oct.base?.period.yoy).toBeNull()
  })

  it('AC-17601.3: 비교할 달을 [작년 같은 달]로 고르면 작년 칸을 따로 붙이지 않는다(이번 달 · 다 찬 달)', () => {
    const year = setRel(open('month'), 'month', 'year', clock)
    expect(yearAgoOf(plan(year).period)).toBeNull()
    expect(yearAgoOf(plan(setA(year, 'month', '2026-10', clock)).period)).toBeNull()
    expect(yearAgoOf(plan(open('month')).period)).toEqual({ from: '2025-12-01', to: '2025-12-11' })
  })
})

describe('AC-17701.6 한 달 보기의 작년 같은 달 읽기(stats-restore)', () => {
  const nov = setA(open('month'), 'month', '2026-11', clock)

  it('AC-17701.6: 다 찬 달 2026-11 ↔ 10월이면 작년 11월(2025-11-01~30)을 두고 기간 · 읽기 · 불러올 범위는 그대로다', () => {
    const p = plan(nov)
    const range = rangeOf(TODAY, p.choice, false)
    expect(range.lastYear).toMatchObject({ from: '2025-11-01', to: '2025-11-30', name: '작년 11월' })
    expect(range.current).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })
    expect(range.previous).toMatchObject({ from: '2026-10-01', to: '2026-10-31', name: '10월' })
    expect(range.load).toEqual({ from: '2026-10-01', to: TODAY })
    expect(p.period).toMatchObject({ key: 'm2026-11', range: { from: '2026-11-01', to: '2026-11-30' }, prev: { from: '2026-10-01', to: '2026-10-31' }, yoy: { from: '2025-11-01', to: '2025-11-30' }, span: 'month' })
    expect(p.askPrev).toEqual({ from: '2026-10-01', to: '2026-10-31' })
  })

  it('AC-17701.6: 덜 찬 이번 달은 작년 같은 날까지다', () => {
    const range = rangeOf(TODAY, plan(open('month')).choice, false)
    expect(range.lastYear).toMatchObject({ from: '2025-12-01', to: '2025-12-11' })
    expect(range.load).toEqual({ from: '2026-11-01', to: TODAY })
  })

  it('AC-17701.6: 비교할 달이 작년 같은 달이거나 하루 · 한 주면 작년 같은 달이 없다', () => {
    const year = setRel(open('month'), 'month', 'year', clock)
    for (const view of [year, setA(year, 'month', '2026-10', clock), open('day'), open('week')]) {
      const p = plan(view)
      expect(p.choice).not.toMatchObject({ year: true })
      expect(rangeOf(TODAY, p.choice, false).lastYear).toBeNull()
    }
  })
})

// ── stats-restore REQ-17704 한 해 + 그래프 칸 ──────────────
// 시안(docs/mockups/stats-restore ④)과 같은 날: 오늘 2026-12-21, 끝난 날(어제) 12-20. 날짜 · 숫자는 모두 지어낸 값이다

describe('REQ-17704 한 해 보기(stats-restore)', () => {
  const YEAR_TODAY = '2026-12-21'
  const yearClock: SpanClock = { today: YEAR_TODAY, open: (day) => weekdayOf(day) !== 7 }
  const year = (view: ViewPick = START_VIEW) => setUnit(view, 'year', yearClock)
  const yearPlan = (view: ViewPick, savedAt: string | null = null) => viewPlan(view, yearClock, savedAt)

  it('AC-17704.1: 단위는 여러 날 · 하루 · 한 주 · 한 달 · 한 해 다섯이고 한 해의 말은 `해`다', () => {
    expect(UNITS.map((one) => one.name)).toEqual(['여러 날', '하루', '한 주', '한 달', '한 해'])
    expect(unitWord('year')).toBe('해')
    expect(SPAN_RELS.year.map((one) => one.name)).toEqual(['작년'])
  })

  it('AC-17704.1: [한 해]를 누르면 끝난 날이 든 해(1/1~끝난 날)이고 비교할 해는 앞 해 같은 월 · 일까지 하나뿐이다', () => {
    const view = year()
    expect(spanPickOf(view, 'year', yearClock)).toEqual({ a: '2026', rel: 'year', b: null })
    const { a, b, cut } = sidesOf(view, 'year', yearClock)
    expect(a).toEqual({ value: '2026', range: { from: '2026-01-01', to: '2026-12-20' }, name: '2026년', long: '2026년' })
    expect(b).toEqual({ value: '2025', range: { from: '2025-01-01', to: '2025-12-20' }, name: '2025년', long: '2025년' })
    expect(cut).toBe(true)
    // 비교할 해는 고를 수 없다(늘 앞 해)
    expect(setB(view, 'year', '2023', yearClock)).toBe(view)
    expect(relValue('year', '2026', 'year', yearClock)).toBe('2025')
  })

  it('AC-17704.2: ◀ ▶는 해 하나씩이고 2020년에서 ◀ · 올해에서 ▶는 막힌다. 다 찬 해는 1/1–12/31이고 비교할 해도 다 찬 앞 해다', () => {
    expect(stepValue('year', '2026', 1, null, yearClock)).toBeNull()
    expect(stepValue('year', '2026', -1, null, yearClock)).toBe('2025')
    expect(stepValue('year', '2020', -1, null, yearClock)).toBeNull()
    expect(stepValue('year', '2020', 1, null, yearClock)).toBe('2021')
    const full = setA(year(), 'year', '2025', yearClock)
    expect(spanPickOf(full, 'year', yearClock)).toEqual({ a: '2025', rel: 'year', b: null })
    const sides = sidesOf(full, 'year', yearClock)
    expect([sides.a.range, sides.b.range, sides.cut]).toEqual([{ from: '2025-01-01', to: '2025-12-31' }, { from: '2024-01-01', to: '2024-12-31' }, false])
    // 윤년이 끼어도 같은 월 · 일까지다(2024-02-29 → 2023-02-28)
    const leap: SpanClock = { today: '2024-03-01', open: () => true }
    expect(sidesOf(setUnit(START_VIEW, 'year', leap), 'year', leap).b.range).toEqual({ from: '2023-01-01', to: '2023-02-28' })
  })

  it('AC-17704.2: 해 고르기 칸은 2020년 ~ 올해이고 보는 해가 눌려 있다', () => {
    const cal = spanCalendar(year(), 'year', 'a', '2026', yearClock)
    expect(cal.rows[0]!.days.map((cell) => cell.text)).toEqual(['2020년', '2021년', '2022년', '2023년', '2024년', '2025년', '2026년'])
    expect(cal.rows[0]!.days.find((cell) => cell.mark === 'a')?.value).toBe('2026')
    expect(cal.rows[0]!.days.every((cell) => !cell.disabled)).toBe(true)
    expect([cal.prev, cal.next]).toEqual([null, null])
  })

  it('AC-17704.7: 한 해 기간은 key custom · span year · 보는 해 · 비교할 해 · prevName `2025년` · yoy null이고 저장본은 custom으로만 찾는다', () => {
    const p = yearPlan(year())
    expect(p.period).toEqual({
      key: 'custom',
      name: '2026년',
      range: { from: '2026-01-01', to: '2026-12-20' },
      prev: { from: '2025-01-01', to: '2025-12-20' },
      prevName: '2025년',
      yoy: null,
      partial: false,
      savedAt: null,
      today: YEAR_TODAY,
      span: 'year',
      grain: 'month',
    })
    expect(p.want).toEqual({ kind: 'custom' })
    expect(p.savedPrev).toBeNull()
    expect(p.askPrev).toEqual({ from: '2025-01-01', to: '2025-12-20' })
    expect(yearAgoOf(p.period)).toBeNull()
    expect(p.base).toMatchObject({ pair: true, want: { kind: 'custom' }, period: { key: 'custom', name: '2025년', range: { from: '2025-01-01', to: '2025-12-20' }, prev: null, span: 'year', grain: 'month' } })
    // 다 찬 해(2025년)도 열쇠는 custom이다
    expect(yearPlan(setA(year(), 'year', '2025', yearClock), 'at').want).toEqual({ kind: 'custom' })
  })

  it('AC-17704.4 · AC-17704.7: 읽기는 보는 해를 앞 해와 견주는 월별 고르기이고(작년 칸 없음) 날 숫자 · 매출은 두 해를 함께 읽는다', () => {
    const { choice, base } = yearPlan(year())
    expect(choice).toEqual({
      kind: 'against',
      of: { kind: 'custom', unit: 'month', from: '2026-01-01', to: '2026-12-20' },
      base: { from: '2025-01-01', to: '2025-12-20', name: '2025년' },
      name: '2026년',
    })
    const range = rangeOf(YEAR_TODAY, choice, false)
    expect(range).toMatchObject({ name: '2026년', bucket: 'month', lastYear: null, previous: { from: '2025-01-01', to: '2025-12-20', name: '2025년' }, load: { from: '2025-01-01', to: YEAR_TODAY } })
    expect(readSpan(range)).toEqual({ from: '2025-01-01', to: '2026-12-20' })
    expect(rangeOf(YEAR_TODAY, base!.choice, false)).toMatchObject({ name: '2025년', bucket: 'month', current: { from: '2025-01-01', to: '2025-12-20' } })
    expect(periodText(yearPlan(year()).period)).toBe('2026년 · 2025년과 비교')
  })
})

describe('REQ-17704 그래프 칸(stats-restore)', () => {
  const YEAR_TODAY = '2026-12-21'
  const gClock: SpanClock = { today: YEAR_TODAY, open: (day) => weekdayOf(day) !== 7 }
  const month = setUnit(START_VIEW, 'month', gClock)
  const nov = setA(month, 'month', '2026-11', gClock)
  const gPlan = (view: ViewPick) => viewPlan(view, gClock, null)
  const bucketOf = (view: ViewPick) => rangeOf(YEAR_TODAY, gPlan(view).choice, false).bucket
  const row = (view: ViewPick) => grainChoices(view)?.map(({ name, on, disabled }) => [name, on, disabled]) ?? null

  it('AC-17704.5: 한 달은 [일별](처음) · [주별]을 고를 수 있고 [월별]은 막힘, 한 해는 [월별]만 눌려 있고 [일별] · [주별]은 막힘, 다른 단위는 줄이 없다', () => {
    expect(row(month)).toEqual([
      ['일별', true, false],
      ['주별', false, false],
      ['월별', false, true],
    ])
    expect(row(setUnit(START_VIEW, 'year', gClock))).toEqual([
      ['일별', false, true],
      ['주별', false, true],
      ['월별', true, false],
    ])
    for (const unit of ['many', 'day', 'week'] as const) expect(row(setUnit(START_VIEW, unit, gClock))).toBeNull()
  })

  it('AC-17704.6: 고른 칸이 period.grain과 매출 · 날 숫자 기간의 칸(bucket)이 되고 비교할 쪽도 같은 칸이다', () => {
    expect(gPlan(month).period.grain).toBe('day')
    expect(bucketOf(month)).toBe('day')
    const weekly = setGrain(nov, 'week')
    expect(graphGrainOf(weekly)).toBe('week')
    const p = gPlan(weekly)
    expect(p.period.grain).toBe('week')
    expect(p.choice).toMatchObject({ of: { kind: 'month', unit: 'week', month: '2026-11' } })
    expect(bucketOf(weekly)).toBe('week')
    expect(p.base?.period.grain).toBe('week')
    expect(rangeOf(YEAR_TODAY, p.base!.choice, false).bucket).toBe('week')
    // 덜 찬 이번 달도 같은 칸이다
    expect(bucketOf(setGrain(month, 'week'))).toBe('week')
    expect(gPlan(setGrain(month, 'week')).choice).toMatchObject({ of: { kind: 'custom', unit: 'week', from: '2026-12-01', to: '2026-12-20' } })
    // 한 해는 늘 월별, 하루 · 한 주 · 여러 날은 지금 규칙(칸을 정하지 않음)
    expect(bucketOf(setUnit(START_VIEW, 'year', gClock))).toBe('month')
    for (const unit of ['day', 'week'] as const) expect(gPlan(setUnit(START_VIEW, unit, gClock)).period.grain).toBeUndefined()
    expect(gPlan(START_VIEW).period.grain).toBeUndefined()
  })

  it('AC-17704.6: 막힌 칸은 고를 수 없고, 단위나 보는 달 · 해를 바꾸면 그 단위의 처음 값으로 돌아간다', () => {
    expect(setGrain(month, 'month')).toBe(month)
    const yearView = setUnit(START_VIEW, 'year', gClock)
    expect(setGrain(yearView, 'day')).toBe(yearView)
    const weekly = setGrain(nov, 'week')
    expect(graphGrainOf(setA(weekly, 'month', '2026-10', gClock))).toBe('day')
    expect(graphGrainOf(setUnit(setUnit(weekly, 'day', gClock), 'month', gClock))).toBe('day')
    // 같은 단위를 다시 누르거나 비교할 달만 바꾸면 그대로다
    expect(graphGrainOf(setUnit(weekly, 'month', gClock))).toBe('week')
    expect(graphGrainOf(setRel(weekly, 'month', 'year', gClock))).toBe('week')
  })
})

// ── stats-restore TASK-14 ⑥ · ⑦ ──────────────────────────

describe('AC-17701.7 윤년 2월 작년 같은 날들은 한 달 보기 · 매출 · 의원 비교가 같다', () => {
  // 오늘 2025-03-10: 2025년 2월은 다 찬 달, 작년 2월은 29일까지 있다
  const LEAP_TODAY = '2025-03-10'
  const leapClock: SpanClock = { today: LEAP_TODAY, open: () => true }
  const feb = setA(setUnit(START_VIEW, 'month', leapClock), 'month', '2025-02', leapClock)

  it('AC-17701.7: 한 달 보기 2025년 2월의 작년 같은 날들은 작년 2월 통째(2/1–2/29)이고, 달 고르기 매출 범위 · 의원 비교(boardPeriod) 범위와 같다', () => {
    const { period } = viewPlan(feb, leapClock, null)
    expect(period.range).toEqual({ from: '2025-02-01', to: '2025-02-28' })
    expect(period.yoy).toEqual({ from: '2024-02-01', to: '2024-02-29' })
    const month = pickRange(LEAP_TODAY, { kind: 'month', unit: 'day', month: '2025-02' }, false)
    expect({ from: month.lastYear!.from, to: month.lastYear!.to }).toEqual(period.yoy)
    expect(boardPeriod({ key: monthPeriodKey('2025-02') } as PeriodPick, { today: LEAP_TODAY, savedAt: null }).yoy).toEqual(period.yoy)
    expect(yearAgoOf(period)).toEqual(period.yoy)
  })

  it('AC-17701.7: 끝나지 않은 달은 작년 그 달 1일 ~ 같은 날까지다(그 날이 없으면 말일)', () => {
    const open: SpanClock = { today: '2028-03-01', open: () => true }
    // 2028-02는 윤달(1–29일, 다 참) → 작년 2월 통째(1–28일)
    expect(viewPlan(setA(setUnit(START_VIEW, 'month', open), 'month', '2028-02', open), open, null).period.yoy).toEqual({ from: '2027-02-01', to: '2027-02-28' })
    const mid: SpanClock = { today: '2025-02-11', open: () => true }
    expect(viewPlan(setUnit(START_VIEW, 'month', mid), mid, null).period.yoy).toEqual({ from: '2024-02-01', to: '2024-02-10' })
  })
})

describe('AC-17704.1 오늘 진료 끝이면 한 해 보기의 끝난 날은 오늘이다', () => {
  const openAll = () => true

  it('AC-17704.1: 1월 1일 진료를 마치면 [한 해]는 올해(1/1–1/1)이고 비교할 해는 작년 같은 날까지다', () => {
    const done: SpanClock = { today: '2027-01-01', open: openAll, done: true }
    const view = setUnit(START_VIEW, 'year', done)
    expect(spanPickOf(view, 'year', done).a).toBe('2027')
    const { a, b, cut } = sidesOf(view, 'year', done)
    expect([a.range, b.range, cut]).toEqual([{ from: '2027-01-01', to: '2027-01-01' }, { from: '2026-01-01', to: '2026-01-01' }, true])
    expect(viewPlan(view, done, null).period.range).toEqual({ from: '2027-01-01', to: '2027-01-01' })
    // 앞 해에서 ▶로 올해에 올 수 있고, 해 고르기 칸에도 올해가 있다
    expect(stepValue('year', '2026', 1, null, done)).toBe('2027')
    expect(spanCalendar(view, 'year', 'a', '2027', done).rows[0]!.days.at(-1)?.value).toBe('2027')
    // 진료가 아직 안 끝났으면 지금처럼 어제(작년 12/31)가 든 해다
    const notYet: SpanClock = { today: '2027-01-01', open: openAll }
    expect(spanPickOf(setUnit(START_VIEW, 'year', notYet), 'year', notYet).a).toBe('2026')
    expect(stepValue('year', '2026', 1, null, notYet)).toBeNull()
  })

  it('AC-17704.1: 12월 31일 진료를 마치면 보는 해는 다 찬 해(1/1–12/31)이고 비교할 해도 다 찬 앞 해다', () => {
    const done: SpanClock = { today: '2026-12-31', open: openAll, done: true }
    const { a, b, cut } = sidesOf(setUnit(START_VIEW, 'year', done), 'year', done)
    expect([a.range, b.range, cut]).toEqual([{ from: '2026-01-01', to: '2026-12-31' }, { from: '2025-01-01', to: '2025-12-31' }, false])
  })

  it('AC-17704.1: 오늘 진료 끝이어도 하루 · 한 주 · 한 달은 지금처럼 어제까지다', () => {
    const done: SpanClock = { today: '2026-12-21', open: openAll, done: true }
    expect(spanPickOf(setUnit(START_VIEW, 'day', done), 'day', done).a).toBe('2026-12-20')
    expect(sidesOf(setUnit(START_VIEW, 'month', done), 'month', done).a.range).toEqual({ from: '2026-12-01', to: '2026-12-20' })
    expect(stepValue('day', '2026-12-20', 1, null, done)).toBeNull()
  })
})
