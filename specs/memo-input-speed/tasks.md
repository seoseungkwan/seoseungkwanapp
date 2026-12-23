# 작업 분할: 청구메모를 비트에 더 빨리 넣기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.
> 가짜 비트 창 시험(Precheck.Windows.Tests)은 이 PC에서 돌리지 않고 Actions 윈도우에서 돈다.

## TASK-1: 찾기 — 검색 기다림 · 줄 고르기 · 되돌아가기 (Core)
- Step: Phase 1
- REQ: REQ-18301, REQ-18302, REQ-18303
- AC: AC-18301.1, AC-18301.2, AC-18301.3, AC-18301.4, AC-18301.5, AC-18302.1, AC-18302.2, AC-18302.3, AC-18303.2
- Files: helper/src/Precheck.Core/Input/InputPace.cs, helper/src/Precheck.Core/Input/SearchWait.cs, helper/src/Precheck.Core/Input/PatientRows.cs, helper/src/Precheck.Core/Input/PatientFinder.cs, helper/src/Precheck.Core/Input/VisitOpener.cs, helper/src/Precheck.Core/Input/ChartRules.cs, helper/tests/Precheck.Core.Tests/Input/InputSpeedFind.test.cs, helper/tests/input-speed-find.dotnet.test.ts
- Tests: helper/tests/input-speed-find.dotnet.test.ts
- TDD: required

## TASK-2: 넣기 — 차례 · 저장 기다림 · 비트 읽기 · 기록 (Core)
- Step: Phase 2
- REQ: REQ-18301, REQ-18302, REQ-18303, REQ-18304, REQ-18305
- AC: AC-18301.5, AC-18302.4, AC-18303.1, AC-18303.3, AC-18304.1, AC-18304.2, AC-18304.3, AC-18304.4, AC-18305.1
- Files: helper/src/Precheck.Core/Input/*.cs, helper/src/Precheck.Core/Bit/Sql.cs, helper/src/Precheck.Core/Protocol/LogLine.cs, helper/tests/Precheck.Core.Tests/Input/*.cs, helper/tests/Precheck.Core.Tests/Bit/*.cs, helper/tests/Precheck.Core.Tests/Protocol/*.cs, helper/tests/input-speed-run.dotnet.test.ts
- Tests: helper/tests/input-speed-run.dotnet.test.ts
- TDD: required

## TASK-3: 비트 화면과 도우미에 잇기 (Windows)
- Step: Phase 3
- REQ: REQ-18301, REQ-18302, REQ-18303, REQ-18304, REQ-18305
- AC: AC-18301.1, AC-18301.3, AC-18301.4, AC-18301.5, AC-18302.1, AC-18303.2, AC-18304.1, AC-18305.1
- Files: helper/src/Precheck.Windows/UChartAutomation.cs, helper/src/Precheck.Helper/DiagnosticLog.cs, helper/src/Precheck.Helper/Commands/InputParts.cs, helper/src/Precheck.Helper/Commands/InputCommands.cs, helper/tests/Precheck.Windows.Tests/Input/*.cs, helper/tests/input-speed-wiring.test.ts, helper/tests/input.dotnet.test.ts, helper/tests/input-code.dotnet.test.ts
- Tests: helper/tests/input-speed-wiring.test.ts
- TDD: required

## TASK-4: 칸 이름 기억 · 메모 칸 기다림
- Step: Phase 4
- REQ: REQ-18301, REQ-18302, REQ-18306
- AC: AC-18301.4, AC-18302.4, AC-18306.1, AC-18306.2, AC-18306.3, AC-18306.4, AC-18306.5
- Files: helper/src/Precheck.Core/Input/*.cs, helper/tests/Precheck.Core.Tests/Input/*.cs, helper/src/Precheck.Core/Bit/Sql.cs, helper/src/Precheck.Core/Input/ControlNames.cs, helper/src/Precheck.Core/Input/MemoSettle.cs, helper/src/Precheck.Windows/UChartAutomation.cs, helper/tests/Precheck.Core.Tests/Input/InputSpeedNames.test.cs, helper/tests/Precheck.Windows.Tests/Input/*.cs, helper/tests/input-speed-names.dotnet.test.ts, helper/tests/input-speed-wiring.test.ts
- Tests: helper/tests/input-speed-names.dotnet.test.ts, helper/tests/input-speed-wiring.test.ts
- TDD: required

## TASK-5: 번호가 짧은 환자의 줄 셈하기
- Step: Phase 5
- REQ: REQ-18307
- AC: AC-18307.1, AC-18307.2, AC-18307.3, AC-18307.4, AC-18307.5
- Files: helper/src/Precheck.Core/Input/RowGuess.cs, helper/src/Precheck.Core/Input/PatientRows.cs, helper/src/Precheck.Core/Input/InputPace.cs, helper/src/Precheck.Core/Input/InputBit.cs, helper/src/Precheck.Core/Input/InputBatch.cs, helper/src/Precheck.Core/Input/VisitOpener.cs, helper/src/Precheck.Core/Bit/Sql.cs, helper/src/Precheck.Windows/UChartAutomation.cs, helper/tests/Precheck.Core.Tests/Input/*.cs, helper/tests/Precheck.Core.Tests/Bit/*.cs, helper/tests/Precheck.Core.Tests/Calendar/*.cs, helper/tests/Precheck.Core.Tests/Revenue/*.cs, helper/tests/Precheck.Core.Tests/Sheet/*.cs, helper/tests/Precheck.Core.Tests/Stats/*.cs, helper/tests/Precheck.Core.Tests/Sunap/*.cs, helper/tests/input-speed-rows.dotnet.test.ts, helper/tests/input-speed-wiring.test.ts, helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/*.test.ts, helper/tests/*.test.ts, public/helper-update/latest.json
- Tests: helper/tests/input-speed-rows.dotnet.test.ts, helper/tests/input-speed-wiring.test.ts
- TDD: required
