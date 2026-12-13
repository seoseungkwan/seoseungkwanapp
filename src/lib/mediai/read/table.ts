import { clean, ReadError, type Block } from './types'

// 표 → 줄마다 글 한 줄(specs/mediai AC-13002.2). 줄 하나만 떼어 읽어도 뜻이 통하게 `머리글: 값`으로 쓴다.
// 워드 · 한글 · 엑셀이 같이 쓴다

/** 표 칸. look은 바탕색처럼 칸의 생김새(없으면 빈 글), head는 문서가 '제목 칸'이라고 적어 둔 칸 */
export type GridCell = { row: number; col: number; rows: number; cols: number; blocks: readonly Block[]; head?: boolean; look?: string }
type Filled = Omit<GridCell, 'blocks'> & { text: string }

// 합친 칸이 덮는 줄을 모두 펼친 칸 수(터무니없이 큰 표를 막는다)
const SPREAD_MAX = 2_000_000
/** 여러 줄에 걸친 칸의 글은 이보다 짧을 때만 덮는 줄마다 되풀이한다 */
const REPEAT_MAX = 60
const HEAD_MAX = 30
const HEAD_ROWS_MAX = 3

// 두 칸 표는 '이름 | 값'일 때가 많다. 둘째 칸이 이런 말로 끝나면 머리 줄로 본다
const HEAD_WORD =
  /(내용|설명|방법|대처|조치|처리|답|답변|비고|참고|이름|명|시간|기간|날짜|일자|요일|금액|가격|비용|수가|횟수|개수|수량|용량|단위|번호|전화|연락처|내선|담당|담당자|부서|위치|자리|장소|대상|기준|조건|종류|구분|항목|분류|상태|여부|순서|단계|절차|예시|코드)$/
// 머리글이 아니라 값인 글: 시각 · 전화 · 금액 · 양
const VALUE = /\d\s*[:,.~-]\s*\d|^\d+\s*(원|만\s*원|천\s*원|분|%|mg|cc|ml)?$/i
const YEAR = /^(19|20)\d\d$/
// 때 · 횟수 · 양의 범위를 적은 열 이름('2026년 1 ~ 6월' · '10 ~ 20회')과 그 아래의 금액
const SPAN = /\d\s*[~∼–-]\s*\d+\s*(?:년|월|일|회|번|분|시간|주|개|명|세|살|장|층|박|단계|km|kg|cm|cc|ml|mg|샷|부위)/i
const AMOUNT = /^(?:약\s?)?\d{1,3}(?:,\d{3})+(?:\s?원)?$|^\d[\d,.]*\s?[십백천만]*\s?원$/

/** 칸 속 조각들 → 글 한 줄. 표 안의 표는 줄마다 괄호로 묶는다 */
export const flat = (blocks: readonly Block[]): string =>
  clean(blocks.map((b) => (b.kind === 'row' ? `(${clean(b.text)})` : clean(b.text))).filter((t) => t !== '' && t !== '()').join(' '))

const unique = (texts: readonly string[]) => [...new Set(texts.filter((t) => t !== ''))]
const most = (values: Iterable<number>) => {
  let max = 0
  for (const v of values) if (v > max) max = v
  return max
}

/** 머리 줄인지 본다. first · next는 첫 줄과 그다음 채운 줄의 칸 */
function isHead(first: readonly Filled[], next: readonly Filled[], firstIsHead: boolean): boolean {
  if (next.length === 0) return false
  if (first.every((c) => c.head)) return true
  // 첫 줄 칸이 아래로 이어질 때는, 옆 칸이 그 아래에서 갈라져야 두 줄짜리 머리다('요일 | 평일' 아래 '오전 | 오후').
  // 갈라지지 않으면 '월요일 | 오전 | 오후'처럼 왼쪽에 이름을 묶어 둔 값이다
  const tall = most(first.map((c) => c.rows))
  if (tall > 1 && !first.some((c) => c.cols > 1 && c.rows < tall)) return false
  const texts = first.map((c) => c.text)
  const below = first.map((c) => next.find((n) => n.col <= c.col && c.col < n.col + n.cols))
  if (texts.some((t, i) => VALUE.test(t) && !YEAR.test(t) && !(SPAN.test(t) && AMOUNT.test(below[i]?.text ?? '')))) return false
  if (firstIsHead) return true
  // 맨 왼쪽 칸은 비어 있어도 된다
  if (texts.some((t, i) => (t === '' && i > 0) || t.length > HEAD_MAX || /[.。?!]$/.test(t)) || unique(texts).length < 2) return false
  const under = below.map((c) => c?.look ?? '')
  const looks = first.map((c) => c.look ?? '')
  if (looks.every((look, i) => look !== '' && look !== under[i])) return true
  // 이름 칸만 칠한 표(아래 줄도 같은 자리가 칠해짐)는 '이름 | 값' 표다
  if (new Set(looks).size > 1 && looks.every((look, i) => look === under[i])) return false
  return first.length > 2 || tall > 1 || HEAD_WORD.test(texts[texts.length - 1])
}

