import type { Change, FieldEdit, FieldPath, OriginMark, Owner } from '@/types/memoAuto'
import { neutralPhrases } from './phrases'
import type { LearnRule, LearnWhen, Phrases } from './types'

// 칸 경로 · 칸 주인 · 견주기 · 해시 · 닿는 코드(specs/memo-auto design.md 2-1절, AC-10701.1 · .2 · .4 · AC-10703.3). 순수 함수만 있다 [환자 자료 구역]
// 칸 경로는 JSON Pointer(RFC 6901)다. 객체 칸은 끝 잎까지, 줄 단위로 쓰는 목록 둘(학습 learned · 차트 말 TPL.siteWords)은 `@열쇠`로 한 줄을 가리킨다.
// 그 밖 목록(CODEMAP_DEL 등)은 칸 통째가 한 경로다

type Rec = Record<string, unknown>
const plain = (value: unknown): value is Rec => !!value && typeof value === 'object' && !Array.isArray(value)
const own = (record: Rec, key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined)
const banned = new Set(['__proto__', 'constructor', 'prototype'])
const upper = (code: unknown) => String(code ?? '').trim().toUpperCase()

// ── 경로 ─────────────

const escapeSegment = (segment: string) => segment.replace(/~/g, '~0').replace(/\//g, '~1')
const unescapeSegment = (segment: string) => segment.replace(/~1/g, '/').replace(/~0/g, '~')

/** 칸 이름들 → 칸 경로(열쇠 안 ~는 ~0, /는 ~1) */
export function fieldPath(...segments: string[]): FieldPath {
  return segments.map((segment) => `/${escapeSegment(segment)}`).join('')
}

/** 칸 경로 → 칸 이름들. 빈 경로('')는 설정 통째다 */
export function parsePath(path: FieldPath): string[] {
  if (path === '') return []
  return path.split('/').slice(1).map(unescapeSegment)
}

/** 목록 줄의 열쇠: 학습 · 후보는 번호(id), 차트 말 줄은 '{대문자 코드를 차례대로 +로}|{낱말}'. 모르면 null */
export function rowKey(row: unknown): string | null {
  if (!plain(row)) return null
  const id = own(row, 'id')
  if (typeof id === 'string') return id
  const codes = own(row, 'codes')
  const word = own(row, 'word')
  if (Array.isArray(codes) && typeof word === 'string') return `${codes.map(upper).join('+')}|${word}`
  return null
}

/** 학습 한 줄의 경로 */
export const learnPath = (id: string): FieldPath => fieldPath('learned', `@${id}`)
/** 차트 말 한 줄의 경로 */
export const siteWordPath = (row: { codes: readonly string[]; word: string }): FieldPath => fieldPath('TPL', 'siteWords', `@${rowKey({ codes: [...row.codes], word: row.word })}`)

const isLearnRow = (segments: readonly string[]) => segments.length === 2 && segments[0] === 'learned' && segments[1].startsWith('@')
const isSiteWordRow = (segments: readonly string[]) => segments.length === 3 && segments[0] === 'TPL' && segments[1] === 'siteWords' && segments[2].startsWith('@')
/** 학습 한 줄 경로인가(`/learned/@번호`) */
export const isLearnPath = (path: FieldPath): boolean => isLearnRow(parsePath(path))
/** 차트 말 한 줄 경로인가(`/TPL/siteWords/@…`) */
export const isSiteWordPath = (path: FieldPath): boolean => isSiteWordRow(parsePath(path))

// ── 읽기 · 쓰기 ─────────────

function step(container: unknown, segment: string): unknown {
  if (Array.isArray(container)) {
    if (segment.startsWith('@')) return container.find((row) => rowKey(row) === segment.slice(1))
    return /^(0|[1-9]\d*)$/.test(segment) ? container[Number(segment)] : undefined
  }
  return plain(container) ? own(container, segment) : undefined
}

/** 칸 값. 없는 칸이면 undefined */
export function valueAt(phrases: Phrases, path: FieldPath): unknown {
  let current: unknown = phrases
  for (const segment of parsePath(path)) {
    current = step(current, segment)
    if (current === undefined) return undefined
  }
  return current
}

function put(container: unknown, segment: string, value: unknown): boolean {
  if (Array.isArray(container)) {
    if (segment.startsWith('@')) {
      const index = container.findIndex((row) => rowKey(row) === segment.slice(1))
      if (index >= 0) container[index] = value
      else container.push(value)
      return true
    }
    if (!/^(0|[1-9]\d*)$/.test(segment) || Number(segment) > container.length) return false
    container[Number(segment)] = value
    return true
  }
  if (!plain(container) || banned.has(segment)) return false
  container[segment] = value
  return true
}

function remove(container: unknown, segment: string): void {
  if (Array.isArray(container)) {
    const index = segment.startsWith('@') ? container.findIndex((row) => rowKey(row) === segment.slice(1)) : /^(0|[1-9]\d*)$/.test(segment) ? Number(segment) : -1
    if (index >= 0 && index < container.length) container.splice(index, 1)
    return
  }
  if (plain(container) && Object.hasOwn(container, segment)) delete container[segment]
}

/**
 * 칸에 값을 쓴 새 설정(받은 설정은 고치지 않는다). undefined는 칸 지움(목록이면 그 줄을 뺌), 목록에 없는 줄은 끝에 더한다.
 * 가운데 칸이 없으면 만든다. 단 `/CODEMAP/{코드}/…`는 그 코드 줄이 있을 때만 쓴다(저절로 만들기는 CODEMAP 줄을 새로 만들지 않는다)
 */
export function setAt(phrases: Phrases, path: FieldPath, value: unknown): Phrases {
  const segments = parsePath(path)
  if (!segments.length) return structuredClone(value) as Phrases
  const root = structuredClone(phrases)
  if (segments[0] === 'CODEMAP' && segments.length >= 3 && !(plain(root.CODEMAP) && Object.hasOwn(root.CODEMAP, segments[1]))) return root
  let current: unknown = root
  for (let i = 0; i < segments.length - 1; i++) {
    let next = step(current, segments[i])
    if (next === undefined) {
      if (value === undefined || segments[i].startsWith('@')) return root
      next = segments[i + 1].startsWith('@') ? [] : {}
      if (!put(current, segments[i], next)) return root
    }
    if (!next || typeof next !== 'object') return root
    current = next
  }
  const last = segments[segments.length - 1]
  if (value === undefined) remove(current, last)
  else put(current, last, structuredClone(value))
  return root
}

// ── 견주기 · 해시 ─────────────

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : sorted(item)))
  if (plain(value)) {
    const out: Rec = Object.create(null) as Rec
    for (const key of Object.keys(value).sort()) if (value[key] !== undefined) out[key] = sorted(value[key])
    return out
  }
  return value
}

