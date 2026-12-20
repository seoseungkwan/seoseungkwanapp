# 작업 분할: 처방 골라 보기 표 머리 글 맞추기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 숫자 칸 머리 글을 오른쪽에 맞춘다
- REQ: REQ-17501
- AC: AC-17501.1
- Files: src/components/stats/board/custom/rx.tsx, src/components/stats/board/custom/rx.test.tsx
- Tests: src/components/stats/board/custom/rx.test.tsx
- TDD: required
