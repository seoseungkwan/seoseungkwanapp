import { privacyProblem } from '@/lib/worklog/notes'
import {
  LEDGER_EDITED_FIELDS,
  SHARE_CHART_MAX,
  SHARE_FIELDS,
  type LedgerEditedField,
  type LedgerRow,
  type SunapEdit,
  type SunapEditField,
  type SunapFixedDay,
  type SunapLocalDay,
  type SunapShareCell,
  type SunapShareValue,
} from '@/types/sunap'

// 수납일지 함께 보기 규칙 [환자 자료 구역] (spec sunap-share REQ-1102, design.md 5절). 순수 함수만: 받은 값을 바꾸지 않고 새 값을 돌려준다.
// 바뀐 것이 없으면 받은 값을 그대로(같은 객체) 돌려준다 — Worker가 그것으로 PC 저장을 할지 정한다.
// 서버로 가는 칸은 차트번호·칸 이름·고친 값뿐이다(이름 없음). 서버 값이 '새것'인지 시각으로 견주지 않는다:
// 서버 줄은 서버에 닿은 차례대로 덮이고(나중 저장이 이김), 이 PC는 아직 안 보낸 칸(unsent)만 지킨다. 그래서 PC 시계가 틀려도 결과가 같다

/** 서버에서 읽은 그날: 고친 칸 줄(null = 지운 칸)·마감 시각(sunap_days, 마감 전이면 null)·고정값(sunap_fixed, 줄 없으면 null) */
export type ShareServer = { cells: readonly SunapShareCell[]; closedAt: string | null; fixed: SunapFixedDay | null }
/** 이 PC 장부의 비트 값(고친 칸 없는 값, Worker session.bit). 차트번호 열쇠 */
export type BitValues = ReadonlyMap<string, Pick<LedgerRow, LedgerEditedField>>

type Unsent = NonNullable<SunapLocalDay['unsent']>
// 칸 이름으로 값을 넣으려고 SunapEdit를 넓혀 본다(칸마다 값 모양은 Worker·저장 함수가 이미 봤다)
type LooseEdit = Partial<Record<SunapEditField, SunapShareValue>>

// DB 제약(chart !~ '[[:cntrl:]]')과 같다: 제어 문자가 든 차트번호 줄은 서버가 거부해 그날 보내기가 모두 막힌다
const CONTROL = /\p{Cc}/u
const LEDGER_FIELDS: ReadonlySet<SunapEditField> = new Set(LEDGER_EDITED_FIELDS)

// 차트번호 열쇠로 자기 칸만 찾는다(constructor·__proto__ 같은 열쇠에 속지 않게)
function own<T>(table: { [key: string]: T } | undefined, key: string): T | undefined {
  return table !== undefined && Object.hasOwn(table, key) ? table[key] : undefined
}

// 칸 이름 목록 → SHARE_FIELDS 차례, 겹침 없음
function inOrder(fields: Iterable<SunapEditField>): SunapEditField[] {
  const set = new Set(fields)
  return SHARE_FIELDS.filter((field) => set.has(field))
}

/** 서버에 둘 수 있는 차트번호: 1~20자, 제어 문자 없음 */
export function isShareChart(chart: string): boolean {
  return chart.length >= 1 && chart.length <= SHARE_CHART_MAX && !CONTROL.test(chart)
}

/** 서버로 보낼 값. 비고가 개인정보 모양(privacyProblem)이면 null·held(그 비고는 이 PC에만), 아니면 값 그대로(없으면 null = 지운 칸) */
export function shareValue(field: SunapEditField, value: SunapShareValue | undefined): { value: SunapShareValue; held: boolean } {
  if (field === 'note' && typeof value === 'string' && privacyProblem(value)) return { value: null, held: true }
  return { value: value ?? null, held: false }
}

/**
 * 고치기 전·뒤 그날 PC 값 → 뒤 값 + 그 차트에서 값이 바뀐 칸(새로 생김·바뀜·지워짐)을 unsent[chart]에 더한 값(AC-1102.1).
 * unsent[chart]는 칸 차례·겹침 없음이고 다른 차트의 unsent는 그대로다. 바뀐 칸이 없으면 after 그대로
 */
export function withUnsent(before: SunapLocalDay, after: SunapLocalDay, chart: string): SunapLocalDay {
  const was = own(before.edits, chart)
  const now = own(after.edits, chart)
  const changed = SHARE_FIELDS.filter((field) => was?.[field] !== now?.[field])
  if (changed.length === 0) return after
  const unsent = new Map(Object.entries(after.unsent ?? {}))
  unsent.set(chart, inOrder([...(unsent.get(chart) ?? []), ...changed]))
  return { ...after, unsent: Object.fromEntries(unsent) }
}

