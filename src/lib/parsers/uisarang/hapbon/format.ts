import type { DateRange } from '@/types/dates'
import type { UisDayKind } from '@/types/uisMerge'

// 의사랑 합본 모양(specs/uis-merge design.md §7 · §7-1) [환자 자료 구역]. 장 이름 · 차례 · 머리 칸 · 표시 글을 한 곳에 둔다.
// 주민번호 · 전화 · 휴대폰 · 이메일 · 우편번호 칸은 첫 장(비트 23칸 모양)에만 머리로 있고 값은 늘 빈칸이다. 성명은 첫 장 '성명' 칸에만

/** 합본 판. 다른 판은 받지 않는다(E-UIS-HAP-VERSION) */
export const HAPBON_VERSION = 1
/** 합본 정보 A1 글 */
export const HAPBON_MARK = '의사랑 합본'

/** 장 이름(쓰는 차례 = HAPBON_SHEETS) */
export const HAPBON_SHEET = {
  rxlog: '환자별 소모 통계',
  visits: '내원',
  people: '환자',
  codes: '처방 목록',
  days: '날 합계',
  rxqty: '처방량',
  info: '합본 정보',
} as const

export const HAPBON_SHEETS: readonly string[] = Object.freeze([
  HAPBON_SHEET.rxlog,
  HAPBON_SHEET.visits,
  HAPBON_SHEET.people,
  HAPBON_SHEET.codes,
  HAPBON_SHEET.days,
  HAPBON_SHEET.rxqty,
  HAPBON_SHEET.info,
])

/**
 * 첫 장 23칸 — 비트 '환자별 소모 통계'(fixtures/make-fake-fixtures.ts BIT_HEADER)와 같은 이름 · 차례(format.test.ts가 두 목록을 견줌).
 * 지금 비트 파일 길이 이 장을 그대로 읽는다(design.md §7-1)
 */
export const HAPBON_BIT_HEADER: readonly string[] = Object.freeze([
  '처방코드', '처방명칭', '유형', '차트번호', '성명', '투여량', '투여일수', '총투여량', '단가', '금액', '급/비',
  '처방일자', '주민번호', '전화번호', '휴대폰', '외래/입원', '원내/원외', '이메일', '우편번호', '주소', '주치의',
  '초재진구분', '주상병',
])

/** 장마다 머리 칸(첫 장은 제목 · 기간 줄 · 빈 줄 다음, 합본 정보는 6줄 '종류' 표, 나머지는 첫 줄) */
export const HAPBON_HEADERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  [HAPBON_SHEET.rxlog]: HAPBON_BIT_HEADER,
  [HAPBON_SHEET.visits]: [
    '차트번호', '내원일', '보험구분', '진료의', '신환', '90일초진', '총진료비', '급여총액', '청구액', '본인부담금', '비급여',
    '진료수납액', '현금', '카드', '현금영수증', '처방 기록 있음',
  ],
  [HAPBON_SHEET.people]: ['차트번호', '생년월일', '성별', '동네', '처음 온 날'],
  [HAPBON_SHEET.codes]: ['사용자코드', '청구코드', '명칭', '구분', '단가', '급비'],
  [HAPBON_SHEET.days]: [
    '날짜', '인원수', '신규환자', '보험구분', '총진료비', '급여총액', '청구액', '진료수납액', '본인부담금', '비급여', '현금', '카드',
    '현금영수증', '출처',
  ],
  [HAPBON_SHEET.rxqty]: ['시작', '끝', '코드', '청구코드', '처방명칭', '총투여량', '총액'],
  [HAPBON_SHEET.info]: ['종류', '시작', '끝'],
})

/** 합본 정보 '종류' 칸 글: 날 종류는 이어진 덮은 날 덩어리마다, 환자 목록 · 처방량은 기간 덩어리마다 한 줄 */
export type HapbonUnitKind = UisDayKind | 'dayppl' | 'rxqty'
export const UNIT_LABEL: Readonly<Record<HapbonUnitKind, string>> = Object.freeze({
  rxlog: '처방 기록',
  paid: '환자별 수납',
  dayppl: '환자 목록',
  daysum: '날 합계',
  rxqty: '처방량',
  paysum: '매출 합계',
})
/** 합본 정보 줄 차례(넣을 파일 표 차례, 처방 목록 빼고) */
export const UNIT_ORDER: readonly HapbonUnitKind[] = Object.freeze(['rxlog', 'paid', 'dayppl', 'daysum', 'rxqty', 'paysum'])

/** 합본 정보 왼쪽 칸 글 */
export const INFO_LABEL = { version: '판', range: '기간', made: '만든 때' } as const

/** 첫 장 초재진구분: 그날 newMark · 90일초진 · 나머지(비트 파일 길이 신환 → 신환, 30 초진 · 재진 → 재진으로 센다) */
export const VISIT_MARK = { new: '신환', first90: '30 초진', returning: '재진' } as const
/** 첫 장 외래/입원 */
export const OUTPATIENT = '외래'
/** 날 합계 · 처방량 합계 줄 글 */
export const TOTAL = '합계'
/** 날 합계 출처: 매출 합계(일일수입통계 위쪽 표) · 환자별 수납 합(다시 읽지 않음) */
export const SOURCE = { top: '위쪽 표', paid: '환자별 수납 합' } as const

/** 첫 장 2줄 */
export const periodLine = (range: DateRange): string => `기간: ${range.from} ~ ${range.to}`

/** 의사랑합본_{시작 YYYYMMDD}-{끝 YYYYMMDD}.xlsx(합친 범위, 날짜만 — 환자 값 없음) */
export const hapbonFileName = (range: DateRange): string => `의사랑합본_${range.from.replaceAll('-', '')}-${range.to.replaceAll('-', '')}.xlsx`
