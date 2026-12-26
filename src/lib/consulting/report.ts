import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { josa } from '@/lib/calendar/josa'
import type { Basis, Clinic, ClinicInput, ConsultTask, MetricId, ReportAudience, ReportBody, ReportEvidence, ReportItem, ReportSection, Signal } from '@/types/consulting'
import { benchmark, exactText, nameMask, ownerBenchmark, type Benchmark } from './benchmark'
import { decompose, sentenceFor, type Decomposition } from './decompose'
import { monthlyCost, nextMonthRisk, type Why } from './forecast'
import { changeOf, isTotal, METRICS, metricOf, oneText, unfair, wonShort } from './metrics'
import { outcomeOf, VERDICT_NAMES } from './outcome'
import { compareRangeOf, sumOf } from './period'
import { ACTIONS, roadmapOf, WEAK_ACTIONS, type RoadStep } from './roadmap'
import { signalsOf } from './signals'

// 규칙으로 쓰는 보고서(spec consulting REQ-13219, design.md §14). AI가 없어도 다 채워진다.
// 글의 숫자는 근거 표(evidence)에서만 온다: 줄마다 refs가 가리키는 근거에 그 숫자가 있어야 하고 strayNumbers가 찾아낸다.
// 화면은 이제 한 가지(internal)만 짓는다(phone-text REQ-21703). 아래 원장님용(owner) 규칙은 전에 저장한 보고서와 서버 경로 때문에 남겨 둔다.
// 원장님용에는 다른 의원 이름 · 부장이 적은 메모와 자세한 글 · 줄어든 금액 추정 · 의원끼리의 자리를 넣지 않는다.
// 신호와 벤치마킹은 '그 달이 끝난 날'까지의 숫자로 다시 본다(지금 숫자로 보면 지난달 보고서에 이번 달 일이 섞인다)

export type ReportArgs = {
  input: ClinicInput
  others: readonly ClinicInput[]
  tasks: readonly ConsultTask[]
  month: string
  audience: ReportAudience
  /** 승인된 의원 모두: 숫자를 못 읽은 의원의 이름도 원장님용에서 가린다 */
  clinics?: readonly Clinic[]
}

const KPIS: readonly MetricId[] = ['revenue', 'revenuePerDay', 'openDays', 'visitsPerDay', 'freshPerDay', 'backPerDay', 'perVisit', 'revisit30', 'noshowRate', 'laborRatio']
const PROBLEMS = 3
const PAST = 6
const PLAN = 6
const TREND = 12

const monthName = (month: string) => `${Number(month.slice(5, 7))}월`
const failed = <T extends object>(value: T | Why): value is Why => 'why' in value

// ── 숫자 견주기 ───────────────────────────────────────────────

const NUMBER = /\d[\d,]*(?:\.\d+)?/g
// 지표 이름에 든 숫자는 값이 아니다
const IN_NAMES = /1회 진료비|(?:7|14|30)일 (?:안에|재방문)|1인당|1명당/g
const numbersIn = (text: string) => (text.replace(IN_NAMES, '').match(NUMBER) ?? []).map((n) => n.replace(/,/g, '').replace(/^0+(?=\d)/, ''))

/** 글에 있는데 그 줄의 근거에는 없는 숫자. 빈 목록이면 맞다 */
export function strayNumbers(item: Pick<ReportItem, 'text' | 'sub' | 'refs'>, evidence: readonly ReportEvidence[]): string[] {
  const rows = evidence.filter((e) => item.refs.includes(e.id))
  const known = new Set(rows.flatMap((e) => numbersIn(`${e.label} ${e.value} ${e.note ?? ''}`)))
  return [...new Set(numbersIn(`${item.text} ${item.sub ?? ''}`))].filter((n) => !known.has(n))
}

