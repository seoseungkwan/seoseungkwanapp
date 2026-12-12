import type { Cell } from '@/types/parse'

// 처방 코드 꼴과 총투여량 더하기(specs/erp-tab design.md 4절, 본 C# UisRules.Code). 엑셀 읽기와 칸 계획(lib/erp/uisCells)이 같은 규칙을 쓴다

/** 코드 견줌 꼴: 앞뒤 빈칸을 떼고 가운데 이어진 빈칸은 하나로, 대문자로(`' ab  12 '` → `'AB 12'`). 숫자 칸은 그 숫자 글자 */
export const rxCodeOf = (cell: Cell | undefined): string =>
  cell === null || cell === undefined ? '' : String(cell).replace(/\s+/g, ' ').trim().toUpperCase()

const MICRO = 1_000_000

/** 총투여량 더하기: 소수 여섯 자리까지 오차 없이(0.1 + 0.2 = 0.3). 셀 수 없이 큰 값은 그대로 더한다 */
export function addQty(a: number, b: number): number {
  const micro = Math.round(a * MICRO) + Math.round(b * MICRO)
  return Number.isSafeInteger(micro) ? micro / MICRO + 0 : a + b
}
