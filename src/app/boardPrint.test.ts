import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 통계 보고 탭 [PDF로 받기] 인쇄 규칙 (stats-board REQ-10023, design.md §10). printReport(report/print.ts)가 인쇄 창을 여는 동안만
// body에 board-print를 붙이므로 규칙은 모두 body.board-print 아래다. globals.css에는 '@media print'를 쓰지 않고(AC-4411.1 시험)
// layer 밖 선택자는 정해 둔 것뿐이라(AC-202.4 시험) 규칙과 쪽(@page)은 @layer utilities 안에 둔다.
// 미리 보기 표시: [data-board-preview](미리 보기 뿌리) · [data-board-card](카드) · [data-board-group-title](묶음 제목) · [data-board-noprint](종이에 안 낼 것)
const ROOT = process.cwd()
const GLOBALS = join(ROOT, 'src/app/globals.css')
const read = (path: string) => readFileSync(path, 'utf8')
// 따옴표 안의 "/*"(예: @source not "../**/*.test.ts")는 주석이 아니다 → 따옴표 글은 그대로 두고 주석만 지운다
const withoutComments = (css: string) =>
  css.replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\/\*[\s\S]*?\*\//g, (_, quoted: string | undefined) => quoted ?? '')
const css = () => withoutComments(read(GLOBALS))

// 블록 안 바로 아래 규칙들: [머리, 몸통]
const topRules = (body: string): Array<[string, string]> => {
  const out: Array<[string, string]> = []
  let depth = 0
  let start = 0
  let head = ''
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '{') {
      if (depth === 0) {
        head = body.slice(start, i).trim().replace(/\s+/g, ' ')
        start = i + 1
      }
      depth++
    } else if (body[i] === '}') {
      depth--
      if (depth === 0) {
        out.push([head, body.slice(start, i)])
        start = i + 1
      }
    } else if (body[i] === ';' && depth === 0) {
      start = i + 1
    }
  }
  return out
}
type Placed = { head: string; body: string; at: string[] }
const allRules = (body: string, at: string[] = []): Placed[] =>
  topRules(body).flatMap(([head, inner]) => (head.startsWith('@') ? [{ head, body: inner, at }, ...allRules(inner, [...at, head])] : [{ head, body: inner, at }]))
// 선언 '속성: 값'(값의 공백은 하나로)
const declsIn = (body: string): Record<string, string> =>
  Object.fromEntries(
    body
      .split(';')
      .map((decl) => decl.trim())
      .filter(Boolean)
      .map((decl) => {
        const colon = decl.indexOf(':')
        return [decl.slice(0, colon).trim(), decl.slice(colon + 1).trim().replace(/\s+/g, ' ')]
      }),
  )

const HIDE = 'body.board-print:has([data-board-preview]) *:not([data-board-preview], [data-board-preview] *, :has([data-board-preview]))'
const FRAME = 'body.board-print:has([data-board-preview]) :has([data-board-preview])'
const PREVIEW = 'body.board-print [data-board-preview]'
const BUTTONS = 'body.board-print [data-board-preview] :is(button:not(:is(th, td) button), [data-board-noprint])'
const CARD = 'body.board-print [data-board-preview] :is(article, [data-board-card])'
const GROUP_TITLE = 'body.board-print [data-board-preview] :is(h2, h3, h4, [data-board-group-title])'
const TABLE = 'body.board-print [data-board-preview] :is(table, table *)'
const TABLE_BOX = 'body.board-print [data-board-preview] :has(> table)'

const boardRules = () => allRules(css()).filter((r) => r.head.includes('board-print') || r.head === '@page board')
const rule = (head: string) => {
  const found = allRules(css()).filter((r) => r.head === head)
  expect(found, `${head} 규칙은 하나다`).toHaveLength(1)
  return found[0]!
}

