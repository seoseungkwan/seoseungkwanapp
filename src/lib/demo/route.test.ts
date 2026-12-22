import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { describe, expect, it } from 'vitest'
import { VIEWER_URL } from '@/components/stats/board/export/download'
import { ASSET_LINKS, config } from '@/middleware'
import { clearDemoCookie, DEMO_COOKIE } from './mode'
import { decideDemo, DEMO_COOKIE_GONE, DEMO_STATIC_FILES, samePath } from './route'

// 체험판 길 정하기(specs/demo design.md 1절). 순수 함수라 주소 · 로그인 · 쿠키 세 값만 본다

const visitor = (path: string) => decideDemo({ path, signedIn: false, demo: true }) // 로그인 안 함 + 체험 쿠키
const stranger = (path: string) => decideDemo({ path, signedIn: false, demo: false }) // 로그인 안 함 + 쿠키 없음
const member = (path: string) => decideDemo({ path, signedIn: true, demo: false }) // 로그인함 + 쿠키 없음
const memberWithCookie = (path: string) => decideDemo({ path, signedIn: true, demo: true })

const NONE = { kind: 'none' }
const DASHBOARD = { kind: 'redirect', to: '/dashboard' }

const APP_PATHS = [
  '/dashboard',
  '/stats',
  '/claim',
  '/claim/sam',
  '/claim/audit',
  '/claim/setup',
  '/notices/week',
  '/patients',
  '/worklog',
  '/sunap',
  '/calendar',
  '/schedule',
  '/mediai',
  '/erp',
  '/kakao',
  '/announce',
  '/ai-report',
  '/forms',
  '/staff/pay',
  '/inventory',
  '/contacts',
  '/library',
  '/settings/google-calendar',
]
const BLOCKED_PATHS = [
  '/login',
  '/signup',
  '/pending',
  '/admin',
  '/admin/compare',
  '/location',
  '/location/report/1',
  '/consulting',
  '/consulting/work',
  '/mediai/computer',
]
const DEMO_PATHS = ['/demo', '/demo/', '/demo/dashboard', '/demo/claim/sam', '/demo/demo']

describe('AC-14001.4 로그인한 사람', () => {
  it.each(['/', '/login', '/auth/callback', '/api/ai/report', ...APP_PATHS, ...BLOCKED_PATHS, ...DEMO_PATHS, ...DEMO_STATIC_FILES])(
    'AC-14001.4: 로그인함 + 체험 쿠키 + %s → 체험으로 보지 않고 쿠키를 지운다(drop)',
    (path) => {
      expect(memberWithCookie(path)).toEqual({ kind: 'drop' })
    },
  )

  it.each(['/', '/login', '/auth/callback', '/api/ai/report', ...APP_PATHS, ...BLOCKED_PATHS, ...DEMO_STATIC_FILES])(
    'AC-14001.4: 로그인함 + 쿠키 없음 + %s → 지금 판정 그대로(none)',
    (path) => {
      expect(member(path)).toEqual(NONE)
    },
  )

  it.each([...DEMO_PATHS, '/%64emo/dashboard', '//demo/dashboard'])(
    'AC-14001.3·AC-14001.4: 로그인함 + %s(체험용 나무 직접 열기) → /dashboard (가짜 자료가 보이지 않는다)',
    (path) => {
      expect(member(path)).toEqual(DASHBOARD)
    },
  )
})

describe('AC-14001.6 체험 쿠키가 없는 사람', () => {
  it.each(['/', '/login', '/auth/callback', '/api/ai/report', ...APP_PATHS, ...BLOCKED_PATHS, ...DEMO_STATIC_FILES, '/demos', '/demo-x', '/x/demo'])(
    'AC-14001.6: 로그인 안 함 + 쿠키 없음 + %s → 지금 판정 그대로(none)',
    (path) => {
      expect(stranger(path)).toEqual(NONE)
    },
  )

  it.each([...DEMO_PATHS, '/%64emo/dashboard', '//demo/dashboard'])('AC-14001.3: 로그인 안 함 + 쿠키 없음 + %s → /login', (path) => {
    expect(stranger(path)).toEqual({ kind: 'redirect', to: '/login' })
  })
})

describe('AC-14001.3 체험', () => {
  it.each(APP_PATHS)('AC-14001.3: %s 은 체험용 나무 /demo%s 로 바꿔 그린다', (path) => {
    expect(visitor(path)).toEqual({ kind: 'rewrite', to: `/demo${path}` })
  })

  it.each([...BLOCKED_PATHS, '/login/', '/admin/', '/mediai/computer/', '/%61dmin', '/consulting//work', ...DEMO_PATHS])(
    'AC-14001.3: %s 은 /dashboard로 보낸다',
    (path) => {
      expect(visitor(path)).toEqual(DASHBOARD)
    },
  )

  it.each(['/admins', '/location-x', '/consultings', '/loginx', '/mediai/computers', '/demos', '/demo-x', '/없는-화면'])(
    'AC-14001.3: 이름만 비슷하거나 없는 주소(%s)도 체험용 나무 안에서 답한다(진짜 화면으로 가지 않는다)',
    (path) => {
      expect(visitor(path)).toEqual({ kind: 'rewrite', to: `/demo${path}` })
    },
  )

  it.each(['/', '/auth/callback', '/api', '/api/ai/report', '/api/ai/notices/collect', '/%61pi/ai/report', '//api/ai/report'])(
    'AC-14001.6: 체험이어도 %s 은 지금 판정 그대로(none)',
    (path) => {
      expect(visitor(path)).toEqual(NONE)
    },
  )

  it('AC-14001.3: 바꿔 그릴 주소는 앞 빗금이 겹쳐도 /demo/ 한 겹 아래다(다른 사이트 주소가 되지 않는다)', () => {
    for (const path of ['//evil.example/x', '///evil.example', '/\\evil.example']) {
      const got = visitor(path)
      expect(got.kind, path).toBe('rewrite')
      expect((got as { to: string }).to, path).toMatch(/^\/demo\/evil\.example/)
    }
  })

  it('AC-14001.3: 깨진 % 글자도 던지지 않는다', () => {
    expect(visitor('/%E0%A4%A')).toEqual({ kind: 'rewrite', to: '/demo/%E0%A4%A' })
    expect(stranger('/%E0%A4%A')).toEqual(NONE)
  })
})

