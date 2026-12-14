import type { Row } from './types'

// 저장 응답기가 받는 요청의 모양과 물음 글 풀기(specs/demo design.md 4절). 저장 클라이언트가 보내는 문법 가운데 앱이 쓰는 것만 안다.
// 모르는 문법은 조용히 넘기지 않고 BadQuery를 던진다 → 400(새 화면이 새 문법을 쓰면 시험에서 드러난다). 견주기는 DB처럼 세 값이다(빈 값 = 모름)

/** 진짜 fetch · XMLHttpRequest의 인자를 편 것. 응답기 셋(rest · files · ai)이 같이 받는다 */
export type Ask = { method: string; url: URL; headers: Headers; body: unknown }

export function reply(status: number, body?: unknown, headers: Record<string, string> = {}): Response {
  if (body === undefined) return new Response(null, { status, headers })
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } })
}

const isBlob = (x: unknown): x is Blob => typeof x === 'object' && x !== null && 'arrayBuffer' in x && 'size' in x && 'type' in x

/** 보낸 몸통을 파일로. 올리기는 FormData의 첫 파일이다 */
export async function readBlob(body: unknown): Promise<Blob> {
  if (isBlob(body)) return body
  if (body instanceof FormData) {
    for (const value of body.values()) if (isBlob(value)) return value
    return new Blob([])
  }
  return body === null || body === undefined ? new Blob([]) : new Response(body as BodyInit).blob()
}

/** 보낸 JSON. 몸통이 없으면 undefined, JSON이 아니면 BadQuery */
export async function readJson(body: unknown): Promise<unknown> {
  const text = typeof body === 'string' ? body : await (await readBlob(body)).text()
  if (text === '') return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new BadQuery('JSON이 아닌 몸통')
  }
}

export class BadQuery extends Error {
  constructor(what: string) {
    super(`체험 응답기가 모르는 요청: ${what}`)
    this.name = 'BadQuery'
  }
}

/** 칸 하나: 이름 뒤에 JSON 화살표 길. text면 ->>(글자로) */
/** 칸 값이 이 이름의 함수를 가지면 답을 보내기 전에 그 끝을 기다린다(뒤 Worker가 세는 통계 몸 — packs/stats/lazy.ts) */
export const READY: unique symbol = Symbol('demo.ready')

export type Column = { path: string[]; text: boolean }
export type Select =
  | { kind: 'all' }
  | { kind: 'column'; as: string; column: Column }
  | { kind: 'embed'; as: string; table: string; inner: boolean; select: Select[] }
export type Cond =
  | { kind: 'and' | 'or'; of: Cond[] }
  | { kind: 'not'; of: Cond }
  | { kind: 'op'; column: Column; op: string; value: string | string[] }
export type Order = { column: Column; desc: boolean; nullsFirst: boolean }
export type Query = {
  select: Select[]
  where: Cond[]
  /** 끼운 표 이름(또는 별칭) → 거르기 */
  embedWhere: Record<string, Cond[]>
  order: Order[]
  offset: number
  limit: number | null
  onConflict: string[] | null
  columns: string[] | null
}

// ── 글 나누기 ───────────────────────────────────────────────────

/** 괄호 · 따옴표 밖의 쉼표로 나눈다 */
export function splitList(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let quoted = false
  let from = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted && ch === '\\') i += 1
    else if (ch === '"') quoted = !quoted
    else if (quoted) continue
    else if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    else if (ch === ',' && depth === 0) {
      out.push(text.slice(from, i))
      from = i + 1
    }
    if (depth < 0) throw new BadQuery(text)
  }
  if (depth !== 0 || quoted) throw new BadQuery(text)
  out.push(text.slice(from))
  return out
}

const unquote = (text: string) => (/^"[^]*"$/.test(text) ? text.slice(1, -1).replace(/\\([^])/g, '$1') : text)

/** (a,b) 안의 것들 */
function inParens(text: string): string[] {
  if (!text.startsWith('(') || !text.endsWith(')')) throw new BadQuery(text)
  const inner = text.slice(1, -1)
  return inner === '' ? [] : splitList(inner)
}

const NAME = String.raw`[\p{L}_][\p{L}\p{N}_]*`
const COLUMN = new RegExp(`^(${NAME})((?:->>?[\\p{L}\\p{N}_-]+)*)$`, 'u')
const ALIASED = new RegExp(`^(?:(${NAME}):)?(.+)$`, 'su')
const EMBED = new RegExp(`^(${NAME})(?:!(inner|left))?\\((.*)\\)$`, 'su')
const EMBED_KEY = new RegExp(`^(${NAME})\\.(.+)$`, 'su')

