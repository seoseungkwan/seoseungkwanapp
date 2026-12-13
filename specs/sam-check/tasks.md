# 작업 분할: 청구 탭 SAM점검 (sam-check)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

Phase 1 — TASK-1 → TASK-2 · TASK-3 · TASK-4 / Phase 2 — TASK-5 → TASK-6 → TASK-7 → TASK-8 / Phase 3 — TASK-9 → TASK-10 → TASK-11

## TASK-1: 청구 파일 읽기
- REQ: REQ-13001
- AC: AC-13001.1, AC-13001.2, AC-13001.3, AC-13001.4, AC-13001.5, AC-13001.6
- Files: src/types/sam.ts, src/lib/precheck/sam/parse.ts, src/lib/precheck/sam/month.ts, fixtures/precheck/make-fake-sam.ts, .gitignore
- Tests: src/lib/precheck/sam/parse.test.ts, src/lib/precheck/sam/month.test.ts
- TDD: required

## TASK-2: 점검
- REQ: REQ-13002
- AC: AC-13002.1, AC-13002.2, AC-13002.3, AC-13002.4, AC-13002.5, AC-13002.6, AC-13002.7, AC-13002.8, AC-13002.9, AC-13002.10
- Files: src/lib/precheck/sam/rules.ts, src/lib/precheck/sam/month.ts, src/lib/precheck/sam/pairs.ts, src/lib/precheck/sam/check.ts, src/lib/precheck/sam/excel.ts, src/types/sam.ts
- Tests: src/lib/precheck/sam/rules.test.ts, src/lib/precheck/sam/pairs.test.ts, src/lib/precheck/sam/check.test.ts, src/lib/precheck/sam/excel.test.ts
- TDD: required

## TASK-3: 통보서 읽기
- REQ: REQ-13003
- AC: AC-13003.1, AC-13003.2, AC-13003.3, AC-13003.4, AC-13003.5
- Files: src/lib/precheck/sam/notice.ts, src/types/sam.ts
- Tests: src/lib/precheck/sam/notice.test.ts
- TDD: required

## TASK-4: 병원 설정 저장
- REQ: REQ-13004
- AC: AC-13004.1, AC-13004.2, AC-13004.3
- Files: supabase/migrations/20261213200000_sam_check.sql, src/lib/storage/samSettings.ts, src/lib/errors.ts, src/types/errors.ts, src/types/sam.ts
- Tests: supabase/samCheck.rls.test.ts, src/lib/storage/samSettings.test.ts, src/lib/errors.test.ts
- TDD: required

## TASK-5: Worker
- REQ: REQ-13001, REQ-13002, REQ-13003, REQ-13005
- AC: AC-13001.3, AC-13005.6, AC-13005.9
- Files: src/workers/sam.worker.ts, src/workers/samJobs.ts, src/workers/samClient.ts, src/types/sam.ts
- Tests: src/workers/samJobs.test.ts, src/workers/samClient.test.ts
- TDD: required

