# 작업 분할: 주차별 치료 현황 (아무 묶음 · 묶음마다 저장 · 1회 신환)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다. SQL 하나(TASK-1, 사용자가 붙여 넣음) · 도우미·확장 변경 없음.

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 ∥ TASK-5 ∥ TASK-6 ∥ TASK-7 ∥ TASK-8 ∥ TASK-9 (모두 함께, 파일이 겹치지 않음)
Phase 2 — TASK-10 (Phase 1을 모두 합친 뒤, 기능 폴더에서)
Phase 3 — TASK-11 (두 기능을 합친 갈래 feat-stats-1204에서, 최종 검토 고침)

- 모든 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- 자기 Files가 아닌 공유 약속 파일(`src/types/injWeek.ts`·`src/components/stats/report/injWeekSaved.ts` 등)은 그 작업 폴더에서 공유 약속과 **글자 그대로 같은** 임시 뼈대로 고쳐 컴파일·시험해도 된다. 뼈대는 커밋하지 않는다(커밋 전 `git status`에 자기 Files만 남긴다). 합치면 주인 작업의 것이 들어간다.
- 같은 때 rx-once-doctor가 `plan.ts`·`runUpload.ts`·`StatsScreen.tsx`·`validate.ts`를 고친다. 이 작업들은 inj 길·inj 검사 줄만 작게 고치고 다른 줄은 손대지 않는다.
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).

## TASK-1: 저장본 표 열쇠 (hospital_id, month, grp) · 데스크 함수 둘 SQL
- REQ: REQ-1902
- AC: AC-1902.1, AC-1902.2, AC-1902.3, AC-1902.4, AC-1902.5, AC-1902.6
- Files: supabase/migrations/20261204100000_stats_inj_weeks_grp.sql, supabase/statsInjWeeksGrp.rls.test.ts
- Tests: supabase/statsInjWeeksGrp.rls.test.ts
- TDD: required
- 비고: `supabase/statsInjWeeks.rls.test.ts` 꼴(PGlite · 사슬 = 이 파일보다 앞 이름 전부 → 이 파일 → 이 파일). 옛 시험 파일은 고치지 않는다(사슬이 자기 파일 앞까지).

## TASK-2: 형 · Worker 1회 신환 셈
- REQ: REQ-1903
- AC: AC-1903.1, AC-1903.2, AC-1903.3
- Files: src/types/injWeek.ts, src/lib/analytics/injWeek.ts, src/lib/analytics/injWeek.test.ts, src/workers/stats/jobs.test.ts
- Tests: src/lib/analytics/injWeek.test.ts, src/workers/stats/jobs.test.ts
- TDD: required
- 비고: types는 공유 약속 그대로(`InjCell.once?` 더함 · `InjWeekPick` 지움 · `InjWeekSavedView.chosen?`로 `pick` 바꿈). `injWeek.test.ts`·`jobs.test.ts`의 칸 정확 비교(`toEqual`)에 `once`를 더한다(jobs.test.ts는 inj-week 칸 기대값만 고친다).

## TASK-3: 저장본 몸 검사에 once
- REQ: REQ-1903
- AC: AC-1903.4
- Files: src/lib/payload/validate.ts, src/lib/payload/validate.injOnce.test.ts
- Tests: src/lib/payload/validate.injOnce.test.ts
- TDD: required
- 비고: `injCellOf`만 고친다. `validate.test.ts`는 고치지 않는다(새 시험은 새 파일).

## TASK-4: 종이 글자 '치료' · 1장 1회 신환 · 2장 '1회 신환 환자'
- REQ: REQ-1901, REQ-1904, REQ-1905
- AC: AC-1901.2, AC-1901.3, AC-1901.4, AC-1904.1, AC-1904.2, AC-1904.3, AC-1904.4, AC-1904.5, AC-1905.1, AC-1905.2, AC-1905.3, AC-1905.4, AC-1905.5
- Files: src/components/stats/report/injWeekText.ts, src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekPaper.tsx, src/components/stats/report/InjWeekPaper.test.tsx
- Tests: src/components/stats/report/injWeekText.test.ts, src/components/stats/report/InjWeekPaper.test.tsx
- TDD: required
- 비고: 지금 시험 가운데 바뀌는 글로 깨지는 것 — `injWeekText.test.ts`(칸 이름 열둘·요약 칸 여섯·제목·꼬리표·총평·그래프 이름·계산 줄 둘·진료비 칸 글, 88·101·163~164·590줄 근처 등)와 `InjWeekPaper.test.tsx`(84·88줄 근처 제목·꼬리표, 요약 칸 수, 진료비 칸 글) — 를 새 글로 고친다. AC-1901.4는 종이 글 전체에서 본다.

## TASK-5: 저장소 conflict 열쇠 · 다른 묶음 목록
- REQ: REQ-1906
- AC: AC-1906.1, AC-1906.2
- Files: src/lib/storage/injWeeks.ts, src/lib/storage/injWeeks.test.ts, src/components/stats/report/injWeekSaved.ts, src/components/stats/report/injWeekSaved.test.ts
- Tests: src/lib/storage/injWeeks.test.ts, src/components/stats/report/injWeekSaved.test.ts
- TDD: required
- 비고: `injWeeks.test.ts`의 `onConflict 'hospital_id,month'`·읽기 차례 기대값을 고친다. `savedAsk`는 동작을 바꾸지 않고 주석만(부르는 쪽이 한 묶음 줄만).

