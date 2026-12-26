import type { SupabaseClient } from '@supabase/supabase-js'
import { mergeRanges } from '@/lib/analytics/coverage'
import { diffDays, isYmd } from '@/lib/analytics/dates'
import { jsonbBytes } from '@/lib/payload/jsonbText'
import { validateDayPayload, validateMonthPayload, validateMonthSections } from '@/lib/payload/validate'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { StatsCoverageRow, StatsDayRow } from '@/types/db'
import type { DateRange } from '@/types/dates'
import type { DayPayload, MonthPayload, MonthSections } from '@/types/payload'

// 통계 숫자 저장·읽기(브라우저 → Supabase, ADR-004). 서버로 가는 값은 검사한 저장 모양·덮은 기간(날짜 둘)·출처뿐이다.
// hospital_id는 보내지 않는다 — DB 기본값이 정하고 권한이 막는다(AC-506.2).
// 실패는 StorageError 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다). 화면은 오류 번호의 정해 둔 문구만 보인다
// 의사랑 엑셀(specs/uisarang-upload design.md §9)은 날 줄·덮은 기간만 쓴다(달 줄·세 칸 합계 없음)
export type StatsSource = 'bit' | 'file' | 'uisarang'
export type SupabaseLike = Pick<SupabaseClient, 'from'>

// E-UIS-READ-FAILED = 의사랑 처방·나이대 읽기(lib/storage/uisarang.ts) · E-INJ-GROUP-SAVE-FAILED = 저장할 주사 묶음 고르기(lib/storage/injGroup.ts)
type StorageErrorCode = 'E-STATS-SAVE-FAILED' | 'E-STATS-READ-FAILED' | 'E-UIS-READ-FAILED' | 'E-INJ-GROUP-SAVE-FAILED'
type Deps = { client?: SupabaseLike }
// 데스크 계정 올리기(admin-view REQ-8024 AC-8024.6): desk 참이면 같은 검사·묶음 뒤 표 대신 정의자 함수를 부른다(데스크는 통계 표 정책이 없다)
type SaveClient = SupabaseLike & Partial<Pick<SupabaseClient, 'rpc'>>
type SaveDeps = { client?: SaveClient; desk?: boolean }
type Latest = { at: string; source: StatsSource } | null

export class StorageError extends Error {
  readonly code: StorageErrorCode

  constructor(code: StorageErrorCode) {
    super(code)
    this.name = 'StorageError'
    this.code = code
  }
}

const BATCH_ROWS = 200
// 한 요청에 든 줄들의 JSON 바이트 합 상한(stats-save-batch AC-8701.1). 200줄 묶음 한 번이 3MB를 넘어 Supabase 문장 시간 제한(8초)에 걸렸다(2026-12-02)
const MAX_BATCH_BYTES = 1_000_000
const PAGE_ROWS = 1000 // Supabase가 한 번에 주는 줄 수 기본값. 넘는 줄은 알리지 않고 잘라 주므로 쪽으로 나눠 다 읽는다
const MAX_COVERED_SPAN = 800 // stats_coverage 제약(to_day - from_day < 800)과 같다. 양 끝을 합쳐 800일까지
const MAX_MONTH_BYTES = 1_048_576 // stats_months 제약(octet_length(payload::text) <= 1048576)과 같다
const MAX_DAY_BYTES = 65_536 // stats_days 제약(octet_length(payload::text) <= 65536)과 같다
const MAX_SECTIONS_BYTES = 65_536 // stats_months.sections 제약(octet_length(sections::text) <= 65536)과 같다

// 어디서 실패하든(검사·클라이언트 만들기·보내기·읽기) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: StorageErrorCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new StorageError(code)
  }
}

const isSource = (value: unknown): value is StatsSource => value === 'bit' || value === 'file' || value === 'uisarang'

// 표가 재는 글자(jsonb::text)의 바이트 수. 콤마·콜론 뒤에 빈칸이 하나 있어 JSON.stringify로 재면 약 10% 적게 나온다(lib/payload/jsonbText.ts)
const tableBytes = jsonbBytes

