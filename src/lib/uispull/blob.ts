import { compareYmd, eachDay, isMonth, isYmd } from '@/lib/analytics/dates'
import { mergePaidRows } from '@/lib/parsers/uisarang/paid'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import type { PaidRow, PersonRow, RxlogRow, RxPeriod, UisMergeRead, Ymd } from '@/types/uisMerge'
import type { UisGapSheet, UisIndexBlob, UisMonthBlob, UisPeopleBlob, UisRxName } from '@/types/uisPull'
import type { UisRxPayload, UisVisitDay } from '@/types/uisarang'
import { boundsOf, rangesOf } from './plan'

// 이 PC에 두는 덩이(specs/uis-helper REQ-18109, design.md 5절) — 만들기 · 풀기 · 달 하나 고치기. 환자 자료라 Worker 안에서만 쓴다.
// '다 받은 날'(done)은 따로 적지 않고 늘 자료에서 센다(doneOf): 그 날이 지난 뒤에 받은 표가 모두 있을 때만 참이라,
// 멈춤 · 실패 · 낮에 받은 오늘이 다 받은 날로 굳지 않는다(AC-18108.8)

// ── 글 ↔ 덩이 ───────────────────────────────────────────

/** 저장 조각 하나의 글자 수(uisCommands.json uis.store.save). base64를 끊어도 되게 4의 배수다 */
const PART_CHARS = 700_000
const MAX_PARTS = 256
const BINARY_STEP = 0x8000

const throughStream = async (bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer())

/** 값 → JSON → gzip → base64 */
export async function packBlob(value: unknown): Promise<string> {
  const bytes = await throughStream(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('gzip'))
  let binary = ''
  for (let i = 0; i < bytes.length; i += BINARY_STEP) binary += String.fromCharCode(...bytes.subarray(i, i + BINARY_STEP))
  return btoa(binary)
}

/** base64 → 바이트(엑셀 · 저장 덩이) */
export function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** packBlob의 거꾸로. 깨졌으면 던진다(부르는 쪽이 번호로 바꾼다) */
export async function unpackBlob(data: string): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await throughStream(bytesOf(data), new DecompressionStream('gzip')))) as unknown
}

/** 저장할 조각들. 너무 크면 null */
export function splitData(data: string): string[] | null {
  const parts: string[] = []
  for (let i = 0; i < data.length; i += PART_CHARS) parts.push(data.slice(i, i + PART_CHARS))
  return parts.length === 0 || parts.length > MAX_PARTS ? null : parts
}

// ── 달 하나 ─────────────────────────────────────────────

/** 하루에 있어야 하는 표: 위쪽 인원 · 환자 목록 · 환자별 수납 · 매출 합계 · 처방 줄 · 처방량 */
export const PULL_PARTS = ['daysum', 'dayppl', 'paid', 'paysum', 'rxlog', 'rxqty'] as const
export type PullPart = (typeof PULL_PARTS)[number]
/** 예약은 못 받아도 다 받은 날이다(AC-18108.7). 다음에 다시 받을지만 적어 둔다 */
const FRESH_PARTS = [...PULL_PARTS, 'rsv'] as const
type FreshPart = (typeof FRESH_PARTS)[number]

/**
 * 저장본에는 그 날이 지난 뒤에 받은 표의 날(fresh)을 함께 적는다: 처방을 받기 전에 멈춘 달을 이어 받을 때 하루짜리 표를 다시 받지 않으려고.
 * closed = 저녁 마감 뒤 회차로 받은 오늘(다 센 날로 본다). UisMonthBlob을 읽는 다른 쪽은 이 칸들을 몰라도 된다
 */
export type MonthSaved = UisMonthBlob & { fresh?: Partial<Record<FreshPart, Ymd[]>>; closed?: Ymd[] }

/** blank = 차트번호가 없는 예약 줄 수(처음 오는 분 등). 줄에는 없지만 합계에는 든다 */
export type MonthRsv = { total: number; visited: number; blank?: number; rows: Array<[chart: string, visited: boolean]> | null }

