# 작업 분할: 내원내역 날짜 저절로 맞추기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

## TASK-1: 도우미가 날짜 칸을 맞춘다
- Step: Phase 1
- REQ: REQ-19101, REQ-19102
- AC: AC-19101.1, AC-19101.2, AC-19101.3, AC-19101.4, AC-19101.5, AC-19101.6, AC-19101.7, AC-19102.1
- Files: helper/src/Precheck.Core/Input/**, helper/src/Precheck.Windows/UChartAutomation.cs, helper/tests/**
- Tests: helper/tests/Precheck.Core.Tests/Input/InputPeriod.test.cs, helper/tests/Precheck.Windows.Tests/Input/InputPeriod.test.cs, helper/tests/input-period.dotnet.test.ts
- TDD: required

## TASK-2: 웹 안내 글과 새 판
- Step: Phase 2
- REQ: REQ-19102
- AC: AC-19102.2, AC-19102.3
- Files: src/components/claim/memo/InputMode.tsx, src/components/claim/memo/InputMode.test.tsx, src/lib/bridge/**, helper/**, public/helper-update/latest.json
- Tests: src/components/claim/memo/InputMode.test.tsx, helper/tests/input-period.dotnet.test.ts
- TDD: required

## TASK-3: 문서
- Step: Phase 3
- REQ: REQ-19101
- Files: docs/ADR.md, specs/precheck/requirements.md, specs/precheck/design.md, specs/input-period/**, .github/workflows/tmp-*.yml
- Tests: src/guardrails.test.ts
- TDD: exempt
