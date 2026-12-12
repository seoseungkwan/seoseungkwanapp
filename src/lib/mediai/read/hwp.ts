import { HANGUL_HEAD, HANGUL_TOC, OUTLINE_STEPS, styleLevel } from './hwpx'
import { flat, tableBlocks, type GridCell } from './table'
import { Counter, numbered, ReadError, withEdges, type Block, type CountStep, type CountStyle } from './types'
import { Unpacker } from './xml'

// 한글 5.x(hwp) 읽기(specs/mediai design 4절). 한컴 공개 문서 '한글 문서 파일 형식 5.0'의 레코드를 읽는다.
// 묶음 파일(CFB) → FileHeader(압축 · 암호) → DocInfo(스타일 · 번호 모양) → BodyText/Section*(문단 · 표 · 글상자).
// 레코드가 하나라도 끊겨 있으면 읽힌 데까지 주지 않고 kind로 멈춘다

const TAG = {
  properties: 16,
  borderFill: 20,
  numbering: 23,
  bullet: 24,
  paraShape: 25,
  style: 26,
  para: 66,
  text: 67,
  control: 71,
  list: 72,
  table: 77,
  equation: 88,
  textArt: 90,
} as const
const COMPRESSED = 1
// 암호 · 배포용 · 보안(DRM) · 공인 인증서 암호 · 공인 인증서 보안
const LOCKED = 2 | 4 | 16 | 256 | 1024

/** 레코드 하나와 그 아래 단계 레코드들 */
type Rec = { tag: number; level: number; data: Uint8Array; kids: Rec[] }

const u16 = (d: Uint8Array, at: number) => (at + 2 <= d.length ? d[at] | (d[at + 1] << 8) : 0)
const u32 = (d: Uint8Array, at: number) => (u16(d, at) | (u16(d, at + 2) << 16)) >>> 0
/** 글자 수(2바이트) 뒤에 글이 오는 자리 → 글과 그다음 자리 */
function worded(d: Uint8Array, at: number): [text: string, next: number] {
  const end = Math.min(at + 2 + u16(d, at) * 2, d.length)
  let text = ''
  for (let i = at + 2; i + 2 <= end; i += 2) text += String.fromCharCode(u16(d, i))
  return [text, end]
}
const idOf = (d: Uint8Array) => String.fromCharCode(d[3] ?? 32, d[2] ?? 32, d[1] ?? 32, d[0] ?? 32)

function records(bytes: Uint8Array): Rec[] {
  const roots: Rec[] = []
  const path: Rec[] = []
  let at = 0
  while (at < bytes.length) {
    if (at + 4 > bytes.length) throw new ReadError('kind')
    const head = u32(bytes, at)
    at += 4
    let size = head >>> 20
    if (size === 0xfff) {
      if (at + 4 > bytes.length) throw new ReadError('kind')
      size = u32(bytes, at)
      at += 4
    }
    if (at + size > bytes.length) throw new ReadError('kind')
    const rec: Rec = { tag: head & 1023, level: (head >>> 10) & 1023, data: bytes.subarray(at, at + size), kids: [] }
    at += size
    while (path.length > 0 && path[path.length - 1].level >= rec.level) path.pop()
    ;(path[path.length - 1]?.kids ?? roots).push(rec)
    path.push(rec)
  }
  return roots
}

// 번호 모양 값(0 숫자 · 1 동그라미 숫자 · 2 로마 큰 글자 …)
const COUNT_STYLE: CountStyle[] = ['digit', 'circle', 'ROMAN', 'roman', 'LATIN', 'latin', 'LATIN', 'latin', 'hangul', 'hangul', 'jamo', 'jamo']
type Shape = { kind: 0 | 1 | 2 | 3; level: number; id: number }
type Info = { sections: number; styles: string[]; shapes: Shape[]; numberings: CountStep[][]; bullets: string[]; fills: string[] }

