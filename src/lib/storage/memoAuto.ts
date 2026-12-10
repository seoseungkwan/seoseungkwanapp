import type { SupabaseClient } from '@supabase/supabase-js'
import { isYmd, todayInKorea } from '@/lib/analytics/dates'
import { neutralPhrases, validatePhrases } from '@/lib/precheck/memo'
import { blockKey, canon, sameValue, utf8Bytes, valueHash } from '@/lib/precheck/memo/autoFields'
import { answerAsk, applyPending, emptyState, noteHand, revertChange, stateBytes, tidyState } from '@/lib/precheck/memo/autoState'
import { overLearnLimit, personalHit } from '@/lib/precheck/memo/learn'
import type { Phrases } from '@/lib/precheck/memo/types'
import { readViewKey } from '@/lib/supabase/viewKey'
import type { ErrorCode } from '@/types/errors'
import {
  AUTO_LIMITS,
  type Ask,
  type BuildResult,
  type Change,
  type FieldEdit,
  type FirstEval,
  type HandVia,
  type LastEval,
  type MemoAutoState,
  type MemoWarn,
  type MonthStat,
  type OriginMark,
  type TuneResult,
} from '@/types/memoAuto'

// 메모 설정 저절로 맞추기 기록 읽기 · 쓰기(specs/memo-auto design.md 8절, REQ-10708, ADR-071). 브라우저 → Supabase claim_memo_auto(병원마다 한 줄).
// 여기 오는 것은 Worker가 만든 틀 글 · 숫자 · 칸 고침뿐이다(차트 원문 · 환자 이름 · 차트번호 · 진료 날짜 없음). DB 칸 이름(auto_on · last_eval, 스네이크)과
// 앱 모양(on · lastEval · updatedAt)의 바꾸기는 이 파일 한 곳이다. 읽기 검사(checkMemoAuto)와 쓰기 거르기(forWrite)는 같은 조각을 써 범위가 같다(AC-10708.8).
// 쓰기는 모두 updated_at CAS다(0줄 · 23505면 다시 읽어 한 번 더). 관리자가 보는 중이면 정의자 함수 admin_save_memo_auto 하나로만 쓴다(표 쓰기는 브라우저가 막는다).
// 실패는 MemoAutoError(E-MEMO-AUTO-FAILED) 하나로 던지거나 'failed'로 답하고 원래 오류 글은 옮기지 않는다

const FAILED: ErrorCode = 'E-MEMO-AUTO-FAILED'

export class MemoAutoError extends Error {
  readonly code = FAILED
  constructor() {
    super(FAILED)
    this.name = 'MemoAutoError'
  }
}

const TABLE = 'claim_memo_auto'
const HOSPITAL_TABLE = 'claim_hospital_settings'
const DAY_TABLE = 'claim_day_counts'
const ROW_KEYS = ['auto_on', 'origin', 'changes', 'blocked', 'pending', 'asks', 'last_eval', 'months', 'updated_at'] as const
const COLUMNS = `hospital_id, ${ROW_KEYS.join(', ')}`
const RETURNING = 'hospital_id, updated_at'
const DUPLICATE_ROW = '23505'

/** 화면 단추의 결과: 새 병원 문구 · 새 기록 */
export type MemoAutoResult = { phrases: Phrases; state: MemoAutoState }
/** 관리자 목록 한 병원(AC-10708.7). month = 이번 한국 달 숫자(없으면 null) */
export type MemoAutoListItem = { on: boolean; lastEval: LastEval | null; month: MonthStat | null; autoMonth: number; undoneMonth: number; asksOpen: number }

type Rec = Record<string, unknown>
const isRecord = (value: unknown): value is Rec => typeof value === 'object' && value !== null && !Array.isArray(value)

// ── 두 겹 검사 조각(읽기 · 쓰기가 함께 쓴다) ─────────────

const HEX8 = /^[0-9a-f]{8}$/
const BLOCK = /^(?:learn:|\/[\s\S]*#)[0-9a-f]{8}$/
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/
const HAND_VIA: ReadonlySet<string> = new Set<HandVia>(['learn', 'ask', 'settings', 'admin', 'style', 'drug', 'first-run', 'first-learn', 'revert-learn'])
const CHANGE_KINDS: ReadonlySet<string> = new Set(['shape', 'line', 'doctor', 'word', 'reset'])

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)
const isPath = (value: unknown): value is string => typeof value === 'string' && value.startsWith('/')
const isId = (value: unknown): value is string => typeof value === 'string' && value.length >= 1 && value.length <= 64
/** (나) 보이는 글: 0~300자 · 전화 · 주민번호 · 메일 모양 없음 */
const visibleOk = (text: unknown): text is string => typeof text === 'string' && text.length <= AUTO_LIMITS.text && !personalHit(text, [])
/** 칸 고침 값 하나(canon 글 UTF-8)가 4,000바이트를 넘는가 */
const valueTooBig = (value: unknown) => value !== undefined && utf8Bytes(canon(value)) > AUTO_LIMITS.valueBytes

/** 정해 둔 열쇠(required는 꼭)만 있는 객체. 아니면 null */
function shaped(value: unknown, required: readonly string[], optional: readonly string[] = []): Rec | null {
  if (!isRecord(value)) return null
  const keys = Object.keys(value)
  if (!required.every((key) => Object.hasOwn(value, key))) return null
  return keys.every((key) => required.includes(key) || optional.includes(key)) ? value : null
}

