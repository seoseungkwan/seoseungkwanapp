import { RSV_NAMES, RSV_ROWS } from '@/types/closing'
import { UIS_COUNT_KEYS, UIS_SALES_KEYS, type ErpUisRead, type UisCountKey, type UisDay, type UisErpSettings, type UisSalesKey } from '@/types/erp'
import type { UisKind } from '@/types/uisarang'
import type { Where } from './fillJob'

// 시험 전용 의사랑 하루치(specs/erp-tab TASK-7). 앱 코드는 부르지 않는다. 숫자는 의사랑판 시험(extension-erp uisCells.test.ts)의 시안 예시 그대로 지은 값(환자 정보 없음)

export const DAY = '2026-12-07'

export const COUNTS: Record<UisCountKey, number> = {
  carm: 12, sono: 9, arthro: 3, manual: 15, eswt: 8, manualConsult: 4, lipus: 2, nail: 1, ct: 0, surgery: 0, eswtStd: 5, eswtRadial: 3, ptVisit: 31,
}
export const SALES: Record<UisSalesKey, number> = {
  carm: 360_000, sono: 270_000, arthro: 150_000, manual: 1_200_000, eswt: 640_000, pt: 410_000, etc1: 90_000, etc2: 30_000, etc3: 20_000, etc4: 10_000,
}
export const AGE_NEW = [0, 0, 1, 1, 2, 1, 1, 1, 0, 0] // 합 7
export const AGE_REST = [1, 2, 5, 8, 12, 18, 20, 15, 7, 2] // 합 90

export type ReadOf<K extends UisKind> = Extract<ErpUisRead, { kind: K }>

/** 건수 코드는 `CARM1`, 매출 코드는 `CARM9` 꼴. 그날 없는 코드(건수 0)는 줄이 없다 */
const rxRows = (): ReadOf<'rx'>['rows'] => [
  ...UIS_COUNT_KEYS.filter((k) => COUNTS[k] > 0).map((k) => ({ code: `${k.toUpperCase()}1`, name: `가짜 ${k}`, qty: COUNTS[k], amount: 0 })),
  ...UIS_SALES_KEYS.map((k) => ({ code: `${k.toUpperCase()}9`, name: null, qty: 0.5, amount: SALES[k] })),
]

/** 여섯 엑셀이 서로 다 맞는 하루 */
export function fullReads(date = DAY): { [K in UisKind]: ReadOf<K> } {
  return {
    income: {
      kind: 'income', date, total: 5_182_300, covered: 3_976_300, insurer: 3_034_600, received: 1_741_100, noncovered: 1_206_000,
      first: 9, again: 88, heads: 97, cash: 352_500, card: 1_388_600, columns: [],
    },
    rx: { kind: 'rx', date, rows: rxRows(), sum: 3_180_000, columns: [] },
    visits: { kind: 'visits', date, people: 97, fresh: 7, columns: [] },
    visitPatients: { kind: 'visitPatients', date, rows: 97, fresh: 7, bands: AGE_NEW.map((fresh, i) => ({ fresh, rest: AGE_REST[i] })), noAge: 0, columns: [] },
    rsv: { kind: 'rsv', date, total: 45, visited: 38, columns: [] },
    rsvPatients: { kind: 'rsvPatients', date, rows: 45, visited: 38, people: 41, columns: [] },
  }
}

/** 하루치. over로 엑셀 하나의 칸을 바꾸거나 null로 그 엑셀을 뺀다 */
export function dayOf(over: { [K in UisKind]?: Partial<ReadOf<K>> | null } = {}, date = DAY): UisDay {
  const reads: Record<string, ErpUisRead> = {}
  for (const [kind, read] of Object.entries(fullReads(date))) {
    const change = over[kind as UisKind]
    if (change !== null) reads[kind] = { ...read, ...change } as ErpUisRead
  }
  return { date, reads: reads as UisDay['reads'] }
}

const ETC = { etc1: '크라이오', etc2: '테이핑', etc3: '', etc4: '' }

/** 모든 묶음에 코드를 고른 설정. 기타1 · 2만 이름이 있다 */
export const allPicked = (over: Partial<UisErpSettings> = {}): UisErpSettings => ({
  v: 1,
  counts: Object.fromEntries(UIS_COUNT_KEYS.map((k) => [k, [`${k.toUpperCase()}1`]])),
  sales: Object.fromEntries(UIS_SALES_KEYS.map((k) => [k, [`${k.toUpperCase()}9`]])),
  etcNames: { ...ETC },
  ...over,
})
export const nonePicked = (): UisErpSettings => ({ v: 1, counts: {}, sales: {}, etcNames: { ...ETC } })

/** 칸 자리 글자 열쇠: 1|구역|줄 · 2|묶음|줄|열 · 2|낱칸 */
export function whereText(w: Where): string {
  if (w.j === 1) return `1|${w.box}|${w.row}`
  if ('field' in w) return `2|${w.field}`
  return `2|${w.card}|${w.row}|${w.col}`
}

const THREE = ['신환', '90일초진', '재진']
export const CARE = ['씨암', 'SONO', '도수상담', '도수치료', '충격파(체충)', '관절조영술', '리푸스', '손발톱케어', 'CT', '수술']
export const AGES = ['10대미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대']
export const RSV_24 = RSV_ROWS.flatMap((r) => ['총갯수', '내원', '변경', '취소'].map((c) => `2|예약|${RSV_NAMES[r]}|${c}`))
export const COUNT_CARD = '치료별 신환/90일초진/재진 건수'
export const AGE_CARD = '연령별 신환/90일초진/재진'

/** 131칸 자리(비트 planCells와 같은 차례). ERP 화면 글자 그대로 */
export const WHERE_131: string[] = [
  ...['신환', '90일초진', '재진', '물리치료내원', '진찰료 산정안함', '합계'].map((r) => `1|환자현황|${r}`),
  ...CARE.map((r) => `1|진료 · 치료현황|${r}`),
  ...['외래 총매출', '청구액(-)', '미수입금(+)', '미수발생(-)', '비급여', '감액', '장애인기금(-)', '진료수납액', '카드수납액(-)', '현금수납액(-)', '계좌이체액(-)', '현불/환불(-)'].map(
    (r) => `1|외래 수입|${r}`,
  ),
  ...['청구', '비급여', '본인부담금', '수납액'].map((r) => `1|입원수입|${r}`),
  ...RSV_24,
  '2|예약|실예약환자수|총갯수',
  ...['씨암(주사)', 'SONO(주사)', '관절조영', '도수', '충격파', '크라이오', '테이핑', '기타3', '기타4'].flatMap((r) => THREE.map((c) => `2|${COUNT_CARD}|${r}|${c}`)),
  ...AGES.flatMap((r) => THREE.map((c) => `2|${AGE_CARD}|${r}|${c}`)),
  ...['도수 총금액', '충격파 총금액', 'ESWT Standard', 'ESWT Radial', '주사1회환자', '신환주사환자', '신환주사건수'].map((f) => `2|${f}`),
  ...['씨암', 'SONO', '관절조영', '도수', '충격파', '물리치료', '크라이오', '테이핑', '기타3', '기타4'].map((r) => `2|치료별 매출|${r}|금액(원)`),
]
