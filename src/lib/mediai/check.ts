import type { Cite, IndexedSection } from '@/types/mediai'
import { askedOf, lineShares } from './rank'
import { grams, sentences } from './text'

// AI 답 검사: 메뉴얼에도 질문에도 없는 숫자 찾기 · 근거 문장 고르기 (spec mediai design.md 5절)

// ── 숫자 ─────────────────────────────────────────────

/** 글에 나온 수 하나. values는 같은 수로 볼 값들(오후 6시 = 6 · 18) */
type Mention = { raw: string; values: number[]; soft?: boolean }

const BIG: Record<string, number> = { 십: 10, 백: 100, 천: 1000, 만: 10_000, 억: 100_000_000 }
const DIGIT: Record<string, number> = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 }
const NATIVE: Record<string, number> = {
  한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 열한: 11, 열두: 12, 스무: 20, 서른: 30,
}
const DAYS: Record<string, number[]> = {
  하루: [1], 이틀: [2], 사흘: [3], 나흘: [4], 닷새: [5], 엿새: [6], 열흘: [10], 보름: [15], 일주일: [1, 7],
}
const COUNTER =
  '(?:시간|주일|가지|군데|사람|차례|단계|종류|봉지|방울|명|번|분|시|개|장|달|주|회|살|층|잔|알|병|곳|쪽|건|통|대|칸|줄|배|팀|벌|해|포)'

// 12,500 · 37.5 · 2026.12.13 다음에 만 · 천이 붙을 수 있고, '1만 5천' · '1만2500'처럼 이어진다
const NUMBER = String.raw`\d+(?:,\d{3})*(?:\.\d+)*`
const WITH_UNIT = String.raw`${NUMBER}\s?[십백천만억]+(?:(?:${NUMBER}(?:\s?[십백천만억]+)?)|(?:\s${NUMBER}\s?[십백천만억]+)|(?:\s\d{1,3},\d{3}))*`
const PATTERN = new RegExp(
  [
    String.raw`(?<clock>\d{1,2}:\d{2})`,
    String.raw`(?<half>오전|오후|낮|밤|저녁|새벽)?\s?(?<hour>\d{1,2})\s?시(?!간)(?<thirty>\s?반)?`,
    String.raw`(?<big>${WITH_UNIT})`,
    String.raw`(?<digits>${NUMBER})`,
    String.raw`(?<![가-힣\d])(?<sino>[일이삼사오육칠팔구십백천만억]*[십백천만억])(?=\s?원)`,
    String.raw`(?<![가-힣])(?<days>${Object.keys(DAYS).join('|')})`,
    String.raw`(?<![가-힣])(?<native>${Object.keys(NATIVE).sort((a, b) => b.length - a.length).join('|')})\s?(?<counter>${COUNTER})(?<nativeThirty>\s반)?`,
  ].join('|'),
  'gu',
)

const plainNumber = (text: string) => Number(text.replaceAll(',', ''))
const timesOf = (units: string) => [...units].reduce((n, u) => n * BIG[u], 1)

function bigNumber(text: string): number {
  let total = 0
  for (const [, n, units] of text.matchAll(new RegExp(`(${NUMBER})\\s?([십백천만억]*)`, 'g'))) total += plainNumber(n) * timesOf(units)
  return total
}

/** 삼천 → 3000, 십만 → 100000, 만 → 10000 */
function sinoNumber(text: string): number {
  let total = 0
  let group = 0
  let digit = 0
  for (const letter of text) {
    if (DIGIT[letter]) digit = DIGIT[letter]
    else if (BIG[letter] < 10_000) {
      group += (digit || 1) * BIG[letter]
      digit = 0
    } else {
      total += (group + digit || 1) * BIG[letter]
      group = digit = 0
    }
  }
  return total + group + digit
}

const hours = (h: number, half: string | undefined) => {
  if (h > 12) return [h, h - 12]
  return h < 12 && half && /오후|밤|저녁/.test(half) ? [h, h + 12] : [h]
}

