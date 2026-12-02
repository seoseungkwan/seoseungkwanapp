# 작업 분할: 통계 '원장님별 진료'

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- Phase:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 차례: Phase 1(TASK-1 도우미 · TASK-2 셈·타입 · TASK-3 저장, 파일이 겹치지 않아 함께) → Phase 2(TASK-4 Worker · TASK-5 화면, 함께) → 전체 검사·검토 한 번.
> 끝난 뒤(코드 작업 아님): 표 SQL은 사용자가 Supabase에 붙임(ssk-supabase-sql) → 웹 배포는 사용자 "배포해" → 도우미 0.17.0 판은 사용자 "판 만들어"(ssk-clinic-pc-files). **웹 배포를 먼저(또는 같은 날) 하고 그 뒤에 의원 PC에 0.17.0을 깐다**(옛 웹은 v6 답을 거절한다).

## TASK-1: 도우미 양 줄 · 답 v6 · 판 0.17.0
- Phase: 1
- REQ: REQ-9902
- AC: AC-9902.1, AC-9902.2, AC-9902.3
- Files: helper/src/Precheck.Core/Stats/StatsSql.cs, helper/src/Precheck.Core/Stats/StatsRows.cs, helper/src/Precheck.Core/Stats/StatsPayload.cs, helper/Directory.Build.props, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Stats/StatsSql.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsRows.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs, src/components/revisit/run/preview.test.ts, src/lib/bridge/protocol.test.ts
- Tests: helper/tests/stats-rows.dotnet.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts
- TDD: required — 가짜 DB로 양 줄 모양·반올림·null 칸 0, DoseRowsSql 글자를 시험이 못 박고 IsAllowed·Sections 수, v6 열쇠 차례(doses 맨 끝), v5 열쇠 값 그대로. 판 번호를 박은 시험은 0.17.0으로만 고친다

## TASK-2: 셈 함수와 보기 타입
- Phase: 1
- REQ: REQ-9901
- AC: AC-9901.1, AC-9901.2, AC-9901.3, AC-9901.4, AC-9901.5, AC-9901.6, AC-9901.7, AC-9901.8, AC-9901.9, AC-9901.10, AC-9901.11, AC-9901.12
- Files: src/lib/analytics/doctorRx.ts, src/lib/analytics/doctorRx.test.ts, src/types/stats.ts
- Tests: src/lib/analytics/doctorRx.test.ts
- TDD: required — `src/types/stats.ts`에는 design.md의 타입 전부와 `BitSectionsView` ready의 `doctorRx?: DoctorRxView`, `StatsSectionsRequest`의 `lines?: DoctorLines | null`까지 넣는다(Phase 2 두 일꾼이 이 타입을 쓴다)

## TASK-3: 만든 줄 저장 (표·저장 함수)
- Phase: 1
- REQ: REQ-9904
- AC: AC-9904.1, AC-9904.2, AC-9904.3, AC-9904.4
- Files: supabase/migrations/20261202100000_stats_doctor_lines.sql, supabase/statsDoctorLines.rls.test.ts, src/lib/storage/doctorLines.ts, src/lib/storage/doctorLines.test.ts, src/lib/payload/validate.ts, src/lib/payload/validate.test.ts, src/types/db.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts
- Tests: supabase/statsDoctorLines.rls.test.ts, src/lib/storage/doctorLines.test.ts, src/lib/payload/validate.test.ts, src/lib/errors.test.ts
- TDD: required — SQL은 Write로 쓰고 두 번 실행 시험을 둔다. `DoctorLine`·`DoctorLines` 타입은 TASK-2가 `src/types/stats.ts`에 두므로 이 작업은 저장 줄 타입(`StatsDoctorLineRow`, `SavedDoctorLine = { id, kind, name, codes }`)만 `src/types/db.ts`에 둔다

## TASK-4: Worker v6 받기 · 줄 실어 묻기 · 세 칸 보기에 싣기
- Phase: 2
- REQ: REQ-9903
- AC: AC-9903.1, AC-9903.2, AC-9903.3, AC-9903.4
- Files: src/workers/stats/helperData.ts, src/workers/stats/helperData.test.ts, src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts, src/workers/stats.worker.ts, src/workers/statsClient.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.ts
- Tests: src/workers/stats/helperData.test.ts, src/workers/stats/jobs.test.ts, src/workers/statsClient.test.ts
- TDD: required

## TASK-5: 화면 '원장님별 진료' 칸
- Phase: 2
- REQ: REQ-9905
- AC: AC-9905.1, AC-9905.2, AC-9905.3, AC-9905.4, AC-9905.5, AC-9905.6, AC-9905.7, AC-9905.8, AC-9905.9, AC-9905.10, AC-9905.11, AC-9905.12, AC-9905.13, AC-9905.14
- Files: src/components/stats/sections/DoctorRxSection.tsx, src/components/stats/sections/DoctorBars.tsx, src/components/stats/sections/DoctorLineEditor.tsx, src/components/stats/sections/useDoctorLines.ts, src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/sections/DoctorLineEditor.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, docs/UI_GUIDE.md
- Tests: src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/sections/DoctorLineEditor.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: required — `useStatsWorker().sections`의 새 인자 `lines`는 TASK-4가 더한다(design.md 그대로 쓰고 합칠 때 맞춘다). 저장 함수는 TASK-3의 `src/lib/storage/doctorLines.ts`를 쓴다. UI_GUIDE의 cat-1~cat-5 줄('쓰는 곳이 없다')을 '원장님별 진료 원장님 색'으로 고친다
