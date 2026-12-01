import type { SupabaseClient } from '@supabase/supabase-js'
import { isYmd } from '@/lib/analytics/dates'
import { isEveningTime } from '@/lib/revisit/schedule'
import { TAG_SORT_MAX, nameErrors, paramsErrors, readRule } from '@/lib/revisit/tags'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { RevisitPlan, RevisitRun, RevisitRunKind, RevisitTagDraft } from '@/types/revisit'

// 리비짓 넣기 저장 층(spec revisit-sync design.md 3-5 · AC-9716.5 · AC-9707.3 · AC-9708.6 · AC-9708.7 · AC-9719.1).
// 브라우저 → Supabase(ADR-004). 계획 · 잇기 · 시험 · 잡기 · 보고는 정의자 함수 하나씩(20261201200000_revisit_sync.sql)을 한 번만 부르고,
// 넣기 설정 네 칸 · 꼬리표는 RLS 표(revisit_settings · revisit_tags)에 쓰고, 기록은 revisit_runs를 읽는다.
// 어느 병원인지는 DB가 고른다 — 병원 id를 거르지도 보내지도 않는다. 몸통 · 인자는 정한 칸만 골라 새로 만든다
// (환자 값이 실릴 자리가 없다 — 숫자 · 날짜 · 꼬리표 규칙 · 오류 번호 · pc_tag뿐). 값이 틀리면 보내지 않는다.
// 읽은 답은 믿지 않는다: 계획 꼴이 틀리면 꺼짐으로 보이지 않게 E-REVISIT-READ, 틀린 꼬리표 · 기록 줄은 뺀다.
// 실패는 RevisitStorageError(번호 · 까닭만)다. DB가 준 원래 글은 싣지 않는다

/** 꼬리표 저장 실패 까닭: 10개 넘음(23514) · 같은 이름(23505) · 그 밖(화면 글은 design.md 9절) */
export type RevisitStorageReason = 'failed' | 'limit' | 'same'

export class RevisitStorageError extends Error {
  readonly code: 'E-REVISIT-READ' | 'E-REVISIT-SAVE'
  readonly reason: RevisitStorageReason

  constructor(code: 'E-REVISIT-READ' | 'E-REVISIT-SAVE', reason: RevisitStorageReason = 'failed') {
    super(code)
    this.name = 'RevisitStorageError'
    this.code = code
    this.reason = reason
  }
}

/** revisit_report counts 열쇠: 묶음 숫자(더하기) 아홉 + 미리 세기 넷 — 서버 v_keys와 같다 */
export const REVISIT_COUNT_KEYS = [
  'picked',
  'created',
  'updated',
  'same',
  'noPhone',
  'rejected',
  'duplicate',
  'tagOnly',
  'batches',
  'planned',
  'plannedVisit',
  'plannedTagOnly',
  'batchesLeft',
] as const
export type RevisitCountKey = (typeof REVISIT_COUNT_KEYS)[number]
export type RevisitReportCounts = Partial<Record<RevisitCountKey, number>>

export type RevisitSchedule = Pick<RevisitPlan, 'autoOn' | 'firstOpenOn' | 'eveningOn' | 'eveningAt'>
export type RevisitClaim = { kind: RevisitRunKind; from: string | null; to: string | null; pcTag: string; manual: boolean }
export type RevisitReport = {
  run: string
  done: boolean
  stopped: boolean
  error: string | null
  counts: RevisitReportCounts
  /** 꼬리표 id별 붙은 분 수(마지막 보고). 없으면 서버 값을 그대로 둔다 */
  tagCounts?: Record<string, number>
}

type Client = Pick<SupabaseClient, 'rpc' | 'from'>
type Reply = { data?: unknown; error: unknown }
type Rec = Record<string, unknown>
type Code = RevisitStorageError['code']