function mentions(text: string): Mention[] {
  const out: Mention[] = []
  for (const found of text.normalize('NFKC').matchAll(PATTERN)) {
    const raw = found[0].trim()
    const g = found.groups ?? {}
    if (g.clock) {
      const [h, m] = g.clock.split(':').map(Number)
      out.push({ raw, values: hours(h, undefined) })
      if (m) out.push({ raw, values: [m] })
    } else if (g.hour) {
      out.push({ raw, values: hours(Number(g.hour), g.half) })
      if (g.thirty) out.push({ raw, values: [30] })
    } else if (g.big) out.push({ raw, values: [bigNumber(g.big)] })
    else if (g.digits) {
      const parts = g.digits.split('.')
      // 2026.12.13은 날짜라 칸마다 본다
      if (parts.length > 2) for (const p of parts) out.push({ raw, values: [plainNumber(p)] })
      else out.push({ raw, values: [plainNumber(g.digits)] })
    } else if (g.sino) out.push({ raw, values: [sinoNumber(g.sino)] })
    else if (g.days) out.push({ raw, values: DAYS[g.days], soft: g.days === '하루' })
    else if (g.native) {
      const n = NATIVE[g.native]
      // '한 번 더' · '한 분'은 수가 아니라 말투일 때가 많다
      out.push({ raw, values: g.counter === '시' ? hours(n, '오후') : [n], soft: n === 1 })
      if (g.nativeThirty) out.push({ raw, values: [30] })
    }
  }
  return out
}

/** 답에 있는데 준 꼭지에도 질문에도 없는 숫자들(답에 쓰인 글 그대로) */
export function strayNumbers(answer: string, question: string, picked: readonly IndexedSection[]): string[] {
  const source = [question, ...picked.flatMap((s) => [s.title, s.body])]
  const known = new Set(source.flatMap((text) => mentions(text).flatMap((m) => m.values)))
  const numbered = answer.replace(/^\s*\d{1,2}[.)]\s/gm, '')
  return mentions(numbered)
    .filter((m) => !m.soft && !m.values.some((v) => known.has(v)))
    .map((m) => m.raw)
}

// ── 근거 ─────────────────────────────────────────────

/** 여러 글에 흔한 글자 묶음일수록 가볍게 재는 저울 */
const weigher = (groups: readonly Map<string, number>[]) => {
  const common = new Map<string, number>()
  for (const group of groups) for (const g of group.keys()) common.set(g, (common.get(g) ?? 0) + 1)
  return (list: Iterable<string>) => [...list].reduce((n, g) => n + 1 / (common.get(g) ?? 1), 0)
}

const QUOTES = 3
/** 문장의 이만큼이 답에 있거나, 답의 이만큼이 그 문장에 있으면 근거 문장이다 */
const QUOTE_FLOOR = 0.4
/** 답에서 첫 꼭지가 못 덮은 몫이 이만큼이고 다른 꼭지가 그 절반을 덮으면 근거가 둘이다 */
const SECOND = 0.3

