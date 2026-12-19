// @vitest-environment jsdom
import type { Metadata } from 'next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { notReadyFeature, type NotReadyPath } from '@/components/common/notReadyFeatures'
import { DEMO_TITLES } from '@/components/demo/paths'
import { MENU } from '@/components/shell/menu'
import { guardPage } from '@/lib/auth/guard.server'
import type { Hospital, Me } from '@/lib/auth/hospital.server'

// 시험마다 그 페이지를 처음 불러온다 — 무거운 화면(/dashboard·/stats)은 다른 시험과 나란히 돌 때 5초를 넘긴다. 시간만 늘린다(보는 것은 그대로)
vi.setConfig({ testTimeout: 60_000 })

// 화면마다 브라우저 탭 이름 (ui-90 REQ-402, design.md '탭 이름'). 뿌리 template과 페이지마다의 metadata.title을 읽어 본다.
// 앱 틀 레이아웃의 template(AC-402.3)은 (app)/layout.test.tsx가 본다. 그린 결과(브라우저 탭)는 TASK-19가 세 폭에서 잰다

// 뿌리 레이아웃은 next/font/local을 부른다 → 빌드 밖에서는 같은 모양의 빈 글꼴로 바꾼다
vi.mock('next/font/local', () => ({ default: () => ({ className: '', variable: '--font-pretendard' }) }))
// 병원 상태로 어디로 보낼지는 lib/auth/guard.server.test.ts가 본다. 여기서는 /pending 탭 이름이 받은 상태를 따르는지만
vi.mock('@/lib/auth/guard.server', () => ({ guardPage: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))

const guard = vi.mocked(guardPage)
const HOSPITAL: Hospital = {
  id: 'h1',
  name: '가나 정형외과의원',
  applicantName: '홍길동',
  phone: null,
  email: 'manager@example.com',
  status: 'pending',
  createdAt: '2026-10-28T01:23:45+00:00',
}
const me = (status: Hospital['status']): Me => ({ email: 'manager@example.com', hospital: { ...HOSPITAL, status }, isAdmin: false })

beforeEach(() => {
  guard.mockReset()
})

// 페이지 모듈의 고정 metadata (generateMetadata가 아니라)
const staticTitle = async (load: () => Promise<{ metadata?: Metadata }>) => (await load()).metadata?.title

describe('AC-402.1: 뿌리 레이아웃의 탭 이름 틀', () => {
  it("AC-402.1: src/app/layout.tsx의 metadata.title은 { template: '%s · 병원 업무 도구', default: '병원 업무 도구' }다", async () => {
    expect(await staticTitle(() => import('./layout'))).toEqual({ template: '%s · 병원 업무 도구', default: '병원 업무 도구' })
  })
})

describe('AC-402.2: 입구 페이지의 탭 이름', () => {
  it.each([
    { path: '/', title: '숫자로 보는 우리 의원', load: () => import('./page') },
    { path: '/login', title: '로그인', load: () => import('./login/page') },
    { path: '/signup', title: '가입 신청', load: () => import('./(onboarding)/signup/page') },
  ])('AC-402.2: $path 페이지의 metadata.title은 $title이다', async ({ title, load }) => {
    expect(await staticTitle(load)).toBe(title)
  })

  it('AC-402.2: /pending은 generateMetadata — 승인 대기면 "승인 대기", 거절이면 "가입 승인 안 됨"(guard가 읽은 상태)', async () => {
    const { generateMetadata, metadata } = (await import('./(onboarding)/pending/page')) as {
      generateMetadata?: () => Promise<Metadata>
      metadata?: Metadata
    }
    expect(metadata, '상태마다 달라 고정 metadata를 두지 않는다').toBeUndefined()
    expect(typeof generateMetadata).toBe('function')
    guard.mockResolvedValue(me('pending'))
    expect((await generateMetadata!()).title).toBe('승인 대기')
    guard.mockResolvedValue(me('rejected'))
    expect((await generateMetadata!()).title).toBe('가입 승인 안 됨')
    expect(guard.mock.calls.every(([path]) => path === '/pending')).toBe(true)
  })
})

// 앱 페이지 35개 (탭 15개 + 관리자만 보는 컨설팅 아홉 /consulting… + /claim/setup + /admin + 관리자만 보는 /location·/admin/compare + 모두 보는 /library + 설정 › 구글 캘린더 /settings/google-calendar + 원장·관리자의 /announce·/schedule·/erp·/mediai·/cashbook). 매출 탭은 없다(/revenue는 next.config가 /stats로 넘긴다, stats-revenue AC-4110.2)
// /location·/library·/announce·/schedule·/erp·/mediai·/cashbook은 MENU 밖이라 글자로 더한다(같은 Phase의 LOCATION_TAB·LIBRARY_TAB·ANNOUNCE_TAB·SCHEDULE_TAB을 부르지 않음, location TASK-44 · library TASK-3 · announce TASK-4 · schedule TASK-6)
const APP_PAGES: Array<{ path: string; title: string; load: () => Promise<{ metadata?: Metadata }> }> = [
  { path: '/dashboard', title: '대시보드', load: () => import('./(app)/dashboard/page') },
  { path: '/stats', title: '통계', load: () => import('./(app)/stats/page') },
  // 진짜 화면이 생겨 준비 중 목록에 없다(AC-714.3)
  { path: '/ai-report', title: 'AI 리포트', load: () => import('./(app)/ai-report/page') },
  { path: '/forms', title: '서식', load: () => import('./(app)/forms/page') }, // 화면이 있는 탭(forms AC-3501.3)
  { path: '/notices', title: '고시·공지', load: () => import('./(app)/notices/page') }, // 화면이 있는 탭(notices AC-7423.2)
  { path: '/inventory', title: '재고', load: () => import('./(app)/inventory/page') }, // 화면이 있는 탭(inventory AC-7512.1)
  { path: '/contacts', title: '주소록', load: () => import('./(app)/contacts/page') }, // 화면이 있는 탭(contacts AC-6508.2)
  { path: '/staff', title: '직원', load: () => import('./(app)/staff/page') }, // 화면이 있는 탭(staff AC-7611.1·AC-7611.2)
  { path: '/worklog', title: '업무일지', load: () => import('./(app)/worklog/page') },
  { path: '/sunap', title: '수납일지', load: () => import('./(app)/sunap/page') },
  { path: '/calendar', title: '예약', load: () => import('./(app)/calendar/page') }, // 예약 탭(clinic-calendar AC-5905.10)
  { path: '/kakao', title: '카톡알림', load: () => import('./(app)/kakao/page') }, // 카톡알림 탭(kakao-alimtalk AC-11301.2)
  { path: '/claim', title: '청구', load: () => import('./(app)/claim/page') },
  { path: '/patients', title: '환자', load: () => import('./(app)/patients/page') }, // 화면이 있는 탭(patients AC-610.1)
  { path: '/claim/setup', title: '비트 PC 연결', load: () => import('./(app)/claim/setup/page') },
  { path: '/settings', title: '설정', load: () => import('./(app)/settings/page') },
  // 설정 › 구글 캘린더(google-link AC-8540.3·AC-8540.4) — 설정 탭 자리 안 새 페이지, 데스크도 연다(보기만)
  { path: '/settings/google-calendar', title: '구글 캘린더', load: () => import('./(app)/settings/google-calendar/page') },
  { path: '/admin', title: '가입 승인', load: () => import('./(app)/admin/page') },
  { path: '/admin/compare', title: '의원 비교', load: () => import('./(app)/admin/compare/page') }, // 관리자만(admin-view AC-8017.1)
  { path: '/location', title: '입지 분석', load: () => import('./(app)/location/page') }, // 관리자만(location AC-7901.2)
  { path: '/library', title: '자료실', load: () => import('./(app)/library/page') }, // 승인된 사람 모두(library AC-8105.1)
  { path: '/announce', title: '공지사항', load: () => import('./(app)/announce/page') }, // 원장·관리자(announce AC-2755.1, 데스크는 DeskGate가 막음)
  { path: '/schedule', title: '내 일정', load: () => import('./(app)/schedule/page') }, // 원장·관리자 자기 일정(schedule AC-10111.5, 이름 '내 일정' tab-tidy AC-16903.2, 데스크는 DeskGate·보는 중은 ViewGate가 막음)
  { path: '/erp', title: 'ERP 마감', load: () => import('./(app)/erp/page') }, // 원장·관리자(erp-tab AC-11420.1, 데스크는 DeskGate·보는 중은 ViewGate가 막음)
  { path: '/mediai', title: 'MediAi', load: () => import('./(app)/mediai/page') }, // 원장·관리자(mediai AC-13005.1, 데스크는 DeskGate·보는 중은 ViewGate가 막음)
  { path: '/cashbook', title: '수입지출', load: () => import('./(app)/cashbook/page') }, // 원장·관리자(cashbook AC-13501.1, 데스크는 DeskGate·보는 중은 ViewGate가 막음)
  // 컨설팅 아홉(관리자만, consulting AC-13201.3) — 이름은 왼쪽 메뉴 글자 그대로
  { path: '/consulting', title: '종합상황실', load: () => import('./(app)/consulting/page') },
  { path: '/consulting/analysis', title: '병원 정밀분석', load: () => import('./(app)/consulting/analysis/page') },
  { path: '/consulting/meeting', title: '원장님 미팅', load: () => import('./(app)/consulting/meeting/page') },
  { path: '/consulting/journey', title: '환자 진료 과정', load: () => import('./(app)/consulting/journey/page') },
  { path: '/consulting/simulator', title: '경영 시뮬레이터', load: () => import('./(app)/consulting/simulator/page') },
  { path: '/consulting/benchmark', title: '의원 벤치마킹', load: () => import('./(app)/consulting/benchmark/page') },
  { path: '/consulting/work', title: '업무관리', load: () => import('./(app)/consulting/work/page') },
  { path: '/consulting/outcome', title: '성과관리', load: () => import('./(app)/consulting/outcome/page') },
  { path: '/consulting/report', title: 'AI 보고서', load: () => import('./(app)/consulting/report/page') },
]

// 컨설팅 아홉 주소(consulting AC-13201.3)
const CONSULTING = ['', '/analysis', '/meeting', '/journey', '/simulator', '/benchmark', '/work', '/outcome', '/report'].map((p) => `/consulting${p}`)

describe('AC-402.4: 앱 페이지의 탭 이름', () => {
  it.each(APP_PAGES)('AC-402.4: $path 페이지의 metadata.title은 $title이다', async ({ title, load }) => {
    expect(await staticTitle(load)).toBe(title)
  })

  it('AC-402.4·AC-4110.1·AC-4907.2·AC-5905.10·AC-7901.2·AC-8017.1·AC-8105.1·AC-8540.4·AC-2755.1·AC-10111.5·AC-11301.2·AC-11420.1·AC-13005.1·AC-13201.3·AC-13501.1: 앱 페이지 표는 MENU의 탭 주소와 /claim/setup·/admin·/location·/admin/compare·/library·/settings/google-calendar·/announce·/schedule·/erp·/mediai·/cashbook·컨설팅 아홉이 빠짐없이 있고(MENU 밖 주소 20개), 35개의 탭 이름은 모두 다르다(매출 없음)', async () => {
    const outside = ['/claim/setup', '/admin', '/location', '/admin/compare', '/library', '/settings/google-calendar', '/announce', '/schedule', '/erp', '/mediai', '/cashbook', ...CONSULTING]
    expect(APP_PAGES.map((p) => p.path).sort()).toEqual([...MENU.map((m) => m.path), ...outside].sort())
    expect(APP_PAGES.filter((p) => !MENU.some((m) => m.path === p.path))).toHaveLength(20)
    const titles = await Promise.all(APP_PAGES.map(({ load }) => staticTitle(load)))
    expect(titles).toHaveLength(35)
    expect(titles.every((t) => typeof t === 'string' && t !== '')).toBe(true)
    expect(new Set(titles).size).toBe(35)
    expect(titles).not.toContain('매출')
  })

  it('AC-10111.5·AC-16903.2: /schedule 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "내 일정"이고 표에 한 줄이다', async () => {
    const { metadata } = await import('./(app)/schedule/page')
    expect(metadata.title).toBe('내 일정')
    expect(notReadyFeature('/schedule' as NotReadyPath)).toBeUndefined()
    expect(APP_PAGES.filter((p) => p.path === '/schedule').map((p) => p.title)).toEqual(['내 일정'])
  })

  it("AC-16903.2: 체험판 /schedule의 브라우저 탭 이름도 '내 일정'이다(앱 · 체험판 같다). 직원 근무표(/staff/schedule)는 '직원' 그대로", () => {
    expect(DEMO_TITLES['/schedule']).toBe('내 일정')
    expect(DEMO_TITLES['/staff/schedule']).toBe('직원')
    expect(Object.values(DEMO_TITLES)).not.toContain('일정')
  })

  it('AC-11301.2: /kakao 페이지의 metadata.title은 페이지가 직접 적은 "카톡알림"이다(?s= 안 탭도 같은 이름)', async () => {
    const { metadata } = await import('./(app)/kakao/page')
    expect(metadata.title).toBe('카톡알림')
    expect(notReadyFeature('/kakao' as NotReadyPath)).toBeUndefined()
  })

  it('AC-2755.1: /announce 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "공지사항"이다(글 읽기 ?id=도 같은 쪽이라 같은 이름)', async () => {
    const { metadata } = await import('./(app)/announce/page')
    expect(metadata.title).toBe('공지사항')
    expect(notReadyFeature('/announce' as NotReadyPath)).toBeUndefined()
  })

  it('AC-8105.1: /library 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "자료실"이다', async () => {
    const { metadata } = await import('./(app)/library/page')
    expect(metadata.title).toBe('자료실')
    expect(notReadyFeature('/library' as NotReadyPath)).toBeUndefined()
  })

  it('AC-7423.2: /notices 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "고시·공지"다(글 화면 ?id=도 같은 쪽이라 같은 이름)', async () => {
    const { metadata } = await import('./(app)/notices/page')
    expect(metadata.title).toBe('고시·공지')
    expect(notReadyFeature('/notices' as NotReadyPath)).toBeUndefined()
  })

  it('AC-6508.2: /contacts 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "주소록"이다', async () => {
    const { metadata } = await import('./(app)/contacts/page')
    expect(metadata.title).toBe('주소록')
    expect(notReadyFeature('/contacts' as NotReadyPath)).toBeUndefined()
  })

  it('AC-7512.1: /inventory 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "재고"다', async () => {
    const { metadata } = await import('./(app)/inventory/page')
    expect(metadata.title).toBe('재고')
    expect(notReadyFeature('/inventory' as NotReadyPath)).toBeUndefined()
  })

  it('AC-7611.1·AC-7611.2: /staff 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "직원"이다', async () => {
    const { metadata } = await import('./(app)/staff/page')
    expect(metadata.title).toBe('직원')
    expect(notReadyFeature('/staff' as NotReadyPath)).toBeUndefined()
  })

  it('AC-3501.3: /forms 페이지의 metadata.title은 준비 중 자료가 아니라 페이지가 직접 적은 "서식"이다', async () => {
    const { metadata } = await import('./(app)/forms/page')
    expect(metadata.title).toBe('서식')
    expect(notReadyFeature('/forms' as NotReadyPath)).toBeUndefined()
  })
})
