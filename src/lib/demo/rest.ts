import { demoSession } from '@/lib/supabase/browser'
import type { DemoFiles } from './files'
import { BadQuery, compareRows, passes, readJson, readQuery, readValue, READY, reply, type Ask, type Cond, type Query, type Select } from './restQuery'
import { DemoError, type DemoStore } from './store'
import type { DemoPack, DemoWorld, Row } from './types'

// 저장 응답기(specs/demo design.md 4절): 화면이 쓰는 저장 클라이언트(supabase-js)의 요청을 체험 저장소(store.ts)로 답한다.
// 네트워크로 나가지 않는다. 모르는 문법 · 머리는 400, 등록하지 않은 함수는 404 → 화면 시험에서 드러난다. 등록하지 않은 표는 빈 표다

type Link = { one: boolean; from: string; to: string }
/** 끼워 읽기(DB의 외래키). one이면 묶음 하나, 아니면 배열이다. 새 화면이 다른 표를 끼워 읽으면 여기에 한 줄 더한다 */
const LINKS: Record<string, Link> = {
  'inventory_count_lines>inventory_counts': { one: true, from: 'count_id', to: 'id' },
  'inventory_receipt_lines>inventory_receipts': { one: true, from: 'receipt_id', to: 'id' },
  'inventory_receipts>inventory_receipt_lines': { one: false, from: 'id', to: 'receipt_id' },
  'notices>notice_posts': { one: false, from: 'id', to: 'notice_id' },
}

const ONE = 'application/vnd.pgrst.object+json'
const PREFER: ReadonlySet<string> = new Set([
  'return=representation', 'return=minimal', 'count=exact', 'count=planned', 'count=estimated',
  'resolution=merge-duplicates', 'resolution=ignore-duplicates', 'missing=default',
])
/** DB 오류 번호 → HTTP(나머지는 400) */
const STATUS: Record<string, number> = { '23505': 409, '23503': 409, '42501': 403, '54000': 500 }

const fail = (status: number, code: string, message: string, details: string | null = null) => reply(status, { code, message, details, hint: null })
const isRow = (x: unknown): x is Row => typeof x === 'object' && x !== null && !Array.isArray(x)

function readPrefer(headers: Headers): Set<string> {
  const said = (headers.get('prefer') ?? '').split(',').map((word) => word.trim()).filter(Boolean)
  for (const word of said) if (!PREFER.has(word)) throw new BadQuery(`prefer ${word}`)
  return new Set(said)
}

function wantsOne(headers: Headers): boolean {
  const accept = headers.get('accept') ?? '*/*'
  if (accept === ONE) return true
  if (accept !== '*/*' && !accept.startsWith('application/json')) throw new BadQuery(`accept ${accept}`)
  return false
}

type Embeds = Map<Select, (row: Row) => Row[]>

/** 나갈 칸 가운데 뒤에서 세고 있는 것(READY)이 다 될 때까지 */
async function settled(rows: readonly Row[], select: readonly Select[]): Promise<void> {
  const columns = select.flatMap((item) => (item.kind === 'column' ? [item.column.path[0]] : []))
  const all = select.some(({ kind }) => kind === 'all')
  const cells = rows.flatMap((row) => (all ? Object.values(row) : columns.map((column) => row[column])))
  await Promise.all(cells.map((cell) => (cell as { [READY]?: () => unknown } | null | undefined)?.[READY]?.()))
}

