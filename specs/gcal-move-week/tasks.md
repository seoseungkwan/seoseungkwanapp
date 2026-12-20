# 작업 분할: 다른 주로 옮긴 예약 고치기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 시험 자료는 모두 지어낸 값이다. 웹만 고치고 DB · 도우미는 그대로다.

## TASK-1: 고치는 예약을 보는 기간 밖에서도 찾는다
- REQ: REQ-17301
- AC: AC-17301.1, AC-17301.2, AC-17301.3, AC-17301.4
- Files: src/components/calendar/CalendarScreen.tsx, src/components/calendar/CalendarScreen.test.tsx
- Tests: src/components/calendar/CalendarScreen.test.tsx
- TDD: required
