# 작업 분할: 비트 저절로 열고 날짜까지 맞추기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

# Phase 1

## TASK-1: 도우미 — 비트 열기 · [기간] · [검색]
- REQ: REQ-19601, REQ-19602, REQ-19603 (AC-19603.1), REQ-19604 (AC-19604.1)
- Files: helper/src/Precheck.Core/**, helper/src/Precheck.Windows/**, helper/src/Precheck.Helper/**, helper/tests/**, docs/ADR.md
- Tests: helper/tests/Precheck.Core.Tests/Input/VisitsOpener.test.cs, helper/tests/Precheck.Core.Tests/Input/InputPeriod.test.cs, helper/tests/Precheck.Windows.Tests/Input/BitWindows.test.cs, helper/tests/bit-open.dotnet.test.ts
- TDD: required

## TASK-2: 웹 — PC 안내 글과 오류 글
- REQ: REQ-19604 (AC-19604.2 · .3)
- Files: src/components/claim/memo/InputMode.tsx, src/components/claim/memo/InputMode.test.tsx, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts, src/types/bridge.ts
- Tests: src/components/claim/memo/InputMode.test.tsx, src/lib/errors.test.ts
- TDD: required

# Phase 2 (phone-memo TASK-18을 합친 뒤)

## TASK-3: 웹 — 폰 · 태블릿에서 기간과 상관없이 부르기, 새 판
- REQ: REQ-19603 (AC-19603.2 · .3), REQ-19604 (AC-19604.4)
- Files: src/types/phoneMemo.ts, src/types/precheck.ts, src/lib/phoneMemo/**, src/components/claim/phone/**, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen.test.tsx, src/lib/bridge/**, helper/Directory.Build.props, helper/tests/**, public/helper-update/latest.json, src/**/*Docs.test.ts
- Tests: src/lib/phoneMemo/messages.test.ts, src/components/claim/phone/pc/usePhoneRelay.test.ts, src/components/claim/phone/mobile/PhoneMemo.test.tsx, helper/tests/bit-open.dotnet.test.ts
- TDD: required