/** 근거 표를 채우는 손. 같은 줄은 한 번만 넣는다 */
function bookOf() {
  const list: ReportEvidence[] = []
  const add = (label: string, value: string, basis: Basis = 'actual', note?: string): string => {
    const same = list.find((e) => e.label === label && e.value === value && e.basis === basis)
    if (same) return same.id
    const id = `E${list.length + 1}`
    list.push({ id, label, value, basis, ...(note ? { note } : {}) })
    return id
  }
  /** 다른 셈이 준 글을 그대로 쓸 때: 근거에 없는 숫자(두 값으로 셈한 %, 차이)를 '셈한 값' 줄로 함께 적는다 */
  const cover = (item: ReportItem, label: string, basis: Basis): ReportItem => {
    const left = strayNumbers(item, list)
    if (left.length === 0) return item
    const pieces = `${item.text} ${item.sub ?? ''}`.match(/\d[\d,]*(?:\.\d+)?(?:억 \d[\d,]*만 원|억 원|만 원|원|%p|%|명|건|일|주|달|번|곳|월|)/g) ?? []
    const value = [...new Set(pieces.filter((p) => numbersIn(p).some((n) => left.includes(n))))].join(' · ')
    return { ...item, refs: [...item.refs, add(label, value, basis)] }
  }
  return { list, add, cover }
}
type Book = ReturnType<typeof bookOf>

// ── 자료 자르기 ───────────────────────────────────────────────

/** day 아침에 본 자료(그 앞날까지). 지금보다 뒤면 그대로 */
function inputAt(input: ClinicInput, day: string): ClinicInput {
  if (day >= input.today) return input
  const days = input.series.days.filter((d) => d.day < day)
  const month = monthOf(addDays(day, -1))
  return {
    ...input,
    today: day,
    series: { ...input.series, days, to: addDays(day, -1), lastDay: days.at(-1)?.day ?? null, appts: input.series.appts.filter((a) => a.day < day) },
    months: input.months.filter((m) => m.month <= month),
  }
}

/** '3.2% 늘었어요' · '1.4%p 낮아졌어요' · '1일 많아요' · '거의 같아요' */
function changeText(id: MetricId, now: number, before: number): string | null {
  if (id === 'openDays') return now === before ? '같아요' : `${Math.abs(now - before)}일 ${now > before ? '많아요' : '적어요'}`
  const change = changeOf(id, now, before)
  if (change === null) return null
  const size = oneText(Math.abs(change.value))
  if (size === '0') return '거의 같아요'
  return change.kind === 'point' ? `${size}%p ${change.value > 0 ? '높아졌어요' : '낮아졌어요'}` : `${size}% ${change.value > 0 ? '늘었어요' : '줄었어요'}`
}

// ── 짓기 ───────────────────────────────────────────────────

type Draft = {
  args: ReportArgs
  book: Book
  internal: boolean
  ended: ClinicInput // 그 달이 끝난 다음 날 아침의 자료
  signals: Signal[]
  parts: Decomposition | Why
  bench: Benchmark | Why
  steps: RoadStep[]
  tasks: ConsultTask[]
  hide: (text: string) => string // 사람이 적은 글에서 다른 의원 이름을 지운다(원장님용)
}

/** 이상 신호의 근거를 표에 넣고 그 번호 */
const signalRefs = (book: Book, signal: Signal) => signal.evidence.map((e) => book.add(`${signal.subject && !e.label.includes(signal.subject) ? `${signal.subject} ` : ''}${e.label}`, e.value, e.label.includes('추정') ? 'estimate' : 'actual', signal.rule))

