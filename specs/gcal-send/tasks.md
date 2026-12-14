# 작업 분할: 웹앱에서 고친 예약을 구글 캘린더에도 적을지 켜고 끄기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 차례: TASK-1 → TASK-2 → TASK-3. 웹만(SQL · 도우미 · 확장 없음).

Phase 1 — TASK-1
Phase 2 — TASK-2
Phase 3 — TASK-3

## TASK-1: 설정 칸과 맞춤 엔진
- REQ: REQ-14301, REQ-14302, REQ-14303
- AC: AC-14301.1, AC-14302.2, AC-14302.4, AC-14303.1, AC-14302.3, AC-14303.2, AC-14303.3, AC-14303.4
- Files: src/types/gcal.ts, src/lib/storage/gcal.ts, src/lib/storage/gcal.test.ts, src/lib/calendar/gshapes.ts, src/lib/calendar/gsync.ts, src/lib/calendar/gsync.test.ts, src/lib/gcal/push.ts, src/lib/gcal/push.test.ts, src/lib/gcal/pull.ts, src/lib/gcal/pull.test.ts, src/lib/gcal/importRead.ts, src/lib/gcal/importRead.test.ts, src/lib/gcal/status.ts, src/lib/gcal/status.test.ts, src/lib/gcal/loop.ts, src/lib/gcal/loop.test.ts
- Tests: src/lib/storage/gcal.test.ts, src/lib/calendar/gsync.test.ts, src/lib/gcal/push.test.ts, src/lib/gcal/pull.test.ts, src/lib/gcal/importRead.test.ts, src/lib/gcal/status.test.ts, src/lib/gcal/loop.test.ts
- TDD: required

## TASK-2: 설정 화면의 스위치
- REQ: REQ-14301, REQ-14302, REQ-14304
- AC: AC-14301.2, AC-14301.3, AC-14301.4, AC-14301.5, AC-14302.3, AC-14302.4, AC-14304.1, AC-14304.5, AC-14304.6
- Files: src/components/gcalSettings/rules/Rules.tsx, src/components/gcalSettings/rules/Rules.test.tsx, src/components/gcalSettings/rules/labels.ts, src/components/gcalSettings/GcalSettingsScreen.tsx, src/components/gcalSettings/GcalSettingsScreen.test.tsx, src/components/gcalSettings/colors/save.ts, src/components/gcalSettings/colors/StaffKinds.tsx, src/components/gcalSettings/colors/StaffKinds.test.tsx, src/components/gcalSettings/import/ImportPreview.tsx, src/components/gcalSettings/import/ImportPreview.test.tsx, src/components/gcalSettings/import/labels.ts, src/components/gcalSettings/import/testData.ts
- Tests: src/components/gcalSettings/rules/Rules.test.tsx, src/components/gcalSettings/GcalSettingsScreen.test.tsx, src/components/gcalSettings/colors/StaffKinds.test.tsx, src/components/gcalSettings/import/ImportPreview.test.tsx
- TDD: required

## TASK-3: 예약 탭과 직원 탭
- REQ: REQ-14302, REQ-14304
- AC: AC-14302.1, AC-14304.2, AC-14304.3, AC-14304.4
- Files: src/components/calendar/useCalendarData.ts, src/components/calendar/useCalendarData.test.ts, src/components/calendar/CalendarScreen.tsx, src/components/calendar/CalendarScreen.test.tsx, src/components/calendar/DetailPanel.tsx, src/components/calendar/DetailPanel.test.tsx, src/components/calendar/gcal/DetailGoogle.tsx, src/components/calendar/gcal/GcalBand.tsx, src/components/calendar/gcal/GcalBand.test.tsx, src/components/calendar/gcal/labels.ts, src/components/calendar/rows/parts.tsx, src/components/calendar/rows/TimeGrid.tsx, src/components/calendar/rows/TimeGrid.test.tsx, src/components/calendar/rows/PhoneWeekList.tsx, src/components/staff/leave/gcalOff.ts, src/components/staff/leave/gcalOff.test.ts
- Tests: src/components/calendar/useCalendarData.test.ts, src/components/calendar/CalendarScreen.test.tsx, src/components/calendar/rows/TimeGrid.test.tsx, src/components/calendar/DetailPanel.test.tsx, src/components/calendar/gcal/GcalBand.test.tsx, src/components/staff/leave/gcalOff.test.ts
- TDD: required
