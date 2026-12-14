import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEMO_NAMES_OFF, DEMO_PATHS_OFF } from './walk.test.data'
import { collectPacks, PACKS } from './packs'
import { makeWorld } from './world'

// 빠짐 막기(specs/demo AC-14008.1): 앱 코드가 부르는 표 · 함수(rpc) · 저장 바구니 · AI 주소를 글자에서 찾아 체험 묶음에 있는지 본다.
// 새 기능을 더해 새 표를 읽으면 여기가 떨어진다 → 그 자료를 src/lib/demo/packs의 알맞은 묶음에 더한다.
// 체험에서 부를 일이 없는 것은 까닭과 함께 walk.test.data.ts에 적는다

const ROOT = join(__dirname, '../../..')
const HELP = '체험판(/demo)에 이 자료가 없어요. src/lib/demo/packs의 알맞은 묶음에 더하거나, 체험에서 부르지 않으면 walk.test.data.ts에 까닭과 함께 적으세요'

const files = (dir: string): string[] =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .map((name) => `${dir}/${name.replaceAll('\\', '/')}`)
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name) && !name.startsWith('src/lib/demo/'))

type Found = Map<string, string>

/** from('표') · rpc('함수') · storage.from('바구니'). 이름이 그 파일의 상수면 그 값을 쓴다 */
function namesIn(): { tables: Found; rpc: Found; unknown: string[] } {
  const tables: Found = new Map()
  const rpc: Found = new Map()
  const unknown: string[] = []
  for (const file of files('src')) {
    if (file.startsWith('src/app/api/') || DEMO_PATHS_OFF.some((off) => file.startsWith(off))) continue
    const text = readFileSync(join(ROOT, file), 'utf8')
    if (!/supabase/i.test(text)) continue
    const consts = new Map([...text.matchAll(/const (\w+)(?:: \w+)? = '([\w-]+)'/g)].map((m) => [m[1], m[2]]))
    for (const [, storage, kind, quoted, name] of text.matchAll(/(\.storage\s*)?\.(from|rpc)\(\s*(?:'([\w-]+)'|([A-Z][A-Z_]+)\b)/g)) {
      if (storage) continue
      const value = quoted ?? consts.get(name)
      if (value === undefined) unknown.push(`${file}: ${name}`)
      else (kind === 'rpc' ? rpc : tables).set(value, file)
    }
  }
  return { tables, rpc, unknown }
}

const used = namesIn()
const parts = collectPacks(PACKS, makeWorld('2026-12-14'))
const off = (name: string) => Object.hasOwn(DEMO_NAMES_OFF, name)

describe('AC-14008.1 앱이 부르는 것이 체험에 모두 있다', () => {
  it('AC-14008.1: 표', () => {
    expect(used.tables.size).toBeGreaterThan(60)
    expect([...used.tables].filter(([name]) => !parts.tables.has(name) && !Object.hasOwn(parts.rules, name) && !off(name)).map(([name, file]) => `${name} (${file})`), HELP).toEqual([])
  })

  it('AC-14008.1: DB 함수', () => {
    expect(used.rpc.size).toBeGreaterThan(30)
    expect([...used.rpc].filter(([name]) => !Object.hasOwn(parts.rpc, name) && !off(name)).map(([name, file]) => `${name} (${file})`), HELP).toEqual([])
  })

  it('AC-14008.1: AI 주소', () => {
    const paths = files('src/app/api').filter((name) => name.endsWith('/route.ts') && !DEMO_PATHS_OFF.some((off) => name.startsWith(off)))
    expect(paths.length).toBeGreaterThan(5)
    expect(paths.map((name) => name.slice('src/app'.length, -'/route.ts'.length)).filter((path) => !Object.hasOwn(parts.ai, path)), HELP).toEqual([])
  })

  it('AC-14008.1: 이름을 못 읽은 곳이 없고, 빼 둔 이름은 아직 앱이 쓰고 체험에는 없다', () => {
    expect(used.unknown).toEqual([])
    const stale = Object.keys(DEMO_NAMES_OFF).filter((name) => (!used.tables.has(name) && !used.rpc.has(name)) || parts.tables.has(name) || Object.hasOwn(parts.rpc, name))
    expect(stale).toEqual([])
  })
})
