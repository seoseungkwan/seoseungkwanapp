# 작업 분할: 주차별 치료 현황 — 원장님 한 분만 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 웹만(SQL · 도우미 · 확장 없음).

Phase 1 — TASK-1, Phase 2 — TASK-2 (TASK-2는 TASK-1 함수를 쓴다)

## TASK-1: 거르기와 글
- REQ: REQ-2722, REQ-2723
- AC: AC-2722.1, AC-2722.2, AC-2722.3, AC-2723.1, AC-2723.2
- Files: src/components/stats/report/injDoctor.ts, src/components/stats/report/injDoctor.test.ts, src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/injRate.ts, src/components/stats/report/injRate.test.ts, src/components/stats/report/injCohort.ts, src/components/stats/report/injCohort.test.ts
- Tests: src/components/stats/report/injDoctor.test.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/injRate.test.ts, src/components/stats/report/injCohort.test.ts
- TDD: required

## TASK-2: '원장님' 칸
- REQ: REQ-2721, REQ-2723, REQ-2724
- AC: AC-2721.1, AC-2721.2, AC-2721.3, AC-2723.3, AC-2724.1
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, docs/mockups/doctor-pick/notes.md
- Tests: src/components/stats/report/InjWeekSection.test.tsx
- TDD: required