/** 열쇠를 정렬한 JSON. 없음(undefined)은 'undefined'(JSON이 만들 수 없는 글이라 다른 값과 겹치지 않는다) */
export function canon(value: unknown): string {
  return value === undefined ? 'undefined' : JSON.stringify(sorted(value))
}

/** FNV-1a 32비트(글의 UTF-16 코드 단위) 소문자 16진수 8자 */
export function fnv1a(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** 학습 줄의 셈 칸(tickLearned가 늘 바꾼다) */
const COUNT_KEYS = ['used', 'miss', 'off', 'left']
/** 견줄 값: 학습 한 줄이면 셈 칸을 뺀 값 */
function comparable(value: unknown, path?: FieldPath): unknown {
  if (path === undefined || !plain(value) || !isLearnPath(path)) return value
  return Object.fromEntries(Object.entries(value).filter(([key]) => !COUNT_KEYS.includes(key)))
}

/** 두 값이 같은가(canon 글로). 학습 한 줄 경로를 주면 셈 칸을 빼고 견준다 */
export function sameValue(a: unknown, b: unknown, path?: FieldPath): boolean {
  return canon(comparable(a, path)) === canon(comparable(b, path))
}

/** 값의 해시 = canon 글의 FNV-1a. 학습 한 줄 경로를 주면 셈 칸을 뺀 값의 해시 */
export function valueHash(value: unknown, path?: FieldPath): string {
  return fnv1a(canon(comparable(value, path)))
}

/** 글의 UTF-8 바이트 수 */
export function utf8Bytes(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

// ── 칸 주인 ─────────────

let neutralCache: Phrases | null = null
/** 기본 문구(한 번만 만든다. 읽기만 한다) */
const neutral = (): Phrases => (neutralCache ??= neutralPhrases())

/**
 * 칸 주인(AC-10701.2): origin이 hand → 'hand' · 기본 문구의 그 칸과 같음 → 'blank' · origin이 auto이고 v가 지금 값의 해시 → 'auto' · 그 밖 'hand'.
 * 그래서 origin이 빈 병원은 기본값과 다른 칸과 이미 있는 학습 줄이 모두 'hand'다(설계 6.10-2)
 */
export function ownerOf(phrases: Phrases, origin: Readonly<Record<FieldPath, OriginMark>>, path: FieldPath): Owner {
  const mark = Object.hasOwn(origin, path) ? origin[path] : undefined
  if (mark?.who === 'hand') return 'hand'
  const now = valueAt(phrases, path)
  if (sameValue(now, valueAt(neutral(), path), path)) return 'blank'
  if (mark?.who === 'auto' && mark.v === valueHash(now, path)) return 'auto'
  return 'hand'
}

// ── 닿는 코드 ─────────────

const codesOfLearn = (row: unknown): string[] | null => {
  const when = plain(row) ? own(row, 'when') : undefined
  const codes = plain(when) ? own(when, 'codes') : undefined
  return Array.isArray(codes) ? codes.map(upper) : null
}
const codesOfSiteWord = (row: unknown): string[] | null => {
  const codes = plain(row) ? own(row, 'codes') : undefined
  return Array.isArray(codes) ? codes.map(upper) : null
}

/**
 * 칸이 닿는 처방 코드(대문자, AC-10701.4). CODEMAP · procedureDrugs · sideByCode · procedureTypes는 그 코드, byProc 열쇠는 templateKey 또는 이름 n이 그 열쇠인 코드들,
 * 학습 줄은 when.codes, 차트 말 줄은 그 줄 codes. 그 밖 칸(함께 쓰는 틀 포함)과 찾지 못한 것은 'all'(모든 코드)
 */
export function touchedCodes(path: FieldPath, phrases: Phrases): string[] | 'all' {
  const segments = parsePath(path)
  const [top, second, third] = segments
  if ((top === 'CODEMAP' || top === 'procedureDrugs') && segments.length >= 2) return [upper(second)]
  if (top === 'TPL' && (second === 'sideByCode' || second === 'procedureTypes') && segments.length >= 3) return [upper(third)]
  if (top === 'TPL' && second === 'byProc' && segments.length >= 3) {
    const key = third.trim().toLowerCase()
    const codes = Object.entries(phrases.CODEMAP ?? {})
      .filter(([, row]) => [row?.templateKey, row?.n].some((name) => typeof name === 'string' && name.trim().toLowerCase() === key))
      .map(([code]) => upper(code))
    return codes.length ? [...new Set(codes)] : 'all'
  }
  if (isLearnRow(segments)) {
    const codes = codesOfLearn(valueAt(phrases, path))
    return codes?.length ? codes : 'all'
  }
  if (isSiteWordRow(segments)) {
    const codes = codesOfSiteWord(valueAt(phrases, path)) ?? third.slice(1).split('|')[0].split('+').map(upper).filter(Boolean)
    return codes.length ? codes : 'all'
  }
  return 'all'
}

/** 고침 하나가 닿는 코드. 학습 · 차트 말 줄은 지금 설정의 줄과 고침 값(before · after)의 줄을 모두 본다(지워진 줄도 알게) */
function editTouches(edit: FieldEdit, phrases: Phrases): string[] | 'all' {
  const segments = parsePath(edit.path)
  const learn = isLearnRow(segments)
  if (!learn && !isSiteWordRow(segments)) return touchedCodes(edit.path, phrases)
  const rows = [edit.before, edit.after, valueAt(phrases, edit.path)].filter(plain)
  if (!rows.length) return touchedCodes(edit.path, phrases)
  const lists = rows.map(learn ? codesOfLearn : codesOfSiteWord)
  if (lists.some((list) => !list?.length)) return 'all'
  return [...new Set(lists.flatMap((list) => list ?? []))]
}

/**
 * 그 코드들 가운데 하나에라도 닿는 바뀜(edits의 경로로 봄)의 at과 undone 가운데 가장 늦은 날, 없으면 null(AC-10701.4).
 * 사람 바뀜도 본다(사람이 바꾼 뒤 진료도 옛 설정이 아니므로). byProc 열쇠 · 학습 줄의 코드를 알려고 지금 설정을 받는다
 */
export function lastTouch(changes: readonly Change[], codes: readonly string[], phrases: Phrases): string | null {
  return lastTouchOf(changes, phrases)(codes)
}

/** lastTouch를 진료마다 부를 때: 바뀜마다 닿는 코드를 한 번만 구해 두고 코드들 → 마지막 바뀐 날을 주는 함수 */
export function lastTouchOf(changes: readonly Change[], phrases: Phrases): (codes: readonly string[]) => string | null {
  const rows = changes.flatMap((change) => {
    const days = [change.at, change.undone].filter((day): day is string => !!day).sort()
    if (!days.length || !change.edits.length) return []
    const touched = change.edits.map((edit) => editTouches(edit, phrases))
    const all = touched.includes('all')
    return [{ day: days[days.length - 1], all, codes: new Set(all ? [] : touched.flatMap((list) => (list === 'all' ? [] : list))) }]
  })
  return (codes) => {
    const want = codes.map(upper)
    let last: string | null = null
    for (const row of rows) {
      if (!row.all && !want.some((code) => row.codes.has(code))) continue
      if (last === null || row.day > last) last = row.day
    }
    return last
  }
}

// ── 막은 열쇠 · 학습 번호 ─────────────

const sortedSet = (list: unknown, fold: boolean) => [...new Set((Array.isArray(list) ? list : []).map((item) => (fold ? upper(item) : String(item ?? ''))))].sort()
/** 학습 조건을 견줄 모양으로(칸마다 차례 · 겹침 무시, 처방 코드는 대문자) */
function normWhen(when: unknown) {
  const w = plain(when) ? when : {}
  return {
    codes: sortedSet(own(w, 'codes'), true),
    regions: sortedSet(own(w, 'regions'), false),
    chartWords: sortedSet(own(w, 'chartWords'), false),
    withCodes: sortedSet(own(w, 'withCodes'), true),
    doctors: sortedSet(own(w, 'doctors'), false),
    line: own(w, 'line') === true,
  }
}
/** 학습 글 칸(kind · from · to · after · when)만 */
const learnText = (row: Rec) => ({ kind: own(row, 'kind'), from: own(row, 'from'), to: own(row, 'to'), after: own(row, 'after'), when: normWhen(own(row, 'when')) })

/**
 * 막은 열쇠(AC-10703.3): 학습 줄은 'learn:' + 학습 글 칸만의 valueHash(번호 · 셈 칸 · 이름이 달라도 같은 글이면 막힌다), 그 밖 칸은 '{경로}#{valueHash(after)}'
 */
export function blockKey(edit: FieldEdit): string {
  if (isLearnPath(edit.path) && plain(edit.after)) return `learn:${valueHash(learnText(edit.after))}`
  return `${edit.path}#${valueHash(edit.after, edit.path)}`
}

/**
 * 저절로 만든 학습 번호 = 'l' + valueHash({kind, from, when})(같은 자리면 같은 번호 — 물음 두 쪽이 같은 경로를 쓴다).
 * 이미 다른 글의 학습이 그 번호면 valueHash(번호 + '+')로 다시 한다
 */
export function autoLearnId(rule: Pick<LearnRule, 'kind' | 'from' | 'to' | 'after'> & { when: LearnWhen }, learned: readonly LearnRule[]): string {
  const text = valueHash(learnText(rule as unknown as Rec))
  let id = `l${valueHash({ kind: rule.kind, from: rule.from, when: normWhen(rule.when) })}`
  for (let tries = 0; tries < 64; tries++) {
    const hit = learned.find((row) => row.id === id)
    if (!hit || valueHash(learnText(hit as unknown as Rec)) === text) return id
    id = `l${valueHash(`${id}+`)}`
  }
  return id
}
