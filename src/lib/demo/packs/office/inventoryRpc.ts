import { addDays, isYmd } from '@/lib/analytics/dates'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, DemoWorld, Row } from '../../types'

// 재고의 저장 함수 다섯(supabase/migrations/20261121100000_inventory.sql) · 물품 지우기 둘과 표 규칙. 틀린 값은 아무것도 바꾸기 전에 막는다

const QTY_MAX = 1_000_000
const bad = (what: string): never => {
  throw new DemoError('22023', `bad inventory ${what}`)
}
const whole = (value: unknown, from: number, to: number): value is number => Number.isInteger(value) && (value as number) >= from && (value as number) <= to
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const day = (value: unknown): value is string => typeof value === 'string' && isYmd(value)

function listOf(value: unknown, max: number, db: DemoDb, what: string): Row[] {
  const known = new Set(db.rows('inventory_items').map((item) => item.id))
  if (!Array.isArray(value) || value.length < 1 || value.length > max || !value.every((line) => isRow(line) && known.has(line.item_id))) return bad(what)
  return value as Row[]
}

function saveCount(args: Row, db: DemoDb, w: DemoWorld): number {
  const { p_day: on } = args
  const lines = listOf(args.p_lines, 1_000, db, 'count')
  const latest = db.rows('inventory_counts').reduce((max, row) => (String(row.counted_on) > max ? String(row.counted_on) : max), '')
  if (!day(on) || on > w.today || on < latest) return bad('count')
  if (new Set(lines.map((line) => line.item_id)).size !== lines.length) return bad('count')
  for (const line of lines) {
    if (!(line.qty == null || whole(line.qty, 0, QTY_MAX)) || !(line.expiry == null || day(line.expiry))) return bad('count')
  }
  const counted = lines.filter((line) => line.qty != null)
  let count: Row | undefined
  let stamp = ''
  if (counted.length > 0) {
    count = db.rows('inventory_counts').find((row) => row.counted_on === on) ?? db.insert('inventory_counts', [{ counted_on: on }])[0]!
    const ids = new Set(counted.map((line) => line.item_id))
    db.remove('inventory_count_lines', (row) => row.count_id === count!.id && ids.has(row.item_id))
    const added = db.insert('inventory_count_lines', counted.map((line) => ({ count_id: count!.id, item_id: line.item_id, qty: line.qty })))
    stamp = String(added[0]!.saved_at)
  }
  for (const line of lines) {
    const patch: Row = {
      ...(line.qty != null ? { qty: line.qty, last_count_qty: line.qty, last_counted_at: stamp } : {}),
      ...('expiry' in line ? { expiry: line.expiry ?? null } : {}),
    }
    if (Object.keys(patch).length > 0) db.update('inventory_items', (item) => item.id === line.item_id, patch)
  }
  return counted.length
}

/** 입고 줄 검사: 수량 1~백만, 단가 · 금액은 0 이상 정수(단가는 비어도 된다) */
function receiptLines(args: Row, db: DemoDb, w: DemoWorld): Row[] {
  const lines = listOf(args.p_lines, 100, db, 'receipt')
  const vendor = args.p_vendor
  if (!day(args.p_day) || args.p_day > w.today) return bad('receipt')
  if (!(vendor == null || (typeof vendor === 'string' && vendor.trim() === vendor && vendor.length >= 1 && vendor.length <= 40))) return bad('receipt')
  for (const line of lines) {
    if (!whole(line.qty, 1, QTY_MAX) || !whole(line.amount, 0, 1_000_000_000) || !(line.unit_price == null || whole(line.unit_price, 0, 100_000_000))) return bad('receipt')
  }
  return lines
}

const sums = (lines: readonly Row[], sign: 1 | -1, into = new Map<unknown, number>()) => {
  for (const line of lines) into.set(line.item_id, (into.get(line.item_id) ?? 0) + sign * Number(line.qty))
  return into
}
const linesOf = (db: DemoDb, id: unknown) => db.rows('inventory_receipt_lines').filter((line) => line.receipt_id === id)
const putLines = (db: DemoDb, id: unknown, lines: readonly Row[]) =>
  db.insert('inventory_receipt_lines', lines.map((line) => ({ receipt_id: id, item_id: line.item_id, qty: line.qty, unit_price: line.unit_price ?? null, amount: line.amount })))

