# 작업 분할: 통계 '지금 보는 기간' — 오래된 기간은 그 앞뒤만 읽기 (stats-view-load)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 숫자는 모두 지어낸 값이다. SQL·도우미·확장 변경 없음.
> 할 순서: TASK-1 → TASK-2 → 전체 검사·검토 한 번(작고 한 줄로 이어져 일꾼 없이 차례로 한다).

## TASK-1: 지난 기간 계획 (순수 모듈)
- REQ: REQ-8901, REQ-8902
- AC: AC-8901.1, AC-8901.2, AC-8901.3, AC-8901.4, AC-8901.5, AC-8902.3
- Files: src/components/stats/loadPlan.ts, src/components/stats/loadPlan.test.ts
- Tests: src/components/stats/loadPlan.test.ts
- TDD: required — 세 예(직접 날짜 2023년 7월 · 2024년 11월 · 2023년)의 whole·parts·keepAt·past, 긴 직접 날짜 나눠 읽기(save 넷·첫 read·모든 read ≤ 800일·save 이어짐), 지금 그대로인 경우(2024년 월별·최근 30일·1y·2y·all·800일 이하), 2026 ~ 2032년 모든 오늘 × 지난 달·해 고르기에서 read ≤ 800일·read 끝 < 오늘·save 끝 말일, partSave after30 null, loadHint 예, savedEnd, doneText 지난 기간 둘째 줄. 기존 시험 'AC-3302.5 2024년 11월(일별) + 지금 보는 기간 → 1'은 이제 지난 기간 계획이라 단추를 '최근 2년'(같은 whole)으로 바꿔 그 뜻(keepAt 1)을 지킨다

## TASK-2: 화면 — 보고 문장 그대로 · 저장한 끝날
- REQ: REQ-8902
- AC: AC-8902.1, AC-8902.2, AC-8902.4
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/StatsScreen.test.tsx
- TDD: required — 2023년(월별)을 고르고 누르면 stats.rows 하나(2022-01-01 ~ 2024-01-31), 저장 한 번(after30 null), 보고 문장 칸은 누르기 전 그대로, 끝난 상자 없음, 매출 요청 범위는 좁힌 whole 안