/** 목록의 모든 칸이 검사를 지나면 새 목록, 하나라도 틀리면 null */
function every<T>(items: unknown, limit: number, check: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(items) || items.length > limit) return null
  const out: T[] = []
  for (const item of items) {
    const checked = check(item)
    if (checked === null) return null
    out.push(checked)
  }
  return out
}

/** 칸 고침 하나: 경로 · (값이면) 전 · 뒤 4,000바이트까지, 또는 값 없는 { path, big: true }. 값은 자유 JSON이라 열쇠 · 글자 · 개인정보는 보지 않는다 */
function editOf(value: unknown): FieldEdit | null {
  const row = shaped(value, ['path'], ['before', 'after', 'big'])
  if (row === null || !isPath(row.path)) return null
  if (Object.hasOwn(row, 'big')) {
    if (row.big !== true || Object.hasOwn(row, 'before') || Object.hasOwn(row, 'after')) return null
    return { path: row.path, big: true }
  }
  if (valueTooBig(row.before) || valueTooBig(row.after)) return null
  return {
    path: row.path,
    ...(Object.hasOwn(row, 'before') ? { before: structuredClone(row.before) } : {}),
    ...(Object.hasOwn(row, 'after') ? { after: structuredClone(row.after) } : {}),
  }
}
const editsOf = (value: unknown) => every(value, Number.MAX_SAFE_INTEGER, editOf)

const CHANGE_REQUIRED = ['id', 'at', 'who', 'kind', 'label', 'what', 'before', 'after', 'edits']
const CHANGE_OPTIONAL = ['via', 'ex', 'n', 'of', 'p', 'k', 'group', 'seen', 'undone', 'fixed']
const changeTexts = (row: Rec) => [row.label, row.what, row.before, row.after, ...(Object.hasOwn(row, 'ex') ? [row.ex] : [])]

/** 바뀜 하나(바뀜 기록 · 다음에 넣을 것) */
function changeOf(value: unknown): Change | null {
  const row = shaped(value, CHANGE_REQUIRED, CHANGE_OPTIONAL)
  if (row === null) return null
  const { id, at, who, via, kind, label, what, before, after, ex, n, of, p, k, group, seen, undone, fixed } = row
  if (!isId(id) || !isDay(at) || (who !== 'auto' && who !== 'hand') || typeof kind !== 'string' || !CHANGE_KINDS.has(kind)) return null
  if (via !== undefined && (typeof via !== 'string' || !HAND_VIA.has(via))) return null
  if (!changeTexts(row).every(visibleOk)) return null
  if ([n, of, p, k].some((count) => count !== undefined && !isCount(count))) return null
  if ((group !== undefined && group !== 'first') || (seen !== undefined && seen !== true) || (fixed !== undefined && fixed !== true)) return null
  if (undone !== undefined && !isDay(undone)) return null
  const edits = editsOf(row.edits)
  if (edits === null) return null
  return {
    id,
    at,
    who,
    ...(via !== undefined ? { via: via as HandVia } : {}),
    kind: kind as Change['kind'],
    label: label as string,
    what: what as string,
    before: before as string,
    after: after as string,
    ...(ex !== undefined ? { ex: ex as string } : {}),
    ...(n !== undefined ? { n: n as number } : {}),
    ...(of !== undefined ? { of: of as number } : {}),
    ...(p !== undefined ? { p: p as number } : {}),
    ...(k !== undefined ? { k: k as number } : {}),
    edits,
    ...(group !== undefined ? { group: 'first' as const } : {}),
    ...(seen !== undefined ? { seen: true as const } : {}),
    ...(undone !== undefined ? { undone } : {}),
    ...(fixed !== undefined ? { fixed: true as const } : {}),
  }
}

/** 물음 한 쪽 { text, n, edits } */
function sideOf(value: unknown): Ask['a'] | null {
  const row = shaped(value, ['text', 'n', 'edits'])
  if (row === null || !visibleOk(row.text) || !isCount(row.n)) return null
  const edits = editsOf(row.edits)
  return edits === null ? null : { text: row.text, n: row.n, edits }
}

/** 물음 하나 */
function askOf(value: unknown): Ask | null {
  const row = shaped(value, ['id', 'at', 'kind', 'key', 'label', 'what', 'a', 'b', 'of'], ['answer', 'answered'])
  if (row === null) return null
  const { id, at, kind, key, label, what, of, answer, answered } = row
  if (!isId(id) || !isDay(at) || (kind !== 'split' && kind !== 'hand') || typeof key !== 'string' || !visibleOk(label) || !visibleOk(what) || !isCount(of)) return null
  if ((answer !== undefined && answer !== 'a' && answer !== 'b') || (answered !== undefined && !isDay(answered))) return null
  const a = sideOf(row.a)
  const b = sideOf(row.b)
  if (a === null || b === null) return null
  return { id, at, kind, key, label, what, a, b, of, ...(answer !== undefined ? { answer } : {}), ...(answered !== undefined ? { answered } : {}) }
}

/** 청구 기준 경고 하나 */
function warnOf(value: unknown): MemoWarn | null {
  const row = shaped(value, ['ruleId', 'title', 'target', 'need', 'code', 'n', 'k'])
  if (row === null) return null
  const { ruleId, title, target, need, code, n, k } = row
  if (!visibleOk(ruleId) || !visibleOk(title) || !visibleOk(target) || !visibleOk(need) || !visibleOk(code) || !isCount(n) || !isCount(k)) return null
  return { ruleId, title, target, need, code, n, k }
}

