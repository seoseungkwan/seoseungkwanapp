import { flat, tableBlocks, type GridCell } from './table'
import { Counter, numbered, ReadError, withEdges, type Block, type CountStep, type CountStyle } from './types'
import { XmlReader, type Attrs, type Zip } from './xml'

// 워드(docx) 읽기(specs/mediai design 4절). 본문 · 표 · 글상자 · 각주를 문서 차례로 읽는다.
// 지운 글(변경 내용 추적) · 숨긴 글 · 저절로 만든 차례 · 필드 코드는 읽지 않는다

type Numbering = { id: string; level: number }
type Style = { name: string; level?: number; basedOn?: string; numbering?: Partial<Numbering> }
type List = { key: string; steps: (CountStep | undefined)[]; restart: boolean }

// 제목 모양의 이름(워드 기본 이름은 언어와 상관없이 'heading 1' · 'Title')
const HEAD_STYLE = /^(heading|title|subtitle|제목|부제)/i
const TOC_STYLE = /^(toc|목차)\s*\d/i
const DROPPED = new Set(['w:del', 'w:moveFrom', 'mc:Fallback', 'w:instrText', 'w:delText', 'w:rPrChange', 'w:pPrChange', 'w:sdtPr'])
const COUNT_STYLE: Record<string, CountStyle> = {
  decimalEnclosedCircle: 'circle',
  decimalEnclosedCircleChinese: 'circle',
  upperRoman: 'ROMAN',
  lowerRoman: 'roman',
  upperLetter: 'LATIN',
  lowerLetter: 'latin',
  ganada: 'hangul',
  chosung: 'jamo',
}
const on = (value: string | undefined) => value !== '0' && value !== 'false' && value !== 'none'

/** `_rels/.rels`가 가리키는 본문 파일(보통 word/document.xml). 워드 문서가 아니면 null */
export function docxMain(zip: Zip): string | null {
  const rels = zip.names.includes('_rels/.rels') ? (zip.text('_rels/.rels') ?? '') : ''
  for (const [tag] of rels.matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)) {
    if (!/Type\s*=\s*"[^"]*\/officeDocument"/.test(tag)) continue
    const target = /Target\s*=\s*"([^"]*)"/.exec(tag)?.[1].replace(/^\//, '')
    if (target?.startsWith('word/') && zip.names.includes(target)) return target
  }
  return zip.names.includes('word/document.xml') ? 'word/document.xml' : null
}

function readStyles(xml: string): Map<string, Style> {
  const styles = new Map<string, Style>()
  const x = new XmlReader(xml)
  x.root(() =>
    x.each((name, attrs) => {
      if (name !== 'w:style') return
      const style: Style = { name: '' }
      styles.set(attrs('w:styleId') ?? '', style)
      x.each((part, a) => {
        if (part === 'w:name') style.name = a('w:val') ?? ''
        if (part === 'w:basedOn') style.basedOn = a('w:val')
        if (part === 'w:pPr')
          x.each((prop, b) => {
            if (prop === 'w:outlineLvl') style.level = Number(b('w:val'))
            if (prop === 'w:numPr') style.numbering = readNumPr(x)
          })
      })
    }),
  )
  return styles
}

function readNumPr(x: XmlReader): Partial<Numbering> {
  const got: Partial<Numbering> = {}
  x.each((name, attrs) => {
    if (name === 'w:numId') got.id = attrs('w:val')
    if (name === 'w:ilvl') got.level = Number(attrs('w:val'))
  })
  return got
}

function readNumbering(xml: string): Map<string, List> {
  const shapes = new Map<string, (CountStep | undefined)[]>()
  const lists = new Map<string, List>()
  const x = new XmlReader(xml)
  x.root(() =>
    x.each((name, attrs) => {
      if (name === 'w:abstractNum') {
        const steps: (CountStep | undefined)[] = []
        shapes.set(attrs('w:abstractNumId') ?? '', steps)
        x.each((part, a) => {
          if (part !== 'w:lvl') return
          const step: CountStep = { style: 'digit', text: '', start: 1 }
          let shown = true
          x.each((prop, b) => {
            const value = b('w:val') ?? ''
            if (prop === 'w:start') step.start = Number(value) || 0
            if (prop === 'w:numFmt') {
              step.style = COUNT_STYLE[value] ?? 'digit'
              shown = value !== 'none'
            }
            if (prop === 'w:lvlText') step.text = value
          })
          if (!shown) step.text = ''
          steps[Number(a('w:ilvl')) || 0] = step
        })
      }
      if (name === 'w:num') {
        const id = attrs('w:numId') ?? ''
        let key = ''
        let restart = false
        x.each((part, a) => {
          if (part === 'w:abstractNumId') key = a('w:val') ?? ''
          if (part === 'w:lvlOverride')
            x.each((prop) => {
              if (prop === 'w:startOverride') restart = true
            })
        })
        lists.set(id, { key, steps: shapes.get(key) ?? [], restart })
      }
    }),
  )
  return lists
}

