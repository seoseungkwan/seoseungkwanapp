// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthFrame } from '@/components/auth/AuthFrame'
import { errorInfo } from '@/lib/errors'
import LoginPage from './page'

// 쿼리 → 화면과 구글에 넘길 주소까지만 본다. 실제 로그인 요청은 보내지 않는다.
const { signInWithOAuth } = vi.hoisted(() => ({ signInWithOAuth: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signInWithOAuth } }) }))

type SearchParams = Record<string, string | string[] | undefined>
const pageWith = async (searchParams: SearchParams) => render(await LoginPage({ searchParams: Promise.resolve(searchParams) }))

// a가 문서에서 b보다 앞에 있다
const isBefore = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  signInWithOAuth.mockReset()
})

describe('/login 화면', () => {
  it('AC-17116.3: 로그인 뿌리 하나가 폼과 미리보기를 함께 감싸고 처음에는 나가는 중이 아니다', async () => {
    const { container } = await pageWith({})
    const roots = container.querySelectorAll('[data-login-root]')
    expect(roots).toHaveLength(1)
    expect(roots[0].contains(screen.getByRole('region', { name: '로그인' }))).toBe(true)
    expect(roots[0].contains(screen.getByRole('complementary', { name: '미리보기' }))).toBe(true)
    expect(container.querySelector('[data-leaving]')).toBeNull()
  })

  it.each(['https://outside.test/next', '//outside.test/next'])(
    'AC-17116.7: 이동 쿼리 %s가 있어도 구글 콜백은 현재 사이트의 /auth/callback으로 고정된다',
    async (next) => {
      const search = '?' + new URLSearchParams({ next, redirectTo: next })
      vi.stubGlobal('location', { origin: 'https://clinic.test', href: 'https://clinic.test/login' + search, search })
      signInWithOAuth.mockResolvedValue({ error: null })
      await pageWith({ next, redirectTo: next })
      fireEvent.click(screen.getByRole('button', { name: '구글로 시작하기' }))
      expect(signInWithOAuth).toHaveBeenCalledExactlyOnceWith({
        provider: 'google',
        options: { redirectTo: 'https://clinic.test/auth/callback' },
      })
    },
  )

  it('AC-003.1·AC-419.1·AC-419.2: 위쪽 띠(로고 링크)와 본문(main) 틀 안에 로그인 폼, 옆 칸(aside "미리보기") 안에 탭 상자와 기능 카드가 있다(login-report가 소개 문장을 뺐다)', async () => {
    await pageWith({})
    const banner = screen.getByRole('banner')
    // ui-mockb AC-17203.1: 위 줄은 처음 화면 링크 + 한 줄 소개 글(단추 없음)
    expect(banner.textContent).toBe('통증 의원 관리자를 위한 AI 업무 도구')
    expect(banner.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    // 시안 머리띠에는 메뉴·단추가 없고 로고가 처음 화면 링크 하나다(AC-419.1)
    expect(within(banner).getAllByRole('link').map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['처음 화면으로 가기', '/'],
    ])
    expect(within(banner).queryAllByRole('button')).toHaveLength(0)
    const main = screen.getByRole('main')
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('로그인오늘의 마감과 내일의 예약까지.') // 폭마다 하나만 보인다
    expect(within(main).getByRole('region', { name: '로그인' })).toBeTruthy()
    const aside = screen.getByRole('complementary', { name: '미리보기' })
    expect(within(aside).getByRole('tab', { name: '의원 통계' }).getAttribute('aria-selected')).toBe('true')
    // ui-mockb AC-17203.1: 기능 카드 세 장은 미리보기 아래 온 너비 줄로 나왔다 — 탭 상자 다음 차례는 그대로
    expect(isBefore(within(aside).getByRole('tablist'), screen.getByRole('list', { name: '함께 쓰는 기능' }))).toBe(true)
    // ui-mockb AC-17203.1: 한 바탕이라 미리보기도 본문 안에 놓인다 — 미리보기와 로그인 칸은 서로 겹치지 않는다
    const form = within(main).getByRole('region', { name: '로그인' })
    expect(aside.contains(form) || form.contains(aside)).toBe(false)
  })

  it('AC-003.1: error 쿼리가 없으면 오류 카드 없이 [구글로 시작하기]', async () => {
    await pageWith({})
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '구글로 시작하기' }).disabled).toBe(false)
  })

  it('AC-003.5: /login?error=1이면 "구글 로그인을 마치지 못했어요" 카드 + E-AUTH-CALLBACK + [다시 구글로 시작하기]', async () => {
    await pageWith({ error: '1' })
    const alert = screen.getByRole('alert')
    const info = errorInfo('E-AUTH-CALLBACK')
    expect(info.what).toBe('구글 로그인을 마치지 못했어요')
    expect(within(alert).getByText(info.what)).toBeTruthy()
    expect(within(alert).getByText(info.fix)).toBeTruthy()
    expect(within(alert).getByText('오류 번호 E-AUTH-CALLBACK')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: '로그인' })).getByRole('alert')).toBe(alert)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '다시 구글로 시작하기' }).disabled).toBe(false)
  })

  it('AC-003.5: error 값은 "1"인지만 본다(다른 값·여러 값이면 카드 없음)', async () => {
    for (const error of ['0', 'true', '', ['1', '1']]) {
      await pageWith({ error })
      expect(screen.queryByRole('alert'), JSON.stringify(error)).toBeNull()
      cleanup()
    }
  })

  it('AC-003.5: error 쿼리 값을 화면에 그대로 찍지 않는다', async () => {
    const injected = '<img src=x onerror=alert(1)>피싱 안내: 010-1234-5678로 전화하세요'
    await pageWith({ error: injected })
    expect(document.body.textContent).not.toContain('피싱')
    expect(document.querySelector('img')).toBeNull()
    cleanup()
    await pageWith({ error: ['1', injected] })
    expect(document.body.textContent).not.toContain('피싱')
  })
})


