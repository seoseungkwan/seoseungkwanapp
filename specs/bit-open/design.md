# 설계: 비트 저절로 열고 날짜까지 맞추기

## 1. 실제 비트에서 확인한 것 (2026-12-24, 이 PC의 외래진료실)
- BITDoctorOrder.exe는 `requireAdministrator` 프로그램이다. 도우미가 다룰 수 있는 PC는 도우미도 관리자 권한 토큰인 PC(UAC를 끈 PC)다
- 본 화면 창 이름 `fODoctorOrder`, 제목에 '외래진료실'. 도구 줄은 Infragistics 도구 줄이고 창 안에 접근성 이름이 `DockTop`인 칸이다. MSAA(`AccessibleObjectFromWindow` OBJID_CLIENT) 자식을 두 층 내려가면 이름 '외래환자' · 역할 43(누르기 단추) · 기본 동작 'Press'가 하나 있다(찾는 데 1~2초). `accDoDefaultAction`으로 누르면 1초쯤 뒤 답하고 1.8초에 내원내역 창(`fLPatientComeByDay`)이 뜬다. 모달이 아니다
- 내원내역의 [당일] `chk_day` · [1주] · [2주] · [당월] · [기간] `chk_period`은 BUTTON 칸이고 BM_GETCHECK는 늘 0이라 골랐는지 모른다. [기간] 전에는 `dtpFrom` · `dtpTo`가 꺼져 있고, `chk_period`에 BM_CLICK을 보내면 바로 켜진다
- 날짜를 바꿔도 제목 · 목록은 그대로다. `btnSch`에 BM_CLICK을 보내면 0.2~0.3초 뒤 제목이 '2026-12-21 ~ 2026-12-22     내원내역 - 165 명'으로 바뀐다. 하루짜리는 '2026-12-15     내원내역 - 81 명'이나 '2026-12-21 ~ 2026-12-21 …' 둘 다 나온다

## 2. 도우미
- Core `VisitsOpener.Open(IBitWindows windows, IWaitClock clock, Func<bool> stop)` → 까닭 또는 null. 차례와 기다림만 정한다. `IBitWindows`: 지금 모양(`Look()` → 꺼짐 · 다룰 수 없음 · 본 화면만 · 본 화면이 막힘 · 둘 다 · 여럿), `CanStart`, `Start()`, `PressOutpatients()`(됨 · 못 찾음), `Restore()`. Windows 쪽 `BitWindows`가 `NativeTarget` · 창 찾기 · MSAA를 쓴다
- `IChartUi.OpenVisits(Func<bool> stop)`를 더하고 `InputRunner.Run`이 `MustAsk` 거절 다음, `CheckFingerprint` 앞에서 넣을 사람이 있을 때만 부른다
- 켜기: `UseShellExecute`, 작업 폴더는 EXE 폴더, 인자 없음. 도우미가 관리자 토큰일 때만(`WindowsPrincipal.IsInRole`). 설치 위치는 `NativeTarget`의 검사(고정 드라이브 · 다시 가리키는 폴더 거절)를 그대로 지난다
- 누르기는 딴 스레드(STA)에서 하고 답을 20초까지만 기다린다: 비트가 모달 창을 띄우면 답이 안 올 수 있다. 창이 떴으면 답이 없어도 된 것이다
- `SetListPeriod`: [기간] → 두 칸(PeriodTyper 그대로) → 검색 종류 · 검색 칸 비우기 → [검색] → 제목. 단추는 UIA Invoke 대신 PostMessage BM_CLICK 한 번이다(Invoke가 2초 한도를 넘기면 두 번 누르게 된다). 제목의 기간은 `ChartRules.ListPeriod`로 읽는다. 모두 합친 한도는 50초
- `ChartRules.PeriodToSet`에 폰 묶음인지(담기만 하면 됨)를 넘긴다

## 3. 웹
- `BIT_OPEN_HELPER = '0.34.0'`. PC 이어 주기 `stateWhat`이 도우미 판으로 `opens`를 정한다. 폰 ③ · `autoCheck`은 `opens`면 기간을 보지 않는다
- 옛 폰 화면은 모르는 칸(`opens`)이 든 상태를 읽지 못한다: 배포 뒤 폰 화면을 한 번 새로 연다(TWA 앱은 열 때마다 새로 받는다)

## 4. 결정 기록
- docs/ADR.md ADR-108: 도우미가 비트 외래진료실을 켜고 [외래환자] · [기간] · [검색]을 누른다(ADR-104를 넓힘). 버린 길: 화면 좌표 누르기, 비트 DLL의 창을 도우미 안에서 띄우기, 도우미를 늘 관리자 권한으로 켜기
