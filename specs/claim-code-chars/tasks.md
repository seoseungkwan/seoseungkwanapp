# 작업 분할: 청구 처방 코드 느낌표 받기 (claim-code-chars)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- 차례:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.
>
> 할 순서: 작은 고침이라 일꾼 없이 기능 폴더에서 차례로 한다(TASK-1 → 2 → 3 → 4). dotnet 시험은 한 번에 하나만 돌린다(precheck-dotnet.lock).
> C# 시험은 tdd-run(vitest)이 바로 돌리지 못하므로 그 이름공간을 돌리는 감싸개(`helper/tests/claim-read.dotnet.test.ts` = Claim · Bit, `helper/tests/protocol.dotnet.test.ts` = Protocol)를 Tests에 함께 둔다. 감싸개 파일은 고치지 않는다.
> 끝: ssk-finish-check — 도우미 C#과 환자 자료 구역을 건드리므로 **전체 시험**(나란히 + 차례로, 도우미 net10 · net48 포함) · tsc · lint · build, 독립 검토 한 번.
> 배포 순서: 사용자가 "판 만들어" → 도우미 helper-v0.18.2 릴리스 → 사용자가 "배포해" → 웹 배포.

## TASK-1: 도우미 처방 목록 — 느낌표 받기, 틀린 줄 · 겹치는 다른 정의는 건너뛰기
- REQ: REQ-10201
- AC: AC-10201.1, AC-10201.2, AC-10201.3, AC-10201.4, AC-10201.5
- Files: helper/src/Precheck.Core/Claim/CatalogRead.cs, helper/tests/Precheck.Core.Tests/Claim/CatalogRead.test.cs, helper/tests/Precheck.Core.Tests/Claim/ClaimMonth.test.cs
- Tests: helper/tests/Precheck.Core.Tests/Claim/CatalogRead.test.cs, helper/tests/Precheck.Core.Tests/Claim/ClaimMonth.test.cs, helper/tests/claim-read.dotnet.test.ts
- TDD: required — design.md 1절. 지금 시험 `BadPrescriptionCatalog`의 '모양 틀림 · 겹치는 다른 정의 → 멈춤' 줄과 `La`의 '이름 제어 문자 → 멈춤' 단언은 이 명세가 바꾼 동작이라 '건너뛰기' 시험(AC-10201.2·.3·.5)으로 옮기고, '빈 목록 → 멈춤'은 AC-10201.4로 남긴다. `ClaimMonth.test.cs` `BadCatalogSendsOnlyError`는 이름을 '처방 목록이 다 틀려 비면 E-BIT-READ-FAILED'(AC-10201.4)로 고치고, `!아클펜` 줄 · 바른 줄이 든 처방 목록으로 `claim.month`가 끝까지 돌아 `!아클펜`이 목록에 실리는 시험(AC-10201.1, 이번 사고 재현)을 더한다. 코드 · 이름은 가짜다.
- 차례: 1

## TASK-2: 도우미 기록 — claim.month 멈춘 단계
- REQ: REQ-10202
- AC: AC-10202.1, AC-10202.2, AC-10202.3
- Files: helper/src/Precheck.Core/Protocol/Errors.cs, helper/src/Precheck.Core/Bit/BitErrors.cs, helper/src/Precheck.Core/Claim/ClaimMonthPayload.cs, helper/src/Precheck.Core/Protocol/Dispatcher.cs, helper/src/Precheck.Core/Protocol/LogLine.cs, helper/src/Precheck.Helper/DiagnosticLog.cs, helper/src/Precheck.Helper/Program.cs, helper/tests/Precheck.Core.Tests/Protocol/LogLine.test.cs, helper/tests/Precheck.Core.Tests/Protocol/Dispatcher.test.cs, helper/tests/Precheck.Core.Tests/Claim/ClaimMonth.test.cs, helper/tests/revisit-helper.dotnet.test.ts
- Tests: helper/tests/Precheck.Core.Tests/Protocol/LogLine.test.cs, helper/tests/Precheck.Core.Tests/Protocol/Dispatcher.test.cs, helper/tests/Precheck.Core.Tests/Claim/ClaimMonth.test.cs, helper/tests/protocol.dotnet.test.ts, helper/tests/claim-read.dotnet.test.ts
- TDD: required — design.md 2절. ClaimMonth 시험은 가짜 비트(ClaimRig)에서 단계마다 SQL · 화면 하나를 실패시키고, `new Dispatcher(table, log, stepLog)`에 `BitCommands`를 붙여 기록 받은 (이름, 번호, 단계)와 웹 답(오류 번호 하나, 지금과 같음)을 본다. `revisit-helper.dotnet.test.ts`는 Program.cs 글 확인 한 줄만 바꾼다(net48 빌드라 끝 전체 시험에서 돈다).
- 차례: 2

## TASK-3: 웹 코드 글자 — 느낌표 받기
- REQ: REQ-10203
- AC: AC-10203.1, AC-10203.2, AC-10203.3, AC-10203.4
- Files: src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/phrases.test.ts, src/workers/precheck/learnJobs.ts, src/workers/precheck/learnJobs.test.ts, src/lib/precheck/dx/recommend.ts, src/lib/precheck/dx/recommend.test.ts, src/lib/precheck/memo/golden.test.ts, fixtures/precheck/golden/phrases-engine.json, scripts/precheck/golden/phrases.mjs, fixtures/precheck/golden/dx-check.json, scripts/precheck/golden/dx.mjs
- Tests: src/lib/precheck/memo/phrases.test.ts, src/workers/precheck/learnJobs.test.ts, src/lib/precheck/dx/recommend.test.ts, src/lib/precheck/memo/golden.test.ts
- TDD: required — design.md 3절. 오류 글은 AC-10203.1 글 그대로(한 글자도 같게). 골든 두 파일은 `knownDiffs` 한 줄씩만 더하고(스크립트 `KNOWN_DIFFS`와 같은 글), 기대 오류 글 · 거절 줄은 원본 그대로 둔다. `golden.test.ts`는 옛 CODEMAP 오류 글 한 쌍만 새 글로 바꿔 견준다.
- 차례: 3

## TASK-4: 도우미 0.18.2
- REQ: REQ-10204
- AC: AC-10204.1
- Files: helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/stats-rows.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs
- Tests: src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts
- TDD: required — design.md 4절. 판 번호 단언 · 그 시험 이름의 '0.18.1'만 '0.18.2'로(주석 속 0.18.1 동작 설명은 그대로). handshake.test.ts · protocol.test.ts의 LATEST 시험 이름에 AC-10204.1을 더한다. C# · dotnet 감싸개 시험은 끝 전체 시험에서 돈다.
- 차례: 4
