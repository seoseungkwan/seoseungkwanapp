# 작업 분할: 주사치료 현황 저장본 보기 (inj-save)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. SQL 하나(TASK-1, 사용자가 붙여 넣음) · 도우미·확장 변경 없음.

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 ∥ TASK-5 (모두 함께, 파일이 겹치지 않음)

- 다섯 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- TASK-2가 아닌 작업은 TASK-2 파일(`src/types/injWeek.ts`·`src/types/db.ts`·`src/lib/payload/validate.ts`·`src/lib/storage/injWeeks.ts`·`src/components/stats/report/injWeekSaved.ts`)의 임시 뼈대를 '공유 약속'과 똑같이 자기 작업 폴더에 만들어 컴파일·시험해도 된다. 뼈대는 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 TASK-2 것이 들어간다.
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).

## TASK-1: 저장 표 · 데스크 함수 SQL
- REQ: REQ-8201
- AC: AC-8201.1, AC-8201.2, AC-8201.3, AC-8201.4, AC-8201.5, AC-8201.6
- Files: supabase/migrations/20261203100000_stats_inj_weeks.sql, supabase/statsInjWeeks.rls.test.ts
- Tests: supabase/statsInjWeeks.rls.test.ts
- TDD: required

## TASK-2: 공용 — 형 · 저장본 검사 · 저장소 · 순수 함수
- REQ: REQ-8202
- AC: AC-8202.1, AC-8202.2, AC-8202.3, AC-8202.4, AC-8202.5, AC-8202.6, AC-8202.7
- Files: src/types/injWeek.ts, src/types/db.ts, src/lib/payload/validate.ts, src/lib/payload/validate.test.ts, src/lib/storage/injWeeks.ts, src/lib/storage/injWeeks.test.ts, src/components/stats/report/injWeekSaved.ts, src/components/stats/report/injWeekSaved.test.ts
- Tests: src/lib/payload/validate.test.ts, src/lib/storage/injWeeks.test.ts, src/components/stats/report/injWeekSaved.test.ts
- TDD: required

## TASK-3: 저장본 카드 · 종이 머리 '저장'
- REQ: REQ-8205
- AC: AC-8205.2, AC-8205.3, AC-8205.4, AC-8205.5, AC-8205.6, AC-8205.7
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/sections/StatsSections.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/report/injWeekText.test.ts
- TDD: required
- 비고: 처음 묶음 규칙은 `injWeekSaved.ts`의 `defaultInjGroup`으로 바꾼다(지금 `defaultGroup` 지움, 동작 같음).

## TASK-4: 통계 화면 — 불러올 때 저장 · 저장본 읽기
- REQ: REQ-8203, REQ-8205
- AC: AC-8203.1, AC-8203.2, AC-8203.3, AC-8205.1
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/useSavedInjWeek.ts, src/components/stats/useSavedInjWeek.test.ts, src/components/stats/viewMode.test.tsx
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/useSavedInjWeek.test.ts, src/components/stats/viewMode.test.tsx
- TDD: required
- 비고: viewMode.test.tsx는 보는 중 [보고] 탭이 저장본을 읽게 되어 `@/lib/storage/injWeeks` 흉내만 더한다.

## TASK-5: 저절로 올리기 — 최근 3달 저장 (원장 · 데스크)
- REQ: REQ-8204
- AC: AC-8204.1, AC-8204.2, AC-8204.3, AC-8204.4, AC-8204.5, AC-8204.6
- Files: src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.test.ts, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/lib/autoUpload/plan.test.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
