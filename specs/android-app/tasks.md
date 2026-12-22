# 작업 분할: 안드로이드 앱 확인 파일

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

## TASK-1: 확인 파일과 로그인 없이 열기
- Step: Phase 1
- REQ: REQ-18901, REQ-18902
- AC: AC-18901.1, AC-18902.1, AC-18902.2
- Files: public/.well-known/assetlinks.json, src/middleware.ts, src/middleware.test.ts, src/androidApp.test.ts, src/lib/demo/route.test.ts
- Tests: src/androidApp.test.ts, src/middleware.test.ts
- TDD: required
