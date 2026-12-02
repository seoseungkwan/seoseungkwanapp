# 작업 분할: 통계 '원장님별 진료'

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- Phase:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 차례: Phase 1(TASK-1 도우미 · TASK-2 셈, 파일이 겹치지 않아 함께) → Phase 2(TASK-3 Worker · TASK-4 화면, 함께) → 전체 검사·검토 한 번.
> 끝난 뒤(코드 작업 아님): 웹 배포는 사용자 "배포해", 도우미 0.17.0 판은 사용자 "판 만들어"(ssk-clinic-pc-files). **웹 배포를 먼저(또는 같은 날) 하고 그 뒤에 의원 PC에 0.17.0을 깐다**(옛 웹은 v6 답을 거절한다).

## TASK-1: 도우미 양 줄 · 답 v6 · 판 0.17.0
- Phase: 1
- REQ: REQ-9902
- AC: AC-9902.1, AC-9902.2, AC-9902.3
- Files: helper/src/Precheck.Core/Stats/StatsSql.cs, helper/src/Precheck.Core/Stats/StatsRows.cs, helper/src/Precheck.Core/Stats/StatsPayload.cs, helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Stats/StatsSql.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsRows.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs
- Tests: helper/tests/stats-rows.dotnet.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, src/lib/bridge/handshake.test.ts
- TDD: required — 가짜 DB로 양 줄 모양·반올림·null 칸 0, DoseRowsSql 글자를 시험이 못 박고 IsAllowed·Sections 수, v6 열쇠 차례(doses 맨 끝), v5 열쇠 값 그대로. 판 번호를 박은 시험은 0.17.0으로만 고친다

## TASK-2: 셈 함수와 보기 타입
- Phase: 1
- REQ: REQ-9901
- AC: AC-9901.1, AC-9901.2, AC-9901.3, AC-9901.4, AC-9901.5, AC-9901.6, AC-9901.7, AC-9901.8, AC-9901.9
- Files: src/lib/analytics/doctorRx.ts, src/lib/analytics/doctorRx.test.ts, src/types/stats.ts
- Tests: src/lib/analytics/doctorRx.test.ts
- TDD: required

## TASK-3: Worker v6 받기 · 세 칸 보기에 싣기
- Phase: 2
- REQ: REQ-9903
- AC: AC-9903.1, AC-9903.2, AC-9903.3
- Files: src/workers/stats/helperData.ts, src/workers/stats/helperData.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts
- Tests: src/workers/stats/helperData.test.ts, src/workers/stats/jobs.test.ts
- TDD: required

## TASK-4: 화면 '원장님별 진료' 칸
- Phase: 2
- REQ: REQ-9904
- AC: AC-9904.1, AC-9904.2, AC-9904.3, AC-9904.4, AC-9904.5, AC-9904.6, AC-9904.7, AC-9904.8, AC-9904.9
- Files: src/components/stats/sections/DoctorRxSection.tsx, src/components/stats/sections/DoctorBars.tsx, src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/StatsScreen.test.tsx, docs/UI_GUIDE.md
- Tests: src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: required — UI_GUIDE의 cat-1~cat-5 줄('쓰는 곳이 없다')을 '원장님별 진료 원장님 색'으로 고친다
