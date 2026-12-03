# 작업 분할: 다른 병원 통계 통째 보기 (stats-snapshot)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. SQL 둘(TASK-1·TASK-5, 사용자가 붙여 넣음, 1 → 5 차례) · 도우미·확장 변경 없음.

Phase 1 — TASK-1 ∥ TASK-2 ∥ TASK-3 ∥ TASK-4 ∥ TASK-5 (모두 함께, 파일이 겹치지 않음)

- 다섯 작업은 design.md '공유 약속'의 이름·형·함수 모양을 글자 그대로 따른다.
- TASK-2가 아닌 작업은 TASK-2 파일(`src/types/snapshot.ts`·`src/types/db.ts`·`src/lib/payload/validate.ts`·`src/lib/snapshot/keys.ts`·`src/lib/storage/snapshots.ts`·`src/components/stats/snapshot/spans.ts`·`forSave.ts`·`compose.ts`)의 임시 뼈대를 '공유 약속'과 똑같이 자기 작업 폴더에 만들어 컴파일·시험해도 되지만 커밋하지 않는다(합칠 때 TASK-2 것이 이긴다). TASK-4는 TASK-5의 `CalSlotRow.mark`를 쓰지 않는다.
- 합친 뒤 전체 시험을 한 번 돌린다(뼈대와 실제가 다르면 거기서 잡힌다).
- 같은 때 만드는 rx-month-once(폴더 seoseungkwanapp-rxonce)와 겹치는 파일: `validate.ts`(TASK-2는 파일 끝 새 묶음만), `plan.ts`·`runUpload.ts`(TASK-3는 새 할 일 종류와 그 가지만, 시험은 새 파일), `types/db.ts`(새 형 하나). 지금 함수 안을 고치지 않는다.

## TASK-1: 저장 표 · 데스크 함수 · 데스크 만든 줄 읽기 SQL
- REQ: REQ-4201
- AC: AC-4201.1, AC-4201.2, AC-4201.3, AC-4201.4, AC-4201.5, AC-4201.6, AC-4201.7
- Files: supabase/migrations/20261204000000_stats_snapshots.sql, supabase/statsSnapshots.rls.test.ts
- Tests: supabase/statsSnapshots.rls.test.ts
- TDD: required

## TASK-2: 공용 — 형 · 기간 열쇠 · 저장본 검사 · 저장소 · 저장 줄 · 읽은 줄 합치기 · 기록
- REQ: REQ-4202
- AC: AC-4202.1, AC-4202.2, AC-4202.3, AC-4202.4, AC-4202.5, AC-4202.6, AC-4202.7, AC-4202.8, AC-4202.9
- Files: src/types/snapshot.ts, src/types/db.ts, src/types/clinicReport.ts, src/lib/payload/validate.ts, src/lib/payload/validateSnapshot.test.ts, src/lib/snapshot/keys.ts, src/lib/snapshot/keys.test.ts, src/lib/storage/snapshots.ts, src/lib/storage/snapshots.test.ts, src/components/stats/snapshot/spans.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/snapshot/forSave.ts, src/components/stats/snapshot/forSave.test.ts, src/components/stats/snapshot/compose.ts, src/components/stats/snapshot/compose.test.ts, docs/ADR.md
- Tests: src/lib/payload/validateSnapshot.test.ts, src/lib/snapshot/keys.test.ts, src/lib/storage/snapshots.test.ts, src/components/stats/snapshot/spans.test.ts, src/components/stats/snapshot/forSave.test.ts, src/components/stats/snapshot/compose.test.ts
- TDD: required
- 비고: docs/ADR.md에 ADR-061을 더하고 ADR-032·046·047·048 끝에 '바뀜(ADR-061)' 한 줄씩(design.md '기록'). `src/types/clinicReport.ts`는 머리 주석만 고친다. 지금 `src/lib/payload/validate.test.ts`는 고치지 않는다(새 시험 파일).

## TASK-3: 저절로 올리기 — 매일 · 달마다 통째 저장
- REQ: REQ-4203
- AC: AC-4203.1, AC-4203.2, AC-4203.3, AC-4203.4, AC-4203.5, AC-4203.6
- Files: src/lib/autoUpload/plan.ts, src/lib/autoUpload/plan.snapshot.test.ts, src/components/autoUpload/runUpload.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.snapshot.test.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/lib/autoUpload/plan.snapshot.test.ts, src/components/autoUpload/runUpload.snapshot.test.ts, src/components/autoUpload/AutoUpload.snapshot.test.tsx
- TDD: required
- 비고: `AutoUpload.test.tsx`는 새 저장소 모듈을 흉내 내는 `vi.mock` 한 줄이 필요할 때만 고친다. 지금 `plan.test.ts`·`runUpload.test.ts`는 고치지 않는다(UploadAccess 새 칸·PlanInput.snap은 선택이라 지금 시험이 그대로 지난다).

