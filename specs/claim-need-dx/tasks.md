# 작업 분할: 청구메모 점검에서도 처방마다 있어야 할 상병

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 시험 자료는 모두 지어낸 값이다

## TASK-1: 비트 진료에 상병 표를 대고 점검 결과에 합친다
- REQ: REQ-15101, REQ-15102
- AC: AC-15101.1, AC-15101.2, AC-15101.3, AC-15101.4, AC-15101.5, AC-15102.1, AC-15102.2, AC-15102.3, AC-15102.4
- Files: src/lib/precheck/needFindings.ts, src/lib/precheck/needFindings.test.ts, src/lib/precheck/sam/needs.ts, src/lib/precheck/sam/check.ts, src/workers/precheck/jobs.ts, src/workers/precheck/jobs.test.ts, src/lib/demo/packs/claim/*, src/components/claim/ResultStep.tsx, src/components/claim/ResultStep.test.tsx
- Tests: src/lib/precheck/needFindings.test.ts, src/workers/precheck/jobs.test.ts, src/components/claim/ResultStep.test.tsx
- TDD: required
- 할 일: design.md '구성 요소'. 지금 시험의 기대값이 새 경고 때문에 바뀌면 그 줄만 고치고 까닭을 적는다. 화면 파일은 고치지 않는다
