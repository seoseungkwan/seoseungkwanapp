# 작업 분할: 한 환자의 좌우 · 레벨 · 부위를 문장째 배우지 않기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 저절로 학습 셈에서 그 환자 값이 남은 줄 빼기
- Step: Phase 1
- REQ: REQ-19001, REQ-19002
- AC: AC-19001.1, AC-19001.2, AC-19001.3, AC-19001.4, AC-19001.5, AC-19001.6, AC-19002.3
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/examples.ts, src/lib/precheck/memo/examples.test.ts
- Tests: src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/examples.test.ts
- TDD: required

## TASK-2: Worker가 보내는 값 종류
- Step: Phase 2
- REQ: REQ-19002
- AC: AC-19002.1, AC-19002.2
- Files: src/workers/precheck/jobs.ts, src/workers/precheck/learnJobs.ts, src/workers/precheck/learnJobs.test.ts
- Tests: src/workers/precheck/learnJobs.test.ts
- TDD: required
