# 작업 분할: 예정 인원에 이름 명단과 안 오신 분

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.

## TASK-1: 세기와 명단 · Worker
- REQ: REQ-15501, REQ-15502, REQ-15503
- AC: AC-15501.1, AC-15501.2, AC-15501.3, AC-15501.4, AC-15502.1, AC-15502.2, AC-15502.3, AC-15502.4, AC-15502.5, AC-15503.1, AC-15503.2
- Files: src/types/patients.ts, src/lib/patients/nextOrder.ts, src/lib/patients/expect.ts, src/lib/patients/expect.test.ts, src/lib/patients/expectPeople.test.ts, src/workers/patients/**
- Tests: src/lib/patients/expectPeople.test.ts, src/workers/patients/planCount.test.ts
- TDD: required

## TASK-2: 예정 인원 화면
- REQ: REQ-15503, REQ-15504
- AC: AC-15503.3, AC-15504.1, AC-15504.2, AC-15504.3, AC-15504.4, AC-15504.5, AC-15504.6
- Files: src/components/patients/**, src/lib/demo/**, src/components/demo/**, docs/mockups/fu-missed/**, docs/**
- Tests: src/components/patients/PlanPeople.test.tsx, src/components/patients/PlanCountTool.test.tsx, src/components/patients/planCount.test.ts
- TDD: required
