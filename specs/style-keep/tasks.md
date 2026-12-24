# 작업 분할: 메모 모양 고침을 잇달아 [모든 메모에] 해도 앞 것이 남기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 고친 한 줄만 얹기
- Step: Phase 1
- REQ: REQ-20301
- AC: AC-20301.1, AC-20301.2, AC-20301.3, AC-20301.4, AC-20301.5, AC-20301.6
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/lib/storage/claimSettings.ts, src/lib/storage/styleKeep.test.ts, src/lib/storage/claimSettings.test.ts
- Tests: src/lib/storage/styleKeep.test.ts, src/lib/precheck/memo/learn.test.ts
- TDD: required