// 표가 받지 않을 크기도 먼저 거른다. 앞 묶음을 저장한 뒤에야 그 줄이 든 묶음째 실패하지 않게
function allChecked<P>(values: readonly unknown[], check: (value: unknown) => P | null, maxBytes: number): P[] {
  return values.map((value) => {
    const checked = check(value)
    if (checked === null) throw new Error('검사에 걸림')
    if (tableBytes(checked) > maxBytes) throw new Error('표가 받지 않는 크기')
    return checked
  })
}

// 날 줄이 표 크기를 넘으면 먼저 처방 줄 onceDoctors(원장님 몫, spec rx-once-doctor AC-2302.4)를 모두 뺀다 — 지금 있는 again보다 새 칸을 먼저 버린다.
// 그래도 넘고 again이 있으면 again을 뺀 줄을 보낸다(그날만 화면에서 '아직 셀 수 없는 날'이 된다).
// 그래도 넘으면 처방 줄 monthOnce와 pickOnce.doctors를 뺀다(spec rx-month-once AC-4302.3 — 그날 처방별 1회 신환만 '–').
// monthOnceTo·pickOnce 열쇠·두 수는 남겨 저절로 올리기가 같은 달을 매일 다시 읽지 않게 한다.
// 이 칸들 때문에 지금 되던 저장이 깨지지 않게. 빼도 넘으면 allChecked가 지금처럼 던진다
function fitDay(payload: DayPayload): DayPayload {
  if (tableBytes(payload) <= MAX_DAY_BYTES) return payload
  const lean = withoutOnceDoctors(payload)
  if (tableBytes(lean) <= MAX_DAY_BYTES) return lean
  const rest = { ...lean }
  delete rest.again
  return tableBytes(rest) <= MAX_DAY_BYTES ? rest : withoutMonthOnce(rest)
}

// 처방 줄 onceDoctors만 뺀 새 줄(열쇠 없음 = 원장님 몫을 세기 전). pickOnce.doctors·again 등 다른 칸은 그대로다
function withoutOnceDoctors(payload: DayPayload): DayPayload {
  return {
    ...payload,
    rx: payload.rx.map((line) => {
      const copy = { ...line }
      delete copy.onceDoctors
      return copy
    }),
  }
}

// 처방 줄 monthOnce(와 그 줄 onceDoctors — 검사가 monthOnce 없는 줄의 onceDoctors를 거절한다)·pickOnce.doctors만 뺀 새 줄(열쇠 없음 = '못 셈').
// pickOnce 열쇠·두 수와 다른 칸은 그대로다
function withoutMonthOnce(payload: DayPayload): DayPayload {
  const lean: DayPayload = {
    ...payload,
    rx: payload.rx.map((line) => {
      const copy = { ...line }
      delete copy.monthOnce
      delete copy.onceDoctors
      return copy
    }),
  }
  if (payload.pickOnce !== undefined) {
    const pickOnce = { ...payload.pickOnce }
    delete pickOnce.doctors
    lean.pickOnce = pickOnce
  }
  return lean
}

function checkedDay(value: unknown): DayPayload | null {
  const checked = validateDayPayload(value)
  return checked === null ? null : fitDay(checked)
}

// 표가 받지 않을 기간을 먼저 거른다. 달·일 숫자를 보낸 뒤에야 덮은 기간 줄에서 실패하지 않게
function coverageRow(covered: DateRange | null, source: StatsSource) {
  if (covered === null) return null
  const { from, to } = covered
  if (!isYmd(from) || !isYmd(to)) throw new Error('날짜가 아님')
  const span = diffDays(from, to)
  if (span < 0 || span >= MAX_COVERED_SPAN) throw new Error('표가 받지 않는 기간')
  return { from_day: from, to_day: to, source }
}

const UTF8 = new TextEncoder()
// 보내는 줄 하나의 JSON 바이트. 표가 재는 jsonb 글자(tableBytes, 빈칸 있음)가 아니라 서버가 받는 글자 양이다
const sentBytes = (row: object): number => UTF8.encode(JSON.stringify(row)).length

