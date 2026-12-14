# 작업 분할: 환자 탭: 물리치료만 받은 날이 앞 예정을 지우지 않는다

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일·비트 자료를 시험에 넣지 않는다

## TASK-1: 물리치료 내원은 건너뛰고, '이틀뒤'·'한달뒤'를 읽는다
- AC: AC-14801.1, AC-14801.2, AC-14801.3, AC-14801.4, AC-14801.5, AC-14802.1, AC-14802.2, AC-14802.3, AC-14802.4
- REQ: REQ-14801, REQ-14802
- Files: src/lib/patients/followup.ts, src/lib/patients/followupKeep.test.ts
- Tests: src/lib/patients/followupKeep.test.ts
- TDD: required
- 할 일: design.md '구성 요소' 그대로. 환자 자료 구역 울타리(네트워크·console·저장소 없음)를 지킨다
