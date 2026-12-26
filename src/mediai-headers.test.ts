import type { IncomingMessage } from 'node:http'
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match'
import { matchHas } from 'next/dist/shared/lib/router/utils/prepare-destination'
import { afterEach, describe, expect, it, vi } from 'vitest'
import nextConfig from '../next.config'
import { buildCsp } from './lib/csp'

// AI 컴퓨터 창(/mediai/computer)만 CSP connect-src에 같은 컴퓨터의 로컬 AI 주소 http://127.0.0.1:11434를 더한다
// (specs/mediai REQ-13004 AC-13004.5, design.md 7절 'CSP', ADR-079). 본보기는 location-headers.test.ts · sunap-headers.test.ts —
// next.config.ts headers()를 불러, Next가 하듯 경로에 맞는 줄을 차례대로 적용해 본다(같은 이름 머리는 뒤 줄이 덮는다).
// 줄 맞추기는 Next 자신의 path-to-regexp 맞추기(getPathMatch, Next 서버와 같은 strict)로 한다. 끝 '/'는 Next가 먼저 떼어 넘기므로 보지 않는다

const SUPABASE = 'https://abcd.supabase.co'
const OLLAMA = 'http://127.0.0.1:11434'
const COMPUTER = '/mediai/computer'
// 물어보기 탭(/mediai)과 이름이 비슷한 주소, 다른 탭·서버 경로까지
const OTHER_PATHS = [
  '/login',
  '/dashboard',
  '/mediai',
  '/mediai/x',
  '/mediai/computers',
  '/mediai/computer/x',
  '/mediai/computer-x',
  '/mediaicomputer',
  '/computer',
  '/x/mediai/computer',
  '/erp',
  '/schedule',
  '/claim',
  '/admin',
  '/settings',
  '/sunap',
  '/sunap/x',
  '/location',
  '/location/x',
  '/api/ai/location/query',
  '/api/ai/notices/collect',
]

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

const computer = (isDev: boolean) => ({
  'Content-Security-Policy': buildCsp(isDev, SUPABASE, { ollama: true }),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', // open-doors AC-22004.3
})

describe('AC-13004.5 /mediai/computer 응답 머리', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it(`AC-13004.5: ${COMPUTER}는 connect-src에 ${OLLAMA}를 한 번 더한 CSP이고 nosniff·no-referrer·DENY는 그대로다`, async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    const h = await headersFor(COMPUTER)
    expect(h).toEqual(computer(false))
    const now = directives(h['Content-Security-Policy']!)
    const plain = directives((await headersFor('/dashboard'))['Content-Security-Policy']!)
    expect(now['connect-src']).toEqual([...plain['connect-src']!, OLLAMA])
    expect(Object.entries(now).filter(([name]) => name !== 'connect-src')).toEqual(Object.entries(plain).filter(([name]) => name !== 'connect-src'))
  })

  it.each(OTHER_PATHS)('AC-13004.5: %s 에는 로컬 AI 주소가 없다', async (path) => {
    for (const env of ['test', 'development']) {
      vi.stubEnv('NODE_ENV', env)
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
      const csp = (await headersFor(path))['Content-Security-Policy']!
      expect(csp, env).toContain("default-src 'self'")
      expect(csp, env).not.toContain('11434')
    }
  })

  it(`AC-13004.5: 더하는 줄은 ${COMPUTER} 하나이고 전체 줄(/:path*) 뒤에 있으며 CSP 머리 하나만 덮는다`, async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    const rules = await nextConfig.headers!()
    const mine = rules.filter((r) => r.headers.some((h) => h.value.includes('11434')))
    expect(mine).toEqual([{ source: COMPUTER, headers: [{ key: 'Content-Security-Policy', value: buildCsp(false, SUPABASE, { ollama: true }) }] }])
    expect(rules[0]!.source).toBe('/:path*')
    expect(rules.indexOf(mine[0]!)).toBeGreaterThan(0)
  })

  it(`AC-13004.5: 개발 서버(NODE_ENV=development)도 ${COMPUTER}에 개발 CSP + 로컬 AI 주소를 준다`, async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    expect(await headersFor(COMPUTER)).toEqual(computer(true))
  })

  it(`AC-14003.1: 체험 쿠키가 있으면 ${COMPUTER}에도 로컬 AI 주소가 없다(체험 줄이 이긴다), 값이 다르면 지금 머리 그대로다`, async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE)
    expect((await headersFor(COMPUTER, 'ssk_demo=1'))['Content-Security-Policy']).not.toContain('127.0.0.1')
    expect(await headersFor(COMPUTER, 'ssk_demo=0')).toEqual(computer(false))
  })

  it(`AC-13004.5: Supabase 주소가 없어도 ${COMPUTER} 머리는 붙는다`, async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', undefined)
    const h = await headersFor(COMPUTER)
    expect(h['Content-Security-Policy']).toBe(buildCsp(false, '', { ollama: true }))
    expect(h['X-Frame-Options']).toBe('DENY')
  })
})
