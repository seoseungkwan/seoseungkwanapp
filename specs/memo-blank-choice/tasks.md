# 작업 분할: 청구메모 빈 줄 모양 고르기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 빈 줄 모양 — 엔진 · 설정 값 · 학습
- Step: Phase 1
- REQ: REQ-18801, REQ-18802
- AC: AC-18801.1, AC-18801.2, AC-18801.3, AC-18801.4, AC-18801.5, AC-18801.6, AC-18801.7, AC-18802.1, AC-18802.2
- Files: src/lib/precheck/memo/lineGap.ts, src/lib/precheck/memo/lineGap.test.ts, src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/learn.ts, src/lib/precheck/memo/examples.ts, src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/types.ts, src/lib/precheck/memo/index.ts, src/workers/precheck/learnJobs.ts, src/lib/precheck/memo/autoBuild.test.ts
- Tests: src/lib/precheck/memo/lineGap.test.ts
- TDD: required

## TASK-2: 빈 줄만 다른 비트 메모
- Step: Phase 1
- REQ: REQ-18803
- AC: AC-18803.1, AC-18803.2, AC-18803.3, AC-18803.4
- Files: src/lib/precheck/memoCompare.ts, src/lib/precheck/memoCompare.test.ts, src/types/precheck.ts, src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts
- Tests: src/lib/precheck/memoCompare.test.ts, src/workers/precheck/jobs.test.ts
- TDD: required

## TASK-3: 설정 칸
- Step: Phase 2
- REQ: REQ-18804
- AC: AC-18804.1, AC-18804.2, AC-18804.3, AC-18804.4
- Files: src/components/settings/phrases/BasicTab.tsx, src/components/settings/phrases/BasicTab.test.tsx, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases*.test.tsx
- Tests: src/components/settings/phrases/BasicTab.test.tsx, src/components/settings/HospitalPhrases.test.tsx
- TDD: required
