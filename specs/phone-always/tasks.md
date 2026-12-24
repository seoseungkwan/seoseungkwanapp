# 작업 분할: 폰 · 태블릿 늘 연결

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

# Phase 1

## TASK-1: 명령 약속
- REQ: REQ-19704 (AC-19704.3), REQ-19705 (AC-19705.3)
- Files: src/lib/bridge/**, src/types/bridge.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, extension/src/relay.test.ts
- Tests: src/lib/bridge/protocol.test.ts, src/lib/errors.test.ts
- TDD: required

# Phase 2

## TASK-2: 도우미 — 폰 자리 · 전용 브라우저 · 진료마다 저장
- REQ: REQ-19701, REQ-19702 (AC-19702.8), REQ-19703, REQ-19704, REQ-19705 (AC-19705.1)
- Files: helper/src/**, helper/tests/**, docs/ADR.md
- Tests: helper/tests/Precheck.Windows.Tests/PhoneHost/PhoneHostAgent.test.cs, helper/tests/Precheck.Windows.Tests/Serve/DirectServerPhone.test.cs, helper/tests/Precheck.Core.Tests/Store/WorkStoreVisits.test.cs, helper/tests/phone-always.dotnet.test.ts
- TDD: required

## TASK-3: 웹 — 이어 주는 쪽
- REQ: REQ-19702, REQ-19704 (AC-19704.2 · .3), REQ-19705
- Files: src/app/**, src/components/claim/**, src/components/auth/**, src/lib/auth/**, src/lib/phoneMemo/**, src/lib/helperLink/**, src/workers/precheck/**, src/types/**, src/proxy.ts, src/lib/security/**, src/**/*.test.ts, src/**/*.test.tsx
- Tests: src/components/claim/phone/host/PhoneHost.test.tsx, src/components/claim/phone/host/hostSay.test.ts, src/components/claim/phone/host/newBuild.test.ts, src/workers/precheck/jobs.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts
- TDD: required

# Phase 3

## TASK-4: 웹 — 카드와 폰 글
- REQ: REQ-19701, REQ-19704 (AC-19704.1 · .4 · .5), REQ-19706 (AC-19706.1 · .2 · .4 · .5)
- Files: src/components/claim/**, src/components/erp/phone/**, src/lib/phoneMemo/**, src/lib/errors.ts, src/lib/errors.test.ts, src/types/**
- Tests: src/components/claim/phone/pc/HostCard.test.tsx, src/components/claim/setup/ClaimEntry.test.tsx, src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/lib/phoneMemo/messages.test.ts
- TDD: required

## TASK-5: 새 판
- REQ: REQ-19706 (AC-19706.3)
- Files: src/lib/bridge/**, helper/Directory.Build.props, helper/tests/**, public/helper-update/latest.json, src/**/*.test.ts, docs/**
- Tests: helper/tests/phone-always.dotnet.test.ts
- TDD: required

# Phase 4

## TASK-6: 관리자 계정의 병원 확인
- REQ: REQ-19702 (AC-19702.4 · .9)
- Files: supabase/migrations/20261224130000_phone_host_mine.sql, supabase/phoneHost.rls.test.ts, src/components/claim/phone/host/**, src/lib/demo/**, docs/ADR.md
- Tests: supabase/phoneHost.rls.test.ts, src/components/claim/phone/host/PhoneHost.test.tsx
- TDD: required
