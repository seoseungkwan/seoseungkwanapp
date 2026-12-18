# 작업 분할: 예시로 청구메모 설정 만들기

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.

## TASK-1: 예시 셈
- REQ: REQ-16501, REQ-16502
- AC: AC-16501.1, AC-16501.2, AC-16502.1, AC-16502.2, AC-16502.3, AC-16502.4, AC-16502.5, AC-16502.6, AC-16502.7, AC-16502.8
- Files: src/lib/precheck/memo/examples.ts, src/lib/precheck/memo/examples.test.ts, src/lib/precheck/memo/index.ts
- Tests: src/lib/precheck/memo/examples.test.ts
- TDD: required

## TASK-2: 설정 화면 탭
- REQ: REQ-16503
- AC: AC-16503.1, AC-16503.2, AC-16503.3, AC-16503.4, AC-16503.5, AC-16503.6, AC-16503.7
- Files: src/components/settings/phrases/ExamplesTab.tsx, src/components/settings/phrases/ExamplesTab.test.tsx, src/components/settings/HospitalPhrases.tsx, src/components/settings/HospitalPhrases.test.tsx, src/components/settings/SettingsPage.tsx, src/components/settings/viewMode.test.tsx, src/lib/precheck/memo/why.ts, src/lib/precheck/memo/why.test.ts, src/components/settings/phrases/fieldPlace.test.ts, src/components/settings/phrases/fields.tsx, docs/mockups/memo-periph/**
- Tests: src/components/settings/phrases/ExamplesTab.test.tsx, src/components/settings/HospitalPhrases.test.tsx
- TDD: required
- 의존: TASK-1