/** 처음 만든 기록 */
function firstOf(value: unknown): FirstEval | null {
  const row = shaped(value, ['at', 'memos', 'made', 'visits', 'before', 'after'])
  if (row === null) return null
  const { at, memos, made, visits, before, after } = row
  if (!isDay(at) || !isCount(memos) || !isCount(made) || !isCount(visits) || !isCount(before) || !isCount(after)) return null
  return { at, memos, made, visits, before, after }
}

/** 마지막으로 잰 것(줄 칸 last_eval). null은 따로 본다 */
function lastEvalOf(value: unknown): LastEval | null {
  const row = shaped(value, ['at', 'from', 'to', 'visits', 'same', 'first', 'warns'], ['few'])
  if (row === null) return null
  const { at, from, to, visits, same, few } = row
  if (!isDay(at) || !isDay(from) || !isDay(to) || !isCount(visits) || !isCount(same) || (few !== undefined && !isCount(few))) return null
  const first = row.first === null ? null : firstOf(row.first)
  if (row.first !== null && first === null) return null
  const warns = every(row.warns, Number.MAX_SAFE_INTEGER, warnOf)
  if (warns === null) return null
  return { at, from, to, visits, same, first, ...(few !== undefined ? { few } : {}), warns }
}

/** 달마다 숫자: 'YYYY-MM' 13달까지 · { v, e } */
function monthsOf(value: unknown): Record<string, MonthStat> | null {
  if (!isRecord(value)) return null
  const entries = Object.entries(value)
  if (entries.length > AUTO_LIMITS.months) return null
  const out: [string, MonthStat][] = []
  for (const [month, stat] of entries) {
    const row = shaped(stat, ['v', 'e'])
    if (!MONTH.test(month) || row === null || !isCount(row.v) || !isCount(row.e)) return null
    out.push([month, { v: row.v, e: row.e }])
  }
  return Object.fromEntries(out)
}

/** 칸 주인: 경로 → { who: 'hand' } | { who: 'auto', v: 16진 8자 }, 2,000칸까지 */
function originOf(value: unknown): Record<string, OriginMark> | null {
  if (!isRecord(value)) return null
  const entries = Object.entries(value)
  if (entries.length > AUTO_LIMITS.origin) return null
  const out: [string, OriginMark][] = []
  for (const [path, mark] of entries) {
    if (!isPath(path)) return null
    const hand = shaped(mark, ['who'])
    const auto = shaped(mark, ['who', 'v'])
    if (hand?.who === 'hand') out.push([path, { who: 'hand' }])
    else if (auto?.who === 'auto' && typeof auto.v === 'string' && HEX8.test(auto.v)) out.push([path, { who: 'auto', v: auto.v }])
    else return null
  }
  return Object.fromEntries(out)
}

const blockedOf = (value: unknown) => every(value, AUTO_LIMITS.blocked, (key) => (typeof key === 'string' && BLOCK.test(key) ? key : null))

/**
 * 줄 모양 검사(AC-10708.1): (가) 뼈대 — 정해 둔 열쇠 · 종류 · 수는 0 이상 정수 · 날짜 YYYY-MM-DD · 개수 한도 · 일곱 칸 바이트 합 900,000 · 막은 열쇠 모양,
 * (나) 보이는 글만 0~300자 · 개인정보 모양 없음. 칸 고침 값은 값 하나 4,000바이트만 본다. 지나면 앱 모양 새 객체, 아니면 null. hospital_id 칸은 보지 않는다
 */
export function checkMemoAuto(row: unknown): MemoAutoState | null {
  if (!isRecord(row)) return null
  const rest = Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'hospital_id'))
  const r = shaped(rest, ROW_KEYS)
  if (r === null || typeof r.auto_on !== 'boolean' || typeof r.updated_at !== 'string' || r.updated_at === '') return null
  const origin = originOf(r.origin)
  const changes = every(r.changes, AUTO_LIMITS.changes, changeOf)
  const blocked = blockedOf(r.blocked)
  const pending = every(r.pending, AUTO_LIMITS.pending, changeOf)
  const asks = every(r.asks, AUTO_LIMITS.asks, askOf)
  const lastEval = r.last_eval === null ? null : lastEvalOf(r.last_eval)
  const months = monthsOf(r.months)
  if (origin === null || changes === null || blocked === null || pending === null || asks === null || months === null) return null
  if (r.last_eval !== null && lastEval === null) return null
  const state: MemoAutoState = { on: r.auto_on, origin, changes, blocked, pending, asks, lastEval, months, updatedAt: r.updated_at }
  return stateBytes(state) <= AUTO_LIMITS.bytes ? state : null
}

// ── 쓰기 거르기(AC-10708.8) ─────────────

/** 큰 값은 { path, big: true } */
const shrinkEdit = (edit: FieldEdit): FieldEdit => (!edit.big && (valueTooBig(edit.before) || valueTooBig(edit.after)) ? { path: edit.path, big: true } : edit)

/** 보이는 글이 못 지나는 바뀜은 빼고, 큰 값은 big + fixed */
function cleanChange(change: Change): Change[] {
  if (!changeTexts(change as unknown as Rec).every(visibleOk)) return []
  const edits = change.edits.map(shrinkEdit)
  return [{ ...change, edits, ...(edits.some((edit) => edit.big) ? { fixed: true as const } : {}) }]
}