const READ: Code = 'E-REVISIT-READ'
const SAVE: Code = 'E-REVISIT-SAVE'
const SETTINGS = 'revisit_settings'
const TAGS = 'revisit_tags'
const RUNS = 'revisit_runs'
const ON_HOSPITAL = { onConflict: 'hospital_id' } as const
const RUN_COLUMNS =
  'id, kind, day_from, day_to, started_at, beat_at, finished_at, stopped, error, planned, planned_visit, planned_tag_only, batches_total, batches_done, picked, created, updated, same, no_phone, rejected, duplicate, tag_only, tag_counts'
const RUNS_DEFAULT = 10
const RUNS_MAX = 100

// 서버 검사와 같은 꼴
const COUNT_MAX = 1_000_000
const HOSPITAL_MAX = 2_147_483_647
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const PC_TAG = /^[0-9a-f]{16}$/
const ERROR_CODE = /^E-[A-Z0-9-]{1,40}$/
const STAMP_MAX = 40
const RUN_KINDS: readonly RevisitRunKind[] = ['first', 'open', 'evening', 'manual']
const STOP_ERRORS: readonly NonNullable<RevisitPlan['stopError']>[] = ['E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL']
const FIRST_STATES: readonly RevisitPlan['firstState'][] = ['none', 'running', 'done']

const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isBool = (x: unknown): x is boolean => typeof x === 'boolean'
const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= COUNT_MAX
const isUuid = (x: unknown): x is string => typeof x === 'string' && UUID.test(x)
const isPcTag = (x: unknown): x is string => typeof x === 'string' && PC_TAG.test(x)
const isHospital = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= HOSPITAL_MAX
const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)
const isStamp = (x: unknown): x is string => typeof x === 'string' && x.length <= STAMP_MAX && Number.isFinite(Date.parse(x))
const isErrorCode = (x: unknown): x is string => typeof x === 'string' && ERROR_CODE.test(x)
const isOneOf = <T>(list: readonly T[], x: unknown): x is T => (list as readonly unknown[]).includes(x)
const orNull =
  <T>(test: (x: unknown) => x is T) =>
  (x: unknown): x is T | null =>
    x === null || test(x)

const fail = (code: Code, reason?: RevisitStorageReason) => new RevisitStorageError(code, reason)
const pgCode = (error: unknown) => (isRecord(error) ? error.code : undefined)

/** 클라이언트 만들기 · 보내기 · 오류 답을 한 곳에서 번호로 바꾼다. reasonOf는 DB 오류 번호 → 꼬리표 저장 까닭 */
async function send(code: Code, request: (client: Client) => PromiseLike<Reply>, reasonOf?: (pg: unknown) => RevisitStorageReason): Promise<unknown> {
  let reply: Reply
  try {
    reply = await request(supabaseBrowser())
  } catch {
    throw fail(code)
  }
  if (reply.error) throw fail(code, reasonOf?.(pgCode(reply.error)) ?? 'failed')
  return reply.data
}

/** 계획 JSON → RevisitPlan. null이면 null, 꼴이 틀리면 E-REVISIT-READ. 꼬리표는 readRule로 틀린 줄을 뺀다 */
function readPlan(data: unknown): RevisitPlan | null {
  if (data === null) return null
  if (!isRecord(data)) throw fail(READ)
  const { enabled, autoOn, firstOpenOn, eveningOn, eveningAt, pcTag, revisitHospital, testedAt, stopError, stopAt } = data
  const { throughDay, firstFrom, firstTo, firstState, firstPausedOn, firstFinishedAt, today, tags } = data
  if (
    !isBool(enabled) ||
    !isBool(autoOn) ||
    !isBool(firstOpenOn) ||
    !isBool(eveningOn) ||
    !isEveningTime(eveningAt) ||
    !orNull(isPcTag)(pcTag) ||
    !orNull(isHospital)(revisitHospital) ||
    !orNull(isStamp)(testedAt) ||
    !(stopError === null || isOneOf(STOP_ERRORS, stopError)) ||
    !orNull(isStamp)(stopAt) ||
    !orNull(isDay)(throughDay) ||
    !orNull(isDay)(firstFrom) ||
    !orNull(isDay)(firstTo) ||
    !isOneOf(FIRST_STATES, firstState) ||
    !orNull(isDay)(firstPausedOn) ||
    !orNull(isStamp)(firstFinishedAt) ||
    !isDay(today) ||
    !Array.isArray(tags)
  ) {
    throw fail(READ)
  }
  return {
    enabled,
    autoOn,
    firstOpenOn,
    eveningOn,
    eveningAt,
    pcTag,
    revisitHospital,
    testedAt,
    stopError,
    stopAt,
    throughDay,
    firstFrom,
    firstTo,
    firstState,
    firstPausedOn,
    firstFinishedAt,
    today,
    tags: tags.flatMap((row: unknown) => readRule(row) ?? []),
  }
}

