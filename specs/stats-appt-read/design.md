# 설계: 통계가 안 쓰는 예약 읽기 줄이기

## 개요
- `src/components/stats/useStatsCalendar.ts`에서 예약 수 줄만 읽게 한다. 부르는 곳은 `StatsScreen.tsx` 한 곳이고, 값은 `useBoardSources` → `BoardSources.calendar`로 간다

## 구성 요소 / 인터페이스
- 돌려주는 모양 `StatsCalendarShown`은 그대로다(`settings` · `slots`는 원래 없을 수도 있는 칸). 통계 화면은 이제 두 칸을 주지 않는다
- 쓰는 곳 확인(2026-12-24, a33a74cc3): `src.calendar`를 읽는 앱 코드는 `board/collect/ops.ts calendarOf`(rows · today) · `board/collect/summary.ts alertsOf`(rows) · `admin/compare/stats/rows.ts`(rows, 자료는 따로 만듦) 셋이고 `settings` · `slots`를 읽는 곳은 없다. 두 칸을 쓰는 `CalendarSection` · `MonthlyReportSection`은 어느 화면에서도 그리지 않는다
- 읽기: 내 병원 `listCalendarCounts(client, from, to)`, 보는 중 `readAdminRows('calendar_counts', [의원], from, to).then(calendarCountRows)`

## 결정과 트레이드오프
- 읽기만 줄이고 안 쓰는 옛 칸 파일은 지우지 않는다: 지우기는 파일이 많고 사용자가 얻는 것이 없다. 되살릴 때는 그 칸이 스스로 읽게 하면 된다
- 읽기를 나란히 두고 예약 수부터 보이게 하는 방법은 쓰지 않는다: 쓰는 곳이 없는 읽기라 남길 까닭이 없다

## 시험 방식
- `useStatsCalendar.test.ts`: 새 기준 AC-19501.1 · .2 · .4. 옛 읽기를 확인하던 묶음(AC-6603.5 · AC-6104.1 · AC-6105.1 · AC-4206.5의 slots)은 새 기준과 반대라 지우거나 바꾼다. 읽는 중 · 실패 · 늦은 답 시험(AC-5907.3)은 그대로 둔다
- `viewMode.calendar.test.tsx`: 진짜 통계 화면을 그려 AC-19501.2 · .3을 본다(안 쓰는 읽기는 영영 답하지 않게 두고도 카드가 나오는지)
