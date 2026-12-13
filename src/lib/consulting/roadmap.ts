import { addDays, compareYmd, diffDays } from '@/lib/analytics/dates'
import { particle } from '@/lib/contacts/korean'
import type { ConsultTask, MetricId, Signal, SignalKind, SignalLevel, TaskCategory, TaskDraft, TaskPriority } from '@/types/consulting'
import type { BenchCore } from './benchmark'

// 30 · 60 · 90일 개선 로드맵 초안(spec consulting AC-13221.4, design.md §15). 이상 신호 · 비슷한 의원보다 약한 지표 · 아직 안 끝난 과제를
// 세 칸에 나눠 놓는다. 위험 먼저, 같은 무게에서는 쉬운 확인이 먼저다. 사람이 고쳐서 과제로 옮기는 초안이지 정한 계획이 아니다.
// 치료나 재방문을 늘리라는 말은 쓰지 않는다(REQ-13212) — 확인 · 안내 · 근무 · 예약 · 비용처럼 운영에 관한 일만 적는다

const DAYS = [30, 60, 90] as const
export type Phase = (typeof DAYS)[number]
export type Stage = 'check' | 'act' | 'review' // 확인 · 바꾸기 · 결과 보기
const MAX_NEW = 5 // 한 칸에 새로 넣는 일(이미 있는 과제는 세지 않는다)
const MAX_WEAK = 3
const RECENT_DONE = 90 // 이 날수 안에 끝낸 같은 일은 다시 넣지 않는다

type Action = { category: TaskCategory; metric: MetricId | null; check: string; act?: string; review?: string }

