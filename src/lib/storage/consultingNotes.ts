import type { SupabaseClient } from '@supabase/supabase-js'
import { isMonth, isYmd } from '@/lib/analytics/dates'
import { privacyProblem } from '@/lib/worklog/notes'
import {
  METRIC_IDS,
  REPORT_KINDS,
  TASK_CATEGORIES,
  type Basis,
  type ClinicInfo,
  type ConsultFile,
  type ConsultNotes,
  type ConsultTask,
  type CostRow,
  type MeetingState,
  type ReportAudience,
  type ReportBody,
  type ReportEvidence,
  type ReportItem,
  type ReportSection,
  type SavedReport,
  type SavedScenario,
  type Saving,
  type TaskDraft,
  type TaskKind,
  type TaskLog,
  type TaskPriority,
  type TaskStatus,
  type TaskVerdict,
  type Visit,
  type VisitDraft,
  type VisitKind,
  type VisitStatus,
} from '@/types/consulting'
import type { ErrorCode } from '@/types/errors'
import { askConsult, ConsultStoreError } from './consulting'

// 컨설팅 기록 읽기 · 저장 · 지우기(spec consulting REQ-13204 AC-13204.3 · AC-13204.4, design.md §2). 관리자끼리 쓰는 표 아홉이고 권한은 RLS다
// (supabase/migrations/20261213300000_consulting.sql). 보내는 몸통은 정해 둔 칸만 새로 만들고, 만든 사람 · 시각은 보내지 않는다(DB가 정한다).
// 방문 · 과제 · 시뮬레이션은 의원 칸을 고칠 권한이 없어 덮어쓰기(upsert) 대신 새 줄이면 넣고, id가 있으면 그 줄만 고친다.
// 자유 글 칸은 보내기 전에 개인정보 모양을 보고 걸리면 보내지 않는다(ConsultPrivacyError.field = 그 칸). 빈 글은 null이다.
// 읽은 줄은 칸마다 보고 틀린 줄만 뺀다. 실패는 번호 하나(ConsultStoreError)이고 원래 오류는 cause에만 있다

type Client = Pick<SupabaseClient, 'from'>
type Reply = { data: unknown; error: unknown }
type Row = Record<string, unknown>

const READ: ErrorCode = 'E-CONSULT-READ'
const SAVE: ErrorCode = 'E-CONSULT-SAVE'
const DELETE: ErrorCode = 'E-CONSULT-DELETE'
const PAGE_ROWS = 1000 // Supabase가 한 번에 주는 줄 수

const CLINICS = 'consulting_clinics'
const COSTS = 'consulting_costs'
const VISITS = 'consulting_visits'
const TASKS = 'consulting_tasks'
const LOGS = 'consulting_logs'
const SAVINGS = 'consulting_savings'
/** 파일 줄은 consultingFiles.ts도 쓴다 */
export const CONSULT_FILES_TABLE = 'consulting_files'
const SCENARIOS = 'consulting_scenarios'
const REPORTS = 'consulting_reports'

const INFO_COLUMNS = 'hospital_id, manager, opened_on, district, doctors, beds, rooms, memo'
const COST_COLUMNS = 'hospital_id, month, rent, mgmt, interest, lease, material, outsourcing, other, doctor_pay, staff_pay, note'
const VISIT_COLUMNS = 'id, hospital_id, kind, status, day, next_day, title, attendee, summary, requests, state, created_at'
const TASK_COLUMNS =
  'id, hospital_id, visit_id, kind, category, title, detail, owner, priority, due, status, done_on, metric, target, started_on, verdict, verdict_note, shared, created_at, updated_at'
const LOG_COLUMNS = 'id, hospital_id, task_id, kind, before, after, note, at'
const SAVING_COLUMNS = 'task_id, hospital_id, month, amount, note'
export const CONSULT_FILE_COLUMNS = 'id, hospital_id, task_id, visit_id, name, mime, size, created_at'
const SCENARIO_COLUMNS = 'id, hospital_id, name, body, result, created_at, updated_at'
const REPORT_HEAD_COLUMNS = 'id, hospital_id, month, audience, title, ai, created_at'
const REPORT_COLUMNS = `${REPORT_HEAD_COLUMNS}, body`

