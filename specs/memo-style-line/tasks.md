# 작업 분할: 모양 고침 [이 학습만]이 저장되게 하기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 학습 줄 — 모양 고침의 줄 틀과 문장
- Step: Phase 1
- REQ: REQ-18601
- AC: AC-18601.1, AC-18601.2, AC-18601.3, AC-18601.4, AC-18601.5
- Files: src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/learn.test.ts, src/lib/precheck/memo/index.ts
- Tests: src/lib/precheck/memo/learn.test.ts
- TDD: required

## TASK-2: 학습 창과 띠
- Step: Phase 2
- REQ: REQ-18602
- AC: AC-18602.1, AC-18602.2, AC-18602.3, AC-18602.4
- Files: src/components/claim/rows/LearnDialog.tsx, src/components/claim/rows/LearnDialog.test.tsx, src/components/settings/phrases/LearnEditor.tsx, src/components/claim/memo/useLearned.ts, src/components/claim/memo/useLearned.test.ts
- Tests: src/components/claim/rows/LearnDialog.test.tsx, src/components/claim/memo/useLearned.test.ts
- TDD: required