/** 신호 종류마다 할 일. 글은 과제 제목이 되므로 80자 안 */
export const ACTIONS: Record<SignalKind, Action> = {
  stale: { category: 'other', metric: null, check: '비트 컴퓨터에서 웹앱을 한 번 열어 숫자가 다시 올라오는지 봐요' },
  revenue: {
    category: 'revenue', metric: 'revenuePerDay', check: '‘왜 달라졌나요’에서 날 수 · 신환 · 재진 · 1회 진료비 가운데 가장 큰 까닭을 찾아요',
    act: '가장 큰 까닭 하나를 골라 바꿀 일과 담당자를 정하고 시작해요', review: '하루 평균 매출을 시행 전후로 견줘 보고 이어 갈지 정해요',
  },
  visits: {
    category: 'desk', metric: 'visitsPerDay', check: '요일 · 시간대별 접수를 보고 비는 시간과 몰리는 시간을 나눠 봐요',
    act: '몰리는 시간의 접수 · 안내 순서를 바꾸고 비는 시간의 예약 자리를 열어요', review: '하루 평균 내원을 시행 전후로 견줘 보고 이어 갈지 정해요',
  },
  freshStreak: {
    category: 'fresh', metric: 'freshPerDay', check: '네이버 정보 · 진료 시간 · 전화번호가 맞는지, 처음 온 분이 어디서 알고 왔는지 확인해요',
    act: '틀린 안내를 고치고 알고 온 곳을 접수 때 적기 시작해요', review: '하루 평균 신환을 시행 전후로 견줘 보고 이어 갈지 정해요',
  },
  fee: {
    category: 'revenue', metric: 'perVisit', check: '급여 · 비급여 나눔과 쉬고 있는 장비가 있는지, 청구에서 빠진 항목이 있는지 확인해요',
    act: '빠진 청구 항목을 챙기는 순서를 정하고 쉬는 장비를 어떻게 할지 정해요', review: '1회 진료비를 시행 전후로 견줘 보고 이어 갈지 정해요',
  },
  revisit: {
    category: 'revisit', metric: 'revisit30', check: '경과를 봐야 하는 분께 다음에 볼 날을 안내하는지 진료실과 접수대 흐름을 확인해요',
    act: '원장님이 정한 다음 볼 날이 접수대까지 빠짐없이 전해지게 순서를 맞춰요', review: '신환 30일 재방문율을 시행 전후로 견줘 보고 안내가 빠지지 않는지 살펴요',
  },
  doctorRevisit: {
    category: 'revisit', metric: 'revisit30', check: '환자 구성(나이 · 보험 · 요일)이 달라졌는지 같은 조건으로 먼저 견줘 봐요',
    act: '구성 차이로 설명되지 않는 부분만 원장님과 이야기하고 안내 순서를 맞춰요', review: '석 달 흐름을 다시 보고 일시적인 흔들림인지 살펴요',
  },
  labor: {
    category: 'labor', metric: 'laborRatio', check: '시간대별 환자 수와 근무 인원을 겹쳐 보고 초과근무가 많은 시간을 찾아요',
    act: '같은 인원으로 몰리는 시간에 근무를 옮겨 봐요', review: '인건비율을 달마다 견줘 보고 근무표를 이어 갈지 정해요',
  },
  cancel: {
    category: 'booking', metric: 'cancelRate', check: '취소 까닭을 2주 동안 적어 보고 많은 까닭을 찾아요',
    act: '예약 전날 안내와 빈자리를 다른 분께 알리는 순서를 정해요', review: '취소된 예약의 몫을 시행 전후로 견줘 보고 이어 갈지 정해요',
  },
  noshow: {
    category: 'booking', metric: 'noshowRate', check: '예약 안내가 실제로 나가는지, 예약을 너무 먼 날로 잡고 있지 않은지 확인해요',
    act: '예약 전날 안내를 빠짐없이 보내고 안 오신 분께 연락하는 담당을 정해요', review: '안 온 예약의 몫을 시행 전후로 견줘 보고 이어 갈지 정해요',
  },
  rsv: {
    category: 'desk', metric: 'rsvFresh', check: '진료 뒤 접수대에서 다음 볼 날을 안내하는 순서가 지켜지는지 함께 봐요',
    act: '원장님이 다음 볼 날을 정한 분이 접수대에서 안내받고 가게 순서를 맞춰요', review: '다음 예약을 잡고 간 신환의 몫을 시행 전후로 견줘 봐요',
  },
  days: {
    category: 'hours', metric: 'openDays', check: '쉰 날이 미리 정한 휴진이었는지 달력에서 확인해요',
    act: '석 달 치 휴진을 미리 정하고 대신 진료할 분과 안내 방법을 정해요', review: '휴진 안내가 제때 나갔는지, 문 연 날 수가 계획대로인지 봐요',
  },
  treatment: {
    category: 'equipment', metric: null, check: '담당자 근무 · 장비 고장 · 재료 떨어짐이 있었는지 확인해요',
    act: '빠진 담당자나 장비를 메우는 방법을 정해요', review: '장비와 담당자 자리가 채워졌는지, 건수가 예전 흐름인지 봐요',
  },
  goal: {
    category: 'revenue', metric: 'revenuePerDay', check: '이번 달 목표가 지금 상황에 맞는지 원장님과 함께 봐요',
    act: '목표를 다시 정하거나 남은 기간에 할 일 하나를 정해요', review: '석 달 목표와 실제를 견줘 보고 다음 목표를 정해요',
  },
  breakeven: {
    category: 'revenue', metric: null, check: '월세 · 인건비 · 리스 같은 고정비를 하나씩 적어 빠진 비용이 없는지 확인해요',
    act: '줄이거나 미룰 수 있는 지출 하나를 시뮬레이터로 바꿔 보고 정해요', review: '한 달 비용과 매출을 다시 견줘 봐요',
  },
}

