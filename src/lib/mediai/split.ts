import type { SectionDraft } from '@/types/mediai'
import { ReadError, type Block } from './read/types'
import { CAPTIONS, isCaption } from './text'

// 글 조각 → 꼭지(specs/mediai AC-13002.3 · AC-13002.4, design 4절 '나누기').
// 제목에서 나누고 본문은 500자를 넘지 않게 문장 자리에서 자른다. 원문의 글은 제목이나 본문 어딘가에 모두 남는다

export const SECTIONS_MAX = 1000
export const TITLE_MAX = 120
export const BODY_MAX = 500
const MARKED_MAX = 40
const FIRST_WORDS = 30
const BETWEEN = ' > '

// 번호 붙은 짧은 줄. 이름은 같은 모양끼리 같은 단계로 보려고 붙인다
const MARKS: [kind: string, pattern: RegExp][] = [
  ['1.1', /^\d{1,2}([.-]\d{1,2})+\.?\s+(?=[^\d\s])/],
  ['1.', /^\d{1,2}\.\s*(?=[^\d\s.])/],
  ['1)', /^\d{1,2}\)\s*(?=\S)/],
  ['(1)', /^\(\d{1,2}\)\s*(?=\S)/],
  ['가.', /^[가나다라마바사아자차카타파하]\.\s*(?=\S)/],
  ['가)', /^[가나다라마바사아자차카타파하]\)\s*(?=\S)/],
  ['Ⅰ', /^[Ⅰ-Ⅻ]\s*\.?\s*(?=\S)/],
  ['제1장', /^제\s*\d{1,3}\s*[장편부]/],
  ['제1절', /^제\s*\d{1,3}\s*[절관]/],
  ['제1조', /^제\s*\d{1,3}\s*[조항]/],
  ['■', /^[■□◆◇]\s*(?=\S)/],
  ['▶', /^[▶▷►]\s*(?=\S)/],
  ['[]', /^(\[[^[\]]+\]|【[^【】]+】)/],
  ['<>', /^(<[^<>]+>|〈[^〈〉]+〉|《[^《》]+》)/],
]

/** 번호 붙은 짧은 줄이면 그 번호 모양, 아니면 null */
function markOf({ kind, text }: Block): string | null {
  if (kind !== 'para' || text.length > MARKED_MAX || /[.。]$/.test(text)) return null
  return MARKS.find(([, pattern]) => pattern.test(text))?.[0] ?? null
}

/** 문서의 제목 모양. 모양만 걸린 긴 글이나 문장은 본문이다 */
const isHead = ({ kind, text }: Block) => kind === 'head' && text.length <= TITLE_MAX && !(text.length > MARKED_MAX && /[.。?!]$/.test(text))

/** 글자 수가 max를 넘지 않게 앞을 자른다(두 칸짜리 글자를 반으로 가르지 않는다) */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const end = /[\ud800-\udbff]/.test(text[max - 1]) ? max - 1 : max
  return text.slice(0, end).trimEnd()
}

