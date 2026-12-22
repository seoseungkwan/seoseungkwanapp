# 작업 분할: quiet-upload

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 한 사람이 차례로 한다. SQL 실행 · 릴리스 · 배포는 이 명세 밖이다.

# Phase 1

## TASK-1: 올리기 열쇠와 열쇠 길 함수 (SQL)
- REQ: REQ-18201, REQ-18202
- Files: supabase/migrations/20261222130000_quiet_upload.sql, supabase/quietUpload.rls.test.ts
- Tests: supabase/quietUpload.rls.test.ts
- TDD: required

## TASK-2: 도우미가 열쇠를 맡는다 (명령 표 · 저장 · 판 0.29.0)
- REQ: REQ-18203
- Files: src/lib/bridge/**, src/types/bridge.ts, src/lib/demo/**, helper/Directory.Build.props, helper/src/Precheck.Core/Bit/**, helper/src/Precheck.Core/Quiet/**, helper/src/Precheck.Core/Input/HostSignal.cs, helper/src/Precheck.Helper/Commands/HelperServices.cs, helper/tests/**
- Tests: src/lib/bridge/uploadKey.test.ts, src/lib/bridge/handshake.test.ts, helper/tests/quiet-core.dotnet.test.ts
- TDD: required

# Phase 2

## TASK-3: 열쇠로 말하는 저장소
- REQ: REQ-18204 (AC-18204.1의 만들기 · 해시), REQ-18205 (AC-18205.4 · .6)
- Files: src/lib/storage/keyClient.ts, src/lib/storage/keyClient.test.ts, src/lib/storage/uploadKey.ts, src/lib/storage/uploadKey.test.ts, src/lib/storage/deskUpload.ts, src/lib/storage/autoUpload.ts, src/lib/storage/dashDays.ts, src/components/quiet/keyAccess.ts, src/components/quiet/keyAccess.test.ts
- Tests: src/lib/storage/keyClient.test.ts, src/lib/storage/uploadKey.test.ts, src/components/quiet/keyAccess.test.ts
- TDD: required

## TASK-4: 웹앱이 열쇠를 조용히 맡긴다
- REQ: REQ-18204
- Files: src/components/autoUpload/keyIssue.ts, src/components/autoUpload/keyIssue.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload*.test.tsx, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload*.test.ts, src/components/autoUpload/afterQuiet.test.tsx
- Tests: src/components/autoUpload/keyIssue.test.ts, src/components/autoUpload/AutoUpload.test.tsx, src/components/autoUpload/afterQuiet.test.tsx
- TDD: required

## TASK-5: 조용한 쪽
- REQ: REQ-18205
- Files: src/components/quiet/**, src/app/(quiet)/**, src/app/*.test.ts, src/app/*.test.tsx, src/lib/auth/gate.ts, src/lib/auth/gate.test.ts, src/middleware.test.ts, src/components/dashboard/live/readBitDays.ts, src/components/dashboard/live/readBitDays.test.ts, src/components/dashboard/live/saveBitDays.ts, src/components/dashboard/live/saveBitDays.test.ts, src/components/dashboard/live/BitDashboard.test.tsx, src/lib/helperLink/connect.ts, src/lib/helperLink/connect.test.ts, src/lib/storage/dashDays.ts, src/lib/storage/dashDays.test.ts, src/components/dashboard/summary/*.test.tsx, src/guardrails.test.ts, eslint.config.mjs
- Tests: src/components/quiet/quietRun.test.ts, src/components/quiet/QuietUpload.test.tsx, src/lib/auth/gate.test.ts, src/components/dashboard/live/readBitDays.test.ts, src/components/dashboard/live/saveBitDays.test.ts
- TDD: required

## TASK-6: 도우미가 때맞춰 켠다
- REQ: REQ-18206
- Files: helper/src/Precheck.Core/Quiet/**, helper/src/Precheck.Windows/Quiet/**, helper/src/Precheck.Windows/Serve/DirectServer.cs, helper/src/Precheck.Windows/Erp/CleanProcess.cs, helper/src/Precheck.Windows/LoopbackPeer.cs, helper/src/Precheck.Windows/SqlBitDb.cs, helper/src/Precheck.Core/Bit/**, helper/src/Precheck.Core/Input/HostSignal.cs, helper/src/Precheck.Helper/**, helper/tests/**
- Tests: helper/tests/quiet-core.dotnet.test.ts, helper/tests/quiet-helper.dotnet.test.ts
- TDD: required

# Phase 3

## TASK-7: 문서
- REQ: REQ-18201 (결정 기록)
- Files: docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md, helper/README.md
- Tests: src/guardrails.test.ts
- TDD: exempt

# Phase 4 (2026-12-22 사용자 "그냥 도우미 업데이트되면 내가 바로볼수있게해줘")

## TASK-8: 로그인 없이 첫 열쇠 · 8분 표시 (SQL)
- REQ: REQ-18207 (AC-18207.1 ~ .5), REQ-18202 (AC-18202.5)
- Files: supabase/migrations/20261222130000_quiet_upload.sql, supabase/quietUpload.rls.test.ts, supabase/quietClaim.rls.test.ts
- Tests: supabase/quietClaim.rls.test.ts
- TDD: required

## TASK-9: 조용한 쪽이 알아보기 · 오늘만 올리기, 보는 중 다시 읽기 (웹)
- REQ: REQ-18207 (AC-18207.6), REQ-18208 (AC-18208.2 · .3 · .5), REQ-18203 (AC-18203.3)
- Files: src/components/quiet/**, src/lib/storage/uploadKey.ts, src/lib/storage/uploadKey.test.ts, src/lib/storage/keyClient.ts, src/lib/storage/keyClient.test.ts, src/lib/bridge/**, src/types/bridge.ts, src/components/dashboard/live/**, src/components/dashboard/summary/**, src/lib/demo/**, src/workers/stats/**, src/workers/statsClient.ts, src/types/stats.ts
- Tests: src/components/quiet/claimKey.test.ts, src/components/quiet/quietRun.test.ts, src/components/quiet/todayOnly.test.ts, src/components/dashboard/live/readBitDays.test.ts, src/components/dashboard/live/viewRefresh.test.tsx
- TDD: required

## TASK-10: 열쇠 없이도 열기 · 10분마다 오늘만 (도우미)
- REQ: REQ-18207 (AC-18207.7), REQ-18208 (AC-18208.1 · .2 · .4), REQ-18203 (AC-18203.3)
- Files: helper/src/Precheck.Core/Quiet/**, helper/src/Precheck.Core/Bit/**, helper/src/Precheck.Core/Stats/**, src/lib/bridge/commands.json, helper/src/Precheck.Windows/Quiet/**, helper/src/Precheck.Helper/**, helper/tests/**, helper/README.md
- Tests: helper/tests/quiet-core.dotnet.test.ts, helper/tests/quiet-helper.dotnet.test.ts
- TDD: required

# Phase 5 (마지막 검토에서 맞은 것)

## TASK-11: 검토 고침
- REQ: REQ-18207 (AC-18207.1 · .2), REQ-18201 (AC-18201.1), REQ-18206 (AC-18206.8), REQ-18208 (AC-18208.1 · .5)
- Files: supabase/migrations/20261222130000_quiet_upload.sql, supabase/quietUpload.rls.test.ts, supabase/quietClaim.rls.test.ts, helper/src/Precheck.Windows/Quiet/**, helper/tests/**, src/components/dashboard/live/**, src/components/dashboard/summary/**, src/lib/auth/adminView.ts, src/lib/auth/adminView.test.ts
- Tests: supabase/quietClaim.rls.test.ts, supabase/quietUpload.rls.test.ts, helper/tests/quiet-helper.dotnet.test.ts, src/components/dashboard/live/viewRefresh.test.tsx, src/lib/auth/adminView.test.ts
- TDD: required

## TASK-12: 총투여량이 빈 지난날도 조용한 쪽이 채우기
- REQ: REQ-18205 (AC-18205.9)
- Files: src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/quiet/quietRun.ts, src/components/quiet/quietRun.test.ts
- Tests: src/components/autoUpload/runUpload.test.ts, src/components/quiet/quietRun.test.ts
- TDD: required