## TASK-4: 보는 의원 화면 — 저장본 읽기 · 상태 줄 · 빈 상자 · 경고 · 보고 문장
- REQ: REQ-4204, REQ-4205
- AC: AC-4204.1, AC-4204.2, AC-4204.3, AC-4204.4, AC-4204.5, AC-4204.6, AC-4205.1, AC-4205.2, AC-4205.3
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/useSavedSnapshot.ts, src/components/stats/useSavedSnapshot.test.ts, src/components/stats/viewMode.test.tsx, src/components/stats/tabs/statsTabs.ts, src/components/stats/tabs/statsTabs.snapshot.test.ts, src/components/stats/tabs/StatusLine.tsx, src/components/stats/sections/BitEmpty.tsx, src/components/stats/sections/BitEmpty.test.tsx, src/components/stats/sections/ReportSection.tsx, src/components/stats/sections/ReportSection.test.tsx, src/components/stats/snapshot/viewTexts.ts, src/components/stats/snapshot/SnapshotCheckCard.tsx, src/components/stats/snapshot/SnapshotCheckCard.test.tsx
- Tests: src/components/stats/useSavedSnapshot.test.ts, src/components/stats/viewMode.test.tsx, src/components/stats/tabs/statsTabs.snapshot.test.ts, src/components/stats/sections/BitEmpty.test.tsx, src/components/stats/sections/ReportSection.test.tsx, src/components/stats/snapshot/SnapshotCheckCard.test.tsx
- TDD: required
- 비고: StatsScreen 53줄 주석을 고친다(design.md §4). `StatusLine.tsx`는 경고 카드가 같은 반달 그림을 쓰도록 `ToneIcon`을 내보내기만 한다(그리는 것은 그대로). `viewMode.test.tsx`에는 `vi.mock('@/lib/storage/snapshots', …)`를 더하고, 보는 중 비트 칸 글('비트 PC에서 불러오면 보여요' 등)을 기대하던 시험은 새 상자 글로 고친다. 그 파일의 보는 중 예약 시험 셋(AC-8008.2)은 TASK-5와 상관없게만 고친다(TASK-5가 보는 중 `calendar_slots`·`calendar_allday` 읽기를 더한다): 347줄 시험의 readAdminRows 부름 목록은 'calendar_counts' 부름만 골라 `[['calendar_counts', [보는 의원], 12달 첫날, 오늘]]`와 견주고, 372~381줄 '[다시 읽기]' 시험은 실패를 'calendar_counts' 부름에만 걸고(종류를 보는 mockImplementation) 'calendar_counts' 부름만 세어 2번인지 보며, "'다시 예약' 칸·그 설명과 '예약 빈자리' 칸을 그리지 않고" 시험은 지운다(새 동작은 TASK-5의 `viewMode.calendar.test.tsx`가 본다). 화면 글자는 시안 그대로이고 `viewTexts.ts` 한 곳에 둔다. 다 만든 뒤 시안과 같은 상태(q30·stale·none·custom·old·fail·check·report)를 화면 확인 도구로 PC 너비만 찍어 시안과 견준다.

## TASK-5: 예약 탭 다시 예약 · 예약 빈자리 — 관리자 숫자 칸
- REQ: REQ-4206
- AC: AC-4206.1, AC-4206.2, AC-4206.3, AC-4206.4, AC-4206.5, AC-4206.6
- Files: supabase/migrations/20261204010000_admin_calendar_slots.sql, supabase/adminCalendarSlots.rls.test.ts, src/types/calendar.ts, src/lib/calendar/rebook.ts, src/lib/calendar/rebook.test.ts, src/lib/storage/adminRows.ts, src/lib/storage/adminRows.test.ts, src/lib/supabase/viewKey.ts, src/lib/supabase/viewKey.test.ts, src/components/stats/calendarCounts.ts, src/components/stats/calendarCounts.test.ts, src/components/stats/useStatsCalendar.ts, src/components/stats/useStatsCalendar.test.ts, src/components/stats/sections/CalendarSection.tsx, src/components/stats/sections/CalendarSection.test.tsx, src/components/stats/viewMode.calendar.test.tsx
- Tests: supabase/adminCalendarSlots.rls.test.ts, src/lib/calendar/rebook.test.ts, src/lib/storage/adminRows.test.ts, src/lib/supabase/viewKey.test.ts, src/components/stats/calendarCounts.test.ts, src/components/stats/useStatsCalendar.test.ts, src/components/stats/sections/CalendarSection.test.tsx, src/components/stats/viewMode.calendar.test.tsx
- TDD: required
- 비고: `adminRows.test.ts`의 종류 수 20 → 21. 보는 중 통계 화면 전체로 본 예약 칸(AC-4206.5·4206.6)은 새 파일 `viewMode.calendar.test.tsx`(viewMode.test.tsx의 준비 코드를 옮겨 씀)에 두고 `viewMode.test.tsx`는 고치지 않는다(TASK-4 몫). SQL은 TASK-1 다음에 붙여 넣는다(서로 기대지 않지만 안내 차례를 하나로).

## TASK-6: 보는 중 원장님별 진료 카드의 쓰기 자리 숨기기 (합친 뒤 사진 확인에서 더함)
- REQ: REQ-4204
- AC: AC-4204.7
- Files: src/components/stats/sections/DoctorRxSection.tsx, src/components/stats/sections/DoctorRxSection.test.tsx
- Tests: src/components/stats/sections/DoctorRxSection.test.tsx
- TDD: required
- 비고: TASK-1~5를 모두 합친 뒤 한다. `useReadOnly`·`WriteOnly`(`components/shell/viewing`)로 [묶음 고치기]와 `DoctorLineEditor` 자리를 감싼다.
