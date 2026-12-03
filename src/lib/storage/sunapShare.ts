import type { SupabaseClient } from '@supabase/supabase-js'
import { isYmd } from '@/lib/analytics/dates'
import { isFixedKind, isHandKind } from '@/lib/sunap/kinds'
import { MAX_WON } from '@/lib/sunap/ledger'
import { isShareChart, shareValue } from '@/lib/sunap/share'
import {
  SHARE_CELLS_MAX,
  SHARE_FIELDS,
  type SunapEditField,
  type SunapFixedDay,
  type SunapShareCell,
  type SunapShareValue,
} from '@/types/sunap'
import { SunapStorageError } from './sunap'

// 수납일지 함께 보기 서버 저장 (spec sunap-share REQ-1103, design.md 6절). 브라우저 → Supabase, 권한은 RLS가 막는다(ADR-004·ADR-061).
// 표: 고친 칸 하나마다 한 줄 sunap_edits · 처음 마감 때 굳힌 그날 한 줄 sunap_fixed (migration 20261203300000_sunap_share.sql).
// 보내는 것은 차트번호·칸 이름·고친 값, 그리고 고정값(차트번호 → 예약 종류)·늦은 마감뿐이다(이름·시각·구분·처방코드 없음).
// 보내는 몸통은 정해 둔 열쇠를 골라 새로 만든다({ ...받은 값 } 금지). hospital_id·updated_at은 DB가 정하고 어느 병원 줄인지는 RLS가 고른다.
// 받은 값이 틀리면(날짜·칸 이름·값 모양·차트번호·같은 칸 두 번·3,000칸 넘음) 보내지 않고 failed다. 개인정보 모양 비고는 null로 바꿔 보낸다.
// 읽은 줄은 모양을 믿지 않는다: 틀린 칸 줄은 빼고, 틀린 고정값 줄은 없는 것, 고정값의 틀린 항목만 뺀다.
// 값 모양은 Worker(readEdit)와 같은 셈이다(비고는 UTF-16 길이 1~100 — DB char_length보다 엄하거나 같다): 여기서 준 칸은 Worker 합치기가 거절하지 않는다.
// 실패는 SunapStorageError(종류만: offline·failed)다. Supabase 문구·보낸 값은 화면까지 가지 않게 넣지 않는다

/** 서버에서 읽은 그날: 고친 칸(null = 지운 칸) · 고정값(줄 없으면 null) · 칸 줄이 서버에 마지막으로 저장된 때(ISO, 없으면 null) */
export type SunapShareRead = { cells: SunapShareCell[]; fixed: SunapFixedDay | null; savedAt: string | null }

type Client = Pick<SupabaseClient, 'from'>
type ReadRow = Record<string, unknown> // 읽은 줄은 모양을 믿지 않고 칸마다 확인한다

const EDITS = 'sunap_edits'
const FIXED = 'sunap_fixed'
const EDIT_COLUMNS = 'chart,field,value,updated_at'
const FIXED_COLUMNS = 'late,fixed,updated_at'
const EDIT_CONFLICT = 'hospital_id,work_date,chart,field'
const FIXED_CONFLICT = 'hospital_id,work_date'
const PAGE_ROWS = 1000 // Supabase 한 번 답의 줄 한도. 하루 칸 줄이 이보다 많으면 나눠 읽는다
const NOTE_MAX = 100
const ASC = { ascending: true }
const FIELDS: ReadonlySet<string> = new Set(SHARE_FIELDS)

const failed = () => new SunapStorageError('failed')

function failIfOffline(): void {
  if (globalThis.navigator?.onLine === false) throw new SunapStorageError('offline')
}

// postgrest-js는 연결 실패를 던지지 않고 status 0으로 돌려준다(응답 없음 = offline).
// 그래도 던져지면 원문이 화면으로 새지 않게 failed로 바꾼다 (sunap.ts와 같은 모양)
async function send<Reply extends { error: unknown; status: number }>(request: () => PromiseLike<Reply>): Promise<Reply> {
  failIfOffline()
  let reply: Reply
  try {
    reply = await request()
  } catch {
    throw failed()
  }
  if (reply.error) throw new SunapStorageError(reply.status === 0 ? 'offline' : 'failed')
  return reply
}

