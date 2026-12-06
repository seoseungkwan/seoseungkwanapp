import type { SupabaseClient } from '@supabase/supabase-js'
import { diffDays, isYmd } from '@/lib/analytics/dates'
import { toFields } from '@/lib/schedule/draft'
import { privacyProblem } from '@/lib/worklog/notes'
import { SCHEDULE_COLORS, type ChangeScope, type Draft, type ScheduleColor, type ScheduleEvent, type ScheduleFields, type ScheduleRepeat } from '@/types/schedule'

// 일정 탭 서버 저장 (spec schedule REQ-10105, design.md 5절). 브라우저 → Supabase, 권한은 RLS가 막는다(ADR-004·ADR-069).
// 표 schedule_events · 함수 schedule_change (migration 20261206100000_schedule.sql). 원장이 적은 자기 업무 일정이고 환자 정보는 없다.
// 보내는 몸통은 toFields가 정해 둔 칸 아홉만 새로 만든다. id·hospital_id·repeat_until·skip_days·시각 칸은 보내지 않는다(DB·schedule_change가 정함).
// 제목·메모가 개인정보 모양(전화·주민번호·메일)이면 보내지 않고 'blocked'다. 그 밖에 칸 모양이 DB 제약에 어긋나면 보내지 않고 failed다.
// 읽은 줄은 모양을 믿지 않는다: 틀린 줄은 버리고, 넣기·고치기 답 줄이 틀리면 failed다. 기간 읽기는 1,000줄씩 나눠 모두 읽는다.
// 실패는 ScheduleStorageError(종류만: offline·failed·full)다. Supabase 문구·입력값은 화면까지 가지 않게 넣지 않는다

export type ScheduleErrorKind = 'offline' | 'failed' | 'full'

/** 오류에는 종류만 담는다. full = 한 의원 일정 줄 한도·뺀 날 한도(DB 54000) */
export class ScheduleStorageError extends Error {
  readonly kind: ScheduleErrorKind

  constructor(kind: ScheduleErrorKind) {
    super(`schedule storage ${kind}`)
    this.name = 'ScheduleStorageError'
    this.kind = kind
  }
}

type Client = Pick<SupabaseClient, 'from' | 'rpc'>
type ReadRow = Record<string, unknown> // 읽은 줄은 모양을 믿지 않고 칸마다 확인한다
type Reply = { data?: unknown; error: unknown; status: number }

const TABLE = 'schedule_events'
const CHANGE = 'schedule_change'
const COLUMNS = 'id,title,start_day,end_day,all_day,start_min,end_min,repeat,repeat_until,skip_days,color,memo'
const PAGE_ROWS = 1000
const ASC = { ascending: true }
const FULL = '54000' // program_limit_exceeded: 의원 일정 5,000줄·뺀 날 500개
const TITLE_MAX = 50
const MEMO_MAX = 500
const MAX_EXTRA_DAYS = 30
const REPEATS: readonly unknown[] = ['none', 'week', 'month'] satisfies ScheduleRepeat[]
const SCOPES: readonly unknown[] = ['one', 'future'] satisfies ChangeScope[]

const failed = () => new ScheduleStorageError('failed')

function failIfOffline(): void {
  if (globalThis.navigator?.onLine === false) throw new ScheduleStorageError('offline')
}

function errorKind(reply: Reply): ScheduleErrorKind {
  if (reply.status === 0) return 'offline'
  const code = typeof reply.error === 'object' && reply.error !== null ? (reply.error as { code?: unknown }).code : undefined
  return code === FULL ? 'full' : 'failed'
}

// postgrest-js는 연결 실패를 던지지 않고 status 0으로 돌려준다(응답 없음 = offline).
// 그래도 던져지면 원문이 화면으로 새지 않게 failed로 바꾼다 (calendar.ts와 같은 모양)
async function send<R extends Reply>(request: () => PromiseLike<R>): Promise<R> {
  failIfOffline()
  let reply: R
  try {
    reply = await request()
  } catch {
    throw failed()
  }
  if (reply.error) throw new ScheduleStorageError(errorKind(reply))
  return reply
}

/** 1,000줄씩 끝까지 읽는다. 쪽 하나라도 실패하거나 목록이 아니면 반쪽 목록 대신 failed */
async function readPages(page: (first: number, last: number) => PromiseLike<Reply>): Promise<unknown[]> {
  const all: unknown[] = []
  for (;;) {
    const { data } = await send(() => page(all.length, all.length + PAGE_ROWS - 1))
    if (!Array.isArray(data)) throw failed()
    all.push(...data)
    if (data.length < PAGE_ROWS) return all
  }
}

const isRecord = (value: unknown): value is ReadRow => typeof value === 'object' && value !== null && !Array.isArray(value)
const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)
const lengthOf = (text: string) => [...text].length // DB char_length처럼 코드포인트로 센다
const isColor = (value: unknown): value is ScheduleColor => (SCHEDULE_COLORS as readonly unknown[]).includes(value)
const isRepeat = (value: unknown): value is ScheduleRepeat => REPEATS.includes(value)
const isStepped = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max && (value as number) % 5 === 0

