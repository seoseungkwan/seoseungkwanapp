# 작업 분할: 메모 모양 고침도 개인정보 글이면 저장하지 않기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 학습 줄 — 모양 고침 개인정보 검사
- Step: Phase 1
- REQ: REQ-18001
- AC: AC-18001.1
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts
- Tests: src/lib/precheck/memo/learn.test.ts
- TDD: required

## TASK-2: 저장 — 모양 고침 개인정보 검사
- Step: Phase 1
- REQ: REQ-18001
- AC: AC-18001.2
- Files: src/lib/storage/claimSettings.ts, src/lib/storage/claimSettings.test.ts
- Tests: src/lib/storage/claimSettings.test.ts
- TDD: required
