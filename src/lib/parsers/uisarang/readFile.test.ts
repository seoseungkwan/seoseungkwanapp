import { describe, expect, it } from 'vitest'
import { MAX_BYTES } from '@/lib/parsers/common'
import { toRegion } from '@/lib/parsers/region'
import type { DateRange } from '@/types/dates'
import type { CodeRow, PaidRow, PersonRow, RxlogRow } from '@/types/uisMerge'
import type { UisFileResult } from '@/types/uisarang'
import { BIT_HEADER } from '../../../../fixtures/make-fake-fixtures'
import { makeFakeUisarang, UIS_FAKE_TODAY } from '../../../../fixtures/make-fake-uisarang'
import { readUisFile } from './readFile'
import {
  bookBytes,
  bookSheets,
  codesRows,
  FAKE_TEXTS,
  gridRowOf,
  incomeRows,
  PATIENT_LINES,
  patientRows,
  paidRows,
  rsvPatientRows,
  rsvRows,
  rxlogRows,
  rxRows,
  TODAY,
  visitsRows,
  type Row,
} from './testBooks'

// 파일 하나 읽기 merge 모드(specs/uis-merge design.md §2-1 · §2-2, TASK-11). classic(옛 모드)은 지금과 한 글자도 같다.
// 엑셀은 testBooks 꾸러미 · TASK-2 생성기로 메모리에서 만든다. 환자 글자는 모두 지어낸 것이다

const SLOW = { timeout: 60_000 }
const TWO_DAYS: DateRange = { from: '2026-11-02', to: '2026-11-03' }
const DAY2: DateRange = { from: '2026-11-02', to: '2026-11-02' }
const DAY3: DateRange = { from: '2026-11-03', to: '2026-11-03' }
const MONTH: DateRange = { from: '2026-11-01', to: '2026-11-30' }
const MONTH_TEXT = '2026-11-01 ~ 2026-11-30' // 한 달을 읽는 시험은 오늘을 UIS_FAKE_TODAY(한 달 뒤)로

const merge = (rows: readonly Row[], today = TODAY) => readUisFile(bookBytes(rows), today, 'merge')
const classic = (rows: readonly Row[], today = TODAY) => readUisFile(bookBytes(rows), today)
const refusedOf = (code: string, kind: string | null, span: DateRange | null, more: Record<string, unknown> = {}) => ({
  status: 'refused',
  code,
  kind,
  span,
  ...more,
})
/** 머리 줄(이름 from이 든 줄)의 칸 이름 바꾸기 */
const renameHead = (rows: readonly Row[], from: string, to: string | null): Row[] =>
  rows.map((row) => (row.includes(from) ? row.map((cell) => (cell === from ? to : cell)) : [...row]))

/** testBooks RXLOG_LINES 여섯 줄을 읽은 것(같은 (차트, 날, 코드) 둘째 줄은 뺌 · 숫자 차트번호는 정수 글자) */
const RXLOG_READ: readonly RxlogRow[] = [
  { chart: '880077', day: '2026-11-02', code: 'PT01', name: '물리치료 표층열', doctor: '원장 A', first: true, room: '원장 A', patient: '홍길동' },
  { chart: '880077', day: '2026-11-02', code: 'IN03', name: '관절강내주사', doctor: '원장 A', first: true, room: '원장 A', patient: '홍길동' },
  { chart: '000881', day: '2026-11-02', code: 'MT30', name: '도수치료 30분', doctor: '원장 B', first: false, room: '원장 B', patient: '김가짜' },
  { chart: '880079', day: '2026-11-03', code: 'ES1', name: '체외충격파 1000타', doctor: '원장 B', first: null, room: '원장 B', patient: '이가명' },
  { chart: '880077', day: '2026-11-03', code: 'PT01', name: '물리치료 표층열', doctor: '원장 A', first: false, room: '원장 A', patient: '홍길동' },
]

