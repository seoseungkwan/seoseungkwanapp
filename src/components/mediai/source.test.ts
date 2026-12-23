import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix, sep } from 'node:path'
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

/** 화면 틀의 폰 자리 둘만 예외(specs/phone-app AC-19301.7, 사용자 승인 2026-12-23) — 폰 본문 위 여백(16px)만큼만 올라가 제목이 위쪽 띠에 가리지 않고,
 *  물어보기 높이는 위쪽 띠 48px과 아래 메뉴를 뺀 나머지다 */
const PHONE_FRAME = ['not-print:max-md:-mt-4', 'not-print:max-md:h-[calc(100dvh-48px-var(--phone-bar))]']

describe('MediAi 탭 소스', () => {
  it('AC-13005.1: 빈 검사가 아니고 규칙이 잡아야 할 것을 잡는다', () => {
    const names = ['MediaiScreen.tsx', 'AskView.tsx', 'useAsk.ts', 'Paper.tsx', 'BookView.tsx', 'PutDialog.tsx', 'SmallDialogs.tsx', 'texts.ts']
    for (const name of names) expect(SOURCES).toContain(`src/components/mediai/${name}`)
    expect(SOURCES).toContain('src/app/(app)/mediai/page.tsx')
    for (const bad of ['"md:flex"', "'max-md:hidden'", '`min-[900px]:grid`']) expect(WIDTH_PREFIX.test(bad), bad).toBe(true)
    for (const ok of ['"min-w-300 max-h-80"', "'focus-visible:outline-2'"]) expect(WIDTH_PREFIX.test(ok), ok).toBe(false)
  })

  it.each(SOURCES)('AC-13005.1: %s에 폭에 따라 바뀌는 클래스 · 임의 색이 없다', (rel) => {
    const text = code(rel)
    for (const one of PHONE_FRAME) expect(text.split(one).length - 1, one).toBe(rel === 'src/components/mediai/MediaiScreen.tsx' ? 1 : 0)
    expect(
      PHONE_FRAME.reduce((rest, one) => rest.replace(one, ''), text)
        .split('\n')
        .filter((line) => WIDTH_PREFIX.test(line) || COLOR.test(line)),
    ).toEqual([])
  })

  it.each(SOURCES)('AC-13005.2: %s는 글자로만 그리고 바로 보내기 · 브라우저 저장소 · console을 쓰지 않는다', (rel) => {
    for (const rule of [HTML, NETWORK, STORAGE, CONSOLE]) expect(code(rel)).not.toMatch(rule)
  })

  /** 통계 89개 묻기의 병원 자료 읽기(specs/mediai-stats design.md 5절). 읽기만 하는 길 셋과 실패 번호만 더 닿는다 */
  const LOAD = 'src/components/mediai/stats/load.ts'
  const reachOf = (files: readonly string[]) => [...new Set(files.flatMap((rel) => importsOf(rel).filter((from) => /supabase|\/storage\/|\/api\//.test(from))))].sort()

  it('AC-13006.1 · AC-13404.1: 저장된 것에 닿는 길은 lib/storage의 메뉴얼 · 병원 숫자 둘뿐이다(통계 읽기 load.ts 하나만 따로)', () => {
    expect(reachOf(SOURCES.filter((rel) => rel !== LOAD))).toEqual(['@/lib/storage/mediai', '@/lib/storage/mediaiNumbers'])
  })

  it('AC-13503.1 · AC-13503.2 · AC-13503.5: load.ts가 닿는 길은 정해 둔 넷뿐이고, 저장소에서 부르는 것은 읽기 둘과 실패 하나뿐이다', () => {
    expect(SOURCES).toContain(LOAD)
    expect(reachOf([LOAD])).toEqual(['@/lib/storage/boardTables', '@/lib/storage/consulting', '@/lib/storage/mediai', '@/lib/supabase/browser'])
    const names = [...code(LOAD).matchAll(/import\s*\{([^}]*)\}\s*from\s*'@\/lib\/(?:storage|supabase)\//g)].flatMap((m) => m[1]!.split(',').map((one) => one.trim()))
    expect(names.sort()).toEqual(['MediaiError', 'readClinicBoard', 'readPeerMedians', 'supabaseBrowser', 'type PeerKey'])
    // 표 · 함수를 바로 부르지 않는다(위 읽기 함수에 맡긴다)
    expect(code(LOAD)).not.toMatch(/supabaseBrowser\(\)\s*\.|\.\s*(from|rpc|insert|update|upsert)\s*\(/)
  })

  describe('AC-13505.3: 무거운 셈은 물었을 때만', () => {
    /** 파일이 곧바로 함께 받는 것(import type과 import()는 뺀다) */
    const staticOf = (rel: string) => [...code(rel).matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'"();]*?\bfrom\s*)?['"]([^'"]+)['"]/gm)].map((m) => m[1]!)
    const fileOf = (from: string, spec: string) => {
      const base = spec.startsWith('@/') ? `src/${spec.slice(2)}` : spec.startsWith('.') ? posix.join(posix.dirname(from), spec) : null
      return base === null ? null : ([base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((rel) => /\.tsx?$/.test(rel) && existsSync(join(ROOT, rel))) ?? null)
    }
    /** 화면이 처음 받는 묶음에 드는 파일 모두 */
    const first = (() => {
      const seen = new Set<string>()
      const todo = ['src/app/(app)/mediai/page.tsx']
      for (let rel = todo.pop(); rel !== undefined; rel = todo.pop()) {
        if (seen.has(rel)) continue
        seen.add(rel)
        todo.push(...staticOf(rel).flatMap((spec) => fileOf(rel!, spec) ?? []))
      }
      return [...seen].sort()
    })()

    it('AC-13505.3: 통계 자료를 읽고 셈하는 코드(stats/answer)는 useAsk가 import()로만 부른다', () => {
      const useAsk = 'src/components/mediai/useAsk.ts'
      expect(code(useAsk)).toMatch(/\bimport\(\s*'\.\/stats\/answer'\s*\)/)
      expect(SOURCES.filter((rel) => rel !== useAsk && importsOf(rel).some((from) => /stats\/answer$/.test(from)))).toEqual([])
    })

    it('AC-13604.4: 처방별 상병의 표와 점검 Worker(dx/answer)도 useAsk가 import()로만 부르고, 처음 받는 묶음에는 질문 읽기만 있다', () => {
      const useAsk = 'src/components/mediai/useAsk.ts'
      expect(code(useAsk)).toMatch(/\bimport\(\s*'\.\/dx\/answer'\s*\)/)
      expect(SOURCES.filter((rel) => rel !== useAsk && importsOf(rel).some((from) => /dx\/answer$/.test(from)))).toEqual([])
      expect(first.filter((rel) => /^src\/(?:components\/mediai\/dx|workers\/(?:sam|precheck)|lib\/precheck)/.test(rel))).toEqual(['src/components/mediai/dx/read.ts'])
    })

    it('AC-13505.3: 화면이 처음 받는 묶음에 통계 읽기 · 맞추기 · 카드 모델이 없고, 질문 읽기는 가벼운 제목 목록만 쓴다', () => {
      for (const rel of ['useAsk.ts', 'stats/read.ts', 'stats/words.ts']) expect(first).toContain(`src/components/mediai/${rel}`)
      expect(first.filter((rel) => rel.startsWith('src/components/mediai/stats/'))).toEqual(['src/components/mediai/stats/read.ts', 'src/components/mediai/stats/words.ts'])
      expect(first.filter((rel) => /^src\/components\/(?:admin|stats)\//.test(rel))).toEqual(['src/components/stats/board/registry.ts'])
    })
  })
})
