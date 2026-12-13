import { groupKey } from '@/components/stats/treatmentView'
import { addMonths, monthRange } from '@/lib/analytics/dates'
import type { ClinicInput, ConsultTask, MetricId, TaskCategory, Value } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { doctorCount, fmtMetric, laborOfMonth, lastWholeMonth, METRICS, metricOf, oneText, staffCountOn, wholeMonths, wonShort } from './metrics'
import { rangeText, sumOf, type Sum } from './period'

// 의원 벤치마킹(spec consulting REQ-13216, design.md §12). 최근 다 찬 석 달을 의원끼리 견준다.
// 결과를 둘로 나눈다: core = 이름도 번호도 없는 숫자와 글(원장님용 · 로드맵 · 보고서가 쓴다), named = 의원 이름이 든 칸(관리자 화면만).
// ownerBenchmark는 core만 받는다 — 이름을 넘길 길이 없다. 평균 · 자리는 이 의원을 뺀 다른 의원들로 낸다.
// 금액(gapWon)은 추정이고 지표끼리 같은 돈을 보므로 더하지 않는다

const MONTHS = 3
const MIN_OPEN = 15 // 달마다 문 연 날이 이만큼은 있어야 다 찬 달로 본다
const PEERS = 5
export const MIN_PEERS = 3
const MIN_KNOWN = 4 // 함께 아는 항목이 이보다 적으면 비슷한지 말할 수 없다
const MIN_OVERLAP = 0.5 // 처방 코드 겹침(겹친 수 ÷ 합친 수)
const MIN_DAYS = 0.6 // 자료가 든 날 수가 큰 쪽의 이만큼은 돼야 같은 기간으로 본다
const CAP = 3 // 항목 하나가 거리를 다 정하지 않게
const FAR = 2 // 고른 의원들의 평균 거리가 이보다 멀면 '비슷한 규모'라고 믿기 어렵다

export type Why = { why: string }
export type AgeMix = readonly (readonly [label: string, people: number])[]

// ── 수 도구 ───────────────────────────────────────────────

const average = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length

/** 작은 값에서 q만큼 올라간 자리(사이는 곧게 잇는다) */
export function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low)
}
export const median = (values: readonly number[]): number => quantile(values, 0.5)

/** 의원들이 흩어진 정도(가운데값에서 떨어진 거리의 가운데값). 다 같으면 0이라 floor로 받친다 */
const spread = (values: readonly number[], floor: number) => (values.length === 0 ? floor : Math.max(floor, median(values.map((v) => Math.abs(v - median(values))))))

// ── 의원 하나 준비 ────────────────────────────────────────────

/** values = 한 번 센 지표(의원마다 여러 번 견주므로 담아 둔다) */
export type Side = { input: ClinicInput; range: DateRange; sum: Sum; ages: AgeMix | null; values: Partial<Record<MetricId, Value>> }

/** 견주는 기간 = 오늘 앞에서 다 찬 석 달 */
export function benchRange(today: string): DateRange {
  const last = lastWholeMonth(today)
  return { from: `${addMonths(last, 1 - MONTHS)}-01`, to: monthRange(last).to }
}

/** 석 달이 다 찬 의원만 견준다. 아니면 어느 달이 모자란지 */
export function sideOf(input: ClinicInput, ages: AgeMix | null = null): Side | Why {
  const range = benchRange(input.today)
  for (const month of wholeMonths(range)) {
    const { openDays } = sumOf(input.series, monthRange(month), input.facts, input.today)
    if (openDays < MIN_OPEN) return { why: `${Number(month.slice(5))}월 ${openDays === 0 ? '숫자가 없어요' : `문 연 날이 ${openDays}일뿐이에요`}(석 달 모두 ${MIN_OPEN}일 넘게 있어야 견줘요)` }
  }
  return { input, range, sum: sumOf(input.series, range, input.facts, input.today), ages: ages !== null && ages.some(([, n]) => n > 0) ? ages : null, values: {} }
}

const lastMonthOf = (s: Side) => s.range.to.slice(0, 7)

// ── 비슷한 정도 ─────────────────────────────────────────────

export type TraitId = 'revenue' | 'visits' | 'doctors' | 'staff' | 'region' | 'district' | 'ages' | 'hours'
type NumberTrait = { id: TraitId; name: string; floor: number; log?: boolean; of: (s: Side) => number | null; text: (n: number) => string }
type TextTrait = { id: TraitId; name: string; of: (s: Side) => string | null }

