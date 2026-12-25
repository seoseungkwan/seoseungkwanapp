# 작업 분할: 구글에서 옮긴 예약이 웹앱에서 다른 칸을 고쳐도 되돌아가지 않기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 웹앱이 손대지 않은 것은 구글을 따르기
- Step: Phase 1
- REQ: REQ-20802
- AC: AC-20802.1, AC-20802.2, AC-20802.3, AC-20802.4, AC-20802.5
- Files: src/lib/calendar/gsync.ts, src/lib/calendar/gsync.test.ts
- Tests: src/lib/calendar/gsync.test.ts
- TDD: required

## TASK-2: 고친 것은 먼저 받고 보내기
- Step: Phase 2
- REQ: REQ-20801
- AC: AC-20801.1, AC-20801.2, AC-20801.3, AC-20801.4, AC-20801.5, AC-20801.6, AC-20801.7, AC-20801.8, AC-20801.9, AC-20801.10, AC-20801.11
- Files: src/lib/gcal/loop.ts, src/lib/gcal/loop.test.ts, src/lib/gcal/push.ts, src/lib/gcal/push.test.ts, src/lib/gcal/pull.ts, src/lib/gcal/pull.test.ts, src/components/gcalSettings/GcalSettingsScreen.tsx, src/components/gcalSettings/GcalSettingsScreen.test.tsx
- Tests: src/lib/gcal/loop.test.ts, src/lib/gcal/push.test.ts, src/lib/gcal/pull.test.ts, src/components/gcalSettings/GcalSettingsScreen.test.tsx
- TDD: required