/** 고치는 중인 달. daysum의 0명 = 쉰 날(열쇠가 없으면 모르는 날) */
export type MonthDraft = {
  month: string
  daysum: Map<Ymd, UisVisitDay>
  dayppl: Map<Ymd, PersonRow[]>
  paid: Map<Ymd, PaidRow[]>
  paysum: Map<Ymd, RevenueDayRow>
  rxlog: Map<Ymd, RxlogRow[]>
  rxqty: RxPeriod[]
  /** rows null = 날 합계만 알고 줄은 못 받음 */
  rsv: Map<Ymd, MonthRsv>
  fresh: Record<FreshPart, Set<Ymd>>
  /** 저녁 마감 뒤 회차로 받은 오늘 */
  closed: Set<Ymd>
  gaps: { rx: UisRxName[]; sheets: UisGapSheet[] }
}

export function emptyDraft(month: string): MonthDraft {
  return {
    month,
    daysum: new Map(),
    dayppl: new Map(),
    paid: new Map(),
    paysum: new Map(),
    rxlog: new Map(),
    rxqty: [],
    rsv: new Map(),
    fresh: { daysum: new Set(), dayppl: new Set(), paid: new Set(), paysum: new Set(), rxlog: new Set(), rxqty: new Set(), rsv: new Set() },
    closed: new Set(),
    gaps: { rx: [], sheets: [] },
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const inside = (day: Ymd, range: DateRange) => compareYmd(range.from, day) <= 0 && compareYmd(day, range.to) <= 0
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const sorted = (days: Iterable<Ymd>): Ymd[] => [...days].sort(compareYmd)

/** 저장본이 아는 모양인가(판 · 달 · 칸 종류). 줄 하나하나는 우리가 쓴 것이라 다시 보지 않는다 */
export function isMonthSaved(value: unknown, month: string): value is MonthSaved {
  if (!isObject(value) || value.v !== 1 || value.month !== month || !isMonth(month) || typeof value.made !== 'string') return false
  const { parts, rsv, gaps, done } = value
  if (!isObject(parts) || !isObject(parts.covered) || !isObject(rsv) || !isObject(gaps)) return false
  const { covered } = parts
  return (
    [parts.rxlog, parts.paid, parts.daysum, parts.paysum, parts.dayppl, parts.rxqty, parts.codes, covered.rxlog, covered.paid, covered.daysum, covered.paysum, rsv.days, rsv.rows, gaps.rx, gaps.sheets, done].every(Array.isArray)
  )
}

export const isIndexBlob = (value: unknown): value is UisIndexBlob =>
  isObject(value) &&
  value.v === 1 &&
  typeof value.at === 'string' &&
  (value.since === undefined || (typeof value.since === 'string' && isYmd(value.since))) &&
  isObject(value.months) &&
  Object.entries(value.months).every(([month, m]) => isMonth(month) && isObject(m) && [m.done, m.worked].every((list) => Array.isArray(list) && list.every((day) => typeof day === 'string' && isYmd(day))))

export const isPeopleBlob = (value: unknown): value is UisPeopleBlob => isObject(value) && value.v === 1 && Array.isArray(value.rows)

/** 저장본 → 고치는 달. 모양이 이상하면 던진다(부르는 쪽이 '없음'으로 본다) */
export function draftOf(saved: MonthSaved): MonthDraft {
  const draft = emptyDraft(saved.month)
  const { parts, rsv, gaps, fresh, done, closed = [] } = saved
  for (const range of parts.covered.daysum) for (const day of eachDay(range)) draft.daysum.set(day, { day, patients: 0, newPatients: 0 })
  for (const row of parts.daysum) draft.daysum.set(row.day, row)
  const worked = workedOf(draft)
  const covered = (ranges: readonly DateRange[]) => worked.filter((day) => ranges.some((range) => inside(day, range)))
  for (const { span, rows } of parts.dayppl) draft.dayppl.set(span.from, rows)
  for (const day of covered(parts.covered.paid)) draft.paid.set(day, [])
  for (const row of parts.paid) draft.paid.get(row.day)?.push(row)
  for (const row of parts.paysum) draft.paysum.set(row.date, row)
  for (const day of covered(parts.covered.rxlog)) draft.rxlog.set(day, [])
  for (const row of parts.rxlog) draft.rxlog.get(row.day)?.push(row)
  draft.rxqty = [...parts.rxqty]
  for (const [day, total, visited, blank] of rsv.days) draft.rsv.set(day, { total, visited, ...(blank === undefined ? {} : { blank }), rows: [] })
  for (const [day, chart, visited] of rsv.rows) draft.rsv.get(day)?.rows?.push([chart, visited])
  for (const line of draft.rsv.values()) if (!isRsvWhole(line)) line.rows = null
  for (const part of FRESH_PARTS) draft.fresh[part] = new Set(fresh === undefined ? done : fresh[part])
  draft.closed = new Set(closed)
  draft.gaps = { rx: [...gaps.rx], sheets: [...gaps.sheets] }
  return draft
}

/** 예약 줄(+ 차트번호 없는 줄)이 날 합계만큼 다 있나 */
export const isRsvWhole = ({ total, blank = 0, rows }: Pick<MonthRsv, 'total' | 'blank'> & { rows: readonly unknown[] | null }): boolean => rows !== null && rows.length + blank === total

/** 진료한 날(위쪽 표 인원 1명 이상) */
export const workedOf = (draft: MonthDraft): Ymd[] => sorted([...draft.daysum.values()].filter((row) => row.patients > 0).map((row) => row.day))

/** 이 표가 그 날이 지난 뒤에 받은 것으로 있나 */
export const isFresh = (draft: MonthDraft, day: Ymd, part: FreshPart): boolean => draft.fresh[part].has(day)

/** 다 받은 날: 그 날이 지난 뒤에 받은 표가 모두 있음(쉰 날은 위쪽 표만) */
export const doneOf = (draft: MonthDraft): Ymd[] =>
  sorted(
    [...draft.daysum.values()]
      .filter(({ day, patients }) => (patients === 0 ? isFresh(draft, day, 'daysum') : PULL_PARTS.every((part) => isFresh(draft, day, part))))
      .map((row) => row.day),
  )

function mark(draft: MonthDraft, part: FreshPart, day: Ymd, today: Ymd) {
  if (compareYmd(day, today) < 0) draft.fresh[part].add(day)
  else draft.fresh[part].delete(day)
}

/** 위쪽 표 하루. 앞에 받은 인원 · 신규와 다르면 그 날의 다른 표는 낡은 것이라 버린다(섞어 두지 않음). shut = 오늘 진료를 마친 뒤의 회차 */
export function putVisits(draft: MonthDraft, row: UisVisitDay, today: Ymd, shut = false): void {
  const { day } = row
  const before = draft.daysum.get(day)
  if (before === undefined || before.patients !== row.patients || before.newPatients !== row.newPatients) {
    for (const map of [draft.dayppl, draft.paid, draft.paysum, draft.rxlog]) map.delete(day)
    draft.rxqty = draft.rxqty.filter((period) => period.from !== day || period.to !== day)
    for (const part of PULL_PARTS) draft.fresh[part].delete(day)
    draft.gaps.sheets = draft.gaps.sheets.filter((gap) => gap.day !== day)
  }
  draft.daysum.set(day, row)
  mark(draft, 'daysum', day, today)
  if (shut && day === today) draft.closed.add(day)
}

// 앞 0이 빠져도 같은 차트번호
const chartKey = (chart: string) => chart.replace(/^0+(?=.)/, '')

/** 같은 날 표들의 차트번호를 환자 목록의 글자로 맞추고, 처방 줄의 원장님 칸에 그날 진료실을 넣는다(AC-18109.2) */
function align(draft: MonthDraft, day: Ymd) {
  const people = new Map((draft.dayppl.get(day) ?? []).map((row) => [chartKey(row.chart), row]))
  if (people.size === 0) return
  const chartOf = (chart: string) => people.get(chartKey(chart))?.chart ?? chart
  const paid = draft.paid.get(day)
  if (paid !== undefined) draft.paid.set(day, mergePaidRows(paid.map((row) => ({ ...row, chart: chartOf(row.chart) }))))
  const rxlog = draft.rxlog.get(day)
  if (rxlog === undefined) return
  draft.rxlog.set(
    day,
    rxlog.map((row) => {
      const room = people.get(chartKey(row.chart))?.room ?? null
      return { ...row, chart: chartOf(row.chart), doctor: room, room }
    }),
  )
}

/** 못 받은 표로 적는다: 앞에 받은 낡은 줄도 두지 않는다(0으로 채우지 않고 빈 것) */
export function putGap(draft: MonthDraft, day: Ymd, kind: 'dayppl' | 'paid' | 'paysum'): void {
  draft[kind].delete(day)
  draft.fresh[kind].delete(day)
  noteGap(draft, day, kind)
}
/** 못 받은 표의 날만 적는다(줄은 그대로) */
export function noteGap(draft: MonthDraft, day: Ymd, kind: UisGapSheet['kind']): void {
  dropGap(draft, day, kind)
  draft.gaps.sheets.push({ day, kind })
}
function dropGap(draft: MonthDraft, day: Ymd, kind: UisGapSheet['kind']) {
  draft.gaps.sheets = draft.gaps.sheets.filter((gap) => gap.day !== day || gap.kind !== kind)
}

export function putPeople(draft: MonthDraft, day: Ymd, rows: PersonRow[], today: Ymd): void {
  draft.dayppl.set(day, rows)
  dropGap(draft, day, 'dayppl')
  mark(draft, 'dayppl', day, today)
  align(draft, day)
}
export function putPaid(draft: MonthDraft, day: Ymd, rows: PaidRow[], today: Ymd): void {
  draft.paid.set(day, rows)
  dropGap(draft, day, 'paid')
  mark(draft, 'paid', day, today)
  align(draft, day)
}
export function putPaysum(draft: MonthDraft, day: Ymd, row: RevenueDayRow, today: Ymd): void {
  draft.paysum.set(day, row)
  dropGap(draft, day, 'paysum')
  mark(draft, 'paysum', day, today)
}
/** 하루의 처방 줄 모두(AC-18109.2) */
export function putRxlog(draft: MonthDraft, day: Ymd, rows: RxlogRow[], today: Ymd): void {
  draft.rxlog.set(day, rows)
  dropGap(draft, day, 'rxlog')
  mark(draft, 'rxlog', day, today)
  align(draft, day)
}
/** 처방 줄이 너무 많이 빠져 못 쓰는 날(AC-18109.3) */
export function dropRxlog(draft: MonthDraft, day: Ymd): void {
  draft.rxlog.delete(day)
  draft.fresh.rxlog.delete(day)
}
/** 처방량 기간 하나. 그 안의 더 작은 기간은 낡은 것이라 뺀다 */
export function putRxqty(draft: MonthDraft, span: DateRange, payload: UisRxPayload, today: Ymd): void {
  const old = (period: RxPeriod) => compareYmd(span.from, period.from) <= 0 && compareYmd(period.to, span.to) <= 0
  draft.rxqty = [...draft.rxqty.filter((period) => !old(period)), { from: span.from, to: span.to, payload }].sort((a, b) => compareYmd(a.from, b.from) || compareYmd(a.to, b.to))
  for (const day of eachDay(span)) {
    dropGap(draft, day, 'rxqty')
    mark(draft, 'rxqty', day, today)
  }
}
/** 그 날의 처방량을 새로 받을 기간: 그 날이 든 온 달 · 온 주가 이미 있으면 그 기간을 통째로(겹친 낡은 숫자가 남지 않게), 없으면 하루 */
export const rxqtySpanOf = (draft: MonthDraft, day: Ymd): DateRange => {
  const wide = draft.rxqty.find((period) => inside(day, period))
  return wide === undefined ? { from: day, to: day } : { from: wide.from, to: wide.to }
}

/** 예약 하루. rows null = 날 합계만 앎(합계가 같으면 앞에 받은 줄은 그대로 맞다) */
export function putRsv(draft: MonthDraft, day: Ymd, line: MonthRsv, today: Ymd): void {
  const before = draft.rsv.get(day)
  if (line.rows === null) {
    if (before?.total === line.total && before.visited === line.visited) return
    draft.fresh.rsv.delete(day)
  } else mark(draft, 'rsv', day, today)
  draft.rsv.set(day, line)
}

/** 고치는 달 → 저장본. made = 'YYYY-MM-DD HH:MM' */
export function savedOf(draft: MonthDraft, made: string): MonthSaved {
  const rest = [...draft.daysum.values()].filter((row) => row.patients === 0).map((row) => row.day)
  const covered = (map: ReadonlyMap<Ymd, unknown>) => rangesOf([...map.keys(), ...rest])
  const inOrder = <T>(map: ReadonlyMap<Ymd, T>): Array<[Ymd, T]> => [...map].sort(([a], [b]) => compareYmd(a, b))
  return {
    v: 1,
    month: draft.month,
    made,
    parts: {
      covered: { rxlog: covered(draft.rxlog), paid: covered(draft.paid), daysum: rangesOf(draft.daysum.keys()), paysum: covered(draft.paysum) },
      rxlog: inOrder(draft.rxlog).flatMap(([, rows]) => [...rows].sort((a, b) => byText(a.chart, b.chart) || byText(a.code, b.code))),
      paid: inOrder(draft.paid).flatMap(([, rows]) => rows),
      daysum: inOrder(draft.daysum).flatMap(([, row]) => (row.patients > 0 ? [row] : [])),
      paysum: inOrder(draft.paysum).map(([, row]) => row),
      dayppl: inOrder(draft.dayppl).map(([day, rows]) => ({ span: { from: day, to: day }, rows })),
      rxqty: draft.rxqty,
      codes: [],
    },
    rsv: {
      days: inOrder(draft.rsv).map(([day, { total, visited, blank = 0 }]) => (blank === 0 ? [day, total, visited] : [day, total, visited, blank])),
      rows: inOrder(draft.rsv).flatMap(([day, { rows }]) => (rows ?? []).map(([chart, visited]): [Ymd, string, boolean] => [day, chart, visited])),
    },
    done: doneOf(draft),
    gaps: {
      rx: [...draft.gaps.rx].sort((a, b) => byText(a.code, b.code)),
      sheets: [...draft.gaps.sheets].sort((a, b) => compareYmd(a.day, b.day) || byText(a.kind, b.kind)),
    },
    fresh: Object.fromEntries(FRESH_PARTS.map((part) => [part, sorted(draft.fresh[part])])),
    ...(draft.closed.size === 0 ? {} : { closed: sorted(draft.closed) }),
  }
}

/** 덜 끝난 날: 그날 진료 중에 받고 아직 다시 받지 않은 날. 새로 받은 날 표시가 없는 옛 덩이는 만든 날로 안다 */
function openDaysOf({ parts, made, fresh, closed = [] }: MonthSaved): Set<Ymd> {
  const sure = new Set([...(fresh?.daysum ?? []), ...closed])
  const settled = (day: Ymd) => sure.has(day) || (fresh?.daysum === undefined && compareYmd(day, made.slice(0, 10)) < 0)
  return new Set(parts.covered.daysum.flatMap((range) => eachDay(range)).filter((day) => !settled(day)))
}

/** 날 합계에 덜 끝난 날 표시를 단다. 아직 0명인 덜 끝난 날은 쉰 날로 굳지 않게 0명 줄로 준다 */
function daysumOf(saved: MonthSaved): UisVisitDay[] {
  const open = openDaysOf(saved)
  if (open.size === 0) return saved.parts.daysum
  const have = new Set(saved.parts.daysum.map((row) => row.day))
  const marked = saved.parts.daysum.map((row): UisVisitDay => (open.has(row.day) ? { ...row, open: true } : row))
  const none = [...open].filter((day) => !have.has(day)).map((day): UisVisitDay => ({ day, patients: 0, newPatients: 0, open: true }))
  return [...marked, ...none].sort((a, b) => compareYmd(a.day, b.day))
}

/** 저장본 → 합치기 엔진의 합본 하나(AC-18109.4). 덮은 날이 하나도 없으면 null */
export function hapbonOf(saved: MonthSaved): Extract<UisMergeRead, { kind: 'hapbon' }> | null {
  const { parts, made } = saved
  const spans = [...Object.values(parts.covered).flat(), ...parts.dayppl.map((chunk) => chunk.span), ...parts.rxqty]
  const covered = boundsOf(spans.flatMap(({ from, to }) => [from, to]))
  return covered === null ? null : { kind: 'hapbon', made, covered, parts: { ...parts, daysum: daysumOf(saved) }, pulled: true }
}