const NUMBER_TRAITS: readonly NumberTrait[] = [
  { id: 'revenue', name: '한 달 매출', floor: 0.1, log: true, of: (s) => (s.sum.revenue ? Math.trunc(s.sum.revenue / MONTHS) : null), text: wonShort },
  { id: 'visits', name: '한 달 내원', floor: 0.1, log: true, of: (s) => (s.sum.visits ? s.sum.visits / MONTHS : null), text: (n) => `${oneText(Math.trunc(n))}명` },
  { id: 'doctors', name: '원장님 수', floor: 1, of: (s) => doctorCount(s.input, lastMonthOf(s)), text: (n) => `${n}명` },
  { id: 'staff', name: '직원 수', floor: 2, of: (s) => staffCountOn(s.input, s.range.to), text: (n) => `${n}명` },
  { id: 'hours', name: '주 진료시간', floor: 4, of: weekHours, text: (n) => `${oneText(n)}시간` },
]
const TEXT_TRAITS: readonly TextTrait[] = [
  { id: 'region', name: '지역', of: (s) => (/^\s*$|모름/.test(s.input.clinic.region) ? null : s.input.clinic.region.trim()) },
  { id: 'district', name: '상권', of: (s) => s.input.info?.district?.trim() || null },
]
const AGES = { id: 'ages', name: '나이 구성' } as const
const AGE_UNIT = 0.1 // 환자 열 명 가운데 한 명꼴로 나이대가 다르면 거리 1

/** 한 주 진료시간(점심 뺌). 병원 정보를 저장한 적이 없으면 기본 시간표라 모르는 것으로 본다 */
function weekHours({ input: { facts } }: Side): number | null {
  if (facts === null || !facts.hoursSaved) return null
  const minutes = facts.hours.reduce((s, h) => s + (h === null ? 0 : h.close - h.open - (h.lunchFrom !== null && h.lunchTo !== null ? h.lunchTo - h.lunchFrom : 0)), 0)
  return minutes > 0 ? minutes / 60 : null
}

export type PeerItem = { id: TraitId; name: string; mine: string; theirs: string; gap: number; level: 'same' | 'near' | 'far' }
/** 비슷한 의원 한 곳(관리자만 봄). alike 100 = 아는 항목이 모두 같음 */
export type Peer = { id: string; name: string; alike: number; distance: number; items: PeerItem[]; unknown: string[] }

function agesText(mix: AgeMix): string {
  const total = mix.reduce((s, [, n]) => s + n, 0)
  const top = [...mix].sort((a, b) => b[1] - a[1])[0]
  return `${top[0]} ${oneText(Math.trunc((top[1] / total) * 100))}%로 가장 많음`
}

/** 두 나이 구성이 얼마나 다른가(0 같음 ~ 1 하나도 안 겹침) */
function agesGap(a: AgeMix, b: AgeMix): number {
  const share = (mix: AgeMix) => {
    const total = mix.reduce((s, [, n]) => s + n, 0)
    return new Map(mix.map(([label, n]) => [label, n / total]))
  }
  const [x, y] = [share(a), share(b)]
  return [...new Set([...x.keys(), ...y.keys()])].reduce((s, label) => s + Math.abs((x.get(label) ?? 0) - (y.get(label) ?? 0)), 0) / 2
}

