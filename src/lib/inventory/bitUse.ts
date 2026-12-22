import { addDays, addMonths, compareYmd, diffDays, eachDay, monthOf, monthRange, todayInKorea, weekStartOf } from '@/lib/analytics/dates'

// 재고 비트 처방 셈 (spec inv-bit-out REQ-17704 · REQ-17705, design.md §5-1). 순수 함수만 — 네트워크 · React · supabase를 쓰지 않는다.
// 비트 처방 = 날 · 처방 코드마다 총투여량(1회 양 × 횟수 × 일수, 원외처방 0)이다. 읽기는 lib/storage/inventoryBit.ts가 한다.
// 이어진 물품 = 비트 코드가 있고 숨기지 않은 물품. 코드는 앞뒤 공백을 떼고 대문자로 견준다.
// 남았을 수량 = 지금 수량 − 마지막 세기 날 다음 날 ~ 마지막 올라온 날의 총투여량(버림, 0 아래면 0).
// 소모량 = 마지막 올라온 날로 끝나는 일 14 · 주 8(월~일) · 월 6 칸, 칸 날 가운데 올라오지 않은 날이 있으면 그 칸은 모른다(null).
// 입력 타입은 필요한 칸만 적는다(src/types/inventory.ts InvItem과 칸 이름이 같다)

export type BitUseRow = { day: string; code: string; qty: number }
/** days = 총투여량이 올라온 날(sales_days.day_qty), rows = 이어진 물품 코드의 날마다 총투여량 */
export type BitUse = {
  days: string[]
  rows: BitUseRow[]
  /**
   * 이 PC의 의사랑 자료로 만든 것만(spec uis-helper AC-18115.5, uisUse.ts). 비트에는 없다.
   * 날마다 저절로 올라오는 비트와 달리 빠진 날이 흔해, 모르는 날이 끼면 0이나 모자란 합이 아니라 모름(null)이다.
   * blanks = 코드 → days 가운데 그 코드만 모르는 날
   */
  local?: { today: string; blanks: ReadonlyMap<string, ReadonlySet<string>> }
}
export type BitSpan = { from: string; to: string }

/** inventory_bit_use · inventory_bit_days가 한 번에 받는 날 수 한도 */
export const BIT_READ_DAYS = 400

type LinkItem = { bitCode: string | null; hidden: boolean }
type OutItem = LinkItem & { id: string; lastCountedAt: string | null }

// 소수 더하기 오차(0.1 + 0.2)를 남기지 않는다. 총투여량은 소수 셋째 자리까지 오므로 여섯째 자리에서 맞춰도 값이 바뀌지 않는다
const tidy = (n: number) => Math.round(n * 1e6) / 1e6
const EPSILON = 1e-9

export const codeKey = (code: string) => code.trim().toUpperCase()

export const isLinked = (item: LinkItem) => !item.hidden && item.bitCode !== null && codeKey(item.bitCode) !== ''

/** 받은 날 가운데 가장 늦은 날(없으면 null) */
export function lastUp(days: readonly string[]): string | null {
  return days.reduce<string | null>((latest, day) => (latest === null || compareYmd(day, latest) > 0 ? day : latest), null)
}

/** 마지막 세기 날 = last_counted_at의 한국 날짜. 없거나 못 읽으면 null */
export function countDayOf(lastCountedAt: string | null): string | null {
  if (lastCountedAt === null) return null
  const time = Date.parse(lastCountedAt)
  return Number.isNaN(time) ? null : todayInKorea(new Date(time))
}

/** 코드 → 날 → 총투여량 합 */
function byCode(rows: readonly BitUseRow[]): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>()
  for (const row of rows) {
    const key = codeKey(row.code)
    const days = out.get(key) ?? new Map<string, number>()
    days.set(row.day, (days.get(row.day) ?? 0) + row.qty)
    out.set(key, days)
  }
  return out
}