/** 답과 가장 겹치는 꼭지 1~2개와 그 안의 문장(원문 그대로) */
export function citesOf(answer: string, picked: readonly IndexedSection[]): Cite[] {
  if (picked.length === 0) return []
  const pieces = picked.map((s) => ({ id: s.id, whole: grams(`${s.title}\n${s.body}`), lines: sentences(s.body).map((text) => ({ text, grams: grams(text) })) }))
  // 여러 문장에 흔한 글자 묶음은 가볍게 본다. 꼭지를 고를 때는 여러 꼭지에 흔한 것만 가볍게 본다(표는 줄마다 같은 머리글이 되풀이된다)
  const lineWeigh = weigher(pieces.flatMap((p) => p.lines.map((l) => l.grams)))
  const pageWeigh = weigher(pieces.map((p) => p.whole))
  type Piece = (typeof pieces)[number]

  /** 답 글 하나와 겹치는 문장들, 많이 겹치는 차례 */
  const linesFor = (text: string, piece: Piece) => {
    const wanted = new Set(grams(text).keys())
    return piece.lines
      .map((line, at) => {
        const same = lineWeigh([...line.grams.keys()].filter((g) => wanted.has(g)))
        return { at, text: line.text, score: same ? Math.max(same / lineWeigh(line.grams.keys()), same / lineWeigh(wanted)) : 0 }
      })
      .filter((l) => l.score > 0)
      .sort((a, b) => b.score - a.score)
  }
  const citeOf = (piece: Piece): Cite => {
    const each = sentences(answer).flatMap((s) => linesFor(s, piece).slice(0, 1))
    const whole = linesFor(answer, piece)
    const good = [...each, ...whole].filter((l) => l.score >= QUOTE_FLOOR).sort((a, b) => b.score - a.score)
    const chosen = [...new Map((good.length ? good : whole.slice(0, 1)).map((l) => [l.at, l.text]))].slice(0, QUOTES)
    return { id: piece.id, quotes: chosen.sort(([a], [b]) => a - b).map(([, text]) => text) }
  }
  const best = (left: Set<string>, from: readonly Piece[]) =>
    from.map((piece) => ({ piece, share: pageWeigh([...left].filter((g) => piece.whole.has(g))) / (pageWeigh(left) || 1) })).sort((a, b) => b.share - a.share)[0]

  const asked = new Set(grams(answer).keys())
  const first = best(asked, pieces).piece
  const cites = [citeOf(first)]
  const rest = new Set([...asked].filter((g) => !first.whole.has(g)))
  const others = pieces.filter((p) => p !== first)
  if (others.length > 0 && pageWeigh(rest) >= SECOND * pageWeigh(asked)) {
    const second = best(rest, others)
    if (second.share >= 0.5) cites.push(citeOf(second.piece))
  }
  return cites
}

// ── 표 줄 섞기 ───────────────────────────────────────

type TableRow = { key: Map<string, number>; labels: string[]; values: Set<number> }

/** '머리글: 값, 머리글: 값' 꼴 줄(파일의 표를 이렇게 나눠 둔다) */
function rowOf(line: string): TableRow | null {
  const cells = line.split(/,\s(?=[^:,]{1,30}:\s)/).map((cell) => /^([^:]{1,30}):\s(.+)$/.exec(cell.trim()))
  if (cells.length < 2 || cells.some((c) => c === null)) return null
  return { key: grams(cells[0]![2]), labels: cells.map((c) => c![1].trim()), values: new Set(mentions(line).flatMap((m) => m.values)) }
}

/** 답이 표의 서로 다른 줄에서 온 숫자나 머리글을 한 이야기로 섞었나 */
export function mixedRows(answer: string, question: string, picked: readonly IndexedSection[]): boolean {
  const lines = picked.flatMap((s) => sentences(s.body))
  const rows = lines.map(rowOf).filter((r) => r !== null)
  if (rows.length < 2) return false
  const plain = new Set([question, ...picked.map((s) => s.title), ...lines.filter((l) => !rowOf(l))].flatMap((t) => mentions(t).flatMap((m) => m.values)))
  const asked = mentions(answer).filter((m) => !m.soft && !m.values.some((v) => plain.has(v)))
  if (asked.length === 0) return false
  const has = (row: TableRow, m: Mention) => m.values.some((v) => row.values.has(v))
  // 질문이나 답이 이름을 부른 줄(그 줄 첫 칸에만 있는 글자 묶음)
  const said = new Set(grams(`${question} ${answer}`).keys())
  const often = new Map<string, number>()
  for (const row of rows) for (const g of row.key.keys()) often.set(g, (often.get(g) ?? 0) + 1)
  const named = rows.filter((row) => [...row.key.keys()].some((g) => often.get(g) === 1 && said.has(g)))
  const whole = rows.filter((row) => asked.every((m) => has(row, m)))
  const from = whole.length > 0 ? whole : named
  if (!asked.every((m) => from.some((row) => has(row, m)))) return true
  const allowed = new Set(from.flatMap((row) => row.labels))
  const others = [...new Set(rows.flatMap((row) => row.labels))].filter((label) => !allowed.has(label))
  return others.some((label) => answer.includes(label) && !question.includes(label))
}

// ── 뒤집힌 말 ────────────────────────────────────────

const NOT = /(?:안|못)\s|않|말[고아]|마세|마요|없|금지/