/** 비슷한 의원보다 약한 지표마다 할 일(좋고 나쁨이 있는 지표만) */
export const WEAK_ACTIONS: Partial<Record<MetricId, Omit<Action, 'metric'>>> = {
  revenuePerDay: { category: 'revenue', check: '신환 · 재진 · 1회 진료비 가운데 비슷한 의원과 가장 다른 것을 찾아요', act: '가장 다른 것 하나를 골라 바꿀 일과 담당자를 정해요', review: '하루 평균 매출을 석 달 뒤 다시 견줘 봐요' },
  visitsPerDay: { category: 'desk', check: '비는 시간대와 전화를 못 받는 시간이 있는지 확인해요', act: '전화 받는 순서와 비는 시간의 예약 자리를 다시 정해요', review: '하루 평균 내원을 석 달 뒤 다시 견줘 봐요' },
  freshPerDay: { category: 'marketing', check: '지도 · 검색에 나오는 진료 시간과 안내가 맞는지 확인해요', act: '틀린 안내를 고치고 처음 온 분이 알고 온 곳을 적어요', review: '하루 평균 신환을 석 달 뒤 다시 견줘 봐요' },
  backPerDay: { category: 'desk', check: '다음 볼 날을 정한 분이 예약 안내를 받고 가는지 확인해요', act: '접수대 안내 순서를 한 가지로 맞춰요', review: '하루 평균 재진을 석 달 뒤 다시 견줘 봐요' },
  perVisit: { category: 'revenue', check: '환자 구성 차이인지, 청구에서 빠진 항목이 있는지 확인해요', act: '빠진 청구 항목을 챙기는 순서를 정해요', review: '1회 진료비를 석 달 뒤 다시 견줘 봐요' },
  revisit7: { category: 'revisit', check: '처음 온 분께 다음에 볼 날을 어떻게 안내하는지 확인해요', act: '안내 문구와 순서를 진료실 · 접수대가 같게 맞춰요', review: '안내가 빠지지 않는지 석 달 뒤 다시 살펴요' },
  revisit30: { category: 'revisit', check: '환자 구성 차이인지 먼저 보고 경과 안내가 빠지는 곳이 있는지 확인해요', act: '경과를 봐야 하는 분께 드리는 안내를 한 가지로 맞춰요', review: '안내가 빠지지 않는지 석 달 뒤 다시 살펴요' },
  rsvFresh: { category: 'desk', check: '원장님이 다음 볼 날을 정했을 때 접수대에 전해지는지 확인해요', act: '진료실에서 접수대로 전하는 방법을 한 가지로 정해요', review: '안내가 빠지지 않는지 석 달 뒤 다시 살펴요' },
  noshowRate: { category: 'booking', check: '예약 안내가 언제 나가는지, 안 오신 분께 연락하는지 확인해요', act: '예약 전날 안내와 안 오신 분 연락 담당을 정해요', review: '안 온 예약의 몫을 석 달 뒤 다시 견줘 봐요' },
  cancelRate: { category: 'booking', check: '취소 까닭을 2주 동안 적어 봐요', act: '빈자리를 다른 분께 알리는 순서를 정해요', review: '취소된 예약의 몫을 석 달 뒤 다시 견줘 봐요' },
  laborRatio: { category: 'labor', check: '시간대별 환자 수와 근무 인원을 겹쳐 봐요', act: '같은 인원으로 몰리는 시간에 근무를 옮겨 봐요', review: '인건비율을 석 달 뒤 다시 견줘 봐요' },
  revenuePerStaff: { category: 'labor', check: '직원마다 맡은 일과 겹치는 일을 적어 봐요', act: '겹치는 일을 합치고 빈 시간에 할 일을 정해요', review: '직원 1인당 매출을 석 달 뒤 다시 견줘 봐요' },
  revenuePerDoctor: { category: 'hours', check: '원장님별 진료 시간과 비는 시간을 겹쳐 봐요', act: '비는 시간이 많은 요일의 진료 시간을 다시 정해요', review: '원장님 1인당 매출을 석 달 뒤 다시 견줘 봐요' },
  adPerFresh: { category: 'marketing', check: '광고마다 쓴 돈과 보고 온 분의 수를 적어 봐요', act: '보고 온 분이 거의 없는 광고부터 줄여요', review: '신환 1명당 광고비를 석 달 뒤 다시 견줘 봐요' },
}

export type RoadStep = {
  id: string // '신호:단계' · 'bench:지표:단계' · 'task:번호'
  from: 'signal' | 'benchmark' | 'task'
  stage: Stage | null // 이미 있는 과제는 null
  title: string
  why: string // 근거
  evidence: { label: string; value: string }[]
  level: SignalLevel | null
  category: TaskCategory
  metric: MetricId | null
  priority: TaskPriority
  due: string | null
  won: number | null // 신호 · 약점의 한 달 추정. 같은 줄기의 세 단계가 같은 값을 가지므로 더하지 않는다
  taskId: string | null
}
export type RoadColumn = { days: Phase; name: string; until: string; steps: RoadStep[] }
export type Roadmap = { start: string; columns: RoadColumn[]; later: RoadStep[]; notes: string[] }
export type RoadInput = { signals: readonly Signal[]; bench: BenchCore | null; tasks: readonly ConsultTask[]; today: string }

const STAGES: readonly Stage[] = ['check', 'act', 'review']
const isOpen = (t: ConsultTask) => t.status === 'open' || t.status === 'doing' || t.status === 'hold'
const textOf = (action: Omit<Action, 'metric'>, stage: Stage) => action[stage] ?? null
// 합계와 하루 평균은 같은 이야기다(과제에 '신환'을 고르든 '하루 평균 신환'을 고르든)
const SAME: Partial<Record<MetricId, MetricId>> = { revenue: 'revenuePerDay', visits: 'visitsPerDay', fresh: 'freshPerDay', back: 'backPerDay', laborCost: 'laborRatio', revisit7: 'revisit30', revisit14: 'revisit30' }
const topic = (metric: MetricId | null) => (metric === null ? null : (SAME[metric] ?? metric))

