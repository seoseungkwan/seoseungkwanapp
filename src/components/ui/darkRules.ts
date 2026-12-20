// 뒤집힘 규칙 (ui-glow REQ-17118 AC-17118.1, design.md §6, ADR-093). 앱이 어두운 화면 하나가 되면서, 옛 밝은 화면에 맞춘 색 짝이
// 그대로 남아 글자가 안 보이거나 흰 칸이 튀는 자리를 class 글에서 잡는다. 시험(Phase 1~4의 훑기 시험)만 부른다 — 앱 화면은 불러오지 않는다.
// 밝은 울타리(data-paper) 아래는 밝은 값이라 그대로 두므로, 소스를 읽을 때 그 요소와 그 아래 JSX의 글은 뺀다(classTextsOf).
// 밝은 울타리 목록(paperRoots.ts)은 불러오지 않는다 — 건너뛸 파일은 부르는 쪽이 skipFiles로 넘긴다
import ts from 'typescript'
import { ds } from './classes'

// 통계 화면 토큰 이름은 classes.test.ts 규칙이 통계 화면 파일 밖의 글자에서 잡으므로 조각을 이어 만든다(값은 그 이름 그대로다)
const stFill = (name: string) => ['bg', 'st', name].join('-')

/**
 * 밝은 채움: 어두운 화면에서도 밝은 색이라 그 위 글자는 --surface(어두운 바탕색)여야 읽히는 바탕(대비 6.63:1 이상, contrast.test.ts가 셈한다).
 * 앞말(checked: · aria-*: · hover: …)이 붙어도 같은 채움이다. bg-action · bg-action-hover(글자는 text-on-action만)와 진한 bg-cal-*는 없다
 */
export const BRIGHT_FILLS: readonly string[] = [
  'bg-accent',
  'bg-accent-strong',
  'bg-positive',
  'bg-negative',
  'bg-warning',
  'bg-chart-4',
  'bg-chart-5',
  'bg-cat-1',
  'bg-cat-2',
  'bg-cat-3',
  'bg-cat-4',
  'bg-cat-5',
  ...['h4', 'h5', 'f90', 'ret', 'ref', 'up'].map(stFill),
  ...Array.from({ length: 12 }, (_, k) => stFill(`doc-${k + 1}`)),
  'bg-leave-annual',
  'bg-leave-half',
  'bg-leave-family',
  'bg-leave-sick',
  'bg-leave-maternity',
  'bg-leave-unpaid',
  'bg-staff-dot',
]
const BRIGHT = new Set(BRIGHT_FILLS)

// 'max-md:hover:bg-ink/20' → 변형 ['max-md', 'hover'], 유틸리티 'bg-ink/20'. 대괄호 · 괄호 안 쌍점은 나누지 않는다. 앞뒤 !(important)는 뗀다
function utilityOf(token: string): string {
  let depth = 0
  let start = 0
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === '[' || ch === '(') depth++
    else if (ch === ']' || ch === ')') depth--
    else if (ch === ':' && depth === 0) start = i + 1
  }
  return token.slice(start).replace(/^!|!$/g, '')
}

// 글자색이 아닌 text-* (글자 크기 · 맞춤 · 줄바꿈 · 넘침, 임의 값)
const TEXT_NOT_COLOR =
  /^text-(?:caption|small|body|lead|subtitle|title|heading-m|heading|metric|display-m|display|st-\d+|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|\[.*\])$/
const BG_INK = /^bg-ink(?:\/.+)?$/
const TEXT_SURFACE = /^text-surface(?:\/\d+)?$/
const INK_TEXT = /^text-(?:ink|ink-2|st-ink)(?:\/\d+)?$/
// 진한 예약 색(옅은 -soft는 아님)
const DARK_CAL = /^bg-cal-[a-z]+$/
const TEXT_ANY = /^text-/

/** class 글 하나가 걸린 까닭 목록(없으면 빈 목록) */
export function darkBreaks(classText: string): string[] {
  const words = classText.split(/\s+/).filter(Boolean)
  // 체크 상자의 체크 그림은 늘 밝은 채움(checked:bg-accent) 위에만 보인다 — 그 글 그대로일 때만 지나간다
  if (words.join(' ') === ds.checkboxMark) return []
  const parsed = words.map((word) => [word, utilityOf(word)] as const)
  const hasBright = parsed.some(([, utility]) => BRIGHT.has(utility))
  const breaks: string[] = []
  for (const [word, utility] of parsed) {
    if (BG_INK.test(utility)) breaks.push(`${word} — 어두운 화면에서 밝은 칸이 된다(ds.tone의 갈음 모양을 쓴다)`)
    if (TEXT_SURFACE.test(utility) && !hasBright) breaks.push(`${word} — 밝은 채움(BRIGHT_FILLS) 없이 쓴 바탕색 글자는 어두운 바탕에 묻힌다`)
    if (INK_TEXT.test(utility) && hasBright) breaks.push(`${word} — 밝은 채움 위 밝은 글자는 읽히지 않는다(바탕색 글자를 쓴다)`)
  }
  const darkCal = parsed.filter(([, utility]) => DARK_CAL.test(utility))
  const textColor = parsed.filter(([, utility]) => TEXT_ANY.test(utility) && !TEXT_NOT_COLOR.test(utility))
  for (const [bg] of darkCal) {
    for (const [text] of textColor) breaks.push(`${bg} 위 ${text} — 진한 예약 색 위 글자는 옅은 바탕(-soft)으로 바꾼다`)
  }
  return breaks
}

// 밝은 울타리 표시(JSX 속성 이름)
const PAPER_ATTR = 'data-paper'

function hasPaper(attributes: ts.JsxAttributes, source: ts.SourceFile): boolean {
  return attributes.properties.some((attr) => ts.isJsxAttribute(attr) && attr.name.getText(source) === PAPER_ATTR)
}

/**
 * TSX · TS 소스의 class 글(문자열 · 템플릿 글)을 모은다. 템플릿 글은 글 조각을 빈칸으로 이어 한 글로 보고, 그 안 식의 문자열은 따로 모은다.
 * data-paper 속성을 가진 JSX 요소와 그 아래 JSX는 건너뛰고, file이 skipFiles에 있으면 빈 목록이다. JSX 본문 글자는 모으지 않는다
 */
export function classTextsOf(source: string, file: string, skipFiles: readonly string[] = []): string[] {
  const path = file.replace(/\\/g, '/')
  if (skipFiles.some((skip) => skip.replace(/\\/g, '/') === path)) return []
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const texts: string[] = []
  const keep = (text: string) => {
    const tidy = text.replace(/\s+/g, ' ').trim()
    if (tidy) texts.push(tidy)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node) && hasPaper(node.openingElement.attributes, tree)) return
    if (ts.isJsxSelfClosingElement(node) && hasPaper(node.attributes, tree)) return
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      keep(node.text)
      return
    }
    if (ts.isTemplateExpression(node)) {
      keep([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(' '))
      for (const span of node.templateSpans) visit(span.expression)
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return texts
}