type Props = { style?: string; level?: number; numbering?: Partial<Numbering> }

class Docx {
  private readonly counter = new Counter()
  private readonly restarted = new Set<string>()
  private readonly notes = new Map<string, Block[]>()

  constructor(
    private readonly styles: Map<string, Style>,
    private readonly lists: Map<string, List>,
  ) {}

  /** 각주 · 미주 파일 → 번호마다 글 */
  readNotes(xml: string, kind: 'w:footnote' | 'w:endnote'): void {
    const x = new XmlReader(xml)
    x.root(() =>
      x.each((name, attrs) => {
        // type이 있는 것은 가름줄이다
        if (name !== kind || (attrs('w:type') ?? 'normal') !== 'normal') return
        this.notes.set(`${kind}${attrs('w:id')}`, this.story(x))
      }),
    )
  }

  /** 본문 · 머리말 · 글상자 · 표 칸 속 문단과 표 */
  story(x: XmlReader): Block[] {
    const out: Block[] = []
    const visit = (name: string) => {
      if (name === 'w:p') out.push(...this.paragraph(x))
      else if (name === 'w:tbl') out.push(...this.table(x))
      else if (!DROPPED.has(name)) x.each(visit)
    }
    x.each(visit)
    return out
  }

  private paragraph(x: XmlReader): Block[] {
    let text = ''
    let props: Props = {}
    const after: Block[] = []
    const inline = (name: string, attrs: Attrs) => {
      switch (name) {
        case 'w:pPr':
          props = this.paraProps(x)
          return
        case 'w:r': {
          const start = text.length
          let hidden = false
          x.each((part, a) => {
            if (part !== 'w:rPr') return inline(part, a)
            x.each((prop, b) => {
              if (prop === 'w:vanish') hidden = on(b('w:val'))
            })
          })
          if (hidden) text = text.slice(0, start)
          return
        }
        case 'w:t':
        case 'm:t':
          text += x.textOf()
          return
        case 'w:tab':
        case 'w:ptab':
          text += ' '
          return
        case 'w:br':
        case 'w:cr':
          text += '\n'
          return
        case 'w:noBreakHyphen':
          text += '-'
          return
        case 'w:footnoteReference':
        case 'w:endnoteReference': {
          const note = flat(this.notes.get(`${name.replace('Reference', '')}${attrs('w:id')}`) ?? [])
          if (note !== '') after.push({ kind: 'para', text: `각주: ${note}` })
          return
        }
        case 'w:txbxContent':
          after.push(...this.story(x))
          return
        case 'w:p':
          after.push(...this.paragraph(x))
          return
        case 'w:tbl':
          after.push(...this.table(x))
          return
        default:
          if (!DROPPED.has(name)) x.each(inline)
      }
    }
    x.each(inline)
    return [...this.block(text, props), ...after]
  }

  private paraProps(x: XmlReader): Props {
    const props: Props = {}
    x.each((name, attrs) => {
      if (name === 'w:pStyle') props.style = attrs('w:val')
      if (name === 'w:outlineLvl') props.level = Number(attrs('w:val'))
      if (name === 'w:numPr') props.numbering = readNumPr(x)
    })
    return props
  }

  private block(text: string, props: Props): Block[] {
    // 스타일을 따온 차례대로(가까운 것이 이긴다)
    const chain: Style[] = []
    for (let id = props.style; id !== undefined && chain.length < 20; id = chain[chain.length - 1].basedOn) {
      const style = this.styles.get(id)
      if (!style) break
      chain.push(style)
    }
    if (chain.some((s) => TOC_STYLE.test(s.name))) return []
    if (text.trim() === '') return []
    const level = props.level ?? chain.find((s) => s.level !== undefined)?.level
    const marked = numbered(this.mark([props.numbering, ...chain.map((s) => s.numbering)]), text)
    if (level !== undefined && level < 9) return [{ kind: 'head', text: marked, level: level + 1 }]
    if (chain.some((s) => HEAD_STYLE.test(s.name))) return [{ kind: 'head', text: marked, level: 0 }]
    return [{ kind: 'para', text: marked }]
  }