/**
 * 서버로 보낼 칸(AC-1102.2). all 거짓 = unsent의 칸마다 지금 값(없으면 null), all 참 = 값이 있는 모든 고친 칸 + unsent의 지운 칸.
 * 차례 = 차트 열쇠가 나온 차례(unsent 먼저, 그다음 edits) → 칸 차례(SHARE_FIELDS). 차트번호가 isShareChart가 아니면 싣지 않는다(그 칸은 그 PC에만).
 * 개인정보 모양 비고는 value null이고 그 수가 held다
 */
export function outboxCells(local: SunapLocalDay, all: boolean): { cells: SunapShareCell[]; held: number } {
  const unsent = local.unsent ?? {}
  const edits = local.edits ?? {}
  const charts = all ? new Set([...Object.keys(unsent), ...Object.keys(edits)]) : Object.keys(unsent)
  const cells: SunapShareCell[] = []
  let held = 0
  for (const chart of charts) {
    if (!isShareChart(chart)) continue
    const edit = own(edits, chart)
    const waiting = new Set(own(unsent, chart) ?? [])
    for (const field of SHARE_FIELDS) {
      const now = edit?.[field]
      if (!waiting.has(field) && !(all && now !== undefined)) continue
      const sent = shareValue(field, now)
      if (sent.held) held++
      cells.push({ chart, field, value: sent.value })
    }
  }
  return { cells, held }
}

// 두 고정값 표가 같은지(열쇠·값)
function sameFixed(a: SunapFixedDay['fixed'] | undefined, b: SunapFixedDay['fixed']): boolean {
  if (a === undefined) return false
  const keys = Object.keys(b)
  return Object.keys(a).length === keys.length && keys.every((chart) => own(a, chart) === b[chart])
}

/**
 * 서버의 그날 → 이 PC 값에 합친다(AC-1102.3·AC-1102.4). 차례:
 * ① 서버 칸마다 (가) unsent에 있는 칸은 그대로(서버 값이 보낼 값 shareValue와 같으면 이미 닿은 칸이라 unsent에서만 뺀다) (나) 비고 칸이 서버 null이고 이 PC 비고가 개인정보 모양이면 그대로
 *    (다) 서버 null이면 이 PC 칸을 지움 (라) 값이면 이 PC 칸을 그 값으로. 장부 차트의 금액·Block·물리치료가 비트 값과 같아지면 지운다(applyEdit와 같은 규칙).
 *    빈 차트 열쇠·빈 edits는 뺀다. 장부에 없는 차트의 칸도 둔다(다시 불러오면 보인다)
 * ② 이 PC 값 칸 중 서버에 같은 (차트, 칸) 줄이 아예 없는 칸 → unsent(이 기능 전에 고친 칸·끊긴 동안 고친 칸을 올린다)
 * ③ closedAt = 서버 마감 시각(null이면 지움) ④ 서버 고정값이 있으면 fixed·late를 그 값으로, 없고 이 PC에 fixed가 있으면 needFixed
 * taken = 장부(bit)에 있는 차트에서 값이 새로 생기거나 바뀐 칸 수(지운 칸은 세지 않음). 하나도 안 바뀌면 받은 local 그대로·changed 거짓
 */
