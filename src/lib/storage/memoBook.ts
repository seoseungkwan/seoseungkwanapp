import type { SupabaseClient } from '@supabase/supabase-js'
import { compareYmd, isYmd } from '@/lib/analytics/dates'
import { jsonbBytes } from '@/lib/payload/jsonbText'
import { personalHit } from '@/lib/precheck/memo/learn'
import { MEMO_BOOK_CODE } from '@/lib/precheck/memoBook'
import type { ErrorCode } from '@/types/errors'
import { MEMO_BOOK_LIMITS, type MemoBook, type MemoBookCode, type MemoBookGroup, type MemoBookMemo } from '@/types/memoBook'

// 그 의원 지난 메모 올리기 · 읽기(specs/memo-book design.md 3절, REQ-10502 · AC-10504.6). 브라우저 → Supabase claim_memo_books(병원마다 한 줄).
// 서버로 가는 값은 checkMemoBook을 지난 장(같은 글 2명 이상 · 처방 코드 · 이름 · 수 · 기간 네 날짜)과 그 장의 진료 수 · 기간뿐이다.
// hospital_id · updated_at은 DB가 정해 보내지 않는다. 권한은 RLS가 막는다(supabase/memoBook.rls.test.ts가 증명).
// 실패는 MemoBookError(E-MEMO-BOOK-FAILED) 하나로 던지고 원래 오류 글은 옮기지 않는다. 올리기 실패는 부르는 쪽이 삼킨다(다음 불러오기에 다시)

const FAILED: ErrorCode = 'E-MEMO-BOOK-FAILED'

export class MemoBookError extends Error {
  readonly code = FAILED
  constructor() {
    super(FAILED)
    this.name = 'MemoBookError'
  }
}

const TABLE = 'claim_memo_books'
/** 서버 장이 더 크면 이만큼 지나기 전에는 덮지 않는다(30일) */
const KEEP_MS = 30 * 86_400_000

type Row = Record<string, unknown>

const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 정해 둔 열쇠만 있고 빠진 열쇠도 없는 객체. 아니면 null */
function exact(value: unknown, keys: readonly string[]): Row | null {
  if (!isRecord(value)) return null
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key)) ? value : null
}

/** min~200000 정수 */
const isCount = (value: unknown, min = 0): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= MEMO_BOOK_LIMITS.count
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)

/** 목록의 모든 칸이 검사를 지나면 새 목록, 하나라도 틀리면 null */
function every<T>(items: readonly unknown[], check: (item: unknown) => T | null): T[] | null {
  const out: T[] = []
  for (const item of items) {
    const checked = check(item)
    if (checked === null) return null
    out.push(checked)
  }
  return out
}

/** 코드: 처방 코드 모양(Worker와 같은 상수) · 이름 0~40자 */
function codeOf(value: unknown): MemoBookCode | null {
  const row = exact(value, ['c', 'n'])
  if (row === null) return null
  const { c, n } = row
  if (typeof c !== 'string' || !MEMO_BOOK_CODE.test(c) || typeof n !== 'string' || n.length > MEMO_BOOK_LIMITS.name) return null
  return { c, n }
}

/** 보이는 글: 1~500자 · 전화 · 주민번호 · 메일 모양 없음 · 환자 2명 이상 */
function memoOf(value: unknown): MemoBookMemo | null {
  const row = exact(value, ['t', 'v', 'p'])
  if (row === null) return null
  const { t, v, p } = row
  if (typeof t !== 'string' || t.length < 1 || t.length > MEMO_BOOK_LIMITS.text || personalHit(t, [])) return null
  if (!isCount(v) || !isCount(p, 2)) return null
  return { t, v, p }
}

/** 묶음: 코드 6개 · 글 30개까지, 환자 1명 이상 */
function groupOf(value: unknown): MemoBookGroup | null {
  const row = exact(value, ['codes', 'v', 'p', 'memos', 'once', 'extra'])
  if (row === null) return null
  const { codes, v, p, memos, once, extra } = row
  if (!Array.isArray(codes) || codes.length > MEMO_BOOK_LIMITS.codes || !Array.isArray(memos) || memos.length > MEMO_BOOK_LIMITS.memosPerGroup) return null
  if (!isCount(v) || !isCount(p, 1) || !isCount(extra)) return null
  const one = exact(once, ['k', 'v'])
  if (one === null) return null
  const { k, v: onceVisits } = one
  if (!isCount(k) || !isCount(onceVisits)) return null
  const checkedCodes = every(codes, codeOf)
  const checkedMemos = every(memos, memoOf)
  if (checkedCodes === null || checkedMemos === null) return null
  return { codes: checkedCodes, v, p, memos: checkedMemos, once: { k, v: onceVisits }, extra }
}

