import type { ClinicInput, DayRow, MonthBoard } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { oneText, wonShort } from './metrics'
import { isOpenRow, sumOf } from './period'

// 매출이 왜 달라졌나(spec consulting REQ-13206, design.md §6).
// 매출 = 문 연 날 × (하루 신환 + 하루 재진) × 1회 진료비. 네 요인을 차례 없이 공평하게 나눈다(샤플리 값 = 모든 차례의 평균).
// 몫은 원으로 버리고 남는 몇 원은 가장 큰 몫에 더해 합이 실제 차이와 같게 한다.
// 숫자가 안 들어온 날은 쉰 날인지 알 수 없다 → 그런 날이 있으면 날 수 몫을 '문 연 날이 달라졌다'고 말하지 않는다(AC-13205.3)

export type PartId = 'days' | 'fresh' | 'back' | 'fee'
export type Part = { id: PartId; name: string; won: number; from: number; to: number }
export type Used = { days: number; visits: number; fresh: number; revenue: number }
export type Decomposition = {
  total: number
  parts: Part[]
  used: { now: Used; prev: Used }
  dropped: { now: number; prev: number } // 매출·내원·신환 가운데 모르는 것이 있어 뺀 날
  missing: { now: number; prev: number } // 문 여는 날인데 숫자가 안 들어온 날
  holes: string | null // 안 들어온 날이 있을 때 함께 적을 글
  sentences: string[]
  note: string
}
export type Why = { why: string }

const NAMES: Record<PartId, string> = { days: '문 연 날 수', fresh: '신환', back: '재진', fee: '1회 진료비' }
const NOTE = '신환과 재진의 1회 진료비는 따로 저장되지 않아 같은 값으로 보고 나눴어요.'
const factorial = (n: number): number => (n <= 1 ? 1 : n * factorial(n - 1))

/** 요인마다 몫(실수). f = 값들로 결과를 내는 식. 합 = f(now) − f(prev) */
export function shapley(now: readonly number[], prev: readonly number[], f: (values: number[]) => number): number[] {
  const n = now.length
  const value = (mask: number) => f(now.map((v, i) => (mask & (1 << i) ? v : prev[i])))
  return now.map((_, i) => {
    let share = 0
    for (let mask = 0; mask < 1 << n; mask++) {
      if (mask & (1 << i)) continue
      const size = now.filter((_v, k) => mask & (1 << k)).length
      share += ((factorial(size) * factorial(n - size - 1)) / factorial(n)) * (value(mask | (1 << i)) - value(mask))
    }
    return share
  })
}

/** 실수 몫을 원으로 버리고 남는 원을 절댓값이 가장 큰 몫에 더한다 */
export function settle(shares: readonly number[], total: number): number[] {
  const won = shares.map((s) => Math.trunc(s) + 0)
  const rest = total - won.reduce((s, w) => s + w, 0)
  const biggest = shares.reduce((best, s, i) => (Math.abs(s) > Math.abs(shares[best]) ? i : best), 0)
  if (rest !== 0) won[biggest] += rest
  return won
}

const rowsIn = (input: ClinicInput, { from, to }: DateRange) => input.series.days.filter((r) => r.day >= from && r.day <= to)

function usedOf(rows: readonly DayRow[]): { used: Used; dropped: number } {
  const used: Used = { days: 0, visits: 0, fresh: 0, revenue: 0 }
  let dropped = 0
  for (const row of rows) {
    if (!isOpenRow(row)) continue
    if (row.visits === null || row.revenue === null || row.fresh === null || row.visits === 0) {
      dropped++
      continue
    }
    used.days++
    used.visits += row.visits
    used.fresh += Math.min(row.fresh, row.visits)
    used.revenue += row.revenue
  }
  return { used, dropped }
}

const holesText = ({ now, prev }: Decomposition['missing']) =>
  now + prev === 0 ? null : `숫자가 안 들어온 날이 ${[now > 0 ? `이번 ${now}일` : null, prev > 0 ? `견준 때 ${prev}일` : null].filter(Boolean).join(' · ')} 있어요. 문을 열었는지 알 수 없어 날 수의 몫은 까닭으로 보지 않았어요.`

export function decompose(input: ClinicInput, now: DateRange, prev: DateRange): Decomposition | Why {
  const a = usedOf(rowsIn(input, now))
  const b = usedOf(rowsIn(input, prev))
  if (a.used.days === 0) return { why: '이 기간에는 매출과 내원을 둘 다 아는 날이 없어서 견줄 수 없어요' }
  if (b.used.days === 0) return { why: '견줄 기간에는 매출과 내원을 둘 다 아는 날이 없어요' }
  const factors = ({ days, visits, fresh, revenue }: Used) => [days, fresh / days, (visits - fresh) / days, revenue / visits]
  const [x, y] = [factors(a.used), factors(b.used)]
  const total = a.used.revenue - b.used.revenue
  const won = settle(shapley(x, y, ([d, f, r, p]) => d * (f + r) * p), total)
  const missingIn = (range: DateRange) => sumOf(input.series, range, input.facts, input.today).missing
  const missing = { now: missingIn(now), prev: missingIn(prev) }
  const holes = holesText(missing)
  const parts = (['days', 'fresh', 'back', 'fee'] as const).map((id, i): Part => ({ id, name: id === 'days' && holes ? '숫자가 있는 날 수' : NAMES[id], won: won[i], from: y[i], to: x[i] }))
  return {
    total, parts, used: { now: a.used, prev: b.used }, dropped: { now: a.dropped, prev: b.dropped }, missing, holes,
    sentences: parts.filter((p) => p.id !== 'days' || holes === null).flatMap(sentenceOf), note: NOTE,
  }
}