function peersOf(me: Side, others: readonly Side[]): { peers: Peer[]; out: Out[] } {
  const scaled = (t: NumberTrait, n: number) => (t.log ? Math.log(n) : n)
  const scales = new Map(NUMBER_TRAITS.map((t) => [t.id, spread([me, ...others].flatMap((s) => t.of(s) ?? []).map((n) => scaled(t, n)), t.floor)]))
  const all = others.map((other): Peer => {
    const items: PeerItem[] = []
    const unknown: string[] = []
    const add = (t: { id: TraitId; name: string }, gap: number, mine: string, theirs: string) =>
      items.push({ id: t.id, name: t.name, mine, theirs, gap: Math.min(CAP, gap), level: gap < 0.5 ? 'same' : gap < 1.5 ? 'near' : 'far' })
    for (const t of NUMBER_TRAITS) {
      const [x, y] = [t.of(me), t.of(other)]
      if (x === null || y === null) unknown.push(t.name)
      else add(t, Math.abs(scaled(t, x) - scaled(t, y)) / (scales.get(t.id) ?? t.floor), t.text(x), t.text(y))
    }
    for (const t of TEXT_TRAITS) {
      const [x, y] = [t.of(me), t.of(other)]
      if (x === null || y === null) unknown.push(t.name)
      else add(t, x === y ? 0 : 1, x, y)
    }
    if (me.ages === null || other.ages === null) unknown.push(AGES.name)
    else add(AGES, agesGap(me.ages, other.ages) / AGE_UNIT, agesText(me.ages), agesText(other.ages))
    const distance = items.length === 0 ? CAP : average(items.map((i) => i.gap))
    return { id: other.input.clinic.id, name: other.input.clinic.name, alike: Math.trunc(100 / (1 + distance)), distance, items, unknown }
  })
  const out = all
    .filter((p) => p.items.length < MIN_KNOWN)
    .map((p): Out => ({ id: p.id, name: p.name, why: `함께 아는 항목이 ${p.items.length}가지뿐이라 비슷한지 볼 수 없어요(${p.unknown.join(' · ')} 모름)`, whole: true }))
  return { peers: all.filter((p) => p.items.length >= MIN_KNOWN).sort((a, b) => a.distance - b.distance).slice(0, PEERS), out }
}

// ── 견줄 수 있는 지표인가 ────────────────────────────────────────

/** 견주는 지표. 달 합계(매출 · 내원 …)는 문 연 날 수가 달라 하루 평균으로만 견준다 */
export const BENCH_METRICS: readonly MetricId[] = [
  'revenuePerDay', 'visitsPerDay', 'freshPerDay', 'backPerDay', 'perVisit', 'openDays', 'freshShare', 'revisit7', 'revisit30', 'nonPayShare',
  'rsvFresh', 'noshowRate', 'cancelRate', 'blockRate', 'ptRate', 'laborRatio', 'revenuePerStaff', 'revenuePerDoctor', 'adPerFresh',
]
const MONEY: ReadonlySet<MetricId> = new Set<MetricId>(['revenue', 'revenuePerDay', 'perVisit', 'laborRatio', 'revenuePerStaff', 'revenuePerDoctor'])
const LABOR: ReadonlySet<MetricId> = new Set<MetricId>(['laborCost', 'laborRatio'])
// 통계 저장본이나 수납일지가 있어야 나오는 지표(의사랑 의원은 둘 다 없다)
const BIT_ONLY: ReadonlySet<MetricId> = new Set<MetricId>(['revisit7', 'revisit14', 'revisit30', 'rsvFresh', 'blockRate', 'ptRate'])

/** 비율이 몇 명 · 몇 건에서 나왔는지와 그 하한. 사람 수로 나누는 비율만 */
export function sampleOf(id: MetricId, { cohort, sunap, kinds }: Sum): { n: number; min: number; unit: string } | null {
  if (id === 'revisit7' || id === 'revisit14' || id === 'revisit30') return { n: cohort[id === 'revisit7' ? 7 : id === 'revisit14' ? 14 : 30].n, min: 30, unit: '신환이' }
  if (id === 'rsvFresh') return { n: sunap?.fresh ?? 0, min: 20, unit: '신환이' }
  if (id === 'noshowRate' || id === 'cancelRate') return { n: kinds.reduce((s, k) => s + k.n, 0), min: 30, unit: '예약이' }
  return null
}

/** 매출이 거의 참고 금액(미납 · 할인을 못 뺀 값)인가 */
const isRough = ({ sum }: Side) => sum.revenueDays > 0 && sum.roughDays / sum.revenueDays >= 0.5

/** 석 달 인건비에 회사 부담금이 들어 있는가. 달마다 다르면 'mixed' */
function laborBasis({ input, range }: Side): 'with' | 'without' | 'mixed' {
  const kinds = new Set(
    wholeMonths(range).flatMap((month) => {
      const cost = laborOfMonth(input, month)
      return cost === null ? [] : [cost.from === 'paid' && input.facts?.pay.find((p) => p.month === month)?.employer != null ? ('with' as const) : ('without' as const)]
    }),
  )
  return kinds.size === 1 ? [...kinds][0] : 'mixed'
}

