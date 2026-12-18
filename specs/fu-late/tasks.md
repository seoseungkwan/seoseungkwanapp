# 작업 분할: 예정 인원: 늦게 오신 분 나누기와 안 오심 평균

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.

## TASK-1: 셈 · Worker · 뒤에서 읽기
- REQ: REQ-15801
- AC: AC-15801.1, AC-15801.2, AC-15801.3, AC-15801.4
- Files: src/types/patients.ts, src/lib/patients/expect.ts, src/lib/patients/expectPeople.test.ts, src/workers/patients/**, src/components/patients/laterReads.ts, src/components/patients/usePatientsWorker.test.ts, src/lib/patients/expectLate.test.ts
- Tests: src/lib/patients/expectLate.test.ts, src/workers/patients/late.test.ts, src/components/patients/usePatientsWorker.test.ts
- TDD: required

## TASK-2: 화면 · 평균
- REQ: REQ-15802, REQ-15803
- AC: AC-15802.1, AC-15802.2, AC-15802.3, AC-15802.4, AC-15803.1, AC-15803.2, AC-15803.3, AC-15803.4, AC-15803.5, AC-15803.6
- Files: src/components/patients/**, src/lib/demo/**, docs/mockups/fu-late/**
- Tests: src/components/patients/late.test.tsx, src/components/patients/planAverage.test.ts
- TDD: required
