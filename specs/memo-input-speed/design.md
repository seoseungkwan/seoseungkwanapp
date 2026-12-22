# 설계: 청구메모를 비트에 더 빨리 넣기

도우미(C#)만 고친다. 웹 · DB · 명령 이름 · 답 모양은 그대로다. 판단은 `Precheck.Core/Input`(시험 가능), Win32는 `Precheck.Windows/UChartAutomation.cs`에만 둔다.

## 1. 묶음 하나의 재료 `InputPace` (Core)
- `Days`: 차트번호(숫자) → 내원내역 기간 안 진료일(옛날 → 최근, 같은 날 둘이면 두 번). 모르면 null
- `Order`: Unknown · OldestFirst · NewestFirst · Off
- `Fast`: 빠른 길을 쓰는가. 어긋나면 `TurnOff()`로 그 묶음 끝까지 끈다
- 셈: Searches · Early · Reused · Redone · Rows · SavedSeen
- `InputCommands`가 묶음마다 하나 만들고 `InputRunner`가 기간 확인 뒤 `Days`를 채워 `IChartUi.UsePace(pace)`로 화면에 준다. 안 주면 화면은 지금 방식이다

## 2. 비트 읽기 `IInputBit` / `BitInputReads` (Core)
- `Days(from, to)`: 이미 있는 `InputVisitCountSql`을 내원내역 기간으로 한 번 더 읽는다(기간이 92일을 넘으면 읽지 않음). 실패하면 null
- `Saved(item, text)`: 새 상수 `SavedMemoSql`(`WHERE c.OcmNum=@visit`, 기본 열쇠). 차트번호 · 내원일 · 글이 모두 맞을 때만 참. 실패하거나 300ms를 넘으면 그 묶음에서 끈다
- 둘 다 `HospitalGate.Open`으로 열고 바로 닫는다(스냅숏 격리면 연 때의 모습만 보이므로 볼 때마다 새로 연다)

## 3. 검색 기다림 `SearchWait` (Core)
- 지금 `WaitSearchCount`를 시계를 받는 순수 함수로 옮기고, 기다리는 수(expected)가 있으면 AC-18301.1 조건을 더한다. 답은 제목과 '일찍 끝냈나'

## 4. 줄 고르기 `PatientRows` + `VisitOpener` (Core)
- `PatientRows`: 검색 한 번의 줄 수 · 연 줄의 진료일 · 마지막으로 연 줄(↑ 수 계산). `Next(date, triedNow)` 차례: ① 앞서 그날이 열린 줄 ② 차례를 알면 짐작한 줄 ③ 아직 안 연 줄 가운데 맨 위 ④ 없음
- `Note(row, day)`가 차례를 배우거나(Unknown → 하나로 정해질 때만) 어긋나면 Off로 둔다. 모든 날이 같으면 배우지 않는다
- `VisitOpener.OpenRows`는 `PatientRows`를 받는 꼴을 더한다. 줄 수만 받는 지금 꼴은 그대로 두고 안에서 새 꼴을 부른다

## 5. 되돌아가기 `PatientFinder` (Core)
- `Open(pace, attempt)`: `attempt(fast)`가 준 결과가 '줄을 모두 열어봤지만'이고 빠른 길을 썼으면 `pace.TurnOff()` 뒤 `attempt(false)` 한 번. `fast=false`면 앞 검색 · 줄 수 · 짐작을 모두 쓰지 않는다
- `LastSearch`: 앞 검색의 차트번호 · 창 · 제목 · 기간 · 검색칸 글이 모두 같은지 본다

## 6. 저장 기다림 `SaveWait` (Core)
- `IChartUi.ClickSave(Func<bool> saved)`. 단추를 누른 뒤 0.15초 쉬고 0.1초마다 `saved()`, 참이면 끝, 모두 0.7초까지. 그 뒤 InputRunner의 화면 다시 읽기는 그대로다
- `saved()`는 DB가 맞고 화면 칸 글도 맞을 때만 참이다(비트 화면이 아직 바쁘면 칸을 못 읽어 거짓이다). 일찍 넘어간 뒤 다시 읽기가 어긋나면 `RestAfterSave()`로 0.7초를 채우고 한 번 더 읽는다(AC-18304.4)

## 7. 차례와 실패 세기 `InputRunner`
- 쓰다 멈춘 사람 묶음은 받은 차례 그대로, 나머지만 차트번호로 잇는다. '연속 3명'은 앞서 센 차트번호와 다를 때만 하나 더한다

## 8. 기록
- `LogLine.FormatCounts(at, cmd, counts)`: 정해 둔 여덟 이름만, 값은 0 이상 정수. `DiagnosticLog.WriteCounts`. 창구 모드의 `ServeHost.cs`와 `Program.cs`는 고치지 않는다(다른 갈래가 고치는 중): 부품을 만드는 `InputParts` · `ServeInputCommands`가 기록을 스스로 연다. 여러 기록 개체가 같은 파일에 쓰므로 잠금은 프로세스에 하나다. 확인 창에서 기다린 시간은 빼려고 첫 진행 알림부터 잰다

## 9. 바뀌지 않는 것
- 열린 뒤 0.7초 그대로인지 보기(OpenWaiter), 환자 · 이름 · 진료일 두 번 확인, 저장 안 한 처방 창, 확인 창, 결과 문구, 내원내역 기간을 고치지 않음

## 10. 남는 위험
- 비트가 검색을 뒤에서 하느라 0.5초 뒤에도 옛 목록이면 옛 줄이 열릴 수 있다. 열린 환자 확인에서 걸러지고 그 묶음은 지금 방식으로 돌아간다
- 실제로 얼마나 빨라지는지는 진짜 비트에서만 안다. 8절 숫자로 본다