/** 로드맵이 만든 글. 이 제목의 과제는 로드맵에서 옮긴 것이라 다른 줄기를 맡은 것으로 보지 않는다 */
const OWN_TITLES: ReadonlySet<string> = new Set([...Object.values(ACTIONS), ...Object.values(WEAK_ACTIONS)].flatMap((a) => STAGES.flatMap((stage) => textOf(a, stage) ?? [])))

type Placed = RoadStep & { phase: Phase | null } // null = 90일 뒤

/** 한 줄기(신호 하나 또는 약한 지표 하나)의 확인 · 바꾸기 · 결과 보기 */
function stepsOf(key: string, action: Action, phases: Record<Stage, Phase | null>, rest: Pick<RoadStep, 'from' | 'why' | 'evidence' | 'level' | 'priority' | 'won'>): Placed[] {
  return STAGES.flatMap((stage): Placed[] => {
    const title = textOf(action, stage)
    const phase = phases[stage]
    return title === null || phase === null ? [] : [{ ...rest, id: `${key}:${stage}`, stage, title, category: action.category, metric: action.metric, due: null, taskId: null, phase }]
  })
}

/** 같은 종류 신호 여럿(예약 종류 둘 · 원장님 둘)을 하나로 묶는다 */
function bundles(signals: readonly Signal[]): { kind: SignalKind; level: SignalLevel; why: string; evidence: RoadStep['evidence']; won: number | null }[] {
  const kinds = [...new Set(signals.map((s) => s.kind))]
  return kinds.map((kind) => {
    const list = signals.filter((s) => s.kind === kind)
    const wons = list.flatMap((s) => s.won ?? [])
    return {
      kind,
      level: list.some((s) => s.level === 'danger') ? 'danger' : 'watch',
      why: list.map((s) => `${s.title}. ${s.subject && !s.title.includes(s.subject) ? `${s.subject}: ` : ''}${s.detail}`).join(' '),
      evidence: list.flatMap((s) => s.evidence.map((e) => (list.length > 1 && s.subject ? { ...e, label: `${s.subject} ${e.label}` } : e))),
      won: wons.length === 0 ? null : Math.max(...wons),
    }
  })
}

