import type { AuditClient } from '@/types/audit'

/** 화면이 실사 대비 Worker를 부르는 유일한 입구(specs/audit-ready design.md 3절). 몸은 TASK-2가 채운다 */
export function createAuditClient(onLost: () => void): AuditClient {
  throw new Error(`not ready: ${typeof onLost}`)
}
