import { compareYmd } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { Cell, Grid } from '@/types/parse'
import type { UisRefuseCode } from '@/types/uisarang'
import type { PaidRow, UisMergeRead, Ymd } from '@/types/uisMerge'
import { bodyRows, dayOf, findRoles, numberOf, squash, textOf, won, type RoleHit } from './cells'

// 환자별 수납(일일수입통계 아래쪽 표) 읽기(specs/uis-merge design.md §2-2 · §2-3, REQ-11104) [환자 자료 구역].
// 줄마다 차트번호 · 날 · 보험구분 · 금액만 읽는다 — 수진자명 · 그 밖 칸은 보지 않는다. 같은 (차트, 날)은 금액 칸마다 더한다

export type PaidRole =
  | 'chart'
  | 'total'
  | 'day'
  | 'insurance'
  | 'covered'
  | 'insurer'
  | 'copay'
  | 'noncovered'
  | 'paid'
  | 'cash'
  | 'card'
  | 'cashReceipt'

/** 머리 칸(design.md §2-2 표): 역할 → 이름 후보 · 꼭 있는 역할 · 없어야 하는 칸. TASK-11이 합치기 모드 종류 표에 넣는다 */
export const PAID_HEAD: {
  roles: Readonly<Record<PaidRole, readonly string[]>>
  need: readonly PaidRole[]
  not: readonly string[]
} = {
  roles: {
    chart: ['차트번호'],
    total: ['총진료비'],
    day: ['일자', '수납일', '내원일', '진료일', '날짜'],
    insurance: ['보험구분'],
    covered: ['급여총액'],
    insurer: ['청구액'],
    copay: ['본인부담금'],
    noncovered: ['비급여'],
    paid: ['진료수납액'],
    cash: ['현금수납액'],
    card: ['카드수납액'],
    cashReceipt: ['현금영수증수납액'],
  },
  need: ['chart', 'total'],
  not: [],
}

/** 금액 칸(총진료비 빼고 — 총진료비는 꼭 있음) */
const MONEY = ['covered', 'insurer', 'copay', 'noncovered', 'paid', 'cash', 'card', 'cashReceipt'] as const satisfies readonly (keyof PaidRow & PaidRole)[]
type Money = (typeof MONEY)[number]

/** 건너뛰는 줄의 글자(빈칸을 뺀 칸 글자) */
const SUM_TEXTS = new Set(['합계', '소계'])

export type PaidRead = Extract<UisMergeRead, { kind: 'paid' }>
/** 읽기 답. row = 받지 않은 줄(readGrid가 빈 줄을 뺀 위에서의 차례, 1부터) · columns = 한 역할에 겹친 머리 칸 이름 */
export type PaidBody = { ok: true; value: PaidRead } | { ok: false; code: UisRefuseCode; row?: number; columns?: string[] }

const refuse = (code: UisRefuseCode): PaidBody => ({ ok: false, code })
const badRow = (row: number): PaidBody => ({ ok: false, code: 'E-UIS-ROW', row })

/** 차트번호: 글자는 앞뒤 빈칸만 뺌(앞 0 지킴), 숫자 칸은 0 이상 정수 글자. '' = 빈 칸, null = 못 읽음 */
function chartOf(cell: Cell | undefined): string | null {
  if (typeof cell === 'number') return Number.isSafeInteger(cell) && cell >= 0 ? String(cell) : null
  return textOf(cell)
}

/** 금액 칸: 원 미만 버림. 빈칸 = null, 못 읽음 · 안전한 정수 밖 = undefined */
function moneyOf(cell: Cell | undefined): number | null | undefined {
  const value = numberOf(cell)
  if (value === null) return null
  if (!Number.isFinite(value)) return undefined
  const n = won(value)
  return Number.isSafeInteger(n) ? n : undefined
}

const addMoney = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : a + b)

/** 같은 (차트, 날) 줄을 금액 칸마다 더해 한 줄로(보험구분은 첫 줄) */
export function mergePaidRows(rows: readonly PaidRow[]): PaidRow[] {
  const merged = new Map<string, PaidRow>()
  for (const row of rows) {
    const key = JSON.stringify([row.chart, row.day])
    const before = merged.get(key)
    if (before === undefined) {
      merged.set(key, { ...row })
      continue
    }
    before.total += row.total
    for (const k of MONEY) before[k] = addMoney(before[k], row[k])
  }
  return [...merged.values()]
}

