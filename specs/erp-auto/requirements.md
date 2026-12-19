# 요구사항: ERP 자동 마감 (erp-auto)

> 기능 ID: `erp-auto` · 형식: 요구사항은 `### REQ-17001: 제목`, 수용 기준은 `- AC-17001.1: Given/When/Then`.
> 각 AC는 시험 하나 이상으로 검증하고 시험 이름에 AC 번호를 넣는다. 시험 자료의 코드 · 이름 · 숫자는 모두 지어낸 값이다.
> 번호는 REQ-17001 ~ REQ-17022(어느 명세도 쓰지 않은 170xx, 2026-12-19 찾음). 결정 기록은 ADR-093(ADR-076의 예외).
> **1판 · 2판**: REQ 제목 끝 `[1판]` · `[2판]`. 1판 REQ 안에서 나중에 할 AC는 맨 앞에 `[2판]`을 붙였다. 1판은 2026-12-19 14:00까지 쓸 수 있게 내는 판이다(tasks.md).
> 화면 글 · 칸 · 처음 값 · 상태는 승인 시안 `docs/mockups/erp-auto/index.html`(2026-12-19 사용자 "좋아 바로해 30분내로")이 기준이다. 조사 문서 `docs/research/erp-auto.md`와 다르면 **시안이 이긴다**. 시안과 다르게 정한 곳은 design.md 13절에 있다.
> 의원 PC 사실: 2026-12-19 uis-probe 1.0(관리자) · 따라 보기 1.1(11:43, 관리자). design.md 12절.

## 배경 / 목표
- 의사랑 의원은 날마다 의사랑 통계 엑셀 여섯 개를 손으로 뽑아 웹앱 ERP 마감 탭에 놓고, [ERP에 채우기]를 눌러 ERP 마감일지를 채운다(`specs/erp-tab`).
- 사용자(2026-12-19): "erp 의사랑 엑셀 자동업로드", "자동으로 erp에 업로드 되어야하고 내가 시간지정할 수있게도 해", 형식은 exe, "따로쓰는 프로그램 먼저".
- 그래서 의원 PC에 **따로 도는 윈도 프로그램(exe)** 하나를 깐다. 정한 시각이 되고 PC를 아무도 안 쓰면, 의사랑 통계에서 엑셀을 받아 → 그 PC 안에서 합계 숫자만 남기고 엑셀을 지우고 → ERP 마감일지에 채우고 저장한다. 사람이 누르지 않는다.

## 이미 정한 것 (다시 묻지 않는다)
1. 지금은 따로 도는 exe만 만든다. 첫 대상은 의사랑이다. 웹앱 코드(`src/`)는 고치지 않는다. 시험이 `src/`를 읽어 보기 파일을 만드는 것은 된다
2. 비트 의원 · 웹앱 도우미에 싣기 · 웹 TS 셈 은퇴는 '나중'이다(design.md 14절). 이 명세에 TASK가 없다
3. 프로그램은 둘로 나눈다. 보통 권한 **트레이 프로그램**(`ErpAuto.exe`)과, 의사랑 통계만 누르는 작은 **높은 권한 일꾼**(`ErpAutoAgent.exe`). 의사랑이 관리자 권한으로 돌아서다
4. 의원 PC 윈도 계정은 관리자 계정이다(2026-12-19 사용자 확인). 설치 때 UAC 한 번 + '가장 높은 권한' 예약 작업이 길이다. 표준 사용자 계정을 위한 다른 길은 만들지 않는다
5. 환자 엑셀은 일꾼 안에서만, 관리자만 여는 폴더에서 읽고, 읽은 뒤 바로 지운다. 트레이로는 합계 숫자만 간다
6. 의사랑 · ERP 비밀번호는 저장하지 않는다. 로그인은 사람이 한다
7. 의사랑에서는 통계 화면의 보통 단추만 누른다. 의사랑 안에 아무것도 쓰지 않는다. **일일수입통계 아래쪽 표(환자 줄)는 절대 받지 않는다**
8. 네트워크는 ERP 사이트(브라우저)와 새 판 확인뿐이다. 일꾼은 네트워크를 쓰지 않는다
9. 셈 규칙 · 칸 차례 · 줄 이름은 웹 ERP 마감 탭(`src/lib/erp` · `src/lib/parsers/uisarang/erp`) 그대로다. C#으로 옮기고 같은 보기 파일로 같음을 증명한다
10. ERP에 넣는 부분(브라우저 창 · 채우기 프로그램 · 쪽지 검사)은 웹앱 도우미가 쓰는 파일을 그대로 쓴다. 웹 흐름(`erp.open`)은 전과 똑같다
11. PC 화면만 만든다. 폰 모양은 없다
12. 판 내기 · 의원 PC 설치 파일은 전체 시험과 독립 검토를 통과한 뒤 묻지 않고 한다(2026-12-12 사용자 결정). 의원 PC에서만 볼 수 있는 것(design.md 12절)은 그 PC에서 확인한 뒤 끝낸다
13. **1판**(2026-12-19 12:00 결정, 14:00까지): 보고서 1 일일수입통계 위쪽 표 · 2 기간별처방통계 · 3 내원일별환자현황 위쪽 표 · **4 내원일별환자현황 아래쪽 표 · 5 예약환자통계 위쪽 표 · 6 예약환자통계 아래쪽 표(아래쪽 표는 스스로 맞춰 보는 줄 누르기, REQ-17022)**, 높은 권한 일꾼 · 받는 폴더, erp-fill auto, 트레이(시간표 · 설정 창 · 알림 · 기록), `설치.cmd` zip. **2판**: 스스로 새 판 · CI · 서명, 병원 바뀜 확인(U7, 켜기 처음 값 꺼짐은 1판부터), 코드 목록 30일. 1판은 새 판을 새 zip으로만 깔고, 트레이는 HTTP를 쓰지 않는다(네트워크는 브라우저의 ERP 사이트뿐)

## 요구사항

### REQ-17001: 프로그램 짜임과 판 [1판]
- AC-17001.1: Given 새 `helper/ErpAuto.sln`, When 빌드하면, Then `ErpAuto.Core` · `ErpAuto.Uis`(netstandard2.0) · `ErpAuto.Fstat` · `ErpAuto.Agent` · `ErpAuto.Tray`(net48)와 시험 `ErpAuto.Core.Tests`(net10.0 · net48) · `ErpAuto.Windows.Tests`(net48) · `FakeFStat`(net48), 그리고 참조하는 `Precheck.Core` · `Precheck.Windows`가 함께 빌드된다. `helper/Precheck.sln`에는 ErpAuto 프로젝트를 넣지 않는다
- AC-17001.2: Given ErpAuto 프로젝트, When 판을 보면, Then `helper/ErpAuto.props`의 판(처음 1.0.0) 하나를 함께 쓴다. 도우미 판(`helper/Directory.Build.props`)은 바뀌지 않는다
- AC-17001.3: [2판] Given `.github/workflows/erp-auto.yml`, When 돌면, Then 윈도에서 `ErpAuto.sln`을 빌드 · 시험한다(높은 권한이 있어야 하는 시험 `Category=Elevated`도 여기서 돈다). 도우미 워크플로 `helper.yml` · 그 시험 `build.test.ts` · `Precheck.sln`은 고치지 않아 ErpAuto 시험이 도우미 판 내기를 막지 않는다
- AC-17001.4: Given `ErpAuto.Uis`와 `ErpAuto.Core`, When 리눅스 .NET 10에서 시험하면, Then 윈도 없이 돈다(윈도 API를 참조하지 않는다). 한국 시간은 고정 UTC+9로 셈한다(`FindSystemTimeZoneById`를 쓰지 않는다)

### REQ-17002: 설정 파일 [1판]
- AC-17002.1: Given 설정 파일이 없음, When 읽으면, Then 처음 값이다 — 켜기 꺼짐 · 19시 30분 · 월~토 켬 · 일 끔 · 그날 것 · 놓친 날 채우기 켬 · 코드 고른 것 없음 · 시간표 맡는 쪽 이 프로그램
- AC-17002.2: Given `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\settings.json`, When 읽으면, Then design.md 3절 모양으로 다듬는다. 모르는 칸은 버리고, 시는 0~23 · 분은 0~59(5분 단위가 아니면 가까운 아래 5분), 요일은 겹치지 않는 1~7이다. `codes` 칸은 AC-17002.3 다듬기에 맡긴다. 모양이 아니면 처음 값이고 깨진 파일은 `settings.bad.json`으로 옮긴다
- AC-17002.3: Given 코드 설정, When 다듬으면, Then 웹 `readUisSettings`와 같은 결과다(모르는 칸 · 틀린 코드 글자 · 겹친 코드 버림, 같은 보기 파일 `uis-settings.json`)
- AC-17002.4: Given [설정 내보내기], When 누르면, Then 고른 자리에 설정 파일 하나(`ERP자동마감_설정.json`)를 쓴다. [설정 가져오기]는 64KiB까지만 읽고, 같은 다듬기를 지난 것만 화면에 넣으며 `on` · `scheduleOwner`는 무시한다(켜기는 늘 그대로). 모양이 아니면 `이 파일은 ERP 자동 마감 설정 파일이 아니에요.`를 보이고 아무것도 바꾸지 않는다. [저장]을 눌러야 저장된다
- AC-17002.5: Given 설정 파일 · 상태 파일, When 글자를 보면, Then 비밀번호 · 로그인 칸 · 환자 값 · 병원 이름 · 경로가 없다(병원 확인에는 이름이 아닌 해시만, AC-17020.4)
- AC-17002.6: Given 상태 파일에 사람이 누른 [지금 채우기] 또는 기간 채우기의 한 날이 `done`으로 끝난 기록(`firstNowDone`)이 없음, When 켜기를 켜려면, Then 켜지지 않고 `먼저 [지금 채우기]로 하루를 채워 ERP 숫자를 확인해 주세요.`를 보인다. 있으면 켜지고, 켠 날을 `autoOnSince`에 둔다(끄면 지운다)

