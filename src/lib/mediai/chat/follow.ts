import { readDx } from '@/components/mediai/dx/read'
import { findDays } from '@/lib/mediai/numbers/days'
import { nounsOf } from '@/lib/mediai/item'
import { EVERY, fits, HOW_MANY, OURS, wholeNames, WHATS, type Known } from '@/lib/mediai/numbers/read'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import type { Frame } from './types'

// 코드가 앞 질문에 잇기 · 초성 때 (specs/mediai-chat design.md 4-1절). 순수 함수이고 AI를 부르지 않는다.
// 남은 말이 한 종류(때 · 병원 · 숫자 이름 · 처방 · 가격 항목 · 개수)뿐일 때만 잇고, 아니면 null이다(AC-13902.8 · AC-13902.9)

/** read = 지금 읽기 코드로 다시 읽을 글 · server = AI 컴퓨터로 보낼 글(가격 · 계산) */
export type Followed = { text: string; kind: 'read' | 'server' }

// ── 이어 묻기 모양 ─────────────────────────────────────

const LEAD = /^(?:그럼|그러면|그건|그거|거기서)(?:[\s,]+|$)/
const ASK_TAIL = /\s*(?:좀\s?)?알려\s?(?:줘|주세요|줄래)요?$/
/** 따로 선 낱말일 때만 걷는 움직임 말(mediai-chat-2 AC-16701.6). `주사면` · `검사면`의 사면은 아니다 */
const TAKES_APART = ['맞으면', '사면', '떼면', '뽑으면', '끊으면']
/** 가장 긴 것부터 */
const IF_TAIL = new RegExp(`(?:(?<=^|\\s)(?:${TAKES_APART.join('|')})|받으면|하면|이면|면)$`)
const ALSO_TAIL = /(?:도요|도)$/
const TOPIC_TAIL = /(?:은|는)$/
const LOOKS = /^(.*?)(?:받으면|하면|이면|면|도요|도|은|는)\s*[?？]$/

/** 앞뒤의 이어 묻기 말을 걷은 것. shaped = 이어 묻기 말이 있었음 · also = `도`로 붙였음 · whole = `이면`이 아닌 `…면` 끝말을 걷기 전 글 */
type Stripped = { rest: string; shaped: boolean; also: boolean; cut: string; whole: string }

function strip(said: string): Stripped {
  let text = said.normalize('NFKC').trim()
  let shaped = LEAD.test(text)
  text = text.replace(LEAD, '').replace(/[\s?？!.~,]+$/, '')
  if (ASK_TAIL.test(text)) {
    shaped = true
    text = text.replace(ASK_TAIL, '')
  }
  for (const [tail, also] of [[IF_TAIL, false], [ALSO_TAIL, true], [TOPIC_TAIL, false]] as const) {
    const m = tail.exec(text)
    if (m !== null && m.index > 0) return { rest: text.slice(0, m.index).trim(), shaped: true, also, cut: m[0], whole: tail === IF_TAIL && m[0] !== '이면' ? text : '' }
  }
  // '어제요'의 요는 이어 묻기 말이 아니다
  return { rest: text.replace(/(?<=.)요$/, '').trim(), shaped, also: false, cut: '', whole: '' }
}

/**
 * 이어 묻기 모양(AC-13904.7): `그럼` · `그러면` · `그건` · `그거` · `거기서`로 시작하거나,
 * `은?` · `는?` · `도?` · `도요?` · `이면?` · `면?` · `받으면?` · `하면?`으로 끝나고 그 끝말을 걷은 말이 두 마디 이하
 */
export function looksFollow(said: string): boolean {
  const text = said.normalize('NFKC').trim()
  if (LEAD.test(text)) return true
  const words = LOOKS.exec(text)?.[1]?.trim()
  return words !== undefined && words !== '' && words.split(/\s+/).length <= 2
}

// ── 때 ────────────────────────────────────────────────

/** findDays가 가린 때 글의 자리 */
function timeSpans(text: string, today: string): { base: string; spans: [number, number][] } {
  const found = findDays(text, today)
  const spans: [number, number][] = []
  for (let i = 0; i < found.rest.length; i++) {
    if (found.rest[i] !== '|' || found.text[i] === '|') continue
    const last = spans.at(-1)
    if (last !== undefined && found.text.slice(last[1], i).trim() === '') last[1] = i + 1
    else spans.push([i, i + 1])
  }
  return { base: found.text, spans }
}