describe('AC-419.6: 로그인 화면 글자', () => {
  it.each([
    ['일반', {}],
    ['콜백 실패(?error=1)', { error: '1' }],
  ] as const)('AC-419.6: %s — 화면 전체에 "병원 이름"·"니다." 글자가 없다(원장님께 드리는 문서 말투인 보고 예시만 예외, login-report)', async (_name, query) => {
    await pageWith(query)
    expect(document.body.textContent).toContain('구글 계정으로 로그인해요.')
    expect(document.body.textContent).not.toContain('병원 이름')
    document.querySelector('article')?.remove()
    expect(document.body.textContent).not.toContain('니다.')
  })

  it('AC-13105.3: 로그인 전 화면 글에 특정 EMR 업체명이 없고, 예시 데이터 표시는 장 여섯 + 보고서 하나다 (login-report)', async () => {
    await pageWith({})
    expect(document.body.textContent).not.toMatch(/비트|의사랑|유비케어|DrBIT|이지스|닥터팔레트/i)
    // ui-mockb design §5: 미리보기 카드 머리 줄 오른쪽 꼬리표 하나가 여섯 장 · 보고 예시를 함께 덮는다
    expect(screen.getAllByText('예시 데이터')).toHaveLength(1)
  })
})
// 승인 대기·거절 화면(목업 Pending·Rejected)은 머리띠 오른쪽 끝에 [로그아웃]을 둔다 → 틀이 그 자리를 마련한다
describe('AuthFrame 머리띠 오른쪽 끝 자리(headerEnd)', () => {
  // 위 줄 = <header> 자신(b2b-redesign AC-213.1: 로고 · 끝 자리가 header 안에 바로 든다)
  const headerInner = () => screen.getByRole('banner')
  const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

  it('AC-003.6·AC-419.1: headerEnd가 없으면 머리띠에 로고(링크)만 있다(빈 자리도 그리지 않는다)', () => {
    render(<AuthFrame>본문</AuthFrame>)
    expect([...headerInner().children].map((el) => el.tagName.toLowerCase())).toEqual(['a'])
    expect(screen.getByRole('banner').querySelector('.ml-auto')).toBeNull()
  })

  it('AC-003.6: headerEnd를 주면 머리띠 맨 끝(로고 뒤, ml-auto 슬롯으로 오른쪽 끝)에 그린다', () => {
    render(<AuthFrame headerEnd={<button type="button">로그아웃</button>}>본문</AuthFrame>)
    const banner = screen.getByRole('banner')
    const button = within(banner).getByRole('button', { name: '로그아웃' })
    const slot = button.parentElement as HTMLElement
    expect(classesOf(slot)).toContain('ml-auto')
    expect(headerInner().lastElementChild).toBe(slot)
    expect(headerInner().children).toHaveLength(2)
    expect(within(screen.getByRole('main')).queryByRole('button')).toBeNull()
  })

  it('AC-003.6: 로그인 화면 머리띠에는 오른쪽 끝 자리가 없다', async () => {
    await pageWith({})
    expect(screen.getByRole('banner').querySelector('.ml-auto')).toBeNull()
    expect(headerInner().children).toHaveLength(1)
  })
})

