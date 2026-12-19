// 앱 탭 줄의 항목 (tab-frame REQ-302, design.md '탭 목록'). 15개 모두 자기 주소(path)로 가는 링크다.
// 탭 띠에는 주요 메뉴(primary)만 있고, 나머지는 [더보기] 판에 있다(dashboard-ux REQ-2702, 고시·공지가 더해짐 notices AC-7423.1).
// 탭 띠 · [더보기] 판에 놓는 차례는 이 목록 차례가 아니라 묶음 차례다(specs/tab-tidy): 탭 띠는 아래 OWNER_TAB_GROUPS · ADMIN_TAB_GROUPS, 판은 MoreMenu.tsx가 정한다.
// 목록(MENU · 따로 둔 탭 상수) · 주소 · 숨김 규칙은 그대로라 설정 목록 · 막기 · 지금 탭 판정이 지금처럼 이 목록을 본다
// 주요 메뉴 아홉 가운데 카톡알림은 원장 탭 띠에는 없고 환자 탭 도구 줄에 있다 — 데스크만 탭 띠에서 본다(TabBar, kakao-alimtalk AC-11301.1).
// 매출 탭은 통계 매출 칸으로 옮겨 없앴다. 옛 주소 /revenue는 next.config.ts가 /stats로 넘긴다(stats-revenue AC-4110.1·AC-4110.2).
// 화면이 아직 없는 기능은 그 주소의 '준비 중' 화면이다. 비트 PC 연결 화면(/claim/setup)은 설정 탭 자리에 속한다(owns).
// 관리자 화면은 탭이 아니라 계정 메뉴의 [가입 승인](ADMIN_LINK)이다.
// 입지 분석(/location)은 관리자만 보는 탭이라 MENU 밖 상수 LOCATION_TAB 하나다 — [더보기] 판이 관리자에게만 AI 리포트 묶음 다음(컨설팅과 한 묶음)에 둔다(specs/location AC-7901.1, specs/tab-tidy AC-16904.2)
// 자료실(/library)은 승인된 사람 모두에게 늘 보이는 탭이라 MENU 밖 상수 LIBRARY_TAB 하나다 — [더보기] 판이 맨 끝 묶음(설정 바로 앞)에, 데스크 탭 띠가 끝에 둔다(specs/library AC-8108.1)
// 공지사항(/announce)은 원장·관리자에게 늘 보이는 탭이라 MENU 밖 상수 ANNOUNCE_TAB 하나다 — 원장·관리자 탭 띠는 고시·공지와 함께 '공지' 자리 하나로 그리고(NOTICE_MEMBERS, specs/tab-tidy AC-16902.1) 데스크에게는 없다(specs/announce AC-2759.1)
// 내 일정(/schedule, 옛 이름 '일정')은 원장·관리자가 자기 계정 일정을 적는 탭이라 MENU 밖 상수 SCHEDULE_TAB 하나다 — 원장·관리자 탭 띠에서 업무일지 묶음(업무일지 다음·MediAi 앞), 데스크에게는 없다(specs/schedule AC-10111.1, specs/tab-tidy AC-16903.1)
// MediAi(/mediai)는 원장(팀장)·관리자가 병원 메뉴얼을 묻는 탭이라 MENU 밖 상수 MEDIAI_TAB 하나다 — 원장·관리자 탭 띠에서 업무일지 묶음 끝(내 일정 다음), 데스크에게는 없다(specs/mediai AC-13007.1)
// ERP 마감(/erp)은 원장·관리자가 자기 의원 마감 숫자를 ERP에 옮기는 탭이라 MENU 밖 상수 ERP_TAB 하나다 — 원장·관리자 탭 띠에서 돈 묶음 끝(수입지출 다음), 데스크에게는 없다(specs/erp-tab AC-11409.1)
// 수입지출(/cashbook)은 원장·관리자가 자기 의원에 들어온 돈과 나간 돈을 보는 탭이라 MENU 밖 상수 CASHBOOK_TAB 하나다 — 원장·관리자 탭 띠에서 돈 묶음(수납일지 다음·ERP 마감 앞), 데스크에게는 없다(specs/cashbook AC-13501.1)
// 컨설팅(/consulting)은 관리자만 보는 탭이라 MENU 밖 상수 CONSULTING_TAB 하나다 — 관리자 탭 띠 맨 끝(공지 다음, 칸막이 뒤 묶음 하나)과 관리자 [더보기] 판의 입지 분석 다음에 둔다(specs/consulting AC-13201.1, specs/tab-tidy AC-16901.2)
export type MenuLabel =
  | '대시보드'
  | '통계'
  | '청구'
  | '고시·공지'
  | '환자'
  | '수납일지'
  | '예약'
  | '카톡알림'
  | 'AI 리포트'
  | '서식'
  | '직원'
  | '업무일지'
  | '재고'
  | '주소록'
  | '입지 분석'
  | '자료실'
  | '내 일정'
  | 'MediAi'
  | 'ERP 마감'
  | '수입지출'
  | '공지사항'
  | '컨설팅'
  | '설정'
