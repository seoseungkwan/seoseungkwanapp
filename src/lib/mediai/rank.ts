import type { IndexedSection, Section } from '@/types/mediai'
import { grams, sentences } from './text'
import { near } from './vec'

// 질문에 맞는 꼭지 고르기: 뜻 가까움(bge-m3) + 글자 겹침 (spec mediai design.md 5절).
// 아래 값들은 정확도 시험의 '다듬기' 질문으로 정했다(specs/mediai/accuracy.md)

/** AI에게 주는 메뉴얼 글(제목 + 본문) 합. 첫 꼭지는 통째로 주고 넘치는 뒤 꼭지를 뺀다 */
export const FEED_LIMIT = 1000
const FEED_COUNT = 4
const WORDS_COUNT = 3

// 글자 겹침(BM25 꼴)
const FULL = 1.2
const BY_LENGTH = 0.4
const TITLE = 2
/** 메뉴얼 어디에도 없는 글자 묶음은 이만큼만 깎는다(말투 · 오타) */
const UNKNOWN = 0.4
/** AI가 꺼졌을 때 이보다 덜 겹치면 없음 */
const WORDS_FLOOR = 0.14
/** 맨 앞 꼭지의 이만큼도 안 되는 꼭지는 뺀다 */
const WORDS_NEXT = 0.5

// 뜻 가까움: 상관없는 글도 0.45쯤 나와 그 위만 쓴다
const FAR = 0.45
const CLOSE = 0.7
const MEANING = 0.65
/** 이 겹침이면 글자로는 다 맞은 것으로 본다 */
const WORDS_FULL = 0.45
/** 맨 앞 꼭지가 이보다 낮으면 모두 먼 것 */
const FLOOR = 0.15
/** 맨 앞 꼭지의 이만큼이면 통째로 준다 */
const WHOLE = 0.8
/** 그보다 먼 꼭지는 질문과 이만큼 겹치는 줄만 준다. NEXT보다도 멀면 더 많이 겹쳐야 한다 */
const NEXT = 0.55
const LINE = 0.25
const LINE_ALONE = 0.5
/** 가장 가까운 꼭지의 뜻이 이보다 멀면 무엇을 물었는지 또렷하지 않다 */
const SURE = 0.55
/** 이보다 멀면 주지 않는다 */
const STRANGE = 0.3

/** 어느 질문에나 붙는 물음말. 찾을 때는 뺀다 */
const ASKING =
  /그냥|어떻게|어떡해|어케|어떤|어디(?:서|에|다)?|언제(?:까지)?|무엇(?:을|으로)?|무슨|뭐(?:예요|야|가|를)?|뭘(?:로)?|얼마(?:예요|나|야)?|누가|누구|몇|왜|인가요|인지|한가요|하나요|되나요|되요|돼요|될까요|할까요|하죠|되죠|해요|했는데|하는데|있나요|있어요|없나요|없어요|나요|까요|예요|이에요|알려\s?(?:주세요|줘요?)|주세요|줘야|궁금\S*|싶\S*|달래요|달라는데\S*|물어\S*/g

type Doc = { tf: Map<string, number>; size: number }
const docs = new WeakMap<object, Doc>()

function docOf(section: { title: string; body: string }): Doc {
  const known = docs.get(section)
  if (known) return known
  const tf = grams(section.body)
  for (const [gram, n] of grams(section.title)) tf.set(gram, (tf.get(gram) ?? 0) + n * TITLE)
  const doc = { tf, size: [...tf.values()].reduce((a, b) => a + b, 0) }
  docs.set(section, doc)
  return doc
}

type Asked = { gram: string; has: number; rare: number }[]

/** 질문의 글자 묶음과 드문 정도. 드문 말일수록 무겁다 */
function askedOf(question: string, sections: readonly { title: string; body: string }[]): Asked {
  const all = sections.map(docOf)
  return [...grams(question.normalize('NFKC').replace(ASKING, ' ')).keys()].map((gram) => {
    const has = all.filter((d) => d.tf.has(gram)).length
    return { gram, has, rare: Math.log(1 + (all.length - has + 0.5) / (has + 0.5)) }
  })
}

const mostOf = (asked: Asked) => asked.reduce((sum, w) => sum + w.rare * (w.has ? 1 : UNKNOWN), 0)

