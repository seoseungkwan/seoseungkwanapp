import { josa, type JosaPair } from '@/lib/calendar/josa'
import { strayNumbers } from '@/lib/consulting/report'
import { privacyProblem } from '@/lib/worklog/notes'
import type { ReportEvidence, ReportItem } from '@/types/consulting'
import type { PolishedText } from './apply'
import type { Alias, PolishInput, PolishTarget } from './input'
import { LINE_MAX, QUESTION_MAX, QUESTIONS } from './prompt'

// 다듬은 글 검사(spec consulting REQ-13220 AC-13220.3, design.md §14). AI 답은 믿지 않는다: 어긴 줄은 고쳐 쓰지 않고 그 줄만 버리고
// (화면에는 규칙이 쓴 글이 남는다), 모양이 통째로 틀리거나 쓸 줄이 하나도 없으면 null이다. 순수 함수만.
// 숫자는 단위까지 본다: 그 줄의 처음 글과 근거에 있는 '30%' · '1일'만 쓸 수 있다(design §14의 '숫자 글자 금지' 대신 — 글에 숫자가 있어야 읽는다)

export type Polished = { items: PolishedText[]; questions: string[] }

type Fields = Record<string, unknown>
/** 정해진 열쇠가 빠짐없이, 그것만 있는 객체 */
function exactly(value: unknown, keys: readonly string[]): Fields | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const own = Object.keys(value)
  return own.length === keys.length && own.every((key) => keys.includes(key)) ? (value as Fields) : null
}
function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
const isText = (value: unknown): value is string => typeof value === 'string'
const count = (pattern: RegExp, text: string) => text.match(pattern) ?? []

// ── 쓰면 안 되는 글 ───────────────────────────────────────────