export type MenuPath =
  | '/dashboard'
  | '/stats'
  | '/claim'
  | '/notices'
  | '/patients'
  | '/sunap'
  | '/calendar'
  | '/kakao'
  | '/ai-report'
  | '/forms'
  | '/staff'
  | '/worklog'
  | '/inventory'
  | '/contacts'
  | '/location'
  | '/library'
  | '/schedule'
  | '/mediai'
  | '/erp'
  | '/cashbook'
  | '/announce'
  | '/consulting'
  | '/settings'
/** 기능 자신의 화면이 있는 주소. 다음 명세가 화면을 만들면 여기에 더한다 */
export type MenuHref =
  | '/dashboard'
  | '/stats'
  | '/claim'
  | '/notices'
  | '/patients'
  | '/sunap'
  | '/calendar'
  | '/kakao'
  | '/ai-report'
  | '/forms'
  | '/staff'
  | '/inventory'
  | '/worklog'
  | '/contacts'
  | '/location'
  | '/library'
  | '/schedule'
  | '/mediai'
  | '/erp'
  | '/cashbook'
  | '/announce'
  | '/consulting'
  | '/settings'

export type MenuItem = {
  label: MenuLabel
  /** 탭이 가는 곳(모두 있다). 화면이 없는 기능은 그 기능 주소의 '준비 중' 화면 */
  path: MenuPath
  /** 기능 자신의 화면. 아직 없으면 null. 있으면 path와 같다.
   *  SetupScreen이 설정의 이 값으로 [청구·연락] 링크를 정한다 */
  href: MenuHref | null
  /** 이 탭 자리에 속하는 다른 화면 경로(설정 탭의 비트 PC 연결 /claim/setup) */
  owns?: readonly string[]
  /** 지금 쓸 수 있는 화면이 있다. false면 그 주소는 '준비 중' 화면이고 [더보기] 판에 "준비 중" 칩이 붙는다(dashboard-ux AC-2702.2).
   *  false인 주소들은 common/notReadyFeatures.ts의 NOT_READY_FEATURES와 같다(시험이 견준다) */
  ready: boolean
  /** 주요 메뉴(대시보드·통계·청구·고시·공지·환자·업무일지·수납일지·예약·카톡알림, nav-worklog AC-5801.2·clinic-calendar AC-5905.10·notices AC-7423.1). 탭 띠에 있다 — 카톡알림만은 TabBar가 고른다(kakao-alimtalk AC-11301.1). false면 [더보기] 판에 있다(dashboard-ux AC-2702.1) */
  primary: boolean
}

