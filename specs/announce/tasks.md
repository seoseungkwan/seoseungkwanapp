# 작업 분할: 공지사항 탭 (announce)

> 형식: `## TASK-n: 제목` 아래 `- Phase:`, `- AC:`, `- REQ:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests에 적힌 경로만 고친다. TASK마다 일꾼 하나(각자 git worktree). **같은 Phase의 TASK끼리는 파일이 겹치지 않아 병렬이다.** Phase 2는 Phase 1을 합친 뒤 시작한다.
> MVP 모드: 중간 검토 없이 TASK마다 자기 시험만 돌리고, 마지막 Phase에 전체 검사 → 독립 검토 한 번(재검토는 사용자에게 묻고).
> 화면 글자·자리·모양은 승인 시안(`docs/mockups/announce/index.html`·`notes.md`)과 requirements.md '화면 글자' 그대로다. **폰 전용 모양은 만들지 않는다**(`max-md:` 같은 폰 폭 클래스를 새 화면 코드에 쓰지 않는다). 시험 자료(글·의원·메일·파일)는 모두 지어낸 값이다.
>
> | Phase | TASK | 하는 일 |
> |---|---|---|
> | 1 | TASK-1 | DB: 표 셋·바구니·함수 여섯 SQL + RLS 시험 + ARCHITECTURE |
> | 1 | TASK-2 | 순수 함수·앱 상태(`lib/announce`) · 저장 함수(`lib/storage/announce.ts`) · E-ANNOUNCE- 여섯 |
> | 1 | TASK-3 | 공용 조각: 오류 카드 `fill` · 보는 중 읽기 함수 둘 · 글 내용·붙은 파일 부품(`components/announce/parts`) |
> | 2 | TASK-4 | 공지사항 화면(목록·글 읽기·읽은 의원·쓰기·지우기) + `/announce` 페이지 |
> | 2 | TASK-5 | 뜨는 창·켜 둔 동안 확인(`components/announce/live`) + 앱 틀에 붙이기 + 로그아웃 때 다음에 보기 지우기 |
> | 2 | TASK-6 | 탭 자리·숫자: `ANNOUNCE_TAB`·탭 띠 끝·`AnnounceBadge` |
> | 3 | (마무리) | 전체 검사 → 화면 확인 → 독립 검토 한 번 |
>
> - 같은 Phase 파일 겹침 없음: Phase 1 — TASK-1 `supabase/`·`docs/ARCHITECTURE.md`, TASK-2 `src/lib/announce/`·`src/lib/storage/announce*`·`src/lib/errors*`·`src/types/errors.ts`, TASK-3 `src/components/common/ErrorCard*`·`src/lib/supabase/viewKey*`·`src/components/announce/parts/`. Phase 2 — TASK-4 `src/components/announce/`의 이름 적은 파일·`src/app/(app)/announce/`·`src/app/titles.test.tsx`·`src/app/notFound.test.tsx`, TASK-5 `src/components/announce/live/`·`AppShell.tsx`·`SignOutButton*`, TASK-6 `src/components/shell/`의 메뉴·탭 띠·숫자·시험과 `src/app/(app)/tabFrame.test.tsx`·`layout.test.tsx`
> - Phase 2의 셋은 서로 부르지 않는다: 셋 다 Phase 1의 `lib/announce`·`lib/storage/announce`·`parts`만 쓴다. TASK-6의 숫자는 `announceLive`만 읽고(값을 넣는 쪽은 TASK-5), TASK-5는 앱 틀 시험을 새 파일(`live/mount.test.tsx`)에 둔다
> - ADR-065·066은 명세와 함께 `docs/ADR.md`에 이미 더했다(TASK가 고치지 않음, 다른 갈래가 같은 번호를 먼저 쓰면 합칠 때 번호만 바꾼다)
> - 다른 갈래와 겹칠 수 있는 파일: `docs/ARCHITECTURE.md`, `src/lib/errors.ts`·`src/types/errors.ts`, 탭 띠를 고정한 시험들. 합칠 때 앞 갈래를 먼저 받고 번호·수만 맞춘다
> - **Phase 3 마무리(TASK 아님, 모두 합친 뒤 한 번)**: 전체 검사(`npm test`·`npm run lint`·`npm run build`·tsc, ssk-finish-check — 이 PC에서 원래 나는 실패는 앞 명세 known-failures와 견줌. 특히 앱 틀을 그리는 시험들이 `AnnounceLive`가 붙은 뒤에도 지나는지) → 화면 확인(ssk-screen-check: 로그인 없는 하네스, 지어낸 글, **PC 폭 1440·1024만**, 시안 `?s=user`·`read`·`popup`·`popup-2`·`live`·`new-clinic`·`admin`·`admin-read`·`write`·`uploading`·`too-big`·`edit`·`delete`·`empty`·`empty-user`·`error`·`tabs`·`view`와 견줌) → 독립 검토 한 번(코드를 주고 결론은 주지 않음). 고칠 것은 위 TASK의 Files 안에서만, 그 밖이면 명세를 고친 뒤 한다
> - **사용자 단계**: design.md '배포 순서' — (1) `/sdd approve announce` (2) 배포 전 SQL 붙여 넣기 → Claude가 밖에서 확인 (3) 배포 (4) 첫 공지는 진짜 글로. Claude는 실제 Supabase에 붙지 않는다. **배포·합치기는 사용자가 말할 때만**. 도우미·확장 새 판 없음

## TASK-1: DB — 표 셋·바구니·함수 여섯
- Phase: 1
- AC: AC-2751.1, AC-2751.2, AC-2751.3, AC-2751.4, AC-2751.5, AC-2751.6, AC-2751.7, AC-2751.8
- REQ: REQ-2751
- Files: supabase/migrations/20261205100000_announce.sql, supabase/announce.rls.test.ts, docs/ARCHITECTURE.md
- Tests: supabase/announce.rls.test.ts
- TDD: required — 먼저 `announce.rls.test.ts`(design.md 2절 '시험': `sunapShare.rls.test.ts` 방법, 앞 모든 migration → 이 파일 두 번, 사람 아홉)를 쓰고 파일이 없어 RED를 본다. 시험: 표·칸·제약·권한 없음·바구니·함수 실행 권한(.1), 안 읽음 네 경우·데스크 등 빈 답·`p_ids`(.2), 읽음 한 줄·42501·보는 중(.3), 새 글·고치기·파일 다섯 넘음 23514 되돌림·42501(.4), cascade 지우기(.5), 읽은 의원 전체·글쓴이·글 뒤 가입 빠짐·이름(.6), 바구니 읽기·넣기·지우기(.7), 앞뒤 정책·함수 정의 같음(.8). SQL은 Write 도구로, design.md 2절 그대로(두 번 안전 · RLS → revoke → 표 권한 없음 · 기존 함수 다시 만들지 않음 · 줄 끝 LF · 머리 주석에 REQ-2751·ADR-065·066·관문). `docs/ARCHITECTURE.md`는 폴더 지도 한 줄·DB 표 셋 줄·공용 표 예외 줄·Storage `announce` 줄만. **실제 Supabase에 붙여 넣지 않는다**

## TASK-2: 순수 함수·앱 상태·저장 함수·오류 번호
- Phase: 1
- AC: AC-2752.1, AC-2752.2, AC-2752.3, AC-2752.4, AC-2752.5, AC-2752.6, AC-2753.1, AC-2753.2, AC-2753.3, AC-2753.4, AC-2753.5, AC-2753.6, AC-2754.1
- REQ: REQ-2752, REQ-2753, REQ-2754
- Files: src/lib/announce/announce.ts, src/lib/announce/announce.test.ts, src/lib/announce/live.ts, src/lib/announce/live.test.ts, src/lib/storage/announce.ts, src/lib/storage/announce.test.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/types/errors.ts
- Tests: src/lib/announce/announce.test.ts, src/lib/announce/live.test.ts, src/lib/storage/announce.test.ts, src/lib/errors.test.ts
- TDD: required — design.md 3·4·5절 시그니처 그대로. 먼저 쓸 시험: 차례 둘(고정·같은 시각 id)·`readInfo` 가나다·읽은 때 차례·`fullText('2026-12-04T09:02:00Z')` = `12월 4일 (금) 18:02`·`countText(5000)`·빈칸 오류·크기/개수 검사·`syncQueue`(앞 글 그대로·지금 글이 읽힘 → 다음·끝에 더함·닫힘에서 새로 열림)·`toFetch`(announce.test), 구독·sessionStorage 한 키·막힌 저장소에서 안 던짐(live.test, 소스 글자에 React·supabase 없음), 가짜 supabase client(rpc 이름·인자·Storage 바구니 `announce`)와 `vi.stubGlobal('XMLHttpRequest', …)`로 진행률 합·413·400 + `statusCode` '413'(파일 이름·크기 단 FILE-SIZE)·23514 → FILE-COUNT·그 밖 SAVE-FAILED·실패/멈춤 때 올린 파일 지움·뺀 파일은 성공 뒤에만 지움·지우기 차례·받기 주소 `download`(storage.test), 클라이언트가 `rpc` 없는 가짜여도 `unreadAnnouncementIds` null·`markAnnouncementRead` false, 오류에 Supabase 글 없음. E-ANNOUNCE- 여섯 글은 requirements.md 글자 그대로(errors.test). `lib/announce/announce.ts`는 `lib/library/files`의 `sizeText`·`mbText`·`dayText`를 다시 내보내거나 그대로 쓴다(고치지 않음)

## TASK-3: 공용 조각 — 오류 카드 채우기 · 보는 중 읽기 함수 · 글 내용·붙은 파일 부품
- Phase: 1
- AC: AC-2754.2, AC-2754.3, AC-2755.4
- REQ: REQ-2754, REQ-2755
- Files: src/components/common/ErrorCard.tsx, src/components/common/ErrorCard.test.tsx, src/lib/supabase/viewKey.ts, src/lib/supabase/viewKey.test.ts, src/components/announce/parts/links.ts, src/components/announce/parts/links.test.ts, src/components/announce/parts/BodyText.tsx, src/components/announce/parts/FileList.tsx, src/components/announce/parts/parts.test.tsx, src/components/announce/parts/icons.tsx
- Tests: src/components/common/ErrorCard.test.tsx, src/lib/supabase/viewKey.test.ts, src/components/announce/parts/links.test.ts, src/components/announce/parts/parts.test.tsx
- TDD: required — design.md 5절. `ErrorCard`: `fill`이 `{file}`·`{size}`를 글자로 바꾸고(`<b>` 같은 글도 글자 그대로) 없으면 지금 시험 그대로 지난다 — 채울 글이 있는 번호는 `@/lib/errors`를 흉내 내 시험한다(TASK-2의 번호를 기다리지 않음). `viewKey`: 보는 중 `rpc/announce_list`·`rpc/announce_unread` POST는 보내고 `announce_mark_read`·`announce_save`·`announce_delete`·`announce_read_clinics`는 403. `linkParts`: http·https만, `javascript:`·`ftp:`·글 속 `<`에서 끊김(시안 정규식). `BodyText`: 링크는 `target="_blank" rel="noopener noreferrer"`, 그 밖은 글자 노드(HTML 안 그림), 줄바꿈 그대로. `FileList`: 시안 `.files` 글자(`붙은 파일` `{n}개`·`{이름} 받기`), [받기]는 `busyId`면 aria-busy이고 다시 눌러도 `onDownload`를 또 부르지 않음, 파일이 없으면 아무것도 안 그림, h2/h3. 크기는 `lib/library/files`의 `sizeText`, 받기·파일 그림은 `components/library/icons`(고치지 않음)

## TASK-4: 공지사항 화면 + `/announce` 페이지
- Phase: 2
- AC: AC-2755.1, AC-2755.2, AC-2755.3, AC-2755.4, AC-2755.5, AC-2755.6, AC-2755.7, AC-2756.1, AC-2756.2, AC-2756.3, AC-2756.4, AC-2756.5, AC-2756.6, AC-2756.7, AC-2756.8, AC-2757.1, AC-2757.2, AC-2757.3
- REQ: REQ-2755, REQ-2756, REQ-2757
- Files: src/components/announce/AnnounceScreen.tsx, src/components/announce/AnnounceScreen.test.tsx, src/components/announce/AnnounceTable.tsx, src/components/announce/Article.tsx, src/components/announce/ReadPanel.tsx, src/components/announce/ReadPanel.test.tsx, src/components/announce/WriteDialog.tsx, src/components/announce/WriteDialog.test.tsx, src/components/announce/DeleteDialog.tsx, src/components/announce/DeleteDialog.test.tsx, src/components/announce/useAnnounce.ts, src/components/announce/announce.test.data.ts, src/app/(app)/announce/page.tsx, src/app/(app)/announce/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx
- Tests: src/components/announce/AnnounceScreen.test.tsx, src/components/announce/ReadPanel.test.tsx, src/components/announce/WriteDialog.test.tsx, src/components/announce/DeleteDialog.test.tsx, src/app/(app)/announce/page.test.tsx, src/app/titles.test.tsx, src/app/notFound.test.tsx
- TDD: required — design.md 6절, requirements.md '화면 글자'·기본값. **승인 시안을 열어 상태마다 견준다**(user·read·new-clinic·admin·admin-read·write·uploading·too-big·edit·delete·empty·empty-user·error·view). `@/lib/storage/announce`를 흉내 낸다(목록·읽은 의원·읽음·저장의 `onProgress`·`signal`·`AnnounceStopped`·지우기·받기), 줄 세우기·글자·검사는 TASK-2 함수, 글 내용·파일 칸은 TASK-3 `parts`, 짧은 알림·창 조각은 `components/library/ShortNotice`·`dialogBits`(모두 고치지 않음). 먼저 쓸 시험: 머리·표·차례·칩·굵기, 줄 눌러 `?id=`·안 읽은 글만 읽음 한 번 + `requestAnnounceCheck`, 보는 중(`ViewingProvider`)·관리자 아님에 쓰기·읽은 의원 없음·읽음 안 부름, 읽는 중·실패·[다시 읽기], `announceLive.set` 뒤 조용히 다시 읽기, 쓰기 창 칸·글자 수·Esc/바깥에 안 닫힘·큰 파일 카드·다섯 잠김·빈칸 오류·올리는 중·[취소] 두 알림·성공 두 경우·실패 카드, 지우기 창, 읽은 의원 칸 두 묶음·빈 글·접힘·`올린 의원`, 읽은 의원 실패 → 목록 실패 카드. 페이지 시험은 `../currentMe.server`를 흉내 내 관리자·원장·데스크의 `isAdmin`과 metadata.title `공지사항`. `titles.test.tsx`는 앱 페이지 표에 `/announce`(`공지사항`)와 MENU 밖 주소 수만, `notFound.test.tsx`는 라우트 표에 한 줄. 표 감싸개 `overflow-x: auto`, 폰 폭 클래스 없음

## TASK-5: 뜨는 창·켜 둔 동안 확인·앱 틀에 붙이기
- Phase: 2
- AC: AC-2758.1, AC-2758.2, AC-2758.3, AC-2758.4, AC-2758.5, AC-2758.6, AC-2758.7
- REQ: REQ-2758
- Files: src/components/announce/live/AnnounceLive.tsx, src/components/announce/live/AnnouncePopup.tsx, src/components/announce/live/AnnounceLive.test.tsx, src/components/announce/live/AnnouncePopup.test.tsx, src/components/announce/live/mount.test.tsx, src/components/shell/AppShell.tsx, src/components/auth/SignOutButton.tsx, src/components/auth/SignOutButton.test.tsx
- Tests: src/components/announce/live/AnnounceLive.test.tsx, src/components/announce/live/AnnouncePopup.test.tsx, src/components/announce/live/mount.test.tsx, src/components/auth/SignOutButton.test.tsx
- TDD: required — design.md 6절 '켜 둔 동안'. **시안 `?s=popup`·`popup-2`·`live`와 견준다.** `@/lib/storage/announce`를 흉내 내고 가짜 시계(`vi.useFakeTimers`)·`document.visibilityState`·`beforeprint`/`afterprint`·다른 `aria-modal` 요소·sessionStorage로 시험한다. 먼저 쓸 시험: 처음 그릴 때 확인 → 창(차례·`1 / 2`·초점 [확인]·바깥 누름 무시), [확인] → 읽음·다음·끝 알림, [다음에 보기]·Esc → 다음에 보기 저장·알림·같은 탭에서 다시 안 뜸, 60초 확인·숨김 동안 안 부름·보이면 바로, 새 글 끝에 더함(`1 / 3`), 다른 창 열림·인쇄 중 미룸 → 닫히면 2초 안에 뜸, 다른 탭에서 읽힌 글 빠짐(지금 글 → 다음, 다 빠지면 알림 없이 닫힘), `viewing` 참이면 숫자(`announceLive`)만 넣고 창 없음, 확인 실패(null)면 아무것도 안 바뀜, 창 [받기]·실패 카드. `mount.test.tsx`: `AppShell`이 원장·관리자에는 `AnnounceLive`를 그리고 데스크에는 안 그림, 보는 중이면 `viewing` 참, 저장 함수를 흉내 내지 않은 가짜 `supabaseBrowser`(`auth`만)에서도 앱 틀이 던지지 않음. `SignOutButton`: 로그아웃 전에 `clearLater()`. `AppShell.tsx`는 `AnnounceLive` 한 줄과 주석만 고친다

## TASK-6: 탭 자리 · 숫자
- Phase: 2
- AC: AC-2759.1, AC-2759.2, AC-2759.3, AC-2759.4
- REQ: REQ-2759
- Files: src/components/shell/menu.ts, src/components/shell/TabBar.tsx, src/components/shell/NoticeBadge.tsx, src/components/shell/AnnounceBadge.tsx, src/components/shell/AnnounceBadge.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/tabAccess.test.ts, src/components/shell/viewShell.test.tsx, src/components/shell/DeskGate.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx
- Tests: src/components/shell/AnnounceBadge.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/hiddenTabs.test.tsx, src/components/shell/tabAccess.test.ts, src/components/shell/viewShell.test.tsx, src/components/shell/DeskGate.test.tsx, src/app/(app)/tabFrame.test.tsx, src/app/(app)/layout.test.tsx
- TDD: required — design.md 7절. **시안 `?s=tabs`·`view`와 견준다.** `LIBRARY_TAB`처럼 MENU 밖 상수(MENU·`DASHBOARD_FEATURES`·`NOT_READY_FEATURES`·`TAB_ACCESS_MENU`·`DESK_TABS` 그대로 — `tabFrame.test.tsx`에 자료실 시험과 같은 모양의 공지사항 시험 하나). 원장·관리자 탭 띠를 고정한 지금 시험은 끝에 `공지사항`만 붙이고(숨긴 탭·보는 중 경우 포함), [더보기] 판 수(7·8)·데스크 탭 띠(넷)는 그대로 지나야 한다. `AnnounceBadge`: `announceLive.set`에 따라 숫자·`99+`·화면 읽기 `안 읽은 공지 {n}개`·0/null이면 없음, 데스크 탭 띠에는 없음. `NoticeBadge.tsx`는 모양 클래스를 `BADGE_CLASS`로 내보내기만 한다(지금 `NoticeBadge.test.tsx` 그대로 지남). `DeskGate.test.tsx`에 데스크 `/announce` 막힌 화면 시험 하나(DeskGate 코드는 그대로 — 지금 동작 고정). `MoreMenu.tsx`·`AppShell.tsx`·`DeskGate.tsx`·`TabGate.tsx`·`ViewGate.tsx`·`lib/auth/gate.ts`는 고치지 않는다
