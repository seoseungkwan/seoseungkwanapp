# 작업 분할: 잘못 읽던 세 가지 고침 (misread-fix)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.

## TASK-1: 한 번 맞는 연골주사
- REQ: REQ-14701
- AC: AC-14701.1, AC-14701.2, AC-14701.3, AC-14701.4, AC-14701.5, AC-14701.6, AC-14701.7, AC-14701.8
- Files: src/lib/precheck/rules/compile.ts, src/lib/precheck/rules/run.ts, src/lib/precheck/rules/past.ts, src/lib/precheck/rules/sameDay.ts
- Tests: src/lib/precheck/rules/hyalSingle.test.ts, src/workers/precheck/jobs.test.ts
- TDD: required

## TASK-2: 임신한 환자
- REQ: REQ-14702
- AC: AC-14702.1, AC-14702.2
- Files: src/lib/mediai/numbers/typos.ts, src/components/mediai/stats/words.ts, src/lib/mediai/numbers/read.test.ts
- Tests: src/lib/mediai/numbers/typos.test.ts, src/components/mediai/stats/read.test.ts
- TDD: required

## TASK-3: 환자 통계의 처방 코드
- REQ: REQ-14703
- AC: AC-14703.1, AC-14703.2, AC-14703.3
- Files: src/lib/analytics/board/patients.ts, src/components/stats/board/models/patients.ts, src/workers/stats/jobs.ts
- Tests: src/workers/stats/jobs.test.ts, src/lib/analytics/board/patients.test.ts, src/components/stats/board/models/patients.test.ts
- TDD: required
