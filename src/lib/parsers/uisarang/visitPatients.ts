import { compareYmd, isYmd } from '@/lib/analytics/dates'
import { AGE_BANDS } from '@/lib/analytics/patientMix'
import { toRegion } from '@/lib/parsers/region'
import { validateUisAgePayload } from '@/lib/payload/uisarang'
import type { DateRange } from '@/types/dates'
import type { Cell } from '@/types/parse'
import type { UisAgePayload, UisRead, UisSpan } from '@/types/uisarang'
import type { PersonRow, UisMergeRead, Ymd } from '@/types/uisMerge'
import { badRow, bodyRows, dayOf, ok, squash, textOf, type Body, type Sheet } from './cells'

// 내원일별 아래쪽 표 → 그날 나이대 수(specs/uisarang-upload design.md §4-4) [환자 자료 구역].
// 차트번호는 '환자 줄인가'만 보고 버리고, 주민등록번호는 이 Worker 안에서 나이 띠 하나로만 바뀐다.
// 수진자명·보험구분·진료실·전화·주소·휴대전화 칸은 읽지 않는다. 결과에는 띠마다 수만 남는다.
// 합치기 모드(readVisitPeopleMerge, specs/uis-merge design.md §2-3, TASK-5)는 아무 기간이나 받아 기간 덩어리 하나로 두고,
// 줄마다 차트번호 · 생년월일 · 성별 · 동네 · 보험구분 · 진료실 · 신규를 남긴다(통계 Worker 메모리에서만 — 화면 답에 싣지 않음).
// 주민번호 · 주소 원문 · 전화 · 휴대전화 · 수진자명은 읽은 자리에서 버린다

const CHART = /^\d{1,12}$/
const RRN_HEAD = /^\d{7}$/
const NEW = '신규'
const NO_BIRTH_AT = AGE_BANDS.length // 열째 칸 = 생년월일 없음
/** 나이대 칸 수: 10살 띠 아홉 + 열째 칸(생년월일 없음) */
export const AGE_ROWS = AGE_BANDS.length + 1

function isChart(cell: Cell | undefined): boolean {
  if (typeof cell === 'number') return Number.isSafeInteger(cell) && cell >= 0 && String(cell).length <= 12
  return typeof cell === 'string' && CHART.test(cell.trim())
}

const ymdNumber = (ymd: string) => Number(ymd.replaceAll('-', ''))

// 주민등록번호 앞 일곱 자 → 생년월일 · 성별. 일곱째 자리 1·2·5·6 → 1900년대, 3·4·7·8 → 2000년대, 9·0 → 1800년대 · 홀수 M, 짝수 F.
// 앞 일곱 자가 숫자가 아니면 둘 다 null, 없는 날이면 생년월일만 null
function rrnOf(cell: Cell | undefined): { birth: Ymd | null; sex: 'M' | 'F' | null } {
  const head = (cell === null || cell === undefined ? '' : String(cell)).replace(/[\s-]/g, '').slice(0, 7)
  if (!RRN_HEAD.test(head)) return { birth: null, sex: null }
  const century = '1256'.includes(head[6]) ? 1900 : '3478'.includes(head[6]) ? 2000 : 1800
  const birth = `${century + Number(head.slice(0, 2))}-${head.slice(2, 4)}-${head.slice(4, 6)}`
  return { birth: isYmd(birth) ? birth : null, sex: Number(head[6]) % 2 === 1 ? 'M' : 'F' }
}

/**
 * 나이대 규칙 하나(specs/uisarang-upload design.md §4-4 · specs/uis-merge design.md §8): 생년월일 → 그날 만 나이의 10살 띠 자리(80살 넘으면 마지막 띠).
 * 생년월일이 없거나 그날 뒤면 열째 칸. 옛 칸 · 합치기 모드 하루 · 합치기 저장 계획(lib/payload/uisMerge.ts)이 모두 이 함수를 쓴다
 */
export function ageBandOf(birth: Ymd | null, day: string): number {
  if (birth === null || compareYmd(birth, day) > 0) return NO_BIRTH_AT
  const age = Math.floor((ymdNumber(day) - ymdNumber(birth)) / 10000)
  return Math.min(Math.floor(age / 10), AGE_BANDS.length - 1)
}

// 그날 환자들 → 나이대 저장 모양(검사를 못 지나면 null)
function agePayloadOf(people: ReadonlyArray<{ birth: Ymd | null; isNew: boolean }>, day: string): UisAgePayload | null {
  const bands = Array<number>(AGE_ROWS).fill(0)
  const newBands = Array<number>(AGE_ROWS).fill(0)
  for (const p of people) {
    const at = ageBandOf(p.birth, day)
    bands[at]++
    if (p.isNew) newBands[at]++
  }
  const newPatients = people.filter((p) => p.isNew).length
  return validateUisAgePayload({ v: 1, patients: people.length, newPatients, bands, newBands })
}

