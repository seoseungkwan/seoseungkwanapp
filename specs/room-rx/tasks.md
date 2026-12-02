# 작업 분할: 통계 '원장님별 진료'

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`, `- Phase:`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 차례: Phase 1(TASK-1) → Phase 2(TASK-2 Worker · TASK-3 화면, 파일이 겹치지 않아 함께) → 전체 검사·검토 한 번.

## TASK-1: 셈 함수와 보기 타입
- Phase: 1
- REQ: REQ-9901
- AC: AC-9901.1, AC-9901.2, AC-9901.3, AC-9901.4, AC-9901.5, AC-9901.6, AC-9901.7
- Files: src/lib/analytics/doctorRx.ts, src/lib/analytics/doctorRx.test.ts, src/types/stats.ts
- Tests: src/lib/analytics/doctorRx.test.ts
- TDD: required

## TASK-2: Worker 세 칸 보기에 싣기
- Phase: 2
- REQ: REQ-9902
- AC: AC-9902.1, AC-9902.2
- Files: src/workers/stats/jobs.ts, src/workers/stats/jobs.test.ts
- Tests: src/workers/stats/jobs.test.ts
- TDD: required

## TASK-3: 화면 '원장님별 진료' 칸
- Phase: 2
- REQ: REQ-9903
- AC: AC-9903.1, AC-9903.2, AC-9903.3, AC-9903.4, AC-9903.5, AC-9903.6, AC-9903.7
- Files: src/components/stats/sections/DoctorRxSection.tsx, src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/sections/StatsSections.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/sections/DoctorRxSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: required