/** 그 코드의 (after, until] 날 합. after가 null이면 처음부터 */
function sumAfter(days: ReadonlyMap<string, number> | undefined, after: string | null, until: string): number {
  let sum = 0
  for (const [day, qty] of days ?? []) {
    if ((after === null || compareYmd(day, after) > 0) && compareYmd(day, until) <= 0) sum += qty
  }
  return tidy(sum)
}

/** 그 코드의 [from, to] 날 합 */
const sumWithin = (days: ReadonlyMap<string, number> | undefined, span: BitSpan) => sumAfter(days, addDays(span.from, -1), span.to)

/** [from, to]에 그 코드의 양을 모르는 날이 있나 */
function hasBlank(use: BitUse, up: ReadonlySet<string>, code: string, span: BitSpan): boolean {
  const own = use.local?.blanks.get(code)
  return eachDay(span).some((day) => !up.has(day) || own?.has(day) === true)
}

/** 의사랑: 센 다음 날부터 하루도 빠짐없이 알 때만 합. 그 뒤 자료가 아직 없으면 어제 · 오늘 센 것만 0 */
function localOut(use: BitUse, today: string, code: string, counted: string, until: string | null): number | null {
  if (until === null || compareYmd(until, counted) <= 0) return compareYmd(counted, addDays(today, -1)) >= 0 ? 0 : null
  if (hasBlank(use, new Set(use.days), code, { from: addDays(counted, 1), to: until })) return null
  return sumAfter(byCode(use.rows).get(code), counted, until)
}

/**
 * 물품 하나의 비트 처방: 마지막 세기 날 다음 날 ~ until(마지막 올라온 날)의 그 코드 총투여량 합.
 * 이어지지 않았거나 세기 날이 없으면 null, until이 없거나 세기 날보다 앞이면 0
 */
export function bitOut(item: Omit<OutItem, 'id'>, use: BitUse, until: string | null): number | null {
  if (!isLinked(item)) return null
  const counted = countDayOf(item.lastCountedAt)
  if (counted === null) return null
  if (use.local !== undefined) return localOut(use, use.local.today, codeKey(item.bitCode ?? ''), counted, until)
  if (until === null || compareYmd(until, counted) <= 0) return 0
  return sumAfter(byCode(use.rows).get(codeKey(item.bitCode ?? '')), counted, until)
}

/** 남았을 수량: 비트 처방이 있으면 지금 수량 − 비트 처방을 버림(0 아래면 0), 없으면 지금 수량 그대로 */
export function leftQty(qty: number, out: number | null): number {
  return out === null ? qty : Math.max(0, Math.floor(qty - out + EPSILON))
}

/** 수량만 남았을 수량으로 바꾼 사본(inventoryAlerts에 넘긴다) */
export function withLeft<T extends { id: string; qty: number }>(items: readonly T[], outs: ReadonlyMap<string, number | null>): T[] {
  return items.map((item) => ({ ...item, qty: leftQty(item.qty, outs.get(item.id) ?? null) }))
}

/**
 * 목록 · 챙길 것 · 세기가 읽는 기간: 이어진 물품의 가장 이른 마지막 세기 날 다음 날 ~ 오늘.
 * 400일 넘으면 오늘에서 399일 앞부터, 센 물품이 없으면 그 400일, 다음 날이 오늘 뒤면 오늘만. 이어진 물품이 없으면 null(읽지 않음)
 */
export function listRange(items: readonly Omit<OutItem, 'id'>[], today: string): BitSpan | null {
  const linked = items.filter(isLinked)
  if (linked.length === 0) return null
  const oldest = addDays(today, -(BIT_READ_DAYS - 1))
  const counted = linked.flatMap((item) => countDayOf(item.lastCountedAt) ?? [])
  const earliest = counted.reduce<string | null>((first, day) => (first === null || compareYmd(day, first) < 0 ? day : first), null)
  let from = earliest === null ? oldest : addDays(earliest, 1)
  if (compareYmd(from, oldest) < 0) from = oldest
  if (compareYmd(from, today) > 0) from = today
  return { from, to: today }
}

