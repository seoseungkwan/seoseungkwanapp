# 설계: 내원내역 날짜 저절로 맞추기

## 1. Core (`helper/src/Precheck.Core/Input`)
- `PeriodTyper`(새 파일, 순수): `IDateCell { string? Text(); bool Key(int vk); bool Chars(string digits); }`(글이 null이면 비트가 바쁜 것)
  - `Set(IDateCell cell, string day, bool isEnd, IWaitClock clock): bool` — 의사랑 자동 마감의 `DateTyper`(erp-auto AC-17011.7, 의원 PC에서 된 방법)를 옮기고 셋을 바꾼다: ① 오른쪽 키 세 번으로 '일'에서 시작하고, 시작은 앞으로 · 끝은 뒤로 움직여 자리를 본다(2026-12-23 진짜 윈도우 날짜 칸으로 확인: 아무도 안 누른 칸은 자리가 없고 오른쪽 키 하나에 '연'이 된다) ② 넓어지는 쪽(시작이 앞으로 · 끝이 뒤로)은 연 → 월 → 일, 좁아지는 쪽은 일 → 월 → 연: 넣는 동안에도 시작이 끝을 넘지 않는다 ③ 안 되면 자리를 다시 알아보고 다른 차례로 한 번 더
  - `SetPeriod(IDateCell from, IDateCell to, string first, string last, IWaitClock clock): bool` — 끝 칸부터인지 정하고 둘을 넣은 뒤 두 칸을 다시 읽는다
  - 키가 false(답 없음)면 바로 끝낸다. 자리마다 0.5초까지 기다린다(`IWaitClock`)
  - ErpAuto와 코드를 함께 쓰지 않는다: 따로 까는 프로그램이고 의존 방향이 없다
- `IChartUi.SetListPeriod(string from, string to, Func<bool> stop): string?` — 맞췄으면 null, 못 맞췄으면 까닭
- `ChartRules.PeriodToSet(ListFilter filter, IReadOnlyList<InputItem> items): (string First, string Last)?` — 기간을 읽었고 묶음 기간을 담지 않을 때만
- `InputRunner.CheckListPeriod`: 읽기 → `PeriodToSet`이 있으면 `SetListPeriod` 한 번 → 다시 읽기 → `ListProblem`. 여기는 [확인] 뒤, 첫 사람 앞 한 곳이다. 뒤의 `Days` · `InputPace`는 다시 읽은 기간을 쓴다

## 2. Windows (`UChartAutomation`)
- `SetListPeriod`: `FindListWindow` → 최소화 · 꺼짐 확인 → `dtpFrom` · `dtpTo`가 하나씩인지(여럿이면 읽는 칸과 다를 수 있어 멈춤) → 창 종류 이름에 `SysDateTimePick32` → `PeriodTyper.SetPeriod`
- 칸에 키 보내기는 `SendMessageTimeout(WM_KEYDOWN · WM_KEYUP · WM_CHAR, 10초)`: 그 칸에만 간다. 마우스 · 전체 키보드 · 초점을 쓰지 않는다. `DTM_SETSYSTEMTIME`은 다른 프로그램 메모리에 자리를 잡아야 하고 비트가 바뀐 줄 모르므로 쓰지 않는다
- 키마다 앞에서 [멈추기] · 30초 · 내원내역 창과 그 칸이 켜져 있는지 · 최소화를 본다. 창이 꺼져 있으면 비트에 다른 창이 뜬 것이라 멈춘다
- 맞춘 뒤 비트가 목록을 다시 읽을 수 있어 창 제목이 0.3초 그대로일 때까지 10초까지 기다리고, 그래도 바뀌면 시작하지 않는다

## 3. 웹
- `InputMode.tsx` 안내 글 두 개, `versions.ts` `LATEST_HELPER = '0.31.6'`, `public/helper-update/latest.json`

## 4. 가짜 비트
- `FakeBit`에 `dates`(진짜 WinForms DateTimePicker, yyyy-MM-dd) · `dates-max`(앞날을 못 넣음) · `dates-alert`(바뀌면 창을 띄움) · `dates-none` · `dates-two` · `dates-off` · `dates-lock` · `dates-busy` 모드를 더한다. GitHub 컴퓨터에서만 돈다. 실제 비트에서 되는지는 의원 PC에서만 안다