const codeSet = (codes: readonly string[]) => new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))
/** 처방 코드가 겹치는 정도: 겹친 수 ÷ 합친 수 */
export function overlap(a: readonly string[], b: readonly string[]): number {
  const [x, y] = [codeSet(a), codeSet(b)]
  const both = [...x].filter((c) => y.has(c)).length
  const all = x.size + y.size - both
  return all === 0 ? 0 : both / all
}
const groupCodes = ({ input }: Side, key: string | null | undefined) => (key ? input.facts?.groups.find((g) => groupKey(g.codes, g) === key)?.codes : undefined) ?? null

const valueOf = (id: MetricId, s: Side): Value => (s.values[id] ??= metricOf(id, s.input, s.range, s.sum))

/** 두 의원의 그 지표를 견줄 수 없는 까닭. null = 견줄 수 있음. 글에 의원 이름을 넣지 않는다 */
export function comparable(id: MetricId, a: Side, b: Side): string | null {
  if (BIT_ONLY.has(id) && [a, b].some((s) => s.input.facts?.emr === 'uisarang')) return '의사랑 의원은 이 숫자를 저장하지 않아요'
  const [x, y] = [valueOf(id, a), valueOf(id, b)]
  if (x.value === null) return x.why
  if (y.value === null) return y.why
  for (const s of [a, b]) {
    const sample = sampleOf(id, s.sum)
    if (sample && sample.n < sample.min) return `${sample.unit} ${sample.min}${id === 'noshowRate' || id === 'cancelRate' ? '건' : '명'}보다 적어 우연히 높거나 낮을 수 있어요`
  }
  if (MONEY.has(id) && isRough(a) !== isRough(b)) return '한쪽 매출이 참고 금액(미납 · 할인을 못 뺀 값)이에요'
  if (LABOR.has(id)) {
    const [p, q] = [laborBasis(a), laborBasis(b)]
    if (p !== q || p === 'mixed') return '인건비에 회사 부담금이 들어 있는지가 서로 달라요'
  }
  if (id === 'blockRate' || id === 'ptRate') {
    const pick = (s: Side) => groupCodes(s, id === 'blockRate' ? s.input.facts?.blockKey : s.input.facts?.ptKey)
    const [p, q] = [pick(a), pick(b)]
    if (p === null || q === null) return '치료 묶음에 어떤 처방이 들었는지 몰라요'
    if (overlap(p, q) < MIN_OVERLAP) return '치료 묶음에 든 처방이 절반도 겹치지 않아요'
  }
  if (Math.min(x.days, y.days) < Math.max(x.days, y.days) * MIN_DAYS) return '숫자가 든 날 수가 크게 달라요'
  return null
}

// ── 지표 한 줄 ───────────────────────────────────────────────

export type Stat = { value: number; n: number } // n = 몇 곳의 평균인지
export type BenchRow = {
  id: string // 지표 번호 또는 'rx:묶음 열쇠'
  metric: MetricId | null // null = 치료별 비율
  name: string
  better: 'up' | 'down' | null
  mine: number | null
  all: Stat | null // 견줄 수 있는 다른 의원 모두의 평균
  peer: Stat | null // 그 가운데 비슷한 의원의 평균
  top25: number | null // 비슷한 의원 가운데 좋은 쪽 25% 자리. 좋고 나쁨이 없는 지표는 null
  rank: number | null // 이 의원까지 넣은 자리(좋은 쪽부터, 좋고 나쁨이 없으면 큰 쪽부터)
  of: number
  verdict: 'strong' | 'weak' | 'even' | null
  gapWon: number | null // 상위 25% 자리까지 갔을 때 한 달 금액(추정)
  text: string
  why: string | null // 전체 평균을 못 낸 까닭
  peerWhy: string | null // 비슷한 의원 평균을 못 낸 까닭
  left: number // 기준이 달라 뺀 의원 수
}
export type CantCompare = { id: string; name: string; why: string }
export type BenchCore = {
  range: DateRange
  rangeText: string
  peers: number
  clinics: number // 석 달이 다 차서 견준 다른 의원 수
  rows: BenchRow[]
  strong: string[] // 줄 id
  weak: string[]
  room: string[] // 개선 여지가 큰 차례(추정 금액)
  cantCompare: CantCompare[]
  notes: string[]
}
export type Out = { id: string; name: string; why: string; whole?: boolean } // whole = 전체 평균에는 들어감
/** 의원 이름이 든 칸. 관리자 화면에서만 쓰고 원장님용 · AI로는 넘기지 않는다 */
export type BenchNamed = {
  peers: Peer[]
  out: Out[] // 비슷한 의원을 고를 때 빠진 곳
  values: Record<string, { id: string; name: string; value: number; peer: boolean }[]> // 줄 id → 의원마다 값, 좋은 차례
  skipped: Record<string, { id: string; name: string; why: string }[]>
}
export type Benchmark = { core: BenchCore; named: BenchNamed }

