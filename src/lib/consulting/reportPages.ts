import type { Basis, ReportBody, ReportItem, ReportSection } from '@/types/consulting'

// 보고서 쪽 짜기(spec consult-report-all REQ-21603): 보고서 자료 → 쪽마다 그릴 글 · 네모의 자리. 순수 함수다(글 너비는 부르는 쪽이 준다).
// 화면의 종이(components/consulting/report/ReportPaper)와 같은 글 · 같은 차례다. 표지 뒤에서 쪽이 넘어가고, 덩이(줄 묶음 · 그래프 · 표 줄)는 쪽 사이에서 잘리지 않는다

/** A4 세로 종이(96dpi). side = 좌우 여백, bottom = 아래 여백(쪽 번호 자리) */
export const PAPER = { width: 794, height: 1123, side: 56, bottom: 72 } as const
const TOP = 56
const WIDE = PAPER.width - PAPER.side * 2
const ROOM = PAPER.height - PAPER.bottom - TOP

export type Tone = 'ink' | 'ink-2' | 'muted' | 'line' | 'bar' | `chip-${Basis}` | `on-${Basis}`
export type Mark =
  | { kind: 'text'; x: number; y: number; text: string; size: number; weight: 400 | 500 | 600; tone: Tone; align?: 'center' | 'right' }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; tone: Tone; round?: number }
/** 글 너비(px). size = 글자 크기, weight = 굵기 */
export type Measure = (text: string, size: number, weight: number) => number

type Look = { size: number; line: number; weight: 400 | 500 | 600; tone: Tone }
const LOOK = {
  title: { size: 22, line: 34, weight: 600, tone: 'ink' },
  heading: { size: 18, line: 28, weight: 600, tone: 'ink' },
  body: { size: 14, line: 22, weight: 500, tone: 'ink' },
  sub: { size: 13, line: 20, weight: 400, tone: 'ink-2' },
  small: { size: 13, line: 20, weight: 400, tone: 'muted' },
  caption: { size: 12, line: 18, weight: 400, tone: 'muted' },
  bar: { size: 11, line: 16, weight: 400, tone: 'ink-2' },
} as const satisfies Record<string, Look>

/** 덩이 하나: 제 자리(0,0)에서 잰 표시들과 높이. before = 앞 덩이와의 사이(쪽 맨 위에서는 없음) */
type Block = { marks: Mark[]; height: number; before: number }
const shift = (marks: readonly Mark[], dy: number): Mark[] => marks.map((mark) => ({ ...mark, y: mark.y + dy }))
/** 덩이 여럿을 위에서 아래로 한 덩이로(쪽 사이에서 갈라지지 않게) */
const join = (blocks: readonly Block[]): Block => {
  let height = 0
  const marks = blocks.flatMap((block, i) => {
    const at = height + (i === 0 ? 0 : block.before)
    height = at + block.height
    return shift(block.marks, at)
  })
  return { marks, height, before: blocks[0]?.before ?? 0 }
}

/** 낱말에서 줄을 바꾼다. 낱말 하나가 칸보다 길면 글자에서 나눈다 */
function wrap(text: string, room: number, look: Look, measure: Measure): string[] {
  const wide = (part: string) => measure(part, look.size, look.weight)
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line === '' ? word : `${line} ${word}`
    if (wide(next) <= room) {
      line = next
      continue
    }
    if (line !== '') lines.push(line)
    line = ''
    for (const letter of word) {
      if (line !== '' && wide(line + letter) > room) {
        lines.push(line)
        line = ''
      }
      line += letter
    }
  }
  return line === '' ? lines : [...lines, line]
}

function textBlock(text: string, look: Look, measure: Measure, { x = PAPER.side, room = WIDE, before = 0 }: { x?: number; room?: number; before?: number } = {}): Block {
  const lines = wrap(text, room, look, measure)
  // 글 바닥선: 줄 가운데에 글자가 오게 어림한다
  const base = look.line / 2 + look.size * 0.36
  return {
    marks: lines.map((line, i) => ({ kind: 'text', x, y: i * look.line + base, text: line, size: look.size, weight: look.weight, tone: look.tone })),
    height: lines.length * look.line,
    before,
  }
}

const rule = (y: number): Mark => ({ kind: 'rect', x: PAPER.side, y, w: WIDE, h: 1, tone: 'line' })
/** 칸 여럿을 나란히 놓은 한 덩이(높이는 가장 긴 칸) */
const beside = (cells: readonly Block[], before: number): Block => ({ marks: cells.flatMap((cell) => cell.marks), height: Math.max(0, ...cells.map((cell) => cell.height)), before })

