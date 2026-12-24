import { RequestCookies } from 'next/dist/server/web/spec-extension/cookies'
import { appendMutableCookies, MutableRequestCookiesAdapter } from 'next/dist/server/web/spec-extension/adapters/request-cookies'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

// 실제 Supabase에 붙지 않는다. 코드 → 세션 바꾸기가 성공·실패했을 때 어디로 보내는지만 본다
const { exchangeCodeForSession, supabaseServer } = vi.hoisted(() => {
  const exchangeCodeForSession = vi.fn()
  return { exchangeCodeForSession, supabaseServer: vi.fn(async () => ({ auth: { exchangeCodeForSession } })) }
})
vi.mock('@/lib/supabase/server', () => ({ supabaseServer }))

const ORIGIN = 'http://localhost:3000'
const SECRET = 'invalid flow state, no valid flow state found: pkce-verifier-1234'

const call = (query: string) => GET(new NextRequest(`${ORIGIN}/auth/callback${query}`))

let logs: ReturnType<typeof vi.spyOn>[] = []

beforeEach(() => {
  exchangeCodeForSession.mockReset()
  exchangeCodeForSession.mockResolvedValue({ data: { session: {}, user: { id: 'user-1' } }, error: null })
  supabaseServer.mockClear()
  logs = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((level) => vi.spyOn(console, level))
})

afterEach(() => {
  // 먼저 기록을 꺼내고 spy를 푼다 → 검사가 실패해도 spy가 남지 않는다
  const calls = logs.map((log) => log.mock.calls.length)
  vi.restoreAllMocks()
  expect(calls).toEqual(logs.map(() => 0)) // 오류 내용을 로그에 남기지 않는다
})