const TIE = 0.03 // 평균과 3% 안쪽(비율은 1%p)이면 거의 같다고 본다
const TIE_POINT = 1
/** 지표 글. 백만 원 아래 금액(1회 진료비 · 광고비)은 원까지 적는다 — 만 원으로 자르면 4만 4천 원과 4만 9천 원이 같아 보인다 */
export const exactText = (metric: MetricId, value: number): string => (METRICS[metric].unit === '원' && Math.abs(value) < 1_000_000 ? `${oneText(Math.trunc(value))}원` : fmtMetric(metric, value))
/** 견주기 표의 값 글. metric null = 치료별 비율 */
export const shownOf = (metric: MetricId | null, value: number) => (metric === null ? `${oneText(value)}%` : exactText(metric, value))
const isPercent = (metric: MetricId | null) => metric === null || METRICS[metric].unit === '%'

function compareText(metric: MetricId | null, name: string, mine: number, peer: Stat): string {
  const head = `${name} ${shownOf(metric, mine)} — 비슷한 의원 ${peer.n}곳 평균(${shownOf(metric, peer.value)})`
  if (isTie(metric, mine, peer.value)) return `${head}과 비슷해요`
  const gap = isPercent(metric) ? `${oneText(Math.abs(mine - peer.value))}%p` : peer.value > 0 ? `${oneText((Math.abs(mine - peer.value) / peer.value) * 100)}%` : ''
  const [more, less] = metric !== null && /명|일/.test(METRICS[metric].unit) ? ['많아요', '적어요'] : ['높아요', '낮아요']
  return [`${head}보다`, gap, mine > peer.value ? more : less].filter(Boolean).join(' ')
}
const isTie = (metric: MetricId | null, mine: number, other: number) => mine === other || Math.abs(mine - other) < (isPercent(metric) ? TIE_POINT : Math.abs(other) * TIE)

/** 상위 25%까지의 차이를 한 달 금액으로. 재방문 · 다음 예약은 금액으로 권하지 않는다(REQ-13212). 첫 방문 한 번 값만 쳐서 크게 잡지 않는다 */
function monthlyWon(id: MetricId, gap: number, { sum }: Side): number | null {
  const perVisit = sum.pair.visits > 0 ? sum.pair.revenue / sum.pair.visits : null
  const perMonth = (n: number) => n / MONTHS
  const won = (() => {
    switch (id) {
      case 'revenuePerDay':
        return gap * perMonth(sum.openDays)
      case 'visitsPerDay':
      case 'freshPerDay':
      case 'backPerDay':
        return perVisit === null ? null : gap * perVisit * perMonth(sum.openDays)
      case 'perVisit':
        return gap * perMonth(sum.visits ?? 0)
      case 'noshowRate':
      case 'cancelRate':
        return perVisit === null ? null : (gap / 100) * perMonth(sum.kinds.reduce((s, k) => s + k.n, 0)) * perVisit
      case 'laborRatio':
        return (gap / 100) * perMonth(sum.revenue ?? 0)
      case 'adPerFresh':
        return gap * perMonth(sum.fresh ?? 0)
      default:
        return null
    }
  })()
  return won === null ? null : Math.trunc(won)
}

type Entry = { id: string; name: string; value: number; peer: boolean }
type RowBase = { id: string; metric: MetricId | null; name: string; better: BenchRow['better'] }

const WHOLE_WON: ReadonlySet<MetricId> = new Set<MetricId>(['revenuePerDay', 'perVisit', 'revenuePerStaff', 'revenuePerDoctor', 'adPerFresh'])
const tidy = (metric: MetricId | null, value: number) => (metric !== null && WHOLE_WON.has(metric) ? Math.trunc(value) : value) // 금액은 원 정수

