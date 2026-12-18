# 작업 분할: 말초 시술 코드 · 같은 틀 한 문장

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.
> 기존 골든 · 메모 시험은 기대를 바꾸지 않는다(기본은 지금과 같다).

## TASK-1: 엔진 · 검사
- REQ: REQ-16301, REQ-16302
- AC: AC-16301.1, AC-16301.2, AC-16302.1, AC-16302.2, AC-16302.3
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/types.ts, src/lib/precheck/memo/periphJoin.test.ts, src/components/settings/phrases/ProcTab.tsx
- Tests: src/lib/precheck/memo/periphJoin.test.ts
- TDD: required

## TASK-2: 설정 화면 두 칸
- REQ: REQ-16303
- AC: AC-16303.1, AC-16303.2
- Files: src/components/settings/phrases/ProcTab.tsx, src/components/settings/phrases/ProcTab.test.tsx, src/components/settings/HospitalPhrases.tsx, docs/mockups/memo-periph/**
- Tests: src/components/settings/phrases/ProcTab.test.tsx
- TDD: required
- 메모: 기존 AC-6613.2 시험의 'Peripheral 시술 처방코드 칸은 없다' 기대는 이 명세(사용자 요청)로 바뀌어 지운다