describe('GET /auth/callback', () => {
  it('AC-003.3 code로 세션을 만들면 → 같은 origin의 /dashboard', async () => {
    const response = await call('?code=abc')
    expect(exchangeCodeForSession).toHaveBeenCalledWith('abc')
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${ORIGIN}/dashboard`)
  })

  it.each([
    ['?code=abc&next=https://evil.example', `${ORIGIN}/dashboard`],
    ['?code=abc&next=//evil.example/x&redirect=https://evil.example&returnTo=/settings', `${ORIGIN}/dashboard`],
    ['?code=abc&next=/admin', `${ORIGIN}/dashboard`],
    ['?next=https://evil.example', `${ORIGIN}/login?error=1`],
  ])('AC-003.3 돌아갈 주소 쿼리(%s)는 무시하고 같은 origin의 고정 경로로만', async (query, location) => {
    const response = await call(query)
    expect(response.headers.get('location')).toBe(location)
  })

  it('AC-003.4 세션 만들기가 오류를 돌려주면 → /login?error=1', async () => {
    exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: new Error(SECRET) })
    const response = await call('?code=abc')
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login?error=1`)
  })

  it('AC-003.4 세션 만들기가 던지면(인터넷 끊김 등) → /login?error=1', async () => {
    exchangeCodeForSession.mockRejectedValue(new Error(SECRET))
    const response = await call('?code=abc')
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login?error=1`)
  })

  it('AC-003.4 Supabase 클라이언트를 못 만들면(열쇠 없음) → /login?error=1', async () => {
    supabaseServer.mockRejectedValueOnce(new Error('NEXT_PUBLIC_SUPABASE_URL이 비었어요'))
    const response = await call('?code=abc')
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login?error=1`)
  })

  it.each(['', '?code=', '?error=access_denied&error_description=' + encodeURIComponent(SECRET)])(
    'AC-003.4 code가 없으면(%s) 세션을 만들지 않고 → /login?error=1',
    async (query) => {
      const response = await call(query)
      expect(exchangeCodeForSession).not.toHaveBeenCalled()
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toBe(`${ORIGIN}/login?error=1`)
    },
  )

  it.each([
    ['오류를 돌려줌', () => exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: new Error(SECRET) })],
    ['던짐', () => exchangeCodeForSession.mockRejectedValue(new Error(SECRET))],
  ])('AC-003.4 실패(%s)해도 오류 내용을 응답 본문·헤더에 싣지 않는다', async (_label, arrange) => {
    arrange()
    const response = await call('?code=abc')
    expect(await response.text()).not.toContain('flow state')
    expect([...response.headers.values()].join('\n')).not.toContain('flow state')
  })

  it('AC-003.4 공급자가 보낸 오류 설명도 redirect에 옮기지 않는다', async () => {
    const response = await call('?error=access_denied&error_description=' + encodeURIComponent(SECRET))
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login?error=1`)
    expect([...response.headers.values()].join('\n')).not.toContain('flow')
    expect(await response.text()).not.toContain('flow')
  })
})

// demo AC-14001.4: 구글 로그인을 마치면 체험 쿠키를 지운다(로그인한 사람에게 가짜 자료가 보이지 않게)
describe('AC-14001.4 체험 쿠키 지우기', () => {
  it('AC-14001.4: 로그인을 마친 응답은 체험 쿠키를 지운다(쿠키가 있든 없든 같은 답)', async () => {
    for (const cookie of ['', 'ssk_demo=1']) {
      const response = await GET(new NextRequest(`${ORIGIN}/auth/callback?code=abc`, { headers: { cookie } }))
      expect(response.headers.get('location')).toBe(`${ORIGIN}/dashboard`)
      expect(response.headers.getSetCookie()).toHaveLength(1)
      expect(response.headers.getSetCookie()[0]).toMatch(/^ssk_demo=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Secure; SameSite=lax$/)
    }
  })

  // Next는 서버 경로의 응답 쿠키를 다시 읽어 cookies()로 둔 세션 쿠키와 합친다(appendMutableCookies). 그때 Max-Age=0은 사라지고 Expires만 남는다
  it('AC-14001.4: Next가 세션 쿠키와 합쳐도 지우기가 남는다', async () => {
    const response = await call('?code=abc')
    const jar = MutableRequestCookiesAdapter.wrap(new RequestCookies(new Headers()))
    jar.set('sb-abcd-auth-token', 'new', { path: '/', maxAge: 400 })
    const headers = new Headers(response.headers)
    appendMutableCookies(headers, jar)
    const cleared = headers.getSetCookie().filter((text) => text.startsWith('ssk_demo='))
    expect(cleared).toHaveLength(1)
    expect(cleared[0]).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT')
    expect(headers.getSetCookie().some((text) => text.startsWith('sb-abcd-auth-token=new'))).toBe(true)
  })

  it('AC-14001.4: 로그인을 마치지 못한 응답은 쿠키를 건드리지 않는다', async () => {
    exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: new Error(SECRET) })
    for (const query of ['?code=abc', '']) expect((await call(query)).headers.getSetCookie()).toEqual([])
  })
})

// phone-always AC-19702.3: 늘 연결 창에서 로그인하면 그 창으로 돌아온다. 받는 주소는 정해 둔 목록(/phone-host) 하나뿐이다
describe('AC-19702.3 돌아갈 곳', () => {
  it('AC-19702.3: next=/phone-host면 로그인 뒤 같은 origin의 /phone-host로, 실패하면 /phone-host?error=1로 간다', async () => {
    const response = await call('?code=abc&next=/phone-host')
    expect(response.headers.get('location')).toBe(`${ORIGIN}/phone-host`)
    expect(response.headers.getSetCookie()[0]).toMatch(/^ssk_demo=;/)
    expect((await call('?next=%2Fphone-host&error=access_denied')).headers.get('location')).toBe(`${ORIGIN}/phone-host?error=1`)
    exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: new Error(SECRET) })
    expect((await call('?code=abc&next=/phone-host')).headers.get('location')).toBe(`${ORIGIN}/phone-host?error=1`)
  })

  it.each(['/phone-host/', '/phone-host?x=1', '/phone-host/../admin', '//phone-host', 'https://evil.example/phone-host', '/phone-host@evil.example', 'phone-host', '/PHONE-HOST'])('AC-19702.3: 목록에 글자 그대로 없는 next(%s)는 버리고 /dashboard로 간다', async (next) => {
    expect((await call(`?code=abc&next=${encodeURIComponent(next)}`)).headers.get('location')).toBe(`${ORIGIN}/dashboard`)
    expect((await call(`?next=${encodeURIComponent(next)}`)).headers.get('location')).toBe(`${ORIGIN}/login?error=1`)
  })
})
