import { flat, tableBlocks, type GridCell } from './table'
import { Counter, numbered, ReadError, withEdges, type Block, type CountStep, type CountStyle } from './types'
import { XmlReader, type Attrs, type Zip } from './xml'

// 한글(hwpx) 읽기(specs/mediai design 4절). 구역 파일을 번호 차례로 읽는다.
// 머리말 · 꼬리말 · 바탕쪽은 본문에 섞지 않고 따로 모으고, 각주 · 글상자 · 표는 쓰인 문단 바로 뒤에 둔다

const SECTION = /^Contents\/section(\d+)\.xml$/
export const isHwpx = (names: readonly string[]) => names.some((name) => SECTION.test(name))

/** 한글 문서(hwp · hwpx)에서 제목으로 보는 스타일 이름 · 저절로 만든 차례의 스타일 이름 */
export const HANGUL_HEAD = /^(개요|outline|heading|title)\s*\d*$|^((큰|중간|작은|소|대|중|부)\s*)?제목\s*\d*$/i
export const HANGUL_TOC = /^차례(\s*\d+|\s*제목)$|^toc\s*\d/i
/** '개요 2' → 2. 숫자가 없으면 0 */
export const styleLevel = (name: string) => Number(/\d+$/.exec(name)?.[0] ?? 0)

/** 한글이 개요에 처음부터 쓰는 번호 모양 */
export const OUTLINE_STEPS: readonly CountStep[] = [
  { style: 'digit', text: '^1.', start: 1 },
  { style: 'hangul', text: '^2.', start: 1 },
  { style: 'digit', text: '^3)', start: 1 },
  { style: 'hangul', text: '^4)', start: 1 },
  { style: 'digit', text: '(^5)', start: 1 },
  { style: 'hangul', text: '(^6)', start: 1 },
  { style: 'circle', text: '^7', start: 1 },
]
const COUNT_STYLE: Record<string, CountStyle> = {
  CIRCLED_DIGIT: 'circle',
  ROMAN_CAPITAL: 'ROMAN',
  ROMAN_SMALL: 'roman',
  LATIN_CAPITAL: 'LATIN',
  LATIN_SMALL: 'latin',
  HANGUL_SYLLABLE: 'hangul',
  HANGUL_JAMO: 'jamo',
}
const DROPPED = new Set(['hp:hiddenComment', 'hp:linesegarray', 'hp:fieldBegin', 'hp:shapeComment', 'hp:parameters'])

type Shape = { type: string; id: string; level: number }
type Head = {
  shapes: Map<string, Shape>
  styles: Map<string, { name: string; shape: string }>
  numberings: Map<string, CountStep[]>
  bullets: Map<string, string>
  fills: Map<string, string>
}