export function mergeShared(
  local: SunapLocalDay,
  server: ShareServer,
  bit: BitValues,
): { local: SunapLocalDay; changed: boolean; taken: number; needFixed: boolean } {
  const waiting = local.unsent ?? {}
  // 바꿀 차트만 새 객체로 바꿔 넣는다(받은 edits는 그대로)
  const edits = new Map<string, SunapEdit>(Object.entries(local.edits ?? {}))
  const rows = new Map<string, Set<SunapEditField>>()
  // unsent에 있지만 서버가 이미 이 PC가 보낼 값을 가진 칸(받음 답을 잃었을 때): 받은 칸으로 치고 unsent에서 뺀다
  const delivered = new Map<string, Set<SunapEditField>>()
  let editsChanged = false
  let taken = 0

  // ① 서버 칸
  for (const { chart, field, value } of server.cells) {
    rows.set(chart, (rows.get(chart) ?? new Set()).add(field))
    if (own(waiting, chart)?.includes(field)) {
      // (가) 아직 안 보낸 칸은 지킨다. 다만 서버 값이 보낼 값과 같으면 이미 닿은 것이다 — unsent에 남기면 그 뒤 다른 PC의 나중 값을 막고,
      // 다시 열 때 옛 값을 또 보내 그 값을 덮는다
      if (shareValue(field, edits.get(chart)?.[field]).value === value) delivered.set(chart, (delivered.get(chart) ?? new Set()).add(field))
      continue
    }
    const edit = edits.get(chart) ?? {}
    const was = edit[field]
    if (value === null && field === 'note' && typeof was === 'string' && privacyProblem(was)) continue
    const base = bit.get(chart)
    const same = base !== undefined && LEDGER_FIELDS.has(field) && base[field as LedgerEditedField] === value
    const next = value === null || same ? undefined : value
    if (next === was) continue
    const copy: LooseEdit = { ...edit }
    if (next === undefined) delete copy[field]
    else copy[field] = next
    if (Object.keys(copy).length > 0) edits.set(chart, copy as SunapEdit)
    else edits.delete(chart)
    editsChanged = true
    if (next !== undefined && base !== undefined) taken++
  }

  // ② 이미 닿은 칸을 빼고(다 빠진 차트 열쇠·빈 unsent는 뺌), 서버에 줄이 없는 이 PC 값 칸을 더한다
  const unsent = new Map<string, Unsent[string]>()
  let unsentChanged = false
  for (const [chart, fields] of Object.entries(waiting)) {
    const done = delivered.get(chart)
    const left = done === undefined ? fields : fields.filter((field) => !done.has(field))
    if (left !== fields) unsentChanged = true
    if (left === fields || left.length > 0) unsent.set(chart, left)
  }
  for (const [chart, edit] of edits) {
    const seen = rows.get(chart)
    const missing = SHARE_FIELDS.filter((field) => edit[field] !== undefined && !seen?.has(field))
    if (missing.length === 0) continue
    const had = unsent.get(chart) ?? []
    const merged = inOrder([...had, ...missing])
    if (merged.length === had.length) continue
    unsent.set(chart, merged)
    unsentChanged = true
  }

  // ③ 마감 ④ 고정값
  const closedChanged = (local.closedAt ?? null) !== server.closedAt
  const fixedChanged = server.fixed !== null && (!sameFixed(local.fixed, server.fixed.fixed) || local.late !== server.fixed.late)
  const needFixed = server.fixed === null && local.fixed !== undefined

  if (!editsChanged && !unsentChanged && !closedChanged && !fixedChanged) return { local, changed: false, taken: 0, needFixed }
  const next: SunapLocalDay = { ...local }
  if (editsChanged) {
    if (edits.size > 0) next.edits = Object.fromEntries(edits)
    else delete next.edits
  }
  if (unsentChanged) {
    if (unsent.size > 0) next.unsent = Object.fromEntries(unsent)
    else delete next.unsent
  }
  if (server.closedAt === null) delete next.closedAt
  else next.closedAt = server.closedAt
  if (server.fixed !== null && fixedChanged) {
    next.fixed = Object.fromEntries(Object.entries(server.fixed.fixed))
    next.late = server.fixed.late
  }
  return { local: next, changed: true, taken, needFixed }
}

/**
 * 서버가 받은 칸 → unsent에서 뺀다(AC-1102.5). unsent에 있고 지금 보낼 값(shareValue — 개인정보 모양 비고는 null)이 보낸 값과 같은 칸만 뺀다:
 * 보내는 사이 다시 고친 칸은 남아 다음에 보낸다. 빈 차트 열쇠·빈 unsent는 뺀다. 바뀐 것이 없으면 받은 local 그대로
 */
export function ackShared(local: SunapLocalDay, cells: readonly SunapShareCell[]): SunapLocalDay {
  const waiting = local.unsent
  if (waiting === undefined) return local
  const acked = new Map<string, Set<SunapEditField>>()
  for (const { chart, field, value } of cells) {
    if (!own(waiting, chart)?.includes(field)) continue
    if (shareValue(field, own(local.edits, chart)?.[field]).value !== value) continue
    acked.set(chart, (acked.get(chart) ?? new Set()).add(field))
  }
  const kept: [string, SunapEditField[]][] = []
  let changed = false
  for (const [chart, fields] of Object.entries(waiting)) {
    const done = acked.get(chart)
    const left = done === undefined ? fields : fields.filter((field) => !done.has(field))
    if (left.length !== fields.length || left.length === 0) changed = true
    if (left.length > 0) kept.push([chart, left])
  }
  if (kept.length === 0) changed = true
  if (!changed) return local
  const next: SunapLocalDay = { ...local }
  if (kept.length > 0) next.unsent = Object.fromEntries(kept)
  else delete next.unsent
  return next
}
