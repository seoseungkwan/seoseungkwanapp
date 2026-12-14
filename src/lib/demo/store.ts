import { DEMO_HOSPITAL, DEMO_STORE_PREFIX } from './mode'
import type { DemoDb, DemoWorld, Row, TableRule } from './types'

// 체험 저장소(specs/demo design.md 4절): 표 이름 → 줄. 처음 줄은 자료 묶음이 주고(처음 읽을 때 한 번 만든다), 더한 · 고친 · 지운 줄만
// 이 창의 sessionStorage에 적어 새로 고쳐도 남긴다. 창을 닫으면 사라지고 어디로도 나가지 않는다.
// DB의 default · updated_at · 겹침 열쇠(23505) · 묶인 줄 지우기 · 쓰는 중이면 막기(23503) · 트리거를 흉내 낸다

/** DB 오류 흉내. code는 Postgres 번호(23505 · 42501 · 54000 등)이고 화면 저장 파일이 이 번호를 본다 */
export class DemoError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
    this.name = 'DemoError'
  }
}

// ── 적어 두기 ───────────────────────────────────────────────────

export type Keeper = {
  read(name: string): unknown
  /** undefined면 지운다. 적지 못해도 던지지 않는다(그 창의 메모리에는 남아 있다). most 글자보다 길면 적지 않는다 */
  write(name: string, value: unknown, most?: number): void
}

/** 표 하나가 적을 수 있는 글자 수. 통계를 통째로 다시 올려도 다른 표가 적을 자리(모두 합쳐 5MB)를 다 쓰지 않는다 */
const WRITE_MAX = 1_000_000

const DAY = `${DEMO_STORE_PREFIX}#day`

/** 날짜가 바뀌었으면(세계가 하루 밀린다) 체험이 적은 것을 모두 버리고 새로 시작한다. 저장소가 없거나 막혔으면 아무것도 적지 않는다 */
export function openKeeper(storage: Storage | null, today: string): Keeper {
  const safely = <T>(work: (box: Storage) => T): T | undefined => {
    try {
      return storage === null ? undefined : work(storage)
    } catch {
      return undefined // 가득 참 · 막힘: 메모리로 이어 간다(AC-14004.3)
    }
  }
  safely((box) => {
    if (box.getItem(DAY) === today) return
    const keys = Array.from({ length: box.length }, (_, i) => box.key(i))
    for (const key of keys) if (key?.startsWith(DEMO_STORE_PREFIX)) box.removeItem(key)
    box.setItem(DAY, today)
  })
  return {
    read: (name) =>
      safely((box) => {
        const text = box.getItem(DEMO_STORE_PREFIX + name)
        return text === null ? undefined : (JSON.parse(text) as unknown)
      }),
    write: (name, value, most = WRITE_MAX) =>
      safely((box) => {
        if (value === undefined) return box.removeItem(DEMO_STORE_PREFIX + name)
        const text = JSON.stringify(value)
        if (text.length <= most) box.setItem(DEMO_STORE_PREFIX + name, text)
      }),
  }
}

// ── 줄 ──────────────────────────────────────────────────────────

export type DemoStore = DemoDb & {
  /** 겹치면 고치고(준 칸만) 없으면 넣는다. on은 겹침 열쇠(null이면 규칙의 conflict → key), ignore면 겹친 줄은 건드리지 않는다. 넣거나 고친 줄을 준다 */
  upsert(table: string, rows: readonly Row[], how: { on: readonly string[] | null; ignore: boolean }): Row[]
}

type Table = {
  /** 줄 자리 → 줄. 처음 줄의 자리는 열쇠 값, 넣은 줄의 자리는 n:<차례> */
  rows: Map<string, Row>
  /** 적어 둘 것: 자리 → 바뀐 줄(null = 지움) */
  changed: Record<string, Row | null>
  next: number
}

let lastStamp = 0
/** 지금 시각(DB 모양, 마이크로초). 부를 때마다 앞선 값보다 크다 → 읽은 때의 updated_at으로 잠그는 화면이 그대로 돈다 */
function now(): string {
  lastStamp = Math.max(lastStamp + 1, Date.now() * 1000)
  return `${new Date(Math.floor(lastStamp / 1000)).toISOString().slice(0, -1)}${String(lastStamp % 1000).padStart(3, '0')}+00:00`
}

const copy = (row: Row): Row => JSON.parse(JSON.stringify(row)) as Row
const isRow = (x: unknown): x is Row => typeof x === 'object' && x !== null && !Array.isArray(x)

/** 그 칸들의 값. 하나라도 비면 null(DB의 unique는 빈 값끼리 겹치지 않는다) */
function valueKey(row: Row, columns: readonly string[]): string | null {
  const values = columns.map((column) => row[column] ?? null)
  return values.includes(null) ? null : JSON.stringify(values)
}

