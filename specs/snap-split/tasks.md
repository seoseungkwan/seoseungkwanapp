# 작업 분할: 큰 의원의 달마다 통째 저장 — 달마다 나눠 읽기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.

## TASK-1: 나눠 읽는 창 splitReads
- REQ: REQ-10301
- AC: AC-10301.1, AC-10301.2
- Files: src/lib/snapshot/split.ts, src/lib/snapshot/split.test.ts
- Tests: src/lib/snapshot/split.test.ts
- TDD: required
- 비고: 날짜는 lib/analytics/dates.ts만. AC-10301.2는 snapshotJobs(오늘 2026-12-03 · 2027-01-15, 'month')의 달 열쇠 span으로 본다. MAX_READ_DAYS는 loadPlan.ts 값(800)을 시험에서 불러 견준다.

## TASK-2: 이 브라우저의 달마다 일 방식 기억 snapModeOf
- REQ: REQ-10302
- AC: AC-10302.1, AC-10302.2
- Files: src/components/autoUpload/snapMode.ts, src/components/autoUpload/snapMode.test.ts
- Tests: src/components/autoUpload/snapMode.test.ts
- TDD: required
- 비고: cohortFill.ts 꼴. 시험은 가짜 저장소(Map)와 던지는 저장소.

## TASK-3: 계획 — split이면 달 열쇠가 다 저장되면 끝
- REQ: REQ-10303
- AC: AC-10303.1, AC-10303.2
- Files: src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.snapshot.test.ts
- Tests: src/lib/autoUpload/plan.snapshot.test.ts
- TDD: required

## TASK-4: 달마다 일 나눠 읽기
- REQ: REQ-10304
- AC: AC-10304.1, AC-10304.2, AC-10304.3, AC-10304.4, AC-10304.5, AC-10304.6, AC-10304.7, AC-10304.8, AC-10304.9
- Files: src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.snapshot.test.ts
- Tests: src/components/autoUpload/runUpload.snapshot.test.ts
- TDD: required
- 비고: TASK-1~3 뒤. 시험은 지금 통째 저장 시험의 setup에 snapMode(가짜 기억)와 stream 답을 넣어, 2년 stats.rows가 BridgeError('E-STATS-TOO-BIG')를 던지면 같은 run에서 새 달부터 창마다 stats.rows → load → sections → split → 저장 → board → 저장 차례가 되는지, 기억 쓰기 차례, ytd·q12m·wide 없음, 좁은 창 · 건너뜀 · 끝 오류 번호, 5분 한도로 멈춤, snapMode 없음, snap-day 그대로를 본다.

## TASK-5: 앱 틀이 기억을 넘김
- REQ: REQ-10305
- AC: AC-10305.1
- Files: src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
- 비고: TASK-2·4 뒤. 시험은 AutoUpload.test.tsx의 세션 사용자 id(world.userId) 꼴로, `./snapMode`의 snapModeOf를 감싸 본(spy) 채 쪽을 열어 snapModeOf가 그 사용자 id로 불리고 runUpload가 그 기억을 읽는지(read가 지난달 말일의 달로 불림) 본다. 세션이 없으면 null로 불린다.
