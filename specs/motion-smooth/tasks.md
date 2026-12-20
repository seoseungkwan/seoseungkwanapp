# 작업 분할: 움직임 끊김 줄이기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 들어가는 장면 이어 그리기 · 누른 직후 멈춤
- REQ: REQ-17401, REQ-17402
- AC: AC-17401.1, AC-17401.2, AC-17401.3, AC-17401.4, AC-17402.1
- Files: src/app/globals.css, src/app/layout.tsx, src/app/rootLayout.test.tsx, src/app/motionSmooth.test.ts, src/components/shell/ShellRoot.tsx, src/components/shell/mockbShell.test.tsx, src/app/theme.test.ts, src/app/mockbBase.test.ts, src/app/globals.test.ts, src/app/motionCss.test.ts, src/app/adrUiGlow.test.ts, src/app/paperFence.test.tsx, specs/ui-mockb/design.md, src/components/auth/LoginCard.tsx, src/components/auth/LoginCard.test.tsx
- Tests: src/app/motionSmooth.test.ts, src/app/rootLayout.test.tsx, src/components/shell/mockbShell.test.tsx, src/components/auth/LoginCard.test.tsx
- TDD: required

## TASK-2: 숫자 세기가 건너뛰지 않는다
- REQ: REQ-17403
- AC: AC-17403.1, AC-17403.2
- Files: src/components/ui/CountUp.tsx, src/components/ui/CountUp.test.tsx
- Tests: src/components/ui/CountUp.test.tsx
- TDD: required

## TASK-3: 뼈대가 번쩍이지 않는다
- REQ: REQ-17404
- AC: AC-17404.1
- Files: src/app/globals.css, src/components/dashboard/live/DashboardSkeleton.tsx, src/components/dashboard/live/DashboardSkeleton.test.tsx, src/app/motionSmooth.test.ts, src/app/globals.test.ts, src/app/mockbBase.test.ts, src/app/motionCss.test.ts, src/app/paperFence.test.tsx, src/app/theme.test.ts, src/app/adrUiGlow.test.ts, specs/ui-mockb/design.md
- Tests: src/app/motionSmooth.test.ts, src/components/dashboard/live/DashboardSkeleton.test.tsx
- TDD: required
