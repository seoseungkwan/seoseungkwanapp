import { diffDays } from '@/lib/analytics/dates'
import { AUTO_LIMITS, type Change, type ChangeKind, type FieldEdit, type FieldPath, type HandVia, type MemoAutoState, type OriginMark } from '@/types/memoAuto'
import { blockKey, canon, fieldPath, isLearnPath, isSiteWordPath, ownerOf, parsePath, rowKey, sameValue, setAt, touchedCodes, utf8Bytes, valueAt, valueHash } from './autoFields'
import { allowedTokens, neutralPhrases } from './phrases'
import type { Phrases } from './types'
import { fieldPlace } from './why'

// state 고치기(specs/memo-auto design.md 2-2절, AC-10703). 순수 함수만 있다 [환자 자료 구역]
// 모두 받은 설정 · state를 고치지 않고 새것을 준다. 칸 값은 edits에만, 보이는 글(before · after)은 틀 글 · 학습 'from → to'만

type Rec = Record<string, unknown>
const plain = (value: unknown): value is Rec => !!value && typeof value === 'object' && !Array.isArray(value)

/** 빈 state(표 줄이 없을 때의 모양 — DB 기본값과 같다) */
export function emptyState(): MemoAutoState {
  return { on: true, origin: {}, changes: [], blocked: [], pending: [], asks: [], lastEval: null, months: {}, updatedAt: null }
}

const copyState = (state: MemoAutoState): MemoAutoState => structuredClone(state)

/** 바뀜 번호 = 'c' + valueHash(at + what + canon(edits) + 차례). 같은 번호가 있으면 다시 해시 */
function changeId(at: string, what: string, edits: readonly FieldEdit[], index: number, taken: Set<string>): string {
  let id = `c${valueHash(at + what + canon(edits) + index)}`
  while (taken.has(id)) id = `c${valueHash(`${id}+`)}`
  taken.add(id)
  return id
}

/** 고침 하나 쓰기. 값이 커서 값 없이 둔 고침(big)은 쓸 수 없다 → null */
const writeEdit = (phrases: Phrases, edit: FieldEdit, value: unknown): Phrases | null => (edit.big ? null : setAt(phrases, edit.path, value))

// ── 다음에 넣을 것 넣기 ─────────────

/**
 * pending을 차례대로 넣는다(AC-10703.1): 바뀜의 칸 고침마다 지금 값이 before와 같고 · 칸 주인이 'hand'가 아니고 · 막은 열쇠가 아니면 통째로 넣고,
 * 하나라도 아니면 거기서 멈춘다(뒤 바뀜은 재지 않은 조합 위에 얹히므로). pending은 넣었든 아니든 비운다
 */
export function applyPending(phrases: Phrases, state: MemoAutoState, today: string): { phrases: Phrases; state: MemoAutoState; applied: Change[]; skipped: number } {
  const next = copyState(state)
  const blocked = new Set(next.blocked)
  const taken = new Set(next.changes.map((change) => change.id))
  let current = phrases
  const applied: Change[] = []
  for (const change of state.pending) {
    const ok = change.edits.length > 0 && change.edits.every((edit) => !edit.big && sameValue(valueAt(current, edit.path), edit.before, edit.path) && ownerOf(current, next.origin, edit.path) !== 'hand' && !blocked.has(blockKey(edit)))
    if (!ok) break
    let written: Phrases | null = current
    for (const edit of change.edits) written = written && writeEdit(written, edit, edit.after)
    if (!written) break
    current = written
    for (const edit of change.edits) next.origin[edit.path] = { who: 'auto', v: valueHash(edit.after, edit.path) }
    let id = change.id
    if (taken.has(id)) id = changeId(today, change.what, change.edits, applied.length, taken)
    else taken.add(id)
    const row: Change = { ...structuredClone(change), id, at: today, who: 'auto' }
    applied.push(row)
    next.changes.unshift(row)
  }
  next.pending = []
  return { phrases: current, state: tidyState(next, today), applied, skipped: state.pending.length - applied.length }
}

// ── 되돌리기 ─────────────

