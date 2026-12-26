import type { IncomingMessage } from 'node:http'
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match'
import { matchHas } from 'next/dist/shared/lib/router/utils/prepare-destination'
import { afterEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../next.config'
import { buildCsp } from './lib/csp'

// 입지 분석(/location)만 카카오 지도 CSP·Referrer를 넓힌다(specs/location REQ-7916 AC-7916.2, design.md 13절, ADR-044).
// next.config.ts headers()를 불러, Next가 하듯 경로에 맞는 줄을 차례대로 적용해 본다(같은 이름 머리는 뒤 줄이 덮는다).
// 줄 맞추기는 Next 자신의 path-to-regexp 맞추기(getPathMatch, Next 서버와 같은 strict)로 한다. 끝 '/'는 Next가 먼저 떼어 넘기므로 보지 않는다

const SUPABASE = 'https://abcd.supabase.co'

// cookie = 그 요청의 쿠키 글. 조건(has)이 있는 줄(체험 쿠키, specs/demo AC-14003.1)은 Next 자신의 matchHas로 그 쿠키가 있을 때만 센다
async function headersFor(path: string, cookie = ''): Promise<Record<string, string>> {
  const rules = await nextConfig.headers!()
  const out: Record<string, string> = {}
  for (const rule of rules) {
    const match = getPathMatch(rule.source, { strict: true, removeUnnamedParams: true })
    if (match(path) === false) continue
    if (matchHas({ headers: { cookie } } as IncomingMessage, {}, rule.has, rule.missing) === false) continue
    for (const h of rule.headers) out[h.key] = h.value
  }
  return out
}

const OLD = (isDev: boolean) => ({
  'Content-Security-Policy': buildCsp(isDev, SUPABASE),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', // open-doors AC-22004.3
})
const LOCATION = (isDev: boolean) => ({
  'Content-Security-Policy': buildCsp(isDev, SUPABASE, { kakao: true }),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', // open-doors AC-22004.3
})

describe('AC-7916.2 /location 응답 머리', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['/location', '/location/x', '/location/report/1'])(
    'AC-7916.2 %s 은 카카오 origin CSP + strict-origin-when-cross-origin, nosniff·DENY는 그대로',
    async (path) => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
      expect(await headersFor(path)).toEqual(LOCATION(false))
    },
  )

  it.each(['/dashboard', '/settings', '/locations', '/location-x', '/api/ai/location/query', '/api/ai/location/keys'])(
    'AC-7916.2 %s 은 옛 머리 그대로(카카오 origin 없음, no-referrer)',
    async (path) => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
      const h = await headersFor(path)
      expect(h).toEqual(OLD(false))
      expect(h['Content-Security-Policy']).not.toContain('kakao')
      expect(h['Content-Security-Policy']).not.toContain('daumcdn')
    },
  )

  it('AC-7916.2 개발 서버(NODE_ENV=development)는 /location에도 개발 CSP에 카카오 origin을 더한다', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    expect(await headersFor('/location/x')).toEqual(LOCATION(true))
    expect(await headersFor('/dashboard')).toEqual(OLD(true))
  })

  it('AC-7916.2 /location 줄은 전체 줄(/:path*) 뒤에 있고, CSP·Referrer-Policy 두 머리만 덮는다', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    const rules = await nextConfig.headers!()
    // google-link AC-8504.2: /location 뒤에 /sunap 줄 둘(CSP만 덮음, src/sunap-headers.test.ts)이 더해졌다
    // mediai AC-13004.5: 맨 끝에 AI 컴퓨터 창 /mediai/computer 줄 하나(CSP만 덮음, src/mediai-headers.test.ts)가 더해졌다
    // demo AC-14003.1: 그 뒤 맨 끝에 체험 쿠키가 있을 때만 세는 줄 하나(CSP만 덮음, src/demo-headers.test.ts)가 더해졌다
    expect(rules.filter((r) => r.has === undefined).map((r) => r.source)).toEqual(['/:path*', '/location', '/location/:path*', '/sunap', '/sunap/:path*', '/mediai/computer'])
    expect(rules.slice(6).map((r) => [r.source, r.has])).toEqual([['/:path*', [{ type: 'cookie', key: 'ssk_demo', value: '1' }]]])
    for (const rule of rules.filter((r) => r.source.startsWith('/location'))) {
      expect(rule.headers.map((h) => h.key)).toEqual(['Content-Security-Policy', 'Referrer-Policy'])
    }
  })

  it('AC-8504.3 /location CSP는 카카오 origin·Referrer 그대로이고 connect-src에 구글 코드 두 origin도 있다(frame-src 없음)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    for (const path of ['/location', '/location/x']) {
      const h = await headersFor(path)
      const csp = h['Content-Security-Policy']!
      const connect = csp.split(';').map((part) => part.trim().split(/\s+/)).find(([name]) => name === 'connect-src')!.slice(1)
      expect(connect).toEqual([
        "'self'",
        SUPABASE,
        'https://script.google.com',
        'https://script.googleusercontent.com',
        'ws://127.0.0.1:47613',
        'ws://127.0.0.1:47614',
        'https://dapi.kakao.com',
        'https://rv.map.kakao.com',
        'https://ssl.kakaocdn.net',
        'https://t1.kakaocdn.net',
      ])
      expect(csp).not.toContain('frame-src')
      expect(csp).toContain("frame-ancestors 'none'")
      expect(csp).toContain("object-src 'none'")
      expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
      expect(h['X-Frame-Options']).toBe('DENY')
    }
  })

  it('AC-14003.1 체험 쿠키가 있으면 /location에도 카카오 origin이 없다(체험 줄이 이긴다), 값이 다르면 지금 머리 그대로다', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    expect((await headersFor('/location', 'ssk_demo=1'))['Content-Security-Policy']).not.toMatch(/kakao|daumcdn|supabase/)
    expect(await headersFor('/location', 'ssk_demo=0')).toEqual(LOCATION(false))
  })

  it('AC-7916.2 Supabase 주소가 없어도 /location 머리는 붙는다', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', undefined)
    const h = await headersFor('/location')
    expect(h['Content-Security-Policy']).toBe(buildCsp(false, '', { kakao: true }))
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
  })
})
