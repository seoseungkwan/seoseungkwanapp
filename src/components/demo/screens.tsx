'use client'

import { lazy, Suspense, type ComponentType, type LazyExoticComponent, type ReactElement, type ReactNode } from 'react'
import Loading from '@/app/(app)/loading'
import type { GcalTab } from '@/components/gcalSettings/frame/GcalFrame'
import { kakaoFrom, toolFrom } from '@/components/patients/tools'
import { StaffNav } from '@/components/staff/StaffNav'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { DEMO_HOSPITAL } from '@/lib/demo/mode'
import { DEMO_TITLES, type DemoPath } from './paths'

// 체험 화면 표(specs/demo AC-14002.1, design.md 2절): 주소 → 진짜 페이지(app/(app)/…/page.tsx)가 그리는 것과 같은 부품 · 같은 값.
// 진짜 페이지가 서버에서 하던 일(주소의 값 고르기 · 오늘 · 병원 이름)을 여기서 한다. 다른 것은 셋뿐이다:
//  - 병원 이름은 체험 병원이고, 관리자인지는 늘 거짓이다(진짜는 문지기가 읽은 값)
//  - 문지기 · 보내기(redirect)가 없다: 여기 오는 사람은 늘 '승인된 원장'이고 세션 · DB를 읽지 않는다
//  - 화면 부품은 고른 주소의 것만 그때 받는다(import()). 서버 전용 파일은 가져오지 않는다
// 새 페이지 · 새로 넘기는 값이 생기면 screens.test.tsx가 진짜 페이지를 불러 견줘서 떨어진다 → 여기와 paths.ts에 더한다

/** 주소의 값(?tool= 등) */
export type SearchValues = Readonly<Record<string, string | string[] | undefined>>
type Asked = { search: SearchValues; today: string }
type Draw = (asked: Asked) => ReactElement

// 진짜 페이지 안에만 있는 판정 셋(내보내지 않는다) — 같은 판정을 여기 적는다
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i // notices/page.tsx
const GCAL_TABS: readonly GcalTab[] = ['connect', 'colors', 'import', 'rules'] // settings/google-calendar/page.tsx
const text = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined)