/** 마지막 올라온 날과 물품마다 비트 처방(물품 id → 수 | null). 못 읽었으면 날 없음 · 모두 null */
export type BitOuts = { lastUp: string | null; outs: Map<string, number | null> }

/** upDays = 올라온 날 목록(400일). use는 가장 이른 세기 다음 날부터라, 방금 다 셌으면 그 안에 올라온 날이 없을 수 있다 */
export function itemOuts(items: readonly OutItem[], use: BitUse | 'failed', upDays: readonly string[] = use === 'failed' ? [] : use.days): BitOuts {
  if (use === 'failed') return { lastUp: null, outs: new Map(items.map((item) => [item.id, null])) }
  const until = lastUp(upDays)
  return { lastUp: until, outs: new Map(items.map((item) => [item.id, bitOut(item, use, until)])) }
}

// ── 달별 ────────────────────────────────────────────────

type Interval = { itemId: string; from: string; to: string; month: string }

/**
 * 달별 비트 처방: 그 물품 쓴 양 기간(usageIntervals) 가운데 그 달에 끝난 것들의 (지난 세기 날, 이번 세기 날] 총투여량 합.
 * 이어지지 않았거나 그 달에 끝난 기간이 없으면 null, 그 기간에 올라오지 않은 날이 있으면 null
 */
export function monthRx(item: LinkItem & { id: string }, intervals: readonly Interval[], month: string, use: BitUse): number | null {
  if (!isLinked(item)) return null
  const mine = intervals.filter((iv) => iv.itemId === item.id && iv.month === month)
  if (mine.length === 0) return null
  const up = new Set(use.days)
  const code = codeKey(item.bitCode ?? '')
  const days = byCode(use.rows).get(code)
  let sum = 0
  for (const iv of mine) {
    const span = { from: addDays(iv.from, 1), to: iv.to }
    if (hasBlank(use, up, code, span)) return null
    sum += sumWithin(days, span)
  }
  return tidy(sum)
}

/** ▲: 쓴 양이 처방보다 1 이상 많을 때만. 차이가 처방의 10% 이상이면 warn(노란 글) */
export function rxGap(used: number | null, rx: number | null): { diff: number; warn: boolean } | null {
  if (used === null || rx === null) return null
  const diff = tidy(used - rx)
  if (diff + EPSILON < 1) return null
  return { diff, warn: diff + EPSILON >= rx * 0.1 }
}

// ── 소모량 ───────────────────────────────────────────────

export type PeriodUnit = 'day' | 'week' | 'month'
const COLS: Record<PeriodUnit, number> = { day: 14, week: 8, month: 6 }

/**
 * 칸들: back = 0이면 마지막 올라온 날로 끝나는 최근 기간(끝 주 · 끝 달은 마지막 올라온 날까지),
 * back = n이면 같은 길이만큼 n번 앞(끝 주 · 끝 달도 다 찬 기간)
 */
export function periodCols(unit: PeriodUnit, up: string, back: number): BitSpan[] {
  const n = COLS[unit]
  const index = Array.from({ length: n }, (_, i) => i - (n - 1) - back * n) // 마지막 칸이 0, 그 앞이 −1 …
  if (unit === 'day') return index.map((k) => ({ from: addDays(up, k), to: addDays(up, k) }))
  if (unit === 'week') {
    const start = weekStartOf(up)
    return index.map((k) => {
      const from = addDays(start, k * 7)
      return { from, to: k === 0 ? up : addDays(from, 6) }
    })
  }
  const month = monthOf(up)
  return index.map((k) => {
    const range = monthRange(addMonths(month, k))
    return { from: range.from, to: k === 0 ? up : range.to }
  })
}

/** 바로 앞 같은 길이 기간: 보이는 날 수만큼 첫 칸 바로 앞 */
export function prevSpan(cols: readonly BitSpan[]): BitSpan {
  const first = cols[0]!.from
  const span = diffDays(first, cols[cols.length - 1]!.to) + 1
  return { from: addDays(first, -span), to: addDays(first, -1) }
}