/**
 * 바뀜 하나 되돌리기(AC-10703.2 · .7): 칸마다 지금 값이 after와 같을 때만 before로(없음이면 지움) 되돌리고, undone · 막은 열쇠를 적고 칸 주인을 지운다.
 * 칸 하나라도 다르면 'changed', 이미 되돌렸으면 'done', 값 없이 둔 고침이 있으면 'fixed'. 찾지 못한 바뀜(잘려 나감)은 'changed'다
 */
export function revertChange(phrases: Phrases, state: MemoAutoState, changeIdToUndo: string, today: string): { phrases: Phrases; state: MemoAutoState } | 'changed' | 'done' | 'fixed' {
  const index = state.changes.findIndex((change) => change.id === changeIdToUndo)
  if (index < 0) return 'changed'
  const change = state.changes[index]
  if (change.undone) return 'done'
  if (change.fixed || change.edits.some((edit) => edit.big)) return 'fixed'
  if (!change.edits.every((edit) => sameValue(valueAt(phrases, edit.path), edit.after, edit.path))) return 'changed'
  let current = phrases
  for (const edit of [...change.edits].reverse()) current = setAt(current, edit.path, edit.before)
  const next = copyState(state)
  next.changes[index] = { ...next.changes[index], undone: today }
  next.blocked = unique([...change.edits.map(blockKey), ...next.blocked])
  for (const edit of change.edits) delete next.origin[edit.path]
  return { phrases: current, state: tidyState(next, today) }
}

const unique = (list: readonly string[]) => [...new Set(list)]

// ── 사람이 정한 칸 적기 ─────────────

/** 견주지 않는 셈 칸(tickLearned · 처음 학습이 늘 바꾼다) */
const SKIP_TOP = new Set(['learnWait', 'learnKinds'])
/** 줄 단위로 견주는 목록 둘 */
const ROW_LISTS = [['learned'], ['TPL', 'siteWords']]
const isRowList = (segments: readonly string[]) => ROW_LISTS.some((list) => list.length === segments.length && list.every((part, i) => part === segments[i]))

/** 값이 달라진 칸 경로(객체는 끝 잎까지, 학습 · 차트 말은 줄마다) */
function diffPaths(a: unknown, b: unknown, segments: string[], out: FieldPath[]): void {
  if (segments.length === 1 && SKIP_TOP.has(segments[0])) return
  if (isRowList(segments)) {
    const rowsA = Array.isArray(a) ? a : []
    const rowsB = Array.isArray(b) ? b : []
    const keyed = (rows: unknown[]) => new Map(rows.flatMap((row) => (rowKey(row) === null ? [] : [[rowKey(row) as string, row] as const])))
    const mapA = keyed(rowsA)
    const mapB = keyed(rowsB)
    for (const key of unique([...mapA.keys(), ...mapB.keys()])) {
      const path = fieldPath(...segments, `@${key}`)
      if (!sameValue(mapA.get(key), mapB.get(key), path)) out.push(path)
    }
    return
  }
  const objectish = (value: unknown) => value === undefined || plain(value)
  if ((plain(a) || plain(b)) && objectish(a) && objectish(b)) {
    const recA = plain(a) ? a : {}
    const recB = plain(b) ? b : {}
    for (const key of unique([...Object.keys(recA), ...Object.keys(recB)])) diffPaths(recA[key], recB[key], [...segments, key], out)
    return
  }
  if (!sameValue(a, b)) out.push(fieldPath(...segments))
}

/** 처방 코드 이름 '{코드} {CODEMAP 이름}'(이름이 없으면 코드) */
function codeName(code: string, ...sources: Phrases[]): string {
  for (const phrases of sources) {
    const map = phrases.CODEMAP ?? {}
    const key = [code, code.toUpperCase(), code.toLowerCase()].find((name) => Object.hasOwn(map, name))
    const n = key === undefined ? '' : String(map[key]?.n ?? '').trim()
    if (n) return `${code} ${n}`
  }
  return code
}

/** 학습 줄의 보이는 글 'from → to' */
function learnText(row: unknown): string {
  if (!plain(row)) return ''
  const from = typeof row.from === 'string' && row.from ? row.from : '(없음)'
  const to = typeof row.to === 'string' && row.to ? row.to : '(없음)'
  return `${from} → ${to}`
}