const VISIT_KINDS: readonly VisitKind[] = ['visit', 'meeting', 'call', 'online']
const VISIT_STATUSES: readonly VisitStatus[] = ['planned', 'done', 'canceled']
const TASK_KINDS: readonly TaskKind[] = ['problem', 'request', 'task']
const PRIORITIES: readonly TaskPriority[] = ['high', 'mid', 'low']
const TASK_STATUSES: readonly TaskStatus[] = ['open', 'doing', 'hold', 'done', 'dropped']
const VERDICTS: readonly TaskVerdict[] = ['success', 'partial', 'fail', 'unclear']
const LOG_KINDS: readonly TaskLog['kind'][] = ['created', 'status', 'due', 'owner', 'note']
const COMPARES: readonly MeetingState['compare'][] = ['prev', 'yoy', 'custom']
const AUDIENCES: readonly ReportAudience[] = ['internal', 'owner']
const BASES: readonly Basis[] = ['actual', 'adjusted', 'estimate']

/** 자유 글 칸이 개인정보 모양이라 보내지 않음. field = 앱 모양의 칸 이름(글은 담지 않는다) */
export class ConsultPrivacyError extends ConsultStoreError {
  readonly field: string
  constructor(field: string) {
    super('E-CONSULT-PRIVACY')
    this.name = 'ConsultPrivacyError'
    this.field = field
  }
}

export type ScenarioDraft = Omit<SavedScenario, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
export type ReportDraft = Omit<SavedReport, 'id' | 'createdAt'>

// ── 모양 보기 ────────────────────────────────────────────────

const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isFilled = (value: unknown): value is string => isText(value) && value !== ''
const isDay = (value: unknown): value is string => isText(value) && isYmd(value)
const isMonthText = (value: unknown): value is string => isText(value) && isMonth(value)
const isWhole = (value: unknown): value is number => Number.isSafeInteger(value)
const isOneOf = <T>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value)
const textOrNull = (value: unknown) => (isFilled(value) ? value : null)
const dayOrNull = (value: unknown) => (isDay(value) ? value : null)
const wholeOrNull = (value: unknown) => (isWhole(value) ? value : null)

/** 목록의 모든 칸이 맞을 때만. 하나라도 틀리면 null */
function listOf<T>(value: unknown, toOne: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null
  const items = (value as unknown[]).flatMap((item) => toOne(item) ?? [])
  return items.length === value.length ? items : null
}
const textOf = (value: unknown) => (isText(value) ? value : null)

// ── 서버 줄 → 앱 모양 ────────────────────────────────────────

function infoOf(row: unknown): ClinicInfo | null {
  if (!isRecord(row) || !isFilled(row.hospital_id)) return null
  return {
    id: row.hospital_id,
    manager: textOrNull(row.manager),
    openedOn: dayOrNull(row.opened_on),
    district: textOrNull(row.district),
    doctors: wholeOrNull(row.doctors),
    beds: wholeOrNull(row.beds),
    rooms: wholeOrNull(row.rooms),
    memo: textOrNull(row.memo),
  }
}

function costOf(row: unknown): CostRow | null {
  if (!isRecord(row) || !isFilled(row.hospital_id) || !isMonthText(row.month)) return null
  const { rent, mgmt, interest, lease, material, outsourcing, other, doctor_pay: doctorPay, staff_pay: staffPay } = row
  // 금액이 틀린 줄은 통째로 뺀다: 모름(null)으로 바꾸면 비용이 적게 보인다
  if (![rent, mgmt, interest, lease, material, outsourcing, other, doctorPay, staffPay].every((won) => won === null || isWhole(won))) return null
  const won = { rent, mgmt, interest, lease, material, outsourcing, other, doctorPay, staffPay } as Omit<CostRow, 'id' | 'month' | 'note'>
  return { id: row.hospital_id, month: row.month, ...won, note: textOrNull(row.note) }
}

const doctorPickOf = (value: unknown) => (isRecord(value) && isFilled(value.key) && isText(value.name) ? { key: value.key, name: value.name } : null)
const answerOf = (value: unknown) => (isRecord(value) && isText(value.ask) && isText(value.answer) ? { ask: value.ask, answer: value.answer } : null)