### REQ-17003: 일꾼과 트레이 사이 말 (관) [1판]
- AC-17003.1: Given 관 말 모양(design.md 4절), When 보면, Then 명령은 `check` · `export` · `codes` · `cancel` · `update` 다섯뿐이다(`update`는 2판, 1판 일꾼은 `E-AUTO-PIPE-BAD`로 거절). 경로 · 화면 이름 · 글 · 스크립트를 받는 칸이 없다. 표 밖 명령 · 표 밖 칸은 `E-AUTO-PIPE-BAD`로 거절한다
- AC-17003.2: Given `export { date }`, When 날짜가 오늘보다 뒤거나 62일보다 앞이면, Then FStat을 건드리지 않고 `E-AUTO-DATE-RANGE`로 끝난다
- AC-17003.3: Given `export` · `codes`의 답, When 보면, Then 보고서마다 `ErpUisRead`(합계 · 날짜 · 처방 코드 · 처방명 · 못 찾은 칸 이름)나 코드 줄(코드 · 이름 · 총투여량)이나 오류 번호뿐이다(실패 답은 오류 번호와, 보고서 2를 읽었으면 그 코드 줄만 — AC-17015.2). 차트번호 · 주민번호 · 이름 · 전화 · 주소 · 파일 이름 · 경로 · 엑셀 글 · 예외 글이 없다(보기 파일의 `FAKE_TEXTS`가 어떤 답에도 없다)
- AC-17003.4: Given 도는 중, When 보고서 하나가 끝나거나 운전기가 입력을 넣으면, Then 일꾼이 `progress { done, total, report, inputAt }`(번호 · 시각만)를 보낸다. `inputAt`은 우리가 넣은 입력의 마지막 시각이다(트레이가 사람 입력 견주기에서 뺌)
- AC-17003.5: Given 관, When 붙으면, Then 서로 확인한다 — 일꾼은 붙은 쪽이 설치 폴더의 `ErpAuto.exe`이고 같은 세션일 때만, 트레이는 상대가 설치 폴더의 `ErpAutoAgent.exe`이고 **관의 주인이 Administrators(S-1-5-32-544)**일 때만(높은 권한만 그렇게 만들 수 있음) 말한다. 아니면 `E-AUTO-PIPE-PEER`로 끊는다
- AC-17003.6: Given 관 이름 · 보안 글, When 만들면, Then 이름은 `seoseungkwan-erpauto-agent-<사용자 SID>-<세션>`, `FILE_FLAG_FIRST_PIPE_INSTANCE` · 손님 하나, 그 사용자만 읽기 · 쓰기, NETWORK 거절, 무결성 보통이다
- AC-17003.7: Given 말 하나, When 요청이 64KiB를 넘거나(`update`만 64MiB) 답이 1MiB를 넘으면, Then 읽지 않고 끊는다
- AC-17003.8: Given 도는 중, When 관이 끊기면(트레이가 죽음), Then 일꾼은 `cancel`과 같이 멈추고 회차 폴더를 지운다

### REQ-17004: 의사랑 엑셀 읽기 (일꾼, C#) [1판]
- AC-17004.1: Given 보기 파일 `uis-read.json`의 모든 경우, When `UisErpRead.Read(bytes, today)`가 읽으면, Then 웹 `readErpFile`과 같은 `ErpUisFile`이다(합계 · 못 찾은 칸 · 오류 번호). 1판에서 종류 여섯 경우를 모두 지난다
- AC-17004.2: Given 조회일이 하루가 아니거나 · 없거나 · 오늘 뒤거나 · 외/입이 '전체'가 아닌 엑셀, When 읽으면, Then 웹과 같은 오류 번호(E-UIS-ONE-DAY · E-UIS-DATE · E-UIS-FUTURE · E-UIS-FILTER)다
- AC-17004.3: Given 같은 날 같은 종류 둘, When `Settle`이 묶으면, Then 웹 `settleErpFiles`와 같다(같으면 하나, 다르면 둘 다 E-UIS-TWICE)
- AC-17004.4: Given 받은 `.xls`, When 읽으면, Then 확장자가 아닌 앞 바이트로 꼴을 고른다 — BIFF8(OLE) · xlsx(zip) · HTML 표 · SpreadsheetML(XML 2003). 앞 둘은 ExcelDataReader 3.9.0, 뒤 둘은 작은 C# 읽기다. 다른 꼴은 `E-AUTO-UIS-FORMAT`이다
- AC-17004.5: Given 받은 엑셀과 요청한 날짜, When 조회일이 요청한 날과 다르면, Then 그 보고서를 받지 않고 `E-AUTO-UIS-WRONG-DAY`다(다른 날 숫자를 넣지 않게)
- AC-17004.6: Given 진료가 없는 날(공휴일)의 빈 보고서, When 읽고 계획하면, Then 웹과 같은 결과이고 그날은 실패가 아닌 진료 0건(`zero`)으로 끝난다(보기 파일에 빈 날 경우)

### REQ-17005: 칸 계획과 쪽지 (트레이, C#) [1판]
- AC-17005.1: Given 보기 파일 `uis-cells.json`의 모든 경우, When `UisCells.Plan(day, settings)`가 계획하면, Then 웹 `uisCells`와 같은 131칸 값 · 까닭이고, 경고는 웹 `uisWarnings`와 같은 차례다
- AC-17005.2: Given 보기 파일 `uis-job.json`의 모든 경우, When `UisJob.Of(reads, settings, id, madeAt)`가 만들면, Then 웹 `jobOf`(의사랑 목록)와 같은 쪽지다. `source`는 `uisarang`, `id`는 64자 이하(`auto-<날짜>-<무작위 8자>`), `hospital`은 `ERP 자동 마감`이다. 채울 날이 하나도 없으면 쪽지 없이 `null`이다
- AC-17005.3: Given 만든 쪽지, When `Precheck.Core.Erp.FillJobCheck`가 보면(시험에서), Then 지나간다. 진료 0건인 날은 `zero`다
- AC-17005.4: Given 받은 보고서가 여섯보다 적은 날, When 계획하면, Then 없는 보고서 칸은 웹과 같은 `missing`(넣지 않음)이고, 그 칸을 '직접 넣을 칸'에 더해 센다(아래쪽 표 4 · 6을 맞추지 못한 날 그 칸, 받지 못한 보고서 칸)

### REQ-17006: 보기 파일 (golden vectors) [1판]
- AC-17006.1: Given `helper/tests/erp-auto/make-vectors.ts`, When 돌리면, Then `src/`의 가짜 책 만들기와 진짜 함수(`readErpFile` · `settleErpFiles` · `uisDays` · `uisCells` · `uisWarnings` · `uisCodes` · `buildUisList` · `jobOf` · `readUisSettings` · `etcProblems`)를 불러만 써서 `helper/tests/ErpAuto.Core.Tests/vectors/`의 보기 파일 여섯을 쓴다. `src/`는 고치지 않는다
- AC-17006.2: Given 저장된 보기 파일, When vitest 지킴이 `helper/tests/erp-auto-vectors.test.ts`가 다시 만들면, Then 글자가 같다. TS 셈이 바뀌면 이 시험이 깨진다
- AC-17006.3: Given 보기 파일, When 수를 세면, Then 1판은 읽기 60개 이상(종류 여섯 × 정상 · 칸 없음 · 하루 아님 · 미래 · 조건 · 깨진 파일 · 숫자 꼴 · 빈 날, 꼴 넷 BIFF8 · xlsx · HTML · SpreadsheetML), 칸 20개 이상, 쪽지 8개 이상, 설정 8개 이상, 코드 목록 3개 이상이다. 2판에 실제 꼴 경우를 더해 읽기 80개 이상
- AC-17006.4: Given 보기 파일, When 글자를 보면, Then 값은 모두 지어낸 것이고 `FAKE_TEXTS`(가짜 이름 · 차트번호 · 주민번호 · 전화)가 어떤 `output`에도 없다