function kpis({ args: { input, month }, book }: Draft): ReportItem[] {
  const range = monthRange(month)
  const [prev, yoy] = (['prev', 'yoy'] as const).map((kind) => compareRangeOf(range, { kind }, input.today))
  return KPIS.flatMap((id): ReportItem[] => {
    const now = metricOf(id, input, range)
    if (now.value === null) return []
    const { name } = METRICS[id]
    const value = exactText(id, now.value)
    const refs = [book.add(`${monthName(month)} ${name}`, value, now.basis, now.missing > 0 ? `숫자가 빠진 날 ${now.missing}일` : undefined)]
    const against = [[`${monthName(monthOf(prev!.from))}`, prev!], [`작년 ${monthName(month)}`, yoy!]] as const
    // 이번 달에 빠진 날이 있으면 합계는 어느 때와도 견주지 않는다
    if (isTotal(id) && now.missing > 0) return [{ id: `kpi:${id}`, text: `${name} ${value}`, sub: `숫자가 안 들어온 날이 ${now.missing}일 있어 합계는 견주지 않았어요`, refs }]
    const subs = against.flatMap(([when, at]) => {
      const before = metricOf(id, input, at)
      if (before.value !== null && unfair(id, now, before) !== null) {
        const days = before.missing
        refs.push(book.add(`${when} ${name}`, exactText(id, before.value), before.basis, days > 0 ? `숫자가 빠진 날 ${days}일` : '회사 부담금이 든 것이 달라요'))
        return [isTotal(id) && days > 0 ? `${when}은 숫자가 안 들어온 날이 ${days}일 있어 합계로 견주지 않았어요` : `${when}과는 회사 부담금이 든 것이 달라 견주지 않았어요`]
      }
      const text = before.value === null ? null : changeText(id, now.value, before.value)
      if (before.value === null || text === null) return []
      const same = text.endsWith('같아요')
      refs.push(book.add(`${when} ${name}`, exactText(id, before.value), before.basis, same ? undefined : `차이 ${text.split(' ')[0]}`))
      return [`${when}${same ? '과' : '보다'} ${text}`]
    })
    return [{ id: `kpi:${id}`, text: `${name} ${value}`, ...(subs.length > 0 ? { sub: subs.join('. ') } : {}), refs }]
  })
}

/** 무엇이 매출을 바꿨나: 큰 몫부터 */
function causes({ args: { month }, book, parts }: Draft): ReportItem[] {
  if (failed(parts)) return [{ id: 'cause:none', text: `${parts.why}. 매출과 내원이 들어오면 무엇 때문에 달라졌는지 나눠 볼 수 있어요`, refs: [] }]
  const before = monthName(addMonths(month, -1))
  const order = [...parts.parts].sort((a, b) => Math.abs(b.won) - Math.abs(a.won))
  const total = book.add(`${before}과 ${monthName(month)} 매출 차이(견준 날만)`, wonShort(parts.total), 'actual')
  const items = order.flatMap((p): ReportItem[] => {
    const text = sentenceFor(parts, p)
    if (text === undefined) return []
    const unit = p.id === 'days' ? (n: number) => `${n}일` : p.id === 'fee' ? (n: number) => exactText('perVisit', n) : (n: number) => `하루 ${oneText(n)}명`
    const refs = [total, book.add(`${p.name} ${before} → ${monthName(month)}`, `${unit(p.from)} → ${unit(p.to)}`, 'actual'), book.add(`${p.name} 때문에 달라진 매출`, wonShort(p.won), 'estimate')]
    return [book.cover({ id: `cause:${p.id}`, text, refs }, `${p.name}에서 셈한 값`, 'estimate')]
  })
  // 숫자가 안 들어온 날이 있으면 무엇을 말할 수 없는지 먼저 적는다
  const holes: ReportItem[] = parts.holes === null ? [] : [book.cover({ id: 'cause:holes', text: parts.holes.replace(/\.$/, ''), refs: [] }, '숫자가 안 들어온 날', 'actual')]
  if (items.length === 0) return [{ id: 'cause:same', text: holes.length > 0 ? `숫자가 있는 날끼리 보면 ${before}과 하루 신환 · 재진 · 1회 진료비가 거의 같아요` : `${before}과 매출이 거의 같아서 나눠 볼 만큼 달라진 것이 없어요`, refs: [total] }, ...holes]
  items[0] = { ...items[0]!, sub: holes.length > 0 ? '날 수를 빼면 가장 크게 바꾼 것으로 추정돼요' : '가장 크게 바꾼 것으로 추정돼요' }
  return [...items, ...holes, { id: 'cause:note', text: parts.note.replace(/\.$/, ''), refs: [] }]
}

type Problem = { id: string; text: string; sub: string; refs: string[]; basis: Basis; signal: Signal | null; check: string; act: string | null; won: number | null; hard: boolean }

