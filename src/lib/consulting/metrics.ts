import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { Basis, ClinicInput, CostRow, MetricId, Value } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { cutRange, monthsBetween, sumOf, type Sum } from './period'

// 컨설팅 지표(spec consulting REQ-13205, design.md §5). 비율은 % 숫자(45.5), 금액은 원, 사람은 명

export type MetricUnit = '원' | '명' | '%' | '일'
export type Metric = { name: string; unit: MetricUnit; better: 'up' | 'down' | null; plain: string }
const def = (name: string, unit: MetricUnit, better: Metric['better'], plain: string): Metric => ({ name, unit, better, plain })

export const METRICS: Record<MetricId, Metric> = {
  revenue: def('매출', '원', 'up', '그 기간 환자에게서 생긴 총진료비예요. 공단 부담금까지 더한 금액이에요'),
  revenuePerDay: def('하루 평균 매출', '원', 'up', '매출을 문 연 날 수로 나눈 값이에요. 쉬는 날이 많은 달도 공평하게 견줄 수 있어요'),
  visits: def('내원', '명', 'up', '날마다 다녀간 환자 수를 더한 값이에요. 같은 분이 두 번 오면 둘로 세요'),
  visitsPerDay: def('하루 평균 내원', '명', 'up', '내원을 문 연 날 수로 나눈 값이에요'),
  fresh: def('신환', '명', 'up', '우리 의원에 처음 온 환자예요'),
  freshPerDay: def('하루 평균 신환', '명', 'up', '신환을 문 연 날 수로 나눈 값이에요'),
  back: def('재진', '명', 'up', '내원에서 신환을 뺀 수예요'),
  backPerDay: def('하루 평균 재진', '명', 'up', '재진을 문 연 날 수로 나눈 값이에요'),
  openDays: def('문 연 날', '일', null, '내원이나 매출이 있던 날 수예요'),
  perVisit: def('1회 진료비', '원', 'up', '매출을 내원으로 나눈 값이에요. 환자 한 분이 한 번 올 때의 평균 진료비예요'),
  freshShare: def('신환 비율', '%', null, '내원 가운데 처음 온 환자의 몫이에요. 높다고 꼭 좋은 것은 아니고 재진이 줄어도 올라가요'),
  revisit7: def('신환 7일 재방문율', '%', 'up', '처음 온 환자 가운데 7일 안에 다시 온 분의 몫이에요. 7일이 다 지난 날만 세요'),
  revisit14: def('신환 14일 재방문율', '%', 'up', '처음 온 환자 가운데 14일 안에 다시 온 분의 몫이에요. 14일이 다 지난 날만 세요'),
  revisit30: def('신환 30일 재방문율', '%', 'up', '처음 온 환자 가운데 30일 안에 다시 온 분의 몫이에요. 30일이 다 지난 날만 세요'),
  nonPayShare: def('비급여 비중', '%', null, '매출 가운데 건강보험이 안 되는 진료비의 몫이에요'),
  rsvFresh: def('다음 예약 잡은 신환', '%', 'up', '처음 온 환자 가운데 다음 예약을 잡고 간 분의 몫이에요. 수납일지를 쓰는 의원만 나와요'),
  noshowRate: def('안 온 예약', '%', 'down', '예약 가운데 오지 않은 예약의 몫이에요'),
  cancelRate: def('취소된 예약', '%', 'down', '예약 가운데 취소된 예약의 몫이에요'),
  blockRate: def('블락 받은 비율', '%', null, '내원 가운데 블락 주사를 받은 몫이에요. 수납일지를 쓰는 의원만 나와요'),
  ptRate: def('물리치료 받은 비율', '%', null, '내원 가운데 물리치료를 받은 몫이에요. 수납일지를 쓰는 의원만 나와요'),
  laborCost: def('인건비', '원', null, '직원 급여와 회사 부담금을 더한 한 달 금액이에요. 원장님 급여는 넣지 않아요'),
  laborRatio: def('인건비율', '%', 'down', '매출 가운데 직원 인건비로 나가는 몫이에요'),
  revenuePerStaff: def('직원 1인당 매출', '원', 'up', '한 달 매출을 정규·계약 직원 수로 나눈 값이에요'),
  revenuePerDoctor: def('원장님 1인당 매출', '원', 'up', '한 달 매출을 원장님 수로 나눈 값이에요'),
  adPerFresh: def('신환 1명당 광고비', '원', 'down', '한 달 광고비를 그 달 신환으로 나눈 값이에요'),
}

// ── 글자 ─────────────────────────────────────────────────
// 보이는 숫자는 버린다(반올림 안 함). 부동소수 오차(28.999…)를 막으려고 아주 작은 값을 더한 뒤 자른다

