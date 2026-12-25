# 작업 분할: 아침에 어제 점검이 끝나 있게

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 도우미 · 비트 읽기 문장은 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈과 기록 (순수)
- Step: Phase 1
- REQ: REQ-20701, REQ-20702, REQ-20705, REQ-20707
- AC: AC-20701.1, AC-20702.1, AC-20702.3, AC-20705.2, AC-20707.1
- Files: src/components/claim/morning/plan.ts, src/components/claim/morning/memo.ts
- Tests: src/components/claim/morning/plan.test.ts, src/components/claim/morning/memo.test.ts
- TDD: required

## TASK-2: 켜고 끄기 저장
- Step: Phase 1
- REQ: REQ-20706
- AC: AC-20706.1, AC-20706.2
- Files: supabase/migrations/20261225130000_claim_morning_check.sql, supabase/claimMorning.rls.test.ts, src/lib/storage/claimMorning.ts, src/lib/storage/claimMorning.test.ts, src/types/db.ts
- Tests: supabase/claimMorning.rls.test.ts, src/lib/storage/claimMorning.test.ts
- TDD: required

## TASK-3: 화면 조각
- Step: Phase 2
- REQ: REQ-20702, REQ-20703, REQ-20704, REQ-20706
- AC: AC-20702.2, AC-20702.3, AC-20702.4, AC-20702.7, AC-20703.1, AC-20704.1, AC-20706.2
- Files: src/components/claim/morning/**, src/components/claim/rows/FixRows.tsx, src/components/claim/rows/FixDetail.tsx, src/components/claim/rows/VisitDetail.tsx, src/components/claim/rows/FindingRows.tsx
- Tests: src/components/claim/morning/parts.test.tsx
- TDD: required

## TASK-4: 청구 화면 잇기
- Step: Phase 2
- REQ: REQ-20701, REQ-20702, REQ-20703, REQ-20704, REQ-20705, REQ-20706
- AC: AC-20701.2, AC-20701.6, AC-20701.7, AC-20701.8, AC-20702.1, AC-20702.5, AC-20702.6, AC-20702.8, AC-20703.1, AC-20704.1, AC-20704.2, AC-20705.2, AC-20706.2, AC-20706.3
- Files: src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen*.test.tsx, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts, src/components/claim/flow.ts, src/components/claim/DateStep.tsx, src/components/claim/ResultStep.tsx, src/components/claim/ResultStep.test.tsx, src/components/claim/useMemoAuto.ts, src/components/claim/useMemoAuto.test.ts, src/components/claim/useRuleHide.ts, src/components/claim/useRuleHide.test.tsx, src/components/claim/setup/ClaimEntry.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/components/claim/morning/**
- Tests: src/components/claim/morning/screen.test.tsx, src/components/claim/setup/ClaimEntry.test.tsx
- TDD: required

## TASK-5: 앱 틀과 탭 숫자
- Step: Phase 3
- REQ: REQ-20701, REQ-20705
- AC: AC-20701.3, AC-20701.4, AC-20701.5, AC-20701.8, AC-20705.1
- Files: src/components/claim/morning/**, src/components/shell/AppShell.tsx, src/components/shell/TabBar.tsx, src/components/shell/*.test.tsx, src/lib/helperLink/backgroundLanes.test.ts, src/components/shell/openTabs.ts, src/components/shell/openTabs.test.ts, src/components/claim/useBridge.ts, src/components/claim/useBridge.test.ts, src/components/dashboard/live/readBitDays.ts, src/components/dashboard/live/readBitDays.test.ts, src/guardrails.test.ts, eslint.config.mjs
- Tests: src/components/claim/morning/ClaimMorning.test.tsx, src/components/claim/morning/badge.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/openTabs.test.ts
- TDD: required

## TASK-6: 결정 기록
- Step: Phase 3
- REQ: REQ-20701
- AC: AC-20701.6
- Files: docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md
- Tests: 문서
- TDD: exempt
