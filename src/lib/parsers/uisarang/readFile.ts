import { compareYmd } from '@/lib/analytics/dates'
import { readGrid } from '@/lib/parsers/common'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { Cell, Grid } from '@/types/parse'
import type { FileKey } from '@/types/uisMerge'
import type { UisFileResult, UisKind, UisRead, UisRefuseCode, UisSpan } from '@/types/uisarang'
import type { Body, Sheet } from './cells'
import { CODES_HEAD, readCodes } from './codes'
import { readIncome } from './income'
import { columnIndex, findHeader, findMergeHeader, READ_COLUMNS, roleIndex, type HeaderHit, type ReadKind } from './kind'
import { checkSpan, filtersOk, mergeSpanOf, readLabels, spanOf, type Shown } from './labels'
import type { UisMergeFileIn } from './merge/batch'
import { readPaid } from './paid'
import { readRx } from './rx'
import { readRxlog } from './rxlog'
import { PEOPLE_EXTRA_HEAD, readVisitPatients, readVisitPeopleMerge } from './visitPatients'
import { readVisits } from './visits'

// 의사랑 엑셀 파일 하나 → 결과 하나(specs/uisarang-upload design.md §3·§4) [환자 자료 구역].
// 차례: 종류 → 열 → 조회일(DATE → PERIOD/ONE-DAY → FUTURE) → 조건(FILTER) → 줄. 오류는 번호만 — 칸 글자·예외 글을 싣지 않는다.
// 읽기 모드 둘(specs/uis-merge design.md §2-1): classic(대시보드 칸 · 지금 readUisFiles)은 지금과 한 글자도 같고,
// merge(통계 탭 uis-merge 일)는 새 종류 셋 · 기간 아래쪽 표 · 새 종류의 덮는 날(위 기간 글 또는 줄 날짜)을 받는다. 합본은 Worker가 isHapbon으로 먼저 본다

/** classic = 옛 모양(대시보드 칸), merge = 합치기 모드(통계 탭) */
export type UisReadMode = 'classic' | 'merge'

// readGrid 실패 번호 → 의사랑 번호(이 셋 말고 E-PARSE- 번호는 나오지 않는다)
const PARSE_CODE: Partial<Record<ErrorCode, UisRefuseCode>> = {
  'E-PARSE-TOO-BIG': 'E-UIS-TOO-BIG',
  'E-PARSE-UNREADABLE': 'E-UIS-UNREADABLE',
  'E-PARSE-EMPTY': 'E-UIS-KIND', // 읽은 줄이 없으면 머리 줄도 없다
}

const READERS: Readonly<Record<ReadKind, (sheet: Sheet, span: UisSpan) => Body<UisRead>>> = {
  income: readIncome,
  rx: readRx,
  visits: readVisits,
  visitPatients: readVisitPatients,
}

const refused = (code: UisRefuseCode, kind: UisKind | null, span: Shown | null): UisFileResult => ({ status: 'refused', code, kind, span })

/** 파일 하나 읽기. mode를 안 주면 classic(지금 결과 그대로) */
export function readUisFile(bytes: Uint8Array, today: string, mode?: 'classic'): UisFileResult
export function readUisFile(bytes: Uint8Array, today: string, mode: 'merge'): UisMergeFileIn
export function readUisFile(bytes: Uint8Array, today: string, mode: UisReadMode = 'classic'): UisFileResult | UisMergeFileIn {
  const grid = readGrid(bytes)
  if (!grid.ok) return refused(PARSE_CODE[grid.code] ?? 'E-UIS-UNREADABLE', null, null)
  if (mode === 'merge') return readMerge(grid.value, today)
  const hit = findHeader(grid.value)
  if (hit === null) return refused('E-UIS-KIND', null, null)
  return readClassic(grid.value, hit, today)
}

// 옛 모드 종류(그리고 합치기 모드의 날 합계 · 처방량 · 매출 합계)
function readClassic(grid: Grid, hit: HeaderHit, today: string): UisFileResult {
  const { kind } = hit
  // 예약환자통계는 웹앱이 쓰지 않는다 — 조회일·줄을 읽지 않는다
  if (kind === 'rsv' || kind === 'rsvPatients') return { status: 'skipped', why: 'rsv', kind, span: null }

  const labels = readLabels(grid, hit.at)
  const columns = columnIndex(hit.header, READ_COLUMNS[kind])
  if (!columns.ok) return { status: 'refused', code: 'E-UIS-COLUMN', kind, span: spanOf(labels), columns: columns.columns }
  const checked = checkSpan(kind, labels, today)
  if (!checked.ok) return refused(checked.code, kind, checked.span)
  const { span } = checked
  const shown = { from: span.from, to: span.to }
  if (!filtersOk(labels)) return refused('E-UIS-FILTER', kind, shown)

  const body = READERS[kind]({ grid, at: hit.at, header: hit.header, col: columns.index }, span)
  if (body.ok) return { status: 'read', read: body.value }
  return body.row === undefined ? refused(body.code, kind, shown) : { status: 'refused', code: body.code, kind, span: shown, row: body.row }
}

