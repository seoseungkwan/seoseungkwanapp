import { describe, expect, it } from 'vitest'
import { MENU } from './menu'
import { VIEW_HIDDEN_TABS, isAdminScreen, isViewBlockedPath } from './viewPaths'

// 보는 중 빼는 탭 · 관리자 화면 주소 (admin-view REQ-8007 AC-8007.3, design.md '읽기만 바탕'·기본값 5).
// 보는 중에는 예약·환자·청구·카톡알림 탭이 없고 그 주소(그 아래 포함, 비트 PC 연결 /claim/setup도)는 막힌다.
// 관리자 화면(/admin과 그 아래)은 의원과 상관없어 보는 중에도 띠·숨김이 없다. menu.ts는 읽기만 한다(고치지 않음)

const HIDDEN = ['/calendar', '/patients', '/claim', '/kakao'] // 카톡알림은 예약 탭과 같이(kakao-alimtalk AC-11301.3)
// schedule AC-10111.4: 그 네 주소 다음에 일정(/schedule, MENU 밖 SCHEDULE_TAB)이 더해졌다 — 앞 넷의 뜻·차례는 그대로
// erp-tab AC-11409.3: 그다음에 ERP 마감(/erp, MENU 밖 ERP_TAB)이 더해졌다 — 앞 다섯은 그대로
// mediai AC-13007.4: 그다음에 MediAi(/mediai, MENU 밖 MEDIAI_TAB)가 더해졌다 — 앞 여섯은 그대로
// cashbook AC-13501.4: 그다음 끝에 수입지출(/cashbook, MENU 밖 CASHBOOK_TAB)이 더해졌다 — 앞 일곱은 그대로
const MENU_PART = (paths: readonly string[]) => paths.slice(0, 4)

describe('AC-8007.3 VIEW_HIDDEN_TABS — 예약·환자·청구·카톡알림, MENU 차례', () => {
  it('AC-8007.3·AC-10111.4·AC-11301.3·AC-11409.3·AC-13007.4·AC-13501.4: 예약·환자·청구·카톡알림 네 주소이고, 차례는 menu.ts MENU 차례다(그다음 일정·ERP 마감·MediAi, 끝에 수입지출)', () => {
    const inMenuOrder = MENU.filter((item) => HIDDEN.includes(item.path)).map((item) => item.path)
    expect(inMenuOrder).toHaveLength(4)
    expect(MENU_PART(VIEW_HIDDEN_TABS)).toEqual(inMenuOrder)
    expect(MENU_PART(VIEW_HIDDEN_TABS).sort()).toEqual([...HIDDEN].sort())
    expect(VIEW_HIDDEN_TABS.slice(4)).toEqual(['/schedule', '/erp', '/mediai', '/cashbook'])
    expect(VIEW_HIDDEN_TABS).toHaveLength(8)
  })

  it('AC-8007.3·AC-10111.4·AC-11301.3·AC-11409.3·AC-13007.4·AC-13501.4: 앞 네 주소는 MENU의 예약·환자·청구·카톡알림 탭이다(그다음 /schedule·/erp·/mediai·/cashbook은 MENU 밖)', () => {
    const labels = MENU_PART(VIEW_HIDDEN_TABS).map((path) => MENU.find((item) => item.path === path)?.label)
    expect([...labels].sort()).toEqual(['예약', '청구', '환자', '카톡알림'].sort())
    expect(MENU.map((item) => item.path as string)).not.toContain('/schedule')
    expect(MENU.map((item) => item.path as string)).not.toContain('/erp')
    expect(MENU.map((item) => item.path as string)).not.toContain('/mediai')
    expect(MENU.map((item) => item.path as string)).not.toContain('/cashbook')
  })
})

describe('AC-8007.3·AC-11301.3 isViewBlockedPath — 그 넷과 그 아래 주소만', () => {
  it.each([
    '/calendar',
    '/calendar/',
    '/calendar/2026-11-24',
    '/patients',
    '/patients/x',
    '/claim',
    '/claim/',
    '/claim/setup',
    '/claim/setup/more',
    '/claim/rules',
    '/kakao',
    '/kakao/',
  ])('AC-8007.3: %s → 참', (path) => {
    expect(isViewBlockedPath(path)).toBe(true)
  })

  it.each([
    '/claims',
    '/claimx',
    '/calendars',
    '/kakaox',
    '/patient',
    '/patientsx',
    '/dashboard',
    '/admin',
    '/admin/compare',
    '/consulting',
    '/consulting/work',
    '/stats',
    '/notices',
    '/worklog',
    '/sunap',
    '/staff',
    '/inventory',
    '/contacts',
    '/location',
    '/settings',
    '/ai-report',
    '/forms',
    '/',
    '',
    'claim',
    '/x/claim',
  ])('AC-8007.3: %j → 거짓', (path) => {
    expect(isViewBlockedPath(path)).toBe(false)
  })
})

describe('AC-8007.3·AC-13201.4 isAdminScreen — /admin·/consulting과 그 아래만', () => {
  it.each(['/admin', '/admin/', '/admin/compare', '/admin/compare/x', '/consulting', '/consulting/', '/consulting/work', '/consulting/report/x'])('AC-8007.3·AC-13201.4: %s → 참', (path) => {
    expect(isAdminScreen(path)).toBe(true)
  })

  it.each(['/administrator', '/admins', '/adminx', '/consultings', '/consulting-x', '/consult', '/x/consulting', '/location', '/dashboard', '/settings', '/claim', '/', '', 'admin', '/x/admin'])(
    'AC-8007.3: %j → 거짓',
    (path) => {
      expect(isAdminScreen(path)).toBe(false)
    },
  )
})
