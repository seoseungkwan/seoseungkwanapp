# 설계: ERP 자동 마감 (erp-auto)

> 조사 · 설계 문서: `docs/research/erp-auto.md`(다시 쓰는 것 표 · 짜임 · 권한 · 셈 옮기기 · 보기 파일 · 설치). 이 명세는 그 문서를 따르되 **시안이 이긴다**(13절). 독립 검토(2026-12-19) 뒤 고친 판이다.
> 시안: `docs/mockups/erp-auto/index.html`(`?s=` 상태 아홉) · `notes.md`. 의원 PC 화면 사실: `~/.claude/state/handoff/uis-probe-findings.md`(저장소 밖, 값 없음) — uis-probe 1.0(관리자) · 따라 보기 1.1(2026-12-19 11:43, 관리자).
> 결정 기록: ADR-095. 웹앱(`src/`)은 고치지 않는다.

## 1. 한눈에

```
[보통 권한] ErpAuto.exe (트레이 · 설정 창 · 시간표 · 알림 · 기록 · 새 판 확인)
   │ 시각 됨 → 2분 쉼 → 관 export{date} ───────────────▶ [높은 권한] ErpAutoAgent.exe
   │                                                        ├ FStat 운전기(UIA) → 의사랑 통계(FStat.exe, 높은 권한)
   │ ◀── progress · ErpUisRead[](숫자만) ───────────────────┤ 받는 폴더(관리자만) → 읽고 바로 지움
   │ UisDays → UisCells → UisJob                             └ 네트워크 없음 · Precheck.Core.dll 안 실음
   │ ErpWindow.Open(job, auto) + CdpClient ──관(pipe)──▶ 크롬/엣지(보통 권한, 전용 프로필) → erp-fill.js(auto) → ERP 마감일지
   │ ◀── report:{숫자} → drop ──────────────────────────────┘ (쪽지 하나는 한 번만)
   └ 기록(숫자 없음) · 오른쪽 아래 알림
바깥: 브라우저 → ERP 사이트 · 트레이 → 새 판 알림 파일 · GitHub 릴리스
```

| 새 자리 | 하는 일 | TASK |
|---|---|---|
| `helper/ErpAuto.sln` · `helper/ErpAuto.props` | ErpAuto만 묶는 sln(+ 참조하는 `Precheck.Core` · `Precheck.Windows`) · 판 하나(1.0.4). `Precheck.sln`은 그대로 | 1 |
| `helper/src/ErpAuto.Core/` (netstandard2.0) | 계약(`Contracts/`) · 시간표 규칙(`Schedule/`) · (2판) 제품 이름표(`Update/`). **다른 ErpAuto · `Precheck` 프로젝트를 참조하지 않는다**(일꾼이 네트워크 DLL을 싣지 않게) | 1 · 9 |
| `helper/src/ErpAuto.Uis/` (netstandard2.0, 참조 없음) | 의사랑 모양 · 엑셀 읽기 · 칸 계획 · 쪽지 · 코드 설정 · 아래쪽 표 맞춰 보기(`TwoGridMatch`) | 2 · 12 |
| `helper/src/ErpAuto.Fstat/` (net48, FlaUI만) | `IFstatDriver` · FStat 운전기 · 한 번 클릭 줄 고르기 | 4 · 11 |
| `helper/src/ErpAuto.Agent/` (net48 exe, 창 없음) | 관 서버 · 상대 확인 · 받는 폴더 검사 · 회차 · 새 판 바꾸기. 새 판 확인 파일은 `Precheck.Core/Update`에서 소스로만 잇는다 | 5 · 9 · 10 |
| `helper/src/ErpAuto.Tray/` (net48 WinForms exe) | `Ui/` 설정 창 · 알림 · `Run/` 시간표 돌리기 · 일꾼 부르기 · ERP 창 · 기록 · 새 판 확인. `Precheck.Core` · `Precheck.Windows` 참조 | 6 · 7 · 9 · 12 |
| `helper/tests/ErpAuto.Core.Tests/` · `ErpAuto.Uis.Tests/` (net10.0 · net48) | 계약 · 시간표 시험(1) · 읽기 · 칸 · 쪽지 시험과 `vectors/`(2, 쪽지 검사에만 `Precheck.Core` 참조) | 1 · 2 |
| `helper/tests/ErpAuto.Fstat.Tests/` · `ErpAuto.Windows.Tests/` (net48) | 운전기(4) · 일꾼 · 트레이 · 새 판 · 끝에서 끝 시험 | 4 · 5 · 6 · 7 · 9 · 10 |
| `helper/tests/FakeFStat/` (net48 WinForms exe) | 같은 AutomationId · 같은 창 차례의 가짜 통계 화면(첫 위 줄 자동 선택 · 한 번 클릭으로 아래 표 바뀜) | 4 · 11 |
| `helper/tests/erp-auto/make-vectors.ts` | 보기 파일 만들기(TS, `src/`를 불러만 씀) | 2 |
| `helper/install-erp-auto/` | `설치.cmd` · `install.ps1` · `uninstall.ps1` · `make-zip.ps1` · `README.md` | 8 |
| `.github/workflows/erp-auto.yml` | (2판) `ErpAuto.sln` 빌드 · 시험 · zip · 서명 · 릴리스. 1판 zip은 이 PC `make-zip.ps1` | 9 |

새 패키지: `ExcelDataReader` 3.9.0 · `FlaUI.UIA3` 4.0.0(도우미가 이미 씀). 새 서버 경로 · 표 · CSP 없음. `helper.yml`은 `Precheck.sln`만 보므로 ErpAuto 시험은 도우미 판 내기를 막지 않는다(그 대신 ErpAuto가 쓰는 도우미 파일을 고치면 `erp-auto.yml`이 함께 본다).

## 2. 다시 쓰는 것

조사 문서 1절 표 그대로다. 줄이면:
- **그대로**: `Precheck.Core/Erp/{CdpClient,FillJobCheck}.cs`, `Precheck.Windows/Erp/{BrowserFinder,BrowserProcess,CleanProcess}.cs`, `Precheck.Windows/Serve/SingleInstance.cs`, `Precheck.Windows/Update/ReadySignal.cs`
- **작은 더하기(뒤로 맞음, TASK-3)**: `ErpWindow.cs`(`Open(job, options)` · 사건 `Reported` · `Reported`에서 스크립트 지우기 · auto면 `bringToFront` 안 함), `FillScript.cs`(`Build(job, options)` · `Build(job, program, origin, options)` 겹쳐 쓰기), `erp-fill/src/*` → `erp-fill.js`(auto 옵션 · `report:` 신호 · 한 번만 · 채우기 전 확정 다시 읽기 · auto 판 글)
- **제품 이름표(TASK-8)**: `Precheck.Core/Update/*` · `Precheck.Windows/Update/*`의 상수를 `UpdateProduct` 하나로 받게. 도우미는 `UpdateProduct.Helper`(지금 값)
- **C#으로 옮김**: 조사 문서 5-1절 표의 TS 약 1,300줄. 옛 갈래 `feat-erp-uisarang:helper-erp/src/Erp.Core/Uisarang/*.cs`는 `git show`로 읽어 머리를 뗀다(합치지 않음). 다른 곳은 지금 TS가 기준이다
- **안 씀**: `ErpCommands.cs`(오류 번호만), `ErpWindowHost` · `ErpWindowLauncher` · `ErpPipe`(트레이가 `ErpWindow`를 제 안에서 쥔다)

## 3. 계약 · 설정 · 상태 파일 (`ErpAuto.Core/Contracts`, TASK-1)

TASK-1이 아래 모양을 **모두** 만든다. 뒤 TASK는 이것을 고치지 않고 쓴다.
- 의사랑 모양: `ErpUisRead`(여섯 종류 `income` · `rx` · `visits` · `visitPatients` · `rsv` · `rsvPatients`) · `ErpUisFile` · `UisDay` · `UisErpSettings` · `PlannedCell` — 칸 이름은 웹 `src/types/erp.ts` 글자 그대로(JSON 그대로 견줌)
- 공용 도움: `Ymd`(날짜 글 · 견주기 · 더하기, **고정 UTC+9** — net48 윈도에서 `FindSystemTimeZoneById("Asia/Seoul")`이 던지므로 쓰지 않음) · `Qty.Add`(웹 `addQty`, 소수 여섯 자리) · `UisRxText.IsOk`(웹 `isUisRxText`)
- 설정 · 상태 · 기록 줄 · 관 말 · `IFstatDriver` · `TrayState`/`UiCommand` · 오류 번호(`AutoErrors`, 9절)