/** 보내 → 보내 · 보낸(다), 빌려주 → 빌려주 · 빌려준(다) · 빌려줘 */
function formsOf(word: string): string[] {
  const last = word.charCodeAt(word.length - 1)
  const head = word.slice(0, -1)
  const open = (last - 0xac00) % 28 === 0
  return [word, ...(open ? [head + String.fromCharCode(last + 4)] : []), ...(word.endsWith('주') ? [`${head}줘`] : [])]
}

/** 원문은 '막아서지 말고'인데 답은 '막아서'라고 한 것처럼, 하지 말라는 일을 하라고 뒤집었나 */
export function flippedNot(answer: string, picked: readonly IndexedSection[]): boolean {
  const source = picked.map((s) => s.body).join('\n')
  const banned = new Set([...source.matchAll(/([가-힣]{2,})지\s(?:말|않|못)/g)].map((m) => m[1]))
  // 그 말 바로 뒤에 '안 · 않 · 말고'가 없으면 하라는 말이다
  const told = (text: string, word: string) => formsOf(word).some((form) => text.split(form).slice(1).some((after) => !NOT.test(after.slice(0, 8))))
  return [...banned].some((word) => !answer.includes(`${word}지`) && told(answer, word) && !told(source, word))
}

// ── 빠뜨린 것 ────────────────────────────────────────

/** 답이 기댄 문장 바로 옆에서 조건 · 기한 · 예외를 잇는 문장 */
const FOLLOWS = /^(?:그래도|그때|둘 다|다만|단,)|면\s/
/** 며칠 안에 하라는 기한은 바로 뒤 문장이면 질문과 겹치지 않아도 잇는다 */
const DEADLINE = /(?:일|주|개월|달|하루|이틀|사흘)\s안에/

const MISSED = 2
/** 답이 문장의 이만큼을 썼거나 답 한 문장의 이만큼이 그 문장에서 왔으면 기댄 문장이다 */
const USED = 0.4
/** 옆 문장은 질문과 이만큼 겹칠 때만 잇는다 */
const BESIDE = 0.12

/** 문장이 맨 앞에서 밝힌 것('도수치료는 …'). 이것이 빠지면 모두에게 맞는 말로 읽힌다 */
const aboutOf = (line: string) => /^([가-힣]{3,})(?:은|는)\s/.exec(line)?.[1] ?? ''

/** 답이 기댄 원문 문장의 숫자나 맨 앞에 밝힌 것을 빠뜨렸거나, 바로 옆의 조건을 빠뜨렸으면 그 원문 문장들(2개까지) */
export function missedLines(answer: string, question: string, picked: readonly IndexedSection[], sections: readonly IndexedSection[]): string[] {
  if (picked.length === 0) return []
  const home = picked.find((s) => s.id === citesOf(answer, picked)[0]?.id)
  if (!home) return []
  const lines = sentences(home.body)
  if (lines.some((l) => rowOf(l))) return []
  const made = lines.map((l) => grams(l))
  const weigh = weigher(made)
  const used = new Set<number>()
  for (const part of sentences(answer).flatMap((s) => s.split(/(?<=[고며서면]),\s/)).map((s) => grams(s))) {
    made.forEach((line, at) => {
      const same = weigh([...line.keys()].filter((g) => part.has(g)))
      if (same >= USED * Math.min(weigh(part.keys()), weigh(line.keys())) && same > 0) used.add(at)
    })
  }
  if (used.size === 0) return []
  const said = mentions(`${question} ${answer}`).flatMap((m) => m.values)
  const told = `${home.title} ${question} ${answer}`
  const dropped = [...used].filter((at) => !told.includes(aboutOf(lines[at])) || mentions(lines[at]).some((m) => !m.soft && !m.values.some((v) => said.includes(v))))
  const near = lineShares(askedOf(question, sections), home.body)
  const next = Math.max(...used) + 1
  const beside = [next, Math.min(...used) - 1].filter(
    (at) => lines[at] !== undefined && ((at === next && DEADLINE.test(lines[at])) || ((FOLLOWS.test(lines[at]) || DEADLINE.test(lines[at])) && near[at].share >= BESIDE)),
  )
  return [...new Set([...dropped, ...beside])].slice(0, MISSED).sort((a, b) => a - b).map((at) => lines[at])
}
