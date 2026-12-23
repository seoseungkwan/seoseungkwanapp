# 설계: 청구메모를 비트에 더 빨리 넣기

도우미(C#)만 고친다. 웹 · DB · 명령 이름 · 답 모양은 그대로다. 판단은 `Precheck.Core/Input`(시험 가능), Win32는 `Precheck.Windows/UChartAutomation.cs`에만 둔다.

## 1. 묶음 하나의 재료 `InputPace` (Core)
- `Days`: 차트번호(숫자) → 내원내역 기간 안 진료일(옛날 → 최근, 같은 날 둘이면 두 번). 모르면 null
- `Order`: Unknown · OldestFirst · NewestFirst · Off
- `Fast`: 빠른 길을 쓰는가. 어긋나면 `TurnOff()`로 그 묶음 끝까지 끈다
- 묶음을 시작한 때의 내원내역 기간을 함께 두고, 여는 때 기간이 다르면 `TurnOff()`(AC-18301.5). `VisitsOn(chart, date)`는 빠른 길을 껐어도 답한다(AC-18302.4)
- 셈: Searches · Early · Reused · Redone · Rows · SavedSeen
- `InputCommands`가 묶음마다 하나 만들고 `InputRunner`가 기간 확인 뒤 `Days`를 채워 `IChartUi.UsePace(pace)`로 화면에 준다. 안 주면 화면은 지금 방식이다

## 2. 비트 읽기 `IInputBit` / `BitInputReads` (Core)
- `Days(from, to)`: 이미 있는 `InputVisitCountSql`을 내원내역 기간으로 한 번 더 읽는다(기간이 92일을 넘으면 읽지 않음, 시간 제한은 여는 시간까지 합쳐 5초: 진행 창이 뜨기 전이라 오래 붙잡지 않는다. 여는 일 자체를 끊는 제한은 비트 연결 부품의 것 그대로이고, 묶음 검사에서 막 한 번 열린 뒤라 드물다). 실패하면 null
- `Saved(item, text)`: 새 상수 `SavedMemoSql`(`WHERE c.OcmNum=@visit`, 기본 열쇠 + `MemoRowsSql`과 같은 진료과 · 등록 병원 조건). 차트번호 · 내원일 · 글이 모두 맞을 때만 참. 글은 DB 값을 다듬지 않고 `MemoCompare.Matches`로 견준다: 띄어쓰기만 고치는 바꾸기에서 옛 글을 저장된 것으로 보지 않게. 실패하면 바로, 300ms를 두 번 잇달아 넘으면 그 묶음에서 끈다
- 둘 다 `HospitalGate.Open`으로 열고 바로 닫는다(스냅숏 격리면 연 때의 모습만 보이므로 볼 때마다 새로 연다)

## 3. 검색 기다림 `SearchWait` (Core)
- 지금 `WaitSearchCount`를 시계를 받는 순수 함수로 옮기고, 기다리는 수(expected)가 있으면 AC-18301.1 조건을 더한다. 답은 제목과 '일찍 끝냈나'

## 4. 줄 고르기 `PatientRows` + `VisitOpener` (Core)
- `PatientRows`: 검색 한 번의 줄 수 · 연 줄의 진료일 · 마지막으로 연 줄(↑ 수 계산). `Next(date, triedNow)` 차례: ① 앞서 그날이 열린 줄 ② 차례를 알면 짐작한 줄 ③ 아직 안 연 줄 가운데 맨 위 ④ 없음
- `Note(row, day)`가 차례를 배우거나(Unknown → 하나로 정해질 때만) 어긋나면 Off로 둔다. 모든 날이 같으면 배우지 않는다
- `VisitOpener.OpenRows`는 `PatientRows`를 받는 꼴을 더한다. 줄 수만 받는 지금 꼴은 그대로 두고 안에서 새 꼴을 부른다

## 5. 되돌아가기 `PatientFinder` (Core)
- `Open(pace, screen, clock, attempt)`: 사람을 시작한 때를 한 번만 재어 `attempt(fast, started)`에 넘긴다(150초를 두 번이 나눠 쓴다). `attempt(true, …)`가 준 결과가 '줄을 모두 열어봤지만'이고 빠른 길을 썼으면 `pace.TurnOff()` 뒤 `ScreenSettle`로 화면이 2초 그대로인지 보고 `attempt(false, …)` 한 번. 150초를 넘겼거나 10초 안에 멎지 않으면 다시 하지 않는다. 앞에서 누른 줄이 늦게 열리는 중에 다른 줄을 누르거나, 막 뜬 화면을 0.7초 확인 없이 받지 않게 하려는 것이다. `fast=false`면 앞 검색 · 줄 수 · 짐작을 모두 쓰지 않는다
- `LastSearch`: 앞 검색의 차트번호 · 창 · 제목 · 기간 · 검색칸 글이 모두 같은지 본다

## 6. 저장 기다림 `SaveWait` (Core)
- `IChartUi.ClickSave(Func<bool> saved)`. 단추를 누른 뒤 0.15초 쉬고 0.1초마다 `saved()`, 참이면 끝, 모두 0.7초까지. 그 뒤 InputRunner의 화면 다시 읽기는 그대로다
- `saved()`는 DB가 맞고 화면 칸 글도 맞을 때만 참이다(비트 화면이 아직 바쁘면 칸을 못 읽어 거짓이다). 일찍 넘어간 뒤 다시 읽기가 어긋나면 `RestAfterSave()`로 0.7초를 채우고 한 번 더 읽는다(AC-18304.4)

## 7. 차례와 실패 세기 `InputRunner`
- 쓰다 멈춘 사람 묶음은 받은 차례 그대로, 나머지만 차트번호로 잇는다. '연속 3명'은 앞서 센 차트번호와 다를 때만 하나 더한다

## 8. 기록
- `LogLine.FormatCounts(at, cmd, counts)`: 정해 둔 여덟 이름만, 값은 0 이상 정수. `DiagnosticLog.WriteCounts`. 창구 모드의 `ServeHost.cs`와 `Program.cs`는 고치지 않는다(다른 갈래가 고치는 중): 부품을 만드는 `InputParts` · `ServeInputCommands`가 기록을 스스로 연다. 여러 기록 개체가 같은 파일에 쓰므로 잠금은 프로세스에 하나다. 확인 창에서 기다린 시간은 빼려고 첫 진행 알림부터 잰다

## 8-1. 칸 이름 기억 `ControlNames` · 메모 칸 기다림 `MemoSettle` (Core)
- `ControlNames(read, isForms)`: 창마다 손잡이 → 이름. `Find(root, children, ids)`는 `children`(EnumChildWindows, 1ms 안)에 없는 손잡이를 잊고, 모르는 손잡이만 묻고, 찾은 칸은 이름을 한 번 더 확인한다. 하나라도 어긋나거나 찾은 칸이 모두 숨어 있으면 기억을 버리고 한 번 모두 묻는다. 앞서 그 이름이던 칸을 끝내 못 읽으면 그 이름은 빈 목록이다(그 손잡이를 따로 적어 두어 다음 찾기에도 이어진다)
- `UChartAutomation.FindAllByIds`가 이것만 부른다: 부르는 곳(칸 찾기 · 진료일 · 내원내역 · 지문)과 고르는 규칙(`Pick`)은 그대로다. 개체가 묶음마다 하나라 기억도 묶음까지다
- `MemoSettle.Wait(read, clock)`: 0.1초마다 읽어 1초 그대로면 끝, 3초까지. `OpenPatient`가 연 뒤 부른다(안내창 보기 안에서). 볼 때마다 칸을 다시 찾고 손잡이도 함께 견준다
- `IInputBit.Stored(item)`: 그 내원에 저장된 메모(없으면 빈 글)와 그 환자의 그날 접수 수. 모르면 null. `Saved`와 같은 문장(`SavedMemoSql`)을 쓰고, 접수 수는 그 문장 안에서 차트번호 열쇠로 센다. 느려도 끄지 않고(지키는 일이라) 읽기가 실패했을 때만 그 묶음에서 끈다
- `InputRunner.ReadShownMemo`: 칸 글과 `Stored`가 다르면 `IChartUi.WaitMemo`(`MemoSettle.Until`, 3초)로 기다린다(AC-18306.5)
- 화면이 그대로인 줄의 기다림(`PatientRows`의 세 값): 빨라지며 줄어든 여유를 숫자로 되돌린다(AC-18301.4). 묶음 재료가 없는 꼴은 원본 값 그대로다

## 8-2. 번호가 짧은 환자의 줄 `RowGuess` (Core)
- `BitInputReads.Days`의 날짜 글이 접수 시각까지 담는다(`yyyyMMddHHmm`, 모르면 날짜만). `InputVisitCountSql`에 `MIN` · `MAX(c.OcmAcpDtm)` 두 칸을 더한다: 하루 두 번 온 환자(2026-10~12에 백에 둘)의 두 줄 자리가 맞는다. 세 번 넘게 온 날의 가운데 줄은 첫 시각으로 둔다. `InputPace`가 날짜 8자리와 시각으로 나눠 둔다: `DaysOf` · `VisitsOn`의 뜻은 그대로다
- `InputPace.RowsOf(chart)`: 검색 기다림의 expected. 다른 환자가 섞이는 번호면 null이라 제목이 바뀌지 않는 한 1.5초를 다 기다린다. `CrowdOf(chart)`: 다른 환자가 섞일 때만 그 접수 줄들
- 차례 후보 여덟: 시각 최근 · 시각 옛날 · (날짜 최근, 시각 옛날) · (날짜 옛날, 시각 최근) · 날짜 최근 묶음 · 날짜 옛날 묶음 · 차트번호 작은 묶음 · 큰 묶음. 앞에서부터 남은 것 하나를 쓴다. 후보마다 '앞에 오는 줄 수'와 '같은 자리 줄 수'로 자리의 범위를 셈하고, 줄 수 차이만큼 넓힌다. 연 줄(환자 · 날)이 범위 밖이면 그 후보를 묶음 끝까지 지운다. `Order`를 이미 배웠으면 반대쪽 날짜 후보는 쓰지 않는다
- `VisitOpener`가 열린 줄의 환자와 날을 화면이 바뀌었을 때만 `PatientRows.Saw(row, chart, day)`로 알린다. 이 사람을 찾는 동안 화면을 바꾸지 못한 줄이 있었으면(늦게 열리는 중일 수 있다) 그 뒤로는 알리지 않는다. 맞는지 보는 일(환자 · 이름 · 진료일)은 그대로다. 셈한 줄을 연 것은 `UsedFast`로 치지 않는다: 여는 차례만 바꾸고 줄을 빼지 않으므로 모두 열어도 없으면 정말 없다(앞 검색을 다시 쓴 때만 `CountReuse`가 되돌아가게 한다)

## 9. 바뀌지 않는 것
- 열린 뒤 0.7초 그대로인지 보기(OpenWaiter. 화면이 그대로인 줄의 기다림만 늘림, AC-18301.4), 환자 · 이름 · 진료일 두 번 확인, 저장 안 한 처방 창, 확인 창, 결과 문구, 내원내역 기간을 고치지 않음

## 10. 남는 위험
- 비트가 검색을 뒤에서 하느라 0.5초 뒤에도 옛 목록이면 옛 줄이 열릴 수 있다. 열린 환자 확인에서 걸러지고 그 묶음은 지금 방식으로 돌아간다
- 찾아 여는 시간은 한 PC에서 진료 4건씩 쟀다(REQ-18306). 메모를 넣고 저장하는 시간과 다른 의원 PC는 8절 숫자로 본다
