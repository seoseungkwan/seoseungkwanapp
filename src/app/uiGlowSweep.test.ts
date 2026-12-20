import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS, PAPER_ROOTS } from '@/components/ui/paperRoots'

// ui-glow TASK-15(Phase 4): 앱 전체 훑기 — 어두운 화면에서 뒤집히는 색 0건(AC-17118.2 · AC-17118.4)과
// 인라인 style 색은 var(--토큰)뿐(AC-17118.3). 밝은 울타리(data-paper 아래 · PAPER_PARTS)는 밝은 값이라 뺀다.
// 구글 · 병원 · 사용자가 준 색 값(변수 · 식)은 자료라 지나간다

const ROOT = process.cwd()
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')

/** 앱 화면 소스: src/components · src/app 아래 시험 밖 .ts · .tsx (저장소 기준 경로) */
function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`
    if (statSync(join(ROOT, rel)).isDirectory()) return sources(rel)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) ? [rel] : []
  })
}
const APP_FILES = [...sources('src/components'), ...sources('src/app')]

describe('AC-17118.2 · AC-17118.4: 앱 전체 뒤집힘 규칙 0건(울타리 밖)', () => {
  it('AC-17118.2: 훑는 파일이 앱 전체다(빈 검사가 아니다)', () => {
    expect(APP_FILES.length).toBeGreaterThan(800)
    expect(APP_FILES).toContain('src/components/claim/ClaimScreen.tsx')
    expect(APP_FILES).toContain('src/app/(app)/staff/layout.tsx')
  })

  it('AC-17118.2 · AC-17118.4: src/components · src/app 어디에도 걸리는 class 글이 없다(옛 bg-ink 자리는 ds.tone)', () => {
    const breaks = APP_FILES.flatMap((file) => classTextsOf(read(file), file, PAPER_PARTS).flatMap((text) => darkBreaks(text).map((why) => `${file}: ${why}`)))
    expect(breaks).toEqual([])
  }, 60_000)

  it('AC-17118.2: 훑기가 정말 본다 — 울타리 밖 파일에 옛 class를 넣으면 잡힌다', () => {
    const file = 'src/components/library/ShortNotice.tsx'
    // ui-mockb: 알림이 공용 Toast로 옮겨 가 갈아 끼울 글이 없어졌다 — 옛 class 줄을 파일 끝에 더해 본다
    const old = `${read(file)}\nexport const OldNotice = () => <div className="bg-ink text-surface shadow-float" />\n`
    expect(classTextsOf(read(file), file, PAPER_PARTS).flatMap(darkBreaks)).toEqual([])
    expect(classTextsOf(old, file, PAPER_PARTS).flatMap(darkBreaks).length).toBeGreaterThan(0)
  })
})

// ---------- AC-17118.3: 인라인 style 색 ----------

// 소스에 글자로 적은 색: 16진수 · 함수 색 · 이름 색. var(--토큰) · transparent · currentColor · inherit는 지나간다
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/i
const COLOR_FN = /\b(?:rgba?|hsla?|color-mix|oklch|oklab|lab|lch|hwb)\(/i
const NAMED = /\b(?:white|black|red|blue|green|gray|grey|yellow|orange|purple|pink|silver|navy|teal)\b/i
// 색을 받는 style 칸 이름
const COLOR_KEY = /color|background|fill|stroke|shadow|border|outline|caret|accent/i
// ui-mockb(design.md §2 '인라인 CSS 변수', ADR-094): 화면이 style로 줄 수 있는 움직임 · 장식 변수 열일곱. 값은 숫자 · px · ms · % · vw · vh만(색 없음).
// 이 이름에 소스로 적은 글자는 숫자 조각(템플릿의 `${…}ms`처럼 앞뒤 글 포함)이어야 하고, 다른 이름은 지금처럼 색 글자만 막는다
const MOTION_VARS = new Set(['--i', '--col', '--row', '--chars', '--rise-delay', '--draw-at', '--shift', '--from', '--to', '--mx', '--my', '--vx', '--vy', '--sx', '--sy', '--dx', '--dy'])
const MOTION_VALUE = /^-?(?:\d+(?:\.\d+)?|\.\d+)?(?:px|ms|%|vw|vh)?$/

/** 식에서 소스에 글자로 적힌 조각만(삼항 · 그리고/또는 양쪽 포함). 변수 · 함수 부름 · 속성 읽기는 자료라 뺀다 */
function literalBits(node: ts.Expression): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text]
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)]
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literalBits(node.expression)
  if (ts.isConditionalExpression(node)) return [...literalBits(node.whenTrue), ...literalBits(node.whenFalse)]
  if (ts.isBinaryExpression(node)) return [...literalBits(node.left), ...literalBits(node.right)]
  return []
}

/** 식 안의 객체 글(괄호 · as · satisfies · 삼항 · 그리고/또는 양쪽을 벗겨서) */
function objectsIn(node: ts.Expression): ts.ObjectLiteralExpression[] {
  if (ts.isObjectLiteralExpression(node)) return [node]
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return objectsIn(node.expression)
  if (ts.isConditionalExpression(node)) return [...objectsIn(node.whenTrue), ...objectsIn(node.whenFalse)]
  if (ts.isBinaryExpression(node)) return [...objectsIn(node.left), ...objectsIn(node.right)]
  return []
}

/** 한 파일의 인라인 style 색 위반: JSX style={{ … }}(as CSSProperties로 감싼 것 포함)와 CSSProperties로 적은 객체 · 바꾼 객체(`{ … } as CSSProperties`) */
function inlineColorBreaks(source: string, file: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: string[] = []
  const seen = new Set<ts.ObjectLiteralExpression>()
  const check = (object: ts.ObjectLiteralExpression) => {
    if (seen.has(object)) return
    seen.add(object)
    for (const prop of object.properties) {
      if (!ts.isPropertyAssignment(prop)) continue
      const key = prop.name.getText(tree).replace(/^['"]|['"]$/g, '')
      for (const bit of literalBits(prop.initializer)) {
        const why = MOTION_VARS.has(key)
          ? MOTION_VALUE.test(bit.trim())
            ? null
            : '움직임 변수 값은 숫자 · px · ms · % · vw · vh만'
          : HEX.test(bit)
            ? '16진수 색'
            : COLOR_FN.test(bit)
              ? '함수 색'
              : COLOR_KEY.test(key) && NAMED.test(bit)
                ? '이름 색'
                : null
        if (why) out.push(`${file}:${tree.getLineAndCharacterOfPosition(prop.getStart(tree)).line + 1} ${key}: '${bit}' — ${why}(var(--토큰)을 쓴다)`)
      }
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && node.name.getText(tree) === 'style' && node.initializer && ts.isJsxExpression(node.initializer)) {
      const expr = node.initializer.expression
      if (expr) objectsIn(expr).forEach(check)
    }
    if (ts.isVariableDeclaration(node) && node.type?.getText(tree).includes('CSSProperties') && node.initializer) objectsIn(node.initializer).forEach(check)
    if (ts.isAsExpression(node) && node.type.getText(tree) === 'CSSProperties') objectsIn(node.expression).forEach(check)
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return out
}

describe('AC-17118.3: 인라인 style 색은 var(--토큰)뿐', () => {
  it('AC-17118.3: 검사 규칙이 잡아야 할 것을 잡고, 자료 값은 지나보낸다', () => {
    const bad = [
      "<p style={{ color: '#ffffff' }} />",
      "<p style={{ background: 'color-mix(in srgb, var(--accent) 20%, transparent)' }} />",
      "<p style={{ borderColor: 'white' }} />",
      "<p style={{ boxShadow: `0 0 4px rgb(0 0 0 / 0.2)` }} />",
      "<p style={{ color: on ? 'black' : 'var(--ink)' }} />",
      // ui-mockb 움직임 변수에 색 · 다른 글은 못 준다
      "<p style={{ '--to': 'white' }} />",
      "<p style={{ '--mx': 'var(--accent)' }} />",
      "<p style={{ '--draw-at': '#ffffff' }} />",
      "<p style={{ '--rise-delay': `${delay}ms ease` }} />",
      "<i style={{ '--shift': 'calc(1px + 2px)' } as CSSProperties} />",
    ]
    for (const text of bad) expect(inlineColorBreaks(text, 'x.tsx'), text).toHaveLength(1)
    const ok = [
      "<p style={{ color: 'var(--ink)' }} />",
      "<p style={{ background: `var(--cal-${kind})` }} />",
      '<p style={{ color: event.hex }} />',
      '<p style={{ color: logoColor(hospital) }} />',
      "<p style={{ width: '40%', borderColor: 'transparent', color: 'currentColor' }} />",
      "<p style={{ backgroundColor: user.color ?? 'var(--accent)' }} />",
      // ui-mockb 움직임 변수 열일곱은 숫자 · px · ms · % · vw · vh 값을 받는다
      "<p style={{ '--i': 3, '--col': col, '--row': Math.min(row, 20), '--chars': 7 }} />",
      "<p style={{ '--rise-delay': `${delay}ms`, '--draw-at': '380ms', '--shift': '-90px', '--from': 0, '--to': '0.5' }} />",
      "<p style={{ '--mx': '12px', '--my': `${y}px`, '--vx': '-4vw', '--vy': '2vh', '--sx': '.4', '--sy': 1, '--dx': '0px', '--dy': `${dy}%` }} />",
    ]
    for (const text of ok) expect(inlineColorBreaks(text, 'x.tsx'), text).toEqual([])
  })

  it('AC-17118.3: src/components · src/app 인라인 style에 소스로 적은 색 글자가 없다(울타리 밖)', () => {
    const skip = new Set(PAPER_PARTS)
    const breaks = APP_FILES.filter((file) => !skip.has(file)).flatMap((file) => inlineColorBreaks(read(file), file))
    expect(breaks).toEqual([])
  }, 60_000)
})

// 사용자가 배포 전 미리 보기를 보고 "이것도 테마 맞춰줄수있나"(2026-12-20) — 수납일지 장부도 어두운 앱 모양
describe('AC-17102.8: 수납일지 장부는 울타리 밖 어두운 앱 모양', () => {
  const SUNAP = 'src/components/sunap/'
  it('AC-17102.8: 수납일지 파일은 PAPER_ROOTS · PAPER_PARTS에 없고, 두 화면에 data-paper가 없다', () => {
    expect(PAPER_ROOTS.map((entry) => entry.file).filter((file) => file.startsWith(SUNAP))).toEqual([])
    expect(PAPER_PARTS.filter((file) => file.startsWith(SUNAP))).toEqual([])
    for (const file of ['src/components/sunap/SunapScreen.tsx', 'src/components/sunap/RemoteView.tsx']) expect(read(file), file).not.toContain('data-paper')
  })

  it('AC-17102.8: 장부의 켜짐 단추 · 작은 판 가림막 · 체크 표시는 어두운 갈음 모양', () => {
    const rows = read('src/components/sunap/rows/LedgerRows.tsx')
    expect(rows).toContain("on ? ds.tone.on :")
    expect(rows).not.toContain('border-ink bg-ink text-surface')
    expect(rows).toContain("'border-accent bg-accent text-surface'")
    expect(rows).toContain('rounded-none border-[1.5px]')
    expect(read('src/components/sunap/rows/Pop.tsx')).toContain('className={`fixed inset-0 z-40 ${ds.tone.scrimSoft}`}')
  })
})

// 사용자가 미리 보기를 보고 "업무일지 양식밑에 시재도"(2026-12-20) — 양식 칸만 흰 종이, 설명 줄 · 시재는 어두운 앱 모양
describe('AC-17102.9: 업무일지는 양식 칸만 울타리', () => {
  it('AC-17102.9: 울타리 표시는 양식 칸(sheetArea) 하나에만 있고 시재 칸은 PAPER_PARTS가 아니다', () => {
    const source = read('src/components/worklog/WorklogScreen.tsx')
    expect(source.match(/data-paper=""/g)).toHaveLength(1)
    expect(source).toContain('<div data-paper="" className="rounded-card" ref={sheetArea} onBlur={onSheetBlur}>')
    expect(PAPER_PARTS).not.toContain('src/components/worklog/CashFloatBox.tsx')
  })
})

// 사용자가 실제 화면을 보고 "보고 테마 맞추고" · "받은파일도 테마 맞추고"(2026-12-20) — 보고 미리 보기와 받은 HTML 파일도 어두운 앱 모양
describe('AC-17102.10 · AC-17102.6: 보고 미리 보기 · 받은 파일은 울타리 밖', () => {
  it('AC-17102.10: 보고 미리 보기는 PAPER_ROOTS에 없고 data-paper가 없다(인쇄 표시 data-board-preview는 그대로)', () => {
    const file = 'src/components/stats/board/report/Preview.tsx'
    expect(PAPER_ROOTS.map((entry) => entry.file)).not.toContain(file)
    const source = read(file)
    expect(source).not.toContain('data-paper')
    expect(source).toContain('aria-label="보고 미리 보기" data-board-preview=""')
  })

  it('AC-17102.6: 받은 파일의 <html>에 data-paper가 없다', () => {
    const source = read('src/components/stats/board/export/html.ts')
    expect(source).toContain('`<html lang="ko"${cls}>`')
    expect(source).not.toContain(' data-paper>')
  })
})

// 예전 판(771b2597)과 1440 사진을 견줘 찾은 두 곳(사용자 지시: 전에 있던 것은 다 있어야 한다)
describe('AC-17102.5 · AC-17119.1: 예전 판 대조에서 찾은 모양 두 곳', () => {
  it('AC-17102.5: 업무일지 종이 칸은 장부 폭(바깥 max-w-184.25) 그대로 — 울타리 감싸개에 좌우 안쪽 여백이 없어 오른쪽이 잘리지 않는다', () => {
    const source = read('src/components/worklog/WorklogScreen.tsx')
    expect(source).toContain('max-w-184.25')
    const wrap = source.match(/<div data-paper="" className="([^"]*)"/)
    expect(wrap, '업무일지 울타리 감싸개').not.toBeNull()
    expect(wrap![1].split(' ').filter((word) => /^(?:p|px|pl|pr|ps|pe)-/.test(word))).toEqual([])
  })

  it('AC-17119.1: 체크 상자는 네모(rounded-none) — 7px 모서리(rounded-control)면 16px 칸이 동그라미처럼 보여 하나만 고르는 단추로 헷갈린다', () => {
    const words = ds.checkbox.split(' ')
    expect(words).toContain('rounded-none')
    expect(words).not.toContain('rounded-control')
  })
})

// 마지막 독립 검토 · 코덱스 검토에서 찾은 곳(사용자 지시: 전에 있던 것은 다 보여야 한다)
describe('AC-17102.4 · AC-17108.1 · AC-17108.3: 마지막 검토에서 찾은 곳', () => {
  it('AC-17102.4 · AC-17202.3: 구글 미리 보기 칩은 밝은 울타리(예전 모양 그대로), 설정 로고 미리보기 칸은 ui-mockb에서 앱 모양으로 나왔다', () => {
    const files = PAPER_ROOTS.map(({ file }) => file)
    expect(files).toEqual(expect.arrayContaining(['src/components/gcalSettings/colors/ColorPalette.tsx']))
    // ui-mockb AC-17202.3: 로고는 흰 판 없이 앱 머리 띠와 같은 바탕에서 미리 본다(어두운 로고만 작은 판)
    expect(files).not.toContain('src/components/settings/ClinicProfileCard.tsx')
  })

  it('AC-17108.1 · AC-17108.3: 머리말 · Q 띠는 좁으면 줄을 바꿔(예전 머리 줄 · 알림 띠의 flex-wrap) 오른쪽 단추가 잘리지 않는다', () => {
    expect(read('src/components/ui/PageHeadline.tsx')).toContain('flex flex-wrap items-end justify-between gap-x-6 gap-y-3')
    expect(read('src/components/ui/QBand.tsx')).toContain('flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4')
  })
})
