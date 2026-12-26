import { diffDays } from '@/lib/analytics/dates'
import { groupMatches } from '@/lib/analytics/groupMatch'
import type { RxGroupDef } from '@/types/analysis'
import type { CourseDx, CourseRx, CourseTotals } from '@/types/course'
import type { DateRange } from '@/types/dates'
import { QUIET_DAYS, WATCH_DAYS, WEEKS } from './span'

// 우리 의원 경험 셈(spec dx-course REQ-21802, 환자 자료 구역 — Worker 안에서만). 상병 줄 · 처방 줄을 환자마다 모아 상병마다 합계만 낸다.
// 시작 = 대표 상병으로 적힌 날 가운데 앞 90일에 그 상병이 어느 자리에도 없던 첫날. 온 날 = 시작부터 84일 동안 어느 자리에든 적힌 날.
// 차트번호 · 날짜는 결과에 없다

/** 이보다 적게 오신 상병은 내지 않는다(몇 분의 이야기가 숫자로 드러나지 않게) */
export const MIN_PEOPLE = 20
/** 상병마다 남기는 치료 묶음 수(받은 분이 많은 차례) */
export const RX_KEEP = 12
/** 세는 상병 열쇠의 모양(영어 글자 하나 + 숫자 · 글자 둘이나 셋). 아닌 것은 세지 않는다 */
export const COURSE_CODE = /^[A-Z][0-9A-Z]{2,3}$/
/** 상병 앞 세 자리(M75)와 네 자리(M750)를 따로 센다 */
const KEY_LENGTHS = [3, 4] as const

export type CourseInput = {
  /** [차트번호, YYYYMMDD, 상병(대문자 · 점 없음), 대표 상병 1] */
  dx: readonly (readonly [chart: string, day: string, code: string, main: 0 | 1])[]
  /** [차트번호, YYYYMMDD, 처방 코드, …] */
  rows: readonly (readonly [chart: string, day: string, code: string, ...rest: unknown[]])[]
  span: DateRange
  groups: readonly RxGroupDef[]
}

/** 차례로 세워 share에 처음 닿는 값(hist[i] = 값이 i+1인 수). 하나도 없으면 null. 가운데 값은 늘 실제로 있는 값이다 */
export function middleOf(hist: readonly number[], share: number): number | null {
  const need = hist.reduce((sum, n) => sum + n, 0) * share
  let seen = 0
  for (const [i, n] of hist.entries()) {
    seen += n
    if (n > 0 && seen >= need) return i + 1
  }
  return null
}

const bump = (hist: number[], at: number) => {
  while (hist.length <= at) hist.push(0)
  hist[at]! += 1
}

// 날 → 그 상병이 대표였나. 날은 span 첫날부터의 날 수(앞이면 음수)다
type Days = Map<number, boolean>
type Tally = { n: number; visits: number[]; weeks: number[]; gaps: number[]; rx: number[][] }

function dayNumbers(from: string): (day: string) => number {
  const known = new Map<string, number>()
  return (day) => {
    let at = known.get(day)
    if (at === undefined) {
      at = diffDays(from, `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`)
      known.set(day, at)
    }
    return at
  }
}

/** 시작한 날부터 12주 동안 온 날들(빠른 차례). 새로 오신 분이 아니면 null */
function cameOn(days: Days, lastStart: number): number[] | null {
  const all = [...days.keys()].sort((a, b) => a - b)
  const at = all.findIndex((day, i) => day >= 0 && day <= lastStart && days.get(day) === true && (i === 0 || day - all[i - 1]! > QUIET_DAYS))
  if (at < 0) return null
  const start = all[at]!
  return all.slice(at).filter((day) => day - start < WATCH_DAYS)
}

export function countCourse({ dx, rows, span, groups }: CourseInput): CourseTotals {
  const at = dayNumbers(span.from)
  const lastStart = diffDays(span.from, span.to)
  const people = new Map<string, Map<string, Days>>()
  for (const [who, day, code, main] of dx) {
    if (!COURSE_CODE.test(code.slice(0, 4))) continue
    const chart = who.trim() // 앞뒤 공백만 다른 차트번호는 같은 분이다
    let mine = people.get(chart)
    if (mine === undefined) people.set(chart, (mine = new Map()))
    for (const length of KEY_LENGTHS) {
      if (code.length < length) continue
      const key = code.slice(0, length)
      let days = mine.get(key)
      if (days === undefined) mine.set(key, (days = new Map()))
      const n = at(day)
      days.set(n, main === 1 || days.get(n) === true)
    }
  }

  // 환자 · 날마다 받은 처방 → 맞는 묶음 차례(그날을 처음 볼 때 한 번만 견준다)
  const codes = new Map<string, Map<number, string[]>>()
  for (const [who, day, code] of rows) {
    const chart = who.trim()
    let mine = codes.get(chart)
    if (mine === undefined) codes.set(chart, (mine = new Map()))
    const n = at(day)
    const list = mine.get(n)
    if (list === undefined) mine.set(n, [code])
    else list.push(code)
  }
  const hitsOf = (got: ReadonlyMap<number, string[]> | undefined) => {
    const known = new Map<number, number[]>()
    return (day: number): number[] => {
      let hits = known.get(day)
      if (hits === undefined) {
        const list = got?.get(day) ?? []
        hits = list.length === 0 ? [] : groups.flatMap((def, g) => (groupMatches(def, list) ? [g] : []))
        known.set(day, hits)
      }
      return hits
    }
  }

  const tallies = new Map<string, Tally>()
  for (const [chart, mine] of people) {
    const hits = hitsOf(codes.get(chart))
    for (const [key, days] of mine) {
      const came = cameOn(days, lastStart)
      if (came === null) continue
      let tally = tallies.get(key)
      if (tally === undefined) tallies.set(key, (tally = { n: 0, visits: [], weeks: Array.from({ length: WEEKS }, () => 0), gaps: [], rx: groups.map(() => []) }))
      tally.n += 1
      bump(tally.visits, came.length - 1)
      tally.weeks[Math.floor((came.at(-1)! - came[0]!) / 7)]! += 1
      if (came.length > 1) bump(tally.gaps, came[1]! - came[0]! - 1)
      const got = new Map<number, number>()
      for (const day of came) for (const g of hits(day)) got.set(g, (got.get(g) ?? 0) + 1)
      for (const [g, times] of got) bump(tally.rx[g]!, times - 1)
    }
  }

  const list = [...tallies]
    .filter(([, { n }]) => n >= MIN_PEOPLE)
    .map(([code, { n, visits, weeks, gaps, rx }]): CourseDx => ({ code, n, visits, weeks, gap: middleOf(gaps, 0.5), rx: rx.flatMap((hist, g) => rxOf(groups[g]!.id, hist)).sort((a, b) => b.people - a.people).slice(0, RX_KEEP) }))
    .sort((a, b) => b.n - a.n || (a.code < b.code ? -1 : 1))
  return { span, dx: list }
}

function rxOf(id: string, hist: readonly number[]): CourseRx[] {
  const days = middleOf(hist, 0.5)
  return days === null ? [] : [{ id, people: hist.reduce((sum, n) => sum + n, 0), days }]
}
