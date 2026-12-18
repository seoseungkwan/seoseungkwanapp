import type { CaseGroup } from '@/lib/audit/cases'

// 실사 대비에 원장이 직접 더한 볼 것과 실사 사례(specs/audit-own design.md 2절, 표 audit_own). 환자 정보 · 건수는 없다

export type OwnKind = 'code' | 'pair' | 'without' | 'dx' | 'word' | 'many'
export type OwnCode = { code: string; name: string }
/**
 * id가 곧 점검 규칙 번호(ruleId)다: 'own-…', '|' 없음. 조건(kind ~ max)을 바꾸면 새 id를 준다(앞 조건으로 센 건수와 섞이지 않게).
 * more = 함께 청구한 처방(pair) · 없는 처방(without), dx = 없는 상병, words = 차트에 없는 말, max = 한 달에 N번. 그 조건이 쓰지 않는 칸은 빈 값이다
 */
export type OwnItem = { id: string; kind: OwnKind; codes: OwnCode[]; more: OwnCode[]; dx: OwnCode[]; words: string[]; max: number; name: string; memo: string }
export type OwnCase = { id: string; group: CaseGroup; title: string; text: string; check: string; where: string }
export type AuditOwn = { items: OwnItem[]; cases: OwnCase[] }
