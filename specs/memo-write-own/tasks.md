# 작업 분할: '메모 없음' 진료에도 청구메모 직접 쓰기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 직접 쓴 글을 우리 메모로 (Worker)
- Step: Phase 1
- REQ: REQ-19202, REQ-19203
- AC: AC-19202.1, AC-19202.2, AC-19202.3, AC-19202.4, AC-19203.1, AC-19203.2
- Files: src/types/precheck.ts, src/lib/precheck/memoCompare.ts, src/workers/precheck/jobs.ts, src/workers/precheck/learnJobs.ts, src/workers/precheck/typedMemo.test.ts
- Tests: src/workers/precheck/typedMemo.test.ts
- TDD: required

## TASK-2: 칸 열기와 복사 (화면)
- Step: Phase 1
- REQ: REQ-19201
- AC: AC-19201.1, AC-19201.2, AC-19201.3
- Files: src/components/claim/rows/MemoDetail.tsx, src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/ClaimScreen.test.tsx
- Tests: src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/memo/MemoPanel.test.tsx
- TDD: required

## TASK-3: 진행 고리의 긴 수
- Step: Phase 1
- REQ: REQ-19204
- AC: AC-19204.1
- Files: src/components/claim/memo/ProgressRing.tsx, src/components/claim/memo/ProgressRing.test.tsx
- Tests: src/components/claim/memo/ProgressRing.test.tsx
- TDD: required
