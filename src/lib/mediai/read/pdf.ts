import { ReadError, withEdges, type Block } from './types'

// PDF 읽기(specs/mediai design 4절). PDF에는 문단이 없어 글 조각의 자리로 줄을 만들고, 줄 사이 · 줄 끝 · 글자 크기로 문단과 제목을 나눈다.
// 글자표(CMap)가 파일 밖에 있는 글꼴은 글자가 소리 없이 빠진다 → pdf.js가 글자표를 한 번이라도 찾으면 font로 멈춘다.
// 글자표 파일을 사이트에 두지 않고, 다른 주소에서 받지도 않는다

type Unpdf = typeof import('unpdf')

/** PDF 부품을 받아 온다(첫 화면에 싣지 않는다). 받지 못한 것은 파일 탓이 아니므로 ReadError로 바꾸지 않는다 */
export async function loadPdf(): Promise<Unpdf> {
  const unpdf = await import('unpdf')
  await unpdf.getResolvedPDFJS()
  return unpdf
}

type Piece = { text: string; x: number; y: number; width: number; size: number }
type Line = { text: string; right: number; y: number; size: number; page: number; /** 칸처럼 멀리 떨어진 글이 한 줄에 있다(표 줄) */ cells: boolean }

// 쪽마다 글자가 이보다 적으면 사진으로 된 PDF다
const PAGE_CHARS_MIN = 10
const UNREADABLE_MAX = 0.1
const HEAD_CHARS_MAX = 80
// 문단이 새로 시작하는 줄: 번호 · 네모 · 줄표
const MARKED = /^\s*(\d{1,2}(\.\d{1,2})*[.)]|[가-하][.)]|제\s*\d+\s*[조장절항]|\(\s*[\d가-하]{1,2}\s*\)|[①-⑳■□▶▷◆◇●○◦•·※☞✓✔\-–[<【〈])/
const SENTENCE_END = /[.?!。:]["'”’)\]]*$/
const PAGE_NUMBER = /^[\s\-–—]*(?:page\s*)?(\d{1,4})\s*(?:쪽|페이지)?(?:\s*(?:\/|of)\s*\d{1,4}\s*(?:쪽|페이지)?)?[\s\-–—]*$/i

const solid = (text: string) => text.replace(/\s+/g, '')

/** 글자로 볼 수 없는 글자의 수. 홀로 선 기호 글꼴 점(글머리표)은 세지 않는다 */
const unreadable = (text: string) =>
  (text.replace(/(?<!\S)[\uf020-\uf0ff](?!\S)/g, '').match(/[\ufffd\ue000-\uf8ff]|\p{Cn}|\p{Co}|[^\P{Cc}\n\t\r]/gu) ?? []).length

/** 같은 높이에 이어 놓인 글 조각들 → 한 줄(파일에 적힌 차례 그대로) */
function linesOf(pieces: readonly Piece[], page: number): Line[] {
  const lines: Line[] = []
  let line: Line | null = null
  for (const { text, x, y, width, size } of pieces) {
    if (text === '') continue
    if (line && Math.abs(y - line.y) <= 0.5 * Math.max(size, line.size)) {
      if (x - line.right > 0.2 * line.size && !/\s$/.test(line.text) && !/^\s/.test(text)) line.text += ' '
      line.text += text
      // 빈칸 조각은 칸 사이를 메우는 넓은 것일 수 있어 줄 끝으로 치지 않는다
      if (text.trim() === '') continue
      if (x - line.right > 2 * line.size) line.cells = true
      line.right = Math.max(line.right, x + width)
      line.size = Math.max(line.size, size)
      continue
    }
    if (text.trim() === '') continue
    line = { text, right: x + width, y, size, page, cells: false }
    lines.push(line)
  }
  return lines
}

/** 글자 수로 가장 많이 쓴 값 */
function common(values: Iterable<[value: number, weight: number]>): number {
  const sums = new Map<number, number>()
  for (const [value, weight] of values) sums.set(value, (sums.get(value) ?? 0) + weight)
  let best = 0
  for (const [value, sum] of sums) if (sum > (sums.get(best) ?? 0)) best = value
  return best
}

/** 쪽 번호 줄은 빼고, 쪽마다 같은 자리에 되풀이된 줄(머리말 · 꼬리말)은 edges로 옮긴다 */
function cutEdges(pages: readonly Line[][], gap: number): { pages: Line[][]; edges: Line[] } {
  const kept = pages.map((lines) => [...lines])
  const edges: Line[] = []
  const sides = [(a: Line, b: Line) => b.y - a.y, (a: Line, b: Line) => a.y - b.y]
  // 머리말 · 꼬리말이 여러 줄일 때를 보아 바깥에서부터 세 번까지 벗긴다
  for (let round = 0; round < 3; round++) {
    for (const side of sides) {
      const outer = kept.map((lines) => [...lines].sort(side).slice(0, 2))
      const offsets = new Map<number, number>()
      const same = new Map<string, number>()
      const keyOf = (line: Line) => `${Math.round(line.y / 4)} ${solid(line.text).replace(/\d+/g, '#')}`
      outer.forEach(([line], i) => {
        if (!line) return
        const n = PAGE_NUMBER.exec(line.text)?.[1]
        if (n !== undefined) offsets.set(Number(n) - i, (offsets.get(Number(n) - i) ?? 0) + 1)
        same.set(keyOf(line), (same.get(keyOf(line)) ?? 0) + 1)
      })
      outer.forEach(([line, inner], i) => {
        if (!line) return
        const n = PAGE_NUMBER.exec(line.text)?.[1]
        const isNumber = n !== undefined && ((offsets.get(Number(n) - i) ?? 0) > 1 || (pages.length === 1 && n === '1'))
        const apart = !inner || Math.abs(inner.y - line.y) > 1.5 * gap
        const repeated = pages.length > 1 && apart && (same.get(keyOf(line)) ?? 0) >= Math.max(2, pages.length / 2)
        if (!isNumber && !repeated) return
        kept[i] = kept[i].filter((l) => l !== line)
        if (!isNumber && !edges.some((e) => keyOf(e) === keyOf(line))) edges.push(line)
      })
    }
  }
  return { pages: kept, edges }
}

function blocksOf(pages: readonly Line[][]): Block[] {
  const all = pages.flat()
  const body = common(all.map((l) => [l.size, solid(l.text).length]))
  const gap = common(pages.flatMap((lines) => lines.slice(1).map((l, i): [number, number] => [Math.round(lines[i].y - l.y), 1])).filter(([d]) => d > 0 && d < 4 * body)) || 1.6 * body
  const cut = cutEdges(pages, gap)
  const rights = cut.pages.map((lines) => lines.reduce((max, l) => Math.max(max, l.right), 0))

  // 글자가 큰 줄은 제목이다. 큰 크기부터 1단계
  const big = [...new Set(all.map((l) => l.size).filter((s) => s >= 1.2 * body))].sort((a, b) => b - a)
  const blocks: (Block & { size: number })[] = []
  let prev: Line | null = null
  for (const line of cut.pages.flat()) {
    const last = blocks[blocks.length - 1]
    const turned = prev !== null && prev.page !== line.page
    const down = prev && !turned ? prev.y - line.y : gap
    const starts =
      !prev ||
      !last ||
      Math.abs(prev.size - line.size) > 1 ||
      line.cells ||
      prev.cells ||
      down <= 0 ||
      down > 1.5 * Math.max(gap, line.size) ||
      // 오른쪽 끝까지 차지 않은 줄에서 문단이 끝난다(낱말 자리에서 바뀐 줄은 몇 글자 모자랄 수 있다)
      prev.right < rights[prev.page] - (turned ? 1.5 : 4) * prev.size ||
      SENTENCE_END.test(prev.text.trim()) ||
      MARKED.test(line.text)
    if (starts) blocks.push({ kind: 'para', text: line.text, size: line.size })
    else last.text += ` ${line.text}`
    prev = line
  }
  const edges = cut.edges.map((l): Block => ({ kind: 'para', text: l.text }))
  return withEdges(
    blocks.map(({ text, size }): Block => {
      const level = big.indexOf(size) + 1
      return level > 0 && text.length <= HEAD_CHARS_MAX ? { kind: 'head', text, level } : { kind: 'para', text }
    }),
    edges,
  )
}

export async function readPdf(unpdf: Unpdf, bytes: Uint8Array): Promise<Block[]> {
  // 끝 표시가 없으면 받다가 끊긴 파일이다. pdf.js는 이런 파일을 되는 데까지 살려 읽는다
  let tail = ''
  for (const b of bytes.subarray(-4096)) tail += String.fromCharCode(b)
  if (!tail.includes('%%EOF')) throw new ReadError('kind')

  let outerMap = false
  class NoOuterFiles {
    fetch = async ({ kind }: { kind: string }): Promise<Uint8Array> => {
      if (kind === 'cMapUrl') outerMap = true
      throw new Error('파일 밖의 글자표는 쓰지 않는다')
    }
  }
  const pages: Line[][] = []
  let chars = 0
  let garbled = false
  try {
    const pdf = await unpdf.getDocumentProxy(bytes.slice(), {
      verbosity: 0,
      disableFontFace: true,
      useSystemFonts: false,
      useWasm: false,
      useWorkerFetch: false,
      stopAtErrors: true,
      BinaryDataFactory: NoOuterFiles,
    })
    try {
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i)
        const { items } = await page.getTextContent()
        const pieces = items.flatMap((item): Piece[] =>
          'str' in item
            ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, size: Math.round(Math.hypot(item.transform[2], item.transform[3]) * 2) / 2 }]
            : [],
        )
        const lines = linesOf(pieces, i - 1)
        const text = lines.map((l) => l.text).join('\n')
        const count = solid(text).length
        chars += count
        if (unreadable(text) > count * UNREADABLE_MAX) garbled = true
        pages.push(lines)
        page.cleanup()
        if (outerMap) break
      }
    } finally {
      await pdf.loadingTask.destroy()
    }
  } catch (e) {
    if (outerMap) throw new ReadError('font')
    throw new ReadError((e as { name?: string } | null)?.name === 'PasswordException' ? 'locked' : 'kind')
  }
  if (outerMap || garbled) throw new ReadError('font')
  if (chars < pages.length * PAGE_CHARS_MIN) throw new ReadError('picture')
  return blocksOf(pages)
}
