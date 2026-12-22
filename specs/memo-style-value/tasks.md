# 작업 분할: 한 환자의 좌우 · 레벨 · 부위가 [모든 메모에] 퍼지지 않게 하기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 모양 고침 셈에서 그 환자 값 빼기
- Step: Phase 1
- REQ: REQ-18901, REQ-18902
- AC: AC-18901.1, AC-18901.2, AC-18901.3, AC-18901.4, AC-18902.1, AC-18902.2, AC-18902.3
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/autoTune.test.ts
- Tests: src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/autoTune.test.ts
- TDD: required