describe('AC-10023.1: [PDF로 받기] 인쇄 — A4 세로, 미리 보기의 고른 카드만, 단추·체크 목록 없음', () => {
  it('AC-10023.1: 인쇄 규칙(쪽 · board-print 규칙)은 모두 @layer utilities 바로 안에 있고 style 규칙은 모두 body.board-print로 시작한다', () => {
    const found = boardRules()
    expect(found.length).toBeGreaterThan(0)
    for (const r of found) expect(r.at, r.head).toEqual(['@layer utilities'])
    for (const r of found.filter((x) => !x.head.startsWith('@'))) expect(r.head, r.head).toMatch(/^body\.board-print(?![\w-])/)
    // 인쇄 전용 블록(@media print)에 board-print 규칙을 두지 않는다 — 규칙은 board-print가 붙은 동안(인쇄 창이 열린 동안)만 걸린다.
    // ui-glow(AC-17102.2)부터 @media print는 밝은 토큰 블록 하나(:root · body)뿐이다
    const prints = topRules(css()).filter(([head]) => /^@media\s+print\b/.test(head))
    expect(prints.length).toBeLessThanOrEqual(1)
    for (const [, body] of prints) {
      expect(topRules(body).map(([head]) => head)).toEqual([':root', 'body'])
      expect(body).not.toMatch(/board-print|data-board/)
    }
  })

  it('AC-10023.1: 쪽은 이름 있는 쪽 board(A4 세로 · 여백 12mm)이고 board-print일 때만 그 쪽을 쓴다 — 이름 없는 @page는 없어 다른 인쇄 화면의 쪽은 그대로다', () => {
    expect(declsIn(rule('@page board').body)).toEqual({ size: 'A4 portrait', margin: '12mm' })
    expect(declsIn(rule('body.board-print').body)).toEqual({ page: 'board' })
    expect(css()).not.toMatch(/@page\s*\{/)
  })

  it('AC-10023.1: 미리 보기([data-board-preview]) 밖은 모두 숨긴다(체크 목록 · 위 줄 · 앱 틀) — 미리 보기가 없으면 아무것도 숨기지 않는다', () => {
    expect(declsIn(rule(HIDE).body)).toEqual({ display: 'none !important' })
  })

  it('AC-10023.1: 미리 보기를 품은 바깥 틀(보고 탭 두 칸 틀 등)은 여백·테두리·바탕·나눔 없이 한 줄로 펴서 미리 보기가 종이 너비를 다 쓴다', () => {
    expect(declsIn(rule(FRAME).body)).toEqual({
      display: 'block',
      margin: '0',
      padding: '0',
      border: '0',
      background: 'none',
      gap: '0',
      width: 'auto',
      'min-width': '0',
      'max-width': 'none',
      'min-height': '0',
      overflow: 'visible',
    })
  })

  it('AC-10023.1: 미리 보기 뿌리는 바깥 여백·테두리·높이 제한 없이, 색 그림이 종이에도 나오게(print-color-adjust: exact) 그린다', () => {
    expect(declsIn(rule(PREVIEW).body)).toEqual({
      margin: '0',
      padding: '0',
      border: '0',
      width: 'auto',
      'max-width': 'none',
      height: 'auto',
      'max-height': 'none',
      overflow: 'visible',
      '-webkit-print-color-adjust': 'exact',
      'print-color-adjust': 'exact',
    })
  })

  it('AC-10023.1: 미리 보기 안 단추([×] 보고에서 빼기 · 카드 단추 · 고르기 단추 · [모두 보기])와 [data-board-noprint]는 숨긴다 — 표 머리·칸 안 단추(줄 이름)는 글이라 남긴다', () => {
    expect(declsIn(rule(BUTTONS).body)).toEqual({ display: 'none !important' })
  })
})

describe('AC-10023.2: 인쇄 모양 — 카드·묶음 제목은 쪽 사이에서 잘리지 않고, 관점마다 새 쪽으로 넘기지 않으며, 넓은 표는 글자를 줄인다', () => {
  it('AC-10023.2: 카드(article · [data-board-card])는 break-inside: avoid', () => {
    expect(declsIn(rule(CARD).body)).toEqual({ 'break-inside': 'avoid' })
  })

  it('AC-10023.2: 묶음 제목(h2~h4 · [data-board-group-title])은 break-after: avoid — 제목만 쪽 끝에 남지 않는다', () => {
    expect(declsIn(rule(GROUP_TITLE).body)).toEqual({ 'break-after': 'avoid' })
  })

  it('AC-10023.2: 관점(탭)·묶음마다 새 쪽으로 넘기지 않는다 — board-print 규칙 어디에도 쪽 넘김(break-before/after: page 등 · page-break-*)이 없다', () => {
    expect(boardRules().length).toBeGreaterThan(0)
    for (const r of boardRules()) {
      expect(r.body, r.head).not.toMatch(/break-(before|after)\s*:\s*(page|always|left|right|recto|verso)/)
      expect(r.body, r.head).not.toMatch(/page-break-/)
    }
  })

  it('AC-10023.2: 넓은 표는 표 안 글자를 모두 9pt로 줄이고, 표를 품은 가로 넘침 틀을 풀어 한 쪽 너비 안에 그린다', () => {
    expect(declsIn(rule(TABLE).body)).toEqual({ 'font-size': '9pt' })
    expect(declsIn(rule(TABLE_BOX).body)).toEqual({ overflow: 'visible !important' })
  })
})

describe('AC-10023.1·AC-10023.2: 실제 Tailwind로 돌린 CSS', () => {
  it('AC-10023.1·AC-10023.2: @page board와 board-print 규칙이 utilities layer 안에 그대로 남는다(Tailwind가 지우거나 옮기지 않음)', async () => {
    const { default: postcss } = await import('postcss')
    const { default: tailwind } = await import('@tailwindcss/postcss')
    const out = (await postcss([tailwind({ base: ROOT, optimize: false })]).process(read(GLOBALS), { from: GLOBALS })).css
    const utilities = allRules(withoutComments(out)).filter((r) => r.at.join(' > ') === '@layer utilities')
    const heads = utilities.map((r) => r.head)
    expect(heads).toContain('@page board')
    expect(declsIn(utilities.find((r) => r.head === 'body.board-print')?.body ?? '')).toEqual({ page: 'board' })
    expect(heads.filter((h) => h.includes('board-print')).length).toBe(boardRules().filter((r) => !r.head.startsWith('@')).length)
  }, 120_000)
})
