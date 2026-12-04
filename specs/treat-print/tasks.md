# 작업 분할: 주차별 치료 현황 인쇄 나눠 담기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다. 웹만(SQL·도우미·확장 없음).

Phase 1 — TASK-1
Phase 2 — TASK-2 (TASK-1의 `injSheetCount`를 쓴다)

- 모든 작업은 design.md '공유 약속'의 이름·값을 글자 그대로 따른다. 작은 일이라 일꾼 없이 기능 폴더에서 차례로 한다.

## TASK-1: 종이 장 나누기 · 쪽 번호 · 넓은 그래프 · 보기의 `no` 빼기
- REQ: REQ-2551, REQ-2552, REQ-2553
- AC: AC-2551.1, AC-2551.2, AC-2551.3, AC-2552.1, AC-2552.2, AC-2553.1, AC-2553.2
- Files: src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjWeekPaper.test.tsx, src/components/stats/report/InjWeekPaper.split.test.tsx, src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts
- Tests: src/components/stats/report/InjWeekPaper.split.test.tsx, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekPaper.test.tsx
- TDD: required
- 비고: 새 시험은 새 파일 `InjWeekPaper.split.test.tsx`(원장님 0~9명 보기를 `injPaper`로 만들어 그림). `injWeekText.test.ts`는 `view.no`·`view.compare.no`를 보던 두 시험(1장 머리 띠 · 2장 머리 띠)에서 그 줄만 AC-2553.2(칸 없음)로 바꾼다. `InjWeekPaper.test.tsx`의 쪽 번호 `1 / 2`·`2 / 2` 시험은 원장님 둘 이하라 그대로 통과해야 한다(깨지면 그 줄만 고침).

## TASK-2: 카드 종이 아래 글을 장 수로
- REQ: REQ-2554
- AC: AC-2554.1, AC-2554.2, AC-2554.3
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx
- TDD: required
- 비고: 지금 글 상수 `ONE_CAPTION`·`TWO_CAPTION`·`THREE_CAPTION`을 새 글로 고치고, 원장님 4명 달로 종이 수 4 · 글 `4장`을 보는 시험을 더한다. 인쇄 규칙·`fitPapers`는 고치지 않는다.