/**
 * 표 하나 → 글 조각. firstIsHead면 첫 채운 줄을 머리 줄로 본다(엑셀).
 * 첫머리의 한 칸짜리 줄(표 이름)은 문단, 그 뒤는 표 줄이다. 한 칸 표와 세로 한 줄기 표는 글 상자로 보고 속 글을 그대로 푼다
 */
export function tableBlocks(cells: readonly GridCell[], { firstIsHead = false } = {}): Block[] {
  const sorted = [...cells].sort((a, b) => a.row - b.row || a.col - b.col)
  if (new Set(sorted.filter((c) => c.blocks.length > 0).map((c) => c.col)).size <= 1) return sorted.flatMap((c) => c.blocks)

  // 줄마다 그 줄을 덮는 칸(왼쪽부터)
  const endRow = most(sorted.map((c) => c.row)) + 1
  const lines = new Map<number, Filled[]>()
  let spread = 0
  for (const { blocks, ...cell } of sorted) {
    const filled: Filled = { ...cell, text: flat(blocks) }
    for (let r = cell.row; r < Math.min(cell.row + Math.max(cell.rows, 1), endRow); r++) {
      if ((spread += 1) > SPREAD_MAX) throw new ReadError('long')
      const line = lines.get(r)
      if (line) line.push(filled)
      else lines.set(r, [filled])
    }
  }
  const rows = [...lines.entries()]
    .sort(([a], [b]) => a - b)
    .map(([row, line]) => ({ row, line: line.sort((a, b) => a.col - b.col) }))
    .filter(({ line }) => line.some((c) => c.text !== ''))
  /** 그 줄에 쓸 칸: 글이 있고, 윗줄에서 내려온 합친 칸이면 짧은 것만 */
  const shown = ({ row, line }: (typeof rows)[number]) => line.filter((c) => c.text !== '' && (c.row === row || c.text.length <= REPEAT_MAX))

  const out: Block[] = []
  let at = 0
  for (; at < rows.length; at++) {
    const texts = rows[at].line.filter((c) => c.text !== '')
    if (texts.length > 1) break
    out.push({ kind: 'para', text: texts[0].text })
  }
  if (at === rows.length) return out

  // 머리 줄이 여러 줄이면(합친 머리 칸) 같은 열의 머리글을 이어 쓴다
  const first = rows[at]
  const tall = most(first.line.map((c) => c.row + c.rows - first.row))
  const deep = tall <= HEAD_ROWS_MAX && at + tall < rows.length ? tall : 1
  const body = rows.slice(at + deep)
  if (!isHead(first.line, body[0]?.line ?? [], firstIsHead)) {
    for (const line of rows.slice(at)) {
      const texts = shown(line).map((c) => c.text)
      if (texts.length > 0) out.push({ kind: 'row', text: texts.join(' / ') })
    }
    return out
  }

  // 열마다 머리글. 열은 칸이 시작하는 자리만 센다
  const cols = [...new Set(sorted.map((c) => c.col))].sort((a, b) => a - b)
  const order = new Map(cols.map((col, i) => [col, i]))
  const names = cols.map(() => [] as string[])
  const under = (c: Filled, visit: (i: number) => void) => {
    for (let i = order.get(c.col) ?? 0; i < cols.length && cols[i] < c.col + Math.max(c.cols, 1); i++) visit(i)
  }
  for (const cell of new Set(rows.slice(at, at + deep).flatMap((r) => r.line))) under(cell, (i) => names[i].push(cell.text))
  const heads = names.map((n) => unique(n).join(' '))

  const used = new Set<string>()
  const result: Block[] = []
  for (const line of body) {
    const cellsOf = shown(line).map((c) => {
      const over: string[] = []
      under(c, (i) => over.push(heads[i]))
      return { text: c.text, over: unique(over), whole: over.length === cols.length }
    })
    // 쪽마다 되풀이된 머리 줄은 건너뛴다
    if (cellsOf.length === 0 || cellsOf.every((c) => c.over.join('') === c.text)) continue
    const parts = cellsOf.map(({ text, over, whole }) => {
      if (whole || over.length === 0) return text
      over.forEach((name) => used.add(name))
      return `${over.join('·')}: ${text}`
    })
    result.push({ kind: 'row', text: parts.join(', ') })
  }
  // 아무 값에도 붙지 않은 머리글이 있으면 머리 줄을 그대로 남긴다(글을 잃지 않게)
  if (unique(heads).some((name) => !used.has(name))) out.push({ kind: 'row', text: unique(heads).join(' / ') })
  return [...out, ...result]
}