const EPSILON = 1e-9
const MINUS = '−'
const comma = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** 짧은 돈 글(만 원 아래 버림): '1억 2,345만 원' · '9,999원' */
export function wonShort(won: number): string {
  const abs = Math.trunc(Math.abs(won) + EPSILON)
  const sign = won < 0 && abs > 0 ? MINUS : ''
  if (abs < 10_000) return `${sign}${comma(abs)}원`
  const man = Math.floor(abs / 10_000)
  const [eok, rest] = [Math.floor(man / 10_000), man % 10_000]
  return `${sign}${[eok > 0 ? `${comma(eok)}억` : '', rest > 0 ? `${comma(rest)}만` : ''].filter(Boolean).join(' ')} 원`
}

/** 버린 소수 첫째 자리 글. 소수가 0이면 정수만 */
export function oneText(n: number): string {
  const tenth = Math.trunc(Math.abs(n) * 10 + EPSILON)
  const text = `${comma(Math.floor(tenth / 10))}${tenth % 10 === 0 ? '' : `.${tenth % 10}`}`
  return n < 0 && tenth > 0 ? `${MINUS}${text}` : text
}

/** 한 사람 · 한 번에 드는 금액. 만 원으로 자르면 차이가 사라져 원까지 적는다 */
const EACH: ReadonlySet<MetricId> = new Set(['perVisit', 'adPerFresh'])

export function fmtMetric(id: MetricId, value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '–'
  const { unit } = METRICS[id]
  if (unit !== '원') return `${oneText(value)}${unit}`
  return EACH.has(id) ? `${oneText(Math.trunc(value))}원` : wonShort(value)
}

/** 바뀐 정도: 비율 지표는 %p(point), 나머지는 %(rate). good = 좋은 쪽이면 true, 좋고 나쁨이 없는 지표나 그대로면 null */
export type Change = { kind: 'rate' | 'point'; value: number; good: boolean | null }

export function changeOf(id: MetricId, now: number | null, prev: number | null): Change | null {
  if (now === null || prev === null) return null
  const { unit, better } = METRICS[id]
  if (unit !== '%' && prev <= 0) return null
  const value = unit === '%' ? now - prev : ((now - prev) / prev) * 100
  return { kind: unit === '%' ? 'point' : 'rate', value, good: better === null || value === 0 ? null : value > 0 === (better === 'up') }
}

/** 합이라 숫자가 빠진 날만큼 작아지거나 흔들리는 지표 */
const TOTALS: ReadonlySet<MetricId> = new Set(['revenue', 'visits', 'fresh', 'back', 'openDays', 'laborRatio', 'revenuePerStaff', 'revenuePerDoctor', 'adPerFresh'])
export const isTotal = (id: MetricId): boolean => TOTALS.has(id)

/** 두 값을 그대로 견주면 안 되는 까닭. null = 견줘도 된다(AC-13205.3) */
export function unfair(id: MetricId, now: Value, before: Value): string | null {
  if (now.value === null || before.value === null) return null
  if (isTotal(id) && now.missing + before.missing > 0)
    return `숫자가 빠진 날이 ${[now.missing > 0 ? `이번 ${now.missing}일` : null, before.missing > 0 ? `견준 때 ${before.missing}일` : null].filter(Boolean).join(' · ')} 있어 합계는 견주지 않았어요`
  if ((now.burden !== undefined || before.burden !== undefined) && (now.burden !== before.burden || now.burden === 'mixed')) return '회사 부담금이 든 달과 안 든 달이 섞여 견주지 않았어요'
  return null
}
/** 그대로 견줘도 되는 때만 바뀐 정도 */
export const fairChange = (id: MetricId, now: Value, before: Value): Change | null => (unfair(id, now, before) === null ? changeOf(id, now.value, before.value) : null)

// ── 달 단위 자료 ──────────────────────────────────────────

/** 그 달에 쓰는 비용 줄: 그 달이거나 그 앞 가장 가까운 줄 */
export function costAt(costs: readonly CostRow[], month: string): CostRow | null {
  let found: CostRow | null = null
  for (const row of costs) if (row.month <= month && (found === null || row.month > found.month)) found = row
  return found
}

/** 비용을 새로 적을 때의 달: 다 찬 지난달부터 쓰게(그래야 지금 보는 지난달 셈에 바로 들어간다). 이번 달 줄이 이미 있으면 그 줄을 고친다 */
export function costMonth(costs: readonly CostRow[], today: string): string {
  const [last, newest] = [lastWholeMonth(today), costAt(costs, monthOf(today))]
  return newest !== null && newest.month > last ? newest.month : last
}

