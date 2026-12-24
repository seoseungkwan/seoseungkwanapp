# 작업 분할: 청구메모와 함께 특정내역 · 상병 넣기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 도우미 Core — 읽기 · 판단 · 차례
- Step: Phase 1
- REQ: REQ-18504, REQ-18505, REQ-18506, REQ-18507, REQ-18508, REQ-18509
- AC: AC-18504.3, AC-18505.4, AC-18506.1, AC-18506.2, AC-18506.3, AC-18506.4, AC-18506.5, AC-18506.6, AC-18506.7, AC-18507.1, AC-18507.2, AC-18507.3, AC-18507.4, AC-18508.1, AC-18508.2, AC-18508.3, AC-18508.4, AC-18509.1, AC-18509.2, AC-18509.4
- Files: helper/src/Precheck.Core/Input/**, helper/src/Precheck.Core/Store/WorkStoreJournal.cs, helper/src/Precheck.Core/Bit/Sql.cs, helper/src/Precheck.Core/Claim/*.cs, helper/tests/Precheck.Core.Tests/Input/*.cs, helper/tests/Precheck.Core.Tests/Claim/*.cs, helper/tests/Precheck.Core.Tests/Bit/*.cs, helper/tests/Precheck.Core.Tests/Protocol/*.cs, src/lib/bridge/commands.json, src/lib/bridge/*.test.ts, src/types/bridge.ts, helper/tests/extras-core.dotnet.test.ts
- Tests: helper/tests/extras-core.dotnet.test.ts
- TDD: required

## TASK-2: 도우미 Windows — 비트 화면
- Step: Phase 2
- REQ: REQ-18507, REQ-18508
- AC: AC-18507.1, AC-18507.4, AC-18508.1, AC-18508.2
- Files: helper/src/Precheck.Windows/*.cs, helper/src/Precheck.Windows/*.csproj, helper/src/Precheck.Helper/**, helper/tests/Precheck.Windows.Tests/**, helper/tests/extras-wiring.test.ts, helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/*.test.ts, docs/helper/**, helper/README.md
- Tests: helper/tests/extras-wiring.test.ts
- TDD: required

## TASK-3: 웹 계산 — 자료 모양 · 고르기 · 묶음 · 결과
- Step: Phase 1
- REQ: REQ-18501, REQ-18502, REQ-18503, REQ-18504, REQ-18505, REQ-18509
- AC: AC-18501.2, AC-18501.4, AC-18501.5, AC-18502.1, AC-18502.2, AC-18502.3, AC-18502.4, AC-18503.1, AC-18503.2, AC-18503.3, AC-18503.4, AC-18504.1, AC-18504.2, AC-18505.1, AC-18505.2, AC-18505.3, AC-18509.2, AC-18509.3
- Files: src/types/**, src/lib/precheck/**, src/workers/precheck/**, src/workers/*.ts, src/lib/bridge/versions.ts, src/lib/bridge/*.test.ts
- Tests: src/lib/precheck/extras.test.ts, src/workers/precheck/extras.test.ts
- TDD: required

## TASK-4: 의원 설정 칸
- Step: Phase 1
- REQ: REQ-18501
- AC: AC-18501.2, AC-18501.3
- Files: supabase/migrations/20261222180000_claim_note_codes.sql, supabase/claimNoteCodes.rls.test.ts, src/lib/storage/claimNoteCodes.ts, src/lib/storage/claimNoteCodes.test.ts
- Tests: supabase/claimNoteCodes.rls.test.ts, src/lib/storage/claimNoteCodes.test.ts
- TDD: required

## TASK-5: 화면 · 체험판
- Step: Phase 2
- REQ: REQ-18501, REQ-18502, REQ-18503, REQ-18504, REQ-18505, REQ-18509
- AC: AC-18501.1, AC-18501.2, AC-18501.4, AC-18501.5, AC-18502.1, AC-18502.3, AC-18502.4, AC-18503.1, AC-18503.2, AC-18503.3, AC-18504.1, AC-18504.2, AC-18505.3, AC-18509.3
- Files: src/components/claim/**, src/lib/demo/**, src/components/demo/**, src/lib/errors.ts
- Tests: src/components/claim/memo/NoteCodesPanel.test.tsx, src/components/claim/rows/ExtraBoxes.test.tsx, src/components/claim/memo/MemoPanel.extras.test.tsx
- TDD: required

## TASK-7: 그날 상병 표 · 위쪽 간격
- Step: Phase 4
- REQ: REQ-18510
- AC: AC-18510.1, AC-18510.2, AC-18510.3, AC-18510.4
- Files: src/types/precheck.ts, src/workers/precheck/**, src/components/claim/**, src/components/ui/PageHeadline.tsx, src/components/ui/*.test.tsx, src/app/*.test.ts, src/app/(app)/claim/**, docs/mockups/**
- Tests: src/workers/precheck/jobs.test.ts, src/components/claim/rows/MemoDetail.test.tsx, src/components/claim/ResultStep.test.tsx, src/components/claim/ClaimScreen.test.tsx, src/components/claim/ClaimNav.test.tsx
- TDD: required

## TASK-8: 보호환자도 특정내역 · 도우미 0.31.4
- Step: Phase 5
- REQ: REQ-18504, REQ-18506
- AC: AC-18504.1, AC-18506.2
- Files: helper/**, src/lib/precheck/extras*.ts, src/lib/bridge/**, src/workers/precheck/extras*.ts, src/types/precheck.ts, src/components/claim/**, public/helper-update/latest.json, docs/ADR.md, CLAUDE.md
- Tests: helper/tests/Precheck.Core.Tests/Input/InputExtras.test.cs, src/lib/precheck/extras.test.ts, src/workers/precheck/extras.test.ts, src/components/claim/rows/ExtraBoxes.test.tsx, src/components/claim/memo/MemoPanel.extras.test.tsx
- TDD: required

## TASK-9: 특정내역 문구
- Step: Phase 6
- REQ: REQ-18511
- AC: AC-18511.1, AC-18511.2, AC-18511.3, AC-18511.4, AC-18511.5, AC-18511.6
- Files: supabase/migrations/20261222220000_note_templates.sql, supabase/claimNoteCodes.rls.test.ts, src/lib/precheck/**, src/lib/storage/claimNoteCodes*.ts, src/workers/precheck/**, src/types/precheck.ts, src/components/claim/**, src/lib/demo/**, src/components/demo/**, src/lib/forms/private*.ts, src/lib/bridge/**, helper/**, public/helper-update/latest.json, docs/ADR.md, docs/mockups/dx-input/**, CLAUDE.md
- Tests: src/lib/precheck/extras.test.ts, src/lib/precheck/memo/noteText.test.ts, src/lib/storage/claimNoteCodes.test.ts, src/workers/precheck/extras.test.ts, src/components/claim/memo/NoteCodesPanel.test.tsx, src/components/claim/rows/ExtraBoxes.test.tsx, src/components/claim/memo/MemoPanel.extras.test.tsx
- TDD: required

## TASK-10: 비트 새 판의 특정내역 창(전 판과 함께)
- Step: Phase 7
- REQ: REQ-18507
- AC: AC-18507.5, AC-18507.6, AC-18507.7
- Files: helper/**, src/lib/bridge/**, src/lib/precheck/inputTargets.test.ts, src/workers/precheck/jobs.test.ts, public/helper-update/latest.json, docs/ADR.md, docs/helper/**, specs/dx-input/**
- Tests: helper/tests/extras-wiring.test.ts, helper/tests/extras-core.dotnet.test.ts
- TDD: required

## TASK-6: 문서
- Step: Phase 3
- REQ: REQ-18501
- Files: docs/**, CLAUDE.md, specs/claim-dx-suggest/requirements.md, specs/dx-input/**
- Tests: src/guardrails.test.ts
- TDD: exempt