/** testBooks PAID_LINES(2026-11-02)를 (차트, 날)마다 칸마다 더한 것 */
const PAID_READ: readonly PaidRow[] = [
  { chart: '880077', day: '2026-11-02', insurance: '건강보험', total: 30_000, covered: 30_000, insurer: 21_000, copay: 9_000, noncovered: 0, paid: 9_000, cash: 9_000, card: 0, cashReceipt: 9_000 },
  { chart: '000881', day: '2026-11-02', insurance: '건강보험', total: 82_900, covered: 12_900, insurer: 9_030, copay: 3_870, noncovered: 70_000, paid: 73_870, cash: 0, card: 73_870, cashReceipt: 0 },
]

/** testBooks CODE_LINES를 읽은 것 */
const CODES_READ: readonly CodeRow[] = [
  { code: 'PT01', claimCode: 'MM042', name: '물리치료 표층열', type: '물리치료', price: 1_050, payKind: '급여' },
  { code: 'IN03', claimCode: 'LA201', name: '관절강내주사', type: '주사', price: 12_000, payKind: '급여' },
  { code: 'MT30', claimCode: null, name: '도수치료 30분', type: '처치', price: 70_000, payKind: '비급여' },
  { code: 'ES1', claimCode: null, name: '체외충격파 1000타', type: '처치', price: 60_000, payKind: '비급여' },
]

const AREA = toRegion('서울시 가짜동 1-2')
const person = (chart: string, birth: string | null, sex: 'M' | 'F' | null, isNew: boolean, day: string | null): PersonRow => ({
  chart,
  day,
  birth,
  sex,
  area: AREA,
  insurance: '건강보험',
  room: '제1진료실',
  isNew,
})

/** 읽은 결과 꺼내기(받지 않았으면 그 결과를 글로 보여 주며 실패) */
function readOf(result: ReturnType<typeof merge>) {
  if (result.status !== 'read') throw new Error(`받지 않음: ${JSON.stringify(result)}`)
  return result.read
}