function readHead(xml: string): Head {
  const head: Head = { shapes: new Map(), styles: new Map(), numberings: new Map(), bullets: new Map(), fills: new Map() }
  const x = new XmlReader(xml)
  const visit = (name: string, attrs: Attrs) => {
    const id = attrs('id') ?? ''
    if (name === 'hh:borderFill') {
      const fill = (part: string, a: Attrs) => {
        if (part === 'hc:winBrush') head.fills.set(id, /^(none|#f{6})$/i.test(a('faceColor') ?? 'none') ? '' : (a('faceColor') ?? ''))
        else x.each(fill)
      }
      x.each(fill)
    } else if (name === 'hh:numbering') {
      const steps: CountStep[] = []
      head.numberings.set(id, steps)
      x.each((part, a) => {
        if (part !== 'hh:paraHead') return
        steps[(Number(a('level')) || 1) - 1] = { style: COUNT_STYLE[a('numFormat') ?? ''] ?? 'digit', start: Number(a('start') ?? 1), text: x.textOf() }
      })
    } else if (name === 'hh:bullet') head.bullets.set(id, attrs('char') ?? '')
    else if (name === 'hh:style') head.styles.set(id, { name: attrs('name') ?? '', shape: attrs('paraPrIDRef') ?? '' })
    else if (name === 'hh:paraPr') {
      x.each((part, a) => {
        if (part === 'hh:heading') head.shapes.set(id, { type: a('type') ?? 'NONE', id: a('idRef') ?? '', level: Math.min(Math.max(Math.trunc(Number(a('level'))) || 0, 0), 9) })
      })
    } else x.each(visit)
  }
  x.root(() => x.each(visit))
  return head
}

class Hwpx {
  readonly edges: Block[] = []
  private readonly counter = new Counter()
  private outline = ''

  constructor(private readonly head: Head) {}

  /** 문단들이 든 요소(구역 · 글상자 · 칸 · 각주) 속 글 조각 */
  story(x: XmlReader): Block[] {
    const out: Block[] = []
    const visit = (name: string, attrs: Attrs) => {
      if (name === 'hp:p') out.push(...this.paragraph(x, attrs))
      else if (!DROPPED.has(name)) x.each(visit)
    }
    x.each(visit)
    return out
  }

  private paragraph(x: XmlReader, attrs: Attrs): Block[] {
    const shape = this.head.shapes.get(attrs('paraPrIDRef') ?? '')
    const style = this.head.styles.get(attrs('styleIDRef') ?? '')?.name ?? ''
    let text = ''
    // 변경 내용 추적에서 지운 글은 읽지 않는다
    let deleted = 0
    const add = (more: string) => {
      if (deleted === 0) text += more
    }
    const after: Block[] = []
    const inText = (name: string) => {
      if (name === 'hp:lineBreak') add('\n')
      else if (name === 'hp:tab' || name === 'hp:nbSpace' || name === 'hp:fwSpace') add(' ')
      else if (name === 'hp:hyphen') add('-')
      else if (name === 'hp:deleteBegin') deleted += 1
      else if (name === 'hp:deleteEnd') deleted = Math.max(deleted - 1, 0)
    }
    const visit = (name: string, a: Attrs) => {
      switch (name) {
        case 'hp:t':
          return x.each(inText, add)
        case 'hp:secPr':
          this.outline = a('outlineShapeIDRef') ?? ''
          return
        case 'hp:tbl':
          after.push(...this.table(x))
          return
        case 'hp:header':
        case 'hp:footer':
          this.edges.push(...this.story(x))
          return
        case 'hp:footNote':
        case 'hp:endNote': {
          const note = flat(this.story(x))
          if (note !== '') after.push({ kind: 'para', text: `각주: ${note}` })
          return
        }
        case 'hp:autoNum':
          // 표 · 그림 · 수식 번호만 글이다(쪽 번호 · 각주 번호는 아님)
          if (/^(TABLE|PICTURE|EQUATION)$/.test(a('numType') ?? '')) add(a('num') ?? '')
          return
        case 'hp:compose':
          add(a('composeText') ?? '')
          return
        case 'hp:script':
        case 'hp:mainText':
          add(x.textOf())
          return
        case 'hp:subText':
          add(`(${x.textOf()})`)
          return
        case 'hp:textart':
          add(a('text') ?? '')
          return x.each(visit)
        case 'hp:p':
          after.push(...this.paragraph(x, a))
          return
        default:
          if (!DROPPED.has(name)) x.each(visit)
      }
    }
    x.each(visit)

    if (HANGUL_TOC.test(style)) return after
    if (text.trim() === '') return after
    const marked = numbered(this.mark(shape), text)
    const block: Block =
      shape?.type === 'OUTLINE'
        ? { kind: 'head', text: marked, level: shape.level + 1 }
        : HANGUL_HEAD.test(style)
          ? { kind: 'head', text: marked, level: styleLevel(style) }
          : { kind: 'para', text: marked }
    return [block, ...after]
  }

  private mark(shape: Shape | undefined): string {
    if (shape?.type === 'BULLET') return this.head.bullets.get(shape.id) ?? ''
    if (shape?.type === 'OUTLINE') return this.counter.next('개요', shape.level, this.head.numberings.get(this.outline) ?? OUTLINE_STEPS)
    if (shape?.type === 'NUMBER') return this.counter.next(shape.id, shape.level, this.head.numberings.get(shape.id) ?? [])
    return ''
  }

  private table(x: XmlReader): Block[] {
    const cells: GridCell[] = []
    const before: Block[] = []
    const visit = (name: string, attrs: Attrs) => {
      if (name === 'hp:caption') before.push(...this.story(x))
      else if (name === 'hp:tc') cells.push(this.cell(x, attrs))
      else if (name === 'hp:tr') x.each(visit)
    }
    x.each(visit)
    return [...before, ...tableBlocks(cells)]
  }

  private cell(x: XmlReader, attrs: Attrs): GridCell {
    const cell: GridCell = { row: 0, col: 0, rows: 1, cols: 1, blocks: [], head: attrs('header') === '1', look: this.head.fills.get(attrs('borderFillIDRef') ?? '') ?? '' }
    x.each((name, a) => {
      if (name === 'hp:subList') cell.blocks = this.story(x)
      if (name === 'hp:cellAddr') Object.assign(cell, { row: Number(a('rowAddr')) || 0, col: Number(a('colAddr')) || 0 })
      if (name === 'hp:cellSpan') Object.assign(cell, { rows: Number(a('rowSpan')) || 1, cols: Number(a('colSpan')) || 1 })
    })
    return cell
  }
}

export function readHwpx(zip: Zip): Block[] {
  const part = (name: string) => (zip.names.includes(name) ? (zip.text(name) ?? '') : '')
  if (/encryption-data/.test(part('META-INF/manifest.xml'))) throw new ReadError('locked')
  const header = part('Contents/header.xml')
  const doc = new Hwpx(header === '' ? { shapes: new Map(), styles: new Map(), numberings: new Map(), bullets: new Map(), fills: new Map() } : readHead(header))
  const read = (xml: string) => {
    const x = new XmlReader(xml)
    const out: Block[] = []
    x.root(() => out.push(...doc.story(x)))
    return out
  }
  const sections = zip.names
    .flatMap((name) => {
      const m = SECTION.exec(name)
      return m ? [{ name, n: Number(m[1]) }] : []
    })
    .sort((a, b) => a.n - b.n)
  const body = sections.flatMap(({ name }) => read(part(name)))
  const master = zip.names.filter((name) => /^Contents\/masterpage\d+\.xml$/i.test(name)).flatMap((name) => read(part(name)))
  return withEdges(body, [...master, ...doc.edges])
}