/** 중요한 문제 셋: 이상 신호(위험 · 큰 금액 먼저), 모자라면 비슷한 의원보다 약한 지표 */
function problemsOf({ signals, bench, internal, book }: Draft): Problem[] {
  const list = signals.slice(0, PROBLEMS).map((signal): Problem => {
    const action = ACTIONS[signal.kind]
    return { id: signal.id, text: signal.title, sub: signal.detail, refs: signalRefs(book, signal), basis: 'actual', signal, check: action.check, act: action.act ?? signal.tip, won: signal.won, hard: signal.level === 'danger' }
  })
  if (list.length < PROBLEMS && !failed(bench)) {
    const { core } = bench
    const rows = [...core.room, ...core.weak.filter((id) => !core.room.includes(id))].flatMap((id) => core.rows.find((r) => r.id === id) ?? []).filter((r) => r.verdict === 'weak' && r.peer !== null && r.mine !== null && r.metric !== null)
    const owner = ownerBenchmark(core)
    for (const row of rows) {
      if (list.length >= PROBLEMS) break
      const shown = owner.rows.find((r) => r.id === row.id)
      if (!shown || row.metric === null || list.some((p) => p.signal && ACTIONS[p.signal.kind].metric === row.metric)) continue
      const step = WEAK_ACTIONS[row.metric]
      list.push({
        id: `bench:${row.id}`, text: `${row.name}${josa(row.name, '이/가')} 비슷한 의원 평균과 차이가 나요`, sub: `우리 ${shown.mine} · 비슷한 의원 ${shown.peer}`,
        refs: [book.add(`${row.name}(${core.rangeText})`, shown.mine, 'actual'), book.add(`비슷한 의원 ${core.peers}곳 평균 ${row.name}`, shown.peer, 'actual')],
        basis: 'actual', signal: null, check: step?.check ?? '환자 구성과 진료 시간부터 견줘 봐요', act: step?.act ?? null, won: internal ? row.gapWon : null, hard: false,
      })
    }
  }
  return list
}

const problemItem = ({ book, internal }: Draft, p: Problem): ReportItem => {
  const refs = [...p.refs]
  const lost = internal && p.won !== null && p.won > 0 ? wonShort(p.won) : null
  if (lost) refs.push(book.add(`‘${p.text}’ 한 달 영향`, lost, 'estimate'))
  return book.cover({ id: `problem:${p.id}`, text: p.text, sub: `${p.sub}${lost ? ` 한 달 ${lost}쯤으로 추정돼요` : ''}`, refs }, `‘${p.text}’에서 셈한 값`, 'actual')
}

function summary(draft: Draft, problems: readonly Problem[], why: readonly ReportItem[], kpi: readonly ReportItem[]): ReportItem[] {
  const { args: { month }, book, parts } = draft
  const revenue = kpi.find((k) => k.id === 'kpi:revenue')
  const perDay = kpi.find((k) => k.id === 'kpi:revenuePerDay')
  if (!revenue) return [{ id: 'sum:none', text: `${monthName(month)} 매출 숫자가 아직 없어요. 그 의원에서 매출 탭을 한 번 열면 들어와요`, refs: [book.add('보는 달', monthName(month))] }]
  const items: ReportItem[] = [{ id: 'sum:revenue', text: `${monthName(month)} ${revenue.text}이에요`, ...(revenue.sub ? { sub: revenue.sub } : {}), refs: revenue.refs }]
  if (perDay) items.push({ id: 'sum:perDay', text: `문 연 날 하루로 치면 ${perDay.text.replace('하루 평균 매출 ', '')}이에요`, ...(perDay.sub ? { sub: perDay.sub } : {}), refs: perDay.refs })
  if (!failed(parts) && parts.holes === null && why[0] && why[0].id !== 'cause:same') items.push({ id: 'sum:cause', text: `매출을 가장 크게 바꾼 것은 이거예요: ${why[0].text}`, refs: why[0].refs })
  const first = problems[0]
  items.push(
    first
      ? { ...draft.book.cover({ id: 'sum:first', text: `가장 먼저 볼 것은 ‘${first.text}’예요`, refs: first.refs }, `‘${first.text}’에서 셈한 값`, 'actual') }
      : { id: 'sum:calm', text: '정해 둔 기준을 넘은 이상 신호는 없어요', refs: [] },
  )
  return items
}

