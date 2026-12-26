import { diffDays, monthRange } from '@/lib/analytics/dates'
import { groupMatches } from '@/lib/analytics/groupMatch'
import type { RxGroupDef } from '@/types/analysis'
import type { Three, YearFirst, YearShare, YearSteps, YearTop, YearTotals } from '@/types/freshYear'
import { BANDS, HALF, monthsOf, passed, STEPS, YEAR, type YearSpan } from './span'

// 신환 1년 셈(spec fresh-year REQ-21902, 환자 자료 구역 — Worker 안에서만). 여섯 달씩 나눠 온 줄을 환자마다 이어 모으고 끝에 합계만 낸다.
// 조각은 달 경계로 나뉘므로 그 달 신환의 처음 온 날과 그날 처방은 늘 한 조각 안에 있다. 차트번호 · 날짜는 결과에 없다

/** 신환이 이보다 적은 치료 줄은 내지 않는다 */
export const MIN_FIRST = 20
/** 위 몇 %. 분 수가 MIN_TOP보다 적은 줄은 내지 않는다(몇 분의 매출이 드러나지 않게) */
export const TOPS = [1, 5, 10, 20, 50] as const
export const MIN_TOP = 5

/** 도우미 답에서 쓰는 세 줄. 날은 YYYYMMDD, 금액은 원 단위 정수(음수 = 환불) */
export type YearPiece = {
  patientDays: readonly (readonly [chart: string, day: string, receptions: number, first: string | null, first90?: number, newMark?: number])[]
  rows: readonly (readonly [chart: string, day: string, code: string, ...rest: unknown[]])[]
  pays: readonly (readonly [chart: string, day: string, amount: number])[]
}
/** 그 달 신환: 처음 온 날(첫날부터의 날 수)과 그날 맞은 묶음 차례 */
type Start = { month: number; day: number; hits: readonly number[] }
type Person = { starts: Start[]; came: Set<number>; paid: [day: number, amount: number][] }
export type YearBook = { add: (piece: YearPiece) => void; finish: () => YearTotals }

const three = (): Three => [0, 0, 0]
const sumOf = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)

export function createYearBook(span: YearSpan, groups: readonly RxGroupDef[]): YearBook {
  const months = monthsOf(span)
  const origin = monthRange(span.from).from
  const monthAt = new Map(months.map((month, i) => [month, i]))
  /** 달마다 첫날의 날 수. 맨 끝은 기간 다음 날 */
  const firstDays = [...months.map((month) => diffDays(origin, monthRange(month).from)), diffDays(origin, monthRange(span.to).to) + 1]
  const known = new Map<string, number>()
  const at = (day: string) => {
    let n = known.get(day)
    if (n === undefined) known.set(day, (n = diffDays(origin, `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`)))
    return n
  }
  const people = new Map<string, Person>()
  const personOf = (who: string): Person => {
    const chart = who.trim() // 앞뒤 공백만 다른 차트번호는 같은 분이다
    let one = people.get(chart)
    if (one === undefined) people.set(chart, (one = { starts: [], came: new Set(), paid: [] }))
    return one
  }

  function add({ patientDays, rows, pays }: YearPiece): void {
    const fresh = new Map<Person, Map<number, number>>()
    for (const [who, day, , , , mark = 0] of patientDays) {
      const person = personOf(who)
      const n = at(day)
      person.came.add(n)
      if (mark < 1) continue
      const month = monthAt.get(`${day.slice(0, 4)}-${day.slice(4, 6)}`)!
      const mine = fresh.get(person) ?? new Map<number, number>()
      fresh.set(person, mine.set(month, Math.min(n, mine.get(month) ?? n)))
    }
    const codes = new Map<Person, Map<number, string[]>>()
    for (const [person, mine] of fresh) codes.set(person, new Map([...mine.values()].map((day) => [day, []])))
    for (const [who, day, code] of rows) codes.get(personOf(who))?.get(at(day))?.push(code)
    for (const [person, mine] of fresh)
      for (const [month, day] of mine) person.starts.push({ month, day, hits: groups.flatMap((def, g) => (groupMatches(def, codes.get(person)!.get(day)!) ? [g] : [])) })
    for (const [who, day, amount] of pays) if (amount !== 0) personOf(who).paid.push([at(day), amount])
  }

  function finish(): YearTotals {
    const steps = (month: string): YearSteps => STEPS.map((step) => (passed(month, step, span.to) ? 0 : null))
    const lines = months.map((month) => ({ month, n: 0, sums: steps(month), days: steps(month), once: passed(month, YEAR, span.to) ? 0 : null }))
    const bands = BANDS.map(() => 0)
    const line = (id: string | null): YearFirst => ({ id, n: 0, sum: 0, days: 0, once: 0 })
    const first = groups.map(({ id }) => line(id))
    const none = line(null)
    const shares = months.slice(HALF).map((month): YearShare => ({ month, people: three(), sums: three() }))
    const totals: number[] = []

    for (const { starts, came, paid } of people.values()) {
      for (const { month, day, hits } of starts) {
        const own = lines[month]!
        own.n += 1
        const within = STEPS.map((step) => ({
          sum: sumOf(paid.map(([when, amount]) => (when >= day && when < day + step ? amount : 0))),
          days: [...came].filter((when) => when >= day && when < day + step).length,
        }))
        for (const [k, { sum, days }] of within.entries()) {
          if (own.sums[k] === null) continue
          own.sums[k]! += sum
          own.days[k]! += days
        }
        if (own.once === null) continue
        const year = within.at(-1)!
        const once = year.days === 1 ? 1 : 0
        own.once += once
        bands[BANDS.findLastIndex(({ from }) => year.sum >= from)]! += 1
        for (const one of hits.length === 0 ? [none] : hits.map((g) => first[g]!)) {
          one.n += 1
          one.sum += year.sum
          one.days += year.days
          one.once += once
        }
      }

      const mine = shares.map((): number | null => null)
      for (const [when, amount] of paid) {
        const month = firstDays.findLastIndex((from) => when >= from) - HALF
        if (month >= 0) mine[month] = (mine[month] ?? 0) + amount
      }
      for (const [i, sum] of mine.entries()) {
        if (sum === null) continue
        const ages = starts.map(({ month }) => HALF + i - month)
        const who = ages.includes(0) ? 0 : ages.some((age) => age > 0 && age < 12) ? 1 : 2
        shares[i]!.people[who] += 1
        shares[i]!.sums[who] += sum
      }
      const total = sumOf(mine.map((sum) => sum ?? 0))
      if (total > 0) totals.push(total)
    }

    totals.sort((a, b) => b - a)
    const tops = TOPS.flatMap((percent): YearTop[] => {
      const count = Math.floor((totals.length * percent) / 100)
      return count < MIN_TOP ? [] : [{ percent, people: count, sum: sumOf(totals.slice(0, count)) }]
    })
    return {
      from: span.from,
      to: span.to,
      months: lines,
      bands,
      first: [...first.sort((a, b) => b.n - a.n), none].filter(({ n }) => n >= MIN_FIRST),
      shares,
      top: { people: totals.length, sum: sumOf(totals), tops },
    }
  }
  return { add, finish }
}
