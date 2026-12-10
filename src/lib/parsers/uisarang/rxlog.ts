import { compareYmd } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { Cell, Grid } from '@/types/parse'
import type { RxlogRow, UisMergeRead, Ymd } from '@/types/uisMerge'
import { badRow, dayOf, findRoles, ok, squash, textOf, type Body } from './cells'

// 처방 기록(진료실 Ctrl+F '특정처방병명 기록') 읽기(specs/uis-merge design.md §2-2 · §2-3, REQ-11103) [환자 자료 구역].
// 줄마다 (차트번호, 내원일, 사용자코드)와 처방명 · 진료의 · 초/재진 · 진료실 · 수진자명을 Worker 메모리에만 남긴다.
// 수진자명은 줄의 patient 칸에만 두고(합본 첫 장 '성명' 말고 어디에도 쓰지 않음, AC-11103.6), 받지 않은 답에는 번호 · 머리 칸 이름 · 날짜만 싣는다

type RxlogRole = 'chart' | 'code' | 'day' | 'name' | 'doctor' | 'first' | 'room' | 'patient'

/**
 * 종류 표에 넣을 머리 칸(TASK-11 merge 모드 종류 표). roles = 역할 → 칸 이름 후보(squash 비교),
 * need = 알아보는 데 꼭 있는 역할(날 칸은 알아본 뒤 이 파일이 보고 없으면 E-UIS-RXLOG-SHAPE — AC-11103.4),
 * not = 있으면 처방 기록이 아닌 칸(비트 '환자별 소모 통계'의 외래/입원 · 기간별처방통계의 총액)
 */
export const RXLOG_HEAD: {
  readonly roles: Readonly<Record<RxlogRole, readonly string[]>>
  readonly need: readonly RxlogRole[]
  readonly not: readonly string[]
} = {
  roles: {
    chart: ['차트번호', '차트'],
    code: ['사용자코드', '처방코드', '코드'],
    day: ['내원일', '진료일', '처방일', '처방일자', '일자'],
    name: ['처방명', '처방명칭', '명칭'],
    doctor: ['진료의', '주치의', '진료의사'],
    first: ['초/재진', '초재진', '초재진구분'],
    room: ['진료실'],
    patient: ['수진자명', '성명', '환자명'],
  },
  need: ['chart', 'code'],
  not: ['외래/입원', '총액'],
}

/** 이 파일이 꼭 읽어야 하는 역할(못 찾으면 칸 모양 오류, 못 읽는 줄은 E-UIS-ROW) */
const MUST: readonly RxlogRole[] = ['chart', 'code', 'day']
const TOTAL = '합계'
const FIRST = '초진'
const RETURNING = '재진'

export type RxlogRead = Extract<UisMergeRead, { kind: 'rxlog' }>

/**
 * 처방 기록 읽기의 답: cells.ts `Body` 꼴(ok · E-UIS-ROW 줄 번호)에 이 종류가 내는 번호 셋을 더한 것.
 * E-UIS-RXLOG-SHAPE columns = 빠진 역할의 첫 후보 이름 또는 한 역할에 겹친 머리 칸 이름(머리 줄 차례, 같은 이름은 한 번),
 * E-UIS-FUTURE span = 덮으려던 날(위 기간 글 또는 줄 날짜 처음 ~ 끝)
 */
export type RxlogBody =
  | Body<RxlogRead>
  | { ok: false; code: 'E-UIS-RXLOG-SHAPE'; columns: string[] }
  | { ok: false; code: 'E-UIS-DATE' }
  | { ok: false; code: 'E-UIS-FUTURE'; span: DateRange }

const isBlank = (row: readonly Cell[]) => row.every((cell) => squash(cell) === '')
const sameRow = (row: readonly Cell[], header: readonly string[]) => {
  const length = Math.max(row.length, header.length)
  for (let c = 0; c < length; c++) if (squash(row[c]) !== (header[c] ?? '')) return false
  return true
}

/** 차트번호: 글자는 앞뒤 빈칸만 뺀 그대로(앞 0 지킴), 숫자 칸은 0 이상 정수 글자. 못 읽으면 null */
function chartOf(cell: Cell | undefined): string | null {
  if (typeof cell === 'number') return Number.isSafeInteger(cell) && cell >= 0 ? String(cell) : null
  const text = textOf(cell)
  return text === '' ? null : text
}

