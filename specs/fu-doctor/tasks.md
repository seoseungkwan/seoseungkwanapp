# 작업 분할: F/U 명단 · 예정 인원을 원장님별로

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.

## TASK-1: 도우미 0.27.0
- REQ: REQ-15701
- AC: AC-15701.1, AC-15701.2, AC-15701.3
- Files: helper/src/Precheck.Core/Contact/**, helper/Directory.Build.props, src/lib/bridge/**, helper/tests/**, public/helper-update/latest.json
- Tests: helper/tests/contact-read.dotnet.test.ts
- TDD: required

## TASK-2: 셈 · Worker
- REQ: REQ-15702
- AC: AC-15702.1, AC-15702.2, AC-15702.3, AC-15702.4
- Files: src/types/patients.ts, src/lib/patients/expect.ts, src/lib/patients/nextOrder.ts, src/lib/patients/kakaoSend.ts, src/workers/patients/**
- Tests: src/workers/patients/doctors.test.ts, src/lib/patients/expectDoctors.test.ts
- TDD: required

## TASK-3: 화면 · 체험판
- REQ: REQ-15703
- AC: AC-15703.1, AC-15703.2, AC-15703.3, AC-15703.4, AC-15703.5, AC-15703.6
- Files: src/components/patients/**, src/lib/demo/**, docs/mockups/fu-doctor/**
- Tests: src/components/patients/doctors.test.tsx
- TDD: required