## TASK-6: 카드 — '치료' 글 · 저장본 아무 묶음 고르기 · 아직 저장 안 된 묶음 상자
- REQ: REQ-1901, REQ-1907
- AC: AC-1901.1, AC-1907.1, AC-1907.2, AC-1907.3, AC-1907.4, AC-1907.5, AC-1907.6
- Files: src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx
- TDD: required
- 비고: 깨지는 지금 시험 — `TITLE`(18줄)·`NO_GROUP_TEXT`(26줄)·`EMPTY_TITLE`(451줄)·`PICK_TITLE`(643줄) 상수, label `주사 묶음` 찾기, 종이 글('주사' 글), inj-save AC-8205.3(누를 수 없는 묶음 칸)·inj-group AC-8304.1~8304.4(`pick`) 시험 — 는 이 명세 AC로 고쳐 쓰거나 지운다. 저장본 시험 자료(`InjWeekSaved`)는 grp와 같은 열쇠의 묶음을 `groups`에 넣는다. 종이 글(TASK-4 몫)은 이 작업 시험에서 단언하지 않는다 — 이 폴더의 종이는 아직 옛 글이다. 카드+종이 전체에 '주사'가 없음(AC-1901.4)은 합친 뒤 TASK-10이 본다.

## TASK-7: 통계 화면 — 저장본 카드에 처음 묶음(chosen) 넘기기
- REQ: REQ-1908
- AC: AC-1908.1, AC-1908.2, AC-1908.3
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/useInjGroupPick.ts, src/components/stats/useInjGroupPick.test.ts, src/components/stats/viewMode.test.tsx
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/useInjGroupPick.test.ts, src/components/stats/viewMode.test.tsx
- TDD: required
- 비고: `StatsScreen.test.tsx`의 `INJ` 상수(5397줄)는 **그대로 둔다**(카드 제목은 TASK-6 몫이라 이 폴더에선 아직 옛 글 — 합친 뒤 TASK-10이 바꾼다). 저장본 카드가 그 병원 길에서도 고른 묶음·처방 묶음 읽기를 기다리므로 그 흉내를 맞춘다. `viewMode.test.tsx`는 카드 입력 `saved` 정확 비교의 `pick` → `chosen`(그 병원도 `chosen: null`)과 AC-8304.5 시험을 AC-1908.2로 고쳐 쓴다. `useInjGroupPick.test.ts`는 새 모양(choose 없음)으로 고쳐 쓴다. `saveTabInjWeeks`는 바꾸지 않는다(AC-1908.3은 묶음 둘 시험만 더함).

## TASK-8: 저절로 올리기 — 묶음마다 할 달 · 묶음 차례로 저장
- REQ: REQ-1906
- AC: AC-1906.3, AC-1906.4, AC-1906.5
- Files: src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.test.ts, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/lib/autoUpload/plan.test.ts, src/components/autoUpload/runUpload.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
- 비고: `plan.test.ts`의 inj-week 할 일 기대값(`INJ_TASK` 등)에 `jobs`를 더하고, AC-8204.1(묶음 열쇠가 다르면 할 일)은 (달, 열쇠) 표시 규칙으로 그대로 지나가는지 본다. `runUpload.test.ts`의 `uploadGroupsOf` 정확 비교(715~718·977줄 근처)에 `injOthers`, inj-week 실행 시험의 묻기·저장 모양을 고친다. `AutoUpload.tsx`는 바꾸지 않는다. `AutoUpload.test.tsx`는 깨지는 것만 고친다.

## TASK-9: 문서 — ADR-064 · ADR-059/060 바뀜 · UI 안내
- REQ: REQ-1909
- AC: AC-1909.1
- Files: docs/ADR.md, docs/UI_GUIDE.md, src/treatWeekDocs.test.ts
- Tests: src/treatWeekDocs.test.ts
- TDD: required
- 비고: 문서를 글자로 읽는 시험(`src/revisitDocs.test.ts`와 같은 틀)을 먼저 써서 RED를 본 뒤 문서를 고친다. ADR-064 절이 있고 그 안에 열쇠 (hospital_id, month, grp)·묶음마다 최근 3달·통계 탭 저장 묶음 13달·저장본 카드 고르기가 서버에 쓰지 않음이 적혀 있는지 본다. ADR 번호 062·063은 다른 갈래(sunap-share 등)가 쓴다.

## TASK-10: 합친 뒤 — 카드·종이 '주사' 없음 · 통계 화면 INJ 글
- REQ: REQ-1901
- AC: AC-1901.4
- Files: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: exempt
- 비고: Phase 1을 모두 합친 기능 폴더에서만 한다. 구현은 바뀌지 않고 시험만 고친다(합친 코드가 이미 새 글이라 RED를 낼 단계가 없어 exempt). `StatsScreen.test.tsx`의 `INJ` 상수를 `'주차별 치료 현황'`으로 바꾸고, `InjWeekSection.test.tsx`에 AC-1901.4 시험(묶음 이름에 '주사'가 없는 자료로 비트 불러옴 · 저장본 · 묶음 없음 · 저장본 없음 · 아직 저장 안 된 묶음마다 카드 textContent에 '주사'가 없다 — 진짜 InjWeekPaper·injWeekText를 그린다)을 더한다.

## TASK-11: 검토 고침 — 저장본 길 처방 묶음 읽기 실패면 오류 카드 + [다시 읽기]
- REQ: REQ-1907, REQ-1908
- AC: AC-1907.7, AC-1908.4
- Files: src/types/injWeek.ts, src/components/stats/report/InjWeekSection.tsx, src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx
- Tests: src/components/stats/report/InjWeekSection.test.tsx, src/components/stats/StatsScreen.test.tsx
- TDD: required
- 비고: design.md 12절 그대로. StatsScreen.test는 처방 묶음 읽기를 실패로 흉내 내 저장본 카드에 오류 카드·[다시 읽기]가 있고 '처방 묶음이 없어요'가 없으며, 누르면 다시 읽고 성공하면 저장본 표가 나오는지 본다(관리자 보는 의원·그 병원 둘 다).