function checks({ args: { input, month }, internal, ended }: Draft, problems: readonly Problem[]): ReportItem[] {
  const items: ReportItem[] = problems.map((p) => ({ id: `check:${p.id}`, text: p.check, ...(internal && p.signal ? { sub: `여쭤볼 것: ${p.signal.ask}` } : {}), refs: [] }))
  const cost = monthlyCost(input, month)
  if (cost.missing.length > 0) items.push({ id: 'check:cost', text: `${cost.missing.join(' · ')}${josa(cost.missing.at(-1)!, '을/를')} 넣으면 이익과 손익분기까지 볼 수 있어요`, refs: [] })
  const told = new Set(items.map((i) => i.text))
  for (const note of signalsOf(ended).notes.slice(0, 2)) if (!told.has(note) && numbersIn(note).length === 0) items.push({ id: `check:note${items.length}`, text: note.replace(/\.$/, ''), refs: [] })
  return items.length > 0 ? items : [{ id: 'check:none', text: '더 확인할 것이 따로 없어요. 다음 달에도 같은 기준으로 살펴봐요', refs: [] }]
}

const URGENT = ['가장 먼저', '그다음', '이어서']
function actions(problems: readonly Problem[]): ReportItem[] {
  const items = problems.flatMap((p, i): ReportItem[] => (p.act === null ? [] : [{ id: `act:${p.id}`, text: p.act, sub: `${URGENT[i] ?? '이어서'} · ${p.hard ? '위험 신호예요' : p.signal ? '주의 신호예요' : '비슷한 의원과 차이가 나요'} · ‘${p.text}’`, refs: p.refs }]))
  return items.length > 0 ? items : [{ id: 'act:keep', text: '지금 하던 대로 이어 가면서 같은 지표를 다음 달에도 봐요', refs: [] }]
}