/** 미팅 상태: 정해 둔 칸만 든 새 값. 틀리면 null(이어보기만 없고 방문 줄은 남는다). 보낼 때도 같은 검사를 쓴다 */
function stateOf(value: unknown): MeetingState | null {
  if (!isRecord(value) || value.v !== 1 || !isDay(value.from) || !isDay(value.to) || !isOneOf(COMPARES, value.compare)) return null
  const { customFrom, customTo } = value
  if (![customFrom, customTo].every((day) => day === undefined || isDay(day))) return null
  const doctors = listOf(value.doctors, doctorPickOf)
  const skipped = listOf(value.skipped, doctorPickOf)
  const rx = listOf(value.rx, textOf)
  const issues = listOf(value.issues, textOf)
  const answers = listOf(value.answers, answerOf)
  const tips = value.tips === undefined ? undefined : listOf(value.tips, textOf)
  if (doctors === null || skipped === null || rx === null || issues === null || answers === null || tips === null) return null
  const custom = { ...(isDay(customFrom) ? { customFrom } : {}), ...(isDay(customTo) ? { customTo } : {}) }
  return { v: 1, from: value.from, to: value.to, compare: value.compare, ...custom, doctors, skipped, rx, issues, answers, ...(tips ? { tips } : {}) }
}

function visitOf(row: unknown): Visit | null {
  if (!isRecord(row) || !isFilled(row.id) || !isFilled(row.hospital_id) || !isOneOf(VISIT_KINDS, row.kind) || !isOneOf(VISIT_STATUSES, row.status)) return null
  if (!isDay(row.day) || !isFilled(row.title) || !isFilled(row.created_at)) return null
  return {
    id: row.id,
    clinicId: row.hospital_id,
    kind: row.kind,
    status: row.status,
    day: row.day,
    nextDay: dayOrNull(row.next_day),
    title: row.title,
    attendee: textOrNull(row.attendee),
    summary: textOrNull(row.summary),
    requests: textOrNull(row.requests),
    state: stateOf(row.state),
    createdAt: row.created_at,
  }
}