const GAP = 24
const COLUMN = (WIDE - GAP * 2) / 3
const column = (i: number) => ({ x: PAPER.side + (COLUMN + GAP) * i, room: COLUMN })
const threes = <T>(list: readonly T[]) => Array.from({ length: Math.ceil(list.length / 3) }, (_, i) => list.slice(i * 3, i * 3 + 3))

const dayText = (ymd: string) => `${ymd.slice(0, 4)}년 ${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`

/** 표지 */
function cover(body: ReportBody, measure: Measure): Block[] {
  const facts = [['의원', body.clinicName], ['보는 달', `${body.month.slice(0, 4)}년 ${Number(body.month.slice(5))}월`], ['만든 날', dayText(body.madeOn)]] as const
  return [
    textBlock('의원 경영 보고서', { ...LOOK.small, weight: 500 }, measure),
    textBlock(body.title, LOOK.title, measure, { before: 8 }),
    beside(facts.map(([name, value], i) => join([textBlock(name, LOOK.small, measure, column(i)), textBlock(value, { ...LOOK.sub, weight: 500, tone: 'ink' }, measure, { ...column(i), before: 4 })])), 24),
    textBlock('숫자는 의원에서 저장된 합계예요. 환자 한 분 한 분의 정보는 들어 있지 않아요. ‘추정’이 붙은 것은 어림한 값이라 실제와 다를 수 있어요.', LOOK.sub, measure, { before: 24 }),
    { marks: [rule(0)], height: 1, before: 32 },
  ]
}

/** 글 한 줄 묶음(글 · 덧붙임 · 근거 번호 · 아래 선) */
function itemBlock(item: ReportItem, last: boolean, measure: Measure): Block {
  const text = join([
    textBlock(item.text, LOOK.body, measure),
    ...(item.sub ? [textBlock(item.sub, LOOK.sub, measure, { before: 4 })] : []),
    ...(item.refs.length > 0 ? [textBlock(`근거 ${item.refs.map((ref) => ref.slice(1)).join(' · ')}`, LOOK.caption, measure, { before: 4 })] : []),
  ])
  const height = text.height + 24
  return { marks: [...shift(text.marks, 12), ...(last ? [] : [rule(height)])], height: height + 1, before: 0 }
}

/** 숫자 칸 세 개씩. 고친 글이 길어 한 쪽에 안 들어가는 줄은 온 폭으로 한 줄씩 쓴다 */
function kpiBlocks(items: readonly ReportItem[], measure: Measure): Block[] {
  const cell = (item: ReportItem, at: { x?: number; room?: number }) =>
    join([textBlock(item.text, LOOK.body, measure, at), ...(item.sub ? [textBlock(item.sub, LOOK.sub, measure, { ...at, before: 4 })] : [])])
  return threes(items).flatMap((row) => {
    const block = beside(row.map((item, i) => cell(item, column(i))), 16)
    return block.height <= ROOM / 2 ? [block] : row.map((item) => ({ ...cell(item, {}), before: 16 }))
  })
}

const BAR_ROOM = 150
/** 열두 달 매출 막대. 아는 달이 둘보다 적으면 없다 */
function trendBlock(trend: NonNullable<ReportBody['trend']>, measure: Measure, man: (n: number) => string): Block | null {
  const values = trend.map(({ revenue }) => (revenue === null ? null : Math.trunc(revenue / 10_000)))
  const known = values.filter((value) => value !== null)
  if (known.length < 2) return null
  const most = Math.max(1, ...known)
  const step = WIDE / trend.length
  const floor = 28 + BAR_ROOM + LOOK.bar.line
  const thick = Math.min(40, step * 0.62)
  const marks = trend.flatMap(({ month }, i): Mark[] => {
    const x = PAPER.side + step * (i + 0.5)
    const label = { kind: 'text', size: LOOK.bar.size, weight: 400, align: 'center' } as const
    const name: Mark = { ...label, x, y: floor + 16, text: `${Number(month.slice(5))}월`, tone: 'muted' }
    const value = values[i]!
    if (value === null) return [name]
    const tall = Math.max(value > 0 ? 1 : 0, (Math.max(0, value) / most) * BAR_ROOM)
    return [name, { kind: 'rect', x: x - thick / 2, y: floor - tall, w: thick, h: tall, tone: 'bar', round: 2 }, { ...label, x, y: floor - tall - 6, text: man(value), tone: 'ink-2' }]
  })
  return { marks: [...textBlock('열두 달 매출(만 원)', { ...LOOK.sub, weight: 500 }, measure).marks, rule(floor), ...marks], height: floor + 24, before: 20 }
}

