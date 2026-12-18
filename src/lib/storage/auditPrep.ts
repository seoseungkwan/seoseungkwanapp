import { cleanPrep } from '@/lib/audit/prep'
import type { ErrorCode } from '@/types/errors'
import { auditRow } from './auditRow'

// 실사 대비의 서류 · 통보 칸 읽기 · 저장(specs/audit-ready design.md 4절, 표 audit_prep).
// 보내는 것은 cleanPrep이 남긴 칸뿐이다(환자 이름 · 차트번호 · 건수 · 걸린 규칙 없음)

export class AuditPrepError extends Error {
  readonly code: ErrorCode = 'E-AUDIT-PREP'
  constructor(options?: ErrorOptions) {
    super('E-AUDIT-PREP', options)
    this.name = 'AuditPrepError'
  }
}

export const { read: readAuditPrep, save: saveAuditPrep } = auditRow('audit_prep', cleanPrep, (options) => new AuditPrepError(options))