const dayText = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`

/** 다음 달에 할 일: 이미 적어 둔 과제가 먼저, 그다음 로드맵의 30일 안 일 */
function plan({ args: { month }, book, steps, tasks, hide }: Draft): ReportItem[] {
  const end = monthRange(addMonths(month, 1)).to
  const open = tasks.filter((t) => (t.status === 'open' || t.status === 'doing' || t.status === 'hold') && (t.due === null || t.due <= end)).sort((a, b) => ((a.due ?? '9999') < (b.due ?? '9999') ? -1 : 1))
  const mine = open.slice(0, PLAN).map((t): ReportItem => {
    const title = hide(t.title)
    const bits = [t.owner ? `담당 ${hide(t.owner)}` : '담당을 정해요', t.due ? `기한 ${dayText(t.due)}` : '기한을 정해요', t.status === 'hold' ? '멈춰 둠' : null]
    return { id: `plan:${t.id}`, text: title, sub: bits.filter(Boolean).join(' · '), refs: t.due || numbersIn(title).length > 0 ? [book.add(`적어 둔 과제 ‘${title}’`, t.due ? `기한 ${dayText(t.due)}` : '기한 없음')] : [] }
  })
  const next = steps.filter((s) => s.from !== 'task').slice(0, Math.max(0, PLAN - mine.length)).map((s): ReportItem => ({ id: `plan:${s.id}`, text: s.title, sub: `${dayText(end)}까지 · 담당을 정해요`, refs: [book.add('다음 달 끝날', dayText(end))] }))
  const items = [...mine, ...next.map((item) => book.cover(item, '할 일에 쓴 숫자', 'estimate'))]
  return items.length > 0 ? items : [{ id: 'plan:none', text: '정해 둔 과제가 없어요. 미팅에서 한 가지를 정해 담당과 기한을 적어요', refs: [] }]
}

/** 지난 과제: 시행일이 있으면 전후 견줌, 결과를 정했으면 그 말. 부장이 적은 결과 글은 부장용에도 넣지 않고 과제에서 본다 */
function past({ args: { input, others, month }, book, tasks, hide }: Draft): ReportItem[] {
  const { to } = monthRange(month)
  const since = monthRange(addMonths(month, -2)).from
  const list = tasks
    .filter((t) => t.status !== 'dropped' && ((t.startedOn !== null && t.startedOn <= to) || (t.doneOn !== null && t.doneOn >= since && t.doneOn <= to)))
    .filter((t) => t.status !== 'done' || t.doneOn === null || t.doneOn >= since)
    .sort((a, b) => ((a.startedOn ?? a.doneOn ?? '') < (b.startedOn ?? b.doneOn ?? '') ? 1 : -1))
    .slice(0, PAST)
  if (list.length === 0) return [{ id: 'past:none', text: '결과를 볼 지난 과제가 아직 없어요. 과제에 기준 지표와 시행일을 적으면 전후를 저절로 견줘요', refs: [] }]
  return list.map((t): ReportItem => {
    const title = hide(t.title)
    const verdict = t.verdict ? `결과: ${VERDICT_NAMES[t.verdict]}` : t.status === 'done' ? '끝냈어요' : '하는 중이에요'
    const refs = numbersIn(title).length > 0 ? [book.add('과제 이름', title)] : []
    if (t.metric === null || t.startedOn === null) return { id: `past:${t.id}`, text: title, sub: verdict, refs }
    const out = outcomeOf({ task: t, input, others, tasks })
    if (out.state !== 'done') return book.cover({ id: `past:${t.id}`, text: title, sub: `${verdict}. ${out.state === 'early' ? out.label : out.why}`, refs }, `‘${title}’에서 셈한 값`, 'actual')
    const { name } = METRICS[out.metric]
    refs.push(book.add(`‘${title}’ 전 ${name}`, out.before.text, out.before.basis), book.add(`‘${title}’ 뒤 ${name}`, out.after.text, out.after.basis))
    return book.cover({ id: `past:${t.id}`, text: title, sub: `${verdict}. ${name} ${out.before.text} → ${out.after.text}. 이 과제 하나로 달라졌다고는 말할 수 없어요`, refs }, `‘${title}’에서 셈한 값`, 'actual')
  })
}

function peers({ bench, internal, book }: Draft): ReportItem[] {
  if (failed(bench)) return [{ id: 'peer:none', text: `${bench.why}`, refs: numbersIn(bench.why).length > 0 ? [book.add('견주지 못한 까닭', bench.why)] : [] }]
  const { core, named } = bench
  const owner = ownerBenchmark(core)
  if (owner.rows.length === 0) return [{ id: 'peer:few', text: '견줄 만큼 비슷한 의원이 아직 모자라요', refs: [] }]
  const base = book.add('견준 기간과 의원 수', owner.basis)
  const line = (id: string, good: boolean): ReportItem[] => {
    const [row, shown] = [core.rows.find((r) => r.id === id), owner.rows.find((r) => r.id === id)]
    if (!row || !shown) return []
    const refs = [base, book.add(`${row.name}(${core.rangeText})`, shown.mine), book.add(`비슷한 의원 평균 ${row.name}`, shown.peer)]
    const room = internal && !good && row.gapWon ? wonShort(row.gapWon) : null
    if (room) refs.push(book.add(`${row.name} 차이를 한 달 금액으로`, room, 'estimate'))
    return [book.cover({ id: `peer:${id}`, text: `${row.name} ${shown.mine} · 비슷한 의원 평균 ${shown.peer}`, sub: `${good ? '더 나아요' : '살펴볼 만해요'}${room ? ` · 상위 의원만큼이면 한 달 ${room}쯤(추정)` : ''}`, refs }, `${row.name} 견줌`, 'actual')]
  }
  const items = [...core.strong.slice(0, 3).flatMap((id) => line(id, true)), ...core.weak.slice(0, 3).flatMap((id) => line(id, false))]
  const head: ReportItem = internal
    ? { id: 'peer:who', text: `견준 의원: ${named.peers.map((p) => p.name).join(' · ')}`, sub: owner.basis, refs: [base, ...(numbersIn(named.peers.map((p) => p.name).join(' ')).length > 0 ? [book.add('견준 의원', named.peers.map((p) => p.name).join(' · '))] : [])] }
    : { id: 'peer:who', text: '규모와 지역이 비슷한 의원들의 평균과 견줬어요', sub: owner.basis, refs: [base] }
  return [head, ...(items.length > 0 ? items : [{ id: 'peer:even', text: '비슷한 의원 평균과 크게 다른 것이 없어요', refs: [] }])]
}

/** 부장용: 원장님이 물으실 만한 것과 숫자로 할 수 있는 답 */
function questions(draft: Draft, problems: readonly Problem[], why: readonly ReportItem[], around: readonly ReportItem[]): ReportItem[] {
  const { args: { input, month }, book, bench, parts } = draft
  const join = (items: readonly ReportItem[]) => ({ text: items.map((i) => `${i.text}.`).join(' '), refs: [...new Set(items.flatMap((i) => i.refs))] })
  const out: ReportItem[] = []
  const cause = join(why.filter((i) => i.id !== 'cause:note').slice(0, failed(parts) || parts.holes === null ? 2 : 3))
  out.push({ id: 'q:why', text: '이번 달 매출은 왜 이렇게 나왔나요?', sub: cause.text, refs: cause.refs })
  const next = monthName(addMonths(month, 1))
  const risk = nextMonthRisk(inputAt(input, monthRange(month).to))
  if (!failed(risk) && risk.month === addMonths(month, 1)) {
    const refs = [book.add(`${next} 예상 매출`, `${wonShort(risk.revenue.low)} ~ ${wonShort(risk.revenue.high)}`, 'estimate')]
    const sub = `지금 흐름이면 ${wonShort(risk.revenue.low)}에서 ${wonShort(risk.revenue.high)} 사이로 예상돼요. ${risk.reasons.length > 0 ? risk.reasons.join('. ') : '목표나 비용과 견줘 크게 걱정되는 점은 없어요'}. 예상은 빗나갈 수 있어요`
    out.push(book.cover({ id: 'q:next', text: '다음 달은 어떨 것 같아요?', sub, refs: [...refs, book.add('다음 달', next)] }, `${next} 예상에서 셈한 값`, 'estimate'))
  }
  if (!failed(bench)) {
    const peer = join(around.filter((i) => i.id !== 'peer:who').slice(0, 3))
    out.push({ id: 'q:peers', text: '다른 의원들은 어때요?', sub: `${peer.text}`, refs: peer.refs })
  }
  const labor = metricOf('laborRatio', input, monthRange(month))
  if (labor.value !== null) {
    const text = exactText('laborRatio', labor.value)
    out.push({ id: 'q:hire', text: '사람을 더 뽑아야 할까요?', sub: `${monthName(month)} 인건비는 매출의 ${text}예요. 몰리는 시간에 근무를 옮길 수 있는지 먼저 보고, 시뮬레이터에서 채용 비용과 손익분기를 함께 봐요.`, refs: [book.add(`${monthName(month)} 인건비율`, text, labor.basis)] })
  }
  const first = problems[0]
  if (first?.signal) out.push({ id: 'q:sure', text: '그 숫자가 정말 문제인가요?', sub: `정해 둔 기준은 이래요: ${first.signal.rule}. 환자 구성이나 쉰 날 때문일 수도 있어서 먼저 확인하고 정해요.`, refs: [...first.refs, book.add(`‘${first.text}’ 기준`, first.signal.rule)] })
  if (problems.some((p) => p.signal?.kind === 'revisit' || p.signal?.kind === 'doctorRevisit')) out.push({ id: 'q:revisit', text: '다시 안 온 분이 많으면 나쁜 건가요?', sub: '치료가 끝나서 안 오신 분과 다시 오셔야 하는 분은 이 숫자로 나눌 수 없어요. 차트 몇 개를 함께 보고 정해요.', refs: [] })
  return out
}

/** 그 달까지 열두 달. 숫자가 많이 빠진 달은 null */
function trendOf(input: ClinicInput, month: string): NonNullable<ReportBody['trend']> {
  return Array.from({ length: TREND }, (_, i) => {
    const at = addMonths(month, i - TREND + 1)
    const sum = sumOf(input.series, monthRange(at), input.facts, input.today)
    const known = sum.openDays > 0 && sum.missing <= 5
    return { month: at, revenue: known ? sum.revenue : null, visits: known ? sum.visits : null }
  })
}

/** 줄 하나를 뺀다. 그 줄만 가리키던 근거도 같이 빼 다른 의원 이름 · 어림 금액이 근거 표에 남지 않게 한다. 남은 근거의 번호는 그대로다(AI 다듬기가 처음 지은 보고서와 번호로 견준다) */
export function withoutItem(report: ReportBody, sectionId: string, itemId: string): ReportBody {
  const sections = report.sections.map((s) => (s.id === sectionId ? { ...s, items: s.items.filter((i) => i.id !== itemId) } : s)).filter((s) => s.items.length > 0)
  const used = new Set(sections.flatMap((s) => s.items.flatMap((i) => i.refs)))
  return { ...report, sections, evidence: report.evidence.filter((e) => used.has(e.id)) }
}

export function buildReport(args: ReportArgs): ReportBody {
  const { input, others, month, audience } = args
  const internal = audience === 'internal'
  const after = monthRange(addMonths(month, 1)).from
  const ended = inputAt(input, after)
  const around = others.filter((o) => o.clinic.id !== input.clinic.id)
  const bench = benchmark(ended, [ended, ...around.map((o) => inputAt(o, after))])
  const { signals } = signalsOf(ended)
  const unread = (args.clinics ?? []).filter((c) => c.id !== input.clinic.id && !around.some((o) => o.clinic.id === c.id)).map((clinic) => ({ clinic, facts: null, months: [] }))
  const tasks = args.tasks.filter((t) => t.clinicId === input.clinic.id)
  const range = monthRange(month)
  const draft: Draft = {
    args: { ...args, others: around }, book: bookOf(), internal, ended, signals, bench, tasks,
    parts: decompose(input, range, compareRangeOf(range, { kind: 'prev' }, input.today)),
    steps: roadmapOf({ signals, bench: failed(bench) ? null : bench.core, tasks, today: ended.today }).columns[0]!.steps,
    hide: internal ? (text) => text : nameMask([...around, ...unread], '다른 의원'),
  }
  const problems = problemsOf(draft)
  const kpi = kpis(draft)
  const why = causes(draft)
  const peer = peers(draft)
  const none: ReportItem = { id: 'problem:none', text: '정해 둔 기준을 넘은 문제가 없어요', refs: [] }
  const sections: ReportSection[] = [
    { id: 'summary', kind: 'summary', title: '핵심 요약', items: summary(draft, problems, why, kpi) },
    { id: 'kpi', kind: 'kpi', title: `${monthName(month)} 숫자`, items: kpi },
    { id: 'problems', kind: 'problems', title: '중요한 문제', items: problems.length > 0 ? problems.map((p) => problemItem(draft, p)) : [none] },
    { id: 'causes', kind: 'causes', title: '매출이 달라진 까닭(추정)', items: why },
    { id: 'checks', kind: 'checks', title: '더 확인할 것', items: checks(draft, problems) },
    { id: 'actions', kind: 'actions', title: '개선 방법(급한 차례)', items: actions(problems) },
    { id: 'plan', kind: 'plan', title: `${monthName(addMonths(month, 1))}에 할 일`, items: plan(draft) },
    { id: 'past', kind: 'past', title: '지난 과제', items: past(draft) },
    { id: 'peers', kind: 'peers', title: internal ? '의원끼리 견주기' : '비슷한 의원과 견주기', items: peer },
    ...(internal ? [{ id: 'qna', kind: 'qna' as const, title: '원장님 예상 질문과 답', items: questions(draft, problems, why, peer) }] : []),
  ]
  // 가리키는 줄이 있는 근거만, 글에 나오는 차례로 번호를 다시 매긴다
  const order = [...new Set(sections.flatMap((s) => s.items.flatMap((i) => i.refs)))]
  const nameOf = new Map(order.map((id, i) => [id, `E${i + 1}`]))
  const evidence = order.map((id) => ({ ...draft.book.list.find((e) => e.id === id)!, id: nameOf.get(id)! }))
  const numbered = sections.filter((s) => s.items.length > 0).map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, refs: [...new Set(i.refs)].map((id) => nameOf.get(id)!) })) }))
  return {
    v: 1, title: `${input.clinic.name} ${month.slice(0, 4)}년 ${monthName(month)} 경영 보고서`, clinicName: input.clinic.name, month, audience, madeOn: input.today,
    sections: numbered, evidence, trend: trendOf(input, month), ai: false,
  }
}
