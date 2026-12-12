import { describe, expect, it } from 'vitest'
import type { ClosingDay } from '@/types/closing'
import { bitWarnings } from './bitWarnings'
import { sampleDay } from './erp.test.data'

// 비트 하루의 확인할 것 글(specs/erp-tab AC-11405.6, 본 extension-erp panel.ts WARN)

const MONEY =
  '환불·변경수납 등이 있는 날이에요. 외래 수입 8칸(총매출·청구액·비급여·미수입금·진료수납액·카드·현금·계좌)은 비트 수납 줄을 그대로 더한 값이라 다를 수 있어요. 확인해 주세요.'
const SPLIT = '청구액·비급여는 비트에서 딱 나눠지지 않아 그대로 더한 값이에요. 확인해 주세요.'
const HISTORY = '예전 자료가 따로 있어 주사1회환자는 채우지 않았어요.'
const INPATIENT = '입원 접수가 있어 입원수입 칸은 채우지 않았어요.'

describe('AC-11405.6 bitWarnings', () => {
  it('AC-11405.6: 걸리는 것이 없으면 글이 없다(환불 0 · 모름도)', () => {
    const day = sampleDay()
    expect(bitWarnings(day)).toEqual([])
    day.money.refund = null
    expect(bitWarnings(day)).toEqual([])
  })

  it('AC-11405.6: 일곱 가지가 모두 있으면 정한 차례로 글 일곱', () => {
    const day = sampleDay()
    day.warnings = { moneyUnconfirmed: true, splitUnconfirmed: true, unpaidVisits: 2, unknownAge: 1_200, noHistory: true }
    day.money.refund = 33_000
    day.inpatientVisits = 3
    expect(bitWarnings(day)).toEqual([
      MONEY,
      SPLIT,
      '수납이 끝나지 않은 진료 2건이 있어요.',
      '환불 33,000원이 있어요. 금액을 확인해 주세요.',
      '생년월일이 없는 환자 1,200명은 연령별 표에 넣지 않았어요.',
      HISTORY,
      INPATIENT,
    ])
  })

  it.each<[string, (day: ClosingDay) => void, string]>([
    ['변경수납', (d) => (d.warnings.moneyUnconfirmed = true), MONEY],
    ['나눠지지 않음', (d) => (d.warnings.splitUnconfirmed = true), SPLIT],
    ['수납 안 끝남', (d) => (d.warnings.unpaidVisits = 5), '수납이 끝나지 않은 진료 5건이 있어요.'],
    ['환불', (d) => (d.money.refund = 1_234_000), '환불 1,234,000원이 있어요. 금액을 확인해 주세요.'],
    ['생년월일 없음', (d) => (d.warnings.unknownAge = 4), '생년월일이 없는 환자 4명은 연령별 표에 넣지 않았어요.'],
    ['예전 자료', (d) => (d.warnings.noHistory = true), HISTORY],
    ['입원 접수', (d) => (d.inpatientVisits = 1), INPATIENT],
  ])('AC-11405.6: %s만 있으면 그 글 하나', (_name, set, text) => {
    const day = sampleDay()
    set(day)
    expect(bitWarnings(day)).toEqual([text])
  })
})
