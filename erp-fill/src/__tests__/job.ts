// 시험용 쪽지(지어낸 숫자, 환자 정보 없음). 칸 131개의 자리 · 넣을 값 · 가짜 ERP 화면(erpPage.ts)의 칸 코드를 한 줄에 둔다
import type { FillJob, Where } from '../../../src/lib/erp/fillJob'

export type Cell = { where: Where; value: string; code: string }

/** 병원이 붙인 ERP 기타1~4 줄 이름. 가짜 화면의 etcNames로 주면 쪽지와 맞는다 */
export const ETC_NAMES: [string, string, string, string] = ['크라이오', '체외충격파B', '수액', '테이핑']

const w1 = (box: string, rows: [row: string, code: string, value: string][]): Cell[] =>
  rows.map(([row, code, value]) => ({ where: { j: 1, box, row }, value, code }))
const table = (card: string, row: string, cols: [col: string, code: string, value: string][]): Cell[] =>
  cols.map(([col, code, value]) => ({ where: { j: 2, card, row, col }, value, code }))
const field = (name: string, code: string, value: string): Cell => ({ where: { j: 2, field: name }, value, code })

/** 매출 i번째 묶음: (i+1)×1,000,000 + 1,234 */
export const sales = (i: number) => String((i + 1) * 1_000_000 + 1_234)
const rsv = (row: string, code: string, v: [number, number, number, number]) =>
  table('예약', row, [
    ['총갯수', `RSV:${code}:reserved`, String(v[0])],
    ['내원', `RSV:${code}:visited`, String(v[1])],
    ['변경', `RSV:${code}:changed`, String(v[2])],
    ['취소', `RSV:${code}:canceled`, String(v[3])],
  ])
const three = (row: string, code: string, i: number) =>
  table('치료별 신환/90일초진/재진 건수', row, [
    ['신환', `${code}_NEW`, String(100 + i)],
    ['90일초진', `${code}_F90`, String(200 + i)],
    ['재진', `${code}_RET`, String(300 + i)],
  ])
const won = (row: string, code: string, i: number) => table('치료별 매출', row, [['금액(원)', code, sales(i)]])
const AGES = ['10대미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대']

