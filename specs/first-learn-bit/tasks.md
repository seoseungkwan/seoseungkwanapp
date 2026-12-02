# 작업 분할: 처음 학습 · 비트에 실제 쓴 메모

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- Phase:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 차례: Phase 1(TASK-1 Worker·타입 · TASK-2 화면·잇기, 파일이 겹치지 않아 함께. TASK-2는 TASK-1의 타입을 design.md 글 그대로 쓴다 — 합치기 전에는 타입 오류 하나가 남는다) → 전체 검사·검토 한 번.
> 끝난 뒤(코드 작업 아님): 웹 배포는 사용자 "배포해". 도우미·SQL 없음.

## TASK-1: 종류마다 비트 메모 모양 (Worker)
- Phase: 1
- REQ: REQ-9921
- AC: AC-9921.1, AC-9921.2, AC-9921.3, AC-9921.4, AC-9921.5
- Files: src/types/precheck.ts, src/workers/precheck/learnJobs.ts, src/workers/precheck/learnJobs.test.ts
- Tests: src/workers/precheck/learnJobs.test.ts
- TDD: required — 지금 firstLearnKinds `toEqual` 시험은 `bit`을 더해 고친다(다른 칸 값은 그대로)

## TASK-2: '비트에 실제 쓴 메모' 상자와 [이걸로] 잇기 (화면)
- Phase: 1
- REQ: REQ-9922, REQ-9923
- AC: AC-9922.1, AC-9922.2, AC-9922.3, AC-9922.4, AC-9922.5, AC-9922.6, AC-9923.1, AC-9923.2, AC-9923.3, AC-9923.4
- Files: src/components/claim/rows/FirstLearn.tsx, src/components/claim/rows/FirstLearn.test.tsx, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx
- Tests: src/components/claim/rows/FirstLearn.test.tsx, src/components/claim/memo/MemoPanel.test.tsx
- TDD: required — 화면 글은 requirements.md 따옴표 글 그대로. 지금 처음 학습 시험(claim-learn AC-9305.*)은 그대로 통과해야 한다
