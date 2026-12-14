# 작업 분할: 환자 탭: 차트 전체를 보고 예정을 빠뜨리지 않는다

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일·비트 자료를 시험에 넣지 않는다

## TASK-1: 지시를 모두 읽고 남은 예정을 잇는 계산
- AC: AC-14801.1, AC-14801.2, AC-14801.3, AC-14801.4, AC-14801.5, AC-14801.6, AC-14801.7, AC-14801.8, AC-14801.9, AC-14802.1, AC-14802.2, AC-14802.3, AC-14802.4, AC-14802.5, AC-14802.6, AC-14802.7
- REQ: REQ-14801, REQ-14802
- Files: src/lib/patients/nextOrder.ts, src/lib/patients/nextOrder.test.ts, src/lib/patients/followup.ts, src/lib/patients/followupKeep.test.ts
- Tests: src/lib/patients/nextOrder.test.ts
- TDD: required
- 할 일: design.md '구성 요소'. `followup.ts`는 `export`만 붙인다. 앞서 만든 `followupKeep.test.ts`는 없앤다

## TASK-2: F/U 명단이 남은 예정을 쓴다
- AC: AC-14803.1, AC-14803.2, AC-14803.3
- REQ: REQ-14803
- Files: src/workers/patients/jobs.ts, src/workers/patients/jobs.test.ts, src/workers/patients/jobsOrders.test.ts, src/workers/patients/handler.test.ts
- Tests: src/workers/patients/jobsOrders.test.ts
- TDD: required
- 할 일: `buildFollowup`이 `pickOrders(visits, today)`를 쓰고 `filterFollowup`은 줄 열쇠로 담는다. 가짜 자료로 하는 지금 시험의 기대값이 이 명세 때문에 바뀌면 그 줄만 고치고 까닭을 적는다

## TASK-3: 사람 수를 줄 수가 아니라 사람으로 센다
- AC: AC-14803.4
- REQ: REQ-14803
- Files: src/components/patients/FollowupTool.tsx, src/components/patients/FollowupTool.test.tsx, src/workers/patients/handler.ts, src/workers/patients/handler.test.ts
- Tests: src/components/patients/FollowupTool.test.tsx, src/workers/patients/handler.test.ts
- TDD: required
- 할 일: 머리의 'N명'·'아직 연락 안 한 분 N명'과 복사 · 엑셀 결과의 'N명'을 차트번호로 세기. 글은 그대로다
