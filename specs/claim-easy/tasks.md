# 작업 분할: 청구 점검 결과를 편하게

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.

## TASK-1: 안 보는 규칙 기억과 경고 옆 끄기
- REQ: REQ-15301, REQ-15302
- AC: AC-15301.1, AC-15301.2, AC-15301.3, AC-15301.4, AC-15302.1, AC-15302.2, AC-15302.3, AC-15302.4, AC-15302.5, AC-15302.6
- Files: supabase/migrations/20261217230000_claim_hidden_rules.sql, supabase/claimRuleHide.rls.test.ts, src/lib/storage/claimRuleHide.ts, src/lib/storage/claimRuleHide.test.ts, src/components/claim/**, src/lib/demo/packs/claim/**
- Tests: supabase/claimRuleHide.rls.test.ts, src/lib/storage/claimRuleHide.test.ts, src/components/claim/ResultStep.test.tsx
- TDD: required

## TASK-2: 필요 상병 한 번 눌러 넣기 · 이름으로 찾기
- REQ: REQ-15303, REQ-15304
- AC: AC-15303.1, AC-15303.2, AC-15303.3, AC-15303.4, AC-15303.5, AC-15304.1, AC-15304.2, AC-15304.3, AC-15304.4, AC-15304.5, AC-15304.6
- Files: src/lib/precheck/ownDx.ts, src/lib/precheck/ownDx.test.ts, src/lib/precheck/needFindings.ts, src/lib/precheck/sam/dxNames.ts, src/lib/precheck/sam/dxNames.test.ts, src/types/precheck.ts, src/types/sam.ts, src/lib/storage/samSettings.ts, src/lib/storage/samSettings.test.ts, src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts, src/components/claim/**, src/lib/demo/packs/claim/**
- Tests: src/lib/precheck/ownDx.test.ts, src/lib/precheck/sam/dxNames.test.ts, src/lib/storage/samSettings.test.ts, src/components/claim/ClaimScreen.test.tsx, src/components/claim/sam/SamScreen.test.tsx
- TDD: required

## TASK-3: 점검 결과에서 ↑↓로 환자 옮기기
- REQ: REQ-15305
- AC: AC-15305.1, AC-15305.2, AC-15305.3
- Files: src/components/claim/ResultStep.tsx, src/components/claim/ResultStep.test.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/memo/useSplitKeys.ts
- Tests: src/components/claim/ResultStep.test.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/memo/MemoPanel.test.tsx
- TDD: required
