# 조사·설계: ERP 자동 마감 (따로 도는 윈도 exe, 의사랑 먼저)

> 2026-12-19 · 갈래 `feat-erp-auto` · **조사·설계만 했다. 제품 코드 없음.** 설정 창 시안은 승인됨(`docs/mockups/erp-auto/`).
> 범위(사용자 결정): 지금은 **따로 도는 exe만**, 첫 대상은 **의사랑**. 웹앱(`src/`)은 고치지 않는다. 비트 · 웹앱 도우미에 싣기는 맨 끝 '나중' 절에만 적는다.
> 환자 값 · PC 이름 · 병원 이름은 이 문서에 없다. 'TODO' 표시는 시간이 없어 얇게 쓴 곳이다.

## 0. 한 줄 요약

- 정한 시각이 되면 → PC가 쉬는지 본다 → **높은 권한 일꾼**이 의사랑 '통계'(FStat)에서 엑셀 6개를 받는다 → 일꾼 안에서 바로 읽어 **합계 숫자만** 남기고 엑셀을 지운다 → 보통 권한 트레이 프로그램이 칸 값을 만들어 → 도우미와 같은 **브라우저 창(CDP)** 으로 ERP 마감일지에 넣는다 → 숫자 없는 기록을 남긴다.
- 이미 있는 것이 많다. ERP 창 열기 · 채우기 · 쪽지 검사 · 새 판 받기 · 한 개만 잠금은 **그대로 다시 쓴다**. 새로 짓는 것은 FStat 누르기 · 의사랑 셈 C# 옮기기 · 시간표 · 트레이 · 설치뿐이다.
- 의사랑 셈은 C#으로 옮긴다(약 1,300줄 TS → C# 약 1,600~1,900줄). 옛 ERP 도우미 의사랑판(`feat-erp-uisarang` 갈래 `helper-erp/`)에 C# 읽기 약 2,000줄이 있어 **머리를 떼고 시작**할 수 있다. 맞음은 TS가 만든 **보기 파일(golden vectors)** 로 증명한다.

## 1. 다시 쓰는 것 표