/** 보이는 글: 틀 글 칸이면 그 글, 학습 줄이면 'from → to', 그 밖 값(코드 · 숫자 · 객체)은 빈 글. 300자까지 */
function visibleText(path: FieldPath, value: unknown, phrases: Phrases): string {
  if (isLearnPath(path)) return learnText(value).slice(0, AUTO_LIMITS.text)
  if (typeof value !== 'string') return ''
  return allowedTokens(parsePath(path).join('.'), phrases).length ? value.slice(0, AUTO_LIMITS.text) : ''
}

/** 칸 경로 → 바뀜 종류 · 작은 글 · 굵은 이름(design.md 2-2절) */
function describe(path: FieldPath, a: Phrases, b: Phrases): { kind: ChangeKind; label: string; what: string } {
  const segments = parsePath(path)
  const line = (what: string) => ({ kind: 'line' as const, label: '처방 문구', what: what.slice(0, 40) })
  if (isSiteWordPath(path)) {
    const row = valueAt(b, path) ?? valueAt(a, path)
    const word = plain(row) && typeof row.word === 'string' ? row.word : segments[2].slice(1).split('|').slice(1).join('|')
    return { kind: 'word', label: '차트 말', what: `차트에 ‘${word}’`.slice(0, 40) }
  }
  if (isLearnPath(path)) {
    const row = valueAt(b, path) ?? valueAt(a, path)
    const when = plain(row) && plain(row.when) ? row.when : {}
    const codes = Array.isArray(when.codes) ? when.codes.map(String) : []
    if (codes.length === 1) return line(codeName(codes[0], b, a))
    return line(plain(row) && typeof row.name === 'string' && row.name ? row.name : segments[1].slice(1))
  }
  if ((segments[0] === 'CODEMAP' || segments[0] === 'procedureDrugs') && segments.length >= 2) return line(codeName(segments[1], b, a))
  if (segments[0] === 'TPL' && segments[1] === 'byProc' && segments.length >= 3) {
    const codes = touchedCodes(path, b)
    const fallback = touchedCodes(path, a)
    const list = codes !== 'all' ? codes : fallback !== 'all' ? fallback : []
    return line(list.length ? codeName(list[0], b, a) : segments[2])
  }
  const key = segments[0] === 'TPL' ? segments.slice(1).join('.') : segments.join('.')
  return { kind: 'shape', label: '글 모양', what: (fieldPlace(key)?.label ?? segments[segments.length - 1] ?? '').slice(0, 40) }
}

/** 칸 값 하나가 너무 큰가(canon 글 UTF-8 바이트) */
const tooBig = (value: unknown) => value !== undefined && utf8Bytes(canon(value)) > AUTO_LIMITS.valueBytes

/** 칸 고침 하나(없는 쪽은 칸을 두지 않음) */
function editOf(path: FieldPath, before: unknown, after: unknown): FieldEdit {
  if (tooBig(before) || tooBig(after)) return { path, big: true }
  return { path, ...(before === undefined ? {} : { before: structuredClone(before) }), ...(after === undefined ? {} : { after: structuredClone(after) }) }
}

/** 사람 바뀜 한 줄 */
function handChange(path: FieldPath, a: Phrases, b: Phrases, via: HandVia, today: string, index: number, taken: Set<string>): Change {
  const before = valueAt(a, path)
  const after = valueAt(b, path)
  const edit = editOf(path, before, after)
  const shown = describe(path, a, b)
  return {
    id: changeId(today, shown.what, [edit], index, taken),
    at: today,
    who: 'hand',
    via,
    ...shown,
    before: visibleText(path, before, a),
    after: visibleText(path, after, b),
    edits: [edit],
    ...(edit.big ? { fixed: true as const } : {}),
  }
}

/**
 * 사람이 저장하기 전 · 뒤 설정으로 사람이 정한 칸 적기(AC-10703.4): 값이 달라진 칸마다 origin 'hand', 바뀜 기록 맨 앞에 칸마다 한 줄(한 번에 20줄까지, 넘친 칸은 origin만).
 * 고치기 전 설정이 없으면 기본 문구와 견준다. 셈 칸만 바뀐 것은 적지 않는다(바뀐 칸이 없으면 받은 state 그대로)
 */
