import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { describe, expect, it } from 'vitest'
import nextConfig from '../../next.config'
import { decideRoute } from '@/lib/auth/gate'
import { decideDemo } from '@/lib/demo/route'
import { config } from '@/middleware'

// 사이트의 모든 문(specs/open-doors REQ-22004, ADR-116). 화면 · 서버 주소를 여기 적지 않고 src/app 폴더에서 찾는다 → 새 화면을 더해도 저절로 본다.
// 로그인 없이 여는 것이 옳다면 아래 목록에 까닭과 함께 적는다
const OPEN = [
  '/', // 첫 화면(소개)
  '/login',
  '/auth/callback', // 구글 로그인이 돌아오는 곳
  '/api/ai/notices/collect', // 고시 모으기: 비밀 글자(CRON_SECRET)로 지킨다(ADR-036)
  '/quiet', // 비트 PC 도우미의 빈 쪽: 올리기 열쇠가 없으면 아무 일도 안 한다(ADR-100)
  '/uis-pull', // 의사랑 도우미의 같은 쪽
  '/phone-host', // 폰을 이어 주는 쪽: 로그인한 원장이 아니면 아무것도 읽지 않는다(ADR-109)
  '/uis-phone', // 의사랑 도우미의 같은 쪽(ADR-110)
]

const ROOT = path.resolve(__dirname)
const files = readdirSync(ROOT, { recursive: true, encoding: 'utf-8' })
  .map((name) => name.replaceAll('\\', '/'))
  .filter((name) => /(^|\/)(page|route)\.(tsx?|jsx?)$/.test(name))
  .sort()
// '(app)/stats/page.tsx' → '/stats', '[...rest]' → 'x/y'
const addressOf = (file: string) => {
  const parts = file.split('/').slice(0, -1).filter((part) => !part.startsWith('('))
  return `/${parts.map((part) => (part.startsWith('[...') || part.startsWith('[[...') ? 'x/y' : part.startsWith('[') ? 'x' : part)).join('/')}`
}
const pages = files.map((file) => ({ file, address: addressOf(file) }))
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf-8')

describe('사이트 주소', () => {
  it('AC-22004.1: 로그인 안 한 사람이 여는 주소는 정해 둔 것뿐이고 나머지는 모두 로그인으로 간다', () => {
    expect(pages.length).toBeGreaterThan(60)
    // 문지기를 거치지 않는 화면이 없다(Next가 실제로 쓰는 판정)
    expect(pages.filter(({ address }) => !unstable_doesMiddlewareMatch({ config, url: `https://x.test${address}` })).map(({ address }) => address)).toEqual([])
    const shown = pages.filter(({ address }) => {
      const demo = decideDemo({ path: address, signedIn: false, demo: false })
      const to = demo.kind === 'none' ? decideRoute({ path: address, signedIn: false, hospital: 'unknown', isAdmin: false }) : demo.kind === 'redirect' ? demo.to : null
      return to !== '/login'
    })
    expect(shown.map(({ address }) => address).sort()).toEqual([...OPEN].sort())
  })

  // 문 하나(GET · POST …)의 코드. 문이 하는 일이 handle에 넘기는 것 하나뿐이면 handle의 코드를 본다
  const doorsOf = (text: string) => {
    const parts = text.split(/^(?=export |async function |function )/m)
    const handle = parts.find((part) => /^(?:export )?async function handle\b/.test(part))
    return parts.filter((part) => /^export (?:async )?(?:function|const) (?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/.test(part)).map((part) => (/\)(?:: [^{]+)? \{\s+return handle\([^\n]*\)\s+\}/.test(part) && handle !== undefined ? handle : part))
  }
  const COMMENT = String.raw`(?:\/\/.*\s+)*`
  const GUARDS = [
    /const (\w+) = await guardAdmin\(\)\s+if \(\1 !== null\) return \1\b/,
    new RegExp(String.raw`const me = await readMe\(\)\s+${COMMENT}approved = me\.hospital !== null && me\.hospital\.status === 'approved'\s+\} catch \(err\) \{\s+if \(err instanceof NotSignedInError\) return status\(401\)\s+${COMMENT}return [^\n]+\n\s+\}\s+if \(!approved\) return status\(403\)`),
  ]
  // 확인하기 전에 하면 안 되는 일: DB · 바깥 부르기
  const EARLY = /supabaseServer\(|\bfetch\w*\(|callClaude|generate|polish\(|\.rpc\(|\.from\(/

  it('AC-22004.2: 서버 주소의 문마다 승인된 의원이나 관리자를 확인해 돌려보낸 뒤에만 일한다(고시 모으기는 비밀 글자)', () => {
    const servers = pages.filter(({ address }) => address.startsWith('/api/'))
    expect(servers.length).toBeGreaterThan(10)
    const loose = servers.filter(({ file, address }) => {
      const doors = doorsOf(source(file))
      if (address === '/api/ai/notices/collect') return doors.length !== 1 || !/^[^\n]+\n\s+if \(!authorized\(request\)\) return new Response\(null, \{ status: 401 \}\)/.test(doors[0]!)
      return (
        doors.length === 0 ||
        doors.some((door) => {
          const at = Math.min(...GUARDS.map((guard) => door.search(guard)).filter((i) => i >= 0))
          return !Number.isFinite(at) || EARLY.test(door.slice(0, at))
        })
      )
    })
    expect(loose.map(({ address }) => address)).toEqual([])
    // 서버 코드는 app/api/ai와 로그인 돌아오는 곳뿐이다(CLAUDE.md)
    expect(pages.filter(({ file, address }) => file.includes('route.') && !address.startsWith('/api/ai/')).map(({ address }) => address)).toEqual(['/auth/callback'])
  })

  it('AC-22004.3: 모든 답에 카메라 · 마이크 · 위치를 막는 머리글이 있고, 무엇으로 만들었는지는 알려 주지 않는다', async () => {
    expect(nextConfig.poweredByHeader).toBe(false)
    const rules = await nextConfig.headers!()
    const every = rules.find(({ source: at, has }) => at === '/:path*' && has === undefined)
    expect(every?.headers).toContainEqual({ key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' })
    expect(rules.filter((rule) => rule !== every && rule.headers.some(({ key }) => key === 'Permissions-Policy'))).toEqual([]) // 다른 줄이 덮어 풀지 않는다
  })

  it('AC-22004.4: Next.js는 알려진 취약점이 고쳐진 15.5.31 이상이다', () => {
    const root = path.resolve(ROOT, '../..')
    const wanted = (JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf-8')) as { dependencies: Record<string, string> }).dependencies.next!
    const locked = (JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf-8')) as { packages: Record<string, { version?: string }> }).packages['node_modules/next']!.version!
    expect(wanted).toBe(locked)
    const [major, minor, patch] = locked.split('.').map(Number) as [number, number, number]
    expect(major * 1e6 + minor * 1e3 + patch).toBeGreaterThanOrEqual(15_005_031)
  })
})