/** 남은 말이 모두 때인가 */
function isTime(rest: string, today: string): boolean {
  const found = findDays(rest, today)
  return found.days !== null && found.rest.replace(/[|\s]/g, '') === ''
}

/** 앞 글의 때를 새 때로 바꾼다. 때가 없으면 앞에 붙인다 */
function withTime(text: string, time: string, today: string): string {
  const { base, spans } = timeSpans(text, today)
  if (spans.length === 0) return `${time} ${text}`
  return `${base.slice(0, spans[0]![0])}${time}${base.slice(spans.at(-1)![1])}`
}

// ── 병원 ──────────────────────────────────────────────

const LINK = /(?:이랑|랑|하고|와|과|,)$/
/** 병원 이름을 빼고 남은 잇는 말 · 조사만의 낱말 */
const BARE_LINK = /^(?:은|는|이|가|이랑|랑|하고|와|과|및|[,·&+])$/
/** 받침이 있으면 이랑, 없으면 랑 */
const and = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return code >= 0 && code < 11172 && code % 28 !== 0 ? '이랑' : '랑'
}
const fitsAny = (hospitals: readonly AskHospital[], word: string) => word !== '' && hospitals.some((hospital) => fits(hospital, word))

/** 병원 범위 말(전체 병원 · 각 병원 · 병원별 · 우리 병원 · 본원)의 자리. 숫자 읽기 코드가 병원으로 읽는 말이다 */
function scopeSpans(text: string): [number, number][] {
  return [EVERY, OURS]
    .flatMap((words) => [...text.matchAll(new RegExp(words.source, 'g'))].map((m): [number, number] => [m.index, m.index + m[0].length]))
    .sort((a, b) => a[0] - b[0])
    .filter(([at], i, all) => i === 0 || at >= all[i - 1]![1])
}

/** 병원 이름 · 범위 말의 자리(뒤에서부터) */
const hospitalSpans = (text: string, hospitals: readonly AskHospital[]): [number, number][] =>
  [...wholeNames(hospitals, text).map(({ at, end }): [number, number] => [at, end]), ...scopeSpans(text)].sort((a, b) => b[0] - a[0])

/** 남은 말이 모두 아는 병원 이름 · 범위 말인가 */
function isHospital(rest: string, hospitals: readonly AskHospital[]): boolean {
  const masked = hospitalSpans(rest, hospitals).reduce((text, [at, end]) => text.slice(0, at) + ' '.repeat(end - at) + text.slice(end), rest)
  const words = masked.split(/\s+/).filter((word) => word !== '')
  return masked.trim() === '' ? rest.trim() !== '' : words.length === 1 && fitsAny(hospitals, words[0]!)
}

/** 앞 글의 병원 이름을 바꾸거나(also면 이어 붙이고) 없으면 앞에 붙인다 */
function withHospital(text: string, name: string, hospitals: readonly AskHospital[], also: boolean): string {
  const names: string[] = []
  let rest = text
  for (const [at, end] of hospitalSpans(text, hospitals)) {
    names.unshift(text.slice(at, end).trim())
    rest = rest.slice(0, at) + rest.slice(end)
  }
  const kept = rest.split(/\s+/).filter((word) => {
    const bare = word.replace(LINK, '')
    if (word === '' || BARE_LINK.test(word)) return false
    if (!fitsAny(hospitals, bare)) return true
    names.push(bare)
    return false
  })
  const named = also ? [...names.map((one) => one.replace(LINK, '')), name] : [name]
  const joined = named.map((one, i) => (i < named.length - 1 ? `${one}${and(one)}` : one)).join(' ')
  return `${joined} ${kept.join(' ')}`.trim()
}

// ── 숫자 이름 ─────────────────────────────────────────

const metricSpans = (text: string): [number, number][] =>
  WHATS.flatMap(([, words]) => [...text.matchAll(words)].map((m): [number, number] => [m.index, m.index + m[0].length]))
    .sort((a, b) => a[0] - b[0])
    .filter(([at], i, all) => i === 0 || at >= all[i - 1]![1])

/** 남은 말이 모두 숫자 이름인가(신환 · 재진 · 매출 …) */
function isMetric(rest: string): boolean {
  const spans = metricSpans(rest)
  if (spans.length === 0) return false
  const left = spans.reduceRight((text, [at, end]) => text.slice(0, at) + text.slice(end), rest)
  return left.replace(/이랑|랑|하고|와|과|[\s,]/g, '') === ''
}