/** rpc('revisit_plan') 한 번 — 그 병원 설정 칸과 꼬리표 규칙(AC-9716.5). 보는 중 · 승인 전 · 병원 없음 · 줄 없음이면 null */
export async function loadRevisitPlan(): Promise<RevisitPlan | null> {
  return readPlan(await send(READ, (client) => client.rpc('revisit_plan')))
}

/** 넣기 설정 네 칸만 내 병원 줄에 넣거나 고친다(AC-9707.3). '리비짓 사용' · 처음 넣는 값은 건드리지 않는다 */
export async function saveRevisitSchedule(v: RevisitSchedule): Promise<void> {
  const { autoOn, firstOpenOn, eveningOn, eveningAt } = v
  if (!isBool(autoOn) || !isBool(firstOpenOn) || !isBool(eveningOn) || !isEveningTime(eveningAt)) throw fail(SAVE)
  const body = { auto_on: autoOn, first_open_on: firstOpenOn, evening_on: eveningOn, evening_at: eveningAt }
  await send(SAVE, (client) => client.from(SETTINGS).upsert(body, ON_HOSPITAL))
}

/** 꼬리표 id별 수 가운데 id 꼴 · 숫자 꼴인 칸만, 새 객체로 */
function tagCountEntries(value: Rec): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, n] of Object.entries(value)) if (isUuid(id) && isCount(n)) out[id] = n
  return out
}

/** revisit_runs 한 줄 → RevisitRun(칸 이름을 바꾼다). 꼴이 틀리면 null */
function toRun(row: unknown): RevisitRun | null {
  if (!isRecord(row)) return null
  const { id, kind, day_from: from, day_to: to, started_at: startedAt, beat_at: beatAt, finished_at: finishedAt, stopped, error } = row
  const { planned, planned_visit: plannedVisit, planned_tag_only: plannedTagOnly, batches_total: batchesTotal, batches_done: batchesDone } = row
  const { picked, created, updated, same, no_phone: noPhone, rejected, duplicate, tag_only: tagOnly, tag_counts: tagCounts } = row
  if (
    !isUuid(id) ||
    !isOneOf(RUN_KINDS, kind) ||
    !orNull(isDay)(from) ||
    !orNull(isDay)(to) ||
    !isStamp(startedAt) ||
    !isStamp(beatAt) ||
    !orNull(isStamp)(finishedAt) ||
    !isBool(stopped) ||
    !orNull(isErrorCode)(error) ||
    !orNull(isCount)(planned) ||
    !orNull(isCount)(plannedVisit) ||
    !orNull(isCount)(plannedTagOnly) ||
    !orNull(isCount)(batchesTotal) ||
    !isCount(batchesDone) ||
    !isCount(picked) ||
    !isCount(created) ||
    !isCount(updated) ||
    !isCount(same) ||
    !isCount(noPhone) ||
    !isCount(rejected) ||
    !isCount(duplicate) ||
    !isCount(tagOnly) ||
    !isRecord(tagCounts)
  ) {
    return null
  }
  return {
    id,
    kind,
    from,
    to,
    startedAt,
    beatAt,
    finishedAt,
    stopped,
    error,
    planned,
    plannedVisit,
    plannedTagOnly,
    batchesTotal,
    batchesDone,
    counts: { picked, created, updated, same, noPhone, rejected, duplicate, tagOnly },
    tagCounts: tagCountEntries(tagCounts),
  }
}