// 차례대로 앞에서부터 채운다. 다음 줄을 더하면 BATCH_ROWS나 MAX_BATCH_BYTES를 넘을 때만 새 묶음을 연다.
// 줄 하나가 혼자 넘으면 그 줄만 든 묶음이다(빈 묶음은 만들지 않는다)
function batchesOf<T extends object>(rows: readonly T[]): T[][] {
  const batches: T[][] = []
  let batch: T[] = []
  let bytes = 0
  for (const row of rows) {
    const size = sentBytes(row)
    if (batch.length > 0 && (batch.length >= BATCH_ROWS || bytes + size > MAX_BATCH_BYTES)) {
      batches.push(batch)
      batch = []
      bytes = 0
    }
    batch.push(row)
    bytes += size
  }
  if (batch.length > 0) batches.push(batch)
  return batches
}

async function upsertInBatches(client: SupabaseLike, table: string, onConflict: string, rows: readonly object[]): Promise<void> {
  for (const batch of batchesOf(rows)) {
    const { error } = await client.from(table).upsert(batch, { onConflict })
    if (error) throw error
  }
}

// 데스크 길: 같은 규칙의 묶음(보내는 줄 = source 없는 줄로 잰다)을 정의자 함수 하나에 p_rows로(병원·출처 'bit'는 DB가 정한다). 답은 없다
async function deskRpc(client: SaveClient, fn: string, args: Record<string, unknown>): Promise<void> {
  if (typeof client.rpc !== 'function') throw new Error('rpc 없음')
  const { error } = await client.rpc(fn, args)
  if (error) throw error
}

async function deskInBatches(client: SaveClient, fn: string, rows: readonly object[]): Promise<void> {
  for (const batch of batchesOf(rows)) await deskRpc(client, fn, { p_rows: batch })
}

// 달 줄 → 같은 달의 세 칸 합계(spec stats-bit-ai AC-2902.2). 검사(validateMonthSections)를 넘고 달·partial이 그 줄과 같고
// 표 한도 안일 때만 그 값, 아니면 null — 옛 값이 남지 않게 늘 칸을 보낸다. 세 칸 때문에 달·일 저장이 실패하지 않게 던지지 않는다.
// 같은 달이 둘이면 앞 것을 쓴다
function monthSectionsPicker(sections: unknown): (payload: MonthPayload) => MonthSections | null {
  const byMonth = new Map<string, unknown>()
  if (Array.isArray(sections)) {
    for (const item of sections) {
      const month = typeof item === 'object' && item !== null ? (item as { month?: unknown }).month : undefined
      if (typeof month === 'string' && !byMonth.has(month)) byMonth.set(month, item)
    }
  }
  return (payload) => {
    const checked = validateMonthSections(byMonth.get(payload.month))
    if (checked === null || checked.month !== payload.month || checked.partial !== payload.partial) return null
    return tableBytes(checked) <= MAX_SECTIONS_BYTES ? checked : null
  }
}