function readInfo(roots: readonly Rec[]): Info {
  const info: Info = { sections: 0, styles: [], shapes: [], numberings: [], bullets: [], fills: [] }
  const visit = ({ tag, data, kids }: Rec) => {
    if (tag === TAG.properties) info.sections = u16(data, 0)
    else if (tag === TAG.style) info.styles.push(worded(data, 0)[0])
    else if (tag === TAG.paraShape) {
      const bits = u32(data, 0)
      info.shapes.push({ kind: ((bits >>> 23) & 3) as Shape['kind'], level: (bits >>> 25) & 7, id: u16(data, 30) })
    } else if (tag === TAG.numbering) {
      const steps: CountStep[] = []
      let at = 0
      for (let i = 0; i < 7; i++) {
        const style = COUNT_STYLE[(u32(data, at) >>> 5) & 15] ?? 'digit'
        const [text, next] = worded(data, at + 12)
        steps.push({ style, text, start: 1 })
        at = next
      }
      // 단계마다 시작 번호(옛 판에는 없다)
      steps.forEach((step, i) => (step.start = at + 6 + i * 4 <= data.length ? u32(data, at + 2 + i * 4) : 1))
      info.numberings.push(steps)
    } else if (tag === TAG.bullet) info.bullets.push(String.fromCharCode(u16(data, 12)))
    else if (tag === TAG.borderFill) info.fills.push(u32(data, 32) & 1 && (u32(data, 36) & 0xffffff) !== 0xffffff ? String(u32(data, 36) & 0xffffff) : '')
    kids.forEach(visit)
  }
  roots.forEach(visit)
  return info
}

// 한 칸짜리 제어 글자. 나머지 0~31은 여덟 칸이다
const NARROW = new Set([0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31])
// 여덟 칸이지만 제어 레코드가 따로 없는 것(필드 끝 · 탭 · 제목 차례 표시 …)
const INLINE = new Set([4, 5, 6, 7, 8, 9, 19, 20])
const NARROW_TEXT: Record<number, string> = { 10: '\n', 24: '-', 30: ' ', 31: ' ' }

class Hwp {
  readonly edges: Block[] = []
  private readonly counter = new Counter()
  private outline = 0

  constructor(private readonly info: Info) {}

  /** 목록(구역 · 칸 · 글상자) 속 문단들 */
  story(recs: readonly Rec[]): Block[] {
    return recs.flatMap((rec) => (rec.tag === TAG.para ? this.paragraph(rec) : []))
  }

  private paragraph(para: Rec): Block[] {
    const controls = para.kids.filter((k) => k.tag === TAG.control)
    const data = para.kids.find((k) => k.tag === TAG.text)?.data ?? new Uint8Array(0)
    const after: Block[] = []
    let text = ''
    let nth = 0
    for (let at = 0; at + 2 <= data.length; at += 2) {
      const code = u16(data, at)
      if (code >= 32) text += String.fromCharCode(code)
      else if (NARROW.has(code)) text += NARROW_TEXT[code] ?? ''
      else {
        if (code === 9) text += ' '
        else if (!INLINE.has(code) && nth < controls.length) text += this.control(controls[nth++], after)
        at += 14
      }
    }
    // 제어 글자와 짝이 맞지 않는 제어 레코드도 글을 잃지 않게 읽는다
    while (nth < controls.length) text += this.control(controls[nth++], after)

    const style = this.info.styles[para.data[10] ?? 0] ?? ''
    if (HANGUL_TOC.test(style) || text.trim() === '') return after
    const shape = this.info.shapes[u16(para.data, 8)]
    const marked = numbered(this.mark(shape), text)
    const block: Block =
      shape?.kind === 1
        ? { kind: 'head', text: marked, level: shape.level + 1 }
        : HANGUL_HEAD.test(style)
          ? { kind: 'head', text: marked, level: styleLevel(style) }
          : { kind: 'para', text: marked }
    return [block, ...after]
  }

  private mark(shape: Shape | undefined): string {
    if (!shape || shape.kind === 0) return ''
    if (shape.kind === 3) return this.info.bullets[shape.id - 1] ?? ''
    if (shape.kind === 1) return this.counter.next('개요', shape.level, this.info.numberings[this.outline - 1] ?? OUTLINE_STEPS)
    return this.counter.next(String(shape.id), shape.level, this.info.numberings[shape.id - 1] ?? [])
  }