export function createStore(parts: {
  world: DemoWorld
  tables: ReadonlyMap<string, () => Row[]>
  rules: Record<string, TableRule>
  keeper: Keeper
}): DemoStore {
  const { world, keeper } = parts
  const opened = new Map<string, Table>()
  /** 표가 아닌 작은 값 */
  const small = new Map<string, unknown>()
  const ruleOf = (table: string): TableRule => parts.rules[table] ?? {}
  const keyOf = (table: string) => ruleOf(table).key ?? ['id']

  function open(table: string): Table {
    const known = opened.get(table)
    if (known) return known
    const made: Table = { rows: new Map(), changed: {}, next: 0 }
    const key = keyOf(table)
    for (const [i, given] of (parts.tables.get(table)?.() ?? []).entries()) {
      const row = { hospital_id: DEMO_HOSPITAL.id, ...given }
      const slot = valueKey(row, key) ?? `#${i}`
      if (made.rows.has(slot)) throw new Error(`체험 표 ${table}: 처음 줄의 열쇠가 겹쳐요 ${slot}`)
      made.rows.set(slot, Object.freeze(row))
    }
    const saved = keeper.read(table)
    for (const [slot, row] of Object.entries(isRow(saved) ? saved : {})) {
      const added = slot.startsWith('n:')
      if (!added && !made.rows.has(slot)) continue
      if (row === null) made.rows.delete(slot)
      else if (isRow(row)) made.rows.set(slot, Object.freeze(row))
      else continue
      made.changed[slot] = row
      if (added) made.next = Math.max(made.next, Number(slot.slice(2)) + 1)
    }
    opened.set(table, made)
    return made
  }

  /** 트리거(before)와 겹침을 먼저 보고(하나라도 걸리면 아무것도 안 바꿈) 줄들을 바꾼 뒤 after를 부른다 */
  function commit(name: string, given: ReadonlyMap<string, Row>): Row[] {
    const table = open(name)
    const { conflict, unique = [], before, after } = ruleOf(name)
    const changes = before ? new Map([...given].map(([slot, row]) => [slot, before(row, table.rows.get(slot) ?? null, store, world)])) : given
    for (const columns of [keyOf(name), ...(conflict ? [conflict] : []), ...unique]) {
      const taken = new Set<string>()
      for (const [slot, row] of table.rows) {
        const value = changes.has(slot) ? null : valueKey(row, columns)
        if (value !== null) taken.add(value)
      }
      for (const row of changes.values()) {
        const value = valueKey(row, columns)
        if (value !== null && taken.has(value)) throw new DemoError('23505', `duplicate key value violates unique constraint "${name}_${columns.join('_')}"`)
        if (value !== null) taken.add(value)
      }
    }
    const olds = after ? [...changes.keys()].map((slot) => table.rows.get(slot) ?? null) : []
    for (const [slot, row] of changes) {
      Object.freeze(row)
      table.rows.set(slot, row)
      table.changed[slot] = row
    }
    if (changes.size > 0) keeper.write(name, table.changed)
    const rows = [...changes.values()]
    if (after) rows.forEach((row, i) => after({ now: row, old: olds[i] }, store, world))
    return rows
  }

  const filled = (table: string, row: Row): Row => {
    const at = now()
    return { id: crypto.randomUUID(), hospital_id: DEMO_HOSPITAL.id, created_at: at, updated_at: at, ...ruleOf(table).defaults?.(world), ...row }
  }
  const patched = (table: string, row: Row, patch: Row): Row => {
    const at = now()
    const stamps = [...('updated_at' in row ? ['updated_at'] : []), ...(ruleOf(table).touch ?? [])]
    return { ...row, ...Object.fromEntries(stamps.map((column) => [column, at])), ...patch }
  }
  const slotFor = (table: Table) => `n:${table.next++}`

  const store: DemoStore = {
    rows: (name) => [...open(name).rows.values()],

    insert(name, rows) {
      const table = open(name)
      return commit(name, new Map(rows.map((row) => [slotFor(table), filled(name, copy(row))])))
    },

    update(name, match, patch) {
      const clean = copy(patch)
      const hits = [...open(name).rows].filter(([, row]) => match(row))
      return commit(name, new Map(hits.map(([slot, row]) => [slot, patched(name, row, clean)])))
    },

    upsert(name, rows, { on, ignore }) {
      const table = open(name)
      const columns = on ?? ruleOf(name).conflict ?? keyOf(name)
      const index = new Map<string, string>()
      for (const [slot, row] of table.rows) {
        const value = valueKey(row, columns)
        if (value !== null) index.set(value, slot)
      }
      const changes = new Map<string, Row>()
      for (const given of rows) {
        const row = copy(given)
        const fresh = filled(name, row)
        const value = valueKey(fresh, columns)
        const slot = value === null ? undefined : index.get(value)
        if (slot === undefined) {
          const added = slotFor(table)
          if (value !== null) index.set(value, added)
          changes.set(added, fresh)
        } else if (!ignore) {
          changes.set(slot, patched(name, changes.get(slot) ?? (table.rows.get(slot) as Row), row))
        }
      }
      return commit(name, changes)
    },

    remove(name, match) {
      const table = open(name)
      const hits = [...table.rows].filter(([, row]) => match(row))
      if (hits.length === 0) return []
      const { cascade = [], restrict = [], after } = ruleOf(name)
      // 지운 줄의 id(없으면 첫 열쇠 칸)를 가리키는 줄들
      const ids = new Set(hits.map(([, row]) => row.id ?? row[keyOf(name)[0]]))
      for (const { table: user, column } of restrict) {
        if (store.rows(user).some((row) => ids.has(row[column]))) throw new DemoError('23503', `update or delete on table "${name}" violates foreign key constraint on table "${user}"`)
      }
      for (const [slot] of hits) {
        table.rows.delete(slot)
        if (slot.startsWith('n:')) delete table.changed[slot]
        else table.changed[slot] = null
      }
      keeper.write(name, table.changed)
      for (const { table: child, column } of cascade) store.remove(child, (row) => ids.has(row[column]))
      if (after) for (const [, row] of hits) after({ now: null, old: row }, store, world)
      return hits.map(([, row]) => row)
    },

    get(name) {
      if (!small.has(name)) small.set(name, keeper.read(`=${name}`))
      return small.get(name)
    },
    set(name, value) {
      small.set(name, value)
      keeper.write(`=${name}`, value)
    },
  }
  return store
}