const PRIORITY_PHASE: Record<TaskPriority, Phase> = { high: 30, mid: 60, low: 90 }
const md = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`

function placeTask(task: ConsultTask, today: string, level: SignalLevel | null): Placed {
  const late = task.due === null ? 0 : diffDays(task.due, today)
  const left = -late
  const phase = task.due === null ? PRIORITY_PHASE[task.priority] : (DAYS.find((d) => left <= d) ?? null)
  const due = task.due === null ? '기한이 없어요' : late > 0 ? `기한이 ${late}일 지났어요` : `기한 ${md(task.due)}`
  return {
    id: `task:${task.id}`, from: 'task', stage: null, title: task.title, why: `${due}${task.status === 'hold' ? ' · 멈춰 둔 과제예요' : ''}`, evidence: [], level, category: task.category,
    metric: task.metric, priority: task.priority, due: task.due, won: null, taskId: task.id, phase,
  }
}

/** 작을수록 먼저: 숫자가 안 들어옴 → 위험(늦은 중요 과제 포함) → 주의 → 다른 과제 → 약한 지표 */
function weight(s: Placed, today: string): number {
  if (s.id.startsWith('stale:')) return 0
  if (s.level === 'danger' || (s.from === 'task' && s.priority === 'high' && s.due !== null && compareYmd(s.due, today) < 0)) return 1
  return s.level === 'watch' ? 2 : s.from === 'task' ? 3 : 4
}
const stageOrder = (s: Placed) => (s.stage === null ? 1 : STAGES.indexOf(s.stage))

export function roadmapOf({ signals, bench, tasks, today }: RoadInput): Roadmap {
  const notes: string[] = []
  const open = tasks.filter(isOpen)
  const known = new Set([...open, ...tasks.filter((t) => t.status === 'done' && t.doneOn !== null && diffDays(t.doneOn, today) <= RECENT_DONE)].map((t) => t.title))
  const levels = new Map<string, SignalLevel>() // 과제 번호 → 그 과제가 맡은 신호의 무게
  const fresh: Placed[] = []

  /** 같은 지표로 사람이 따로 만든 과제가 있으면 그 과제가 이 줄기를 맡는다. 로드맵에서 옮긴 과제는 그 칸만 대신한다 */
  const add = (steps: Placed[], name: string, level: SignalLevel | null) => {
    const mine = new Set(steps.map((s) => s.title))
    const about = topic(steps[0]?.metric ?? null)
    const owner = about === null ? undefined : open.find((t) => t.status !== 'hold' && topic(t.metric) === about && !OWN_TITLES.has(t.title))
    if (owner) {
      if (level !== null && levels.get(owner.id) !== 'danger') levels.set(owner.id, level)
      notes.push(`‘${name}’${particle(name, '은/는')} 이미 하고 있는 과제 ‘${owner.title}’${particle(owner.title, '이/가')} 있어 새로 넣지 않았어요`)
    } else {
      for (const t of open) if (mine.has(t.title) && level !== null) levels.set(t.id, level)
      fresh.push(...steps.filter((s) => !known.has(s.title)))
    }
  }

  const found = bundles(signals)
  for (const b of found) {
    const phases = { check: 30, act: b.level === 'danger' ? 30 : 60, review: 90 } as const
    const name = signals.find((s) => s.kind === b.kind)?.title ?? ''
    add(stepsOf(b.kind, ACTIONS[b.kind], phases, { from: 'signal', why: b.why, evidence: b.evidence, level: b.level, priority: b.level === 'danger' ? 'high' : 'mid', won: b.won }), name, b.level)
  }

  const seen = new Set(found.map((b) => topic(ACTIONS[b.kind].metric)))
  const weak = (bench?.rows ?? [])
    .filter((r) => r.verdict === 'weak' && r.metric !== null && WEAK_ACTIONS[r.metric] !== undefined && !seen.has(topic(r.metric)))
    .sort((a, b) => (b.gapWon ?? 0) - (a.gapWon ?? 0))
    .slice(0, MAX_WEAK)
  // 급한 신호가 있으면 약한 지표는 한 칸 뒤로
  const phases = found.length > 0 ? ({ check: 60, act: 90, review: null } as const) : ({ check: 30, act: 60, review: 90 } as const)
  for (const r of weak) {
    const action = r.metric === null ? undefined : WEAK_ACTIONS[r.metric]
    if (!action || r.metric === null) continue
    add(stepsOf(`bench:${r.metric}`, { ...action, metric: r.metric }, phases, { from: 'benchmark', why: r.text, evidence: [], level: null, priority: 'mid', won: r.gapWon }), r.name, null)
  }

  const order = (a: Placed, b: Placed) => weight(a, today) - weight(b, today) || stageOrder(a) - stageOrder(b) || (b.won ?? 0) - (a.won ?? 0)
  const placedTasks = open.map((t) => placeTask(t, today, levels.get(t.id) ?? null))
  let carried: Placed[] = []
  const strip = (placed: Placed, until: string | null): RoadStep => {
    const step: RoadStep & { phase?: Placed['phase'] } = { ...placed, due: placed.due ?? (placed.from === 'task' ? null : until) }
    delete step.phase
    return step
  }
  const columns = DAYS.map((days): RoadColumn => {
    const until = addDays(today, days)
    const news = [...carried, ...fresh.filter((s) => s.phase === days)].sort(order)
    carried = news.slice(MAX_NEW)
    const steps = [...news.slice(0, MAX_NEW), ...placedTasks.filter((s) => s.phase === days)].sort(order)
    return { days, name: `${days}일 안`, until, steps: steps.map((s) => strip(s, until)) }
  })
  const later = [...carried, ...placedTasks.filter((s) => s.phase === null)].sort(order).map((s) => strip(s, null))
  if (columns.every((c) => c.steps.length === 0) && later.length === 0) notes.push('지금은 이상 신호도, 비슷한 의원보다 약한 지표도, 남은 과제도 없어요')
  if (carried.length > 0) notes.push(`한 칸에 새 할 일은 ${MAX_NEW}가지까지만 넣고 ${carried.length}가지는 90일 뒤로 미뤘어요`)
  return { start: today, columns, later, notes }
}

const DETAIL_MAX = 2000

/** 로드맵 한 줄을 과제로 옮길 모양. 이미 과제인 줄은 null */
export function draftOf(step: RoadStep, clinicId: string): TaskDraft | null {
  if (step.from === 'task') return null
  const detail = [step.why, ...step.evidence.map((e) => `${e.label}: ${e.value}`)].join('\n')
  return {
    clinicId, visitId: null, kind: 'task', category: step.category, title: step.title, detail: [...detail].slice(0, DETAIL_MAX).join(''), owner: null, priority: step.priority, due: step.due,
    status: 'open', doneOn: null, metric: step.metric, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false,
  }
}