function taskOf(row: unknown): ConsultTask | null {
  if (!isRecord(row) || !isFilled(row.id) || !isFilled(row.hospital_id) || !isOneOf(TASK_KINDS, row.kind) || !isOneOf(TASK_CATEGORIES, row.category)) return null
  if (!isFilled(row.title) || !isOneOf(PRIORITIES, row.priority) || !isOneOf(TASK_STATUSES, row.status) || typeof row.shared !== 'boolean') return null
  if (!isFilled(row.created_at) || !isFilled(row.updated_at)) return null
  return {
    id: row.id,
    clinicId: row.hospital_id,
    visitId: textOrNull(row.visit_id),
    kind: row.kind,
    category: row.category,
    title: row.title,
    detail: textOrNull(row.detail),
    owner: textOrNull(row.owner),
    priority: row.priority,
    due: dayOrNull(row.due),
    status: row.status,
    doneOn: dayOrNull(row.done_on),
    metric: isOneOf(METRIC_IDS, row.metric) ? row.metric : null,
    target: Number.isFinite(row.target) ? (row.target as number) : null,
    startedOn: dayOrNull(row.started_on),
    verdict: isOneOf(VERDICTS, row.verdict) ? row.verdict : null,
    verdictNote: textOrNull(row.verdict_note),
    shared: row.shared,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function logOf(row: unknown): TaskLog | null {
  if (!isRecord(row) || !isWhole(row.id) || !isFilled(row.hospital_id) || !isFilled(row.task_id) || !isOneOf(LOG_KINDS, row.kind) || !isFilled(row.at)) return null
  return { id: row.id, clinicId: row.hospital_id, taskId: row.task_id, kind: row.kind, before: textOrNull(row.before), after: textOrNull(row.after), note: textOrNull(row.note), at: row.at }
}

function savingOf(row: unknown): Saving | null {
  if (!isRecord(row) || !isFilled(row.task_id) || !isFilled(row.hospital_id) || !isMonthText(row.month) || !isWhole(row.amount)) return null
  return { taskId: row.task_id, clinicId: row.hospital_id, month: row.month, amount: row.amount, note: textOrNull(row.note) }
}

/** consulting_files 한 줄(consultingFiles.ts도 쓴다) */
export function consultFileOf(row: unknown): ConsultFile | null {
  if (!isRecord(row) || !isFilled(row.id) || !isFilled(row.hospital_id) || !isFilled(row.name) || !isText(row.mime) || !isWhole(row.size) || !isFilled(row.created_at)) return null
  return { id: row.id, clinicId: row.hospital_id, taskId: textOrNull(row.task_id), visitId: textOrNull(row.visit_id), name: row.name, mime: row.mime, size: row.size, createdAt: row.created_at }
}

function scenarioOf(row: unknown): SavedScenario | null {
  if (!isRecord(row) || !isFilled(row.id) || !isFilled(row.hospital_id) || !isFilled(row.name) || !isRecord(row.body) || !isRecord(row.result)) return null
  if (!isFilled(row.created_at) || !isFilled(row.updated_at)) return null
  return { id: row.id, clinicId: row.hospital_id, name: row.name, body: row.body, result: row.result, createdAt: row.created_at, updatedAt: row.updated_at }
}

function reportHeadOf(row: unknown): Omit<SavedReport, 'body'> | null {
  if (!isRecord(row) || !isFilled(row.id) || !isFilled(row.hospital_id) || !isMonthText(row.month) || !isOneOf(AUDIENCES, row.audience)) return null
  if (!isFilled(row.title) || typeof row.ai !== 'boolean' || !isFilled(row.created_at)) return null
  return { id: row.id, clinicId: row.hospital_id, month: row.month, audience: row.audience, title: row.title, ai: row.ai, createdAt: row.created_at }
}

function itemOf(value: unknown): ReportItem | null {
  if (!isRecord(value) || !isFilled(value.id) || !isText(value.text) || !(value.sub === undefined || isText(value.sub))) return null
  const refs = listOf(value.refs, textOf)
  return refs === null ? null : { id: value.id, text: value.text, ...(isText(value.sub) ? { sub: value.sub } : {}), refs }
}
function sectionOf(value: unknown): ReportSection | null {
  if (!isRecord(value) || !isFilled(value.id) || !isText(value.title) || !isOneOf(REPORT_KINDS, value.kind)) return null
  const items = listOf(value.items, itemOf)
  return items === null ? null : { id: value.id, title: value.title, kind: value.kind, items }
}
function evidenceOf(value: unknown): ReportEvidence | null {
  if (!isRecord(value) || !isFilled(value.id) || !isText(value.label) || !isText(value.value) || !isOneOf(BASES, value.basis) || !(value.note === undefined || isText(value.note))) return null
  return { id: value.id, label: value.label, value: value.value, basis: value.basis, ...(isText(value.note) ? { note: value.note } : {}) }
}

function trendOf(value: unknown): NonNullable<ReportBody['trend']>[number] | null {
  if (!isRecord(value) || !isMonthText(value.month)) return null
  const numberOrNull = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v))
  return numberOrNull(value.revenue) && numberOrNull(value.visits) ? { month: value.month, revenue: value.revenue, visits: value.visits } : null
}

/** 보고서 몸: 정해 둔 칸만 든 새 값. 하나라도 틀리면 null(반쪽 보고서를 보이지 않는다). 보낼 때도 같은 검사를 쓴다 */
function reportBodyOf(value: unknown): ReportBody | null {
  if (!isRecord(value) || value.v !== 1 || !isText(value.title) || !isText(value.clinicName) || !isMonthText(value.month)) return null
  if (!isOneOf(AUDIENCES, value.audience) || !isDay(value.madeOn) || typeof value.ai !== 'boolean') return null
  const sections = listOf(value.sections, sectionOf)
  const evidence = listOf(value.evidence, evidenceOf)
  const trend = value.trend === undefined ? undefined : listOf(value.trend, trendOf)
  if (sections === null || evidence === null || trend === null) return null
  return { v: 1, title: value.title, clinicName: value.clinicName, month: value.month, audience: value.audience, madeOn: value.madeOn, sections, evidence, ...(trend ? { trend } : {}), ai: value.ai }
}

function reportOf(row: unknown): SavedReport | null {
  const head = reportHeadOf(row)
  const body = isRecord(row) ? reportBodyOf(row.body) : null
  return head === null || body === null ? null : { ...head, body }
}

// ── 보낼 값 ──────────────────────────────────────────────────

