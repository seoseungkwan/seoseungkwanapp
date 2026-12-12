# 작업 분할: 최근 12달은 작년 같은 날까지만 견주기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 웹만(SQL · 도우미 · 확장 없음).

Phase 1 — TASK-1

## TASK-1: 최근 12달의 작년 쪽 끝 날
- REQ: REQ-12901
- AC: AC-12901.1, AC-12901.2, AC-12901.3, AC-12901.4, AC-12901.5
- Files: src/lib/snapshot/keys.ts, src/lib/snapshot/keys.test.ts, src/components/stats/board/periods.ts, src/components/stats/board/periods.test.ts, src/components/stats/board/fixtures/patients.ts, src/components/stats/snapshot/spans.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/snapshot/compose.ts, src/components/stats/snapshot/compose.test.ts, src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.test.ts, src/lib/autoUpload/plan.snapshot.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/admin/compare/stats/period.test.ts, src/components/admin/compare/stats/source.test.ts, src/components/stats/board/export/ReportView.tsx, src/components/stats/board/export/ReportView.test.tsx
- Tests: src/components/stats/board/export/ReportView.test.tsx, src/lib/snapshot/keys.test.ts, src/components/stats/board/periods.test.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/snapshot/compose.test.ts, src/lib/autoUpload/plan.snapshot.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/admin/compare/stats/period.test.ts
- TDD: required