/** 보이는 글이 못 지나는 물음은 빼고, 큰 값은 big */
function cleanAsk(ask: Ask): Ask[] {
  if (![ask.label, ask.what, ask.a.text, ask.b.text].every(visibleOk)) return []
  return [{ ...ask, a: { ...ask.a, edits: ask.a.edits.map(shrinkEdit) }, b: { ...ask.b, edits: ask.b.edits.map(shrinkEdit) } }]
}

const warnTexts = (warn: MemoWarn) => [warn.ruleId, warn.title, warn.target, warn.need, warn.code]

/** 쓰기 전: 한도로 자르고(tidyState) 읽기 검사와 같은 범위로 거른다. 그래도 검사를 못 지나면 던진다(깨진 줄을 쓰지 않는다) */
function forWrite(state: MemoAutoState, today: string): MemoAutoState {
  const tidy = tidyState(state, today)
  const clean: MemoAutoState = {
    ...tidy,
    changes: tidy.changes.flatMap(cleanChange),
    pending: tidy.pending.flatMap(cleanChange),
    asks: tidy.asks.flatMap(cleanAsk),
    lastEval: tidy.lastEval && { ...tidy.lastEval, warns: tidy.lastEval.warns.filter((warn) => warnTexts(warn).every(visibleOk)) },
  }
  if (checkMemoAuto({ ...rowBody(clean), updated_at: 'x' }) === null) throw new MemoAutoError()
  return clean
}

/** 앱 모양 → DB 여덟 칸 */
function rowBody(state: MemoAutoState) {
  return {
    auto_on: state.on,
    origin: state.origin,
    changes: state.changes,
    blocked: state.blocked,
    pending: state.pending,
    asks: state.asks,
    last_eval: state.lastEval,
    months: state.months,
  }
}
type RowBody = ReturnType<typeof rowBody>

// ── DB 부름 ─────────────

type Reply = { data: unknown; error: unknown }

/** 부름 하나: 약속이 거절되면(네트워크) MemoAutoError. 오류 답은 부르는 쪽이 본다 */
async function call(make: () => PromiseLike<Reply>): Promise<Reply> {
  try {
    return await make()
  } catch {
    throw new MemoAutoError()
  }
}

/** 부름 하나: 오류로 답해도 MemoAutoError */
async function run(make: () => PromiseLike<Reply>): Promise<unknown> {
  const reply = await call(make)
  if (reply.error) throw new MemoAutoError()
  return reply.data
}

const errorCode = (error: unknown) => (isRecord(error) && typeof error.code === 'string' ? error.code : '')
const firstRow = (data: unknown): Rec | null => (Array.isArray(data) && isRecord(data[0]) ? data[0] : null)

/** 관리자가 이 브라우저에서 다른 의원을 보는 중인가(보기 열쇠 쿠키) */
function viewingNow(): boolean {
  return typeof document !== 'undefined' && readViewKey(document.cookie) !== null
}

// ── 줄 읽기 · 쓰기 ─────────────

type Held = { id: string; state: MemoAutoState }

/** 줄 하나: 없으면 null, 모양이 틀리면 'broken'. 읽기 실패는 MemoAutoError */
async function readRow(sb: SupabaseClient): Promise<Held | null | 'broken'> {
  const row = await run(() => sb.from(TABLE).select(COLUMNS).maybeSingle())
  if (row === null) return null
  if (!isRecord(row) || typeof row.hospital_id !== 'string' || row.hospital_id === '') return 'broken'
  const state = checkMemoAuto(row)
  return state === null ? 'broken' : { id: row.hospital_id, state }
}

/** 줄 하나(깨졌으면 MemoAutoError) */
async function readRowOk(sb: SupabaseClient): Promise<Held | null> {
  const held = await readRow(sb)
  if (held === 'broken') throw new MemoAutoError()
  return held
}

/**
 * 읽은 뒤 바뀐 줄 위에 같은 고침을 다시 얹는다: prev(읽었던 값) → next(쓰려던 값)의 다른 점만 cur(지금 줄)에 넣는다.
 * 그래서 그 사이 다른 PC가 더한 바뀜 · 물음 · 막은 열쇠는 남는다
 */
function rebase(prev: MemoAutoState, next: MemoAutoState, cur: MemoAutoState): MemoAutoState {
  const out = structuredClone(cur)
  if (next.on !== prev.on) out.on = next.on
  for (const path of new Set([...Object.keys(prev.origin), ...Object.keys(next.origin)])) {
    const was = Object.hasOwn(prev.origin, path) ? prev.origin[path] : undefined
    const now = Object.hasOwn(next.origin, path) ? next.origin[path] : undefined
    if (sameValue(was, now)) continue
    if (now === undefined) delete out.origin[path]
    else out.origin[path] = now
  }
  out.changes = upsertById(prev.changes, next.changes, out.changes)
  out.asks = upsertById(prev.asks, next.asks, out.asks)
  const had = new Set(prev.blocked)
  out.blocked = [...new Set([...next.blocked.filter((key) => !had.has(key)), ...out.blocked])]
  if (!sameValue(prev.pending, next.pending)) out.pending = structuredClone(next.pending)
  if (!sameValue(prev.lastEval, next.lastEval)) out.lastEval = structuredClone(next.lastEval)
  for (const month of new Set([...Object.keys(prev.months), ...Object.keys(next.months)])) {
    const now = Object.hasOwn(next.months, month) ? next.months[month] : undefined
    if (sameValue(Object.hasOwn(prev.months, month) ? prev.months[month] : undefined, now)) continue
    if (now === undefined) delete out.months[month]
    else out.months[month] = now
  }
  return out
}

