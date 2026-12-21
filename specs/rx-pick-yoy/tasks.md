# 작업 분할: 처방 골라 보기 — 작년 같은 달과도 견주기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 언제 칸을 붙이나 + 표 칸
- REQ: REQ-17601
- AC: AC-17601.1, AC-17601.2, AC-17601.3, AC-17601.4
- Files: src/components/stats/board/yearAgo.ts, src/components/stats/board/yearAgo.test.ts, src/components/stats/board/models/rx.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.tsx, src/components/stats/board/custom/rx.test.tsx
- Tests: src/components/stats/board/yearAgo.test.ts, src/components/stats/board/models/rx.test.ts, src/components/stats/board/custom/rx.test.tsx
- TDD: required

## TASK-2: 한 달로 볼 때 작년 같은 날들
- REQ: REQ-17602
- AC: AC-17602.1, AC-17602.2
- Files: src/components/stats/board/viewPick.ts, src/components/stats/board/viewPick.test.ts, src/components/stats/board/periods.ts
- Tests: src/components/stats/board/viewPick.test.ts
- TDD: required

## TASK-3: 작년 같은 날들 저장된 숫자 읽기
- REQ: REQ-17603
- AC: AC-17603.1, AC-17603.2, AC-17603.3, AC-17603.4
- Files: src/components/stats/useYearAgoDays.ts, src/components/stats/useYearAgoDays.test.ts, src/components/stats/StatsScreen.tsx
- Tests: src/components/stats/useYearAgoDays.test.ts
- TDD: required

## TASK-4: 의원 비교도 작년 같은 날들 처방 줄
- REQ: REQ-17604
- AC: AC-17604.1, AC-17604.2, AC-17604.3
- Files: src/components/admin/compare/stats/plan.ts, src/components/admin/compare/stats/plan.test.ts, src/components/admin/compare/stats/source.ts, src/components/admin/compare/stats/source.test.ts, src/components/admin/compare/stats/cells/rx.ts, src/components/admin/compare/stats/cells/rx.test.ts, src/components/mediai/stats/tell.test.ts
- Tests: src/components/admin/compare/stats/plan.test.ts, src/components/admin/compare/stats/source.test.ts, src/components/admin/compare/stats/cells/rx.test.ts, src/components/mediai/stats/tell.test.ts
- TDD: required
