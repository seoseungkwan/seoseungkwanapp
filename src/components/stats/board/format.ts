import { truncatedOne } from '@/components/charts/format'
import type { BoardPeriod, Delta, Num, NumUnit, PeriodKind, RxPick, TableModel, Viz } from '@/types/statsBoard'
import type { BoardRxGroup } from './collect'
import { goalDayOf } from './goalDay'

// 카드 글자 모양 한 곳(stats-board REQ-10004, design.md §8, notes.md '말 규칙'). 카드 틀 · 그림 · 표 · 표 복사가 같이 쓴다.
// 보이는 숫자는 버린다(반올림 안 함, plan.md §5) — 부동소수 오차(0.29 × 100 = 28.999…)는 아주 작은 값을 더한 뒤 자른다.
// 빼기는 U+2212(−), 끝나지 않는 수(NaN · Infinity)는 '–'(AC-10004.7).
// 값 약속: Num · Delta · 그림 값은 이미 그 단위다 — '%' 23.5 = 23.5%, '만원' 12345 = 1억 2,345만원(원이 아니다)

export const MINUS = '−'
export const NONE = '–'
const EPSILON = 1e-9

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** 버린 숫자 글자. digits 1이면 소수 첫째 자리까지. 세 자리 쉼표, 빼기는 U+2212 */
export function fmtNumber(n: number, digits: 0 | 1 = 0): string {
  if (!Number.isFinite(n)) return NONE
  if (digits === 1) {
    const [int = '0', frac = '0'] = truncatedOne(n).split('.')
    const text = `${group(int)}.${frac}`
    return n < 0 && text !== '0.0' ? `${MINUS}${text}` : text
  }
  const whole = Math.trunc(Math.abs(n) + EPSILON)
  return n < 0 && whole > 0 ? `${MINUS}${group(String(whole))}` : group(String(whole))
}

/** 만 원 단위 값 → '1억 2,345' · '1억' · '3,456'(버림) */
export function fmtMan(n: number): string {
  if (!Number.isFinite(n)) return NONE
  const whole = Math.trunc(Math.abs(n) + EPSILON)
  const eok = Math.floor(whole / 10000)
  const man = whole % 10000
  const text = eok > 0 ? (man > 0 ? `${group(String(eok))}억 ${group(String(man))}` : `${group(String(eok))}억`) : group(String(man))
  return n < 0 && whole > 0 ? `${MINUS}${text}` : text
}

const WHOLE_UNITS: ReadonlySet<NumUnit> = new Set(['건', '명', '원', '만원', '회'])

/** 단위가 정하는 소수 자리: 비율은 첫째 자리, 건 · 명 · 원 · 회는 정수, 나머지(분 · 일 · 시간 · 단위 없음)는 소수가 있을 때만 */
export function autoDigits(value: number, unit: NumUnit): 0 | 1 {
  if (unit === '%') return 1
  if (WHOLE_UNITS.has(unit)) return 0
  return Math.trunc(Math.abs(value) * 10 + EPSILON) % 10 === 0 ? 0 : 1
}

function numberText(value: number, unit: NumUnit, digits: 0 | 1): string {
  return unit === '만원' ? fmtMan(value) : fmtNumber(value, digits)
}

/** 숫자 바로 뒤에 단위: '1,234건' · '1억 2,345만원' · '23.4%'. 끝나지 않는 수는 '–' */
export function fmtValue(value: number, unit: NumUnit, digits?: 0 | 1): string {
  if (!Number.isFinite(value)) return NONE
  return `${numberText(value, unit, digits ?? autoDigits(value, unit))}${unit}`
}

/** 아홉 글자 이상인 금액(100,601,065): 좁은 화면에서 한 단계 작게 쓴다(spec phone-text AC-21704.2) */
export const longNumber = (text: string) => text.length >= 9

/** 큰 숫자 칸: 숫자 글과 작은 단위를 나눠 준다 */
export function numParts(num: Num): { text: string; unit: string } {
  if (!Number.isFinite(num.value)) return { text: NONE, unit: '' }
  return { text: numberText(num.value, num.unit, num.digits), unit: num.unit }
}

/** 비율 변화 크기(AC-10034.6): 이번 값을 알면 '앞%→이번%', 모르면 변화 크기만(단위 없음) */
function rateSize(abs: number, now: number | null | undefined): string {
  if (typeof now !== 'number' || !Number.isFinite(now)) return truncatedOne(abs)
  const signed = (x: number) => (x < 0 && truncatedOne(x) !== '0.0' ? `${MINUS}${truncatedOne(x)}` : truncatedOne(x))
  return `${signed(now - abs)}%→${signed(now)}%`
}