export const MENU: readonly MenuItem[] = [
  { label: '대시보드', path: '/dashboard', href: '/dashboard', ready: true, primary: true },
  { label: '통계', path: '/stats', href: '/stats', ready: true, primary: true },
  { label: '청구', path: '/claim', href: '/claim', ready: true, primary: true },
  // 고시·공지 /notices(글 목록·?id= 글 화면·/notices/week 주간 모음, notices AC-7423.1). 탭 옆 안 읽은 수(NoticeBadge)가 보이게 주요 메뉴다.
  // 원장만 본다 — 데스크는 DESK_PATHS 밖이라 탭이 없고 주소로 와도 DeskGate가 막는다
  { label: '고시·공지', path: '/notices', href: '/notices', ready: true, primary: true },
  { label: '환자', path: '/patients', href: '/patients', ready: true, primary: true },
  // 업무일지 /worklog — 주요 메뉴, 수납일지 바로 왼쪽(nav-worklog AC-5801.1)
  { label: '업무일지', path: '/worklog', href: '/worklog', ready: true, primary: true },
  // 수납일지 화면 /sunap — 매일 쓰는 화면이라 주요 메뉴(sunap-ilji AC-4907.1)
  { label: '수납일지', path: '/sunap', href: '/sunap', ready: true, primary: true },
  // 예약 화면 /calendar — 구글 캘린더 대신 쓰는 예약표, 주요 메뉴(clinic-calendar AC-5905.10)
  { label: '예약', path: '/calendar', href: '/calendar', ready: true, primary: true },
  // 카톡알림 화면 /kakao(안 탭 ?s=) — 예약 바로 다음(kakao-alimtalk AC-11301.1). 데스크는 탭 띠에서 쓴다(DESK_PATHS). 원장은 환자 탭 도구 줄(/patients?tool=kakao)에서 열어
  // 원장 탭 띠에는 없다(TabBar). 관리자만 보는 탭 숨김은 환자를 따라간다(accessPath). 시험판이라 대시보드 목차(briefing/features.ts)에는 아직 없다
  { label: '카톡알림', path: '/kakao', href: '/kakao', ready: true, primary: true },
  { label: 'AI 리포트', path: '/ai-report', href: '/ai-report', ready: true, primary: false },
  { label: '서식', path: '/forms', href: '/forms', ready: true, primary: false }, // 휴진 안내 서식 화면(forms AC-3501.1)
  // 직원 화면 /staff(명단·근무표·휴가·급여, staff AC-7611.1). 원장만 본다 — 데스크는 DESK_PATHS 밖이라 탭이 없고 주소로 와도 DeskGate가 막는다
  { label: '직원', path: '/staff', href: '/staff', ready: true, primary: false },
  // 재고 화면 /inventory(목록·세기·들어온 기록·달별, inventory AC-7512.1). [더보기] 판 자리 그대로. 원장만 본다 — 데스크는 DESK_PATHS 밖이라 탭이 없다
  { label: '재고', path: '/inventory', href: '/inventory', ready: true, primary: false },
  // 주소록 화면 /contacts — 원장(의원) 계정만, [더보기] 판(contacts AC-6508.1). 데스크는 DESK_MENU에 없고 DeskGate가 막는다(AC-6508.3)
  { label: '주소록', path: '/contacts', href: '/contacts', ready: true, primary: false },
  // 설정 화면 /settings(precheck AC-012.6). 비트 PC 연결(/claim/setup)에 있어도 설정 탭이 지금 탭이다.
  // SetupScreen의 [청구·연락]은 이 href로 가는 링크가 된다
  { label: '설정', path: '/settings', href: '/settings', owns: ['/claim/setup'], ready: true, primary: false },
]

/** 주요 메뉴 아홉(MENU 차례). 원장 탭 띠는 이 가운데 카톡알림을 뺀 여덟이다(TabBar) */
export const PRIMARY_MENU: readonly MenuItem[] = MENU.filter((item) => item.primary)
/** [더보기] 판의 나머지(MENU 차례) */
export const MORE_MENU: readonly MenuItem[] = MENU.filter((item) => !item.primary)

