# 작업 분할: 신환 따라가기 — 첫날 묶음 신환이 다시 묶음 하러 왔나

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다. 웹만(SQL·도우미·확장 없음).

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 (파일이 겹치지 않음. TASK-2·4는 design.md 공유 약속의 `InjCohortCell`을 글자 그대로 임시 뼈대로 써도 됨 — 커밋하지 않음)
Phase 2 — TASK-5 (TASK-4 합친 뒤) → TASK-6

## TASK-1: 형 · Worker 첫날 묶음 신환 칸 셋
- REQ: REQ-2591
- AC: AC-2591.1, AC-2591.2
- Files: src/types/injWeek.ts, src/lib/analytics/injWeekMore.ts, src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.test.ts
- Tests: src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.test.ts
- TDD: required
- 비고: types는 공유 약속 그대로. `jobs.ts`는 바꾸지 않는다. `jobs.test.ts`는 깨지는 기대값만 고친다.

## TASK-2: 저장본 몸 검사 — 칸 셋
- REQ: REQ-2592
- AC: AC-2592.1, AC-2592.2
- Files: src/lib/payload/validate.ts, src/lib/payload/validate.injCohort.test.ts
- Tests: src/lib/payload/validate.injCohort.test.ts
- TDD: required

## TASK-3: 한 번 채우기 열쇠 v3
- REQ: REQ-2593
- AC: AC-2593.1
- Files: src/components/autoUpload/cohortFill.ts, src/components/autoUpload/cohortFill.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/cohortFill.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required

## TASK-4: 보기 — 큰 표 칸 여덟 · 작은 표 repeat
- REQ: REQ-2594
- AC: AC-2594.1, AC-2594.2, AC-2594.3, AC-2594.4, AC-2594.5
- Files: src/components/stats/report/injCohort.ts, src/components/stats/report/injCohort.test.ts
- Tests: src/components/stats/report/injCohort.test.ts
- TDD: required

## TASK-5: 그리기 — 작은 표 · 장 나누기
- REQ: REQ-2595
- AC: AC-2595.1, AC-2595.2
- Files: src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjRatePaper.cohort.test.tsx, src/components/stats/report/InjRatePaper.test.tsx, src/components/stats/report/InjWeekPaper.split.test.tsx
- Tests: src/components/stats/report/InjRatePaper.cohort.test.tsx, src/components/stats/report/InjRatePaper.test.tsx, src/components/stats/report/InjWeekPaper.split.test.tsx
- TDD: required

## TASK-6: 카드 시험 — 두 표 · 묶음 고르기
- REQ: REQ-2596
- AC: AC-2596.1
- Files: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: exempt
- 비고: 코드 변경 없이 TASK-4·5로 바뀐 카드 그림을 확인하고 깨지는 기대값을 고친다(StatsScreen.test.tsx는 깨질 때만). 새 동작이 없어 RED를 만들 수 없다(exempt 까닭).
