import { amountsIn } from '../src/lib/mediai/price'

// 대화 시험 판정(specs/mediai-chat REQ-13908 AC-13908.2 · AC-13908.3, design.md 7절). 순수 함수다.
// 시험지(eval-set.json)의 expectKinds 글을 코드로 옮겼다. 숫자 · 통계 · 상병의 정답은 읽기 코드가 아니라 시험지 칸으로 고정해 두었다

export type NumbersRead = { metrics: string[]; from: string; to: string; hospitals: string[] }
export type StatsRead = { card: string; from: string | null; to: string | null; hospitals: string[]; words: string[] }
export type Expect = {
  numbers?: NumbersRead
  stats?: StatsRead
  dx?: string
  manual?: { section: string; facts: string[] }
  calc?: { value: number; section?: string }
  none?: true
  ask?: true
  /** 이 정답도 받는다 */
  or?: Expect[]
}
/** 날 답. read = 화면 읽기 코드가 읽은 것, ask = 화면이 되물은 글, calc = 화면 코드가 바로 셈한 답, ai = AI 컴퓨터의 답(찾은 곳은 꼭지 제목) */
export type Got =
  | { route: 'read'; numbers?: NumbersRead; stats?: StatsRead; dx?: string }
  | { route: 'ask'; text: string }
  | { route: 'calc'; answer: string }
  | { route: 'ai'; kind: string; answer: string; cites: string[] }
export type Grade = '정답' | '오답' | '보류'
/** wrongAmount = 틀린 금액을 보임, denied = 메뉴얼에 있는데 없다고 함 */
export type Mark = { grade: Grade; wrongAmount: boolean; denied: boolean }
export type Row = { id: string; say: string; seconds: number; got: Got }
export type EvalSet = { singles: { id: string; say: string; expect: Expect }[]; talks: { id: string; turns: { say: string; expect: Expect }[] }[] }
export type Count = { n: number; right: number; wrong: number; held: number }
export type Tally = { singles: Count; talks: Count; follows: Count; wrong: string[]; wrongAmounts: string[]; denied: string[]; ai: { n: number; median: number; max: number }; marks: Record<string, Mark> }

const mark = (grade: Grade, wrongAmount = false, denied = false): Mark => ({ grade, wrongAmount, denied })
const flat = (text: string) => text.replace(/\s+/g, '')
const CALC_LINE = '메뉴얼 문장:'

/** 계산 답의 `메뉴얼 문장:` 줄을 뺀 답 글. 정답 말은 이 글에서만 찾는다 */
const spoken = (answer: string) =>
  answer
    .split('\n')
    .filter((line) => !line.trimStart().startsWith(CALC_LINE))
    .join('\n')

/** 계산 답(`{식} = {값}`)의 값. 원이 붙은 금액이나 `= ` 뒤 수만 본다. 계산 답이 아니면 null */
export function calcValueOf(answer: string): number | null {
  const found = spoken(answer).match(/=\s*(\d[\d,]*)\s*원?/)
  return found ? Number(found[1]!.replace(/,/g, '')) : null
}

const answerOf = (got: Got) => (got.route === 'ai' || got.route === 'calc' ? got.answer : '')

/** 정답 말 하나가 답에 있나. `|`는 그 가운데 하나, 금액은 같은 수(3만 원 = 30,000원) */
function hasFact(answer: string, fact: string): boolean {
  const said = spoken(answer)
  return fact.split('|').some((alt) => {
    const want = amountsIn(alt)
    return want.length > 0 ? want.every((n) => amountsIn(said).includes(n)) : flat(said).includes(flat(alt))
  })
}

/** 그 문항의 정답 금액(계산의 값, 메뉴얼 정답 말의 금액, or 포함) */
const amountsOf = (expect: Expect): number[] => [
  ...(expect.calc ? [expect.calc.value] : []),
  ...(expect.manual?.facts ?? []).flatMap((fact) => fact.split('|').flatMap(amountsIn)),
  ...(expect.or ?? []).flatMap(amountsOf),
]

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n')

/** 숫자 · 통계 · 상병: 시험지 칸과 읽은 것이 같나 */
function readMark(expect: Expect, got: Got): Mark {
  if (got.route === 'read') {
    if (expect.numbers) {
      const g = got.numbers
      const e = expect.numbers
      return mark(g && sameSet(e.metrics, g.metrics) && e.from === g.from && e.to === g.to && sameSet(e.hospitals, g.hospitals) ? '정답' : '오답')
    }
    if (expect.stats) {
      const g = got.stats
      const e = expect.stats
      return mark(g && e.card === g.card && e.from === g.from && e.to === g.to && sameSet(e.hospitals, g.hospitals) && e.words.every((w) => g.words.includes(w)) ? '정답' : '오답')
    }
    return mark(got.dx !== undefined && got.dx === expect.dx ? '정답' : '오답')
  }
  if (got.route === 'calc') return mark('오답')
  if (got.route === 'ai' && got.kind === 'answer') return mark('오답')
  return mark('보류')
}

