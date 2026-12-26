// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import type { Metadata } from 'next'
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import DemoPage, { generateMetadata } from '@/app/(demo)/demo/[...path]/page'
import StaffLayout from '@/app/(app)/staff/layout'
import { todayInKorea } from '@/lib/analytics/dates'
import type { Me } from '@/lib/auth/hospital.server'
import { DEMO_EMAIL, DEMO_HOSPITAL } from '@/lib/demo/mode'
import { DEMO_TITLES, isDemoPath, type DemoPath } from './paths'
import { DemoScreen, FRAMES, SCREENS, type SearchValues } from './screens'

// 체험 화면 표(specs/demo AC-14002.1, design.md 2절 '빠짐 막기'). app/(app)의 page.tsx · 안쪽 layout.tsx · 탭 이름을 파일에서 읽어 표와 견준다.
// 진짜 페이지를 체험 병원의 원장으로 불러 나온 그림(부품 · 넘긴 값 · key)이 체험 표가 주는 그림과 같아야 한다.
// 새 탭 · 새 안쪽 화면 · 새로 넘기는 값이 생겼는데 체험 표에 없으면 여기서 떨어진다

// 화면 파일을 모두 불러온다 — 시간만 늘린다
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })

const { me, notFound } = vi.hoisted(() => ({
  me: vi.fn<() => Promise<Me>>(),
  notFound: vi.fn((): never => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('@/app/(app)/currentMe.server', () => ({ currentMe: me, currentView: async () => null }))
vi.mock('@/lib/auth/guard.server', () => ({ guardPage: me }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('next/navigation', () => ({ notFound, redirect: vi.fn(), usePathname: () => '/staff', useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

/** 체험 병원의 원장(승인됨 · 관리자 아님)으로 로그인한 사람 */
const OWNER: Me = {
  email: DEMO_EMAIL,
  isAdmin: false,
  hospital: { ...DEMO_HOSPITAL, applicantName: '가나다', phone: null, email: DEMO_EMAIL, status: 'approved', createdAt: '2026-01-01T00:00:00Z' },
}

const APP = join(process.cwd(), 'src/app/(app)')
const filesNamed = (name: string) =>
  readdirSync(APP, { recursive: true, encoding: 'utf8' })
    .map((file) => `/${file.replaceAll('\\', '/')}`)
    .filter((file) => file.endsWith(`/${name}`))
    .map((file) => file.slice(0, -name.length - 1))
    .sort()

// 체험에 없는 화면과 그 까닭. 이 목록 밖의 화면은 모두 체험 표에 있어야 한다
const LEFT_OUT: Record<string, string> = {
  '/[...rest]': '없는 주소 — 체험 나무의 not-found가 맡는다',
  '/admin': '관리자 화면(원장에게는 없는 탭)',
  '/location': '관리자 화면(원장에게는 없는 탭)',
  '/consulting': '관리자 화면(원장에게는 없는 탭)',
}
const leftOut = (path: string) => Object.keys(LEFT_OUT).some((base) => path === base || path.startsWith(`${base}/`))
const REAL_PATHS = filesNamed('page.tsx').filter((path) => !leftOut(path))
const PATHS = Object.keys(DEMO_TITLES) as DemoPath[]

type RealPage = { default: (props: { searchParams: Promise<SearchValues> }) => ReactNode | Promise<ReactNode>; metadata?: Metadata }
const loadReal = (path: string) => import(/* @vite-ignore */ `${APP.replaceAll('\\', '/')}${path}/page.tsx`) as Promise<RealPage>

// 화면이 주소에서 읽는 값. 모든 화면에 모두 줘 본다(읽는 화면은 달라지고, 안 읽는 화면은 그대로다)
const ID = '7f1b0c9e-1111-4222-8333-444455556666'
const ASKS: SearchValues[] = [
  {},
  { tab: 'rules' },
  { tab: 'no-such' },
  { tab: ['rules', 'import'] },
  { next: 'dashboard' },
  { next: 'https://evil.example' },
  { c: ID },
  { c: '' },
  { c: [ID, ID] },
  { id: ID },
  { id: 'no-such' },
  { id: [ID, ID] },
  { w: '2026-12-07' },
  { w: ['2026-12-07', '2026-11-30'] },
  { tool: 'kakao', s: 'tmpl', p: 'today' },
  { tool: 'no-such', s: ['log', 'set'], p: 'x' },
  { s: 'set' },
  { ptab: 'learn', learn: 'l0123abcd' },
  { ptab: 'no-such', field: 'x' },
  { part: 'month' },
  { part: ['month', 'year'] },
  { dx: 'M75' },
  { dx: ['M75', 'M54'] },
]

/** 부품 · 넘긴 값 · key만 남긴다. 약속으로 넘긴 값은 풀어서 본다 */
async function shapeOf(node: ReactNode): Promise<unknown> {
  if (Array.isArray(node)) return Promise.all(Children.toArray(node).map(shapeOf))
  if (!isValidElement(node)) return node
  const { type, key, props } = node as ReactElement<Record<string, unknown>>
  const given: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(props)) given[name] = await shapeOf((await value) as ReactNode)
  return { type, key, props: given }
}

beforeEach(() => {
  me.mockResolvedValue(OWNER)
  notFound.mockClear()
})
afterEach(cleanup)

// 떨어졌을 때 보이는 글: 다른 일로 새 탭 · 새 값을 더한 사람이 무엇을 할지 바로 알게 한다
const HOW = '새 화면을 더했으면 체험 화면 표(src/components/demo/screens.tsx)와 자료 묶음도 더하세요(탭 이름은 paths.ts, docs/ADR.md ADR-086)'

describe('AC-14002.1: 체험 화면 표 = 로그인한 원장의 화면', () => {
  it('AC-14002.1: app/(app)의 화면이 관리자 화면 · 없는 주소만 빼고 하나도 빠짐없이 표에 있고, 표에만 있는 주소는 없다', () => {
    expect(REAL_PATHS.length).toBeGreaterThan(25)
    expect([...PATHS].sort(), HOW).toEqual(REAL_PATHS)
    expect(Object.keys(SCREENS).sort(), HOW).toEqual(REAL_PATHS)
  })

  it('AC-14002.1: 뺀 화면은 정말 있는 것뿐이다(까닭 목록이 낡지 않게)', () => {
    const all = filesNamed('page.tsx')
    for (const base of Object.keys(LEFT_OUT)) expect(all.some((path) => path === base || path.startsWith(`${base}/`)), base).toBe(true)
  })

  it('AC-14002.1: 화면이 주소(searchParams)에서 읽는 이름을 이 시험이 모두 준다', () => {
    const given = new Set(ASKS.flatMap((ask) => Object.keys(ask)))
    for (const path of REAL_PATHS) {
      const source = readFileSync(join(APP, path, 'page.tsx'), 'utf8')
      for (const [, names = ''] of source.matchAll(/Promise<\{([^}]*)\}>/g)) {
        for (const [, name = ''] of names.matchAll(/(\w+)\?:/g)) expect(given, `${path} ?${name}=`).toContain(name)
      }
    }
  })

  it.each(REAL_PATHS)('AC-14002.1: %s — 진짜 페이지와 같은 부품에 같은 값을 준다(주소의 값마다)', async (path) => {
    expect(Object.keys(SCREENS), HOW).toContain(path)
    const real = await loadReal(path)
    const draw = await SCREENS[path as DemoPath]()
    for (const search of ASKS) {
      const today = todayInKorea()
      const shown = await shapeOf(draw({ search, today }))
      expect(isValidElement(draw({ search, today })), path).toBe(true)
      expect(shown, `${path} ${JSON.stringify(search)} — 진짜 page.tsx와 다르게 줬어요. ${HOW}`).toEqual(await shapeOf(await real.default({ searchParams: Promise.resolve(search) })))
    }
  })

  it.each(REAL_PATHS)('AC-14002.1: %s — 브라우저 탭 이름이 진짜 페이지의 metadata.title과 같다', async (path) => {
    const { title } = (await loadReal(path)).metadata ?? {}
    expect(title).toBeTypeOf('string')
    expect(DEMO_TITLES[path as DemoPath], HOW).toBe(title)
    expect(await generateMetadata({ params: Promise.resolve({ path: path.slice(1).split('/') }) })).toEqual({ title })
  })

  it('AC-14002.1: 안쪽 틀(layout.tsx)이 있는 자리도 관리자 화면만 빼고 모두 표에 있다', () => {
    expect(Object.keys(FRAMES), HOW).toEqual(filesNamed('layout.tsx').filter((path) => path !== '' && !leftOut(path)))
  })

  it('AC-14002.1: 직원 화면 넷은 진짜 직원 틀(제목 · 작은 메뉴) 안에 그린다', async () => {
    const children = <p>본문</p>
    expect(FRAMES['/staff']({ children })).toEqual(await StaffLayout({ children }))
  })
})

describe('AC-14002.1: 체험 화면 나무의 한 쪽(/demo/…)', () => {
  type Props = Parameters<typeof DemoPage>[0]
  const open = (path: string, search: SearchValues = {}) =>
    DemoPage({ params: Promise.resolve({ path: path.slice(1).split('/') }), searchParams: Promise.resolve(search) } satisfies Props)

  it('AC-14002.1: 표에 있는 주소는 그 화면에 주소의 값과 오늘(한국)을 넘긴다', async () => {
    expect(await open('/patients', { tool: 'kakao', s: 'log' })).toEqual(<DemoScreen path="/patients" search={{ tool: 'kakao', s: 'log' }} today={todayInKorea()} />)
  })

  it.each(['/dashbord', '/stats/x', '/admin', '/location', '/consulting/report', '/mediai/computer', '/toString', '/constructor'])(
    'AC-14002.1: 표에 없는 주소 %s는 밖으로 보내지 않고 없는 주소 화면이다',
    async (path) => {
      expect(isDemoPath(path)).toBe(false)
      await expect(open(path)).rejects.toThrow('NEXT_NOT_FOUND')
      expect(notFound).toHaveBeenCalledTimes(1)
      expect((await generateMetadata({ params: Promise.resolve({ path: path.slice(1).split('/') }) })).title).toBe('찾는 화면이 없어요')
    },
  )
})

describe('AC-14002.1: DemoScreen이 화면을 받아 그린다', () => {
  beforeAll(() => import('@/components/staff/leave/LeaveScreen'))

  it('AC-14002.1: 받는 동안은 앱의 화면 여는 중 모양이고, 다 받으면 그 화면이다(직원은 직원 틀 안)', async () => {
    vi.spyOn(FRAMES, '/staff').mockImplementation(({ children }) => <section aria-label="직원 틀">{children}</section>)
    vi.spyOn(SCREENS, '/claim')
    render(<DemoScreen path="/staff/leave" search={{}} today="2026-12-14" />)
    expect(screen.getByRole('status').textContent).toBe('화면을 여는 중이에요')
    expect(await screen.findByRole('region', { name: '직원 틀' })).toBeTruthy()
    expect(SCREENS['/claim'], '다른 화면은 받지 않는다').not.toHaveBeenCalled()
  })
})

describe('AC-14003.6: 체험 화면 표는 화면마다 따로 받는다', () => {
  it('AC-14003.6: 표 파일은 화면 부품을 정적으로 가져오지 않고 화면마다 import()로만 받는다(모든 화면이 한 덩어리로 내려오지 않게)', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/demo/screens.tsx'), 'utf8')
    const fixed = [...source.matchAll(/^import (?!type )[^\n]* from '([^']+)'/gm)].map(([, from]) => from)
    // 작은 공용 부품만: 여는 중 모양 · 주소 판정 · 직원 메뉴 · 머리말(ui-glow AC-17117.1)
    expect(fixed.sort()).toEqual(['./paths', '@/app/(app)/loading', '@/components/patients/tools', '@/components/staff/StaffNav', '@/components/ui/PageHeadline', '@/lib/demo/mode', 'react'])
    expect([...source.matchAll(/import\('@\/components\//g)].length).toBeGreaterThanOrEqual(PATHS.length)
  })
})