export function readVisitPatients(sheet: Sheet, span: UisSpan): Body<UisRead> {
  const { col } = sheet
  const people: Array<{ birth: Ymd | null; isNew: boolean }> = []
  for (const { row } of bodyRows(sheet)) {
    if (!isChart(row[col['차트번호']])) continue // 합계·쪽 표시·빈 차트번호 줄
    people.push({ birth: rrnOf(row[col['주민등록번호']]).birth, isNew: squash(row[col['신규환자']]) === NEW })
  }
  if (people.length === 0) return badRow()
  const payload = agePayloadOf(people, span.from)
  return payload === null ? badRow() : ok({ kind: 'visitPatients', span, payload })
}

// ── 합치기 모드(specs/uis-merge, TASK-5) ─────────────────────────────

/**
 * 합치기 모드에서 지금 칸(`차트번호` · `주민등록번호` · `신규환자` — 지금 kind.ts 그대로)에 더 읽는 역할(design.md §2-2 표, squash로 견줌).
 * 꼭 있는 칸 · 없어야 하는 칸은 더하지 않는다(지금 그대로). 한 역할에 칸이 둘이면 종류 알아보기(TASK-11)가 E-UIS-KIND로 막는다
 */
export const PEOPLE_EXTRA_HEAD = {
  roles: {
    insurance: ['보험구분'],
    room: ['진료실'],
    address: ['주소'],
    day: ['내원일', '진료일', '일자'],
  },
  need: [],
  not: [],
} as const

export type PeopleExtraRole = keyof typeof PEOPLE_EXTRA_HEAD.roles
export type PeopleRead = Extract<UisMergeRead, { kind: 'dayppl' }>
/** 기간 덩어리 + 덩어리가 하루면 지금 나이대 셈(옛 길 readVisitPatients와 같은 값), 아니면 null */
export type PeopleMerge = { read: PeopleRead; age: UisAgePayload | null }

// 차트번호: 글자는 앞뒤 빈칸만 떼고, 숫자로 읽힌 칸은 정수 글자. 환자 줄이 아니면 null
const chartOf = (cell: Cell | undefined): string | null => (isChart(cell) ? textOf(cell) : null)

const textOrNull = (cell: Cell | undefined): string | null => {
  const text = textOf(cell)
  return text === '' ? null : text
}

/**
 * 환자 목록(아래쪽 표) → 기간 덩어리 하나(design.md §2-3 · §3-1, AC-11105.3).
 * sheet.col = `차트번호` · `주민등록번호` · `신규환자`(지금 칸 이름) + 있으면 PEOPLE_EXTRA_HEAD 역할(insurance · room · address · day) → 칸 자리.
 * label = 위 꼬리 기간 글(없으면 null). 덩어리 기간 = label, 없으면 줄 날짜 처음 ~ 끝(날 칸 있는 판).
 * 줄 날 = 날 칸 값, 날 칸이 없고 덩어리가 하루면 그 날, 아니면 null(날 없는 줄 — 신규 후보는 합치기 쪽이 정함, design.md §3-4).
 * 차트번호가 1~12자리 숫자가 아닌 줄(합계 · 쪽 표시)은 건너뛴다. 날 칸 있는 판에서 환자 줄 날을 못 읽거나 기간 밖이면 그 줄 번호로 E-UIS-ROW.
 * 날 칸도 기간 글도 없거나 환자 줄이 없으면 E-UIS-ROW(앞쪽은 종류 읽기가 먼저 E-UIS-DATE로 막는 길)
 */
export function readVisitPeopleMerge(sheet: Sheet, label: DateRange | null): Body<PeopleMerge> {
  const { col } = sheet
  const dated = 'day' in col
  if (!dated && label === null) return badRow()
  const oneDay = label !== null && label.from === label.to ? label.from : null
  const rows: PersonRow[] = []
  for (const { row, n } of bodyRows(sheet)) {
    const chart = chartOf(row[col['차트번호']])
    if (chart === null) continue // 합계·쪽 표시·빈 차트번호 줄
    let day: Ymd | null = oneDay
    if (dated) {
      day = dayOf(row[col.day])
      if (day === null) return badRow(n)
      if (label !== null && (compareYmd(day, label.from) < 0 || compareYmd(day, label.to) > 0)) return badRow(n)
    }
    const { birth, sex } = rrnOf(row[col['주민등록번호']])
    rows.push({
      chart,
      day,
      birth,
      sex,
      area: toRegion(textOf(row[col.address])),
      insurance: textOrNull(row[col.insurance]),
      room: textOrNull(row[col.room]),
      isNew: squash(row[col['신규환자']]) === NEW,
    })
  }
  if (rows.length === 0) return badRow()
  const span = label ?? spanOfDays(rows.map((p) => p.day as Ymd))
  if (span.from !== span.to) return ok({ read: { kind: 'dayppl', span: { from: span.from, to: span.to }, rows }, age: null })
  const age = agePayloadOf(rows, span.from)
  return age === null ? badRow() : ok({ read: { kind: 'dayppl', span: { from: span.from, to: span.to }, rows }, age })
}

// 줄 날짜들의 처음 ~ 끝
function spanOfDays(days: readonly Ymd[]): DateRange {
  let from = days[0]
  let to = days[0]
  for (const day of days) {
    if (compareYmd(day, from) < 0) from = day
    if (compareYmd(day, to) > 0) to = day
  }
  return { from, to }
}