/** 번호로 맞춘 목록 얹기: 바뀐 줄은 그 자리, 새 줄은 맨 앞 */
function upsertById<T extends { id: string }>(prev: readonly T[], next: readonly T[], cur: readonly T[]): T[] {
  const old = new Map(prev.map((row) => [row.id, row]))
  const out = [...cur]
  const fresh: T[] = []
  for (const row of next) {
    if (old.has(row.id) && sameValue(old.get(row.id), row)) continue
    const at = out.findIndex((item) => item.id === row.id)
    if (at >= 0) out[at] = structuredClone(row)
    else fresh.push(structuredClone(row))
  }
  return [...fresh, ...out]
}

/**
 * 줄 쓰기(CAS). held = 읽은 줄(없으면 null). 줄이 있으면 update … eq hospital_id · eq updated_at, 0줄이면 다시 읽어 같은 고침을 한 번 더,
 * 또 0줄이면 실패. 줄이 없으면 insert(23505면 다시 읽어 한 번 더). 같은 고침 = redo(지금 줄)이고, 주지 않으면 읽었던 값 → next의 다른 점만 얹는다(rebase —
 * 병원 문구를 이미 써서 순수 함수를 다시 돌릴 수 없을 때). 결과 = 쓴 값(새 updatedAt). 실패는 MemoAutoError
 */
async function writeMemo(sb: SupabaseClient, held: Held | null, next: MemoAutoState, today: string, redo?: (current: MemoAutoState) => MemoAutoState): Promise<MemoAutoState> {
  const prev = held?.state ?? emptyState()
  const again = redo ?? ((current: MemoAutoState) => rebase(prev, next, current))
  let base = held
  let want = next
  for (let attempt = 0; attempt < 2; attempt++) {
    const clean = forWrite(want, today)
    const body: RowBody = rowBody(clean)
    const target = base
    const reply = target
      ? await call(() => sb.from(TABLE).update(body).eq('hospital_id', target.id).eq('updated_at', target.state.updatedAt).select(RETURNING))
      : await call(() => sb.from(TABLE).insert(body).select(RETURNING))
    if (reply.error && (target || errorCode(reply.error) !== DUPLICATE_ROW)) throw new MemoAutoError()
    const written = reply.error ? null : firstRow(reply.data)
    if (written) return { ...clean, updatedAt: typeof written.updated_at === 'string' ? written.updated_at : null }
    base = await readRowOk(sb)
    want = again(base?.state ?? emptyState())
  }
  throw new MemoAutoError()
}

/** 보는 중 쓰기: 같은 거르기 뒤 rpc('admin_save_memo_auto', { p_phrases, p_auto }) 한 번. p_auto는 고친 칸만 */
async function adminWrite(sb: SupabaseClient, phrases: Phrases | null, state: MemoAutoState, keys: readonly (keyof RowBody)[], today: string): Promise<MemoAutoState> {
  if (phrases !== null) checkPhrases(phrases)
  const clean = forWrite(state, today)
  const body = rowBody(clean)
  const p_auto = Object.fromEntries(keys.map((key) => [key, body[key]]))
  await run(() => sb.rpc('admin_save_memo_auto', { p_phrases: phrases, p_auto }))
  return clean
}

// ── 병원 문구 읽기 · 쓰기(CAS) ─────────────

type HeldPhrases = { id: string | null; phrases: Phrases; updatedAt: string | null }

/** 병원 문구 줄(hospital_id, phrases, updated_at). 줄이 없으면 기본 문구 · id · 때 null. 읽기 실패 · 모양이 틀리면 MemoAutoError */
async function readPhrases(sb: SupabaseClient): Promise<HeldPhrases> {
  const row = await run(() => sb.from(HOSPITAL_TABLE).select('hospital_id, phrases, updated_at').maybeSingle())
  if (row === null) return { id: null, phrases: neutralPhrases(), updatedAt: null }
  if (!isRecord(row) || typeof row.hospital_id !== 'string' || row.hospital_id === '' || !isRecord(row.phrases) || typeof row.updated_at !== 'string') throw new MemoAutoError()
  return { id: row.hospital_id, phrases: structuredClone(row.phrases) as Phrases, updatedAt: row.updated_at }
}

/** 쓰기 전 병원 문구 검사(지금 validatePhrases · 학습 한도). 못 지나면 쓰지 않는다 */
function checkPhrases(phrases: Phrases): void {
  if (!isRecord(phrases) || overLearnLimit(phrases) || !validatePhrases(phrases).ok) throw new MemoAutoError()
}

/** 병원 문구 phrases 한 칸만 CAS로 쓴다: 'ok' | 'changed'(그 사이 다른 PC가 고침). 검사 못 지남 · 오류는 MemoAutoError */
async function writePhrases(sb: SupabaseClient, held: HeldPhrases, next: Phrases): Promise<'ok' | 'changed'> {
  checkPhrases(next)
  const { id, updatedAt } = held
  if (id !== null && updatedAt !== null) {
    const rows = await run(() => sb.from(HOSPITAL_TABLE).update({ phrases: next }).eq('hospital_id', id).eq('updated_at', updatedAt).select('hospital_id'))
    return Array.isArray(rows) && rows.length > 0 ? 'ok' : 'changed'
  }
  const reply = await call(() => sb.from(HOSPITAL_TABLE).insert({ phrases: next }))
  if (!reply.error) return 'ok'
  if (errorCode(reply.error) === DUPLICATE_ROW) return 'changed'
  throw new MemoAutoError()
}