/** 읽을 기간 = 앞 기간 첫날 ~ 보이는 끝 날 */
export function readSpan(cols: readonly BitSpan[]): BitSpan {
  return { from: prevSpan(cols).from, to: cols[cols.length - 1]!.to }
}

/** values = 칸마다 합(모르는 칸 null), total = 아는 칸 합, max = 아는 칸 가운데 가장 큰 값(0 이상), prev = 앞 기간 합(의사랑은 모르는 날이 있으면 null) */
export type PeriodRow<T> = { item: T; values: (number | null)[]; total: number; max: number; prev: number | null }
export type PeriodTable<T> = { missing: boolean[]; prevMissing: boolean; rows: PeriodRow<T>[] }

/** 물품(이어진 물품, 받은 차례)마다 칸 값. 칸 날 가운데 올라오지 않은 날이 있으면 그 칸은 모두 null */
export function periodTable<T extends LinkItem>(items: readonly T[], use: BitUse, cols: readonly BitSpan[]): PeriodTable<T> {
  const up = new Set(use.days)
  const unknown = (span: BitSpan) => eachDay(span).some((day) => !up.has(day))
  const missing = cols.map(unknown)
  const prev = prevSpan(cols)
  const codes = byCode(use.rows)
  const rows = items.map((item) => {
    const code = codeKey(item.bitCode ?? '')
    const days = codes.get(code)
    const values = cols.map((span) => (hasBlank(use, up, code, span) ? null : sumWithin(days, span)))
    const before = use.local !== undefined && hasBlank(use, up, code, prev) ? null : sumWithin(days, prev)
    const known = values.filter((v): v is number => v !== null)
    return { item, values, total: tidy(known.reduce((a, b) => a + b, 0)), max: Math.max(0, ...known), prev: before }
  })
  return { missing, prevMissing: unknown(prev), rows }
}

export type PeriodCards<T> = {
  /** 합계가 가장 큰 물품(같으면 앞 줄), 모두 0이면 null */
  top: { item: T; total: number } | null
  /** 는 양 ÷ max(앞 기간 양, 3)이 가장 큰 물품. 는 것이 없으면 null, 앞 기간에 빠진 날이 있으면 'missing' */
  rise: { item: T; diff: number; prev: number } | null | 'missing'
}

export function periodCards<T>(table: Pick<PeriodTable<T>, 'prevMissing' | 'rows'>): PeriodCards<T> {
  let top: PeriodCards<T>['top'] = null
  for (const row of table.rows) if (row.total > (top?.total ?? 0)) top = { item: row.item, total: row.total }
  if (table.prevMissing) return { top, rise: 'missing' }
  let rise: { item: T; diff: number; prev: number; score: number } | null = null
  for (const { item, total, prev } of table.rows) {
    if (prev === null) continue
    const diff = tidy(total - prev)
    if (diff <= 0) continue
    const score = diff / Math.max(prev, 3)
    if (rise === null || score > rise.score) rise = { item, diff, prev, score }
  }
  return { top, rise: rise === null ? null : { item: rise.item, diff: rise.diff, prev: rise.prev } }
}

/** 이어진 물품 수와 이어지지 않은 숨기지 않은 물품 수 */
export function linkCounts(items: readonly LinkItem[]): { linked: number; rest: number } {
  const shown = items.filter((item) => !item.hidden)
  const linked = shown.filter(isLinked).length
  return { linked, rest: shown.length - linked }
}

// ── 숫자 글 ──────────────────────────────────────────────

const MINUS = '\u2212'

/** 총투여량 글: 소수 둘째 자리까지(버림), 끝 0은 떼고, 천 단위 쉼표. 음수는 U+2212 */
export function formatQty(n: number): string {
  const cut = Math.trunc(Math.abs(n) * 100 + 1e-6) / 100
  const [whole, fraction] = cut.toFixed(2).split('.') as [string, string]
  const digits = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const tail = fraction.replace(/0+$/, '')
  const text = tail === '' ? digits : `${digits}.${tail}`
  return n < 0 && cut > 0 ? `${MINUS}${text}` : text
}
