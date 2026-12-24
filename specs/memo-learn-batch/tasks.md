# 작업 분할: 예시로 만들기 · 저절로 맞추기도 한 환자의 좌우 · 레벨을 배우지 않기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 저절로 맞추기(묶음 한 문장 · 처방 문구)
- Step: Phase 1
- REQ: REQ-19802, REQ-19803
- AC: AC-19802.1, AC-19802.2, AC-19802.3, AC-19803.1, AC-19803.2
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/autoBundle.ts, src/lib/precheck/memo/autoBundle.test.ts, src/lib/precheck/memo/autoBuild.ts, src/lib/precheck/memo/autoBuild.test.ts
- Tests: src/lib/precheck/memo/autoBundle.test.ts
- TDD: required

## TASK-2: 예시로 만들기
- Step: Phase 2
- REQ: REQ-19801
- AC: AC-19801.1, AC-19801.2, AC-19801.3, AC-19801.4
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/examples.ts, src/lib/precheck/memo/examples.test.ts
- Tests: src/lib/precheck/memo/examples.test.ts
- TDD: required

## TASK-3: 연골주사 약 문구
- Step: Phase 3
- REQ: REQ-19803
- AC: AC-19803.3
- Files: src/lib/precheck/memo/autoCodes.ts, src/lib/precheck/memo/autoCodes.test.ts
- Tests: src/lib/precheck/memo/autoCodes.test.ts
- TDD: required