/** 업무일지 1 32칸 · 업무일지 2 99칸 */
export const CELLS: Cell[] = [
  ...w1('환자현황', [
    ['신환', 'NEW_PATIENT', '7'],
    ['90일초진', 'FIRST90_PATIENT', '10'],
    ['재진', 'RETURN_PATIENT', '52'],
    ['물리치료내원', 'PT_VISIT_PATIENT', '11'],
    ['진찰료 산정안함', 'NO_EXAM_FEE_PATIENT', '4'],
    ['합계', 'TOTAL_PATIENT', '84'],
  ]),
  ...w1('진료 · 치료현황', [
    ['씨암', 'CARM_CNT', '400'],
    ['SONO', 'CLOSING_SONO_CNT', '401'],
    ['도수상담', 'MANUAL_CONSULT', '410'],
    ['도수치료', 'MANUAL_CNT', '403'],
    ['충격파(체충)', 'ESWT_CNT', '404'],
    ['관절조영술', 'ARTHROGRAPHY_CNT', '402'],
    ['리푸스', 'LIPUS_CNT', '411'],
    ['손발톱케어', 'NAILCARE_CNT', '412'],
    ['CT', 'CT_CNT', '413'],
    ['수술', 'SURGERY_CNT', '414'],
  ]),
  ...w1('외래 수입', [
    ['외래 총매출', 'TOTAL_FEE', '11668530'],
    ['청구액(-)', 'CLAIM_AMOUNT', '6120400'],
    ['미수입금(+)', 'UNPAID_IN', '35000'],
    ['미수발생(-)', 'UNPAID_NEW', '12000'],
    ['비급여', 'NONINSURED', '2410300'],
    ['감액', 'DEDUCTION', '8000'],
    ['장애인기금(-)', 'DISABLED_FUND', '1500'],
    ['진료수납액', 'RECEIVED', '5571630'],
    ['카드수납액(-)', 'CARD_AMOUNT', '4012330'],
    ['현금수납액(-)', 'CASH_AMOUNT', '1208300'],
    ['계좌이체액(-)', 'TRANSFER_AMOUNT', '351000'],
    ['현불/환불(-)', 'REFUND', '33000'],
  ]),
  ...w1('입원수입', [
    ['청구', 'INPAT_CLAIM', '0'],
    ['비급여', 'INPAT_NONINSURED', '0'],
    ['본인부담금', 'INPAT_COPAY', '0'],
    ['수납액', 'INPAT_RECEIVED', '0'],
  ]),
  ...rsv('주사', 'injection', [51, 52, 53, 54]),
  ...rsv('경과', 'progress', [61, 62, 63, 64]),
  ...rsv('도수', 'manual', [93, 96, 99, 102]),
  ...rsv('충격파', 'eswt', [11, 12, 13, 14]),
  ...rsv('진료예약', 'consult', [0, 0, 0, 0]),
  ...rsv('기타(수액,드레싱등)', 'etc', [0, 0, 0, 0]),
  ...table('예약', '실예약환자수', [['총갯수', 'RSV_PATIENTS', '77']]),
  ...three('씨암(주사)', 'INJ_CARM', 0),
  ...three('SONO(주사)', 'INJ_SONO', 1),
  ...three('관절조영', 'ARTHRO', 2),
  ...three('도수', 'MANUAL', 3),
  ...three('충격파', 'ESWT', 4),
  ...ETC_NAMES.flatMap((name, i) => three(name, `ETC${i + 1}`, 6 + i)),
  ...AGES.flatMap((band, k) =>
    table('연령별 신환/90일초진/재진', band, [
      ['신환', `AGE:${band}:newCnt`, String(500 + k)],
      ['90일초진', `AGE:${band}:first90Cnt`, String(600 + k)],
      ['재진', `AGE:${band}:revisitCnt`, String(700 + k)],
    ]),
  ),
  field('도수 총금액', 'THR_MANUAL_AMT', sales(3)),
  field('충격파 총금액', 'THR_ESWT_AMT', sales(4)),
  field('ESWT Standard', 'ESWT_STD_CNT', '415'),
  field('ESWT Radial', 'ESWT_RADIAL_CNT', '416'),
  field('주사1회환자', 'INJECTION_ONCE_PATIENT', '9'),
  field('신환주사환자', 'NEW_INJECTION_PATIENT', '3'),
  field('신환주사건수', 'NEW_INJECTION_CNT', '4'),
  ...won('씨암', 'CARM_AMT', 0),
  ...won('SONO', 'SONO_AMT', 1),
  ...won('관절조영', 'ARTHRO_AMT', 2),
  ...won('도수', 'THR_MANUAL_AMT', 3),
  ...won('충격파', 'THR_ESWT_AMT', 4),
  ...won('물리치료', 'PT_AMT', 5),
  ...ETC_NAMES.flatMap((name, i) => won(name, `ETC${i + 1}_AMT`, 6 + i)),
]

/** 쪽지대로 채운 뒤 ERP 기억에 있어야 할 값(ERP 칸 코드 → 쉼표 없는 글자) */
export const EXPECTED: Record<string, string> = Object.fromEntries(CELLS.map((c) => [c.code, c.value]))

/** 그날 값: 이 칸 코드들만 null(넣지 않음) */
export const without = (...codes: string[]): (string | null)[] => CELLS.map((c) => (codes.includes(c.code) ? null : c.value))

export type JobDay = { date: string; zero?: boolean; values?: (string | null)[] }

/** 칸 131개짜리 쪽지. 값을 따로 주지 않은 날은 모두 CELLS 값이다 */
export function makeJob(days: (string | JobDay)[], over: Partial<FillJob> = {}): FillJob {
  return {
    v: 1,
    id: 'job-1',
    hospital: '샘플정형외과의원',
    source: 'bit',
    madeAt: 1_765_500_000_000,
    cells: CELLS.map((c) => c.where),
    days: days.map((d) => {
      const day = typeof d === 'string' ? { date: d } : d
      return { date: day.date, zero: day.zero ?? false, values: day.values ?? without() }
    }),
    ...over,
  }
}
