import { UIS_COUNT_KEYS, UIS_SALES_KEYS } from '@/types/erp'
import type { GroupKey, OverlapChoice, RsvRow } from '@/types/closing'

// 코드 설정 화면의 묶음 차례와 글(specs/erp-tab AC-11413.1·2). 글은 승인 시안 docs/mockups/erp-tab/index.html의 SECTIONS_BIT · SECTIONS_UIS 그대로다.
// 줄 이름은 GROUP_NAMES(비트) · RSV_NAMES(예약), where = 그 줄이 채우는 ERP 칸

export type SectionRow = { key: GroupKey; where: string }
export type Section = { title: string; about: string; rows: readonly SectionRow[] }

const ETC_WHERE = '업무일지 2 이 이름 줄의 건수 · 매출'
/** [자세한 규칙 열기]를 다는 묶음 */
export const TREATMENT_TITLE = '치료별 건수 · 매출'

const TREATMENT_ROWS: readonly SectionRow[] = [
  { key: 'carm', where: '업무일지 1 씨암 · 업무일지 2 씨암(주사) 건수 · 매출' },
  { key: 'sono', where: '업무일지 1 SONO · 업무일지 2 SONO(주사) 건수 · 매출' },
  { key: 'arthro', where: '업무일지 1 관절조영술 · 업무일지 2 관절조영 건수 · 매출' },
  { key: 'manual', where: '업무일지 1 도수치료 · 업무일지 2 도수 건수 · 매출 · 도수 총금액' },
  { key: 'eswt', where: '업무일지 1 충격파(체충) · 업무일지 2 충격파 건수 · 매출 · 충격파 총금액' },
  { key: 'pt', where: '업무일지 2 물리치료 매출' },
  { key: 'etc1', where: ETC_WHERE },
  { key: 'etc2', where: ETC_WHERE },
  { key: 'etc3', where: ETC_WHERE },
  { key: 'etc4', where: ETC_WHERE },
]
const CARE_ROWS: readonly SectionRow[] = [
  { key: 'manualConsult', where: '업무일지 1 도수상담' },
  { key: 'lipus', where: '업무일지 1 리푸스' },
  { key: 'nail', where: '업무일지 1 손발톱케어' },
  { key: 'ct', where: '업무일지 1 CT' },
  { key: 'surgery', where: '업무일지 1 수술' },
]
const ESWT_ROWS: readonly SectionRow[] = [
  { key: 'eswtStd', where: '업무일지 2 ESWT Standard' },
  { key: 'eswtRadial', where: '업무일지 2 ESWT Radial' },
]
const PATIENT_ROWS: readonly SectionRow[] = [{ key: 'ptVisit', where: '업무일지 1 환자현황 물리치료내원' }]

export const SECTIONS_BIT: readonly Section[] = [
  {
    title: TREATMENT_TITLE,
    about: '그날 고른 코드 가운데 하나라도 받은 환자 수를 건수로, 고른 코드 처방 금액의 합을 매출로 채워요.',
    rows: TREATMENT_ROWS,
  },
  { title: '진료 · 치료현황만', about: '고른 코드를 받은 환자 수를 업무일지 1 진료 · 치료현황에 채워요.', rows: CARE_ROWS },
  {
    title: '운영 지표',
    about: '주사1회환자는 그날 고른 주사를 맞았고 그 전 비트 기록에 고른 주사가 없는 환자예요.',
    rows: [...ESWT_ROWS, { key: 'injection', where: '업무일지 2 주사1회환자 · 신환주사환자 · 신환주사건수' }],
  },
  {
    title: '환자현황',
    about: '고른 코드를 받은 환자(신환 · 90일초진 아님)를 물리치료내원으로 세고, 재진 · 진찰료 산정안함에서 빼요.',
    rows: PATIENT_ROWS,
  },
]

export const SECTIONS_UIS: readonly Section[] = [
  {
    title: TREATMENT_TITLE,
    about:
      '건수는 고른 코드의 총투여량을 더해 업무일지 1 진료 · 치료현황에, 매출은 고른 코드의 총액을 더해 업무일지 2 치료별 매출에 채워요. 총투여량은 환자 수가 아니라 처방한 양이라, 건수에는 한 번에 1씩 나가는 코드만 고르세요.',
    rows: TREATMENT_ROWS,
  },
  { title: '진료 · 치료현황만', about: '고른 코드의 총투여량을 더해 업무일지 1 진료 · 치료현황에 채워요.', rows: CARE_ROWS },
  {
    title: '운영 지표',
    about: '고른 코드의 총투여량을 더해 채워요. 주사1회환자 · 신환주사환자 · 신환주사건수는 의사랑 합계로 셀 수 없어 직접 넣어요.',
    rows: ESWT_ROWS,
  },
  {
    title: '환자현황',
    about: '고른 코드의 총투여량을 물리치료내원으로 채우고, 일일수입통계 재진수에서 빼서 재진을 채워요.',
    rows: PATIENT_ROWS,
  },
]

/** 의사랑 줄 하나에 있는 코드 줄: 건수(counts 13줄) · 매출(sales 10줄) */
export type UisLine = 'count' | 'sales'
export const UIS_LINE_NAMES: Record<UisLine, string> = { count: '건수로 셀 코드', sales: '매출로 셀 코드' }
const has = (keys: readonly GroupKey[], key: GroupKey) => keys.includes(key)
export const uisLines = (key: GroupKey): UisLine[] => [
  ...(has(UIS_COUNT_KEYS, key) ? (['count'] as const) : []),
  ...(has(UIS_SALES_KEYS, key) ? (['sales'] as const) : []),
]

export const RESERVATION = {
  title: '예약',
  about:
    'ERP 예약 표 줄마다 비트 예약 메모 번호를 고르세요. 고른 번호들의 예약을 더해 총갯수 · 내원 · 변경 · 취소를 채워요. 실예약환자수는 늘 채워요.',
  where: (name: string) => `업무일지 2 예약 ${name} 줄`,
}

export const OVERLAP = {
  title: '씨암 · SONO를 같이 받은 진료',
  about: '한 진료에 씨암 코드와 SONO 코드가 둘 다 있을 때 어디에 넣을지 골라요.',
  choices: [
    { value: 'both', name: '둘 다에 넣기' },
    { value: 'carm', name: '씨암에만' },
    { value: 'sono', name: 'SONO에만' },
  ] satisfies { value: OverlapChoice; name: string }[],
}

/** 화면 안에서 찾기 칸이 열린 줄(한 번에 하나) · data-line 이름 */
export const lineOf = {
  bit: (key: GroupKey) => key,
  memo: (row: RsvRow) => `rsv:${row}`,
  uis: (key: GroupKey, line: UisLine) => `${key}:${line}`,
}