| 파일 | 하는 일 | 처리 |
|---|---|---|
| `helper/src/Precheck.Core/Erp/CdpClient.cs` | 브라우저와 관(pipe)으로 CDP 말하기 | **그대로** |
| `helper/src/Precheck.Core/Erp/ErpWindow.cs` | 창 하나 차례: 탭 붙기 · 신호 통로 · 프로그램 넣기 · 바쁨 | **그대로 + 작은 더하기**: 새 신호 `report:{숫자}` 받는 사건 하나(옛 세 낱말은 그대로, 웹 도우미 영향 없음) |
| `helper/src/Precheck.Core/Erp/FillJobCheck.cs` | 채울 쪽지 다시 보기(웹과 같은 보기 파일) | **그대로** |
| `helper/src/Precheck.Core/Erp/FillScript.cs` | erp-fill.js + 쪽지를 한 글로 | **그대로 + 덧붙임**: `Build(job, options)` 겹쳐 쓰기로 `{auto:true}` 셋째 인자 |
| `helper/src/Precheck.Core/Erp/erp-fill.js` (`erp-fill/src/*` 빌드 결과) | ERP 화면 안에서 날마다 채우고 두 번 저장 | **고침(뒤로 맞음)**: auto면 살펴보기 뒤 승인 없이 시작, 끝·멈춤·로그인 화면을 `report`로 알림. auto가 없으면 지금과 똑같다 |
| `helper/src/Precheck.Core/Erp/ErpCommands.cs` · `ErpErrors.cs` | `erp.open` 명령(웹 → 도우미) | 안 씀(트레이가 창을 직접 맡음). 오류 번호만 같이 씀 |
| `helper/src/Precheck.Windows/Erp/BrowserFinder.cs` · `BrowserProcess.cs` · `CleanProcess.cs` | 크롬 → 엣지 찾기 · 포트 없이 `--remote-debugging-pipe`로 켜기 · 손잡이 안 물려주기 | **그대로**(프로필 폴더만 `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\…`) |
| `helper/src/Precheck.Windows/Erp/ErpWindowHost.cs` · `ErpWindowLauncher.cs` · `ErpPipe.cs` | 따로 켠 `--erp` 프로세스가 창을 쥠 | **안 씀**. 트레이는 오래 사는 프로세스라 `ErpWindow`를 제 안에서 바로 쥔다(결과 신호를 바로 받으려고). 관 이름 · 잠금 이름만 본뜸 |
| `helper/src/Precheck.Windows/Serve/SingleInstance.cs` | 이름 있는 뮤텍스 잡기 | **그대로**(새 이름) |
| `helper/src/Precheck.Core/Update/*` · `Precheck.Windows/Update/*` (약 2,100줄) | 알림 파일 → zip → 해시 · 서명 → 바꾸기 → 되돌리기 | **옮김(작게)**: `UpdateManifest.ReleasePrefix` · zip 이름 · exe 이름 · 알림 주소가 상수라 '제품 이름표' 하나를 받게 바꾼다. 도우미는 처음 값 그대로 |
| `helper/src/Precheck.Windows/UChartAutomation.cs` | 비트 화면 누르기 틀(DPI · `SendMessageTimeout` · `#32770` 모으기) | **본뜸**(새 FStat 운전기의 틀) |
| `helper/src/Precheck.Windows/DpapiProtector.cs` | 이 PC 암호화 | 지금은 안 씀(설정에 비밀이 없다) |
| `src/lib/parsers/uisarang/erp/*` · `src/lib/parsers/uisarang/{cells,kind,labels}.ts` · `src/lib/parsers/common.ts` | 엑셀 → 하루 합계 | **C#으로 옮김**(§5) |
| `src/lib/erp/{uisCells,uisDay,job}.ts` · `settings.ts` 의사랑 부분 | 합계 + 코드 설정 → 131칸 → 쪽지 | **C#으로 옮김**(§5) |
| `src/lib/erp/uisList.ts` · `uisText.ts` | 화면 표 149줄 · 확인할 것 글 | 쪽지에 필요한 것만 옮김(줄 차례 · 글은 안 옮김, 경고는 번호로만) |
| `src/lib/erp/fillJob.cases.test.json` | 쪽지 보기 파일(TS · C# 같이 씀) | **그대로**, 새 보기 파일의 본보기 |
| `helper-erp/src/Erp.Core/Uisarang/*` (갈래 `feat-erp-uisarang`, 합쳐지지 않음) | 옛 의사랑판 C# 읽기: `XlsRows`(ExcelDataReader BIFF8) · `UisIncome` · `UisRx` · `UisVisits` · `UisPatients` · `UisAge` · `UisRules` | **가져다 고침**: `XlsRows`는 거의 그대로, 나머지는 지금 TS와 다른 곳이 있어 TS를 기준으로 맞춘다 |

## 2. 짜임 (글 그림)

```
의원 PC (윈도 사용자 한 명, 로그인 상태)
┌───────────────────────────────────────────────────────────────────────┐
│ [보통 권한] ErpAuto.exe (트레이)                                        │
│   ├ 설정 창 · 트레이 아이콘 · 결과 목록                                   │
│   ├ 시간표(앱 안 시계) · 쉬는지 보기(GetLastInputInfo) · 다시 하기 · 놓친 날 │
│   ├ 칸 계획(UisCells) → 쪽지(UisJob) → FillJobCheck                      │
│   ├ ErpWindow + CdpClient ──관(pipe)──▶ 크롬/엣지 (보통 권한, 전용 프로필) │
│   │                                       └ erp-fill.js(auto) → ERP 마감일지│
│   └ 새 판 확인(6시간마다, 정해 둔 host 넷만)                               │
│            │ 이름 있는 관(숫자만 오감: 날짜 · 종류 · 합계 · 상태 번호)       │
│            ▼                                                          │
│ [높은 권한] ErpAutoAgent.exe (설치 때 한 번 허락한 예약 작업으로 켬)          │
│   ├ FStat 운전기(UIA · Win32): 보고서 열기 · 날짜 · 검색 · 엑셀 저장        │
│   ├ 받는 폴더 %ProgramData%\Seoseungkwan\ErpAuto\out\<회차> (관리자만)     │
│   └ 읽기(XlsRows + UisErpRead) → 합계만 → 파일 바로 지움                   │
│            │ UIA (같은 높은 권한이라 UIPI에 안 막힘)                        │
│            ▼                                                          │
│ 의사랑 FStat.exe (높은 권한, 직원이 켜고 로그인해 둠)                       │
└───────────────────────────────────────────────────────────────────────┘
바깥으로 나가는 것: 브라우저 → ERP 사이트 · 트레이 → 새 판 알림 파일 · GitHub 릴리스. 일꾼은 네트워크 없음.
```

## 3. 높은 권한 + 관(IPC) 설계

- **왜 둘로 나누나**: 의사랑이 높은 권한이라 누르는 쪽도 높아야 한다. 하지만 브라우저(ERP)는 높은 권한으로 돌면 안 된다. 그래서 FStat만 누르는 작은 일꾼만 높게 둔다.
- **켜는 길**: 설치 때 UAC 한 번 → 예약 작업 둘을 적는다.
  - `ErpAuto Agent`: 그 사용자 · '가장 높은 권한' · 로그인했을 때만 · 트리거 없음(부를 때만). 작업 보안 글에 그 사용자 '실행'을 준다 → 트레이가 UAC 없이 `RegisteredTask.Run`.
  - `ErpAuto Tray`: 로그인 때 · 보통 권한. (Run 레지스트리 대신. 일꾼이 새 판 뒤 트레이를 보통 권한으로 다시 켤 때도 이 작업을 부른다.)
  - uiAccess는 안 쓴다(서명 인증서가 필요).
- **어디에 까나**: 프로그램은 모두 `%ProgramFiles(x86)%\Seoseungkwan\ErpAuto\app`(관리자만 쓸 수 있음). 높은 권한 작업이 사용자가 바꿀 수 있는 폴더의 exe를 켜면 권한을 빼앗길 수 있어서다. 설정 · 기록 · 브라우저 프로필은 `%LOCALAPPDATA%\Seoseungkwan\ErpAuto`.
- **관 이름**: `seoseungkwan-erpauto-agent-<사용자 SID>-<세션>`. 일꾼이 만든다. 보안 글: 그 사용자만 읽기·쓰기, NETWORK 막음, 무결성 표시 보통(보통 권한 트레이가 붙을 수 있게).
- **서로 확인**: 일꾼은 붙은 쪽 PID의 exe가 설치 폴더의 `ErpAuto.exe`이고 같은 세션인지 본다. 트레이는 상대 PID의 exe가 설치 폴더의 `ErpAutoAgent.exe`인지 본다(`GetNamedPipeClientProcessId` · `QueryFullProcessImageName`).
- **명령은 셋뿐**: `check`(FStat 떠 있나 · 화면 지문 · 판) · `export {date, kinds[]}`(날짜는 오늘부터 62일 전까지, 종류는 정해 둔 6개) · `cancel`. 경로 · 화면 이름 · 스크립트를 받는 자리가 없다.
- **답은 숫자뿐**: 보고서마다 `ErpUisRead`(합계 · 날짜 · 처방 코드 · 처방명 · 못 찾은 칸 이름) 또는 거절 번호. 환자 줄은 일꾼 안에서만 읽고 수로 바뀐다. 트레이가 뚫려도 관으로 환자 값이 나올 길이 없다.
- 일꾼은 일이 없으면 5분 뒤 끝난다. DLL은 앱 폴더 · System32에서만 부른다(`SetDefaultDllDirectories`).
- TODO: 의원 윈도 계정이 관리자 계정인지(표준 사용자면 이 길이 안 된다 — §8).

## 4. 시간표 설계

- **앱 안 시계로 한다**(트레이가 로그인 때 켜짐). 예약 작업 시각 트리거는 안 쓴다. 까닭: 쉬는지 기다리기 · 10분 뒤 다시 · 놓친 날 · 진료 시간 막기가 어차피 앱 안에 있어야 하고, 시각을 바꿀 때마다 작업을 다시 적지 않아도 된다. 잠들기 · 깨기는 `SystemEvents.PowerModeChanged`로 깰 때 다시 계산한다.
- **돌기 차례**
  1. 정한 시각(평일 · 토요일 따로, 일요일 끔)이 지났고 오늘 할 날이 남았다.
  2. **진료 시간 안이면 절대 안 돈다**(요일마다 시작 ~ 끝). 돌다가 진료 시간이 되면 다음 안전한 자리에서 멈춘다.
  3. 손 놓은 지 10분(설정) 넘을 때까지 1분마다 본다(`GetLastInputInfo`). 기다리는 끝 시각(기본 23:30)이 지나면 그날은 실패 번호 `E-AUTO-NOT-IDLE`로 두고 다음 회차에 채운다.
  4. 도는 중 사람 입력이 생기면(우리가 넣은 입력 시각은 빼고 견줌) 다음 안전한 자리에서 멈추고 우리가 연 창만 닫는다 → 다시 쉬기를 기다린다.
- **다시 하기**: 실패하면 10분 뒤. 하루 6번까지(설정). 넘으면 다음 날 회차의 '놓친 날'이 된다.
- **놓친 날**: 상태 파일(날짜마다 `done` · `zero` · `failed:<번호>` · `partial`)을 보고, 마지막으로 끝난 날 다음 ~ 오늘을 옛날부터 한다. 최대 7일 앞까지(설정), 설치한 날보다 앞은 안 한다. 한 회차 시간 한도(기본 40분)를 넘으면 다음 회차에 이어 한다.
- **두 단계 따로 다시**: 엑셀 받기가 끝난 합계 숫자는 트레이 메모리에만 둔다(파일 · 기록에 안 남김). ERP 채우기만 실패했으면 다시 받지 않고 채우기만 다시 한다. 트레이가 다시 켜졌으면 받기부터.
- **한 PC에 하나만**: 시간표를 돌리는 쪽은 뮤텍스 `Global\Seoseungkwan.ErpAuto.Schedule`를 잡은 쪽뿐이다(다른 사용자 세션에서 열 수 없으면 '잡혀 있음'으로 본다). 설정 깃발 `scheduleOwner`(`standalone` · `helper`)가 맞는 쪽만 잡으려 한다. 둘 다 깔려도 깃발이 하나고 뮤텍스가 둘째를 막는다. FStat 누르기는 일꾼 뮤텍스 `Global\Seoseungkwan.ErpAuto.Fstat`로 한 번 더 막는다.
- **ERP 로그인 풀림**: 채우기 프로그램이 로그인 화면을 `report:login`으로 알린다 → 트레이 알림 "ERP 창에서 한 번 로그인해 주세요" → 그날은 남겨 두고 10분 뒤 다시.
- **이미 적힌 날**: 확정(`confirmed`)된 날은 늘 건너뛴다. 그 밖에 이미 적힌 날은 설정(기본 '건너뛰기'). 우리가 저장하다 만 날(상태 `partial`)만 덮어쓴다.

## 5. 의사랑 셈 C# 옮기기

### 5-1. 옮길 TS (엑셀 바이트 → 채울 값, 시험 파일 뺌)

| 단계 | TS 파일 | 줄 | C# 자리 | 메모 |
|---|---|---|---|---|
| 바이트 → 줄·칸 | `src/lib/parsers/common.ts` `readGrid` · `sniffFormat` · `tidy` | ~110 | 일꾼 `XlsRows` | TS는 SheetJS로 xlsx · xls · html · csv. C#은 ExcelDataReader 3.9.0(옛 ADR-050). 실제 FStat 꼴(.xls BIFF8로 짐작)은 §8 |
| 머리 줄로 종류 | `src/lib/parsers/uisarang/kind.ts` `findHeader` | ~133 | 일꾼 `UisKind` | 6종 |
| 라벨 `[조 회 일]` · 조건 | `src/lib/parsers/uisarang/labels.ts` | 125 | 일꾼 `UisLabels` | 하루 · 미래 · '전체' 검사 |
| 칸 읽기 | `src/lib/parsers/uisarang/cells.ts` | 91 | 일꾼 `UisCells0` | 숫자 · 날짜 · 빈칸 · 원 미만 버림 |
| 날짜 | `src/lib/analytics/dates.ts` 일부(`isYmd` · `compareYmd` · `parseDateCell`) | ~40 | 공용 `Ymd` | 한국 날짜 |
| 처방 글 검사 | `src/lib/payload/uisarang.ts` `isUisRxText` | ~20 | 공용 | 전화 · 주민번호 모양 막기 |
| 시트 칸 찾기 | `src/lib/parsers/uisarang/erp/sheet.ts` | 38 | 일꾼 | |
| 파일 하나 읽기 | `src/lib/parsers/uisarang/erp/read.ts` | 160 | 일꾼 `UisErpRead` | 수입 · 처방 · 위쪽 표 둘 |
| 환자 표 둘 → 수 | `src/lib/parsers/uisarang/erp/patients.ts` | 85 | 일꾼 | 차트번호 · 주민번호는 여기서 버림 |
| 예약일 꼴 | `src/lib/parsers/uisarang/erp/rsvDate.ts` | 27 | 일꾼 | 정규식 넷 |
| 코드 · 총투여량 | `src/lib/parsers/uisarang/erp/rxCode.ts` | 15 | 공용 | 소수 여섯 자리 |
| 같은 날 겹침 | `src/lib/parsers/uisarang/erp/settle.ts` | 32 | 일꾼 | |
| 묶기 | `src/workers/readErpUis.ts` | 28 | 일꾼 | |
| 날마다 묶음 | `src/lib/erp/uisDay.ts` `uisDays` | ~15 | 트레이 | |
| 131칸 · 경고 | `src/lib/erp/uisCells.ts` | 238 | 트레이 `UisCells` | 경고는 번호로만 |
| 쪽지 | `src/lib/erp/job.ts` | 59 | 트레이 `UisJob` | 같은 칸 두 줄 처리 |
| 설정 다듬기 · 검사 | `src/lib/erp/settings.ts` `readUisSettings` · `etcProblems` · `cleanCode` | ~80 | 공용 `UisSettings` | |
| 이름표 | `src/types/erp.ts` · `src/types/closing.ts` 일부 | ~80 | 공용 | `GROUP_NAMES` · `RSV_*` |
| **합** | | **약 1,300줄** | **C# 약 1,600~1,900줄 + 시험 약 1,500줄** | 옛 `helper-erp` C#으로 30~40% 줄 수 있음 |

### 5-2. 같음 증명: 보기 파일(golden vectors)

- 만드는 쪽(TS, `src/` 밖): `helper/tests/erp-auto/make-vectors.ts`가 `src/`의 가짜 책 만들기(`testBooks.ts` · `testErpBooks.ts`)와 진짜 함수(`readErpFile` · `settleErpFiles` · `uisDays` · `uisCells` · `jobOf`)를 **불러만 써서** 보기 파일을 쓴다. `src/`는 고치지 않는다.
- 보기 파일: `helper/tests/ErpAuto.Core.Tests/vectors/uis-read.json`(엑셀 바이트 base64 → `ErpUisFile`), `uis-cells.json`(`UisDay` + 설정 → 131칸), `uis-job.json`(목록 → 쪽지). 값은 모두 지어낸 것. `FAKE_TEXTS`가 어떤 답에도 없음을 함께 본다.
- 지킴이: vitest 감싸개 `helper/tests/erp-auto-vectors.test.ts`가 다시 만들어 저장된 파일과 같은지 본다 → **TS가 바뀌면 CI가 깨진다**. C# 시험은 같은 파일을 실어(EmbeddedResource) 모두 같은지 본다(`fillJob.cases.test.json`과 같은 방식).
- 보기 수: 읽기 60개쯤(종류마다 정상 · 칸 없음 · 합계 둘 · 하루 아님 · 미래 · 조건 · 깨진 파일 · 숫자 꼴), 칸 30개쯤(설정 조합 · 소수 · 음수 · 빈 엑셀), 쪽지 10개쯤.
- TODO: 실제 FStat 엑셀 꼴이 BIFF8이 아니면(html 등) 가짜 책 꼴을 맞춘다.

## 6. 설정 창 목록 (승인 시안과 맞춤, 저장은 `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\settings.json`)

| 칸 | 꼴 | 처음 값 | 왜 |
|---|---|---|---|
| 자동 마감 켜기 | 켬/끔 | 끔 | 첫 손 시험이 된 뒤 켠다 |
| EMR | 자동 · 의사랑 · 비트(나중, 흐림) | 자동(`C:\ysr2000` 있으면 의사랑) | 손으로 바꿀 길 |
| 의사랑 폴더 | 경로 | `C:\ysr2000` | `Exe\FStat.exe` 찾기 |
| 채울 날 | 오늘 · 어제 | 오늘 | 진료 끝난 저녁에 그날치 |
| 평일 시각 / 토요일 시각 / 일요일 | 시각 · 시각 · 켬/끔 | 19:30 / 14:00 / 끔 | |
| 진료 시간(이때는 안 돎) | 요일마다 시작~끝 | 평일 08:30~19:00, 토 08:30~13:30 | 진료 중 화면 차지 막기 |
| 손 놓은 시간 | 분 | 10 | 직원이 쓰는 중이면 안 돎 |
| 기다리는 끝 시각 | 시각 | 23:30 | 그때까지 안 쉬면 다음 날로 |
| 실패하면 다시 | 10분 고정 · 하루 최대 횟수 | 6 | 사용자 규칙 10분 |
| 놓친 날 채우기 | 최대 일수 | 7 | 꺼져 있던 날 |
| 받을 보고서 6개 | 체크 6 | 모두 켬 | 예약을 안 쓰는 의원 |
| 다운로드 사유 글 | 글 30자 | '경영 통계(ERP 자동 마감)' | 사유 창이 뜨면(모름 §8) |
| 코드 설정: 건수 13줄 · 매출 10줄 · 기타 이름 4 | 줄마다 코드 20개, 이름 20자 | 비어 있음 | 웹 `erp_settings.uis`와 같은 모양(`UisErpSettings`) |
| [코드 목록 불러오기] | 단추 | — | 기간별처방통계 30일을 받아 코드 · 이름 · 총투여량 · 총액만 보여 고르게 |
| 병원 이름 | 글 60자 | '' → '우리 병원' | 쪽지 `hospital`, ERP 화면 확인 |
| 이미 적힌 날 | 건너뛰기 · 덮어쓰기 | 건너뛰기 | 확정된 날은 늘 건너뜀 |
| 브라우저 | 자동(크롬 → 엣지) | 자동 | |
| [ERP 창 열기] | 단추 | — | 처음 한 번 로그인 |
| 알림 | 실패만 · 늘 · 안 함 | 실패만 | |
| 기록 보관 | 일 | 90 | |
| 시간표 맡는 쪽 | 이 프로그램 · 웹앱 도우미 | 이 프로그램 | 한 PC 하나만(§4) |
| [지금 한 번] · [시험: 엑셀만 받고 ERP엔 안 넣기] | 단추 | — | 첫 확인 |
| 판 · [새 판 확인] | 보기 · 단추 | — | |

## 7. 설치 · 새 판

- **프로젝트(모두 `helper/Precheck.sln` 안, 같은 CI에서 시험 → 한 곳 고침이 둘 다 바꿈)**
  - `helper/src/ErpAuto.Core` (netstandard2.0): 공용 셈(§5 공용 · 트레이 몫) · 설정 모양 · 시간표 규칙(순수: 다음 시각 · 진료 시간 · 놓친 날 · 다시 하기) · 상태 · 기록 줄 규칙 · 관 말 모양 · `IClosingSource`(나중 비트 자리). `Precheck.Core` 참조.
  - `helper/src/ErpAuto.Uis` (netstandard2.0): 일꾼 몫 셈(엑셀 읽기 · `ExcelDataReader` 3.9.0). 시험이 리눅스에서도 돈다.
  - `helper/src/ErpAuto.Fstat` (net48): FStat 운전기(FlaUI.UIA3 4.0.0 + Win32) · 받는 폴더 권한 · 프로세스 확인.
  - `helper/src/ErpAuto.Agent` (net48 exe, 창 없음): 관 서버 · `Uis` + `Fstat`.
  - `helper/src/ErpAuto.Tray` (net48 WinForms exe): 트레이 · 설정 창 · 시간표 · ERP 창(Precheck.Windows Erp) · 새 판.
  - 시험: `helper/tests/ErpAuto.Core.Tests`(net10.0 · net48, 보기 파일), `helper/tests/ErpAuto.Windows.Tests`(net48) + **가짜 FStat**(`helper/tests/FakeFStat`, 같은 AutomationId — `toolBar1` · `trView` · `frmTwoGrid` · `cbxDura` · `dateTimePicker` · `btnSearch` · `btnExcel1/2` — 와 저장 창으로 가짜 .xls를 냄). vitest 감싸개 `helper/tests/erp-auto*.dotnet.test.ts`.
  - 판: ErpAuto 프로젝트만 따로 `Version`(예 0.1.0). `helper/Directory.Build.props`의 도우미 판은 그대로.
- **zip**: `erp-auto-<판>.zip` = `install.cmd` · `install.ps1` · `uninstall.ps1` · `README.md` + `app\`. 새 워크플로 `.github/workflows/erp-auto.yml`(도우미 `helper.yml`과 그 시험 `build.test.ts`를 건드리지 않게), 태그 `erp-auto-v<판>`, 서명은 같은 비밀값 `HELPER_SIGN_KEY`(zip 안 exe 이름 · 주소 앞부분을 제품마다 보므로 도우미 zip과 섞이지 않음).
- **설치**: `install.cmd` → UAC 한 번 → 앱 폴더 복사 → `%ProgramData%\…\out` 만들고 권한(SYSTEM · Administrators만, 물려받기 끊음) → 예약 작업 둘 → `ErpAuto Tray` 작업으로 보통 권한 트레이 켬 → 첫 설정 창.
- **새 판**: 트레이가 6시간마다 알림 파일을 본다(도우미 `UpdateAgent` 차례 그대로). 받은 zip 바이트를 관으로 일꾼에게 넘기면 **일꾼이 스스로 해시 · 서명을 다시 확인**하고 앱 폴더를 바꾼 뒤 `ErpAuto Tray` 작업으로 트레이를 다시 켠다. 도는 중이면 미룬다.
- **알림 파일 자리**: 웹앱을 안 고치려고 GitHub 고정 릴리스 `erp-auto-channel`의 `latest.json`을 기본으로 한다(host는 이미 허용된 github 셋). 사이트 `public/erp-auto-update/latest.json`도 되지만 사이트 배포가 끼어 뒤로 둔다.

## 8. 모르는 것 (따라 보기 도구로 의원 PC에서 볼 것 + 그 밖)

따라 보기 도구(uis-probe 1.1 `watch`, 관리자 권한, 직원이 손으로 한 번 뽑는 동안):
1. `btnExcel1/2` 뒤에 뜨는 창: 사유 창? 저장 창(#32770)? '다 됐다/열까요' 창? 한셀이 저절로 열리나, 파일을 잡고 있나.
2. 날짜 넣는 법: `dateTimePicker` Value 쓰기가 되나 / 칸에 숫자 / `btnAgo` · `btnNext`.
3. 위 표 줄 누르기: UIA로 줄이 안 보임 → 자리 계산? 표에 초점 뒤 키? 화면 잠김 · 모니터 꺼짐에서도 되나.
4. FStat을 처음 켤 때 로그인을 묻나(묻으면 우리는 켜지 않고 "켜고 로그인해 두세요"만).
5. 검색이 끝난 것을 무엇으로 아나 · 걸리는 시간.
6. 예약환자통계 아래 표도 줄을 눌러야 나오나.
7. 실제 엑셀 꼴(BIFF8 · xlsx · html), 라벨 줄 모양.
8. `cbxOI` · `cbxCli` · `ckbAdd 과세포함`을 무엇으로 두어야 웹 탭 숫자와 같나.

그 밖:
9. 의원 윈도 계정이 관리자 계정인가(아니면 §3 길이 안 됨). 보통 권한 트레이가 '가장 높은 권한' 작업을 UAC 없이 부를 수 있나(시험 PC에서 확인).
10. ERP 계정이 병원을 바꿀 수 있나 → 자동이면 ERP 화면의 병원 이름을 읽어 설정과 다르면 멈춰야 함(ERP 화면에 병원 이름이 어디 있는지 모름).
11. 승인 없이 저장하는 것은 ADR-076("사람이 [덮어쓰고 저장 시작]을 눌러야")을 바꾼다 → 새 ADR(사용자 결정 2026-12-19)로 적는다.
12. 브라우저 창을 최소화한 채로 ERP 저장이 잘 되나(`--disable-backgrounding-occluded-windows`는 이미 있음).
13. 코드 설정을 웹앱에서 이미 고른 의원: 지금은 설정 창에서 다시 고른다. 웹 설정 파일 가져오기는 나중(웹 고침이 필요).
14. 유비케어 사용 계약에 자동 조작 제한이 있나(그 병원이 확인, 12-10 결정).

## 9. 지킴이(개인정보)

- 받는 폴더: `%ProgramData%\Seoseungkwan\ErpAuto\out\<회차 무작위 이름>`, SYSTEM · Administrators만(보통 권한 프로그램 · 다른 사용자 못 읽음), OneDrive 밖. 파일 하나 저장 → 메모리로 읽음 → **바로 지움** → 읽기. 회차 끝(실패 포함) `finally`에서 폴더 지움. 일꾼이 켤 때 남은 것을 지움. 지우지 못한 파일 수만 기록.
- 일꾼: 네트워크 코드 없음(시험이 어셈블리 참조로 막음). 엑셀 글 · 예외 글을 관 · 기록에 싣지 않음(번호만).
- 트레이: HTTP는 새 판 받기 하나(`UpdateHosts` 넷). ERP는 브라우저가 감. 쪽지 · 칸 값은 메모리에만.
- 기록: `%LOCALAPPDATA%\…\logs\YYYY-MM.log` 한 줄 = 시각 · 회차 · 단계 · 일 날짜 · 보고서 종류 · 상태 번호 · 수(받은 파일 6/6, 저장한 날 n, 못 넣은 칸 n, 걸린 ms). 금액 · 인원 · 파일 이름 · 경로 · 창 제목 · 병원 이름 없음. 시험이 기록 글에 `FAKE_TEXTS` · 숫자 칸 값이 없음을 본다.
- 화면 사진을 찍지 않는다. 의사랑 안에 아무것도 쓰지 않는다(등록 · 설정 · 코드 고침 없음). 의사랑 비밀번호를 두지 않는다. DB를 건드리지 않는다.

## 10. 겹치지 않게 하는 법 (쉬운 말)

- 같은 일을 두 번 짓지 않는다. ERP에 넣는 부분(브라우저 창 · 채우기 프로그램 · 쪽지 검사)은 웹앱 도우미가 쓰는 **그 파일을 그대로** 쓴다. 고치면 둘 다 바뀐다.
- 의사랑 셈은 지금 웹(TS)에도 있고 exe(C#)에도 생긴다. 둘이 어긋나지 않게 **같은 문제지(보기 파일)** 를 두 시험이 함께 푼다. 한쪽만 바뀌면 시험이 빨개진다.
- 새 판 받기 · 한 개만 켜기 같은 바탕도 도우미 것을 가져다 쓴다.
- 한 PC에 도우미와 exe가 같이 있어도 시간표는 **한쪽만** 돈다(설정 깃발 + 잠금).

## 11. 나중 (지금 TASK 없음)

- **비트 의원**: `IClosingSource` 자리에 비트 소스를 꽂는다. 숫자는 도우미의 기존 C# 마감 셈(`helper/src/Precheck.Core/Closing/ClosingDay.cs` · `ClosingSql.cs` · `ClosingCodes.cs`, `closing.day`)으로 DB에서 읽는다(일꾼 필요 없음). 시간표 · 쉬기 · ERP 채우기 · 기록 · 설정은 그대로. EMR 자동 고르기(`C:\DrBIT50` · `C:\ysr2000`) + 손으로 바꾸기.
- **웹앱 도우미에 싣기**: `Precheck.Helper`가 `ErpAuto.Core`를 참조해 같은 시간표를 돌리고, 일꾼은 같은 예약 작업을 부른다. `scheduleOwner = helper`.
- **TS 셈 은퇴 길**: 비트처럼 웹이 도우미에게 셈을 맡기면(웹 → 도우미 → C# → 숫자) TS 의사랑 셈을 지울 수 있다. **추천: 지금은 보기 파일로 둘을 묶고, 도우미 싣기 때 C#으로 하나로 합친다.** 까닭: 보기 파일은 웹을 안 건드리고 오늘 바로 되며, 합치기는 웹 고침 · 도우미 새 판이 필요해 나중 일과 함께 하는 게 싸다.

## 12. TASK 나누기 (SDD 명세용, exe만)

모르는 것(§8)에 안 막히는 일을 먼저 한다. ★ = 따라 보기 결과가 있어야 끝낼 수 있음.

**Phase 1 — 지금 바로(서로 따로, 나란히)**
- TASK-1 뼈대: `ErpAuto.Core` · `ErpAuto.Uis` · 시험 프로젝트를 sln에 더함, 따로 판, `erp-auto.yml` 빌드 · 시험만(zip 없음).
- TASK-2 보기 파일 만들기: `make-vectors.ts` + vitest 지킴이 + 보기 파일 셋(읽기 · 칸 · 쪽지).
- TASK-3 C# 읽기 옮기기(일꾼 몫): `XlsRows` · 종류 · 라벨 · 칸 · 수입 · 처방 · 위쪽 표 · 환자 표 · 예약일 · 겹침. 보기 파일 `uis-read.json` 전부 통과.
- TASK-4 C# 칸 · 쪽지 옮기기(트레이 몫): `uisDays` · `UisCells`(131칸 + 경고 번호) · `UisJob` · 설정 다듬기 · 검사. `uis-cells.json` · `uis-job.json` 통과, 만든 쪽지가 `FillJobCheck`를 지남.
- TASK-5 시간표 규칙(순수): 다음 시각 · 진료 시간 · 쉬기 · 다시 하기 · 놓친 날 · 상태 파일 · 한 PC 하나(뮤텍스 + 깃발). 가짜 시계 시험.
- TASK-6 ERP 자동 채우기: `erp-fill` auto 옵션 + `report:` 신호(숫자만) + `FillScript.Build` 겹쳐 쓰기 + `ErpWindow` 결과 사건. 옛 웹 흐름 시험은 그대로 통과. 새 ADR(ADR-076 바꿈).
- TASK-7 새 판 받기 제품 이름표: `UpdateManifest` · `UpdateHosts` · `UpdateApplier` 상수를 제품 값으로(도우미는 처음 값). 도우미 시험 그대로 통과.

**Phase 2 — Phase 1 위에**
- TASK-8 일꾼 exe + 관: 명령 셋 · 서로 확인 · 숫자만 답 · 받는 폴더 권한 · 바로 지우기 · 남은 것 지우기 · 네트워크 없음 지킴이. 운전기는 가짜로.
- TASK-9 트레이 exe: 트레이 · 설정 창(승인 시안) · 결과 목록 · 시간표 돌리기 · ERP 창 맡기 · 알림 · 기록(숫자 없음 지킴이).
- TASK-10 가짜 FStat(시험용 WinForms) + FStat 운전기 1차: 지문 · 보고서 열기(toolbar · trView) · 콤보 · 검색 · 엑셀 단추 Invoke · 저장 창 경로 · 파일 기다림. 가짜 FStat에서 통과.

**Phase 3 — 따라 보기 뒤 ★**
- TASK-11 ★ 운전기 마무리: 사유 창 · 날짜 넣는 법 · 위 표 줄 누르기 · 한셀 닫기 · 검색 끝 알기 · 시간 한도. 가짜 FStat를 실제 모양에 맞춤.
- TASK-12 ★ 실제 엑셀 꼴 확인(BIFF8 아니면 `XlsRows` 넓힘 · 보기 파일 꼴 맞춤).

**Phase 4 — 내기**
- TASK-13 설치 · 새 판 zip: `install.cmd/ps1` · `uninstall.ps1` · 예약 작업 둘 · 폴더 권한 · 서명 · `erp-auto-channel` 알림 파일 · 일꾼이 바꾸는 새 판 차례.
- TASK-14 ★ 의원 PC 확인 목록(맞음/다름만): 하루치 [시험: 엑셀만] → [지금 한 번] → ERP 숫자가 웹 탭과 같은지 → 자동 켜기.

TODO: 각 TASK의 AC 번호 · 시험 이름은 `/sdd` 명세에서 정한다. 줄 수 짐작은 §5-1 표뿐이고 운전기 크기는 따라 보기 뒤에 다시 잰다.