describe('AC-11103.1 합치기 모드: 처방 기록(특정처방병명 기록)을 알아보고 읽는다', () => {
  it('AC-11103.1: 처방 기록 → rxlog · 덮는 날 = 위 [기 간] 글 · 줄마다 (차트, 날, 코드)와 있는 칸(같은 줄은 하나)', () => {
    expect(merge(rxlogRows())).toStrictEqual({ status: 'read', read: { kind: 'rxlog', covered: TWO_DAYS, rows: RXLOG_READ } })
  })

  it('AC-11103.1: [조 회 일] 라벨도 기간 글 · 기간 글이 넓으면 그 기간을 덮는다(하루·주·달 제한 없음)', () => {
    expect(readOf(merge(rxlogRows({ spanLabel: '조 회 일' })))).toMatchObject({ kind: 'rxlog', covered: TWO_DAYS })
    expect(readOf(merge(rxlogRows({ span: '2026-11-01 ~ 2026-11-05' })))).toMatchObject({ kind: 'rxlog', covered: { from: '2026-11-01', to: '2026-11-05' } })
    expect(readOf(merge(rxlogRows({ span: MONTH_TEXT }), UIS_FAKE_TODAY))).toMatchObject({ covered: MONTH, rows: RXLOG_READ })
  })

  it('AC-11103.1: 기간 글이 없으면 줄 날짜 처음 ~ 끝', () => {
    expect(merge(rxlogRows({ span: null }))).toStrictEqual({ status: 'read', read: { kind: 'rxlog', covered: TWO_DAYS, rows: RXLOG_READ } })
  })

  it('AC-11103.1: 새 종류는 조건(filtersOk)을 보지 않는다 — [외/입 구분] 외래 · [진료실] 원장 A 라벨이 있어도 읽는다', () => {
    const rows = rxlogRows({ filter: '외래', extraLabels: [['[진료실] 원장 A']] })
    expect(readOf(merge(rows))).toMatchObject({ kind: 'rxlog', covered: TWO_DAYS, rows: RXLOG_READ })
  })

  it('AC-11103.1: 날 칸이 없거나 한 역할에 칸이 둘이면 E-UIS-RXLOG-SHAPE(칸 이름 · 기간 글)', () => {
    const noDay: Row[] = [['특정처방병명 기록'], ['[기 간] 2026-11-02 ~ 2026-11-03'], [], ['차트번호', '사용자코드', '처방명'], ['880077', 'PT01', '물리치료']]
    expect(merge(noDay)).toStrictEqual(refusedOf('E-UIS-RXLOG-SHAPE', 'rxlog', TWO_DAYS, { columns: ['내원일'] }))
    const twice = renameHead(rxlogRows(), '처방명', '처방코드') // 코드 역할: 사용자코드 · 처방코드
    expect(merge(twice)).toStrictEqual(refusedOf('E-UIS-RXLOG-SHAPE', 'rxlog', TWO_DAYS, { columns: ['사용자코드', '처방코드'] }))
  })

  it('AC-11103.1: 날을 못 읽는 줄 · 기간 글 밖 줄은 E-UIS-ROW(빈 줄을 뺀 줄 번호)', () => {
    const bad = rxlogRows({ lines: [{ day: '2026-11-02', chart: '880077', code: 'PT01' }, { day: '어제', chart: '880077', code: 'IN03' }] })
    expect(merge(bad)).toStrictEqual(refusedOf('E-UIS-ROW', 'rxlog', TWO_DAYS, { row: gridRowOf(bad, bad.length - 1) }))
    const outside = rxlogRows({ lines: [{ day: '2026-11-05', chart: '880077', code: 'PT01' }] })
    expect(merge(outside)).toStrictEqual(refusedOf('E-UIS-ROW', 'rxlog', TWO_DAYS, { row: gridRowOf(outside, outside.length - 1) }))
  })

  it('AC-11103.1: 기간 글을 못 읽음 · 기간 글도 줄도 없음 → E-UIS-DATE, 오늘 뒤 날 → E-UIS-FUTURE(덮으려던 날)', () => {
    expect(merge(rxlogRows({ span: '어제' }))).toStrictEqual(refusedOf('E-UIS-DATE', 'rxlog', null))
    expect(merge(rxlogRows({ span: '2019-12-31' }))).toStrictEqual(refusedOf('E-UIS-DATE', 'rxlog', null))
    expect(merge(rxlogRows({ span: null, lines: [] }))).toStrictEqual(refusedOf('E-UIS-DATE', 'rxlog', null))
    expect(merge(rxlogRows({ span: '2026-11-27 ~ 2026-11-28' }))).toStrictEqual(refusedOf('E-UIS-FUTURE', 'rxlog', { from: '2026-11-27', to: '2026-11-28' }))
    const later = rxlogRows({ span: null, lines: [{ day: '2026-11-26', chart: '880077', code: 'PT01' }, { day: '2026-11-28', chart: '880077', code: 'PT01' }] })
    expect(merge(later)).toStrictEqual(refusedOf('E-UIS-FUTURE', 'rxlog', { from: '2026-11-26', to: '2026-11-28' }))
    expect(readOf(merge(rxlogRows({ span: `2026-11-02 ~ ${TODAY}` })))).toMatchObject({ covered: { from: '2026-11-02', to: TODAY } })
  })
})

