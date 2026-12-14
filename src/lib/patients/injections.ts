import type { InjectionCode, InjectionItem } from '@/types/patients'
import type { RecallRule } from './recall'

// 병원마다 정하는 정기 주사(specs/plan-count design.md 1 · 2) [환자 자료 구역]. 약과 코드, 차트에 적는 이름이 병원마다 다르다.
// 값은 병원 설정(표 injection_settings)이고 환자 값이 아니다. 여기서는 모양 검사와 계산 규칙 만들기만 한다.
// 저장된 값이 틀리면 기본값으로 바꾸지 않고 null이다: 기본 코드로 읽으면 다른 코드로 모은 기록이 PC에서 지워진다(AC-14904.2)

const VERSION = 1
export const INJECTIONS_MAX = 10
export const INJECTION_CODES_MAX = 20
export const INJECTION_WORDS_MAX = 10
export const INJECTION_TEXT_MAX = 20
const CODE_NAME_MAX = 60
const WORD_MIN = 2
const TIMES: Span = [1, 10]
const GAP_DAYS: Span = [1, 60]
const MONTHS: Span = [1, 24]
const DEFAULT_GAP = 7

type Span = readonly [min: number, max: number]

const ID_RE = /^[a-z0-9-]{1,40}$/
export const INJECTION_CODE_RE = /^[0-9A-Z_-]{1,20}$/

/** 저장한 줄이 없을 때(지금까지 쓰던 값) */
export const INJECTION_DEFAULTS: readonly InjectionItem[] = [
  { id: 'cartilage', enabled: true, label: '연골주사', codes: [{ code: 'A49', name: '아라간주' }], words: ['아라간', '아르간'], times: 3, gapDays: DEFAULT_GAP, months: 6 },
  { id: 'vitamin-d', enabled: true, label: '비타민D', codes: [{ code: 'A32', name: '비타민디주' }], words: ['비타민D', '비타민디'], times: 1, gapDays: DEFAULT_GAP, months: 3 },
]

// ── 읽기 · 저장 모양 ─────────────────────────────────────────

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const within = (x: unknown, [min, max]: Span): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max
const isText = (x: unknown, min: number, max: number): x is string => typeof x === 'string' && x === x.trim() && x.length >= min && x.length <= max

const isCode = (x: unknown): x is InjectionCode => isObject(x) && typeof x.code === 'string' && INJECTION_CODE_RE.test(x.code) && isText(x.name, 0, CODE_NAME_MAX)
const isWord = (x: unknown): x is string => isText(x, WORD_MIN, INJECTION_TEXT_MAX)

function readItem(x: unknown): InjectionItem | null {
  if (!isObject(x)) return null
  const { id, enabled, label, codes, words, times, gapDays, months } = x
  if (typeof id !== 'string' || !ID_RE.test(id) || typeof enabled !== 'boolean' || !isText(label, 1, INJECTION_TEXT_MAX)) return null
  if (!Array.isArray(codes) || codes.length < 1 || codes.length > INJECTION_CODES_MAX || !codes.every(isCode)) return null
  if (!Array.isArray(words) || words.length > INJECTION_WORDS_MAX || !words.every(isWord)) return null
  if (!within(times, TIMES) || !within(gapDays, GAP_DAYS) || !within(months, MONTHS)) return null
  return { id, enabled, label, codes: codes.map(({ code, name }) => ({ code, name })), words: [...words], times, gapDays, months }
}

/** 표의 items 칸(줄이 없으면 null) → 정기 주사. 모양이 하나라도 틀리면 null(못 읽음) */
export function readInjections(value: unknown): InjectionItem[] | null {
  if (value === null) return INJECTION_DEFAULTS.map((item) => ({ ...item, codes: item.codes.map((code) => ({ ...code })), words: [...item.words] }))
  if (!isObject(value) || value.v !== VERSION || !Array.isArray(value.items) || value.items.length > INJECTIONS_MAX) return null
  const items = value.items.map(readItem)
  if (!items.every((item): item is InjectionItem => item !== null)) return null
  return new Set(items.map((item) => item.id)).size === items.length ? items : null
}

/** 표의 items 칸에 넣을 값 */
export const injectionsPayload = (items: readonly InjectionItem[]) => ({ v: VERSION, items })

// ── 저장 앞의 검사(화면 글) ────────────────────────────────────

