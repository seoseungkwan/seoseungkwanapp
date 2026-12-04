# 작업 분할: 신환 따라가기 (그 달 신환 → 다음 달 말일까지)

> 2026-12-04 기간을 다음 달 말일까지로 고침(사용자). TASK-1·2·4·6은 이미 커밋된 것 위에 고친 AC로 다시 RED → GREEN 한다. TASK-3·5·7·8은 그대로.

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다. 웹만(SQL·도우미·확장 없음).

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 ∥ TASK-5 (셈·검사·저장소·저절로 올리기, 파일이 겹치지 않음 — treat-rate 화면 코드와도 안 겹쳐 바로 시작)
Phase 2 — TASK-6 ∥ TASK-7 (Phase 1을 합치고 **treat-rate TASK-1~4가 이 갈래에 합쳐진 뒤**. TASK-7은 TASK-6의 `InjCohortView`를 공유 약속 글자 그대로 임시 뼈대로 써도 됨)
Phase 3 — TASK-8 (TASK-6·7 합친 뒤)

- 모든 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- 자기 Files가 아닌 공유 약속 파일(`src/types/injWeek.ts` 등)은 그 작업 폴더에서 공유 약속과 **글자 그대로 같은** 임시 뼈대로 고쳐 컴파일·시험해도 된다. 뼈대는 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다).
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).

## TASK-1: 형 · Worker 신환 따라가기 셈
- REQ: REQ-2571
- AC: AC-2571.1, AC-2571.2, AC-2571.3, AC-2571.4, AC-2571.5, AC-2571.6
- Files: src/types/injWeek.ts, src/lib/analytics/injWeekMore.ts, src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.test.ts
- Tests: src/lib/analytics/injWeekMore.test.ts, src/workers/stats/jobs.test.ts
- TDD: required
- 비고: types는 공유 약속 그대로(`InjCohortCell`·`InjCohort` 더함, `InjWeekPage.cohort?`). `injWeekMore.test.ts`의 AC-8401.10 시험(답 열쇠 목록 · 날짜 모양 없음)은 `cohort` 열쇠들을 더하고 날짜는 `cohort.to`·`cohort.last`만 있게 고친다. `jobs.ts`는 바꾸지 않는다.

## TASK-2: 저장본 몸 검사에 cohort
- REQ: REQ-2572
- AC: AC-2572.1, AC-2572.2
- Files: src/lib/payload/validate.ts, src/lib/payload/validate.injCohort.test.ts
- Tests: src/lib/payload/validate.injCohort.test.ts
- TDD: required
- 비고: `validateInjWeekSave`와 새 `injCohortOf`·`injCohortCellOf`만. `validate.test.ts`·`validate.injOnce.test.ts`는 고치지 않는다(새 시험은 새 파일).

## TASK-3: 저장소 — 읽은 장에 cohort 싣기
- REQ: REQ-2572
- AC: AC-2572.3
- Files: src/lib/storage/injWeeks.ts, src/lib/storage/injWeeks.test.ts
- Tests: src/lib/storage/injWeeks.test.ts
- TDD: required
- 비고: `savedOf`만 고친다. 보내기·표시 읽기는 그대로(시험만 더함).

## TASK-4: 할 일 짜기 — all이면 세 달 × 열쇠 모두
- REQ: REQ-2573
- AC: AC-2573.1
- Files: src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.test.ts
- Tests: src/lib/autoUpload/plan.test.ts
- TDD: required
- 비고: 순수 함수 그대로(저장소 없음). `PlanInput.inj.all`과 "바로 다음 달 표시가 모자라면" 규칙(design.md 4절)을 더한다. 이 규칙으로 바뀌는 지금 inj-week 기대값만 고친다.

## TASK-5: 한 번 채우기 표시 — 브라우저 저장소 · runUpload 넘기기
- REQ: REQ-2573
- AC: AC-2573.2, AC-2573.3
- Files: src/components/autoUpload/cohortFill.ts, src/components/autoUpload/cohortFill.test.ts, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/autoUpload/cohortFill.test.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
- 비고: `plan.ts`의 `inj.all`은 공유 약속 그대로 임시 뼈대로 써도 된다. `AutoUpload.test.tsx`는 세션 흉내(`auth.getSession`)와 `injFill`을 넘기는지 보는 시험을 더하고 깨지는 기대값만 고친다. `runUpload.snapshot.test.ts`·`AutoUpload.snapshot.test.tsx`는 깨지지 않아야 한다(고치지 않음).

## TASK-6: 신환 따라가기 보기 injCohort
- REQ: REQ-2574
- AC: AC-2574.1, AC-2574.2, AC-2574.3, AC-2574.4, AC-2574.5, AC-2574.6
- Files: src/components/stats/report/injCohort.ts, src/components/stats/report/injCohort.test.ts
- Tests: src/components/stats/report/injCohort.test.ts
- TDD: required
- 비고: treat-rate의 `injMonthRange`·`injBandRight`·`injPct`·`injColorOf`(injWeekText.ts)를 쓴다 — treat-rate가 합쳐진 뒤에 한다.

## TASK-7: 신환 따라가기 절 그리기 · 함께 담기 · 장 수
- REQ: REQ-2575
- AC: AC-2575.1, AC-2575.2, AC-2575.3, AC-2575.4
- Files: src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjRatePaper.cohort.test.tsx, src/components/stats/report/InjRatePaper.test.tsx, src/components/stats/report/InjWeekPaper.split.test.tsx, src/components/stats/report/InjWeekPaper.test.tsx
- Tests: src/components/stats/report/InjRatePaper.cohort.test.tsx, src/components/stats/report/InjRatePaper.test.tsx, src/components/stats/report/InjWeekPaper.split.test.tsx, src/components/stats/report/InjWeekPaper.test.tsx
- TDD: required
- 비고: treat-rate의 `InjRatePaper`에 `cohort`(꼭 받음)를 더하고 `COHORT_COMBINE_MAX`를 내보낸다. 깨지는 지금 시험 — `InjRatePaper.test.tsx`(treat-rate가 만든 것: `cohort` 넘기기, 다섯 이하면 제목에 ` · 신환 따라가기`), `InjWeekPaper.split.test.tsx`(원장님 아홉 `injSheetCount` 7 → 8과 그 쪽 번호), `InjWeekPaper.test.tsx`(쪽 번호가 바뀌면) — 를 새 값으로 고친다.

## TASK-8: 카드 — InjRatePaper에 cohort 넘기기 · 종이 아래 글
- REQ: REQ-2576
- AC: AC-2576.1, AC-2576.2
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: required
- 비고: `StatsScreen.test.tsx`는 종이 아래 글·장 수 기대가 깨질 때만 고친다(시험 자료 원장님이 다섯 이하면 장 수는 그대로).