function readColumn(text: string): Column {
  const found = COLUMN.exec(text)
  if (found === null) throw new BadQuery(`칸 ${text}`)
  const steps = found[2].match(/->>?[^->]+(?:-[^->]+)*/gu) ?? []
  // ->>는 마지막에만 온다
  if (steps.some((step, i) => step.startsWith('->>') && i < steps.length - 1)) throw new BadQuery(`칸 ${text}`)
  return { path: [found[1], ...steps.map((step) => step.replace(/^->>?/, ''))], text: steps.at(-1)?.startsWith('->>') ?? false }
}

function readSelect(text: string): Select[] {
  return splitList(text).map((item): Select => {
    if (item === '*') return { kind: 'all' }
    const [, alias, rest] = ALIASED.exec(item) ?? []
    if (rest === undefined) throw new BadQuery(`select ${text}`)
    const embed = EMBED.exec(rest)
    if (embed) return { kind: 'embed', as: alias ?? embed[1], table: embed[1], inner: embed[2] === 'inner', select: readSelect(embed[3]) }
    const column = readColumn(rest)
    return { kind: 'column', as: alias ?? (column.path.at(-1) as string), column }
  })
}

// ── 거르기 ──────────────────────────────────────────────────────

const OPS: ReadonlySet<string> = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in'])
const IS: ReadonlySet<string> = new Set(['null', 'true', 'false', 'unknown', 'not_null'])

/** op.값 또는 not.op.값 */
function readOp(column: Column, text: string): Cond {
  if (text.startsWith('not.')) return { kind: 'not', of: readOp(column, text.slice(4)) }
  const dot = text.indexOf('.')
  const op = text.slice(0, dot)
  if (dot < 0 || !OPS.has(op)) throw new BadQuery(`거르기 ${text}`)
  const value = text.slice(dot + 1)
  if (op === 'in') return { kind: 'op', column, op, value: inParens(value).map(unquote) }
  if (op === 'is' && !IS.has(value)) throw new BadQuery(`거르기 ${text}`)
  return { kind: 'op', column, op, value }
}

const LOGIC = /^(not\.)?(and|or)$/

function readLogic(key: string, text: string): Cond {
  const [, not, kind] = LOGIC.exec(key) as unknown as [string, string | undefined, 'and' | 'or']
  const cond: Cond = { kind, of: inParens(text).map(readNested) }
  return not ? { kind: 'not', of: cond } : cond
}

/** or=(…) 안의 하나: and(…) · not.or(…) · 칸.op.값 */
function readNested(item: string): Cond {
  const group = /^((?:not\.)?(?:and|or))(\([^]*\))$/.exec(item)
  if (group) return readLogic(group[1], group[2])
  const dot = item.indexOf('.')
  if (dot < 0) throw new BadQuery(`거르기 ${item}`)
  const cond = readOp(readColumn(item.slice(0, dot)), item.slice(dot + 1))
  // 이 자리의 값은 따옴표로 감싸 올 수 있다
  const plain = (c: Cond): Cond => (c.kind === 'not' ? { ...c, of: plain(c.of) } : c.kind === 'op' && typeof c.value === 'string' ? { ...c, value: unquote(c.value) } : c)
  return plain(cond)
}

const readCond = (key: string, value: string): Cond => (LOGIC.test(key) ? readLogic(key, value) : readOp(readColumn(key), value))

function readOrder(text: string): Order[] {
  return splitList(text).map((item) => {
    const [name, ...words] = item.split('.')
    const desc = words[0] === 'desc'
    if (words[0] === 'asc' || desc) words.shift()
    const nulls = words.shift()
    if (words.length > 0 || (nulls !== undefined && nulls !== 'nullsfirst' && nulls !== 'nullslast')) throw new BadQuery(`order ${item}`)
    // DB 기본: 오름이면 빈 값이 뒤, 내림이면 앞
    return { column: readColumn(name), desc, nullsFirst: nulls === undefined ? desc : nulls === 'nullsfirst' }
  })
}

function readCount(key: string, text: string): number {
  if (!/^\d{1,9}$/.test(text)) throw new BadQuery(`${key}=${text}`)
  return Number(text)
}

export function readQuery(params: URLSearchParams): Query {
  const query: Query = { select: [{ kind: 'all' }], where: [], embedWhere: {}, order: [], offset: 0, limit: null, onConflict: null, columns: null }
  for (const [key, value] of params) {
    if (key === 'select') query.select = readSelect(value)
    else if (key === 'order') query.order = readOrder(value)
    else if (key === 'offset') query.offset = readCount(key, value)
    else if (key === 'limit') query.limit = readCount(key, value)
    else if (key === 'on_conflict') query.onConflict = splitList(value).map(unquote)
    else if (key === 'columns') query.columns = splitList(value).map(unquote)
    else {
      const embed = LOGIC.test(key) ? null : EMBED_KEY.exec(key)
      if (embed === null) query.where.push(readCond(key, value))
      else if (['order', 'limit', 'offset', 'select'].includes(embed[2])) throw new BadQuery(`${key}=${value}`)
      else (query.embedWhere[embed[1]] ??= []).push(readCond(embed[2], value))
    }
  }
  return query
}

