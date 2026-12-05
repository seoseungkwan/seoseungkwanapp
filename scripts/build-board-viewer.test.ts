import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { collectAll } from '@/components/stats/board/collect'
import { buildHtml, type ExportPayload } from '@/components/stats/board/export/html'
import { revenuePeriod, revenueSources } from '@/components/stats/board/fixtures/revenue'
import { BOARD_TEMPLATES, itemById } from '@/components/stats/board/registry'
import { buildBoardViewer, type ViewerBuild } from './build-board-viewer.mjs'

// 보기 꾸러미 만들기(spec stats-board AC-10022.1 · AC-10024.1, design.md §9 보기 꾸러미).
// esbuild(데브 의존성 0.28.2 고정)가 export/viewer.tsx(React + 모델 + BoardCard + Viz + ReportView)를 IIFE 하나로 묶어 public/board-viewer.js로 쓴다(커밋 안 함).
// 꾸러미에는 supabase · fetch · XMLHttpRequest · WebSocket · 저장소를 쓰는 모듈이 들어가지 않는다 — Supabase를 부르는 특수 부품(custom/*)은 빈 CUSTOM으로 바꿔 fallback 표로 그린다

// jsdom은 형 선언이 없어 쓰는 만큼만 적는다
type DomWindow = Window & typeof globalThis
type DomCtor = new (
  html: string,
  options: { runScripts: 'dangerously'; pretendToBeVisual: boolean; url: string; beforeParse: (win: DomWindow) => void },
) => { window: DomWindow }
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: DomCtor }

const ROOT = process.cwd()
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')
let build: ViewerBuild

beforeAll(async () => {
  build = await buildBoardViewer({ write: false })
}, 240_000)

describe('AC-10022.1: 꾸러미 한 덩이', () => {
  it('AC-10022.1: IIFE 하나이고 import · require · export가 남지 않는다', () => {
    const text = build.text.trim()
    expect(text).toMatch(/^(?:"use strict";)?\(\(\)=>\{/)
    expect(text.endsWith('})();')).toBe(true)
    expect(text).not.toMatch(/\bimport\s*\(|\brequire\(["']|^export\s/m)
  })

  it('AC-10022.1: 받은 화면 시작점(board-data · board-root)과 항목 목록이 들어 있고 1MB 아래다', () => {
    expect(build.text).toContain('board-data')
    expect(build.text).toContain('board-root')
    expect(build.text).toContain(itemById('c1')!.title)
    expect(build.bytes).toBeLessThan(1024 * 1024)
  })

  it('AC-10022.1: 꾸러미를 담은 HTML을 브라우저 흉내(jsdom)에서 열면 바깥 요청 없이 카드가 그려진다', async () => {
    const monthly = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!
    const data = collectAll(revenueSources('q30d', { period: { ...revenuePeriod('q30d'), savedAt: '2026-12-05T08:55:00+09:00' } }))
    const payload: ExportPayload = { v: 1, template: { id: monthly.id, name: monthly.name, items: [...monthly.items] }, start: 'q30d', periods: [data], codeNames: {}, keep: null }
    const html = buildHtml({ title: 't', css: '', script: build.text, payload })
    const requests: string[] = []
    const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'file:///C:/board.html', beforeParse(win) {
      win.fetch = ((url: string) => {
        requests.push(String(url))
        return Promise.reject(new Error('blocked'))
      }) as typeof fetch
    } })
    await new Promise((done) => setTimeout(done, 50))
    const cards = dom.window.document.querySelectorAll('#board-root article[data-id]')
    expect(cards.length).toBe(monthly.items.filter((id) => itemById(id) !== undefined).length)
    expect(requests).toEqual([])
    dom.window.close()
  })
})

describe('AC-10024.1: 꾸러미에 네트워크 · 저장소 · supabase가 없다', () => {
  it.each(['supabase', 'XMLHttpRequest', 'WebSocket', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'sendBeacon'])('AC-10024.1: 꾸러미 글에 %s가 없다', (word) => {
    expect(build.text).not.toContain(word)
  })

  it('AC-10024.1: 막은 모듈(supabase · 저장 · 인증 · 통로 · 특수 부품 · 보고 탭)은 꾸러미에 한 바이트도 들어가지 않는다', () => {
    const blocked = build.inputs.filter((one) => one.bytes > 0 && /@supabase|src[\\/]lib[\\/](supabase|storage|auth|bridge)[\\/]|board[\\/]custom[\\/](?!index)|report[\\/]ReportTab|[\\/]next[\\/]/.test(one.path))
    expect(blocked).toEqual([])
    expect(build.inputs.some((one) => one.path.includes('export/viewer.tsx') || one.path.includes('export\\viewer.tsx'))).toBe(true)
  })

  it('AC-10024.1: write면 정한 자리에 같은 글을 쓴다', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'board-viewer-'))
    try {
      const outfile = join(dir, 'board-viewer.js')
      const written = await buildBoardViewer({ write: true, outfile })
      expect(readFileSync(outfile, 'utf8')).toBe(written.text)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 240_000)
})

describe('AC-10022.1: 빌드 차례 · 고정 판 · 커밋 안 함', () => {
  const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string>; devDependencies: Record<string, string> }
  const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version?: string; devDependencies?: Record<string, string> }> }

  it('AC-10022.1: dev · build · e2e 앞에 꾸러미를 만들고(predev · prebuild · pree2e), e2e 명령 자체는 그대로다', () => {
    for (const name of ['predev', 'prebuild', 'pree2e']) expect(pkg.scripts[name], name).toBe('node scripts/build-board-viewer.mjs')
    expect(pkg.scripts.e2e).toBe('tsx e2e/preflight.ts && next build && playwright test')
  })

  it('AC-10022.1: esbuild는 지금 깔린 0.28.2를 devDependencies에 고정하고 lock 뿌리와 같다', () => {
    expect(pkg.devDependencies.esbuild).toBe('0.28.2')
    expect(lock.packages['']!.devDependencies).toEqual(pkg.devDependencies)
    expect(lock.packages['node_modules/esbuild']!.version).toBe('0.28.2')
  })

  it('AC-10022.1: public/board-viewer.js는 커밋하지 않는다(.gitignore)', () => {
    expect(read('.gitignore').split(/\r?\n/)).toContain('public/board-viewer.js')
  })
})