### REQ-17007: 시간표 [1판]
- AC-17007.1: Given 켜기 켬 · 19:30 · 월~토, When 다음 채울 때를 셈하면, Then 오늘 요일이 켜져 있고 19:30 전이면 오늘 19:30, 지났고 오늘 것이 끝났으면 다음 켜진 요일 19:30이다(가짜 시계 시험)
- AC-17007.2: Given '그날 것', When 회차가 돌면, Then 채울 날은 오늘이다. '전날 것'이면 어제다. 요일은 **채울 날**의 요일로 본다
- AC-17007.3: Given 창 위 상태 줄, When 보면, Then `다음 채우기: 오늘 12/19(금) 19:30` 꼴이다(오늘 · 내일 · 그 밖은 날짜만). 다시 할 것이 남았으면 `다시 해 보기: 오늘 19:45`, 기다리는 중이면 `12/19 채우기: PC 쓰는 중이라 기다림 (19:30부터)`(시안 글), 그 밖은 design.md 9절 글이다
- AC-17007.4: Given 잠들었다 깸 · 시계 바뀜, When 트레이가 알면, Then 다음 때를 다시 셈한다. 지난 때가 있으면 바로 쉬는지 보기로 간다
- AC-17007.5: Given 회차 하나, When 40분을 넘으면, Then 하던 날까지만 끝내고 남은 날은 다음 회차로 넘긴다

### REQ-17008: PC를 쓰는 중인지 보기 [1판]
- AC-17008.1: Given 정한 때가 지남, When 마지막 사람 입력이 2분 안이면, Then 시작하지 않고 기다린다. 2분 동안 아무도 안 쓰면 시작한다(1분마다 봄, `GetLastInputInfo`)
- AC-17008.2: Given 기다리는 중, When 보면, Then 오른쪽 아래 '기다리는 중' 알림이 시안 글 그대로다. [지금 시작]은 바로 시작하고, [오늘은 건너뛰기]는 그날을 '건너뜀'으로 두고 기록에 남긴다
- AC-17008.3: Given **저절로 시작한** 회차(시간표 · 놓친 날 · 10분 뒤 다시)의 엑셀 받기 단계, When 사람 입력이 생기면(일꾼이 알린 `inputAt` 뒤 1초 안은 빼고 견줌), Then 다음 안전한 자리(보고서 하나 끝)에서 멈추고 다시 2분 동안 안 쓰면 이어서 한다(1판은 이어 받기 대신 그날 엑셀 받기를 처음부터 다시 한다 — 받은 파일은 이미 지웠으므로 같은 결과). 사람이 누른 회차([지금 시작] · [지금 채우기] · [지금 다시] · [다시 하기])는 입력으로 멈추지 않는다. ERP 채우기 단계도 입력으로 멈추지 않는다(AC-17013.9)
- AC-17008.4: Given 그날 23:59까지 쉬지 않음, When 날이 바뀌면, Then 그날은 `E-AUTO-NOT-IDLE`로 남고 놓친 날로 다음 회차에 채운다
- AC-17008.5: Given PC가 잠겨 있음(입력 데스크톱을 못 엶), When 때가 되면, Then 시작하지 않고 쉬지 않음과 같이 기다린다(23:59 넘으면 `E-AUTO-LOCKED`). 도는 동안은 `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)`로 PC가 잠들지 않게 하고 끝나면 푼다

### REQ-17009: 다시 하기와 놓친 날 [1판]
- AC-17009.1: Given 저절로 시작한 회차가 다시 할 수 있는 까닭(design.md 8절 표)으로 실패, When 처음이나 두 번째 실패면, Then 10분 뒤 다시 한다. 시도는 하루에 세 번까지다(처음 + 다시 두 번, [지금 시작] · [지금 다시] · [다시 하기]도 한 번으로 셈). 알림 글 `(두 번 남음)` · `(한 번 남음)`이 남은 수와 맞다. 사람이 누른 [지금 채우기]는 다시 하지 않는다
- AC-17009.2: Given 세 번째도 실패 · 다시 하지 않는 까닭 · [지금 채우기] 실패, When 끝나면, Then 기록에 까닭을 남기고 오른쪽 아래에 마지막 '못 함' 알림을 띄운다. 저절로 회차였으면 그날은 놓친 날이 된다
- AC-17009.3: Given 놓친 날 채우기 켬, When 회차가 돌면, Then 상태 파일을 보고 최근 7일 안이면서 **`autoOnSince` 날 뒤**이고 켜진 요일이며 끝나지 않은 날(실패 · 부분 · 기록 없음, `range`로 못 한 날은 빼고)을 옛날부터 채운 뒤 오늘 것을 한다. 켜기 전 날은 하지 않는다. 끄면 그날 것만 한다
- AC-17009.4: Given 엑셀 받기는 끝났고 ERP 채우기만 실패, When 다시 하면, Then 다시 받지 않고 채우기만 다시 한다(합계 숫자는 트레이 메모리에만 있다). 트레이가 다시 켜졌으면 받기부터 한다
- AC-17009.5: Given 상태 파일 `state.json`, When 보면, Then 날짜마다 상태 번호(`done` · `zero` · `skipped` · `stopped` · `failed` · `partial`)와 시도 수 · 칸 수 · 까닭 번호, 그리고 `installed` · `autoOnSince` · `firstNowDone` · `erpHospitalHash`뿐이고 금액 · 인원 · 이름이 없다
- AC-17009.6: Given 한 날을 도는 중, When 트레이 안에서 예기치 않은 오류(기록 · 상태 파일 쓰기 등)가 나면, Then 그날은 `E-AUTO-AGENT`로 '못 함'이고(기간이면 다음 날로) 화면은 '채우는 중'에 남지 않으며 단추가 다시 켜진다

### REQ-17010: 한 PC에 하나만 [1판]
- AC-17010.1: Given 트레이 둘, When 켜면, Then 둘째는 첫째 창을 앞으로 부르고 끝난다(뮤텍스 `Local\Seoseungkwan.ErpAuto.Tray`)
- AC-17010.2: Given 시간표, When 돌리려면, Then 설정 `scheduleOwner`가 `standalone`이고 뮤텍스 `Global\Seoseungkwan.ErpAuto.Schedule`을 잡은 쪽만 돈다. 못 잡으면 시간표는 쉬고 상태 줄에 알린다
- AC-17010.3: Given FStat 누르기, When 시작하면, Then 일꾼이 뮤텍스 `Global\Seoseungkwan.ErpAuto.Fstat`을 잡는다. 이미 잡혀 있으면 `E-AUTO-BUSY`다

