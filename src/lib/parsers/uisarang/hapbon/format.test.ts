import { describe, expect, it } from 'vitest'
import { BIT_HEADER } from '../../../../../fixtures/make-fake-fixtures'
import {
  HAPBON_BIT_HEADER,
  HAPBON_HEADERS,
  HAPBON_MARK,
  HAPBON_SHEET,
  HAPBON_SHEETS,
  HAPBON_VERSION,
  UNIT_LABEL,
  hapbonFileName,
} from './format'

// 의사랑 합본 모양(specs/uis-merge design.md §7 · §7-1, TASK-9). 장 이름 · 차례 · 머리 칸 · 파일 이름을 못박는다

describe('의사랑 합본 모양', () => {
  it('AC-11113.3: 장 이름·차례는 환자별 소모 통계 · 내원 · 환자 · 처방 목록 · 날 합계 · 처방량 · 합본 정보다', () => {
    expect(HAPBON_SHEETS).toEqual(['환자별 소모 통계', '내원', '환자', '처방 목록', '날 합계', '처방량', '합본 정보'])
    expect(HAPBON_SHEET.info).toBe('합본 정보')
    expect(HAPBON_MARK).toBe('의사랑 합본')
    expect(HAPBON_VERSION).toBe(1)
  })

  it('AC-11113.4: 첫 장 23칸은 fixtures BIT_HEADER와 이름·차례가 같다(복사한 상수를 두 목록으로 견줌)', () => {
    expect(HAPBON_BIT_HEADER).toHaveLength(23)
    expect([...HAPBON_BIT_HEADER]).toEqual([...BIT_HEADER])
    expect(HAPBON_HEADERS[HAPBON_SHEET.rxlog]).toEqual([...BIT_HEADER])
  })

  it('AC-11113.3: 둘째~여섯째 장 · 합본 정보의 머리 칸은 design.md §7 표 그대로다', () => {
    expect(HAPBON_HEADERS['내원']).toEqual([
      '차트번호', '내원일', '보험구분', '진료의', '신환', '90일초진', '총진료비', '급여총액', '청구액', '본인부담금', '비급여',
      '진료수납액', '현금', '카드', '현금영수증', '처방 기록 있음',
    ])
    expect(HAPBON_HEADERS['환자']).toEqual(['차트번호', '생년월일', '성별', '동네', '처음 온 날'])
    expect(HAPBON_HEADERS['처방 목록']).toEqual(['사용자코드', '청구코드', '명칭', '구분', '단가', '급비'])
    expect(HAPBON_HEADERS['날 합계']).toEqual([
      '날짜', '인원수', '신규환자', '보험구분', '총진료비', '급여총액', '청구액', '진료수납액', '본인부담금', '비급여', '현금', '카드',
      '현금영수증', '출처',
    ])
    expect(HAPBON_HEADERS['처방량']).toEqual(['시작', '끝', '코드', '청구코드', '처방명칭', '총투여량', '총액'])
    expect(HAPBON_HEADERS['합본 정보']).toEqual(['종류', '시작', '끝'])
    expect(Object.keys(HAPBON_HEADERS).sort()).toEqual([...HAPBON_SHEETS].sort())
  })

  it('AC-11113.3: 합본 정보 종류 글은 처방 기록 · 환자별 수납 · 환자 목록 · 날 합계 · 처방량 · 매출 합계다', () => {
    expect(UNIT_LABEL).toEqual({
      rxlog: '처방 기록',
      paid: '환자별 수납',
      dayppl: '환자 목록',
      daysum: '날 합계',
      rxqty: '처방량',
      paysum: '매출 합계',
    })
  })

  it('AC-11113.2(Worker 쪽 이름): 파일 이름은 의사랑합본_{시작 YYYYMMDD}-{끝 YYYYMMDD}.xlsx(합친 범위, 날짜만)', () => {
    expect(hapbonFileName({ from: '2026-09-01', to: '2026-11-30' })).toBe('의사랑합본_20260901-20261130.xlsx')
    expect(hapbonFileName({ from: '2026-11-03', to: '2026-11-03' })).toBe('의사랑합본_20261103-20261103.xlsx')
  })
})
