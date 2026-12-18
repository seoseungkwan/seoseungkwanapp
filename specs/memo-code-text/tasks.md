# 작업 분할: 시술 코드의 코드별 메모 문구

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.
> 기존 골든 · 메모 시험은 기대를 바꾸지 않는다(문구가 없으면 지금과 같다).

## TASK-1: 엔진
- REQ: REQ-16401, REQ-16402
- AC: AC-16401.1, AC-16401.2, AC-16401.3, AC-16401.4, AC-16402.1, AC-16402.2
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/codeMemo.test.ts
- Tests: src/lib/precheck/memo/codeMemo.test.ts
- TDD: required

## TASK-2: {시술} 이름만 · 척추 레벨 범위
- REQ: REQ-16403, REQ-16404, REQ-16406, REQ-16407, REQ-16408, REQ-16409, REQ-16410
- AC: AC-16403.1, AC-16403.2, AC-16404.1, AC-16406.1, AC-16406.2, AC-16406.3, AC-16406.4, AC-16407.1, AC-16408.1, AC-16408.2, AC-16408.3, AC-16409.1, AC-16409.2, AC-16410.1, AC-16410.2
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/procName.test.ts, fixtures/precheck/golden/memo-full-settings.json, fixtures/precheck/golden/memo-text.json, src/lib/precheck/memo/phrases.ts, src/lib/precheck/memo/types.ts, src/lib/precheck/memo/autoTemplate.ts, src/lib/precheck/memo/phrases.test.ts, src/components/settings/phrases/RulesTab.tsx, src/components/settings/phrases/RulesTab.test.tsx, src/lib/precheck/memo/onboarding/answers.ts, src/lib/precheck/memo/onboarding/answers.test.ts, src/components/settings/firstRun/QuestionPage.tsx, src/components/settings/firstRun/FirstRunScreen.test.tsx, src/components/settings/phrases/CodesTab.tsx, src/components/settings/phrases/CodesTab.test.tsx, src/lib/precheck/memo/golden.test.ts, fixtures/precheck/golden/phrases-engine.json
- Tests: src/lib/precheck/memo/procName.test.ts, src/components/settings/phrases/RulesTab.test.tsx, src/lib/precheck/memo/onboarding/answers.test.ts, src/components/settings/phrases/CodesTab.test.tsx, src/lib/precheck/memo/golden.test.ts
- TDD: required
- 골든: `{시술}`과 좌우 · 레벨 칸을 함께 쓴 지어낸 설정 장면의 기대만 새 규칙대로 바꾼다(다른 장면은 그대로)

## TASK-3: 좌우 · 레벨 칸이 있는 틀도 한 문장으로
- REQ: REQ-16405
- AC: AC-16405.1, AC-16405.2
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/joinDrawn.test.ts, src/lib/precheck/memo/periphJoin.test.ts
- Tests: src/lib/precheck/memo/joinDrawn.test.ts
- TDD: required
- periphJoin.test.ts의 'AC-16302.2 시술마다 값이 다른 칸이 든 틀은 묶지 않는다'는 새 규칙(줄마다 그린 뒤 묶음)대로 기대를 바꾼다
