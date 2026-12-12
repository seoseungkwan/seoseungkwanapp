// 메뉴얼 파일 읽기의 공통 모양과 글 다듬기(specs/mediai REQ-13002, design 4절, ADR-079).
// 관리자 브라우저 안에서만 돈다. 파일도 글도 밖으로 보내거나 남기지 않는다

/** 글 조각. level은 제목의 단계(0이 가장 크다)이고 모르면 없다 */
export type Block = { kind: 'head' | 'para' | 'row'; text: string; level?: number }

/**
 * 읽지 못한 까닭: kind 모르는 종류 · 깨짐 / locked 암호 / picture 사진 PDF / font 글자를 알 수 없는 PDF /
 * empty 글자 없음 / big 파일이 큼 / long 내용이 많음
 */
export type ReadProblem = 'kind' | 'locked' | 'picture' | 'font' | 'empty' | 'big' | 'long'
export class ReadError extends Error {
  readonly problem: ReadProblem
  constructor(problem: ReadProblem) {
    super(problem)
    this.name = 'ReadError'
    this.problem = problem
  }
}

/** 파일 크기 한도(AC-13002.4) */
export const FILE_MAX = 20 * 1024 * 1024

/** 꼭지 1,000개(제목 120자 + 본문 500자)에 담기지 않을 만큼 긴 글은 나누기 전에 멈춘다 */
const TEXT_MAX = 620_000

/**
 * 글 한 줄 다듬기. 글자는 원문 그대로 두고 DB가 못 담는 글자(제어 글자 · 짝 잃은 글자)와 안 보이는 글자만 뺀다.
 * 기호 글꼴 글자(사용자 영역)는 화면에 네모로 보이므로 점으로 바꾼다
 */
export function clean(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u200b\u2060\ufeff\u00ad]|\p{Cs}/gu, '')
    .replace(/[\ue000-\uf8ff]/g, '•')
    .replace(/\p{Co}/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/\p{Cc}/gu, '')
    .trim()
}

const hasWord = (text: string) => /[\p{L}\p{N}]/u.test(text)

/** 읽은 조각 → 다듬은 조각. 문단 안 줄바꿈은 새 문단으로 나누고, 글자나 숫자가 없는 조각(가름줄 · 빈 줄)은 뺀다 */
export function tidy(blocks: readonly Block[]): Block[] {
  const out: Block[] = []
  let total = 0
  for (const block of blocks) {
    for (const line of block.kind === 'para' ? block.text.split('\n') : [block.text]) {
      const text = clean(line)
      if (!hasWord(text)) continue
      total += text.length
      if (total > TEXT_MAX) throw new ReadError('long')
      out.push({ ...block, text })
    }
  }
  return out
}

export const EDGE_TITLE = '머리말과 꼬리말'
// 쪽 번호만 있던 줄에서 번호가 빠지고 남은 글
const PAGE_WORDS = /쪽|페이지|page|of|[\d\s/\-–—.,()[\]·|~]/gi

/**
 * 머리말 · 꼬리말 · 바탕쪽 글은 본문에 섞지 않고 맨 뒤 꼭지 하나로 한 번씩만 둔다.
 * 본문이 비었으면 두지 않는다(글자 없는 파일로 본다)
 */
export function withEdges(body: readonly Block[], edges: readonly Block[]): Block[] {
  const main = tidy(body)
  const seen = new Set<string>()
  const rest = tidy(edges).filter(({ text }) => {
    if (seen.has(text) || text.replace(PAGE_WORDS, '') === '') return false
    seen.add(text)
    return true
  })
  if (main.length === 0 || rest.length === 0) return main
  return [...main, { kind: 'head', text: EDGE_TITLE, level: 1 }, ...rest.map((b): Block => ({ kind: b.kind === 'row' ? 'row' : 'para', text: b.text }))]
}

/** 저절로 붙는 번호의 모양. 모르는 모양은 숫자로 센다 */
export type CountStyle = 'digit' | 'circle' | 'ROMAN' | 'roman' | 'LATIN' | 'latin' | 'hangul' | 'jamo'

const ROMAN: [number, string][] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
]
function roman(n: number): string {
  let out = ''
  for (const [value, text] of ROMAN) for (; n >= value; n -= value) out += text
  return out
}

function countText(style: CountStyle, n: number): string {
  if (n < 1 || n > 3000) return String(n)
  const turn = (letters: string) => letters[(n - 1) % letters.length]
  switch (style) {
    case 'circle':
      return n <= 20 ? String.fromCharCode(0x245f + n) : String(n)
    case 'ROMAN':
      return roman(n)
    case 'roman':
      return roman(n).toLowerCase()
    case 'LATIN':
      return turn('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    case 'latin':
      return turn('abcdefghijklmnopqrstuvwxyz')
    case 'hangul':
      return turn('가나다라마바사아자차카타파하')
    case 'jamo':
      return turn('ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ')
    default:
      return String(n)
  }
}

/** 번호 모양 한 단계. text의 %1 · ^1은 1단계 번호, ^n은 모든 단계를 점으로 이은 번호 */
export type CountStep = { style: CountStyle; text: string; start: number }

/** 문서 차례대로 부르면 저절로 붙는 번호 글을 준다. 같은 list끼리 이어 세고, 윗단계가 늘면 아랫단계는 처음부터 센다 */
export class Counter {
  private readonly counts = new Map<string, number[]>()

  restart(list: string): void {
    this.counts.delete(list)
  }

  next(list: string, level: number, steps: readonly (CountStep | undefined)[]): string {
    const now = (this.counts.get(list) ?? []).slice(0, level + 1)
    for (let i = 0; i <= level; i++) now[i] ??= (steps[i]?.start ?? 1) - (i === level ? 1 : 0)
    now[level] += 1
    this.counts.set(list, now)
    const part = (i: number) => (now[i] === undefined ? '' : countText(steps[i]?.style ?? 'digit', now[i]))
    return (steps[level]?.text ?? '').replace(/[%^](\d{1,2}|[nN])/g, (_, key: string) =>
      /\d/.test(key) ? part(Number(key) - 1) : `${now.map((_n, i) => part(i)).join('.')}${key === 'N' ? '.' : ''}`,
    )
  }
}

/** 번호 글을 문단 앞에 붙인다. 빈 문단에는 붙이지 않는다 */
export const numbered = (mark: string, text: string): string => (mark.trim() === '' || text.trim() === '' ? text : `${mark.trim()} ${text.trimStart()}`)
