import type { AuditDrug, DrugInput } from '@/types/audit'

// 산 것과 청구한 것 견주기(specs/audit-ready AC-15305.4). 화면과 엑셀이 함께 쓴다.
// 수량에는 0.1 같은 소수가 있어 1/1000 정수로 셈한다

export type DrugSheet = { bought: number; claimed: number; left: number; over: boolean }

const milli = (n: number) => Math.round(n * 1000)

export const addQty = (a: number, b: number) => (milli(a) + milli(b)) / 1000

/** bought는 산 수에 한 포장에 든 수를 곱한 값. left가 0보다 작으면 산 것보다 더 청구했다 */
export function drugSheet(drug: AuditDrug, input: DrugInput, months: readonly string[]): DrugSheet {
  const sum = (of: Record<string, number>) => months.reduce((total, month) => total + milli(of[month] ?? 0), 0)
  const bought = Math.round(sum(drug.bought) * input.pack)
  const claimed = sum(drug.claimed)
  const left = milli(input.start) + bought - claimed
  return { bought: bought / 1000, claimed: claimed / 1000, left: left / 1000, over: left < 0 }
}
