import { cleanOwn } from '@/lib/audit/own'
import type { ErrorCode } from '@/types/errors'
import { auditRow } from './auditRow'

// 실사 대비에 더한 볼 것 · 실사 사례 읽기 · 저장(specs/audit-own design.md 4절, 표 audit_own).
// 보내는 것은 cleanOwn이 남긴 칸뿐이다(조건 · 처방과 상병의 코드와 이름 · 찾을 말 · 글. 걸린 환자 줄 · 건수 · 표시 없음)

export class AuditOwnError extends Error {
  readonly code: ErrorCode = 'E-AUDIT-OWN'
  constructor(options?: ErrorOptions) {
    super('E-AUDIT-OWN', options)
    this.name = 'AuditOwnError'
  }
}

export const { read: readAuditOwn, save: saveAuditOwn } = auditRow('audit_own', cleanOwn, (options) => new AuditOwnError(options))