export function createRest(parts: { db: DemoStore; world: DemoWorld; rpc: NonNullable<DemoPack['rpc']>; files: DemoFiles }) {
  const { db, world, rpc, files } = parts

  /** 끼워 읽을 표마다 '이 줄의 짝'을 찾는 함수(거르기까지 한 짝). 깊이 끼운 것도 같은 방법이다 */
  function embeds(table: string, select: readonly Select[], where: Record<string, Cond[]>): Embeds {
    const found: Embeds = new Map()
    const asked = new Set(Object.keys(where))
    for (const item of select) {
      if (item.kind !== 'embed') continue
      const link = LINKS[`${table}>${item.table}`]
      if (link === undefined) throw new BadQuery(`끼워 읽기 ${table} > ${item.table}`)
      const conds = where[item.as] ?? where[item.table] ?? []
      asked.delete(item.as)
      asked.delete(item.table)
      const mates = new Map<unknown, Row[]>()
      for (const row of db.rows(item.table)) {
        if (!passes(row, conds)) continue
        const list = mates.get(row[link.to])
        if (list) list.push(row)
        else mates.set(row[link.to], [row])
      }
      found.set(item, (row) => mates.get(row[link.from]) ?? [])
    }
    if (asked.size > 0) throw new BadQuery(`끼우지 않은 표의 거르기 ${[...asked].join(', ')}`)
    return found
  }

  function project(table: string, row: Row, select: readonly Select[], mates: Embeds): Row {
    const out: Row = {}
    for (const item of select) {
      if (item.kind === 'all') Object.assign(out, row)
      else if (item.kind === 'column') out[item.as] = readValue(row, item.column)
      else {
        const inner = embeds(item.table, item.select, {})
        const list = (mates.get(item)?.(row) ?? []).map((mate) => project(item.table, mate, item.select, inner))
        out[item.as] = LINKS[`${table}>${item.table}`].one ? (list[0] ?? null) : list
      }
    }
    return out
  }

  /** 거르고 · 차례 맞추고 · 자르고 · (뒤에서 세는 칸을 기다렸다가) 칸을 고른다 */
  async function pick(table: string, rows: readonly Row[], query: Query): Promise<{ total: number; rows: Row[] }> {
    const mates = embeds(table, query.select, query.embedWhere)
    const needed = query.select.filter((item) => item.kind === 'embed' && item.inner)
    const kept = rows.filter((row) => passes(row, query.where) && needed.every((item) => (mates.get(item)?.(row) ?? []).length > 0))
    if (query.order.length > 0) kept.sort(compareRows(query.order))
    const cut = kept.slice(query.offset, query.limit === null ? undefined : query.offset + query.limit)
    await settled(cut, query.select)
    return { total: kept.length, rows: cut.map((row) => project(table, row, query.select, mates)) }
  }

  function send(status: number, rows: readonly unknown[], one: boolean, range: string | null = null): Response {
    if (!one) return reply(status, rows, range === null ? {} : { 'content-range': range })
    if (rows.length === 1) return reply(status, rows[0])
    return fail(406, 'PGRST116', 'Cannot coerce the result to a single JSON object', `The result contains ${rows.length} rows`)
  }

  async function write(method: string, table: string, query: Query, prefer: Set<string>, body: unknown): Promise<{ status: number; rows: Row[] }> {
    if (method === 'DELETE' || method === 'PATCH') {
      // 거르기 없이 모두 지우거나 고치는 요청은 진짜 서버도 받지 않는다
      if (query.where.length === 0) throw new DemoError('21000', `${method === 'PATCH' ? 'UPDATE' : 'DELETE'} requires a WHERE clause`)
      const match = (row: Row) => passes(row, query.where)
      if (method === 'DELETE') return { status: 200, rows: db.remove(table, match) }
      const patch = await readJson(body)
      if (!isRow(patch)) throw new BadQuery('고칠 값')
      return { status: 200, rows: db.update(table, match, patch) }
    }
    const given = await readJson(body)
    const list = Array.isArray(given) ? given : [given]
    if (!list.every(isRow)) throw new BadQuery('넣을 줄')
    // 여러 줄이면 클라이언트가 온 칸 이름을 모두 알린다. 'missing=default'가 아니면 빠진 칸은 빈 값이다(DB와 같음)
    const blank: Row = prefer.has('missing=default') ? {} : Object.fromEntries((query.columns ?? []).map((column) => [column, null]))
    const rows = list.map((row) => ({ ...blank, ...row }))
    const ignore = prefer.has('resolution=ignore-duplicates')
    const over = ignore || prefer.has('resolution=merge-duplicates')
    return { status: 201, rows: over ? db.upsert(table, rows, { on: query.onConflict, ignore }) : db.insert(table, rows) }
  }

  async function onTable(ask: Ask, table: string): Promise<Response> {
    const { method, url, headers, body } = ask
    const query = readQuery(url.searchParams)
    const prefer = readPrefer(headers)
    const one = wantsOne(headers)
    const counted = [...prefer].some((word) => word.startsWith('count='))
    if (method === 'GET' || method === 'HEAD') {
      const { total, rows } = await pick(table, db.rows(table), query)
      const range = `${rows.length === 0 ? '*' : `${query.offset}-${query.offset + rows.length - 1}`}/${counted ? total : '*'}`
      return method === 'HEAD' ? new Response(null, { status: 200, headers: { 'content-range': range } }) : send(200, rows, one, range)
    }
    if (method !== 'POST' && method !== 'PATCH' && method !== 'DELETE') throw new BadQuery(method)
    const { status, rows } = await write(method, table, query, prefer, body)
    const range = `*/${counted ? rows.length : '*'}`
    if (!prefer.has('return=representation')) return new Response(null, { status: status === 201 ? 201 : 204, headers: { 'content-range': range } })
    return send(status, (await pick(table, rows, { ...query, where: [] })).rows, one, range)
  }

  async function onRpc({ method, url, headers, body }: Ask, name: string): Promise<Response> {
    if (method !== 'POST') throw new BadQuery(`${method} rpc`)
    if (!Object.hasOwn(rpc, name)) return fail(404, 'PGRST202', `Could not find the function public.${name}`)
    const one = wantsOne(headers)
    readPrefer(headers)
    const args = (await readJson(body)) ?? {}
    if (!isRow(args)) throw new BadQuery('함수 인자')
    const found: unknown = await rpc[name](args, db, world)
    if (found === undefined) return new Response(null, { status: 204 })
    if (!Array.isArray(found)) return reply(200, found)
    const asked = url.search !== ''
    return send(200, asked ? (await pick(name, found as Row[], readQuery(url.searchParams))).rows : found, one)
  }

  function onAuth({ method }: Ask, path: string): Response {
    if (method === 'GET' && path === 'user') return reply(200, demoSession().user)
    if (method === 'POST' && path === 'token') return reply(200, demoSession())
    if (method === 'POST' && path === 'logout') return new Response(null, { status: 204 })
    return reply(400, { code: 400, error_code: 'demo', msg: `체험에서는 하지 않아요: ${method} ${path}` })
  }

  async function route(ask: Ask): Promise<Response> {
    const [, service, version, ...steps] = ask.url.pathname.split('/').map(decodeURIComponent)
    if (version !== 'v1' || !['rest', 'auth', 'storage'].includes(service)) return fail(404, 'demo', `체험에 없는 길 ${ask.url.pathname}`)
    if (service === 'storage') return files.answer(ask)
    if (service === 'auth') return onAuth(ask, steps.join('/'))
    if (steps.length === 2 && steps[0] === 'rpc') return onRpc(ask, steps[1])
    if (steps.length !== 1 || steps[0] === '') throw new BadQuery(ask.url.pathname)
    return onTable(ask, steps[0])
  }

  return {
    async answer(ask: Ask): Promise<Response> {
      try {
        return await route(ask)
      } catch (error) {
        if (error instanceof BadQuery) return fail(400, 'PGRST100', error.message)
        if (error instanceof DemoError) return fail(STATUS[error.code] ?? 400, error.code, error.message)
        return fail(500, 'XX000', String(error)) // 묶음 안 실수: 화면은 실패로 보이고 시험에서 글로 드러난다
      }
    },
  }
}