/** 단가 · 거래처는 입고에 적힌 것으로: 단가는 마지막으로 적힌 값, 거래처는 비어 있을 때만 */
function teach(db: DemoDb, lines: readonly Row[], vendor: unknown, more: (item: Row) => Row = () => ({})) {
  for (const id of new Set(lines.map((line) => line.item_id))) {
    const item = db.rows('inventory_items').find((row) => row.id === id)!
    const price = lines.filter((line) => line.item_id === id && line.unit_price != null).at(-1)?.unit_price
    db.update('inventory_items', (row) => row.id === id, { unit_price: price ?? item.unit_price, vendor: item.vendor ?? vendor ?? null, ...more(item) })
  }
}

/** 그 입고 뒤에 세지 않은 물품만 수량을 바꾼다(센 수량에는 이미 들어 있다) */
function shift(db: DemoDb, changes: ReadonlyMap<unknown, number>, savedAt: unknown) {
  for (const [id, change] of changes) {
    if (change === 0) continue
    const item = db.rows('inventory_items').find((row) => row.id === id)
    if (item && (item.last_counted_at == null || String(savedAt) > String(item.last_counted_at))) db.update('inventory_items', (row) => row.id === id, { qty: Number(item.qty) + change })
  }
}
const receiptOf = (db: DemoDb, id: unknown): Row => db.rows('inventory_receipts').find((row) => row.id === id) ?? bad('receipt')

// 물품 지우기(specs/inv-item-delete, supabase/migrations/20261222150000_inv_item_delete.sql). 치료 재료 = 수입지출 재료 표의 src 'inv'
const DELETE_MAX = 5_000
const useOf = (recipe: Row) => (Array.isArray(recipe.uses) ? recipe.uses.filter(isRow) : []).filter((use) => use.src === 'inv').map((use) => use.itemId)
function recordsOf(db: DemoDb, ids: ReadonlySet<unknown>): Row {
  const counts = db.rows('inventory_count_lines').filter((line) => ids.has(line.item_id))
  const receipts = db.rows('inventory_receipt_lines').filter((line) => ids.has(line.item_id))
  return {
    counts: new Set(counts.map((line) => line.count_id)).size,
    receipts: new Set(receipts.map((line) => line.receipt_id)).size,
    amount: receipts.reduce((sum, line) => sum + Number(line.amount), 0),
    cares: db.rows('cashbook_recipes').filter((recipe) => useOf(recipe).some((id) => ids.has(id))).length,
  }
}
const hasRecords = (records: Row) => Number(records.counts) + Number(records.receipts) + Number(records.cares) > 0

function deleteItems(args: Row, db: DemoDb): Row {
  const { p_ids: ids, p_mode: mode, p_seen: seen } = args
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > DELETE_MAX || (mode !== 'keep' && mode !== 'all') || (mode === 'all' && !isRow(seen))) return bad('delete')
  const mine = db.rows('inventory_items').map((item) => item.id).filter((id) => ids.includes(id))
  // 확인 창에서 말한 기록과 지금 기록이 다르면 아무것도 지우지 않는다
  const now = recordsOf(db, new Set(mine))
  if (mode === 'all' && mine.length > 0 && ['counts', 'receipts', 'amount'].some((key) => (seen as Row)[key] !== now[key])) return { changed: true }
  const kept = new Set(mode === 'keep' ? mine.filter((id) => hasRecords(recordsOf(db, new Set([id])))) : [])
  const gone = new Set(mine.filter((id) => !kept.has(id)))
  const photos: unknown[] = []
  db.update('inventory_items', (item) => kept.has(item.id), { hidden: true })
  if (mode === 'all') {
    // 줄을 지운 뒤 줄이 하나도 안 남은 세기 날 · 입고만 지운다
    const emptied = (lines: string, column: string) => {
      const touched = new Set(db.rows(lines).filter((line) => gone.has(line.item_id)).map((line) => line[column]))
      db.remove(lines, (line) => gone.has(line.item_id))
      const left = new Set(db.rows(lines).map((line) => line[column]))
      return (row: Row) => touched.has(row.id) && !left.has(row.id)
    }
    db.remove('inventory_counts', emptied('inventory_count_lines', 'count_id'))
    const noLines = emptied('inventory_receipt_lines', 'receipt_id')
    photos.push(...db.rows('inventory_receipts').filter(noLines).map((row) => row.photo_path).filter((path) => path != null))
    db.remove('inventory_receipts', noLines)
  }
  db.remove('inventory_aliases', (alias) => gone.has(alias.item_id))
  db.remove('inventory_items', (item) => gone.has(item.id))
  return { deleted: gone.size, hidden: kept.size, photos }
}