const cannotSave = (reason: string) => new ConsultStoreError(SAVE, { cause: new Error(reason) })

/** 자유 글: 앞뒤 빈칸을 뺀 글, 비었으면 null. 개인정보 모양이면 던진다 */
function freeText(field: string, value: string | null): string | null {
  const text = value?.trim() ?? ''
  if (privacyProblem(text)) throw new ConsultPrivacyError(field)
  return text === '' ? null : text
}
/** 꼭 있어야 하는 글(제목 · 이름) */
function neededText(field: string, value: string): string {
  const text = freeText(field, value)
  if (text === null) throw cannotSave(`${field} 빈 글`)
  return text
}
/** 금액 · 수: 숫자가 아닌 값(NaN 등)은 JSON에서 null이 되어 '모름'으로 저장되므로 보내지 않는다 */
function whole(field: string, value: number | null): number | null {
  if (value !== null && !isWhole(value)) throw cannotSave(`${field} 정수 아님`)
  return value
}

const infoBody = (info: ClinicInfo) => ({
  hospital_id: info.id,
  manager: freeText('manager', info.manager),
  opened_on: info.openedOn || null,
  district: freeText('district', info.district),
  doctors: whole('doctors', info.doctors),
  beds: whole('beds', info.beds),
  rooms: whole('rooms', info.rooms),
  memo: freeText('memo', info.memo),
})

const costBody = (cost: CostRow) => ({
  hospital_id: cost.id,
  month: cost.month,
  rent: whole('rent', cost.rent),
  mgmt: whole('mgmt', cost.mgmt),
  interest: whole('interest', cost.interest),
  lease: whole('lease', cost.lease),
  material: whole('material', cost.material),
  outsourcing: whole('outsourcing', cost.outsourcing),
  other: whole('other', cost.other),
  doctor_pay: whole('doctorPay', cost.doctorPay),
  staff_pay: whole('staffPay', cost.staffPay),
  note: freeText('note', cost.note),
})

function stateBody(value: MeetingState | null): MeetingState | null {
  if (value === null) return null
  const state = stateOf(value)
  if (state === null) throw cannotSave('미팅 상태 모양')
  for (const issue of state.issues) freeText('issues', issue)
  for (const { ask, answer } of state.answers) freeText('answers', `${ask}\n${answer}`)
  for (const tip of state.tips ?? []) freeText('tips', tip)
  return state
}

/** 고칠 수 있는 칸만(의원 칸은 새 줄에만 붙인다) */
const visitBody = (draft: VisitDraft) => ({
  kind: draft.kind,
  status: draft.status,
  day: draft.day,
  next_day: draft.nextDay || null,
  title: neededText('title', draft.title),
  attendee: freeText('attendee', draft.attendee),
  summary: freeText('summary', draft.summary),
  requests: freeText('requests', draft.requests),
  state: stateBody(draft.state),
})

function taskBody(draft: TaskDraft) {
  const done = draft.status === 'done'
  // 끝낸 날은 부르는 쪽이 정한다(여기서 오늘을 넣지 않는다). 끝나지 않은 과제에는 끝낸 날이 없다(DB 제약과 같음)
  if (done && !isDay(draft.doneOn)) throw cannotSave('끝낸 날 없음')
  if (draft.target !== null && !Number.isFinite(draft.target)) throw cannotSave('target 숫자 아님')
  return {
    visit_id: draft.visitId || null,
    kind: draft.kind,
    category: draft.category,
    title: neededText('title', draft.title),
    detail: freeText('detail', draft.detail),
    owner: freeText('owner', draft.owner),
    priority: draft.priority,
    due: draft.due || null,
    status: draft.status,
    done_on: done ? draft.doneOn : null,
    metric: draft.metric,
    target: draft.target,
    started_on: draft.startedOn || null,
    verdict: draft.verdict,
    verdict_note: freeText('verdictNote', draft.verdictNote),
    shared: draft.shared,
  }
}

function reportSendBody(draft: ReportDraft) {
  const title = neededText('title', draft.title)
  const body = reportBodyOf(draft.body)
  if (body === null) throw cannotSave('보고서 모양')
  for (const text of [body.title, ...body.sections.flatMap((section) => [section.title, ...section.items.flatMap((item) => [item.text, item.sub ?? ''])])]) freeText('body', text)
  return { hospital_id: draft.clinicId, month: draft.month, audience: draft.audience, title, ai: draft.ai, body }
}