describe('AC-11104.1 합치기 모드: 환자별 수납 · 일일수입통계는 차트번호 칸이 있으면 아니다', () => {
  it('AC-11104.1: 환자별 수납(날 칸 있음) → paid · (차트, 날)마다 칸마다 더함 · 합계 줄 건너뜀', () => {
    expect(merge(paidRows())).toStrictEqual({ status: 'read', read: { kind: 'paid', covered: DAY2, rows: PAID_READ } })
    expect(merge(paidRows({ subtotals: true, repeatEvery: 1 }))).toStrictEqual({ status: 'read', read: { kind: 'paid', covered: DAY2, rows: PAID_READ } })
  })

  it('AC-11104.1: 날 칸 없는 판은 하루 기간 글의 날 · 여러 날 기간 글이면 E-UIS-DATE', () => {
    expect(merge(paidRows({ dated: false }))).toStrictEqual({ status: 'read', read: { kind: 'paid', covered: DAY2, rows: PAID_READ } })
    expect(merge(paidRows({ dated: false, span: MONTH_TEXT }))).toStrictEqual(refusedOf('E-UIS-DATE', 'paid', MONTH))
    expect(merge(paidRows({ dated: false, span: null }))).toStrictEqual(refusedOf('E-UIS-DATE', 'paid', null))
  })

  it('AC-11104.1: 날 칸 있는 판 — 기간 글이 없으면 줄 날짜 처음 ~ 끝 · [기 간] 라벨도 받음', () => {
    const lines = [
      { day: '2026-11-02', chart: '880077', total: 1_000 },
      { day: '2026-11-04', chart: '880078', total: 2_000 },
    ]
    expect(readOf(merge(paidRows({ lines, span: null })))).toMatchObject({ kind: 'paid', covered: { from: '2026-11-02', to: '2026-11-04' } })
    expect(readOf(merge(paidRows({ lines, span: MONTH_TEXT, spanLabel: '기 간' }), UIS_FAKE_TODAY))).toMatchObject({ kind: 'paid', covered: MONTH })
  })

  it('AC-11104.1: 새 종류는 조건(filtersOk)을 보지 않는다', () => {
    expect(merge(paidRows({ filter: '외래' }))).toStrictEqual({ status: 'read', read: { kind: 'paid', covered: DAY2, rows: PAID_READ } })
  })

  it('AC-11104.1: 한 역할에 칸이 둘이면 E-UIS-KIND(겹친 칸 이름) · 금액을 못 읽는 줄 E-UIS-ROW · 오늘 뒤 E-UIS-FUTURE', () => {
    expect(merge(renameHead(paidRows(), '수진자명', '수납일'))).toStrictEqual(refusedOf('E-UIS-KIND', null, null, { columns: ['일자', '수납일'] }))
    const bad = paidRows({ lines: [{ day: '2026-11-02', chart: '880077', total: '많이' }], total: 'none' })
    expect(merge(bad)).toStrictEqual(refusedOf('E-UIS-ROW', 'paid', DAY2, { row: gridRowOf(bad, bad.length - 1) }))
    const future = paidRows({ span: '2026-11-28', lines: [{ day: '2026-11-28', chart: '880077', total: 1_000 }] })
    expect(merge(future)).toStrictEqual(refusedOf('E-UIS-FUTURE', 'paid', { from: '2026-11-28', to: '2026-11-28' }))
    expect(merge(paidRows({ span: '어제' }))).toStrictEqual(refusedOf('E-UIS-DATE', 'paid', null))
  })

  it('AC-11104.1: 일일수입통계(차트번호 칸 없음)는 합치기 모드에서도 매출 합계(paysum) — 옛 모드와 같은 줄', () => {
    const old = classic(incomeRows())
    if (old.status !== 'read' || old.read.kind !== 'income') throw new Error('옛 모드가 읽지 못함')
    expect(merge(incomeRows())).toStrictEqual({ status: 'read', read: { kind: 'paysum', span: old.read.span, row: old.read.row } })
  })
})

