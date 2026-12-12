# 작업 분할: 통계에서 비교할 하루 · 한 주 · 한 달 고르기

> 형식: `## TASK-n: 제목` 아래에 `- Phase:` · `- AC:` · `- REQ:` · `- Files:`(수정 범위) · `- Tests:` · `- TDD:`. 시험 이름에 AC ID를 넣는다.
> 같은 Phase의 TASK는 Files가 겹치지 않는다. 시험을 먼저 쓰고 실패(RED)를 본 뒤 만든다. 시험 자료의 이름 · 숫자는 모두 지어낸 값이다.
> 이 명세에 없는 화면 글자가 필요해지면 만들지 말고 총괄에게 묻는다.

| Phase | TASK | 한 줄 |
|---|---|---|
| 1 | TASK-1 | 타입 · 읽을 범위(against) |
| 2 | TASK-2 | 고르기 순수 모듈 viewPick · 조사 · 기간 글 |
| 2 | TASK-3 | 저장된 합계의 비교 칸 바꾸기 rebase |
| 2 | TASK-4 | 그림: 두 줄 막대 · 회색 짝 막대 |
| 2 | TASK-5 | 카드 짝짓기 pairCard · pairViz · 카드 몇 장의 셈 |
| 3 | TASK-6 | 기간 줄 두 줄 · 달력 · 안내 줄 |
| 3 | TASK-7 | 비교할 쪽 묻기 · 자료(useBaseBoard · useBoardSources) |
| 4 | TASK-8 | 통계 화면에 잇기 · 위 네 칸 · ADR |

# Phase 1

## TASK-1: 타입과 읽을 범위
- Phase: 1
- AC: AC-12605.1, AC-12605.2, AC-12605.3
- REQ: REQ-12605
- Files: src/types/statsBoard.ts, src/components/stats/board/collect/index.ts, src/components/stats/periodPick.ts, src/components/stats/view.ts, src/components/stats/view.test.ts, src/components/stats/loadPlan.ts, src/components/stats/loadPlan.test.ts, src/components/stats/board/sources.ts, src/components/stats/board/sources.test.ts, src/components/stats/useStatsData.ts, src/components/stats/useStatsData.test.ts, src/components/stats/useStatsSunap.ts, src/components/stats/useStatsSunap.test.ts, src/components/stats/useStatsRevenue.ts, src/components/stats/useStatsRevenue.test.ts
- Tests: src/components/stats/view.test.ts, src/components/stats/loadPlan.test.ts, src/components/stats/board/sources.test.ts, src/components/stats/useStatsSunap.test.ts, src/components/stats/useStatsRevenue.test.ts
- TDD: required
- 메모: design.md §3 · §5. `reportSources`의 own에 bit · checks · split · lines 선택 칸도 여기서 더한다(§7).

# Phase 2

## TASK-2: 고르기 순수 모듈
- Phase: 2
- AC: AC-12601.1, AC-12601.2, AC-12601.3, AC-12601.4, AC-12601.5, AC-12601.6, AC-12601.7, AC-12602.1, AC-12602.2, AC-12602.3, AC-12602.4, AC-12602.5, AC-12602.6, AC-12603.5, AC-12604.1, AC-12604.2, AC-12604.3, AC-12604.4, AC-12604.5
- REQ: REQ-12601, REQ-12602, REQ-12603, REQ-12604
- Files: src/components/stats/board/viewPick.ts, src/components/stats/board/viewPick.test.ts, src/components/stats/board/periods.ts, src/components/stats/board/periods.test.ts
- Tests: src/components/stats/board/viewPick.test.ts, src/components/stats/board/periods.test.ts
- TDD: required
- 메모: design.md §4. 날짜 셈은 `lib/analytics/dates.ts`만. 시안 스크립트의 `move` · `relV` · `sides` · `notes`가 기준.

## TASK-3: 저장된 합계의 비교 칸 바꾸기
- Phase: 2
- AC: AC-12606.1, AC-12606.2, AC-12606.3
- REQ: REQ-12606
- Files: src/lib/analytics/board/rebase.ts, src/lib/analytics/board/rebase.test.ts
- Tests: src/lib/analytics/board/rebase.test.ts
- TDD: required
- 메모: design.md §6. `computeBoard`로 만든 기대값과 깊이 견준다.

## TASK-4: 그림
- Phase: 2
- AC: AC-12609.1, AC-12609.2, AC-12609.4, AC-12609.6
- REQ: REQ-12609
- Files: src/components/stats/board/viz/Viz.tsx, src/components/stats/board/viz/Charts.tsx, src/components/stats/board/viz/Blocks.tsx, src/components/stats/board/viz/Pair.tsx, src/components/stats/board/viz/Pair.test.tsx, src/components/stats/board/viz/Viz.test.tsx
- Tests: src/components/stats/board/viz/Pair.test.tsx, src/components/stats/board/viz/Viz.test.tsx
- TDD: required
- 메모: design.md §9 '새 그림'. 새 칸이 없는 그림은 지금 그리는 결과와 글자까지 같아야 한다.

