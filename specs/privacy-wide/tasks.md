# 작업 분할: 서식 AI로 보내는 글의 개인정보 모양 검사 넓히기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 서식 AI 넓은 검사
- Step: Phase 1
- REQ: REQ-17901
- AC: AC-17901.1, AC-17901.2, AC-17901.3
- Files: src/lib/forms/private.ts, src/lib/forms/private.test.ts, src/lib/forms/ai.ts, src/lib/forms/guideAi.ts, src/lib/forms/guideDrawing.ts, src/lib/forms/*.test.ts, src/lib/inventory/ai.test.ts
- Tests: src/lib/forms/private.test.ts
- TDD: required