// ── 합치기 모드(specs/uis-merge design.md §2-2, TASK-11) ─────────────────────

/** 지금 종류 → 넣을 파일 표 열쇠: 일일수입통계 = 매출 합계 · 기간별처방통계 = 처방량 · 위쪽 표 = 날 합계 · 아래쪽 표 = 환자 목록 */
const FILE_KEY: Readonly<Record<ReadKind, FileKey>> = { income: 'paysum', rx: 'rxqty', visits: 'daysum', visitPatients: 'dayppl' }

type MergeRefused = Extract<UisMergeFileIn, { status: 'refused' }>

/** 받지 않음. columns · row는 있을 때만 싣는다(옛 모드 결과 모양과 같게) */
function mergeRefused(code: UisRefuseCode, kind: FileKey | null, span: DateRange | null, more: { columns?: string[]; row?: number } = {}): MergeRefused {
  const result: MergeRefused = { status: 'refused', code, kind, span: span === null ? null : { from: span.from, to: span.to } }
  if (more.columns !== undefined) result.columns = more.columns
  if (more.row !== undefined) result.row = more.row
  return result
}

/**
 * 한 역할에 칸이 둘 — 처방 기록 밖 종류는 E-UIS-KIND(design.md §2-2). 어느 종류인지 정하지 못한 것이라 옛 E-UIS-KIND처럼 종류 · 기간은 싣지 않고
 * 겹친 머리 칸 이름만 싣는다
 */
const kindTwice = (columns: string[]): MergeRefused => mergeRefused('E-UIS-KIND', null, null, { columns })

function readMerge(grid: Grid, today: string): UisMergeFileIn {
  const hit = findMergeHeader(grid)
  if (hit === null) return mergeRefused('E-UIS-KIND', null, null)
  const labels = readLabels(grid, hit.at)
  switch (hit.kind) {
    case 'rxlog':
      return mergeRxlog(grid, hit.at, labels, today)
    case 'paid':
      return mergePaid(grid, hit.at, labels, today)
    case 'codes':
      return mergeCodes(grid, hit.at, hit.header)
    case 'visitPatients':
      return mergePeople(grid, hit.at, hit.header, labels, today)
    default:
      return fromClassic(readClassic(grid, { kind: hit.kind, at: hit.at, header: hit.header }, today))
  }
}

/**
 * 처방 기록(AC-11103.1·4·5): 기간 글(`[기 간]`·`[조 회 일]`)을 못 읽으면 E-UIS-DATE, 그 밖 차례는 readRxlog(칸 모양 → 기간 글 FUTURE → 줄 → DATE → 줄 날짜 FUTURE).
 * 조건(filtersOk)은 보지 않는다 — 특정처방병명 기록은 처방 칸에 코드가 들어가는 화면이라서
 */
function mergeRxlog(grid: Grid, at: number, labels: ReadonlyMap<string, Cell>, today: string): UisMergeFileIn {
  const period = mergeSpanOf(labels)
  if (period === 'bad') return mergeRefused('E-UIS-DATE', 'rxlog', null)
  const body = readRxlog(grid, at, period, today)
  if (body.ok) return { status: 'read', read: body.value }
  switch (body.code) {
    case 'E-UIS-RXLOG-SHAPE':
      return mergeRefused(body.code, 'rxlog', period, { columns: body.columns })
    case 'E-UIS-FUTURE':
      return mergeRefused(body.code, 'rxlog', body.span)
    case 'E-UIS-DATE':
      return mergeRefused(body.code, 'rxlog', period)
    default:
      return mergeRefused(body.code, 'rxlog', period, { row: body.row })
  }
}

