# 작업 분할: 주차별 치료 현황 묶음 이름 · 원장님별 치료율 장

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다. 웹만(SQL·도우미·확장 없음).

Phase 1 — TASK-1 ∥ TASK-2 (파일 안 겹침, TASK-2는 TASK-1의 내보낸 함수를 design.md 글자 그대로 임시 뼈대로 써도 됨 — 뼈대는 커밋하지 않음)
Phase 2 — TASK-3 (TASK-1·2 합친 뒤)
Phase 3 — TASK-4 (TASK-3 합친 뒤)

## TASK-1: 글에 묶음 이름 · 읽는 법 · 도움 함수 내보내기
- REQ: REQ-2561, REQ-2562
- AC: AC-2561.1, AC-2561.2, AC-2561.3, AC-2561.4, AC-2561.5, AC-2562.1
- Files: src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts
- Tests: src/components/stats/report/injWeekText.test.ts
- TDD: required
- 비고: 지금 시험 가운데 바뀐 글(요약 칸 이름·원장님 제목·총평·그래프 이름)을 보는 줄만 새 글로 고친다.

## TASK-2: 원장님별 치료율 보기 injRates
- REQ: REQ-2563
- AC: AC-2563.1, AC-2563.2, AC-2563.3, AC-2563.4
- Files: src/components/stats/report/injRate.ts, src/components/stats/report/injRate.test.ts
- Tests: src/components/stats/report/injRate.test.ts
- TDD: required

## TASK-3: 읽는 법 줄 · 원장님별 치료율 장 그리기 · 장 수
- REQ: REQ-2562, REQ-2564
- AC: AC-2562.2, AC-2564.1, AC-2564.2
- Files: src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjWeekPaper.test.tsx, src/components/stats/report/InjWeekPaper.split.test.tsx, src/components/stats/report/InjRatePaper.test.tsx
- Tests: src/components/stats/report/InjRatePaper.test.tsx, src/components/stats/report/InjWeekPaper.split.test.tsx, src/components/stats/report/InjWeekPaper.test.tsx
- TDD: required
- 비고: `InjRatePaper`는 `InjWeekPaper.tsx` 안(같은 Band·Foot·Dot). 장 수가 바뀌어 `InjWeekPaper.split.test.tsx`의 `injSheetCount` 기대값(2/4/5/6 → 3/5/6/7)·쪽 번호, `InjWeekPaper.test.tsx`의 `1 / 2`·`2 / 2`(→ `1 / 3`·`2 / 3`)를 고친다.

## TASK-4: 카드 — 함께 볼 묶음 · 더 묻기 · 장 차례 · 종이 아래 글
- REQ: REQ-2565
- AC: AC-2565.1, AC-2565.2, AC-2565.3
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: required
- 비고: 종이 수가 달마다 +1이라 `InjWeekSection.test.tsx`의 종이 수·글 기대값과 `StatsScreen.test.tsx`의 `[data-print-inj]` 2장 기대(5471줄 근처, → 3)를 고친다.