describe('AC-11105.1 · AC-11105.3 합치기 모드: 처방 목록 · 환자 목록(기간 덩어리)', () => {
  it('AC-11105.1: 처방 목록 → codes(날을 덮지 않아 기간 글 · 조건을 보지 않는다)', () => {
    expect(merge(codesRows())).toStrictEqual({ status: 'read', read: { kind: 'codes', rows: CODES_READ } })
    expect(merge(codesRows({ span: '2027-01-01', filter: '외래' }))).toStrictEqual({ status: 'read', read: { kind: 'codes', rows: CODES_READ } })
  })

  it('AC-11105.1: 한 역할에 칸이 둘이면 E-UIS-KIND(겹친 칸 이름) · 단가를 못 읽는 줄은 E-UIS-ROW', () => {
    expect(merge(renameHead(codesRows(), '급비', '유형'))).toStrictEqual(refusedOf('E-UIS-KIND', null, null, { columns: ['구분', '유형'] }))
    const bad = codesRows({ lines: [{ code: 'PT01', claim: 'MM042', name: '물리치료', price: '비쌈' }] })
    expect(merge(bad)).toStrictEqual(refusedOf('E-UIS-ROW', 'codes', null, { row: gridRowOf(bad, bad.length - 1) }))
  })

  it('AC-11105.3: 환자 목록 하루 → dayppl 덩어리(줄 날 = 그 날) · 생년월일 · 성별 · 동네 · 보험구분 · 진료실 · 신규', () => {
    const read = readOf(merge(patientRows()))
    if (read.kind !== 'dayppl') throw new Error(read.kind)
    expect(read.span).toStrictEqual(DAY3)
    expect(read.rows).toHaveLength(PATIENT_LINES.length)
    expect(read.rows.map((p) => p.chart)).toStrictEqual(PATIENT_LINES.map((p) => String(p.chart)))
    expect(read.rows[0]).toStrictEqual(person('880077', '1990-01-01', 'M', true, '2026-11-03'))
    expect(read.rows[1]).toStrictEqual(person('880078', '2016-11-04', 'F', false, '2026-11-03'))
  })

  it('AC-11105.3: 환자 목록 한 달(날 칸 없음) → 기간 덩어리 하나 · 줄 날 없음(옛 모드는 E-UIS-ONE-DAY)', () => {
    const read = readOf(merge(patientRows({ span: MONTH_TEXT }), UIS_FAKE_TODAY))
    if (read.kind !== 'dayppl') throw new Error(read.kind)
    expect(read.span).toStrictEqual(MONTH)
    expect(read.rows[0]).toStrictEqual(person('880077', '1990-01-01', 'M', true, null))
    expect(classic(patientRows({ span: MONTH_TEXT }))).toStrictEqual(refusedOf('E-UIS-ONE-DAY', 'visitPatients', MONTH))
  })

  it('AC-11105.3: 날 칸 있는 판 — 기간 글이 없으면 줄 날짜 처음 ~ 끝', () => {
    const lines = PATIENT_LINES.slice(0, 3).map((p, i) => ({ ...p, day: `2026-11-0${i + 2}` }))
    const read = readOf(merge(patientRows({ dated: true, span: null, lines })))
    if (read.kind !== 'dayppl') throw new Error(read.kind)
    expect(read.span).toStrictEqual({ from: '2026-11-02', to: '2026-11-04' })
    expect(read.rows.map((p) => p.day)).toStrictEqual(['2026-11-02', '2026-11-03', '2026-11-04'])
  })

  it('AC-11105.3: 날 칸도 기간 글도 없음 · 기간 글을 못 읽음 → E-UIS-DATE, 오늘 뒤 → E-UIS-FUTURE', () => {
    expect(merge(patientRows({ span: null }))).toStrictEqual(refusedOf('E-UIS-DATE', 'dayppl', null))
    expect(merge(patientRows({ span: '어제' }))).toStrictEqual(refusedOf('E-UIS-DATE', 'dayppl', null))
    expect(merge(patientRows({ span: '2026-11-28' }))).toStrictEqual(refusedOf('E-UIS-FUTURE', 'dayppl', { from: '2026-11-28', to: '2026-11-28' }))
    const later = PATIENT_LINES.slice(0, 2).map((p, i) => ({ ...p, day: i === 0 ? '2026-11-26' : '2026-11-28' }))
    expect(merge(patientRows({ dated: true, span: null, lines: later }))).toStrictEqual(refusedOf('E-UIS-FUTURE', 'dayppl', { from: '2026-11-26', to: '2026-11-28' }))
  })

  it('AC-11105.3: 지금 종류라 칸(E-UIS-COLUMN) · 조건(E-UIS-FILTER)은 지금처럼, 더 읽는 역할에 칸이 둘이면 E-UIS-KIND', () => {
    expect(merge(renameHead(patientRows(), '주민등록번호', null))).toStrictEqual(refusedOf('E-UIS-COLUMN', 'dayppl', DAY3, { columns: ['주민등록번호'] }))
    expect(merge(patientRows({ filter: '외래' }))).toStrictEqual(refusedOf('E-UIS-FILTER', 'dayppl', DAY3))
    expect(merge(renameHead(patientRows({ dated: true }), '수진자명', '진료일'))).toStrictEqual(refusedOf('E-UIS-KIND', null, null, { columns: ['내원일', '진료일'] }))
  })

  it('AC-11105.3: 날 칸 있는 판에서 기간 글 밖 줄은 E-UIS-ROW', () => {
    const lines = [{ ...PATIENT_LINES[0], day: '2026-11-03' }, { ...PATIENT_LINES[1], day: '2026-11-05' }]
    const rows = patientRows({ dated: true, lines })
    expect(merge(rows)).toStrictEqual(refusedOf('E-UIS-ROW', 'dayppl', DAY3, { row: gridRowOf(rows, rows.length - 1) }))
  })
})

