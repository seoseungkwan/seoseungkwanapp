import { eachDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import type {
  CodeRow,
  FileKey,
  HapbonParts,
  PaidRow,
  PersonRow,
  RxlogRow,
  RxPeriod,
  UisDayKind,
  UisDayRows,
  UisMergeFileResult,
  UisMergeNotice,
  UisMergeRead,
  UisOwner,
  UisPeopleSpan,
  Ymd,
} from '@/types/uisMerge'
import type { UisSpan, UisVisitDay } from '@/types/uisarang'

// 같은 번 정리(specs/uis-merge design.md §3-2) [환자 자료 구역]. 한 번에 넣은 파일들의 읽은 결과 → 파일마다 결과 + 창 메모리에 넣을 단위(UisDrop).
// 단위 = 날 종류의 (종류, 날) · 환자 목록/처방량의 기간 덩어리 · 처방 목록 통째(design.md §3-1).
// 원본끼리(AC-11106.2): 같은 단위에서 숫자가 하나라도 다르면 둘 다 E-UIS-TWICE · 조회 기간이 똑같고 같으면 하나만 받고 나머지 same ·
// 기간이 다르고 겹친 날이 같으면 둘 다 받아 날마다 합친다. 합본끼리: 만든 때가 같고 같은 단위가 다르면 둘 다 E-UIS-TWICE(AC-11107.3).
// 그다음 단위마다 원본 > 합본 · 합본끼리 만든 때 늦은 쪽이 이기고, 진 쪽 숫자가 다르면 그 파일에 E-UIS-REPLACED(처방 목록은 알림 없음, AC-11105.2).
// 같은 번 안 파일 차례는 열쇠로 쓰지 않는다(AC-11107.4): 같은 숫자 가운데 남길 줄 · 남길 파일은 줄 글 차례로 고르고, 단위 안 줄도 그 차례로 둔다.
// '숫자' = 통계에 쓰는 값. 처방 기록은 (차트, 코드, 초진), 환자별 수납은 금액 칸만 견준다 — 수진자명 · 처방명 · 진료의 · 진료실 · 보험구분 글은
// 합본 왕복에서 바뀌거나 빠지는 칸이라(design.md §7) 견주지 않는다. 같은 숫자면 앞서는 쪽 줄을 그대로 쓴다

/** 한 번에 넣은 파일 하나를 합치기 모드로 읽은 것(파일 차례 그대로). 받지 않음 · 건너뜀(rsv)은 그대로 지난다 */
export type UisMergeFileIn = { status: 'read'; read: UisMergeRead } | Extract<UisMergeFileResult, { status: 'skipped' | 'refused' }>

/** 같은 번 단위의 주인(번 차례 drop은 store.add가 붙인다) */
export type UisDropOwner = Omit<UisOwner, 'drop'>

/**
 * 같은 번에서 이긴 단위 하나. sign = 견주는 숫자 글(store가 앞 번과 견줌).
 * files = 같은 숫자로 그 단위를 낸 이번 번 파일 차례(알림 · 저장 계획), twins = 그 파일들과 같은 엑셀이라 건너뛴 파일 차례(저장 계획)
 */
export type UisDropUnit<R> = { owner: UisDropOwner; rows: R; sign: string; files: number[]; twins: number[] }

/** 같은 번 정리 결과 — 열쇠는 날(날 종류) · `시작|끝`(덩어리). notices = 같은 번에서 진 파일의 E-UIS-REPLACED */
export type UisDrop = {
  days: { [K in UisDayKind]: Record<Ymd, UisDropUnit<UisDayRows[K]>> }
  dayppl: Record<string, UisDropUnit<UisPeopleSpan>>
  rxqty: Record<string, UisDropUnit<RxPeriod>>
  codes: UisDropUnit<CodeRow[]> | null
  notices: UisMergeNotice[]
}

export type UisSettled = { results: UisMergeFileResult[]; drop: UisDrop }

/** 알림 차례(넣을 파일 표 차례) */
const KIND_ORDER: readonly FileKey[] = ['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty', 'paysum']

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export const byNumber = (a: number, b: number) => a - b

/** 덩어리 열쇠 */
export const spanKey = (range: DateRange) => `${range.from}|${range.to}`

/** 열쇠 차례와 상관없는 값 글(객체 열쇠를 글자 차례로, undefined 칸은 뺌) */
function canon(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => byText(a, b))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canon(v)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * 우선순위(design.md §3-3): a가 앞서면 양수. 원본 > 합본 · 원본끼리 drop 큰 쪽 · 합본끼리 made 늦은 쪽(같으면 drop 큰 쪽).
 * 같은 번(drop 같음)이면 원본끼리 · 만든 때가 같은 합본끼리 0
 */
export function comparePriority(a: UisOwner, b: UisOwner): number {
  if (a.source !== b.source) return a.source === 'loose' ? 1 : -1
  if (a.source === 'hapbon' && a.made !== b.made) return byText(a.made ?? '', b.made ?? '')
  return a.drop - b.drop
}

/** 파일 · 종류마다 알림 날 모으기 → 파일 차례 · 표 차례 · 날 차례 */
export function noticeBook(start: readonly UisMergeNotice[] = []) {
  const book = new Map<number, Map<FileKey, Set<Ymd>>>()
  const add = (file: number, kind: FileKey, days: readonly Ymd[]) => {
    let kinds = book.get(file)
    if (kinds === undefined) book.set(file, (kinds = new Map()))
    let set = kinds.get(kind)
    if (set === undefined) kinds.set(kind, (set = new Set()))
    for (const d of days) set.add(d)
  }
  for (const notice of start) add(notice.file, notice.kind, notice.days)
  const list = (): UisMergeNotice[] =>
    [...book.keys()].sort(byNumber).flatMap((file) => {
      const kinds = book.get(file) as Map<FileKey, Set<Ymd>>
      return KIND_ORDER.filter((kind) => kinds.has(kind)).map((kind) => ({ file, kind, days: [...(kinds.get(kind) as Set<Ymd>)].sort(byText) }))
    })
  return { add, list }
}

// ── 단위 만들기 ─────────────────────────────────────────

/** 단위 하나: sign = 견주는 숫자 글, full = 모든 칸 글(같은 숫자 가운데 고르는 차례) */
type Unit = { kind: FileKey; at: string; days: Ymd[]; rows: unknown; sign: string; full: string }

const RXLOG_SIGN = (r: RxlogRow) => JSON.stringify([r.chart, r.code, r.first === true])
const PAID_SIGN = (r: PaidRow) => JSON.stringify([r.chart, r.total, r.covered, r.insurer, r.copay, r.noncovered, r.paid, r.cash, r.card, r.cashReceipt])
const PERSON_SIGN = (r: PersonRow) => JSON.stringify([r.chart, r.day, r.birth, r.sex, r.area, r.insurance, r.room, r.isNew])
const VISIT_SIGN = (r: UisVisitDay) => JSON.stringify([r.day, r.patients, r.newPatients])
const REVENUE_SIGN = (r: RevenueDayRow) => canon(r)

/** 줄 목록 단위: 줄은 (숫자 글, 모든 칸 글) 차례로 둔다 — 같은 내용이면 파일 차례와 상관없이 같은 배열 */
function listUnit<R>(kind: FileKey, at: string, days: Ymd[], rows: readonly R[], signOf: (row: R) => string): Unit {
  const keyed = rows.map((row) => ({ row, sign: signOf(row), full: canon(row) })).sort((a, b) => byText(a.sign, b.sign) || byText(a.full, b.full))
  return { kind, at, days, rows: keyed.map(({ row }) => row), sign: keyed.map(({ sign }) => sign).join('\n'), full: keyed.map(({ full }) => full).join('\n') }
}

/** 덮은 날마다 그 날 줄(줄 없는 날은 0줄 단위). 덮은 날 밖 줄의 날도 덮는다(줄을 잃지 않게) */
function dayUnits<R>(kind: UisDayKind, covered: readonly Ymd[], rows: readonly R[], dayOf: (row: R) => Ymd, signOf: (row: R) => string): Unit[] {
  const byDay = new Map<Ymd, R[]>(covered.map((d) => [d, []]))
  for (const row of rows) {
    const d = dayOf(row)
    const list = byDay.get(d)
    if (list === undefined) byDay.set(d, [row])
    else list.push(row)
  }
  return [...byDay].map(([d, list]) => listUnit(kind, d, [d], list, signOf))
}

function peopleUnit(chunk: UisPeopleSpan): Unit {
  const span = { from: chunk.span.from, to: chunk.span.to }
  const unit = listUnit('dayppl', spanKey(span), eachDay(span), chunk.rows, PERSON_SIGN)
  return { ...unit, rows: { span, rows: unit.rows } }
}

function rxUnit(period: RxPeriod): Unit {
  const text = canon(period.payload)
  const rows: RxPeriod = { from: period.from, to: period.to, payload: period.payload }
  return { kind: 'rxqty', at: spanKey(period), days: eachDay(period), rows, sign: text, full: text }
}

function codesUnit(rows: CodeRow[]): Unit {
  const text = canon(rows)
  return { kind: 'codes', at: '', days: [], rows, sign: text, full: text }
}

function hapbonUnits(parts: HapbonParts): Unit[] {
  const covered = (kind: UisDayKind) => parts.covered[kind].flatMap((range) => eachDay(range))
  return [
    ...dayUnits('rxlog', covered('rxlog'), parts.rxlog, (r) => r.day, RXLOG_SIGN),
    ...dayUnits('paid', covered('paid'), parts.paid, (r) => r.day, PAID_SIGN),
    ...dayUnits('daysum', covered('daysum'), parts.daysum, (r) => r.day, VISIT_SIGN),
    ...dayUnits('paysum', covered('paysum'), parts.paysum, (r) => r.date, REVENUE_SIGN),
    ...parts.dayppl.map(peopleUnit),
    ...parts.rxqty.map(rxUnit),
    ...(parts.codes.length > 0 ? [codesUnit(parts.codes)] : []),
  ]
}

function unitsOf(read: UisMergeRead): Unit[] {
  switch (read.kind) {
    case 'rxlog':
      return dayUnits('rxlog', eachDay(read.covered), read.rows, (r) => r.day, RXLOG_SIGN)
    case 'paid':
      return dayUnits('paid', eachDay(read.covered), read.rows, (r) => r.day, PAID_SIGN)
    case 'daysum':
      return dayUnits('daysum', eachDay(read.span), read.days, (r) => r.day, VISIT_SIGN)
    case 'paysum':
      return dayUnits('paysum', [read.row.date], [read.row], (r) => r.date, REVENUE_SIGN)
    case 'dayppl':
      return [peopleUnit({ span: read.span, rows: read.rows })]
    case 'rxqty':
      return [rxUnit({ from: read.span.from, to: read.span.to, payload: read.payload })]
    case 'codes':
      return [codesUnit(read.rows)]
    case 'hapbon':
      return hapbonUnits(read.parts)
  }
}

// ── 파일 결과 ───────────────────────────────────────────

/** 조회 기간(rxlog · paid는 덮는 날, 처방 목록은 없음) */
function periodOf(read: UisMergeRead): DateRange | null {
  switch (read.kind) {
    case 'rxlog':
    case 'paid':
    case 'hapbon':
      return { from: read.covered.from, to: read.covered.to }
    case 'dayppl':
    case 'daysum':
    case 'rxqty':
    case 'paysum':
      return { from: read.span.from, to: read.span.to }
    case 'codes':
      return null
  }
}

function readResult(read: UisMergeRead): UisMergeFileResult {
  switch (read.kind) {
    case 'rxlog':
    case 'paid':
      return { status: 'read', kind: read.kind, covered: { from: read.covered.from, to: read.covered.to } }
    case 'dayppl':
      return { status: 'read', kind: 'dayppl', covered: { from: read.span.from, to: read.span.to } }
    case 'daysum':
    case 'rxqty':
    case 'paysum':
      return { status: 'read', kind: read.kind, span: { ...read.span } }
    case 'codes':
      return { status: 'read', kind: 'codes', count: read.rows.length }
    case 'hapbon':
      return { status: 'hapbon', from: read.covered.from, to: read.covered.to }
  }
}

function sameResult(read: Exclude<UisMergeRead, { kind: 'hapbon' }>): UisMergeFileResult {
  const span: UisSpan | DateRange | null = read.kind === 'daysum' || read.kind === 'rxqty' || read.kind === 'paysum' ? { ...read.span } : periodOf(read)
  return { status: 'skipped', why: 'same', kind: read.kind, span }
}

const twiceResult = (read: UisMergeRead): UisMergeFileResult => ({ status: 'refused', code: 'E-UIS-TWICE', kind: read.kind, span: periodOf(read) })

// ── 같은 번 정리 ────────────────────────────────────────

type Entry = {
  file: number
  read: UisMergeRead
  owner: UisOwner
  /** 원본끼리 같은 엑셀을 묶는 열쇠: 종류 + 조회 기간 */
  group: string
  units: Map<string, Unit>
  full: string
}

/** 자료 불러오기로 받은 표시는 있을 때만 싣는다 */
const pulledIf = (pulled: true | undefined): Pick<UisOwner, 'pulled'> => (pulled === undefined ? {} : { pulled })
const unitKey = (unit: Unit) => `${unit.kind}|${unit.at}`

function entryOf(read: UisMergeRead, file: number): Entry {
  const units = new Map<string, Unit>()
  for (const unit of unitsOf(read)) if (!units.has(unitKey(unit))) units.set(unitKey(unit), unit)
  const period = periodOf(read)
  return {
    file,
    read,
    owner: read.kind === 'hapbon' ? { source: 'hapbon', drop: 0, made: read.made, ...pulledIf(read.pulled) } : { source: 'loose', drop: 0, made: null },
    group: `${read.kind}|${period === null ? '' : spanKey(period)}`,
    units,
    full: [...units].map(([key, unit]) => `${key}\n${unit.full}`).join('\n\n'),
  }
}

/** 같은 단위 가운데 숫자가 다른 것이 있나 */
function differs(a: Entry, b: Entry): boolean {
  const [small, large] = a.units.size <= b.units.size ? [a, b] : [b, a]
  for (const [key, unit] of small.units) {
    const other = large.units.get(key)
    if (other !== undefined && other.sign !== unit.sign) return true
  }
  return false
}

/** 짝마다 겨룸(차례와 상관없음): related이고 같은 단위 숫자가 다르면 둘 다 out */
function clash(entries: readonly Entry[], related: (a: Entry, b: Entry) => boolean, out: Set<number>): void {
  for (let x = 0; x < entries.length; x++) {
    for (let y = x + 1; y < entries.length; y++) {
      const [a, b] = [entries[x], entries[y]]
      if (related(a, b) && differs(a, b)) out.add(a.file).add(b.file)
    }
  }
}

/** 파일마다의 읽은 결과(차례 그대로) → 같은 번을 정리한 결과(차례 그대로) + 창 메모리에 넣을 단위 */
export function settleMergeBatch(files: readonly UisMergeFileIn[]): UisSettled {
  const results: UisMergeFileResult[] = files.map((file) => (file.status === 'read' ? readResult(file.read) : file))
  const entries = files.flatMap((file, i) => (file.status === 'read' ? [entryOf(file.read, i)] : []))
  const loose = entries.filter((e) => e.owner.source === 'loose')
  const hapbons = entries.filter((e) => e.owner.source === 'hapbon')

  // 받지 않음: 원본끼리 같은 종류 · 합본끼리 같은 만든 때에서 같은 단위 숫자가 다름
  const out = new Set<number>()
  clash(loose, (a, b) => a.read.kind === b.read.kind, out)
  clash(hapbons, (a, b) => a.owner.made === b.owner.made, out)
  for (const e of entries) if (out.has(e.file)) results[e.file] = twiceResult(e.read)

  // 같은 엑셀(원본, 같은 종류 · 같은 조회 기간 · 겨루기를 지남): 모든 칸 글이 가장 앞인 파일 하나만
  const twinsOf = new Map<number, number[]>()
  const skipped = new Set<number>()
  const groups = new Map<string, Entry[]>()
  for (const e of loose) if (!out.has(e.file)) groups.set(e.group, [...(groups.get(e.group) ?? []), e])
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const [keep, ...rest] = [...group].sort((a, b) => byText(a.full, b.full) || a.file - b.file)
    twinsOf.set(keep.file, rest.map((e) => e.file).sort(byNumber))
    for (const e of rest) {
      skipped.add(e.file)
      results[e.file] = sameResult(e.read as Exclude<UisMergeRead, { kind: 'hapbon' }>)
    }
  }

  // 단위마다 이긴 쪽
  const candidates = new Map<string, Entry[]>()
  for (const e of entries) {
    if (out.has(e.file) || skipped.has(e.file)) continue
    for (const key of e.units.keys()) candidates.set(key, [...(candidates.get(key) ?? []), e])
  }
  const drop: UisDrop = { days: { rxlog: {}, paid: {}, daysum: {}, paysum: {} }, dayppl: {}, rxqty: {}, codes: null, notices: [] }
  const book = noticeBook()
  for (const key of [...candidates.keys()].sort(byText)) {
    const list = candidates.get(key) as Entry[]
    const at = (e: Entry) => e.units.get(key) as Unit
    const [best] = [...list].sort((a, b) => comparePriority(b.owner, a.owner) || byText(at(a).full, at(b).full) || a.file - b.file)
    const win = at(best)
    const same = list.filter((e) => at(e).sign === win.sign).map((e) => e.file).sort(byNumber)
    if (win.kind !== 'codes') for (const e of list) if (at(e).sign !== win.sign) book.add(e.file, win.kind, win.days)
    const unit: UisDropUnit<never> = {
      owner: { source: best.owner.source, made: best.owner.made, ...pulledIf(best.owner.pulled) },
      rows: win.rows as never,
      sign: win.sign,
      files: same,
      twins: same.flatMap((file) => twinsOf.get(file) ?? []).sort(byNumber),
    }
    switch (win.kind) {
      case 'rxlog':
      case 'paid':
      case 'daysum':
      case 'paysum':
        drop.days[win.kind][win.at] = unit
        break
      case 'dayppl':
        drop.dayppl[win.at] = unit
        break
      case 'rxqty':
        drop.rxqty[win.at] = unit
        break
      case 'codes':
        drop.codes = unit
        break
    }
  }
  drop.notices = book.list()
  return { results, drop }
}
