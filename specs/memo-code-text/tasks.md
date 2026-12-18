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
- REQ: REQ-16403, REQ-16404
- AC: AC-16403.1, AC-16403.2, AC-16404.1
- Files: src/lib/precheck/memo/engine.ts, src/lib/precheck/memo/procName.test.ts, fixtures/precheck/golden/memo-full-settings.json, fixtures/precheck/golden/memo-text.json
- Tests: src/lib/precheck/memo/procName.test.ts
- TDD: required
- 골든: `{시술}`과 좌우 · 레벨 칸을 함께 쓴 지어낸 설정 장면의 기대만 새 규칙대로 바꾼다(다른 장면은 그대로)
