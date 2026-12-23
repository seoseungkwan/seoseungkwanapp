# 작업 분할: 통계가 안 쓰는 예약 읽기 줄이기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 시험 자료는 모두 지어낸 값이다. 웹만 고치고 DB · 도우미는 그대로다.

## TASK-1: 예약 수 줄만 읽기
- REQ: REQ-19501
- AC: AC-19501.1, AC-19501.2, AC-19501.3, AC-19501.4
- Files: src/components/stats/useStatsCalendar.ts, src/components/stats/useStatsCalendar.test.ts, src/components/stats/viewMode.calendar.test.tsx
- Tests: src/components/stats/useStatsCalendar.test.ts, src/components/stats/viewMode.calendar.test.tsx
- TDD: required