describe('AC-11106.1 합치기 모드: 지금 종류(날 합계 · 처방량 · 매출 합계)는 지금 읽기 그대로 종류 열쇠만 바뀐다', () => {
  const KEY = { income: 'paysum', rx: 'rxqty', visits: 'daysum' } as const
  /** 옛 모드 결과 → 합치기 모드에서 기대하는 결과(종류 이름만 열쇠로) */
  function asMerge(result: UisFileResult) {
    if (result.status === 'read') {
      const { kind, ...rest } = result.read
      return { status: 'read', read: { kind: KEY[kind as keyof typeof KEY], ...rest } }
    }
    if (result.status === 'refused') return { ...result, kind: result.kind === null ? null : KEY[result.kind as keyof typeof KEY] }
    return result
  }

  it.each([
    ['일일수입통계', incomeRows()],
    ['기간별처방통계', rxRows()],
    ['위쪽 표', visitsRows()],
    ['일일수입통계 한 주(E-UIS-ONE-DAY)', incomeRows({ span: '2026-11-02 ~ 2026-11-08' })],
    ['기간별처방통계 조건(E-UIS-FILTER)', rxRows({ filter: '외래' })],
    ['기간별처방통계 합계 틀림(E-UIS-TOTAL)', rxRows({ total: 1 })],
    ['위쪽 표 나흘(E-UIS-PERIOD)', visitsRows({ span: '2026-11-02 ~ 2026-11-04' })],
    ['위쪽 표 오늘 뒤(E-UIS-FUTURE)', visitsRows({ span: '2026-11-23 ~ 2026-11-29' })],
    ['위쪽 표 조회일 없음(E-UIS-DATE)', visitsRows({ span: null })],
    ['일일수입통계 칸 빠짐(E-UIS-COLUMN)', renameHead(incomeRows(), '비급여', null)],
    ['위쪽 표 못 읽는 줄(E-UIS-ROW)', visitsRows({ lines: [['2026-11-02', '많이', 1]], total: 'none' })],
  ])('AC-11106.1: %s → 옛 모드와 같은 결과(종류만 열쇠)', (_, rows) => {
    const old = classic(rows)
    expect(merge(rows)).toStrictEqual(asMerge(old))
  })

  it('AC-11106.1: 날 합계 · 처방량 · 매출 합계 읽은 모양', () => {
    expect(readOf(merge(visitsRows()))).toMatchObject({ kind: 'daysum', span: { from: '2026-11-02', to: '2026-11-08', unit: 'week' } })
    expect(readOf(merge(rxRows()))).toMatchObject({ kind: 'rxqty', span: { from: '2026-10-01', to: '2026-10-31', unit: 'month' }, payload: { v: 1 } })
    expect(readOf(merge(incomeRows()))).toMatchObject({ kind: 'paysum', span: { from: '2026-11-02', to: '2026-11-02', unit: 'day' }, row: { date: '2026-11-02' } })
  })
})

