# 작업 분할: ERP 자동 마감 (erp-auto)

> 형식: `## TASK-n: 제목` 아래 `- Phase:`, `- AC:`, `- REQ:`, `- Files:`(수정 범위, glob 됨), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests에 적힌 경로만 고친다. TASK마다 일꾼 하나(각자 git worktree). **같은 Phase의 TASK끼리는 파일이 겹치지 않는다.** 다음 Phase는 앞 Phase를 합친 뒤 시작한다.
> 화면 글 · 자리 · 처음 값은 시안(`docs/mockups/erp-auto/index.html`)과 design.md 9절 그대로. 폰 모양은 없다. 시험 자료는 모두 지어낸 값. 시험 이름에 AC 번호를 넣는다. **웹앱 `src/`는 고치지 않는다**(보기 파일 만들기가 불러 읽기만).
> dotnet 시험은 `PATH="$HOME/.dotnet:$PATH"`. Phase 1의 C# TASK는 자기 시험 프로젝트를 `dotnet test <프로젝트>`로 바로 돌리고, vitest 감싸개(`runDotnet`의 `{ project }` 칸, TASK-1)는 Phase 1을 합친 뒤 초록이어야 한다.
>
> **1판**(2026-12-19 14:00까지 쓸 수 있는 판, 나란히 약 75분) = Phase 1 · 2. **2판**(나중) = Phase 3 · 4.
>
> | 판 | Phase | TASK | 하는 일 |
> |---|---|---|---|
> | 1판 | 1 | TASK-1 | 뼈대 · 계약 · 시간표 규칙: `ErpAuto.sln` · csproj · 설정/상태/기록/관 말/화면 상태 모양 · 오류 번호 · 순수 시간표 |
> | 1판 | 1 | TASK-2 | 의사랑 셈: 보기 파일(TS) + C# 엑셀 읽기(여섯 종류) + 칸 계획 · 쪽지 · 코드 설정 · 아래쪽 표 맞춰 보기 셈 |
> | 1판 | 1 | TASK-3 | ERP 저절로 채우기: `erp-fill` auto · 쪽지 한 번만 · `report:` · `FillScript` · `ErpWindow.Open(job, options)` |
> | 1판 | 1 | TASK-4 | 가짜 FStat + FStat 운전기: 보고서 1 ~ 6 · 저장 창 · 멈춤 규칙 · 한 번 클릭 줄 고르기 |
> | 1판 | 2 | TASK-5 | 일꾼 exe: 관 서버 · 상대 확인 · 받는 폴더 검사 · 읽고 바로 지움 · 아래쪽 표 맞춰 받기 · 덤프 막기 |
> | 1판 | 2 | TASK-6 | 트레이 화면: 설정 창 네 탭 · 코드 고르기 · 알림 · 기록 탭 + 화면 사진 |
> | 1판 | 2 | TASK-7 | 트레이 돌리기: 시간표 · 쉬기 · 일꾼 부르기 · ERP 창 · 받은 것 → 상태 · 기록 · 코드 목록 |
> | 1판 | 2 | TASK-8 | `설치.cmd` · 지우기 · 예약 작업 XML · 폴더 줄 · zip + 울타리 시험 · 문서 |
> | 1판 | 2 | TASK-14 | 기간 채우기: '지금 채우기'에 하루 / 기간 · 날마다 차례로 · 두 날 잇달아 못 하면 멈춤 · 알림 둘 · 기록 `기간 채우기 (k/n)` |
> | 2판 | 3 | TASK-9 | 스스로 새 판 · 제품 이름표 · CI(`erp-auto.yml`) · 서명 |
> | 2판 | 3 | TASK-10 | 코드 목록 30일 · 끝에서 끝 시험(같은 프로세스) |
> | 2판 | 4 (의원 PC 확인 뒤) | TASK-11 | 운전기 마무리: U4 · U6 · U13 |
> | 2판 | 4 (의원 PC 확인 뒤) | TASK-12 | 엑셀 꼴 · ERP 병원 해시 · 창 닫기 · 잠김(U7 ~ U12) |
>
> - 1판 마무리(TASK-8 뒤): 도우미 C#을 고쳤으므로 **도우미 전체 시험**(`dotnet test helper/Precheck.sln` · `dotnet test helper/ErpAuto.sln` + `npx vitest run helper/tests erp-fill src/guardrails.test.ts` + `tsc --noEmit` · `npm run lint` · `npm run build`) → **화면 사진** 아홉 상태를 시안과 나란히(design.md 11절) → **독립 검토 한 번** → zip을 의원 PC로(ssk-clinic-pc-files) → 하루치 [지금 채우기] 확인(AC-17020.5) → 켜기
> - 1판은 새 판을 새 zip으로만 깐다. 트레이에 HTTP 코드가 없다(네트워크는 브라우저의 ERP 사이트뿐). 켜기 처음 값은 꺼짐이고 첫 [지금 채우기] 뒤에만 켤 수 있다
> - 사이트 배포 · SQL 없음(웹 안 바뀜)