const SMALL_WON = 10_000 // 만 원 아래 몫은 문장으로 쓰지 않는다

function sentenceOf({ id, won, from, to }: Part): string[] {
  if (Math.abs(won) < SMALL_WON) return []
  const gap = Math.abs(to - from)
  const money = `약 ${wonShort(Math.abs(won))} ${won > 0 ? '늘었어요' : '줄었어요'}`
  if (id === 'days') return [`문 연 날이 ${gap}일 ${to > from ? '늘어' : '줄어'} ${money}`]
  if (id === 'fee') return [`1회 진료비가 ${wonShort(gap)} ${to > from ? '올라' : '내려'} ${money}`]
  // 0.1명 아래 차이는 '조금'(0명 줄어 …가 되지 않게)
  return [`${NAMES[id]}이 하루 ${oneText(gap) === '0' ? '조금' : `${oneText(gap)}명`} ${to > from ? '늘어' : '줄어'} ${money}`]
}

/** 그 몫을 말로 적은 문장(작거나 말할 수 없으면 없음) */
export const sentenceFor = ({ sentences }: Pick<Decomposition, 'sentences'>, part: Part): string | undefined => sentences.find((s) => s.startsWith(part.id === 'days' ? NAMES.days.slice(0, 5) : part.name))

// ── 더 깊이: 급여·비급여 · 원장님별 · 치료별 ─────────────────

export type PayRow = { id: 'insured' | 'nonPay' | 'other'; name: string; now: number; prev: number }
export type PaySplit = { rows: PayRow[]; total: { now: number; prev: number }; days: { now: number; prev: number } }

/** 급여(공단+본인) · 비급여 · 기타로 나눈 차이. 두 기간 모두 나눔을 아는 날만 */
export function splitByPay(input: ClinicInput, now: DateRange, prev: DateRange): PaySplit | Why {
  const sum = (range: DateRange) => {
    const rows = rowsIn(input, range).filter((r) => r.revenue !== null && r.insured !== null && r.nonPay !== null)
    const add = (pick: (r: DayRow) => number | null) => rows.reduce((s, r) => s + (pick(r) ?? 0), 0)
    return { days: rows.filter(isOpenRow).length, insured: add((r) => r.insured), nonPay: add((r) => r.nonPay), total: add((r) => r.revenue) }
  }
  const [a, b] = [sum(now), sum(prev)]
  if (a.days === 0 || b.days === 0) return { why: '급여와 비급여를 나눈 매출이 두 기간에 다 있어야 견줄 수 있어요' }
  const rows: PayRow[] = [
    { id: 'insured', name: '급여', now: a.insured, prev: b.insured },
    { id: 'nonPay', name: '비급여', now: a.nonPay, prev: b.nonPay },
    { id: 'other', name: '기타', now: a.total - a.insured - a.nonPay, prev: b.total - b.insured - b.nonPay },
  ]
  return { rows, total: { now: a.total, prev: b.total }, days: { now: a.days, prev: b.days } }
}

export type NameRow = { key: string; name: string; now: number | null; prev: number | null }
const gapOf = (r: NameRow) => (r.now ?? 0) - (r.prev ?? 0)

/** 원장님별 진료비 차이(달 저장본 둘). 많이 는 차례. 한쪽에만 있는 원장님은 다른 쪽이 null */
export function splitByDoctor(now: MonthBoard, prev: MonthBoard): NameRow[] {
  const idOf = (d: MonthBoard['doctors'][number]) => d.key ?? `n:${d.name}`
  const rows = new Map<string, NameRow>()
  for (const d of now.doctors) if (d.amount !== null) rows.set(idOf(d), { key: idOf(d), name: d.name, now: d.amount, prev: null })
  for (const d of prev.doctors) {
    if (d.amount === null) continue
    const row = rows.get(idOf(d))
    if (row) row.prev = d.amount
    else rows.set(idOf(d), { key: idOf(d), name: d.name, now: null, prev: d.amount })
  }
  return [...rows.values()].sort((a, b) => gapOf(b) - gapOf(a))
}

/** 치료 묶음별 금액 차이. 한 환자가 여러 치료를 받으면 겹치므로 합이 매출 차이와 다르다(화면이 그렇게 적는다). names = 묶음 열쇠 → 이름 */
export function splitByTreatment(now: MonthBoard, prev: MonthBoard, names: ReadonlyMap<string, string>): NameRow[] {
  return [...names]
    .map(([key, name]): NameRow => ({ key, name, now: now.mix[key]?.[1] ?? null, prev: prev.mix[key]?.[1] ?? null }))
    .filter((r) => r.now !== null || r.prev !== null)
    .sort((a, b) => gapOf(b) - gapOf(a))
}
