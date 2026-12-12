import type { ClosingDay } from '@/types/closing'

// 비트 하루의 '확인할 것' 글(specs/erp-tab AC-11405.6, 본 확장 extension-erp panel.ts WARN — 글자 · 차례 그대로)

const count = (n: number) => n.toLocaleString('ko-KR')

export function bitWarnings({ warnings, money, inpatientVisits }: ClosingDay): string[] {
  const refund = money.refund ?? 0
  const texts: [boolean, string][] = [
    [
      warnings.moneyUnconfirmed,
      '환불·변경수납 등이 있는 날이에요. 외래 수입 8칸(총매출·청구액·비급여·미수입금·진료수납액·카드·현금·계좌)은 비트 수납 줄을 그대로 더한 값이라 다를 수 있어요. 확인해 주세요.',
    ],
    [warnings.splitUnconfirmed, '청구액·비급여는 비트에서 딱 나눠지지 않아 그대로 더한 값이에요. 확인해 주세요.'],
    [warnings.unpaidVisits > 0, `수납이 끝나지 않은 진료 ${count(warnings.unpaidVisits)}건이 있어요.`],
    [refund > 0, `환불 ${count(refund)}원이 있어요. 금액을 확인해 주세요.`],
    [warnings.unknownAge > 0, `생년월일이 없는 환자 ${count(warnings.unknownAge)}명은 연령별 표에 넣지 않았어요.`],
    [warnings.noHistory, '예전 자료가 따로 있어 주사1회환자는 채우지 않았어요.'],
    [inpatientVisits > 0, '입원 접수가 있어 입원수입 칸은 채우지 않았어요.'],
  ]
  return texts.flatMap(([on, text]) => (on ? [text] : []))
}
