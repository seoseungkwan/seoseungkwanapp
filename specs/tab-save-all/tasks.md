# 작업 분할: 통계 탭 기간 불러오기 — 처방 든 묶음 모두 저장

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 웹만(SQL·도우미·확장·화면 없음).

Phase 1 — TASK-1 하나

## TASK-1: 모으기 — 처방 든 묶음 모두
- REQ: REQ-2701
- AC: AC-2701.1, AC-2701.2, AC-2701.3, AC-2701.4
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/report/injWeekSaved.ts, docs/ADR.md
- Tests: src/components/stats/StatsScreen.test.tsx
- TDD: required
- 비고: `injWeekSaved.ts`·`docs/ADR.md`는 설명 글만 고친다(design.md §2).
