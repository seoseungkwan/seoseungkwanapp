import { addMonths, addMonthsToDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { ClinicInput } from '@/types/consulting'
import type { Why } from './forecast'
import { oneText, wonShort } from './metrics'
import { isOpenRow, monthsBetween, sumOf } from './period'

// 의원 성장 단계(spec consulting REQ-13221, design.md §15): 개원 12달까지는 초기, 그 뒤는 최근 12달 하루 평균 매출의 기울기로
// 성장(한 달 +1% 이상) · 정체(12달에 −3% 이하) · 안정(그 사이)을 가른다. 문 연 날 수에 흔들리지 않게 달마다 하루 평균으로 본다.
// 개원일을 모르면 단계를 정하지 않고 까닭과 흐름만 준다

export type StageId = 'early' | 'grow' | 'steady' | 'flat'
export const STAGE_NAMES: Record<StageId, string> = { early: '개원 초기', grow: '성장', steady: '안정', flat: '정체' }
export type TrendMonth = { month: string; perDay: number; openDays: number }
export type Trend = {
  key: 'revenue' | 'visits' // 매출을 모르면 내원
  months: TrendMonth[] // 숫자가 다 찬 달, 달 차례
  monthly: number // 한 달마다 %
  year: number // 이 기울기로 12달이면 %
  kind: Exclude<StageId, 'early'>
  sure: boolean // 기울기가 달마다의 들쭉날쭉보다 큰가. 거짓이면 흐름이 뚜렷하지 않다고 적는다
  text: string
}
export type Stage = {
  stage: StageId | null
  name: string | null
  why: string | null // 단계를 정하지 못한 까닭
  since: { day: string; from: 'typed' | 'data'; months: number } | null // typed = 적어 넣은 개원일, data = 읽은 자료의 첫날(개원일을 모를 때)
  trend: Trend | Why
  yoy: number | null // 최근 석 달까지를 작년 같은 달과 견준 하루 평균 차이 %
  text: string
  evidence: { label: string; value: string }[]
  checks: string[]
  rule: string
}

const SPAN = 12
const MIN_MONTHS = 6
const MIN_OPEN = 10
const MAX_MISSING = 3
const GROW = 1
const FLAT = -3
const Z = 1.64
const RULE = '개원 12달까지는 초기예요. 그 뒤는 최근 12달 하루 평균이 한 달에 1% 이상 오르면 성장, 12달에 3% 이상 내리면 정체, 그 사이면 안정으로 봐요'
const NO_OPENED = '개원일을 몰라서 단계를 정하지 않았어요. 의원 정보에 개원일을 적으면 보여요'
const CHECKS: Record<StageId, string[]> = {
  early: ['처음 오신 분이 어디에서 알고 오셨는지 접수 때 적고 있는지 확인해 봐요', '한 달 비용과 손익분기 환자 수를 함께 적어 보고, 몇 달치 운영비가 있는지 봐요'],
  grow: ['환자가 많아진 만큼 기다리는 시간이 길어지지 않는지 시간대별 접수와 함께 봐요', '직원 근무가 몰리는 시간에 맞는지 확인해 봐요'],
  steady: ['지금 숫자를 지켜 주는 것이 무엇인지(요일 · 원장님 · 오래 다니신 분) 원장님과 함께 정리해 봐요', '다음에 바꿔 볼 것을 하나만 정해 시행일을 적어 봐요'],
  flat: ['내려가기 시작한 달에 원장님 · 직원 · 주변 의원에서 바뀐 것이 있었는지 여쭤봐요', '‘왜 달라졌나요’에서 문 연 날 · 신환 · 재진 · 진료비 가운데 무엇이 줄었는지 먼저 봐요'],
}
const ASK_OPENED = '의원 정보에 개원일을 적으면 어느 단계인지 볼 수 있어요'

const dot = (day: string) => `${day.slice(0, 4)}.${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`
const first = (month: string) => `${month}-01`

/** 그 달 하루 평균. 문 연 날이 적거나 숫자가 덜 들어온 달이면 null */
function perDayOf(input: ClinicInput, month: string, key: Trend['key']): TrendMonth | null {
  const sum = sumOf(input.series, monthRange(month), input.facts, input.today)
  const openDays = key === 'revenue' ? sum.revenueDays : sum.visitDays
  const value = sum[key]
  if (value === null || value <= 0 || openDays < MIN_OPEN || sum.missing > MAX_MISSING) return null
  return { month, perDay: key === 'revenue' ? Math.trunc(value / openDays) : value / openDays, openDays }
}

/** 달마다 같은 비율로 바뀐다고 보고 그은 선(로그 최소제곱) */
function trendOf(input: ClinicInput, opened: string | null): Trend | Why {
  const last = addMonths(monthOf(input.today), -1)
  const span = monthsBetween(first(addMonths(last, 1 - SPAN)), first(last)).filter((m) => opened === null || first(m) >= opened)
  const read = (key: Trend['key']) => span.flatMap((m) => perDayOf(input, m, key) ?? [])
  const money = read('revenue')
  const key = money.length >= MIN_MONTHS ? 'revenue' : 'visits'
  const months = key === 'revenue' ? money : read('visits')
  const n = months.length
  if (n < MIN_MONTHS) return { why: `숫자가 다 찬 달이 ${n}달이라 흐름을 보지 않아요. ${MIN_MONTHS}달부터 보여 드려요` }

  const points = months.map((m) => ({ x: span.indexOf(m.month), y: Math.log(m.perDay) }))
  const mean = (pick: (p: (typeof points)[number]) => number) => points.reduce((s, p) => s + pick(p), 0) / n
  const [mx, my] = [mean((p) => p.x), mean((p) => p.y)]
  const spread = points.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  const slope = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / spread
  const error = Math.sqrt(points.reduce((s, p) => s + (p.y - my - slope * (p.x - mx)) ** 2, 0) / (n - 2) / spread)
  const [monthly, year] = [(Math.exp(slope) - 1) * 100, (Math.exp(slope * SPAN) - 1) * 100]
  const kind = monthly >= GROW ? 'grow' : year <= FLAT ? 'flat' : 'steady'
  const sure = kind === 'steady' || Math.abs(slope) >= Z * error

  const name = `최근 ${n}달 하루 평균 ${key === 'revenue' ? '매출' : '내원'}`
  const moved = `${oneText(Math.abs(monthly))}%씩 ${monthly < 0 ? '내려가요' : '올라가요'}`
  const text = kind === 'steady' ? `${name}은 거의 그대로예요` : `${name}은 한 달에 ${moved}${sure ? '' : '. 다만 달마다 들쭉날쭉해서 흐름이 뚜렷하지는 않아요'}`
  return { key, months, monthly, year, kind, sure, text }
}

/** 최근 석 달 가운데 작년 같은 달도 아는 달끼리만 견준다 */
function yoyOf(input: ClinicInput, { key, months }: Trend): number | null {
  const pairs = months.slice(-3).flatMap((now) => {
    const before = perDayOf(input, addMonths(now.month, -12), key)
    return before ? [{ now, before }] : []
  })
  if (pairs.length === 0) return null
  const perDay = (rows: readonly TrendMonth[]) => rows.reduce((s, r) => s + r.perDay * r.openDays, 0) / rows.reduce((s, r) => s + r.openDays, 0)
  const before = perDay(pairs.map((p) => p.before))
  return ((perDay(pairs.map((p) => p.now)) - before) / before) * 100
}

/** 그날부터 오늘까지 다 지난 달 수 */
function monthsSince(day: string, today: string): number {
  let n = 0
  while (addMonthsToDay(day, n + 1) <= today) n++
  return n
}

function evidenceOf(since: Stage['since'], trend: Trend | null, yoy: number | null): Stage['evidence'] {
  const out: Stage['evidence'] = []
  if (since) out.push({ label: since.from === 'typed' ? '개원일' : '읽은 자료의 첫날', value: `${dot(since.day)}(${since.months}달 지남)` })
  if (trend) {
    const value = ({ perDay }: TrendMonth) => (trend.key === 'revenue' ? wonShort(perDay) : `${oneText(perDay)}명`)
    for (const m of [trend.months[0], trend.months[trend.months.length - 1]]) out.push({ label: `${m.month.slice(0, 4)}년 ${Number(m.month.slice(5, 7))}월 하루 평균`, value: value(m) })
    out.push({ label: '한 달마다 바뀐 정도', value: `${oneText(trend.monthly)}%` })
  }
  if (yoy !== null) out.push({ label: '작년 같은 달과 견준 차이', value: `${oneText(yoy)}%` })
  return out
}

export function stageOf(input: ClinicInput): Stage {
  const { today } = input
  const opened = input.info?.openedOn ?? null
  const day = opened ?? input.series.days.find(isOpenRow)?.day ?? null
  const since: Stage['since'] = day === null ? null : { day, from: opened === null ? 'data' : 'typed', months: monthsSince(day, today) }
  const trend = trendOf(input, opened)
  const known = 'why' in trend ? null : trend
  const early = opened !== null && addMonthsToDay(opened, SPAN) >= today
  const stage = opened === null ? null : early ? 'early' : (known?.kind ?? null)
  const why = stage !== null ? null : opened === null ? NO_OPENED : 'why' in trend ? trend.why : null

  const head = () => {
    if (stage === 'early') return `개원한 지 ${since?.months ?? 0}달이 지난 ‘개원 초기’예요`
    if (stage !== null) return `지금은 ‘${STAGE_NAMES[stage]}’ 단계로 보여요`
    return opened === null && day !== null ? `개원일을 몰라서 읽은 자료의 첫날(${dot(day)})부터 본 흐름만 보여 드려요` : (why ?? '')
  }
  const yoy = known ? yoyOf(input, known) : null
  const checks = [...(stage ? CHECKS[stage] : known ? CHECKS[known.kind] : []), ...(opened === null ? [ASK_OPENED] : [])]
  return {
    stage,
    name: stage && STAGE_NAMES[stage],
    why,
    since,
    trend,
    yoy,
    text: [head(), ...(known ? [known.text] : [])].join('. '),
    evidence: evidenceOf(since, known, yoy),
    checks,
    rule: RULE,
  }
}