// 페이지 파일은 그리는 틀(AuthFrame)과 그 props만 바뀐다 (b2b-redesign REQ-213 AC-213.3, REQ-201 AC-201.1).
// 주석 줄을 뺀 파일 글자를 import 줄과 나머지로 나눠, 나머지(문지기·dynamic·쿼리 판단·그리는 JSX)를 공백만 줄여 통째로 비교한다.
// ui-90 TASK-2가 기대 글에 탭 이름 줄(metadata·generateMetadata)과 그 import를 더했다. 승인 대기는 페이지와 탭 이름이 같은 읽기
// (pendingMe = cache(guardPage('/pending')))를 쓰는 본문도 더했다(specs/ui-90/tasks.md TASK-2). 그리는 JSX와 문지기 경로는 그대로다
const ROOT = process.cwd()
const squash = (text: string) => text.replace(/\s+/g, ' ').trim()
function pageParts(rel: string) {
  const lines = readFileSync(join(ROOT, rel), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
  return {
    imports: lines.filter((line) => line.startsWith('import ')),
    rest: squash(lines.filter((line) => !line.startsWith('import ')).join('\n')),
  }
}

describe('AC-213.3: 로그인·가입 신청·승인 대기 페이지 파일은 AuthFrame과 그 props만 바뀐다', () => {
  const LOGIN = {
    file: 'src/app/login/page.tsx',
    imports: [
      "import type { Metadata } from 'next'",
      "import { LoginCard } from '@/components/auth/LoginCard'",
      "import { LoginPreview } from '@/components/auth/LoginPreview'",
    ],
    // ui-mockb AC-17203.1: 로그인은 두 칸 틀 대신 한 바탕(LoginCard가 위 줄 · 본문 · 미리보기 자리를 그린다)
    rest: `export const metadata: Metadata = { title: '로그인' }
    export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
      const { error } = await searchParams
      return <LoginCard failed={error === '1'} preview={<LoginPreview layout="page" />} />
    }`,
  }
  const SIGNUP = {
    file: 'src/app/(onboarding)/signup/page.tsx',
    imports: [
      "import type { Metadata } from 'next'",
      "import { AuthFrame } from '@/components/auth/AuthFrame'",
      "import { SignupForm } from '@/components/auth/SignupForm'",
      "import { guardPage } from '@/lib/auth/guard.server'",
    ],
    rest: `export const dynamic = 'force-dynamic'
    export const metadata: Metadata = { title: '가입 신청' }
    export default async function SignupPage() {
      const me = await guardPage('/signup')
      return (
        <AuthFrame>
          <SignupForm email={me.email} />
        </AuthFrame>
      )
    }`,
  }
  const PENDING = {
    file: 'src/app/(onboarding)/pending/page.tsx',
    imports: [
      "import type { Metadata } from 'next'",
      "import { cache } from 'react'",
      "import { AuthFrame } from '@/components/auth/AuthFrame'",
      "import { HeaderSignOut, PendingCard, type PendingHospital } from '@/components/auth/PendingCard'",
      "import { guardPage } from '@/lib/auth/guard.server'",
      "import type { Hospital } from '@/lib/auth/hospital.server'",
    ],
    rest: `export const dynamic = 'force-dynamic'
    const isWaiting = (hospital: Hospital | null): hospital is PendingHospital =>
      hospital !== null && (hospital.status === 'pending' || hospital.status === 'rejected')
    const pendingMe = cache(() => guardPage('/pending'))
    async function waitingHospital(): Promise<PendingHospital> {
      const { hospital } = await pendingMe()
      if (!isWaiting(hospital)) throw new Error('승인 대기·거절 상태가 아니에요')
      return hospital
    }
    export async function generateMetadata(): Promise<Metadata> {
      const hospital = await waitingHospital()
      return { title: hospital.status === 'rejected' ? '가입 승인 안 됨' : '승인 대기' }
    }
    export default async function PendingPage() {
      const hospital = await waitingHospital()
      return (
        <AuthFrame headerEnd={<HeaderSignOut />}>
          <PendingCard hospital={hospital} />
        </AuthFrame>
      )
    }`,
  }

  it.each([
    ["로그인 — aside={<LoginAside />}, 쿼리는 error === '1'만 본다, 문지기·dynamic 없음 그대로", LOGIN],
    ["가입 신청 — AuthFrame 그대로, 문지기 guardPage('/signup')·dynamic 그대로", SIGNUP],
    ["승인 대기 — 지금처럼 headerEnd={<HeaderSignOut />}, 문지기 guardPage('/pending')·dynamic 그대로", PENDING],
  ])('AC-213.3: %s', (_name, { file, imports, rest }) => {
    const parts = pageParts(file)
    expect(parts.imports).toEqual(imports)
    expect(parts.rest).toBe(squash(rest))
  })
})