export type DeltaView = { dir: 'up' | 'down' | 'flat'; tone: 'good' | 'bad' | 'flat'; arrow: '▲' | '▼' | '–'; text: string; sr: string }

const shownZero = (abs: number, digits: 0 | 1) => (digits === 1 ? Math.trunc(Math.abs(abs) * 10 + EPSILON) : Math.trunc(Math.abs(abs) + EPSILON)) === 0

/**
 * 변화 한 모양(AC-10004.3): '▲ 50명 +23.4%' · '▼ 50명 −23.4%' · 같으면 '– 0'.
 * 비율 카드(AC-10034.6, design.md §22)는 %p 대신 '▲ 앞%→이번%'(이번 = now, 앞 = now − 변화, 둘 다 소수 첫째 자리 아래 버림) · 같으면 '– 그대로',
 * 넘긴 now가 없으면(null · undefined) 변화에 실린 d.now를 쓰고(AC-10037.1), 둘 다 모르면 '▲ 2.1'(단위 없음).
 * 앞 값이 0이면(pct null) 비율을 쓰지 않는다. 좋아진 쪽 good · 나빠진 쪽 bad, 줄면 좋은 카드(better down)는 반대
 */
export function deltaView(d: Delta, now?: number | null): DeltaView | null {
  if (d === null || !Number.isFinite(d.abs)) return null
  const digits: 0 | 1 = d.rate ? 1 : d.unit === '만원' ? 0 : autoDigits(d.abs, d.unit)
  if (shownZero(d.abs, digits)) return { dir: 'flat', tone: 'flat', arrow: NONE, text: d.rate ? `${NONE} 그대로` : `${NONE} 0`, sr: '' }
  const up = d.abs > 0
  const size = d.rate ? rateSize(d.abs, now ?? d.now) : fmtValue(Math.abs(d.abs), d.unit, digits)
  const pct = !d.rate && d.pct !== null && Number.isFinite(d.pct) ? ` ${up ? '+' : MINUS}${truncatedOne(d.pct)}%` : ''
  const arrow = up ? '▲' : '▼'
  const good = up === (d.better === 'up')
  return { dir: up ? 'up' : 'down', tone: good ? 'good' : 'bad', arrow, text: `${arrow} ${size}${pct}`, sr: up ? '늘어남' : '줄어듦' }
}

export const deltaText = (d: Delta, now?: number | null): string => deltaView(d, now)?.text ?? ''

export type PctChange = { dir: 'up' | 'down' | 'flat'; arrow: '▲' | '▼' | ''; text: string }

/**
 * 비율 변화 한 칸(목록 · 표 칸, AC-10004.3): '+11.1%' · '−9.0%'(소수 첫째 자리 버림).
 * 버려서 0이면 '– 0'이고 화살표가 없다(+0.0% · −0.0% · – 0.0%를 쓰지 않는다). 못 세는 변화(null · NaN · Infinity)는 null
 */
export function pctChange(pct: number | null | undefined): PctChange | null {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return null
  if (shownZero(pct, 1)) return { dir: 'flat', arrow: '', text: `${NONE} 0` }
  const up = pct > 0
  return { dir: up ? 'up' : 'down', arrow: up ? '▲' : '▼', text: `${up ? '+' : MINUS}${truncatedOne(pct)}%` }
}

// ── 기간 꼬리표(AC-10004.2) ─────────────────────────────

const FIXED_NAME: Readonly<Record<Exclude<PeriodKind, 'view' | 'nextMonth' | 'goalMonth'>, string>> = {
  year: '올해',
  m12: '최근 12달',
  week: '이번 주',
  lastMonthNew: '지난달 신환',
  m6: '최근 6달',
  w5: '최근 5주',
  y3: '최근 3년',
}
const monthOf = (date: string) => Number(date.slice(5, 7))

