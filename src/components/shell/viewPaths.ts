import { CONSULTING_TAB, isUnder, type MenuPath } from './menu'

// 보는 중 빼는 탭 · 관리자 화면 주소 (admin-view REQ-8007 AC-8007.3, design.md '읽기만 바탕'·기본값 5).
// 보는 중에는 예약·환자·청구·카톡알림(환자 이름이 있는 예약 탭과 같이, specs/kakao-alimtalk AC-11301.3) 탭이 없고(MENU 차례), 그 주소와 그 아래(비트 PC 연결 /claim/setup 포함)는 ViewGate가 대시보드로 돌린다.
// 관리자 화면(/admin과 그 아래 /admin/compare, 컨설팅 /consulting과 그 아래 — specs/consulting AC-13201.4)은 의원과 상관없어 보는 중에도 띠·숨김·읽기만이 없다
// 일정(/schedule, MENU 밖 SCHEDULE_TAB)은 그 계정 자기 일정이라 보는 중에도 숨기고 막는다 — 네 탭 다음(specs/schedule AC-10111.4).
// ERP 마감(/erp, MENU 밖 ERP_TAB)도 이 PC의 자기 의원 비트·ERP를 다루는 탭이라 숨기고 막는다 — 일정 다음(specs/erp-tab AC-11409.3).
// MediAi(/mediai, MENU 밖 MEDIAI_TAB)는 보는 중이면 DB가 읽기·묻기를 모두 막으므로 숨기고 막는다 — ERP 마감 다음(specs/mediai AC-13007.4).
// 수입지출(/cashbook, MENU 밖 CASHBOOK_TAB)은 급여 · 월세가 보이는 그 의원 원장만의 화면이고 보는 중이면 DB가 읽기·쓰기를 모두 막으므로 숨기고 막는다 — 맨 끝(specs/cashbook AC-13501.4).
// AppShell의 숨김 합치기(탭 띠에서 빼기)와 ViewGate(그 주소와 그 아래를 /dashboard로)가 이 목록을 그대로 쓴다

/** 보는 중 숨기는 탭(MENU 차례: 청구 · 환자 · 예약 · 카톡알림, 그다음 MENU 밖 일정 · ERP 마감 · MediAi · 수입지출) */
export const VIEW_HIDDEN_TABS = ['/claim', '/patients', '/calendar', '/kakao', '/schedule', '/erp', '/mediai', '/cashbook'] as const satisfies readonly MenuPath[]

/** 보는 중 막는 주소: 예약·카톡알림·환자·청구·일정·ERP 마감·MediAi·수입지출과 그 아래(/claim/setup·/mediai/computer 포함) */
export const isViewBlockedPath = (pathname: string): boolean => VIEW_HIDDEN_TABS.some((base) => isUnder(pathname, base))

/** 관리자 화면: /admin·/consulting과 그 아래만. lib/supabase/viewKey.ts의 isAdminScreen과 같은 규칙 */
export const isAdminScreen = (pathname: string): boolean => isUnder(pathname, '/admin') || isUnder(pathname, CONSULTING_TAB.path)