## TASK-6: 화면
- REQ: REQ-13005
- AC: AC-13005.1, AC-13005.2, AC-13005.3, AC-13005.4, AC-13005.5, AC-13005.6, AC-13005.7, AC-13005.8, AC-13005.9
- Files: src/app/(app)/claim/sam/page.tsx, src/app/(app)/claim/page.tsx, src/components/claim/ClaimNav.tsx, src/components/claim/sam/*, src/components/claim/rows/SamGroups.tsx, src/components/claim/rows/SamClaims.tsx, src/components/claim/rows/NoticeRows.tsx, src/components/claim/setup/ClaimEntry.tsx, src/components/claim/setup/SetupAlert.tsx, src/components/erp/uis/useFileDrop.ts, src/lib/storage/samSettings.ts, src/lib/precheck/sam/check.ts, docs/ADR.md, docs/ARCHITECTURE.md, docs/UI_GUIDE.md, CLAUDE.md
- Tests: src/app/(app)/claim/sam/page.test.tsx, src/app/(app)/claim/page.test.tsx, src/components/claim/ClaimNav.test.tsx, src/components/claim/sam/SamScreen.test.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/components/claim/rows/SamClaims.test.tsx, src/components/claim/sam/view.test.ts, src/components/claim/setup/SetupAlert.test.tsx
- TDD: required

## TASK-7: 처방마다 있어야 할 상병 — 표와 점검
- REQ: REQ-13006, REQ-13002
- AC: AC-13006.1, AC-13006.2, AC-13006.3, AC-13006.4, AC-13006.5, AC-13006.6, AC-13006.7, AC-13002.3
- Files: src/lib/precheck/sam/dxNeeds.json, src/lib/precheck/sam/needs.ts, src/lib/precheck/sam/sites.ts, src/lib/precheck/sam/pairs.ts, src/lib/precheck/sam/rules.ts, src/lib/precheck/sam/check.ts, src/lib/precheck/sam/excel.ts, src/types/sam.ts, src/workers/samJobs.ts, src/workers/samClient.ts
- Tests: src/lib/precheck/sam/needs.test.ts, src/lib/precheck/sam/sites.test.ts, src/lib/precheck/sam/pairs.test.ts, src/lib/precheck/sam/rules.test.ts, src/lib/precheck/sam/check.test.ts, src/lib/precheck/sam/excel.test.ts, src/workers/samJobs.test.ts, src/workers/samClient.test.ts
- TDD: required

## TASK-8: 처방마다 있어야 할 상병 — 화면
- REQ: REQ-13006, REQ-13005
- AC: AC-13006.5, AC-13006.6, AC-13006.7, AC-13005.8
- Files: src/components/claim/sam/*, src/components/claim/rows/SamClaims.tsx
- Tests: src/components/claim/sam/SamScreen.test.tsx, src/components/claim/rows/SamClaims.test.tsx, src/components/claim/sam/view.test.ts, src/components/claim/sam/SamPairs.test.tsx
- TDD: required

## TASK-9: 도우미 — 청구 파일 찾기와 읽기
- REQ: REQ-13007
- AC: AC-13007.1, AC-13007.2, AC-13007.3, AC-13007.4, AC-13007.9
- Files: helper/src/Precheck.Core/Sam/*, helper/src/Precheck.Helper/Program.cs, helper/Directory.Build.props, src/lib/bridge/commands.json, src/lib/bridge/versions.ts, src/types/bridge.ts, public/helper-update/latest.json
- Tests: helper/tests/sam-folder.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Sam/*, helper/tests/Precheck.Core.Tests/Protocol/CommandTable.test.cs, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/stats-rows.dotnet.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts
- TDD: required

## TASK-10: 통로와 Worker — 찾은 목록 받기 · 고른 파일 점검
- REQ: REQ-13007
- AC: AC-13007.5
- Files: src/types/sam.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/precheck/sam/folder.ts, src/workers/samPort.ts, src/workers/sam.worker.ts, src/workers/samJobs.ts, src/workers/samClient.ts
- Tests: src/lib/precheck/sam/folder.test.ts, src/workers/samPort.test.ts, src/workers/samJobs.test.ts, src/workers/samClient.test.ts, src/lib/errors.test.ts
- TDD: required

## TASK-11: 화면 — 이 컴퓨터의 청구 파일
- REQ: REQ-13007
- AC: AC-13007.6, AC-13007.7, AC-13007.8
- Files: src/components/claim/sam/*, docs/ADR.md, docs/ARCHITECTURE.md, docs/UI_GUIDE.md, CLAUDE.md, docs/mockups/sam-check/*
- Tests: src/components/claim/sam/SamFolder.test.tsx, src/components/claim/sam/samLane.test.ts, src/components/claim/sam/SamScreen.test.tsx, src/components/claim/sam/view.test.ts
- TDD: required

## TASK-12: 검사 · 영상에 있어야 할 상병
- REQ: REQ-13006, REQ-13002
- AC: AC-13006.5, AC-13006.6, AC-13006.7, AC-13006.8, AC-13006.9, AC-13006.10, AC-13006.11, AC-13006.12, AC-13006.13, AC-13006.14
- Files: src/lib/precheck/sam/exams.ts, src/lib/precheck/sam/needs.ts, src/lib/precheck/sam/sites.ts, src/lib/precheck/sam/rules.ts, src/lib/precheck/sam/check.ts, src/lib/precheck/sam/dxNeeds.json, src/components/claim/sam/SamNeeds.tsx
- Tests: src/lib/precheck/sam/exams.test.ts, src/lib/precheck/sam/needs.test.ts, src/lib/precheck/sam/sites.test.ts, src/lib/precheck/sam/rules.test.ts, src/lib/precheck/sam/check.test.ts, src/components/claim/sam/SamPairs.test.tsx
- TDD: required
