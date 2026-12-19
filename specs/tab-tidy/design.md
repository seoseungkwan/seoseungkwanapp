# 설계: 탭 줄 정리

## 개요
- 셸(`src/components/shell`)의 탭 띠 · [더보기] 판이 탭을 **놓는 차례와 이름**만 바꾼다. 탭 목록 자체(MENU · 따로 둔 탭 상수), 주소, 숨김 규칙(관리자만 보는 탭 · 다른 의원 보기 · 체험판), 탭 안 화면은 그대로다
- 고시·공지(/notices)와 공지사항(/announce)은 MENU · 상수에 그대로 둘로 남고(설정 목록 · 막기 · 지금 탭 판정이 그대로 쓰게), 탭 띠만 둘을 '공지' 자리 하나로 그린다

## 구성 요소 / 인터페이스
1. `src/components/shell/menu.ts`
   - `MenuLabel`의 `'일정'` → `'내 일정'`, `SCHEDULE_TAB.label = '내 일정'`(다른 값 그대로). `currentMenuLabel('/schedule') === '내 일정'`이 되고, 그 이름을 쓰는 곳(다른 창 안내 한 줄 · 체험판 설정 목록)이 저절로 따른다
   - 새 `NOTICE_TAB_LABEL = '공지'`, 새 `NOTICE_MEMBERS: readonly MenuItem[]` = [MENU의 고시·공지 항목, `ANNOUNCE_TAB`]
   - 새 `OWNER_TAB_GROUPS`: 묶음 다섯 — [대시보드, 통계] · [환자, 예약, 청구] · [수납일지, `CASHBOOK_TAB`, `ERP_TAB`] · [업무일지, `SCHEDULE_TAB`, `MEDIAI_TAB`] · ['공지' 자리]. 새 `ADMIN_TAB_GROUPS` = 그 뒤 [`CONSULTING_TAB`]. 묶음 항목은 `MenuItem` 또는 공지 자리 표시(`'notice'`)다. 원장 계정의 카톡알림은 지금처럼 탭 띠에 없다(환자 탭 안 도구)
   - 같은 탭 목록에서 뽑으므로, 시험이 '바뀌기 전 탭 띠 항목 = 묶음 항목 + 공지 자리의 둘'(카톡알림 뺌)임을 견준다
2. `src/components/shell/TabBar.tsx`
   - 데스크: 지금 그대로(`DESK_TABS`, 칸막이 없음)
   - 원장 · 관리자: 묶음마다 지금과 같은 거르기(`(!inDemo && NEVER_HIDDEN.includes(item)) || !hidden.includes(item.path)`)로 보이는 항목을 고르고, 공지 자리는 `NOTICE_MEMBERS` 가운데 보이는 것들이다(없으면 자리 없음). 빈 묶음은 버리고 남은 묶음 사이에만 칸막이(`<span aria-hidden="true">`, 1px × 20px `bg-line-strong`, 좌우 6px, 세로 가운데)를 그린다
   - 공지 자리 링크: 이름 '공지', 주소 = 보이는 첫 항목의 path(고시·공지가 보이면 /notices, 아니면 /announce). 지금 탭 = `currentMenuLabel`이 '고시·공지'나 '공지사항'일 때. 누른 탭 = 누른 주소가 보이는 둘 가운데 하나일 때. 키는 '공지'
   - 공지 자리의 숫자: 새 `NoticeSumBadge`(아래 3)에 보이는 쪽을 알려 준다. 수납일지 점 · 다른 탭 링크 · 누름 · 불러오기 줄 · 띠 밀기는 지금 코드 그대로
   - 누른 주소의 탭 찾기(`TABS`)와 [더보기]에 주는 값은 그대로
