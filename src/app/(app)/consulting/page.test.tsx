// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import type { Metadata } from 'next'
import type { ComponentType, ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnalysisScreen } from '@/components/consulting/analysis/AnalysisScreen'
import { BenchmarkScreen } from '@/components/consulting/benchmark/BenchmarkScreen'
import { JourneyScreen } from '@/components/consulting/journey/JourneyScreen'
import { MeetingScreen } from '@/components/consulting/meeting/MeetingScreen'
import { OutcomeScreen } from '@/components/consulting/outcome/OutcomeScreen'
import { ConsultingProvider } from '@/components/consulting/provider'
import { ReportScreen } from '@/components/consulting/report/ReportScreen'
import { SimulatorScreen } from '@/components/consulting/simulator/SimulatorScreen'
import { SituationScreen } from '@/components/consulting/situation/SituationScreen'
import { fakeStore } from '@/components/consulting/testStore'
import { WorkScreen } from '@/components/consulting/work/WorkScreen'
import { todayInKorea } from '@/lib/analytics/dates'
import { guardPage } from '@/lib/auth/guard.server'
import { NotSignedInError, readMe, type Hospital, type Me } from '@/lib/auth/hospital.server'
import * as analysis from './analysis/page'
import * as benchmark from './benchmark/page'
import * as journey from './journey/page'
import ConsultingLayout from './layout'
import * as meeting from './meeting/page'
import * as outcome from './outcome/page'
import * as situation from './page'
import * as report from './report/page'
import * as simulator from './simulator/page'
import * as work from './work/page'

// /consulting과 그 아래 여덟 주소 (consulting REQ-13201 AC-13201.2·AC-13201.3). 페이지마다 그리기 전에 자기 주소로 문지기를 부르고
// 화면 부품 하나에 오늘(한국 날짜)만 넘긴다. 왼쪽 메뉴·제목은 레이아웃(ConsultingFrame)이 준다.
// 읽기(readMe)만 흉내 내고 guard·gate는 진짜를 쓴다. 의원 자료는 화면이 브라우저에서 읽는다 — 서버는 읽지 않는다(ADR-004)

const { redirect, pathname } = vi.hoisted(() => ({
  redirect: vi.fn((to: string): never => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  }),
  pathname: vi.fn(() => '/consulting'),
}))
vi.mock('next/navigation', () => ({ redirect, usePathname: pathname, useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/lib/auth/hospital.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/hospital.server')>()),
  readMe: vi.fn(),
}))
vi.mock('@/lib/auth/guard.server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/auth/guard.server')>()
  return { ...real, guardPage: vi.fn(real.guardPage) }
})
const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const readMeMock = vi.mocked(readMe)
const guard = vi.mocked(guardPage)

const HOSPITAL: Hospital = {
  id: 'h1',
  name: '가나 정형외과의원',
  applicantName: '홍길동',
  phone: null,
  email: 'admin@example.com',
  status: 'approved',
  createdAt: '2026-10-28T01:23:45+00:00',
}
const me = (status: Hospital['status'], isAdmin: boolean): Me => ({ email: 'admin@example.com', hospital: { ...HOSPITAL, status }, isAdmin })
const DESK: Me = { email: 'desk@example.com', hospital: null, isAdmin: false, desk: { hospitalId: 'h1', hospitalName: '가나 정형외과의원' } }

type PageModule = { default: () => Promise<ReactElement>; metadata: Metadata; dynamic: string }
type Screen = ComponentType<{ today: string }>
const PAGES: Array<[string, string, PageModule, Screen]> = [
  ['/consulting', '종합상황실', situation, SituationScreen],
  ['/consulting/analysis', '병원 정밀분석', analysis, AnalysisScreen],
  ['/consulting/meeting', '원장님 미팅', meeting, MeetingScreen],
  ['/consulting/journey', '환자 진료 과정', journey, JourneyScreen],
  ['/consulting/simulator', '경영 시뮬레이터', simulator, SimulatorScreen],
  ['/consulting/benchmark', '의원 벤치마킹', benchmark, BenchmarkScreen],
  ['/consulting/work', '업무관리', work, WorkScreen],
  ['/consulting/outcome', '성과관리', outcome, OutcomeScreen],
  ['/consulting/report', 'AI 보고서', report, ReportScreen],
]

