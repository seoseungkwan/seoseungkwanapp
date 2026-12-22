# 작업 분할: 의사랑 도우미 · 자료 불러오기 (uis-helper)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 가짜 의사랑 시험(FakeFStat · `ErpAuto.Fstat.Tests` · `erp-auto-fstat.dotnet.test.ts` · e2e)은 돌리지 않는다. 고친 `ErpAuto.Fstat`은 빌드와 일꾼 쪽 시험(시험용 운전기)으로 본다.
> 나란히 하는 TASK는 파일이 겹치지 않는다.

# Phase 1

## TASK-1: 약속(명령 표 · 타입 · 관 말) · ADR
- REQ: REQ-18101 (AC-18101.1), REQ-18103 (AC-18103.2 · .3), REQ-18107 (AC-18107.1의 주소)
- Files: src/lib/bridge/uisCommands.json, src/lib/bridge/uisUrl.ts, src/lib/bridge/uisUrl.test.ts, src/types/uisDoor.ts, src/types/uisPull.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors*.test.ts, helper/src/ErpAuto.Core/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/erp-auto-guard.test.ts, helper/tests/uis-helper-core.dotnet.test.ts, docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md, src/b2b-merge.test.ts, src/googleLinkDocs.test.ts
- Tests: src/lib/bridge/uisUrl.test.ts, helper/tests/uis-helper-core.dotnet.test.ts
- TDD: required

# Phase 2