  /** 제어 하나. 글 속에 들어갈 글은 돌려주고, 표 · 글상자 · 각주는 after에, 머리말 · 꼬리말 · 바탕쪽은 edges에 둔다 */
  private control(rec: Rec, after: Block[]): string {
    const { data, kids } = rec
    switch (idOf(data)) {
      case 'tbl ':
        after.push(...this.table(kids))
        return ''
      case 'secd':
        this.outline = u16(data, 18)
        this.edges.push(...this.inside(kids))
        return ''
      case 'head':
      case 'foot':
        this.edges.push(...this.inside(kids))
        return ''
      case 'fn  ':
      case 'en  ': {
        const note = flat(this.inside(kids))
        if (note !== '') after.push({ kind: 'para', text: `각주: ${note}` })
        return ''
      }
      // 숨은 설명은 인쇄되지 않는 글이다
      case 'tcmt':
        return ''
      case 'atno': {
        // 그림 · 표 · 수식 번호만 글이다(쪽 번호 · 각주 번호는 아님)
        const kind = u32(data, 4) & 15
        return kind >= 3 && kind <= 5 ? String(u16(data, 8)) : ''
      }
      // 글자 겹침 · 덧말은 글이 문단이 아니라 제어 레코드에 들어 있다
      case 'tcps':
        return worded(data, 4)[0]
      case 'tdut': {
        const [main, next] = worded(data, 4)
        const [sub] = worded(data, next)
        return sub === '' ? main : `${main}(${sub})`
      }
      case 'eqed':
        after.push(...this.inside(kids.filter((k) => k.tag !== TAG.equation)))
        return kids.filter((k) => k.tag === TAG.equation).map((k) => worded(k.data, 4)[0]).join(' ')
      default:
        after.push(...this.inside(kids))
        return ''
    }
  }

  /** 그리기 개체처럼 겹겹이 든 것 속의 문단과 글맵시를 모두 찾는다 */
  private inside(recs: readonly Rec[]): Block[] {
    return recs.flatMap((rec): Block[] => {
      if (rec.tag === TAG.para) return this.paragraph(rec)
      // 글맵시: 네 귀퉁이 자리(32바이트) 다음이 글
      if (rec.tag === TAG.textArt) return [{ kind: 'para', text: worded(rec.data, 32)[0] }]
      return this.inside(rec.kids)
    })
  }

  private table(kids: readonly Rec[]): Block[] {
    const start = kids.findIndex((k) => k.tag === TAG.table)
    const before: Block[] = []
    const cells: GridCell[] = []
    kids.forEach((kid, i) => {
      // 표 레코드 앞의 목록은 표 설명(캡션), 뒤의 목록은 칸이다
      if (kid.tag === TAG.list && i > start) {
        const d = kid.data
        cells.push({
          col: u16(d, 8),
          row: u16(d, 10),
          cols: Math.max(u16(d, 12), 1),
          rows: Math.max(u16(d, 14), 1),
          head: (u32(d, 4) & (1 << 18)) !== 0,
          look: this.info.fills[u16(d, 32) - 1] ?? '',
          blocks: [],
        })
      } else if (kid.tag === TAG.para) {
        const cell = cells[cells.length - 1]
        const blocks = this.paragraph(kid)
        if (cell) cell.blocks = [...cell.blocks, ...blocks]
        else before.push(...blocks)
      }
    })
    return [...before, ...tableBlocks(cells)]
  }
}

/** xlsx 패키지의 CFB가 주는 묶음 파일(패키지의 타입은 any라 쓰는 칸만 적는다) */
export type Cfb = { FullPaths: string[]; FileIndex: { content?: ArrayLike<number> }[] }

/** 묶음 파일 속 항목 하나. 없으면 null */
export function cfbEntry(cfb: Cfb, path: string): Uint8Array | null {
  const at = cfb.FullPaths.findIndex((full) => full.slice(full.indexOf('/') + 1) === path)
  const content = at < 0 ? undefined : cfb.FileIndex[at].content
  return content === undefined ? null : Uint8Array.from(content)
}

export function readHwp(cfb: Cfb): Block[] {
  const header = cfbEntry(cfb, 'FileHeader')
  if (!header || header.length < 40) throw new ReadError('kind')
  const flags = u32(header, 36)
  if (flags & LOCKED) throw new ReadError('locked')
  const unpacker = new Unpacker()
  const open = (path: string) => {
    const bytes = cfbEntry(cfb, path)
    if (!bytes) throw new ReadError('kind')
    return records(flags & COMPRESSED ? unpacker.inflate(bytes) : bytes)
  }
  const info = readInfo(open('DocInfo'))
  const sections = cfb.FullPaths.filter((path) => /\/BodyText\/Section\d+$/.test(path)).length
  if (sections === 0 || sections < info.sections) throw new ReadError('kind')
  const doc = new Hwp(info)
  const body: Block[] = []
  for (let i = 0; i < sections; i++) {
    const roots = open(`BodyText/Section${i}`)
    if (!roots.some((r) => r.tag === TAG.para)) throw new ReadError('kind')
    body.push(...doc.story(roots))
  }
  return withEdges(body, doc.edges)
}