/** 한 달 인건비. paid = 직원 탭 급여(+회사 부담금), typed = 적어 넣은 비용. burden = 회사 부담금이 들어 있음을 아는가 */
export function laborOfMonth(input: Pick<ClinicInput, 'facts' | 'costs'>, month: string): { won: number; from: 'paid' | 'typed'; burden: boolean } | null {
  const pay = input.facts?.pay.find((p) => p.month === month)
  if (pay && pay.staff > 0) return { won: pay.staff + (pay.employer ?? 0), from: 'paid', burden: pay.employer !== null }
  const typed = costAt(input.costs, month)?.staffPay ?? null
  return typed === null ? null : { won: typed, from: 'typed', burden: false }
}

/** 그 날 일하던 정규·계약 직원 수. 직원 탭에 사람이 없으면 null */
export function staffCountOn(input: Pick<ClinicInput, 'facts'>, day: string): number | null {
  const members = input.facts?.members ?? []
  if (members.length === 0) return null
  return members.filter((m) => m.employment !== 'part' && m.hiredOn <= day && (m.leftOn === null || m.leftOn >= day)).length
}

const REGULAR_DAYS = 4 // 한 달에 이만큼 진료해야 원장님 한 분으로 센다(하루 대진은 빼려고)

/** 원장님 수: 적어 넣은 수 → 그 달(없으면 가장 새 달) 저장본에서 4일 넘게 진료한 원장님 → 병원 정보 원장님 */
export function doctorCount(input: Pick<ClinicInput, 'facts' | 'info' | 'months'>, month: string): number | null {
  if (input.info?.doctors) return input.info.doctors
  const board = input.months.find((m) => m.month === month) ?? input.months.at(-1)
  const seen = board?.doctors.filter((d) => d.name !== NO_DOCTOR && d.days >= REGULAR_DAYS).length ?? 0
  return seen || input.facts?.doctors.length || null
}

/** 기간 안에 통째로 든 달 */
export function wholeMonths(range: DateRange): string[] {
  return monthsBetween(range.from, range.to).filter((m) => range.from <= `${m}-01` && monthRange(m).to <= range.to)
}

/** '이번 달'처럼 덜 끝난 기간을 골랐을 때 달 단위 지표가 볼 마지막 다 찬 달 */
export const lastWholeMonth = (today: string): string => addMonths(monthOf(today), -1)

// ── 지표 하나 ─────────────────────────────────────────────

const got = (value: number, days: number, missing: number, basis: Basis = 'actual'): Value => ({ value, basis, days, missing })
const no = (why: string): Value => ({ value: null, why })
const NO_VISITS = '이 기간 내원 숫자가 아직 없어요'
const NO_MONEY = '이 기간 매출 숫자가 아직 없어요'
const NO_SUNAP = '마감한 수납일지가 없어서 셀 수 없어요'
const WHOLE = '한 달을 통째로 고르면 볼 수 있어요'

type MonthlyId = 'laborCost' | 'laborRatio' | 'revenuePerStaff' | 'revenuePerDoctor' | 'adPerFresh'

/** 지표 하나. 같은 기간을 여러 지표로 셀 때는 sumOf 결과를 ready로 넘겨 다시 세지 않는다 */
export function metricOf(id: MetricId, input: ClinicInput, range: DateRange, ready?: Sum): Value {
  const cut = cutRange(range, input.today)
  const sum = ready ?? sumOf(input.series, cut, input.facts, input.today)
  const whole = (value: number | null, days: number, why: string) => (value === null ? no(why) : got(value, days, sum.missing))
  const perDay = (total: number | null, days: number, why: string) => (total === null || days === 0 ? no(why) : got(total / days, days, sum.missing))
  const share = (part: number, all: number, days: number, why: string) => (all <= 0 ? no(why) : got((part / all) * 100, days, sum.missing))
  switch (id) {
    case 'revenue':
      return whole(sum.revenue, sum.revenueDays, NO_MONEY)
    case 'revenuePerDay':
      return sum.revenue === null || sum.revenueDays === 0 ? no(NO_MONEY) : got(Math.trunc(sum.revenue / sum.revenueDays), sum.revenueDays, sum.missing)
    case 'visits':
      return whole(sum.visits, sum.visitDays, NO_VISITS)
    case 'visitsPerDay':
      return perDay(sum.visits, sum.visitDays, NO_VISITS)
    case 'fresh':
      return whole(sum.fresh, sum.freshDays, NO_VISITS)
    case 'freshPerDay':
      return perDay(sum.fresh, sum.freshDays, NO_VISITS)
    case 'back':
      return whole(sum.back, sum.freshDays, NO_VISITS)
    case 'backPerDay':
      return perDay(sum.back, sum.freshDays, NO_VISITS)
    case 'openDays':
      return sum.openDays === 0 ? no('이 기간 숫자가 아직 없어요') : got(sum.openDays, sum.openDays, sum.missing)
    case 'perVisit':
      return sum.pair.visits === 0 ? no('내원과 매출을 둘 다 아는 날이 없어요') : got(Math.trunc(sum.pair.revenue / sum.pair.visits), sum.pair.days, sum.missing)
    case 'freshShare':
      return share(sum.fresh ?? 0, (sum.fresh ?? 0) + (sum.back ?? 0), sum.freshDays, NO_VISITS)
    case 'revisit7':
    case 'revisit14':
    case 'revisit30': {
      const days = id === 'revisit7' ? 7 : id === 'revisit14' ? 14 : 30
      const cohort = sum.cohort[days]
      return share(cohort.back, cohort.n, cohort.days, `처음 온 환자가 없거나 ${days}일이 아직 다 지나지 않았어요`)
    }
    case 'nonPayShare':
      return share(sum.split?.nonPay ?? 0, sum.split?.revenue ?? 0, sum.split?.days ?? 0, '급여와 비급여를 나눈 매출이 없어요')
    case 'rsvFresh':
      return share(sum.sunap?.rsvFresh ?? 0, sum.sunap?.fresh ?? 0, sum.sunap?.days ?? 0, NO_SUNAP)
    case 'blockRate':
      return share(sum.sunap?.block ?? 0, sum.sunap?.visits ?? 0, sum.sunap?.days ?? 0, NO_SUNAP)
    case 'ptRate':
      return share(sum.sunap?.pt ?? 0, sum.sunap?.visits ?? 0, sum.sunap?.days ?? 0, NO_SUNAP)
    case 'noshowRate':
    case 'cancelRate': {
      const hit = id === 'noshowRate' ? 'noshow' : 'cancel'
      return share(sum.kinds.reduce((s, k) => s + k[hit], 0), sum.kinds.reduce((s, k) => s + k.n, 0), sum.openDays, '예약 탭에 이 기간 예약이 없어요')
    }
    default:
      return monthly(id, input, cut)
  }
}