const isRecord = (value: unknown): value is ReadRow => typeof value === 'object' && value !== null && !Array.isArray(value)
const isChart = (value: unknown): value is string => typeof value === 'string' && isShareChart(value)
const isField = (value: unknown): value is SunapEditField => typeof value === 'string' && FIELDS.has(value)
const isWon = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_WON

function requireDay(ymd: unknown): string {
  if (typeof ymd !== 'string' || !isYmd(ymd)) throw failed()
  return ymd
}

/** 그 칸의 값 모양(DB 제약과 같은 뜻): 금액 0~99,999,999 정수 · 참/거짓 · 직접 고른 예약(isHandKind) · 비고 1~100자. null(지운 칸)은 어느 칸이든 된다 */
function fits(field: SunapEditField, value: unknown): value is SunapShareValue {
  if (value === null) return true
  switch (field) {
    case 'cash':
    case 'card':
    case 'transfer':
    case 'unpaid':
      return isWon(value)
    case 'block':
    case 'pt':
      return typeof value === 'boolean'
    case 'rsv':
      return isHandKind(value)
    case 'note':
      return typeof value === 'string' && value.length >= 1 && value.length <= NOTE_MAX
  }
}

/** { chart, field, value } 셋만 골라 새로 만든다. 하나라도 틀리면 null */
function pickCell(source: unknown): SunapShareCell | null {
  if (!isRecord(source)) return null
  const { chart, field, value } = source
  if (!isChart(chart) || !isField(field) || !fits(field, value)) return null
  return { chart, field, value }
}

// 차트번호에는 제어 문자가 없어(isShareChart) 줄바꿈으로 이어도 겹치지 않는다
const cellKey = (cell: SunapShareCell) => `${cell.chart}\n${cell.field}`

/** 줄들의 updated_at 중 가장 늦은 때(시각으로 견줌)를 ISO로. 읽을 수 있는 때가 없으면 null */
function latestOf(rows: readonly unknown[]): string | null {
  let latest = Number.NEGATIVE_INFINITY
  for (const row of rows) {
    const at = isRecord(row) && typeof row.updated_at === 'string' ? Date.parse(row.updated_at) : Number.NaN
    if (at > latest) latest = at
  }
  return Number.isFinite(latest) ? new Date(latest).toISOString() : null
}

// ── 읽기 ────────────────────────────────────────────────────

/**
 * 그날 칸 줄을 1,000줄씩 끝까지 읽는다(차트번호·칸 이름 차례라 쪽이 겹치지 않는다).
 * 쪽 하나라도 실패하거나 목록이 아니면 반쪽 목록 대신 failed: 반쪽이면 합치기가 빠진 칸을 '서버에 없는 칸'으로 보고 다시 올린다.
 * 3,000줄(SHARE_CELLS_MAX, Worker가 받는 한도)을 넘어도 failed
 */
async function readEditRows(client: Client, day: string): Promise<unknown[]> {
  const all: unknown[] = []
  for (;;) {
    const first = all.length
    const { data } = await send(() =>
      client
        .from(EDITS)
        .select(EDIT_COLUMNS)
        .eq('work_date', day)
        .order('chart', ASC)
        .order('field', ASC)
        .range(first, first + PAGE_ROWS - 1),
    )
    if (!Array.isArray(data)) throw failed()
    all.push(...data)
    if (all.length > SHARE_CELLS_MAX) throw failed()
    if (data.length < PAGE_ROWS) return all
  }
}

async function readFixedRow(client: Client, day: string): Promise<unknown> {
  const { data } = await send(() => client.from(FIXED).select(FIXED_COLUMNS).eq('work_date', day).maybeSingle<ReadRow>())
  return data
}

/** 고정값 줄 → { late, fixed }. late가 참/거짓이 아니거나 fixed가 객체가 아니면 null. 종류 모양이 아니거나 차트번호가 1~20자가 아닌 항목만 뺀다 */
function toFixedDay(row: unknown): SunapFixedDay | null {
  if (!isRecord(row)) return null
  const { late, fixed } = row
  if (typeof late !== 'boolean' || !isRecord(fixed)) return null
  const kept = Object.entries(fixed).flatMap(([chart, kind]) => (isShareChart(chart) && isFixedKind(kind) ? [[chart, kind] as const] : []))
  return { late, fixed: Object.fromEntries(kept) }
}

