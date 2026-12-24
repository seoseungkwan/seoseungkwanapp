import { RequestCookies } from 'next/dist/server/web/spec-extension/cookies'
import { appendMutableCookies, MutableRequestCookiesAdapter } from 'next/dist/server/web/spec-extension/adapters/request-cookies'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BACK_UIS_PHONE, backCookie } from '@/lib/auth/backWay'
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

// phone-always AC-19702.3: 늘 연결 창에서 로그인하면 그 창으로 돌아온다. 돌아올 곳은 그 창이 적어 둔 쿠키의 정해 둔 낱말 하나로만 안다
// (로그인 서버는 /auth/callback 뒤에 무엇이 붙은 주소를 받지 않는다 — 2026-12-24 운영에서 확인)
describe('AC-19702.3 돌아갈 곳', () => {
  const back = (query: string, cookie: string) => GET(new NextRequest(`${ORIGIN}/auth/callback${query}`, { headers: { cookie } }))
  const gone = (response: Response) => response.headers.getSetCookie().filter((text) => text.startsWith('ssk_back='))

  it('AC-19702.3: 그 창의 쿠키가 있으면 로그인 뒤 같은 origin의 /phone-host로, 실패하면 /phone-host?error=1로 가고 쿠키를 지운다', async () => {
    const response = await back('?code=abc', 'ssk_back=phone-host')
    expect(response.headers.get('location')).toBe(`${ORIGIN}/phone-host`)
    expect(response.headers.getSetCookie().some((text) => text.startsWith('ssk_demo=;'))).toBe(true)
    expect(gone(response)).toHaveLength(1)
    expect(gone(response)[0]).toMatch(/^ssk_back=;/)
    expect(gone(response)[0]).toContain('Path=/auth/callback')
    expect(gone(response)[0]).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT')
    const denied = await back('?error=access_denied', 'ssk_back=phone-host')
    expect(denied.headers.get('location')).toBe(`${ORIGIN}/phone-host?error=1`)
    expect(gone(denied)).toHaveLength(1)
    exchangeCodeForSession.mockResolvedValue({ data: { session: null, user: null }, error: new Error(SECRET) })
    expect((await back('?code=abc', 'ssk_back=phone-host')).headers.get('location')).toBe(`${ORIGIN}/phone-host?error=1`)
  })

  it.each(['/phone-host', 'phone-host/', 'phone-host?x=1', '//evil.example', 'https://evil.example', 'PHONE-HOST', 'constructor', ''])('AC-19702.3: 정해 둔 낱말이 아닌 쿠키 값(%s)은 버리고 /dashboard로 간다', async (value) => {
    expect((await back('?code=abc', `ssk_back=${value}`)).headers.get('location')).toBe(`${ORIGIN}/dashboard`)
    expect((await back('', `ssk_back=${value}`)).headers.get('location')).toBe(`${ORIGIN}/login?error=1`)
  })

  it('AC-19702.3: 주소의 next는 읽지 않는다', async () => {
    expect((await call('?code=abc&next=/phone-host')).headers.get('location')).toBe(`${ORIGIN}/dashboard`)
  })

  it('AC-19702.3: 창이 적는 쿠키는 콜백이 알아듣는 그 낱말이고, 콜백 길에만 10분 간다', async () => {
    const text = backCookie()
    expect(text).toBe('ssk_back=phone-host; Path=/auth/callback; Max-Age=600; SameSite=Lax; Secure')
    expect((await back('?code=abc', text.split(';')[0]!)).headers.get('location')).toBe(`${ORIGIN}/phone-host`)
  })

  it('AC-20002.4: 의사랑 창이 적은 낱말이면 같은 origin의 /uis-phone으로만 가고, 실패하면 /uis-phone?error=1이다. 쿠키는 지운다', async () => {
    const text = backCookie(BACK_UIS_PHONE)
    expect(text).toBe('ssk_back=uis-phone; Path=/auth/callback; Max-Age=600; SameSite=Lax; Secure')
    const done = await back('?code=abc&next=https://evil.example', text.split(';')[0]!)
    expect(done.headers.get('location')).toBe(`${ORIGIN}/uis-phone`)
    expect(gone(done)).toHaveLength(1)
    expect((await back('?error=access_denied', 'ssk_back=uis-phone')).headers.get('location')).toBe(`${ORIGIN}/uis-phone?error=1`)
    for (const value of ['/uis-phone', 'uis-phone/', 'uis-phone?x=1', 'UIS-PHONE'])
      expect((await back('?code=abc', `ssk_back=${value}`)).headers.get('location'), value).toBe(`${ORIGIN}/dashboard`)
  })
})