  private mark(found: readonly (Partial<Numbering> | undefined)[]): string {
    const id = found.find((n) => n?.id !== undefined)?.id
    const list = id === undefined ? undefined : this.lists.get(id)
    if (id === undefined || !list) return ''
    if (list.restart && !this.restarted.has(id)) {
      this.restarted.add(id)
      this.counter.restart(list.key)
    }
    return this.counter.next(list.key, Math.min(found.find((n) => n?.level !== undefined)?.level ?? 0, 8), list.steps)
  }

  private table(x: XmlReader): Block[] {
    const cells: GridCell[] = []
    // 열 자리마다 아래로 이어지는 칸
    const growing = new Map<number, GridCell>()
    let row = -1
    let col = 0
    let isHead = false
    const visit = (name: string, attrs: Attrs) => {
      if (name === 'w:tr') {
        row += 1
        col = 0
        isHead = false
        const before = cells.length
        let deleted = false
        x.each((part, a) => {
          if (part === 'w:trPr')
            x.each((prop, b) => {
              if (prop === 'w:gridBefore') col += Number(b('w:val')) || 0
              if (prop === 'w:tblHeader') isHead = on(b('w:val'))
              if (prop === 'w:del') deleted = true
            })
          else visit(part, a)
        })
        if (deleted) cells.length = before
      } else if (name === 'w:tc') {
        const cell = this.cell(x, row, col, isHead)
        const above = growing.get(col)
        if (cell.merge === 'more' && above) {
          above.rows = row - above.row + 1
          // 합친 칸 아래쪽에 글이 남아 있으면 잃지 않게 위 칸에 잇는다
          above.blocks = [...above.blocks, ...cell.grid.blocks]
        } else {
          cells.push(cell.grid)
          if (cell.merge === 'none') growing.delete(col)
          else growing.set(col, cell.grid)
        }
        col += cell.grid.cols
      } else if (name !== 'w:tblPr' && name !== 'w:tblGrid' && !DROPPED.has(name)) {
        void attrs
        x.each(visit)
      }
    }
    x.each(visit)
    return tableBlocks(cells)
  }

  private cell(x: XmlReader, row: number, col: number, head: boolean) {
    const grid: GridCell = { row, col, rows: 1, cols: 1, blocks: [], head, look: '' }
    let merge: 'none' | 'first' | 'more' = 'none'
    const out: Block[] = []
    const visit = (name: string, attrs: Attrs) => {
      void attrs
      if (name === 'w:tcPr')
        x.each((prop, a) => {
          const value = a('w:val')
          if (prop === 'w:gridSpan') grid.cols = Math.max(Number(value) || 1, 1)
          if (prop === 'w:vMerge') merge = value === 'restart' ? 'first' : 'more'
          if (prop === 'w:shd') grid.look = /^(auto|ffffff)$/i.test(a('w:fill') ?? 'auto') ? '' : (a('w:fill') ?? '')
        })
      else if (name === 'w:p') out.push(...this.paragraph(x))
      else if (name === 'w:tbl') out.push(...this.table(x))
      else if (!DROPPED.has(name)) x.each(visit)
    }
    x.each(visit)
    grid.blocks = out
    return { grid, merge: merge as 'none' | 'first' | 'more' }
  }
}

export function readDocx(zip: Zip, main: string): Block[] {
  const part = (name: string) => (zip.names.includes(name) ? zip.text(name) : null)
  const styles = part('word/styles.xml')
  const numbering = part('word/numbering.xml')
  const doc = new Docx(styles ? readStyles(styles) : new Map(), numbering ? readNumbering(numbering) : new Map())
  const footnotes = part('word/footnotes.xml')
  const endnotes = part('word/endnotes.xml')
  if (footnotes) doc.readNotes(footnotes, 'w:footnote')
  if (endnotes) doc.readNotes(endnotes, 'w:endnote')

  const story = (xml: string) => {
    const x = new XmlReader(xml)
    const out: Block[] = []
    x.root(() => out.push(...doc.story(x)))
    return out
  }
  const xml = part(main)
  if (xml === null) throw new ReadError('kind')
  const body = story(xml)
  const edges = (kind: string) => zip.names.filter((name) => new RegExp(`^word/${kind}\\d*\\.xml$`).test(name)).sort()
  return withEdges(body, [...edges('header'), ...edges('footer')].flatMap((name) => story(part(name) ?? '')))
}
