// ERP 화면 프로그램 묶기(npm run erp-fill:build) 시험(spec erp-tab TASK-6, design.md 6-3 '묶기').
// erp-fill/src를 한 파일 helper/src/Precheck.Core/Erp/erp-fill.js로 묶어 저장소에 둔다(도우미 빌드에는 npm이 없다).
// 묶은 파일은 아무 도구도 없는 빈 창(jsdom)에서 돌려 본다. 진짜 ERP 사이트에 붙지 않는다. 숫자는 지어낸 것이다
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { makeJob } from '../erp-fill/src/__tests__/job'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(ROOT, 'scripts', 'build-erp-fill.mjs')
const OUT = path.join(ROOT, 'helper', 'src', 'Precheck.Core', 'Erp', 'erp-fill.js')
const SRC = path.join(ROOT, 'erp-fill', 'src')
const SLOW = { timeout: 30_000 }

/** 저장소에 든 묶은 글 */
const bundle = () => fs.readFileSync(OUT, 'utf8')
/** 시험 아닌 erp-fill 소스 */
const sources = () => fs.readdirSync(SRC).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))

describe('AC-11418.1 npm run erp-fill:build가 erp-fill/src를 한 파일로 묶는다', SLOW, () => {
  it('AC-11418.1: package.json에 erp-fill:build 명령이 있다', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['erp-fill:build']).toBe('node scripts/build-erp-fill.mjs')
  })

  it('AC-11418.1: 저장소의 erp-fill.js는 지금 소스로 다시 묶은 것과 글자가 같다(소스를 고치고 다시 묶지 않으면 실패)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-fill-'))
    try {
      const out = path.join(tmp, 'sub', 'erp-fill.js')
      // 다른 폴더에서 불러도 같다(부른 자리가 글에 들어가지 않는다)
      execFileSync(process.execPath, [SCRIPT, '--out', out], { cwd: tmp, stdio: 'pipe' })
      expect(fs.readFileSync(out).equals(fs.readFileSync(OUT))).toBe(true)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('AC-11418.1: 모르는 인자면 쓰는 법을 알리고 아무것도 만들지 않는다', () => {
    expect(() => execFileSync(process.execPath, [SCRIPT, '--outt', 'x'], { cwd: ROOT, stdio: 'pipe' })).toThrow()
  })

  it('AC-11418.1: UTF-8(BOM 없음) · LF이고 한글은 글자 그대로이며 줄이지 않았다', () => {
    const bytes = fs.readFileSync(OUT)
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf])
    const text = bundle()
    expect(Buffer.from(text, 'utf8').equals(bytes)).toBe(true)
    expect(text).not.toContain('\r')
    // 쪽지 검사(fillJob.ts)의 제어 글자 무늬(\u0000 등)는 소스 그대로다. 한글이 \uXXXX로 바뀌지 않았는지만 본다
    expect(text).not.toMatch(/\\u(?!00[0-9A-Fa-f]{2})[0-9A-Fa-f]{4}/)
    expect(text).toContain('덮어쓰고 저장 시작')
    expect(text.split('\n').length).toBeGreaterThan(500)
    expect(text.endsWith('\n')).toBe(true)
  })

  it('AC-11418.1: 빌드한 PC의 절대 경로가 들어가지 않는다', () => {
    const text = bundle()
    expect(text).not.toMatch(/[A-Za-z]:[\\/](Users|Windows)/)
    expect(text).not.toContain('node_modules')
    for (const base of [ROOT, os.homedir(), path.basename(ROOT)]) {
      expect(text).not.toContain(base)
      expect(text).not.toContain(base.replaceAll('\\', '/'))
    }
  })

  it('AC-11418.1 AC-11419.1: 바깥 부르기 · 브라우저 저장소 · 쿠키 · 크롬 확장 문을 쓰는 글자가 없다', () => {
    const text = bundle()
    const words = [
      ...['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'importScripts', 'import(', 'require('],
      ...['localStorage', 'sessionStorage', 'indexedDB', '.cookie', 'chrome.', 'console.', 'eval(', 'innerHTML', 'outerHTML', 'postMessage'],
    ]
    for (const word of words) expect(text, word).not.toContain(word)
    // 주소는 ERP 한 곳뿐이다
    expect([...new Set(text.match(/https?:\/\/[^\s"'`]+/g))]).toEqual(['https://erp.minesolution.com/h/closing'])
  })

  it('AC-11418.1: 시험 · 시험용 화면은 묶이지 않는다', () => {
    const text = bundle()
    for (const word of ['__tests__', '.test.ts', 'mountErpPage', '홍길동']) expect(text).not.toContain(word)
  })
})

describe('AC-11417.2 옛 이름이 남지 않는다', () => {
  const OLD = ['비트 값 채우기', '기간 채우기', '확장']

  it('AC-11417.2: 묶은 글과 erp-fill 소스 어디에도 [비트 값 채우기] · [기간 채우기] · 확장이라는 글자가 없다', () => {
    expect(sources()).toEqual(expect.arrayContaining(['main.ts', 'fill.ts', 'erpday.ts', 'range.ts', 'rangeTypes.ts', 'rangeView.ts']))
    const all = [bundle(), ...sources().map((name) => fs.readFileSync(path.join(SRC, name), 'utf8'))]
    for (const text of all) for (const word of OLD) expect(text, word).not.toContain(word)
  })
})

describe('AC-11417.1 AC-11418.1 도우미와의 약속: 묶은 글 뒤에 sskErpFillStart(JSON.parse("…"), globalThis.sskErpFill) 한 줄', () => {
  type Win = Window & { eval(code: string): unknown; sskErpFill?: (word: string) => void }
  const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
    JSDOM: new (html: string, options: { url: string; runScripts: 'outside-only' }) => { window: Win }
  }
  /** 도우미(TASK-11)가 넣는 글과 같은 꼴: 쪽지는 JSON 글자를 다시 글자 값으로 싼다 */
  const script = (job: unknown) => `${bundle()}\nsskErpFillStart(JSON.parse(${JSON.stringify(JSON.stringify(job))}), globalThis.sskErpFill)`

  function open(url: string, job: unknown) {
    const { window } = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { url, runScripts: 'outside-only' })
    const words: string[] = []
    window.sskErpFill = (word) => void words.push(word)
    window.eval(script(job))
    return { window, words, host: () => window.document.getElementById('erp-fill-host') }
  }

  it('AC-11417.1: ERP 로그인 화면에서 맞는 쪽지면 안내가 붙고, 창에 새로 생기는 이름은 sskErpFillStart 하나뿐이며 신호 통로를 가리지 않는다', async () => {
    const t = open('https://erp.minesolution.com/login', makeJob(['2026-11-03']))
    await new Promise((done) => setTimeout(done, 50))
    expect(t.host()).not.toBeNull()
    expect(t.host()?.shadowRoot).toBeNull()
    expect(Object.keys(t.window).filter((name) => /ssk/i.test(name)).sort()).toEqual(['sskErpFill', 'sskErpFillStart'])
    t.window.sskErpFill?.('idle')
    expect(t.words).toEqual(['idle'])
    t.window.close()
  })

  it.each<[string, string, unknown]>([
    ['쪽지가 틀림', 'https://erp.minesolution.com/login', { v: 1 }],
    ['ERP가 아닌 곳', 'https://example.com/login', makeJob(['2026-11-03'])],
  ])('AC-11417.1 AC-11419.1: %s이면 아무것도 그리지 않고 알리지도 않는다', async (_name, url, job) => {
    const t = open(url, job)
    await new Promise((done) => setTimeout(done, 50))
    expect(t.host()).toBeNull()
    expect(t.words).toEqual([])
    t.window.close()
  })
})