// sections = 비트 저장의 달마다 세 칸 합계(통계 화면이 Worker 값을 그대로 넘긴다). 파일 저장이면 무시하고 늘 null을 보낸다(AC-2902.3)
export async function saveStats(
  input: { months: MonthPayload[]; days: DayPayload[]; covered: DateRange | null; source: StatsSource; sections?: MonthSections[] | null },
  deps?: SaveDeps,
): Promise<{ saved: number }> {
  return attempt('E-STATS-SAVE-FAILED', async () => {
    // 먼저 전부 검사한다. 하나라도 걸리면 아무것도 보내지 않는다
    const { source } = input
    if (!isSource(source)) throw new Error('출처가 아님')
    const desk = deps?.desk === true
    // 데스크는 비트 저장만 한다(DB가 source = 'bit'로 넣는다)
    if (desk && source !== 'bit') throw new Error('데스크는 비트 저장만')
    // 의사랑은 달 줄(stats_months)·세 칸 합계를 쓰지 않는다
    if (source === 'uisarang' && (input.months.length > 0 || (input.sections !== undefined && input.sections !== null))) throw new Error('의사랑은 날 줄만')
    // 파일의 덜 덮인 달 줄은 검사만 하고 보내지 않는다. 그 줄에는 그 파일 하나가 든 숫자만 있고, 달 줄을 읽는 곳은 feat-ai-report뿐이다.
    // 통계 화면의 달 칸은 일 숫자의 합이다. 비트의 덜 덮인 달 줄은 보낸다
    const sectionsOf = monthSectionsPicker(source === 'bit' ? input.sections : null)
    const monthRows = allChecked(input.months, validateMonthPayload, MAX_MONTH_BYTES)
      .filter((payload) => source !== 'file' || !payload.partial)
      .map((payload) => ({
        month: payload.month,
        partial: payload.partial,
        source,
        payload,
        sections: sectionsOf(payload),
      }))
    const dayRows = allChecked(input.days, checkedDay, MAX_DAY_BYTES).map((payload) => ({
      day: payload.day,
      partial: payload.partial,
      source,
      payload,
    }))
    const covered = coverageRow(input.covered, source)

    const client = deps?.client ?? supabaseBrowser()
    if (desk) {
      // 같은 줄에서 source만 뺀다(칸 = 지금 upsert가 보내는 칸)
      await deskInBatches(client, 'desk_upsert_stats_months', monthRows.map(({ month, partial, payload, sections }) => ({ month, partial, payload, sections })))
      await deskInBatches(client, 'desk_upsert_stats_days', dayRows.map(({ day, partial, payload }) => ({ day, partial, payload })))
      if (covered !== null) await deskRpc(client, 'desk_add_stats_coverage', { p_from: covered.from_day, p_to: covered.to_day })
      return { saved: monthRows.length + dayRows.length }
    }
    await upsertInBatches(client, 'stats_months', 'hospital_id,month', monthRows)
    await upsertInBatches(client, 'stats_days', 'hospital_id,day', dayRows)
    if (covered !== null) {
      const { error } = await client.from('stats_coverage').insert(covered)
      if (error) throw error
    }
    // 보낸 줄 수다. 트리거가 완전한 줄을 지켜 옛 줄을 남겨도 서버는 오류 없이 답하므로, 실제로 바뀐 줄 수가 아니다
    return { saved: monthRows.length + dayRows.length }
  })
}

export async function readAllPages<Row>(
  page: (first: number, last: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<Row[]> {
  const rows: Row[] = []
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE_ROWS - 1)
    if (error) throw error
    // 표 타입을 만들어 두지 않은 클라이언트라 줄 모양은 손으로 맞춘다(types/db.ts). 값은 부르는 쪽이 검사한다
    const got = (data ?? []) as Row[]
    rows.push(...got)
    if (got.length < PAGE_ROWS) return rows
  }
}

type StoredFields = Pick<StatsDayRow, 'partial' | 'source' | 'payload' | 'updated_at'>

async function readPeriod<K extends 'month' | 'day', P extends Record<K, string> & { partial: boolean }>(
  table: string,
  key: K,
  check: (value: unknown) => P | null,
  range: { from: string; to: string },
  deps?: Deps,
  onRow?: (row: P, source: StatsSource) => void,
): Promise<{ rows: P[]; dropped: number; latest: Latest; fromFile: boolean }> {
  return attempt('E-STATS-READ-FAILED', async () => {
    const client = deps?.client ?? supabaseBrowser()
    const stored = await readAllPages<StoredFields & Record<K, string>>((first, last) =>
      client
        .from(table)
        .select(`${key}, partial, source, payload, updated_at`)
        .gte(key, range.from)
        .lte(key, range.to)
        .order(key, { ascending: true })
        .range(first, last),
    )

    const keyOf = (value: Record<K, string>): string => value[key]
    const rows: P[] = []
    let dropped = 0
    let latest: Latest = null
    let latestTime = -Infinity
    let fromFile = false
    for (const row of stored) {
      const payload = check(row.payload)
      if (payload === null || keyOf(payload) !== keyOf(row) || payload.partial !== row.partial || !isSource(row.source)) {
        dropped += 1
        continue
      }
      rows.push(payload)
      onRow?.(payload, row.source)
      // 시각을 읽는 것과 상관없이 정한다. latest만으로는 최근 비트 줄과 옛 파일 줄이 섞인 기간을 알 수 없다
      if (row.source === 'file') fromFile = true
      // 글자 순서는 소수점 자리 수·시간대에 따라 어긋날 수 있어 시각으로 견준다. 걸러진 줄은 화면에 없으니 보지 않는다.
      // 브라우저가 시각을 읽지 못하면(NaN) 숫자는 그대로 두고 이 비교에서만 빠진다. 출처 글자 때문에 숫자를 잃지 않게
      const time = Date.parse(row.updated_at)
      if (time > latestTime) {
        latestTime = time
        latest = { at: row.updated_at, source: row.source }
      }
    }
    return { rows, dropped, latest, fromFile }
  })
}

