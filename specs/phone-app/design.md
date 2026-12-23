# 설계: 폰 앱답게

## 1. 폰인지 아는 법
- `shell/usePhone.ts`: `matchMedia('screen and (width < 48rem)')`를 `useSyncExternalStore`로 본다. 서버 · 첫 그림 · matchMedia 없는 곳은 거짓(=지금 화면).
- mobile-ui 설계의 '폰 판별 자바스크립트는 쓰지 않는다'를 이 한 곳만 바꾼다. 까닭: 위 · 아래 메뉴를 둘 다 그려 두고 CSS로만 숨기면 '공지' 안 읽은 수를 두 번 읽고, 화면 읽기 · 시험에 같은 링크가 두 벌이 된다.
- 첫 그림이 어긋나 보이지 않게 위쪽 탭 줄은 처음부터 CSS(`max-md:hidden`)로 숨긴다. 아래 메뉴는 고정이라 늦게 나와도 본문이 밀리지 않고, 본문 아래 자리는 CSS 변수로 처음부터 비워 둔다.

## 2. 아래 메뉴 (TASK-1)
- `TabBar`가 누른 탭(pending) · 본문 나감을 이미 쥐고 있으므로 그 안에서 폰이면 `<nav>` 대신 `PhoneBar`를 그린다. `LoadBar`(맨 위 3px 띠)는 그대로.
  - 탭 밑줄(useTabRunner)이 지켜보는 값(watch)에 폰 여부를 넣어, 폭이 바뀌어 nav가 다시 생기면 다시 지켜본다.
- 칸 고르기는 `tabSlots.ts`의 순수 함수: `phoneSlots(options)` · `phoneMenuGroups(options)`. 둘 다 `stripGroups` · `moreGroups`의 결과에서만 고른다 → 숨김 · 관리자 · 체험판 규칙이 한 곳이다.
  - 앞 넷 차례: `/dashboard` `/stats` `/calendar` `/claim` `/patients` `/sunap` `/worklog`, 그다음 탭 띠 차례.
  - 묶음: 숫자(대시보드 · 통계 · AI 리포트) / 환자 · 진료(환자 · 예약 · 청구) / 돈(수납일지 · 수입지출 · ERP 마감) / 의원 일(업무일지 · 내 일정 · MediAi · 공지 · 직원 · 재고 · 주소록 · 서식 · 자료실) / 관리자(컨설팅 · 입지 분석) / 설정. 표에 없는 새 탭은 '의원 일' 끝에 둔다(빠지지 않게).
- 그림은 `shell/phoneIcons.tsx`(24px 선 그림, 시안 그대로, aria-hidden). 16px 공용 `Icon`은 바꾸지 않는다.
- 자리: `--phone-bar`(globals.css). 기본 0px(`@layer base`의 `.app-ui`), layer 밖 `@media screen and (width < 48rem)` 블록 하나의 `:has(> [data-app-header])`(앱 틀 뿌리)에서 `calc(60px + env(safe-area-inset-bottom, 0px))`. 인쇄(A4 폭도 768 미만)는 0이다. `theme.test`의 'layer 밖 선택자' 허용 목록에 이 블록 하나를 더한다.
  - 본문 `<main>`: globals.css `.app-ui > :where(main)`의 아래 여백(AppShell 클래스는 그대로 — 간격 단계 규칙).
  - 아래에 붙는 줄(ERP 코드 설정 · 구글 시트 설정 · 재고 세기 · 엑셀 넣기 · 입고 확인 · 비트 연결 시작): `max-md:bottom-(--phone-bar)`.
  - 알림 글(Toast · 예약 · 구글 캘린더 설정): 폰에서 `calc(var(--phone-bar) + 16px)`.
- 쌓는 차례: 아래 메뉴는 위쪽 묶음 안 z 50이고 폰에서 묶음은 z 15다(본문에서 붙는 제목 줄 · 저장 줄 z 10보다 위) → 화면이 여는 창(z 20 이상)은 아래 메뉴를 덮고, 앱 틀 창(z 40 가림막 · z 50 창)은 아래 메뉴를 가리지 않는다.
- 위쪽 묶음은 globals.css에서 폰이면 `position: relative`(보는 중 띠가 있으면 sticky 그대로). 첫 진입 움직임(`[data-enter] [data-app-header]`의 transform)은 아래 메뉴가 있으면 걸지 않는다(`:not(:has([data-phone-bar]))`) — transform이 있으면 그 안의 fixed(아래 메뉴)가 화면 기준이 아니게 된다.

