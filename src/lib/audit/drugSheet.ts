import type { AuditDrug, DrugInput } from '@/types/audit'

/** 산 것과 청구한 것 견주기(specs/audit-ready AC-15305.4). 몸은 TASK-2가 채운다 */
export type DrugSheet = { bought: number; claimed: number; left: number; over: boolean }

export function drugSheet(drug: AuditDrug, input: DrugInput, months: readonly string[]): DrugSheet {
  throw new Error(`not ready: ${drug.key} ${input.pack} ${months.length}`)
}