export const SCREENS: Record<DemoPath, () => Promise<Draw>> = {
  '/dashboard': async () => {
    const { LiveDashboard } = await import('@/components/dashboard/summary/LiveDashboard')
    return ({ today }) => <LiveDashboard today={today} isAdmin={false} />
  },
  '/stats': async () => {
    const { StatsScreen } = await import('@/components/stats/StatsScreen')
    return ({ today }) => <StatsScreen hospitalName={DEMO_HOSPITAL.name} today={today} />
  },
  '/stats/explain': async () => {
    const { ExplainScreen } = await import('@/components/stats/deep/course/ExplainScreen')
    return ({ search }) => <ExplainScreen hospitalId={DEMO_HOSPITAL.id} hospitalName={DEMO_HOSPITAL.name} code={text(search.dx)} />
  },
  '/claim': async () => {
    const { ClaimEntry } = await import('@/components/claim/setup/ClaimEntry')
    return () => <ClaimEntry />
  },
  '/claim/sam': async () => {
    const { SamScreen } = await import('@/components/claim/sam/SamScreen')
    return () => <SamScreen />
  },
  '/claim/audit': async () => {
    const { AuditScreen } = await import('@/components/claim/audit/AuditScreen')
    return () => <AuditScreen />
  },
  '/claim/setup': async () => {
    const { SetupScreen } = await import('@/components/claim/setup/SetupScreen')
    return ({ search }) => <SetupScreen clinicName={DEMO_HOSPITAL.name} returnTo={search.next === 'dashboard' ? '/dashboard' : undefined} />
  },
  '/notices': async () => {
    const [{ NoticeDetail }, { KeywordsControl }, { NoticesScreen }] = await Promise.all([
      import('@/components/notices/detail/NoticeDetail'),
      import('@/components/notices/keywords/KeywordsControl'),
      import('@/components/notices/list/NoticesScreen'),
    ])
    return ({ search }) => {
      const id = text(search.id)
      return id !== undefined && UUID.test(id) ? <NoticeDetail key={id} id={id} /> : <NoticesScreen keywords={<KeywordsControl />} />
    }
  },
  '/notices/week': async () => {
    const { WeekScreen } = await import('@/components/notices/week/WeekScreen')
    return ({ search, today }) => <WeekScreen hospitalName={DEMO_HOSPITAL.name} today={today} week={text(search.w)} />
  },
  '/patients': async () => {
    const { PatientsEntry } = await import('@/components/patients/PatientsEntry')
    return ({ search: { tool, s, p } }) => <PatientsEntry tool={toolFrom(tool)} kakao={kakaoFrom({ s, p })} />
  },
  '/worklog': async () => {
    const { WorklogScreen } = await import('@/components/worklog/WorklogScreen')
    return ({ today }) => <WorklogScreen initialToday={today} />
  },
  '/sunap': async () => {
    const { SunapTab } = await import('@/components/gsheet/SunapTab')
    return ({ today }) => <SunapTab initialToday={today} />
  },
  '/calendar': async () => {
    const { CalendarScreen } = await import('@/components/calendar/CalendarScreen')
    return ({ today }) => <CalendarScreen initialToday={today} />
  },
  '/kakao': async () => {
    const { KakaoGate } = await import('@/components/kakao/KakaoGate')
    return ({ search: { s, p } }) => <KakaoGate {...kakaoFrom({ s, p })} />
  },
  '/schedule': async () => {
    const { ScheduleScreen } = await import('@/components/schedule/ScheduleScreen')
    return () => <ScheduleScreen />
  },
  '/mediai': async () => {
    const { MediaiScreen } = await import('@/components/mediai/MediaiScreen')
    return () => <MediaiScreen isAdmin={false} hospitalName={DEMO_HOSPITAL.name} />
  },
  '/erp': async () => {
    const { ErpScreen } = await import('@/components/erp/ErpScreen')
    return () => <ErpScreen />
  },
  '/cashbook': async () => {
    const { CashbookScreen } = await import('@/components/cashbook/CashbookScreen')
    return () => <CashbookScreen />
  },
  '/announce': async () => {
    const { AnnounceScreen } = await import('@/components/announce/AnnounceScreen')
    return () => <AnnounceScreen isAdmin={false} />
  },
  '/ai-report': async () => {
    const { AiReportScreen } = await import('@/components/ai-report/AiReportScreen')
    return ({ today }) => <AiReportScreen today={today} />
  },
  '/forms': async () => {
    const { FormsScreen } = await import('@/components/forms/FormsScreen')
    return () => <FormsScreen />
  },
  '/staff': async () => {
    const { RosterScreen } = await import('@/components/staff/roster/RosterScreen')
    return ({ today }) => <RosterScreen today={today} />
  },
  '/staff/schedule': async () => {
    const { ScheduleScreen } = await import('@/components/staff/schedule/ScheduleScreen')
    return ({ today }) => <ScheduleScreen today={today} />
  },
  '/staff/leave': async () => {
    const { LeaveScreen } = await import('@/components/staff/leave/LeaveScreen')
    return ({ today }) => <LeaveScreen today={today} />
  },
  '/staff/pay': async () => {
    const { PayScreen } = await import('@/components/staff/pay/PayScreen')
    return ({ search, today }) => <PayScreen today={today} initialPart={text(search.part) ?? null} />
  },
  '/inventory': async () => {
    const { InventoryScreen } = await import('@/components/inventory/InventoryScreen')
    return ({ today }) => <InventoryScreen today={today} />
  },
  '/contacts': async () => {
    const { ContactsScreen } = await import('@/components/contacts/ContactsScreen')
    return ({ search }) => {
      const id = text(search.c)
      return id ? <ContactsScreen initialCompanyId={id} /> : <ContactsScreen />
    }
  },
  '/library': async () => {
    const { LibraryScreen } = await import('@/components/library/LibraryScreen')
    return () => <LibraryScreen isAdmin={false} />
  },
  '/settings': async () => {
    const { phraseOpenOf, SettingsPage } = await import('@/components/settings/SettingsPage')
    return ({ search }) => <SettingsPage open={phraseOpenOf(search)} />
  },
  '/settings/first-run': async () => {
    const { FirstRunScreen } = await import('@/components/settings/firstRun/FirstRunScreen')
    return () => <FirstRunScreen />
  },
  '/settings/google-calendar': async () => {
    const { GcalSettingsScreen } = await import('@/components/gcalSettings/GcalSettingsScreen')
    return ({ search }) => <GcalSettingsScreen initialTab={GCAL_TABS.find((tab) => tab === search.tab) ?? null} />
  },
}

/** 그 아래 화면을 함께 감싸는 안쪽 틀(app/(app)/…/layout.tsx) */
export const FRAMES: Record<'/staff', (parts: { children: ReactNode }) => ReactElement> = {
  // staff/layout.tsx: 제목 '직원' + 작은 메뉴
  '/staff': ({ children }) => (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3">
        <PageHeadline>직원</PageHeadline>
        <StaffNav />
      </div>
      {children}
    </div>
  ),
}

// 주소마다 한 번만 만든다(그릴 때마다 새로 만들면 화면이 처음부터 다시 놓인다)
const LAZY = Object.fromEntries(
  (Object.keys(DEMO_TITLES) as DemoPath[]).map((path) => [path, lazy<ComponentType<Asked>>(async () => ({ default: await SCREENS[path]() }))]),
) as Record<DemoPath, LazyExoticComponent<ComponentType<Asked>>>

export function DemoScreen({ path, search, today }: Asked & { path: DemoPath }) {
  const Screen = LAZY[path]
  const body = (
    <Suspense fallback={<Loading />}>
      <Screen search={search} today={today} />
    </Suspense>
  )
  return path === '/staff' || path.startsWith('/staff/') ? FRAMES['/staff']({ children: body }) : body
}