// ── 읽기 ─────────────────────────────────────────────────────

type Orders = readonly (readonly [column: string, ascending: boolean])[]

/** 표 하나를 1,000줄씩 짧은 쪽이 올 때까지. 정렬 끝은 줄마다 다른 열쇠라 쪽 경계에서 줄이 빠지거나 겹치지 않는다 */
async function readTable<T>(client: Client, table: string, columns: string, orders: Orders, toOne: (row: unknown) => T | null): Promise<T[]> {
  const rows: unknown[] = []
  for (;;) {
    const data = await askConsult(READ, () => {
      let query = client.from(table).select(columns)
      for (const [column, ascending] of orders) query = query.order(column, { ascending })
      return query.range(rows.length, rows.length + PAGE_ROWS - 1)
    })
    if (!Array.isArray(data)) throw new ConsultStoreError(READ)
    rows.push(...(data as unknown[]))
    if (data.length < PAGE_ROWS) return rows.flatMap((row) => toOne(row) ?? [])
  }
}

/** 기록 표 아홉을 나란히 읽는다(보고서 몸은 빼고 — readReport). 하나라도 실패하면 ConsultStoreError E-CONSULT-READ(표가 없으면 missing) */
export async function readNotes(client: Client): Promise<ConsultNotes> {
  const [infos, costs, visits, tasks, logs, savings, files, scenarios, reports] = await Promise.all([
    readTable(client, CLINICS, INFO_COLUMNS, [['hospital_id', true]], infoOf),
    readTable(client, COSTS, COST_COLUMNS, [['hospital_id', true], ['month', true]], costOf),
    readTable(client, VISITS, VISIT_COLUMNS, [['day', false], ['created_at', false], ['id', true]], visitOf),
    readTable(client, TASKS, TASK_COLUMNS, [['created_at', false], ['id', true]], taskOf),
    readTable(client, LOGS, LOG_COLUMNS, [['id', true]], logOf),
    readTable(client, SAVINGS, SAVING_COLUMNS, [['month', true], ['task_id', true]], savingOf),
    readTable(client, CONSULT_FILES_TABLE, CONSULT_FILE_COLUMNS, [['created_at', false], ['id', true]], consultFileOf),
    readTable(client, SCENARIOS, SCENARIO_COLUMNS, [['created_at', false], ['id', true]], scenarioOf),
    readTable(client, REPORTS, REPORT_HEAD_COLUMNS, [['month', false], ['created_at', false], ['id', true]], reportHeadOf),
  ])
  return { infos, costs, visits, tasks, logs, savings, files, scenarios, reports }
}

/** 보고서 하나를 몸까지. 없거나 모양이 틀리면 E-CONSULT-READ */
export async function readReport(client: Client, id: string): Promise<SavedReport> {
  const report = reportOf(await askConsult(READ, () => client.from(REPORTS).select(REPORT_COLUMNS).eq('id', id).maybeSingle()))
  if (report === null) throw new ConsultStoreError(READ)
  return report
}

// ── 저장 ─────────────────────────────────────────────────────

/** 저장하고 바뀐 줄을 앱 모양으로. 줄이 안 왔거나 모양이 틀리면 저장을 믿을 수 없어 실패다 */
async function savedRow<T>(toOne: (row: unknown) => T | null, run: () => PromiseLike<Reply>): Promise<T> {
  const saved = toOne(await askConsult(SAVE, run))
  if (saved === null) throw new ConsultStoreError(SAVE)
  return saved
}

/** id가 없으면 의원 칸을 붙여 넣고, 있으면 그 의원 그 줄만 고친다 */
function writeRow<T>(client: Client, table: string, columns: string, draft: { id?: string; clinicId: string }, body: Row, toOne: (row: unknown) => T | null): Promise<T> {
  const { id, clinicId } = draft
  return savedRow(toOne, () =>
    id === undefined
      ? client.from(table).insert({ hospital_id: clinicId, ...body }).select(columns).single()
      : client.from(table).update(body).eq('id', id).eq('hospital_id', clinicId).select(columns).single(),
  )
}