// ── 견주기 ──────────────────────────────────────────────────────

/** 칸의 값. 없는 칸 · 없는 JSON 길은 null */
export function readValue(row: Row, { path, text }: Column): unknown {
  let value: unknown = row
  for (const step of path) value = typeof value === 'object' && value !== null ? (value as Row)[step] : undefined
  if (value === undefined || value === null) return null
  return !text || typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value)
}

const STAMP = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,6})\d*)?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/

/** 시각 글자 → 마이크로초. 시간대를 풀어 같은 때끼리 같게 한다. 시각이 아니면 null */
function micros(text: string): number | null {
  const found = STAMP.exec(text)
  if (found === null) return null
  const [, day, time, second = '00', fraction = '', zone = 'Z'] = found
  const offset = zone === 'Z' ? 'Z' : zone.length === 3 ? `${zone}:00` : zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone
  return Date.parse(`${day}T${time}:${second}${offset}`) * 1000 + Number(fraction.padEnd(6, '0'))
}

const sign = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0)

/** 줄의 값과 물음 글을 견준 부호. 종류가 안 맞으면 DB처럼 오류다 */
function compareTo(value: unknown, text: string): number {
  if (typeof value === 'number') {
    const n = text.trim() === '' ? Number.NaN : Number(text)
    if (Number.isNaN(n)) throw new BadQuery(`수가 아닌 값 ${text}`)
    return sign(value, n)
  }
  if (typeof value === 'boolean') {
    if (text !== 'true' && text !== 'false') throw new BadQuery(`참거짓이 아닌 값 ${text}`)
    return sign(String(value), text)
  }
  if (typeof value !== 'string') throw new BadQuery(`묶음 칸 견주기 ${text}`)
  const at = micros(value)
  if (at !== null) {
    const other = micros(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00Z` : text)
    if (other !== null) return sign(at, other)
  }
  // 날짜 칸에 시각을 대면 그 날짜로 본다
  return sign(value, /^\d{4}-\d{2}-\d{2}$/.test(value) && micros(text) !== null ? text.slice(0, 10) : text)
}

function like(value: unknown, pattern: string, flags: string): boolean {
  const source = pattern.replace(/\\([^])|[%*]|_|[.+?^${}()|[\]\\]/g, (ch, escaped: string | undefined) => {
    if (escaped !== undefined) return escaped.replace(/[.*+?^${}()|[\]\\]/, '\\$&')
    return ch === '%' || ch === '*' ? '.*' : ch === '_' ? '.' : `\\${ch}`
  })
  return new RegExp(`^${source}$`, `su${flags}`).test(String(value))
}

function testOp(value: unknown, op: string, want: string | string[]): boolean | null {
  if (op === 'is') {
    if (want === 'null' || want === 'unknown') return value === null
    return want === 'not_null' ? value !== null : value === (want === 'true')
  }
  if (value === null) return null
  if (Array.isArray(want)) return want.some((one) => compareTo(value, one) === 0)
  switch (op) {
    case 'eq':
      return compareTo(value, want) === 0
    case 'neq':
      return compareTo(value, want) !== 0
    case 'gt':
      return compareTo(value, want) > 0
    case 'gte':
      return compareTo(value, want) >= 0
    case 'lt':
      return compareTo(value, want) < 0
    case 'lte':
      return compareTo(value, want) <= 0
    default:
      return like(value, want, op === 'ilike' ? 'i' : '')
  }
}

/** 그 줄이 거르기에 드나. null = DB의 '모름'(들지 않는다) */
export function test(row: Row, cond: Cond): boolean | null {
  if (cond.kind === 'op') return testOp(readValue(row, cond.column), cond.op, cond.value)
  if (cond.kind === 'not') {
    const inner = test(row, cond.of)
    return inner === null ? null : !inner
  }
  const stop = cond.kind === 'or'
  let unknown = false
  for (const one of cond.of) {
    const answer = test(row, one)
    if (answer === stop) return stop
    if (answer === null) unknown = true
  }
  return unknown ? null : !stop
}

export const passes = (row: Row, conds: readonly Cond[]) => conds.every((cond) => test(row, cond) === true)

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return sign(a, b)
  if (typeof a === 'string' && typeof b === 'string') {
    const [x, y] = [micros(a), micros(b)]
    return x !== null && y !== null ? sign(x, y) : sign(a, b)
  }
  return sign(JSON.stringify(a), JSON.stringify(b))
}

export function compareRows(orders: readonly Order[]): (a: Row, b: Row) => number {
  return (a, b) => {
    for (const { column, desc, nullsFirst } of orders) {
      const [x, y] = [readValue(a, column), readValue(b, column)]
      const found = x === null || y === null ? (x === y ? 0 : (x === null) === nullsFirst ? -1 : 1) : compareValues(x, y) * (desc ? -1 : 1)
      if (found !== 0) return found
    }
    return 0
  }
}