## TASK-5: 카드 짝짓기
- Phase: 2
- AC: AC-12608.1, AC-12608.2, AC-12608.3, AC-12608.4, AC-12608.6, AC-12608.7, AC-12609.1, AC-12609.2, AC-12609.3, AC-12609.4, AC-12609.5, AC-12610.1, AC-12610.2, AC-12610.3, AC-12611.1, AC-12611.2
- REQ: REQ-12608, REQ-12609, REQ-12610, REQ-12611
- Files: src/components/stats/board/pairCard.ts, src/components/stats/board/pairCard.test.ts, src/components/stats/board/pairViz.ts, src/components/stats/board/pairViz.test.ts, src/components/stats/board/models/index.ts, src/components/stats/board/models/retention.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/collect/retention.ts, src/components/stats/board/collect/retention.test.ts, src/components/stats/board/models/ops.ts, src/components/stats/board/models/ops.test.ts, src/components/stats/board/models/people.ts, src/components/stats/board/models/people.test.ts, src/components/stats/board/collect/ops.ts, src/components/stats/board/collect/ops.test.ts, src/components/stats/board/models/summary.ts, src/components/stats/board/models/summary.test.ts
- Tests: src/components/stats/board/pairCard.test.ts, src/components/stats/board/pairViz.test.ts, src/components/stats/board/collect/retention.test.ts
- TDD: required
- 메모: design.md §8. 조사 은/는은 TASK-2의 `josa(word, '은')`.

# Phase 3

## TASK-6: 기간 줄 두 줄 · 달력
- Phase: 3
- AC: AC-12603.1, AC-12603.2, AC-12603.3, AC-12603.4
- REQ: REQ-12603
- Files: src/components/stats/board/PeriodLine.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/SpanPicker.tsx, src/components/stats/board/SpanPicker.test.tsx
- Tests: src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/SpanPicker.test.tsx
- TDD: required
- 메모: design.md §9. 모양은 시안 CSS의 `.pbox` `.prow` `.pcap` `.seg` `.step` `.pop` `.cal` `.pnotes`.

## TASK-7: 비교할 쪽 묻기와 자료
- Phase: 3
- AC: AC-12605.4, AC-12606.4, AC-12607.1, AC-12607.2, AC-12607.3, AC-12607.4
- REQ: REQ-12605, REQ-12606, REQ-12607
- Files: src/components/stats/board/useBaseBoard.ts, src/components/stats/board/useBaseBoard.test.ts, src/components/stats/board/useBoardSources.ts, src/components/stats/board/useBoardSources.test.ts
- Tests: src/components/stats/board/useBaseBoard.test.ts, src/components/stats/board/useBoardSources.test.ts
- TDD: required
- 메모: design.md §7.

# Phase 4

## TASK-8: 통계 화면에 잇기
- Phase: 4
- AC: AC-12601.1, AC-12603.4, AC-12604.2, AC-12604.3, AC-12605.2, AC-12607.1, AC-12608.5, AC-12608.3, AC-12610.3, AC-12611.1, AC-12611.2, AC-12611.3, AC-12611.4, AC-12612.1
- REQ: REQ-12601, REQ-12603, REQ-12604, REQ-12605, REQ-12607, REQ-12608, REQ-12611, REQ-12612
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/StatsScreen.compare.test.tsx, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/GroupBlock.tsx, src/components/stats/board/GroupBlock.test.tsx, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, docs/ADR.md, CLAUDE.md, src/components/stats/board/pairCard.ts, src/components/stats/board/pairCard.test.ts, src/components/stats/board/pairViz.ts, src/components/stats/board/pairViz.test.ts, src/components/stats/board/viewPick.ts, src/components/stats/board/viewPick.test.ts, src/components/stats/board/models/index.ts, src/components/stats/board/collect/rx.ts, src/components/stats/board/collect/rx.test.ts, src/components/stats/board/sources.ts, src/components/stats/board/sources.test.ts, src/components/stats/board/useBaseBoard.test.ts, src/components/stats/board/export/ReportView.tsx, src/components/stats/board/export/ReportView.test.tsx, src/components/stats/periodPick.ts, src/components/stats/view.ts, src/components/stats/loadPlan.test.ts, src/components/stats/useStatsData.ts, src/components/stats/useStatsData.test.ts, src/components/stats/useStatsRevenue.ts, src/components/stats/useStatsRevenue.test.ts, src/components/stats/uisMergeWiring.test.tsx, src/components/uisarang/placement.test.tsx
- Tests: src/components/stats/StatsScreen.compare.test.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/GroupBlock.test.tsx
- TDD: required
- 메모: 화면 사진은 1440 · 1024, 로그인 없이 가짜 자료로 시안 일곱 상태.