모두 `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\`. UTF-8, 쓸 때는 임시 파일 → 바꿔 넣기.

```jsonc
// settings.json
{
  "v": 1,
  "auto": {
    "on": false,                 // 켜기. 처음 값 꺼짐. firstNowDone이 있어야 켤 수 있음(AC-17002.6)
    "hour": 19, "minute": 30,    // 채울 시각. 분은 5분 단위
    "days": [1, 2, 3, 4, 5, 6],  // 채울 요일 1=월 … 7=일. 처음 값 월~토
    "which": "sameDay",          // "sameDay" 그날 것 | "prevDay" 전날 것 (아침에 채울 때)
    "missed": true               // 놓친 날 채우기 (최근 7일까지)
  },
  "codes": { … },                // 웹 UisErpSettings 모양 + excludes(AC-17024.3). 다듬기는 TASK-5 UisSettings.Read
  "scheduleOwner": "standalone"  // "standalone" | "helper"(나중). 화면에 없음, 가져오기로 못 바꿈
}
```
- 고정 값(설정 아님): 쉬는 시간 2분 · 다시 하기 10분 · 하루 세 번 · 놓친 날 7일 · 회차 40분 · 보고서 하나 2분(`codes-year`는 5분 · 3분, AC-17015.9 · .15) · ERP 단계 10분 · 기록 90일 · 새 판 확인 6시간
- 내보내기 파일 `ERP자동마감_설정.json` = `{ "v": 1, "auto": …, "codes": … }`. 가져오기는 64KiB까지, `on` · `scheduleOwner` 무시
- `codes.json` = `{ "v": 1, "at": "YYYY-MM-DD", "days": { "YYYY-MM-DD": [{ "code", "name", "qty", "amount" }] }, "rows": [{ "code", "name", "qty", "amount" }], "all"?: { "at": "YYYY-MM-DD", "days": 365|91|30|0, "rows": [{ "code", "name", "qty", "amount" }] } }` — `rows` 2,000줄, `all.rows`는 5,000줄씩 더해지고 30일이 지나도 남는다(AC-17015.10). `all.days` = 다 받은 날수, 일부만 · 엑셀이면 0. 1.0.2까지는 [의사랑에서 다시 받기]와 실패 답으로 받은 날의 `amount`를 0으로 적었다(아래 6-5절) — 그날들은 30일이 지나면 빠지고, 새로 받으면 바뀐다. 총액은 목록 차례에만 쓴다
- `state.json` = `{ "v": 1, "installed": "YYYY-MM-DD", "autoOnSince": "YYYY-MM-DD"|null, "firstNowDone": true|false, "erpHospitalHash": "<sha256 hex>"|null, "days": { "YYYY-MM-DD": { "s": "done|zero|skipped|stopped|failed|partial", "tries": 0~3, "cells": n, "code": "E-…"|null, "how": "auto|missed|now|retry" } } }` — 30일 넘은 날은 지운다. `erpHospitalHash`는 TASK-12(2판) 전까지 늘 null
- `logs\YYYY-MM.log` — 10절 · `erp-browser\<chrome|edge>\` — ERP 창 전용 프로필

## 4. 관 말 (`ErpAuto.Core/Contracts/AgentMessages.cs`)

한 줄 JSON(UTF-8, 끝 `\n`). **요청 256KiB까지(규칙 340개, AC-17003.7. `update`만 64MiB), 답 1MiB까지**(코드 2,000줄 × 한글 이름이 약 200KiB). 모든 말에 `v: 1` · `id`(요청 번호 1~2^31). 일꾼 · 트레이 양쪽은 `AgentMessages.Parse`/`Write` · `PipeLine.Read(stream, max)`만 쓴다(TASK-10 · 11이 나란히 만들 수 있게).

| 트레이 → 일꾼 | 칸 | 일꾼 답 |
|---|---|---|
| `check` | 없음 | `{ ok, fstat: "running"|"login"|"none", version: "6.0.0.9"|null, screen: true|false }` |
| `export` | `date: "YYYY-MM-DD"` · `rules?: [{ key, code, with: [1~5], all }]`(AC-17024.4) · `treats?: [{ key, codes: [1~20] }]`(AC-17025.2) | `progress { done, total, report, inputAt }` 여러 번 → `{ ok, files: [{ report: 1~6, read?: ErpUisRead, code?: "E-…" }] }` |
| `codes` | 없음 | `progress`(1판 total 1) → `{ ok, date: "YYYY-MM-DD", rows: [{ code, name, qty, amount }] }` |
| `codes-year` | `days: 30 \| 91 \| 365` | `progress`(한 번에 받을 때 total 1, 나눠 받을 때 total 4) → `{ ok, from, to, rows: [{ code, name, qty, amount }], missing?: [{ from, to }], code?: "E-…", cut?: n }`(`missing` · `code`는 일부만 받았을 때, `cut`은 5,000개를 넘어 뺀 수) |
| `cancel` | 없음 | `{ ok }` (도는 일은 AC-17011.8 규칙으로 `E-AUTO-CANCELLED`) |
| `update` | `version` · `sha256` · `sig` · `zip: base64` | `{ ok }` 또는 `E-AUTO-UPDATE-*`(TASK-12) |

- 실패 답은 `{ ok: false, code: "E-…" }`와 그날 코드 줄(`rows`, 있을 때만, AC-17003.3)뿐이다. 글 · 경로 · 예외 글을 싣지 않는다
- `export`의 보고서 2 `read.rows` 줄에는 총액을 못 읽은 때만 `unread: true`가 붙는다(대소문자를 묶은 코드는 그 줄 가운데 하나라도 못 읽으면)(웹 `ErpUisRead`에 없는 칸, AC-17005.5). 총투여량을 못 읽은 줄에는 `unreadQty: true`(AC-17005.6), 규칙이 있는 회차의 `read`에는 `excluded: [{ key, code, qty? }]`(AC-17024.4)가, 치료별 신환을 세는 회차에는 `treats: [{ key, fresh?, rest? }]` · `injection?: { fresh?, qty? }`(AC-17025.2)가 붙는다. `days`는 `codes-year`만 싣고 다른 값이면 `E-AUTO-PIPE-BAD`
- `total` = 이번에 받을 보고서 수(1판 6, 예약환자통계 창이 다르면 4). `inputAt` = 운전기가 마지막으로 입력을 넣은 때(ms, 없으면 0). 지금은 UIA 패턴만 써서 0이고, TASK-4 줄 클릭이 채운다
- `report` 번호 = 웹 `UisListPanel.tsx` `REPORTS` 차례: 1 수입통계 › 일일수입통계 위쪽 표 · 2 진료통계 › 기간별처방통계 위쪽 표 · 3 인원통계 › 내원일별환자현황 위쪽 표 · 4 같은 보고서 아래쪽 표 · 5 인원통계 › 예약환자통계 위쪽 표 · 6 같은 보고서 아래쪽 표. 화면 이름은 `일일수입통계` · `기간별처방통계` · `내원일별환자현황 위쪽 표` · `내원일별환자현황 아래쪽 표` · `예약환자통계 위쪽 표` · `예약환자통계 아래쪽 표`(웹 '표 하나'인 1은 실제로는 위쪽 표 `btnExcel1`이다 — 따라 보기)
- `codes`: 1판은 어제부터 사흘 전까지 거슬러 처방 줄이 있는 첫 날 하루만(AC-17015.2). [2판] 어제부터 30일을 하루씩 `export`의 보고서 2와 같은 길로 받아 읽고, 웹 `uisCodes`(TASK-5 옮김)로 묶는다. `codes`는 기간 한 번 검색을 쓰지 않는다
- `codes-year`(AC-17015.9): 운전기 `ExportSpan(from, to, folder, limit, settle, cancel)` = 보고서 2 차례 그대로, 날짜 두 칸만 다른 날. 끝 칸보다 뒤인 시작을 넣을 때는 끝 칸 먼저, 아니면 시작 칸 먼저(시작이 끝보다 뒤가 되는 순간이 없게. 자리를 알아내는 키 한 번은 뺌). 하루 보고서로 돌아갈 때도 같은 차례. 저장 기다림 60초. 앞 검색이 한도를 넘겨 아직 도는지는 그 [검색] 단추가 꺼져 있나 · FStat 창이 답하나로 본다(누르지 않음, `settle` 5분까지 — 모르는 창이 닫히기도 함께 기다림). 합치기는 `UisCodes.Of`를 한도 5,000으로 부른다(2,000은 30일 목록만). 읽기는 `UisErpRead.ReadCodes(bytes, today, span)` — 엑셀 불러오기는 span 없이. 트레이 한도는 `export`와 같은 2시간. **의원 PC에서 확인 전**: 두 칸에 다른 날 넣기 · 1년 검색 시간 · 기간이 길 때 묻는 창(뜨면 누르지 않고 `E-AUTO-UIS-WINDOW`)
- 관 이름 `seoseungkwan-erpauto-agent-<사용자 SID>-<세션>`, `FILE_FLAG_FIRST_PIPE_INSTANCE` · 손님 하나, 보안 글 그 사용자 읽기 · 쓰기 · NETWORK 거절 · 무결성 보통
- 서로 확인: 일꾼 = `GetNamedPipeClientProcessId` → `QueryFullProcessImageName`이 설치 폴더의 `ErpAuto.exe` · 같은 세션. 트레이 = `GetNamedPipeServerProcessId`의 exe가 설치 폴더의 `ErpAutoAgent.exe`이고 `GetSecurityInfo`로 본 관의 주인이 Administrators(높은 권한 토큰만 기본 주인이 BA)
- 관이 끊기면 일꾼은 `cancel`과 같이 하고 회차 폴더를 지운다

## 5. 보기 파일 (`helper/tests/ErpAuto.Core.Tests/vectors/`)

```jsonc
{ "v": 1, "made": "helper/tests/erp-auto/make-vectors.ts", "fake": ["가짜 이름", …],   // FAKE_TEXTS
  "cases": [ { "name": "income-normal-biff8", "input": { … }, "output": { … } } ] }