// 입지 분석 /location — 관리자(승인된 병원 + admins 줄)만 보는 탭(specs/location AC-7901.1). MENU·목차·준비 중 목록 밖이다.
// [더보기] 판이 관리자에게만 주소록 다음·설정 앞에 끼우고(데스크는 늘 없음), 그 경로는 문지기가 관리자 경로로 본다(lib/auth/gate.ts, AC-7901.2).
// /location만 자기 CSP(카카오 origin)를 쓰므로 이 탭을 오가는 셸 링크는 평범한 <a>다(MoreMenu.tsx ShellLink)
export const LOCATION_TAB: MenuItem = { label: '입지 분석', path: '/location', href: '/location', ready: true, primary: false }

// 자료실 /library — 관리자가 올린 설치 파일·설명서를 승인된 사람 모두(원장·데스크·관리자)가 받는 탭(specs/library AC-8108.1, ADR-051).
// MENU·대시보드 목차·준비 중 목록·'관리자만 보는 탭' 목록(TAB_ACCESS_MENU) 밖이라 숨김 판정(adminOnlyTabs·isHiddenPath·TabGate)에 들지 않는다 → 늘 보인다.
// [더보기] 판이 설정 바로 앞에 끼우고(관리자는 입지 분석 다음, MoreMenu.tsx), 데스크는 [더보기]가 없어 탭 띠 끝에 둔다(DESK_TABS)
export const LIBRARY_TAB: MenuItem = { label: '자료실', path: '/library', href: '/library', ready: true, primary: false }

// 공지사항 /announce — 관리자가 올린 글을 모든 의원의 원장이 읽는 탭(specs/announce REQ-2759 AC-2759.1).
// 자료실처럼 MENU·대시보드 목차·준비 중 목록·'관리자만 보는 탭' 목록(TAB_ACCESS_MENU) 밖이라 숨김 판정(adminOnlyTabs·isHiddenPath·TabGate)에 들지 않는다 → 늘 보인다.
// TabBar가 원장·관리자 탭 띠에서 고시·공지와 함께 '공지' 자리(NOTICE_MEMBERS, 관리자는 그 뒤에 칸막이와 컨설팅)에 두고 안 읽은 수를 합 숫자(NoticeSumBadge)에 더한다(specs/tab-tidy AC-16902.3). [더보기] 판에는 없다(MoreMenu 그대로).
// 데스크는 DESK_TABS·isDeskPath 밖이라 탭이 없고 주소로 와도 DeskGate가 막는다(AC-2759.4)
export const ANNOUNCE_TAB: MenuItem = { label: '공지사항', path: '/announce', href: '/announce', ready: true, primary: false }

// 내 일정 /schedule — 원장·관리자가 자기 계정(의원)의 업무 일정을 적는 탭(specs/schedule REQ-10111 AC-10111.1, ADR-069). 이름은 환자 '예약'과 헷갈리지 않게 '내 일정'(specs/tab-tidy AC-16903.1).
// 공지사항처럼 MENU·대시보드 목차·준비 중 목록·'관리자만 보는 탭' 목록(TAB_ACCESS_MENU) 밖이라 숨김 판정(adminOnlyTabs·isHiddenPath·TabGate)에 들지 않는다 → 원장·관리자에게 늘 보인다.
// TabBar가 원장·관리자 탭 띠의 업무일지 묶음(업무일지 다음·MediAi 앞, OWNER_TAB_GROUPS)에 둔다. [더보기] 판에는 없다(MoreMenu 그대로).
// 데스크는 DESK_TABS·isDeskPath 밖이라 탭이 없고 주소로 와도 DeskGate가 막는다(AC-10111.3).
// 관리자가 다른 의원을 보는 중이면 viewPaths.ts VIEW_HIDDEN_TABS의 /schedule로 탭을 숨기고 ViewGate가 /dashboard로 돌린다(AC-10111.4)
export const SCHEDULE_TAB: MenuItem = { label: '내 일정', path: '/schedule', href: '/schedule', ready: true, primary: false }

