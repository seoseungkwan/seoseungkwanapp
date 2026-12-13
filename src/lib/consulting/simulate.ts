import { addMonths, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { COST_KEYS, type ClinicInput, type CostKey } from '@/types/consulting'
import { COST_NAMES, type Why } from './forecast'
import { leverOf, LEVERS, type LeverId, type LeverValues } from './levers'
import { costAt, laborOfMonth } from './metrics'
import { sumOf } from './period'

// 경영 시뮬레이터 셈(spec consulting REQ-13215, design.md §11). 지금 값은 최근 다 찬 세 달 평균이고 결과는 모두 추정이다.
// 모르는 비용은 0으로 치지 않는다 — 이익과 손익분기를 비우고 무엇이 빠졌는지 말한다. 금액은 원 정수, 원 미만 버림

const WEEKS = 4.35 // 한 달의 주 수
const MONTHS = 3
const MAX_MISSING = 3 // 이보다 많은 날이 빠진 달은 쓰지 않는다

export type CostFrom = 'actual' | 'typed' | 'missing'
export type Known = { won: number | null; from: CostFrom }
export type Baseline = {
  months: string[]
  revenue: number // 한 달
  visits: number
  openDays: number
  saturdays: number
  perVisit: number
  perDay: number // 문 연 날 하루 매출
  freshPerMonth: number
  perFresh: number // 신환 한 분의 매출: 첫 방문 + 30일 안에 한 번 더(다시 온 비율만큼)
  labor: Known // 직원 급여 + 회사 부담금
  noBurden: boolean // 직원 탭 급여에 회사 부담금이 없어 labor가 실제보다 작다
  costs: Record<Exclude<CostKey, 'staffPay'>, Known>
  varRate: number // 매출에 따라 느는 몫 = 재료비 ÷ 매출
}
type OtherCost = keyof Baseline['costs']
const OTHER = COST_KEYS.filter((k): k is OtherCost => k !== 'staffPay')

const rateOf = (material: number | null, revenue: number) => (material === null || revenue <= 0 ? 0 : Math.min(0.9, material / revenue))

export function baselineOf(input: ClinicInput): Baseline | Why {
  const now = monthOf(input.today)
  const months = Array.from({ length: MONTHS }, (_, i) => addMonths(now, i - MONTHS)).flatMap((month) => {
    const range = monthRange(month)
    const sum = sumOf(input.series, range, input.facts, input.today)
    return sum.pair.days > 0 && sum.missing <= MAX_MISSING && sum.revenue ? [{ month, sum, saturdays: eachDay(range).filter((d) => weekdayOf(d) === 6).length }] : []
  })
  if (months.length < 2) return { why: '매출과 내원이 다 찬 달이 최근 석 달 안에 두 달은 있어야 지금 값을 낼 수 있어요' }
  const add = (pick: (m: (typeof months)[number]) => number) => months.reduce((s, m) => s + pick(m), 0)
  const n = months.length
  const revenue = add((m) => m.sum.revenue ?? 0)
  const openDays = add((m) => m.sum.openDays)
  const cohort = { n: add((m) => m.sum.cohort[30].n), back: add((m) => m.sum.cohort[30].back) }
  const perVisit = add((m) => m.sum.pair.revenue) / add((m) => m.sum.pair.visits)

  const paid = months.flatMap((m) => {
    const cost = laborOfMonth(input, m.month)
    return cost?.from === 'paid' ? [cost] : []
  })
  // 회사 부담금을 적은 달이 있으면 그 달들만(섞으면 모자라게 나온다)
  const full = paid.filter((c) => c.burden)
  const used = full.length > 0 ? full : paid
  // 비용은 지금 쓰는 값: 이번 달에 처음 적었어도 쓴다
  const row = costAt(input.costs, now)
  const typedLabor = row?.staffPay ?? null
  const labor: Known = used.length > 0 ? { won: Math.trunc(used.reduce((s, c) => s + c.won, 0) / used.length), from: 'actual' } : typedLabor !== null ? { won: typedLabor, from: 'typed' } : { won: null, from: 'missing' }
  const costs = Object.fromEntries(OTHER.map((key) => [key, row?.[key] == null ? { won: null, from: 'missing' } : { won: row[key], from: 'typed' }])) as Baseline['costs']
  const perMonth = Math.trunc(revenue / n)
  return {
    months: months.map((m) => m.month),
    revenue: perMonth,
    visits: add((m) => m.sum.visits ?? 0) / n,
    openDays: openDays / n,
    saturdays: add((m) => m.saturdays) / n,
    perVisit,
    perDay: revenue / openDays,
    freshPerMonth: add((m) => m.sum.fresh ?? 0) / n,
    perFresh: perVisit * (1 + (cohort.n > 0 ? cohort.back / cohort.n : 0)),
    labor,
    noBurden: paid.length > 0 && full.length === 0,
    costs,
    varRate: rateOf(costs.material.won, perMonth),
  }
}

export type Typed = Partial<Record<CostKey, number>>

/** 화면에서 바로 넣어 본 비용을 얹는다(저장은 따로) */
export function withTyped(b: Baseline, typed: Typed): Baseline {
  const costs = { ...b.costs }
  for (const key of OTHER) if (typed[key] !== undefined) costs[key] = { won: typed[key], from: 'typed' }
  return { ...b, costs, labor: typed.staffPay === undefined ? b.labor : { won: typed.staffPay, from: 'typed' }, noBurden: b.noBurden && typed.staffPay === undefined, varRate: rateOf(costs.material.won, b.revenue) }
}

// ── 가정 하나가 바꾸는 것 ─────────────────────────────────────

/** revenue = 바뀌는 매출, fixed = 다달이 바뀌는 비용(null = 지금 값을 몰라 못 셈), own = 그 매출에 따로 드는 재료값(있으면 재료비율 대신), loan = fixed에 든 할부금 */
type Effect = { revenue: number; fixed: number | null; own?: number; invest?: number; loan?: number; openDays?: number }
type Fields = Record<string, number>

const hired = (v: Fields) => v.count * v.pay * (1 + v.burden / 100)
const moreVisits = (v: Fields, b: Baseline): Effect => ({ revenue: v.count * v.visits * b.perVisit * b.openDays, fixed: hired(v) })
const only = (fixed: number | null): Effect => ({ revenue: 0, fixed })
const timed = (hours: number, v: Fields, b: Baseline): Effect => ({ revenue: hours * v.visits * b.perVisit, fixed: hours * v.pay })

const EFFECTS: Record<LeverId, (v: Fields, b: Baseline) => Effect> = {
  doctorHire: (v, b) => ({ revenue: v.count * v.visits * (v.fill / 100) * b.perVisit * b.openDays, fixed: hired(v) }),
  ptHire: (v, b) => ({ revenue: v.count * v.perDay * v.fee * b.openDays, fixed: hired(v) }),
  nurseHire: moreVisits,
  radiologistHire: moreVisits,
  deskHire: moreVisits,
  raise: (v, b) => only(v.rate === 0 ? 0 : b.labor.won === null ? null : b.labor.won * (v.rate / 100) * (v.share / 100)),
  saturday: (v, b) => timed(v.hours * b.saturdays, v, b),
  night: (v, b) => timed(v.days * v.hours * WEEKS, v, b),
  hours: (v, b) => timed(v.hours * WEEKS, v, b),
  closedDay: (v, b) => ({ revenue: -v.days * b.perDay, fixed: 0, openDays: -v.days }),
  room: (v, b) => ({ revenue: v.count * v.perDay * v.fee * b.openDays, fixed: 0, invest: v.count * v.price }),
  bed: (v, b) => ({ revenue: v.count * v.perDay * v.fee * b.openDays, fixed: 0, invest: v.count * v.price }),
  equipment: (v, b) => {
    const loan = v.months > 0 ? v.price / v.months : 0
    return { revenue: v.perDay * v.fee * b.openDays, own: v.perDay * v.supply * b.openDays, fixed: v.upkeep + loan, invest: v.price, loan }
  },
  rent: (v) => only(v.won),
  fixed: (v) => only(v.won),
  laborOther: (v) => only(v.won),
  fresh: (v, b) => ({ revenue: b.freshPerMonth * (v.rate / 100) * b.perFresh, fixed: 0 }),
  perVisit: (v, b) => ({ revenue: b.revenue * (v.rate / 100), fixed: 0 }),
}

// ── 결과 ─────────────────────────────────────────────────

export type CaseId = 'good' | 'base' | 'bad'
export type CaseRates = Record<CaseId, number>
/** 늘어날 매출에 곱하는 비율. 줄어드는 매출과 비용에는 곱하지 않는다 */
export const DEFAULT_CASES: CaseRates = { good: 1.2, base: 1, bad: 0.7 }
export const CASE_NAMES: Record<CaseId, string> = { good: '낙관', base: '기본', bad: '보수' }

type Money = { revenue: number; cost: number | null; profit: number | null; breakevenRevenue: number | null; breakevenVisitsPerDay: number | null }
export type CaseResult = Money & {
  needVisits: number | null // 늘어난 고정비를 메우려면 한 달에 더 봐야 할 환자. 고정비가 안 늘면 0
  paybackMonths: number | null // 투자금 회수 개월. 투자가 없거나 회수 안 되면 null
  delta: { revenue: number; cost: number | null; profit: number | null }
}
export type SimResult = { now: Money; cases: Record<CaseId, CaseResult>; invest: number; missing: string[]; unknown: string[] }

const one = (n: number) => Math.round(n * 10) / 10
// 소수 셈 찌꺼기(2,750,000.0000000005)로 1원 · 한 명이 달라지지 않게 천분의 일에서 먼저 다듬는다
const tidy = (n: number) => Math.round(n * 1000) / 1000
const up = (n: number) => Math.ceil(tidy(n))
const whole = (n: number) => Math.trunc(tidy(n))

function money(b: Baseline, revenue: number, fixed: number | null, variable: number | null, varRate: number, openDays: number): Money {
  const cost = fixed === null || variable === null ? null : fixed + variable
  const breakeven = fixed === null || variable === null || varRate >= 1 ? null : Math.ceil(Math.max(0, fixed) / (1 - varRate))
  return {
    revenue,
    cost,
    profit: cost === null ? null : revenue - cost,
    breakevenRevenue: breakeven,
    breakevenVisitsPerDay: breakeven === null || openDays <= 0 || b.perVisit <= 0 ? null : one(breakeven / b.perVisit / openDays),
  }
}

export function simulate(b: Baseline, levers: LeverValues, rates: CaseRates = DEFAULT_CASES): SimResult {
  const material = b.costs.material.won
  const parts = [b.labor, ...OTHER.filter((k) => k !== 'material').map((k) => b.costs[k])]
  const fixed = parts.some((p) => p.won === null) ? null : parts.reduce((s, p) => s + (p.won ?? 0), 0)
  const missing = [...(b.labor.won === null ? [COST_NAMES.staffPay] : []), ...OTHER.filter((k) => b.costs[k].won === null).map((k) => COST_NAMES[k])]
  const now = money(b, b.revenue, fixed, material, b.varRate, b.openDays)

  const effects = LEVERS.flatMap((lever) => {
    const values = levers[lever.id]
    if (!values) return []
    const e = EFFECTS[lever.id](Object.fromEntries(lever.fields.map((f) => [f.id, values[f.id] ?? f.base])), b)
    return [{ name: lever.name, own: e.own ?? null, revenue: whole(e.revenue), fixed: e.fixed === null ? null : whole(e.fixed), invest: whole(e.invest ?? 0), loan: e.loan ?? 0, openDays: e.openDays ?? 0 }]
  })
  const total = (pick: (e: (typeof effects)[number]) => number) => effects.reduce((s, e) => s + pick(e), 0)
  const unknown = effects.filter((e) => e.fixed === null).map((e) => e.name)
  const moreFixed = unknown.length > 0 ? null : total((e) => e.fixed ?? 0)
  const invest = total((e) => e.invest)
  const loan = total((e) => e.loan)
  const gain = total((e) => Math.max(0, e.revenue))
  const loss = total((e) => Math.min(0, e.revenue))
  // 재료비율을 쓰는 매출과, 건마다 소모품 값을 따로 적은 매출(장비)을 나눈다
  const shared = { gain: total((e) => (e.own === null ? Math.max(0, e.revenue) : 0)), loss }
  const own = total((e) => e.own ?? 0)
  const openDays = Math.max(0, b.openDays + total((e) => e.openDays))

  const caseOf = (rate: number): CaseResult => {
    const added = whole(gain * rate) + loss
    const moving = shared.gain * rate + shared.loss
    // 재료비를 모르면 매출이 움직일 때 비용이 얼마나 따라 움직이는지 알 수 없다
    const variable = moving === 0 || material !== null ? whole(moving * b.varRate + own * rate) : null
    const cost = moreFixed === null || variable === null ? null : moreFixed + variable
    const profit = cost === null ? null : added - cost
    const revenue = b.revenue + added
    const after = material === null || variable === null ? null : material + variable
    const all = money(b, revenue, fixed === null || moreFixed === null ? null : fixed + moreFixed, after, after === null || revenue <= 0 ? b.varRate : after / revenue, openDays)
    const margin = b.perVisit * (1 - b.varRate)
    return {
      ...all,
      needVisits: moreFixed === null || material === null || margin <= 0 ? null : moreFixed <= 0 ? 0 : up(moreFixed / margin),
      paybackMonths: invest <= 0 || profit === null || profit + loan <= 0 ? null : Math.ceil((invest / (profit + loan)) * 10) / 10,
      delta: { revenue: added, cost, profit },
    }
  }
  return { now, cases: { good: caseOf(rates.good), base: caseOf(rates.base), bad: caseOf(rates.bad) }, invest, missing, unknown }
}

// ── 저장 모양 ─────────────────────────────────────────────

export type ScenarioState = { levers: LeverValues; cases: CaseRates; typed: Typed }
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

/** 저장할 모양: body = 다시 열 때 쓰는 고르기, result = 나란히 견줄 때 그대로 보일 그날의 결과 */
export function scenarioOf({ levers, cases, typed, baseline }: ScenarioState & { baseline: Baseline }): { body: Record<string, unknown>; result: Record<string, unknown> } {
  const { now, cases: out, invest } = simulate(withTyped(baseline, typed), levers, cases)
  return { body: { v: 1, levers, cases, typed }, result: { v: 1, months: baseline.months, now, cases: out, invest } }
}

/** 저장된 글을 다시 고르기로. 모르는 가정 · 칸과 범위 밖 값은 버린다. 모양이 아니면 null */
export function parseScenario(body: unknown): ScenarioState | null {
  if (!isRecord(body) || body.v !== 1) return null
  const levers: LeverValues = {}
  for (const [id, values] of Object.entries(isRecord(body.levers) ? body.levers : {})) {
    const lever = leverOf(id)
    if (!lever || !isRecord(values)) continue
    const kept = lever.fields.flatMap((f): [string, number][] => {
      const v = values[f.id]
      return num(v, f.min, f.max) ? [[f.id, v]] : []
    })
    if (kept.length > 0) levers[lever.id] = Object.fromEntries(kept)
  }
  const given = isRecord(body.cases) ? body.cases : {}
  const cases = { ...DEFAULT_CASES }
  for (const id of ['good', 'base', 'bad'] as const) if (num(given[id], 0, 5)) cases[id] = given[id]
  const typed: Typed = {}
  const raw = isRecord(body.typed) ? body.typed : {}
  for (const key of COST_KEYS) if (num(raw[key], 0, 10_000_000_000)) typed[key] = raw[key]
  return { levers, cases, typed }
}

const MONEY_KEYS = ['revenue', 'cost', 'profit', 'breakevenRevenue', 'breakevenVisitsPerDay'] as const
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numberOrNull = (v: unknown): v is number | null => v === null || isNumber(v)
const isMoney = (v: unknown): v is Money => isRecord(v) && isNumber(v.revenue) && MONEY_KEYS.every((k) => numberOrNull(v[k]))
const isCase = (v: unknown): v is CaseResult => {
  if (!isRecord(v) || !isRecord(v.delta)) return false
  const { needVisits, paybackMonths, delta } = v
  return isMoney(v) && numberOrNull(needVisits) && numberOrNull(paybackMonths) && isNumber(delta.revenue) && numberOrNull(delta.cost) && numberOrNull(delta.profit)
}

/** 저장한 날의 결과(나란히 견줄 때 그대로 보인다). 모양이 아니면 null */
export type SavedResult = Pick<SimResult, 'now' | 'cases' | 'invest'> & { months: string[] }
export function savedResult(result: unknown): SavedResult | null {
  if (!isRecord(result) || result.v !== 1 || !isMoney(result.now) || !isNumber(result.invest) || !isRecord(result.cases)) return null
  const { good, base, bad } = result.cases
  if (!isCase(good) || !isCase(base) || !isCase(bad)) return null
  return { now: result.now, invest: result.invest, cases: { good, base, bad }, months: Array.isArray(result.months) ? result.months.filter((m): m is string => typeof m === 'string') : [] }
}
