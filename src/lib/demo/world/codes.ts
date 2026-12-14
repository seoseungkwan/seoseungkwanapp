import type { DemoOrderKind } from '../types'

// 체험 의원이 쓰는 처방. 코드는 웹앱(통계 처방 묶음 · 청구 점검 · 메모)이 알아보는 것만 쓴다.
// 값은 의원 환산지수에 종별 가산 15%를 얹은 어림값이고, 원외처방 약 · 표시용 코드(C-arm · Sono)는 0원이다

export type DemoCode = {
  code: string
  name: string
  kind: DemoOrderKind
  covered: boolean
  /** 한 번 값(원) */
  price: number
  /** 건강보험 표준코드. 우리끼리 쓰는 표시 코드는 빈 글 */
  standard: string
}

const row = (kind: DemoOrderKind, code: string, name: string, price: number, standard = code): DemoCode => ({ code, name, kind, covered: true, price, standard })

/** 도수치료가 관리급여(KR006, 본인부담 95%)로 바뀐 날 */
export const MANUAL_COVERED_FROM = '2026-07-01'
const MANUAL_BEFORE = 100_000

export const DEMO_CODES: readonly DemoCode[] = [
  row('fee', 'AA154', '초진진찰료-의원', 18_840),
  row('fee', 'AA254', '재진진찰료-의원', 13_370),
  row('fee', 'AA222', '재진진찰료-물리치료·주사 등 단독', 4_690),

  row('block', 'LA358', '척수신경후지내측지차단술', 97_550),
  row('block', 'LA354', '선택적 신경근차단술', 97_550),
  row('block', 'LA247', '견갑상신경차단술', 35_650),
  row('block', 'LA274', '대퇴신경차단술', 36_420),

  row('injection', 'KK090', '관절강내주사', 21_090),
  row('injection', 'KK061', '신경간내주사', 15_380),
  row('injection', 'KK062', '건초내주사', 13_500),
  row('injection', 'MM410', '관절수압팽창술', 78_950),

  row('drug', 'A15', '리도카인주 2%', 480, '645100761'),
  row('drug', 'A19', '덱사메타손주 5mg', 190, '642101421'),
  row('drug', 'A21', '트리암시놀론주 40mg', 1_720, '643701881'),
  row('drug', 'A41', '이오헥솔주(조영제)', 8_900, '621803851'),
  row('drug', 'A49', '히알루론산나트륨주 20mg', 14_575, '645902041'),
  row('drug', 'EPER50', '에페리손정 50mg', 0, '625200100'),
  row('drug', 'ACEC100', '아세클로페낙정 100mg', 0, '628800250'),
  row('drug', 'CELE200', '세레콕시브캡슐 200mg', 0, '621802610'),
  row('drug', 'REBA100', '레바미피드정 100mg', 0, '640902540'),
  row('drug', 'ESOM20', '에스오메프라졸정 20mg', 0, '625201280'),
  row('drug', 'PREG75', '프레가발린캡슐 75mg', 0, '621802550'),
  row('drug', 'TRAAP', '트라마돌·아세트아미노펜정', 0, '621802220'),

  row('exam', 'G4502', '요추 2매', 11_150),
  row('exam', 'G4102', '경추 2매', 11_150),
  row('exam', 'G3302', '견관절 2매', 11_000),
  row('exam', 'G7202', '슬관절 2매', 10_030),
  row('exam', 'G6202', '주관절 2매', 9_760),
  row('exam', 'G6402', '수관절 2매', 9_760),
  row('exam', 'G7402', '족관절 2매', 9_760),
  row('exam', 'G7502', '족골 2매', 9_760),

  row('physio', 'MM010', '표층열치료', 1_160),
  row('physio', 'MM015', '표층열치료(심층열과 동시)', 580),
  row('physio', 'MM020', '심층열치료', 1_650),
  row('physio', 'MM080', '간섭파전류치료(ICT)', 5_160),
  row('physio', 'MM070', '경피적전기신경자극치료(TENS)', 5_160),
  row('physio', 'MM051', '경추견인', 9_440),
  row('physio', 'MM052', '골반견인', 9_460),
  row('physio', 'MM101', '단순운동치료', 7_390),

  // 도수치료는 우리 코드를 그대로 쓰고 표준코드만 KR006을 달았다. 값과 급여 여부는 날에 따라 다르다(manualOn)
  row('manual', '도수', '도수치료', 50_420, 'KR006'),
  { ...row('eswt', 'ESWT', '체외충격파치료', 80_000, ''), covered: false },

  row('other', 'carm1', 'C-arm', 0, ''),
  row('other', 'sono1', 'Sono', 0, ''),
]

const BY_CODE = new Map(DEMO_CODES.map((item) => [item.code, item]))

/** 그날의 값과 급여 여부 */
export function codeOn(code: string, date: string): DemoCode {
  const item = BY_CODE.get(code)
  if (!item) throw new RangeError(`체험 처방에 없는 코드예요: ${code}`)
  return code === '도수' && date < MANUAL_COVERED_FROM ? { ...item, covered: false, price: MANUAL_BEFORE } : item
}