// MediAi /mediai — 원장(팀장)·관리자가 병원 메뉴얼을 묻고 로컬 AI 답을 받는 탭(specs/mediai REQ-13007 AC-13007.1, ADR-079).
// ERP 마감처럼 MENU·대시보드 목차·준비 중 목록 밖이지만 '관리자만 보는 탭' 목록(TAB_ACCESS_MENU)에는 든다 → 주 관리자가 풀기 전에는 관리자에게만 보인다(AC-13007.2).
// TabBar가 원장·관리자 탭 띠의 업무일지 묶음 끝(내 일정 다음, OWNER_TAB_GROUPS)에 둔다. [더보기] 판에는 없다(MoreMenu 그대로).
// 데스크는 DESK_TABS·isDeskPath 밖이라 탭이 늘 없다. 주소로 오면 관리자만일 때는 TabGate가 /dashboard로 보내 데스크의 첫 탭으로 가고, 풀려 있으면 DeskGate가 막는다(AC-13007.3).
// 관리자가 다른 의원을 보는 중이면 viewPaths.ts VIEW_HIDDEN_TABS의 /mediai로 탭을 숨기고 ViewGate가 /dashboard로 돌린다(AC-13007.4).
// AI 컴퓨터 창 /mediai/computer는 앱 틀 밖(app/(mediai))이라 이 탭 줄·막기를 쓰지 않고 그 페이지가 스스로 본다
export const MEDIAI_TAB: MenuItem = { label: 'MediAi', path: '/mediai', href: '/mediai', ready: true, primary: false }

// ERP 마감 /erp — 원장·관리자가 자기 의원 마감 숫자를 표로 만들어 ERP 마감일지에 채우는 탭(specs/erp-tab REQ-11409 AC-11409.1).
// 내 일정처럼 MENU·대시보드 목차·준비 중 목록 밖이지만, 내 일정과 달리 '관리자만 보는 탭' 목록(TAB_ACCESS_MENU)에는 든다 → 주 관리자가 풀기 전에는 관리자에게만 보인다(AC-11409.4).
// TabBar가 원장·관리자 탭 띠의 돈 묶음 끝(수입지출 다음, OWNER_TAB_GROUPS)에 둔다. [더보기] 판에는 없다(MoreMenu 그대로).
// 데스크는 DESK_TABS·isDeskPath 밖이라 탭이 늘 없다. 주소로 오면 관리자만일 때는 TabGate가 /dashboard로 보내고, 풀려 있으면 DeskGate가 막는다(AC-11409.2).
// 관리자가 다른 의원을 보는 중이면 viewPaths.ts VIEW_HIDDEN_TABS의 /erp로 탭을 숨기고 ViewGate가 /dashboard로 돌린다(AC-11409.3)
export const ERP_TAB: MenuItem = { label: 'ERP 마감', path: '/erp', href: '/erp', ready: true, primary: false }

// 수입지출 /cashbook — 원장·관리자가 자기 의원에 들어온 돈 · 나간 돈 · 남은 돈과 재료비 비율을 달마다 보는 탭(specs/cashbook REQ-13501 AC-13501.1, ADR-084).
// ERP 마감처럼 MENU·대시보드 목차·준비 중 목록 밖이지만 '관리자만 보는 탭' 목록(TAB_ACCESS_MENU)에는 든다 → 주 관리자가 풀기 전에는 관리자에게만 보인다(AC-13501.2).
// TabBar가 원장·관리자 탭 띠의 돈 묶음(수납일지 다음·ERP 마감 앞, OWNER_TAB_GROUPS)에 둔다. [더보기] 판에는 없다(MoreMenu 그대로).
// 데스크는 DESK_TABS·isDeskPath 밖이라 탭이 늘 없다. 주소로 오면 관리자만일 때는 TabGate가 /dashboard로 보내고, 풀려 있으면 DeskGate가 막는다(AC-13501.3).
// 관리자가 다른 의원을 보는 중이면 viewPaths.ts VIEW_HIDDEN_TABS 끝의 /cashbook으로 탭을 숨기고 ViewGate가 /dashboard로 돌린다(AC-13501.4)
export const CASHBOOK_TAB: MenuItem = { label: '수입지출', path: '/cashbook', href: '/cashbook', ready: true, primary: false }