describe('AC-11106.1 · AC-11106.3 합치기 모드: 모르는 엑셀 · 비트 파일 · 예약 · 못 읽는 파일', () => {
  it('AC-11106.3: 예약환자통계(위·아래)는 지금처럼 건너뜀(rsv)', () => {
    expect(merge(rsvRows())).toStrictEqual({ status: 'skipped', why: 'rsv', kind: 'rsv', span: null })
    expect(merge(rsvPatientRows())).toStrictEqual({ status: 'skipped', why: 'rsv', kind: 'rsvPatients', span: null })
  })

  const bitRows: Row[] = [
    ['환자별 소모 통계'],
    ['기간: 2026-11-01 ~ 2026-11-30'],
    [],
    [...BIT_HEADER],
    BIT_HEADER.map((name) => ({ 처방코드: 'PT01', 차트번호: '880077', 처방일자: '2026-11-02', 외래입원: '외래' })[name.replace('/', '')] ?? null),
  ]

  it('AC-11106.1: 비트 환자별 소모 통계(외래/입원 칸)는 E-UIS-KIND', () => {
    expect(merge(bitRows)).toStrictEqual(refusedOf('E-UIS-KIND', null, null))
  })

  it('AC-11106.1: 합본은 여기서 알아보지 않는다(Worker가 isHapbon을 먼저 부름) — 첫 장이 비트 모양이면 E-UIS-KIND', () => {
    const book = bookSheets([
      ['환자별 소모 통계', bitRows],
      ['합본 정보', [['의사랑 합본'], ['판', 1]]],
    ])
    expect(readUisFile(book, TODAY, 'merge')).toStrictEqual(refusedOf('E-UIS-KIND', null, null))
  })

  it('AC-11106.1: 모르는 엑셀 · 두 종류에 맞는 머리 줄 → E-UIS-KIND', () => {
    expect(merge([['이름', '금액'], ['가', 1]])).toStrictEqual(refusedOf('E-UIS-KIND', null, null))
    expect(merge([['내원일', '차트번호', '사용자코드', '신규환자'], ['2026-11-02', '880077', 'PT01', '신규']])).toStrictEqual(refusedOf('E-UIS-KIND', null, null))
  })

  it('AC-11106.1: readGrid 실패 번호는 옛 모드와 같게 바꾼다', () => {
    expect(readUisFile(new Uint8Array(MAX_BYTES + 1), TODAY, 'merge')).toStrictEqual(refusedOf('E-UIS-TOO-BIG', null, null))
    const broken = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(readUisFile(broken, TODAY, 'merge')).toStrictEqual(refusedOf('E-UIS-UNREADABLE', null, null))
    expect(readUisFile(new Uint8Array(0), TODAY, 'merge')).toStrictEqual(refusedOf('E-UIS-KIND', null, null))
  })

  it('AC-11106.1: 받지 않은 답에는 번호 · 종류 · 기간 · 머리 칸 이름만(환자 글자 없음)', () => {
    const results = [
      merge(renameHead(paidRows(), '수진자명', '수납일')),
      merge(rxlogRows({ lines: [{ day: '어제', chart: '880077', code: 'PT01', patient: '홍길동' }] })),
      merge(renameHead(patientRows(), '주민등록번호', null)),
      merge(patientRows({ span: '2026-11-28' })),
    ]
    for (const result of results) {
      expect(result.status).toBe('refused')
      for (const text of FAKE_TEXTS) expect(JSON.stringify(result)).not.toContain(text)
    }
  })
})

