# 작업 분할: 예정 인원: 다음 날짜 요일

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.
> 기존 시험(`expectLate.test.ts` · workers `late.test.ts` · `planCount.test.ts`)은 기대를 약하게 하지 않고 새 `next` 칸과 진료만 본 날을 더해 고친다.

## TASK-1: 셈
- REQ: REQ-15901
- AC: AC-15901.1, AC-15901.2, AC-15901.3
- Files: src/types/patients.ts, src/lib/patients/expect.ts, src/lib/patients/expectNext.test.ts, src/workers/patients/planCount.test.ts, src/workers/patients/late.test.ts, src/lib/patients/expectLate.test.ts
- Tests: src/lib/patients/expectNext.test.ts
- TDD: required

## TASK-2: 화면
- REQ: REQ-15902
- AC: AC-15902.1, AC-15902.2, AC-15902.3, AC-15902.4, AC-15902.5, AC-15902.6
- Files: src/components/patients/**, src/lib/demo/**, docs/mockups/fu-weekday/**
- Tests: src/components/patients/weekdaySpread.test.ts, src/components/patients/nextDays.test.tsx
- TDD: required