/** 환자별 수납(AC-11104.1~4): 기간 글을 못 읽으면 E-UIS-DATE, 나머지는 readPaid. 조건은 보지 않는다 */
function mergePaid(grid: Grid, at: number, labels: ReadonlyMap<string, Cell>, today: string): UisMergeFileIn {
  const period = mergeSpanOf(labels)
  if (period === 'bad') return mergeRefused('E-UIS-DATE', 'paid', null)
  const body = readPaid(grid, at, period, today)
  if (body.ok) return { status: 'read', read: body.value }
  if (body.code === 'E-UIS-KIND') return kindTwice(body.columns ?? [])
  return mergeRefused(body.code, 'paid', period, { row: body.row })
}

/** 처방 목록(AC-11105.1): 날을 덮지 않아 기간 글 · 조건을 보지 않는다. 한 역할에 칸이 둘이면 E-UIS-KIND */
function mergeCodes(grid: Grid, at: number, header: string[]): UisMergeFileIn {
  const roles = roleIndex(header, CODES_HEAD.roles)
  if (!roles.ok) return kindTwice(roles.columns)
  const body = readCodes({ grid, at, header, col: roles.index })
  if (body.ok) return { status: 'read', read: body.value }
  return mergeRefused(body.code, 'codes', null, { row: body.row })
}

/**
 * 환자 목록(아래쪽 표, AC-11105.3) — 어떤 기간이든 기간 덩어리 하나. 지금 종류라 차례는 지금처럼 칸(E-UIS-COLUMN) → 기간 → 조건(E-UIS-FILTER) → 줄이고,
 * 더 읽는 역할(보험구분 · 진료실 · 주소 · 날)에 칸이 둘이면 E-UIS-KIND. 덮는 날 = 기간 글, 없으면 날 칸의 줄 날짜 처음 ~ 끝(날 칸도 없으면 E-UIS-DATE).
 * 기간 글 또는 줄 날짜 끝이 오늘 뒤면 E-UIS-FUTURE
 */
function mergePeople(grid: Grid, at: number, header: string[], labels: ReadonlyMap<string, Cell>, today: string): UisMergeFileIn {
  const period = mergeSpanOf(labels)
  const shown = period === 'bad' ? null : period
  const base = columnIndex(header, READ_COLUMNS.visitPatients)
  if (!base.ok) return mergeRefused('E-UIS-COLUMN', 'dayppl', shown, { columns: base.columns })
  const extra = roleIndex(header, PEOPLE_EXTRA_HEAD.roles)
  if (!extra.ok) return kindTwice(extra.columns)
  if (period === 'bad' || (period === null && extra.index.day === undefined)) return mergeRefused('E-UIS-DATE', 'dayppl', null)
  if (period !== null && compareYmd(period.to, today) > 0) return mergeRefused('E-UIS-FUTURE', 'dayppl', period)
  if (!filtersOk(labels)) return mergeRefused('E-UIS-FILTER', 'dayppl', period)

  const body = readVisitPeopleMerge({ grid, at, header, col: { ...base.index, ...extra.index } }, period)
  if (!body.ok) return mergeRefused(body.code, 'dayppl', period, { row: body.row })
  const { read } = body.value
  if (compareYmd(read.span.to, today) > 0) return mergeRefused('E-UIS-FUTURE', 'dayppl', read.span)
  return { status: 'read', read }
}

/** 날 합계 · 처방량 · 매출 합계: 옛 모드 읽기 그대로, 종류만 넣을 파일 표 열쇠로(예약은 그대로 건너뜀, AC-11106.3) */
function fromClassic(result: UisFileResult): UisMergeFileIn {
  switch (result.status) {
    case 'skipped':
      // 옛 모드가 건너뛰는 것은 예약환자통계뿐이다
      return result.kind === 'rsv' || result.kind === 'rsvPatients' ? { ...result, kind: result.kind } : mergeRefused('E-UIS-KIND', null, null)
    case 'refused': {
      const kind = result.kind === null || result.kind === 'rsv' || result.kind === 'rsvPatients' ? null : FILE_KEY[result.kind]
      return mergeRefused(result.code, kind, result.span, { columns: result.columns, row: result.row })
    }
    case 'read': {
      const { read } = result
      switch (read.kind) {
        case 'income':
          return { status: 'read', read: { kind: 'paysum', span: read.span, row: read.row } }
        case 'rx':
          return { status: 'read', read: { kind: 'rxqty', span: read.span, payload: read.payload } }
        case 'visits':
          return { status: 'read', read: { kind: 'daysum', span: read.span, days: read.days } }
        case 'visitPatients':
          // 합치기 모드의 아래쪽 표는 mergePeople이 읽는다 — 이 길로 오지 않는다
          return mergeRefused('E-UIS-KIND', null, null)
      }
    }
  }
}