describe('AC-14001.4 같은 주소 다시 열기', () => {
  it('AC-14001.4: 앞 빗금이 겹친 주소는 하나로 줄인다(브라우저가 다른 사이트로 읽지 않게), 나머지는 그대로다', () => {
    expect(samePath('//evil.example/x')).toBe('/evil.example/x')
    expect(samePath('////evil.example')).toBe('/evil.example')
    expect(samePath('/\\evil.example')).toBe('/evil.example')
    expect(samePath('/\\/evil.example')).toBe('/evil.example')
    for (const path of ['/', '/dashboard', '/claim/sam', '/%EC%97%86%EC%9D%8C', '/x//y']) expect(samePath(path)).toBe(path)
  })

  it('AC-14001.4: 쿠키 지우기 값은 mode.ts의 지우는 글과 같은 이름 · 속성이고, 지난 날짜(Expires)도 있다', () => {
    const { name, value, path, sameSite, secure, maxAge, expires } = DEMO_COOKIE_GONE
    expect([name, value]).toEqual([DEMO_COOKIE, ''])
    expect(clearDemoCookie()).toBe(`${name}=${value}; Path=${path}; SameSite=${sameSite === 'lax' ? 'Lax' : '?'}; ${secure ? 'Secure' : '?'}; Max-Age=${maxAge}`)
    expect(expires.getTime()).toBe(0)
  })
})

// 문지기를 거치지 않고 그대로 주는 파일은 정해 둔 이름뿐이다 → public/에 파일이 늘면 이 시험이 떨어지고 사람이 정한다
describe('AC-14001.3 정해 둔 정적 파일', () => {
  const files = readdirSync(join(process.cwd(), 'public'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).replaceAll('\\', '/').split('/public/')[1]!)
    .map((path) => `/${path}`)
  // 그림 · 영상 · fake-sample/ · helper-update/는 처음부터 middleware를 거치지 않는다(matcher)
  // 안드로이드 앱 확인 파일(ASSET_LINKS)은 matcher를 거치지만 middleware가 체험 판정 전에 그대로 준다(specs/android-app design.md 2절)
  const guarded = files.filter((path) => path !== ASSET_LINKS && unstable_doesMiddlewareMatch({ config, url: `http://localhost:3000${path}` }))

  it('AC-14001.3: 목록은 public/에서 middleware를 거치는 실제 파일과 같다(관리자 화면 /location 아래 파일만 뺌)', () => {
    // 통계 보고서 [HTML로 받기]가 읽는 파일은 빌드할 때 생긴다(git에 없음) → 빌드하지 않은 폴더에서도 같은 답이 나오게 늘 있는 것으로 본다
    const all = [...new Set([...guarded, VIEWER_URL])]
    expect(files.length).toBeGreaterThan(100)
    const admin = all.filter((path) => path.startsWith('/location/'))
    expect(admin.length).toBeGreaterThan(0)
    expect([...DEMO_STATIC_FILES].sort()).toEqual(all.filter((path) => !admin.includes(path)).sort())
  })

  it.each([...DEMO_STATIC_FILES])('AC-14001.3: 체험 + %s → 그대로 준다(pass)', (path) => {
    expect(visitor(path)).toEqual({ kind: 'pass' })
  })

  it('AC-14001.3: 목록에 /api/ · /demo · 확장자 없는 주소가 없다', () => {
    for (const path of DEMO_STATIC_FILES) {
      if (path !== VIEWER_URL) expect(path).toMatch(/^\/(?:contacts|staff|poster)\/[\w./-]+\.[a-z0-9]+$/)
      expect(path).not.toContain('..')
    }
  })

  it.each(['/location/dongs/index.json', '/location/transit/rail.json'])('AC-14001.3: 관리자 화면 파일 %s → /dashboard', (path) => {
    expect(visitor(path)).toEqual(DASHBOARD)
  })

  it.each(['/contacts/other.xlsx', '/contacts/contacts-template.xlsx/x', '/poster/../api/x.xlsx', '/staff/pay.xlsx', '//contacts/contacts-template.xlsx'])(
    'AC-14001.6: 목록에 없는 주소(%s)는 확장자가 있어도 그대로 주지 않는다',
    (path) => {
      expect(visitor(path).kind).not.toBe('pass')
    },
  )
})