/** 날짜·시각 칸이 DB 제약(schedule_events_days·schedule_events_time)과 맞는지 */
function whenOk(startDay: unknown, endDay: unknown, allDay: unknown, startMin: unknown, endMin: unknown): boolean {
  if (!isDay(startDay) || !isDay(endDay) || typeof allDay !== 'boolean') return false
  const extra = diffDays(startDay, endDay)
  if (extra < 0 || extra > MAX_EXTRA_DAYS) return false
  if (allDay) return startMin === null && endMin === null
  return extra === 0 && isStepped(startMin, 0, 1435) && isStepped(endMin, 5, 1440) && endMin > startMin
}

function requireId(id: unknown): string {
  if (!isFilled(id)) throw failed()
  return id
}

function requirePeriod(from: unknown, to: unknown): [string, string] {
  if (!isDay(from) || !isDay(to) || from > to) throw failed()
  return [from, to]
}

/** 읽은 줄 → 일정. 하나라도 틀리면 null(그 줄을 버린다) */
function toEvent(row: unknown): ScheduleEvent | null {
  if (!isRecord(row)) return null
  const { id, title, start_day: startDay, end_day: endDay, all_day: allDay, start_min: startMin, end_min: endMin } = row
  const { repeat, repeat_until: repeatUntil, skip_days: skipDays, color, memo } = row
  if (
    !isFilled(id) ||
    !isFilled(title) ||
    typeof memo !== 'string' ||
    !whenOk(startDay, endDay, allDay, startMin, endMin) ||
    !isRepeat(repeat) ||
    !(repeatUntil === null || isDay(repeatUntil)) ||
    !Array.isArray(skipDays) ||
    !skipDays.every(isDay) ||
    !isColor(color)
  ) {
    return null
  }
  return {
    id,
    title,
    startDay: startDay as string,
    endDay: endDay as string,
    allDay: allDay as boolean,
    startMin: startMin as number | null,
    endMin: endMin as number | null,
    repeat,
    repeatUntil: repeatUntil as string | null,
    skipDays: [...(skipDays as string[])],
    color,
    memo,
  }
}

function savedEvent(row: unknown): ScheduleEvent {
  const event = toEvent(row)
  if (event === null) throw failed()
  return event
}

/** 보낼 칸 아홉. 개인정보 모양이면 'blocked', DB 제약에 어긋나면 보내지 않고 failed */
function bodyOf(draft: Draft): ScheduleFields | 'blocked' {
  if (privacyProblem(draft.title) || privacyProblem(draft.memo)) return 'blocked'
  const fields = toFields(draft)
  const ok =
    lengthOf(fields.title) >= 1 &&
    lengthOf(fields.title) <= TITLE_MAX &&
    lengthOf(fields.memo) <= MEMO_MAX &&
    whenOk(fields.start_day, fields.end_day, fields.all_day, fields.start_min, fields.end_min) &&
    isRepeat(fields.repeat) &&
    isColor(fields.color)
  if (!ok) throw failed()
  return fields
}

/** from~to와 겹칠 수 있는 줄: 시작 날 ≤ to 그리고 (끝 날 ≥ from 또는 반복 있음). 시작 날·id 차례. 모양이 틀린 줄은 버린다 */
export async function listSchedule(client: Client, from: string, to: string): Promise<ScheduleEvent[]> {
  const [start, end] = requirePeriod(from, to)
  const found = await readPages((first, last) =>
    client
      .from(TABLE)
      .select(COLUMNS)
      .lte('start_day', end)
      .or(`end_day.gte.${start},repeat.neq.none`)
      .order('start_day', ASC)
      .order('id', ASC)
      .range(first, last),
  )
  return found.flatMap((row) => toEvent(row) ?? [])
}

/** 일정 한 줄 넣기. DB가 준 줄(새 id)을 돌려준다 */
export async function addSchedule(client: Client, draft: Draft): Promise<ScheduleEvent | 'blocked'> {
  const body = bodyOf(draft)
  if (body === 'blocked') return body
  const { data } = await send(() => client.from(TABLE).insert(body).select(COLUMNS).single<ReadRow>())
  return savedEvent(data)
}

/** 그 id 한 줄을 칸 아홉으로 고친다. 고친 줄이 없으면(0줄) failed */
export async function updateSchedule(client: Client, id: string, draft: Draft): Promise<ScheduleEvent | 'blocked'> {
  const target = requireId(id)
  const body = bodyOf(draft)
  if (body === 'blocked') return body
  const { data } = await send(() => client.from(TABLE).update(body).eq('id', target).select(COLUMNS))
  if (!Array.isArray(data) || data.length !== 1) throw failed()
  return savedEvent(data[0])
}

/** 반복 일정 '이 일정만'·'앞으로 모두'(rpc schedule_change 한 번). 새 값이 없으면 지우기. 돌려준 줄 id(새 줄이면 새 id) */
export async function changeSchedule(client: Client, id: string, day: string, scope: ChangeScope, draft: Draft | null): Promise<string | 'blocked'> {
  const target = requireId(id)
  if (!isDay(day) || !SCOPES.includes(scope)) throw failed()
  const event = draft === null ? null : bodyOf(draft)
  if (event === 'blocked') return event
  const { data } = await send(() => client.rpc(CHANGE, { p_id: target, p_day: day, p_scope: scope, p_event: event }))
  if (!isFilled(data)) throw failed()
  return data
}

/** 일정 한 줄 지우기. id가 비면 보내지 않는다(조건 없는 지우기를 보내지 않으려고) */
export async function deleteSchedule(client: Client, id: string): Promise<void> {
  const target = requireId(id)
  await send(() => client.from(TABLE).delete().eq('id', target))
}
