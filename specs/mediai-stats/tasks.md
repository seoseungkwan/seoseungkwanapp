# 작업 분할: MediAi에서 통계 전부 묻기 (mediai-stats)

> TASK마다 Files/Tests에 적힌 경로만 고친다. 시험 자료(병원 · 원장님 이름 · 숫자)는 모두 지어낸 것이다. 시험 이름에 AC 번호를 넣는다.

## TASK-1: 기간과 공통 모양
- Phase: 1
- AC: AC-13502.1, AC-13502.2, AC-13502.3, AC-13502.4, AC-13502.5
- REQ: REQ-13502
- Files: src/components/mediai/stats/types.ts, src/components/mediai/stats/when.ts, src/components/mediai/stats/when.test.ts, src/components/admin/compare/stats/period.ts, src/components/admin/compare/stats/period.test.ts, src/components/admin/compare/stats/plan.ts, src/components/admin/compare/stats/plan.test.ts, src/components/admin/compare/stats/useCompareStats.ts, src/components/admin/compare/stats/testParts.ts, src/lib/mediai/numbers/days.ts, src/lib/mediai/numbers/days.test.ts
- Tests: src/components/mediai/stats/when.test.ts, src/components/admin/compare/stats/period.test.ts, src/components/admin/compare/stats/plan.test.ts, src/lib/mediai/numbers/days.test.ts
- TDD: required — `useCompareStats.ts`는 `ask` · `SERVER` 내보내기와 `periodKey`만 고친다. `YOY` 열셋은 `tabBoard`와 견주는 시험을 여기 둔다(오늘이 12월 · 1월 15일 · 2월 10일인 셋). `testParts.ts`의 `tabBoard`가 오늘을 받게 한다.

## TASK-2: 질문에서 통계 고르기
- Phase: 2
- AC: AC-13501.1, AC-13501.2, AC-13501.3, AC-13501.4, AC-13501.5, AC-13501.6, AC-13501.8, AC-13501.9, AC-13502.4, AC-13503.4
- REQ: REQ-13501, REQ-13502, REQ-13503
- Files: src/components/mediai/stats/words.ts, src/components/mediai/stats/read.ts, src/components/mediai/stats/read.test.ts, src/components/mediai/stats/fixtures/common.ts, src/lib/mediai/numbers/types.ts, src/lib/mediai/numbers/typos.ts, src/lib/mediai/numbers/typos.test.ts, src/lib/mediai/numbers/read.ts, src/lib/mediai/numbers/read.test.ts
- Tests: src/components/mediai/stats/read.test.ts, src/lib/mediai/numbers/read.test.ts
- TDD: required

## TASK-3: 카드 모델을 답 글로
- Phase: 2
- AC: AC-13504.1, AC-13504.2, AC-13504.3
- REQ: REQ-13504
- Files: src/components/mediai/stats/tell.ts, src/components/mediai/stats/tell.test.ts, src/components/admin/compare/stats/rows.ts, src/components/admin/compare/stats/rows.test.ts
- Tests: src/components/mediai/stats/tell.test.ts, src/components/admin/compare/stats/rows.test.ts
- TDD: required

## TASK-4: 병원 자료 읽기
- Phase: 2
- AC: AC-13502.4, AC-13503.1, AC-13503.2, AC-13503.5
- REQ: REQ-13502, REQ-13503
- Files: src/components/mediai/stats/load.ts, src/components/mediai/stats/load.test.ts, src/components/admin/compare/stats/source.ts, src/components/admin/compare/stats/source.test.ts, src/components/mediai/source.test.ts
- Tests: src/components/mediai/stats/load.test.ts, src/components/admin/compare/stats/source.test.ts, src/components/mediai/source.test.ts
- TDD: required — `load.test.ts`에 오늘이 1월 15일이고 `yoy`면 작년 쪽 날까지 읽는 시험을 둔다.

## TASK-5: 남은 말 맞추기와 하나로 잇기
- Phase: 3
- AC: AC-13501.1, AC-13501.9, AC-13502.4, AC-13503.2, AC-13503.3, AC-13503.5, AC-13504.1, AC-13504.4
- REQ: REQ-13501, REQ-13502, REQ-13503, REQ-13504
- Files: src/components/mediai/stats/match.ts, src/components/mediai/stats/match.test.ts, src/components/mediai/stats/answer.ts, src/components/mediai/stats/answer.test.ts, src/components/mediai/stats/tell.ts, src/components/mediai/stats/tell.test.ts, src/components/admin/compare/stats/testParts.ts
- Tests: src/components/mediai/stats/match.test.ts, src/components/mediai/stats/answer.test.ts
- TDD: required

## TASK-6: 화면에 잇기와 문서
- Phase: 4
- AC: AC-13501.8, AC-13505.1, AC-13505.2, AC-13505.3
- REQ: REQ-13501, REQ-13505
- Files: src/components/mediai/useAsk.ts, src/components/mediai/texts.ts, src/components/mediai/AskView.tsx, src/components/mediai/AskView.test.tsx, src/components/mediai/MediaiScreen.tsx, src/components/mediai/MediaiScreen.test.tsx, src/components/mediai/source.test.ts, CLAUDE.md, docs/ADR.md, docs/ARCHITECTURE.md
- Tests: src/components/mediai/AskView.test.tsx, src/components/mediai/MediaiScreen.test.tsx, src/components/mediai/source.test.ts
- TDD: required

## TASK-7: 모르는 사람이 쓴 질문으로 재고 고치기
- Phase: 5
- AC: AC-13501.2, AC-13501.4, AC-13501.7, AC-13503.3
- REQ: REQ-13501, REQ-13503
- Files: src/components/mediai/stats/words.ts, src/components/mediai/stats/read.ts, src/components/mediai/stats/read.test.ts, src/components/mediai/stats/when.ts, src/components/mediai/stats/when.test.ts, src/components/mediai/stats/load.ts, src/components/mediai/stats/load.test.ts, src/lib/mediai/numbers/days.ts, src/lib/mediai/numbers/days.test.ts, src/components/mediai/stats/match.ts, src/components/mediai/stats/match.test.ts, src/components/mediai/stats/tell.ts, src/components/mediai/stats/tell.test.ts, src/components/mediai/stats/answer.ts, src/components/mediai/stats/answer.test.ts, src/components/mediai/stats/blind.test.ts, src/components/mediai/stats/fixtures/common.ts, src/components/mediai/stats/fixtures/blind.json, src/lib/mediai/numbers/read.ts, src/lib/mediai/numbers/read.test.ts, specs/mediai-stats/accuracy.md
- Tests: src/components/mediai/stats/blind.test.ts, src/components/mediai/stats/read.test.ts, src/components/mediai/stats/match.test.ts
- TDD: required
