# list-sql-speed 작업

## TASK-1: 장기 미방문 · 마지막 내원 SQL 이음 힌트
- REQ: REQ-11201, REQ-11202
- AC: AC-11201.1, AC-11201.2, AC-11201.3, AC-11202.1, AC-11202.2, AC-11202.3
- Files: helper/src/Precheck.Core/Contact/ListSql.cs, helper/tests/Precheck.Core.Tests/Contact/Read/ListTargets.test.cs, helper/tests/Precheck.Core.Tests/Contact/Read/LastVisitTargets.test.cs, helper/tests/contact-read.dotnet.test.ts, helper/tests/lastvisit-read.dotnet.test.ts
- Tests: helper/tests/contact-read.dotnet.test.ts, helper/tests/lastvisit-read.dotnet.test.ts
- TDD: required — 힌트 세 자리(HASH · LOOP · LEFT HASH), 낱말을 되돌리면 운영 판(dda9a3b0) 글과 같음(운영 판 글은 시험에 글자로), 지금 SQL 글 시험의 기대 글을 새 낱말로, 가짜 DB 답 시험 그대로 통과. 새 C# 시험은 DisplayName이 AC-11201.1 · AC-11201.2 · AC-11202.1 · AC-11202.2로 시작하고 감싸개가 그 넷을 `expectAc`로 본다. AC-11201.3은 `contact-read.dotnet.test.ts`에 `it('AC-11201.3 …')`(안에서 `expectAc('AC-2801.3')`), AC-11202.3은 `lastvisit-read.dotnet.test.ts`에 `it('AC-11202.3 …')`(안에서 `expectAc('AC-9714.1')` · `expectAc('AC-9714.2')`) — 감싸개에 새 AC 여섯
- 차례: Phase 1

## TASK-2: 도우미 0.20.1 판 · System.Text.Json 10.0.16
- REQ: REQ-11203
- AC: AC-11203.1, AC-11203.2
- Files: helper/Directory.Build.props, helper/src/Precheck.Core/Precheck.Core.csproj, src/lib/bridge/versions.ts, src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts, helper/tests/stats-rows.dotnet.test.ts, helper/tests/Precheck.Core.Tests/Calendar/CalendarTargets.test.cs, helper/tests/Precheck.Core.Tests/Revenue/RevenueCommands.test.cs, helper/tests/Precheck.Core.Tests/Sheet/SheetCommands.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsExtra.test.cs, helper/tests/Precheck.Core.Tests/Stats/StatsReport.test.cs, helper/tests/Precheck.Core.Tests/Sunap/SunapTargets.test.cs
- Tests: src/lib/bridge/handshake.test.ts, src/lib/bridge/protocol.test.ts, helper/tests/build.test.ts, helper/tests/input-wiring.dotnet.test.ts
- TDD: required — 판 글자 시험(0.20.0 → 0.20.1, 0.20.0 판 커밋 773087b6이 고친 자리 그대로), `System.Text.Json` 판 10.0.16 시험(build.test.ts), 그 밖 판 상수 그대로. 판을 올리면 `src/lib/helperUpdate/latestFile.test.ts`(판 = LATEST_HELPER)는 TASK-3까지 RED다 — 퇴행이 아니다(helper.yml은 웹 시험을 돌리지 않아 태그 빌드를 막지 않음)
- 차례: Phase 2 (TASK-1 뒤). 끝나면 C# 시험 전체(net10) · net48 빌드가 NU1903 없이 돈다

## TASK-3: 사이트 새 판 알림 파일
- REQ: REQ-11203
- AC: AC-11203.3
- Files: public/helper-update/latest.json, src/lib/helperUpdate/latestFile.test.ts
- Tests: src/lib/helperUpdate/latestFile.test.ts
- TDD: required — TASK-2 뒤 `latestFile.test.ts`(판 = LATEST_HELPER)가 RED, 릴리스 `helper-v0.20.1`의 `precheck-helper-latest.json`을 그대로 옮기면 GREEN. AC-10811.2 판 시험 이름에 AC-11203.3을 더한다
- 차례: Phase 3 — 태그 `helper-v0.20.1`을 올려 GitHub Actions 릴리스가 끝난 뒤. 사이트 배포는 사용자가 "배포해"라고 할 때만

## Phase 4: 검사 · 검토 (코드 작업 아님)
- 도우미 새 판이라 ssk-finish-check '나)'(큰 고침): tsc · lint · build · 전체 시험 두 번 나눠 · C# 시험(net10) · guardrails · `sdd status` · 독립 검토 한 번
- 배포 뒤 의원 PC: 도우미가 0.20.1로 바뀐 뒤 장기 미방문 명단이 몇 초 안에 뜨는지, 리비짓 넣기가 끝까지 도는지
