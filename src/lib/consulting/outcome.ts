import { addDays, addMonths, compareYmd, diffDays, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import { josa } from '@/lib/calendar/josa'
import type { Basis, ClinicInput, ConsultTask, MetricId, Saving, TaskVerdict, Value } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { exactText, median, sampleOf } from './benchmark'
import { changeOf, lastWholeMonth, METRICS, metricOf, oneText, unfair, wholeMonths, type Change } from './metrics'
import { monthsBetween, sumOf, type Sum } from './period'

// 과제 시행 전후(spec consulting REQ-13218, design.md §13). 시행 앞 8주와 뒤 8주(어제까지)를 하루 평균으로 견준다.
// 같은 때 달라진 것은 '함께 달라졌다'고만 적는다 — 이 과제가 그렇게 만들었다고 말하지 않는다. 그래서 같은 창의 다른 의원 변화 · 작년 같은 때 ·
// 문 연 날 차이 · 다른 과제를 늘 함께 준다. 전후 값은 실제, 금액은 추정이다. 사람이 적은 실제 절감(Saving)과 추정을 더하지 않는다

const WINDOW = 56
const MIN_DAYS = 10
const MIN_SAMPLE = 20 // 비율 지표의 신환 · 예약 수
const MIN_OTHERS = 3
const MONTH_DAYS = 30.4
const YEAR = 364 // 요일이 맞는 1년 앞
const REGULAR_DAYS = 4 // 한 달에 이만큼은 진료해야 원장님이 바뀐 것으로 본다(하루 대진은 빼려고)
const ESTIMATE_MONTHS = 12 // 8주로 본 추정을 끝없이 늘려 쌓지 않는다

const holidays: ReadonlySet<string> = new Set(HOLIDAYS)
// 합계를 고른 과제도 하루 평균으로 견준다(앞뒤 창의 문 연 날 수가 달라서)
const PER_DAY: Partial<Record<MetricId, MetricId>> = { revenue: 'revenuePerDay', visits: 'visitsPerDay', fresh: 'freshPerDay', back: 'backPerDay' }
const MONTHLY: ReadonlySet<MetricId> = new Set<MetricId>(['laborCost', 'laborRatio', 'revenuePerStaff', 'revenuePerDoctor', 'adPerFresh'])
const RIPE: Partial<Record<MetricId, number>> = { revisit7: 7, revisit14: 14, revisit30: 30 }

export type Windows = { kind: 'weeks' | 'months'; before: DateRange; after: DateRange }
export type Side = { value: number; text: string; days: number; basis: Basis }
export type Progress = { target: number; text: string; pct: number } | { why: string }
export type Overlap = { kind: 'holiday' | 'closed' | 'off' | 'doctor' | 'task'; text: string }
/** won = 한 달 금액. 좋은 쪽이면 양수. gain = 매출 쪽, save = 나가는 돈 쪽 */
export type Effect = { won: number; kind: 'gain' | 'save'; basis: 'estimate'; text: string } | { why: string }
export type OutcomeDone = {
  state: 'done'
  metric: MetricId // 실제로 견준 지표(합계를 고른 과제는 하루 평균)
  windows: Windows
  before: Side
  after: Side
  change: Change
  peers: { value: number; n: number } | null // 같은 창의 다른 의원 변화 가운데값(change와 같은 단위)
  peersWhy: string | null
  lastYear: { value: number } | null
  lastYearWhy: string | null
  net: { value: number; minus: 'peers' | 'lastYear' | null } // 무엇을 뺐는지
  progress: Progress
  effect: Effect
  overlaps: Overlap[]
  sentences: string[]
  notes: string[]
}
export type Outcome = OutcomeDone | { state: 'none'; why: string } | { state: 'early'; label: '아직 일러요'; why: string; days: number; windows: Windows }

// ── 창과 값 ───────────────────────────────────────────────

const daysIn = ({ from, to }: DateRange) => diffDays(from, to) + 1
const shifted = ({ kind, before, after }: Windows): Windows => {
  const move = (r: DateRange): DateRange => (kind === 'weeks' ? { from: addDays(r.from, -YEAR), to: addDays(r.to, -YEAR) } : { from: `${addMonths(monthOf(r.from), -12)}-01`, to: monthRange(addMonths(monthOf(r.to), -12)).to })
  return { kind, before: move(before), after: move(after) }
}

/** 달 단위 지표는 시행한 달을 빼고(1일에 시행했으면 넣고) 앞뒤 두 달까지. 시행 뒤 다 찬 달이 없으면 after가 거꾸로 선다 */
function windowsOf(metric: MetricId, startedOn: string, today: string): Windows {
  if (MONTHLY.has(metric)) {
    const month = monthOf(startedOn)
    const first = startedOn.endsWith('-01') ? month : addMonths(month, 1)
    const last = [addMonths(first, 1), lastWholeMonth(today)].sort()[0]
    return { kind: 'months', before: { from: `${addMonths(month, -2)}-01`, to: monthRange(addMonths(month, -1)).to }, after: { from: `${first}-01`, to: monthRange(last).to } }
  }
  const [end, yesterday] = [addDays(startedOn, WINDOW - 1), addDays(today, -1)]
  return { kind: 'weeks', before: { from: addDays(startedOn, -WINDOW), to: addDays(startedOn, -1) }, after: { from: startedOn, to: compareYmd(end, yesterday) < 0 ? end : yesterday } }
}

/** raw = 센 그대로(빠진 날 · 회사 부담금이 섞였는지 견줄 때 본다) */
type Measured = { value: number; days: number; raw: Value } | { value: null; days: number; why: string }

/** 창 하나의 값. 숫자가 든 날이 열흘, 비율은 신환 · 예약이 스무 명은 있어야 값으로 친다 */
function measure(metric: MetricId, input: ClinicInput, range: DateRange): Measured {
  if (compareYmd(range.from, range.to) > 0) return { value: null, days: 0, why: '아직 다 찬 달이 없어요' }
  if (metric === 'laborCost') {
    const months = wholeMonths(range).flatMap((m) => {
      const v = metricOf(metric, input, monthRange(m))
      return v.value === null ? [] : [v]
    })
    if (months.length === 0) return { value: null, days: 0, why: '급여를 적은 달이 없어요' }
    const value = Math.trunc(months.reduce((s, v) => s + v.value, 0) / months.length)
    const days = months.reduce((s, v) => s + v.days, 0)
    const burdens = new Set(months.map((v) => v.burden))
    return { value, days, raw: { value, basis: months[0].basis, days, missing: 0, burden: burdens.size > 1 ? 'mixed' : months[0].burden } }
  }
  const sum = sumOf(input.series, range, input.facts, input.today)
  const v = metricOf(metric, input, range, sum)
  if (v.value === null) return { value: null, days: 0, why: v.why }
  if (v.days < MIN_DAYS) return { value: null, days: v.days, why: `숫자가 든 날이 ${v.days}일이에요(${MIN_DAYS}일은 있어야 견줘요)` }
  const sample = sampleOf(metric, sum)
  if (sample !== null && sample.n < MIN_SAMPLE) return { value: null, days: v.days, why: `${sample.unit} ${sample.n}${sample.unit === '예약이' ? '건' : '명'}뿐이에요(${MIN_SAMPLE}${sample.unit === '예약이' ? '건' : '명'}은 있어야 견줘요)` }
  // 문 연 날은 창 길이가 다르므로 4주에 며칠꼴로 바꾼다
  return { value: metric === 'openDays' ? (v.value / daysIn(range)) * 28 : v.value, days: v.days, raw: v }
}

function changeIn(metric: MetricId, input: ClinicInput, { before, after }: Windows): number | null {
  const [b, a] = [measure(metric, input, after), measure(metric, input, before)]
  if (b.value === null || a.value === null || unfair(metric, b.raw, a.raw) !== null) return null
  return changeOf(metric, b.value, a.value)?.value ?? null
}

// ── 목표 · 추정 금액 ──────────────────────────────────────────

const openPerMonth = (sum: Sum) => (sum.openDays / daysIn(sum.range)) * MONTH_DAYS

/** 과제에 적은 목표를 견주는 단위로. 합계 지표의 목표는 한 달 값으로 본다 */
function targetOf(task: ConsultTask, sum: Sum): number | null {
  if (task.target === null || task.metric === null) return null
  if (task.metric === 'openDays') return (task.target / MONTH_DAYS) * 28
  if (PER_DAY[task.metric] === undefined) return task.target
  return sum.openDays === 0 ? null : task.target / openPerMonth(sum)
}

function progressOf(task: ConsultTask, metric: MetricId, before: number, now: number, sum: Sum): Progress {
  const target = targetOf(task, sum)
  if (target === null) return { why: '과제에 목표를 적으면 달성률을 볼 수 있어요' }
  const { better } = METRICS[metric]
  const reached = better === 'up' ? before >= target : better === 'down' ? before <= target : before === target
  if (reached) return { why: `시행 전에 이미 목표(${exactText(metric, target)})에 닿아 있었어요` }
  const pct = ((now - before) / (target - before)) * 100
  const goal = exactText(metric, target)
  const text = pct >= 100 ? `목표 ${goal}에 닿았어요` : pct > 0 ? `목표 ${goal}까지 가야 할 거리의 ${oneText(pct)}%를 왔어요` : `목표 ${goal} 쪽으로 아직 움직이지 않았어요`
  return { target, pct, text }
}

const NO_WON = '이 지표는 금액으로 바꾸지 않아요'

/** 남은 차이(net)에 해당하는 한 달 금액. 시행 전 창의 하루 값과 문 연 날로 셈해, 뒤 창의 휴진이 섞이지 않게 한다 */
function effectOf(metric: MetricId, net: number, before: number, sum: Sum): Effect {
  const perVisit = sum.pair.visits > 0 ? sum.pair.revenue / sum.pair.visits : null
  const month = (total: number) => (total / daysIn(sum.range)) * MONTH_DAYS
  const share = net / 100
  const make = (won: number | null, kind: 'gain' | 'save'): Effect => {
    if (won === null) return { why: '1회 진료비를 몰라 금액으로 바꿀 수 없어요' }
    const whole = Math.trunc(Math.round(won * 1000) / 1000) + 0
    const word = kind === 'gain' ? (whole >= 0 ? '매출이 는 쪽' : '매출이 준 쪽') : whole >= 0 ? '나가는 돈이 준 쪽' : '나가는 돈이 는 쪽'
    return { won: whole, kind, basis: 'estimate', text: `남은 차이를 금액으로 바꾸면 한 달 ${exactText('revenue', Math.abs(whole))}쯤이에요(추정, ${word})` }
  }
  const byVisits = (n: number) => (perVisit === null ? null : n * perVisit)
  switch (metric) {
    case 'revenuePerDay':
      return make(share * before * openPerMonth(sum), 'gain')
    case 'visitsPerDay':
    case 'freshPerDay':
    case 'backPerDay':
      return make(byVisits(share * before * openPerMonth(sum)), 'gain')
    case 'perVisit':
      return make(share * before * month(sum.visits ?? 0), 'gain')
    case 'noshowRate':
    case 'cancelRate':
      return make(byVisits(-share * month(sum.kinds.reduce((s, k) => s + k.n, 0))), 'gain')
    case 'laborCost':
      return make(-share * before, 'save')
    case 'laborRatio':
      return make(-share * month(sum.revenue ?? 0), 'save')
    case 'adPerFresh':
      return make(-share * before * month(sum.fresh ?? 0), 'save')
    default:
      return { why: NO_WON }
  }
}

// ── 겹친 일 ───────────────────────────────────────────────

const md = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`

function overlapsOf(task: ConsultTask, input: ClinicInput, { before, after }: Windows, tasks: readonly ConsultTask[]): Overlap[] {
  const out: Overlap[] = []
  const { facts } = input
  const within = (day: string, r: DateRange) => r.from <= day && day <= r.to
  const both = (kind: Overlap['kind'], name: string, count: (r: DateRange) => number) => {
    const [a, b] = [count(before), count(after)]
    if (a !== b) out.push({ kind, text: `${name} 시행 전 ${oneText(a)}일, 뒤 ${oneText(b)}일이에요` })
  }
  // 쉬는 요일에 든 공휴일 · 휴진일은 문 연 날을 바꾸지 않는다
  const working = (day: string) => (facts === null ? weekdayOf(day) !== 7 : facts.hours[weekdayOf(day) - 1] != null)
  both('holiday', '진료하는 요일의 공휴일이', (r) => eachDay(r).filter((d) => holidays.has(d) && working(d)).length)
  if (facts !== null) {
    const { closedDates, offs } = facts
    both('closed', '휴진일이', (r) => closedDates.filter((d) => within(d, r) && working(d) && !holidays.has(d)).length)
    both('off', '원장님이 쉰 날이', (r) => offs.filter((o) => within(o.day, r)).reduce((s, o) => s + (o.part === null ? 1 : 0.5), 0))
  }
  const start = monthOf(after.from)
  const boards = input.months.filter((m) => m.month >= monthOf(before.from) && m.month <= monthOf(after.to))
  const namesIn = (list: typeof boards) => new Map(list.flatMap((m) => m.doctors.filter((d) => d.days >= REGULAR_DAYS).map((d) => [d.key ?? d.name, d.name] as const)))
  const [was, now] = [boards.filter((m) => m.month < start), boards.filter((m) => m.month >= start)]
  const last = now[now.length - 1]
  if (was.length > 0 && last && last.doctors.length > 0) {
    const [old, current, ending] = [namesIn(was), namesIn(now), namesIn([last])]
    for (const [key, name] of current) if (old.size > 0 && !old.has(key)) out.push({ kind: 'doctor', text: `${name} 원장님이 시행 뒤 새로 진료했어요` })
    for (const [key, name] of old) if (!ending.has(key)) out.push({ kind: 'doctor', text: `${name} 원장님이 ${Number(last.month.slice(5))}월에는 진료하지 않았어요` })
  }
  for (const t of tasks) {
    if (t.id === task.id || t.clinicId !== task.clinicId || t.startedOn === null) continue
    if (within(t.startedOn, { from: before.from, to: after.to })) out.push({ kind: 'task', text: `다른 과제 ‘${t.title}’${josa(t.title, '을/를')} ${md(t.startedOn)}에 시작했어요` })
  }
  return out
}

// ── 글 ───────────────────────────────────────────────────

const isPoint = (metric: MetricId) => METRICS[metric].unit === '%'
const SMALL = { rate: 3, point: 1 } // 이보다 작은 차이는 '거의 같다'고 적는다
/** 뺀 뒤 남은 차이가 좋아졌다 · 나빠졌다고 말하기에는 너무 작은지 */
export const isSmall = (metric: MetricId, net: number) => Math.abs(net) < (isPoint(metric) ? SMALL.point : SMALL.rate)
const gapText = (metric: MetricId, value: number) => `${oneText(Math.abs(value))}${isPoint(metric) ? '%p' : '%'}`
const verb = (metric: MetricId, up: boolean) => (isPoint(metric) ? (up ? '높아졌어요' : '낮아졌어요') : up ? '늘었어요' : '줄었어요')
const moved = (metric: MetricId, value: number) => (oneText(value) === '0' ? '거의 그대로예요' : `${gapText(metric, value)} ${verb(metric, value > 0)}`)
/** 남은 차이의 방향. 값은 줄었는데 다른 의원이 더 줄었으면 '더 늘었어요'가 아니라 '덜 줄었어요'다 */
const leftover = (metric: MetricId, change: number, net: number) => (net > 0 ? (change > 0 ? `더 ${verb(metric, true)}` : `덜 ${verb(metric, false)}`) : change < 0 ? `더 ${verb(metric, false)}` : `덜 ${verb(metric, true)}`)
const LAST = '이 과제를 하는 동안 함께 달라진 숫자예요. 이 과제 하나로 달라졌다고는 말할 수 없어요.'

function sentencesOf(o: Omit<OutcomeDone, 'sentences'>): string[] {
  const { metric, windows, before, after, change, peers, lastYear, net, overlaps } = o
  const name = METRICS[metric].name
  const long = (r: DateRange) => (windows.kind === 'months' ? `${monthsBetween(r.from, r.to).length}달` : `${Math.trunc(daysIn(r) / 7) || 1}주`)
  const per = metric === 'openDays' ? '4주에 ' : windows.kind === 'months' && metric === 'laborCost' ? '한 달 ' : ''
  const [was, now] = [`시행 전 ${long(windows.before)}`, `시행 뒤 ${long(windows.after)}`]
  const out = [
    per === ''
      ? `${name}${josa(name, '이/가')} ${was} ${before.text}에서 ${now} ${after.text}${josa(after.text, '로/으로')} ${moved(metric, change.value)}.`
      : `${name}${josa(name, '이/가')} ${per}${before.text}(${was})에서 ${after.text}(${now})${josa(after.text, '로/으로')} ${moved(metric, change.value)}.`,
  ]
  if (peers) out.push(`같은 때 다른 의원 ${peers.n}곳은 가운데값으로 ${moved(metric, peers.value)}.`)
  if (lastYear) out.push(`작년 이맘때는 ${moved(metric, lastYear.value)}.`)
  if (net.minus === null) out.push('견줄 다른 의원도 작년 숫자도 없어 아무것도 빼지 않은 값이에요.')
  else {
    const what = net.minus === 'peers' ? '다른 의원들의 변화를' : '작년 이맘때 변화를'
    out.push(isSmall(metric, net.value) ? `${what} 빼면 거의 차이가 없어요.` : `${what} 빼면 ${gapText(metric, net.value)} ${leftover(metric, change.value, net.value)}.`)
  }
  if (overlaps.length > 0) out.push(`이 기간에 함께 달라진 것: ${overlaps.map((x) => x.text).join(' · ')}.`)
  return [...out, LAST]
}

// ── 과제 하나 ──────────────────────────────────────────────

/** others = 다른 의원 자료(이 의원이 섞여 있어도 뺀다), tasks = 모든 과제(겹친 시행일을 찾는 데만 쓴다). 작년까지 보려면 input에 긴 날 숫자를 넣는다 */
export function outcomeOf({ task, input, others = [], tasks = [] }: { task: ConsultTask; input: ClinicInput; others?: readonly ClinicInput[]; tasks?: readonly ConsultTask[] }): Outcome {
  const none = (why: string): Outcome => ({ state: 'none', why })
  if (task.metric === null) return none('과제에 기준 지표를 고르면 시행 전후를 견줄 수 있어요')
  if (task.startedOn === null) return none('과제에 시행일을 적으면 시행 전후를 견줄 수 있어요')
  if (compareYmd(task.startedOn, input.today) >= 0) return none('아직 시행하기 전이거나 오늘 시작했어요')
  const metric = PER_DAY[task.metric] ?? task.metric
  const windows = windowsOf(metric, task.startedOn, input.today)
  const a = measure(metric, input, windows.before)
  if (a.value === null) return none(`시행 전 숫자가 모자라요: ${a.why}`)
  const b = measure(metric, input, windows.after)
  if (b.value === null) {
    // 창이 다 지났는데도 모자라면 더 기다려도 채워지지 않는다
    const ends = windows.kind === 'weeks' ? addDays(task.startedOn, WINDOW - 1 + (RIPE[metric] ?? 0)) : monthRange(addMonths(monthOf(windows.after.from), 1)).to
    if (compareYmd(ends, input.today) < 0) return none(`시행 뒤 숫자가 모자라요: ${b.why}`)
    return { state: 'early', label: '아직 일러요', why: RIPE[metric] === undefined ? b.why : `${b.why}. 처음 온 날부터 ${RIPE[metric]}일이 지난 분만 세요`, days: b.days, windows }
  }
  const gap = unfair(metric, b.raw, a.raw)
  if (gap !== null) return none(gap)
  const change = changeOf(metric, b.value, a.value)
  if (change === null) return none('시행 전 값이 0이라 얼마나 달라졌는지 비율로 말할 수 없어요')

  const changes = others.filter((o) => o.clinic.id !== input.clinic.id).flatMap((o) => changeIn(metric, o, windows) ?? [])
  const peers = changes.length >= MIN_OTHERS ? { value: median(changes), n: changes.length } : null
  const year = changeIn(metric, input, shifted(windows))
  const lastYear = year === null ? null : { value: year }
  const minus = peers ? 'peers' : lastYear ? 'lastYear' : null
  const net: OutcomeDone['net'] = { value: change.value - ((peers ?? lastYear)?.value ?? 0), minus }

  const [sumBefore, sumAfter] = [windows.before, windows.after].map((r) => sumOf(input.series, r, input.facts, input.today))
  const side = ({ value, days }: { value: number; days: number }): Side => ({ value, days, text: exactText(metric, value), basis: 'actual' })
  const notes: string[] = []
  if (sumBefore.missing > 0 || sumAfter.missing > 0) notes.push(`숫자가 빠진 날이 시행 전 ${sumBefore.missing}일, 뒤 ${sumAfter.missing}일 있어요`)
  if (windows.kind === 'weeks' && daysIn(windows.after) < WINDOW) notes.push(`시행 뒤 ${daysIn(windows.after)}일째라 8주가 다 차면 값이 달라질 수 있어요`)
  if (RIPE[metric] !== undefined) notes.push(`시행 바로 앞 ${RIPE[metric]}일에 처음 온 분은 시행 뒤에 다시 왔을 수 있어 시행 전 값이 조금 섞여 있어요`)
  if (task.target !== null && task.metric !== metric) notes.push('과제에 적은 목표는 한 달 값으로 보고 하루 평균으로 나눴어요')
  if (windows.kind === 'months') notes.push('달 단위 지표라 시행한 달은 빼고 앞뒤 두 달까지 견줬어요')
  const done: Omit<OutcomeDone, 'sentences'> = {
    state: 'done', metric, windows, before: side({ value: a.value, days: a.days }), after: side({ value: b.value, days: b.days }), change,
    peers, peersWhy: peers ? null : `같은 때를 견줄 수 있는 다른 의원이 ${changes.length}곳이에요(${MIN_OTHERS}곳은 있어야 해요)`,
    lastYear, lastYearWhy: lastYear ? null : '작년 같은 때 숫자가 없거나 모자라요',
    net, progress: progressOf(task, metric, a.value, b.value, sumBefore), effect: isSmall(metric, net.value) ? { why: '거의 차이가 없어 금액으로 바꾸지 않았어요' } : effectOf(metric, net.value, a.value, sumBefore), overlaps: overlapsOf(task, input, windows, tasks), notes,
  }
  return { ...done, sentences: sentencesOf(done) }
}

export type TaskOutcome = { task: ConsultTask; outcome: Outcome }

/** 과제마다 전후. 그 의원 자료가 없으면 뺀다 */
export function outcomesOf(tasks: readonly ConsultTask[], inputs: Record<string, ClinicInput>): TaskOutcome[] {
  const all = Object.values(inputs)
  return tasks.flatMap((task) => {
    const input = inputs[task.clinicId]
    return input ? [{ task, outcome: outcomeOf({ task, input, others: all, tasks }) }] : []
  })
}

// ── 달마다 쌓기: 실제 절감과 추정 효과를 따로 ──────────────────────────

export type LedgerMonth = { month: string; actual: number; actualSum: number; estimate: number; estimateSum: number }
/** actual = 사람이 적은 절감액 합, estimate = 추정 효과 합. 둘은 성격이 달라 더한 값을 만들지 않는다 */
export type Ledger = { months: LedgerMonth[]; actual: number; estimate: number; notes: string[] }

/** 같은 돈을 보는 지표 묶음 */
const FAMILY: Partial<Record<MetricId, string>> = { laborCost: 'labor', laborRatio: 'labor', adPerFresh: 'ads' }

export function ledgerOf(items: readonly TaskOutcome[], savings: readonly Saving[], today: string): Ledger {
  const yesterday = addDays(today, -1)
  const effects = items.flatMap(({ task, outcome }) =>
    outcome.state === 'done' && 'won' in outcome.effect && task.startedOn !== null
      ? [{ from: task.startedOn, won: outcome.effect.won, key: `${task.clinicId}|${FAMILY[outcome.metric] ?? 'sales'}` }]
      : [],
  )
  const starts = [...savings.map((s) => s.month), ...effects.map((e) => monthOf(e.from))].sort()
  const notes = ['실제 절감은 사람이 확인해 적은 금액이고 추정 효과는 시행 전후로 어림한 금액이에요. 둘은 더하지 않아요']
  if (starts.length === 0) return { months: [], actual: 0, estimate: 0, notes }
  const end = [...savings.map((s) => s.month), ...(effects.length > 0 ? [monthOf(yesterday)] : [])].sort().at(-1) ?? starts[0]

  let overlapped = false
  const estimateIn = (month: string): number => {
    const { from, to } = monthRange(month)
    const best = new Map<string, number>()
    for (const e of effects) {
      const [first, last] = [e.from > from ? e.from : from, yesterday < to ? yesterday : to]
      if (first > last || month > addMonths(monthOf(e.from), ESTIMATE_MONTHS - 1)) continue
      const won = Math.trunc((e.won * (diffDays(first, last) + 1)) / (diffDays(from, to) + 1))
      const held = best.get(e.key)
      if (held !== undefined) overlapped = true
      if (held === undefined || Math.abs(won) > Math.abs(held)) best.set(e.key, won)
    }
    return [...best.values()].reduce((s, w) => s + w, 0)
  }
  let [actual, estimate] = [0, 0]
  const months = monthsBetween(`${starts[0]}-01`, `${end}-01`).map((month): LedgerMonth => {
    const now = { actual: savings.filter((s) => s.month === month).reduce((s, x) => s + x.amount, 0), estimate: estimateIn(month) }
    actual += now.actual
    estimate += now.estimate
    return { month, actual: now.actual, actualSum: actual, estimate: now.estimate, estimateSum: estimate }
  })
  if (overlapped) notes.push('같은 의원에서 같은 돈을 보는 과제가 겹친 달은 큰 하나만 추정에 넣었어요')
  if (effects.length > 0) notes.push(`추정은 시행 뒤 ${ESTIMATE_MONTHS}달까지만 쌓아요`)
  return { months, actual, estimate, notes }
}

// ── 사람이 정한 결과 ─────────────────────────────────────────

export const VERDICT_NAMES: Record<TaskVerdict, string> = { success: '성공', partial: '일부', fail: '실패', unclear: '모름' }
const whenOf = (t: ConsultTask) => t.doneOn ?? t.startedOn ?? t.createdAt.slice(0, 10)

/** 결과를 정한 과제만. 결과별 목록과 의원별 이력(둘 다 새 것부터) */
export function verdictLists(tasks: readonly ConsultTask[]): { lists: Record<TaskVerdict, ConsultTask[]>; byClinic: Record<string, ConsultTask[]> } {
  const lists: Record<TaskVerdict, ConsultTask[]> = { success: [], partial: [], fail: [], unclear: [] }
  const byClinic: Record<string, ConsultTask[]> = {}
  for (const t of [...tasks].sort((a, b) => compareYmd(whenOf(b), whenOf(a)))) {
    if (t.verdict === null) continue
    lists[t.verdict].push(t)
    ;(byClinic[t.clinicId] ??= []).push(t)
  }
  return { lists, byClinic }
}
