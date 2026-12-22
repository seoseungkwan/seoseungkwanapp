# 작업 분할: 청구메모에 빈 줄이 잘못 남는 것 고치기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 학습이 줄을 뺀 자리의 빈 줄
- Step: Phase 1
- REQ: REQ-18701
- AC: AC-18701.1, AC-18701.2, AC-18701.3, AC-18701.4, AC-18701.5
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/workers/precheck/learnJobs.test.ts
- Tests: src/lib/precheck/memo/learn.test.ts, src/workers/precheck/learnJobs.test.ts
- TDD: required

## TASK-2: 사유만 있는 메모
- Step: Phase 1
- REQ: REQ-18702
- AC: AC-18702.1, AC-18702.2, AC-18702.3, AC-18702.4
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/fullText.test.ts
- Tests: src/lib/precheck/memo/fullText.test.ts
- TDD: required

## TASK-3: 줄 출처 찾기
- Step: Phase 1
- REQ: REQ-18703
- AC: AC-18703.1
- Files: src/workers/precheck/learnJobs.ts, src/workers/precheck/learnJobs.test.ts
- Tests: src/workers/precheck/learnJobs.test.ts
- TDD: required