/**
 * 앞 숫자 질문에서 병원 · 때 · 숫자 이름만 남기고 숫자를 바꾸거나(also면 더한다) 다시 짓는다.
 * '이번달 매출 얼마야'의 묻는 말을 남기면 '이번달 신환 얼마야'처럼 읽히지 않는 글이 되므로 묻는 말은 버린다
 */
function withMetric(text: string, metric: string, today: string, hospitals: readonly AskHospital[], also: boolean): string {
  const { base, spans: times } = timeSpans(text, today)
  const metrics = metricSpans(base)
  // 병원 이름 · 범위 말은 붙은 잇는 말(이랑 · 하고)까지 남긴다: '우리 병원이랑 다라'
  const toWordEnd = ([at, end]: [number, number]): [number, number] => [at, end + (/^\S*/.exec(base.slice(end))?.[0].length ?? 0)]
  const named = hospitalSpans(base, hospitals).map(toWordEnd)
  for (const m of base.matchAll(/\S+/g)) {
    const bare = m[0].replace(LINK, '')
    if (fitsAny(hospitals, bare) && !named.some(([at, end]) => at <= m.index && m.index < end)) named.push([m.index, m.index + m[0].length])
  }
  const parts = [...times.map((span) => ({ span, kind: 'time' })), ...named.map((span) => ({ span, kind: 'hospital' })), ...metrics.map((span) => ({ span, kind: 'metric' }))]
    .sort((a, b) => a.span[0] - b.span[0])
  const words: string[] = []
  // 숫자 이름 자리는 앞 빈칸까지 잡힐 수 있다('그저께 매출'의 ' 매출')
  const said = metrics.map(([at, end]) => base.slice(at, end).trim())
  const next = also ? [...said, metric] : [metric]
  let put = false
  for (const { span, kind } of parts) {
    if (kind !== 'metric') {
      words.push(base.slice(...span).trim())
      continue
    }
    if (put) continue
    put = true
    words.push(next.map((one, i) => (i < next.length - 1 ? `${one}${and(one)}` : one)).join(' '))
  }
  if (!put) words.push(metric)
  return words.join(' ')
}

// ── 가격 · 개수 ───────────────────────────────────────

const NATIVE = '열두|스무|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열'
/** 세는 개수. 분 · 시간 · 개월 같은 길이 · 때는 개수가 아니다 */
const COUNT = new RegExp(`(?<![\\d가-힣])(?:\\d+|${NATIVE})\\s?(?:회|번(?!째)|차례|장|개(?!월)|곳|부위|군데|통|부|매)(?![가-힣]*째)`)
/** 묻는 말 · 움직임 말이 든 남은 말은 이름이 아니다 */
const NOT_NAME = /뭐|무엇|어디|언제|왜|어떻|어떡|누가|누구|몇|[다요까죠야니냐지]$/

const PRICE_END =
  /^(.*?)\s*(?:얼마|가격|비용|값)(?:은|는|이|가)?\s?(?:이에요|예요|에요|인가요|일까요|이야|야|이죠|죠|지|임|요|정도|나\s?(?:해요?|하나요|돼요?))?\s*[?？!.~]*$/

/** 가격 질문에서 가격 말 앞의 항목(`도수 40분 얼마` → `도수 40분`). 답 글은 보지 않는다 */
export function priceItem(question: string): string | null {
  const m = PRICE_END.exec(question.normalize('NFKC').trim())
  if (m === null) return null
  const item = m[1]!.replace(/(?<=\S)(?:은|는)$/, '').replace(/\s+\S+(?:으면|면)$/, '').trim()
  return item === '' ? null : item
}

/** 글 끝의 값 말(얼마예요 · 가격 …)을 뗀 글(mediai-chat-2 AC-16704.1). `…면` 낱말은 그대로 둔다. 값 말이 끝에 없거나 남는 글이 없으면 null */
export function withoutPrice(question: string): string | null {
  const rest = PRICE_END.exec(question.normalize('NFKC').trim())?.[1]?.trim() ?? ''
  return rest === '' ? null : rest
}

