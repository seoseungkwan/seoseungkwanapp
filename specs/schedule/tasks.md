# 작업 분할: 일정 탭 (schedule)

> 형식: `## TASK-n: 제목` 아래 `- Phase:`, `- AC:`, `- REQ:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests에 적힌 경로만 고친다. TASK마다 일꾼 하나(각자 git worktree). **같은 Phase의 TASK끼리는 파일이 겹치지 않아 병렬이다.** 다음 Phase는 앞 Phase를 합친 뒤 시작한다.
> MVP 모드: 중간 검토 없이 TASK마다 자기 시험만 돌리고, 마지막 Phase에 전체 검사 → 독립 검토 한 번(재검토는 사용자에게 묻고).
> 화면 글자·자리·모양은 시안(`docs/mockups/schedule/index.html`·`notes.md`, 승인본)과 requirements.md '화면 글자' 그대로다. **폰 전용 모양은 만들지 않는다**(새 화면 코드에 `sm:`·`md:`·`lg:`·`max-md:` 같은 폭 접두사 클래스를 쓰지 않는다). 시험 자료(일정·의원·메일)는 모두 지어낸 값이다. 시험 이름에 AC 번호를 넣는다.
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 1 | TASK-1 | DB: 표 `schedule_events`·함수 `schedule_change`·트리거 SQL + RLS 시험 + ARCHITECTURE |
> | 1 | TASK-2 | 모양·순수 함수(`lib/schedule`)·저장 함수(`lib/storage/schedule.ts`)·그림·시험 자료 + UI_GUIDE 색판 한 줄 |
> | 1 | TASK-3 | 탭 자리·막기: `SCHEDULE_TAB`·탭 띠(예약 다음)·보는 중 숨김 |
> | 2 | TASK-4 | 보기: 도구 줄·월 보기(+N개 더 판)·주·일 보기 |
> | 2 | TASK-5 | 오른쪽 칸(추가·고치기·보기)·반복 확인 창·지우기 확인 창 |
> | 3 | TASK-6 | 묶어 잇기: `ScheduleScreen`·읽기 훅·`/schedule` 페이지·페이지 표 + 마무리 |
>
> - 같은 Phase 파일 겹침 없음: Phase 1 — TASK-1 `supabase/`·`docs/ARCHITECTURE.md`, TASK-2 `src/types/schedule.ts`·`src/lib/schedule/`·`src/lib/storage/schedule*`·`src/components/schedule/icons.tsx`·`docs/UI_GUIDE.md`, TASK-3 `src/components/shell/`의 메뉴·탭 띠·보는 중 주소·시험과 `src/app/(app)/tabFrame.test.tsx`·`layout.test.tsx`. Phase 2 — TASK-4 `src/components/schedule/`의 도구 줄·보기 파일, TASK-5 같은 폴더의 칸·창 파일(이름이 모두 다름)
> - Phase 2의 둘은 서로 부르지 않는다: 둘 다 Phase 1의 `types/schedule`·`lib/schedule`·`icons.tsx`·시험 자료(`schedule.test.data.ts`)만 쓰고, 잇기는 TASK-6이 한다. TASK-5는 저장 함수를 부르지 않고 `onRun(plan)`으로 넘긴다(저장은 TASK-6)
> - 빌려 쓰는 것(모두 고치지 않음 — 지금 시험이 예약·업무일지·자료실 동작을 지킨다): `lib/calendar/layout`의 `layoutDay`, `lib/analytics/dates`, `lib/worklog/notes`의 `privacyProblem`, `components/library/ShortNotice`·`dialogBits`, `components/ui/classes`. `components/calendar`는 import도 하지 않는다(모양만 시안대로 옮김)
> - ADR-069는 명세와 함께 `docs/ADR.md`에 이미 더했다(TASK가 고치지 않음, 다른 갈래가 같은 번호를 먼저 쓰면 합칠 때 번호만 바꾼다)
> - 다른 갈래와 겹칠 수 있는 파일: `docs/ARCHITECTURE.md`, `docs/UI_GUIDE.md`, 탭 띠를 고정한 시험들, `src/app/titles.test.tsx`·`notFound.test.tsx`. 합칠 때 앞 갈래를 먼저 받고 차례·수만 맞춘다
> - **Phase 3 마무리(TASK-6 뒤, 모두 합친 뒤 한 번)**: 전체 검사(`npm test`·`npm run lint`·`npm run build`·tsc, ssk-finish-check — 이 PC에서 원래 나는 실패는 앞 명세 known-failures와 견줌) → 화면 확인(ssk-screen-check: 로그인 없는 하네스, 지어낸 일정, **PC 폭 1440·1024만**, 시안 `?s=month`·`week`·`day`·`more`·`add`·`detail`·`edit`·`repeat`·`repeat-del`·`delete`·`empty`·`saving`·`failed`·`loadfail`·`more1024`와 견줌) → 독립 검토 한 번(코드를 주고 결론은 주지 않음). 고칠 것은 위 TASK의 Files 안에서만, 그 밖이면 명세를 고친 뒤 한다
> - **사용자 단계**: design.md '배포 순서' — (1) 시안 승인 · `/sdd approve schedule` (2) 배포 전 SQL 붙여 넣기 → Claude가 밖에서 확인 (3) 배포. Claude는 실제 Supabase에 붙지 않는다. **배포·합치기는 사용자가 말할 때만**. 도우미·확장 새 판 없음

## TASK-1: DB — 표 `schedule_events`·함수 `schedule_change`·트리거
- Phase: 1
- AC: AC-10101.1, AC-10101.2, AC-10101.3, AC-10101.4, AC-10101.5, AC-10101.6, AC-10101.7, AC-10101.8, AC-10101.9, AC-10101.10
- REQ: REQ-10101
- Files: supabase/migrations/20261206100000_schedule.sql, supabase/schedule.rls.test.ts, docs/ARCHITECTURE.md
- Tests: supabase/schedule.rls.test.ts
- TDD: required — 먼저 `schedule.rls.test.ts`(design.md 2절 '시험': `sunapShare.rls.test.ts`·`contacts.rls.test.ts` 방법, 앞 모든 migration → 이 파일 두 번, 사람 여덟)를 쓰고 파일이 없어 RED를 본다. 시험: 파일 머리 주석·LF·두 번 실행 뒤 같은 모양·표 권한(public·anon 없음, authenticated select·delete·칸 insert·update)·함수 실행 권한(.1), A의 넣기·읽기·고치기·지우기·기본 hospital_id·칸 권한 없는 칸 42501·updated_at(.2), B·데스크·대기·거절·병원 없음·anon 0줄·넣기 거부(.3), 관리자 C 자기 의원은 되고 보는 중은 0줄·42501·P0002·바뀜 없음(.4), 제약 경계 값 들어감/23514(.5), 'one' 빼기·새 한 번짜리 줄(.6), 'future' 첫 회차 지우기·고치기(뺀 날·끝 남김 규칙)·아닌 회차 끊기·새 묶음(.7), 22023(회차 아님 — 매달 1월 31일 묶음의 2월 28일은 회차, 2월 27일은 아님)·P0002·54000·제약 오류 뒤 표 그대로(.8), 5,000줄 한도 54000·다른 의원은 됨·하나 지우면 다시 됨(.9), 앞 정책·함수·칸 권한 그대로 + 새 정책 둘뿐(.10). SQL은 Write 도구로, design.md 2절 그대로(두 번 안전 · RLS → revoke → 필요한 권한만 · 기존 함수 다시 만들지 않음 · 줄 끝 LF · 머리 주석에 REQ-10101·ADR-069·관문). `docs/ARCHITECTURE.md`는 폴더 지도 줄(`components/schedule`·`lib/schedule`)과 DB 표 `schedule_events` 줄만. **실제 Supabase에 붙여 넣지 않는다**

## TASK-2: 모양·순수 함수·저장 함수·그림·시험 자료
- Phase: 1
- AC: AC-10102.1, AC-10102.2, AC-10102.3, AC-10102.4, AC-10102.5, AC-10102.6, AC-10102.7, AC-10102.8, AC-10103.1, AC-10103.2, AC-10103.3, AC-10103.4, AC-10103.5, AC-10103.6, AC-10103.7, AC-10104.1, AC-10104.2, AC-10104.3, AC-10104.4, AC-10105.1, AC-10105.2, AC-10105.3, AC-10105.4, AC-10105.5
- REQ: REQ-10102, REQ-10103, REQ-10104, REQ-10105
- Files: src/types/schedule.ts, src/lib/schedule/expand.ts, src/lib/schedule/expand.test.ts, src/lib/schedule/draft.ts, src/lib/schedule/draft.test.ts, src/lib/schedule/text.ts, src/lib/schedule/text.test.ts, src/lib/schedule/schedule.test.data.ts, src/lib/storage/schedule.ts, src/lib/storage/schedule.test.ts, src/components/schedule/icons.tsx, docs/UI_GUIDE.md
- Tests: src/lib/schedule/expand.test.ts, src/lib/schedule/draft.test.ts, src/lib/schedule/text.test.ts, src/lib/storage/schedule.test.ts
- TDD: required — design.md 3·4·5절 시그니처 그대로. 먼저 쓸 시험: 한 번짜리·여러 날 겹침, 매주(뺀 날·끝 날·시작 전 없음), 매달 1월 31일 → 2월 28일·3월 31일·4월 30일·2028-02-29, 기간 앞에서 시작한 여러 날 회차, `byDay` 차례, `weekLanes` 줄·잘림·`more`, `timedPlaces`(expand.test — 소스 글자에 React·supabase·`lib/storage`·fetch·저장소·console 없음 .8), 기본 시작(10:40 → 11:00·23:10 → 23:00·다른 날 09:00)·`addDay`·`blankDraft`·`draftOf`·`parseTime` 표·`setStart`/`setEnd`·`setDates`(길이·31일·하루 종일)·`draftProblems`(개인정보 모양은 지어낸 번호)·`savePlan`/`deletePlan` 모든 경우와 `ask`·알림 글·`toFields`·`koreaNow`(draft.test), 기간·기간 글(달·해 걸침)·옮기기·날짜 글·범위·길이·`hm(1440)`·반복 글·도움 글·`과`/`와` 일곱 요일·지우기 줄·색 이름·`colorVars`·색 여섯이 `CAL_COLORS` 안(text.test), 가짜 supabase client로 select 칸·or 거르기·1,000줄 나눠 읽기·틀린 줄 버림·insert/update 몸통 열쇠 아홉·rpc 이름과 인자·delete eq·`'blocked'`(네트워크 안 부름)·오류 종류 셋(status 0·`navigator.onLine`·54000)·오류에 Supabase 글 없음(storage.test). 시험 자료는 시안 BASE 일정을 옮긴 지어낸 팀장 일정(오늘 2026-12-07 10:40). `icons.tsx`는 시안 `ICON`의 left·right·plus·close·check·tick(aria-hidden). `docs/UI_GUIDE.md`는 '예약 색판' 절에 "일정 탭(`components/schedule`)도 여섯 색(공작·세이지·바나나·토마토·포도·흑연)을 인라인 색 변수로 쓴다" 한 줄만

## TASK-3: 탭 자리·막기 — `SCHEDULE_TAB`·탭 띠·보는 중 숨김
- Phase: 1
- AC: AC-10111.1, AC-10111.2, AC-10111.3, AC-10111.4
- REQ: REQ-10111
- Files: src/components/shell/menu.ts, src/components/shell/TabBar.tsx, src/components/shell/viewPaths.ts, src/components/shell/scheduleTab.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/viewPaths.test.ts, src/components/shell/tabAccess.test.ts, src/components/shell/DeskGate.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx
- Tests: src/components/shell/scheduleTab.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/viewShell.test.tsx, src/components/shell/viewPaths.test.ts, src/components/shell/tabAccess.test.ts, src/components/shell/DeskGate.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx
- TDD: required — design.md 7절. 먼저 `scheduleTab.test.tsx`를 쓰고 RED를 본다: `SCHEDULE_TAB` 모양·MENU 등 여섯 목록 밖·`currentMenuLabel`(`/schedule`·`/schedule/x` → 일정, `/schedules`·`/staff/schedule` 아님)·`isDeskPath` 거짓·`adminOnlyTabs` 그대로(.1), 원장·관리자 탭 띠 = 주요 여덟 + 일정 + 공지사항, `/schedule`에서 aria-current, 관리자만 보는 탭 숨김이 있어도 일정 남음, [더보기] 판 수 그대로(.2), 데스크 탭 띠 넷 그대로·`/schedule`은 DeskGate 막힌 화면(.3), 보는 중 `VIEW_HIDDEN_TABS` 끝 `/schedule`·탭 띠에 예약·일정 없음·ViewGate가 `/dashboard`로·본문 안 그림(.4). 그다음 탭 띠 차례를 고정한 지금 시험(공지사항이 예약 바로 다음이라고 적은 곳 등)을 새 차례로 맞추고 그 자리에 `schedule AC-10111.2·.4` 주석을 단다 — 앞 AC의 다른 뜻은 바꾸지 않는다. `AppShell.tsx`·`ViewGate.tsx`·`DeskGate.tsx`·`MoreMenu.tsx`·`gate.ts`는 고치지 않는다

## TASK-4: 보기 — 도구 줄·월 보기·주·일 보기
- Phase: 2
- AC: AC-10106.2, AC-10107.1, AC-10107.2, AC-10107.3, AC-10107.4, AC-10107.5, AC-10108.1, AC-10108.2, AC-10108.3, AC-10108.4, AC-10108.5, AC-10108.6
- REQ: REQ-10106, REQ-10107, REQ-10108
- Files: src/components/schedule/ScheduleToolbar.tsx, src/components/schedule/ScheduleToolbar.test.tsx, src/components/schedule/MonthView.tsx, src/components/schedule/MonthView.test.tsx, src/components/schedule/MorePopover.tsx, src/components/schedule/TimeView.tsx, src/components/schedule/TimeView.test.tsx, src/components/schedule/items.tsx
- Tests: src/components/schedule/ScheduleToolbar.test.tsx, src/components/schedule/MonthView.test.tsx, src/components/schedule/TimeView.test.tsx
- TDD: required — design.md 6절 props 그대로, requirements.md '화면 글자'. **시안을 열어 `?s=month`·`week`·`day`·`more`·`add`·`empty`와 견준다.** 자료는 TASK-2 `schedule.test.data.ts` + `occurrences`. 먼저 쓸 시험: 도구 줄 차례·글자·화면 읽기 이름·aria-pressed·콜백(ScheduleToolbar.test, AC-10106.2), 12월 다섯 줄·머리·옅은 숫자·오늘 aria-current·시간 줄/막대 모양과 말풍선·3줄 + `+2개 더`·판 열기/닫기(Esc·밖 누름·[닫기])·판 단추 둘·숫자/빈 곳 콜백·빈 달 카드(MonthView.test), 7열/1열·머리 글·`일정 n`·하루 종일 막대와 범위 글·`+ 하루 종일` 콜백·시간 표 칸 위치(top·height = 분)·겹침 나란히·주/일 칸 글 차이·지금 선(오늘만)·빈 시간 누름 30분 칸(`onAdd(day, 840)`)·draft 점선 글·빈 주 카드·처음 08:00 스크롤(TimeView.test). 색은 `colorVars` 인라인, 그림은 `icons.tsx`. 판 감싸개 `overflow-x: auto`·최소 폭 900px, 폭 접두사 클래스 없음

## TASK-5: 오른쪽 칸·확인 창 — 추가·고치기·보기·반복·지우기
- Phase: 2
- AC: AC-10109.1, AC-10109.2, AC-10109.3, AC-10109.4, AC-10109.5, AC-10109.6, AC-10109.7, AC-10109.8, AC-10110.1, AC-10110.2, AC-10110.3
- REQ: REQ-10109, REQ-10110
- Files: src/components/schedule/EventDrawer.tsx, src/components/schedule/EventDrawer.test.tsx, src/components/schedule/EventForm.tsx, src/components/schedule/EventForm.test.tsx, src/components/schedule/EventDetail.tsx, src/components/schedule/RepeatDialog.tsx, src/components/schedule/RepeatDialog.test.tsx, src/components/schedule/DeleteDialog.tsx, src/components/schedule/DeleteDialog.test.tsx
- Tests: src/components/schedule/EventDrawer.test.tsx, src/components/schedule/EventForm.test.tsx, src/components/schedule/RepeatDialog.test.tsx, src/components/schedule/DeleteDialog.test.tsx
- TDD: required — design.md 6절 props 그대로, requirements.md '화면 글자'. **시안을 열어 `?s=add`·`detail`·`edit`·`repeat`·`repeat-del`·`delete`·`saving`·`failed`와 견준다.** 먼저 쓸 시험: 칸 글자·자리표시·50/500자·날짜 바꿈(길이·여러 날 → 하루 종일 잠김과 도움 글)·시간 칸 떠날 때 읽기(1430·오류 세 글·aria-invalid·시작 옮기면 끝도)·반복 도움 글·색 이름·[저장] 잠김과 `제목을 적으면 저장할 수 있어요`·개인정보 칸 아래 글(EventForm.test), 칸 열림 초점·보기 칸 글·[고치기] → 고치기 칸·반복 안내 줄·[저장] → `onRun` 계획(add·update)·반복이면 반복 창 → 고른 범위 change·`저장하는 중…`과 잠김·바쁠 때 Esc/뒤 흐림에 안 닫힘·실패 종류별 빨간 글과 값 그대로·확인 창 떠 있을 때 Esc는 창만·[지우기] 반복 아님 → 지우기 창 → delete·반복 → 반복 창 지울 때 글 → change null(EventDrawer.test), 반복 창 두 글·처음 '이 일정만'·`과`/`와`·[취소]·실패 글(RepeatDialog.test), 지우기 창 글·초점 [취소]·실패 글(DeleteDialog.test). `onRun`은 흉내(약속을 늦게 풀어 바쁜 모양 확인). 창 조각은 `components/library/dialogBits`, 폭 접두사 클래스 없음

## TASK-6: 묶어 잇기 — 화면·읽기 훅·`/schedule` 페이지 + 마무리
- Phase: 3
- AC: AC-10106.1, AC-10106.2, AC-10106.3, AC-10106.4, AC-10106.5, AC-10111.5
- REQ: REQ-10106, REQ-10111
- Files: src/components/schedule/ScheduleScreen.tsx, src/components/schedule/ScheduleScreen.test.tsx, src/components/schedule/useSchedule.ts, src/components/schedule/source.test.ts, src/app/(app)/schedule/page.tsx, src/app/(app)/schedule/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx
- Tests: src/components/schedule/ScheduleScreen.test.tsx, src/components/schedule/source.test.ts, src/app/(app)/schedule/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx
- TDD: required — design.md 1·6절. `@/lib/storage/schedule`과 `@/lib/supabase/client`를 흉내 내고 시계는 가짜(2026-12-07 10:40 KST). 먼저 쓸 시험: 처음 월 보기·`data-wide-page`·도구 줄(.1), [주]·[일]·[오늘]·화살표로 보기·기간이 바뀌고 그 기간으로 다시 읽음(.2), 열 때·기간 바뀔 때·저장 뒤·`visibilitychange` 때 읽기·늦게 온 앞 답 버림·읽는 동안 앞 그림 유지(.3), 읽기 실패 글·[다시 불러오기] → 다시 읽기·알림 없음(.4), 빈 칸 → 추가 칸(기본 시작)·저장 → `addSchedule` → 칸 닫힘·다시 읽기·`일정을 저장했어요.`, 반복 '이 일정만' 고치기 → `changeSchedule` 인자·알림, 지우기 → `deleteSchedule`·알림, 주 보기에서 추가 칸이 열리면 draft 점선, 오류 종류 → 칸의 글(ScheduleScreen.test), `src/components/schedule/` 모든 소스에 폭 접두사 클래스 없음·`components/calendar` import 없음·console·브라우저 저장소 없음(source.test, .5), metadata.title `일정`·`ScheduleScreen` 그림(page.test), 앱 페이지 표에 `/schedule`(`일정`)·MENU 밖 주소 수(titles.test), 라우트 표에 `/schedule` 한 줄(notFound.test) — 이 셋이 AC-10111.5. 다 되면 위 'Phase 3 마무리'를 한다