/** 글자 겹침 차례(겹친 것만). 점수는 0~1 */
export function wordRank(question: string, sections: readonly { id: string; title: string; body: string }[]): { id: string; score: number }[] {
  if (sections.length === 0) return []
  const weights = askedOf(question, sections)
  if (weights.length === 0) return []
  const all = sections.map((s) => ({ id: s.id, ...docOf(s) }))
  const average = all.reduce((sum, d) => sum + d.size, 0) / all.length || 1
  const most = mostOf(weights)
  return all
    .map((d) => {
      const room = FULL * (1 - BY_LENGTH + (BY_LENGTH * d.size) / average)
      const got = weights.reduce((sum, w) => {
        const n = d.tf.get(w.gram) ?? 0
        return n ? sum + (w.rare * n) / (n + room) : sum
      }, 0)
      return { id: d.id, score: Math.min(1, got / most) }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
}

/** AI 컴퓨터가 꺼졌을 때: 글자 겹침만으로 맞는 원문을 3개까지. 겹침이 적으면 빈 목록 */
export function findByWords(question: string, sections: readonly Section[]): Section[] {
  const ranked = wordRank(question, sections)
  const floor = Math.max(WORDS_FLOOR, (ranked[0]?.score ?? 0) * WORDS_NEXT)
  const byId = new Map(sections.map((s) => [s.id, s]))
  return ranked
    .filter((r) => r.score >= floor)
    .slice(0, WORDS_COUNT)
    .map((r) => byId.get(r.id))
    .filter((s) => s !== undefined)
}

const part = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)))

/** 줄마다 질문과 겹치는 몫(0~1) */
function lineShares(asked: Asked, body: string): { text: string; share: number }[] {
  const all = mostOf(asked) || 1
  return sentences(body).map((text) => {
    const has = grams(text)
    return { text, share: asked.reduce((sum, w) => (has.has(w.gram) ? sum + w.rare : sum), 0) / all }
  })
}

/** 뜻 + 글자 점수 차례. 찾기 값이 아직 없는 꼭지는 글자만으로 본다 */
export function rankOf(question: string, qvec: Int8Array | null, sections: readonly IndexedSection[]): { section: IndexedSection; score: number }[] {
  const words = new Map(wordRank(question, sections).map((r) => [r.id, part(r.score, 0, WORDS_FULL)]))
  return sections
    .map((section) => {
      const word = words.get(section.id) ?? 0
      const usable = qvec !== null && section.vec !== null && section.vec.length === qvec.length
      return { section, score: usable ? MEANING * part(near(qvec, section.vec!), FAR, CLOSE) + (1 - MEANING) * word : word }
    })
    .sort((a, b) => b.score - a.score)
}

/** AI에게 줄 꼭지: 뜻 + 글자 차례로 4개 · 1,000자까지. 모두 멀면 빈 목록.
 *  맨 앞과 비슷하게 가까운 꼭지만 통째로 주고, 나머지는 질문과 겹치는 줄만 준다(읽는 시간이 답 시간의 반이 넘는다) */
export function pick(question: string, qvec: Int8Array | null, sections: readonly IndexedSection[]): IndexedSection[] {
  const asked = askedOf(question, sections)
  const scored = rankOf(question, qvec, sections)
  const top = scored[0]?.score ?? 0
  const picked: IndexedSection[] = []
  let size = 0
  for (const { section, score } of top < FLOOR ? [] : scored) {
    if (picked.length === FEED_COUNT) break
    let body = section.body
    if (score < top * WHOLE) {
      const lines = lineShares(asked, section.body).filter((l) => l.share >= (score < top * NEXT ? LINE_ALONE : LINE))
      if (lines.length === 0) continue
      body = lines.map((l) => l.text).join('\n')
    }
    const more = section.title.length + body.length
    if (picked.length > 0 && size + more > FEED_LIMIT) continue
    picked.push(body === section.body ? section : { ...section, body })
    size += more
  }
  if (qvec === null) return picked
  // 뜻이 또렷하게 가까운 꼭지가 없으면 바꿔 말한 질문일 수 있다. 뜻이 가까운 차례로 더 준다
  const byMeaning = sections
    .filter((s) => s.vec !== null && s.vec.length === qvec.length)
    .map((section) => ({ section, close: near(qvec, section.vec!) }))
    .sort((a, b) => b.close - a.close)
  if ((byMeaning[0]?.close ?? 1) >= SURE) return picked
  for (const { section, close } of byMeaning) {
    if (picked.length === FEED_COUNT || close < STRANGE) break
    const more = section.title.length + section.body.length
    if (picked.some((p) => p.id === section.id) || (picked.length > 0 && size + more > FEED_LIMIT)) continue
    picked.push(section)
    size += more
  }
  return picked
}
