import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getRelativeURL } from 'next/dist/shared/lib/router/utils/relativize-url'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config, middleware } from './middleware'

// 세션 새로 고침(updateSession)은 TASK-2가 시험했다. 여기서는 그 결과로 어디로 보내는지만 본다
const { updateSession } = vi.hoisted(() => ({ updateSession: vi.fn() }))
vi.mock('@/lib/supabase/middleware', () => ({ updateSession }))

const ORIGIN = 'http://localhost:3000'
const COOKIE = 'sb-abcd-auth-token'
const NO_STORE = 'private, no-cache, no-store, must-revalidate, max-age=0'

// updateSession이 세션을 새로 고쳤다고 치고(새 쿠키 + 캐시 금지 헤더) 그 응답을 돌려준다
function session(userId: string | null, refreshed = true) {
  updateSession.mockImplementation(async (request: NextRequest) => {
    const response = NextResponse.next({ request })
    if (refreshed) {
      response.cookies.set(COOKIE, 'new', { path: '/', sameSite: 'lax', httpOnly: false, maxAge: 400 })
      response.headers.set('Cache-Control', NO_STORE)
      response.headers.set('Expires', '0')
      response.headers.set('Pragma', 'no-cache')
    }
    return { response, userId }
  })
}

const request = (path: string) => new NextRequest(`${ORIGIN}${path}`, { headers: { cookie: `${COOKIE}=old` } })

beforeEach(() => {
  updateSession.mockReset()
})