/**
 * 환자별 수납 표 → (차트, 날)마다 한 줄(AC-11104.1~4). at = 머리 줄 차례(0부터), span = 위 꼬리 기간 글(없으면 null), today = 한국 날짜.
 * 날 칸이 없으면 span이 하루일 때만 그 날(아니면 E-UIS-DATE). 덮는 날은 span이 있으면 span, 없으면 줄 날짜 처음~끝(줄도 없으면 E-UIS-DATE).
 * span 밖 날짜 줄 · 못 읽는 날 · 못 읽는 금액 · 빈 총진료비는 그 줄 E-UIS-ROW, 덮는 날 끝이 오늘 뒤면 E-UIS-FUTURE.
 * 합계 · 소계 줄 · 차트번호가 빈 줄 · 되풀이 머리 줄은 건너뛴다. 한 역할에 칸이 둘이면 E-UIS-KIND
 */
export function readPaid(grid: Grid, at: number, span: DateRange | null, today: Ymd): PaidBody {
  const header = grid[at] ?? []
  const roles = findRoles(header, PAID_HEAD.roles)
  const twice = (Object.keys(roles) as PaidRole[]).filter((role) => roles[role] === 'twice')
  if (twice.length > 0) {
    const names = new Set(twice.flatMap((role) => PAID_HEAD.roles[role].map((name) => squash(name))))
    return { ok: false, code: 'E-UIS-KIND', columns: header.map(squash).filter((name) => names.has(name)) }
  }
  const col = roles as Record<PaidRole, Exclude<RoleHit, 'twice'>>
  const { chart: chartAt, total: totalAt, day: dayAt, insurance: insuranceAt } = col
  if (chartAt === null || totalAt === null) return refuse('E-UIS-KIND')
  if (dayAt === null && (span === null || span.from !== span.to)) return refuse('E-UIS-DATE')
  if (span !== null && compareYmd(span.to, today) > 0) return refuse('E-UIS-FUTURE')

  const squashed = header.map(squash)
  const merged = new Map<string, PaidRow>()
  let first: Ymd | null = null
  let last: Ymd | null = null
  for (const { row, n } of bodyRows({ grid, at, header: squashed, col: {} })) {
    const marks = [row[0], row[chartAt], dayAt === null ? null : row[dayAt], insuranceAt === null ? null : row[insuranceAt]]
    if (marks.some((cell) => SUM_TEXTS.has(squash(cell)))) continue
    const chartCell = row[chartAt]
    if (squash(chartCell) === '' || squash(chartCell) === squashed[chartAt]) continue // 차트번호가 빈 줄 · 일부만 되풀이된 머리 줄
    const chart = chartOf(chartCell)
    if (chart === null) return badRow(n)

    const day = dayAt === null ? span!.from : dayOf(row[dayAt])
    if (day === null) return badRow(n)
    if (span !== null && (compareYmd(day, span.from) < 0 || compareYmd(day, span.to) > 0)) return badRow(n)

    const total = moneyOf(row[totalAt])
    if (total === null || total === undefined) return badRow(n)
    const money = {} as Record<Money, number | null>
    for (const key of MONEY) {
      const c = col[key]
      const value = c === null ? null : moneyOf(row[c])
      if (value === undefined) return badRow(n)
      money[key] = value
    }

    const key = JSON.stringify([chart, day])
    const before = merged.get(key)
    if (before === undefined) {
      const insurance = insuranceAt === null ? '' : textOf(row[insuranceAt])
      merged.set(key, { chart, day, insurance: insurance === '' ? null : insurance, total, ...money })
    } else {
      const sum: PaidRow = { ...before, total: before.total + total }
      for (const k of MONEY) sum[k] = addMoney(before[k], money[k])
      if (![sum.total, ...MONEY.map((k) => sum[k])].every((v) => v === null || Number.isSafeInteger(v))) return badRow(n)
      merged.set(key, sum)
    }
    if (first === null || compareYmd(day, first) < 0) first = day
    if (last === null || compareYmd(day, last) > 0) last = day
  }

  const covered = span ?? (first !== null && last !== null ? { from: first, to: last } : null)
  if (covered === null) return refuse('E-UIS-DATE')
  if (compareYmd(covered.to, today) > 0) return refuse('E-UIS-FUTURE')
  return { ok: true, value: { kind: 'paid', covered: { from: covered.from, to: covered.to }, rows: [...merged.values()] } }
}