/** 보는 기간을 따르는 카드는 그 기간 이름(회색), 기간이 정해진 카드는 노란 꼬리표 이름 */
export function periodTag(kind: PeriodKind, period: BoardPeriod): { text: string; fixed: boolean } {
  if (kind === 'view') return { text: period.name, fixed: false }
  if (kind === 'nextMonth') {
    const month = monthOf(period.today)
    return { text: Number.isFinite(month) && month >= 1 ? `${(month % 12) + 1}월` : '다음 달', fixed: true }
  }
  if (kind === 'goalMonth') {
    // 다 끝난 한 달 그대로면 열쇠와 상관없이 그 달(한 달 보기의 지난 달 · 12/1의 최근 30일 — goal-done-month AC-17801.5, 목표를 읽는 달과 같다)
    const finished = goalDayOf(period.range, period.today) !== period.today
    const wholeMonth = finished || (!period.partial && (period.key === 'last' || period.key === 'this' || period.key.startsWith('m')))
    const month = monthOf(period.range.from)
    return { text: wholeMonth && month >= 1 && month <= 12 ? `${month}월` : '이번 달', fixed: true }
  }
  return { text: FIXED_NAME[kind], fixed: true }
}

// ── 처방 ────────────────────────────────────────────────

export function rxName(rx: RxPick, groups: readonly BoardRxGroup[], codeNames?: Readonly<Record<string, string>>): string {
  if (rx.kind === 'all') return '처방 전체'
  if (rx.kind === 'group') return groups.find((one) => one.key === rx.key)?.name ?? rx.key
  const name = codeNames?.[rx.code]
  return name ? `${rx.code} ${name}` : rx.code
}

/** 표 줄 열쇠(slice byRx 열쇠와 같다): 묶음 = 묶음 열쇠, 코드 = 'code:' + 코드, 처방 전체 = null */
export function rxKey(rx: RxPick): string | null {
  if (rx.kind === 'all') return null
  return rx.kind === 'group' ? rx.key : `code:${rx.code}`
}

// ── 표 칸 ───────────────────────────────────────────────

export type Cell = string | number | null

/** 칸 글: 숫자는 쉼표(소수면 첫째 자리 버림), null · 끝나지 않는 수는 '–' */
export function cellText(v: Cell | undefined): string {
  if (v === null || v === undefined) return NONE
  if (typeof v === 'number') return Number.isFinite(v) ? fmtNumber(v, Number.isInteger(v) ? 0 : 1) : NONE
  return v
}

/** 줄 세우기용 숫자: 쉼표 · 단위 · 억 · 만 · U+2212를 읽는다. 숫자가 아니면 null */
export function cellNumber(v: Cell | undefined): number | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = v.replace(/,/g, '').replace(/−/g, '-').trim()
  const eok = s.match(/^([+-]?)(\d+(?:\.\d+)?)억\s*(?:(\d+(?:\.\d+)?)만?)?/)
  if (eok) return (eok[1] === '-' ? -1 : 1) * (Number(eok[2]) * 10000 + Number(eok[3] ?? 0))
  const plain = s.match(/^[+-]?\d+(?:\.\d+)?/)
  return plain ? Number(plain[0]) : null
}

/** 값 칸(lefts 빼고)이 모두 0 · 0.0% · – · 빈 칸인 줄(AC-10004.6). 값 칸이 없으면 아니다 */
export function isZeroRow(row: readonly Cell[], lefts: readonly number[]): boolean {
  const values = row.filter((_, i) => !lefts.includes(i))
  if (values.length === 0) return false
  return values.every((v) => {
    if (v === null || v === '' || v === NONE) return true
    if (typeof v === 'number') return !Number.isFinite(v) || v === 0
    return cellNumber(v) === 0
  })
}

const tsvCell = (v: Cell | undefined) => cellText(v).replace(/[\t\r\n]+/g, ' ')

/** 표 복사 글(AC-10004.5): 머리 줄 + 줄마다 칸을 탭으로, 펼침 줄(코드)은 그 묶음 줄 바로 아래 */
export function tableTsv(table: TableModel): string {
  const width = table.head.length
  const line = (cells: readonly Cell[]) => Array.from({ length: Math.max(width, cells.length) }, (_, i) => tsvCell(cells[i])).join('\t')
  const lines = [table.head.map((h) => h.replace(/[\t\r\n]+/g, ' ')).join('\t')]
  table.rows.forEach((row, i) => {
    lines.push(line(row))
    const key = table.rowKeys?.[i]
    for (const child of (key !== undefined ? table.children?.[key] : undefined) ?? []) lines.push(line(child))
  })
  return lines.join('\n')
}

/** 집계 중 그림(AC-10003.4): 막대 · 작은 선의 마지막 칸이 집계 중이면(탭 안 그림까지) */
export function vizPartial(viz: Viz | null): boolean {
  if (viz === null) return false
  if (viz.kind === 'bars' || viz.kind === 'spark') return viz.partialLast
  if (viz.kind === 'tabs') return viz.tabs.some((tab) => vizPartial(tab.viz))
  return false
}