// 문장 끝 뒤의 빈칸. 숫자 뒤의 점(날짜 · 번호 '1.')과 홀로 선 한 글자 뒤의 점(번호 '가.')은 문장 끝이 아니다
const SENTENCE = /(?<=(?:(?<!\d|(?<!\S)[가-하A-Za-z])\.|[?!。])["'”’)\]]*)\s+/g
/** 문장마다 나눈 글. 이으면 원문과 같다 */
function sentences(text: string): string[] {
  const ends = [...text.matchAll(SENTENCE)].map((m) => m.index + m[0].length)
  return [0, ...ends].map((at, i) => text.slice(at, ends[i] ?? text.length)).filter((t) => t !== '')
}

/** 500자를 넘는 문단 → 문장 묶음. 문장 하나가 넘으면 쉼표나 빈칸에서, 그것도 없으면 글자 사이에서 자른다 */
function pieces(text: string): string[] {
  return sentences(text).flatMap((sentence) => {
    const out: string[] = []
    let rest = sentence
    while (rest.trimEnd().length > BODY_MAX) {
      const front = cut(rest, BODY_MAX + 1)
      const at = Math.max(front.lastIndexOf(', ') + 1, front.lastIndexOf(' '))
      const part = at > BODY_MAX / 2 ? rest.slice(0, at) : cut(rest, BODY_MAX)
      out.push(part)
      rest = rest.slice(part.length)
    }
    return [...out, rest]
  })
}

type Para = { text: string; row: boolean }

/** 문단들 → 500자까지 담은 본문들. 문단은 줄을 바꿔 잇고, 되도록 문단 사이에서 자른다. 표가 나뉘면 표 이름과 단위를 다시 적는다 */
function bodies(paras: readonly Para[]): string[] {
  const out: string[] = []
  let body = ''
  let caption = ''
  const add = (text: string, between: string) => {
    if (body !== '' && body.length + between.length + text.trimEnd().length > BODY_MAX) {
      out.push(body.trim())
      body = caption
      if (caption !== '') between = '\n'
    }
    body += body === '' ? text.trimStart() : `${between}${text}`
  }
  paras.forEach(({ text, row }, at) => {
    if (!row) caption = ''
    else if (!paras[at - 1]?.row) {
      let from = at
      while (from > 0 && at - from < CAPTIONS && !paras[from - 1].row && isCaption(paras[from - 1].text)) from -= 1
      caption = paras.slice(from, at).map((p) => p.text).join('\n')
    }
    const room = BODY_MAX - (caption === '' ? 0 : caption.length + 1)
    if (text.length <= room) add(text, '\n')
    else {
      caption = ''
      pieces(text).forEach((piece, i) => add(piece, i === 0 ? '\n' : ''))
    }
  })
  if (body.trim() !== '') out.push(body.trim())
  return out
}

type Title = { text: string; depth: number; /** 바로 아래에 제 본문이 있다 */ own: boolean; used: boolean }

/** 글 조각을 꼭지로 나눈다. 1,000개를 넘으면 ReadError('long'). docName은 첫 제목 앞 글의 제목으로 쓴다 */
export function splitSections(blocks: readonly Block[], docName: string): SectionDraft[] {
  const sections: SectionDraft[] = []
  const path: Title[] = []
  // 아래에 놓일 제목을 기다리는, 단계를 모르거나 같은 단계여서 길(path)에서 빠진 본문 없는 제목
  let waiting: string[] = []
  // 지금 제목 아래에서 본 번호 모양(앞이 윗단계)
  let marks: string[] = []
  let paras: Para[] = []
  let hasTitle = false

  const flush = () => {
    if (paras.length === 0) return
    // 제 본문이 없던 윗제목은 아래 꼭지마다 앞에 붙인다
    const shown = path.filter((t, i) => i === path.length - 1 || !t.own)
    const name = docName.trim()
    const full = shown.length > 0 ? shown.map((t) => t.text).join(BETWEEN) : hasTitle ? name : ''
    shown.forEach((t) => (t.used = true))
    // 잘린 제목은 온 글을 본문 앞에 남긴다
    const texts = shown.length > 0 && full.length > TITLE_MAX ? [{ text: full, row: false }, ...paras] : paras
    for (const body of bodies(texts)) {
      sections.push({ title: cut(full, TITLE_MAX) || cut(sentences(body)[0].trim(), FIRST_WORDS), body })
      if (sections.length > SECTIONS_MAX) throw new ReadError('long')
    }
    paras = []
  }
  /** depth보다 얕은 제목만 남긴다. 어느 꼭지에도 쓰이지 않은 제목은 다음 제목 앞에 붙도록 남겨 둔다 */
  const climb = (depth: number) => {
    while (path.length > 0 && path[path.length - 1].depth >= depth) {
      const gone = path.pop()!
      if (!gone.used) waiting = [gone.text, ...waiting]
    }
  }
  const enter = (text: string, depth: number, own: boolean) => {
    flush()
    climb(depth)
    path.push({ text: [...waiting, text].join(BETWEEN), depth, own, used: false })
    waiting = []
  }

  // 제목이 하나라도 있는지 먼저 본다(첫 제목 앞 글의 제목이 달라진다)
  const kinds = classify(blocks)
  hasTitle = kinds.some((k) => k.title)
  blocks.forEach((block, i) => {
    const kind = kinds[i]
    if (kind.strong) marks = []
    else if (kind.mark !== null) {
      const at = marks.indexOf(kind.mark)
      marks = at < 0 ? [...marks, kind.mark] : marks.slice(0, at + 1)
    }
    const depth = kind.strong ? levelOf(block) : MARK_DEPTH + marks.length
    if (kind.title) {
      const next = blocks[i + 1]
      enter(block.text, depth, next !== undefined && !kinds[i + 1].title)
      return
    }
    // 차례 목록은 그 번호의 윗제목 본문이다. 아직 글이 없는 제목이 바로 위에 있으면 그 제목의 본문으로 둔다
    const before = kinds[i - 1]
    const goesOn = before !== undefined && !before.title && before.mark === kind.mark
    if ((kind.strong || kind.mark !== null) && !goesOn && path.some((t) => t.depth >= depth)) {
      flush()
      while (path.length > 0 && path[path.length - 1].depth >= depth && path[path.length - 1].used) path.pop()
    }
    paras.push({ text: block.text, row: block.kind === 'row' })
  })
  flush()
  // 맨 끝에 본문 없이 남은 제목은 제목을 본문으로 한 번 더 적는다
  climb(-1)
  if (waiting.length > 0) {
    const text = waiting.join(BETWEEN)
    path.push({ text, depth: 0, own: true, used: true })
    paras = (text.length > TITLE_MAX ? waiting : [text]).map((t) => ({ text: t, row: false }))
    flush()
  }
  return sections
}

const MARK_DEPTH = 100
type Kind = { title: boolean; strong: boolean; mark: string | null }

// 차례를 매기는 번호와 그 값. 이어진 번호인지 보는 데 쓴다
const ORDINALS: Record<string, RegExp> = { '1.': /\d+/, '1)': /\d+/, '(1)': /\d+/, '가.': /[가-하]/, '가)': /[가-하]/ }
const SYLLABLES = '가나다라마바사아자차카타파하'
const ordinalMark = (text: string) => MARKS.find(([mark, pattern]) => mark in ORDINALS && pattern.test(text))?.[0] ?? null
function ordinalOf(mark: string, text: string): number | null {
  const found = ORDINALS[mark]?.exec(text)?.[0]
  if (found === undefined) return null
  return /\d/.test(found) ? Number(found) : SYLLABLES.indexOf(found) + 1
}

/** 문서 제목의 단계. 모르면 가장 위로 본다 */
const levelOf = (block: Block) => block.level ?? 0

/**
 * 조각마다 제목인지 정한다. 번호 줄은 바로 아래에 본문이나 더 낮은 번호 줄이 있을 때만 제목이다:
 * `1. 이름 확인 / 2. 접수증 출력 / 3. 자리 안내`처럼 이어진 목록을 제목으로 보면 글이 다음 꼭지의 제목에 묻힌다.
 * 목록의 끝 줄(앞 번호에 바로 이어지고 다음 번호는 없음)은 아래에 본문이 와도 제목이 아니다.
 * 문서의 개요 번호로 적은 목록도 같다(한글 문서는 차례 목록도 개요 모양으로 적는 일이 많다)
 */
function classify(blocks: readonly Block[]): Kind[] {
  let marks: string[] = []
  const lines = blocks.map((block) => {
    const strong = isHead(block)
    const mark = strong ? ordinalMark(block.text) : markOf(block)
    const n = mark === null ? null : ordinalOf(mark, block.text)
    if (strong) marks = []
    const at = mark === null ? -1 : marks.indexOf(mark)
    if (!strong && mark !== null) marks = at < 0 ? [...marks, mark] : marks.slice(0, at + 1)
    return { strong, mark, deeper: !strong && mark !== null && at < 0, n, level: strong ? levelOf(block) : MARK_DEPTH }
  })
  type Row = (typeof lines)[number]
  const isNext = (a: Row, b: Row | undefined) => b !== undefined && a.n !== null && b.n === a.n + 1 && a.mark === b.mark && a.strong === b.strong && a.level === b.level
  /** 아래에 글을 둔 뒤 같은 단계에서 다음 번호가 이어진다 */
  const goesOn = (i: number) => {
    const line = lines[i]
    let j = i + 1
    if (line.strong) while (j < lines.length && lines[j].level > line.level) j++
    else while (j < lines.length && !lines[j].strong && lines[j].mark !== line.mark) j++
    return isNext(line, lines[j])
  }
  const kinds: Kind[] = []
  lines.forEach((line, i) => {
    const next: Row | undefined = lines[i + 1]
    const inList = i > 0 && !kinds[i - 1].title && isNext(lines[i - 1], line)
    let title: boolean
    if (line.strong) {
      const leads = next?.strong === true && next.level > line.level
      title = !isNext(line, next) && (!inList || leads || goesOn(i))
    } else {
      title = line.mark !== null && next !== undefined && !next.strong && (next.deeper || (next.mark === null && (!inList || goesOn(i))))
    }
    kinds.push({ title, strong: line.strong, mark: line.mark })
  })
  return kinds
}
