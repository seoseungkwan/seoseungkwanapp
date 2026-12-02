# 작업 분할: 통계 저장을 1MB 이하로 나눠 보내기 (stats-save-batch)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 숫자는 모두 지어낸 값이다. SQL·도우미·확장·화면 변경 없음.
> 할 순서: TASK-1 → 전체 검사·검토 한 번(통계 두 갈래와 합친 뒤 함께).

## TASK-1: 바이트 상한 묶음 나누기
- REQ: REQ-8701
- AC: AC-8701.1, AC-8701.2, AC-8701.3
- Files: src/lib/storage/stats.ts, src/lib/storage/stats.test.ts
- Tests: src/lib/storage/stats.test.ts
- TDD: required — 원장 길: 큰 날 줄(약 30,000바이트) 100개가 묶음마다 1,000,000바이트 이하·마지막 빼고 다음 줄을 더하면 넘음·차례와 개수 그대로, 큰 달 줄(`sections` 포함)도 같은 규칙, 혼자 1,000,000바이트를 넘는 달 줄(표 한도 안)은 혼자 한 묶음이고 앞뒤 줄은 다른 묶음, 작은 줄 450일은 200·200·50 그대로(기존 시험). 데스크 길: 큰 날 줄 `p_rows`도 같은 규칙(source 없는 줄로 잼), 작은 줄은 기존 시험 그대로. 가운데 묶음 실패면 뒤 묶음·`stats_coverage` 없음·`E-STATS-SAVE-FAILED`
