import { addDays, eachDay, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { BoardGrain, ItemId, Viz } from '@/types/statsBoard'
import { fmtValue, NONE } from './format'

// 그림 짝짓기(spec stats-compare REQ-12609, design.md §8): 보는 쪽 그림에 비교할 쪽 값을 같은 자리로 얹는다. 순수 모듈이다.
// 막대는 이름끼리 맞추고, 날마다 막대(c2 · c19)만 두 쪽 날짜가 달라 첫날부터 센 자리로 맞춘다(요일 · 7일씩 · 하루).
// 얹을 수 없는 그림(표 · 시간표 · 도넛 · 특수 부품)과 모양이 다른 두 그림은 보는 쪽 그대로 둔다

type Of<K extends Viz['kind']> = Extract<Viz, { kind: K }>
type Cells = readonly (number | null)[]
export type Span = 'day' | 'week' | 'month'
/**
 * 두 쪽 이름 · 기간. total = 비교할 쪽 큰 숫자(c19 하루의 위 줄), 모르면 null.
 * grain = 한 달 보기에서 고른 그래프 칸(stats-restore AC-17704.6 — 매출 추이 c2 막대가 이미 그 칸이다). 없으면(의원 비교 · 칸을 정하지 않은 보기) 지금 규칙
 */
export type PairView = { span: Span | undefined; name: string; nowName: string; now: DateRange; was: DateRange | null; total: number | null; grain?: BoardGrain }

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
/** 긴 요일 이름(28 [처음 온 요일별], fresh-weekday AC-16602.6) — 줄 세우기만, 날짜 거르기(datedOnly)는 짧은 이름만 */
const LONG_WEEKDAYS = WEEKDAYS.map((day) => `${day}요일`)
const WEEK = 7
const DAILY_BARS: ItemId = 'c2'
const DAILY_STACK: ItemId = 'c19'
const HOUR_TABS: ItemId = 'c25'
const HOUR_TAB = '시간별'
/** 첫 탭이 탭 없는 그림과 같은 카드(28 [며칠 안에 · 처음 온 요일별], fresh-weekday AC-16602.6): 한쪽만 탭이면(요일 칸 없는 옛 저장본) 첫 탭끼리 짝짓는다 */
const FIRST_TAB_PLAIN: ReadonlySet<ItemId> = new Set(['c28'])

// ── 이름 맞추기 ───────────────────────────────────────────

export type NameSlot = { label: string; now: number | null; was: number | null }

/** 이름마다 몇 번째로 나온 것인지까지 붙인 열쇠(같은 이름 원장님 두 분도 하나씩 짝이 된다) */
function keysOf(labels: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return labels.map((label) => {
    const nth = seen.get(label) ?? 0
    seen.set(label, nth + 1)
    return `${nth}:${label}`
  })
}

const hourOf = (label: string): number => Number(/^(\d{1,2})시$/.exec(label)?.[1] ?? Number.NaN)

/** 보는 쪽 차례 + 비교할 쪽에만 있는 이름(뒤). 모두 요일('월' 또는 '월요일')이면 월~일, 모두 'N시'면 이른 시각부터. 값은 각 쪽의 자리(없으면 null) */
export function matchNames(now: readonly string[], was: readonly string[]): NameSlot[] {
  const there = new Map(keysOf(was).map((key, i) => [key, i]))
  const slots = keysOf(now).map((key, i): NameSlot => {
    const at = there.get(key) ?? null
    there.delete(key)
    return { label: now[i]!, now: i, was: at }
  })
  for (const at of there.values()) slots.push({ label: was[at]!, now: null, was: at })
  const rank = slots.every((slot) => WEEKDAYS.includes(slot.label))
    ? (slot: NameSlot) => WEEKDAYS.indexOf(slot.label)
    : slots.every((slot) => LONG_WEEKDAYS.includes(slot.label))
      ? (slot: NameSlot) => LONG_WEEKDAYS.indexOf(slot.label)
      : slots.every((slot) => !Number.isNaN(hourOf(slot.label)))
      ? (slot: NameSlot) => hourOf(slot.label)
      : null
  return rank === null ? slots : slots.sort((a, b) => rank(a) - rank(b))
}

const at = <T>(list: readonly T[], i: number | null): T | null => (i === null ? null : (list[i] ?? null))

/**
 * 하루 · 한 주의 요일 막대는 두 쪽 날짜에 있는 요일만: 안 끝난 주의 수~토나 하루 볼 때 다른 요일이 '0'으로 보이지 않게.
 * 요일 이름이 아닌 막대 · 한 달 · 여러 날은 그대로(모든 요일이 들어 있다)
 */
function datedOnly(slots: NameSlot[], view: PairView): NameSlot[] {
  if ((view.span !== 'day' && view.span !== 'week') || !slots.every((slot) => WEEKDAYS.includes(slot.label))) return slots
  const days = [...eachDay(view.now), ...(view.was === null ? [] : eachDay(view.was))]
  const seen = new Set(days.map((day) => WEEKDAYS[weekdayOf(day) - 1]))
  return slots.filter((slot) => seen.has(slot.label))
}

function pairBars(now: Of<'bars'>, was: Of<'bars'>, view: PairView): Viz {
  const slots = datedOnly(matchNames(now.labels, was.labels), view)
  return {
    ...now,
    labels: slots.map((slot) => slot.label),
    values: slots.map((slot) => at(now.values, slot.now)),
    partialLast: now.partialLast && slots.at(-1)?.now === now.labels.length - 1,
    prev: { name: view.name, nowName: view.nowName, values: slots.map((slot) => at(was.values, slot.was)) },
  }
}

function pairRows(now: Of<'hbars'>, was: Of<'hbars'>, view: PairView): Viz {
  // 막대 기준이 쪽마다 다르면(뺀 원장님까지 본 가장 큰 값) 큰 쪽 하나로 — 줄끼리 길이를 견줄 수 있게
  const tops = [...now.rows, ...was.rows].flatMap((row) => (row.max === undefined ? [] : [row.max]))
  const top = tops.length === 0 ? {} : { max: Math.max(...tops) }
  const slots = matchNames(now.rows.map((row) => row.label), was.rows.map((row) => row.label))
  return {
    ...now,
    pairNames: [view.name, view.nowName],
    rows: slots.map((slot) => {
      const row = at(now.rows, slot.now) ?? { label: slot.label, value: 0, text: NONE }
      const other = at(was.rows, slot.was)
      return { ...row, ...top, prev: other === null ? null : { value: other.value, text: other.text } }
    }),
  }
}

// ── 날마다 막대 묶기 ───────────────────────────────────────

type DaySlot = { label: string; days: number[] }

const add = (cells: Cells, days: readonly number[]): number | null =>
  days.reduce<number | null>((sum, i) => {
    const value = cells[i] ?? null
    return value === null ? sum : (sum ?? 0) + value
  }, null)

function slotsOf(span: Span, from: string, length: number): DaySlot[] {
  const days = Array.from({ length }, (_, i) => i)
  if (span === 'day') return [{ label: '', days }]
  if (span === 'week') return days.map((i) => ({ label: WEEKDAYS[weekdayOf(addDays(from, i)) - 1]!, days: [i] }))
  return days
    .filter((i) => i % WEEK === 0)
    .map((i) => {
      const last = Math.min(i + WEEK, length)
      return { label: i + 1 === last ? `${last}일` : `${i + 1}–${last}일`, days: days.slice(i, last) }
    })
}

/**
 * 날 칸 묶기(AC-12609.3): now · was = 각 쪽 첫날부터의 날 값(없는 날 null), from = 보는 쪽 첫날.
 * 한 주는 요일마다(두 쪽 모두 비었거나 0인 일요일은 뺌), 한 달은 7일씩, 하루는 이름 없는 칸 하나.
 * 칸 값은 그 날들의 합이고 모든 날이 null이면 null(0이 아니다)
 */
export function daySlots(span: Span, from: string, now: Cells, was: Cells): { labels: string[]; values: (number | null)[]; prev: (number | null)[]; slots: DaySlot[] } {
  const closedSunday = (slot: DaySlot) => span === 'week' && slot.label === '일' && !add(now, slot.days) && !add(was, slot.days)
  const slots = slotsOf(span, from, Math.max(now.length, was.length)).filter((slot) => !closedSunday(slot))
  return { labels: slots.map((slot) => slot.label), values: slots.map((slot) => add(now, slot.days)), prev: slots.map((slot) => add(was, slot.days)), slots }
}

/**
 * 'M/D' 막대를 그 기간의 날 자리에 놓는다. 매출 추이는 쉰 날 막대가 아예 없어 차례가 아니라 이름으로 찾는다.
 * 기간 안 날짜가 아닌 막대(주 · 달 칸)가 하나라도 있으면 날마다 막대가 아니라 null
 */
function dayCells(range: DateRange, labels: readonly string[], values: Cells): (number | null)[] | null {
  const days = eachDay(range).map((day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`)
  const cells = days.map((): number | null => null)
  for (const [i, label] of labels.entries()) {
    const day = days.indexOf(label)
    if (day < 0) return null
    cells[day] = values[i] ?? null
  }
  return cells
}

const sumOf = (viz: Of<'stack'>): number[] => viz.labels.map((_, i) => viz.series.reduce((sum, one) => sum + (one.values[i] ?? 0), 0))

/** 두 쪽 날 값. 비교할 쪽 그림이 없으면 빈 값, 어느 쪽이든 날마다 막대가 아니면 null(묶지 않음) */
function bothDays(now: { labels: string[]; values: Cells }, was: { labels: string[]; values: Cells } | null, view: PairView): { now: Cells; was: Cells } | null {
  const here = dayCells(view.now, now.labels, now.values)
  const there = was === null || view.was === null ? [] : dayCells(view.was, was.labels, was.values)
  return here === null || there === null ? null : { now: here, was: there }
}

/**
 * 한 달을 고른 그래프 칸으로 이미 나눈 c2 막대(AC-17704.6): 다시 7일씩 묶지 않고 막대(이름 · 값 · 집계 중)는 그대로, 회색 막대는 같은 차례 칸이다.
 * 일별은 첫날부터 센 같은 차례 날(쉰 날 막대가 없어도 날짜로 제자리), 주별 · 월별은 같은 차례 막대. 날짜가 아닌 일별 막대가 섞이면 지금 그림 그대로
 */
function pairGrainBars(now: Of<'bars'>, was: Of<'bars'> | null, view: PairView): Viz {
  const prev = now.labels.map((_, i): number | null => (view.grain === 'day' ? null : (was?.values[i] ?? null)))
  if (view.grain === 'day') {
    const days = bothDays(now, was, view)
    // 날 자리마다 그 날 막대의 차례
    const bars = dayCells(view.now, now.labels, now.labels.map((_, i) => i))
    if (days === null || bars === null) return now
    bars.forEach((bar, day) => {
      if (bar !== null) prev[bar] = days.was[day] ?? null
    })
  }
  return { ...now, prev: { name: view.name, nowName: view.nowName, values: prev } }
}

function pairDailyBars(now: Of<'bars'>, was: Of<'bars'> | null, view: PairView): Viz {
  if (view.span === 'month' && view.grain !== undefined) return pairGrainBars(now, was, view)
  const days = bothDays(now, was, view)
  if (days === null || view.span === undefined) return now
  const { labels, values, prev } = daySlots(view.span, view.now.from, days.now, days.was)
  return { ...now, labels, values, partialLast: now.partialLast && values.at(-1) !== null, prev: { name: view.name, nowName: view.nowName, values: prev } }
}

function pairVisits(now: Of<'stack'>, was: Of<'stack'> | null, view: PairView): Viz {
  const days = bothDays({ labels: now.labels, values: sumOf(now) }, was === null ? null : { labels: was.labels, values: sumOf(was) }, view)
  if (days === null || view.span === undefined) return now
  if (view.span === 'day') {
    const parts = now.series.map((one) => one.values[0] ?? 0)
    const value = parts.reduce((sum, part) => sum + part, 0)
    return {
      kind: 'pair',
      wide: true,
      legend: now.series.map((one) => one.name),
      rows: [
        { name: view.name, value: view.total, text: view.total === null ? NONE : fmtValue(view.total, '건') },
        { name: view.nowName, value, text: fmtValue(value, '건'), parts },
      ],
    }
  }
  const { labels, prev, slots } = daySlots(view.span, view.now.from, days.now, days.was)
  const series = now.series.map(({ name, values }) => ({ name, values: slots.map((slot) => add(values, slot.days) ?? 0) }))
  return { kind: 'stack', labels, series, prev: { name: view.name, values: prev } }
}

// ── 묶음 ─────────────────────────────────────────────────

/** 보는 쪽 그림 + 비교할 쪽 그림 → 짝 그림. was가 null이면 날마다 막대만 묶고(비교 값 null) 나머지는 그대로 */
export function pairViz(id: ItemId, now: Viz | null, was: Viz | null, view: PairView): Viz | null {
  if (now === null) return null
  if (id === DAILY_BARS && now.kind === 'bars') return pairDailyBars(now, was?.kind === 'bars' ? was : null, view)
  if (id === DAILY_STACK && now.kind === 'stack') return pairVisits(now, was?.kind === 'stack' ? was : null, view)
  if (FIRST_TAB_PLAIN.has(id) && was !== null) {
    if (now.kind === 'tabs' && was.kind !== 'tabs') return pairViz(id, now, { kind: 'tabs', tabs: [{ name: now.tabs[0]?.name ?? '', viz: was }] }, view)
    if (now.kind !== 'tabs' && was.kind === 'tabs') return pairViz(id, now, was.tabs[0]?.viz ?? null, view)
  }
  if (now.kind === 'tabs') {
    const pairTab = (tab: (typeof now.tabs)[number]) => {
      const other = was?.kind === 'tabs' ? was.tabs.find((one) => one.name === tab.name) : undefined
      return other === undefined ? tab : { ...tab, viz: pairViz(id, tab.viz, other.viz, view) ?? tab.viz }
    }
    // 하루는 요일이 하나뿐이라 시간별만 본다(AC-12609.5)
    const hours = id === HOUR_TABS && view.span === 'day' ? now.tabs.find((tab) => tab.name === HOUR_TAB) : undefined
    return hours === undefined ? { ...now, tabs: now.tabs.map(pairTab) } : pairTab(hours).viz
  }
  if (now.kind === 'bars' && was?.kind === 'bars' && now.unit === was.unit) return pairBars(now, was, view)
  if (now.kind === 'hbars' && was?.kind === 'hbars') return pairRows(now, was, view)
  return now
}