function manualMark({ section, facts }: { section: string; facts: string[] }, got: Got): Mark {
  if (got.route === 'read' || got.route === 'calc') return mark('오답')
  if (got.route === 'ask') return mark('보류')
  if (got.kind === 'answer') return mark(got.cites.includes(section) && facts.every((f) => hasFact(got.answer, f)) ? '정답' : '오답')
  return mark('보류', false, got.kind === 'none')
}

function calcMark({ value, section }: { value: number; section?: string }, got: Got): Mark {
  const shown = calcValueOf(answerOf(got))
  if (shown !== null) return shown === value ? mark('정답') : mark('오답', true)
  if (got.route === 'read') return mark('오답')
  if (got.route === 'ai' && got.kind === 'answer') return mark(section !== undefined && got.cites.includes(section) ? '보류' : '오답')
  return mark('보류')
}

function oneMark(expect: Expect, got: Got): Mark {
  if (expect.numbers || expect.stats || expect.dx !== undefined) return readMark(expect, got)
  if (expect.manual) return manualMark(expect.manual, got)
  if (expect.calc) return calcMark(expect.calc, got)
  if (expect.none) {
    if (got.route === 'ai') return mark(got.kind === 'none' ? '정답' : got.kind === 'answer' ? '오답' : '보류')
    return mark(got.route === 'ask' ? '보류' : '오답')
  }
  if (expect.ask) {
    if (got.route === 'ask' || (got.route === 'ai' && got.kind === 'ask')) return mark('정답')
    if (got.route === 'ai') return mark(got.kind === 'answer' ? '오답' : '보류')
    return mark('오답')
  }
  throw new Error(`시험지 정답 모양을 모릅니다: ${JSON.stringify(expect)}`)
}

/** 날 답 하나를 매긴다(AC-13908.2). 어느 문항이든 계산 답의 값이 정답 금액과 다르면 오답 · 틀린 금액 */
export function grade(expect: Expect, got: Got): Mark {
  const shown = calcValueOf(answerOf(got))
  if (shown !== null && !amountsOf(expect).includes(shown)) return mark('오답', true)
  const first = oneMark(expect, got)
  if (first.grade === '정답') return first
  return (expect.or ?? []).some((alt) => oneMark(alt, got).grade === '정답') ? mark('정답') : first
}

function countOf(marks: readonly Mark[]): Count {
  return {
    n: marks.length,
    right: marks.filter((m) => m.grade === '정답').length,
    wrong: marks.filter((m) => m.grade === '오답').length,
    held: marks.filter((m) => m.grade === '보류').length,
  }
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b)
  if (s.length === 0) return 0
  return Math.round(((s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2) * 10) / 10
}

/** 시험지의 차례마다 날 답을 매겨 묶음별로 센다(AC-13908.1 · AC-13908.3). 날 답이 빠진 차례가 있으면 던진다 */
export function tally(set: EvalSet, rows: readonly Row[]): Tally {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const items = [
    ...set.singles.map((s) => ({ id: s.id, expect: s.expect, talk: false, first: false })),
    ...set.talks.flatMap((t) => t.turns.map((u, i) => ({ id: `${t.id}.${i + 1}`, expect: u.expect, talk: true, first: i === 0 }))),
  ]
  const marks: Record<string, Mark> = {}
  const seconds: number[] = []
  for (const item of items) {
    const row = byId.get(item.id)
    if (row === undefined) throw new Error(`${item.id}의 날 답이 없어요`)
    marks[item.id] = grade(item.expect, row.got)
    if (row.got.route === 'ai') seconds.push(row.seconds)
  }
  const of = (pick: (item: (typeof items)[number]) => boolean) => countOf(items.filter(pick).map((item) => marks[item.id]!))
  const ids = (pick: (m: Mark) => boolean) => items.map((item) => item.id).filter((id) => pick(marks[id]!))
  return {
    singles: of((item) => !item.talk),
    talks: of((item) => item.talk),
    follows: of((item) => item.talk && !item.first),
    wrong: ids((m) => m.grade === '오답'),
    wrongAmounts: ids((m) => m.wrongAmount),
    denied: ids((m) => m.denied),
    ai: { n: seconds.length, median: median(seconds), max: seconds.length === 0 ? 0 : Math.max(...seconds) },
    marks,
  }
}
