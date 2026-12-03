# 작업 분할: 주사치료 현황 저장 묶음 병원마다 고르기 (inj-group)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. SQL 하나(TASK-1, 사용자가 붙여 넣음) · 도우미·확장 변경 없음.

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 (모두 함께, 파일이 겹치지 않음)

- 네 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- TASK-2가 아닌 작업은 TASK-2 파일(`src/types/injWeek.ts`·`src/types/errors.ts`·`src/lib/errors.ts`·`src/lib/storage/injGroup.ts`·`src/lib/storage/stats.ts`·`src/components/stats/report/injWeekSaved.ts`·`src/lib/supabase/viewKey.ts`)의 임시 뼈대를 '공유 약속'과 똑같이 자기 작업 폴더에 만들어 컴파일·시험해도 된다. 뼈대는 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 TASK-2 것이 들어간다.
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).

## TASK-1: 고른 묶음 칸 · 읽기/고르기 함수 SQL
- REQ: REQ-8301
- AC: AC-8301.1, AC-8301.2, AC-8301.3, AC-8301.4, AC-8301.5
- Files: supabase/migrations/20261203200000_auto_upload_inj_group.sql, supabase/autoUploadInjGroup.rls.test.ts
- Tests: supabase/autoUploadInjGroup.rls.test.ts
- TDD: required

## TASK-2: 공용 — 형 · 저장소 · 저장 묶음 고르기 · 오류 번호 · 보는 중 함수 목록
- REQ: REQ-8302
- AC: AC-8302.1, AC-8302.2, AC-8302.3, AC-8302.4, AC-8302.5, AC-8302.6
- Files: src/types/injWeek.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/lib/storage/injGroup.ts, src/lib/storage/injGroup.test.ts, src/lib/storage/stats.ts, src/lib/storage/injWeeks.ts, src/lib/storage/injWeeks.test.ts, src/components/stats/report/injWeekSaved.ts, src/components/stats/report/injWeekSaved.test.ts, src/lib/supabase/viewKey.ts, src/lib/supabase/viewKey.test.ts
- Tests: src/lib/errors.test.ts, src/lib/storage/injGroup.test.ts, src/lib/storage/injWeeks.test.ts, src/components/stats/report/injWeekSaved.test.ts, src/lib/supabase/viewKey.test.ts
- TDD: required
- 비고: stats.ts는 `StorageError` 번호 목록에 `'E-INJ-GROUP-SAVE-FAILED'` 하나만 더한다. injWeekSaved.test.ts는 InjWeekSaved 시험 자료에 grp를 더한다.

## TASK-3: 관리자 보는 의원 카드 '주사 묶음' 고르기
- REQ: REQ-8304
- AC: AC-8304.1, AC-8304.2, AC-8304.3, AC-8304.4
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx
- TDD: required
- 비고: InjWeekSection.test.tsx의 InjWeekSaved 시험 자료에 grp를 더한다.

## TASK-4: 통계 화면 고른 묶음 읽기·넘기기 · 두 저장 길이 저장 묶음으로
- REQ: REQ-8303, REQ-8304
- AC: AC-8303.1, AC-8303.2, AC-8303.3, AC-8304.5
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/useInjGroupPick.ts, src/components/stats/useInjGroupPick.test.ts, src/components/stats/useSavedInjWeek.test.ts, src/components/stats/viewMode.test.tsx, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/useInjGroupPick.test.ts, src/components/stats/useSavedInjWeek.test.ts, src/components/stats/viewMode.test.tsx, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
- 비고: useSavedInjWeek.test.ts는 InjWeekSaved 시험 자료에 grp만, viewMode.test.tsx는 `@/lib/storage/injGroup` 흉내를 더하고 처방 묶음 읽기가 끝나게 하며, 보는 중 카드 입력 `saved`의 정확 비교(`toEqual`)에 `pick`을 더한다. AC-8303.3은 runUpload.test.ts에서 '고른 묶음이 바뀌면 같은 표시로 inj-week 할 일이 생김'을 uploadGroupsOf → uploadPlan으로 본다(plan.ts는 바꾸지 않음).
