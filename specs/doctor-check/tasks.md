# 작업 분할: 주차별 치료 현황 — 원장님 체크 칸으로 골라 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 웹만(SQL · 도우미 · 확장 없음).

Phase 1 — TASK-1, Phase 2 — TASK-2 (TASK-2는 TASK-1 함수를 쓴다)

## TASK-1: 뺀 이름 여럿 — 거르기와 글
- REQ: REQ-2742
- AC: AC-2742.4
- Files: src/components/stats/report/injDoctor.ts, src/components/stats/report/injDoctor.test.ts, src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/injRate.ts, src/components/stats/report/injRate.test.ts, src/components/stats/report/injCohort.ts, src/components/stats/report/injCohort.test.ts
- Tests: src/components/stats/report/injDoctor.test.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/injRate.test.ts, src/components/stats/report/injCohort.test.ts
- TDD: required

## TASK-2: '원장님' 체크 칸
- REQ: REQ-2741, REQ-2742
- AC: AC-2741.1, AC-2741.2, AC-2741.3, AC-2742.1, AC-2742.2, AC-2742.3, AC-2742.4, AC-2742.5, AC-2742.6
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, docs/mockups/doctor-pick/notes.md
- Tests: src/components/stats/report/InjWeekSection.test.tsx
- TDD: required
