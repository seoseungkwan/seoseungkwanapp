import type { IncomingMessage } from 'node:http'
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match'
import { matchHas } from 'next/dist/shared/lib/router/utils/prepare-destination'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../next.config'
import { buildCsp } from './lib/csp'
import { DEMO_COOKIE } from './lib/demo/mode'

// 체험(쿠키 ssk_demo=1)으로 온 응답만 바깥을 막은 CSP를 받는다(specs/demo AC-14003.1, design.md 1절). 본보기는 location · sunap · mediai-headers.test.ts —
// next.config.ts headers()를 불러, Next가 하듯 경로와 쿠키에 맞는 줄을 차례대로 적용해 본다(같은 이름 머리는 뒤 줄이 덮는다).
// 줄 맞추기는 Next 자신의 맞추기(getPathMatch · matchHas, Next 서버와 같은 strict)로 한다. 끝 '/'는 Next가 먼저 떼어 넘기므로 첫 화면은 ''로 본다

const SUPABASE = 'https://abcd.supabase.co'
const DEMO = 'ssk_demo=1'
// 체험이 아닌 쿠키들: 없음 · 다른 값 · 이름만 비슷함 · 다른 쿠키
const NOT_DEMO = ['', 'ssk_demo=', 'ssk_demo=0', 'ssk_demo=11', 'ssk_demo=true', 'x_ssk_demo=1', 'ssk_demo2=1', 'sb-abcd-auth-token=1; ssk_view=1']
const PATHS = [
  '',
  '/login',
  '/dashboard',
  '/stats',
  '/claim',
  '/calendar',
  '/sunap',
  '/sunap/x',
  '/location',
  '/location/x',
  '/mediai',
  '/mediai/computer',
  '/demo/dashboard',
  '/api/ai/report',
  '/_next/static/media/analyze.worker.0a1b2c.js',
]

async function headersFor(path: string, cookie = ''): Promise<Record<string, string>> {
  const request = { headers: { cookie } } as IncomingMessage
  const out: Record<string, string> = {}
  for (const rule of await nextConfig.headers!()) {
    const match = getPathMatch(rule.source, { strict: true, removeUnnamedParams: true })
    if (match(path) === false) continue
    if (matchHas(request, {}, rule.has, rule.missing) === false) continue
    for (const h of rule.headers) out[h.key] = h.value
  }
  return out
}

// 'connect-src x y; ...' → { 'connect-src': ['x', 'y'], ... }
function directives(csp: string): Record<string, string[]> {
  return Object.fromEntries(
    csp
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...values]) => [name, values]),
  )
}

// 체험판 전 머리(주소마다). 체험이 아니면 이 값과 글자까지 같아야 한다
function before(path: string, isDev: boolean): Record<string, string> {
  const opts = path.startsWith('/location') ? { kakao: true } : path.startsWith('/sunap') ? { sheetFrame: true } : path === '/mediai/computer' ? { ollama: true } : {}
  return {
    'Content-Security-Policy': buildCsp(isDev, SUPABASE, opts),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': path.startsWith('/location') ? 'strict-origin-when-cross-origin' : 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', // open-doors AC-22004.3
  }
}

describe('AC-14003.1 체험 응답 머리', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(PATHS)("AC-14003.1: 체험 + %s 의 connect-src는 'self'뿐이고 frame-src(구글)가 없다", async (path) => {
    for (const env of ['test', 'development']) {
      vi.stubEnv('NODE_ENV', env)
      const csp = (await headersFor(path, DEMO))['Content-Security-Policy']!
      const d = directives(csp)
      expect(d['connect-src'], env).toEqual(["'self'"])
      expect(Object.keys(d), env).not.toContain('frame-src')
      expect(d['default-src'], env).toEqual(["'self'"])
      // Supabase · 구글 · 도우미 창구 · 로컬 AI · 카카오 주소가 어느 지시어에도 없다
      expect(csp, env).not.toMatch(/supabase|google|127\.0\.0\.1|kakao|daumcdn|https?:|wss?:|\*/)
    }
  })

  it.each(PATHS)('AC-14003.1: 체험이 아니면 %s 의 머리는 지금 그대로다(글자까지)', async (path) => {
    for (const env of ['test', 'development']) {
      vi.stubEnv('NODE_ENV', env)
      for (const cookie of NOT_DEMO) expect(await headersFor(path, cookie), `${env} ${cookie}`).toEqual(before(path, env === 'development'))
    }
  })

  it.each(PATHS)('AC-14003.1: 체험 + %s 에서 바뀌는 머리는 CSP 하나다(nosniff · DENY · Referrer 그대로)', async (path) => {
    const demo = await headersFor(path, `a=b; ${DEMO}; c=d`)
    expect(demo).toEqual({ ...before(path, false), 'Content-Security-Policy': buildCsp(false, SUPABASE, { demo: true }) })
  })

  it('AC-14003.1: 체험 줄은 하나뿐이고 맨 뒤다(주소별 머리를 이긴다), 값이 1인 체험 쿠키만 본다', async () => {
    const rules = await nextConfig.headers!()
    expect(rules.filter((rule) => rule.has !== undefined || rule.missing !== undefined)).toEqual([rules.at(-1)])
    expect(rules.at(-1)).toEqual({
      source: '/:path*',
      has: [{ type: 'cookie', key: DEMO_COOKIE, value: '1' }],
      headers: [{ key: 'Content-Security-Policy', value: buildCsp(false, SUPABASE, { demo: true }) }],
    })
  })
})