/** 있으면 읽는 글자 칸: 빈칸이면 null */
function optionalText(row: readonly Cell[], at: number | null): string | null {
  if (at === null) return null
  const text = textOf(row[at])
  return text === '' ? null : text
}

/** 초/재진: 초진을 담으면 참, 재진을 담으면 거짓, 비었거나 그 밖이면 모름(null) */
function firstOf(row: readonly Cell[], at: number | null): boolean | null {
  const text = at === null ? '' : squash(row[at])
  return text.includes(FIRST) ? true : text.includes(RETURNING) ? false : null
}

/**
 * 처방 기록 격자 → 줄들(design.md §2-2). at = 머리 줄 차례(0부터) · period = 위 꼬리 기간 글(없으면 null) · today = 한국 오늘.
 * 차례: 칸 모양(RXLOG-SHAPE) → 기간 글이 오늘 뒤(FUTURE) → 줄(못 읽는 줄 · 기간 밖 줄은 E-UIS-ROW) → 날 없음(DATE) → 줄 날짜가 오늘 뒤(FUTURE).
 * 빈 줄 · 다시 나온 머리 줄 · 합계 줄은 건너뛰고, 같은 (차트번호, 내원일, 사용자코드)는 먼저 나온 줄 하나만 둔다.
 * 줄 번호는 빈 줄을 뺀 위에서의 차례(1부터, readGrid 격자면 차례 + 1과 같다)
 */
export function readRxlog(grid: Grid, at: number, period: DateRange | null, today: Ymd): RxlogBody {
  const headerRow = grid[at] ?? []
  const hits = findRoles(headerRow, RXLOG_HEAD.roles)
  const header = headerRow.map(squash)

  for (const role of Object.keys(RXLOG_HEAD.roles) as RxlogRole[]) {
    if (hits[role] !== 'twice') continue
    const names = new Set(RXLOG_HEAD.roles[role].map(squash))
    return { ok: false, code: 'E-UIS-RXLOG-SHAPE', columns: [...new Set(header.filter((name) => names.has(name)))] }
  }
  const col = (role: RxlogRole): number | null => {
    const hit = hits[role]
    return typeof hit === 'number' ? hit : null
  }
  const missing = MUST.find((role) => col(role) === null)
  if (missing !== undefined) return { ok: false, code: 'E-UIS-RXLOG-SHAPE', columns: [RXLOG_HEAD.roles[missing][0]] }
  const [chartAt, codeAt, dayAt] = MUST.map((role) => col(role) ?? -1)

  if (period !== null && compareYmd(period.to, today) > 0) return { ok: false, code: 'E-UIS-FUTURE', span: { from: period.from, to: period.to } }

  const rows: RxlogRow[] = []
  const seen = new Set<string>()
  let n = 0
  for (let i = 0; i < grid.length; i++) {
    const row = grid[i]
    if (isBlank(row)) continue
    n++
    if (i <= at || sameRow(row, header) || row.some((cell) => squash(cell) === TOTAL)) continue
    const chart = chartOf(row[chartAt])
    const code = textOf(row[codeAt])
    const day = dayOf(row[dayAt])
    if (chart === null || code === '' || day === null) return badRow(n)
    if (period !== null && (compareYmd(day, period.from) < 0 || compareYmd(day, period.to) > 0)) return badRow(n)
    const key = `${chart}\u0000${day}\u0000${code}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      chart,
      day,
      code,
      name: optionalText(row, col('name')),
      doctor: optionalText(row, col('doctor')),
      first: firstOf(row, col('first')),
      room: optionalText(row, col('room')),
      patient: optionalText(row, col('patient')),
    })
  }

  let covered: DateRange
  if (period !== null) covered = { from: period.from, to: period.to }
  else if (rows.length === 0) return { ok: false, code: 'E-UIS-DATE' }
  else {
    const days = rows.map((row) => row.day).sort(compareYmd)
    covered = { from: days[0], to: days[days.length - 1] }
  }
  if (compareYmd(covered.to, today) > 0) return { ok: false, code: 'E-UIS-FUTURE', span: covered }
  return ok({ kind: 'rxlog', covered, rows })
}