function followPrice(rest: string, shaped: boolean, priced: string, today: string, cut: string, whole: string): Followed | null {
  const count = COUNT.exec(rest)
  if (count !== null) {
    // 새 개수가 오면 앞 항목의 개수는 뺀다(`도수 40분 5번` 뒤 `10번 받으면?` → `도수 40분 10번`)
    const item = priced.replace(new RegExp(COUNT.source, 'g'), ' ').replace(/\s+/g, ' ').trim() || priced
    const other = (rest.slice(0, count.index) + rest.slice(count.index + count[0].length)).trim()
    // 새 움직임 말은 친 말 그대로, 그 밖은 `받으면`(mediai-chat-2 AC-16701.6)
    if (other === '') return { text: `${item} ${count[0]} ${TAKES_APART.includes(cut) ? cut : '받으면'} 얼마`, kind: 'server' }
    // 다른 말이 있으면 `…면` 끝말을 잘라 내지 않는다(`3번 못 받으면?`이 `3번 못 얼마`가 되지 않게, AC-16701.7)
    return other.split(/\s+/).length <= 1 && !NOT_NAME.test(other) ? { text: `${item} ${whole || rest} 얼마`, kind: 'server' } : null
  }
  if (!shaped || rest.split(/\s+/).length > 3 || NOT_NAME.test(rest)) return null
  // 항목 이름이 없는 조건 · 때 · 일(60분 · 토요일 · 야간 · 재발급 · 지난달)만 적은 글은 앞 항목을 빼게 되므로 잇지 않는다
  if (nounsOf(rest).length === 0 || isTime(rest, today)) return null
  return { text: `${rest} 얼마`, kind: 'server' }
}

// ── 잇기 ──────────────────────────────────────────────

/** 앞 질문의 뼈대에 짧은 글을 이어 온전한 질문을 만든다. 이을 수 없으면 null */
export function followUp(said: string, last: Frame | null, known: Known): Followed | null {
  if (last === null || last.kind === 'manual') return null
  const { rest, shaped, also, cut, whole } = strip(said)
  if (rest === '') return null
  const { today, hospitals } = known
  const read = (text: string): Followed => ({ text, kind: 'read' })

  switch (last.kind) {
    case 'numbers':
    case 'stats': {
      if (isTime(rest, today)) return read(withTime(last.text, rest, today))
      if (isHospital(rest, hospitals)) return read(withHospital(last.text, rest, hospitals, also))
      if (last.kind === 'numbers' && isMetric(rest)) return read(withMetric(last.text, rest, today, hospitals, also))
      // '포도'처럼 끝 글자가 이어 묻기 말과 같은 이름
      if (also && isHospital(rest + cut, hospitals)) return read(withHospital(last.text, rest + cut, hospitals, false))
      return null
    }
    case 'pending':
      if (last.why === 'when' && isTime(rest, today)) return read(`${rest} ${last.text}`)
      if (last.why === 'which' && isHospital(rest, hospitals)) return read(`${rest} ${last.text}`)
      return null
    case 'dx': {
      if (!shaped || rest.split(/\s+/).length > 3) return null
      const text = `${rest} 상병 뭐 있어야 해`
      return readDx(text)?.kind === 'dx' ? read(text) : null
    }
    case 'price':
      // 숫자 이름(신환 · 매출 …)이나 병원 이름이 든 말은 앞 가격 항목으로 바꾸지 않는다(이미 정한 것 5, AC-13909.1)
      if (metricSpans(rest).length > 0 || hospitalSpans(rest, hospitals).length > 0 || isHospital(rest, hospitals)) return null
      return followPrice(rest, shaped, last.item, today, cut, whole)
  }
}

// ── 초성 때 ───────────────────────────────────────────

const SPELLED: Record<string, string> = { ㅈㄴㄷ: '지난달', ㅇㅈ: '어제', ㅇㄴ: '오늘', ㄱㅈ: '그저께' }
const SPELLED_AT = /(?<![ㄱ-ㅎㅏ-ㅣ])(ㅈㄴㄷ|ㅇㅈ|ㅇㄴ|ㄱㅈ)(?![ㄱ-ㅎㅏ-ㅣ])(?=([가-힣\d]?))/g

/** 초성으로 적은 때(ㅇㅈ · ㅇㄴ · ㄱㅈ · ㅈㄴㄷ)를 숫자 말이 함께 있을 때만 바꾼다(AC-13903.2) */
export function spellTimes(said: string): string {
  const numbersWord = WHATS.some(([, words]) => new RegExp(words.source).test(said)) || new RegExp(HOW_MANY.source).test(said)
  if (!numbersWord) return said
  return said.replace(SPELLED_AT, (_, spelled: string, after: string) => `${SPELLED[spelled]}${after === '' ? '' : ' '}`)
}