export function noteHand(before: Phrases | null, after: Phrases, state: MemoAutoState, via: HandVia, today: string): MemoAutoState {
  const a = before ?? neutralPhrases()
  const paths: FieldPath[] = []
  diffPaths(a, after, [], paths)
  if (!paths.length) return state
  const next = copyState(state)
  const taken = new Set(next.changes.map((change) => change.id))
  const rows = paths.slice(0, AUTO_LIMITS.handPerSave).map((path, i) => handChange(path, a, after, via, today, i, taken))
  for (const path of paths) next.origin[path] = { who: 'hand' }
  next.changes = [...rows, ...next.changes]
  return tidyState(next, today)
}

// ── 물음 답 ─────────────

/**
 * 물음 답(AC-10703.5): 고른 쪽 칸 고침을 before 견주기 없이 넣고(이미 그 값이면 그대로) 그 칸을 'hand'로, 고르지 않은 쪽 고침은 막고,
 * 물음에 답을 적고, 값이 바뀐 칸이 있으면 사람(via 'ask') 바뀜을 더한다. 이미 답했거나 없는 물음은 'done'
 */
export function answerAsk(phrases: Phrases, state: MemoAutoState, askId: string, pick: 'a' | 'b', today: string): { phrases: Phrases; state: MemoAutoState } | 'done' {
  const index = state.asks.findIndex((ask) => ask.id === askId)
  if (index < 0) return 'done'
  const ask = state.asks[index]
  if (ask.answer) return 'done'
  const chosen = ask[pick]
  const other = ask[pick === 'a' ? 'b' : 'a']
  const next = copyState(state)
  let current = phrases
  const moved: FieldEdit[] = []
  for (const edit of chosen.edits) {
    if (edit.big) continue
    const now = valueAt(current, edit.path)
    if (!sameValue(now, edit.after, edit.path)) {
      current = setAt(current, edit.path, edit.after)
      moved.push(editOf(edit.path, now, edit.after))
    }
    next.origin[edit.path] = { who: 'hand' }
  }
  next.blocked = unique([...other.edits.filter((edit) => !edit.big).map(blockKey), ...next.blocked])
  next.asks[index] = { ...next.asks[index], answer: pick, answered: today }
  if (moved.length) {
    const taken = new Set(next.changes.map((change) => change.id))
    const first = moved[0].path
    const shown = describe(first, phrases, current)
    next.changes.unshift({
      id: changeId(today, ask.what, moved, 0, taken),
      at: today,
      who: 'hand',
      via: 'ask',
      kind: shown.kind,
      label: shown.label,
      what: ask.what.slice(0, 40),
      before: visibleText(first, valueAt(phrases, first), phrases),
      after: visibleText(first, valueAt(current, first), current),
      edits: moved,
      ...(moved.some((edit) => edit.big) ? { fixed: true as const } : {}),
    })
  }
  return { phrases: current, state: tidyState(next, today) }
}

// ── 한도로 자르기 ─────────────

const jsonBytes = (value: unknown) => utf8Bytes(JSON.stringify(value) ?? 'null')
/** 일곱 칸(origin · changes · blocked · pending · asks · lastEval · months) JSON 글의 UTF-8 바이트 합 */
export function stateBytes(state: MemoAutoState): number {
  return jsonBytes(state.origin) + jsonBytes(state.changes) + jsonBytes(state.blocked) + jsonBytes(state.pending) + jsonBytes(state.asks) + jsonBytes(state.lastEval) + jsonBytes(state.months)
}

/** 목록에서 한 줄을 빼면 줄어드는 바이트(줄 + 쉼표) */
const rowCut = (rowBytes: number, count: number) => rowBytes + (count > 1 ? 1 : 0)
/** origin 한 칸을 빼면 줄어드는 바이트("열쇠":값 + 쉼표) */
const markBytes = (key: string, mark: OriginMark) => jsonBytes(key) + 1 + jsonBytes(mark)