/** 뺀 까닭을 많은 차례로 '까닭 n곳' */
function reasonText(skips: readonly { why: string }[]): string {
  const counts = new Map<string, number>()
  for (const { why } of skips) counts.set(why, (counts.get(why) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).map(([why, n]) => `${why}(${n}곳)`).join(' · ')
}

function rowOf(base: RowBase, mine: Value, entries: readonly Entry[], skips: readonly { why: string }[], me: Side): BenchRow {
  const { metric, better } = base
  const blank = { all: null, peer: null, top25: null, rank: null, of: 0, verdict: null, gapWon: null, left: skips.length, peerWhy: null }
  if (mine.value === null) return { ...base, ...blank, mine: null, text: `${base.name} – ${mine.why}`, why: mine.why }
  const own = { ...base, mine: tidy(metric, mine.value), text: `${base.name} ${shownOf(metric, mine.value)}` }
  if (entries.length < MIN_PEERS) {
    const reasons = reasonText(skips)
    return { ...own, ...blank, why: `견줄 수 있는 의원이 ${entries.length}곳뿐이에요(${MIN_PEERS}곳은 있어야 해요)${reasons ? `. 뺀 까닭: ${reasons}` : ''}` }
  }
  const statOf = (list: readonly Entry[]): Stat => ({ value: tidy(metric, average(list.map((e) => e.value))), n: list.length })
  const all = statOf(entries)
  const ahead = entries.filter((e) => (better === 'down' ? e.value < own.mine : e.value > own.mine)).length
  const place = { all, rank: ahead + 1, of: entries.length + 1, why: null, left: skips.length }
  const peers = entries.filter((e) => e.peer)
  if (peers.length < MIN_PEERS) return { ...own, ...blank, ...place, peerWhy: `비슷한 의원 가운데 견줄 수 있는 곳이 ${peers.length}곳뿐이에요` }
  const peer = statOf(peers)
  const text = compareText(metric, base.name, own.mine, peer)
  if (better === null) return { ...own, ...blank, ...place, peer, text }
  const values = peers.map((e) => e.value)
  const [top, bottom] = better === 'up' ? [quantile(values, 0.75), quantile(values, 0.25)] : [quantile(values, 0.25), quantile(values, 0.75)]
  const [toTop, toBottom] = better === 'up' ? [top - own.mine, bottom - own.mine] : [own.mine - top, own.mine - bottom]
  const verdict = isTie(metric, own.mine, peer.value) ? 'even' : toTop <= 0 ? 'strong' : toBottom >= 0 ? 'weak' : 'even'
  return { ...own, ...place, peer, text, top25: tidy(metric, top), verdict, gapWon: toTop > 0 && metric !== null ? monthlyWon(metric, toTop, me) : null, peerWhy: null }
}

// ── 치료별 비율: 처방이 절반 넘게 겹치는 묶음끼리만 ───────────────────────

/** 석 달 내원 가운데 그 묶음을 받은 내원의 몫. 달 저장본 셋이 다 있어야 한다 */
function treatedShare(s: Side, key: string): Value {
  const boards = s.input.months.filter((m) => m.full && m.month >= s.range.from.slice(0, 7) && m.month <= s.range.to.slice(0, 7))
  if (boards.length < MONTHS || !s.sum.visits) return { value: null, why: '석 달 저장본이 다 있지 않아요' }
  if (boards.some((m) => m.lines[key] === undefined)) return { value: null, why: '저장본에 이 묶음이 없어요' }
  return { value: (boards.reduce((n, m) => n + m.lines[key].visits, 0) / s.sum.visits) * 100, basis: 'actual', days: s.sum.openDays, missing: s.sum.missing }
}

type Line = { base: RowBase; mine: Value; of: (other: Side) => { value: number } | Why }

function treatmentLines(me: Side): Line[] {
  return (me.input.facts?.groups ?? []).flatMap((group): Line[] => {
    if (group.codes.length === 0) return []
    const key = groupKey(group.codes, group)
    const mine = treatedShare(me, key)
    if (mine.value === null) return []
    return [{
      base: { id: `rx:${key}`, metric: null, name: `${group.name} 받은 비율`, better: null },
      mine,
      of: (other) => {
        const best = (other.input.facts?.groups ?? []).map((g) => ({ g, same: overlap(group.codes, g.codes) })).sort((a, b) => b.same - a.same)[0]
        if (!best || best.same < MIN_OVERLAP) return { why: '처방이 절반 넘게 겹치는 묶음이 없어요' }
        const theirs = treatedShare(other, groupKey(best.g.codes, best.g))
        return theirs.value === null ? { why: theirs.why } : { value: theirs.value }
      },
    }]
  })
}

const metricLine = (id: MetricId, me: Side): Line => ({
  base: { id, metric: id, name: METRICS[id].name, better: METRICS[id].better },
  mine: valueOf(id, me),
  of: (other) => {
    const why = comparable(id, me, other)
    const value = why === null ? valueOf(id, other).value : null
    return value === null ? { why: why ?? '숫자가 없어요' } : { value }
  },
})

/** ages = 의원 번호 → 나이대별 환자 수(있을 때만, 통계 저장본에서 부르는 쪽이 꺼내 준다) */
export function benchmark(target: ClinicInput, all: readonly ClinicInput[], { ages = {} }: { ages?: Record<string, AgeMix> } = {}): Benchmark | Why {
  const me = sideOf(target, ages[target.clinic.id])
  if ('why' in me) return { why: `이 의원 ${me.why}` }
  const out: Out[] = []
  const sides: Side[] = []
  for (const input of all) {
    if (input.clinic.id === target.clinic.id) continue
    const s = sideOf(input, ages[input.clinic.id])
    if ('why' in s) out.push({ id: input.clinic.id, name: input.clinic.name, why: s.why })
    else sides.push(s)
  }
  const picked = peersOf(me, sides)
  const peerIds = new Set(picked.peers.map((p) => p.id))
  const named: BenchNamed = { peers: picked.peers, out: [...out, ...picked.out], values: {}, skipped: {} }

  const rows = [...BENCH_METRICS.map((id) => metricLine(id, me)), ...treatmentLines(me)].map(({ base, mine, of }) => {
    const entries: Entry[] = []
    const skips: { id: string; name: string; why: string }[] = []
    if (mine.value !== null)
      for (const s of sides) {
        const { id, name } = s.input.clinic
        const got = of(s)
        if ('why' in got) skips.push({ id, name, why: got.why })
        else entries.push({ id, name, value: got.value, peer: peerIds.has(id) })
      }
    named.values[base.id] = [...entries].sort((a, b) => (base.better === 'down' ? a.value - b.value : b.value - a.value))
    named.skipped[base.id] = skips
    return rowOf(base, mine, entries, skips, me)
  })

  const notes = ['금액은 한 달로 어림한 추정이에요. 지표끼리 같은 돈을 겹쳐 보므로 더하지 않아요']
  if (picked.peers.length < MIN_PEERS) notes.push(`비슷한 의원이 ${picked.peers.length}곳뿐이라 비슷한 의원 평균은 낼 수 없어요. 의원 정보(원장님 수 · 직원 · 진료시간)를 채우면 더 찾을 수 있어요`)
  else if (average(picked.peers.map((p) => p.distance)) > FAR) notes.push('가장 가까운 의원들도 규모가 꽤 달라요. 참고로만 봐요')
  if (me.ages === null) notes.push('나이 구성은 몰라서 빼고 골랐어요')
  return {
    core: {
      range: me.range,
      rangeText: rangeText(me.range),
      peers: picked.peers.length,
      clinics: sides.length,
      rows,
      strong: rows.filter((r) => r.verdict === 'strong').map((r) => r.id),
      weak: rows.filter((r) => r.verdict === 'weak').map((r) => r.id),
      room: rows.filter((r) => (r.gapWon ?? 0) > 0 && r.verdict !== 'strong').sort((a, b) => (b.gapWon ?? 0) - (a.gapWon ?? 0)).map((r) => r.id),
      cantCompare: rows.flatMap((r) => (r.why === null ? [] : [{ id: r.id, name: r.name, why: r.why }])),
      notes,
    },
    named,
  }
}

// ── 원장님용 · 이름 없는 사례 ────────────────────────────────────

export type OwnerRow = { id: string; name: string; mine: string; peer: string; verdict: BenchRow['verdict']; text: string }
export type OwnerBench = { basis: string; rows: OwnerRow[]; good: string[]; check: string[] }

/** 원장님용: 비슷한 의원 몇 곳의 평균만. 자리 · 상위 25% · 추정 금액 · 뺀 까닭은 넣지 않는다. core에는 이름이 없어 넘어올 길도 없다 */
export function ownerBenchmark(core: BenchCore): OwnerBench {
  const rows = core.rows.flatMap((r): OwnerRow[] =>
    r.mine === null || r.peer === null ? [] : [{ id: r.id, name: r.name, mine: shownOf(r.metric, r.mine), peer: shownOf(r.metric, r.peer.value), verdict: r.verdict, text: r.text }],
  )
  const texts = (verdict: BenchRow['verdict']) => rows.filter((r) => r.verdict === verdict).map((r) => r.text)
  return { basis: `${core.rangeText} · 비슷한 의원 ${core.peers}곳 평균`, rows, good: texts('strong'), check: texts('weak') }
}

export const CASE_WHO = '비슷한 규모의 의원'
export type SharedCase = { who: typeof CASE_WHO; category: TaskCategory; title: string; verdict: 'success' | 'partial'; metric: MetricId | null; metricName: string | null }

const KINDS = '정형외과|마취통증의학과|통증의학과|재활의학과|신경외과|가정의학과|영상의학과|한의원|의원|병원|클리닉|내과|외과'
const KIND_TAIL = new RegExp(`(?:${KINDS})+$`)
// 성 한 글자 + 원장('정 원장님'). 부원장 · 각 원장은 사람 이름이 아니다
const SURNAME = /(^|[^가-힣])[김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국] ?(원장)/g
const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const spaced = (word: string) => [...word.replace(/\s/g, '')].map(escape).join('\\s*')
const longFirst = (words: string[]) => [...new Set(words)].sort((a, b) => b.length - a.length)
const swap = (words: readonly RegExp[], as: string) => (text: string) => words.reduce((out, re) => out.replace(re, as), text)

/** 의원 이름 전체와 앞부분(‘가나정형외과의원’ → ‘가나’ + 뒤 낱말)을 as로. 낱말 사이 빈칸은 있어도 없어도 같다.
 *  앞부분만 쓴 글은 낱말이 거기서 시작할 때만 가린다(‘이다라 원장님’이 ‘다라의원’ 때문에 깨지지 않게) */
export function clinicMask(all: readonly Pick<ClinicInput, 'clinic'>[], as: string): (text: string) => string {
  const cores = all.flatMap(({ clinic }) => {
    const full = clinic.name.replace(/\s/g, '')
    const core = full.replace(KIND_TAIL, '')
    return core.length >= 2 ? [core] : full.length >= 2 ? [full] : []
  })
  return swap(longFirst(cores).map((w) => new RegExp(`${spaced(w)}\\s*(?:${KINDS})+|(?<![가-힣])${spaced(w)}`, 'g')), as)
}

/** 글에서 의원 이름(clinicMask)과 원장님 이름을 지운다 */
export function nameMask(all: readonly ClinicInput[], clinicAs = ''): (text: string) => string {
  const people = all.flatMap(({ facts, months }) => [...(facts?.doctors ?? []), ...months.flatMap((m) => m.doctors)].map((d) => d.name.replace(/\s/g, ''))).filter((n) => n.length >= 2)
  const clinics = clinicMask(all, clinicAs)
  const doctors = swap(longFirst(people).map((w) => new RegExp(`${spaced(w)}\\s*(?:원장님|원장)?`, 'g')), '원장님')
  return (text) => doctors(clinics(text)).replace(SURNAME, '$1$2').replace(/\s+/g, ' ').trim()
}

/** 관리자가 '이름 없이 보기'로 정한 성공 · 일부 성공 과제. 비슷한 의원 것만, 제목만 이름을 지워 준다(자세한 글 · 결과 메모 · 담당자는 넣지 않는다) */
export function sharedCases(tasks: readonly ConsultTask[], all: readonly ClinicInput[], peers: readonly { id: string }[]): SharedCase[] {
  const mask = nameMask(all)
  const near = new Set(peers.map((p) => p.id))
  return tasks.flatMap((t): SharedCase[] => {
    if (!t.shared || !near.has(t.clinicId) || (t.verdict !== 'success' && t.verdict !== 'partial')) return []
    const title = mask(t.title)
    return title === '' ? [] : [{ who: CASE_WHO, category: t.category, title, verdict: t.verdict, metric: t.metric, metricName: t.metric === null ? null : METRICS[t.metric].name }]
  })
}