// ── 읽기 ─────────────

/** 내 병원(보는 중이면 보는 의원) 기록 줄(AC-10708.1). 줄이 없으면 null, 모양이 틀리면 'broken'. 읽기 실패는 MemoAutoError */
export async function readMemoAuto(sb: SupabaseClient): Promise<MemoAutoState | null | 'broken'> {
  const held = await readRow(sb)
  return held === null || held === 'broken' ? held : held.state
}

/** 우리 프로그램이 메모를 넣기 시작한 날(AC-10708.1): claim_day_counts에서 entered > 0인 가장 이른 visit_date, 없으면 null. 실패는 MemoAutoError */
export async function readFirstEntered(sb: SupabaseClient): Promise<string | null> {
  const row = await run(() => sb.from(DAY_TABLE).select('visit_date').gt('entered', 0).order('visit_date', { ascending: true }).limit(1).maybeSingle())
  return isRecord(row) && isDay(row.visit_date) ? row.visit_date : null
}

/** 관리자 목록(AC-10708.7): rpc('admin_memo_auto_list') → 병원 id → 숫자. 모양이 틀린 줄은 버린다. 오류는 MemoAutoError */
export async function readMemoAutoList(sb: SupabaseClient): Promise<Map<string, MemoAutoListItem>> {
  const rows = await run(() => sb.rpc('admin_memo_auto_list'))
  if (!Array.isArray(rows)) throw new MemoAutoError()
  const month = todayInKorea().slice(0, 7)
  const out = new Map<string, MemoAutoListItem>()
  for (const item of rows) {
    const row = shaped(item, ['hospital_id', 'auto_on', 'last_eval', 'months', 'auto_month', 'undone_month', 'asks_open'])
    if (row === null || typeof row.hospital_id !== 'string' || row.hospital_id === '' || typeof row.auto_on !== 'boolean') continue
    const lastEval = row.last_eval === null ? null : lastEvalOf(row.last_eval)
    const months = monthsOf(row.months)
    if ((row.last_eval !== null && lastEval === null) || months === null) continue
    if (!isCount(row.auto_month) || !isCount(row.undone_month) || !isCount(row.asks_open)) continue
    out.set(row.hospital_id, {
      on: row.auto_on,
      lastEval,
      month: Object.hasOwn(months, month) ? months[month] : null,
      autoMonth: row.auto_month,
      undoneMonth: row.undone_month,
      asksOpen: row.asks_open,
    })
  }
  return out
}

// ── 깨진 줄 다시 쓰기(AC-10708.9) ─────────────

/** 기록 다시 시작 시스템 줄(저절로 바뀐 것으로 세지 않는다 — seen · reset) */
function resetChange(today: string): Change {
  return { id: `c${valueHash(`${today}|reset`)}`, at: today, who: 'auto', kind: 'reset', label: '기록', what: '기록을 새로 시작함', before: '', after: '', edits: [], fixed: true, seen: true }
}

/**
 * 깨진 줄을 빈 바른 모양으로 다시 쓴다: auto_on은 참거짓이면 그대로(아니면 켬), last_eval · months는 각자 검사를 지나면 그대로, 나머지는 비우고
 * reset 줄 하나. CAS로 쓴다(그 사이 다른 PC가 고쳤으면 그 줄). 관리자가 보는 중이면 쓰지 않고 MemoAutoError
 */
export async function resetMemoAuto(sb: SupabaseClient, today: string): Promise<MemoAutoState> {
  if (viewingNow()) throw new MemoAutoError()
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await run(() => sb.from(TABLE).select(COLUMNS).maybeSingle())
    if (raw === null) return emptyState()
    if (!isRecord(raw) || typeof raw.hospital_id !== 'string' || raw.hospital_id === '') throw new MemoAutoError()
    const fine = checkMemoAuto(raw)
    if (fine) return fine
    const next: MemoAutoState = {
      ...emptyState(),
      on: typeof raw.auto_on === 'boolean' ? raw.auto_on : true,
      lastEval: raw.last_eval === null ? null : lastEvalOf(raw.last_eval),
      months: monthsOf(raw.months) ?? {},
      changes: [resetChange(today)],
    }
    const clean = forWrite(next, today)
    const id = raw.hospital_id
    const rows = await run(() => sb.from(TABLE).update(rowBody(clean)).eq('hospital_id', id).eq('updated_at', raw.updated_at).select(RETURNING))
    const written = firstRow(rows)
    if (written) return { ...clean, updatedAt: typeof written.updated_at === 'string' ? written.updated_at : null }
  }
  throw new MemoAutoError()
}

// ── 처음 만든 것 · 넣기 · 다듬기 저장(AC-10708.2~.4) ─────────────

const freshEval = (today: string): LastEval => ({ at: today, from: today, to: today, visits: 0, same: 0, first: null, warns: [] })
const withoutFew = (value: LastEval): LastEval => {
  const copy = { ...value }
  delete copy.few
  return copy
}