const NO_MONTHLY: Record<MonthlyId, string> = {
  laborCost: '급여가 없어요. 직원 탭이나 비용에 적으면 볼 수 있어요',
  laborRatio: '급여가 없어요. 직원 탭이나 비용에 적으면 볼 수 있어요',
  revenuePerStaff: '직원 탭에 등록된 직원이 없어요',
  revenuePerDoctor: '원장님 수를 몰라요. 의원 정보에 적으면 볼 수 있어요',
  adPerFresh: '광고비가 없어요. 통계 탭에 적으면 볼 수 있어요',
}

/** 그 달의 나누는 수(위)와 나뉘는 수(아래). 하나라도 모르면 null */
function monthPair(id: MonthlyId, input: ClinicInput, month: string, sum: Sum): [number, number] | null {
  const pair = (top: number | null | undefined, under: number | null): [number, number] | null => (top == null || under === null || under <= 0 ? null : [top, under])
  switch (id) {
    case 'laborCost':
      return pair(laborOfMonth(input, month)?.won, 1)
    case 'laborRatio':
      return pair(laborOfMonth(input, month)?.won, sum.revenue)
    case 'revenuePerStaff':
      return pair(sum.revenue, staffCountOn(input, monthRange(month).to))
    case 'revenuePerDoctor':
      return pair(sum.revenue, doctorCount(input, month))
    case 'adPerFresh':
      return pair(input.facts?.ads.find((a) => a.month === month)?.amount, sum.fresh)
  }
}

// 달 단위 지표. 자료가 있는 달끼리만 나눈다(인건비가 없는 달의 매출을 섞지 않는다). 여러 달이면 인건비는 합, 나머지는 달 평균
function monthly(id: MonthlyId, input: ClinicInput, range: DateRange): Value {
  const months = wholeMonths(range)
  if (months.length === 0) return no(WHOLE)
  const all = { top: 0, under: 0, days: 0, missing: 0, months: 0 }
  const burdens = new Set<boolean>()
  for (const month of months) {
    const sum = sumOf(input.series, monthRange(month), input.facts, input.today)
    const pair = monthPair(id, input, month, sum)
    if (pair === null) continue
    all.top += pair[0]
    all.under += pair[1]
    all.days += sum.openDays
    all.missing += sum.missing
    all.months++
    if (id === 'laborCost' || id === 'laborRatio') burdens.add(laborOfMonth(input, month)!.burden)
  }
  const burden = burdens.size === 0 ? {} : { burden: burdens.size > 1 ? ('mixed' as const) : burdens.has(true) ? ('in' as const) : ('out' as const) }
  if (all.months === 0) return no(NO_MONTHLY[id])
  if (id === 'laborCost') return { ...got(all.top, all.days, all.missing), ...burden }
  if (id === 'laborRatio') return { ...got((all.top / all.under) * 100, all.days, all.missing), ...burden }
  return got(Math.trunc(all.top / all.under), all.days, all.missing)
}