/** 내 병원 넣기 기록 최근 limit줄(시작한 때 내림차순). 틀린 줄은 뺀다. 답이 목록이 아니면 빈 목록이 아니라 E-REVISIT-READ */
export async function listRevisitRuns(limit = RUNS_DEFAULT): Promise<RevisitRun[]> {
  const rows = Number.isInteger(limit) && limit >= 1 && limit <= RUNS_MAX ? limit : RUNS_DEFAULT
  const data = await send(READ, (client) => client.from(RUNS).select(RUN_COLUMNS).order('started_at', { ascending: false }).limit(rows))
  if (!Array.isArray(data)) throw fail(READ)
  return data.flatMap((row: unknown) => toRun(row) ?? [])
}

/** 이름 앞뒤 빈칸을 뺀 이름. 서버 검사(1~20자 · 빈칸 없음)를 못 지나면 null */
function tagName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const trimmed = name.trim()
  return nameErrors(trimmed, [], null).length === 0 ? trimmed : null
}

/** 그 조건의 params를 정한 칸만 골라 새로 만든다. 틀리면 null */
function tagParams(kind: unknown, params: unknown): RevisitTagDraft['params'] | null {
  if (!isOneOf(['fu', 'recall', 'lapsed', 'rx'] as const, kind) || paramsErrors(kind, params).length > 0) return null
  const p = params as Rec
  switch (kind) {
    case 'fu':
      return { split: p.split, days: p.days, cond: p.cond } as RevisitTagDraft['params']
    case 'recall':
      return { rule: p.rule, days: p.days, past: p.past } as RevisitTagDraft['params']
    case 'lapsed':
      return { months: p.months } as RevisitTagDraft['params']
    case 'rx':
      return { group: p.group } as RevisitTagDraft['params']
  }
}

const addReason = (pg: unknown): RevisitStorageReason => (pg === '23514' ? 'limit' : pg === '23505' ? 'same' : 'failed')
const updateReason = (pg: unknown): RevisitStorageReason => (pg === '23505' ? 'same' : 'failed')

/**
 * 꼬리표 하나 넣기(AC-9708.6). 몸통은 name(앞뒤 빈칸 뺌) · enabled · kind · params · sort 다섯 칸.
 * 틀린 꼬리표는 보내지 않는다 — DB 검사 실패(23514)가 10개 한도(23514)로 읽히지 않게
 */
export async function addRevisitTag(d: RevisitTagDraft & { sort: number }): Promise<void> {
  const name = tagName(d.name)
  const params = tagParams(d.kind, d.params)
  const { enabled, kind, sort } = d
  if (name === null || params === null || !isBool(enabled) || !Number.isInteger(sort) || sort < 0 || sort > TAG_SORT_MAX) throw fail(SAVE)
  const body = { name, enabled, kind, params, sort }
  await send(SAVE, (client) => client.from(TAGS).insert(body), addReason)
}

/** 꼬리표 하나 고치기(AC-9708.6 · 스위치는 enabled만 AC-9708.7). 몸통은 넘긴 칸만 — kind와 params는 함께 */
export async function updateRevisitTag(id: string, d: Partial<RevisitTagDraft>): Promise<void> {
  if (!isUuid(id)) throw fail(SAVE)
  const body: Rec = {}
  if (d.name !== undefined) {
    const name = tagName(d.name)
    if (name === null) throw fail(SAVE)
    body.name = name
  }
  if (d.enabled !== undefined) {
    if (!isBool(d.enabled)) throw fail(SAVE)
    body.enabled = d.enabled
  }
  if (d.kind !== undefined || d.params !== undefined) {
    const params = tagParams(d.kind, d.params)
    if (params === null) throw fail(SAVE)
    body.kind = d.kind
    body.params = params
  }
  if (Object.keys(body).length === 0) return
  await send(SAVE, (client) => client.from(TAGS).update(body).eq('id', id), updateReason)
}

