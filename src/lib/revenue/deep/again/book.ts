import { addDays, addMonths, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { AGAIN_WINDOWS, type AgainWindow, type DayPayload, type RevisitPayload } from '@/types/payload'
import type { DeepDay } from '../days'
import { one, rateOf } from '../sum'
import type { Against } from '../treated/book'
import { whoRange } from '../who/book'

// 재방문의 바탕(spec stats-deep-again REQ-21502, design.md 1절). 순수 함수: 저장된 날마다 합계(신환 재방문 · 같은 처방 재방문) → 끝난 달마다 더한 수.
// 숫자를 지어내지 않는다: 그 달 하루하루의 접수 · 신환이 하루 숫자와 1이라도 다르거나 고른 날 수가 다 안 지났으면 그 달을 비운다. 환자 값은 없다

const MONTHS_READ = 26
const MONTHS_SHOWN = 13
/** 나누는 수가 이보다 적으면 한두 명에 크게 흔들려 비율을 보이지 않는다 */
export const LEAST = 10
/** 시작은 앞 30일을 보고, 또 받음은 뒤 30일까지 본다 */
const REACH = 30

/** none = 날 숫자가 빠짐 · stale = 하루 숫자와 다르거나 덜 센 때 저장됨 · soon = 고른 날 수가 아직 다 안 지남 */
export type AgainState = 'ok' | 'none' | 'stale' | 'soon'
type Three<T> = readonly [T, T, T]
type Counts = Three<number>
/** fresh = 신환, back = 7 · 14 · 30일 안에 다시 온 신환 */
type FreshSum = { fresh: number; back: Counts }
/** starts = 그 처방을 시작한 분, back = 또 받은 분, more = 더 받은 날 수의 합 */
type RxSum = { starts: number; back: Counts; more: Counts }
export type AgainMonth = {
  month: string
  /** 7 · 14 · 30일마다 쓸 수 있는가. 합은 ok일 때만 쓴다 */
  states: Three<AgainState>
  /** 처음 온 요일마다(월 ~ 일) */
  weekdays: readonly FreshSum[]
  /** 그 달에 받은 분이 있는 대문자 처방 코드 → 합. 대문자 · 소문자가 섞여 이어서 못 세면 null */
  rx: ReadonlyMap<string, RxSum | null>
  /** 앞 30일까지 보고 저장돼 처방을 시작한 분을 믿을 수 있는가. 아니면 rx를 쓰지 않는다(신환 재방문은 앞을 안 봐도 같다) */
  led: boolean
}
export type AgainBook = {
  /** 끝난 달만, 새 달부터 저장된 첫 달까지(26달까지) */
  months: readonly AgainMonth[]
  /** 덜 끝나서 아직 안 보이는 달 */
  running: string | null
  /** 대문자 처방 코드 → 이름(새 날이 이김). 이름이 없으면 빈 글 */
  names: ReadonlyMap<string, string>
}

const upper = (code: string) => code.toUpperCase()
const indexOf = (win: AgainWindow) => AGAIN_WINDOWS.indexOf(win)
const lastWhole = (lastDay: string) => whoRange(lastDay).to

/** 읽을 날: 다 끝난 26달의 첫날 30일 앞 ~ 어제(26달 = 요일 칸이 다 지난 12달과 그 앞 12달을 견줄 수 있게, 30일 = 그 첫 달의 시작을 믿을 수 있는지 보게) */
export const againRange = (lastDay: string): DateRange => ({ from: addDays(monthRange(addMonths(lastWhole(lastDay), 1 - MONTHS_READ)).from, -REACH), to: lastDay })

/** 이미 읽은 하루 숫자의 첫날보다 앞이라 더 읽을 날. 없으면 null */
export function againEarly(first: string, lastDay: string): DateRange | null {
  const { from } = againRange(lastDay)
  return from < first ? { from, to: addDays(first, -1) } : null
}

const plus = (a: Counts, b: readonly (number | null)[]): Counts => [a[0] + (b[0] ?? 0), a[1] + (b[1] ?? 0), a[2] + (b[2] ?? 0)]
const backOf = ({ within7, within14, within30 = null }: RevisitPayload) => [within7, within14, within30] as const

/** 고른 날 수가 다 지나 처음 볼 수 있는 날 */
const seenFrom = (month: string, win: AgainWindow) => addDays(monthRange(month).to, win + 1)
/** 언제부터 볼 수 있는가: '12월 31일부터' */
export function openText(month: string, win: AgainWindow): string {
  const day = seenFrom(month, win)
  return `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일부터`
}

function statesOf(month: string, lastDay: string, days: ReadonlyMap<string, DeepDay>, rows: ReadonlyMap<string, DayPayload>, others: ReadonlySet<string>): Three<AgainState> {
  const list = eachDay(monthRange(month)).map((day) => ({ day: days.get(day), row: rows.get(day) }))
  const none = list.some(({ day, row }) => day === undefined || (row === undefined && day.visits !== 0))
  const wrong = list.some(({ day, row }) => row !== undefined && (others.has(row.day) || row.partial || row.totals.patients !== day?.visits || row.totals.newPatients !== day.fresh))
  const state = (k: 0 | 1 | 2): AgainState => {
    if (seenFrom(month, AGAIN_WINDOWS[k]) > addDays(lastDay, 1)) return 'soon'
    if (none || wrong) return none ? 'none' : 'stale'
    return list.some(({ row }) => row !== undefined && (backOf(row.revisit)[k] === null || row.again?.ready[k] !== true)) ? 'stale' : 'ok'
  }
  return [state(0), state(1), state(2)]
}

function weekdaysOf(rows: readonly DayPayload[]): FreshSum[] {
  const sums: FreshSum[] = Array.from({ length: 7 }, () => ({ fresh: 0, back: [0, 0, 0] }))
  for (const { day, revisit } of rows) {
    const at = weekdayOf(day) - 1
    sums[at] = { fresh: sums[at]!.fresh + revisit.cohort, back: plus(sums[at]!.back, backOf(revisit)) }
  }
  return sums
}

/** 처방 코드 → 저장된 글자마다 나온 날. 한 가지로만 적힌 코드는 없다 */
function mixedCodes(rows: readonly DayPayload[]): Map<string, Map<string, string[]>> {
  const spelled = new Map<string, Map<string, string[]>>()
  for (const { day, rx } of rows)
    for (const { code } of rx) {
      const ways = spelled.get(upper(code)) ?? new Map<string, string[]>()
      ways.set(code, [...(ways.get(code) ?? []), day])
      spelled.set(upper(code), ways)
    }
  return new Map([...spelled].filter(([, ways]) => ways.size > 1))
}

function rxOf(month: string, rows: readonly DayPayload[], mixed: ReturnType<typeof mixedCodes>): Map<string, RxSum | null> {
  const sums = new Map<string, RxSum | null>(rows.flatMap(({ rx }) => rx.map(({ code }) => [upper(code), { starts: 0, back: [0, 0, 0], more: [0, 0, 0] }])))
  for (const { again } of rows)
    for (const { code, starts, back, more } of again?.rx ?? []) {
      const was = sums.get(upper(code)) ?? { starts: 0, back: [0, 0, 0], more: [0, 0, 0] }
      sums.set(upper(code), { starts: was.starts + starts, back: plus(was.back, back), more: plus(was.more, more) })
    }
  const { from, to } = monthRange(month)
  const [first, last] = [addDays(from, -REACH), addDays(to, REACH)]
  for (const [code, ways] of mixed) if ([...ways.values()].filter((days) => days.some((day) => day >= first && day <= last)).length > 1) sums.set(code, null)
  return sums
}

/**
 * 앞 30일을 안 읽고 저장된 날들. 그렇게 읽은 첫날은 재진까지 모든 처방의 받은 분이 모두 '시작한 분'으로 저장되고, 못 읽은 진료일이 앞 30일에 드는 동안은
 * 시작한 분이 많게 저장된다. 앞 30일에 온 분이 한 명도 없는 것을 알면(새로 연 의원) 모두 시작한 분인 것이 맞다.
 * 이미 가려낸 날들 안에서는 달마다 가릴 수 있는 첫날만 본다: 불러오기는 늘 달 1일부터 저장하고, 다른 날은 앞 방문을 덜 읽어 저절로 모두 시작한 분이 되기도 한다
 */
function blindSpans(rows: readonly DayPayload[], days: ReadonlyMap<string, DeepDay>, others: ReadonlySet<string>): DateRange[] {
  const spans: DateRange[] = []
  let [until, before] = ['', '']
  for (const { day, rx, again } of rows) {
    // 한 처방에 재진이 이만큼 들어야 그 가운데 앞 30일에 받은 분이 한 명도 없는 것이 이상하다. 처방마다 센 분을 더하면 같은 분이 겹친다
    if (again === undefined || others.has(day) || !rx.some(({ returning }) => returning >= LEAST)) continue
    const opens = monthOf(day) !== before
    before = monthOf(day)
    if (day <= until && !opens) continue
    const starts = new Map(again.rx.map((line) => [line.code, line.starts]))
    if (!rx.every(({ code, patients }) => starts.get(code) === patients)) continue
    const missed = eachDay({ from: addDays(day, -REACH), to: addDays(day, -1) }).findLast((one) => days.get(one)?.visits !== 0)
    if (missed === undefined) continue
    spans.push({ from: day, to: addDays(missed, REACH) })
    if (addDays(missed, REACH) > until) until = addDays(missed, REACH)
  }
  return spans
}
function isLed(month: string, blind: readonly DateRange[]): boolean {
  const { from, to } = monthRange(month)
  return !blind.some((span) => span.from <= to && span.to >= from)
}

/** days = 저장된 하루 숫자 전부(날짜 차례), lastDay = 어제, saved = 통계 날 줄, others = 비트가 아니라 파일로 저장한 날(처방 없는 접수가 빠져 있다) */
export function makeAgain(days: readonly DeepDay[], lastDay: string, saved: readonly DayPayload[], others: readonly string[] = []): AgainBook {
  const last = lastWhole(lastDay)
  const first = days.length === 0 ? null : monthOf(days[0]!.day)
  const [byDay, rows] = [new Map(days.map((day) => [day.day, day])), new Map(saved.map((row) => [row.day, row]))]
  const notBit = new Set(others)
  const sorted = [...saved].sort((a, b) => (a.day < b.day ? -1 : 1))
  const inMonths = new Map<string, DayPayload[]>()
  for (const row of sorted) {
    const list = inMonths.get(monthOf(row.day)) ?? []
    list.push(row)
    inMonths.set(monthOf(row.day), list)
  }
  const [mixed, blind] = [mixedCodes(sorted), blindSpans(sorted, byDay, notBit)]
  const names = new Map<string, string>()
  for (const { rx } of sorted) for (const { code, name } of rx) if (name.trim() !== '' || !names.has(upper(code))) names.set(upper(code), name.trim())
  const months = Array.from({ length: MONTHS_READ }, (_, i) => addMonths(last, -i)).filter((month) => first !== null && month >= first)
  return {
    months: months.map((month): AgainMonth => {
      const list = inMonths.get(month) ?? []
      return { month, states: statesOf(month, lastDay, byDay, rows, notBit), weekdays: weekdaysOf(list), rx: rxOf(month, list, mixed), led: isLed(month, blind) }
    }),
    running: last === monthOf(lastDay) ? null : monthOf(lastDay),
    names,
  }
}

/** 보이는 달: 최근 13달 */
export const againShown = ({ months }: AgainBook): readonly AgainMonth[] => months.slice(0, MONTHS_SHOWN)
export const monthIn = ({ months }: AgainBook, month: string): AgainMonth | null => months.find((one) => one.month === month) ?? null
export const stateOf = ({ states }: AgainMonth, win: AgainWindow): AgainState => states[indexOf(win)]!
/** 보이는 달 가운데 7일로라도 쓸 수 있는 달이 있는가 */
export const canSee = (book: AgainBook) => againShown(book).some((month) => stateOf(month, 7) === 'ok')

/** 쓸 수 없는 달에 붙이는 말 */
export function lackOf(month: AgainMonth, win: AgainWindow): string | null {
  const state = stateOf(month, win)
  if (state === 'ok') return null
  if (state !== 'soon') return state === 'none' ? '저장 안 됨' : '다시 불러올 달'
  return openText(month.month, win)
}
/** 처방 숫자를 쓸 수 없는 달에 붙이는 말 */
export const rxLackOf = (month: AgainMonth, win: AgainWindow): string | null => lackOf(month, win) ?? (month.led ? null : '다시 불러올 달')
/** 표 복사 글의 달 이름 */
export const monthLabel = ({ month }: AgainMonth, lack: string | null) => (lack === null ? month : `${month} (${lack})`)

/** 처음 볼 달: 다 지나고 숫자가 있는 가장 새 달, 없으면 다 지난 가장 새 달 */
export function firstMonth(book: AgainBook, win: AgainWindow): string {
  const shown = againShown(book)
  return (shown.find((month) => stateOf(month, win) === 'ok') ?? shown.find((month) => stateOf(month, win) !== 'soon') ?? shown[0]!).month
}

/** back = 고른 날 수 안에 다시 온 신환, by = 7 · 14 · 30일 안에 다시 온 신환 */
export type FreshLine = { fresh: number; back: number; by: Counts }

/** 달들을 더한 요일 줄(월 ~ 일). 모두 ok인 달이어야 한다 */
export function weekdayLines(months: readonly AgainMonth[], win: AgainWindow): FreshLine[] {
  return Array.from({ length: 7 }, (_, i) => {
    const sum = months.reduce<FreshSum>((all, { weekdays }) => ({ fresh: all.fresh + weekdays[i]!.fresh, back: plus(all.back, weekdays[i]!.back) }), { fresh: 0, back: [0, 0, 0] })
    return { fresh: sum.fresh, back: sum.back[indexOf(win)]!, by: sum.back }
  })
}
export const addLines = (lines: readonly FreshLine[]): FreshLine => lines.reduce((all, { fresh, back, by }) => ({ fresh: all.fresh + fresh, back: all.back + back, by: plus(all.by, by) }), { fresh: 0, back: 0, by: [0, 0, 0] })

/** 그 달 신환과 다시 온 신환. 쓸 수 없는 달이면 null */
export const freshIn = (month: AgainMonth | null, win: AgainWindow): FreshLine | null => (month === null || stateOf(month, win) !== 'ok' ? null : addLines(weekdayLines([month], win)))

export type RxLine = {
  starts: number | null
  back: number | null
  /** 또 받은 % · 한 분이 더 받은 횟수(실수). 시작한 분이 10명보다 적으면 null */
  rate: number | null
  each: number | null
}

/** 그 달 그 처방을 시작한 분과 또 받은 분 */
export function rxIn(month: AgainMonth | null, code: string, win: AgainWindow): RxLine {
  const line = month === null || !month.led || stateOf(month, win) !== 'ok' ? null : month.rx.get(code)
  if (line === null) return { starts: null, back: null, rate: null, each: null }
  if (line === undefined) return { starts: 0, back: 0, rate: null, each: null }
  const [back, more] = [line.back[indexOf(win)]!, line.more[indexOf(win)]!]
  return { starts: line.starts, back, rate: shareOf(back, line.starts), each: line.starts < LEAST ? null : more / line.starts }
}

/** 비율 %(실수). 나누는 수가 10명보다 적으면 null */
export const shareOf = (part: number, whole: number): number | null => (whole < LEAST ? null : rateOf(part, whole))
/** 버려서 보이는 두 숫자의 차이(62.3과 60.1이면 2.2) */
export const gapOf = (now: number | null, ago: number | null): number | null => (now === null || ago === null ? null : Math.round((Number(one(now)) - Number(one(ago))) * 10) / 10)

/** 가장 높은 자리 · 가장 낮은 자리. 화면에 같은 숫자로 보이면 모두, 아는 것이 셋보다 적거나 모두 같은 숫자로 보이면 없다 */
export function extremes(values: readonly (number | null)[]): { high: readonly number[]; low: readonly number[] } {
  const known = values.flatMap((value, i) => (value === null ? [] : [{ i, value: Number(one(value)) }]))
  const [max, min] = [Math.max(...known.map(({ value }) => value)), Math.min(...known.map(({ value }) => value))]
  if (known.length < 3 || max === min) return { high: [], low: [] }
  const at = (edge: number) => known.flatMap(({ i, value }) => (value === edge ? [i] : []))
  return { high: at(max), low: at(min) }
}

/** 볼 달과 견줄 달. other = 저장된 첫 달보다 앞이면 null */
export type AgainPair = { month: AgainMonth; otherMonth: string; other: AgainMonth | null; against: Against; win: AgainWindow }

export function againPair(book: AgainBook, month: string, against: Against, win: AgainWindow): AgainPair {
  const otherMonth = addMonths(month, against === 'year' ? -12 : -1)
  return { month: monthIn(book, month)!, otherMonth, other: monthIn(book, otherMonth), against, win }
}

/** 견줄 달을 쓸 수 있는가 */
export const canCompare = ({ other, win }: AgainPair) => other !== null && stateOf(other, win) === 'ok'
/** 견줄 달의 처방 숫자를 쓸 수 있는가 */
export const canCompareRx = (pair: AgainPair) => canCompare(pair) && pair.other!.led