const MARKUP = /[<>[\]{}`*#|\\]|&(?:#|lt|gt|amp|quot)|https?:|www\./i
const HIDDEN = /\p{C}/u // 줄바꿈 · 폭 없는 글자 같은 안 보이는 글자
const STIFF = /니다(?![가-힣])/
const PUSH = /할인|무료|이벤트|늘리세요|더 오게|더 받게|위법|불법|합법/
/** 성 + 이름 한두 글자 + 직함. 흔한 낱말과 조사로 끝나는 말('문제는 원장님께')은 이름으로 보지 않는다 */
const PERSON = /(?<![가-힣])([김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추][가-힣]{1,2}) ?(?:원장|부원장|실장|부장|과장|팀장|간호사|선생|씨(?![가-힣]))/g
const NOT_PERSON = /^(?:우리|이번|이런|이후|이미|이제|지금|여러|함께|모두|모든|하나|현재|우선|기존|전체|전담|담당|신규|공동|진료|차례|정말|주로|주요|원장)$|[은는을를에의로게고지요면서히께도만]$/
const ALIAS_LEFT = /(?:원장님|치료|예약 종류) \d+(?![\d,.]*[가-힣%])/
const names = (text: string) => [...text.matchAll(PERSON)].map(([, name]) => name!).filter((name) => !NOT_PERSON.test(name))

/** 이름 번호를 뺀 글에 이름 · 연락처 · 표시 글자 · 딱딱한 말투 · 환자를 끄는 말이 있는가. 처음 글에 있던 말은 괜찮다 */
const dirty = (text: string, original = ''): boolean =>
  MARKUP.test(text) || HIDDEN.test(text) || privacyProblem(text) || names(text).some((name) => !original.includes(name)) || [STIFF, PUSH].some((bad) => bad.test(text) && !bad.test(original))

// ── 숫자 ────────────────────────────────────────────────────

const WITH_UNIT = /\d[\d,]*(?:\.\d+)?\s*(?:%p|%|[가-힣])/g
const ODD_DIGIT = /(?!\d)\p{N}/u // 전각 · 동그라미 숫자
const IN_WORDS = /절반|반토막|갑절|곱절|퍼센트|(?<![가-힣])(?:[한두세네몇]|다섯|여섯|일곱|여덟|아홉|열|스무|수십|수백|수천) ?(?:명|건|곳|배|퍼센트|만 원|억)/g
const tight = (text: string) => text.replace(/[\s,]/g, '')

/** 처음 글과 그 줄의 근거에 없는 숫자 · 단위 · 말로 적은 크기가 있는가 */
function inventsNumber(text: string, item: ReportItem, evidence: readonly ReportEvidence[]): boolean {
  if (ODD_DIGIT.test(text) || strayNumbers({ text, refs: item.refs }, evidence).length > 0) return true
  // 신호 기준 글(note)의 숫자는 이 의원 숫자가 아니라서 빼고 본다. 처음 글에 적혀 있으면 괜찮다
  const known = [item.text, item.sub ?? '', ...evidence.filter((e) => item.refs.includes(e.id)).flatMap((e) => [e.label, e.value])].join(' / ')
  return ([WITH_UNIT, IN_WORDS] as const).some((pattern) => {
    const has = new Set(count(pattern, known).map(tight))
    return count(pattern, text).some((piece) => !has.has(tight(piece)))
  })
}

const UP = /늘|높아|올랐|많아/
const DOWN = /줄|낮아|떨어|내려|적어/
/** 늘었다와 줄었다를 뒤집었는가. 처음 글이 거의 같다고 했으면 어느 쪽도 쓰지 않는다 */
function flips(text: string, original: string): boolean {
  const [up, down] = [UP.test(text), DOWN.test(text)]
  if (UP.test(original) === DOWN.test(original)) return !UP.test(original) && /같아요/.test(original) && (up || down)
  return UP.test(original) ? down && !up : up && !down
}

// ── 이름 되돌리기 ─────────────────────────────────────────────

const PAIRS: Record<string, JosaPair> = { 이: '이/가', 가: '이/가', 은: '은/는', 는: '은/는', 을: '을/를', 를: '을/를', 과: '와/과', 와: '와/과', 로: '로/으로', 으로: '로/으로' }
const JOSA = /^(으로|[이가은는을를과와로])(?![가-힣])/

function restore(text: string, aliases: readonly Alias[]): string {
  return aliases.reduce((out, { token, shown }) => {
    const [head = '', ...rest] = out.split(token)
    return rest.reduce((left, right) => {
      const tail = shown.endsWith('원장님') ? right.replace(/^ ?원장님/, '') : right
      const particle = JOSA.exec(tail)?.[1]
      return left + shown + (particle === undefined ? tail : josa(shown, PAIRS[particle]!) + tail.slice(particle.length))
    }, head)
  }, text)
}

// ── 검사 ────────────────────────────────────────────────────

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()

/** 한 줄: 쓸 글, 그대로면 'same', 어겼으면 null */
function lineOf(raw: unknown, target: PolishTarget, refs: unknown, input: PolishInput, known: ReadonlySet<string>): string | 'same' | null {
  if (!isText(raw) || !Array.isArray(refs) || !refs.every((ref) => isText(ref) && known.has(ref))) return null
  const text = tidy(raw)
  if (text === '') return null
  // 그 줄에 있던 이름 번호만 뺀다 — 다른 번호는 대괄호가 남아 표시 글자로 걸린다
  const bare = target.names.reduce((out, { token }) => out.split(token).join(' '), text)
  const { item } = target
  const original = `${item.text} ${item.sub ?? ''}`
  if (dirty(bare, original) || flips(bare, original) || (ALIAS_LEFT.test(bare) && !ALIAS_LEFT.test(target.original))) return null
  const shown = restore(text, target.names)
  if (shown === target.original) return 'same'
  return [...shown].length > LINE_MAX || inventsNumber(shown, item, input.evidence) ? null : shown
}

function questionsOf(values: readonly unknown[]): string[] {
  const good = values.flatMap((value) => {
    const text = isText(value) ? tidy(value) : ''
    return text.endsWith('?') && [...text].length <= QUESTION_MAX && !/\p{N}/u.test(text) && count(IN_WORDS, text).length === 0 && !dirty(text) ? [text] : []
  })
  return [...new Set(good)].slice(0, QUESTIONS)
}

export function readPolish(answer: string, input: PolishInput): Polished | null {
  const body = exactly(parse(answer), ['items', 'questions'])
  if (body === null || !Array.isArray(body.items) || !Array.isArray(body.questions)) return null
  const known = new Set(input.data.evidence.map((e) => e.id))
  const seen = new Set<string>()
  const items: PolishedText[] = []
  let same = 0
  for (const value of body.items as unknown[]) {
    const one = exactly(value, ['id', 'text', 'refs'])
    const target = one !== null && isText(one.id) && !seen.has(one.id) ? input.lines.get(one.id) : undefined
    if (one === null || target === undefined) continue
    const text = lineOf(one.text, target, one.refs, input, known)
    if (text === null) continue
    seen.add(one.id as string)
    if (text === 'same') same++
    else items.push({ id: target.key, text })
  }
  if (body.items.length > 0 && items.length === 0 && same === 0) return null
  return { items, questions: input.internal ? questionsOf(body.questions as unknown[]) : [] }
}