## TASK-2: 일꾼 — 표 하나 받기 · 처방 환자 줄 받기
- REQ: REQ-18103, REQ-18104, REQ-18101 (AC-18101.5)
- Files: helper/src/ErpAuto.Agent/**, helper/src/ErpAuto.Fstat/**, helper/src/ErpAuto.Uis/**, helper/tests/ErpAuto.Windows.Tests/Agent/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/uis-helper-agent.dotnet.test.ts
- Tests: helper/tests/uis-helper-agent.dotnet.test.ts
- TDD: required

## TASK-3: 트레이 창구 — 짝짓기 · 불러오기 · 이 PC 저장 · ERP 명령
- REQ: REQ-18101, REQ-18102, REQ-18105, REQ-18106, REQ-18114 (AC-18114.2~.6의 도우미 쪽)
- Files: helper/src/ErpAuto.Tray/**, helper/src/Precheck.Core/Direct/**, helper/src/Precheck.Core/Protocol/**, helper/src/Precheck.Windows/Serve/**, helper/tests/ErpAuto.Windows.Tests/Tray/**, helper/tests/ErpAuto.Windows.Tests/Door/**, helper/tests/Precheck.Core.Tests/Direct/**, helper/tests/uis-helper-door.dotnet.test.ts
- Tests: helper/tests/uis-helper-door.dotnet.test.ts
- TDD: required

## TASK-5: 웹 통로 uisClient · 울타리 · CSP
- REQ: REQ-18107
- Files: src/lib/bridge/uis*.ts, src/lib/bridge/uis*.test.ts, src/components/uispull/useUisDoor.ts, src/components/uispull/useUisDoor.test.tsx, src/lib/helperLink/**, src/lib/csp.ts, src/lib/csp.test.ts, src/*-headers.test.ts, eslint.config.mjs, src/guardrails.test.ts, src/types/bridge.ts, src/lib/forms/backgroundDocs.test.ts, src/*Docs.test.ts
- Tests: src/lib/bridge/uisClient.test.ts, src/guardrails.test.ts, src/lib/csp.test.ts
- TDD: required

## TASK-6: 불러오기 Worker — 계획 · 맞추기 · 줄이기 · 저장 · 통계 Worker에 넣기
- REQ: REQ-18108, REQ-18109
- Files: src/lib/uispull/plan*.ts, src/lib/uispull/fit*.ts, src/lib/uispull/blob*.ts, src/workers/uispull/**, src/workers/uisPullClient*.ts, src/workers/stats/uisStore*.ts, src/workers/stats/jobs.ts, src/workers/stats/uisMerge.ts, src/workers/stats.worker.ts, src/workers/statsClient.ts, src/lib/parsers/uisarang/**, src/types/stats.ts, src/types/uisMerge.ts
- Tests: src/lib/uispull/plan.test.ts, src/lib/uispull/fit.test.ts, src/workers/uispull/run.test.ts, src/workers/stats/uisStore.test.ts
- TDD: required

## TASK-7: 새 엑셀(합계만)
- REQ: REQ-18111 (AC-18111.1 · .2)
- Files: src/lib/uispull/book.ts, src/lib/uispull/book.test.ts
- Tests: src/lib/uispull/book.test.ts
- TDD: required

# Phase 3

## TASK-4: 저절로 새 판 · 이름 · 설치
- REQ: REQ-18116, REQ-18117
- Files: helper/src/**, helper/tests/**, helper/install-erp-auto/**, helper/Directory.Build.props, .github/workflows/uis-helper.yml, .github/workflows/helper.yml, public/uis-helper-update/latest.json, src/middleware.ts, src/middleware.test.ts
- Tests: helper/tests/uis-helper-update.dotnet.test.ts, src/middleware.test.ts
- TDD: required

## TASK-8: 올리기 — uis_spans · 저장본 caps · 바구니
- REQ: REQ-18110, REQ-18111 (AC-18111.3), REQ-18113 (AC-18113.1 · .4의 자료 쪽)
- Files: supabase/migrations/20261222120000_uis_helper.sql, src/uis-helper-sql.test.ts, src/lib/storage/uisSpans*.ts, src/lib/storage/uisBooks*.ts, src/lib/payload/**, src/lib/auth/adminRemove*.ts, src/components/uispull/publish*.ts, src/components/stats/snapshot/**, src/types/snapshot.ts, src/types/db.ts
- Tests: src/uis-helper-sql.test.ts, src/lib/storage/uisSpans.test.ts, src/lib/storage/uisBooks.test.ts, src/components/uispull/publish.test.ts
- TDD: required

## TASK-14: 기준표대로 카드 — 의사랑 예약 · 총투여량 · 다음 예약
- REQ: REQ-18119
- Files: src/lib/analytics/**, src/lib/parsers/uisarang/merge/**, src/workers/stats/**, src/components/stats/board/**, src/components/stats/uismerge/**, src/types/uisMerge.ts, src/types/stats.ts, src/types/statsBoard.ts
- Tests: src/lib/analytics/uisCards.test.ts, src/components/stats/board/uisCards.test.tsx
- TDD: required

## TASK-10: ERP 마감 탭 [마감하기] · 코드 설정 잇기
- REQ: REQ-18114
- Files: src/components/erp/**, src/lib/erp/**, src/lib/storage/erpSettings*.ts, src/types/erp.ts, src/components/uispull/UisDoorContext*.ts*, src/components/uispull/HelperDialog*.tsx, src/lib/bridge/uisVersions.ts, src/lib/errors.ts, src/types/errors.ts, src/app/(app)/erp/**
- Tests: src/components/erp/uis/UisFill.test.tsx, src/lib/erp/settings.test.ts, src/lib/erp/uisRuns.test.ts, src/components/erp/uis/useUisCodes.test.tsx
- TDD: required

# Phase 4

## TASK-9: 불러오기 화면 — 대시보드 · 통계 · 다른 PC
- REQ: REQ-18112, REQ-18113, REQ-18111 (AC-18111.4), REQ-18110 (AC-18110.4)
- Files: src/components/uispull/**, src/components/shell/**, src/components/dashboard/**, src/components/stats/**, src/components/admin/compare/stats/**, src/app/**, src/lib/analytics/uisCaps*.ts
- Tests: src/components/uispull/PullPanel.test.tsx, src/components/uispull/SpanDialog.test.tsx, src/components/stats/StatsScreen.uisPull.test.tsx, src/components/dashboard/live/BitDashboard.uisPull.test.tsx
- TDD: required

## TASK-11: 이 PC에서만 쓰는 기능 — 환자 · 재고 · 수납일지 막기
- REQ: REQ-18115
- Files: src/components/patients/**, src/workers/patients/**, src/lib/patients/**, src/types/patients.ts, src/components/inventory/**, src/lib/inventory/**, src/lib/storage/inventoryBit*.ts, src/components/sunap/**, src/lib/uispull/local*.ts
- Tests: src/lib/uispull/local.test.ts, src/components/patients/PatientsEntry.uis.test.tsx, src/components/sunap/useSunapShare.uis.test.tsx, src/lib/inventory/uisUse.test.ts
- TDD: required

# Phase 5

## TASK-13: 웹앱을 안 열어도 올라가기 — 웹 · DB
- REQ: REQ-18118 (AC-18118.2 · .4 · .6 · .7 · .8)
- Files: supabase/migrations/20261222140000_uis_key.sql, supabase/uisKey.rls.test.ts, src/lib/bridge/uis*, src/types/uisDoor.ts, src/lib/storage/uisKey*.ts, src/lib/storage/keyClient.ts, src/components/uispull/**, src/app/(quiet)/uis-pull/**, src/lib/auth/gate.ts, src/lib/auth/gate.test.ts
- Tests: supabase/uisKey.rls.test.ts, src/lib/storage/uisKeyClient.test.ts, src/components/uispull/quiet/quietPull.test.ts, src/components/uispull/quietDue.test.tsx
- TDD: required

## TASK-16: 합친 뒤 고치기 — 정기 주사 코드 · 하루씩 처방량 · 처음 불러온 날 · 비교 화면 표시
- REQ: REQ-18108 (AC-18108.6 · .9), REQ-18119 (AC-18119.3 · .6), REQ-18118 (AC-18118.8)
- Files: src/components/uispull/pullInputs*.ts, src/lib/storage/uisKeyClient*.ts, src/lib/storage/injectionSettings*.ts, src/lib/storage/uisSpans*.ts, src/components/stats/**, src/components/admin/compare/stats/**, src/workers/uispull/**, src/workers/stats/**, src/lib/uispull/**, src/lib/analytics/**, src/lib/mediai/**, src/types/**, supabase/migrations/20261222140000_uis_key.sql, supabase/uisKey*.test.ts
- Tests: src/components/uispull/pullInputs.test.ts, src/workers/uispull/run.test.ts, supabase/uisKey.rls.test.ts, src/lib/analytics/uisCards.test.ts, src/components/stats/board/uisCards.test.tsx
- TDD: required

## TASK-15: 웹앱을 안 열어도 올라가기 — 도우미
- REQ: REQ-18118 (AC-18118.1 · .3 · .4 · .5 · .7)
- Files: helper/src/ErpAuto.Tray/**, helper/src/ErpAuto.Core/**, helper/src/Precheck.Core/Quiet/**, helper/src/Precheck.Windows/Quiet/**, helper/src/Precheck.Windows/Serve/**, helper/src/Precheck.Helper/**, helper/tests/**
- Tests: helper/tests/uis-helper-quiet.dotnet.test.ts
- TDD: required

## TASK-12: 묶기 — 글 · 안내 · 화면 사진 · 설치 파일
- REQ: REQ-18101 ~ REQ-18117 전체 확인
- Files: docs/**, src/**, helper/**, specs/uis-helper/**
- Tests: src/guardrails.test.ts
- TDD: exempt
- 까닭: 코드를 새로 만들지 않고 확인 · 글 · 묶기만 한다. 고칠 것이 나오면 그 TASK의 시험을 먼저 더한다.

# Phase 6 (2026-12-22 검토에서 맞은 것)

## TASK-17: 검토 고침 — 도우미
- REQ: REQ-18102, REQ-18105, REQ-18106, REQ-18116, REQ-18117, REQ-18118
- Files: helper/**, src/lib/bridge/**, .github/workflows/uis-helper.yml
- Tests: helper/tests/uis-helper-door.dotnet.test.ts, helper/tests/uis-helper-update.dotnet.test.ts, helper/tests/uis-helper-quiet.dotnet.test.ts, src/lib/bridge/uisCommands.test.ts
- TDD: required

## TASK-18: 검토 고침 — 웹 · SQL
- REQ: REQ-18101 ~ REQ-18119 (웹 몫)
- Files: src/**, supabase/**, helper/tests/**
- Tests: src/components/uispull, src/workers/uispull, src/lib/uispull, supabase/uisKey.rls.test.ts
- TDD: required