describe('AC-11105.4 옛 모드(대시보드 칸)는 지금과 한 글자도 같다 — 새 종류를 모른다', () => {
  const BOOKS: ReadonlyArray<readonly [string, Row[]]> = [
    ['일일수입통계', incomeRows()],
    ['기간별처방통계', rxRows()],
    ['위쪽 표', visitsRows()],
    ['아래쪽 표', patientRows()],
    ['예약', rsvPatientRows()],
    ['처방 기록', rxlogRows()],
    ['환자별 수납', paidRows()],
    ['처방 목록', codesRows()],
  ]

  it.each(BOOKS)('AC-11105.4: %s — 모드를 안 주면 classic', (_, rows) => {
    const bytes = bookBytes(rows)
    expect(readUisFile(bytes, TODAY)).toStrictEqual(readUisFile(bytes, TODAY, 'classic'))
  })

  it('AC-11105.4: 처방 기록 · 처방 목록은 E-UIS-KIND, 환자별 수납은 일일수입통계로 보고 E-UIS-COLUMN(인원계) — 지금 그대로', () => {
    expect(classic(rxlogRows())).toStrictEqual(refusedOf('E-UIS-KIND', null, null))
    expect(classic(codesRows())).toStrictEqual(refusedOf('E-UIS-KIND', null, null))
    expect(classic(paidRows())).toStrictEqual(refusedOf('E-UIS-COLUMN', 'income', DAY2, { columns: ['인원계'] }))
    expect(classic(paidRows({ dated: false }))).toStrictEqual(refusedOf('E-UIS-COLUMN', 'income', DAY2, { columns: ['인원계'] }))
  })

  it('AC-11105.4: 옛 모드는 아래쪽 표 하루만 · 조건을 본다', () => {
    expect(classic(patientRows({ dated: true, lines: [{ ...PATIENT_LINES[0], day: '2026-11-03' }] }))).toMatchObject({ status: 'read', read: { kind: 'visitPatients' } })
    expect(classic(patientRows({ filter: '외래' }))).toStrictEqual(refusedOf('E-UIS-FILTER', 'visitPatients', DAY3))
  })
})

describe('AC-11103.1 · AC-11104.1 · AC-11106.1 가짜 의사랑 한 달(TASK-2 생성기)을 합치기 모드로 모두 읽는다', () => {
  it('AC-11106.1: 파일마다 그 종류 · 덮는 날(위 기간 글)', SLOW, () => {
    const month = makeFakeUisarang()
    for (const file of month.files) {
      const result = readUisFile(file.bytes, UIS_FAKE_TODAY, 'merge')
      if (result.status !== 'read') throw new Error(`${file.name}: ${JSON.stringify(result)}`)
      expect(result.read.kind, file.name).toBe(file.kind)
      const read = result.read
      if (read.kind === 'rxlog' || read.kind === 'paid') expect(read.covered, file.name).toStrictEqual(file.span)
      else if (read.kind === 'dayppl' || read.kind === 'daysum' || read.kind === 'rxqty' || read.kind === 'paysum')
        expect({ from: read.span.from, to: read.span.to }, file.name).toStrictEqual(file.span)
      else if (read.kind === 'codes') expect(read.rows.length, file.name).toBeGreaterThan(0)
    }
    expect(new Set(month.files.map((f) => f.kind))).toStrictEqual(new Set(['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty', 'paysum']))
  })
})