// 컨설팅 /consulting — 관리자(승인된 병원 + admins 줄)만 보는 탭(specs/consulting REQ-13201 AC-13201.1). 그 아래 여덟 주소까지 화면 아홉은 왼쪽 메뉴(components/consulting/ConsultingNav)로 오간다.
// 입지 분석처럼 MENU·대시보드 목차·준비 중 목록·'관리자만 보는 탭' 목록(TAB_ACCESS_MENU) 밖이고, 그 경로는 문지기가 관리자 경로로 본다(lib/auth/gate.ts, AC-13201.2).
// TabBar가 관리자 탭 띠 맨 끝(공지 자리 다음 칸막이 뒤, [더보기] 왼쪽 — ADMIN_TAB_GROUPS)에, MoreMenu가 관리자 [더보기] 판의 입지 분석 다음에 둔다. 관리자 아닌 원장·데스크에게는 없다.
// 의원과 상관없는 관리자 화면이라 다른 의원을 보는 중에도 띠·읽기만이 붙지 않는다(viewPaths.ts·lib/supabase/viewKey.ts isAdminScreen, AC-13201.4)
export const CONSULTING_TAB: MenuItem = { label: '컨설팅', path: '/consulting', href: '/consulting', ready: true, primary: false }

// 탭 띠 묶음 (specs/tab-tidy REQ-16901·REQ-16902, design.md 1절, 시안 docs/mockups/tab-tidy ?s=owner·admin).
// 원장·관리자 탭 띠는 같은 종류끼리 묶어 사이에 칸막이를 둔다: 숫자 보기 | 환자 진료 | 돈 | 의원 일 | 소식, 관리자는 그 뒤에 컨설팅.
// 묶음 항목은 위 목록(MENU · 따로 둔 상수)의 항목 그대로다 — 새 탭을 짓지 않는다. 카톡알림은 지금처럼 탭 띠에 없다(환자 탭 안 도구, kakao-alimtalk AC-11301.1).
// 고시·공지(/notices)와 공지사항(/announce)은 목록에 둘로 남고(설정 목록 · 막기 · 지금 탭 판정이 그대로 쓰게), 탭 띠에서만 '공지' 자리 하나로 그린다(NOTICE_MEMBERS 가운데 보이는 것들)

/** 탭 띠의 '공지' 자리 이름(specs/tab-tidy AC-16902.1) */
export const NOTICE_TAB_LABEL = '공지'
/** '공지' 자리의 둘: MENU의 고시·공지 항목과 공지사항(ANNOUNCE_TAB). 보이는 첫 항목의 주소로 간다(고시·공지가 보이면 /notices, 아니면 /announce) */
export const NOTICE_MEMBERS: readonly MenuItem[] = [MENU.find((item) => item.path === '/notices')!, ANNOUNCE_TAB]
/** 탭 띠 한 칸: 탭 하나 또는 '공지' 자리 */
export type TabSlot = MenuItem | 'notice'

const menuItem = (path: MenuPath): MenuItem => MENU.find((item) => item.path === path)!
/** 원장 탭 띠 묶음 다섯(AC-16901.1): 대시보드 · 통계 | 환자 · 예약 · 청구 | 수납일지 · 수입지출 · ERP 마감 | 업무일지 · 내 일정 · MediAi | 공지 */
export const OWNER_TAB_GROUPS: readonly (readonly TabSlot[])[] = [
  [menuItem('/dashboard'), menuItem('/stats')],
  [menuItem('/patients'), menuItem('/calendar'), menuItem('/claim')],
  [menuItem('/sunap'), CASHBOOK_TAB, ERP_TAB],
  [menuItem('/worklog'), SCHEDULE_TAB, MEDIAI_TAB],
  ['notice'],
]
/** 관리자 탭 띠 묶음(AC-16901.2): 원장 묶음 다섯 다음에 [컨설팅] */
export const ADMIN_TAB_GROUPS: readonly (readonly TabSlot[])[] = [...OWNER_TAB_GROUPS, [CONSULTING_TAB]]

