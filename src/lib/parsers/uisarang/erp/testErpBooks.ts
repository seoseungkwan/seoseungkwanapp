import type { Cell } from '@/types/parse'
import { lineOf, patientRows, rxRows, visitsRows, type PatientLine, type Row, type RxLine } from '../testBooks'

// 시험 전용 가짜 의사랑 엑셀 — ERP 읽기가 쓰는 하루치와 예약환자통계 둘(specs/erp-tab design.md 4절). 앱 코드는 이 파일을 부르지 않는다.
// 환자 글자는 모두 지어낸 것이고 testBooks.ts FAKE_TEXTS에 들어 있다(결과 어디에도 나오면 안 된다)

/** 시험의 그날. 오늘(testBooks TODAY 2026-11-27)보다 앞 */
export const DAY = '2026-11-23'

/** 이행건수 칸이 있는 위쪽 표(의사랑판 design 5-3) */
export const ERP_RSV_HEADER = ['예약일', '예약건수', '이행건수', '취소건수'] as const
export const ERP_RSV_PATIENTS_HEADER = ['예약일', '차트번호', '수진자명', '보험구분', '진료실', '주민등록번호', '전화번호', '주소', '방문여부'] as const

const top = (title: string, span: string | null): Row[] => [[title], ...(span === null ? [] : [[`[조 회 일] ${span}`]]), []]

/** 예약환자통계 위쪽 표. lines = [예약일, 예약건수, 이행건수] */
export function erpRsvRows(options: { span?: string | null; header?: readonly string[]; lines?: Array<[Cell, Cell, Cell]> } = {}): Row[] {
  const header = options.header ?? ERP_RSV_HEADER
  const lines = options.lines ?? [
    [DAY, 32, 25],
    ['합계', 32, 25],
  ]
  return [
    ...top('예약환자통계', options.span === undefined ? DAY : options.span),
    [...header],
    ...lines.map(([day, total, visited]) => lineOf(header, { 예약일: day, 예약건수: total, 이행건수: visited })),
  ]
}

export type RsvPerson = { day: Cell; chart: Cell; visit?: Cell }

export const RSV_PEOPLE: readonly RsvPerson[] = [
  { day: DAY, chart: '880077', visit: '방문' },
  { day: `${DAY} 오후 2:30`, chart: '880078', visit: '방문' },
  { day: '2026.11.23(월) 09:00', chart: 880079, visit: '미방문' },
  { day: '11/23 14:30', chart: '0880077', visit: ' 방 문 ' }, // 첫 줄과 같은 사람
]

/** 예약환자통계 아래쪽 표(환자마다 한 줄) */
export function erpRsvPatientRows(
  options: { span?: string | null; header?: readonly string[]; people?: readonly RsvPerson[]; footer?: Row[] } = {},
): Row[] {
  const header = options.header ?? ERP_RSV_PATIENTS_HEADER
  return [
    ...top('예약환자통계', options.span === undefined ? DAY : options.span),
    [...header],
    ...(options.people ?? RSV_PEOPLE).map((p) =>
      lineOf(header, {
        예약일: p.day,
        차트번호: p.chart,
        수진자명: '홍길동',
        보험구분: '건강보험',
        진료실: '제1진료실',
        주민등록번호: '900101-1234567',
        전화번호: '010-0000-0000',
        주소: '서울시 가짜동 1-2',
        방문여부: p.visit ?? null,
      }),
    ),
    ...(options.footer ?? [['합계', '4건']]),
  ]
}

/** 하루치 내원일별 위쪽 표 */
export const dayVisitsRows = (people: Cell = 97, fresh: Cell = 7, span: string | null = DAY): Row[] =>
  visitsRows({ span, lines: [[DAY, people, fresh]], total: [people, fresh] })

/** 하루치 내원일별 아래쪽 표 */
export const dayPatientRows = (lines?: readonly PatientLine[], span: string | null = DAY): Row[] =>
  patientRows({ span, footer: [['합계', '17명']], ...(lines === undefined ? {} : { lines }) })

/** 하루치 기간별처방통계 */
export const dayRxRows = (lines?: readonly RxLine[], total: Cell | 'auto' | 'none' = 'auto', span: string | null = DAY): Row[] =>
  rxRows({ span, total, ...(lines === undefined ? {} : { lines }) })