export type InjectionsChecked = { ok: true; items: InjectionItem[] } | { ok: false; /** 고칠 주사의 id */ at: string; text: string }

/** 앞의 것을 남기고 같은 것을 뺀다 */
function unique<T>(list: readonly T[], keyOf: (one: T) => string): T[] {
  const seen = new Set<string>()
  return list.filter((one) => {
    const key = keyOf(one)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function tidy(item: InjectionItem): InjectionItem {
  const codes = item.codes.map(({ code, name }) => ({ code: code.trim().toUpperCase(), name: name.trim().slice(0, CODE_NAME_MAX).trim() }))
  const words = item.words.map((word) => word.trim()).filter(Boolean)
  return {
    ...item,
    label: item.label.trim(),
    codes: unique(codes, ({ code }) => code),
    words: unique(words, (word) => word.toLowerCase()),
    // 한 번 맞는 주사는 화면에 간격 칸이 없다
    gapDays: item.times === 1 && !within(item.gapDays, GAP_DAYS) ? DEFAULT_GAP : item.gapDays,
  }
}

/** [저장] 앞의 검사. 틀린 곳 하나와 쉬운 글, 맞으면 다듬은 값 */
export function checkInjections(input: readonly InjectionItem[]): InjectionsChecked {
  const items = input.map(tidy)
  const codeOwner = new Map<string, string>()
  const labels = new Set<string>()
  for (const [index, item] of items.entries()) {
    const wrong = (text: string): InjectionsChecked => ({ ok: false, at: item.id, text })
    if (index >= INJECTIONS_MAX) return wrong(`주사는 ${INJECTIONS_MAX}개까지 정할 수 있어요.`)
    if (!item.label) return wrong('주사 이름을 적어 주세요.')
    if (item.label.length > INJECTION_TEXT_MAX) return wrong(`주사 이름은 ${INJECTION_TEXT_MAX}자까지예요.`)
    if (labels.has(item.label)) return wrong(`"${item.label}" 이름이 둘이에요. 하나를 바꿔 주세요.`)
    labels.add(item.label)
    if (!item.codes.length) return wrong(`"${item.label}"에 비트 처방코드를 하나 넣어 주세요.`)
    if (item.codes.length > INJECTION_CODES_MAX) return wrong(`"${item.label}"의 코드는 ${INJECTION_CODES_MAX}개까지예요.`)
    for (const { code } of item.codes) {
      if (!INJECTION_CODE_RE.test(code)) return wrong(`"${code}"은 비트 처방코드가 아니에요. 영어와 숫자로 된 코드를 넣어 주세요.`)
      const owner = codeOwner.get(code)
      if (owner !== undefined) return wrong(`${code} 코드는 "${owner}"에 이미 있어요.`)
      codeOwner.set(code, item.label)
    }
    if (item.words.length > INJECTION_WORDS_MAX) return wrong(`차트에 적는 이름은 ${INJECTION_WORDS_MAX}개까지예요.`)
    if (!item.words.every(isWord)) return wrong(`차트에 적는 이름은 두 글자부터 ${INJECTION_TEXT_MAX}자까지예요.`)
    if (!within(item.times, TIMES)) return wrong(`맞는 횟수는 ${TIMES[0]}번부터 ${TIMES[1]}번까지예요.`)
    if (!within(item.gapDays, GAP_DAYS)) return wrong(`간격은 ${GAP_DAYS[0]}일부터 ${GAP_DAYS[1]}일까지예요.`)
    if (!within(item.months, MONTHS)) return wrong(`다시 맞는 때는 ${MONTHS[0]}달부터 ${MONTHS[1]}달까지예요.`)
  }
  return { ok: true, items }
}

/** [다른 주사 더하기]: 빈 주사. id는 이미 있는 inj-번호 다음 */
export function newInjection(items: readonly InjectionItem[]): InjectionItem {
  const last = Math.max(0, ...items.map((item) => Number(/^inj-(\d{1,9})$/.exec(item.id)?.[1] ?? 0)))
  return { id: `inj-${last + 1}`, enabled: true, label: '', codes: [], words: [], times: 1, gapDays: DEFAULT_GAP, months: 3 }
}

// ── 계산 규칙 ──────────────────────────────────────────────

/** 정기 주사 문자 명단의 규칙(recall.ts). 끈 주사도 코드는 모은다 */
export const rulesOf = (items: readonly InjectionItem[]): RecallRule[] =>
  items.map(({ id, enabled, label, codes, times, months }) => ({
    id,
    enabled,
    label,
    codes: codes.map(({ code }) => code.toUpperCase()),
    round: times > 1 ? `${times}차` : '',
    months,
  }))

/** 차트 글에서 찾는 병원 낱말. inject: 이 말이 있으면 주사 예정(없으면 null), names: 주사마다 그 이름(같은 주사인지 볼 때), rounds: 'OO 1차' 뒤 다음 회차 */
export type ChartWords = { inject: RegExp | null; names: readonly RegExp[]; rounds: readonly { re: RegExp; times: number; gapDays: number }[] }

/** 정한 것이 없을 때: 원본(followup.ts)이 읽던 아라간 1·2차뿐 */
export const CHART_WORDS_DEFAULT: ChartWords = { inject: null, names: [], rounds: [{ re: /아라간|아르간|artrogen/i, times: 3, gapDays: 7 }] }

// 글자 사이 빈칸은 있어도 된다('비타민 D'). 영어로 시작하거나 끝나는 낱말은 다른 영어에 붙으면 아니다('HA' ≠ 'HAV', '비타민D3'은 맞다)
function wordSource(word: string): string {
  const letters = [...word].filter((letter) => letter.trim()).map((letter) => letter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return `${/^[A-Za-z]/.test(word) ? '(?<![A-Za-z])' : ''}${letters.join('\\s{0,2}')}${/[A-Za-z]$/.test(word) ? '(?![A-Za-z])' : ''}`
}
const anyOf = (words: readonly string[]) => words.map(wordSource).join('|')
// '비타민D3 혈액검사' · '비타민D 낮음' · '비타민D 12.3' · '비타민D 약 처방' · '피검사(비타민D)'는 주사가 아니다.
// '비타민D 맞고 검사' · '콘쥬란, 약 처방' · '콘쥬란 (MRI 결과 보고)' · '콘쥬란 약 2주 뒤' · '콘쥬란 2.5cc'는 주사다: 말이 끊긴 곳(쉼표 · 빗금 · 괄호)까지만 본다
const LAB = '검사|수치|결과|채혈|피검|재검|level|lab'
const NOT_SHOT_WORD = `(?:${LAB}|혈액|부족|결핍|저하|낮[음은아다]|높[음은아다]|정상|(?<!예)약(?!속|\\s{0,2}(?:\\d|한|두|세|네|일주|보름|열흘))|처방|복용|투약|보충|영양제|경구|캡슐)`
const NOT_SHOT_BEFORE = `(?<!(?:${LAB})[\\s:(]{0,3})`
const NOT_SHOT_AFTER = `(?!${[
  `\\d?\\s{0,3}(?:\\(\\d[^()]{0,12}\\))?(?:(?!후|고\\s)[^,/()·;]){0,12}?${NOT_SHOT_WORD}`, // '비타민D (25-OH) 검사'도
  `\\s{0,3}\\(\\s{0,2}${NOT_SHOT_WORD}`,
  `[\\s(]{0,3}\\d{1,3}(?:\\.\\d{1,2}(?!\\d|\\s?(?:cc|ml|mg|g|iu|만|앰플))|\\s?ng)`,
].join('|')})`
// 원본이 '아라간'과 함께 읽던 영어 이름. 화면에는 정한 이름만 보인다
const SAME_DRUG: readonly (readonly [RegExp, string])[] = [[/아라간|아르간/, 'artrogen']]
const withSameDrug = (words: readonly string[]) => [...words, ...SAME_DRUG.filter(([re]) => words.some((word) => re.test(word))).map(([, name]) => name)]

/** 켠 주사의 차트 이름으로 만든 낱말 */
export function wordsOf(items: readonly InjectionItem[]): ChartWords {
  const used = items.filter((item) => item.enabled && item.words.length > 0)
  return {
    inject: used.length ? new RegExp(`${NOT_SHOT_BEFORE}(?:${anyOf(used.flatMap((item) => item.words))})${NOT_SHOT_AFTER}`, 'i') : null,
    names: used.map(({ words }) => new RegExp(anyOf(withSameDrug(words)), 'i')),
    rounds: used.filter((item) => item.times > 1).map(({ words, times, gapDays }) => ({ re: new RegExp(anyOf(withSameDrug(words)), 'i'), times, gapDays })),
  }
}