beforeEach(() => {
  readMeMock.mockReset()
  readMeMock.mockResolvedValue(me('approved', true))
  guard.mockClear()
  redirect.mockClear()
  supabaseBrowser.mockClear()
  pathname.mockReturnValue('/consulting')
})

afterEach(() => {
  cleanup()
})

describe('AC-13201.2·AC-13201.3 컨설팅 페이지 아홉 — 문지기 먼저, 화면 하나', () => {
  it.each(PAGES)('AC-13201.3: %s(%s) — 관리자면 자기 주소로 문지기를 한 번 부른 뒤 그 화면 부품 하나에 오늘(한국 날짜)만 넘긴다. 탭 이름은 메뉴 이름이고 요청마다 그린다', async (path, title, page, Screen) => {
    const element = (await page.default()) as ReactElement<{ today: string }>
    expect(guard).toHaveBeenCalledExactlyOnceWith(path)
    expect(element.type).toBe(Screen)
    expect(element.props).toEqual({ today: todayInKorea() })
    expect(page.metadata.title).toBe(title)
    expect(page.dynamic).toBe('force-dynamic')
    expect(redirect).not.toHaveBeenCalled()
    // 서버는 의원 자료를 읽지 않는다
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it.each(PAGES)('AC-13201.2: %s(%s) — 관리자 아닌 원장 /dashboard, 데스크 /sunap, 승인 대기 /pending, 로그인 안 함 /login으로 보내고 그리지 않는다', async (_path, _title, page) => {
    for (const [who, to] of [
      [me('approved', false), '/dashboard'],
      [DESK, '/sunap'],
      [me('pending', false), '/pending'],
      [me('pending', true), '/pending'],
    ] as const) {
      readMeMock.mockResolvedValueOnce(who)
      await expect(page.default()).rejects.toThrow(`NEXT_REDIRECT ${to}`)
    }
    readMeMock.mockRejectedValueOnce(new NotSignedInError())
    await expect(page.default()).rejects.toThrow('NEXT_REDIRECT /login')
  })

  it.each(PAGES)('AC-13201.3: %s(%s) — 화면 뼈대는 제목(h1)을 또 그리지 않고 기다림을 화면 읽기에 알린다(aria-busy)', async (_path, _title, page) => {
    // 자료는 틀(ConsultingFrame → ConsultingProvider)이 읽는다 → 끝나지 않는 읽기를 끼워 첫 그림을 본다
    const { container } = render(
      <ConsultingProvider today={todayInKorea()} store={fakeStore({ clinics: [], today: todayInKorea(), series: () => { throw new Error('안 부름') }, over: { clinics: () => new Promise(() => undefined) } })}>
        {await page.default()}
      </ConsultingProvider>,
    )
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy()
  })
})

describe('AC-13201.2·AC-13201.3 컨설팅 레이아웃', () => {
  const layout = () => ConsultingLayout({ children: <p>본문</p> })

  it.each(PAGES)('AC-13201.3: 관리자면 %s에 왼쪽 메뉴(지금 칸 %s)와 제목 하나, 그 안에 페이지를 그린다', async (path, title) => {
    pathname.mockReturnValue(path)
    render(await layout())
    const nav = screen.getByRole('navigation', { name: '컨설팅 메뉴' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(PAGES.map(([, label]) => label))
    expect(within(nav).getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent)).toEqual([title])
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([title])
    expect(screen.getByText('본문')).toBeTruthy()
  })

  it('AC-13201.2: 관리자가 아니거나 데스크면 틀·메뉴를 그리지 않는다(보내기는 페이지의 문지기가 한다)', async () => {
    for (const who of [me('approved', false), DESK]) {
      readMeMock.mockResolvedValue(who)
      render(await layout())
      expect(screen.queryByRole('navigation')).toBeNull()
      expect(document.body.textContent).not.toContain('종합상황실')
      cleanup()
    }
  })

  it('AC-13201.2: 레이아웃은 문지기가 이미 읽은 나(currentMe)만 쓰고 새로 읽는 자료가 없다', () => {
    const source = readFileSync(join(process.cwd(), 'src/app/(app)/consulting/layout.tsx'), 'utf8')
    expect(source).toContain("from '../currentMe.server'")
    expect(source).not.toMatch(/supabase|lib\/storage/)
  })
})