/** 처음 만들기 결과를 기록에 얹는다: few는 few만, none · made는 first(+ few 지움), made는 바뀜 기록 · 칸 주인도 */
function withFirst(state: MemoAutoState, result: Exclude<BuildResult, { kind: 'stopped' }>, today: string): MemoAutoState {
  const base = state.lastEval ?? freshEval(today)
  if (result.kind === 'few') return { ...state, lastEval: { ...base, few: result.memos } }
  if (result.kind === 'none') {
    return { ...state, lastEval: { ...withoutFew(base), first: { at: today, memos: result.memos, made: 0, visits: result.visits, before: result.before, after: result.before } } }
  }
  return {
    ...state,
    changes: [...result.changes, ...state.changes],
    origin: { ...state.origin, ...result.origin },
    lastEval: { ...withoutFew(base), first: { at: today, memos: result.memos, made: result.changes.length, visits: result.visits, before: result.before, after: result.after } },
  }
}

/**
 * 처음 만든 것 저장(AC-10708.2): made면 병원 문구 updated_at이 readAt과 같을 때만 phrases를 쓰고(줄이 없으면 새 줄) 그다음 기록 줄을 쓴다.
 * few · none이면 병원 문구는 건드리지 않고 last_eval만. updated_at이 다르거나 CAS가 0줄이면 아무것도 더 쓰지 않고 'changed', 쓰기 실패는 'failed'
 */
export async function saveFirstBuild(
  sb: SupabaseClient,
  input: { readAt: string | null; result: BuildResult; state: MemoAutoState | null; today: string },
): Promise<{ phrases: Phrases | null; state: MemoAutoState } | 'changed' | 'failed'> {
  const { readAt, result, today } = input
  if (result.kind === 'stopped') return 'failed'
  try {
    let phrases: Phrases | null = null
    if (result.kind === 'made') {
      const held = await readPhrases(sb)
      if (held.updatedAt !== readAt) return 'changed'
      if ((await writePhrases(sb, held, result.phrases)) === 'changed') return 'changed'
      phrases = result.phrases
    }
    const row = await readRowOk(sb)
    const add = (current: MemoAutoState) => withFirst(current, result, today)
    const state = await writeMemo(sb, row, add(row?.state ?? input.state ?? emptyState()), today, add)
    return { phrases, state }
  } catch {
    return 'failed'
  }
}

/**
 * 다음에 넣을 것 넣기(AC-10708.3): 병원 문구와 줄을 다시 읽어 applyPending, 넣은 것이 있으면 updated_at이 같을 때만 phrases를 쓴 뒤 줄(바뀜 기록 ·
 * 칸 주인 · 빈 pending)을 쓴다. phrases CAS가 0줄이면 한 번만 다시 읽어 다시 한다. 실패는 'failed'(다음 불러오기에 다시)
 */
export async function applyPendingNow(sb: SupabaseClient, today: string): Promise<{ phrases: Phrases; applied: Change[] } | 'failed'> {
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const held = await readPhrases(sb)
      const row = await readRowOk(sb)
      if (row === null || !row.state.pending.length) return { phrases: held.phrases, applied: [] }
      const done = applyPending(held.phrases, row.state, today)
      if (done.applied.length && (await writePhrases(sb, held, done.phrases)) === 'changed') continue
      await writeMemo(sb, row, done.state, today)
      return { phrases: done.phrases, applied: done.applied }
    }
    return 'failed'
  } catch {
    return 'failed'
  }
}

/** 새 물음 합치기(AC-10705.5): 답 안 한 같은 열쇠는 수만 새로, 답한 같은 열쇠 · 막은 열쇠 고침은 다시 만들지 않는다 */
function mergeAsks(current: readonly Ask[], fresh: readonly Ask[], blocked: readonly string[]): Ask[] {
  const blockedSet = new Set(blocked)
  const out = current.map((ask) => structuredClone(ask))
  for (const ask of fresh) {
    const open = out.findIndex((item) => item.key === ask.key && !item.answer)
    if (open >= 0) {
      out[open] = { ...out[open], a: { ...out[open].a, n: ask.a.n }, b: { ...out[open].b, n: ask.b.n }, of: ask.of }
      continue
    }
    if (out.some((item) => item.key === ask.key)) continue
    if ([...ask.a.edits, ...ask.b.edits].some((edit) => !edit.big && blockedSet.has(blockKey(edit)))) continue
    out.push(structuredClone(ask))
  }
  return out
}

/**
 * 다듬기 저장(AC-10708.4): 줄을 다시 읽어 pending(새 결과로) · asks(합침) · last_eval(at · from · to · visits · same · warns만, first · few 그대로) ·
 * months(결과의 달만 덮음)를 쓴다. phrases는 쓰지 않는다. 실패는 'failed'
 */
export async function saveTune(sb: SupabaseClient, result: TuneResult): Promise<MemoAutoState | 'failed'> {
  const today = isDay(result.eval.at) ? result.eval.at : todayInKorea()
  try {
    const row = await readRowOk(sb)
    const { at, from, to, visits, same } = result.eval
    const merge = (state: MemoAutoState): MemoAutoState => ({
      ...state,
      pending: structuredClone(result.pending),
      asks: mergeAsks(state.asks, result.asks, state.blocked),
      lastEval: state.lastEval ? { ...state.lastEval, at, from, to, visits, same, warns: structuredClone(result.warns) } : { at, from, to, visits, same, first: null, warns: structuredClone(result.warns) },
      months: { ...state.months, ...structuredClone(result.months) },
    })
    return await writeMemo(sb, row, merge(row?.state ?? emptyState()), today, merge)
  } catch {
    return 'failed'
  }
}

// ── 화면 단추(AC-10708.5) ─────────────

/** 단추 하나: 다른 오류도 MemoAutoError 하나로 */
async function guard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new MemoAutoError()
  }
}

