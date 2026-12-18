// 실사 대비의 서류 · 통보 칸에 저장하는 것(specs/audit-ready design.md 4절, 표 audit_prep). 환자 정보는 없다.
// from · to는 YYYY-MM, got · start · day는 YYYY-MM-DD, 빈 값은 ''. 자유 글은 place · item 둘뿐이다(100자)

export type DocCheck = { ok: boolean; place: string; day: string }
export type NoticeField = { got: string; start: string; from: string; to: string; done: string[] }
export type NoticeSelf = { got: string; item: string; done: string[] }
export type AuditPrep = { docs: Record<string, DocCheck>; notice: { kind: 'field' | 'self'; field: NoticeField; self: NoticeSelf } }