/**
 * 그날 서버 값(AC-1103.1): sunap_edits·sunap_fixed를 그날로 읽는다. 모양이 틀린 칸 줄은 빼고, 같은 (차트, 칸)이 또 오면 앞 것만 둔다
 * (쪽 사이에 줄이 더해져 밀린 경우 — Worker가 겹친 칸을 거절하지 않게). savedAt = 남긴 칸 줄 updated_at 중 가장 늦은 때(ISO, 없으면 null)
 */
export async function listSunapShare(client: Client, ymd: string): Promise<SunapShareRead> {
  const day = requireDay(ymd)
  const [rows, fixedRow] = await Promise.all([readEditRows(client, day), readFixedRow(client, day)])
  const cells: SunapShareCell[] = []
  const kept: unknown[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const cell = pickCell(row)
    if (cell === null || seen.has(cellKey(cell))) continue
    seen.add(cellKey(cell))
    cells.push(cell)
    kept.push(row)
  }
  return { cells, fixed: toFixedDay(fixedRow), savedAt: latestOf(kept) }
}

// ── 쓰기 ────────────────────────────────────────────────────

/**
 * 고친 칸 보내기(AC-1103.2): 줄마다 { work_date, chart, field, value } 넷만 upsert(onConflict hospital_id,work_date,chart,field)하고
 * 돌아온 updated_at 중 가장 늦은 때를 savedAt(ISO)으로 준다. 빈 목록이면 보내지 않고 savedAt null.
 * 개인정보 모양 비고는 value null로 바꿔 보내고 그 수가 blocked다. 칸 하나라도 틀리거나 같은 칸이 두 번이거나 3,000칸을 넘으면 보내지 않고 failed
 */
export async function saveSunapCells(
  client: Client,
  ymd: string,
  cells: readonly SunapShareCell[],
): Promise<{ savedAt: string | null; blocked: number }> {
  const day = requireDay(ymd)
  if (!Array.isArray(cells) || cells.length > SHARE_CELLS_MAX) throw failed()
  const rows: { work_date: string; chart: string; field: SunapEditField; value: SunapShareValue }[] = []
  const seen = new Set<string>()
  let blocked = 0
  for (const source of cells) {
    const cell = pickCell(source)
    if (cell === null || seen.has(cellKey(cell))) throw failed()
    seen.add(cellKey(cell))
    const sent = shareValue(cell.field, cell.value)
    if (sent.held) blocked++
    rows.push({ work_date: day, chart: cell.chart, field: cell.field, value: sent.value })
  }
  if (rows.length === 0) return { savedAt: null, blocked: 0 }
  const { data } = await send(() => client.from(EDITS).upsert(rows, { onConflict: EDIT_CONFLICT }).select('updated_at'))
  if (!Array.isArray(data)) throw failed()
  return { savedAt: latestOf(data), blocked }
}

/**
 * 마감 고정값 보내기(AC-1103.3): { work_date, late, fixed } 셋만 upsert(onConflict hospital_id,work_date).
 * late가 참/거짓이 아니거나 fixed가 객체가 아니거나, 항목이 종류 모양(isFixedKind)이 아니거나 차트번호가 1~20자가 아니면 보내지 않고 failed
 */
export async function saveSunapFixed(client: Client, ymd: string, fixedDay: SunapFixedDay): Promise<void> {
  const day = requireDay(ymd)
  const source: unknown = fixedDay
  if (!isRecord(source)) throw failed()
  const { late, fixed } = source
  if (typeof late !== 'boolean' || !isRecord(fixed)) throw failed()
  const entries = Object.entries(fixed)
  if (!entries.every(([chart, kind]) => isShareChart(chart) && isFixedKind(kind))) throw failed()
  const row = { work_date: day, late, fixed: Object.fromEntries(entries) }
  await send(() => client.from(FIXED).upsert(row, { onConflict: FIXED_CONFLICT }))
}