function sectionBlocks(section: ReportSection, body: ReportBody, measure: Measure, man: (n: number) => string): Block[] {
  const kpi = section.kind === 'kpi'
  const heading = textBlock(section.title, LOOK.heading, measure, { before: 32 })
  const rows = kpi ? kpiBlocks(section.items, measure) : section.items.map((item, i) => itemBlock(item, i === section.items.length - 1, measure))
  const trend = kpi && body.trend ? trendBlock(body.trend, measure, man) : null
  // 제목은 첫 덩이와 함께 다닌다
  const [first, ...rest] = trend === null ? rows : [...rows, trend]
  return first === undefined ? [heading] : [join([heading, { ...first, before: kpi ? 12 : 4 }]), ...rest]
}

export const BASIS_NAMES: Readonly<Record<Basis, string>> = { actual: '실제', adjusted: '보정', estimate: '추정' }
/** 근거 표 칸 자리: 번호 · 무엇 · 숫자 · 꼬리표 */
const CELLS = [44, 392, 190, 56].map((room, i, all) => ({ x: PAPER.side + all.slice(0, i).reduce((sum, w) => sum + w, 0), room: room - 12 }))

function evidenceBlocks(body: ReportBody, measure: Measure): { head: Block; rows: Block[] } | null {
  if (body.evidence.length === 0) return null
  const names = beside(['번호', '무엇', '숫자', '꼬리표'].map((name, i) => textBlock(name, { ...LOOK.small, weight: 500 }, measure, CELLS[i]!)), 12)
  const head: Block = { marks: [...shift(names.marks, 8), rule(36)], height: 37, before: 12 }
  const rows = body.evidence.map(({ id, label, value, basis, note }): Block => {
    const chip = BASIS_NAMES[basis]
    const tag = CELLS[3]!.x
    const wide = measure(chip, LOOK.caption.size, 500) + 12
    const row = beside(
      [
        textBlock(id.slice(1), LOOK.small, measure, CELLS[0]!),
        join([textBlock(label, { ...LOOK.sub, tone: 'ink' }, measure, CELLS[1]!), ...(note ? [textBlock(note, LOOK.caption, measure, CELLS[1]!)] : [])]),
        textBlock(value, { ...LOOK.sub, tone: 'ink' }, measure, CELLS[2]!),
        {
          marks: [
            { kind: 'rect', x: tag, y: 0, w: wide, h: 20, tone: `chip-${basis}`, round: 5 },
            { kind: 'text', x: tag + 6, y: 14.4, text: chip, size: LOOK.caption.size, weight: 500, tone: `on-${basis}` },
          ],
          height: 20,
          before: 0,
        },
      ],
      0,
    )
    return { marks: [...shift(row.marks, 8), rule(row.height + 16)], height: row.height + 17, before: 0 }
  })
  return { head, rows }
}

/** 한 묶음이 종이 한 쪽보다 길다. 아래가 잘린 종이를 만들지 않으려고 멈춘다 */
export class TooTall extends Error {}

/** 보고서 → 쪽마다 그릴 것. man = 만 원 단위 수를 글로('1억 2,000') */
export function reportPages(body: ReportBody, measure: Measure, man: (n: number) => string): Mark[][] {
  const pages: Mark[][] = [[]]
  let y = 0
  /** 덩이를 놓는다. 안 들어가면 새 쪽으로 넘기고, 표라면 그 쪽 맨 위에 표 머리(head)를 다시 놓는다 */
  const put = (block: Block, head?: Block) => {
    if (block.height + (head?.height ?? 0) > ROOM) throw new TooTall()
    const at = y === 0 ? 0 : y + block.before
    if (y > 0 && at + block.height > ROOM) {
      pages.push([])
      y = 0
      if (head !== undefined) put(head)
      put({ ...block, before: 0 })
      return
    }
    pages[pages.length - 1]!.push(...shift(block.marks, TOP + at))
    y = at + block.height
  }
  cover(body, measure).forEach((block) => put(block))
  pages.push([])
  y = 0
  body.sections.flatMap((section) => sectionBlocks(section, body, measure, man)).forEach((block) => put(block))
  const table = evidenceBlocks(body, measure)
  if (table !== null) {
    const [first, ...rest] = table.rows
    put(
      join([
        textBlock('근거 숫자', LOOK.heading, measure, { before: 32 }),
        textBlock('글 아래 ‘근거’ 번호가 이 표의 번호예요', LOOK.small, measure, { before: 4 }),
        table.head,
        first!,
      ]),
    )
    rest.forEach((row) => put(row, table.head))
  }
  const filled = pages.filter((page) => page.length > 0)
  return filled.map((page, i) => [...page, { kind: 'text', x: PAPER.width / 2, y: PAPER.height - 36, text: `${i + 1} / ${filled.length}`, size: LOOK.caption.size, weight: 400, tone: 'muted', align: 'center' }])
}