// 비트 처방 총투여량 읽기 둘(specs/inv-bit-out, supabase/migrations/20261221140000_inv_bit_out.sql). 올라온 날 = 체험 첫날 ~ 어제,
// 총투여량 = 그날 지어낸 진료의 처방 줄 양 × 일수(체험 처방에는 횟수가 없다)를 이어진 물품 코드(앞뒤 공백 떼고 대문자)마다 더한 것
const BIT_SPAN_MAX = 400
function bitDays(args: Row, w: DemoWorld): string[] {
  const { p_from: from, p_to: to } = args
  if (!day(from) || !day(to) || from > to || addDays(from, BIT_SPAN_MAX - 1) < to) return bad('bit span')
  const first = from < w.from ? w.from : from
  const yesterday = addDays(w.today, -1)
  const last = to > yesterday ? yesterday : to
  const days: string[] = []
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d)
  return days
}
const codeKey = (code: unknown) => String(code).trim().toUpperCase()

export const inventoryRpc: NonNullable<DemoPack['rpc']> = {
  save_inventory_count: saveCount,

  inventory_bit_days: (args, _db, w) => bitDays(args, w).map((d) => ({ day: d })),

  inventory_bit_use(args, db, w) {
    const codes = new Set(db.rows('inventory_items').filter((item) => item.bit_code != null).map((item) => codeKey(item.bit_code)))
    const rows: Row[] = []
    for (const d of bitDays(args, w)) {
      const sums = new Map<string, number>()
      for (const visit of w.visitsOn(d)) {
        for (const order of visit.orders) {
          const code = codeKey(order.code)
          if (codes.has(code)) sums.set(code, (sums.get(code) ?? 0) + order.qty * Math.max(order.days, 1))
        }
      }
      for (const [code, qty] of [...sums].sort(([a], [b]) => (a < b ? -1 : 1))) rows.push({ day: d, code, qty })
    }
    return rows
  },

  save_inventory_receipt(args, db, w) {
    const lines = receiptLines(args, db, w)
    const [receipt] = db.insert('inventory_receipts', [{ received_on: args.p_day, vendor: args.p_vendor ?? null, photo_path: args.p_photo_path ?? null }])
    putLines(db, receipt!.id, lines)
    const came = sums(lines, 1)
    teach(db, lines, args.p_vendor, (item) => ({ qty: Number(item.qty) + came.get(item.id)!, ordered_at: null }))
    return receipt!.id
  },

  update_inventory_receipt(args, db, w) {
    const receipt = receiptOf(db, args.p_id)
    const lines = receiptLines(args, db, w)
    const changes = sums(lines, 1, sums(linesOf(db, receipt.id), -1))
    shift(db, changes, receipt.created_at)
    teach(db, lines, args.p_vendor)
    db.remove('inventory_receipt_lines', (line) => line.receipt_id === receipt.id)
    putLines(db, receipt.id, lines)
    db.update('inventory_receipts', (row) => row.id === receipt.id, { received_on: args.p_day, vendor: args.p_vendor ?? null })
  },

  delete_inventory_receipt(args, db) {
    const receipt = receiptOf(db, args.p_id)
    shift(db, sums(linesOf(db, receipt.id), -1), receipt.created_at)
    db.remove('inventory_receipts', (row) => row.id === receipt.id)
    return receipt.photo_path ?? null
  },

  inventory_item_records(args, db) {
    const ids = [...new Set(Array.isArray(args.p_ids) ? (args.p_ids as unknown[]) : [])]
    return { items: ids.map((id) => ({ item_id: id, ...recordsOf(db, new Set([id])) })).filter(hasRecords), total: recordsOf(db, new Set(ids)) }
  },

  delete_inventory_items: deleteItems,

  set_inventory_order(args, db) {
    const ids = Array.isArray(args.p_ids) ? (args.p_ids as unknown[]) : []
    ids.forEach((id, sort_order) => db.update('inventory_items', (item) => item.id === id, { sort_order }))
  },
}

export const inventoryRules: NonNullable<DemoPack['rules']> = {
  inventory_categories: { unique: [['name']], defaults: () => ({ sort_order: 0 }), restrict: [{ table: 'inventory_items', column: 'category_id' }] },
  inventory_items: {
    unique: [['name'], ['bit_code']],
    defaults: () => ({ min_qty: null, qty: 0, last_count_qty: null, last_counted_at: null, expiry: null, vendor: null, unit_price: null, bit_code: null, sort_order: 0, hidden: false, ordered_at: null }),
  },
  inventory_counts: { unique: [['counted_on']], cascade: [{ table: 'inventory_count_lines', column: 'count_id' }] },
  inventory_count_lines: {
    key: ['count_id', 'item_id'],
    before: (row, old) => (old ? row : { ...row, saved_at: row.created_at }),
  },
  inventory_receipts: { cascade: [{ table: 'inventory_receipt_lines', column: 'receipt_id' }] },
  inventory_aliases: { key: ['hospital_id', 'alias'] },
}