## 3. 앱 틀 창 (TASK-2)
- `ShellDialog`에 `max-md:` 클래스를 더한다(자리 · 폭 · 모서리 · 최대 높이). 올라오는 움직임은 있던 것(ui-rise)을 쓴다.
- 앱 틀 창은 한 번에 하나다(새 창이 열리면 앞 창을 닫음). 아래 메뉴의 칸을 누르면 열린 앱 틀 창이 닫힌다. 전체 메뉴 창은 nav 밖에 그려 가림막이 아래 메뉴를 덮지 않는다.
- 시험 `shell.test.tsx`의 'ShellDialog에 폰 클래스가 없다'는 이 승인으로 바뀐다 → 기대값을 고치고 까닭을 적는다.

## 4. 뒤로 가기 (TASK-3)
- `shell/BackCloses.tsx` + React 없는 `shell/backWatch.ts`. AppShell에 한 번 단다.
- 크롬의 `CloseWatcher`(안드로이드 뒤로 가기를 '닫아 달라'로 받는 공식 기능, 크롬 126부터)를 쓴다. 주소 기록(history)을 건드리지 않아 Next 이동과 부딪히지 않는다.
- 열린 창 = 보이는 `[role="dialog"]`. DOM 바뀜을 지켜보다가(MutationObserver, 한 프레임에 한 번) 하나라도 있으면 지킴이 하나를 만들고 없으면 거둔다.
- 뒤로 가기가 오면 맨 위 창(문서 차례 마지막)에 Esc 글쇠 신호를 보낸다 → 창마다 이미 있는 Esc 규칙(저장 중이면 안 닫힘 · 적던 것 묻기)이 그대로 쓰인다. 창이 `data-back-close` 단추를 가졌으면 그 단추를 누른다(막힌 단추는 누르지 않음).
- 창이 보이는 동안 지킴이는 늘 하나다: 뒤로 가기를 받으면 창에 알리기 전에 먼저 다시 만들고, 창이 다 닫히면 거둔다. 그래서 닫히지 않는 창에서는 몇 번을 눌러도 앞 화면으로 넘어가지 않는다.
- `data-back-close` 단추를 누르기 전에 적던 칸의 초점을 뺀다(손가락으로 누를 때와 같은 차례 — 초점을 잃을 때 저장하는 칸이 있다).
- 뒤로 가기에 갇히지 않게, 모든 창이 Esc나 `data-back-close` 단추로 닫히는지 시험이 전수로 본다.
- 켜는 조건: `(pointer: coarse)`(가장 많이 쓰는 누름이 손가락)이고 `CloseWatcher`가 있을 때만. `hover: none`은 보지 않는다 — 펜이 있는 갤럭시 일부가 폰인데도 '올릴 수 있음'이라 답한다. 글쇠판이 달린 태블릿에서 진짜 Esc가 두 번 먹지 않게, 진짜 Esc 바로 뒤(50ms)의 신호는 버린다.

## 5. 깨진 곳 (TASK-4)
- 주소록 `parts/look.ts`: `swap(…, 'px-3', …)`이 지금 `ds.input`의 `px-2.5`와 달라 아무것도 안 바꾸고 있었다(그 밖의 같은 자리 바꿈도 함께). 바꿀 이름이 없으면 시험에서 드러나게 시험을 둔다.
- `UNDER_HEADER`: 폰 값 `max-md:top-0`, 보는 중 띠가 있으면 45 + 48 = 93px(`top-23.25`). `StatsTabBar`의 폰 값 101px도 0으로.
- 직원 `schedule/parts.tsx` SEG_GROUP에서 단추가 줄지 않게(`max-md:w-max`와 단추 `max-md:shrink-0`), `roster/MemberCard.tsx` 두 칸 격자는 폰에서 한 열.