// 배포 사본(Vercel CLI가 .vercelignore로 거름)에 prebuild가 부르는 꾸러미 만들기 스크립트가 들어가야 Vercel 빌드가 public/board-viewer.js를 만든다.
// gitignore 규칙은 폴더째 뺀 줄('scripts/') 안의 파일을 되살리지 못한다 — 그래서 'scripts/*'(폴더 안 것만 뺌) 바로 아래에 되살림 한 줄을 둔다
describe('AC-10027.1: .vercelignore — 꾸러미 만들기 스크립트만 올라간다', () => {
  const lines = () =>
    read('.vercelignore')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'))
  // 진짜 gitignore 규칙(ignore 꾸러미, Vercel CLI 거르기와 같은 규칙)
  const ignore = createRequire(import.meta.url)('ignore') as () => { add(rules: string[]): { ignores(path: string): boolean } }

  it('AC-10027.1: scripts 줄 바로 아래 `!scripts/build-board-viewer.mjs` 한 줄이 있고 scripts의 다른 되살림 줄은 없다', () => {
    const all = lines()
    const at = all.indexOf('!scripts/build-board-viewer.mjs')
    expect(at).toBeGreaterThan(0)
    expect(all[at - 1]).toBe('scripts/*')
    expect(all.filter((line) => line.startsWith('!') && line.includes('scripts'))).toEqual(['!scripts/build-board-viewer.mjs'])
    // 폴더째 빼는 줄이 있으면 되살림 줄이 듣지 않는다
    expect(all.filter((line) => /^\/?scripts\/?$/.test(line))).toEqual([])
  })

  it('AC-10027.1: 그 규칙으로 거르면 scripts/build-board-viewer.mjs는 올라가고 다른 scripts 파일은 빠진다', () => {
    const rules = ignore().add(lines())
    expect(rules.ignores('scripts/build-board-viewer.mjs')).toBe(false)
    expect(rules.ignores('scripts/build-board-viewer.test.ts')).toBe(true)
    expect(rules.ignores('scripts/emr-survey/survey.mjs')).toBe(true)
    expect(rules.ignores('src/app/page.tsx')).toBe(false)
  })
})

afterAll(() => undefined)
