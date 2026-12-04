# 작업 분할: 켜 둔 탭에서 날이 바뀌면 저절로 다시 올리기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.

## TASK-1: 날짜 확인 — 켜 둔 탭에서 한국 날짜가 바뀌면 저절로 올리기를 다시 돌린다
- REQ: REQ-2501
- AC: AC-2501.1, AC-2501.2, AC-2501.3, AC-2501.4, AC-2501.5, AC-2501.6, AC-2501.7, AC-2501.8
- Files: src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
- 비고: design.md 흐름 그대로. 시험은 새 describe에서 `Date`도 가짜로 바꿔 한국 23:50에 열고 자정을 넘긴다. 새 날짜의 run은 `requestLoad`에 넘긴 `today`로 확인한다. AC-2501.4는 첫 run의 `requestLoad`를 붙잡아 두고 자정을 넘긴다. AC-2501.5는 기존 AC-8021.8 시험의 `screenOn`처럼 진짜 `bitLane`에 화면을 붙인다. AC-2501.2는 검토가 짚은 두 틈(숨은 탭에서 두 번째 날짜 확인의 15초 시계 · 어제부터의 통로 풀림 기다림)을 시험 하나씩으로 본다. AC-2501.4는 10분을 붙잡아 첫 run이 `RUN_MS`에 걸려 일찍 끝나는 것을 받아들인다. AC-2501.6은 `vi.getTimerCount()`로 시계가 남지 않음도 본다. AC-2501.8은 `requestLoad`를 붙잡은 채 숨김 사건으로 끊는다.

## TASK-2: 같은 날 이어 하기 — runUpload 끝 값 'more' · uploadPlan `again`
- REQ: REQ-2502
- AC: AC-2502.1, AC-2502.2, AC-2502.3
- Files: src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.test.ts, src/lib/autoUpload/plan.snapshot.test.ts, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts
- Tests: src/lib/autoUpload/plan.test.ts, src/lib/autoUpload/plan.snapshot.test.ts, src/components/autoUpload/runUpload.test.ts
- TDD: required
- 비고: design.md 'runUpload(deps.again)' 그대로. plan 시험은 through_day = 어제에서 again 없음/참으로 inj-week·snap 일이 빠짐/맨 끝에 들어감을 본다. runUpload 시험은 시계를 밀어 5분 한도로 멈추면 'more', 다 돌면 'ended', 숨김 끊김은 'ended'(지금 시험 그대로)와 again이 uploadPlan에 넘어감을 본다.

## TASK-3: AutoUpload — 'more'도 이어 하기 · 같은 날 다시 run에 again
- REQ: REQ-2501
- AC: AC-2501.8
- Files: src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
- 비고: TASK-2 뒤. 시험은 첫 run의 통계 읽기 안에서 `vi.setSystemTime`으로 5분을 넘겨 'more'로 끝나게 하고, 계획 rpc의 through_day를 어제로 둬(그날 두 번째 열기 모양) 첫 run은 치료 현황을 묻지 않고 같은 날 다시 run은 묻는지(`requestInjWeek`) 본다.
