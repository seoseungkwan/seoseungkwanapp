# 설계: 내원내역 날짜 저절로 맞추기

## 1. Core (`helper/src/Precheck.Core/Input`)
- `PeriodTyper`(새 파일, 순수): `IDateCell { string Text(); bool Key(int vk); bool Chars(string digits); }`
  - `Set(IDateCell cell, string day, bool widening, IWaitClock clock): bool` — 의사랑 자동 마감의 `DateTyper`(erp-auto AC-17011.7, 의원 PC에서 된 방법)를 옮기고 셋을 바꾼다: ① 자리 알아보기를 넣을 날 쪽 키부터 ② 넓어지는 쪽(시작이 앞으로 · 끝이 뒤로)은 연 → 월 → 일, 좁아지는 쪽은 일 → 월 → 연: 넣는 동안에도 시작이 끝을 넘지 않는다 ③ 안 되면 자리를 다시 알아보고 다른 차례로 한 번 더
  - `SetPeriod(IDateCell from, IDateCell to, string first, string last, IWaitClock clock): bool` — 끝 칸부터인지 정하고 둘을 넣은 뒤 두 칸을 다시 읽는다
  - 키가 false(답 없음)면 바로 끝낸다. 자리마다 0.5초까지 기다린다(`IWaitClock`)
  - ErpAuto와 코드를 함께 쓰지 않는다: 따로 까는 프로그램이고 의존 방향이 없다
- `IChartUi.SetListPeriod(string from, string to): string?` — 맞췄으면 null, 못 맞췄으면 까닭
- `ChartRules.PeriodToSet(ListFilter filter, IReadOnlyList<InputItem> items): (string First, string Last)?` — 기간을 읽었고 묶음 기간을 담지 않을 때만
- `InputRunner.CheckListPeriod`: 읽기 → `PeriodToSet`이 있으면 `SetListPeriod` 한 번 → 다시 읽기 → `ListProblem`. 여기는 [확인] 뒤, 첫 사람 앞 한 곳이다. 뒤의 `Days` · `InputPace`는 다시 읽은 기간을 쓴다

## 2. Windows (`UChartAutomation`)
- `SetListPeriod`: `FindListWindow` → 최소화 · 꺼짐 확인 → `dtpFrom` · `dtpTo`를 `Pick`(하나, 또는 보이는 것 하나) → 창 종류 이름에 `SysDateTimePick32` → `PeriodTyper.SetPeriod`
- 칸에 키 보내기는 `SendMessageTimeout(WM_KEYDOWN · WM_KEYUP · WM_CHAR, 10초)`: 그 칸에만 간다. 마우스 · 전체 키보드 · 초점을 쓰지 않는다. `DTM_SETSYSTEMTIME`은 다른 프로그램 메모리에 자리를 잡아야 하고 비트가 바뀐 줄 모르므로 쓰지 않는다
- 키마다 앞에서 내원내역 창이 켜져 있는지 본다. 꺼져 있으면 비트에 다른 창이 뜬 것이라 멈춘다
- 맞춘 뒤 비트가 목록을 다시 읽을 수 있어 창 제목이 0.3초 그대로일 때까지 3초까지만 기다린다

## 3. 웹
- `InputMode.tsx` 안내 글 두 개, `versions.ts` `LATEST_HELPER = '0.31.6'`, `public/helper-update/latest.json`

## 4. 가짜 비트
- `FakeBit`에 `date-pickers`(진짜 WinForms DateTimePicker, yyyy-MM-dd) · `date-alert`(시작이 끝보다 늦어지면 창을 띄움) 모드를 더한다. GitHub 컴퓨터에서만 돈다. 실제 비트에서 되는지는 의원 PC에서만 안다