/** 꼬리표 하나 지우기(AC-9708.7) */
export async function deleteRevisitTag(id: string): Promise<void> {
  if (!isUuid(id)) throw fail(SAVE)
  await send(SAVE, (client) => client.from(TAGS).delete().eq('id', id))
}

/** 열쇠 저장 뒤 넣는 PC · 리비짓 병원 번호 적기(원장만 — 데스크 · 꺼짐이면 서버가 42501) */
export async function linkRevisit(pcTag: string, hospital: number): Promise<void> {
  if (!isPcTag(pcTag) || !isHospital(hospital)) throw fail(SAVE)
  await send(SAVE, (client) => client.rpc('revisit_link', { p_pc: pcTag, p_hospital: hospital }))
}

/** 연결 시험 결과 적기: 되면 null, 아니면 오류 번호만 */
export async function noteRevisitTest(pcTag: string, error: string | null): Promise<void> {
  if (!isPcTag(pcTag) || !orNull(isErrorCode)(error)) throw fail(SAVE)
  await send(SAVE, (client) => client.rpc('revisit_test', { p_pc: pcTag, p_error: error }))
}

/** 넣기 잡기: 잡으면 기록 줄 id, 다른 넣기가 돌거나 할 일이 없으면 null */
export async function claimRevisitRun(a: RevisitClaim): Promise<string | null> {
  const { kind, from, to, pcTag, manual } = a
  const range = (from === null && to === null) || (isDay(from) && isDay(to))
  if (!isOneOf(RUN_KINDS, kind) || !range || !isPcTag(pcTag) || !isBool(manual)) throw fail(SAVE)
  const data = await send(SAVE, (client) =>
    client.rpc('revisit_claim', { p_kind: kind, p_from: from, p_to: to, p_pc: pcTag, p_manual: manual }),
  )
  if (data !== null && !isUuid(data)) throw fail(SAVE)
  return data
}

/** counts: 정한 열쇠만, 값은 0~1,000,000 정수. 모르는 열쇠 · 틀린 값이면 null */
function reportCounts(counts: unknown): RevisitReportCounts | null {
  if (!isRecord(counts)) return null
  const out: RevisitReportCounts = {}
  for (const [key, n] of Object.entries(counts)) {
    if (!isOneOf(REVISIT_COUNT_KEYS, key) || !isCount(n)) return null
    out[key] = n
  }
  return out
}

/** tagCounts: 꼬리표 id → 0~1,000,000 정수. 틀리면 null */
function reportTagCounts(tagCounts: unknown): Record<string, number> | null {
  if (!isRecord(tagCounts)) return null
  const out = tagCountEntries(tagCounts)
  return Object.keys(out).length === Object.keys(tagCounts).length ? out : null
}

/** 넣기 보고: 묶음 숫자(더하기) · 미리 센 수 · 끝 · 멈춤 · 오류 번호 · 꼬리표 id별 수(마지막에) */
export async function reportRevisitRun(a: RevisitReport): Promise<void> {
  const { run, done, stopped, error } = a
  const counts = reportCounts(a.counts)
  const tagCounts = a.tagCounts === undefined ? null : reportTagCounts(a.tagCounts)
  if (!isUuid(run) || !isBool(done) || !isBool(stopped) || !orNull(isErrorCode)(error) || counts === null) throw fail(SAVE)
  if (a.tagCounts !== undefined && tagCounts === null) throw fail(SAVE)
  await send(SAVE, (client) =>
    client.rpc('revisit_report', { p_run: run, p_done: done, p_stopped: stopped, p_error: error, p_counts: counts, p_tag_counts: tagCounts }),
  )
}
