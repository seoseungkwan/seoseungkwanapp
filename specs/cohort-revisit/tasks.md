# 작업 분할: 신환 따라가기 — 재진 횟수 · 재진 중 묶음 · 재 묶음 간격

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다. 웹만(SQL·도우미·확장 없음).

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 (파일이 겹치지 않음. TASK-2·4는 design.md 공유 약속의 `InjCohortCell`을 글자 그대로 임시 뼈대로 써도 됨 — 커밋하지 않음)
Phase 2 — TASK-5 (Phase 1을 합친 뒤)

## TASK-1: 형 · Worker 재 묶음 간격 칸
- REQ: REQ-2581
- AC: AC-2581.1, AC-2581.2
- Files: src/types/injWeek.ts, src/lib/analytics/injWeekMore.ts, src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.test.ts
- Tests: src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.test.ts
- TDD: required
- 비고: types는 공유 약속 그대로(`grpSpan?: number` 더함). `jobs.ts`는 바꾸지 않는다. `jobs.test.ts`는 깨지는 기대값이 있을 때만 고친다.

## TASK-2: 저장본 몸 검사 — grpSpan
- REQ: REQ-2582
- AC: AC-2582.1, AC-2582.2
- Files: src/lib/payload/validate.ts, src/lib/payload/validate.injCohort.test.ts
- Tests: src/lib/payload/validate.injCohort.test.ts
- TDD: required
- 비고: `injCohortCellOf`·`injCohortOf`만 고친다.

## TASK-3: 한 번 채우기 열쇠 v2
- REQ: REQ-2583
- AC: AC-2583.1
- Files: src/components/autoUpload/cohortFill.ts, src/components/autoUpload/cohortFill.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/cohortFill.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
- 비고: 열쇠 글자만 바꾼다. AutoUpload.test.tsx는 열쇠 글자 기대값만 고친다.

## TASK-4: 신환 따라가기 보기 — 새 칸
- REQ: REQ-2584
- AC: AC-2584.1, AC-2584.2, AC-2584.3, AC-2584.4
- Files: src/components/stats/report/injCohort.ts, src/components/stats/report/injCohort.test.ts
- Tests: src/components/stats/report/injCohort.test.ts
- TDD: required
- 비고: 그리기(`InjWeekPaper.tsx`)는 바꾸지 않는다.

## TASK-5: 카드 시험 — 새 칸 · 묶음 고르기
- REQ: REQ-2584
- AC: AC-2584.5
- Files: src/components/stats/report/InjWeekSection.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx
- TDD: exempt
- 비고: 코드 변경 없이 기존 고르기 동작(treat-week REQ-1907)을 새 칸으로 확인하고, TASK-4로 깨지는 카드 시험 기대값을 새 칸 글로 고친다. 새 동작이 없어 RED를 만들 수 없다(exempt 까닭).