const BOOK_KEYS = ['v', 'from', 'to', 'focusFrom', 'focusTo', 'memoVisits', 'groups', 'extraGroups'] as const

/**
 * 지난 메모 한 장 모양 검사(AC-10502.2): 정해 둔 열쇠만 · 판 1 · 실제 날짜 넷(from ≤ to · focusFrom ≤ focusTo) · 수 0~200000 정수 ·
 * 한도(묶음 120 · 묶음마다 글 30 · 모든 글 1,500 · 코드 6) · jsonb 글 바이트 1,000,000 이하. 지나면 같은 모양의 새 객체, 아니면 null
 */
export function checkMemoBook(value: unknown): MemoBook | null {
  const row = exact(value, BOOK_KEYS)
  if (row === null) return null
  const { v, from, to, focusFrom, focusTo, memoVisits, groups, extraGroups } = row
  if (v !== 1 || !isDay(from) || !isDay(to) || !isDay(focusFrom) || !isDay(focusTo)) return null
  if (compareYmd(from, to) > 0 || compareYmd(focusFrom, focusTo) > 0) return null
  if (!isCount(memoVisits) || !isCount(extraGroups)) return null
  if (!Array.isArray(groups) || groups.length > MEMO_BOOK_LIMITS.groups) return null
  const checked = every(groups, groupOf)
  if (checked === null || checked.reduce((sum, group) => sum + group.memos.length, 0) > MEMO_BOOK_LIMITS.memos) return null
  const book: MemoBook = { v: 1, from, to, focusFrom, focusTo, memoVisits, groups: checked, extraGroups }
  // 표 check octet_length(book::text) <= 1000000과 같은 셈(jsonb 글자, 빈칸 있음)
  return jsonbBytes(book) <= MEMO_BOOK_LIMITS.bytes ? book : null
}

// DB 부름 하나: 약속이 거절되거나(네트워크) 오류로 답하면 MemoBookError. 원래 오류는 버린다
async function run<T>(call: () => PromiseLike<{ data: T | null; error: unknown }>): Promise<T | null> {
  let reply: { data: T | null; error: unknown }
  try {
    reply = await call()
  } catch {
    throw new MemoBookError()
  }
  if (reply.error) throw new MemoBookError()
  return reply.data
}

/** 서버 장이 이기는가: memo_visits가 새 장보다 크고 30일 안에 올라옴 */
function serverWins(row: unknown, memoVisits: number): boolean {
  if (!isRecord(row)) return false
  const { memo_visits, updated_at } = row
  if (typeof memo_visits !== 'number' || memo_visits <= memoVisits || typeof updated_at !== 'string') return false
  const at = Date.parse(updated_at)
  return Number.isFinite(at) && Date.now() - at < KEEP_MS
}

/**
 * 지난 메모 한 장 올리기(AC-10502.2). 검사를 지난 장만, 서버 장이 더 크고 30일 안이면 쓰지 않는다(여러 번 불러온 장을 합치지 않는다 — 큰 장이 이긴다).
 * 몸통은 { book, memo_visits, period_from, period_to } 넷(hospital_id는 DB 기본값). 검사 · 읽기 · 쓰기 실패는 MemoBookError
 */
export async function saveMemoBook(sb: SupabaseClient, book: MemoBook): Promise<void> {
  const checked = checkMemoBook(book)
  if (checked === null) throw new MemoBookError()
  const stored = await run<unknown>(() => sb.from(TABLE).select('memo_visits, updated_at').maybeSingle())
  if (serverWins(stored, checked.memoVisits)) return
  await run(() =>
    sb
      .from(TABLE)
      .upsert({ book: checked, memo_visits: checked.memoVisits, period_from: checked.from, period_to: checked.to }, { onConflict: 'hospital_id' }),
  )
}

/** 내 병원(보는 중이면 보는 의원) 지난 메모 한 장과 올라온 때. 줄이 없거나 장 모양이 틀리면 null(AC-10504.6). 읽기 실패는 MemoBookError */
export async function readMemoBook(sb: SupabaseClient): Promise<{ book: MemoBook; updatedAt: string } | null> {
  const row = await run<unknown>(() => sb.from(TABLE).select('book, updated_at').maybeSingle())
  if (!isRecord(row) || typeof row.updated_at !== 'string') return null
  const book = checkMemoBook(row.book)
  return book === null ? null : { book, updatedAt: row.updated_at }
}
