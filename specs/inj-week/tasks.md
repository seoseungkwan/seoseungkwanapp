# 작업 분할: 주차별 주사치료 현황 (inj-week)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. Phase 1: TASK-1 · Phase 2: TASK-2 ∥ TASK-3 ∥ TASK-4 · Phase 3: TASK-6 · Phase 4: TASK-7 · Phase 5: TASK-5. SQL · 도우미 · 확장 변경 없음. (TASK-6·7은 2판·3판 시안으로 더함)

## TASK-1: 계산 — 달마다 원장님 · 주차별 칸 세기 (환자 자료 구역)
- REQ: REQ-8401
- AC: AC-8401.2, AC-8401.3, AC-8401.4, AC-8401.5, AC-8401.7
- Files: src/types/injWeek.ts, src/lib/analytics/injWeek.ts, src/lib/analytics/injWeek.test.ts, src/lib/analytics/doctorRx.ts
- Tests: src/lib/analytics/injWeek.test.ts
- TDD: required

## TASK-2: Worker 묻기·답과 통로
- REQ: REQ-8401
- AC: AC-8401.1, AC-8401.6, AC-8401.7, AC-8401.8
- Files: src/types/stats.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts, src/workers/stats.worker.ts, src/workers/statsClient.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.ts, src/components/stats/useStatsWorker.test.ts
- Tests: src/workers/stats/jobs.test.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.test.ts
- TDD: required

## TASK-3: 종이 글자·계산 보기 (React 없음)
- REQ: REQ-8403
- AC: AC-8403.1, AC-8403.2, AC-8403.3, AC-8403.4, AC-8403.5, AC-8403.6, AC-8403.7, AC-8403.8
- Files: src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts
- Tests: src/components/stats/report/injWeekText.test.ts
- TDD: required

## TASK-4: 월간 보고서 인쇄 규칙이 새 종이 인쇄를 비키게
- REQ: REQ-8404
- AC: AC-8404.2
- Files: src/components/stats/report/MonthlyReport.tsx, src/components/stats/report/MonthlyReport.test.tsx
- Tests: src/components/stats/report/MonthlyReport.test.tsx
- TDD: required

## TASK-6: 2장 계산 — 신환 행방 · 주사한 날 진료비, Worker 싣기 (환자 자료 구역)
- REQ: REQ-8401
- AC: AC-8401.9, AC-8401.10
- Files: src/types/injWeek.ts, src/lib/analytics/injWeek.ts, src/lib/analytics/injWeekMore.ts, src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts, src/components/stats/report/injWeekText.test.ts
- Tests: src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.test.ts
- TDD: required
- 비고: injWeekText.test.ts는 InjWeekPage 새 칸(fates·fees)을 시험 자료에 넣는 데만 고친다.

## TASK-7: 종이 글자 — 3판 모양과 2장 원장님 비교 (React 없음)
- REQ: REQ-8403, REQ-8405
- AC: AC-8403.1, AC-8403.2, AC-8403.3, AC-8403.4, AC-8403.6, AC-8403.7, AC-8405.1, AC-8405.2, AC-8405.3, AC-8405.4
- Files: src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts
- Tests: src/components/stats/report/injWeekText.test.ts
- TDD: required

## TASK-5: [보고] 탭 카드 · 종이 두 장 그리기 · 인쇄 · 연결
- REQ: REQ-8402, REQ-8403, REQ-8404, REQ-8405
- AC: AC-8402.1, AC-8402.2, AC-8402.3, AC-8402.4, AC-8402.5, AC-8402.6, AC-8402.7, AC-8403.1, AC-8403.2, AC-8403.3, AC-8403.4, AC-8403.5, AC-8403.7, AC-8404.1, AC-8405.1, AC-8405.2, AC-8405.3, AC-8405.4, AC-8405.5
- Files: src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjWeekPaper.test.tsx, src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/app/globals.css, src/app/theme.test.ts, src/components/ui/classes.test.ts, docs/UI_GUIDE.md
- Tests: src/components/stats/report/InjWeekPaper.test.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx, src/app/theme.test.ts, src/components/ui/classes.test.ts
- TDD: required