3. 새 `src/components/shell/NoticeSumBadge.tsx`
   - `NoticeBadge`의 읽기(안 읽은 관련 글 수, `NOTICES_CHANGED` · 화면 다시 보임 때 다시 읽기)를 훅 `useNoticeUnread(enabled)`로, `AnnounceBadge`의 수(`announceLive`)를 훅 `useAnnounceUnread()`로 떼어 두 배지와 합 배지가 같이 쓴다. `enabled`가 거짓이면 읽지 않는다(고시·공지가 숨김인 계정은 지금처럼 고시·공지 수를 읽지 않는다)
   - `NoticeSumBadge({ notices, announce })`: 보이는 쪽 수의 합을 `badgeText`로 그린다(`BADGE_CLASS` 그대로). 둘 다 모르면 · 합이 0이면 그리지 않는다. 화면 읽기 글은 쪽마다 지금 글(`badgeLabel(n)` · `안 읽은 공지 ${n}개`)을 아는 쪽만 ', '로 잇는다
   - `NoticeBadge` · `AnnounceBadge`는 겉모습 · 글이 그대로다
4. 새 `src/components/shell/NoticeSwitch.tsx`(공지 안 메뉴)
   - `<nav aria-label="공지 안 메뉴">`, 칸 둘: [고시·공지 → /notices](뒤에 `NoticeBadge`) · [공지사항 → /announce](뒤에 `AnnounceBadge`). 모양은 설정 안 메뉴(`SettingsPage`의 `설정 안 메뉴`)와 같은 줄 · 칸 클래스, 지금 칸은 `aria-current="page"` + 지금 모양
   - 보이는지: `useHiddenTabs()` · `useDemo()`로 TabBar와 같은 거르기를 해서 둘 다 보일 때만 그린다(하나면 `null`). 지금 칸은 `usePathname()`이 /notices(그 아래)면 고시·공지, /announce(그 아래)면 공지사항
   - 링크는 `next/link`로, 고시·공지 화면 안쪽 메뉴가 쓰는 방식 그대로(체험판도 그 링크를 지금처럼 다룬다)
5. 놓는 곳(시안 `?s=notice` 자리): `NoticesScreen`(글 목록) · `WeekScreen`(주간 모음)의 제목 줄(제목 · 설명 글) 바로 아래, [글 목록 | 주간 모음] 위. `AnnounceScreen` 목록 보기의 제목 줄(제목 · [새 공지] · 설명 글) 바로 아래. 안 메뉴는 `print:hidden`이라 주간 모음 인쇄가 그대로다. 글 하나 보기(고시·공지 `?id=` · 공지사항 글)에는 놓지 않는다(지금 [목록] 길 그대로). 화면 제목 · 글 · 안쪽 메뉴 · 단추는 손대지 않는다
6. `src/components/shell/MoreMenu.tsx`
   - 판 차례를 묶음으로: 원장 [직원, 재고, 주소록, 서식] · [AI 리포트] · [자료실, 설정], 관리자는 AI 리포트 묶음 다음에 [입지 분석, 컨설팅]. 숨김 거르기 · 자료실 늘 보임 · 칩 · 머리 수 · 지금 항목 · 단추 글은 지금 코드 그대로
   - 묶음 첫 항목(맨 첫 묶음 빼고)의 `li` 위에 `border-t border-line-strong`. 숨김으로 앞 묶음이 비면 그 선은 다음 남은 묶음 첫 항목에만 있고 판 맨 위에는 없다
   - `MORE_MENU`(MENU 차례)는 그대로 두고 판 차례만 이 파일이 정한다
7. 이름 · 제목: `src/app/(app)/schedule/page.tsx` metadata title '내 일정', `src/components/demo/paths.ts`의 `/schedule` 제목 '내 일정'

## 데이터 흐름
- 바뀌지 않는다. 숨김 목록은 지금처럼 레이아웃 → AppShell → TabBar(+ 보기 숨김) · HiddenTabsProvider(본문) 로 온다. 안 읽은 수의 읽기 · 저장 길도 그대로다

## 결정과 트레이드오프
- 탭 목록을 새로 짓지 않고 묶음 차례만 더한다: 숨김 · 막기 · 설정 목록 · 지금 탭 판정이 모두 지금 목록을 보므로, 빠지는 것이 없게 하는 가장 작은 변화다
- 공지 둘을 화면 하나로 합치지 않고 안 메뉴로 잇는다: 두 화면 · 주소 · 권한이 다르고(고시·공지는 관리자만 보는 탭 목록에 들고 공지사항은 늘 보임), 합치면 기능이 바뀔 수 있다
- 안 메뉴를 앱 틀(layout)이 아니라 화면 안에 둔다: 체험판이 같은 화면 부품을 그리므로 앱 · 체험판이 똑같다
- 원장 탭 13 → 12, 관리자 14 → 13(사용자에게 바로잡아 알림, 시안 notes)