describe('middleware', () => {
  // android-app(specs/android-app): 크롬이 로그인 없이 앱 확인 파일(public/.well-known/assetlinks.json)을 읽어야 앱이 주소 줄 없이 뜬다
  it.each(['/.well-known/assetlinks.json', '/.well-known/assetlinks.json?t=1'])(
    'AC-18902.1 로그인 안 함 + %s는 세션을 읽지 않고 그대로 준다',
    async (path) => {
      session(null)
      const response = await middleware(request(path))
      expect(updateSession).not.toHaveBeenCalled()
      expect(response.headers.get('location')).toBeNull()
      expect(response.headers.get('x-middleware-next')).toBe('1')
    },
  )

  // 그대로 주는 것은 그 파일 하나뿐이다 — 대소문자만 다른 것 · 같은 폴더의 다른 파일 · 비슷한 이름 · 다른 곳의 같은 이름은 보통 경로처럼 /login
  it.each([
    '/.well-known',
    '/.well-known/other.json',
    '/.well-knownx/assetlinks.json',
    '/x/.well-known/assetlinks.json',
    '/.Well-Known/assetlinks.json',
    '/.WELL-KNOWN/ASSETLINKS.JSON',
    '/.well-known/ASSETLINKS.JSON',
    '/.well-known/assetlinks.jsonx',
    '/.well-known/assetlinks.json/x',
  ])('AC-18902.2 로그인 안 함 + %s → 세션을 읽고 /login으로 redirect', async (path) => {
    session(null)
    const response = await middleware(request(path))
    expect(updateSession).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login`)
  })

  it('AC-002.1 요청을 updateSession에 넘겨 세션을 새로 고친다', async () => {
    session('user-1')
    const req = request('/dashboard')
    await middleware(req)
    expect(updateSession).toHaveBeenCalledWith(req)
  })

  it.each(['/dashboard', '/admin', '/admin/x', '/consulting', '/consulting/work', '/signup', '/pending', '/settings', '/dashboard?tab=1'])(
    'AC-002.1 로그인 안 함 + %s → /login으로 redirect',
    async (path) => {
      session(null)
      const response = await middleware(request(path))
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toBe(`${ORIGIN}/login`)
    },
  )

  it.each(['/login', '/auth/callback?code=abc', '/auth/callback'])('AC-002.1 로그인 안 함 + %s는 그대로', async (path) => {
    session(null)
    const response = await middleware(request(path))
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })

  it('AC-002.1 로그인 안 함 + /login?error=1은 그대로(경로만 보고 쿼리는 보지 않는다 → 돌림 고리·오류 표시 사라짐 방지)', async () => {
    session(null)
    const response = await middleware(request('/login?error=1'))
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })

  it.each([null, 'user-1'])('AC-002.6 랜딩 /는 로그인 여부와 상관없이 그대로(userId %s)', async (userId) => {
    session(userId)
    const response = await middleware(request('/'))
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })

  it.each(['/login', '/login?error=1'])('AC-002.4 로그인 함(병원 상태 unknown) + %s → /dashboard로 redirect', async (path) => {
    session('user-1')
    const response = await middleware(request(path))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${ORIGIN}/dashboard`)
  })

  it.each(['/dashboard', '/admin', '/signup', '/pending', '/auth/callback?code=abc'])(
    'AC-002.4 로그인 함 + %s는 그대로(병원 상태는 페이지 guard가 본다)',
    async (path) => {
      session('user-1')
      const response = await middleware(request(path))
      expect(response.headers.get('location')).toBeNull()
      expect(response.headers.get('x-middleware-next')).toBe('1')
    },
  )

  it('AC-002.1 그대로 갈 때는 updateSession의 응답(새 세션 쿠키 포함)을 돌려준다', async () => {
    session('user-1')
    const response = await middleware(request('/dashboard'))
    expect(response.cookies.get(COOKIE)?.value).toBe('new')
    expect(response.headers.get('Cache-Control')).toBe(NO_STORE)
  })

  it.each([
    [null, '/dashboard'],
    ['user-1', '/login'],
  ])('AC-002.1 redirect 응답에도 세션 쿠키와 캐시 금지 헤더가 실린다(userId %s, %s)', async (userId, path) => {
    session(userId)
    const response = await middleware(request(path))
    expect(response.headers.get('location')).not.toBeNull()
    expect(response.cookies.get(COOKIE)).toMatchObject({ value: 'new', path: '/', sameSite: 'lax', maxAge: 400 })
    expect(response.headers.get('Cache-Control')).toBe(NO_STORE)
    expect(response.headers.get('Expires')).toBe('0')
    expect(response.headers.get('Pragma')).toBe('no-cache')
    // 그대로 가라는 Next 내부 표시는 옮기지 않는다
    expect(response.headers.get('x-middleware-next')).toBeNull()
  })

  it('AC-002.1 세션을 새로 고치지 않았으면 redirect에 쿠키·캐시 헤더를 지어내지 않는다', async () => {
    session(null, false)
    const response = await middleware(request('/dashboard'))
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login`)
    expect(response.cookies.getAll()).toEqual([])
    expect(response.headers.get('Cache-Control')).toBeNull()
  })

  it('AC-002.1 redirect는 같은 origin의 고정 경로뿐(돌아갈 주소 쿼리를 붙이지도 따르지도 않는다)', async () => {
    session(null)
    const response = await middleware(request('/dashboard?next=https://evil.example&redirect=//evil.example'))
    expect(response.headers.get('location')).toBe(`${ORIGIN}/login`)
    session('user-1')
    const signedIn = await middleware(request('/login?next=https://evil.example&returnTo=https://evil.example'))
    expect(signedIn.headers.get('location')).toBe(`${ORIGIN}/dashboard`)
  })
})

describe('config.matcher', () => {
  // Next가 실제로 쓰는 판정(앞뒤에 _next/data·.json 등을 붙이고, 대소문자를 가린다)으로 본다
  const matches = (path: string) => unstable_doesMiddlewareMatch({ config, url: `${ORIGIN}${path}` })

  it.each([
    '/',
    '/login',
    '/auth/callback',
    '/signup',
    '/pending',
    '/dashboard',
    '/admin',
    '/admin/x',
    '/settings',
    '/landing',
    '/landingx/a',
    '/fake-sample',
    '/api/ai/analyze',
    // Next는 _next/data 요청을 matcher 앞에 붙여 늘 거치게 한다
    '/_next/data/build/x.json',
    // 확장자는 대소문자를 가린다(소문자만 거치지 않는다)
    '/A.PNG',
  ])('AC-002.7 %s는 middleware를 거친다', (path) => {
    expect(matches(path)).toBe(true)
  })

  it.each([
    '/_next/static/chunks/main.js',
    '/_next/static/media/analyze.worker.0a1b2c.js',
    '/_next/image',
    '/favicon.ico',
    '/landing/feature-stats.jpg',
    '/landing/hero.json',
    '/fake-sample/bit-sample.csv',
    '/logo.svg',
    '/images/a.png',
    '/a.jpg',
    '/a.jpeg',
    '/a.gif',
    '/a.webp',
    '/a.avif',
    '/icon.ico',
    '/landing/intro.mp4',
    '/video/intro.mp4',
    '/video/intro.webm',
  ])('AC-002.7 %s는 middleware를 거치지 않는다', (path) => {
    expect(matches(path)).toBe(false)
  })

  // helper-direct REQ-10811(design.md 5.3): 도우미가 로그인 없이 새 판 알림 파일(public/helper-update/latest.json)을 읽는다
  // → helper-update/ 아래는 middleware(로그인으로 돌리기)를 거치지 않는다
  it.each(['/helper-update/latest.json', '/helper-update/latest.json?t=1'])(
    'AC-10811.3 %s는 middleware를 거치지 않는다(로그인 안 해도 /login으로 돌리지 않고 파일을 준다)',
    (path) => {
      expect(matches(path)).toBe(false)
    },
  )

  // 의사랑 도우미의 새 판 알림 파일도 같다(uis-helper design.md 8절). 첫 릴리스 전에는 404가 그대로 가야 도우미가 '새 판 없음'으로 안다
  it.each(['/uis-helper-update/latest.json', '/uis-helper-update/latest.json?t=1'])(
    'AC-18116.1 %s는 middleware를 거치지 않는다(로그인 안 해도 /login으로 돌리지 않는다)',
    (path) => {
      expect(matches(path)).toBe(false)
    },
  )

  it.each(['/uis-helper-update', '/uis-helper-updatex/latest.json', '/x/uis-helper-update/latest.json', '/Uis-Helper-Update/latest.json', '/uis-helper'])(
    'AC-18116.1 %s는 그대로 middleware를 거친다',
    (path) => {
      expect(matches(path)).toBe(true)
    },
  )

  // android-app(specs/android-app): 앱 확인 파일은 matcher에서 빼지 않는다 — Vercel은 matcher를 대소문자 없이 맞춰 /.Well-Known/…까지 건너뛰었다(2026-12-23 검토)
  it.each(['/.well-known/assetlinks.json', '/.Well-Known/assetlinks.json', '/.well-known/other.json'])(
    'AC-18902.2 matcher: %s도 middleware를 거친다(그대로 줄지는 middleware 안에서 정한다)',
    (path) => {
      expect(matches(path)).toBe(true)
    },
  )

  // 빼는 것은 helper-update/로 시작하는 경로뿐이다 — 비슷한 이름·다른 곳의 같은 이름·다른 화면은 그대로 거친다
  it.each([
    '/helper-update',
    '/helper-updatex/latest.json',
    '/x/helper-update/latest.json',
    '/Helper-Update/latest.json',
    '/dashboard',
    '/login',
    '/settings',
    '/admin',
    '/api/ai/analyze',
  ])('AC-10811.3 %s는 그대로 middleware를 거친다', (path) => {
    expect(matches(path)).toBe(true)
  })
})

// 체험판(specs/demo REQ-14001, design.md 1절). 체험은 로그인 우회가 아니다 — 쿠키는 로그인 안 한 사람을 따로 만든 화면 나무(/demo/…)로 보낼 뿐이고,
// 진짜 화면 · /api/의 문지기는 그대로다. 주소마다 판정은 src/lib/demo/route.test.ts가 보고, 여기서는 응답(머리 · 쿠키)을 본다
describe('체험 쿠키(ssk_demo)', () => {
  const visit = (path: string, cookie = 'ssk_demo=1') => new NextRequest(`${ORIGIN}${path}`, { headers: { cookie } })
  const rewriteOf = (response: NextResponse) => response.headers.get('x-middleware-rewrite')
  const isNext = (response: NextResponse) => response.headers.get('x-middleware-next') === '1'

  // app 폴더에서 화면 · 서버 경로를 읽는다(새로 생긴 것도 저절로 든다). 괄호 폴더는 주소에 없고 [...rest]는 아무 주소다
  const APP = join(process.cwd(), 'src/app')
  const routesOf = (file: 'page.tsx' | 'route.ts', dir: string) =>
    readdirSync(join(APP, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name === file)
      .map((entry) => entry.parentPath.slice(APP.length).replaceAll('\\', '/').split('/').filter((part) => !part.startsWith('(')))
      .map((parts) => parts.map((part) => (part.startsWith('[') ? 'no-such-page' : part)).join('/') || '/')
  const SCREENS = [...routesOf('page.tsx', '(app)'), ...routesOf('page.tsx', '(mediai)'), ...routesOf('page.tsx', '(onboarding)')]
  const APIS = routesOf('route.ts', 'api')

  it('AC-14001.3: 로그인 안 함 + 쿠키 → 주소는 그대로 두고(redirect 없음) /demo/… 나무로 바꿔 그린다, 쿼리도 그대로', async () => {
    session(null, false)
    const response = await middleware(visit('/stats?tab=sales&month=2026-11'))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(isNext(response)).toBe(false)
    expect(rewriteOf(response)).toBe(`${ORIGIN}/demo/stats?tab=sales&month=2026-11`)
  })

  it('AC-14001.3: 체험 쿠키로 열리는 진짜 화면이 없다 — app 폴더의 모든 화면이 /demo/… 또는 /dashboard로 간다', async () => {
    session(null, false)
    expect(SCREENS.length).toBeGreaterThan(40)
    for (const path of SCREENS) {
      const response = await middleware(visit(path))
      expect(isNext(response), path).toBe(false)
      const to = rewriteOf(response)
      if (to === null) expect(response.headers.get('location'), path).toBe(`${ORIGIN}/dashboard`)
      else expect(to, path).toBe(`${ORIGIN}/demo${path}`)
    }
  })

  it('AC-14001.6: 체험 쿠키로 /api/가 하나도 열리지 않는다 — 모든 서버 경로의 응답이 쿠키 없는 사람과 똑같다', async () => {
    session(null, false)
    expect(APIS.length).toBeGreaterThan(10)
    for (const path of [...APIS, '/api', '/api/no-such', '/api/ai/report?x=1', '/%61pi/ai/report']) {
      for (const method of ['GET', 'POST']) {
        const ask = (cookie: string) => middleware(new NextRequest(`${ORIGIN}${path}`, { method, headers: { cookie } }))
        const [withCookie, without] = [await ask('ssk_demo=1'), await ask('')]
        // 안쪽으로 넘기는 요청 쿠키 글(x-middleware-request-cookie)만 보낸 그대로 다르다
        const answer = (response: NextResponse) => [...response.headers].filter(([name]) => name !== 'x-middleware-request-cookie')
        expect(answer(withCookie), path).toEqual(answer(without))
        expect(withCookie.status, path).toBe(without.status)
        expect(rewriteOf(withCookie), path).toBeNull()
        // 처음부터 공개인 모으기 경로(CRON_SECRET이 지킨다) 하나 말고는 모두 /login
        if (path !== '/api/ai/notices/collect') expect(withCookie.headers.get('location'), path).toBe(`${ORIGIN}/login`)
      }
    }
  })

  it('AC-14001.6: 진짜 화면 · 서버 경로 · 문지기 파일은 체험을 알지 못한다(쿠키 이름 · lib/demo를 읽지 않는다)', () => {
    const files = [
      ...['(app)', '(mediai)', '(onboarding)', 'api'].flatMap((dir) =>
        readdirSync(join(APP, dir), { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name))
          .map((entry) => join(entry.parentPath, entry.name)),
      ),
      ...['auth/gate.ts', 'auth/guard.server.ts', 'auth/hospital.server.ts', 'auth/tabAccess.server.ts', 'supabase/server.ts', 'supabase/middleware.ts'].map(
        (file) => join(process.cwd(), 'src/lib', file),
      ),
    ]
    expect(files.length).toBeGreaterThan(60)
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/ssk_demo|DEMO_COOKIE|lib\/demo|components\/demo/)
  })

  it.each(['/login', '/login?error=1', '/signup', '/pending', '/admin', '/location', '/consulting/work', '/mediai/computer', '/demo', '/demo/stats'])(
    'AC-14001.3: 체험 + %s → /dashboard로 보낸다(쿼리는 버린다)',
    async (path) => {
      session(null, false)
      const response = await middleware(visit(path))
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toBe(`${ORIGIN}/dashboard`)
    },
  )

  it('AC-14001.3: 체험이 아닌 사람이 /demo/…를 바로 열면 /login, 로그인했으면 /dashboard', async () => {
    session(null, false)
    expect((await middleware(visit('/demo/stats', ''))).headers.get('location')).toBe(`${ORIGIN}/login`)
    session('user-1', false)
    expect((await middleware(visit('/demo/stats', ''))).headers.get('location')).toBe(`${ORIGIN}/dashboard`)
  })

  it.each(['/', '/auth/callback?code=abc', '/staff/staff-template.xlsx', '/poster/fonts/Pretendard-Bold.subset.woff2'])(
    'AC-14001.3: 체험 + %s 는 그대로 준다',
    async (path) => {
      session(null, false)
      const response = await middleware(visit(path))
      expect(isNext(response)).toBe(true)
      expect(response.headers.get('location')).toBeNull()
      expect(rewriteOf(response)).toBeNull()
    },
  )

  it.each(['', 'ssk_demo=', 'ssk_demo=0', 'ssk_demo=11', 'ssk_demo=true', 'x_ssk_demo=1', 'ssk_view=1'])(
    'AC-14001.6: 쿠키가 없거나 값이 1이 아니면(%j) 지금처럼 /login으로 간다',
    async (cookie) => {
      session(null, false)
      for (const path of ['/dashboard', '/claim/sam', '/staff/staff-template.xlsx']) {
        const response = await middleware(visit(path, cookie))
        expect(response.status).toBe(307)
        expect(response.headers.get('location')).toBe(`${ORIGIN}/login`)
      }
    },
  )

  describe('AC-14001.4 로그인한 브라우저에 남은 체험 쿠키', () => {
    // 브라우저처럼 응답의 Set-Cookie를 담고 Location을 따라간다(지난 날짜 · Max-Age=0이면 지운다). 멈추지 않으면 던진다
    async function browse(start: string, userId: string | null, cookies: Record<string, string>) {
      const jar = new Map(Object.entries(cookies))
      const trail: string[] = []
      let url = new URL(start, ORIGIN)
      for (let step = 0; step < 6; step++) {
        session(userId, false)
        const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
        const response = await middleware(new NextRequest(url, { headers: { cookie } }))
        for (const text of response.headers.getSetCookie()) {
          const [name, value] = text.split(';')[0]!.split('=') as [string, string]
          if (/Max-Age=0|Expires=Thu, 01 Jan 1970/.test(text)) jar.delete(name)
          else jar.set(name, value)
        }
        const location = response.headers.get('location')
        if (location === null) return { trail, response, jar }
        url = new URL(location, url)
        trail.push(url.href)
      }
      throw new Error(`멈추지 않고 되풀이한다: ${trail.join(' → ')}`)
    }

    it('AC-14001.4: 쿠키를 지우고 같은 주소(쿼리까지)로 307 — 그려 주지 않는다', async () => {
      session('user-1', false)
      const response = await middleware(visit('/stats?tab=sales'))
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toBe(`${ORIGIN}/stats?tab=sales`)
      expect(rewriteOf(response)).toBeNull()
      const [cleared, ...rest] = response.headers.getSetCookie()
      expect(rest).toEqual([])
      expect(cleared).toMatch(/^ssk_demo=; Path=\/;/)
      for (const part of [/Max-Age=0/, /Expires=Thu, 01 Jan 1970 00:00:00 GMT/, /Secure/, /SameSite=lax/i]) expect(cleared).toMatch(part)
    })

    it.each([
      ['/dashboard', ['/dashboard']],
      ['/stats?tab=sales', ['/stats?tab=sales']],
      ['/', ['/']],
      ['/login', ['/login', '/dashboard']],
      ['/demo/stats', ['/demo/stats', '/dashboard']],
      ['/auth/callback?code=abc', ['/auth/callback?code=abc']],
      ['/api/ai/report', ['/api/ai/report']],
    ])('AC-14001.4: %s 을 열면 쿠키가 사라진 뒤 진짜 화면에서 멈춘다(되풀이 없음)', async (start, steps) => {
      const { trail, response, jar } = await browse(start, 'user-1', { [COOKIE]: 'old', ssk_demo: '1' })
      expect(trail).toEqual(steps.map((path) => `${ORIGIN}${path}`))
      expect(isNext(response)).toBe(true)
      expect([...jar.keys()]).toEqual([COOKIE])
    })

    it('AC-14001.4: 체험 · 쿠키 없는 사람도 어느 주소에서든 몇 걸음 안에 멈춘다(되풀이 없음)', async () => {
      for (const path of [...SCREENS, ...APIS, '/', '/login', '/demo', '/demo/x', '//evil.example/x']) {
        for (const cookies of [{ ssk_demo: '1' }, {}] as Record<string, string>[]) {
          const { trail } = await browse(path, null, cookies)
          expect(trail.length, path).toBeLessThanOrEqual(2)
        }
      }
    })
  })

  it.each([
    ['바꿔 그리기', null, '/dashboard'],
    ['막힌 주소', null, '/admin'],
    ['쿠키 지우기', 'user-1', '/dashboard'],
    ['정적 파일', null, '/staff/staff-template.xlsx'],
  ])('AC-14001.3·AC-14001.4: %s 응답에도 새 세션 쿠키와 캐시 금지 머리가 실린다(안 실으면 세션이 끊긴다)', async (_name, userId, path) => {
    session(userId)
    const response = await middleware(visit(path, `${COOKIE}=old; ssk_demo=1`))
    const line = response.headers.getSetCookie().find((text) => text.startsWith(`${COOKIE}=`))
    expect(line).toMatch(/^sb-abcd-auth-token=new; Path=\/; .*Max-Age=400/)
    expect(response.headers.get('Cache-Control')).toBe(NO_STORE)
    expect(response.headers.get('Expires')).toBe('0')
    expect(response.headers.get('Pragma')).toBe('no-cache')
  })

  it('AC-14001.4: 체험 화면 응답은 브라우저가 담아 두지 않는다(로그인한 뒤 [뒤로]로 같은 주소의 가짜 화면이 나오지 않게)', async () => {
    session(null, false)
    expect((await middleware(visit('/dashboard'))).headers.get('Cache-Control')).toBe('private, no-store')
  })

  it('AC-14001.4: 열린 리디렉트가 없다 — //evil 같은 주소 · 돌아갈 주소 쿼리로도 이 사이트를 벗어나지 않는다', async () => {
    const paths = ['//evil.example/x', '///evil.example', '/\\evil.example', '/\\/evil.example', '/dashboard?next=https://evil.example', '/login?next=//evil.example', '/demo//evil.example', '/@evil.example']
    for (const [userId, cookie] of [['user-1', 'ssk_demo=1'], ['user-1', ''], [null, 'ssk_demo=1'], [null, '']] as const) {
      for (const path of paths) {
        session(userId, false)
        const response = await middleware(visit(path, cookie))
        const to = response.headers.get('location') ?? rewriteOf(response)
        if (to === null) continue
        expect(new URL(to).origin, `${path} → ${to}`).toBe(ORIGIN)
        // Next는 같은 사이트 Location에서 사이트 이름을 떼고 보낸다(getRelativeURL) → 뗀 글도 이 사이트로 읽혀야 한다
        expect(new URL(getRelativeURL(to, `${ORIGIN}${path}`), ORIGIN).origin, `${path} → ${to}`).toBe(ORIGIN)
      }
    }
  })
})
