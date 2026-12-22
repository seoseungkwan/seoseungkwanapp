// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AppLayout, { generateMetadata } from '@/app/(app)/layout'
import { DemoGate } from '@/components/demo/DemoGate'
import { TAB_ACCESS_MENU } from '@/components/shell/menu'
import { todayInKorea } from '@/lib/analytics/dates'
import type { Me } from '@/lib/auth/hospital.server'
import { DEMO_EMAIL, DEMO_HOSPITAL } from '@/lib/demo/mode'
import DemoLayout, { dynamic, metadata } from './layout'

// 체험 화면 나무의 틀(specs/demo AC-14002.1 · AC-14002.2). 진짜 앱 틀((app)/layout)을 체험 병원의 원장으로 그린 것과 견준다

const { currentMe, readTabAccessRows, readHiddenDemoTabs } = vi.hoisted(() => ({ currentMe: vi.fn<() => Promise<Me>>(), readTabAccessRows: vi.fn(), readHiddenDemoTabs: vi.fn() }))
vi.mock('@/app/(app)/currentMe.server', () => ({ currentMe, currentView: async () => null }))
vi.mock('@/lib/auth/tabAccess.server', () => ({ readTabAccessRows }))
vi.mock('@/lib/demo/tabs.server', () => ({ readHiddenDemoTabs }))
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))

const page = <p>본문</p>
const gateOf = () => DemoLayout({ children: page })

beforeEach(() => {
  readTabAccessRows.mockReset()
  readHiddenDemoTabs.mockReset().mockResolvedValue([])
  currentMe.mockResolvedValue({
    email: DEMO_EMAIL,
    isAdmin: false,
    hospital: { ...DEMO_HOSPITAL, applicantName: '가나다', phone: null, email: DEMO_EMAIL, status: 'approved', createdAt: '2026-01-01T00:00:00Z' },
  })
  // 관리자만 보는 탭이 하나도 없다(모두에게 풀림)
  readTabAccessRows.mockResolvedValue(TAB_ACCESS_MENU.map(({ path }) => ({ path, adminOnly: false })))
})

describe('AC-14002.1: 로그인한 원장과 같은 앱 틀', () => {
  it('AC-14002.1: 체험 문(DemoGate) 안에 진짜 앱 틀이 원장에게 주는 것과 같은 AppShell을 놓는다(병원 이름 · 메일 · 관리자 아님)', async () => {
    const gate = await gateOf()
    expect(gate.type).toBe(DemoGate)
    expect(gate.props.today).toBe(todayInKorea())
    // 의원 번호만 다르다: 체험판에는 주지 않아 의사랑 자료 불러오기가 없다(uis-helper AC-18112.1)
    const real = await AppLayout({ children: page })
    const { hospitalId, ...props } = real.props
    expect(hospitalId).not.toBeNull()
    expect(gate.props.children.type).toBe(real.type)
    expect(gate.props.children.props).toEqual(props)
  })

  it('AC-14002.1: 탭 이름 틀은 진짜와 같고 병원 이름은 체험 병원이다', async () => {
    expect(metadata).toEqual(await generateMetadata())
    expect(metadata.title).toEqual({ template: '%s · 샘플정형외과의원 · 체험판', default: '샘플정형외과의원 · 체험판' })
  })

  it('AC-14002.1: 체험용 띠 · 안내 창이 없다 — 앱 틀 밖에 그리는 것은 문뿐이고, 요청마다 그린다(오늘 날짜 · 탭 목록)', async () => {
    expect(dynamic).toBe('force-dynamic')
    const html = renderToStaticMarkup(<>{(await gateOf()).props.children}</>)
    expect(html.match(/체험/g)).toHaveLength(1) // 위 띠의 병원 이름 하나
  })
})

describe('AC-14002.2 · AC-14009.5: 주 관리자가 끄지 않은 탭이 모두 보인다', () => {
  it("AC-14002.2·AC-16901.1: '관리자만 보는 탭' 설정을 읽지 않는다. 끈 탭이 없으면 탭 띠 열둘(묶음 다섯, 고시·공지 · 공지사항은 공지 자리 하나)이 차례대로이고 관리자 탭(컨설팅 · 입지 분석 · 가입 승인)은 없다", async () => {
    const gate = await gateOf()
    const html = renderToStaticMarkup(<>{gate.props.children}</>)
    const tabs = [...html.matchAll(/data-label="([^"]+)"/g)].map(([, label]) => label).filter((label) => label !== '더보기')
    expect(tabs).toEqual(['대시보드', '통계', '환자', '예약', '청구', '수납일지', '수입지출', 'ERP 마감', '업무일지', '내 일정', 'MediAi', '공지'])
    expect(html.match(/aria-hidden="true" class="[^"]*\bw-px\b/g)).toHaveLength(4)
    for (const label of ['컨설팅', '입지 분석', '가입 승인']) expect(html).not.toContain(label)
    expect(readTabAccessRows).not.toHaveBeenCalled()
    expect(gate.props.children.props.hiddenTabs).toEqual([])
  })

  it('AC-14009.5: 꺼 둔 탭 목록을 요청마다 한 번 읽어 앱 틀에 그대로 넘긴다', async () => {
    readHiddenDemoTabs.mockResolvedValue(['/stats', '/library'])
    expect((await gateOf()).props.children.props.hiddenTabs).toEqual(['/stats', '/library'])
    expect(readHiddenDemoTabs).toHaveBeenCalledTimes(1)
  })

  it('AC-14009.6: 목록을 못 읽으면 모두 보이는 것으로 그리지 않고 오류를 그대로 올린다(E-PAGE-FAILED 화면)', async () => {
    readHiddenDemoTabs.mockRejectedValue(new Error('x'))
    await expect(gateOf()).rejects.toThrow()
  })
})

describe('AC-14001.3: 체험용 나무는 서버에서 세션 · 쿠키를 읽지 않고, DB는 체험판 탭 목록 하나만 읽는다', () => {
  const ROOT = join(process.cwd(), 'src/app/(demo)')
  const sources = readdirSync(ROOT, { recursive: true, encoding: 'utf8' }).filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name))

  it('AC-14001.3: app/(demo)의 파일이 문지기 · 세션 · 저장소 · 쿠키 · 서버 전용 파일을 가져오지 않는다(틀의 탭 목록 tabs.server 하나만)', () => {
    expect(sources.map((name) => name.replaceAll('\\', '/')).sort()).toEqual(['demo/[...path]/page.tsx', 'demo/layout.tsx', 'demo/loading.tsx', 'demo/not-found.tsx'])
    for (const name of sources) {
      const source = readFileSync(join(ROOT, name), 'utf8')
      const from = [...source.matchAll(/(?:from |import\()'([^']+)'/g)].map(([, path]) => path).filter((path) => !(name.endsWith('layout.tsx') && path === '@/lib/demo/tabs.server'))
      for (const path of from) expect(path, name).not.toMatch(/supabase|lib\/auth|lib\/storage|\.server|server-only|next\/headers|app\/api|lib\/demo\/(?!mode)/)
      expect(source, name).not.toMatch(/\bfetch\s*\(|\bcookies\s*\(|\bheaders\s*\(|\bredirect\s*\(|'use server'/)
    }
  })
})
