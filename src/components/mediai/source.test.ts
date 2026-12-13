import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

// MediAi 탭 화면 소스 검사(specs/mediai REQ-13005 · REQ-13006, ADR-079). components/mediai/computer/는 다른 TASK의 폴더라 그 시험이 본다

const ROOT = process.cwd()
const DIRS = ['src/components/mediai', 'src/app/(app)/mediai']
const SOURCES = DIRS.flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .map((rel) => `${dir}/${rel.split(sep).join('/')}`)
    .filter((rel) => /\.tsx?$/.test(rel) && !/\.test\./.test(rel) && !rel.startsWith('src/components/mediai/computer/')),
).sort()
/** 주석을 뺀 코드 */
const code = (rel: string) =>
  readFileSync(join(ROOT, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const importsOf = (rel: string) => [...code(rel).matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!)

const WIDTH_PREFIX = /(^|[\s'"`{])(sm|md|lg|xl|2xl|max-[a-z0-9]+|min-\[[^\]]*\]|max-\[[^\]]*\]):/
const NETWORK = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/
const STORAGE = /\b(localStorage|sessionStorage|indexedDB)\b|document\s*\.\s*cookie/
const CONSOLE = /\bconsole\s*\./
const HTML = /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML/
const COLOR = /\[#|\b(?:rgba?|hsla?)\(/

describe('MediAi 탭 소스', () => {
  it('AC-13005.1: 빈 검사가 아니고 규칙이 잡아야 할 것을 잡는다', () => {
    const names = ['MediaiScreen.tsx', 'AskView.tsx', 'useAsk.ts', 'Paper.tsx', 'BookView.tsx', 'PutDialog.tsx', 'SmallDialogs.tsx', 'texts.ts']
    for (const name of names) expect(SOURCES).toContain(`src/components/mediai/${name}`)
    expect(SOURCES).toContain('src/app/(app)/mediai/page.tsx')
    for (const bad of ['"md:flex"', "'max-md:hidden'", '`min-[900px]:grid`']) expect(WIDTH_PREFIX.test(bad), bad).toBe(true)
    for (const ok of ['"min-w-300 max-h-80"', "'focus-visible:outline-2'"]) expect(WIDTH_PREFIX.test(ok), ok).toBe(false)
  })

  it.each(SOURCES)('AC-13005.1: %s에 폭에 따라 바뀌는 클래스 · 임의 색이 없다', (rel) => {
    expect(
      code(rel)
        .split('\n')
        .filter((line) => WIDTH_PREFIX.test(line) || COLOR.test(line)),
    ).toEqual([])
  })

  it.each(SOURCES)('AC-13005.2: %s는 글자로만 그리고 바로 보내기 · 브라우저 저장소 · console을 쓰지 않는다', (rel) => {
    for (const rule of [HTML, NETWORK, STORAGE, CONSOLE]) expect(code(rel)).not.toMatch(rule)
  })

  it('AC-13006.1 · AC-13404.1: 저장된 것에 닿는 길은 lib/storage의 메뉴얼 · 병원 숫자 둘뿐이다', () => {
    const reach = SOURCES.flatMap((rel) => importsOf(rel).filter((from) => /supabase|\/storage\/|\/api\//.test(from)))
    expect([...new Set(reach)].sort()).toEqual(['@/lib/storage/mediai', '@/lib/storage/mediaiNumbers'])
  })
})
