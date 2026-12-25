# 작업 분할: 다른 컴퓨터가 넣은 학습 메모를 다시 넣자고 하지 않기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 화면 · DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 비교 — 학습을 쓴 글과 같은 비트 메모
- Step: Phase 1
- REQ: REQ-20501
- AC: AC-20501.1, AC-20501.2, AC-20501.3
- Files: src/lib/precheck/memoCompare.ts, src/lib/precheck/memoCompare.test.ts, src/types/precheck.ts
- Tests: src/lib/precheck/memoCompare.test.ts
- TDD: required

## TASK-2: Worker — 두 컴퓨터가 같은 목록
- Step: Phase 2
- REQ: REQ-20502
- AC: AC-20502.1, AC-20502.2, AC-20502.3, AC-20502.4, AC-20502.5
- Files: src/workers/precheck/jobs.ts, src/workers/precheck/samePc.test.ts, src/workers/precheck/phone.test.ts
- Tests: src/workers/precheck/samePc.test.ts, src/workers/precheck/phone.test.ts
- TDD: required
