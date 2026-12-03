# 작업 분할: 시행자 안 보는 종류는 그냥 넣기 (gcal-nostaff)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. Phase 1: TASK-1, Phase 2: TASK-2 ∥ TASK-3(둘 다 TASK-1 뒤 — ImportPreview.test.tsx는 TASK-1이 먼저 고치고 TASK-3이 이어 고친다). SQL · 도우미 · 확장 변경 없음.

## TASK-1: 알아보기 — 시행자 안 보는 종류는 앞으로도 시행자 없이 예약(있던 시행자는 지우지 않음)
- REQ: REQ-9501
- AC: AC-9501.1, AC-9501.2, AC-9501.3, AC-9501.4
- Files: src/lib/calendar/gtitle.ts, src/lib/calendar/gtitle.test.ts, src/lib/calendar/gsync.ts, src/lib/calendar/gsync.test.ts, src/lib/gcal/importRead.test.ts, src/lib/gcal/reread.test.ts, src/components/gcalSettings/colors/kindExamples.test.ts, src/components/calendar/gcal/FixPanel.test.tsx, src/components/calendar/CalendarScreen.test.tsx, src/components/gcalSettings/import/rows/ImportRows.test.tsx, src/components/gcalSettings/import/ImportPreview.test.tsx, src/components/gcalSettings/import/testData.ts
- Tests: src/lib/calendar/gtitle.test.ts, src/lib/calendar/gsync.test.ts
- TDD: required

## TASK-2: 맞춤 때 남은 고쳐야 할 것 저절로 넣기
- REQ: REQ-9502
- AC: AC-9502.1, AC-9502.2, AC-9502.3, AC-9502.4
- Files: src/lib/gcal/pull.ts, src/lib/gcal/pull.test.ts
- Tests: src/lib/gcal/pull.test.ts
- TDD: required

## TASK-3: 설정 글
- REQ: REQ-9503
- AC: AC-9503.1, AC-9503.2, AC-9503.3
- Files: src/components/gcalSettings/colors/labels.ts, src/components/gcalSettings/colors/StaffKinds.test.tsx, src/components/gcalSettings/import/labels.ts, src/components/gcalSettings/import/ImportPreview.test.tsx
- Tests: src/components/gcalSettings/colors/StaffKinds.test.tsx, src/components/gcalSettings/import/ImportPreview.test.tsx
- TDD: required