/**
 * 병원 문구와 줄을 함께 고치는 단추(되돌리기 · 물음 답): 다시 읽어 순수 함수로 고친 뒤, 자기 의원이면 phrases(CAS) → 줄(CAS),
 * 보는 중이면 rpc 한 번. phrases CAS가 0줄이면 한 번만 다시 읽어 다시 한다
 */
async function changeBoth<R extends string>(
  sb: SupabaseClient,
  work: (phrases: Phrases, state: MemoAutoState, today: string) => MemoAutoResult | R,
  keys: readonly (keyof RowBody)[],
): Promise<MemoAutoResult | R> {
  return guard(async () => {
    const today = todayInKorea()
    for (let attempt = 0; attempt < 2; attempt++) {
      const held = await readPhrases(sb)
      const row = await readRowOk(sb)
      const done = work(held.phrases, row?.state ?? emptyState(), today)
      if (typeof done === 'string') return done
      const moved = !sameValue(held.phrases, done.phrases)
      if (viewingNow()) return { phrases: done.phrases, state: await adminWrite(sb, moved ? done.phrases : null, done.state, keys, today) }
      if (moved && (await writePhrases(sb, held, done.phrases)) === 'changed') continue
      return { phrases: done.phrases, state: await writeMemo(sb, row, done.state, today) }
    }
    throw new MemoAutoError()
  })
}

/** 바뀜 되돌리기(AC-10703.2 · .7): { phrases, state } | 'changed' | 'done' | 'fixed'. 실패는 MemoAutoError */
export async function revertMemoAuto(sb: SupabaseClient, changeId: string): Promise<MemoAutoResult | 'changed' | 'done' | 'fixed'> {
  return changeBoth(sb, (phrases, state, today) => revertChange(phrases, state, changeId, today), ['origin', 'changes', 'blocked'])
}

/** 물음 답(AC-10703.5): { phrases, state } | 'done'. 실패는 MemoAutoError */
export async function answerMemoAsk(sb: SupabaseClient, askId: string, pick: 'a' | 'b'): Promise<MemoAutoResult | 'done'> {
  return changeBoth(sb, (phrases, state, today) => answerAsk(phrases, state, askId, pick, today), ['origin', 'changes', 'blocked', 'asks'])
}

/** 켜고 끄기: 끄면 pending을 비운다(줄이 없으면 새 줄). 보는 중이면 rpc { auto_on(, pending) }. 실패는 MemoAutoError */
export async function setMemoAutoOn(sb: SupabaseClient, on: boolean): Promise<MemoAutoResult> {
  return guard(async () => {
    const today = todayInKorea()
    const held = await readPhrases(sb)
    const row = await readRowOk(sb)
    const turn = (state: MemoAutoState): MemoAutoState => ({ ...state, on, pending: on ? state.pending : [] })
    const next = turn(row?.state ?? emptyState())
    if (viewingNow()) return { phrases: held.phrases, state: await adminWrite(sb, null, next, on ? ['auto_on'] : ['auto_on', 'pending'], today) }
    return { phrases: held.phrases, state: await writeMemo(sb, row, next, today, turn) }
  })
}

/** 본 것 적기: 그 번호 바뀜에 seen. 관리자가 보는 중이면 아무것도 하지 않고 'done'. 바뀔 것이 없으면 쓰지 않는다. 실패는 MemoAutoError */
export async function markMemoAutoSeen(sb: SupabaseClient, ids: readonly string[]): Promise<MemoAutoResult | 'done'> {
  if (viewingNow()) return 'done'
  return guard(async () => {
    const want = new Set(ids)
    const held = await readPhrases(sb)
    const row = await readRowOk(sb)
    const state = row?.state ?? emptyState()
    const mark = (current: MemoAutoState): MemoAutoState => ({ ...current, changes: current.changes.map((change) => (want.has(change.id) && !change.seen ? { ...change, seen: true as const } : change)) })
    if (!state.changes.some((change) => want.has(change.id) && !change.seen)) return { phrases: held.phrases, state }
    return { phrases: held.phrases, state: await writeMemo(sb, row, mark(state), todayInKorea(), mark) }
  })
}

// ── 사람이 정한 칸 적기(AC-10708.6) ─────────────

/**
 * 사람이 병원 문구를 저장한 뒤 그 칸을 '사람이 정함'으로 적는다(noteHand, design.md 8-3). before = 저장 전 설정(없으면 기본 문구와 견줌).
 * 보는 중이면 정의자 함수로(origin · changes만), 아니면 CAS로. 바뀐 칸이 없으면 쓰지 않는다. 실패는 삼킨다(원래 저장은 성공, 화면에 알리지 않음)
 */
export async function noteHandSave(sb: SupabaseClient, before: object | null, after: object, via: HandVia): Promise<void> {
  try {
    if (!isRecord(after) || (before !== null && !isRecord(before))) return
    const today = todayInKorea()
    const held = await readRow(sb)
    if (held === 'broken') return
    const state = held?.state ?? emptyState()
    const note = (current: MemoAutoState) => noteHand(before as Phrases | null, after as Phrases, current, via, today)
    const next = note(state)
    if (next === state) return
    if (viewingNow()) await adminWrite(sb, null, next, ['origin', 'changes'], today)
    else await writeMemo(sb, held, next, today, note)
  } catch {
    // 삼킨다(다음 저장 때 다시 적힌다. 칸 주인 셈은 기본값과 다른 칸을 'hand'로 본다)
  }
}