## 6. 대시보드 (TASK-5 · TASK-6)
- 짜임이 크게 달라 CSS로 숨기지 않고 `usePhone`으로 고른다. 폰이면 `BitDashboard`가 머리(`StatusHeader`) 대신 `PhoneHead`를, `DataBoard`가 몸 대신 `PhoneBoard`를 놓는다. 읽기 · 상태 · 고른 날은 BitDashboard가, 고른 기간(`useFlow`) · AI 리포트(`useAiBrief`) · 펼친 줄은 DataBoard가 쥐어 폭을 오가도 그대로다. 알림 넷은 모양이 바뀔 때 다시 읽는다(짧은 읽기이고 잃을 것이 없다). 폰 판별은 `screen`에만 건다: A4 종이는 768px보다 좁아, 없으면 컴퓨터에서 인쇄할 때 폰 짜임으로 바뀐다. 숫자는 브라우저에서 읽은 뒤에만 그리므로 첫 그림이 어긋나지 않는다.
- 새 파일은 `components/dashboard/phone/`: `PhoneHead` · `PhoneBoard` · `Todo`(목록과 한 줄) · `Fold`(접는 줄) · `PhoneSkeleton`.
- 셈은 새로 쓰지 않는다: 숫자 칸은 `DailySection`의 `dayCells`, 매출은 `MoneySection`의 `salesView`, 처방 묶음은 `rxView`로 뽑아 PC 카드와 폰 목록이 같이 쓴다. 물리치료 0명도 PC와 같은 규칙(`ptCount`: 그날 묶음 줄이 없으면 0)이라 두 화면이 다르게 말하지 않는다.
- 챙길 것: 알림 부품 넷(RuleAlert · InventoryAlertCard · WarrantyNotice · NoticesCard)에 폰 모양을 더해 읽기 · 거르기 · 링크를 그대로 쓴다. 줄(`TodoRow`)이 놓이면 목록(`TodoList`)에 알려 수를 세고, 수가 0이면 목록을 숨긴다. 부품마다 읽기가 끝나는 때가 달라서다.
- 읽은 때: 비트에서 읽었으면 "오전 9:25 읽음", 저장 숫자면 "마지막 저장 …"(오늘이면 시각만), 의사랑은 "마지막 올림 …". 날 줄마다 저장된 때가 달라 '마지막'을 붙인다.
- 접는 줄은 처음 펼 때 안을 놓고, 그 뒤 접으면 `hidden`으로 두어 상태를 지킨다. AI 리포트는 그 줄을 처음 펼 때(넓은 화면이면 바로) 읽고, 한 번 읽기 시작했으면 끄지 않는다. 늦게 읽을 때만 보는 의원을 다시 묻는다. 기간별 흐름의 고른 기간은 지금처럼 `useFlow` 하나다.
- 사전점검 카드 · 기능 목차는 훅이 없는 `DashboardHome` 안이라 `not-print:max-md:hidden`으로 숨긴다(인쇄에는 지금처럼 있다). 뼈대가 보이는 동안의 재고 칸(맨 위)도 폰에서는 숨긴다(숫자가 오면 챙길 것으로 옮겨 가 화면이 튀므로).

## 7. 내 일정 (TASK-7)
- `ScheduleScreen`이 `usePhone`으로 고른다. 폰이면 도구 줄 · 판 대신 `schedule/phone/PhoneMonth.tsx` 하나를 놓는다. 읽기(`useSchedule`) · 칸(`EventDrawer`) · 저장 · 알림은 그대로 쓴다.
- 고른 날 = 지금 있는 `anchor`. 폰에서는 보기를 늘 '월'로 셈하고(`viewRange('month', anchor)`), PC에서 고른 `view`는 건드리지 않는다. 앞뒤 달은 `step('month', …)`이 주는 1일을 쓰되 오늘이 든 달이면 오늘로 바꾼다.
- 그날 일정과 점 수는 `dayList`(PC의 '+N개 더' 판과 같은 셈). 점은 셋까지, 정확한 수는 단추 이름("12월 23일 (수) 오늘, 일정 3개")에 있다. 새 달을 읽는 동안에는 이름에 수를 넣지 않는다.
- 추가 단추는 머리와 함께 늘 있다(처음 읽는 중 · 불러오기 실패 때도, PC 도구 줄과 같게). `position: fixed`, 아래에서 `--phone-bar` + 16px. 목록 아래에 그만큼 자리를 비운다. 시각 기본값은 지금 `addOn`(오늘이면 다음 정각, 아니면 09:00).

## 8. 주소록 (TASK-8)
- `ContactsScreen`은 폰과 PC가 같은 틀을 쓰고, 폰이면 그 안에 목록 하나 또는 업체 화면 하나만 그린다. 틀이 같아야 폰을 돌려(768px를 넘나들어) 모양이 바뀌어도 업체 화면의 적던 칸 · 확인 창이 남는다. 찾는 말 · 분류는 ContactsScreen이 쥐고 있어 오가도 남는다.
- 뒤로 가기: 창이 아니라 화면이므로 주소로 푼다. 폰에서는 고른 업체와 주소의 `?c=`를 늘 같게 둔다(`contacts/phone/usePickedCompany.ts`).
  - 주소는 `matchUrl` 하나가 맞춘다. 업체를 누를 때는 목록이 아직 보일 때 바로(크롬이 그때 스크롤 자리를 기억했다가 뒤로 가기 때 되돌린다), [‹ 목록] · 지우기 · 폭 바뀜은 그린 뒤에 맞춘다: 업체가 생기면 `history.pushState`로 쌓고, 다른 업체로 바뀌면 갈아 끼우고, 비면 이 화면이 쌓은 것일 때 `history.back()`, 아니면 `?c=`만 뗀다.
  - 주소가 바뀌면(`useSearchParams`: 뒤로 · 앞으로 가기, 메뉴의 '주소록' 다시 누르기) 고른 업체가 따라간다(Next 15가 공식으로 받는 방법, 페이지를 다시 읽지 않음).
  - 화면이 다시 놓일 때는 서버가 준 값이 아니라 주소를 믿는다. 뒤로 가기로 돌아오면 Next가 앞서 받아 둔 옛 값을 넘기기 때문이다.
  - 주소의 업체가 주소록에 없으면(지운 업체로 앞으로 가기) 목록을 보이고 주소에서도 뗀다.
  - PC에서는 주소를 바꾸지 않는다. PC 폭에서 고른 뒤 폰 폭이 되면 그때 맞춘다.
