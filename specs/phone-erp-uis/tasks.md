# 작업 분할: phone-erp-uis

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`, `- Tests:`, `- TDD: required|exempt`.

# Phase 1

## TASK-1: 약속 — 명령 표 · 글 모양 · 오류 번호 · 결정 기록
- REQ: REQ-20004 (AC-20004.4 · .5), REQ-20005 (AC-20005.2), REQ-20007 (AC-20007.2 · .3 · .4)
- Files: src/lib/bridge/**, src/types/**, src/lib/phoneMemo/**, src/lib/errors.ts, src/lib/errors.test.ts, src/**/*Docs.test.ts, docs/**, CLAUDE.md
- Tests: src/lib/phoneMemo/messages.test.ts, src/lib/bridge/uisCommands.test.ts, src/lib/bridge/uisClient.test.ts
- TDD: required

# Phase 2

## TASK-2: 의사랑 도우미 — 늘 연결 · 받기 · 쪽지 · 채우기
- REQ: REQ-20001 (AC-20001.2 · .3 · .5), REQ-20002 (AC-20002.1 · .6), REQ-20004, REQ-20005 (AC-20005.2 · .3 · .5), REQ-20006 (AC-20006.1 · .3 · .4 · .5)
- Files: helper/src/**, helper/tests/**, helper/install-erp-auto/**
- Tests: helper/tests/ErpAuto.Windows.Tests/Door/PhoneErp.test.cs, helper/tests/ErpAuto.Windows.Tests/Door/PhoneSeat.test.cs, helper/tests/ErpAuto.Windows.Tests/TrayRun/PhoneFill.test.cs, helper/tests/phone-erp-uis.dotnet.test.ts
- TDD: required

## TASK-3: 폰 화면
- REQ: REQ-20003, REQ-20004 (AC-20004.1 · .2 · .4 · .5 · .7), REQ-20005 (AC-20005.1 · .2 · .4), REQ-20006 (AC-20006.2 · .3 · .4), REQ-20007 (AC-20007.2)
- Files: src/components/erp/phone/**, src/components/erp/ErpScreen.tsx, src/components/erp/ErpScreen.test.tsx, src/components/erp/source.test.ts, src/components/claim/phone/mobile/**
- Tests: src/components/erp/phone/uisSession.test.ts, src/components/erp/phone/PhoneErpUis.test.tsx, src/components/erp/ErpScreen.test.tsx
- TDD: required

## TASK-4: 이어 주는 쪽과 PC 카드
- REQ: REQ-20001 (AC-20001.1 · .2 · .4), REQ-20002 (AC-20002.1~.5), REQ-20004 (AC-20004.6 · .7), REQ-20005 (AC-20005.3 · .5), REQ-20007 (AC-20007.2 · .3)
- Files: src/app/**, src/components/claim/phone/pc/**, src/components/claim/phone/host/**, src/components/claim/ClaimScreen.tsx, src/components/erp/uis/**, src/components/uispull/**, src/components/auth/**, src/lib/auth/**, src/lib/security/**, src/lib/helperLink/**, src/workers/**, src/middleware.ts, src/guardrails.test.ts, eslint.config.mjs
- Tests: src/components/erp/uis/phone/uisErpRelay.test.ts, src/components/erp/uis/phone/UisPhoneHost.test.tsx, src/components/erp/uis/UisPhoneCard.test.tsx, src/components/claim/phone/host/PhoneHost.test.tsx, src/workers/uisPhone/jobs.test.ts, src/lib/auth/gate.test.ts
- TDD: required

# Phase 3

## TASK-5: 새 판 1.2.0과 맞물림
- REQ: REQ-20007 (AC-20007.1)
- Files: helper/ErpAuto.props, helper/tests/**, helper/install-erp-auto/**, src/lib/bridge/**, public/uis-helper-update/latest.json, src/**/*.test.ts, src/**/*.test.tsx, docs/**
- Tests: helper/tests/uis-helper-update.dotnet.test.ts, helper/tests/erp-auto-core.dotnet.test.ts
- TDD: required

## TASK-6: 폰 한 대에 병원마다 짝
- REQ: REQ-20008 (AC-20008.1~.5)
- Files: src/lib/phoneLink/**, src/components/claim/phone/mobile/**, src/components/claim/setup/ClaimEntry.test.tsx, src/components/erp/phone/**, src/components/auth/SignOutButton.tsx, src/components/auth/SignOutButton.test.tsx, src/components/shell/handheld.ts, docs/**, CLAUDE.md
- Tests: src/lib/phoneLink/keys.test.ts, src/lib/phoneLink/pair.test.ts, src/components/erp/phone/uisSession.test.ts, src/components/claim/phone/mobile/PhoneMemo.test.tsx, src/components/auth/SignOutButton.test.tsx
- TDD: required
