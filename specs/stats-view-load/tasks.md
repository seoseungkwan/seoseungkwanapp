# 작업 분할: 통계 '지금 보는 기간' — 오래된 기간·걸친 기간은 그 앞뒤만 읽기 (stats-view-load)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 숫자는 모두 지어낸 값이다. SQL·도우미·확장 변경 없음.
> 할 순서: TASK-1 → TASK-2 → 전체 검사·검토 한 번(작고 한 줄로 이어져 일꾼 없이 차례로 한다).

## TASK-1: 지난 기간 계획 (순수 모듈)
- REQ: REQ-8901
- AC: AC-8901.1, AC-8901.2, AC-8901.3, AC-8901.4, AC-8901.5, AC-8901.6
- Files: src/components/stats/loadPlan.ts, src/components/stats/loadPlan.test.ts
- Tests: src/components/stats/loadPlan.test.ts
- TDD: required — AC 예마다 whole·parts·keepAt·past(직접 날짜 2023년 7월 · 2024년 11월 · 2023년 · 직접 날짜 2024-03-25 ~ 2025-03-24), 지금 그대로인 예(2024년 월별·최근 30일·최근 12개월·2025년 2월·1y·2y·all·800일 이하), 2026 ~ 2032년 매달 1일·15일 × 지난 달 고르기·해 고르기·직접 날짜 몇 가지(30초 안에 끝나게 줄임)에서 past 계획의 read ≤ 800일·read 끝 ≤ 오늘·save 끝 말일·save 이어짐·dropoff 지켜봄(오늘에 잘린 경우 빼고), partSave after30 null·dropoff 남음, loadHint 예(조각 하나·둘, 지금 계획은 2년씩 그대로), (나)인데 담지 못하는 긴 직접 날짜는 지금 계획. (가)인데 덜 담는 예 셋(오늘 2026-12-02 · 2024년 월별, 직접 날짜 2022-12-01 ~ 2024-10-31, 직접 날짜 2023-11-20 ~ 2024-10-29)은 지금 계획, 훑기의 모든 예에서 고른 계획의 담는 정도 ≥ 지금 계획의 담는 정도. 기존 시험 'AC-3302.5 2024년 11월(일별) + 지금 보는 기간 → 1'은 단추를 '최근 2년'(같은 whole)으로 바꿔 그 뜻(keepAt 1)을 지킨다

## TASK-2: 화면 — 보고 문장 그대로 · 끝난 상자 없음 · 확인 필요 글
- REQ: REQ-8902
- AC: AC-8902.1, AC-8902.2, AC-8902.3, AC-8902.4
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/StatsScreen.test.tsx
- TDD: required — (오늘 2026-11-13) 2023년(월별)을 고르고 누르면 stats.rows 둘(2022-03-01 ~ 2024-03-31, 2022-01-01 ~ 2022-06-30), 저장 둘(after30 null), keep은 첫 조각만, 보고 문장 칸은 누르기 전 그대로, 다 끝나도 끝난 상자 없음, 둘째 조각 실패면 멈춘 상자, 첫 조각 확인 필요면 줄인 글, 매출 요청 범위는 좁힌 whole 안. 지금 계획(최근 30일)은 지금 글·보고 문장 그대로
