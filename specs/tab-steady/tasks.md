# 작업 분할: 탭 줄 자리 고정

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 시험 자료는 모두 지어낸 값이다.

## TASK-1: 위쪽 띠 · 보는 의원 띠 · 탭 줄 넓힘 빼기
- REQ: REQ-17001
- AC: AC-17001.1, AC-17001.2, AC-17001.3, AC-17001.4
- Files: src/components/shell/AppShell.tsx, src/components/shell/TabBar.tsx, src/components/shell/ViewBand.tsx, src/components/shell/tabSteady.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/ViewBand.test.tsx
- Tests: src/components/shell/tabSteady.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/ViewBand.test.tsx
- TDD: required
