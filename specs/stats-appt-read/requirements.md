# 요구사항: 통계가 안 쓰는 예약 읽기 줄이기

> 기능 ID: `stats-appt-read` · 형식: 요구사항은 `### REQ-001: 제목`, 수용 기준은 `- AC-001.1: Given/When/Then`.
> 각 AC 는 테스트 하나 이상으로 검증되어야 하며, 테스트 이름에 AC ID 를 넣는다.

- 만든 날: 2026-12-24
- 근거: 스스로 하는 일(2026-12-18 사용자 "너가 앞으로 스스로 개발하고 발전했으면 좋겠어"). 2026-12-20 고칠 거리 8번 "통계가 느린 곳"(memory improve-sweep-1220)을 보다가 코드로 확인했다
- 바탕: `specs/clinic-calendar` AC-5907.3(통계 예약 읽기) · `specs/stats-board` AC-10032.1(치료사 예약 카드를 뺌, 2026-12-05 원장님 결정) · `specs/stats-snapshot` AC-4206.5(보는 중 읽기) · AC-4206.6(보는 중 예약 카드가 그 병원과 같음)
- 이 명세가 바꾸는 옛 기준: 통계 화면이 '다시 예약 · 예약 빈자리' 줄과 예약 설정 · 병원 정보를 함께 읽던 것(`stats-insights` AC-6104.1 · AC-6105.1의 읽기, `clinic-profile` AC-6603.5의 통계 읽기, `stats-snapshot` AC-4206.5의 `calendar_slots` · `calendar_allday` 읽기)

## 배경 / 목표
- 통계 화면은 예약에서 **날마다의 예약 수 줄**(취소 · 변경 · 안 옴)만 쓴다: 진료 운영 탭 93 '예약'(12달) · 94 종류별 표 · 요약의 72 '평소와 다른 것'
- 2026-12-05에 치료사별 예약 · 빈자리 카드를 뺐는데, 그 카드가 쓰던 읽기는 그대로 남아 통계를 열 때마다 돈다: 같은 12달의 예약 줄 전부(차트번호 포함, 1,000줄씩 차례로), 8주 휴무, 예약 설정, 병원 정보
- 예약 수는 이 읽기가 **모두 끝나야** 화면에 나온다. 안 쓰는 읽기를 빼서 예약 카드가 더 빨리 나오고 서버 읽기와 화면으로 오는 차트번호를 줄인다

## 요구사항

### REQ-19501: 통계 화면은 예약에서 쓰는 줄만 읽는다
- AC-19501.1: Given 내 병원 통계, When 통계 예약을 읽으면(`useStatsCalendar`), Then 이번 달을 넣은 최근 12달의 예약 수 줄(`listCalendarCounts`)만 한 번 읽는다. 예약 줄(`listCalendarSlots`) · 휴무(`listAllDay`) · 예약 설정(`loadCalendarSettings`) · 병원 정보(`loadClinicProfile`)는 이 읽기에서 부르지 않고, 돌려주는 값은 `rows` · `today` · `onReread`뿐이다
- AC-19501.2: Given 관리자가 다른 의원을 보는 중, When 통계 예약을 읽으면, Then `readAdminRows('calendar_counts', [보는 의원], 최근 12달)`만 읽고 `calendar_slots` · `calendar_allday`는 읽지 않는다. `calendar_appts` 읽기도 부르지 않는다
- AC-19501.3: Given 통계 화면(내 병원 · 보는 중), When 예약 카드(93 · 94)를 그리면, Then 두 화면의 글이 같고, 예약 줄 · 휴무 읽기가 답하지 않아도 예약 수가 그대로 나온다
- AC-19501.4: Given 읽는 중 · 읽기 실패 · [다시 읽기] · 오늘이 바뀜, When 예약 수를 읽으면, Then 전과 같이 `reading` · `failed`이고, 다시 읽으며, 늦게 온 앞 답은 버린다

## 범위 밖
- 화면 모양 · 글 · 숫자는 바꾸지 않는다
- 지금 화면에 쓰지 않는 옛 예약 칸 파일(`CalendarSection` · `OccupancySection` · 월간 보고서 옛 칸)과 저장소 함수(`listCalendarSlots` · `calendarAllDayRows`)는 지우지 않는다. 컨설팅 탭의 `calendar_slots` 읽기도 그대로다
- DB · SQL · 도우미 · 확장은 그대로다
