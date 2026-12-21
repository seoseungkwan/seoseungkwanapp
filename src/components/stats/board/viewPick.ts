import { addDays, addMonths, addMonthsToDay, compareYmd, diffDays, monthOf, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { SnapshotWant } from '@/types/snapshot'
import type { BoardGrain, BoardPeriod } from '@/types/statsBoard'
import { waitText } from '../loadPlan'
import { FIRST_DAY, type PickUnit, type StatsChoice, type StatsView } from '../periodPick'
import type { ClinicHours } from './collect'
import { boardPeriod, DEFAULT_PICK, josa, monthPeriodKey, rangeText, statsChoiceOf, wantOf, type PeriodPick } from './periods'
import { monthYearAgo, yearAgoOf } from './yearAgo'

// 얼마씩 볼지(여러 날 · 하루 · 한 주 · 한 달)와 비교할 쪽 고르기(spec stats-compare REQ-12601 ~ 12604, design.md §4).
// 순수 모듈이다. 날짜 규칙 · 이름 · 안내 글은 시안(docs/mockups/stats-compare)의 move · relV · sides · notes 그대로다.
// 하루 값은 'YYYY-MM-DD', 한 주 값은 그 주 월요일, 한 달 값은 'YYYY-MM'. 오늘은 고를 수 없다(어제까지)
// 한 해(stats-restore REQ-17704, design.md §5): 값은 'YYYY', 보는 해 = 그 해 1/1 ~ 끝난 날(어제), 비교할 해는 늘 앞 해 같은 월 · 일까지 하나뿐([작년]).
// 그래프 칸(AC-17704.5): 한 달은 일별(처음) · 주별, 한 해는 월별뿐 — 보기 계획의 period.grain · 고르기 칸(StatsRange.bucket)이 된다

export type SpanUnit = 'day' | 'week' | 'month' | 'year'
export type ViewUnit = 'many' | SpanUnit
export type SpanRel = 'prev' | 'week' | 'year' // 'week'(지난주 같은 요일)는 하루만
export type Side = 'a' | 'b'
/** a = 보는 쪽, rel = 눌린 빠른 고르기(직접 골랐으면 null), b = 직접 고른 비교할 쪽(rel이 있으면 null) */
export type SpanPick = { a: string; rel: SpanRel | null; b: string | null }
/** 단위마다 고른 값을 따로 기억한다(AC-12601.6). null = 아직 안 눌러 본 단위. grain = 한 달 보기에서 고른 그래프 칸(없으면 처음 값 일별) */
export type ViewPick = { unit: ViewUnit; pick: PeriodPick; cmp: 'prev' | 'year'; grain?: BoardGrain } & Record<SpanUnit, SpanPick | null>
/** open = 진료하는 날인지(쉰 날이면 거짓, openDays). done = 오늘 진료 끝(오늘이 덮임) — 한 해 보기의 끝난 날이 오늘이다(stats-restore AC-17704.1) */
export type SpanClock = { today: string; open(day: string): boolean; done?: boolean }

export const UNITS: readonly { unit: ViewUnit; name: string; word: string }[] = [
  { unit: 'many', name: '여러 날', word: '기간' },
  { unit: 'day', name: '하루', word: '날' },
  { unit: 'week', name: '한 주', word: '주' },
  { unit: 'month', name: '한 달', word: '달' },
  { unit: 'year', name: '한 해', word: '해' },
]
export const unitWord = (unit: ViewUnit): string => UNITS.find((one) => one.unit === unit)!.word
export const MANY_RELS: readonly { cmp: 'prev' | 'year'; name: string }[] = [
  { cmp: 'prev', name: '바로 앞' },
  { cmp: 'year', name: '작년 같은 때' },
]
export const SPAN_RELS: Record<SpanUnit, readonly { rel: SpanRel; name: string }[]> = {
  day: [
    { rel: 'prev', name: '전날' },
    { rel: 'week', name: '지난주 같은 요일' },
    { rel: 'year', name: '작년 같은 요일' },
  ],
  week: [
    { rel: 'prev', name: '지난주' },
    { rel: 'year', name: '작년 같은 주' },
  ],
  month: [
    { rel: 'prev', name: '지난달' },
    { rel: 'year', name: '작년 같은 달' },
  ],
  year: [{ rel: 'year', name: '작년' }], // 비교할 해는 앞 해 하나뿐(AC-17704.1)
}
const START_REL: Record<SpanUnit, SpanRel> = { day: 'week', week: 'prev', month: 'prev', year: 'year' }
const LAST_YEAR = '작년 같은 때'
const YEAR_DAYS = 364 // 같은 요일이 되게 52주
const WEEKDAY = ['', '월', '화', '수', '목', '금', '토', '일']

const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const sameSpan = (a: DateRange, b: DateRange | null) => b !== null && a.from === b.from && a.to === b.to

// ── 쉰 날(AC-12602.1) ────────────────────────────────────

type SavedDay = { day: string; totals: { patients: number } }

/**
 * 날마다 저장된 숫자가 있는 범위(첫 저장 날 ~ 마지막 저장 날) 안에서는 환자가 있는 날만 진료한 날이다.
 * 그 밖의 날과, 저장된 줄이 한 달 내내 없는 달(아직 안 불러온 달)은 병원 정보 진료시간의 요일로 본다(모르면 일요일만 쉰다)
 */
export function openDays(rows: readonly SavedDay[], hours: ClinicHours | null): (day: string) => boolean {
  const days = rows.map((row) => row.day).sort(compareYmd)
  const first = days[0] ?? null
  const last = days.at(-1) ?? null
  const months = new Set(days.map(monthOf))
  const worked = new Set(rows.filter((row) => row.totals.patients > 0).map((row) => row.day))
  return (day) => {
    const known = first !== null && last !== null && compareYmd(day, first) >= 0 && compareYmd(day, last) <= 0 && months.has(monthOf(day))
    if (known) return worked.has(day)
    const weekday = weekdayOf(day)
    return hours === null ? weekday !== 7 : (hours[weekday - 1] ?? null) !== null
  }
}

// ── 값 하나(하루 · 주 · 달) ────────────────────────────────

const yesterdayOf = (clock: Pick<SpanClock, 'today'>) => addDays(clock.today, -1)
/** 고를 수 있는 끝 날: 한 해는 끝난 날(오늘 진료 끝이면 오늘, AC-17704.1), 하루 · 한 주 · 한 달은 어제 */
const lastOf = (unit: SpanUnit, clock: SpanClock) => (unit === 'year' && clock.done === true ? clock.today : yesterdayOf(clock))
const firstDayOf = (unit: SpanUnit, value: string) => (unit === 'month' ? `${value}-01` : unit === 'year' ? `${value}-01-01` : value)
const wholeOf = (unit: SpanUnit, value: string): DateRange =>
  unit === 'month' ? monthRange(value) : unit === 'year' ? { from: `${value}-01-01`, to: `${value}-12-31` } : { from: value, to: unit === 'week' ? addDays(value, 6) : value }
const shift = (unit: SpanUnit, value: string, n: number) =>
  unit === 'month' ? addMonths(value, n) : unit === 'year' ? addMonths(`${value}-01`, 12 * n).slice(0, 4) : addDays(value, unit === 'week' ? 7 * n : n)
/** 고를 수 있는 범위 안인지(첫날이 2020년 1월 1일 ~ 어제, 한 해는 끝난 날). 쉰 날은 따로 본다 */
function inReach(unit: SpanUnit, value: string, clock: SpanClock): boolean {
  const first = firstDayOf(unit, value)
  return compareYmd(first, FIRST_DAY) >= 0 && compareYmd(first, lastOf(unit, clock)) <= 0
}
const pickable = (unit: SpanUnit, value: string, clock: SpanClock) => inReach(unit, value, clock) && (unit !== 'day' || clock.open(value))

/** ◀ ▶ 한 칸(AC-12602.2). 하루는 쉰 날을, 비교할 쪽은 보는 쪽(not)을 건너뛴다. 갈 곳이 없으면 null */
export function stepValue(unit: SpanUnit, value: string, dir: -1 | 1, not: string | null, clock: SpanClock): string | null {
  for (let next = shift(unit, value, dir); inReach(unit, next, clock); next = shift(unit, next, dir)) {
    if (next !== not && pickable(unit, next, clock)) return next
  }
  return null
}

/** 빠른 고르기의 값(AC-12601.7). 2020년 1월 1일보다 앞이면 null(단추를 막는다). 같은 요일이 쉰 날일 수는 있다 */
export function relValue(unit: SpanUnit, a: string, rel: SpanRel, clock: SpanClock): string | null {
  // 비교할 해는 늘 앞 해다(2020년도 2019년 — 해 고르기 yearPickRange와 같다, AC-17704.1)
  if (unit === 'year') return shift('year', a, -1)
  if (unit === 'day' && rel === 'prev') return stepValue('day', a, -1, null, clock)
  const value = unit === 'month' ? addMonths(a, rel === 'year' ? -12 : -1) : addDays(a, rel === 'year' ? -YEAR_DAYS : -7)
  return inReach(unit, value, clock) ? value : null
}

// 첫째 빠른 고르기부터 되는 것, 하나도 안 되면(가장 앞 값) 바로 뒤 값
function withRel(unit: SpanUnit, a: string, clock: SpanClock): SpanPick {
  const rel = SPAN_RELS[unit].find((one) => relValue(unit, a, one.rel, clock) !== null)?.rel ?? null
  return { a, rel, b: rel === null ? (stepValue(unit, a, 1, null, clock) ?? a) : null }
}
const bOf = (unit: SpanUnit, pick: SpanPick, clock: SpanClock): string => (pick.rel === null ? null : relValue(unit, pick.a, pick.rel, clock)) ?? pick.b ?? pick.a

// ── 상태 바꾸기(REQ-12601) ───────────────────────────────

/** 통계 탭을 처음 열 때(AC-12601.1): 지금처럼 여러 날 · 최근 30일 · 바로 앞 */
export const START_VIEW: ViewPick = { unit: 'many', pick: DEFAULT_PICK, cmp: 'prev', day: null, week: null, month: null, year: null }

function startPick(unit: SpanUnit, clock: SpanClock): SpanPick {
  const yesterday = yesterdayOf(clock)
  const a =
    unit === 'year'
      ? lastOf('year', clock).slice(0, 4)
      : unit === 'month'
        ? monthOf(yesterday)
        : unit === 'week'
          ? weekStartOf(yesterday)
          : clock.open(yesterday)
            ? yesterday
            : (stepValue('day', yesterday, -1, null, clock) ?? yesterday)
  const rel = START_REL[unit]
  return relValue(unit, a, rel, clock) === null ? withRel(unit, a, clock) : { a, rel, b: null }
}

export const spanPickOf = (view: ViewPick, unit: SpanUnit, clock: SpanClock): SpanPick => view[unit] ?? startPick(unit, clock)
export const sideValue = (view: ViewPick, unit: SpanUnit, side: Side, clock: SpanClock): string => {
  const pick = spanPickOf(view, unit, clock)
  return side === 'a' ? pick.a : bOf(unit, pick, clock)
}

// 그래프 칸을 처음 값으로(AC-17704.6: 단위나 보는 달 · 해를 바꾸면)
function freshGrain(view: ViewPick): ViewPick {
  if (view.grain === undefined) return view
  const next = { ...view }
  delete next.grain
  return next
}

export function setUnit(view: ViewPick, unit: ViewUnit, clock: SpanClock): ViewPick {
  const next = unit === view.unit ? view : freshGrain(view)
  return unit === 'many' ? { ...next, unit } : { ...next, unit, [unit]: spanPickOf(view, unit, clock) }
}
export const setMany = (view: ViewPick, pick: PeriodPick): ViewPick => ({ ...freshGrain(view), unit: 'many', pick })
export const setCmp = (view: ViewPick, cmp: ViewPick['cmp']): ViewPick => ({ ...view, cmp })

/** 보는 쪽 옮기기(AC-12601.3 · AC-12601.4): 빠른 고르기가 눌려 있으면 따라 옮기고, 직접 골랐으면 그대로. 두 쪽이 같아지면 첫째 빠른 고르기 */
export function setA(view: ViewPick, unit: SpanUnit, value: string, clock: SpanClock): ViewPick {
  const now = spanPickOf(view, unit, clock)
  const next = freshGrain(view)
  if (now.rel !== null && relValue(unit, value, now.rel, clock) !== null) return { ...next, [unit]: { a: value, rel: now.rel, b: null } }
  const b = bOf(unit, now, clock)
  return { ...next, [unit]: b === value ? withRel(unit, value, clock) : { a: value, rel: null, b } }
}

/** 비교할 쪽 고르기(AC-12601.5): 빠른 고르기와 같은 값이면 그 단추가 눌린다. 비교할 해는 늘 앞 해라 고르지 않는다(AC-17704.1) */
export function setB(view: ViewPick, unit: SpanUnit, value: string, clock: SpanClock): ViewPick {
  const { a } = spanPickOf(view, unit, clock)
  if (value === a || unit === 'year') return view
  const rel = SPAN_RELS[unit].find((one) => relValue(unit, a, one.rel, clock) === value)?.rel ?? null
  return { ...view, [unit]: { a, rel, b: rel === null ? value : null } }
}

export function setRel(view: ViewPick, unit: SpanUnit, rel: SpanRel, clock: SpanClock): ViewPick {
  const { a } = spanPickOf(view, unit, clock)
  return relValue(unit, a, rel, clock) === null ? view : { ...view, [unit]: { a, rel, b: null } }
}

// ── 두 쪽의 날 · 이름(AC-12602.3 ~ 5) ─────────────────────

/** name = 꼬리표 · 막대 이름, long = 날짜 단추 글 */
export type SpanSide = { value: string; range: DateRange; name: string; long: string }
/** cut = 아직 안 온 날이 든 쪽이 있어 두 쪽 모두 같은 날 수까지만 셈 */
export type SpanSides = { a: SpanSide; b: SpanSide; cut: boolean }

export function sidesOf(view: ViewPick, unit: SpanUnit, clock: SpanClock): SpanSides {
  const yesterday = yesterdayOf(clock)
  const values = { a: sideValue(view, unit, 'a', clock), b: sideValue(view, unit, 'b', clock) }
  if (unit === 'year') return yearSides(values.a, values.b, lastOf('year', clock))
  const whole = { a: wholeOf(unit, values.a), b: wholeOf(unit, values.b) }
  const cut = unit !== 'day' && (compareYmd(whole.a.to, yesterday) > 0 || compareYmd(whole.b.to, yesterday) > 0)
  const more = (span: DateRange) => diffDays(span.from, earlier(span.to, yesterday))
  const days = Math.min(more(whole.a), more(whole.b))
  const sideOf = (side: Side): SpanSide => {
    const value = values[side]
    const range = cut ? { from: whole[side].from, to: earlier(addDays(whole[side].from, days), whole[side].to) } : whole[side]
    const year = value.slice(0, 4) === clock.today.slice(0, 4) ? '' : `${value.slice(0, 4)}년 `
    if (unit === 'day') {
      const name = `${year}${rangeText(range)}`
      return { value, range, name, long: name }
    }
    if (unit === 'week') return { value, range, name: `${year}${shortDay(value)} 주`, long: `${year}${rangeText(range)} 주` }
    const name = `${year}${Number(value.slice(5))}월`
    return { value, range, name, long: cut ? `${name} (${monthDays(range)})` : name }
  }
  return { a: sideOf('a'), b: sideOf('b'), cut }
}
const shortDay = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8))}`
const monthDays = ({ from, to }: DateRange) => (from === to ? '1일' : `1–${Number(to.slice(8))}일`)
const yearName = (year: string) => `${Number(year)}년`

// 한 해: 보는 해 1/1 ~ 끝난 날(어제, 오늘 진료 끝이면 오늘), 비교할 해는 같은 월 · 일까지(2-29 → 2-28, AC-17704.1). 이름 = 해(날짜는 기간 칸이 따로 적는다)
function yearSides(a: string, b: string, last: string): SpanSides {
  const whole = wholeOf('year', a)
  const cut = compareYmd(whole.to, last) > 0
  const range = { from: whole.from, to: cut ? last : whole.to }
  const before = { from: `${b}-01-01`, to: cut ? addMonthsToDay(range.to, (Number(b) - Number(a)) * 12) : `${b}-12-31` }
  const side = (value: string, span: DateRange): SpanSide => ({ value, range: span, name: yearName(value), long: yearName(value) })
  return { a: side(a, range), b: side(b, before), cut }
}

// ── 화면 · 훅이 쓸 계획 ───────────────────────────────────

/**
 * 비교할 쪽. period = 그 기간을 보는 쪽으로 둔 기간(비교 없음), choice = 그 날들만 읽는 고르기, want = 저장본에서 찾을 열쇠.
 * pair = 카드마다 나란히(하루 · 한 주 · 한 달). 거짓이면 합계의 비교 칸만 바꾼다(여러 날 · 작년 같은 때)
 */
export type ViewBase = { pair: boolean; period: BoardPeriod; choice: StatsView; want: SnapshotWant }
/**
 * askPrev = Worker에 합계를 물을 때 견줄 날들, savedPrev = 저장본 합계가 견준 날들.
 * period.prev(고른 상대)와 다르면 합계의 비교 칸을 바꿔 끼운다(rebaseTotals, design.md §7)
 */
export type ViewPlan = {
  unit: ViewUnit
  choice: StatsView
  want: SnapshotWant
  period: BoardPeriod
  askPrev: DateRange | null
  savedPrev: DateRange | null
  sides: SpanSides | null
  base: ViewBase | null
}

/** 여러 날에서 비교 상대를 고를 수 있는지: 최근 12달 · 올해 누적은 늘 작년이라 단추가 없다(AC-12603.2) */
export const hasManyRels = (pick: PeriodPick) => pick.key !== 'q12m' && pick.key !== 'ytd'
/** 작년 같은 때를 고를 수 있는지(작년과 겹치는 직접 고르기 · 2020년보다 앞이면 안 됨) */
export function canYear(pick: PeriodPick, today: string): boolean {
  const { yoy } = boardPeriod(pick, { today, savedAt: null })
  return yoy !== null && compareYmd(yoy.from, FIRST_DAY) >= 0
}
/** 실제로 견주는 상대: 작년을 눌렀어도 작년이 안 되는 기간이면 바로 앞이다 */
export const cmpOf = (view: ViewPick, today: string): ViewPick['cmp'] => (view.cmp === 'year' && hasManyRels(view.pick) && canYear(view.pick, today) ? 'year' : 'prev')

// ── 그래프 칸(AC-17704.5 · AC-17704.6) ─────────────────────

export const GRAINS: readonly { grain: BoardGrain; name: string }[] = [
  { grain: 'day', name: '일별' },
  { grain: 'week', name: '주별' },
  { grain: 'month', name: '월별' },
]

/** 보는 단위의 그래프 칸: 한 달은 고른 칸(처음 일별), 한 해는 월별, 그 밖(여러 날 · 하루 · 한 주)은 null(지금 규칙 · 줄 없음) */
export function graphGrainOf(view: ViewPick): BoardGrain | null {
  if (view.unit === 'year') return 'month'
  if (view.unit === 'month') return view.grain === 'week' ? 'week' : 'day'
  return null
}
// 고를 수 있는 칸: 한 달은 일별 · 주별, 한 해는 월별(늘 눌림)
const canGrain = (view: ViewPick, grain: BoardGrain) => (view.unit === 'month' ? grain !== 'month' : view.unit === 'year' && grain === 'month')

/** 그래프 칸 줄 단추(한 달 · 한 해만, 그 밖은 null) */
export function grainChoices(view: ViewPick): { grain: BoardGrain; name: string; on: boolean; disabled: boolean }[] | null {
  const now = graphGrainOf(view)
  if (now === null) return null
  return GRAINS.map(({ grain, name }) => ({ grain, name, on: grain === now, disabled: !canGrain(view, grain) }))
}

/** 그래프 칸 고르기: 한 달의 일별 · 주별만 바뀐다(막힌 칸 · 한 해는 그대로) */
export function setGrain(view: ViewPick, grain: BoardGrain): ViewPick {
  return view.unit === 'month' && canGrain(view, grain) && graphGrainOf(view) !== grain ? { ...view, grain } : view
}

const customOf = ({ from, to }: DateRange, unit: PickUnit = 'day'): StatsChoice => ({ kind: 'custom', unit, from, to })
const baseOf = (
  name: string,
  span: DateRange,
  today: string,
  more: Pick<ViewBase, 'pair' | 'want'> & { key: BoardPeriod['key']; unit?: SpanUnit; grain?: BoardGrain },
): ViewBase => ({
  pair: more.pair,
  want: more.want,
  choice: { kind: 'against', of: customOf(span, more.grain ?? 'day'), base: { ...span, name }, name },
  period: {
    key: more.key,
    name,
    range: span,
    prev: null,
    prevName: '',
    yoy: null,
    partial: false,
    savedAt: null,
    today,
    ...(more.unit === undefined ? {} : { span: more.unit }),
    ...(more.grain === undefined ? {} : { grain: more.grain }),
  },
})

function manyPlan(view: ViewPick, today: string, savedAt: string | null): ViewPlan {
  const natural = boardPeriod(view.pick, { today, savedAt })
  const of = statsChoiceOf(view.pick, today)
  const plain: ViewPlan = { unit: 'many', choice: of, want: wantOf(view.pick, today), period: natural, askPrev: natural.prev, savedPrev: natural.prev, sides: null, base: null }
  if (cmpOf(view, today) === 'prev' || natural.yoy === null) return plain
  const prev = natural.yoy
  return {
    ...plain,
    choice: { kind: 'against', of, base: { ...prev, name: LAST_YEAR } },
    period: { ...natural, prev, prevName: LAST_YEAR, vs: 'year' },
    base: baseOf(LAST_YEAR, prev, today, { pair: false, want: { kind: 'custom' }, key: 'custom' }),
  }
}

// 그 달을 통째(이번 달은 어제까지)로 보는 것과 같은 날이면 저장본 달이다(AC-12602.6)
function monthKeyed(side: SpanSide, today: string): { key: BoardPeriod['key']; want: SnapshotWant; prev: DateRange | null } | null {
  const pick = { key: monthPeriodKey(side.value) } as PeriodPick
  const natural = boardPeriod(pick, { today, savedAt: null })
  return sameSpan(side.range, natural.range) ? { key: pick.key, want: wantOf(pick, today), prev: natural.prev } : null
}

function spanPlan(view: ViewPick, unit: SpanUnit, clock: SpanClock, savedAt: string | null): ViewPlan {
  const { today } = clock
  const sides = sidesOf(view, unit, clock)
  const { a, b } = sides
  const keyed = unit === 'month' ? { a: monthKeyed(a, today), b: monthKeyed(b, today) } : { a: null, b: null }
  // 그래프 칸(AC-17704.6): 한 달 · 한 해면 고른 칸이 period.grain과 고르기 칸(StatsRange.bucket)이다. 하루 · 한 주는 지금 규칙(정하지 않음)
  const grain = graphGrainOf({ ...view, unit })
  const bucket: PickUnit = grain ?? 'day'
  // 다 찬 달은 달 고르기 그대로 불러온다 → [이 기간 불러오기]가 그 달 저장본도 새로 남긴다. 한 해는 저장본 '해' 열쇠가 없어 늘 그 날들이다(AC-17704.7)
  const of: StatsChoice =
    unit === 'month' && sameSpan(a.range, monthRange(a.value)) ? { kind: 'month', unit: grain === 'week' ? 'week' : 'day', month: a.value } : customOf(a.range, bucket)
  // 한 달이면 작년 같은 날들도 둔다 — 처방 골라 보기 표가 바로 앞과 함께 견준다(rx-pick-yoy AC-17602.1). 다른 카드는 cmp 'yoy'일 때만 쓴다.
  // 한 해는 비교할 해가 이미 작년이라 yoy가 없다(AC-17704.7)
  const period: BoardPeriod = {
    key: keyed.a?.key ?? 'custom',
    name: a.name,
    range: a.range,
    prev: b.range,
    prevName: b.name,
    yoy: unit === 'month' ? monthYearAgo(a.range) : null,
    partial: false,
    savedAt,
    today,
    span: unit,
    ...(grain === null ? {} : { grain }),
  }
  // 비교할 달이 작년 같은 달이 아니면 작년 같은 달 매출 · 날 숫자도 읽는다 — 위 칸 · 3 · 42가 두 비교를 함께 본다(stats-restore AC-17701.6)
  const year = yearAgoOf(period) !== null
  return {
    unit,
    choice: { kind: 'against', of, base: { ...b.range, name: b.name }, name: a.name, ...(year ? { year: true as const } : {}) },
    want: keyed.a?.want ?? { kind: 'custom' },
    period,
    askPrev: b.range,
    savedPrev: keyed.a?.prev ?? null,
    sides,
    base: baseOf(b.name, b.range, today, { pair: true, want: keyed.b?.want ?? { kind: 'custom' }, key: keyed.b?.key ?? 'custom', unit, ...(grain === null ? {} : { grain }) }),
  }
}

export function viewPlan(view: ViewPick, clock: SpanClock, savedAt: string | null): ViewPlan {
  return view.unit === 'many' ? manyPlan(view, clock.today, savedAt) : spanPlan(view, view.unit, clock, savedAt)
}

// ── 달력(AC-12603.3) ─────────────────────────────────────

/** off = 흐리게(쉰 날 · 아직 안 온 날), out = 그 달이 아닌 날, mark = 보는 쪽(a) · 비교할 쪽(b) */
export type CalCell = { value: string; text: string; label: string; disabled: boolean; mark: Side | null; off: boolean; out: boolean }
/** 한 주로 볼 때는 줄 하나(week)가 단추이고 날은 글이다 */
export type CalRow = { week: CalCell | null; days: CalCell[] }
/** prev · next = 앞뒤로 넘긴 달('YYYY-MM', 한 달 고르기는 열두 달씩). 못 넘기면 null */
export type SpanCalendar = { title: string; prev: string | null; next: string | null; rows: CalRow[] }

/** 달력을 처음 열 때 보일 달 */
export const calendarMonth = (view: ViewPick, unit: SpanUnit, side: Side, clock: SpanClock): string => sideValue(view, unit, side, clock).slice(0, 7)

export function spanCalendar(view: ViewPick, unit: SpanUnit, side: Side, shown: string, clock: SpanClock): SpanCalendar {
  const a = sideValue(view, unit, 'a', clock)
  const b = sideValue(view, unit, 'b', clock)
  const cell = (value: string, text: string, label: string, look: { off?: boolean; out?: boolean } = {}): CalCell => ({
    value,
    text,
    label,
    disabled: !pickable(unit, value, clock) || (side === 'b' && value === a),
    mark: value === a ? 'a' : value === b ? 'b' : null,
    off: look.off ?? false,
    out: look.out ?? false,
  })
  const year = shown.slice(0, 4)
  const first = monthOf(FIRST_DAY)
  const last = monthOf(lastOf(unit, clock))
  // 한 해: 2020년 ~ 올해(끝난 날이 든 해) 칸 하나씩, 넘기기 없음(AC-17704.2)
  if (unit === 'year') {
    const count = Number(last.slice(0, 4)) - Number(first.slice(0, 4)) + 1
    const years = Array.from({ length: count }, (_, i) => String(Number(first.slice(0, 4)) + i))
    return { title: `${yearName(years[0]!)} – ${yearName(years.at(-1)!)}`, prev: null, next: null, rows: [{ week: null, days: years.map((value) => cell(value, yearName(value), yearName(value))) }] }
  }
  const nav = (n: number) => {
    const to = addMonths(shown, n)
    const reach = unit === 'month' ? to.slice(0, 4) >= first.slice(0, 4) && to.slice(0, 4) <= last.slice(0, 4) : to >= first && to <= last
    return reach ? to : null
  }
  if (unit === 'month') {
    const days = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map((value, i) => cell(value, `${i + 1}월`, `${year}년 ${i + 1}월`))
    return { title: `${year}년`, prev: nav(-12), next: nav(12), rows: [{ week: null, days }] }
  }
  const rows: CalRow[] = []
  const month = monthRange(shown)
  const yesterday = yesterdayOf(clock)
  for (let week = weekStartOf(month.from); compareYmd(week, month.to) <= 0; week = addDays(week, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((day) => {
      const look = { off: compareYmd(day, yesterday) > 0 || !clock.open(day), out: monthOf(day) !== shown }
      const text = String(Number(day.slice(8)))
      return unit === 'day' ? cell(day, text, rangeText({ from: day, to: day }), look) : { value: day, text, label: '', disabled: true, mark: null, ...look }
    })
    rows.push({ week: unit === 'week' ? cell(week, '', `${shortDay(week)} 주`) : null, days })
  }
  return { title: `${year}년 ${Number(shown.slice(5))}월`, prev: nav(-1), next: nav(1), rows }
}

// ── 안내 줄(REQ-12604) ───────────────────────────────────

/** 글 안 '[이 기간 불러오기]'는 화면이 굵게 쓴다 */
export type ViewNote = { tone: 'warn' | 'info'; text: string }
export type NotesInput = {
  plan: ViewPlan
  /** settled = 두 쪽 답을 다 받음. now · cmp = 보는 쪽 · 비교할 쪽 합계가 있음 */
  reach: { settled: boolean; now: boolean; cmp: boolean }
  /** load = 이 컴퓨터에서 불러올 수 있음 · merge = 의사랑(엑셀을 합침) · away = 둘 다 아님(안 불러온 컴퓨터 · 보는 중) */
  source: 'load' | 'merge' | 'away'
  far: boolean // 두 쪽을 한 번에 읽을 수 없게 멂
  closed: boolean // 비교할 날이 쉰 날
  worked: { a: number; b: number } // 쪽마다 진료한 날 수
  cards: { all: number; empty: number } // 지금 탭 카드 수 · 그 가운데 빈 카드
}

/** [이 기간 불러오기]를 파란 단추로 할지(AC-12603.4): 두 쪽 가운데 이 창에 없는 쪽이 있음 */
export function needsLoad({ plan, reach, source, closed }: Pick<NotesInput, 'plan' | 'reach' | 'source' | 'closed'>): boolean {
  return plan.base !== null && source === 'load' && reach.settled && (!reach.now || (!reach.cmp && !closed))
}

export function viewNotes(input: NotesInput): ViewNote[] {
  const { plan, reach, source, far, closed, worked, cards } = input
  const { unit, base, sides } = plan
  if (base === null) return []
  const word = unitWord(unit)
  const missing = !reach.now ? '보는' : !reach.cmp && !closed ? '비교할' : null
  const notes: ViewNote[] = []
  const warn = (text: string) => notes.push({ tone: 'warn', text })
  const info = (text: string) => notes.push({ tone: 'info', text })
  const the = `${missing} ${word}${josa(word, '은')}`
  if (reach.settled && missing !== null && far && source === 'load') warn(`비교할 ${word}${josa(word, '이')} 2년 넘게 떨어져 있어서 날마다 저장된 숫자만 비교해요.`)
  else if (reach.settled && missing !== null && source === 'load') {
    const from = `${monthOf(earlier(plan.period.range.from, base.period.range.from))}-01`
    warn(`${the} 아직 이 창에 없어요. [이 기간 불러오기]를 누르면 나머지 비교까지 다 보여요 (${waitText(diffDays(from, plan.period.today) + 1)}).`)
  } else if (reach.settled && missing !== null && source === 'merge') warn(`${the} 이 창에서 합친 엑셀에 없어요. 엑셀을 더 넣어 합치면 나머지 비교까지 보여요.`)
  if (sides?.cut === true && unit === 'week') {
    const { from, to } = plan.period.range
    info(`이번 주는 아직 안 끝나서 두 주 모두 ${from === to ? '월요일' : `월~${WEEKDAY[weekdayOf(to)]}`}만 세요.`)
  }
  if (sides?.cut === true && unit === 'month') {
    const { from, to } = plan.period.range
    info(`이번 달은 아직 안 끝나서 두 달 모두 ${from === to ? '1일' : `1~${Number(to.slice(8))}일`}만 세요.`)
  }
  if (reach.settled && source === 'away') {
    const LOAD = '비트 컴퓨터에서 [이 기간 불러오기]를 누르면 다 보여요.'
    if (missing === '비교할') warn(`비교할 ${word}${josa(word, '은')} 날마다 저장된 숫자만 있어서 비교 없이 보이는 카드가 있어요. ${LOAD}`)
    else if (missing === '보는' && cards.empty > 0) warn(`이 컴퓨터에는 날마다 저장된 숫자만 있어서 이 탭 카드 ${cards.all}개 가운데 ${cards.empty}개는 비어 있어요. ${LOAD}`)
  }
  if (unit === 'day' && closed) warn(`${plan.period.prevName}${josa(plan.period.prevName, '은')} 쉰 날이라 비교할 숫자가 없어요. 다른 날을 골라 주세요.`)
  if ((unit === 'week' || unit === 'month') && worked.a > 0 && worked.b > 0 && worked.a !== worked.b) {
    const { name, prevName } = plan.period
    info(`진료한 날이 ${prevName}${josa(prevName, '은')} ${worked.b}일, ${name}${josa(name, '은')} ${worked.a}일로 달라요.`)
  }
  return notes
}