## TASK-1: 뼈대 · 계약 · 시간표 규칙
- Phase: 1
- AC: AC-17001.1, AC-17001.2, AC-17001.4, AC-17002.1, AC-17002.2, AC-17002.5, AC-17002.6, AC-17003.1, AC-17003.2, AC-17003.7, AC-17007.1, AC-17007.2, AC-17007.3, AC-17007.4, AC-17007.5, AC-17008.1, AC-17008.2, AC-17008.3, AC-17008.4, AC-17008.5, AC-17009.1, AC-17009.2, AC-17009.3, AC-17009.4, AC-17009.5, AC-17017.3
- REQ: REQ-17001, REQ-17002, REQ-17003, REQ-17007, REQ-17008, REQ-17009, REQ-17017
- Files: helper/ErpAuto.sln, helper/ErpAuto.props, helper/src/ErpAuto.Core/**, helper/src/ErpAuto.Agent/ErpAuto.Agent.csproj, helper/src/ErpAuto.Agent/Program.cs, helper/src/ErpAuto.Tray/ErpAuto.Tray.csproj, helper/src/ErpAuto.Tray/Program.cs, helper/tests/ErpAuto.Core.Tests/**, helper/tests/ErpAuto.Windows.Tests/ErpAuto.Windows.Tests.csproj, helper/tests/runDotnet.ts, helper/tests/erp-auto-core.dotnet.test.ts
- Tests: helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/closing.dotnet.test.ts
- TDD: required
- 메모: `ErpAuto.Core`(netstandard2.0, **다른 ErpAuto · Precheck 프로젝트를 참조하지 않음**)에 design.md 3 · 4 · 9 · 10절 모양: 설정(`firstNowDone` 관문 포함) · 상태(`autoOnSince` · `firstNowDone` · `erpHospitalHash`) · 기록 줄 · 관 말(`AgentMessages` · `PipeLine.Read(stream, max)`, `files[].read`는 원 JSON — 트레이가 TASK-2 `UisRead.FromJson`으로 다시 봄) · `TrayState`/`UiCommand` · `ITrayView` · `ITrayRun` · 오류 번호 · `Ymd`(고정 UTC+9). `Schedule/`에 7절 순수 규칙(가짜 시계, 사람 회차는 입력으로 안 멈춤, 잠김 → 시작 안 함). `ErpAuto.Tray/Program.cs`는 어셈블리에서 `ITrayView` · `ITrayRun` 구현을 찾아 잇기만 한다(TASK-6 · 7이 서로 몰라도 되게). Agent · Tray · Windows.Tests csproj는 ProjectReference(`ErpAuto.Uis` · `ErpAuto.Fstat` · `Precheck.Core` · `Precheck.Windows`)까지 여기서 정한다(이 TASK 시험은 그 둘을 빌드하지 않음). `ErpAuto.sln`은 ErpAuto 프로젝트 전부 + 참조하는 도우미 둘. `runDotnet`에 `{ project }` 칸(처음 값 지금 것). `Precheck.sln` · `helper.yml`은 고치지 않는다.

## TASK-2: 의사랑 셈 (보기 파일 · 읽기 · 칸 · 쪽지 · 맞춰 보기)
- Phase: 1
- AC: AC-17002.3, AC-17004.1, AC-17004.2, AC-17004.3, AC-17004.4, AC-17004.5, AC-17004.6, AC-17005.1, AC-17005.2, AC-17005.3, AC-17005.4, AC-17006.1, AC-17006.2, AC-17006.3, AC-17006.4, AC-17015.4, AC-17022.1, AC-17022.4, AC-17022.7
- REQ: REQ-17004, REQ-17005, REQ-17006, REQ-17015, REQ-17022
- Files: helper/tests/erp-auto/**, helper/tests/erp-auto-vectors.test.ts, helper/src/ErpAuto.Uis/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/erp-auto-uis.dotnet.test.ts
- Tests: helper/tests/erp-auto-vectors.test.ts, helper/tests/erp-auto-uis.dotnet.test.ts
- TDD: required
- 메모: `ErpAuto.Uis`(netstandard2.0, 참조 없음)가 웹 칸 이름 그대로의 `ErpUisRead`(여섯 종류) · `ErpUisFile` · `UisDay` · `PlannedCell` · `UisErpSettings`를 갖는다. 읽기 = 웹 `readErpFile` · `settleErpFiles`(꼴 넷 앞 바이트로 고르기), 셈 = `uisDays` · `uisCells` · `uisWarnings` · `buildUisList` · `jobOf` → `UisJob.Of(reads, settings, id, madeAt)`(채울 날 없으면 null), `readUisSettings` · `etcProblems` · `cleanCode` · `uisCodes`. **맞춰 보기 셈** `TwoGridMatch.Visits(visits, visitPatients, day)`(rows · fresh · 날) · `TwoGridMatch.Rsv(rsv, rsvPatients, day)`(total · visited · `rsvSpanOf` 하루). 보기 파일 design.md 5절 + `uis-match.json`(맞음 · 일부 줄 · 날 다름, 예약 한 경우 포함) · 빈 날(공휴일). 시험 프로젝트는 쪽지 검사에만 `Precheck.Core`를 참조. `ErpAuto.props`가 있으면 불러 쓴다(`Condition="Exists"`).

## TASK-3: ERP 저절로 채우기
- Phase: 1
- AC: AC-17013.1, AC-17013.2, AC-17013.3, AC-17013.4, AC-17013.7, AC-17013.9, AC-17021.3
- REQ: REQ-17013, REQ-17021
- Files: erp-fill/**, helper/src/Precheck.Core/Erp/erp-fill.js, helper/src/Precheck.Core/Erp/FillScript.cs, helper/src/Precheck.Core/Erp/ErpWindow.cs, helper/src/Precheck.Core/Erp/ErpReport.cs, helper/tests/Precheck.Core.Tests/Erp/**, helper/tests/erp-window.dotnet.test.ts
- Tests: erp-fill/src/auto.test.ts, erp-fill/src/main.test.ts, erp-fill/src/fill.test.ts, erp-fill/src/range.test.ts, erp-fill/src/rangeView.test.ts, scripts/buildErpFill.test.ts, helper/tests/erp-window.dotnet.test.ts, src/guardrails.test.ts
- TDD: required
- 메모: design.md 8절. 옵션 없는 길은 지금 글자 그대로(도우미 시험이 증명). auto: 쪽지 한 번만(`report:` 뒤 `drop`, 쪽 안 기억으로 같은 쪽지 다시 안 함 — 시험 "같은 쪽지로 둘째 쪽이 열려도 아무것도 안 함"), `lost`면 `report:{s:"elsewhere"}`, `why`는 정해 둔 목록, `skipConfirmed`면 채우기 바로 전 다시 읽기, auto 판 글, `bringToFront` 안 부름, `Reported`에서 스크립트 지움. CDP 이름 11개 그대로.

## TASK-4: 가짜 FStat + FStat 운전기
- Phase: 1
- AC: AC-17011.1, AC-17011.2, AC-17011.3, AC-17011.4, AC-17011.5, AC-17011.6, AC-17011.7, AC-17011.8, AC-17011.9, AC-17011.10, AC-17011.11, AC-17011.12, AC-17011.13, AC-17022.2, AC-17022.5
- REQ: REQ-17011, REQ-17022
- Files: helper/src/ErpAuto.Fstat/**, helper/tests/FakeFStat/**, helper/tests/ErpAuto.Fstat.Tests/**, helper/tests/erp-auto-fstat.dotnet.test.ts
- Tests: helper/tests/erp-auto-fstat.dotnet.test.ts
- TDD: required
- 메모: design.md 6절 표 · 차례(따라 보기 1.1 사실). `ErpAuto.Fstat`(net48, FlaUI만 참조)가 `IFstatDriver`를 갖는다. 가짜 FStat은 `frmTwoGrid` · `frmThreeGrid` · 미끼 `frmOneGrid`(`일별수입통계`) · `frmSearch` · 저장 창(id 1001 미리 든 이름 · 다운로드 처음 폴더) · 첫 위 줄 자동 선택 · 줄 한 번 클릭으로 아래 표 바뀜(시험 길: 처음부터 맞음 · 둘째 클릭에 맞음 · 끝내 안 맞음 · 일부 줄)을 갖춘다. 클릭은 `SendInput` 한 번(두 번 누르기 금지), 커서 되돌림, `LastInputAt` 알림. 보고서 1의 `btnExcel2`는 부르지 않는다(시험 + 글자).

## TASK-5: 일꾼 exe
- Phase: 2
- AC: AC-17003.3, AC-17003.4, AC-17003.6, AC-17003.8, AC-17010.3, AC-17012.1, AC-17012.2, AC-17012.3, AC-17012.4, AC-17012.5, AC-17019.5, AC-17021.5, AC-17022.3, AC-17022.6
- REQ: REQ-17003, REQ-17010, REQ-17012, REQ-17019, REQ-17021, REQ-17022
- Files: helper/src/ErpAuto.Agent/**, helper/tests/ErpAuto.Windows.Tests/Agent/**, helper/tests/erp-auto-agent.dotnet.test.ts
- Tests: helper/tests/erp-auto-agent.dotnet.test.ts
- TDD: required
- 메모: 명령 `check` · `export` · `codes`(1판: 어제 하루 보고서 2) · `cancel`, `update`는 `E-AUTO-PIPE-BAD`. 관 `FIRST_PIPE_INSTANCE` · 손님 하나 · 상대 exe 확인. 받는 폴더 칸마다 다시 지점 · 주인 · Users 쓰기 검사(`E-AUTO-FOLDER`), 지울 때 다시 지점 안 따라감, 파일은 읽은 바로 뒤 지움(맞지 않은 아래 표 파일도). 맞춰 받기: 위 표 → 아래 표 → `TwoGridMatch`(TASK-2) → 아니면 운전기 클릭 다섯 번까지 → 끝내 안 맞으면 그 보고서 빼고 `missing`. 관 끊김 = `cancel`. `WerAddExcludedApplication` · `SetErrorMode` · `SetDefaultDllDirectories` · 프로파일러 환경 변수면 끝남. 폴더 권한 시험은 SDDL 글 견주기 + 내 권한 임시 폴더(같은 프로세스 생성자로 바꿔 넣기, exe 깃발 없음). 가짜 운전기 + 가짜 FStat으로 맞춰 받기 네 길 · 예약 한 길.

## TASK-6: 트레이 화면
- Phase: 2
- AC: AC-17002.4, AC-17014.1, AC-17014.2, AC-17014.3, AC-17014.4, AC-17014.5, AC-17014.6, AC-17015.1, AC-17015.3, AC-17015.5, AC-17015.6, AC-17016.1, AC-17016.2, AC-17016.3, AC-17016.4, AC-17016.5, AC-17017.1, AC-17017.2, AC-17017.4
- REQ: REQ-17002, REQ-17014, REQ-17015, REQ-17016, REQ-17017
- Files: helper/src/ErpAuto.Tray/Ui/**, helper/tests/ErpAuto.Windows.Tests/TrayUi/**, helper/tests/erp-auto-tray-ui.dotnet.test.ts
- Tests: helper/tests/erp-auto-tray-ui.dotnet.test.ts
- TDD: required
- 메모: 시안 네 탭(자동 채우기 · 코드 설정 · ERP 연결 · 기록) · 코드 고르기 · 알림 넷(기다림 · 채우는 중 · 다 채움 · 못 함) 글 · 단추 그대로, 9절 글 표 · 10절 '자세히'. `ITrayView` 구현(`TrayState`만 받아 그림 → `UiCommand`만 냄). 판 글 `판 1.0.0 · 새 판은 새 zip으로 깔아요`. 화면 사진 `ShotTests`(`ERP_AUTO_SHOTS`).

## TASK-7: 트레이 돌리기
- Phase: 2
- AC: AC-17003.5, AC-17010.1, AC-17010.2, AC-17013.5, AC-17013.6, AC-17013.8, AC-17015.2, AC-17019.3, AC-17020.2, AC-17020.5
- REQ: REQ-17003, REQ-17010, REQ-17013, REQ-17015, REQ-17019, REQ-17020
- Files: helper/src/ErpAuto.Tray/Run/**, helper/tests/ErpAuto.Windows.Tests/TrayRun/**, helper/tests/erp-auto-tray-run.dotnet.test.ts
- Tests: helper/tests/erp-auto-tray-run.dotnet.test.ts
- TDD: required
- 메모: `ITrayRun` 구현. TASK-1 시간표 규칙으로 돌림 · `GetLastInputInfo` · 잠김 · `SetThreadExecutionState`, 일꾼은 예약 작업 `ErpAuto Agent`로 부름(UAC 없음) · 관 주인 BA 확인, 읽기 → `UisJob.Of` → `ErpWindow.Open(job, auto)` · 최소화(`SW_SHOWMINNOACTIVE`) → design.md 8절 받은 것 → 상태 표 → 다시 하기 · 놓친 날 · 기록. ERP 상태 = 마지막 `report` + `Target.getTargets`. `codes.json`은 회차마다 받은 보고서 2로 날짜마다 채우고 최근 30일을 `uisCodes`로 묶음. AC-17020.5는 1판 zip을 깐 뒤 의원 PC에서 사람이 확인(시험 없음, 기록만).

## TASK-8: 설치 · zip · 울타리 · 문서
- Phase: 2
- AC: AC-17019.1, AC-17019.2, AC-17019.4, AC-17021.1, AC-17021.2, AC-17021.4
- REQ: REQ-17019, REQ-17021
- Files: helper/install-erp-auto/**, helper/tests/erp-auto-install.test.ts, helper/tests/erp-auto-guard.test.ts, docs/ARCHITECTURE.md, docs/mockups/erp-auto/notes.md
- Tests: helper/tests/erp-auto-install.test.ts, helper/tests/erp-auto-guard.test.ts, src/guardrails.test.ts
- TDD: required
- 메모: `설치.cmd`(UAC 한 번) → `install.ps1`: 앱 폴더 복사 · 예약 작업 둘(XML: 폴더 `\Seoseungkwan\` · SDDL · Tray PT0S · Agent PT2H · IgnoreNew · 배터리 깃발 false) · `%ProgramData%\Seoseungkwan\ErpAuto\out` 줄 만들거나 다시 맞추기(주인 BA · 물려받기 끊음 · SY/BA · Users는 맨 위 읽기만) · WER 빼기 두 키. `uninstall.ps1`. `make-zip.ps1`이 이 PC에서 `erp-auto-1.0.0.zip`(서명 없음)을 만든다. 시험은 XML · SDDL · 레지스트리 줄을 글자로 본다. 울타리: 트레이 HTTP 없음 · 비밀번호 · 로그인 칸 없음 · 의사랑 쓰기 · 레지스트리 쓰기 없음(설치 스크립트 WER 줄만) · 일꾼이 `Precheck.Core.dll`을 싣지 않음 · CLAUDE.md · ADR-093 줄 있음.

## TASK-13: 의원 PC 첫 돌림 고침 (1판, 2026-12-19)
- Phase: 2
- AC: AC-17011.4, AC-17011.5, AC-17011.7, AC-17011.8, AC-17011.10, AC-17011.13, AC-17011.14, AC-17014.4, AC-17016.2, AC-17017.2, AC-17015.2, AC-17009.6, AC-17003.3
- REQ: REQ-17011, REQ-17014, REQ-17017
- Files: helper/src/ErpAuto.Core/Contracts/AutoErrors.cs, helper/src/ErpAuto.Core/Contracts/AgentMessages.cs, helper/src/ErpAuto.Core/Contracts/PipeLine.cs, helper/src/ErpAuto.Agent/ExportRun.cs, helper/src/ErpAuto.Agent/AgentSession.cs, helper/tests/erp-auto-agent.dotnet.test.ts, helper/src/ErpAuto.Fstat/**, helper/tests/ErpAuto.Fstat.Tests/**, helper/tests/FakeFStat/**, helper/tests/erp-auto-fstat.dotnet.test.ts, helper/src/ErpAuto.Tray/Run/**, helper/src/ErpAuto.Tray/Ui/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/erp-auto-fixes.dotnet.test.ts
- Tests: helper/tests/erp-auto-fixes.dotnet.test.ts, helper/tests/erp-auto-fstat.dotnet.test.ts, helper/tests/erp-auto-agent.dotnet.test.ts
- TDD: required
- 메모: 마지막 독립 검토 고침(12-19 14:40)도 이 TASK다 — 운전기(조건 칸 창 말 · SendMessageTimeout · 늦은 창 닫기 · 모르는 창 여럿 · 보고서 창 한 번 보기 · 엑셀 단추 수 · 줄 클릭 다시 보기 · 아니요 주인 · Guard 예외)는 Fstat 시험(`helper/tests/erp-auto-fstat.dotnet.test.ts`), 트레이(비동기 관 · [멈추기] 굳지 않음 · 5 · 6 단계 번호 기록)는 이 TASK 시험. 의원 PC에서 사용자가 기다리는 동안 먼저 고친 것(단계 번호 · 백업 번호 · [다시 하기] = 지금 채우기 · [ERP 창 열기] 주소 · [멈추기] 2분 뒤 관 끊기 · 트레이 일 고리 예외 · 켠 요일 색)에 시험을 붙인다. 시험이 먼저가 아니었던 것은 사용자에게 알렸다

## TASK-14: 기간 채우기 (1판, 2026-12-19)
- Phase: 2
- AC: AC-17023.1, AC-17023.2, AC-17023.3, AC-17023.4, AC-17023.5, AC-17023.6, AC-17014.2, AC-17009.3, AC-17002.6, AC-17013.4, AC-17016.2
- REQ: REQ-17023, REQ-17014
- Files: helper/src/ErpAuto.Core/Contracts/State.cs, helper/src/ErpAuto.Core/Contracts/Tray.cs, helper/src/ErpAuto.Core/Contracts/LogLine.cs, helper/src/ErpAuto.Core/Schedule/ScheduleRules.cs, helper/tests/erp-auto-core.dotnet.test.ts, helper/src/ErpAuto.Tray/Run/**, helper/src/ErpAuto.Tray/Ui/**, helper/tests/ErpAuto.Windows.Tests/TrayRun/**, helper/tests/ErpAuto.Windows.Tests/TrayUi/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts, docs/mockups/erp-auto/**
- Tests: helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts, helper/tests/erp-auto-core.dotnet.test.ts
- TDD: required
- 메모: 시안 `docs/mockups/erp-auto/range.html`(승인 12-19 "ㅇㅋ"). 한 날은 [지금 채우기]와 같은 길이라 일꾼 · 운전기는 고치지 않는다. TASK-13 트레이 고침 뒤에 한다(같은 `RunEngine.cs`)

## TASK-15: 의원 PC 날짜 칸 · 작게 내려간 창 · 저장 단계 고침 (판 1.0.1, 2026-12-21)
- Phase: 2
- AC: AC-17001.2, AC-17003.3, AC-17011.5, AC-17011.6, AC-17011.7, AC-17011.10, AC-17011.14, AC-17011.15, AC-17011.16, AC-17011.17, AC-17011.18, AC-17012.2, AC-17012.3, AC-17012.6, AC-17014.4, AC-17015.2, AC-17015.7, AC-17015.8, AC-17019.1, AC-17023.3, AC-17023.5
- REQ: REQ-17001, REQ-17003, REQ-17011, REQ-17012, REQ-17014, REQ-17015, REQ-17019, REQ-17023
- Files: helper/src/ErpAuto.Fstat/**, helper/src/ErpAuto.Agent/**, helper/src/ErpAuto.Core/Contracts/AutoErrors.cs, helper/src/ErpAuto.Core/Contracts/AgentMessages.cs, helper/src/ErpAuto.Core/Contracts/Tray.cs, helper/src/ErpAuto.Tray/Run/RunEngine.cs, helper/tests/erp-auto-agent.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts, docs/ARCHITECTURE.md, docs/ADR.md, helper/src/ErpAuto.Tray/Ui/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/erp-auto-fixes.dotnet.test.ts, helper/tests/ErpAuto.Fstat.Tests/**, helper/tests/FakeFStat/**, helper/tests/erp-auto-fstat.dotnet.test.ts, helper/ErpAuto.props, helper/install-erp-auto/make-zip.ps1, helper/install-erp-auto/README.md, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-install.test.ts, helper/tests/ErpAuto.Core.Tests/**, helper/src/ErpAuto.Tray/Run/Windows.cs
- Tests: helper/tests/erp-auto-fstat.dotnet.test.ts, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-install.test.ts, helper/tests/erp-auto-fixes.dotnet.test.ts, helper/tests/erp-auto-agent.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts
- TDD: required
- 메모: design.md 6-3절. 가짜 FStat에 의원 PC와 같은 두 상태(`--dtp-no-value` · `--minimized`)를 먼저 넣어 같은 번호 · 같은 단계로 실패하는 것을 보고 고친다. 덮어 깔면 설정은 그대로다. 6-4절(점검 2 결과)은 사용자 지시로 가짜 FStat을 돌리지 않고, 날짜 넣기 셈(`DateTyper`)과 창 종류 거르기(`FstatNames.IsDecoration`)를 창 없는 시험(`Agent/DateTyping.test.cs`)으로 보고 의원 PC 점검 3으로 확인한다

## TASK-16: 바탕화면 아이콘 · 설치 창 · 드문 문제 고침 (판 1.0.2 · 1.0.3, 2026-12-21)
- Phase: 2
- AC: AC-17001.2, AC-17003.3, AC-17010.1, AC-17011.6, AC-17011.7, AC-17011.10, AC-17011.16, AC-17012.6, AC-17019.1, AC-17019.6, AC-17019.7, AC-17019.8, AC-17019.9
- REQ: REQ-17001, REQ-17003, REQ-17010, REQ-17011, REQ-17012, REQ-17019
- Files: helper/src/ErpAuto.Fstat/**, helper/src/ErpAuto.Agent/**, helper/src/ErpAuto.Core/Contracts/**, helper/src/ErpAuto.Tray/**, helper/install-erp-auto/**, helper/ErpAuto.props, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/erp-auto-install.test.ts, helper/tests/erp-auto-core.dotnet.test.ts
- Tests: helper/tests/erp-auto-install.test.ts, helper/tests/erp-auto-agent.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts, helper/tests/erp-auto-core.dotnet.test.ts
- TDD: required
- 메모: 가짜 FStat은 돌리지 않는다(사용자 지시). 운전기 소스 차례는 erp-auto-install.test.ts가 글로 본다

## TASK-17: 의사랑 코드 전부 가져오기 · 엑셀에서 불러오기 (판 1.0.3, 2026-12-21)
- Phase: 2
- AC: AC-17003.1, AC-17003.3, AC-17011.8, AC-17014.4, AC-17015.1, AC-17021.2, AC-17023.3, AC-17015.9, AC-17015.10, AC-17015.11, AC-17015.12, AC-17015.13, AC-17015.14, AC-17015.15, AC-17005.5, AC-17016.3
- REQ: REQ-17003, REQ-17005, REQ-17011, REQ-17014, REQ-17015, REQ-17016, REQ-17021, REQ-17023
- Files: helper/src/ErpAuto.Fstat/**, helper/src/ErpAuto.Agent/**, helper/src/ErpAuto.Core/Contracts/**, helper/src/ErpAuto.Uis/**, helper/src/ErpAuto.Tray/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/erp-auto-install.test.ts, docs/mockups/erp-auto/**, docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md
- Tests: helper/tests/erp-auto-agent.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts, helper/tests/erp-auto-uis.dotnet.test.ts, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-install.test.ts
- TDD: required
- 메모: 가짜 FStat은 돌리지 않는다(사용자 지시). 화면(단추 · 알림 줄)은 시안 codes-all.html 승인 뒤에만. 진짜 의사랑 확인은 의원 PC에서

## TASK-18: 같이 있으면 세지 않을 처방 — 셈 · 끊긴 코드 · 총투여량 못 읽음 (판 1.0.3, 2026-12-21)
- Phase: 2
- AC: AC-17002.3, AC-17004.7, AC-17005.6, AC-17016.3, AC-17024.3, AC-17024.5, AC-17024.8, AC-17024.9, AC-17024.10
- REQ: REQ-17002, REQ-17004, REQ-17005, REQ-17016, REQ-17024
- Files: helper/src/ErpAuto.Uis/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/erp-auto/**
- Tests: helper/tests/erp-auto-uis.dotnet.test.ts
- TDD: required

## TASK-19: 같이 있으면 세지 않을 처방 — 줄 누르기 · 환자 줄 표 · 관 (판 1.0.3, 2026-12-21)
- Phase: 2
- AC: AC-17003.7, AC-17009.4, AC-17011.11, AC-17011.16, AC-17024.4, AC-17024.6, AC-17024.7, AC-17024.11, AC-17024.12, AC-17024.13
- REQ: REQ-17003, REQ-17009, REQ-17011, REQ-17024
- Files: helper/src/ErpAuto.Fstat/**, helper/src/ErpAuto.Agent/**, helper/src/ErpAuto.Core/Contracts/**, helper/src/ErpAuto.Tray/Run/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/ErpAuto.Fstat.Tests/**
- Tests: helper/tests/erp-auto-agent.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-core.dotnet.test.ts
- TDD: required
- 메모: 가짜 FStat은 돌리지 않는다(사용자 지시). 화면 자리 셈과 차례는 가짜 운전기(`IFstatDriver`)로 시험하고, 진짜 누르기는 점검 4와 같은 코드로 의원 PC에서 확인한다

## TASK-20: 같이 있으면 세지 않을 처방 — 설정 화면 (판 1.0.3, 2026-12-21)
- Phase: 2
- AC: AC-17024.1, AC-17024.2, AC-17004.7
- REQ: REQ-17004, REQ-17024
- Files: helper/src/ErpAuto.Tray/Ui/**, helper/src/ErpAuto.Tray/Run/CodesFile.cs, helper/tests/ErpAuto.Windows.Tests/**, helper/install-erp-auto/README.md, docs/ADR.md, CLAUDE.md
- Tests: helper/tests/erp-auto-tray-ui.dotnet.test.ts
- TDD: required
- 메모: 화면은 시안 codes-rules.html ② ③ 그대로

## TASK-21: 예약환자통계 덜 받기 · 차트번호 없는 예약 (판 1.0.4, 2026-12-21)
- Phase: 2
- AC: AC-17001.2, AC-17019.1, AC-17022.8, AC-17022.9, AC-17022.10
- REQ: REQ-17001, REQ-17019, REQ-17022
- Files: helper/src/ErpAuto.Uis/**, helper/src/ErpAuto.Agent/ExportRun.cs, helper/src/ErpAuto.Fstat/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Core.Tests/**, helper/ErpAuto.props, helper/install-erp-auto/**, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-install.test.ts
- Tests: helper/tests/erp-auto-uis.dotnet.test.ts, helper/tests/erp-auto-agent.dotnet.test.ts
- TDD: required
- 메모: 가짜 FStat은 돌리지 않는다(사용자 지시). 화면은 바뀌지 않는다

## TASK-22: 치료별 신환 · 재진과 신환주사 (판 1.0.4, 2026-12-21)
- Phase: 2
- AC: AC-17016.3, AC-17022.9, AC-17022.10, AC-17023.5, AC-17025.1, AC-17025.2, AC-17025.3, AC-17025.4, AC-17025.5, AC-17025.6, AC-17025.7, AC-17025.8, AC-17025.9
- REQ: REQ-17016, REQ-17022, REQ-17023, REQ-17025
- Files: helper/src/ErpAuto.Uis/**, helper/src/ErpAuto.Core/Contracts/**, helper/src/ErpAuto.Agent/**, helper/src/ErpAuto.Tray/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Core.Tests/**, helper/install-erp-auto/README.md, docs/ADR.md, CLAUDE.md, docs/mockups/erp-auto/**
- Tests: helper/tests/erp-auto-uis.dotnet.test.ts, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-agent.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts
- TDD: required
- 메모: TASK-21 검토에서 나온 고침(차트번호 없는 예약 줄 고르기 · 위쪽 표 다시 받기 실패)도 여기서 한다. 가짜 FStat은 돌리지 않는다(사용자 지시). 새 칸 · 단추는 없고 설명 글만 사실에 맞춘다

## TASK-23: 기타 줄 이름 칸 (판 1.0.4, 2026-12-21)
- Phase: 2
- AC: AC-17015.4
- REQ: REQ-17015
- Files: helper/src/ErpAuto.Tray/**, helper/tests/ErpAuto.Windows.Tests/**, helper/install-erp-auto/README.md
- Tests: helper/tests/erp-auto-tray-ui.dotnet.test.ts
- TDD: required
- 메모: 승인된 시안(`index.html` 코드 설정)의 `기타1 · 영양주사` 칸이 글자로만 만들어져 있었다. 검사 글은 `UisSettings.Problems` 그대로 쓴다

## TASK-24: 진료 중인 날 같은 표만 되풀이해 받던 것 (판 1.0.5, 2026-12-21)
- Phase: 2
- AC: AC-17001.2, AC-17003.4, AC-17016.2, AC-17017.5, AC-17024.14
- REQ: REQ-17001, REQ-17003, REQ-17016, REQ-17017, REQ-17024
- Files: helper/src/ErpAuto.Agent/**, helper/src/ErpAuto.Core/**, helper/src/ErpAuto.Tray/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-install.test.ts, helper/install-erp-auto/**, helper/ErpAuto.props
- Tests: helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-agent.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts, helper/tests/erp-auto-tray-ui.dotnet.test.ts
- TDD: required
- 메모: 의원 PC 1.0.4에서 진료 중인 날(12-21) 채우기가 1/6에 머물며 아래 왼쪽 표만 되풀이해 받음. 이 PC 흉내에서 볼 줄 12개가 모두 바뀌면 왼쪽 표를 108번 받음(안 바뀌면 15번). 진행 글은 시안의 `3/6 + 이름` 자리 그대로다

## TASK-25: 앱 폴더를 누가 열어 두어도 위에 설치하기 (다음 판, 2026-12-21)
- Phase: 2
- AC: AC-17019.10
- REQ: REQ-17019
- Files: helper/install-erp-auto/**, helper/tests/erp-auto-install.test.ts
- Tests: helper/tests/erp-auto-install.test.ts
- TDD: required
- 메모: 이 PC에서 일하는 폴더가 app인 프로그램을 켜 두고 `Remove-Item -Recurse`를 하면 같은 글로 실패하고 안의 파일은 이미 다 지워진 것을 확인. 그 폴더를 비우고 새 파일을 쓰는 것은 된다

## TASK-26: 의사랑 파일을 올린 날 ERP가 줄 이름을 바꿔 멈추던 것 (판 1.0.6, 2026-12-21)
- Phase: 2
- AC: AC-17001.2, AC-17013.10, AC-17013.11, AC-17013.12, AC-17013.13, AC-17013.14
- REQ: REQ-17001, REQ-17013
- Files: erp-fill/**, helper/src/Precheck.Core/Erp/erp-fill.js, helper/src/Precheck.Core/Erp/ErpReport.cs, helper/tests/Precheck.Core.Tests/Erp/ErpReport.test.cs, helper/src/ErpAuto.Core/**, helper/src/ErpAuto.Tray/**, helper/ErpAuto.props, helper/install-erp-auto/**, helper/tests/ErpAuto.Windows.Tests/**, helper/tests/ErpAuto.Core.Tests/**, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-install.test.ts
- Tests: erp-fill/src/auto.test.ts, erp-fill/src/fill.test.ts, helper/tests/erp-auto-core.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts
- TDD: required
- 메모: 의원 PC에서 `ERP 화면이 막혀 채우지 못했어요` 네 번. ERP 창 사진에 '의사랑 수입통계 원본' 칸 → ERP 공개 화면 파일(12-09)에서 `RETURN_PATIENT`의 자동 값이 의사랑 파일이면 줄 이름이 `재진(원본 합계)`인 것을 확인. 독립 검토에서 나온 셋(저장 실패한 날이 건너뜀으로 끝남 · 기타 줄 하나로 하루가 막힘 · 직원 크롬 창까지 내림)도 같이 고침

## TASK-9: 스스로 새 판 · CI · 서명
- Phase: 3
- AC: AC-17001.3, AC-17018.1, AC-17018.2, AC-17018.3, AC-17018.4, AC-17021.1
- REQ: REQ-17001, REQ-17018, REQ-17021
- Files: helper/src/Precheck.Core/Update/**, helper/src/Precheck.Windows/Update/**, helper/src/ErpAuto.Core/Update/**, helper/src/ErpAuto.Agent/Update/**, helper/src/ErpAuto.Tray/Run/Update/**, helper/tests/Precheck.Core.Tests/Update/**, helper/tests/ErpAuto.Windows.Tests/Update/**, helper/tests/erp-auto-update.dotnet.test.ts, helper/tests/erp-auto-build.test.ts, .github/workflows/erp-auto.yml
- Tests: helper/tests/erp-auto-update.dotnet.test.ts, helper/tests/erp-auto-build.test.ts, helper/tests/helper-update.dotnet.test.ts
- TDD: required
- 메모: 제품 이름표 `UpdateProduct`(도우미 값 그대로). `update {version, sha256, sig, zip}` · zip 안 `ErpAutoAgent.exe` 판 · 새것만(`E-AUTO-UPDATE-OLD` · `-PRODUCT` · `-BAD`) · 트레이 끝남 기다림 · 이름 바꾸기 · `ReadySignal` 30초 · 되돌리기. 시험: 옛 판 zip · 도우미 zip. `erp-auto.yml`: `ErpAuto.sln` 빌드 · 시험 · `Category=Elevated` · zip · 서명 · 릴리스. 판 글을 시안 글로.

## TASK-10: 코드 목록 30일 · 끝에서 끝
- Phase: 3
- AC: AC-17015.2
- REQ: REQ-17015
- Files: helper/src/ErpAuto.Agent/Commands/Codes*.cs, helper/tests/ErpAuto.Windows.Tests/EndToEnd/**, helper/tests/erp-auto-e2e.dotnet.test.ts
- Tests: helper/tests/erp-auto-e2e.dotnet.test.ts
- TDD: required
- 메모: `codes`가 어제까지 30일을 하루씩 30번. 끝에서 끝은 일꾼을 같은 프로세스에서 켜고 가짜 FStat · 가짜 ERP로 한 회차, 남다른 칸 값(예 `7340917`)이 기록 · 상태 · 관 밖에 없음을 본다.

## TASK-11: 운전기 마무리 (의원 PC 확인 뒤)
- Phase: 4
- AC: AC-17020.1
- REQ: REQ-17020
- Files: helper/src/ErpAuto.Fstat/**, helper/tests/FakeFStat/**, helper/tests/ErpAuto.Fstat.Tests/**, helper/tests/erp-auto-fstat.dotnet.test.ts
- Tests: helper/tests/erp-auto-fstat.dotnet.test.ts
- TDD: required
- 메모: U4(FStat 로그인 창 지문 · 늘 켜지나 → 도움 글) · U6(조건 값) · U13(예약환자통계 차례 · 창) · U3 클릭 자리를 실제대로.

## TASK-12: 엑셀 꼴 · ERP 병원 · 창 닫기 (의원 PC 확인 뒤)
- Phase: 4
- AC: AC-17020.3, AC-17020.4
- REQ: REQ-17020
- Files: helper/src/ErpAuto.Uis/Read/**, helper/tests/ErpAuto.Uis.Tests/**, helper/tests/erp-auto/**, helper/src/ErpAuto.Tray/Run/Erp*.cs, helper/src/ErpAuto.Tray/Run/Idle.cs, helper/tests/ErpAuto.Windows.Tests/TrayRun/**, helper/tests/erp-auto-uis.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts
- Tests: helper/tests/erp-auto-uis.dotnet.test.ts, helper/tests/erp-auto-tray-run.dotnet.test.ts
- TDD: required
- 메모: U7 병원 해시(`erpHospitalHash`) · U8 실제 꼴 · U9 창 닫기 · U10 잠김 · U11 오늘만 · U12 세션 다툼(README).

## 2판 따라올 것 (검토 should · nit 중 1판에 안 넣은 것)
- 관 답 크기 · 줄 크기 시험을 관 양쪽 모두에서(1판은 일꾼 쪽만)
- 상태 줄 '다른 프로그램이 시간표를 맡고 있어요'(`scheduleOwner = helper`)는 도우미 싣기 때
- 남은 시간 `약 n분 남음` 가운데 값 셈(1판은 처음 값 4분부터)
- 프로파일러 환경 변수 막기를 예약 작업 환경에서 더 단단히(ADR-093 남는 위험)
- design.md 13절 시안과 다른 곳을 시안 notes.md에 옮겨 적기(1판은 TASK-8이 큰 것만)
- `Precheck.sln`과 `ErpAuto.sln`을 CI에서 함께 보는 길(1판은 이 PC 전체 시험으로 대신)