## 기본값
- 고시·공지 화면에는 안 메뉴 아래에 지금의 [글 목록 | 주간 모음]이 그대로 이어진다(시안에는 이 줄을 그리지 않았다 — 지우지 않는다). 안 메뉴 줄과 그 줄 사이는 `mt-4`
- /notices에서는 탭 띠 합 배지와 안 메뉴의 고시·공지 배지가 안 읽은 수를 각자 읽는다(같은 수를 두 번 읽음, 가벼운 읽기라 받아들인다)

## 시험 전략
- 셸 시험(`shell.test.tsx` · `hiddenTabs` · `viewShell` · `demoHidden` · `scheduleTab` · `mediaiTab` · `erpTab` · `cashbookTab` · `tabAccess` · `demoTabs`)의 차례 · 이름 기대를 새 차례로 고친다. 기대를 약하게 하지 않는다(차례는 차례대로 견준다)
- 새 시험: 묶음 · 칸막이(AC-16901.*), 공지 자리 주소 · 지금 탭 · 숫자(AC-16902.1~3), 안 메뉴(AC-16902.4~5), 내 일정(AC-16903.*), 판 차례 · 선(AC-16904.*)
- AC-16905.1(TASK-2, 안 메뉴가 있어야 성립): requirements의 경우 일곱마다 **바뀌기 전 주소 모음을 시험에 글자로 적어 두고**, 그린 탭 띠 + 판 + 안 메뉴의 href 모음과 같은지 본다
- 시험 자료는 모두 지어낸 값이다

## 바뀌는 옛 기준
아래 옛 AC의 '탭 띠 · [더보기] 판 안 자리'나 '일정'이라는 이름은 이 명세가 이긴다. 그 밖의 뜻(막기 · 숨김 · 화면 · 숫자)은 그대로다. 그 AC 번호를 단 시험은 새 기대로 고치고 이름에 이 명세의 AC 번호를 함께 단다.
| 옛 AC | 바뀌는 것 | 이 명세 |
|---|---|---|
| tab-frame AC-303.4 | 탭 띠에 세로 줄이 없다 → 묶음 사이 칸막이만 있다 | AC-16901.1, AC-16901.2 |
| tab-frame · dashboard-ux AC-2702.1 | 주요 메뉴 · [더보기] 판 차례(MENU 차례) | AC-16901.1, AC-16904.1 |
| notices AC-7423.1 · nav-worklog AC-5801.1 · AC-5801.2 · clinic-calendar AC-5905.10 · sunap-ilji AC-4907.1 | 고시·공지 · 업무일지 · 수납일지 · 예약의 탭 띠 자리 | AC-16901.1, AC-16902.1 |
| schedule AC-10111.1 · AC-10111.2 · AC-10111.5 | 이름 '일정', 탭 띠 자리(예약 바로 다음) | AC-16901.1, AC-16903.1, AC-16903.2 |
| mediai AC-13007.1 · erp-tab AC-11409.1 · cashbook AC-13501.1 | 탭 띠 자리 | AC-16901.1 |
| notices AC-7423.3 | 안 읽은 관련 글 수가 붙는 자리(고시·공지 탭 → 공지 탭 합 배지) | AC-16902.3 |
| announce AC-2759.1 · AC-2759.2 · AC-2759.3 | 공지사항 탭 띠 자리 · 안 읽은 수가 붙는 자리 | AC-16902.1, AC-16902.3 |
| consulting AC-13201.1 | 관리자 탭 띠 끝 자리(공지사항 다음 → 공지 다음), 판 안 자리 | AC-16901.2, AC-16904.2 |
| location AC-7901.1 · library AC-8108.2 | [더보기] 판 안 자리(주소록 다음 → AI 리포트 묶음 다음) | AC-16904.1, AC-16904.2 |
