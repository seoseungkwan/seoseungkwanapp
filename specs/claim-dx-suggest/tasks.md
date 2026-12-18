# 작업 분할: 넣을 상병 추천

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.

## TASK-1: 넣을 상병 계산 · 경고 글에 이름
- REQ: REQ-16101, REQ-16102
- AC: AC-16101.1, AC-16101.2, AC-16101.3, AC-16102.1
- Files: src/types/precheck.ts, src/types/sam.ts, src/lib/precheck/sam/needs.ts, src/lib/precheck/dx/suggest.ts, src/lib/precheck/dx/suggest.test.ts, src/lib/precheck/ownDx.ts, src/lib/precheck/ownDx.test.ts, src/lib/precheck/needFindings.ts, src/lib/precheck/needFindings.test.ts
- Tests: src/lib/precheck/dx/suggest.test.ts, src/lib/precheck/needFindings.test.ts, src/lib/precheck/ownDx.test.ts
- TDD: required

## TASK-2: 넣을 상병 칸 · 큰 글씨
- REQ: REQ-16101, REQ-16102
- AC: AC-16101.3, AC-16101.4, AC-16101.5, AC-16102.2, AC-16102.3
- Files: src/components/claim/rows/**, src/lib/demo/packs/claim/**
- Tests: src/components/claim/rows/FindingRows.test.tsx
- TDD: required

## TASK-3: 배제상병만 있는 처방 · 진료
- REQ: REQ-16103
- AC: AC-16103.1, AC-16103.2, AC-16103.3, AC-16103.4
- Files: src/types/precheck.ts, src/lib/precheck/dx/recommend.ts, src/lib/precheck/dx/recommend.test.ts, src/components/claim/rows/**, src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts
- Tests: src/lib/precheck/dx/recommend.test.ts, src/workers/precheck/jobs.test.ts, src/components/claim/rows/FindingRows.test.tsx
- TDD: required
