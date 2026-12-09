# 작업 분할: 통계 보험 종류·동네 이름 바로잡기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
>
> 끝: 작은 고침(셈 두 파일) — tsc · lint · build + `npx vitest run --changed <기준>` + `src/guardrails.test.ts`, 독립 검토 한 번. 도우미 · DB · 화면 모양 없음.

## TASK-1: 80 · 81 · 82 셈 — 의료급여 이름 · 21과 같은 동네 규칙
- REQ: REQ-10601, REQ-10602
- AC: AC-10601.1, AC-10601.2, AC-10601.3, AC-10602.1, AC-10602.2, AC-10602.3, AC-10602.4
- Files: src/lib/analytics/board/patients.ts, src/lib/analytics/board/patients.test.ts, src/lib/analytics/patientMix.ts, src/lib/analytics/patientMix.test.ts
- Tests: src/lib/analytics/board/patients.test.ts, src/lib/analytics/patientMix.test.ts
- TDD: required — design.md 구성 요소. 시험 자료는 지어낸 차트 · 주소 · 보험 이름만. patientMix.test.ts에는 `townPlaceOf` · `townNamer`가 21 `patientMix` 동네 줄과 같은 열쇠 · 이름을 내는지 시험한다.