```
| 파일 | input | output |
|---|---|---|
| `uis-read.json` | `{ bytes: base64, today }` — 가짜 책을 SheetJS로 `biff8` · `xlsx` · `html` · `xlml`(SpreadsheetML) 넷으로 씀 | 웹 `readErpFile` 결과(`ErpUisFile`) |
| `uis-settle.json` | `{ files: ErpUisFile[] }` | 웹 `settleErpFiles` 결과 |
| `uis-cells.json` | `{ day: UisDay, settings: UisErpSettings }` | `{ cells: PlannedCell[], warnings: string[] }`(웹 `uisCells` · `uisWarnings`) |
| `uis-job.json` | `{ reads: ErpUisRead[], settings, id, madeAt }` | 웹 `jobOf(buildUisList(uisDays(reads), settings), 'ERP 자동 마감', madeAt, id)`, 채울 날이 없으면 `null` |
| `uis-settings.json` | `{ raw: 아무 JSON }` | 웹 `readUisSettings` 결과 · `etcProblems` 결과 |
| `uis-codes.json` | `{ reads: ErpUisRead[] }`(하루씩 30개까지) | 웹 `uisCodes` 결과 |

- 가짜 책은 `src/lib/parsers/uisarang/testBooks.ts` · `erp/testErpBooks.ts`를 불러 쓴다. 날짜 · `today`는 고정 글(돌릴 때마다 같은 글자)
- **빈 날(공휴일) 경우**를 넣는다: 진료 0건 일일수입통계 · 빈 처방 · 빈 내원. 웹 결과 그대로 기대값이고, 트레이는 그날을 `zero`로 끝낸다(AC-17004.6)
- JSON은 열쇠 차례를 정해 두고(정렬) LF로 쓴다 → 지킴이가 글자로 견준다
- C# 시험은 `EmbeddedResource`(`vectors/*.json`)로 싣고 경우마다 `JsonElement.DeepEquals`로 견준다(`FillJobCheck.test.cs`와 같은 방식, 새 패키지 없음). 이름에 경우 이름과 AC 번호를 넣는다
- 경고 글은 웹 글 그대로 견주되 트레이 화면에는 쓰지 않는다(경고는 기록에 번호로만)

## 6. FStat 운전기 (`ErpAuto.Fstat`)

의원 PC 사실(따라 보기 1.1): FStat은 최대화로 돌고 MDI 자식은 하나(1702x857, DPI 모름 · 100% · 모니터 둘). 왼쪽 목록에서 다른 보고서를 고르면 앞 자식이 닫히고 새것이 열린다. 단추 이름 끝에 표 번호(1 · 2 · 3)가 붙고 표 하나짜리 `frmOneGrid`는 번호 없는 `btnExcel`이다. 도움말 글은 `btnExcel*` = `엑셀출력`.

- 붙기: 이름 `FStat` 프로세스 → 주 창(차례 · 고르기는 6-2절). `toolBar1`이 없으면 `login`. 지문 = 아래 이름이 다 있음
- 보고서 표(이 표 하나로만 고름 — 시험이 표와 소스 글자를 봄):

| 번호 | 메뉴 단추 | 나무 항목(이름 그대로) | 창 종류 | 엑셀 단추 |
|---|---|---|---|---|
| 1 | `수입통계` | `일일수입통계` | `frmTwoGrid` | `btnExcel1`만 — **`btnExcel2`(아래쪽 환자 줄) 금지** |
| 2 | `진료통계` | `기간별처방통계` | `frmThreeGrid` | `btnExcel1`. 규칙이 있거나 치료별 신환을 셀 때만 아래 두 표도(6-6 · 6-7절) |
| 3 | `인원통계` | `내원일별환자현황` | `frmTwoGrid` | `btnExcel1` |
| 4 | `인원통계` | `내원일별환자현황` | `frmTwoGrid` | `btnExcel2` — 맞춰 보기(아래) |
| 5 | `인원통계` | `예약환자통계` | `frmTwoGrid`일 때만(U13) | `btnExcel1` |
| 6 | `인원통계` | `예약환자통계` | `frmTwoGrid`일 때만(U13) | `btnExcel2` — 맞춰 보기(아래) |

- `일별수입통계`(`frmOneGrid`)는 이름이 비슷해 헷갈린다. 나무 항목은 글자가 꼭 같을 때만 고른다
- 부르는 이름 목록(이 밖은 부르지 않음): `toolBar1`(단추 셋) · `trView`(항목 넷) · `frmTwoGrid` · `frmThreeGrid` · `cbxDura` · `dateTimePicker`(둘: 시작 · `pnlDate` 안 끝) · `pnlDate` · `cbxOI` · `cbxCli` · `btnSearch` · `btnAgo` · `btnNext`(검색 줄, `cbxDura` '일'일 때 날짜 맞추기만, AC-17011.7) · `frmSearch`(읽기만) · `btnExcel1` · `btnExcel2`(보고서 4 · 6만) · 보고서 2의 아래 두 표 엑셀 단추(규칙이 있을 때만, 6-6절) · 저장 창(`#32770`)의 파일 이름 칸(id 1001) · `저장(&S)`(id 1) · `취소`(id 2, 우리가 연 저장 창만)
- 쓰는 패턴: Invoke · SelectionItem.Select · ExpandCollapse · (읽기) Value · Toggle 상태. 글 넣기는 6-3절 창 말. 전역 마우스 · 키 입력은 쓰지 않는다(REQ-17022 · REQ-17024 한 번 클릭만 예외. 정한 칸에만 보내는 창 말은 6-2절)
- 차례(보고서 하나): 메뉴 단추 → 나무 항목 → 창 종류 확인(표와 다르면 `E-AUTO-UIS-SCREEN`, 보고서 5는 그 보고서만 빔) → `cbxDura` '일' → 두 `dateTimePicker`에 `yyyy-MM-dd` → 다시 읽어 확인 → `cbxOI` · `cbxCli` '전체' → `btnSearch` → 끝 기다림 → 표의 엑셀 단추 → 저장 창 → 파일 이름 칸(미리 든 이름 · 처음 폴더 '다운로드')에 `…\out\<회차>\<무작위>.xls` 전체 경로 → **다시 읽어 같고 그 사이 사람 입력이 없을 때만** `저장(&S)` → 그 경로에 파일이 생기고 크기가 1초 동안 그대로이며 읽기 공유로 열림(다른 프로그램이 잡고 있으면 3초, AC-17011.18) → 일꾼에 돌려줌. 저장 뒤 한셀 · 엑셀은 켜지지 않는다(따라 보기)
- 끝 기다림: `btnSearch` 뒤 10초 안에 `btnSearch` 꺼짐 또는 `frmSearch`(288x40) 뜸을 한 번이라도 보고 그 표시가 사라지면 끝(하루치 0.2~0.4초), 못 보면 `E-AUTO-UIS-SCREEN-SEARCH`. 보고서 하나 2분 한도
- **아래쪽 표 맞춰 받기(REQ-17022, 보고서 4 · 6)**: 검색 뒤 첫 위 줄이 저절로 골라져 아래 표 머리 글이 `보고서이름-[줄 이름]`이 된다(사용자 화면, 12:0x). 하루 검색이면 그날 줄이 이미 골라져 있을 때가 많다. 차례: 위 표 `btnExcel1` 받기 → 일꾼이 N 읽기(4: `visits.people` · `fresh`, 6: `rsv.total` · `visited`) → 아래 표 `btnExcel2` 그대로 받기 → `TwoGridMatch`로 견줌(4: `rows` · `fresh`, 6: `rows` · `visited` · `rsvSpanOf` 하루, 둘 다 요청한 날) → 맞으면 받음. 아니면 `FGridOne`(1702x190)에 **한 번 클릭**: x = 표 왼쪽 + 60px, y = 머리 줄 아래(표 위 + 18px) + 9px부터 18px씩 다섯 칸. 클릭마다 아래 표가 가라앉기(머리 글이 바뀌고 0.5초 그대로)를 기다려 다시 받고 견줌. 다섯 번 안 맞으면 그 보고서 `missing`. 누르는 수는 위쪽 표 엑셀의 줄 수(합계 줄 넣음)까지다(판 1.0.4, AC-17022.8, `VisitsRead.Lines` · `RsvRead.Lines` — 일꾼 안에서만, JSON에 없음). 보고서마다 검색을 새로 하므로 진료 중에는 두 표 사이에 숫자가 바뀔 수 있다 → 안 맞으면 먼저 검색 없이 위쪽 표만 다시 받아 견준다(AC-17022.10, `IFstatDriver.Again`). 예약 아래쪽 표는 차트번호 없는 예약 줄까지 더해 한 번 더 견준다(AC-17022.9, `TwoGridMatch.RsvFit`; 의원 사진 12-21: 위쪽 1줄, 예약 53 · 이행 30 · 부도 19. 보이는 줄에는 차트번호가 다 있었고 그 아래는 못 봄 — 차트번호 없는 예약이 실제로 있는지는 **[확인]**). 클릭 조건: 사람 입력 3초 없음 · FStat 맨 앞 · 자리가 `FGridOne` 안, 30초 안에 안 맞으면 클릭하지 않음. 두 번 누르기 없음, 커서 되돌림, `inputAt` 알림. 받은 파일은 모두 받는 폴더에서 읽은 바로 뒤 지움
- 멈추기 규칙 하나(AC-17011.8): 다음 단추 전에 서고, 우리가 연 저장 창이 있으면 그 `취소`, 회차 폴더 지움
- `IFstatDriver`(계약, TASK-1) = `Check()` · `Export(report, date, folder, cancel) → 파일 경로` · `LastInputAt`. 일꾼은 이 틀만 안다 → 시험은 가짜 운전기

### 6-1. 의원 PC 12:19 따라 보기로 더한 것 (명세 고침 2026-12-19)
- 아래쪽 표 `btnExcel2` → **`frmPrivacyMemo`**(WinForms 548x221, owner = FStat 주 창: 안내 글 둘 · 칸 `tBPrivacyMemo` · `btnOK` "확인(O)" · `btnCancel` "취소(C)") → 확인 뒤 표준 저장 창. 위쪽 표 `btnExcel1`에서는 뜨지 않았다. 운전기는 AC-17011.11대로 정해 둔 사유 글 하나만 넣는다(의사랑 감사 기록에 남는 다운로드 사유 — 사실대로).
- 저장 뒤 같은 이름 파일이면 '다른 이름으로 저장 확인'(#32770 388x130, DirectUI `예(Y)` · `아니요(N)`) — `아니요` + `E-AUTO-UIS-SAVE`.
- 위쪽 표 `FGridOne` 1702x190: 머리 줄 약 18px, 줄 높이 약 19px, 첫 줄 가운데 y≈27(사람이 누른 자리). 클릭은 x 60 · y 27 + 19×k(보고서 4 · 6. 보고서 2는 18×k, 6-6절). 줄을 눌러도 창 번호 · 크기는 그대로(칸 내용만 바뀜) → 맞춰 보기(REQ-17022)로만 확인한다.
- FStat 표에 `GetScrollBarInfo`를 부르면 우리 쪽이 AccessViolation으로 죽는다 → 스크롤 막대를 묻지 않는다(AC-17011.12).
- 예약환자통계 아래쪽 표 .xls 21,173바이트(512 배수 아님 → HTML/XML 꼴), 읽기는 앞 바이트로 꼴을 고른다(AC-17004.4).

### 6-2. 의원 PC 첫 돌림으로 더한 것 (2026-12-19 13:05 ~ 13:40, 시험판 1 ~ 6)
- 따라 보기 도구는 숫자를 `#`으로 가렸다 → 진짜 AutomationId는 `dateTimePicker1` · `btnExcel1` 꼴이다. 운전기는 바탕 이름 + 숫자(`\d*`)만 받고(`FstatNames.Matches`), 엑셀 단추는 위치(위에서부터 차례)로 위쪽 · 아래쪽 표를 고른다(`FstatGrid`).
- 창 말(AC-17011.5): 엑셀 단추는 UIA Invoke가 저장 창이 닫힐 때까지 돌아오지 않아 `BM_CLICK`(사유 창 `btnOK` · 저장 · `아니요`도 같음). 저장 창 파일 이름은 `WM_SETTEXT`로 넣은 뒤 ComboBox → ComboBoxEx32 → 부모로 `CBN_EDITCHANGE`를 보내야 저장 창이 새 이름을 쓴다(안 보내면 미리 든 이름으로 다운로드 폴더에 저장됨). WinForms 날짜 칸은 UIA Value 쓰기를 조용히 무시 → 이미 그날이면 건드리지 않고, 아니면 그 칸에만 키 말(처음 판의 '왼쪽 셋 · 연 · 오른쪽 · 월 · 오른쪽 · 일'은 틀렸다 → 6-4절).
- 주 창: `Process.MainWindowHandle` 대신 `toolBar1`을 품은 그 프로세스의 맨 위 창. 프로세스는 활성 콘솔 세션 → 내 세션 → 나머지 차례. `toolBar1` · `trView`는 3초까지 기다림.
- 예약환자통계 검색 줄은 다른 보고서와 다를 수 있다(13:26 검색 조건에서 멈춤) → 없는 칸은 건너뛰고 날짜 칸은 위치로.
- 의사랑 백업 안내 창(`정보`, `백업이 진행 중입니다. 잠시만 기다려 주세요.`)이 받는 중에 뜬다 → AC-17011.13. 저절로 채울 시각은 의원 백업 시각과 겹치지 않게 고르도록 알린다.
- 기록 '자세히'에 선 단계를 괄호로 보인다(AC-17011.14). 사람이 화면에서 바로 어디서 막혔는지 알려 줄 수 있게.
- 줄 클릭(REQ-17022)은 FStat이 앞 창일 때만 누른다. 윈도는 뒤에서 도는 프로그램의 `SetForegroundWindow`를 무시하므로(앞 창 잠금) 앞 창 입력 줄에 잠깐 붙어서 올린다(`AttachThreadInput`). 붙지 못하면(예: 앞 창이 더 높은 권한 · 응답 없음) 붙지 않은 채 한 번 올려 보고, 그래도 FStat이 앞 창이 아니면 누르지 않는다(FStat 창이 응답 없으면 올리지도 않음) — 개발 PC에서는 앞 창(비트 처방 창)에 붙기가 실패해(12-19 14:10 확인) 줄 클릭 시험 3개(AC-17011.5 · 17022.2 · 17022.5)가 그 PC에서만 실패한다. 의원 PC 일꾼은 높은 권한이라 붙을 수 있고, 첫 돌림에서는 첫 줄이 이미 골라져 있어 클릭 없이 맞았다.
- 의원 PC 12-19 15:00 사용자 "다른 것들도 전부 검색도 안 한 것 같다": 검색 끝 판정이 '1.5초 지나면 끝'이라 검색이 안 눌려도 엑셀을 받았다 → `btnSearch`도 `BM_CLICK`, 검색한 표시를 꼭 본 뒤에만 엑셀(AC-17011.4). 오늘이 아닌 날(코드 다시 받기 = 어제, 놓친 날)은 날짜 칸 키 말이 의원에서 확인된 적 없음 → 안 되면 `btnAgo` · `btnNext`로(AC-17011.7). FakeFStat은 검색 전 표를 비워 두고, 검색이 안 된 표를 내보내면 기록에 남겨 시험이 잡는다.
- 마지막 독립 검토(12-19 14:40)로 더한 것: 검색 조건 칸은 목록을 펼치지 않고 `CB_SETCURSEL` + `CBN_SELCHANGE`(FakeFStat은 칸을 다른 값으로 두고 시작하는 시험을 둔다) · 답 기다리는 창 말은 `SendMessageTimeout` · 늦게 뜬 저장 창 · 사유 창 닫기 · 모르는 창 여럿 · 이미 골라져 있던 보고서는 한 번만 봄 · 엑셀 단추는 보이는 것만 세고 frmTwoGrid 2개 · frmThreeGrid 3개일 때만(켜짐은 고른 단추만, 5초 안에 켜져야 누르고 아니면 `E-AUTO-UIS-SCREEN-EXCEL`) · 줄 클릭은 누르기 바로 전 조건을 다시 봄 · 덮어쓰기 `아니요`는 우리 저장 창 뒤에 뜬 FStat 창에만 · 트레이 관은 비동기, [멈추기]는 화면 줄 밖에서.
- 사유 창 · 저장 창은 모달이라 그 안 단추에 UIA Invoke가 먹지 않는다(시험 12-19 14:00: 사유 창 [취소]가 안 눌림) → 확인 · 취소 모두 그 단추에만 `BM_CLICK`.

### 6-3. 의원 PC 날짜 칸 점검으로 고친 것 (2026-12-21, 판 1.0.1)
- 점검(정식 1.0.0과 같은 `ErpAuto.Fstat.dll`, 높은 권한, [검색] 앞에서 멈춤)을 여섯 번 돌려 모두 `E-AUTO-UIS-SCREEN` · 단계 `cond-pickers`. 날짜 칸 둘의 창 번호는 끝까지 같았고, 바꿀 필요가 없는 오늘 날짜로도 실패했다. `dateTimePicker1` · `2`에 UIA Value 패턴이 없었다(12-19 따라 보기에서는 있었음 — 왜 달라졌는지는 모름).
- 원인: `Conditions`가 날짜 칸을 읽기 전에 `Patterns.Value.IsSupported`를 보고 없으면 SCREEN으로 멈춘다. 넣은 뒤 다시 읽기 · 날짜 단추 뒤 읽기(`PickerText`)도 같은 패턴만 썼다.
- 고침: `PickerText` 하나가 그 칸 창 번호에 `WM_GETTEXT`(`SendMessageTimeout`, 2초)를 보내 읽고, 세 자리(넣기 전 · 넣은 뒤 · 날짜 단추 뒤)가 모두 그것만 쓴다. 답이 없으면 `E-AUTO-UIS-SLOW`, 창이 없어졌으면 SCREEN. `DTM_GETSYSTEMTIME`은 다른 프로세스에 자리를 잡고 써야 해서(윈도가 옮겨 주지 않음) 쓰지 않는다.
- 작게 내려간 창: `SW_RESTORE`가 `toolBar1`을 찾은 **뒤**에 있어 닿지 않았다 → 붙기(`Attach`)가 먼저 되살리고 다시 찾는다(AC-17011.15).
- 저장 단계(같은 날 사용자 부탁): 파일 이름 칸 · 사유 칸도 UIA Value 대신 창 말(AC-17011.17), 단계 `save-open`을 더해 번호를 셋으로 가름(AC-17011.16). 저장 단계 자체는 12-19 시험판 4에서 보고서 1 · 2 · 3까지 된 적이 있다.
- 한셀: 12-19 따라 보기에서는 저장 뒤 열리지 않았다. 열려서 잡고 있어도 받고(AC-17011.18), 읽고, 비우고, 지운다(AC-17012.6).
- [의사랑에서 다시 받기]는 보고서 2를 같은 `Export`로 받으므로 날짜 칸 고침이 그대로 듣는다. 못 받았을 때 아무 말이 없던 것을 고친다(AC-17015.7). `TrayState.CodesFail`(번호만, 화면 메모리에만)
- FakeFStat: `--dtp-no-value`(날짜 칸에 UIA Value 없음) · `--minimized`(작게 내려간 채 시작) · `--hold-file-ms`(저장한 파일을 쓰기로 잡고 있음) · `--after-excel=nothing`(엑셀 단추를 눌러도 저장 창이 안 뜸).

### 6-4. 의원 PC 점검 2로 고친 것 (2026-12-21, 판 1.0.1)
- 된 것: 작게 내려간 창 되살리기 · 검색 · 엑셀 단추 · 저장 창 열기. 안 된 것: 저장 0번 / 시도 4번. 받는 폴더와 다운로드 폴더에 남은 엑셀은 0개.
- 저장 창까지 간 세 번 모두 저장 창이 뜨고 1.2~1.3초 뒤 FStat의 `tooltips_class32`(201x50)와 `SysShadow`(206x55)가 떴고, 0.6~0.7초 뒤 `save-name`에서 `E-AUTO-UIS-WINDOW`. 모르는 창 보기(`CheckStop`)가 풍선 도움말까지 창으로 셌다 → `Native.TopWindows`가 `FstatNames.IsDecoration`(이 두 종류만)인 창을 뺀다. `WaitSaveDialog` · `CheckStop` · `PressSave` · `CloseLate`가 모두 이 목록을 쓴다.
- 날짜 넣기 일곱 번이 됨 · 안 됨 · 안 됨 · 됨 · 안 됨 · 안 됨 · 됨. 왼쪽 키는 연 · 월 · 일을 돌아서 '왼쪽 셋'이 제자리고, 오른쪽 두 번만 남아 다음 넣기의 처음 자리가 매번 한 자리씩 밀린다(세 번마다 제자리). 밀린 채 넣으면 연도 숫자가 월 · 일 자리에 들어가 2026-12-18을 넣은 뒤 두 칸이 2026-06-12가 됐다. 그 규칙대로 만든 셈 시험이 일곱 번의 차례와 2026-06-12를 그대로 되살린다.
- 날짜 단추(`btnAgo` · `btnNext`)는 까닭이 아니다: 그때 필요한 날 수가 31을 넘거나 두 칸이 갈라져 한 번도 누르지 않고 `DATE-SET`으로 섰다. 저장 창이 덜 닫힌 것도 아니다: 멈춘 뒤 0.2초 안에 닫힌 것을 보고 다음으로 갔다.
- 고침: `DateTyper.Set`(칸 하나, `IDateBox` = 글 읽기 · 키 · 숫자) — 이미 그날이면 끝 → 아래 키(안 바뀌면 위 키, 그래도 안 바뀌면 오른쪽 자리로 옮겨 다시)로 지금 자리를 알아냄 → 달이 다르면 일을 01로 두고 연 · 월(해가 줄 때는 연 먼저, 아니면 월 먼저), 마지막에 일 → 자리마다 0.5초까지 다시 읽어 넣은 값이 아니면 거기서 끝. 두 칸 확인은 넣은 뒤와 [검색] 바로 전(단계 `cond-pickers`) 두 번.


### 6-5. codes.json 총액 0원의 까닭 (2026-12-21, 판 1.0.3)

- 의원 PC: 화면의 총투여량 21 · 총액 489,510인 코드가 `codes.json`에는 총투여량 21 · 총액 0(88개 모두 0)
- 까닭: 일꾼이 트레이로 보내는 코드 줄에 총액 칸이 없었고, 트레이(`RunEngine.PutRows`)가 그 자리에 0을 적었다. 엑셀은 제대로 읽었다
- ERP 매출은 `codes.json`이 아니라 그날 받은 보고서 2의 총액으로 세므로 이 0은 ERP에 들어가지 않는다. 다만 엑셀에서 총액을 못 읽은 때를 막는 것이 없어 AC-17005.5를 더했다
- 의원 PC에서 확인할 것: 위쪽 표 엑셀에 합계 줄이 하나 있고 코드 줄 총액 합과 같은지(다르면 0원 코드가 든 매출 칸이 날마다 빈다)

### 6-6. 같이 있으면 세지 않을 처방 (REQ-17024, 2026-12-21, 판 1.0.3)

의원 PC에서 본 것(점검 4, 2026-12-20 하루 93줄, 사용자가 손으로 본 것 포함):
- 위 표 1702x658 · 머리 줄 18px · 줄 18px. 1 · 2 · 4 · 17 · 21 · 33번째를 눌러 모두 그 줄이 골라졌고, 막대를 끝까지 내린 뒤 31번째 자리 = 90번째 줄. 화면에는 코드 줄 뒤 합계 줄이 하나 더 있다. 엑셀 줄 차례 = 화면 차례, 합계 줄은 맨 아래 하나
- 세로 막대는 위 표 안의 창(`WindowsForms10.SCROLLBAR…`, 17x654). 막대 빈 곳 한 번 = 한 쪽(35 ~ 37줄), 화살표 한 번 = 1 ~ 3줄(줄 수는 확인 못 함 → 누를 때마다 자리 확인으로 배운다). 막대 상태(`GetScrollBarInfo`)는 묻지 않는다(6-1절)
- 엑셀 단추 셋: 위 표 것 하나(표 위), 아래 둘은 같은 높이에 왼쪽 표 것(@706) · 오른쪽 표 것(@1654). 오른쪽 표도 개인정보 사유 창이 뜨지 않았다(뜨면 AC-17011.11 그대로)
- 왼쪽 표 엑셀: 위쪽 글 `[외/입 구분]` `[조 회 일]` `[처방]`, 칸 내원일 · 투여량 · 투여일수 · 총투여량 · 처방횟수, 합계 줄 맨 위. 오른쪽 표 엑셀: 위쪽 글 `[처방]`(맨 앞), 칸 차트번호 · 수진자명 · 내원일 · 투여량 · 투여일수 · 총투여량, 합계 줄 없음. 한 번 받는 데 5초
- ↓ · Enter · 두 번 누르기를 쓴 점검 바로 뒤 FStat이 .NET 예외로 꺼진 적이 있다(까닭 모름). 마우스 한 번과 엑셀 단추만 쓴 점검 4에서는 끝나고 1분까지 켜져 있었다

만들기:
- `ErpAuto.Uis`: `RxRead.Lines`(엑셀 줄 그대로: 코드 · 이름 · 총투여량, JSON에 없음) · `RxRead.Excluded`(JSON `excluded`) · `RxSlip.Read(bytes)`(아래 표 하나 → 이름 · 합 · 날짜, 오른쪽이면 차트번호별 총투여량) · `RxRules`(볼 줄 고르기 · 뺄 수 세기, 순수) · `RxPlace`(자리 확인 · 막대 셈, 순수) · `UisErpSettings.Excludes` · `UisCells`가 뺄 수를 뺌 · `UisSettings.CodeKey`(맞춘 글자 = 빈칸 뺀 대문자)
- `ErpAuto.Fstat`: `IFstatDriver.RxVisible` · `RxClick(자리)` · `RxScroll(쪽 | 위로 조금)` · `RxExport(왼쪽 | 오른쪽)`. 누르는 조건 · 커서 되돌리기 · 두 번 누르기 막기는 `RowClicker` 하나를 같이 쓴다. 이름 목록(`FstatNames.Allowed`)은 그대로 — 아래 표 이름은 부르지 않고 단추 자리로 고른다
- `ErpAuto.Agent`: 보고서 2를 읽은 바로 뒤(그 창이 떠 있을 때) `RxPatients.Run`. 볼 줄을 위에서 아래로 차례대로 보고, 자리 확인된 화면에서는 줄마다 한 번 누르고 오른쪽 표 하나만 받는다. 회차를 멈추는 번호가 아니면 못 읽어도 보고서 3으로 넘어간다
- 매출 빼기는 그날 그 코드의 하나 값(총액 ÷ 총투여량)으로 셈한다. 엑셀에 환자마다의 금액이 없어서, 같은 코드의 값이 환자마다 다르면 조금 다를 수 있다(하나 값이 원 단위로 안 떨어지면 비움)
- 이름 · 총투여량이 같은 두 줄은 엑셀로 못 가르므로 앞뒤로 하나뿐인 줄을 눌러 자리와 '바뀜'을 확인한다(AC-17024.13, 한 줄에 약 18초)
- 트레이는 받은 `reads`와 함께 그때 보낸 규칙 글을 메모리에 두고, ERP만 다시 채울 때 지금 규칙과 다르면 받기부터 한다(AC-17009.4)
- 한 코드에 약 6초, 자리 확인 한 번에 약 6초 더 걸린다

### 6-7. 치료별 신환 · 재진과 신환주사 (REQ-17025, 2026-12-21, 판 1.0.4)

- 환자마다의 처방은 6-6절의 아래 오른쪽 표에만 있고 신환인지는 보고서 4에만 있다 → 보고서 2 바로 뒤에 차트번호별 총투여량을 읽어 두고, 보고서 4를 받은 뒤 맞춰 본다. `ExportRun`이 그 사이만 들고 있고(지역 변수) 보고서 2의 답을 합계 수가 든 것으로 바꾼다
- `RxPatients.Read(볼 줄들)`가 줄 번호 → 차트번호별 총투여량을 돌려주고, 규칙(`RxRules.Count`)과 신환(`RxTreats.Count`)이 같은 것을 쓴다 → 한 줄을 두 번 누르지 않는다. 10분 한도 · 자리 확인 · 두 번 실패하면 그만 보기는 6-6절 그대로
- `ErpAuto.Uis/Calc/RxTreats.cs`(순수): 볼 줄 고르기 · 규칙에 걸린 차트 빼기 · 줄마다 신환 / 재진 · 신환주사
- `VisitPatientsRead.Charts`(차트번호 → 신규인가, JSON에 없음, 일꾼 안에서만)
- 트레이: `UisCells.Plan(day, settings, treats: true)`일 때만 이 칸을 계획한다. 기본값(false)은 웹과 같은 131칸(보기 파일 `uis-cells.json` 그대로). 웹 `uisCells.ts`는 바꾸지 않는다
- 보고서 2와 4 사이에 온 분은 보고서 2에 없으므로 세지 않는다(건수 칸과 같은 때의 숫자). 2에 있는데 4에 없는 분이 있으면 비운다
- 코드 하나에 약 12초(왼쪽 표 확인 + 오른쪽 표). 그날 쓴 코드 15개면 3분쯤 늘어난다. 확인한 의원 화면은 6-6절과 같은 창이라 새로 볼 것은 없다

## 7. 시간표 (`ErpAuto.Core/Schedule`, 순수 · 가짜 시계)

1. 켜기 켬이고, 채울 날(그날 것 = 오늘, 전날 것 = 어제)의 요일이 켜져 있고, 지금이 정한 시각 뒤이고, 그날이 끝나지 않았으면 → '때 됨'
2. 때 됨 → PC가 잠겨 있지 않고 마지막 사람 입력이 2분 넘었나 1분마다 본다. 넘으면 시작. 안 넘으면 '기다림' 알림
3. 시작 → 놓친 날 켬이면 7일 안 · `autoOnSince` 뒤의 끝나지 않은 날(옛날부터) + 오늘 것. 날마다: 엑셀 받기 → 칸 계획 → ERP 채우기
4. 저절로 회차의 엑셀 받기 중 사람 입력 → 보고서 하나 끝에서 멈춤 → 다시 2분 쉬면 이어서. 사람이 누른 회차 · ERP 단계는 입력으로 멈추지 않는다
5. 실패 → 8절 표대로. 다시 하는 까닭이면 10분 뒤(하루 세 번까지). [멈추기]는 실패가 아니다(그날 '멈춤', 다시 하지 않음, 놓친 날로도 채우지 않음 — [다시 하기]로만)
6. 23:59까지 못 함 → `E-AUTO-NOT-IDLE`(잠김이면 `E-AUTO-LOCKED`), 놓친 날로
- 끝난 날 = `done` · `zero` · `skipped` · `stopped` · 다시 하지 않는 `failed`. 놓친 날로 채우는 날 = 다시 하는 `failed` · `partial` · 기록 없음(`autoOnSince`부터)
- 켜기 문: `firstNowDone`이 참일 때만 켤 수 있다. 켜면 `autoOnSince` = 오늘, 끄면 null
- 사람 입력 견주기: 일꾼 `progress.inputAt` 뒤 1초 안의 입력 시각은 빼고 본다
- 도는 동안 `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)`, 끝나면 `ES_CONTINUOUS`로 푼다
- 깨기 · 시계 바뀜(`SystemEvents.PowerModeChanged` · `TimeChanged`)에 다시 셈
- 다음 때 글: `다음 채우기: 오늘 12/19(금) 19:30` · `다음 채우기: 내일 12/20(토) 19:30` · `다음 채우기: 12/22(월) 19:30` · `다시 해 보기: 오늘 19:45`

## 8. ERP 채우기

- `FillOptions { Auto, SkipConfirmed }`. `FillScript.Build(job, options)` · `Build(job, program, origin, options)`(끝에서 끝 시험의 가짜 ERP용)가 `sskErpFillStart(job, signal, {auto:true, skipConfirmed:true})` 셋째 인자를 붙인다. 옵션 없는 `Build(job)`는 지금 글자 그대로
- `ErpWindow.Open(job, options)`: 회차마다 그 쪽지 · 옵션으로 스크립트를 만들어 넣는다(`ErpWindowParts.Script`는 창 만들 때 한 번 정해져 바꾸지 않음). auto면 `Page.bringToFront`를 부르지 않는다. 최소화는 CDP가 아니라 트레이가 브라우저 프로세스의 맨 위 창을 Win32 `ShowWindow(SW_SHOWMINNOACTIVE)`로 한다
- **쪽지 하나는 한 번만**: erp-fill auto는 끝나면 `report:` → `drop`. `ErpWindow`는 `Reported`에서 `Page.removeScriptToEvaluateOnNewDocument`로 지운다(`KeepJob` 30분을 기다리지 않음). 같은 쪽지로 새 쪽이 열려도 erp-fill은 이미 보낸 쪽지 번호를 쪽 안 기억으로 보고 아무것도 안 한다. auto에서 붙음이 끊기면(`lost`) 다시 살펴보지 않고 `report:{s:"elsewhere"}`를 보낸다
- **ERP 단계는 끊지 않는다**: 화면 안 글만 바꾸므로 마우스 사용과 상관없다. 트레이는 그 쪽을 다른 주소로 옮기지 않는다(업무일지 1 · 2 저장 사이를 끊지 않게). [멈추기]는 이 단계가 끝난 뒤 남은 날을 시작하지 않는 것이다. CDP 이름 목록(11개)은 그대로다
- auto 판 글: 병원 줄 대신 `ERP 자동 마감이 채우는 중이에요. 끝날 때까지 이 창은 그대로 두세요.`
- `skipConfirmed`면 살펴보기 때 확정인 날은 열지 않고, 상태를 못 읽은 날은 채우기 바로 전에 다시 읽어 확정이면 건너뛴다(`skipped`에 셈)
- `report:` JSON = `{ s, days, cells, skipped, failed, missed, why }`. `why`는 정해 둔 목록: `rangeTypes.ts` `Block` kind 여덟(`dialog` · `todayOnly` · `noSaveBar` · `readOnly` · `noSaveButton` · `dateChanged` · `cellsMissing` · `unexpected`) · `draft`(저장 안 한 입력이 남음) · `load` · `w1` · `w2` · `none`. `ErpReport.Parse`가 다시 보고 모양이 아니면 버린다

트레이가 받은 것 → 상태 · 다시 하기:

| 받은 것 | 그날 상태 | 다시 | 까닭 번호 |
|---|---|---|---|
| `done`, `failed` 0 | `done`(칸 수) | — | — |
| `done`, `failed` > 0 · `failed` | `partial` | 10분 뒤(채우기만) | `E-AUTO-ERP-SAVE` |
| `blocked` `todayOnly` | `failed` | 안 함 | `E-AUTO-ERP-TODAY-ONLY` |
| `blocked` `readOnly` | `failed` | 안 함 | `E-AUTO-ERP-READ-ONLY` |
| `blocked` `dialog` | `failed` | 10분 뒤 | `E-AUTO-ERP-DIALOG` |
| `blocked` `cellsMissing` | `failed` | 10분 뒤 | `E-AUTO-ERP-CELLS` |
| `blocked` `noSaveBar` · `noSaveButton` | `failed` | 10분 뒤 | `E-AUTO-ERP-BUTTON` |
| `blocked` `dateChanged` | `failed` | 10분 뒤 | `E-AUTO-ERP-DATE` |
| `blocked` `draft` | `failed` | 10분 뒤 | `E-AUTO-ERP-DRAFT` |
| `blocked` `unexpected` | `failed` | 10분 뒤 | `E-AUTO-ERP-BLOCKED` |
| `stopped`(ERP 창 판에서 사람이 멈춤) | `stopped` | 안 함 | — |
| `login` | `failed` | 10분 뒤 | `E-AUTO-ERP-LOGIN` |
| `hospital` | `failed` | 안 함 | `E-AUTO-ERP-HOSPITAL` |
| `elsewhere` | `failed` | 10분 뒤 | `E-AUTO-ERP-PAGE` |
| 10분 안에 `report:` 없음 | `failed` | 10분 뒤 | `E-AUTO-ERP-STOPPED`(스크립트 지우고 쪽지 버림) |
| 쪽지가 `null`, 모두 진료 0건 | `zero` | — | — |
| 쪽지가 `null`, 그 밖 | `failed` | 10분 뒤(받기부터) | `E-AUTO-NO-VALUES` |

- 엑셀 받기 단계의 까닭(`E-AUTO-UIS-*` · `E-AUTO-AGENT` · `E-AUTO-BUSY` · `E-AUTO-FOLDER`)은 모두 10분 뒤 다시다. `E-AUTO-UIS-SCREEN`(판이 바뀌면 다시 해도 같음)과 `E-AUTO-UIS-SAVE-FILE`(환자 엑셀이 다운로드 폴더에 또 쌓일 수 있음)만 다시 하지 않는다
- ERP 상태(상태 줄 · ERP 연결 탭): 마지막 `report`가 `login`이면 '로그인 필요', 그 밖의 `report`면 '로그인됨'. [ERP 창 열기] · 트레이가 켤 때는 `Target.getTargets`의 탭 주소가 `ERP_URL`로 시작하면 '로그인됨', 아니면 '로그인 필요'. 아직 아무것도 못 봤으면 '확인 전'. 확인한 때 = 그 시각. 쿠키는 보지 않는다
- 쪽지 `hospital` = `ERP 자동 마감`, `source` = `uisarang`, `id` = `auto-<yyyyMMdd>-<무작위 8자>`. 칸 수 = 값이 있는 칸 수(`채움 · 칸 46개`)

## 9. 화면 글

시안 글은 시안 그대로 쓴다. 아래는 시안에 없는 상태의 글이다(`ErpAuto.Tray/Ui/Texts.cs` 한 곳).

| 자리 | 상태 | 글 |
|---|---|---|
| 켜기 | 꺼짐 | 꺼진 단추 + `꺼짐` |
| 켜기 | 켤 수 없음 | 도움 줄 `먼저 [지금 채우기]로 하루를 채워 ERP 숫자를 확인해 주세요.` |
| 상태 줄 의사랑 | 통계 꺼짐 | 점 빨강 `통계가 켜져 있지 않아요` |
| 상태 줄 의사랑 | 로그인 안 됨 | 점 빨강 `통계에 로그인이 안 돼 있어요`(시안 fail) |
| 상태 줄 ERP | 풀림 · 확인 전 | 점 빨강 `로그인이 풀렸어요` · 점 노랑 `확인 전` |
| 상태 줄 다음 | 꺼짐 · 도는 중 · 다른 쪽이 맡음 | `저절로 채우기 꺼짐` · `12/19 채우는 중` · `다른 프로그램이 시간표를 맡고 있어요` |
| ERP 연결 · ERP 창 | 풀림 · 확인 전 | 빨강 `● 로그인 필요` · 노랑 `● 확인 전` |
| ERP 연결 · 의사랑 | 꺼짐 · 로그인 안 됨 | 빨강 `● 켜져 있지 않음` · 빨강 `● 로그인 필요` |
| 채우는 중 도움 줄 | 사람이 누른 회차 | `직접 시작해서 마우스와 키보드를 써도 멈추지 않아요. 의사랑 통계 화면만 만지지 마세요. 약 n분 남음.` |
| 채우는 중 도움 줄 | ERP 단계에서 [멈추기] 뒤 | `ERP에 채우는 중이에요. 이 단계가 끝나면 멈춰요.` |
| 다 채움 | 받지 않은 보고서 있음 | 경고 줄 아래 `엑셀이 없어 비운 칸 n개` |
| 다 채움 | 총액을 못 믿어 비운 매출 칸 있음(AC-17005.5) | 직접 넣을 칸 줄 끝에 `도수 총금액(총액 못 읽음)` 꼴로 더함. 총투여량을 못 읽었으면 `씨암(총투여량 못 읽음)`, 뺄 수를 못 알아냈으면 `씨암(같이 있는 처방 못 읽음)` · `씨암 매출(같이 있는 처방 못 읽음)`(AC-17005.6 · 17024.10) |
| 마지막 못 함 알림 | 다시 하지 않는 실패 | 머리 `12/19 ERP 마감을 못 채웠어요` · 본문 `{지난 글}. 기록에 까닭을 남겼어요.` · [기록 보기] · [지금 다시] |
| 가져오기 거절 | 모양이 아님 · 64KiB 넘음 | `이 파일은 ERP 자동 마감 설정 파일이 아니에요.` |
| 닫기 물음 | 저장 안 함 | `저장하지 않은 것이 있어요. 저장할까요?` [저장] [저장 안 함] [취소] |

까닭 글(`AutoErrors.cs`). '지금 글'은 알림 본문 · 다시 할 것이 남은 기록 줄, '지난 글'은 끝난 실패 기록 줄 · 마지막 알림, '짧은 글'은 10절 3번:

| 번호 | 지금 글 | 지난 글 | 짧은 글 |
|---|---|---|---|
| `E-AUTO-UIS-LOGIN` | 의사랑 통계에 로그인이 안 돼 있어요 | 의사랑 통계에 로그인이 안 돼 있었어요 | 의사랑 통계 로그인 안 됨 |
| `E-AUTO-UIS-SCREEN` | 의사랑 통계 화면이 달라 누르지 않았어요 | (같음) | 의사랑 통계 화면 다름 |
| `E-AUTO-UIS-WINDOW` | 의사랑 통계에 모르는 창이 떠서 멈췄어요 | (같음) | 모르는 창 |
| `E-AUTO-UIS-DATE-SET` | 의사랑 통계에 날짜를 넣지 못했어요 | (같음) | 날짜 못 넣음 |
| `E-AUTO-UIS-SAVE` | 의사랑 엑셀을 저장하지 못했어요 | (같음) | 엑셀 저장 못 함 |
| `E-AUTO-UIS-SAVE-OPEN` | 의사랑 엑셀 저장 창이 뜨지 않았어요 | (같음) | 저장 창 안 뜸 |
| `E-AUTO-UIS-SAVE-NAME` | 의사랑 저장 창에 파일 이름을 넣지 못했어요 | (같음) | 파일 이름 못 넣음 |
| `E-AUTO-UIS-SAVE-FILE` | 의사랑에서 [저장]을 눌렀는데 엑셀이 안 생겼어요. 다운로드 폴더에 남은 엑셀이 없는지 봐 주세요 | (같음, 저절로 다시 안 함) | 저장했는데 파일 없음 |
| `E-AUTO-UIS-READ` | 받은 엑셀을 열지 못했어요 | (같음) | 엑셀 못 엶 |
| `E-AUTO-UIS-LEFT` | 받은 엑셀을 지우지 못했어요. 한셀 · 엑셀을 모두 닫아 주세요 | (같음) | 엑셀 못 지움 |
| `E-AUTO-UIS-SLOW` | 의사랑 통계가 응답하지 않아요 | 의사랑 통계가 응답하지 않았어요 | 의사랑 통계 응답 없음 |
| `E-AUTO-UIS-FORMAT` | 받은 엑셀 꼴을 읽지 못했어요 | (같음) | 엑셀 꼴 모름 |
| `E-AUTO-UIS-WRONG-DAY` | 받은 엑셀 날짜가 달라 쓰지 않았어요 | (같음) | 엑셀 날짜 다름 |
| `E-AUTO-NO-VALUES` | 받은 엑셀에 채울 숫자가 없어요 | 받은 엑셀에 채울 숫자가 없었어요 | 채울 숫자 없음 |
| `E-AUTO-ERP-LOGIN` | ERP 로그인이 풀렸어요. ERP 창에서 한 번 로그인해 주세요 | ERP 로그인이 풀려 있었어요 | ERP 로그인 풀림 |
| `E-AUTO-ERP-STOPPED` | ERP 창이 응답하지 않아요 | ERP 창이 응답하지 않았어요 | ERP 창 응답 없음 |
| `E-AUTO-ERP-SAVE` | ERP에 저장하지 못한 날이 있어요 | ERP에 저장하지 못한 날이 있었어요 | ERP 저장 못 함 |
| `E-AUTO-ERP-BLOCKED` | ERP 화면이 막혀 채우지 못했어요 | (같음) | ERP 화면 막힘 |
| `E-AUTO-ERP-DIALOG` | ERP에 안내 창이 떠 있어 채우지 못했어요. ERP 창에서 닫아 주세요 | ERP에 안내 창이 떠 있어 채우지 못했어요 | ERP 안내 창 |
| `E-AUTO-ERP-READ-ONLY` | 저장할 수 없는 ERP 아이디라 채우지 못했어요 | (같음) | ERP 읽기 전용 |
| `E-AUTO-ERP-CELLS` | ERP 화면에서 넣을 칸을 찾지 못해 채우지 않았어요 | (같음) | ERP 칸 못 찾음 |
| `E-AUTO-ERP-BUTTON` | ERP 화면에서 저장 단추를 찾지 못해 채우지 않았어요 | (같음) | ERP 저장 단추 없음 |
| `E-AUTO-ERP-DATE` | 채우는 동안 ERP 날짜가 바뀌어 멈췄어요 | (같음) | ERP 날짜 바뀜 |
| `E-AUTO-ERP-DRAFT` | ERP에 저장 안 한 입력이 남아 있어 채우지 못했어요. ERP 창에서 [되살린 입력 버리기]를 눌러 주세요 | ERP에 저장 안 한 입력이 남아 있어 채우지 못했어요 | ERP 저장 안 한 입력 |
| `E-AUTO-ERP-TODAY-ONLY` | ERP가 오늘 날짜만 고칠 수 있게 되어 있어 이 날은 못 채웠어요 | (같음) | ERP 오늘만 |
| `E-AUTO-ERP-PAGE` | ERP 창이 마감일지 화면이 아니에요 | ERP 창이 마감일지 화면이 아니었어요 | ERP 다른 화면 |
| `E-AUTO-ERP-HOSPITAL` | ERP에 로그인한 병원이 처음과 달라 멈췄어요 | (같음) | ERP 병원 다름 |
| `E-AUTO-NOT-IDLE` | PC를 계속 쓰는 중이라 못 했어요 | (같음) | PC 쓰는 중 |
| `E-AUTO-LOCKED` | PC가 잠겨 있어 못 했어요 | (같음) | PC 잠김 |
| `E-AUTO-BUSY` | 다른 채우기가 도는 중이에요 | 다른 채우기가 도는 중이었어요 | 다른 채우기 중 |
| `E-AUTO-AGENT` · `E-AUTO-FOLDER` | 의사랑을 누르는 도우미를 켜지 못했어요. 프로그램을 다시 깔아 주세요 | 의사랑을 누르는 도우미를 켜지 못했어요 | 도우미 못 켬 |
| `E-AUTO-CANCELLED` · `E-AUTO-DATE-RANGE` · `E-AUTO-PIPE-BAD` · `E-AUTO-PIPE-PEER` · `E-AUTO-UPDATE-*` | 기록에만(화면에는 `E-AUTO-AGENT` 글) | | |

- 못 함 알림 본문 = `{지금 글}. {로그인해 두시면 }{시각}에 다시 해요 ({두|한} 번 남음).` — `로그인해 두시면`은 `E-AUTO-UIS-LOGIN` · `E-AUTO-ERP-LOGIN`에만. 시안 `의사랑 통계에 로그인이 안 돼 있어요. 로그인해 두시면 19:45에 다시 해요 (두 번 남음).`과 같다
- 남은 시간 `약 n분 남음` = 지난 5번 걸린 시간의 가운데 값 − 지난 시간(1분 아래로는 1분). 기록이 없으면 4분에서 시작
- ERP 연결 '의사랑' 도움 글은 시안 그대로 둔다(`퇴근 전에 의사랑에 로그인해 둔 채로 두면 돼요.`). 통계가 꺼져 있으면 상태 줄 · 상태 칸이 알린다. U4 확인 뒤 통계가 늘 켜지지 않으면 TASK-11이 도움 글에 `통계 화면도 켜 둔 채로` 를 더하고 13절에 적는다

## 10. 기록 '자세히' 규칙

한 회차 줄의 '자세히'는 앞 것부터 맞는 하나:
1. 실패 · 멈춤: 다시 할 것이 남았으면 까닭의 '지금 글', 끝났으면 '지난 글'(9절). 끝난 실패 줄에 [다시 하기]
2. 기다린 분 > 0: `PC를 쓰는 중이라 {n}분 기다렸다가 함`
3. 앞 시도가 실패: `처음엔 {짧은 글} → 10분 뒤 다시`
4. 놓친 날: 그날 기록이 없으면 `그날 PC가 꺼져 있었음`, 있으면 `그날 못 했음`
5. 확정된 날 건너뜀: `ERP에서 확정된 날이라 건너뜀`
6. [지금 채우기], 또는 직접 넣을 칸이 늘 있는 하나보다 많은 날(저절로 · 기간 채우기도): `직접 넣을 칸 {n}개 남음`(n은 AC-17016.3 — 기록 파일의 '못 넣은 칸 수' 칸에 이 n을 적는다)
7. 그 밖: `엑셀 {n}개 받음 · 읽은 뒤 지움`

2 ~ 4에 걸린 날도 직접 넣을 칸이 늘 있는 하나보다 많으면 그 글 뒤에 ` · 직접 넣을 칸 {n}개 남음`을 잇는다(아무도 안 보는 회차에서 빈 매출 칸이 가려지지 않게).

'어떻게': 저절로 첫 시도는 다시 할 것이 남았을 때 `저절로 (첫 번째)`, 성공하면 `저절로`. 다시 한 시도는 `저절로 (두 번째)` · `저절로 (세 번째)`. 그 밖은 `놓친 날` · `지금 채우기`.

환자 줄을 본 회차는 `export` · 보고서 2 · 상태 `-` 줄이 하나 더 있다(채운 칸 = 본 줄 · 못 넣은 칸 = 수가 바뀐 줄 · 비운 칸 = 못 읽은 줄, AC-17017.5).

기록 파일 한 줄(탭 구분): `시각 · 회차 번호 · 단계(wait|export|plan|fill|done) · 채운 날 · 보고서 번호 · 상태 번호 · 받은 파일 수 · 채운 칸 수 · 못 넣은 칸 수 · 비운 칸 수 · 기다린 분 · 걸린 ms · 시도 · 어떻게(auto|missed|now|retry|range:{k}/{n})`. 기록 탭은 이 파일만 읽어 그린다. 끝에서 끝 시험은 칸 값에 남다른 수(예 `7340917`)를 넣어 기록에 없음을 본다.

## 11. 화면 사진 (마무리)

- `ErpAuto.Windows.Tests/TrayUi/ShotTests`가 시안 상태 아홉(`auto` · `codes` · `pick` · `erp` · `log` · `wait` · `running` · `done` · `fail`)의 지어낸 `TrayState`로 창과 알림을 그려 `Control.DrawToBitmap`으로 PNG를 쓴다. 환경 변수 `ERP_AUTO_SHOTS=<폴더>`가 있을 때만 쓴다(앱 코드에 시험 길 없음, 화면 사진 API 아님 — 우리 창만 그림)
- 견주기: 시안을 1440 너비로 찍은 것과 나란히 놓고 글 · 자리 · 단추를 본다. 100% 배율. 다른 곳은 고치거나 13절에 적는다

## 12. 의원 PC에서 본 것 · 아직 모르는 것

닫힌 것(2026-12-19):
- **윈도 계정**: 의사랑 PC 윈도 계정은 **관리자 계정이다**(사용자 확인). 설치 때 UAC 한 번 + '가장 높은 권한' 예약 작업으로 간다. 표준 사용자 계정 길은 만들지 않는다
- **U1 엑셀 단추 뒤 창**: 보통 윈도 저장 창(`#32770`)만 뜬다. 파일 이름 칸 id 1001(이름이 미리 듦) · `저장(&S)` id 1 · `취소` id 2 · 처음 폴더 '다운로드'. 다른 물음 창 없음, 저장 뒤 한셀 · 엑셀이 켜지지 않음 → 6절대로 만든다. 모르는 창 멈춤은 지킴이로 남긴다
- **U2 날짜(거의)**: `dateTimePicker` 둘(시작 · `pnlDate` 안 끝), UIA Value는 없을 수 있음(12-21) → 창 글로 읽고 키 말로 넣음, 값 `yyyy-MM-dd`. 다시 읽기 확인은 남긴다 → TASK-7에서 만든다
- **U5 검색 끝**: `frmSearch`가 떴다 닫히고 `btnSearch`가 다시 켜지면 끝(하루 0.2~0.4초). 2분 한도는 남긴다
- **보고서 창 종류 · 엑셀 단추**: 6절 표. 일일수입통계 아래쪽 표는 환자 줄일 수 있어 받지 않는다

열린 것. 그 전에는 처음 값으로 만들고 가짜 FStat로 시험한다:

| # | 모르는 것 | 처음 값(안전) | 확인하면 | TASK |
|---|---|---|---|---|
| U3 (일부 닫힘) | 위 표 줄 누르기. 안 것: 검색 뒤 첫 위 줄 자동 선택 · 아래 표 머리 글 `보고서이름-[줄 이름]` · 다른 줄 한 번 클릭으로 바뀜 · 줄 높이 약 18px · 머리 줄 하나. 모르는 것: 하루 검색에 합계 줄이 있나 · 클릭 자리 | 아래 표를 그대로 받아 위 표 수와 맞을 때만 받고, 아니면 한 번 클릭 다섯 번까지, 끝내 안 맞으면 `missing`(6절, REQ-17022). 어림해 넣지 않음 · 두 번 누르기 없음 | 클릭 자리를 실제대로 | 11 |
| U4 | 의사랑에 로그인하면 통계(FStat)도 늘 켜져 있나 · FStat 로그인 창 모양 | FStat을 켜지 않고 글을 넣지 않는다. 없거나 로그인 창이면 `E-AUTO-UIS-LOGIN` | 로그인 창 지문을 더하고, 필요하면 도움 글을 고침(9절) | 11 |
| U6 | 조건 값이 웹 탭 숫자와 같나 | 처음 값 그대로: 조건 셋 '전체' · '전체' · '전체', `과세포함` 꺼짐(사용자 화면) — 우리는 바꾸지 않고 다르면 `E-AUTO-UIS-SCREEN` | 하루치를 웹 탭과 견줘 정함 | 11 |
| U13 | 예약환자통계 창 차례 · 창 종류(따라 보기가 거기서 끊김) | `frmTwoGrid` · `btnExcel1` · `btnExcel2`일 때만 5 · 6을 받고, 아니면 5 · 6만 빔(회차 실패 아님, AC-17020.2) | 6절 표를 실제대로 | 11 |
| U7 | ERP 계정이 병원을 바꿀 수 있나 | 켜기 처음 값 꺼짐 + 첫 [지금 채우기]를 사람이 본 뒤에만 켤 수 있음(AC-17002.6) | 바꿀 수 있으면 병원 이름 해시 견주기(AC-17020.4) | 12 |
| U8 | 실제 엑셀 꼴(`.xls`. 27,413바이트 하나는 512의 배수가 아니라 HTML · XML 글자일 수 있음, 10,752바이트는 BIFF8일 수 있음) · 라벨 줄 | 앞 바이트로 넷(BIFF8 · xlsx · HTML · SpreadsheetML)을 골라 읽고 그 밖은 `E-AUTO-UIS-FORMAT` | 실제 꼴에 맞춰 넓히고 가짜 책을 더함 | 12 |
| U9 | ERP 로그인이 창을 닫은 뒤에도 남나 · 최소화한 창에서 저장이 되나 | 창을 닫지 않고 초점 없이 최소화(`--disable-backgrounding-occluded-windows`는 이미 있음) | 남으면 끝난 뒤 닫는다 | 12 |
| U10 | PC가 잠김 · 모니터 꺼짐일 때 UIA · CDP가 되나 | 잠겨 있으면 시작하지 않고 기다림(`E-AUTO-LOCKED`). 모니터 꺼짐은 그대로 함 | 잠겨도 되면 잠김 기다림을 뺌 | 12 |
| U11 | 이 ERP 계정이 '오늘만 고침'(`todayOnly`)으로 막혀 있나 | 막힌 날은 `E-AUTO-ERP-TODAY-ONLY`로 다시 하지 않음 → 전날 것 · 놓친 날은 안 됨을 기록 · 알림으로 앎 | 막혀 있으면 그 의원은 '그날 것'만 쓰라고 README에 적음 | 12 |
| U12 | 도우미 ERP 창과 이 프로필이 서로 로그인을 끊나(계정 하나에 세션 하나) | 따로 막지 않음. `login`이 되풀이되면 알림으로 앎 | 끊으면 README에 '한쪽만 쓰기'를 적음 | 12 |

따라 보기 도구(uis-probe 1.1 `watch`, 관리자 권한)는 저장소 밖 도구다. 남은 것(U3 · U13)을 다시 본 뒤 결과를 `uis-probe-findings.md`에 적고 TASK-11 · 12를 한다.

## 13. 시안 · 조사와 다른 곳

시안이 이긴 것(조사 문서와 다름):
1. 쉬는 시간 **2분**(조사 10분) · 다시 하기 **10분 뒤 하루 세 번**(조사 여섯 번) · 놓친 날 **최근 7일** · **19:30, 월~토 켬 · 일 끔**(조사는 평일 · 토 시각 따로) · **그날 것 / 전날 것**(조사 오늘 · 어제)
2. 진료 시간 칸 · 기다리는 끝 시각 · 받을 보고서 체크 · 사유 글 · 병원 이름 · 이미 적힌 날 · 브라우저 · 알림 · 기록 보관 · 시간표 맡는 쪽 · [시험: 엑셀만] 칸은 **만들지 않는다**(시안에 없음). 정한 값은 3절 '고정 값'
3. 판 처음 값 1.0.0(조사 0.1.0) — 시안 아래 줄 `판 1.0.0`
4. 세 번 = 처음 + 다시 두 번으로 읽었다(시안 fail `19:45에 다시 해요 (두 번 남음)` · 기록 `저절로 (세 번째)` · `못 함`)

시안에 없어 정하거나 바꾼 것:
5. 켜기 처음 값 **꺼짐**(시안은 켠 모습)이고, 사람이 [지금 채우기]로 하루를 끝내기 전에는 켤 수 없다(도움 줄 9절). U7 때문이다
6. 9절 글(시안에 없는 상태) · 10절 '자세히' 규칙 · 닫기 물음 · 가져오기 거절
7. 확정된 날: 저절로 회차 · 기간 채우기는 건너뛰고, 기록 '어떻게'가 지금 채우기인 회차만 덮어쓴다(AC-17013.4)
8. '채울 요일'은 채울 날의 요일로 본다(전날 것이면 그다음 날 아침에 돈다)
9. 아래쪽 표를 맞추지 못한 날은 그 칸을 '직접 넣을 칸'에 더해 보인다(시안 `직접 넣을 칸 3개`의 n이 늘 수 있음). 엑셀 받기는 시안대로 `n/6`(맞춰 보기로 더 받은 파일은 세지 않음)
10. 사람이 누른 회차([지금 시작] · [지금 채우기] · [지금 다시] · [다시 하기])는 입력으로 멈추지 않아 채우는 중 도움 줄이 시안과 다르다(9절). 저절로 회차도 ERP 단계는 입력으로 멈추지 않는다(시안 '만지면 잠깐 멈췄다가'는 엑셀 받기 단계에만 맞음)
11. ERP 창 판의 병원 줄은 auto일 때 `ERP 자동 마감이 채우는 중이에요. 끝날 때까지 이 창은 그대로 두세요.`(8절) — ADR-076의 '사람이 병원 이름을 보는 확인'이 없어지는 대신 켜기 문 · U7 · 병원 해시(TASK-12)로 막는다
12. 독립 검토(2026-12-19)로 바꾼 짜임: `ErpAuto.sln` 따로 · `ErpAuto.Core`가 `Precheck.Core`를 참조하지 않음 · 관 답 1MiB · `codes`는 하루씩 30번 · `update`에 판 · 해시 · 서명 · 예약 작업 XML · 받는 폴더 줄 권한 · 오류 덤프 빼기

## 13-1. 기간 채우기 (REQ-17023, TASK-14, 명세 고침 6)

- 화면: '지금 채우기' 묶음에 `채울 날` 라디오. `기간`이면 시작 · 끝 날짜 고르기(같은 날짜 고르기 부품 둘)와 셈 글, [기간 채우기 시작]. 글은 `Ui/Texts.cs` 한 곳.
- 명령: `UiCommandKind.FillRange`(시작 · 끝)와 `RetryRange`(날 목록). `RunEngine`이 날마다 `DayJob(day, RunHow.Range, RetryFrom.Export, null)`을 만들어 한 차례로 돈다. `RunHow.Range`는 사람이 누른 회차 규칙(`byPerson: true` · 저절로 다시 없음 · 놓친 날 안 됨 — `ScheduleRules.After` · `DaysToFill`에서 `Now`와 같이)을 따르고, 상태 파일 '어떻게'는 `range`(State.cs `RunHow` 글 바꾸기에 더함), 기록 줄은 `range:{k}/{n}`(`LogLine.cs`)이다. `LogRows`는 range 줄을 날마다 한 줄로 그린다.
- 40분 한도: `RunDays`의 `KeepGoing`을 Range 차례에서는 보지 않는다. 같은 까닭 번호 두 날 잇달음 · [멈추기]면 남은 날을 '안 한 날'로 세고 끝.
- 알림: `RangeView`(시작 · 끝 · k · n · 채움 · 건너뜀 · 못 함 날과 까닭 번호 · 안 한 날 수). 채우는 중은 `tRun`에 첫 줄 하나를 더한 꼴, 끝은 `tDone` 자리의 새 꼴(시안 `rangedone`).
- 시간표: 기간이 도는 중에 때가 오면 지금 회차처럼 기다림으로 두고 기간이 끝난 뒤 쉬는지 보기.
- 마지막 다시 검토(명세 고침 8): 검색 표시는 누르기 전 바쁨을 빼고 촘촘히 봄(AC-17011.4) · [멈추기]는 일꾼에 붙는 중에도 남김(AC-17016.2) · 기간 중 설정 명령은 줄 밖에서 바로, 밀린 Tick은 하나로(AC-17023.3) · 한 날 예기치 않은 오류는 그날 못 함 + 화면 풀기(AC-17009.6) · 기간 한 날은 `done`일 때만 켜기 문(AC-17002.6) · 실패 답에도 보고서 2 코드 줄(AC-17015.2, `AgentMessages.Fail`에 `rows`) · 관 읽기는 `BufferedStream`으로.
- 마지막 고침(명세 고침 7): 확정된 날 건너뛰기는 `How != Now`일 때(`FillOptions.SkipConfirmed`), 기간 채우기 한 날 `done`도 `firstNowDone`을 켠다, 보통 회차 `약 n분 남음`은 `RunView`의 남은 보고서 수로 셈(AC-17016.2). 저장 창 파일 이름 칸의 할아버지는 `ComboBoxEx32`(옛 꼴 · 의원 PC) 또는 `FloatNotifySink`(윈도 11 새 꼴, 이 PC)다(AC-17011.10).
- 시안과 다른 곳: 빨강 `고를 수 없는 기간이에요 …`는 시안에 없다. 채우는 중 도움 줄은 시안의 저절로 회차 글 대신 사람이 누른 회차 글(AC-17016.2)이다. 기록 줄의 까닭 글은 시안 예시가 아니라 9 · 10절 글이다.

## 14. 나중 (이 명세에 TASK 없음)
- **비트 의원**: `IClosingSource` 자리에 비트 소스(도우미의 `Precheck.Core/Closing` C# 셈, DB 읽기, 일꾼 필요 없음). EMR 고르기(`C:\DrBIT50` · `C:\ysr2000`)
- **웹앱 도우미에 싣기**: `Precheck.Helper`가 `ErpAuto.Core`를 참조해 같은 시간표를 돌리고 같은 예약 작업을 부른다. `scheduleOwner = helper`
- **TS 셈 은퇴**: 도우미 싣기 때 웹 → 도우미 → C# 셈 하나로 합친다. 그때까지 보기 파일이 둘을 묶는다
- 웹 `erp_settings`의 의사랑 코드 설정 가져오기

## 15. 울타리 · 위험

- 경계: 일꾼이 받는 것은 **정해 둔 명령 여섯 + 서명된 새 판**뿐이다. 그 밖에는 일꾼이 무엇을 누르거나 읽을지 바꿀 길이 없다
- 시험이 보는 것: 일꾼이 싣는 어셈블리 전부 네트워크 없음(참조 + 글자, `Precheck.Core.dll` 없음) · 관 답 · 기록 · 상태 파일에 `FAKE_TEXTS` · 칸 값 없음 · 비밀번호 · 로그인 칸 · 화면 사진 · 의사랑 폴더 쓰기 · 레지스트리 쓰기 없음(글자, 설치 스크립트 오류 보고 줄만 예외) · CDP 이름 목록 11개 · 포트 인자 없음 · 부르는 AutomationId 목록 · 보고서 1의 `btnExcel2` 없음 · exe가 시험 깃발을 받지 않음
- 받는 폴더 줄: 설치가 `%ProgramData%\Seoseungkwan`(주인 BA · 물려받기 끊음 · SY/BA 모두 · Users 읽기) → `ErpAuto` → `out`(주인 BA · 물려받기 끊음 · SY/BA 모두 · Users 없음)을 만들거나 다시 맞춘다. 일꾼은 칸마다 다시 지점 · 주인 · Users 쓰기를 보고, 지울 때 다시 지점을 따라가지 않는다(보통 사용자가 먼저 만든 폴더 · 이음점으로 높은 권한 지우기를 엉뚱한 곳에 쓰지 못하게)
- 오류 덤프: 설치가 `HKLM\SOFTWARE\Microsoft\Windows\Windows Error Reporting\ExcludedApplications`에 `ErpAutoAgent.exe`, `…\LocalDumps\ErpAutoAgent.exe`에 `DumpCount` 0을 적고, 일꾼은 `WerAddExcludedApplication` · `SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX)`를 부른다(메모리의 환자 줄이 덤프로 남거나 보내지지 않게)
- 남는 위험(받아들임, ADR-095): 같은 사용자의 보통 권한 프로그램은 `ErpAuto.exe`에 끼어들 수 있다 — 그래도 일꾼에게는 명령 여섯만 보낼 수 있다. 사용자 환경 변수의 `COR_PROFILER` 등이 높은 권한 .NET 작업에 닿을 수 있다 — 일꾼은 켤 때 `COR_ENABLE_PROFILING` · `COR_PROFILER` · `COMPlus_*`가 있으면 기록하고 끝난다(이미 실린 뒤라 완전히 막지는 못함)
- 위험: FStat 판이 바뀌면 지문이 달라 멈춘다(잘못 누르지 않음) → 알림. ERP 화면이 바뀌면 칸을 못 찾아 멈춘다(erp-tab과 같음). 의원 PC 확인 전에는 아래쪽 표 둘을 못 받아 몇 칸이 빈다. 사람이 저장 전에 보지 않아 틀린 숫자는 다음 날 알게 된다. 유비케어 사용 계약의 자동 조작 제한은 그 병원이 확인한다(12-10 결정)
- 시험 자리: 이 PC의 보통 권한 시험은 진짜 SYSTEM · Administrators만 폴더에 쓸 수 없다 → 폴더 권한은 **권한 글(SDDL)을 견주고**, 읽기 · 지우기는 내 권한 임시 폴더에서 한다. 높은 권한이 있어야 하는 시험(`Category=Elevated`)은 `erp-auto.yml`의 관리자 러너에서 돈다. 관 이름 · 폴더 · 시계 · 운전기 바꿔 넣기는 같은 프로세스 안 생성자로만 한다(exe 깃발 없음)
- 다른 갈래와 겹칠 파일: `Precheck.Core/Update/*` · `Precheck.Core/Erp/{ErpWindow,FillScript}.cs` · `erp-fill/` · `docs/ADR.md` · `CLAUDE.md`. 합칠 때 둘 다 남긴다

## 16. 마무리 (1판: TASK-8 뒤 · 2판: TASK-12 뒤)

ssk-finish-check 차례:
1. **큰 고침**(도우미 C# · 새 exe)이라 도우미 전체 시험: `dotnet test helper/Precheck.sln` · `dotnet test helper/ErpAuto.sln`(윈도, 이 PC) + `npx vitest run helper/tests` + `npx vitest run erp-fill` + `npx vitest run src/guardrails.test.ts` + `tsc --noEmit` · `npm run lint` · `npm run build`(웹은 안 바뀌었음을 확인). `erp-auto.yml`의 `Category=Elevated`도 초록
2. 화면 사진: 11절 아홉 상태를 시안과 나란히 보고 다른 곳을 고친다
3. 독립 검토 한 번(이 명세 · ADR-095 · 바뀐 파일 전부)
4. 판 `erp-auto-v1.0.0` 내기 → zip을 의원 PC 설치용으로 넘기기(ssk-clinic-pc-files) → 의원 PC 따라 보기(U3 · U13) → 하루치 확인(AC-17020.5) → 켜기 → 2판 TASK-9 ~ 12