export async function saveInfo(client: Client, info: ClinicInfo): Promise<ClinicInfo> {
  const body = infoBody(info)
  return savedRow(infoOf, () => client.from(CLINICS).upsert(body, { onConflict: 'hospital_id' }).select(INFO_COLUMNS).single())
}

export async function saveCost(client: Client, cost: CostRow): Promise<CostRow> {
  const body = costBody(cost)
  return savedRow(costOf, () => client.from(COSTS).upsert(body, { onConflict: 'hospital_id,month' }).select(COST_COLUMNS).single())
}

export async function saveVisit(client: Client, draft: VisitDraft): Promise<Visit> {
  return writeRow(client, VISITS, VISIT_COLUMNS, draft, visitBody(draft), visitOf)
}

/** 만듦 · 상태 · 기한 · 담당이 바뀐 기록은 DB 트리거가 남긴다. 끝낸(done) 과제는 doneOn이 있어야 한다 */
export async function saveTask(client: Client, draft: TaskDraft): Promise<ConsultTask> {
  return writeRow(client, TASKS, TASK_COLUMNS, draft, taskBody(draft), taskOf)
}

/** 과제 기록에 메모 한 줄(고치거나 지울 수 없다) */
export async function addTaskNote(client: Client, { clinicId, taskId, note }: { clinicId: string; taskId: string; note: string }): Promise<TaskLog> {
  const body = { hospital_id: clinicId, task_id: taskId, kind: 'note', note: neededText('note', note) }
  return savedRow(logOf, () => client.from(LOGS).insert(body).select(LOG_COLUMNS).single())
}

export async function saveSaving(client: Client, saving: Saving): Promise<Saving> {
  const body = { task_id: saving.taskId, hospital_id: saving.clinicId, month: saving.month, amount: whole('amount', saving.amount), note: freeText('note', saving.note) }
  return savedRow(savingOf, () => client.from(SAVINGS).upsert(body, { onConflict: 'task_id,month' }).select(SAVING_COLUMNS).single())
}

/** 개인정보 모양은 이름만 본다(가정과 결과는 simulate.ts가 만든 숫자다) */
export async function saveScenario(client: Client, draft: ScenarioDraft): Promise<SavedScenario> {
  return writeRow(client, SCENARIOS, SCENARIO_COLUMNS, draft, { name: neededText('name', draft.name), body: draft.body, result: draft.result }, scenarioOf)
}

/** 보고서는 고치지 않고 새로 넣는다(고친 보고서도 새 줄) */
export async function saveReport(client: Client, draft: ReportDraft): Promise<SavedReport> {
  const body = reportSendBody(draft)
  return savedRow(reportOf, () => client.from(REPORTS).insert(body).select(REPORT_COLUMNS).single())
}

// ── 지우기 ───────────────────────────────────────────────────

/** 열쇠가 맞는 줄을 지운다. RLS는 권한이 없어도 오류 없이 0줄이라, 지운 줄이 없으면 실패다(이미 지워진 줄도 — 새로 고치면 안 보인다) */
async function deleteRow(client: Client, table: string, keys: Record<string, string>): Promise<void> {
  const data = await askConsult(DELETE, () => {
    let query = client.from(table).delete()
    for (const [column, value] of Object.entries(keys)) query = query.eq(column, value)
    return query.select(Object.keys(keys).join(', '))
  })
  if (!Array.isArray(data) || data.length === 0) throw new ConsultStoreError(DELETE)
}

export const deleteCost = (client: Client, clinicId: string, month: string) => deleteRow(client, COSTS, { hospital_id: clinicId, month })
/** 이 방문에서 나온 과제 · 파일은 남는다(방문 이음만 빈다) */
export const deleteVisit = (client: Client, id: string) => deleteRow(client, VISITS, { id })
/** 과제의 기록 · 절감 줄은 함께 지워지고 파일은 남는다 */
export const deleteTask = (client: Client, id: string) => deleteRow(client, TASKS, { id })
export const deleteSaving = (client: Client, taskId: string, month: string) => deleteRow(client, SAVINGS, { task_id: taskId, month })
export const deleteScenario = (client: Client, id: string) => deleteRow(client, SCENARIOS, { id })
export const deleteReport = (client: Client, id: string) => deleteRow(client, REPORTS, { id })