### REQ-17011: 의사랑 통계 누르기 (일꾼, 가짜 FStat로 시험) [1판]
- AC-17011.1: Given FStat이 떠 있고 로그인됨(창에 `toolBar1`이 있음), When `check`를 부르면, Then 판(파일 판, 예 6.0.0.9)과 화면 지문(정해 둔 AutomationId가 다 있나) 맞음을 답한다
- AC-17011.2: Given FStat이 없거나 로그인 창, When 회차가 돌면, Then FStat을 켜거나 글을 넣지 않고 `E-AUTO-UIS-LOGIN`(`의사랑 통계에 로그인이 안 돼 있어요`)으로 끝난다
- AC-17011.3: Given 화면 지문이 다름(판이 바뀜 등), When 돌면, Then 아무것도 누르지 않고 `E-AUTO-UIS-SCREEN`이다
- AC-17011.4: Given 보고서 하나, When 받으면, Then design.md 6절 차례다 — `toolBar1` 단추 → `trView` 항목을 **이름 그대로** 고름(`일일수입통계`이지 `일별수입통계`가 아님) → 보고서 창 종류 확인(일일수입통계 · 내원일별환자현황 `frmTwoGrid`, 기간별처방통계 `frmThreeGrid`. 고르기 전에 이미 골라져 있던 항목인지는 한 번만 보고, 처음 고르기 뒤에 뜬 새 창만 받는다 — 어제 남은 다른 보고서 창을 받지 않음) → `cbxDura` '일' → 두 `dateTimePicker`에 `yyyy-MM-dd` → `cbxOI` · `cbxCli` '전체' → `btnSearch` → `frmSearch`가 닫히고 `btnSearch`가 다시 켜짐 → 위쪽 표 엑셀 단추 → 저장 창. 검색은 누르기 전 `btnSearch`가 켜져 있고 `frmSearch`가 없을 때까지(10초) 기다린 뒤 누르고, 그래도 바쁘면 누르지 않고 `E-AUTO-UIS-SCREEN-SEARCH`이며(누르기 전부터 있던 바쁨은 검색한 표시로 치지 않음), **검색한 표시**(`btnSearch`가 꺼짐 또는 `frmSearch`가 뜸)를 10초 안에 한 번이라도 본 뒤 그 표시가 사라져야 끝이고(누른 뒤 2초는 쉬지 않고 본다 — 0건 날 검색은 매우 짧고, FakeFStat 50ms 검색도 잡는다), 못 보면 엑셀 단추를 누르지 않고 `E-AUTO-UIS-SCREEN-SEARCH`다(1.5초 지나면 넘어가던 것 — 검색 안 된 표를 받을 수 있었음, 의원 PC 12-19 사용자 "검색도 안 하고 끝났어"). 가짜 FStat에서 보고서 1 ~ 6이 받아진다(4 · 6은 REQ-17022). 의원 PC 첫 돌림(2026-12-19)으로 고침: ① 진짜 AutomationId는 끝에 숫자가 붙는다(`toolBar1` · `dateTimePicker1` · `btnExcel1` 꼴 — 따라 보기가 숫자를 `#`으로 가려 몰랐음) → 정한 바탕 이름 + 숫자만 받는다 ② 메뉴 · 목록 이름은 `&`와 끝의 `(X)` 단축키 표시를 빼고 견준다 ③ 엑셀 단추는 이름 숫자가 아니라 보고서 창 안 `btnExcel*`를 위에서부터 늘어놓은 차례로 고른다(첫째 = 위쪽 표, 둘째 = 아래쪽 표) ④ `cbxDura` · `cbxOI` · `cbxCli`가 없거나 꺼져 있으면 건너뛴다(예약환자통계) ⑤ 날짜 칸은 `pnlDate` 안 하나 = 끝 · 밖 하나 = 시작, 그 꼴이 아니면 보이는 켜진 날짜 칸을 왼쪽부터(둘 = 시작 · 끝, 하나 = 그 칸만) ⑥ 주 창은 `toolBar1`을 품은 FStat 창이고, 작게 내려가 있으면 한 번 되살린다
- AC-17011.5: Given 누르기, When 보면, Then 부르는 AutomationId · 창 번호는 design.md 6절 목록뿐이고 Invoke · Select · Value · ExpandCollapse · (읽기) Toggle과, 정한 칸 하나 또는 우리가 연 저장 창의 파일 이름 칸(ComboBoxEx32)과 그 부모에만 보내는 창 말(design.md 6-2절: `btnSearch` · `btnAgo` · `btnNext` · 엑셀 단추 · 사유 창 `btnOK` · `btnCancel` · 저장 · 우리가 연 저장 창 `취소` · `아니요`의 `BM_CLICK`, 파일 이름 칸 바뀜 알림 `CBN_EDITCHANGE`, 날짜 칸(하나 또는 둘)의 `WM_KEYDOWN`/`WM_KEYUP` 왼쪽 · 오른쪽과 `WM_CHAR` 숫자, 검색 조건 칸(`cbxDura` · `cbxOI` · `cbxCli`)에 정해 둔 글('일' · '전체')을 `CB_FINDSTRINGEXACT`로 찾은 번호로만 `CB_SETCURSEL`과 그 부모에 `CBN_SELCHANGE`(목록을 펼치지 않음 — FlaUI `Select`는 목록을 펼친 채 두고 `Collapse`는 진짜 마우스를 씀), 작게 내려간 주 창 `SW_RESTORE` 한 번, 줄 클릭 전 FStat 주 창 올리기 한 번(`AttachThreadInput`으로 지금 앞 창 입력 줄에 잠깐 붙어 `BringWindowToTop` · `SetForegroundWindow` 뒤 바로 뗌, REQ-17022))만 쓴다. 답을 기다리는 창 말은 모두 `SendMessageTimeout`(`SMTO_ABORTIFHUNG`, 2초)이고, 답이 없으면 `E-AUTO-UIS-SLOW`다(FStat이 응답 없어도 일꾼이 멈추지 않음). 저장 창의 `취소`(id 2)는 **우리가 연 저장 창**에만 누른다. 더해서 아래쪽 표 엑셀 뒤 개인정보 사유 창(`frmPrivacyMemo`)의 `tBPrivacyMemo`(Value로 정해 둔 글 넣기) · `btnOK` · `btnCancel`, 저장 뒤 같은 이름 확인 창의 `아니요(N)`만 부를 수 있다(AC-17011.6 · 17011.11). 메뉴 '환경설정' · '종료'와 그 밖의 단추는 부르지 않는다(이름 목록 시험)
- AC-17011.6: Given 저장 창도, 아래쪽 표 엑셀 뒤의 개인정보 다운로드 사유 창(AC-17011.11)도 아닌 새 창, When 뜨면, Then 그 창은 누르지 않고 멈추고 `E-AUTO-UIS-WINDOW`다(의원 PC에서는 이 두 창만 떴다 — 지킴이로 둔다). 저장 뒤 같은 이름 확인 창(#32770 `예(Y)` · `아니요(N)`)이 뜨면 `아니요`를 누르고 `E-AUTO-UIS-SAVE`다(빈 폴더 · 새 이름이라 뜨지 않아야 함)
- AC-17011.7: Given 날짜를 넣음, When 두 칸을 다시 읽은 값이 요청한 날과 다르면, Then 검색하지 않고 `E-AUTO-UIS-DATE-SET`이다. 날짜 칸 키 말로 맞지 않으면 그 대신, 검색 줄의 `btnAgo`(하루 앞) · `btnNext`(하루 뒤)를 한 번씩 눌러 끝 칸을 옮기며(누를 때마다 두 칸을 다시 읽음, 31번까지, `cbxDura`가 '일'일 때만) 맞춘다 — 두 칸이 같은 날로 함께 움직이지 않으면 그 자리에서 서고 `E-AUTO-UIS-DATE-SET`이다(의원 PC 12-19: 오늘이 아닌 날은 한 번도 확인 못 함)
- AC-17011.8: Given 멈출 일(`cancel` · [멈추기] · 관 끊김 · 보고서 하나 2분 넘음 · 모르는 창), When 생기면, Then 규칙 하나로 멈춘다 — 다음 단추를 누르기 전에 서고, 우리가 연 저장 창이 떠 있으면 그 `취소`를, 개인정보 사유 창이 떠 있으면 그 `btnCancel`을 누르고, 회차 폴더를 지운다. 엑셀 단추를 누른 뒤 멈추면 늦게 뜨는 저장 창 · 사유 창을 3초 더 찾아 같은 단추로 닫는다(열린 저장 창이 남아 사람이 [저장]을 누르면 환자 표가 다운로드 폴더에 생길 수 있어서). 모르는 창은 몇 개든 하나라도 300ms 넘게 떠 있으면 멈추고, 모르는 창이 떠 있는 동안에는 어떤 단추도 누르지 않는다. UIA가 던지는 예외(창이 막 닫힘 등)도 같은 멈추기를 지난다. 까닭은 `E-AUTO-CANCELLED` · `E-AUTO-UIS-SLOW` · `E-AUTO-UIS-WINDOW` · `E-AUTO-UIS-SCREEN`이다
- AC-17011.9: Given 일일수입통계, When 받으면, Then 아래쪽 표(환자 줄) 엑셀 단추를 **절대** 누르지 않는다. 운전기는 보고서마다 위쪽 · 아래쪽 표를 정한 표 하나(`FstatGrid`)로만 고르고(아래쪽은 보고서 4 · 6뿐), 시험이 그 표와 소스 글자를 본다. 잘못 골라도 사유 창이 뜨면 취소하고 멈춘다(AC-17011.11)
- AC-17011.10: Given 저장 창, When [저장]을 누르기 바로 전, Then 파일 이름 칸(id 1001)의 부모가 `ComboBox`이고 그 부모가 `ComboBoxEx32` 또는 `FloatNotifySink`(윈도 11 새 저장 창, 이 PC 12-19)이며(다른 꼴의 저장 창이면 넣지 않고 `취소` + `E-AUTO-UIS-SAVE`), 다시 읽어 우리가 넣은 전체 경로와 같고 그 사이 사람 입력이 없을 때만 누른다. 아니면 `취소`를 누르고 `E-AUTO-UIS-SAVE`다. 누른 뒤에는 그 경로에 파일이 생겼는지 확인하고, 없으면 `E-AUTO-UIS-SAVE`다
- AC-17011.11: Given 보고서 4 · 6(아래쪽 표)의 `btnExcel2`를 누름, When 저장 창 전에 `frmPrivacyMemo`(개인정보 다운로드 사유, 의원 PC 2026-12-19 12:19)가 뜨면, Then `tBPrivacyMemo`에 정해 둔 글 `ERP 마감일지 집계(자동, 읽은 뒤 바로 지움)`(코드 안 상수 하나, 설정 · 파일로 못 바꿈)만 넣고 다시 읽어 같을 때만 `btnOK`를 누른다. 글을 못 넣거나 다르면 `btnCancel`을 누르고 `E-AUTO-UIS-WINDOW`다. 보고서 1 · 2 · 3 · 5(위쪽 표)에서 이 창이 뜨면 `btnCancel` + `E-AUTO-UIS-WINDOW`다. 의사랑에 넣는 글은 이 사유 하나뿐이다
- AC-17011.12: Given FStat 창, When 운전기 · 일꾼이 보면, Then `GetScrollBarInfo` · `SBM_*` 같은 스크롤 막대 묻기를 하지 않는다(의원 PC에서 따라 보기 도구가 이것으로 AccessViolation 멈춤, 2026-12-19). 위쪽 표 줄 클릭 자리는 표 왼쪽 위 기준 x 60 · y 27 + 19×k(k 0 ~ 4)다
- AC-17011.13: Given 의사랑 백업 안내 창(제목 `정보`, FStat이나 `C:\ysr2000` 아래 exe의 창, 글에 `백업이 진행 중`), When 받는 중에 뜨면, Then 아무것도 누르지 않고 2초마다 보며 사라질 때까지 30분까지 기다린다(그동안 보고서 하나 2분 한도는 멈춤, `cancel`은 듣는다). 사라지면 그 단계부터 잇고(저장 기다림도 기다린 만큼 늘림), 30분이 넘으면 그 회차의 엑셀 받기 전체를 `E-AUTO-UIS-BACKUP`(`의사랑이 백업 중이라 기다리다 멈췄어요`, 10분 뒤 다시)으로 멈춘다 — 다음 보고서로 넘어가 또 기다리지 않는다(의원 PC 2026-12-19 13:25)
- AC-17011.14: Given 화면 다름(`E-AUTO-UIS-SCREEN`), When 운전기가 선 단계가 있으면, Then 일꾼이 정한 단계 낱말을 정한 번호로 바꿔 싣고(`attach-menus` · `menu` → `E-AUTO-UIS-SCREEN-MENU`, `attach-tree` · `tree` → `-TREE`, `form` → `-FORM`, `cond-dura` → `-COND-DURA`, `cond-pickers` → `-COND-DATE`, `cond-oi` → `-COND-OI`, `cond-cli` → `-COND-CLI`, `search` → `-SEARCH`, `excel` → `-EXCEL`. 그 밖의 낱말(`save-*` · `click` · 낱말 없음)은 `E-AUTO-UIS-SCREEN` 그대로, 주 창 · 단추 줄을 못 찾은 것은 원래대로 `E-AUTO-UIS-LOGIN`), 기록 '자세히'는 `의사랑 통계 화면이 달라 누르지 않았어요(왼쪽 목록)` 꼴이다. 낱말 · 번호는 정한 것뿐이고 화면 글 · 값은 싣지 않는다. 예약환자통계(5 · 6)의 화면 다름은 어느 단계든 그 칸 빈칸이다(AC-17020.2)

### REQ-17012: 받은 엑셀 지키기 [1판]
- AC-17012.1: Given 받는 폴더 줄 `%ProgramData%\Seoseungkwan\ErpAuto\out`, When 설치가 만들면, Then 세 칸 모두 주인 Administrators · 물려받기 끊음이고, `ErpAuto` · `out`은 SYSTEM · Administrators 모두 권한만(Users 없음), `Seoseungkwan`은 거기에 Users 읽기만 더한다. 이미 있던 폴더도 이렇게 다시 맞춘다
- AC-17012.2: Given 일꾼, When 폴더를 만들거나 지우기 전, Then `%ProgramData%`부터 회차 폴더까지 칸마다 다시 지점(reparse point)이 아니고 주인이 Administrators · SYSTEM이며 Users 쓰기 권한이 없음을 본다. 아니면 아무것도 지우지 않고 `E-AUTO-FOLDER`다. 지울 때는 다시 지점을 따라가지 않는다
- AC-17012.3: Given 파일 하나 저장됨, When 일꾼이 읽으면, Then 메모리로 읽은 **바로 뒤** 지우고 그다음 셈한다. 회차가 끝나면(실패 포함) 회차 폴더를 지운다. 일꾼이 켜질 때 남은 회차 폴더를 지운다. 못 지운 파일은 수만 기록한다
- AC-17012.4: Given 일꾼이 싣는 어셈블리 전부(`ErpAuto.Agent` · `ErpAuto.Uis` · `ErpAuto.Fstat` · `ErpAuto.Core`와 그 참조), When 참조와 소스 글자를 보면, Then 네트워크(`System.Net.Http` · `HttpClient` · `WebClient` · `Socket` · `WebRequest`)가 없다. 일꾼은 `Precheck.Core.dll`을 싣지 않고 새 판 확인 파일만 소스로 잇는다
- AC-17012.5: Given 일꾼, When 엑셀이나 예외를 만나면, Then 관 · 기록에 그 글을 싣지 않고 번호만 싣는다. 화면 사진을 찍지 않는다. 일꾼이 죽어도 메모리 덤프가 남지 않게 설치가 Windows 오류 보고 빼기(`ExcludedApplications`) · LocalDumps 0을 적고, 일꾼은 켤 때 `WerAddExcludedApplication` · `SetErrorMode`를 부른다

### REQ-17013: ERP에 저절로 채우기 [1판]
- AC-17013.1: Given `FillScript.Build(job, options)`(auto), When ERP 화면에서 돌면, Then 살펴본 뒤 [덮어쓰고 저장 시작] 없이 시작한다. 옵션이 없으면 지금과 똑같다(웹 흐름 시험 그대로 통과). **쪽지 하나는 한 번만 돈다** — 끝나면 `report:` 뒤 `drop`을 보내고, `ErpWindow`는 `Reported`에서 넣은 스크립트를 지운다. 같은 쪽지로 새 쪽이 열려도(로그인 뒤 돌아옴 · 사람이 돌아다님 · 붙음이 끊겼다 다시) 아무것도 하지 않고, auto의 끊김은 다시 살펴보지 않고 `report`로 알린다
- AC-17013.2: Given auto, When 끝나거나 멈추면, Then 신호 `report:{...}` 하나를 보낸다 — 상태 `s`(`done` · `failed` · `blocked` · `stopped` · `login` · `hospital` · `elsewhere`) · 채운 날 수 · 채운 칸 수 · 건너뛴 날 수 · 저장 못 한 날 수(`failed`) · 못 넣은 칸 수 · 까닭 `why`(정해 둔 목록). 칸 값 · 병원 이름 · 화면 글은 없다
- AC-17013.3: Given `ErpWindow`, When `report:`를 받으면, Then 사건 `Reported`로 트레이에 준다. 옛 세 낱말(`running` · `idle` · `drop`)은 그대로다. 트레이는 design.md 8절 표대로 상태 · 다시 하기를 정한다
- AC-17013.4: Given 저절로 시작한 회차(시간표 · 놓친 날 · 10분 뒤 다시 · [지금 시작])와 기간 채우기, When ERP에서 '확정'된 날이면, Then 건너뛰고 기록에 `ERP에서 확정된 날이라 건너뜀`을 남긴다. 살펴보기 때 상태를 못 읽은 날도 **채우기 바로 전에 다시 읽어** 확정이면 건너뛴다. 작성중 · 빈 날은 채운다. 기록 '어떻게'가 `지금 채우기`인 회차([지금 채우기] · [다시 하기] · [지금 다시], AC-17017.2)만 확정된 날도 덮어쓰고, 기간 채우기는 건너뛴다(시안 `ERP에 이미 적어 둔 날도 새 숫자로 덮어써요.`)
- AC-17013.5: Given ERP 로그인이 풀림, When 채우려면, Then `report:login`으로 멈추고 실패 까닭 `E-AUTO-ERP-LOGIN`으로 10분 뒤 다시를 따른다
- AC-17013.6: Given 트레이가 여는 ERP 창, When 켜면, Then 도우미 것과 같은 길(`BrowserFinder` · `BrowserProcess` · `--remote-debugging-pipe`, 포트 없음)이고 프로필은 `%LOCALAPPDATA%\Seoseungkwan\ErpAuto\erp-browser\<chrome|edge>`다. 회차마다 `ErpWindow.Open(job, options)`로 쪽지를 넣고, 저절로 회차는 `Page.bringToFront`를 부르지 않는다. 창은 다 채운 뒤에도 닫지 않고 Win32로 초점 없이 최소화해 둔다(의원 PC 확인 전 처음 값)
- AC-17013.7: Given 쪽지의 `hospital`, When 만들면, Then 고정 글 `ERP 자동 마감`이다(설정 창에 병원 이름 칸이 없다). auto일 때 ERP 화면 판의 병원 줄 대신 `ERP 자동 마감이 채우는 중이에요. 끝날 때까지 이 창은 그대로 두세요.`를 보인다
- AC-17013.8: Given ERP 채우기 단계, When 10분 안에 `report:`가 오지 않으면, Then 트레이가 쪽지 스크립트를 지우고 `E-AUTO-ERP-STOPPED`로 끝내며 10분 뒤 다시를 따른다
- AC-17013.9: Given ERP 채우기 단계(화면 안 글만 바꾸므로 마우스와 무관), When 사람 입력이나 [멈추기]가 오면, Then 그 단계는 끝까지 한다. [멈추기]는 그 단계가 끝난 뒤 남은 날을 시작하지 않는 것으로 하고, 알림 줄을 `ERP에 채우는 중이에요. 이 단계가 끝나면 멈춰요.`로 바꾼다. 트레이는 쪽을 다른 주소로 옮기지 않는다(업무일지 1 · 2 저장 사이에서 끊지 않게)

### REQ-17014: 설정 창 [1판]
- AC-17014.1: Given 설정 창, When 열면, Then 제목 `ERP 자동 마감 (의사랑)`, 위 상태 줄(의사랑 · ERP · 다음 채우기), 탭 넷 `자동 채우기` · `코드 설정` · `ERP 연결` · `기록`, 아래 줄 [설정 내보내기] · [설정 가져오기] · 판 글 · [저장]이 시안과 같은 자리 · 같은 글이다. 판 글은 1판 `판 1.0.0 · 새 판은 새 zip으로 깔아요`, 2판(스스로 새 판) 뒤 시안 글 `판 1.0.0 · 새 판은 저절로 바뀌어요`다
- AC-17014.2: Given 자동 채우기 탭, When 보면(기간 고르기는 AC-17023.1), Then '저절로 채우기' 묶음(켜기 `켜짐`/`꺼짐` · 채울 시각 시 · 분 · 채울 요일 일곱 · 채울 날 `그날 것` / `전날 것 (아침에 채울 때)` · 놓친 날 체크 · 도움 글 두 줄)과 '지금 채우기' 묶음(날짜 · [지금 채우기] · 도움 글)이 시안 글 그대로다
- AC-17014.3: Given [지금 채우기], When 누르면, Then 고른 날(오늘부터 62일 전까지) 하나를 바로 채운다(쉬는지 보지 않고, 입력으로 멈추지 않음). 도는 중이면 단추가 꺼진다
- AC-17014.4: Given ERP 연결 탭, When 보면, Then 'ERP 창'(상태 · 확인한 때 · [ERP 창 열기] · 도움 글)과 '의사랑'(통계 상태 · FStat 판 · 도움 글)이 시안 글 그대로다. ERP 상태는 마지막 `report`와 [ERP 창 열기] · 트레이가 켤 때 `Target.getTargets`로 본 탭 주소로 정한다(쿠키는 보지 않음). [ERP 창 열기] 때 ERP 쪽 탭이 없으면 마감일지 주소로 새 탭을 연다(`Target.createTarget`, 빈 첫 탭은 채우기 쪽지용으로 둠 — 의원 PC에서 빈 탭만 떴음). 시안에 없는 상태는 design.md 9절 글이다
- AC-17014.5: Given 바꾼 것이 있음, When 창을 닫으려 하면, Then `저장하지 않은 것이 있어요. 저장할까요?`를 묻는다([저장] · [저장 안 함] · [취소]). 닫아도 트레이는 남는다
- AC-17014.6: Given 창 크기, When 보면, Then 시안처럼 900px 너비 한 가지다. 화면 사진(design.md 11절)이 시안 상태 아홉과 같은 글 · 같은 자리다

### REQ-17015: 코드 설정과 코드 고르기 [1판]
- AC-17015.1: Given 코드 설정 탭, When 보면, Then 위 줄(`의사랑 코드 목록 412개 (12/19 받음)` 꼴 · [의사랑에서 다시 받기] · `기간별처방통계에서 코드와 이름만 받아요.`)과 세 묶음(치료별 건수 · 매출 / 진료 · 치료현황만 / 운영 지표 · 환자현황)의 줄 · 설명 글이 시안과 웹 `SECTIONS_UIS` 그대로다
- AC-17015.2: Given 회차마다 받은 기간별처방통계(보고서 2) · [의사랑에서 다시 받기], When 끝나면(그날 회차가 실패 · 멈춤으로 끝나도 보고서 2를 읽었으면 — 일꾼은 실패 답에도 읽은 보고서 2의 코드 줄을 싣는다), Then 트레이가 그날 코드 줄(코드 · 이름 · 총투여량)을 `codes.json`에 날짜마다 두고 최근 30일 것을 웹 `uisCodes`와 같이 묶어(많은 차례 2,000개까지) 코드 고르기에 보인다. 1판 [의사랑에서 다시 받기]는 일꾼 `codes`가 **어제 하루** 보고서 2를 받는 것이다(사람이 누른 일이라 입력으로 멈추지 않고, 받는 동안 단추가 꺼짐). [2판] 어제까지 30일을 하루씩 30번 받는다
- AC-17015.3: Given [고르기], When 누르면, Then `{줄} · {건수로|매출로} 셀 코드 고르기` 작은 창에 찾기 칸 · `찾은 코드 n개` · 코드 · 이름 · `최근 30일 총투여량` 표 · [닫기] · [고르기 (n개)]가 시안 그대로다. 줄마다 20개까지
- AC-17015.4: Given 기타 줄 이름 칸, When 저장하려면, Then 웹 `etcProblems`와 같은 검사(코드를 골랐는데 이름이 빔 · 고정 줄 이름과 같음 · 기타끼리 같음)를 줄 옆 글로 알리고 저장하지 않는다
- AC-17015.5: Given 고른 칩이 셋보다 많음, When 보면, Then 앞 둘과 `외 n`으로 줄인다(시안 물리치료 줄)
- AC-17015.6: Given 코드 고르기 찾기 칸, When 적은 글이 코드 꼴(웹 `cleanCode`를 지남)이고 목록에 없으면, Then 표 맨 위에 `{코드} (목록에 없음)` 줄을 보여 직접 넣어 고를 수 있다(코드 목록이 비어 있어도 고를 수 있게)

### REQ-17016: 오른쪽 아래 알림 [1판]
- AC-17016.1: Given 네 상태(기다림 · 채우는 중 · 다 채움 · 못 함), When 띄우면, Then 머리 글 · 본문 · 단추가 시안 `tWait` · `tRun` · `tDone` · `tFail` 글 그대로다(날짜 · 수 · 시각만 바뀜)
- AC-17016.2: Given 채우는 중, When 보면, Then 단계 셋(`의사랑 엑셀 받기 n/{받을 수}` + 보고서 이름 · `마감 숫자 계산` · `ERP에 채우기`), 진행 막대, 도움 줄, [멈추기]다. `약 n분 남음`의 n은 엑셀 받기 단계면 남은 보고서 수(받을 수 − 다 받은 수) × 30초 + 1분(분으로 올림), 셈 · ERP 단계면 1분이다(기간 채우기는 AC-17023.4). 도움 줄은 저절로 회차면 시안 글(`마우스와 키보드를 만지지 마세요. 만지면 잠깐 멈췄다가 이어서 해요. 약 n분 남음.`), 사람이 누른 회차면 `직접 시작해서 마우스와 키보드를 써도 멈추지 않아요. 의사랑 통계 화면만 만지지 마세요. 약 n분 남음.`, ERP 단계에서 [멈추기]를 누른 뒤면 AC-17013.9 글이다. [멈추기]는 AC-17011.8 · 17013.9 규칙으로 멈추고 그날을 '멈춤'으로 둔다(10분 뒤 다시 하지 않음). [멈추기]가 화면 줄을 1초 넘게 막지 않는다 — 관은 비동기로 열고 `cancel`은 화면 줄이 아닌 곳에서 보내며, 2분 안에 일꾼 답이 없으면 관을 끊고 멈춘다(FStat이 응답 없거나 백업을 기다리는 중이어도). 일꾼에 붙는 중이거나 요청을 쓰는 중에 눌러도 버려지지 않는다(붙은 바로 뒤 `cancel`을 보내고, 그날은 ERP에 채우지 않는다)
- AC-17016.3: Given 다 채움, When 보면, Then `칸 n개를 채웠어요. 받은 엑셀은 지웠어요.`와 `직접 넣을 칸 n개: 주사1회환자 · 신환주사환자 · 신환주사건수`(받지 않은 보고서 칸이 있으면 그 줄 이름을 이어 붙이고 다섯 넘으면 `외 n개`), [기록 보기] · [ERP 열기]다
- AC-17016.4: Given 못 함(다시 할 것이 남음), When 보면, Then 까닭의 '지금 글' + `{시각}에 다시 해요 ({두|한} 번 남음).`(로그인 까닭이면 `로그인해 두시면`을 앞에), [오늘은 건너뛰기] · [지금 다시]다. 다시 하지 않는 실패면 design.md 9절 마지막 글이다
- AC-17016.5: Given 다 채움 알림, When 10초가 지나면, Then 저절로 닫히고, 기다림 · 못 함은 사람이 닫거나 상태가 바뀔 때까지 남는다. 알림은 다른 창의 초점을 빼앗지 않는다

### REQ-17017: 기록 [1판]
- AC-17017.1: Given 기록 탭, When 보면, Then 열 `채운 날` · `언제` · `어떻게` · `결과` · `자세히`와 아래 글 `🔒 기록에는 날짜 · 결과 · 칸 수만 남아요. 받은 엑셀은 이 PC 안에서 읽은 뒤 바로 지우고, 밖으로 보내지 않아요.`가 시안 그대로다. 최근 것이 위다
- AC-17017.2: Given 한 회차, When 기록하면, Then '어떻게'는 `저절로` · `저절로 (첫 번째)`(다시 할 것이 남은 줄) · `저절로 (두 번째)` · `저절로 (세 번째)` · `놓친 날` · `지금 채우기`(사람이 누른 [다시 하기] · [지금 다시]도 — 못 해도 저절로 다시 하지 않고 남은 저절로 다시 하기는 버림, 의원 PC 13:06)이고, '결과'는 `채움 · 칸 n개`(초록) · `못 함`(빨강) · `못 함 · {시각} 다시`(노랑), '자세히'는 design.md 10절 규칙 글이다(다시 할 것이 남으면 까닭의 '지금 글', 끝난 실패면 '지난 글'). 끝난 실패 줄에 [다시 하기]가 있다
- AC-17017.3: Given 기록 파일 `logs\YYYY-MM.log`, When 보면, Then 한 줄은 design.md 10절 칸(시각 · 회차 · 단계 · 채운 날 · 보고서 번호 · 상태 번호 · 수)뿐이다. 금액 · 인원 · 파일 이름 · 경로 · 창 제목 · 병원 이름 · 칸 값이 없다(시험이 `FAKE_TEXTS`와 끝에서 끝 시험의 남다른 칸 값을 찾는다)
- AC-17017.4: Given 90일 지난 기록, When 트레이가 켜지면, Then 지운다

### REQ-17018: 새 판 [2판]
- AC-17018.1: Given 도우미의 새 판 코드(`Precheck.Core/Update` · `Precheck.Windows/Update`), When '제품 이름표'(알림 주소 · 릴리스 앞 글 · zip 이름 · 주 exe 이름 · 허용 host)를 받게 바꾸면, Then 도우미는 처음 값 그대로이고 도우미 새 판 시험이 그대로 통과한다
- AC-17018.2: Given ErpAuto 이름표, When 보면, Then 알림 파일은 GitHub 고정 릴리스 `erp-auto-channel`의 `latest.json`, 태그 `erp-auto-v<판>`, zip `erp-auto-<판>.zip`, 주 exe `ErpAutoAgent.exe` · `ErpAuto.exe`이고 서명 키는 도우미와 같다
- AC-17018.3: Given 트레이, When 6시간마다 알림 파일을 보고 새 판이 있으면, Then zip을 받아 관 `update { version, sha256, sig, zip }`으로 넘기고 **트레이는 끝난다**. 일꾼은 ErpAuto 이름표로 해시 · 서명을 **스스로 다시** 보고, 판은 zip 안 `ErpAutoAgent.exe`의 파일 판에서 읽어 깔린 판보다 새것일 때만 받는다. 넘긴 트레이 프로세스가 끝나기를 기다린 뒤 이름 바꾸기로 앱 폴더를 갈고 `ErpAuto Tray` 작업을 부른다. 30초 안에 새 트레이의 준비 신호(`ReadySignal`)가 없으면 앞 판으로 되돌린다. 도는 중이면 끝난 뒤로 미룬다
- AC-17018.4: Given 서명이 맞는 옛 판 zip(다시 보내기) · 도우미 zip · 판이 알림과 다른 zip, When `update`로 오면, Then 일꾼이 받지 않는다(`E-AUTO-UPDATE-OLD` · `E-AUTO-UPDATE-PRODUCT` · `E-AUTO-UPDATE-BAD`)

### REQ-17019: 설치와 지우기 [1판]
- AC-17019.1: Given zip(`erp-auto-1.0.0.zip`, `make-zip.ps1`이 이 PC에서 만듦 — 1판은 서명 없음)의 `설치.cmd`, When 두 번 누르면, Then UAC 한 번 → 앱 폴더 `%ProgramFiles(x86)%\Seoseungkwan\ErpAuto\app` 복사 → 받는 폴더 줄과 권한(AC-17012.1) → 오류 보고 빼기(AC-17012.5) → 예약 작업 둘 → 트레이 켜기 → 설정 창이다
- AC-17019.2: Given 예약 작업 둘, When XML을 보면, Then 둘 다 작업 폴더 `\Seoseungkwan\`, 보안 글 `D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;<그 사용자 SID>)`, `MultipleInstancesPolicy` `IgnoreNew`, `DisallowStartIfOnBatteries` · `StopIfGoingOnBatteries` 거짓이다. `ErpAuto Agent`: 그 사용자 · 가장 높은 권한 · 로그인했을 때만 · 트리거 없음 · `ExecutionTimeLimit` `PT2H`. `ErpAuto Tray`: 로그인 때 · 보통 권한 · `ExecutionTimeLimit` `PT0S`(끝없음)
- AC-17019.3: Given 보통 권한 트레이, When 일꾼이 필요하면, Then UAC 없이 `ErpAuto Agent` 작업을 부른다. 일꾼은 일이 없으면 5분 뒤 끝난다
- AC-17019.4: Given `uninstall.ps1`, When 돌리면, Then 작업 둘 · 앱 폴더 · 받는 폴더 · 오류 보고 빼기 줄을 지우고 설정 · 기록 · 브라우저 프로필은 묻고 지운다
- AC-17019.5: Given 일꾼, When DLL을 부르면, Then 앱 폴더 · System32에서만 부른다(`SetDefaultDllDirectories`)

### REQ-17020: 의원 PC에서 확인할 것 (의원 PC 확인 뒤) [2판, AC-17020.2 · AC-17020.5는 1판]
- AC-17020.1: [2판] Given 따라 보기 결과(위 표 줄 누르기 U3 · 예약환자통계 차례 U13 · 통계 로그인 U4 · 조건 값 U6), When 운전기를 마무리하면, Then 실제 창 차례를 가짜 FStat에 똑같이 넣고 그 가짜에서 그 보고서가 받아진다
- AC-17020.2: Given 예약환자통계 창(U13 아직 모름), When 창 종류가 `frmTwoGrid`가 아니거나 `btnExcel1` · `btnExcel2`가 없으면, Then 보고서 5 · 6만 받지 않고(그 칸 `missing`, 회차 실패 아님) 기록에 `E-AUTO-UIS-SCREEN`을 남긴다
- AC-17020.3: [2판] Given 실제 FStat 엑셀 꼴(U8), When 넷(BIFF8 · xlsx · HTML · SpreadsheetML) 밖이거나 라벨 줄이 다르면, Then 읽기를 넓히고 같은 꼴의 가짜 책을 보기 파일에 더한다(실제 파일은 커밋하지 않음)
- AC-17020.4: [2판] Given ERP 계정이 병원을 바꿀 수 있음이 확인되면(U7), When auto로 채우려면, Then ERP 화면의 병원 이름을 읽어 첫 [지금 채우기] 때 상태 파일에 둔 해시(`erpHospitalHash`, SHA-256)와 다르면 `report:hospital`로 멈춘다. 이름 글자는 어디에도 두지 않는다. 바꿀 수 없으면 이 검사는 두지 않는다
- AC-17020.5: Given 의원 PC 하루치, When [지금 채우기]를 하면, Then ERP 숫자가 웹 ERP 마감 탭과 같다. 그 뒤에 저절로 채우기를 켠다

### REQ-17021: 울타리 [1판]
- AC-17021.1: Given 트레이, When 바깥과 말하면, Then 1판 트레이는 HTTP 코드가 없다(ERP는 브라우저가 감). [2판] HTTP는 새 판 확인 · 받기 하나이고 host는 이름표의 허용 목록뿐이다
- AC-17021.2: Given 모든 ErpAuto C# 소스, When 글자를 보면, Then 비밀번호 · 로그인 칸을 읽거나 넣는 코드가 없고, 의사랑 폴더(`C:\ysr2000`) · DB에 쓰는 코드, 레지스트리에 쓰는 코드(설치 스크립트의 오류 보고 빼기 줄만 예외)가 없고, 화면 사진 API(`CopyFromScreen` · `PrintWindow` · `BitBlt`)를 쓰지 않는다
- AC-17021.3: Given 트레이가 부르는 CDP 이름, When 보면, Then 도우미와 같은 정해 둔 목록(11개)뿐이고 로그인 칸 · 쿠키 · 저장 자리를 읽지 않는다. 쪽지 · 칸 값을 파일 · 기록 · 명령 줄에 남기지 않는다
- AC-17021.4: Given 저장소 `CLAUDE.md`와 `docs/ADR.md`, When 보면, Then ADR-093과 예외 한 줄이 있다
- AC-17021.5: Given 일꾼 · 트레이 exe, When 명령 줄 인자를 보면, Then 시험용 깃발(관 이름 · 폴더 · 시계 바꾸기)을 받지 않는다. 시험은 같은 프로세스 안에서 바꿔 넣는다(소스 글자 시험)

### REQ-17022: 아래쪽 표(내원일별환자현황 · 예약환자통계)를 스스로 맞춰 받기 [1판]
- AC-17022.1: Given 내원일별환자현황 검색 뒤, When 받으면, Then 먼저 위쪽 표(`btnExcel1`, 보고서 3)를 받아 일꾼 안에서 그날 인원 N(`visits.people`) · 신환 F(`visits.fresh`)를 읽고, 아래쪽 표(`btnExcel2`, 보고서 4)를 그대로 받아 읽어 `visitPatients.rows == N` · `visitPatients.fresh == F`이고 조회일이 요청한 날일 때만 받는다. 가짜 FStat 시험: 아래 표가 처음부터 맞음 → 클릭 없이 받음
- AC-17022.2: Given 처음 아래 표가 맞지 않음, When 맞춰 보면, Then 위쪽 표 `FGridOne`에 **한 번 클릭**을 최대 다섯 번 한다(표 안 x 60px, y는 머리 줄 바로 아래부터 정한 칸 다섯 — design.md 6절). 클릭마다 아래 표가 가라앉기를 기다려 다시 받고 다시 견준다. 가짜 FStat 시험: 두 번째 클릭에서 맞음 → 받음
- AC-17022.3: Given 다섯 번 모두 맞지 않음, When 끝나면, Then 보고서 4는 받지 않고 그 칸은 `missing`(직접 넣을 칸에 셈)이며 회차는 실패가 아니다. 어림해 넣지 않는다. 가짜 FStat 시험: 끝내 안 맞음 → 칸 비움
- AC-17022.4: Given 다른 줄이 골라져 아래 표가 그날의 일부만 보임(예 `직장`만), When 견주면, Then 줄 수가 N과 달라 받지 않는다. 가짜 FStat 시험: 일부 줄 → 거절
- AC-17022.5: Given 클릭, When 하면, Then 진짜 마우스 한 번 누르기(`SendInput`)이고 **두 번 누르기는 절대 하지 않는다**. 사람 입력이 3초 안에 없고 FStat이 맨 앞이며 누를 자리가 `FGridOne` 안일 때만 하고, 누른 뒤 커서를 제자리로 돌리며 `inputAt`을 알린다. 조건이 30초 안에 안 맞으면 클릭하지 않고 AC-17022.3으로 간다
- AC-17022.6: Given 맞춰 보며 받은 아래 표 파일, When 하나씩 받으면, Then 모두 받는 폴더에 저장하고 일꾼이 읽은 바로 뒤 지운다(맞지 않은 파일도). 일일수입통계에서는 이 길을 쓰지 않는다(AC-17011.9)
- AC-17022.7: Given 예약환자통계 검색 뒤, When 받으면, Then 같은 길로 위쪽 표(보고서 5)의 `rsv.total` · `rsv.visited`와 아래쪽 표(보고서 6) `rsvPatients.rows` · `rsvPatients.visited`가 같고 웹 `rsvSpanOf`의 날이 요청한 하루일 때만 6을 받는다. 아니면 클릭 다섯 번까지, 끝내 안 맞으면 6 칸 `missing`. 보기 파일 `uis-match.json` 한 경우와 가짜 FStat 시험 하나

### REQ-17023: 기간 채우기 [1판] (명세 고침 6, 2026-12-19 사용자 "기간으로도 자동으로 채울 수 있게 해", 시안 `docs/mockups/erp-auto/range.html` 승인 "ㅇㅋ")
- AC-17023.1: Given 자동 채우기 탭 '지금 채우기' 묶음, When 보면, Then 맨 위에 `채울 날` 줄(`하루` · `기간`, 처음 값 `하루`)이 있다. `하루`면 AC-17014.2 · AC-17014.3 그대로(날짜 · [지금 채우기] · 도움 글)다. `기간`이면 `기간` 줄(시작 날짜 `~` 끝 날짜 · 옅은 `{n}일 · 약 {걸릴 때}`) · [기간 채우기 시작] · 도움 글 세 줄이 시안 `range.html` 글 그대로다. 고른 것은 설정 파일에 두지 않는다(창을 다시 열면 `하루`)
- AC-17023.2: Given 기간 고르기, When 처음 보면, Then 끝은 어제, 시작은 끝이 든 달의 1일이다. 고를 수 있는 날은 오늘부터 62일 전까지(AC-17014.3과 같음)이고 시작 ≤ 끝 · 31일까지다. 어기면 [기간 채우기 시작]이 꺼지고 `{n}일 · …` 자리에 빨강 `고를 수 없는 기간이에요 (31일까지 · 오늘까지 · 62일 전부터)`다. 걸릴 때는 하루 4분으로 셈해 10분 미만이면 `약 {m}분`, 그 밖은 10분 단위 반올림으로 `약 {h}시간 {m}분` · `약 {h}시간` · `약 {m}분`이다(18일 → `약 1시간 10분`)
- AC-17023.3: Given [기간 채우기 시작], When 누르면, Then 시작부터 끝까지 옛날 날부터 하루씩 [지금 채우기]와 같은 한 날(받기 → 셈 → ERP 채우기 · 저장, 쉬는지 보지 않음 · 입력으로 멈추지 않음 · 저절로 다시 하지 않음 · 못 해도 놓친 날이 되지 않음)을 한다. 회차 40분 한도(AC-17007.5)는 쓰지 않는다. ERP에서 확정된 날은 건너뛴다(design.md 10절 5번). 한 날이 못 되면 기록에 남기고 다음 날로 간다. 같은 까닭 번호로 두 날 잇달아 못 하면 남은 날은 하지 않고 끝낸다. 도는 동안 [지금 채우기] · [기간 채우기 시작] · [의사랑에서 다시 받기]는 꺼지고, 시간표 때가 오면 기간이 끝난 뒤 쉬는지 보기로 간다. PC가 잠들지 않게 하는 것(AC-17008.5)은 기간 끝까지다. 도는 동안 바꾼 설정(켜기 · 끄기 · [저장])은 바로 적용되고, 기간 뒤 밀린 시간표 보기는 새 설정으로 한 번만 한다
- AC-17023.4: Given 기간 채우는 중, When 오른쪽 아래 알림을 보면, Then 머리 `ERP 자동 마감 · 기간 채우는 중 ({MM/DD} ~ {MM/DD})`, 첫 줄 굵은 `날 {k}/{n} · {MM/DD} ({요일})`와 옅은 `채움 {a} · 못 함 {b}`, 단계 셋은 그날 것(AC-17016.2), 진행 막대는 기간 전체, 도움 줄은 사람이 누른 회차 글(AC-17016.2)이고 `약 {n}분 남음`은 남은 날(그날 포함) × 4분을 AC-17023.2 셈으로 쓴다. [멈추기]는 그날을 '멈춤'으로 두고 남은 날을 하지 않은 채 끝 알림을 띄운다
- AC-17023.5: Given 기간이 끝남(다 함 · 두 날 잇달아 못 함 · [멈추기]), When 알림을 보면, Then 머리 `기간 채우기를 마쳤어요 ({MM/DD} ~ {MM/DD})`(못 한 날 · 안 한 날이 없으면 초록 점, 있으면 노랑 점), 본문 굵은 `채움 {a}일` · `건너뜀 {c}일`(있을 때만) · 빨강 `못 함 {b}일`(있을 때만), 못 한 날마다 빨강 `{MM/DD} ({요일})` + 까닭의 '지난 글'(다섯 줄까지, 넘으면 `외 {n}일`), 안 한 날이 있으면 `남은 {n}일은 하지 않았어요.`, 끝 줄 `받은 엑셀은 모두 지웠어요. 직접 넣을 칸은 날마다 3개씩 남아요(주사1회환자 · 신환주사환자 · 신환주사건수).`, 단추 [기록 보기] · [못 한 날 다시](못 한 날 · 안 한 날이 있을 때만) · [ERP 열기]다. 저절로 닫히지 않는다. [못 한 날 다시]는 그 날들만 AC-17023.3 차례로 다시 한다
- AC-17023.6: Given 기간 채우기의 한 날, When 기록하면, Then 날마다 한 줄이고 '어떻게'는 `기간 채우기 ({k}/{n})`다. 기록 파일 '어떻게' 칸은 `range:{k}/{n}`(수만, 상태 파일은 `range`)이고, 기록 탭은 range 줄을 회차 하나로 묶지 않고 날마다 한 줄로 그린다. '자세히'는 design.md 10절 규칙에서 6번을 `직접 넣을 칸이 3개보다 많으면 직접 넣을 칸 {n}개 남음`으로 읽는다. 안 한 날은 기록 줄 · 상태 파일 줄을 만들지 않는다. 상태 파일 · 기록에는 기간의 시작 · 끝 말고 날짜 · 결과 · 칸 수만이다(AC-17009.5 · AC-17017.3 그대로)

## 범위 밖
- 비트 의원, 웹앱 도우미에 싣기, 웹 TS 셈 은퇴(design.md 14절 '나중')
- 웹앱 화면 · 서버 · DB 고침. 웹 `erp_settings`의 코드 설정을 가져오기(이 프로그램 설정 창에서 다시 고른다)
- 의사랑 · ERP 비밀번호 넣기, FStat 켜기 · 로그인, 의사랑 설정 · 자료 고치기
- ERP 상태(작성중 → 확정) 바꾸기, 직접 넣을 칸 채우기
- 화면 사진 · 원격 보기 · 서버로 숫자 보내기
- 폰 화면
