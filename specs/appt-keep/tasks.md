# 작업 분할: 예약을 고쳐도 다른 PC가 옮긴 시간이 되돌아가지 않기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 고치기 판은 바꾼 칸만 저장하기
- Step: Phase 1
- REQ: REQ-20401
- AC: AC-20401.1, AC-20401.2, AC-20401.3, AC-20401.4, AC-20401.5, AC-20401.6
- Files: src/components/calendar/AddPanel.tsx, src/components/calendar/AddPanel.test.tsx, src/components/calendar/CalendarScreen.tsx, src/components/calendar/CalendarScreen.test.tsx
- Tests: src/components/calendar/AddPanel.test.tsx, src/components/calendar/CalendarScreen.test.tsx
- TDD: required
