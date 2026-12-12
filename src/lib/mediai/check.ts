import type { Cite, IndexedSection } from '@/types/mediai'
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

const QUOTES = 3
/** 문장의 이만큼이 답에 있거나, 답의 이만큼이 그 문장에 있으면 근거 문장이다 */
const QUOTE_FLOOR = 0.4
/** 답에서 첫 꼭지가 못 덮은 몫이 이만큼이고 다른 꼭지가 그 절반을 덮으면 근거가 둘이다 */
const SECOND = 0.3

/** 답과 가장 겹치는 꼭지 1~2개와 그 안의 문장(원문 그대로) */
export function citesOf(answer: string, picked: readonly IndexedSection[]): Cite[] {
  if (picked.length === 0) return []
  const pieces = picked.map((s) => ({ id: s.id, whole: grams(`${s.title}\n${s.body}`), lines: sentences(s.body).map((text) => ({ text, grams: grams(text) })) }))
  // 여러 문장에 흔한 글자 묶음은 가볍게 본다
  const common = new Map<string, number>()
  for (const line of pieces.flatMap((p) => p.lines)) for (const g of line.grams.keys()) common.set(g, (common.get(g) ?? 0) + 1)
  const weigh = (list: Iterable<string>) => [...list].reduce((n, g) => n + 1 / (common.get(g) ?? 1), 0)
  type Piece = (typeof pieces)[number]

  /** 답 글 하나와 겹치는 문장들, 많이 겹치는 차례 */
  const linesFor = (text: string, piece: Piece) => {
    const wanted = new Set(grams(text).keys())
    return piece.lines
      .map((line, at) => {
        const same = weigh([...line.grams.keys()].filter((g) => wanted.has(g)))
        return { at, text: line.text, score: same ? Math.max(same / weigh(line.grams.keys()), same / weigh(wanted)) : 0 }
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
    from.map((piece) => ({ piece, share: weigh([...left].filter((g) => piece.whole.has(g))) / (weigh(left) || 1) })).sort((a, b) => b.share - a.share)[0]

  const asked = new Set(grams(answer).keys())
  const first = best(asked, pieces).piece
  const cites = [citeOf(first)]
  const rest = new Set([...asked].filter((g) => !first.whole.has(g)))
  const others = pieces.filter((p) => p !== first)
  if (others.length > 0 && weigh(rest) >= SECOND * weigh(asked)) {
    const second = best(rest, others)
    if (second.share >= 0.5) cites.push(citeOf(second.piece))
  }
  return cites
}
