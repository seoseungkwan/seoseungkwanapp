# 작업 분할: 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 도우미 · 비트 읽기 문장은 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 열쇠 · 잠그기 · 합치기 (순수)
- Step: Phase 1
- REQ: REQ-20601, REQ-20602, REQ-20603
- AC: AC-20601.1, AC-20601.2, AC-20601.4, AC-20602.1, AC-20602.2, AC-20602.3, AC-20603.1, AC-20603.2, AC-20603.3, AC-20603.4, AC-20603.5, AC-20603.7, AC-20603.8
- Files: src/lib/precheck/share/*.ts, src/types/claimShare.ts
- Tests: src/lib/precheck/share/keys.test.ts, src/lib/precheck/share/state.test.ts
- TDD: required

## TASK-2: 서버 표 · 저장 함수
- Step: Phase 1
- REQ: REQ-20606
- AC: AC-20603.9, AC-20606.1, AC-20606.2, AC-20606.3, AC-20606.4, AC-20606.5
- Files: supabase/migrations/20261225100000_claim_share.sql, supabase/claimShare.rls.test.ts, src/lib/storage/claimShare.ts, src/lib/storage/claimShare.test.ts, src/types/db.ts, src/lib/auth/readOnly*.ts, src/lib/demo/**
- Tests: supabase/claimShare.rls.test.ts, src/lib/storage/claimShare.test.ts
- TDD: required

## TASK-3: Worker
- Step: Phase 2
- REQ: REQ-20601, REQ-20603, REQ-20604
- AC: AC-20601.3, AC-20601.5, AC-20601.6, AC-20603.6, AC-20603.7, AC-20603.8, AC-20604.1, AC-20604.2, AC-20604.3, AC-20604.7, AC-20604.8
- Files: src/workers/precheck/share.ts, src/workers/precheck/share.test.ts, src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts, src/types/precheck.ts, src/lib/precheck/share/*.ts, src/types/claimShare.ts
- Tests: src/workers/precheck/share.test.ts
- TDD: required

## TASK-4: 화면 잇기
- Step: Phase 2
- REQ: REQ-20604, REQ-20605
- AC: AC-20603.9, AC-20604.4, AC-20604.5, AC-20604.6, AC-20604.8, AC-20605.1, AC-20605.2, AC-20605.3, AC-20605.4, AC-20605.5
- Files: src/components/claim/share/*.ts, src/components/claim/share/*.tsx, src/components/claim/claimLoad.ts, src/components/claim/claimLoad.test.ts, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen*.test.tsx, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel*.test.tsx, src/components/claim/phone/**, src/components/claim/setup/ClaimEntry.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: src/components/claim/share/lane.test.ts, src/components/claim/memo/MemoPanel.test.tsx, src/components/claim/claimLoad.test.ts, src/components/claim/setup/ClaimEntry.test.tsx, src/components/claim/phone/host/PhoneHost.test.tsx
- TDD: required

## TASK-5: 결정 기록 · 울타리
- Step: Phase 3
- REQ: REQ-20607
- AC: AC-20607.1
- Files: docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md, src/claimShareGuard.test.ts, src/guardrails.test.ts, eslint.config.mjs, src/googleLinkDocs.test.ts, src/revisitDocs.test.ts, src/sunapShareDocs.test.ts, src/lib/demo/walk.test.data.ts
- Tests: src/claimShareGuard.test.ts
- TDD: required