export async function readDays(
  range: { from: string; to: string },
  deps?: Deps,
): Promise<{ rows: DayPayload[]; dropped: number; latest: Latest; fromFile: boolean }> {
  return readPeriod('stats_days', 'day', validateDayPayload, range, deps)
}

/**
 * 날 줄과, 그 가운데 비트가 아닌 것(파일 · 의사랑)으로 저장한 날(spec stats-deep-again AC-21502.5). 파일에는 처방 없는 접수가 없어 재방문이 적게 나온다.
 * 숫자와 출처를 같은 답에서 준다(따로 읽으면 그 사이에 저장된 줄과 어긋날 수 있다)
 */
export async function readMarkedDays(range: { from: string; to: string }, deps?: Deps): Promise<{ rows: DayPayload[]; others: string[] }> {
  const others: string[] = []
  const { rows } = await readPeriod('stats_days', 'day', validateDayPayload, range, deps, ({ day }, source) => {
    if (source !== 'bit') others.push(day)
  })
  return { rows, others }
}

export async function readMonths(
  range: { from: string; to: string },
  deps?: Deps,
): Promise<{ rows: MonthPayload[]; dropped: number; latest: Latest }> {
  const { rows, dropped, latest } = await readPeriod('stats_months', 'month', validateMonthPayload, range, deps)
  return { rows, dropped, latest }
}

type SectionFields = { month: string; partial: unknown; source: unknown; sections: unknown; updated_at: string }

/** 달마다 저장된 환자 구성 · 접수 시간 · 원장님 합계(spec stats-deep-who). 비트로 저장했고 검사를 넘고 그 줄과 맞는 것만 주고, 아니면 null(그 달은 남긴다) */
export async function readMonthSections(range: { from: string; to: string }, deps?: Deps): Promise<{ month: string; savedAt: string; sections: MonthSections | null }[]> {
  return attempt('E-STATS-READ-FAILED', async () => {
    const client = deps?.client ?? supabaseBrowser()
    const stored = await readAllPages<SectionFields>((first, last) =>
      client
        .from('stats_months')
        .select('month, partial, source, sections, updated_at')
        .gte('month', range.from)
        .lte('month', range.to)
        .order('month', { ascending: true })
        .range(first, last),
    )
    return stored.map(({ month, partial, source, sections, updated_at }) => {
      const checked = source === 'bit' ? validateMonthSections(sections) : null
      return { month, savedAt: updated_at, sections: checked !== null && checked.month === month && checked.partial === partial ? checked : null }
    })
  })
}

/** 그 기간과 겹치는 덮은 기간을 합쳐 시작 순으로. 겹치는 줄의 기간 밖 날도 그대로 둔다 */
export async function readCoverage(range: { from: string; to: string }, deps?: Deps): Promise<DateRange[]> {
  return attempt('E-STATS-READ-FAILED', async () => {
    const client = deps?.client ?? supabaseBrowser()
    const stored = await readAllPages<Pick<StatsCoverageRow, 'from_day' | 'to_day'>>((first, last) =>
      client
        .from('stats_coverage')
        .select('from_day, to_day')
        .lte('from_day', range.to)
        .gte('to_day', range.from)
        .order('from_day', { ascending: true })
        .order('to_day', { ascending: true })
        .range(first, last),
    )
    return mergeRanges(stored.filter((row) => isYmd(row.from_day) && isYmd(row.to_day)).map((row) => ({ from: row.from_day, to: row.to_day })))
  })
}