// 관리자만, 계정 메뉴 첫 항목(REQ-304)
export const ADMIN_LINK: { label: '가입 승인'; href: '/admin' } = { label: '가입 승인', href: '/admin' }

/** 그 경로이거나 그 아래 경로 */
export const isUnder = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`)

// 데스크 계정(desk-feedback REQ-6306, ADR-031): 탭은 업무일지·수납일지·예약·카톡알림 넷과 끝의 자료실(specs/library AC-8108.3)이고 첫 화면은 수납일지다.
// 다른 주소는 DeskGate가 막힌 화면으로 바꾼다(자료는 서버 RLS가 막는다). 비트 PC 연결 화면(/claim/setup)만 탭 밖에서 연다(desk-setup)
const DESK_PATHS: readonly MenuPath[] = ['/worklog', '/sunap', '/calendar', '/kakao']
/** 데스크 네 탭(MENU 차례, MENU 항목 그대로). 첫 화면(deskHomeOf)은 이 넷에서 고른다 */
export const DESK_MENU: readonly MenuItem[] = MENU.filter((item) => DESK_PATHS.includes(item.path))
/** 데스크 탭 띠: 네 탭 다음 끝(카톡알림 다음)에 자료실(specs/library AC-8108.3, 시안 ?s=desk) — 다섯 */
export const DESK_TABS: readonly MenuItem[] = [...DESK_MENU, LIBRARY_TAB]
/** 데스크 첫 화면. 로그인 뒤 첫 주소 /dashboard는 여기로 바꾼다 */
export const DESK_HOME: MenuPath = '/sunap'
// 탭은 아니지만 데스크도 여는 주소: 비트 PC 연결 화면(desk-setup AC-7001.1 — 데스크 PC에 확장·도우미를 깔고 연결한다)과
// 설정 › 구글 캘린더(spec google-link AC-8540.3, design.md 2절 표 12 — 보기만, 칸·단추 잠금은 그 화면이 한다). 다른 설정 주소는 그대로 막는다
const DESK_EXTRA: readonly string[] = ['/claim/setup', '/settings/google-calendar']
/** 데스크가 열 수 있는 주소: 탭 띠 다섯 주소(네 탭·자료실)와 비트 PC 연결 화면·설정 › 구글 캘린더, 그 아래 */
export const isDeskPath = (pathname: string) => [...DESK_TABS.map((item) => item.path), ...DESK_EXTRA].some((base) => isUnder(pathname, base))

/** 지금 화면의 탭 이름. 탭(MENU와 LOCATION_TAB·LIBRARY_TAB·SCHEDULE_TAB·MEDIAI_TAB·ERP_TAB·CASHBOOK_TAB·ANNOUNCE_TAB·CONSULTING_TAB)의 path·owns 중 가장 길게 맞는 경로가 이긴다(/claim/setup은 청구 /claim보다 설정 /claim/setup이 길게 맞는다, AC-302.4) */
export function currentMenuLabel(pathname: string): MenuLabel | null {
  let best: { label: MenuLabel; length: number } | null = null
  for (const item of [...MENU, LOCATION_TAB, LIBRARY_TAB, SCHEDULE_TAB, MEDIAI_TAB, ERP_TAB, CASHBOOK_TAB, ANNOUNCE_TAB, CONSULTING_TAB]) {
    for (const base of [item.path, ...(item.owns ?? [])]) {
      if (isUnder(pathname, base) && (best === null || base.length > best.length)) {
        best = { label: item.label, length: base.length }
      }
    }
  }
  return best?.label ?? null
}

// 관리자만 보는 탭 (multi-admin REQ-7706, design.md '탭 목록 함수', ADR-042). 주 관리자가 설정에서 고른 탭은 관리자가 아닌
// 원장·데스크 계정의 메뉴에서 빠지고, 주소로 와도 대시보드로 돌아간다. 목록은 공용 표 tab_access(경로·관리자만 참거짓)이고
// DB에 줄이 없는 탭은 관리자만이다(새로 생긴 탭은 처음엔 관리자만). 보이기만 막는다 — 자료 권한(RLS)은 그대로다
const ALWAYS_SHOWN: readonly MenuPath[] = ['/dashboard', '/settings']
/** '관리자만 보는 탭' 목록(MENU 차례, 대시보드·설정 뺌 — 늘 보임). MENU 밖 MediAi·ERP 마감·수입지출은 카톡알림 바로 다음에 이 차례로 끼운다(specs/mediai AC-13007.2, specs/erp-tab AC-11409.4, specs/cashbook AC-13501.2). 16개 */
export const TAB_ACCESS_MENU: readonly MenuItem[] = MENU.filter((item) => !ALWAYS_SHOWN.includes(item.path)).flatMap((item) =>
  item.path === '/kakao' ? [item, MEDIAI_TAB, ERP_TAB, CASHBOOK_TAB] : [item],
)

/** 설정 목록에서 그 탭을 켜고 끄는 탭. 카톡알림은 환자 탭 안에 있어 환자를 따라가고(kakao-alimtalk AC-11301.1, 줄이 없다) 나머지는 자기 자신이다 */
export const accessPath = (path: MenuPath): MenuPath => (path === '/kakao' ? '/patients' : path)

/** tab_access 한 줄 */
export type TabAccessRow = { path: string; adminOnly: boolean }

/** 답 모양 검사: [{ path: string, admin_only: boolean }]만 → TabAccessRow[](두 칸만 옮김), 하나라도 틀리면 null(막는 쪽) */
export function toTabAccessRows(data: unknown): TabAccessRow[] | null {
  if (!Array.isArray(data)) return null
  const rows: TabAccessRow[] = []
  for (const row of data as unknown[]) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return null
    const { path, admin_only: adminOnly } = row as Record<string, unknown>
    if (typeof path !== 'string' || typeof adminOnly !== 'boolean') return null
    rows.push({ path, adminOnly })
  }
  return rows
}

/** 관리자가 아닌 계정에게 숨길 탭: TAB_ACCESS_MENU 가운데 줄이 없거나 adminOnly 참(MENU 차례). 목록 밖 줄은 버린다.
 *  같은 경로에 참·거짓 줄이 함께 오면 숨긴다(막는 쪽). 카톡알림은 환자와 자기 줄이 둘 다 모두에게일 때만 보인다(새로 저장하기 전에는 저절로 열리지 않게) */
export function adminOnlyTabs(rows: readonly TabAccessRow[]): MenuPath[] {
  const shown = (path: MenuPath) => {
    const mine = rows.filter((row) => row.path === path)
    return mine.length > 0 && mine.every((row) => !row.adminOnly)
  }
  return TAB_ACCESS_MENU.filter((item) => !shown(item.path) || !shown(accessPath(item.path))).map((item) => item.path)
}

/** 지금 주소가 숨긴 탭 자리인가 — path·owns 중 가장 길게 맞는 자리(currentMenuLabel이 고르는 탭)가 숨긴 탭이면 참.
 *  /claim/setup은 설정 탭 자리라 청구를 숨겨도 거짓, 대시보드·설정·가입 승인·탭 밖 주소는 늘 거짓 */
export function isHiddenPath(pathname: string, hidden: readonly MenuPath[]): boolean {
  const label = currentMenuLabel(pathname)
  const tab = TAB_ACCESS_MENU.find((item) => item.label === label)
  return tab !== undefined && hidden.includes(tab.path)
}

/** 데스크 첫 화면: DESK_HOME, 숨겼으면 DESK_MENU 차례로 숨기지 않은 첫 탭(수납일지 → 업무일지 → 예약 → 카톡알림). 넷 다 숨김이면 null */
export function deskHomeOf(hidden: readonly MenuPath[]): MenuPath | null {
  const order = [DESK_HOME, ...DESK_MENU.map((item) => item.path).filter((path) => path !== DESK_HOME)]
  return order.find((path) => !hidden.includes(path)) ?? null
}