/**
 * 한도로 자르기(AC-10703.6): changes 새것부터 200 · blocked 500(앞이 새것) · pending 50 · asks 답 안 한 것 먼저 30(답한 것은 30일 지나면 버림) ·
 * origin 2,000(넘치면 'auto' 칸부터) · months 최근 13달. 그다음 바이트 합이 900,000을 넘으면 오래된 바뀜 → 'auto' 칸 주인 → 오래된 막은 열쇠 차례로 버린다
 */
export function tidyState(state: MemoAutoState, today: string): MemoAutoState {
  const next = copyState(state)
  next.changes = next.changes
    .map((change, i) => ({ change, i }))
    .sort((x, y) => (x.change.at === y.change.at ? x.i - y.i : x.change.at < y.change.at ? 1 : -1))
    .map((row) => row.change)
    .slice(0, AUTO_LIMITS.changes)
  next.blocked = unique(next.blocked).slice(0, AUTO_LIMITS.blocked)
  next.pending = next.pending.slice(0, AUTO_LIMITS.pending)
  const open = next.asks.filter((ask) => !ask.answer)
  const recent = next.asks.filter((ask) => ask.answer && ask.answered && diffDays(ask.answered, today) <= 30)
  next.asks = [...open, ...recent].slice(0, AUTO_LIMITS.asks)
  next.origin = trimOrigin(next.origin, AUTO_LIMITS.origin)
  next.months = Object.fromEntries(
    Object.keys(next.months)
      .sort()
      .reverse()
      .slice(0, AUTO_LIMITS.months)
      .sort()
      .map((month) => [month, next.months[month]]),
  )

  let bytes = stateBytes(next)
  if (bytes <= AUTO_LIMITS.bytes) return next
  while (bytes > AUTO_LIMITS.bytes && next.changes.length) {
    bytes -= rowCut(jsonBytes(next.changes[next.changes.length - 1]), next.changes.length)
    next.changes.pop()
  }
  if (bytes > AUTO_LIMITS.bytes) {
    const keys = Object.keys(next.origin)
    let count = keys.length
    for (const key of keys) {
      if (bytes <= AUTO_LIMITS.bytes) break
      const mark = next.origin[key]
      if (mark.who !== 'auto') continue
      bytes -= markBytes(key, mark) + (count > 1 ? 1 : 0)
      delete next.origin[key]
      count--
    }
  }
  while (bytes > AUTO_LIMITS.bytes && next.blocked.length) {
    bytes -= rowCut(jsonBytes(next.blocked[next.blocked.length - 1]), next.blocked.length)
    next.blocked.pop()
  }
  return next
}

/** origin을 한도까지: 'auto' 칸을 앞(오래 둔 것)부터 버리고, 그래도 넘치면 앞에서부터 버린다. 남은 칸 차례는 그대로 */
function trimOrigin(origin: Record<FieldPath, OriginMark>, limit: number): Record<FieldPath, OriginMark> {
  const keys = Object.keys(origin)
  if (keys.length <= limit) return origin
  let over = keys.length - limit
  const drop = new Set<string>()
  for (const key of keys) {
    if (!over) break
    if (origin[key].who === 'auto') {
      drop.add(key)
      over--
    }
  }
  for (const key of keys) {
    if (!over) break
    if (!drop.has(key)) {
      drop.add(key)
      over--
    }
  }
  return Object.fromEntries(keys.filter((key) => !drop.has(key)).map((key) => [key, origin[key]]))
}

/**
 * 처음 만들기를 마쳤나(AC-10718.5 · AC-10719.3): 처음 만든 기록이 있고 그때 잰 증거 진료가 있으며 같음(after)도 있다.
 * 같음이 0이면 다음 불러오기에 다시 만들되, 아무것도 못 만든(made 0) 오늘 기록이면 오늘은 다시 하지 않는다(하루 한 번)
 */
export function firstDone(state: Pick<MemoAutoState, 'lastEval'>, today: string): boolean {
  const first = state.lastEval?.first
  if (!first || first.visits <= 0) return false
  return first.after > 0 || (first.made === 0 && first.at === today)
}
