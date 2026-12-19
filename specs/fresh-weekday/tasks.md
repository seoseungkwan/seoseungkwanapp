# 작업 분할: 신환 재방문 요일별

> 시험 자료는 모두 지어낸 값이다. 실제 환자 파일 · 비트 자료를 시험에 넣지 않는다.
> 기존 시험은 기대를 약하게 하지 않는다. 28 그림이 탭이 되어 막대를 읽던 시험은 첫 탭의 막대를 읽게 고친다.

## TASK-1: 셈 · 모양 검사 · 다시 묶기
- REQ: REQ-16601
- AC: AC-16601.1, AC-16601.2, AC-16601.3
- Files: src/lib/analytics/board/retention.ts, src/lib/analytics/board/retention.test.ts, src/lib/analytics/board/freshWeekday.test.ts, src/lib/payload/board/retention.ts, src/lib/payload/board/retention.test.ts, src/lib/analytics/board/rebase.ts, src/lib/analytics/board/rebase.test.ts
- Tests: src/lib/analytics/board/freshWeekday.test.ts
- TDD: required

## TASK-2: 28 카드 안 탭
- REQ: REQ-16602
- AC: AC-16602.1, AC-16602.2, AC-16602.3, AC-16602.4, AC-16602.5, AC-16602.6
- Files: src/components/stats/board/models/retention.ts, src/components/stats/board/pairViz.ts, src/components/stats/board/models/retention.test.ts, src/components/stats/board/models/freshWeekday.test.ts, src/components/stats/board/**/*.test.ts, src/components/stats/board/**/*.test.tsx, src/components/admin/compare/stats/**/*.test.ts, src/components/mediai/**/*.test.ts, src/components/mediai/**/*.test.tsx
- Tests: src/components/stats/board/models/freshWeekday.test.ts
- TDD: required

## TASK-3: 의원 비교 조각
- REQ: REQ-16603
- AC: AC-16603.1
- Files: supabase/migrations/20261219100000_compare_cut_weekday.sql, supabase/compareAll.rls.test.ts, supabase/compareAllCut.rls.test.ts
- Tests: supabase/compareAll.rls.test.ts
- TDD: required