- 쌓았는지는 `history.state`의 표시로 안다(ref로 세면 새로 고침 · 앞으로 가기 뒤에 틀린다).
- 보던 자리: 목록이 보이는 동안 스크롤 자리를 적어 두고, 업체 화면에서 돌아오면 되돌린다. 업체 화면은 맨 위부터.
- 업체 화면은 `CompanyDetail`에 폰 모양(`phone`)을 더한다. 고치기 · 더하기 · 지우기 칸과 확인 창의 상태가 한 벌이라 새로 쓰지 않는다. 폰에만 있는 조각(위 줄 · 전화 걸기 · 담당자 줄 · 카드 모양)은 `contacts/phone/`에 둔다.
- 시안과 다른 점: 시안의 '적은 것 없음'은 자리를 보이려고 넣은 글이라, 지금 규칙(적힌 칸만 줄로)을 그대로 쓴다. 병원 이름 줄은 그대로 있다.

## 9. 폰에서 쓸 수 없는 안내 (TASK-9)
- 기기 판단은 폭이 아니라 '도우미를 깔 수 없는 기기인가'다: `navigator.maxTouchPoints > 0`이고 `navigator.platform`이 윈도우가 아님. 폰을 돌리거나 태블릿이어도 같다. `components/shell/handheld.ts`의 `useHandheld()` 하나이고 서버 · 첫 그림은 거짓이다. 청구 탭 `isPhoneScreen`(phone-memo)의 둘째 줄과 같은 조건이며, 그 파일은 다른 창이 고치는 중이라 건드리지 않는다.
- `PatientsEntry`의 연결 갈래에서만 쓴다: 연결 안내(`ConnectFirst`)로 갈 때 이 기기면 `CountsOnly`. 병원 정보를 읽는 동안에는 '확인하는 중' 그대로 기다린다(의사랑 병원에 비트 건수가 먼저 비치지 않게). 통로가 이어진 상태(체험판)와 확장 없음 · 다른 창 작업 중 갈래는 그대로다.
- `CountsOnly` 제목과 `UisPatients`의 `Away` 글만 기기를 보고 고른다.

## 10. 설정 카드 (TASK-10)
- `WhenCard`의 줄은 200px + 나머지 두 칸 격자라 폰에서 내용 칸이 눌려 긴 칩이 밖으로 나갔다. 줄을 감기는 줄(flex-wrap)로 바꾼다: 이름 200px 고정, 내용은 남는 폭(바탕 320px). px로 적어 글자를 크게 해 둔 폰에서도 커지지 않는다. 자리가 모자라면 저절로 이름 아래로 내려간다. 폭 앞말(max-md: 등)이 없어 revisit-sync AC-9705.6 시험은 그대로다.

## 11. 확인
- '폰 전용 모양 없음'을 지키던 옛 시험(contacts AC-6505.1 · mediai AC-13005.1 · AC-13006.1 · staff AC-7611.4 · 의원 비교 AC-12513.6 · 앱 틀 창 AC-17107.5 · AC-2702.4)은 이번에 승인받은 클래스 하나씩만 글자 그대로 예외로 두고, 그 밖의 폰 모양은 계속 막는다.
- 시험: TASK마다 새 시험 + 앱 틀 시험 전체. 마무리는 앱 틀(공용)이라 큰 고침으로 보고 전체 시험을 돌린다.
- 올린 뒤 운영 체험판을 412 × 915 손가락 화면으로 열어 모든 탭에서 아래 메뉴 · 문서 폭 412 · 가려진 것이 없는지 보고, 1440 폭은 올리기 전 사진과 견준다.
- 뒤로 가기는 이 PC에서 크롬의 닫기 신호로 확인하고, 실제 폰에서는 사용자가 한 번 눌러 본다.
