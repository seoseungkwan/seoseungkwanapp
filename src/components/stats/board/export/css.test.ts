// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ANIM_CSS } from './anim'
import { boardCss, cleanCss, exportCss, inlineFonts, readSheets, VIEWER_CSS, type FontLoader } from './css'

// 받은 파일의 스타일(spec stats-board AC-10022.1 · AC-10022.7, design.md §9 받기 (3)).
// 지금 문서의 같은 출처 스타일 규칙 글을 모으고(앱 Tailwind · 토큰 · 글꼴), 글꼴 주소는 글 안 data: 주소로 바꾸며, 바깥 주소는 지운다 → 파일을 열 때 네트워크 요청 0.
// body 안 <style>(월간 보고서 · 주차별 인쇄 규칙 등 그 화면 전용)은 담지 않는다. 받은 화면 꾸밈(VIEWER_CSS)은 색을 토큰 var()로만 쓰고, 인쇄 규칙을 담는다

afterEach(() => {
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

const FONT_DATA = 'data:font/woff2;base64,AAAA'
const flat = (css: string) => css.replace(/\s+/g, ' ')

describe('AC-10022.1: 같은 출처 스타일만 모은다', () => {
  it('AC-10022.1: head의 <style> 규칙은 모으고 body 안 <style>(화면 전용 인쇄 규칙)은 담지 않는다', () => {
    document.head.innerHTML = '<style>.x { color: var(--ink); }</style>'
    document.body.innerHTML = '<style>.only-monthly { color: var(--muted); }</style><div></div>'
    const sheets = readSheets(document)
    const text = sheets.map((one) => one.text).join('\n')
    expect(text).toContain('.x')
    expect(text).not.toContain('only-monthly')
  })

  it('AC-10022.1: 다른 출처 시트 · 규칙을 못 읽는 시트는 건너뛴다', () => {
    const own = { href: 'https://app.example/_next/static/css/a.css', ownerNode: { tagName: 'LINK', parentElement: { tagName: 'HEAD' } }, cssRules: [{ cssText: '.own { color: var(--ink); }' }] }
    const other = { href: 'https://cdn.example/x.css', ownerNode: { tagName: 'LINK', parentElement: { tagName: 'HEAD' } }, cssRules: [{ cssText: '.cdn { color: var(--ink); }' }] }
    const locked = {
      href: 'https://app.example/_next/static/css/b.css',
      ownerNode: { tagName: 'LINK', parentElement: { tagName: 'HEAD' } },
      get cssRules(): never {
        throw new Error('SecurityError')
      },
    }
    const fake = { styleSheets: [own, other, locked], location: { origin: 'https://app.example', href: 'https://app.example/stats' } } as unknown as Document
    const sheets = readSheets(fake)
    expect(sheets).toEqual([{ base: 'https://app.example/_next/static/css/a.css', text: '.own { color: var(--ink); }' }])
  })
})

describe('AC-10022.1: 글꼴은 파일 안에, 바깥 주소는 지운다', () => {
  it('AC-10022.1: 같은 출처 @font-face 주소를 data: 주소로 바꾼다(시트 주소 기준 상대 주소 포함)', async () => {
    const load = vi.fn<FontLoader>(async () => FONT_DATA)
    const css = "@font-face { font-family: pretendard; src: url(../media/p.woff2) format('woff2'); font-weight: 400; }"
    const out = await inlineFonts(css, 'https://app.example/_next/static/css/a.css', load, 'https://app.example')
    expect(load).toHaveBeenCalledWith('https://app.example/_next/static/media/p.woff2')
    expect(out).toContain(`url("${FONT_DATA}")`)
    expect(out).not.toContain('p.woff2')
  })

  it('AC-10022.1: 다른 출처 글꼴 · 읽지 못한 글꼴의 @font-face는 통째로 뺀다', async () => {
    const load = vi.fn<FontLoader>(async (url) => (url.includes('bad') ? null : FONT_DATA))
    const css = [
      '@font-face { font-family: a; src: url(https://fonts.example/a.woff2); }',
      '@font-face { font-family: b; src: url(/bad.woff2); }',
      '.keep { color: var(--ink); }',
    ].join('\n')
    const out = await inlineFonts(css, 'https://app.example/x.css', load, 'https://app.example')
    expect(out).not.toContain('@font-face')
    expect(out).toContain('.keep')
    expect(load).not.toHaveBeenCalledWith('https://fonts.example/a.woff2')
  })

  it('AC-10022.1: cleanCss는 @import를 빼고 data: · # 밖의 url()은 none으로 바꾼다', () => {
    const css = [
      "@import url('https://evil.example/x.css');",
      '.a { background: url(https://img.example/a.png) no-repeat; }',
      `.b { background: url("${FONT_DATA}"); }`,
      '.c { fill: url(#hatch); }',
      "@font-face { font-family: z; src: url('/z.woff2'); }",
    ].join('\n')
    const out = cleanCss(css)
    expect(out).not.toContain('@import')
    expect(out).not.toContain('img.example')
    expect(out).toContain('.a { background: none no-repeat; }')
    expect(out).toContain(FONT_DATA)
    expect(out).toContain('url(#hatch)')
    expect(out).not.toContain('z.woff2')
  })

  it('AC-10022.1: exportCss = 같은 출처 규칙(글꼴 data:) + 받은 화면 꾸밈 + 움직임', async () => {
    document.head.innerHTML = '<style>.x { color: var(--ink); } @font-face { font-family: p; src: url(/f.woff2); }</style>'
    const load = vi.fn<FontLoader>(async () => FONT_DATA)
    const css = await exportCss(document, load)
    expect(css).toContain('.x')
    expect(css).toContain(FONT_DATA)
    expect(css).toContain(VIEWER_CSS)
    expect(css).toContain(ANIM_CSS)
    expect(css).not.toMatch(/url\((?!["']?(data:|#))/)
  })

  it('AC-10022.1: exportCss는 글꼴을 빼라고 하면(inlineFonts false) 글꼴 규칙을 담지 않는다', async () => {
    document.head.innerHTML = '<style>.x { color: var(--ink); } @font-face { font-family: p; src: url(/f.woff2); }</style>'
    const load = vi.fn<FontLoader>(async () => FONT_DATA)
    const css = await exportCss(document, load, { fonts: false })
    expect(load).not.toHaveBeenCalled()
    expect(css).not.toContain('@font-face')
    expect(css).toContain('.x')
  })
})

describe('AC-10022.3 · AC-10022.7: 받은 화면 꾸밈과 인쇄', () => {
  it('AC-10022.3: 받은 화면 꾸밈은 색을 토큰 var()로만 쓴다(16진수 · rgb · hsl · color-mix 없음)', () => {
    expect(VIEWER_CSS).not.toMatch(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i)
    expect(VIEWER_CSS).not.toMatch(/\b(?:rgba?|hsla?|color-mix)\(/i)
    expect(VIEWER_CSS).toContain('var(--st-ink)')
  })

  it('AC-10022.7: 인쇄는 거르기 · 보기 줄 · 카드 단추 · 인쇄 안 함 줄을 숨기고, 카드가 쪽 사이에서 잘리지 않는다', () => {
    const print = flat(VIEWER_CSS.slice(VIEWER_CSS.indexOf('@media print')))
    expect(print).toMatch(/\.bv-ctl[^{]*\{[^}]*display: none/)
    for (const sel of ['.bv-ctl', '.acts', '.bv-noprint', '.bv-toast']) expect(print).toContain(sel)
    expect(print).toMatch(/\[data-anim-card\][^{]*\{[^}]*break-inside: avoid/)
    expect(print).toMatch(/\.bv-tab-h[^{]*\{[^}]*break-after: avoid/)
  })

  it('AC-10022.1: boardCss는 앱 규칙 뒤에 받은 화면 꾸밈 · 움직임을 붙인다', () => {
    const css = boardCss('.app { color: var(--ink); }')
    expect(css.indexOf('.app')).toBeLessThan(css.indexOf(VIEWER_CSS))
    expect(css).toContain(ANIM_CSS)
  })
})
