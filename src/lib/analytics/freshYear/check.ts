import { addMonths, isMonth } from '@/lib/analytics/dates'
import { isText } from '@/lib/payload/validate'
import type { Three, YearBody, YearFirst, YearMonth, YearShare, YearSteps, YearTop, YearTotals } from '@/types/freshYear'
import { MIN_FIRST, MIN_TOP, TOPS } from './count'
import { BANDS, HALF, MONTHS, monthsOf, passed, STEPS, YEAR } from './span'

// 신환 1년 저장 몸 검사(spec fresh-year AC-21903.6). 저장 전 · 읽은 뒤 같은 검사다. 정해진 열쇠만 · 달이 이어지고 합이 맞을 때만 새 객체로, 아니면 null

const GROUP = /^[A-Za-z0-9-]{1,64}$/
const MAX_FIRST = 200

type Fields = Record<string, unknown>
function exactly(value: unknown, keys: readonly string[]): Fields | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key)) ? (value as Fields) : null
}
const isCount = (value: unknown, from = 0): value is number => Number.isSafeInteger(value) && (value as number) >= from
const isWon = (value: unknown): value is number => Number.isSafeInteger(value)
/** 줄마다 검사해 하나라도 틀리면 null */
function every<T>(value: unknown, length: number | null, one: (item: unknown, i: number) => T | null): T[] | null {
  if (!Array.isArray(value) || (length !== null && value.length !== length)) return null
  const list = value.map(one)
  return list.includes(null) ? null : (list as T[])
}

/** 온 날이 하루뿐인 분은 하루, 나머지는 이틀 ~ 365일이다 */
const daysFit = (days: number, n: number, once: number) => once <= n && days >= once + 2 * (n - once) && days <= once + YEAR * (n - once)
const total = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)

function monthOfBody(value: unknown, month: string, to: string): YearMonth | null {
  const o = exactly(value, ['month', 'n', 'sums', 'days', 'once'])
  if (o === null || o.month !== month || !isCount(o.n)) return null
  const { n } = o
  const steps = (list: unknown, ok: (item: unknown) => item is number) =>
    Array.isArray(list) && list.length === STEPS.length && list.every((item, k) => (passed(month, STEPS[k]!, to) ? ok(item) : item === null)) ? ([...list] as YearSteps) : null
  const [sums, days] = [steps(o.sums, isWon), steps(o.days, isCount)]
  if (sums === null || days === null || days[0] !== n) return null
  if (days.some((count, k) => count !== null && (count > n * STEPS[k]! || (k > 0 && count < days[k - 1]!)))) return null
  if (n === 0 && [...sums, ...days].some((item) => item !== null && item !== 0)) return null
  const year = days.at(-1)!
  if (year === null ? o.once !== null : !isCount(o.once) || !daysFit(year, n, o.once)) return null
  return { month, n, sums, days, once: o.once as number | null }
}

function firstOf(value: unknown, fresh: number): YearFirst | null {
  const o = exactly(value, ['id', 'n', 'sum', 'days', 'once'])
  if (o === null || (o.id !== null && (typeof o.id !== 'string' || !GROUP.test(o.id)))) return null
  if (!isCount(o.n, MIN_FIRST) || o.n > fresh || !isWon(o.sum) || !isCount(o.days) || !isCount(o.once) || !daysFit(o.days, o.n, o.once)) return null
  return { id: o.id as string | null, n: o.n, sum: o.sum, days: o.days, once: o.once }
}

/** 어느 묶음에도 안 맞은 분(id null)과 묶음에 맞은 분은 겹치지 않는다 → 더해서 모두보다 많을 수 없다 */
function firstFits(first: readonly YearFirst[], all: { n: number; days: number; once: number }): boolean {
  const none = first.find(({ id }) => id === null)
  return first.every((one) => (['n', 'days', 'once'] as const).every((key) => one[key] + (one === none ? 0 : (none?.[key] ?? 0)) <= all[key]))
}

function shareOf(value: unknown, { month, n }: YearMonth): YearShare | null {
  const o = exactly(value, ['month', 'people', 'sums'])
  const people = every(o?.people, 3, (item) => (isCount(item) ? item : null)) as Three | null
  const sums = every(o?.sums, 3, (item) => (isWon(item) ? item : null)) as Three | null
  if (o === null || o.month !== month || people === null || sums === null || people[0] > n) return null
  return people.some((count, i) => count === 0 && sums[i] !== 0) ? null : { month, people, sums }
}

function topOf(value: unknown): YearTotals['top'] | null {
  const o = exactly(value, ['people', 'sum', 'tops'])
  if (o === null || !isCount(o.people) || !isCount(o.sum, o.people) || (o.people === 0 && o.sum !== 0)) return null
  const { people, sum } = o
  const wanted = TOPS.map((percent) => ({ percent, people: Math.floor((people * percent) / 100) })).filter((one) => one.people >= MIN_TOP)
  const tops = every(o.tops, wanted.length, (item, i): YearTop | null => {
    const top = exactly(item, ['percent', 'people', 'sum'])
    const want = wanted[i]!
    return top !== null && top.percent === want.percent && top.people === want.people && isCount(top.sum, want.people) && top.sum <= sum ? { ...want, sum: top.sum } : null
  })
  return tops === null || tops.some((one, i) => i > 0 && one.sum < tops[i - 1]!.sum) ? null : { people, sum, tops }
}

export function yearBodyOf(value: unknown): YearBody | null {
  const o = exactly(value, ['v', 'from', 'to', 'names', 'months', 'bands', 'first', 'shares', 'top'])
  if (o === null || o.v !== 1 || typeof o.from !== 'string' || typeof o.to !== 'string' || !isMonth(o.from) || !isMonth(o.to)) return null
  const { from, to } = o
  if (addMonths(from, MONTHS - 1) !== to) return null
  const keys = monthsOf({ from })
  const months = every(o.months, MONTHS, (item, i) => monthOfBody(item, keys[i]!, to))
  if (months === null) return null
  const done = months.slice(0, HALF)
  const fresh = total(done.map(({ n }) => n))
  const bands = every(o.bands, BANDS.length, (item) => (isCount(item) ? item : null))
  if (bands === null || total(bands) !== fresh) return null
  const first = every(o.first, null, (item) => firstOf(item, fresh))
  if (first === null || first.length > MAX_FIRST || new Set(first.map(({ id }) => id)).size !== first.length) return null
  if (!firstFits(first, { n: fresh, days: total(done.map(({ days }) => days.at(-1)!)), once: total(done.map(({ once }) => once!)) })) return null
  // 이름은 줄마다 꼭 하나다: 이름이 없는 묶음 줄은 화면에서 말없이 빠지고, 줄 없는 이름은 저장할 까닭이 없다(AC-21903.8)
  const names = exactly(o.names, first.flatMap(({ id }) => (id === null ? [] : [id])))
  if (names === null || !Object.values(names).every((name) => isText(name, true))) return null
  const shares = every(o.shares, HALF, (item, i) => shareOf(item, months[HALF + i]!))
  const top = topOf(o.top)
  // 매출이 0원보다 큰 분들의 합이라 모두의 합보다 작을 수 없다(돌려드린 돈이 있으면 더 크다)
  if (shares === null || top === null || total(shares.flatMap(({ sums }) => sums)) > top.sum) return null
  return { v: 1, from, to, names: { ...names } as Record<string, string>, months, bands, first, shares, top }
}
