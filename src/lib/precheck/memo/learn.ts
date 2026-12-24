import { diffDays, isYmd } from '@/lib/analytics/dates'
import { FINGER_RE, REGION, RG_EN, SIDE_STYLES, reEsc } from './chart'
import { FIXED_FALLBACK, SITE_FALLBACK } from './engine'
import { gapOrder, type LineGap } from './lineGap'
import { LEARN_KINDS_MAX, LEARN_MAX, LEARN_WAIT_MAX, PHRASES_MAX_CHARS } from './phrases'
import type { LearnKind, LearnRule, LearnWait, LearnWhen, LineFact, Phrases, PhraseTemplates } from './types'

// 청구 메모 학습(specs/claim-learn design.md 2~5절, specs/claim-memo-tune design.md 4절). 순수 함수만 있다 [환자 자료 구역]
// 학습은 엔진 글(createMemoEngine().fullText) 위에 덧씌운다: 엔진은 바꾸지 않아 학습이 없으면 메모 글은 한 글자도 같다.
// 줄 틀 = 엔진 줄의 좌우·레벨·부위 글자를 {좌우}·{레벨}·{부위}로 바꾼 것. 다음 진료의 엔진 줄이 틀과 줄 전체로 맞으면 그 줄에 학습을 쓴다

export type SlotKey = '좌우' | '레벨' | '부위'
/** 줄에서 잡은 바뀌는 칸 값 */
export type Slots = Partial<Record<SlotKey, string>>
/** 바뀌는 칸으로 알아볼 글자: 좌우 글자·부위 글자와 줄 앞 표시(TPL.mark, 견주기 전에 뗀다) */
export type SlotWords = { side: string[]; site: string[]; mark: string }
/** 학습 문장에 {} 없이 남은 그 칸 글자('글자 그대로' 안내, AC-9301.4) */
export type LiteralSlot = { word: string; slot: SlotKey }
/**
 * 덧씌울 때 보는 그 진료의 값(Worker가 만든다). codes는 그 진료의 모든 처방 코드.
 * facts = 엔진 글의 빈 줄 아닌 줄마다 줄 정보(엔진 lineFacts, when.line 학습이 본다. 없거나 줄 수가 다르면 진료 전체로 본다, claim-memo-tune REQ-9405),
 * today = 오늘(한국 날짜, 있으면 90일 쉬는 학습을 쓰지 않는다, REQ-9406)
 */
export type LearnContext = { codes: ReadonlySet<string>; regions: ReadonlySet<string>; chartText: string; doctors: readonly string[]; words: SlotWords; facts?: readonly LineFact[]; today?: string; lineGap?: LineGap }
/** 엔진 글과 고친 글의 줄 차이 하나. before = 엔진 글에서 그 자리 바로 앞 줄(없으면 '') */
export type LineDiff = { kind: LearnKind; old: string; new: string; before: string }
export type StyleField = 'sideStyle' | 'siteNames' | 'fixedPhrases' | 'levelSep' | 'levelTight'
/** 모든 메모에 해당하는 모양 고침(AC-9303.1). label은 notes '전체에 적용'의 칸 이름, patch는 설정에 얹을 값. at = 목록 칸에서 고친 한 줄(부위 표기는 부위 이름, 고정 문구는 버튼 이름, style-keep AC-20301.6) */
export type StyleChange = { field: StyleField; label: string; from: string; to: string; at?: string; patch: Partial<Phrases> }
/** 보이는 메모 줄 하나(design.md 5-1절): 바탕 엔진 줄(학습이 더한 줄이면 null)과 그 줄을 만든 학습 번호(없으면 null) */
export type LineOrigin = { line: string; engine: string | null; rule: string | null }
/** 저절로 학습이 만든 학습: 번호·만든 날은 화면이 붙인다(saveLearned) */
export type AutoRule = Omit<LearnRule, 'id' | 'made'>
/**
 * 학습하지 않는 까닭(claim-memo-tune design.md 4-1, 이 차례로 처음 걸린 것): hole 빈칸 표시 줄 · space 빈칸 수만 다름 · style 모양 고침 · revert 학습 줄을 엔진 줄로 되돌림 ·
 * value 값(좌우·레벨·부위)만 고침 · many 엔진 줄에 같은 칸 값이 둘 이상 · drug 그 진료 약 이름을 넣음 · personal 개인정보 · empty 줄 틀이 없거나 길이 넘침
 */
export type LearnSkip = 'hole' | 'space' | 'style' | 'revert' | 'value' | 'many' | 'drug' | 'personal' | 'empty'
/**
 * 학습 창·저절로 학습의 줄 하나(design.md 5·5-1절). kind는 만들 학습의 할 일(학습이 더한 줄을 고치면 add), from·to·after는 학습 칸 값
 * (학습하지 않는 줄은 비었을 수 있다. 모양 고침 줄은 [이 학습만]으로 학습할 값이고, 비었으면 [모든 메모에]만 된다, memo-style-line AC-18601.1·.4),
 * skip은 학습하지 않는 까닭, style은 모양 고침, miss는 이 줄 고침으로 잇달아 고침이 느는 학습 번호(claim-memo-tune design.md 4-1, 없으면 null).
 * own은 저절로 학습(autoLines)이 배우지 않은 줄에 글자로 남은 그 환자 값의 칸 종류다(memo-learn-value, 있을 때만).
 * update는 claim-memo-tune부터 늘 null이다(같은 줄 틀 학습 바꾸기는 저장 쪽 승격이 한다). 칸은 학습 창이 아직 읽어 남겨 둔다
 */
export type LearnDraftLine = LineDiff & { from: string; to: string; after: string; update: string | null; skip: LearnSkip | null; style: StyleChange | null; miss?: string | null; own?: SlotKey[] }

// ── 바뀌는 칸 글자 ─────────────

const BASE_SIDES = ['Rt', 'Lt', 'both', 'Both', '우측', '좌측', '양측', 'Right', 'Left']
/** 좌우 표기를 고르지 않았을 때(엔진 styleSides가 바꾸지 않는 글자) */
const PLAIN_SIDES: Record<string, string> = { rt: 'Rt', lt: 'Lt', both: 'both' }

const styleOf = (tpl: PhraseTemplates) => (typeof tpl.sideStyle === 'string' && Object.hasOwn(SIDE_STYLES, tpl.sideStyle) ? tpl.sideStyle : null)
const siteNamesOf = (tpl: PhraseTemplates): Readonly<Record<string, string>> => (tpl.siteNames && typeof tpl.siteNames === 'object' ? tpl.siteNames : SITE_FALLBACK)
const fixedOf = (tpl: PhraseTemplates) => (Array.isArray(tpl.fixedPhrases) ? tpl.fixedPhrases : FIXED_FALLBACK)
/** 부위 글자와 그 부위 키: 병원 부위 영어 표기(없으면 기본)·영어 부위 이름·한글 부위 이름. 한 글자 표기(L·C)는 뺀다 */
const sitePairs = (tpl: PhraseTemplates): [string, string][] =>
  [...Object.entries(siteNamesOf(tpl)), ...Object.entries(RG_EN), ...REGION.map(([key, ko]): [string, string] => [key, ko])]
    .map(([key, word]): [string, string] => [key, String(word ?? '').trim()])
    .filter(([, word]) => word.length >= 2)

/**
 * 바뀌는 칸 글자(design.md 3절). 좌우 = Rt·Lt·both·우측·좌측·양측·Right·Left·Both + 병원 좌우 표기.
 * 부위 = 병원 부위 영어 표기(없으면 기본)·영어 부위 이름·한글 부위 이름. 한 글자 표기(L·C)는 C-arm·레벨 글자와 가를 수 없어 넣지 않는다
 */
export function slotWords(phrases: Phrases): SlotWords {
  const tpl = phrases.TPL
  const style = styleOf(tpl)
  const side = [...new Set([...BASE_SIDES, ...(style ? Object.values(SIDE_STYLES[style]) : [])])]
  const site = [...new Set(sitePairs(tpl).map(([, word]) => word))]
  return { side, site, mark: (tpl.mark == null ? '◈' : String(tpl.mark)).trim() }
}

/** 낱말 앞뒤로 오면 한 낱말로 보는 글자(C-arm의 arm을 부위로 읽지 않게 붙임표도 넣는다) */
const WORD = 'A-Za-z0-9가-힣\\-'
/** 레벨 모양: 척추 글자가 붙었거나(L5·L4,5) 여럿을 나눈 것(4,5)만. 숫자 하나(1회·grade 3)는 레벨이 아니다 */
const LEVEL = '(?<![A-Za-z0-9])(?:[CTLS][ \\t]*\\d+(?:[ \\t]*[,/~-][ \\t]*(?:[CTLS][ \\t]*)?\\d+)*|\\d+(?:[ \\t]*[,/~-][ \\t]*(?:[CTLS][ \\t]*)?\\d+)+)(?![A-Za-z0-9]|\\.\\d)'
const wordsOf = (list: readonly string[]) =>
  list.length ? `(?<![${WORD}])(?:${[...list].sort((a, b) => b.length - a.length).map(reEsc).join('|')})(?![${WORD}])` : '(?!)'
const SLOT_SOURCE: Record<SlotKey, (words: SlotWords) => string> = { 레벨: () => LEVEL, 좌우: (words) => wordsOf(words.side), 부위: (words) => wordsOf(words.site) }
/** 레벨·좌우·부위 글자를 한 번에 찾는다(무리 1 = 레벨, 2 = 좌우, 3 = 부위) */
const scanOf = (words: SlotWords) => new RegExp(`(${LEVEL})|(${wordsOf(words.side)})|(${wordsOf(words.site)})`, 'g')
const slotOf = (level: string | undefined, side: string | undefined): SlotKey => (level !== undefined ? '레벨' : side !== undefined ? '좌우' : '부위')

/** 줄 앞 표시와 앞뒤 빈칸을 뗀 줄 몸과, 뗀 앞부분 */
function splitMark(line: string, mark: string): { prefix: string; body: string } {
  const trimmed = String(line).trim()
  const body = mark && trimmed.startsWith(mark) ? trimmed.slice(mark.length).trimStart() : trimmed
  return { prefix: trimmed.slice(0, trimmed.length - body.length), body }
}

// ── 줄 틀(design.md 3절) ─────────────

/** 줄에서 좌우·레벨·부위 글자를 {좌우}·{레벨}·{부위}로 바꾼 틀. 줄 앞 표시·앞뒤 빈칸은 떼고 빈칸은 하나로 */
export function toPattern(line: string, words: SlotWords): string {
  return splitMark(line, words.mark)
    .body.replace(scanOf(words), (_all, level: string | undefined, side: string | undefined) => `{${slotOf(level, side)}}`)
    .replace(/\s+/g, ' ')
    .trim()
}

type Compiled = { re: RegExp; kinds: SlotKey[] } | null
const compiledCache = new WeakMap<SlotWords, Map<string, Compiled>>()

function compile(pattern: string, words: SlotWords): Compiled {
  let cache = compiledCache.get(words)
  if (!cache) compiledCache.set(words, (cache = new Map()))
  if (cache.has(pattern)) return cache.get(pattern)!
  const body = splitMark(pattern, words.mark).body
  let compiled: Compiled = null
  if (body) {
    const kinds: SlotKey[] = []
    const source = body
      .split(/\{(좌우|레벨|부위)\}/)
      .map((part, index) => {
        if (index % 2 === 0) return part.split(/\s+/).map(reEsc).join('\\s+')
        kinds.push(part as SlotKey)
        return `(${SLOT_SOURCE[part as SlotKey](words)})`
      })
      .join('')
    compiled = { re: new RegExp(`^${source}$`), kinds }
  }
  cache.set(pattern, compiled)
  return compiled
}

/** 줄 전체가 틀과 맞으면 잡은 값(같은 칸이 두 번이면 첫 값), 아니면 null. 틀 글자는 그대로 견주고 빈칸 한 개 이상은 같게 본다 */
export function matchPattern(pattern: string, line: string, words: SlotWords): Slots | null {
  const compiled = compile(pattern, words)
  const found = compiled && compiled.re.exec(splitMark(line, words.mark).body)
  if (!compiled || !found) return null
  const slots: Slots = {}
  compiled.kinds.forEach((kind, index) => {
    if (slots[kind] === undefined) slots[kind] = found[index + 1]
  })
  return slots
}

/** 문장 틀의 {좌우}·{레벨}·{부위}를 채운다. 값이 없는 칸은 [좌우 확인]·[레벨 확인]·[부위 확인]이다(AC-9302.1) */
export function fillTemplate(to: string, slots: Slots): string {
  return to.replace(/\{(좌우|레벨|부위)\}/g, (_all, key: SlotKey) => slots[key] || `[${key} 확인]`)
}

/** 학습 문장에 {} 없이 남은 좌우·레벨·부위 글자(나온 차례, 같은 글자는 한 번). 레벨은 척추 글자(C·T·L·S)가 붙은 것만 알린다(전화번호·날짜 같은 숫자 묶음 빼기) */
export function literalSlots(to: string, words: SlotWords): LiteralSlot[] {
  const hits: LiteralSlot[] = []
  for (const found of to.matchAll(scanOf(words))) {
    const hit = { word: found[0], slot: slotOf(found[1], found[2]) }
    if (hit.slot === '레벨' && !/^[CTLS]/.test(hit.word)) continue
    if (!hits.some((seen) => seen.word === hit.word && seen.slot === hit.slot)) hits.push(hit)
  }
  return hits
}

/** [{좌우}로 바꾸기] 등: 그 글자(같은 칸 종류로 읽힌 것)를 모두 바뀌는 칸으로 바꾼다 */
export function toSlot(to: string, hit: LiteralSlot, words: SlotWords): string {
  return to.replace(scanOf(words), (all: string, level: string | undefined, side: string | undefined) => (all === hit.word && slotOf(level, side) === hit.slot ? `{${hit.slot}}` : all))
}

// ── 덧씌우기(design.md 4절) ─────────────

const squash = (value: string) => value.replace(/\s+/g, '').toLowerCase()

/** 켠 조건 수: 칩마다 하나, 진료한 원장님은 몇 명을 골라도 하나(AC-9302.4의 견주기) */
export function whenCount(when: LearnWhen): number {
  return when.codes.length + when.regions.length + when.chartWords.length + when.withCodes.length + (when.doctors.length ? 1 : 0)
}

/**
 * 켠 조건이 모두 맞는가(AC-9302.3). fact를 주면(when.line 학습, claim-memo-tune AC-9405.2) 처방 코드·부위는 그 줄의 줄 정보로 보고,
 * 함께 한 시술·차트 말·원장님은 늘 진료 전체로 본다
 */
function whenMet(when: LearnWhen, ctx: LearnContext, codes: ReadonlySet<string>, chart: string, fact: LineFact | null = null): boolean {
  const own = fact ? new Set(fact.codes.map((code) => code.toUpperCase())) : codes
  const regions: ReadonlySet<string> = fact ? new Set(fact.regions) : ctx.regions
  return (
    when.codes.every((code) => own.has(code.toUpperCase())) &&
    when.withCodes.every((code) => codes.has(code.toUpperCase())) &&
    when.regions.every((region) => regions.has(region)) &&
    when.chartWords.every((word) => chart.includes(squash(word))) &&
    (!when.doctors.length || when.doctors.some((doctor) => ctx.doctors.includes(doctor)))
  )
}

/** 쉬는 날 수(REQ-9406): 마지막 쓴 날(없으면 만든 날)에서 이보다 많이 지나면 쉰다 */
export const RESTING_DAYS = 90

/** 쉬는 학습인가(claim-memo-tune AC-9406.4): 마지막 쓴 날(없으면 만든 날)이 오늘보다 90일 넘게 전. 날짜 모양이 아니면 쉬지 않는다 */
export function resting(rule: Pick<LearnRule, 'made' | 'used'>, today: string): boolean {
  const since = rule.used ?? rule.made
  return isYmd(since) && isYmd(today) && diffDays(since, today) > RESTING_DAYS
}

/** 글 줄마다 줄 정보: 빈 줄 아닌 줄과 facts가 차례로 하나씩이고 그 줄 글이 같을 때만. 아니면 null(진료 전체로 본다, design.md 3-3·10절) */
function factsOfLines(lines: readonly string[], facts: readonly LineFact[] | undefined): (LineFact | null)[] {
  const out: (LineFact | null)[] = lines.map(() => null)
  const filled = lines.flatMap((line, at) => (line.trim() ? [at] : []))
  if (!facts?.length || facts.length !== filled.length) return out
  filled.forEach((at, k) => {
    if (facts[k].line.trim() === lines[at].trim()) out[at] = facts[k]
  })
  return out
}

type Live = { rule: LearnRule; index: number; count: number }
/** 켠 조건이 많은 것 → 나중에 만든 것 → 목록 뒤의 것(AC-9302.4) */
const ahead = (a: Live, b: Live) => a.count > b.count || (a.count === b.count && (a.rule.made > b.rule.made || (a.rule.made === b.rule.made && a.index > b.index)))

/**
 * 엔진 글 위에 학습을 덧씌운다(AC-9302.1~.4). 켜져 있고 켠 조건이 모두 맞는 학습만 쓴다(켠 조건이 없는 학습은 쓰지 않는다).
 * ctx.today가 있으면 90일 쉬는 학습도 쓰지 않는다(claim-memo-tune AC-9406.4). when.line 학습은 처방 코드·부위를 그 줄(더함은 앞 줄)의 줄 정보로 본다(AC-9405.2).
 * 줄마다 맞는 줄 바꿈·줄 뺌 가운데 하나, 줄 더함은 앞 줄 틀과 맞는 첫 엔진 줄 바로 뒤(없으면 끝, 같은 글 줄이 있으면 더하지 않음).
 * 한 줄 모드(lineJoin 'oneLine')는 글 전체가 한 줄이고 줄 바꿈만 쓴다. used = 쓰인 학습 번호(쓴 차례, 겹침 없음).
 * 다섯째 값 'origins'를 주면 보이는 줄마다 바탕 엔진 줄·쓴 학습(origins, design.md 5-1절)도 준다. 주지 않으면 지금처럼 {text, used}뿐이다
 */
export function applyLearned(text: string, rules: readonly LearnRule[], ctx: LearnContext, lineJoin: string | undefined): { text: string; used: string[] }
export function applyLearned(text: string, rules: readonly LearnRule[], ctx: LearnContext, lineJoin: string | undefined, withOrigins: 'origins'): { text: string; used: string[]; origins: LineOrigin[] }
export function applyLearned(text: string, rules: readonly LearnRule[], ctx: LearnContext, lineJoin: string | undefined, withOrigins?: 'origins'): { text: string; used: string[]; origins?: LineOrigin[] } {
  const result = overlay(text, rules, ctx, lineJoin)
  return withOrigins === 'origins' ? result : { text: result.text, used: result.used }
}

/**
 * 줄마다의 묶음을 잇되 뺀 줄(빈 묶음) 옆에 겹친 빈 줄을 정리한다(memo-blank-line REQ-18701): 앞에 남은 줄이 없거나 앞이 이미 빈 줄이면 넣지 않고,
 * 끝이 빠졌으면 끝의 빈 줄을 뗀다(more = 끝에 더할 줄이 있으면 둔다). 뺀 줄과 닿지 않은 빈 줄은 그대로다
 */
function closeGaps(rows: readonly LineOrigin[][], more: boolean): LineOrigin[] {
  const kept: LineOrigin[] = []
  const blankEnd = () => kept.length > 0 && !kept[kept.length - 1].line.trim()
  let cut = false
  for (const row of rows) {
    if (!row.length) {
      cut = true
      // 뺀 줄 앞에 이미 쌓인 빈 줄: 맨 앞이면 모두, 가운데면 하나만 남긴다
      while (blankEnd() && (kept.length === 1 || !kept[kept.length - 2].line.trim())) kept.pop()
    }
    for (const origin of row) {
      const blank = !origin.line.trim()
      if (blank && cut && (!kept.length || blankEnd())) continue
      if (!blank) cut = false
      kept.push(origin)
    }
  }
  if (cut && !more) while (blankEnd()) kept.pop()
  return kept
}

function overlay(text: string, rules: readonly LearnRule[], ctx: LearnContext, lineJoin: string | undefined): { text: string; used: string[]; origins: LineOrigin[] } {
  const codes = new Set([...ctx.codes].map((code) => code.toUpperCase()))
  const chart = squash(ctx.chartText)
  const today = ctx.today
  // 줄 조건 학습(when.line)은 줄마다 보므로 여기서는 거르지 않는다
  const live = rules
    .map((rule, index) => ({ rule, index, count: whenCount(rule.when) }))
    .filter(({ rule, count }) => rule.on && count > 0 && !(today && resting(rule, today)) && (rule.when.line || whenMet(rule.when, ctx, codes, chart)))
  const oneLine = lineJoin === 'oneLine'
  const lines = oneLine ? [text] : text.split('\n')
  const plain = (line: string): LineOrigin => ({ line, engine: line, rule: null })
  if (!live.length) return { text, used: [], origins: lines.map(plain) }
  const words = ctx.words
  const parts = lines.map((line) => splitMark(line, words.mark))
  const factAt = oneLine ? lines.map(() => null) : factsOfLines(lines, ctx.facts)
  /** 그 줄(at, null = 줄 없음)에서 조건이 맞는가: 줄 조건 학습만 그 줄 정보로 보고, 줄 정보가 없으면 진료 전체로 본다 */
  const metAt = ({ rule }: Live, at: number | null) => !rule.when.line || whenMet(rule.when, ctx, codes, chart, at === null ? null : factAt[at])
  const swaps = live.filter(({ rule }) => rule.kind === 'replace' || (!oneLine && rule.kind === 'remove'))
  const adds = oneLine ? [] : live.filter(({ rule }) => rule.kind === 'add')
  const used: string[] = []
  const noteUsed = (id: string) => {
    if (!used.includes(id)) used.push(id)
  }

  const out = lines.map((line, i): LineOrigin[] => {
    const { prefix, body } = parts[i]
    if (!body) return [plain(line)]
    let best: { live: Live; slots: Slots } | null = null
    for (const entry of swaps) {
      const slots = matchPattern(entry.rule.from, body, words)
      if (slots && (!best || ahead(entry, best.live)) && metAt(entry, i)) best = { live: entry, slots }
    }
    if (!best) return [plain(line)]
    noteUsed(best.live.rule.id)
    if (best.live.rule.kind === 'remove') return []
    return [{ line: prefix + fillTemplate(splitMark(best.live.rule.to, words.mark).body, best.slots), engine: line, rule: best.live.rule.id }]
  })

  const tails = lines.map((): LineOrigin[] => [])
  const end: LineOrigin[] = []
  const key = (line: string) => splitMark(line, words.mark).body.replace(/\s+/g, ' ')
  for (const entry of adds) {
    const { rule } = entry
    let at = -1
    let slots: Slots = {}
    let anchored = false
    if (rule.after.trim()) {
      for (let i = 0; i < parts.length && at < 0; i++) {
        const found = parts[i].body ? matchPattern(rule.after, parts[i].body, words) : null
        if (!found) continue
        anchored = true
        if (metAt(entry, i)) [at, slots] = [i, found]
      }
    }
    // 앞 줄 틀과 맞는 줄이 있었지만 그 줄 조건이 안 맞으면 더하지 않는다. 앞 줄이 없으면 진료 전체로 보고 끝에 더한다
    if (at < 0 && (anchored || !metAt(entry, null))) continue
    const line = fillTemplate(rule.to.trim(), slots)
    const mine = key(line)
    if (!mine || [...out.flat(), ...tails.flat(), ...end].some((other) => key(other.line) === mine)) continue
    ;(at < 0 ? end : tails[at]).push({ line, engine: null, rule: rule.id })
    noteUsed(rule.id)
  }
  const rows = lines.map((_line, i) => [...out[i], ...tails[i]])
  // 사유 앞만 띄우는 병원의 빈 줄은 사유 앞 하나다: 사유가 모두 빠졌으면 그 빈 줄도 뺀다(memo-blank-choice AC-18802.2)
  const gapAt = ctx.lineGap === 'reason' ? lines.findIndex((line) => !line.trim()) : -1
  if (gapAt >= 0 && rows.slice(gapAt + 1).every((row) => !row.length)) rows[gapAt] = []
  const joined = [...closeGaps(rows, end.length > 0), ...end]
  // 줄마다 띄우는 병원은 더한 줄에도 빈 줄을 둔다(memo-blank-choice AC-18802.1). 다른 모양은 엔진 글의 빈 줄로 충분하다
  const origins = ctx.lineGap === 'all' ? gapOrder(joined.map((origin) => origin.line), 'all', -1).map((at) => (at < 0 ? { line: '', engine: '', rule: null } : joined[at])) : joined
  return { text: origins.map((origin) => origin.line).join('\n'), used, origins }
}

// ── 줄 차이(design.md 5절) ─────────────

/**
 * 엔진 글과 고친 글을 줄 단위로 견준다(앞뒤 빈칸·빈 줄 무시, LCS). 붙어 있는 뺌과 더함은 하나씩 짝지어 바꿈으로 본다.
 * before는 엔진 글에서 그 자리 바로 앞 줄이다: 바꿈·뺌은 옛 줄 바로 앞, 남는 더함은 그 무리의 마지막 엔진 줄(없으면 그 앞 같은 줄)
 */
export function diffLines(auto: string, edited: string): LineDiff[] {
  const linesOf = (value: string) => value.split('\n').map((line) => line.trim()).filter(Boolean)
  const a = linesOf(auto)
  const b = linesOf(edited)
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
  }
  const result: LineDiff[] = []
  let prev = ''
  let gone: string[] = []
  let added: string[] = []
  const flush = () => {
    const pairs = Math.min(gone.length, added.length)
    gone.forEach((old, k) => {
      const before = k === 0 ? prev : gone[k - 1]
      result.push(k < pairs ? { kind: 'replace', old, new: added[k], before } : { kind: 'remove', old, new: '', before })
    })
    const anchor = gone.length ? gone[gone.length - 1] : prev
    for (const line of added.slice(pairs)) result.push({ kind: 'add', old: '', new: line, before: anchor })
    if (gone.length) prev = gone[gone.length - 1]
    gone = []
    added = []
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush()
      prev = a[i]
      i++
      j++
    } else if (j >= b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) {
      gone.push(a[i])
      i++
    } else {
      added.push(b[j])
      j++
    }
  }
  flush()
  return result
}

// ── 모양 고침 알아보기(design.md 5절, AC-9303.1) ─────────────

const oneLineText = (value: string, max: number) => value.length <= max && !/[\u0000-\u001f]/.test(value)

/** 옛 줄을 나누개로 자른 뒤 다른 글 w로 이으면 새 줄이 되는가. 되면 w(모든 자리에 같은 w) */
function solve(old: string, next: string, divider: string | RegExp): string | null {
  const pieces = old.split(divider)
  const count = pieces.length - 1
  if (count < 1) return null
  const extra = next.length - pieces.join('').length
  if (extra <= 0 || extra % count) return null
  const word = next.slice(pieces[0].length, pieces[0].length + extra / count)
  return pieces.join(word) === next ? word : null
}

type Side = 'rt' | 'lt' | 'both'
/** 모양 하나로 새 줄이 되지만 그 환자의 좌우 · 레벨 · 다른 부위가 새로 든 고침(memo-style-value). value = 바뀐 글 */
type PersonValue = { value: string }
const isPersonValue = (found: StyleChange | PersonValue | null): found is PersonValue => found !== null && 'value' in found

/** 좌우 표기: 옛 줄의 좌우 글자를 다른 표기로 모두 바꾸면 새 줄이 되는가 */
function sideChange(old: string, next: string, tpl: PhraseTemplates): StyleChange | null {
  const current = styleOf(tpl) ?? 'Rt'
  const read: Record<string, Side> = { Rt: 'rt', Lt: 'lt', both: 'both', Both: 'both', RT: 'rt', LT: 'lt', BOTH: 'both', Bil: 'both', 우측: 'rt', 좌측: 'lt', 양측: 'both' }
  if (current === 'dot') Object.assign(read, { 'Rt.': 'rt', 'Lt.': 'lt' })
  if (current === 'koShort') Object.assign(read, { 우: 'rt', 좌: 'lt', 양: 'both' })
  const scan = new RegExp(wordsOf(Object.keys(read)), 'g')
  for (const style of ['Rt', ...Object.keys(SIDE_STYLES)]) {
    if (style === current) continue
    const table = style === 'Rt' ? PLAIN_SIDES : SIDE_STYLES[style]
    let first: { from: string; to: string } | null = null
    const out = old.replace(scan, (word) => {
      const to = table[read[word]]
      if (!first && to !== word) first = { from: word, to }
      return to
    })
    if (out === next && first) return { field: 'sideStyle', label: '좌우 표기', ...(first as { from: string; to: string }), patch: { TPL: { ...tpl, sideStyle: style } } }
  }
  return null
}

/** 사람이 적는 좌우 글자(대소문자 어느 것)와 그 뜻. '붓기가 오른'의 오른은 좌우가 아니다 */
const SIDE_ANY: readonly [RegExp, Side][] = [
  [/(?<![A-Za-z])(?:rt|right)(?![A-Za-z])|우측|(?<!(?:부어|부풀어|달아|붓기|부기|붓기가|부기가|열이|열감이|수치가|혈압이)[ \t]*)(?<![가-힣])오른(?:쪽|편)?|오른(?:쪽|편)/i, 'rt'],
  [/(?<![A-Za-z])(?:lt|left)(?![A-Za-z])|좌측|왼(?:쪽|편)?/i, 'lt'],
  [/(?<![A-Za-z])(?:both|bil|bilat|bilateral|b\s*\/\s*l)(?![A-Za-z])|양측|양쪽/i, 'both'],
]
/** 고를 수 있는 좌우 표기의 글자(엔진 글자 + 표기 목록) */
const KNOWN_SIDES: ReadonlySet<string> = new Set([...BASE_SIDES, ...Object.values(SIDE_STYLES).flatMap((style) => Object.values(style))])
/** 글에 적힌 좌우 낱말 가운데 고를 수 있는 좌우 표기에 없는 것('오른쪽' · '양쪽' · 'rt'), 나온 차례 · 겹침 없음(memo-learn-batch AC-19801.4) */
export function oddSides(text: string): string[] {
  const found = SIDE_ANY.flatMap(([re]) => [...text.matchAll(new RegExp(re.source, 'gi'))]).sort((a, b) => a.index - b.index)
  return [...new Set(found.map((hit) => hit[0]))].filter((word) => !KNOWN_SIDES.has(word))
}
/** 한 글자 좌우(부위에 붙여 쓴 R-knee · 좌무릎도). r/o의 r, L-spine · L spine · L/S의 L, 좌골은 좌우가 아니다 */
const SIDE_SHORT: readonly [RegExp, Side][] = [
  [/(?<![A-Za-z0-9])r(?![A-Za-z0-9]|\s*\/\s*o(?![A-Za-z]))|(?<![가-힣])우|우(?![가-힣])/i, 'rt'],
  [/(?<![A-Za-z0-9])l(?![A-Za-z0-9]|[\s/-]*s(?:pine)?(?![A-Za-z0-9]))/i, 'lt'],
  [/(?<![가-힣])좌(?!골)|좌(?![가-힣])/, 'lt'],
  [/(?<![가-힣])양/, 'both'],
]
/** 척추 글자가 붙은 레벨(L4,5 · L4.5 · L4L5 · C5-6). 사람이 적는 사이 글자는 어느 것이나 */
const LEVEL_HEAD = /(?<![A-Za-z0-9])[ctls][ \t]*\d+(?:[ \t]*[.,/~-]?[ \t]*(?:[ctls][ \t]*)?\d+)*/gi
/** 숫자 묶음. 바로 뒤에 회 · 주 · 일 · 개월이 붙은 것은 그 환자 값이 아니다 */
const NUMBER = /\d+(?:[ \t]*[.,/~-][ \t]*\d+)*(?![\d.,/~-]*\d)(?![ \t]*(?:회|주|일|개월))/g
/** 부위 · 레벨로 잘못 읽히는 말: C arm(붙임표 없이 쓴 C-arm) · 한 글자 준말 N/S · L/S · 항목 · 정형외과 */
const NOT_VALUE = /(?<![A-Za-z0-9])(?:c[\s.-]*arm|[a-z]\s*\/\s*[a-z])(?![A-Za-z0-9])|항목|제목|품목|과목|(?:정형|신경|일반)외과/gi

/**
 * 바뀐 글에 옛 글에 없던 그 환자 값(좌우 · 레벨 · 번호 · 손가락 · 부위)이 있나(memo-style-value AC-18901.1~3). 있으면 모든 메모에 쓸 모양이 아니다.
 * key = 부위 표기 고침의 부위 키(고정 문구면 null). 한 글자 좌우와 척추 글자 없는 숫자는 고정 문구에서 다른 뜻(1 L · 2 cc)이 많아 부위 표기에서만 본다.
 * 허리 표기의 한 글자 L은 앱 기본 표기라 좌우로 보지 않는다
 */
function newValue(from: string, to: string, tpl: PhraseTemplates, key: string | null): boolean {
  const plain = (value: string) => value.replace(NOT_VALUE, ' ')
  const words: SlotWords = { side: BASE_SIDES, site: [], mark: '' }
  const short = key === null ? [] : key === 'lumbar' ? SIDE_SHORT.filter(([re]) => !re.test('L')) : SIDE_SHORT
  const sides = [...SIDE_ANY, ...short]
  const pairs = sitePairs(tpl).map(([at, word]): [string, RegExp] => [at, new RegExp(/[가-힣]$/.test(word) ? `(?<![${WORD}])${reEsc(word)}` : wordsOf([word]), 'i')])
  /** 글 안 그 환자 값들(견줄 수 있게 뜻으로) */
  const valuesIn = (value: string) => {
    const body = plain(value)
    const found = new Set<string>()
    for (const [re, side] of sides) if (re.test(value)) found.add(`side:${side}`)
    // 고정 문구의 '(우) 시행함' · 'R 시행함' · '우슬 시행함'도 그 환자 값이다(memo-learn-batch AC-19801.1). 허리 부위 표기의 홀로 선 L은 앱 기본 표기다
    for (const hit of ownHits(value, words, tpl)) if (hit.slot === '좌우' && !(key === 'lumbar' && loneL(value, hit))) found.add(hit.value)
    for (const [level] of body.matchAll(LEVEL_HEAD)) found.add(`level:${level.replace(/\s+/g, '').toUpperCase()}`)
    if (key !== null) for (const [number] of body.matchAll(NUMBER)) found.add(`number:${number.replace(/\s+/g, '')}`)
    for (const [re, finger] of FINGER_RE) if (re.test(body)) found.add(`finger:${finger}`)
    for (const [at, , re] of REGION) if (at !== key && re.test(body)) found.add(`site:${at}`)
    for (const [at, re] of pairs) if (at !== key && re.test(body)) found.add(`site:${at}`)
    return found
  }
  const had = valuesIn(from)
  return [...valuesIn(to)].some((value) => !had.has(value))
}

/**
 * 부위 영어 표기: 옛 줄의 표기 하나를 다른 글로 모두 바꾸면 새 줄이 되는가. 다른 부위의 글자로 바꾼 것은 값 고침이다(claim-memo-tune AC-9404.1).
 * 바뀐 글에 그 환자 값이 새로 들었으면 PersonValue(memo-style-value)
 */
function siteChange(old: string, next: string, tpl: PhraseTemplates): StyleChange | PersonValue | null {
  const names = siteNamesOf(tpl)
  const pairs = sitePairs(tpl)
  const otherSite = (word: string, key: string) => pairs.some(([at, site]) => site === word && at !== key) && !pairs.some(([at, site]) => site === word && at === key)
  for (const [key, value] of Object.entries(names)) {
    const from = String(value ?? '').trim()
    if (from.length < 2) continue
    const to = solve(old, next, new RegExp(wordsOf([from])))
    if (to !== null && to !== from && to === to.trim() && oneLineText(to, 40) && !otherSite(to, key)) return newValue(from, to, tpl, key) ? { value: to } : { field: 'siteNames', label: '부위 표기', from, to, at: key, patch: { TPL: { ...tpl, siteNames: { ...names, [key]: to } } } }
  }
  return null
}

/** 고정 문구: 켜진 고정 문구 글 하나를 다른 글로 모두 바꾸면 새 줄이 되는가(긴 글부터). 바뀐 글에 그 환자 값이 새로 들었으면 PersonValue(memo-style-value) */
function fixedChange(old: string, next: string, tpl: PhraseTemplates): StyleChange | PersonValue | null {
  const list = fixedOf(tpl)
  const order = list
    .map((row, index) => ({ text: typeof row?.text === 'string' ? row.text : '', on: row?.on !== false, index }))
    .filter((row) => row.on && row.text.trim())
    .sort((a, b) => b.text.length - a.text.length)
  for (const { text, index } of order) {
    const to = solve(old, next, text)
    if (to !== null && to !== text && to.trim() && oneLineText(to, 200)) {
      if (newValue(text, to, tpl, null)) return { value: to }
      return { field: 'fixedPhrases', label: '고정 문구', from: text, to, at: list[index].token, patch: { TPL: { ...tpl, fixedPhrases: list.map((row, at) => (at === index ? { ...row, text: to } : { ...row })) } } }
    }
  }
  return null
}

const LEVEL_LIST = /(?<![A-Za-z0-9])(?:[CTLS][ \t]*)?\d+(?:[ \t]*[,-][ \t]*(?:[CTLS][ \t]*)?\d+)+(?![A-Za-z0-9]|\.\d)/g
type LevelSep = 'comma' | 'dash' | 'repeat'

/** 레벨 목록을 그 나눔 모양으로: 쉼표(L4,5,S1) · 붙임표(L4-5-S1) · 글자 반복(L4, L5, S1 — 엔진 repeatLevels와 같게 C·T·L 머리만) */
function renderLevels(list: string, sep: LevelSep): string {
  const items = list.split(/[ \t]*[,-][ \t]*/).map((item) => item.match(/^([CTLS])?[ \t]*(\d+)$/i))
  if (items.some((item) => !item)) return list
  let head = ''
  const comma = items
    .map((item) => {
      const letter = (item![1] ?? '').toUpperCase()
      if (!letter || letter === head) return item![2]
      head = letter
      return letter + item![2]
    })
    .join(',')
  if (sep === 'comma') return comma
  if (sep === 'dash') return comma.replace(/,/g, '-')
  const lead = comma.match(/^([CTL])/)
  if (!lead) return comma
  return comma
    .slice(1)
    .split(',')
    .map((level) => (/^[CTLS]/.test(level) ? level : lead[1] + level))
    .join(', ')
}

/** 레벨 사이 글자: 옛 줄의 레벨 목록을 다른 나눔 모양으로 모두 바꾸면 새 줄이 되는가 */
function levelChange(old: string, next: string, tpl: PhraseTemplates): StyleChange | null {
  const current: LevelSep = tpl.levelSep === 'dash' || tpl.levelSep === 'repeat' ? tpl.levelSep : 'comma'
  for (const sep of ['comma', 'dash', 'repeat'] as const) {
    if (sep === current) continue
    let first: { from: string; to: string } | null = null
    const out = old.replace(LEVEL_LIST, (list) => {
      const to = renderLevels(list, sep)
      if (!first && to !== list) first = { from: list, to }
      return to
    })
    if (out === next && first) return { field: 'levelSep', label: '레벨 사이 글자', ...(first as { from: string; to: string }), patch: { TPL: { ...tpl, levelSep: sep } } }
  }
  return null
}

/** 척추 글자 뒤 빈칸(L 4·C 5): 엔진 tightLevels가 떼는 자리와 같은 모양(claim-memo-tune design.md 3-2) */
const LOOSE_HEAD = /(?<![A-Za-z0-9])([CTL])[ \t]+(?=\d)/g
/** 띄운 머리로 시작하는 레벨 목록(L 4,5,6) */
const LOOSE_LEVEL = /(?<![A-Za-z0-9])[CTL][ \t]+\d+(?:[ \t]*[,/~-][ \t]*(?:[CTLS][ \t]*)?\d+)*/
const tighten = (value: string) => value.replace(LOOSE_HEAD, '$1')

/**
 * 레벨 글자 띄어쓰기(claim-memo-tune AC-9402.3): 칸 끔에서 척추 글자 뒤 빈칸만 뺀 고침이면 켬을, 칸 켬에서 그 빈칸만 넣은 고침이면 끔을 묻는다.
 * from·to는 옛 줄·새 줄의 첫 레벨 목록(L 4,5,6 → L4,5,6)
 */
function levelTightChange(old: string, next: string, tpl: PhraseTemplates): StyleChange | null {
  const on = tpl.levelTight === true
  const [loose, tight] = on ? [next, old] : [old, next]
  const found = LOOSE_LEVEL.exec(loose)
  if (!found || tighten(loose) !== tight) return null
  const [from, to] = on ? [tighten(found[0]), found[0]] : [found[0], tighten(found[0])]
  return { field: 'levelTight', label: '레벨 글자 띄어쓰기', from, to, patch: { TPL: { ...tpl, levelTight: !on } } }
}

/**
 * 바꾼 줄이 엔진 줄과 '알아보는 모양 고침' 하나만 다른가(design.md 5절): 좌우 표기 → 부위 영어 표기 → 고정 문구 → 레벨 사이 글자 → 레벨 글자 띄어쓰기(claim-memo-tune) 차례로 보고 첫 것.
 * 그 설정 칸만 바꿔 옛 줄에 대 보면 새 줄과 한 글자도 같아야 한다. 아니면 null(묻지 않는다, AC-9303.3). 받은 설정은 고치지 않는다
 */
export function styleChange(old: string, next: string, phrases: Phrases): StyleChange | null {
  const found = styleFound(old, next, phrases)
  return isPersonValue(found) ? null : found
}

/**
 * 모양 고침을 받은 설정(지금 서버 값)에 얹은 그 칸 값(style-keep REQ-20301). 부위 표기 · 고정 문구는 목록이라 고친 한 줄(at)만 바꾼다:
 * patch의 목록은 메모를 볼 때의 것이라 통째로 쓰면 그사이 저장한 다른 줄이 옛 값으로 돌아간다. 그 줄이 없거나 at을 모르면 undefined(얹을 수 없음)
 */
export function styleValue({ field, to, at, patch }: StyleChange, tpl: PhraseTemplates): unknown {
  if (field === 'siteNames') return at === undefined ? undefined : { ...siteNamesOf(tpl), [at]: to }
  if (field === 'fixedPhrases') {
    const list = fixedOf(tpl)
    return at !== undefined && list.some((row) => row?.token === at) ? list.map((row) => (row?.token === at ? { ...row, text: to } : row)) : undefined
  }
  return patch.TPL?.[field]
}

/** styleChange의 셈. PersonValue면 모든 메모에 쓸 모양이 아니라 그 환자 값 고침이다(memo-style-value REQ-18901) */
function styleFound(old: string, next: string, phrases: Phrases): StyleChange | PersonValue | null {
  const a = old.trim()
  const b = next.trim()
  if (a === b) return null
  const tpl = phrases.TPL
  return sideChange(a, b, tpl) ?? siteChange(a, b, tpl) ?? fixedChange(a, b, tpl) ?? levelChange(a, b, tpl) ?? levelTightChange(a, b, tpl)
}

// ── 저절로 학습(design.md 5-1절, AC-9301.1) ─────────────

/** 학습 조건으로 쓸 수 있는 부위 키(phrases.ts validateWhen의 목록과 같다) */
export const LEARN_REGIONS: readonly string[] = ['shoulder', 'cervical', 'lumbar', 'knee', 'ankle', 'elbow', 'wrist', 'hand', 'hip', 'chest', 'foot', 'upper']
/** 학습 이름·처음 학습 종류 이름의 짧은 부위 이름(예 'LA358 · 허리') */
const REGION_SHORT: Readonly<Record<string, string>> = { shoulder: '어깨', cervical: '목', lumbar: '허리', knee: '무릎', ankle: '발목', elbow: '팔꿈치', wrist: '손목', hand: '손', hip: '고관절', chest: '갈비뼈', foot: '발', upper: '팔' }
export const regionLabel = (key: string): string => REGION_SHORT[key] ?? key
const NAME_MAX = 40
const LINE_MAX = 300
/**
 * 빈칸 표시 [… 확인](AC-9301.1·AC-9307.1)과 약 빈칸 [약 확인: 이름](claim-memo-tune AC-9413.1). 빈칸 수(holeCount)·Worker 빈칸 단추(holeChoices)·화면 빈칸 단추는
 * 모두 이 모양으로 글 차례대로 센다. [코드 확인: 이름]은 단추가 없어 빈칸이 아니다
 */
export const HOLE = /\[[^\]]*확인\]|\[약 확인: [^\]\n]+\]/
/** 학습하지 않는 빈칸 표시 줄: [… 확인]과 [약 확인: 이름]·[코드 확인: 이름]처럼 확인 뒤에 글이 있는 것(엔진 unfinished와 같은 넓이, claim-memo-tune AC-9404.4) */
const HOLE_LINE = /\[[^\]\n]*확인[^\]\n]*\]/

/** 조건 이름(처음 학습 이름, AC-9304.1): 처방 코드 · 부위. 40자까지 */
export function learnName(when: LearnWhen): string {
  const name = [when.codes.join(', '), when.regions.map(regionLabel).join(', ')].filter(Boolean).join(' · ')
  return name.slice(0, NAME_MAX).trim() || '학습'
}

/** 두 조건이 같은가: 칸마다 같은 글 모음(차례·겹침 무시, 처방 코드는 대소문자 무시)이고 그 줄에서 보기(line)도 같다(claim-memo-tune AC-9405.2) */
export function sameWhen(a: LearnWhen, b: LearnWhen): boolean {
  const same = (x: readonly string[], y: readonly string[], fold = false) => {
    const norm = (list: readonly string[]) => [...new Set(list.map((item) => (fold ? item.toUpperCase() : item)))].sort().join('\u0000')
    return norm(x) === norm(y)
  }
  return (
    same(a.codes, b.codes, true) && same(a.withCodes, b.withCodes, true) && same(a.regions, b.regions) && same(a.chartWords, b.chartWords) && same(a.doctors, b.doctors) && !a.line === !b.line
  )
}

/**
 * 같은 고침 열쇠(claim-memo-tune AC-9403.2·AC-9403.3, design.md 5-1): 할 일·줄 틀·앞 줄 틀·조건 + 새 문장. 조건은 칸마다 같은 글 모음(차례·겹침 무시, 처방 코드는 대소문자 무시)과 그 줄에서 보는가.
 * 저장 쪽 lib/storage/claimSettings.ts waitKey와 한 글자도 같은 셈이다(Worker는 lib/storage를 부를 수 없어 따로 둔다, guardrails.test.ts가 맞춘다). 같은 진료 가리기(sameVisit)가 이 열쇠다
 */
export function waitKey(rule: Pick<LearnWait, 'kind' | 'from' | 'after' | 'to' | 'when'>): string {
  const when = rule.when
  const set = (list: readonly string[], fold = false) => [...new Set(list.map((item) => (fold ? item.toUpperCase() : item)))].sort()
  const whenKey = JSON.stringify([set(when.codes, true), set(when.withCodes, true), set(when.regions), set(when.chartWords), set(when.doctors), when.line === true])
  return JSON.stringify([JSON.stringify([rule.kind, rule.from, rule.after, whenKey]), rule.to])
}

/** 줄의 바뀌는 칸 값: 줄 앞 표시를 뗀 몸에서 처음 나온 레벨·좌우·부위 글자(저절로 학습의 slotsOf) */
export function lineSlots(line: string, words: SlotWords): Slots {
  const slots: Slots = {}
  for (const found of splitMark(line, words.mark).body.matchAll(scanOf(words))) {
    const kind = slotOf(found[1], found[2])
    if (slots[kind] === undefined) slots[kind] = found[0]
  }
  return slots
}

/** 새 문장에서 그 진료 값(slots)과 같은 좌우·레벨·부위 글자를 {좌우}·{레벨}·{부위}로 바꾼다. 다른 글자는 그대로다(학습 창의 '글자 그대로' 안내) */
export function autoTemplate(next: string, slots: Slots, words: SlotWords): string {
  return next.replace(scanOf(words), (all: string, level: string | undefined, side: string | undefined) => {
    const kind = slotOf(level, side)
    return slots[kind] !== undefined && slots[kind] === all ? `{${kind}}` : all
  })
}

/** 모양 고침이 바꾸는 칸. 고정 문구는 바꾸는 칸이 없다 */
const STYLE_SLOT: Readonly<Record<StyleField, SlotKey | null>> = { sideStyle: '좌우', siteNames: '부위', levelSep: '레벨', levelTight: '레벨', fixedPhrases: null }
const SLOT_KEYS: readonly SlotKey[] = ['좌우', '레벨', '부위']
/** 글에 나온 칸 글자(나온 차례, 겹침도 센다) */
function slotHits(text: string, words: SlotWords): Record<SlotKey, string[]> {
  const found: Record<SlotKey, string[]> = { 좌우: [], 레벨: [], 부위: [] }
  for (const hit of text.matchAll(scanOf(words))) found[slotOf(hit[1], hit[2])].push(hit[0])
  return found
}
/** 고른 칸의 글자만 {칸}으로 */
const openHits = (text: string, words: SlotWords, open: (slot: SlotKey) => boolean) =>
  text.replace(scanOf(words), (all: string, level: string | undefined, side: string | undefined) => (open(slotOf(level, side)) ? `{${slotOf(level, side)}}` : all))
/** a의 글자가 모두 b에 있나(겹친 개수까지) */
function within(a: readonly string[], b: readonly string[]): boolean {
  const left = [...b]
  return a.every((word) => {
    const at = left.indexOf(word)
    if (at >= 0) left.splice(at, 1)
    return at >= 0
  })
}

/**
 * 모양 고침 줄의 줄 틀 · 문장(memo-style-line AC-18601.2·.4). 덧씌우기는 줄 틀이 맞는 모든 진료에 문장을 쓰므로, 그 진료의 값이 다른 환자에게 나오지 않게 묶는다:
 * 칸(좌우·레벨·부위) 글자가 두 줄에 한 번씩 같은 글자로 있고 그 모양 고침이 바꾸는 칸이 아닐 때만 {칸}, 아니면 둘 다 글자 그대로('Lt {부위}' → '좌측 {부위}', 같은 값인 진료에만 쓴다).
 * 한 줄에 두 번 나온 칸은 같은 값이어도 묶는다(덧씌우기가 첫 값만 쓴다). 새 줄에 엔진 줄에 없던 칸 글자가 있으면 그 환자 값일 수 있어 null(배우지 않는다)
 */
function pinnedRule(engine: string, next: string, field: StyleField, words: SlotWords): { from: string; to: string } | null {
  const [oldBody, newBody] = [engine, next].map((line) => splitMark(line, words.mark).body)
  const [had, has] = [slotHits(oldBody, words), slotHits(newBody, words)]
  const changed = STYLE_SLOT[field]
  if (SLOT_KEYS.some((slot) => (slot === changed ? has[slot].length > had[slot].length : !within(has[slot], had[slot])))) return null
  const open = (slot: SlotKey) => slot !== changed && had[slot].length === 1 && has[slot].length === 1
  return { from: spaced(openHits(oldBody, words, open)), to: openHits(newBody, words, open) }
}

/**
 * 문장(to)에 {칸}을 넣었으면 줄 틀에 글자 그대로 둔 그 칸도 {칸}으로(memo-style-line AC-18602.1: 다음 진료에 [좌우 확인]으로 비지 않게).
 * 줄 틀에 그 칸 글자가 둘 이상이면 열지 않는다(첫 값이 둘째 자리에 들어간다)
 */
export function openSlots(from: string, to: string, words: SlotWords): string {
  const had = slotHits(from, words)
  return openHits(from, words, (slot) => had[slot].length === 1 && to.includes(`{${slot}}`))
}

/** 줄 틀에 글자 그대로 남은 칸. 그 칸 값이 같은 진료에만 쓰는 학습이다(memo-style-line AC-18602.2) */
export function pinnedSlots(from: string, words: SlotWords): SlotKey[] {
  const had = slotHits(from, words)
  return SLOT_KEYS.filter((slot) => had[slot].length > 0)
}

export type AutoLearnInput = {
  /** 보이던 글(엔진 + 학습)과 그 줄마다의 출처 */
  shown: string
  origins: readonly LineOrigin[]
  /** 사람이 고친 글 */
  edited: string
  /** 그 진료의 조건: 처방 코드(시술 코드) + 부위, 나머지 칸은 비움. 줄 정보가 없는 줄의 조건이다 */
  when: LearnWhen
  /** 엔진 줄의 바뀌는 칸 값 */
  slotsOf(engineLine: string): Slots
  words: SlotWords
  phrases: Phrases
  /** 지금 병원 문구의 학습(학습이 쓴 줄을 찾는다) */
  rules: readonly LearnRule[]
  /** 그 진료의 환자 이름·차트번호 */
  forbidden: readonly string[]
  /** 엔진 글의 줄 정보(엔진 lineFacts, claim-memo-tune design.md 3-3). 없거나 비면 조건은 진료 전체(when)다 */
  facts?: readonly LineFact[]
  /** 그 진료 약 이름·표기(넣으면 학습하지 않는다, AC-9404.4) */
  drugs?: readonly string[]
  /** 보이던 글에 쓰인 학습 번호(덧씌우기의 used). 줄 뺌 학습이 뺀 줄을 다시 넣었는지 본다(AC-9406.1) */
  used?: readonly string[]
  /**
   * 저절로 맞추기(memo-auto readEvidence)만 참: 빈칸 표시가 있는 옛 줄도 새 줄에 빈칸 표시가 없고 새 줄 숫자가 모두 옛 줄에 있으면 배운다(AC-10719.2).
   * 사람이 고친 글을 배우는 길은 비워 둔다(지금처럼 'hole')
   */
  holes?: true
  /**
   * 묶음 학습(autoBundle) · 예시로 만들기(examples)만 참: 그 환자 값이 글자로 남은 줄도 낸다(부르는 쪽이 frozen · leftValues로 거른다, memo-learn-value AC-19001.6 · memo-learn-batch).
   * 사람이 고친 글을 배우는 길은 비워 둔다
   */
  keepValues?: true
}

/** 글 안 숫자 묶음 */
const digitsOf = (value: string) => value.match(/\d+/g) ?? []
/**
 * 빈칸 표시 줄을 저절로 맞추기가 배워도 되나(AC-10719.2): 새 줄에 빈칸 표시가 없고 새 줄 숫자가 모두 옛 줄에 있다(사람이 그 진료 값을 채운 고침이 아님).
 * 같은 숫자를 옛 줄보다 많이 쓰면 채운 것이다(옛 줄 'MBB 4-5-6'의 5로 'PDNB L5'를 통과시키지 않게 개수로 센다)
 */
function holeFree(old: string, next: string): boolean {
  if (HOLE_LINE.test(next)) return false
  const left = new Map<string, number>()
  for (const digit of digitsOf(old)) left.set(digit, (left.get(digit) ?? 0) + 1)
  for (const digit of digitsOf(next)) {
    const n = left.get(digit) ?? 0
    if (n <= 0) return false
    left.set(digit, n - 1)
  }
  return true
}
/** 틀 글의 숫자(칸 `{…}` 밖)가 모두 다른 틀 글에도 있나 */
function numbersIn(text: string, other: string): boolean {
  const outside = (value: string) => digitsOf(value.replace(/\{[^}]+\}/g, ' '))
  const have = new Set(outside(other))
  return outside(text).every((digit) => have.has(digit))
}
/** 한 줄 학습 칸으로 쓸 수 있는 글인가(phrases.ts 검사와 같게: 줄바꿈·탭·제어문자 없이 300자까지) */
const fitsLine = (value: string) => value.length <= LINE_MAX && !/[\u0000-\u001f]/.test(value)
/** 빈칸 여럿을 하나로 모은 글(AC-9404.2) */
const spaced = (value: string) => value.replace(/\s+/g, ' ').trim()

/** 줄에 같은 칸(좌우·레벨·부위) 글자가 둘 이상인가(AC-9404.3): 틀은 칸마다 첫 값만 잡아 둘째 값이 글자 그대로 남는다 */
function manySlots(line: string, words: SlotWords): boolean {
  const seen = new Set<SlotKey>()
  for (const found of splitMark(line, words.mark).body.matchAll(scanOf(words))) {
    const kind = slotOf(found[1], found[2])
    if (seen.has(kind)) return true
    seen.add(kind)
  }
  return false
}

/** 줄 하나의 셈: 학습 창에 보이는 줄(line), 조건(줄 정보)을 찾을 바탕 엔진 줄(base, 없으면 ''), 사람이 한 줄 고침(diff) */
type Draft = { line: LearnDraftLine; base: string; diff: LineDiff }

/**
 * 보이던 글과 고친 글의 줄 차이마다 만들 학습(design.md 5-1절 규칙, claim-memo-tune design.md 4-1). autoLearn과 학습 창 재료(learnDraft)가 함께 쓴다.
 * 줄마다 origins로 바탕 엔진 줄을 찾는다: 바꿈·뺌의 from = 엔진 줄의 틀, 더함의 after = 앞 줄의 엔진 줄(또는 앞 줄)의 틀,
 * 문장 = 새 줄의 그 진료 값을 칸으로(더함은 앞 줄의 값). 학습하지 않는 까닭(skip)은 LearnSkip 차례로 처음 걸린 것이다.
 * 학습이 쓴 줄을 값만이 아니게 바꾸거나 지우거나 엔진 줄로 되돌리면 miss = 그 학습(값·빈칸 수·모양·빈칸 채움·약 넣음은 세지 않는다),
 * 쓰인 줄 뺌 학습이 뺀 줄을 다시 넣으면 miss = 그 학습. 그 줄 자체는 다른 줄처럼 후보가 될 수 있다
 */
function drafts(input: AutoLearnInput): Draft[] {
  const { words } = input
  const rows = input.origins.map((origin) => ({ origin, key: origin.line.trim() }))
  let cursor = 0
  /** 바꿈·뺌의 옛 줄: 앞에서 찾은 줄 뒤에서 처음 같은 줄 */
  const originOf = (old: string): LineOrigin | null => {
    for (let i = cursor; i < rows.length; i++) {
      if (rows[i].key !== old) continue
      cursor = i + 1
      return rows[i].origin
    }
    return null
  }
  /** 더함의 앞 줄: 바로 앞에서 찾은 줄 → 그 뒤 처음 같은 줄 → 그 앞 같은 줄 */
  const anchorOf = (before: string): LineOrigin | null => {
    if (!before) return null
    if (cursor > 0 && rows[cursor - 1].key === before) return rows[cursor - 1].origin
    for (let i = cursor; i < rows.length; i++) {
      if (rows[i].key !== before) continue
      cursor = i + 1
      return rows[i].origin
    }
    for (let i = cursor - 1; i >= 0; i--) if (rows[i].key === before) return rows[i].origin
    return null
  }
  /** 그 출처 바로 앞 줄(학습이 더한 줄을 고칠 때 값을 잡는 줄) */
  const previousOf = (origin: LineOrigin): LineOrigin | null => {
    const at = rows.findIndex((row) => row.origin === origin)
    for (let i = at - 1; i >= 0; i--) if (rows[i].key) return rows[i].origin
    return null
  }
  const ruleOf = (id: string | null) => (id ? (input.rules.find((rule) => rule.id === id) ?? null) : null)
  const baseOf = (origin: LineOrigin | null) => (origin ? (origin.engine ?? origin.line) : '')
  const used = new Set(input.used ?? [])
  const removers = input.rules.filter((rule) => rule.kind === 'remove' && used.has(rule.id))
  const drugs = [...new Set((input.drugs ?? []).map((name) => squash(String(name ?? ''))).filter((name) => name.length >= 2))]
  const newDrug = (old: string, next: string) => drugs.some((name) => squash(next).includes(name) && !squash(old).includes(name))
  /** 모양 고침 [이 학습만]으로 학습할 줄 틀 · 문장(memo-style-line AC-18601.1·.4). 바탕 엔진 줄이 없거나 학습에 둘 수 없는 글이면 빈 채다([모든 메모에]만 됨) */
  const styleRule = (engine: string | null, next: string, field: StyleField): Pick<LearnDraftLine, 'from' | 'to'> => {
    const made = engine === null ? null : pinnedRule(engine, next, field, words)
    const good = made !== null && [made.from, made.to].every((value) => value.trim() && fitsLine(value) && !personalHit(value, input.forbidden))
    return good ? made : { from: '', to: '' }
  }

  return diffLines(input.shown, input.edited).map((diff): Draft => {
    const line: LearnDraftLine = { ...diff, from: '', to: '', after: '', update: null, skip: null, style: null, miss: null }
    let base = ''
    const skip = (why: LearnSkip, patch: Partial<LearnDraftLine> = {}): Draft => ({ line: { ...line, skip: why, ...patch }, base, diff })
    if (diff.kind === 'add') {
      base = baseOf(anchorOf(diff.before))
      line.after = base ? toPattern(base, words) : ''
      line.to = autoTemplate(diff.new, base ? input.slotsOf(base) : {}, words)
      line.miss = removers.find((rule) => matchPattern(rule.from, diff.new, words))?.id ?? null
    } else {
      const origin = originOf(diff.old)
      const rule = ruleOf(origin?.rule ?? null)
      if (rule && diff.kind === 'remove') line.miss = rule.id
      if (HOLE_LINE.test(diff.old) && !(input.holes && diff.kind === 'replace' && holeFree(diff.old, diff.new))) return skip('hole')
      if (diff.kind === 'replace') {
        if (spaced(diff.old) === spaced(diff.new)) return skip('space')
        // 그 진료 약 이름을 넣은 고침은 모양 고침이 아니다(부위 글자 뒤에 '(dexa)'를 붙인 것을 부위 표기로 읽지 않게)
        const found = styleFound(diff.old, diff.new, input.phrases)
        const personValue = isPersonValue(found) && !newDrug(diff.old, diff.new)
        const style = isPersonValue(found) ? null : found
        // 바뀐 글이 개인정보면 모양 고침으로도 내지 않는다([모든 메모에]가 그 글을 병원 문구에 쓴다, memo-style-private AC-18001.1)
        if (style && !newDrug(diff.old, diff.new)) return personalHit(style.to, input.forbidden) ? skip('personal') : skip('style', { style, ...styleRule(origin?.engine ?? null, diff.new, style.field) })
        if (personValue && personalHit(found.value, input.forbidden)) return skip('personal')
        if (rule && origin?.engine != null && spaced(diff.new) === spaced(origin.engine)) return skip('revert', { miss: rule.id })
        // 모양 고침처럼 보여도 그 환자의 좌우 · 레벨 · 부위를 새로 적은 줄은 값만 고친 것이다([모든 메모에]로 다른 환자에게 가지 않게, memo-style-value AC-18902.1)
        if (toPattern(diff.old, words) === toPattern(diff.new, words) || personValue) return skip('value')
        if (rule) line.miss = rule.id
      }
      if (origin?.engine != null) {
        base = origin.engine
        line.from = toPattern(origin.engine, words)
        if (diff.kind === 'replace') line.to = autoTemplate(splitMark(diff.new, words.mark).body, input.slotsOf(origin.engine), words)
      } else if (diff.kind === 'replace' && rule?.kind === 'add') {
        // 학습이 더한 줄을 고쳤다: 그 더함 학습과 같은 앞 줄 틀의 더함(같은 조건이면 승격 때 그 학습 문장이 바뀐다)
        const previous = origin ? previousOf(origin) : null
        base = baseOf(previous)
        Object.assign(line, { kind: 'add', after: rule.after, to: autoTemplate(diff.new, previous ? input.slotsOf(base) : {}, words) })
      } else {
        return skip('empty') // 바탕 엔진 줄이 없다: 만든 학습이 어느 진료에도 맞지 않는다
      }
    }
    if (diff.kind === 'replace' && line.kind === 'replace' && manySlots(base, words)) return skip('many')
    // 학습 줄에 약 이름만 넣은 것은 그 학습 탓이 아니라 잇달아 고침으로 세지 않는다(뺀 줄을 다시 넣은 것은 센다)
    if (diff.kind !== 'remove' && newDrug(diff.old, diff.new)) return skip('drug', diff.kind === 'replace' ? { miss: null } : {})
    const fields = [line.from, line.to, line.after]
    if (fields.some((value) => personalHit(value, input.forbidden))) return skip('personal')
    const needs = line.kind === 'add' ? line.to.trim() : line.kind === 'remove' ? line.from.trim() : line.from.trim() && line.to.trim()
    if (!needs || !fields.every(fitsLine)) return skip('empty')
    // 빈칸 표시 줄에서 배운 틀에 칸이 되지 못한 좌우 · 레벨 · 부위 값이나 숫자가 글자로 남으면 다른 진료에 그 값을 쓴다(AC-10719.2)
    if (diff.kind !== 'add' && HOLE_LINE.test(diff.old) && (toPattern(line.to, words) !== line.to || !numbersIn(line.to, line.from))) return skip('hole')
    return { line, base, diff }
  })
}

/** 학습 창·저절로 학습의 줄 차이마다 만들 학습(drafts의 줄) */
export function learnLines(input: AutoLearnInput): LearnDraftLine[] {
  return drafts(input).map((draft) => draft.line)
}

// ── 그 환자 값이 글자로 남은 문장(memo-learn-value) ─────────────

/** 글 안 그 환자 값 하나: 자리(at~end) · 칸 종류 · 견줄 뜻 · 부위면 그 부위 키 */
type OwnHit = { at: number; end: number; slot: SlotKey; value: string; region?: string }
/** 좌우 글자의 뜻: 왼 · 좌 · L로 시작하면 lt, 오른 · 우 · R이면 rt, 나머지(양 · both · B/L)는 both */
const sideOf = (word: string): Side => (/^[왼좌l]/i.test(word) ? 'lt' : /^[오우r]/i.test(word) ? 'rt' : 'both')

/** 칸 셋에 없는 쉬운 부위 이름(REGION_SHORT의 두 글자 이상에 더한다) */
const PLAIN_SITES: readonly [string, string][] = [['hand', '손가락'], ['foot', '발가락'], ['chest', '늑골']]
/** 좌우를 붙여 쓸 때만 부위로 보는 말(좌하지 · 양손 · 우견 · 좌슬부). 우발적 · 발생의 발은 아니다 */
const SIDED_ONLY = '하지|상지|다리|팔|손|발(?!적|생)|(?:(?:견|슬|완|족|대퇴|하퇴|전완|상완)부?|[수둔요경흉]부)(?=[은는이가을를에의]?(?![가-힣]))'
/** 괄호 속 한 글자 좌우: knee(R) · (우) */
const PAREN_SIDE = /\([ \t]*([좌우양rlb])[ \t.]*\)/gi
/** 홀로 선 한글 한 글자 좌우: 우 SSNB. 양은 '양 조절'(부피)이 있어 시술 이름 앞에서만 본다 */
const LONE_KO_SIDE = /(?<![A-Za-z0-9가-힣])([좌우](?![A-Za-z0-9가-힣])|양(?=[ \t]+[A-Z]))/g
/** 시술 이름에 붙임표로 붙인 좌우: R-SSNB · L-MBB. L은 홀로 선 L처럼 허리 표기일 수 있다(backOnly) */
const DASH_SIDE = /(?<![A-Za-z0-9/-])[RL](?=-[A-Z]{2})/g
/** 홀로 선 대문자 R · L. R/O · L-spine · L 4,5(레벨) · 1 L(부피)은 아니다 */
const LONE_SIDE = /(?<![A-Za-z0-9/-])(?:R|(?<!\d[ \t]*)L(?![ \t]*(?:\d|\{레벨|S(?![A-Za-z])|spine)))(?![A-Za-z0-9/-])/g
/** 시술 준말에 붙여 쓴 레벨: MBBL4,5 */
const GLUED_LEVEL = /(?<=mbb|nrb|esi|anb|dnb|snb)[ctls]\d+(?:[ \t]*[.,/~-]?[ \t]*(?:[ctls][ \t]*)?\d+)*/gi
/** 척추 글자 없는 숫자 묶음(4,5,6 · 2/2) */
const BARE_LEVEL = /(?<![A-Za-z0-9.])\d+(?:[ \t]*[,/~-][ \t]*\d+)+(?![A-Za-z0-9]|\.\d|[ \t]*[,/~-][ \t]*\d)/g
/** 점 · 빈칸으로 이은 레벨(4.5 · 4 5): 하나씩 느는 숫자만(0.5 · 2.5는 아니다) */
const GAP_LEVEL = /(?<![A-Za-z0-9.,/~-])\d{1,2}(?:(?:[ \t]*[.·][ \t]*|[ \t]+)\d{1,2})+(?![A-Za-z0-9.])/g
/** 4번 5번 */
const NTH_LEVEL = /(?<!\d)\d{1,2}[ \t]*번(?:[ \t]*[,./~-]?[ \t]*\d{1,2}[ \t]*번)+/g
/** 레벨 칸 바로 뒤에 남은 숫자(1~12): 레벨을 일부만 칸으로 바꾼 틀(L{레벨} 5). 소수(1.5cc) · 2부위 · 2 level은 아니다 */
const SPLIT_LEVEL = /\{레벨\}[ \t]*[.,/~·-]?[ \t]*(?:1[0-2]|[1-9])(?!\d|\.\d|(?<=[1-3])[ \t]*(?:부위|분절|번째|levels?|sites?))/gi
/** 레벨 뒤에 적은 L(MBB L4,5 L). ownHits는 숫자 뒤 L을 부피(1 L)로 보아 못 찾는다 */
const TAIL_L = /(?<![A-Za-z0-9])[CTLS]?\d[\d.,/~ \t-]*[ \t]L(?![A-Za-z0-9/-]|[ \t]*\d)/
/** 한 시술씩 끊는 자리: 줄 · 쉼표(L4, 5는 아님) · + · & · 및 */
const PART_CUT = /\n|,(?![ \t]*\d)|[+&]|(?<=[ \t])(?:및|\/)(?=[ \t])/
/** 허리에서 홀로 선 L 뒤에 오는 시술 이름(L MBB · L SNRB · L TFESI) */
const BACK_PROC = /(?:MBB|NRB|PDNB|ESI|RFA?)(?![A-Za-z])/i
/** 숫자 묶음 바로 뒤에 오면 레벨이 아닌 세는 말(2-3회 · 1~2주 뒤 · 1/2 amp). 회전 · 차단 · 주사 · 일측 · 분절 · 초음파는 세는 말이 아니다 */
const COUNTED = /^[ \t]*(?:(?:회|차례|차|주|일|개월|년|시간|분|초|개|곳|군데|타|병|알|정|봉|팩)(?:간|씩|차|째|정도|이상|이내|마다|뒤|후|에|로|를|을|은|는|도|동안|만)?(?![가-힣])|(?:cc|ml|mg|g|cm|mm|amps?|vials?|shots?|points?|weeks?|wks?|days?|times?|hrs?|min|bottles?|joules?|m?J|Hz|bar|kg)(?![A-Za-z])|%|앰플)/i
/** 부위 번호: 3rd finger · 5th rib · index finger · 엄지 · 2지. 중지 · 약지는 '투약 중지' · '복약지도'와 헷갈려 보지 않는다 */
const OWN_NUMBER = /(?<![A-Za-z0-9])\d+(?:st|nd|rd|th)(?:[ \t]*(?:finger|toe|rib|digit))?(?![A-Za-z])|(?<![A-Za-z])(?:thumb|(?:index|middle|ring|little)[ \t]+finger)(?![A-Za-z])|엄지|검지|(?<![0-9A-Za-z가-힣])제?[1-5]수?지(?![가-힣])/gi

/** 1~12에서 하나씩 느는 숫자들(3 · 4 · 5) */
const rising = (numbers: readonly number[]) => numbers.every((n, i) => n >= 1 && n <= 12 && (i === 0 || n === numbers[i - 1] + 1))

/**
 * 글에 글자로 남은 그 환자 값(memo-learn-value design.md 1절). 칸 {좌우}·{레벨}·{부위}는 값이 아니고, 부위로 잘못 읽히는 말(NOT_VALUE)은 같은 길이의 빈칸으로 지우고 본다.
 * 차트 말 사전(REGION)은 시술 이름(SSNB · CPB)까지 부위로 읽어 쓰지 않는다
 */
function ownHits(text: string, words: SlotWords, tpl: PhraseTemplates): OwnHit[] {
  const body = text.replace(NOT_VALUE, (hit) => ' '.repeat(hit.length))
  const hits: OwnHit[] = []
  const add = (source: string, re: RegExp, slot: SlotKey, valueOf: (hit: RegExpExecArray) => { value: string; region?: string } | null) => {
    for (const hit of source.matchAll(re)) {
      const found = valueOf(hit)
      if (found) hits.push({ at: hit.index, end: hit.index + hit[0].length, slot, ...found })
    }
  }
  const side = (word: string) => ({ value: `side:${sideOf(word)}` })
  const level = (word: string) => ({ value: `level:${squash(word)}` })
  const counted = (hit: RegExpExecArray) => COUNTED.test(body.slice(hit.index + hit[0].length))

  // 좌우: 낱말(어느 표기든) · 병원 표기 · 부위에 붙여 쓴 한 글자 · 괄호 속 · 홀로 선 R · L. 부위가 이미 {부위}가 된 글에서도 본다(R {부위})
  for (const [re, meaning] of SIDE_ANY) add(text, new RegExp(re.source, 'gi'), '좌우', () => ({ value: `side:${meaning}` }))
  add(body, new RegExp(wordsOf(words.side), 'g'), '좌우', (hit) => side(hit[0]))
  const sites = [...sitePairs(tpl), ...Object.entries(REGION_SHORT).filter(([, name]) => name.length >= 2), ...PLAIN_SITES]
  const regionOf = new Map([...sites].reverse().map(([key, word]) => [word.toLowerCase(), key]))
  const names = [...regionOf.keys()].sort((a, b) => b.length - a.length)
  const korean = names.filter((word) => /[가-힣]$/.test(word)).map(reEsc).join('|')
  const english = names.filter((word) => !/[가-힣]$/.test(word)).map(reEsc).join('|')
  // 뒤에 조사가 붙어도 본다(무릎에 · knee에)
  const anySite = `(?:${korean || '(?!)'})|(?:${english || '(?!)'})(?![A-Za-z0-9-])`
  add(body, new RegExp(`(?<![A-Za-z0-9가-힣])([좌우양]|rt|lt|both|bil|[rlb])[ \\t.)-]*(?=${anySite}|${SIDED_ONLY}|\\{부위\\})`, 'gi'), '좌우', (hit) => side(hit[1]))
  add(body, PAREN_SIDE, '좌우', (hit) => side(hit[1]))
  add(body, LONE_SIDE, '좌우', (hit) => side(hit[0]))
  add(body, LONE_KO_SIDE, '좌우', (hit) => side(hit[1]))
  add(body, DASH_SIDE, '좌우', (hit) => side(hit[0]))

  // 레벨: 척추 글자가 붙은 것 · 시술 준말에 붙은 것 · 글자 없는 묶음(1~12만: 2,000타 · 10-15분은 아니다)
  add(body, LEVEL_HEAD, '레벨', (hit) => {
    // Vit C 500mg은 레벨이 아니다. 붙여 쓴 L45 · L345는 레벨이다
    const first = hit[0].match(/\d+/)![0]
    return (Number(first) >= 1 && Number(first) <= 12) || rising([...first].map(Number)) ? level(hit[0]) : null
  })
  add(body, GLUED_LEVEL, '레벨', (hit) => level(hit[0]))
  add(body, BARE_LEVEL, '레벨', (hit) => {
    const spine = hit[0].match(/\d+/g)!.every((n) => Number(n) >= 1 && Number(n) <= 12)
    return spine && !counted(hit) ? level(hit[0]) : null
  })
  add(body, GAP_LEVEL, '레벨', (hit) => (rising(hit[0].match(/\d+/g)!.map(Number)) && !counted(hit) ? level(hit[0]) : null))
  add(body, NTH_LEVEL, '레벨', (hit) => level(hit[0]))
  add(body, SPLIT_LEVEL, '레벨', (hit) => (counted(hit) ? null : level(hit[0])))

  // 부위: 이름(앞에 붙여 쓴 좌우는 위에서 보았다) · 번호
  add(body, new RegExp(`(?<![A-Za-z0-9가-힣-])(?:(?:[좌우양]|rt|lt|both|bil|[rlb])[ \\t.)-]*)?(${anySite})`, 'gi'), '부위', (hit) => {
    const region = regionOf.get(hit[1].toLowerCase())
    return region ? { value: `site:${region}`, region } : null
  })
  add(body, OWN_NUMBER, '부위', (hit) => ({ value: `number:${squash(hit[0])}` }))
  return hits.sort((a, b) => a.at - b.at)
}

/** 그 자리가 홀로 선 대문자 L인가(허리 표기일 수 있다) */
const loneL = (text: string, hit: OwnHit) => hit.slot === '좌우' && text.slice(hit.at, hit.end) === 'L'

/**
 * 글에 글자로 남은 그 환자 값에서 바꿀 틀(from)에 이미 있는 값과 조건에 있는 부위를 뺀 것. back이면 홀로 선 L은 허리 표기라 뺀다.
 * from의 홀로 선 L은 새 글의 L만 넘긴다: 'L MBB'를 이미 있는 왼쪽으로 세면 새로 적은 '왼쪽'이 넘어간다
 */
function leftHits(text: string, from: string, regions: readonly string[], words: SlotWords, tpl: PhraseTemplates, back = false): OwnHit[] {
  const old = ownHits(from, words, tpl)
  const had = new Set(old.filter((hit) => !loneL(from, hit)).map((hit) => hit.value))
  const passL = back || old.some((hit) => loneL(from, hit))
  return ownHits(text, words, tpl).filter((hit) => !(passL && loneL(text, hit)) && !had.has(hit.value) && !(hit.region && regions.includes(hit.region)))
}

/**
 * 다른 진료에도 쓸 글(문구 틀 · 학습 문장)에 글자로 남은 그 환자 값의 칸 종류(memo-learn-batch). 비면 써도 된다.
 * from = 그 자리의 지금 글, regions = 그 글이 쓰일 부위, back = 홀로 선 L이 허리 표기인가(backOnly)
 */
export function leftValues(text: string, words: SlotWords, tpl: PhraseTemplates, opts: { from?: string; regions?: readonly string[]; back?: boolean } = {}): SlotKey[] {
  return [...new Set(leftHits(text, opts.from ?? '', opts.regions ?? [], words, tpl, opts.back).map((hit) => hit.slot))]
}

/**
 * 사람이 적은 메모(memo)의 홀로 선 L이 모두 허리 표기인가: 쉼표로 끊은 그 조각에 레벨이나 허리 시술 이름이 있고, 그 조각에 좌우가 따로 있거나(L MBB both 4,5) 그 진료가 왼쪽이 아니다.
 * visit = 그 진료의 차트 글 · 우리 메모. 왼쪽 진료의 'L MBB 4,5'는 왼쪽일 수 있어 아니라고 본다. 차트가 좌우 없이 'L MBB 4,5'뿐이어도 왼쪽일 수 있다고 본다.
 * 레벨 뒤에 적은 L('MBB L4,5 L')은 늘 왼쪽이다
 */
export function backOnly(memo: string, visit: string, words: SlotWords, tpl: PhraseTemplates): boolean {
  const read = (part: string) => {
    const sides = ownHits(part, words, tpl).filter((hit) => hit.slot === '좌우')
    const lone = sides.filter((hit) => loneL(part, hit))
    return { sides, lone, tail: TAIL_L.test(part), own: sides.length > lone.length || part.includes('{좌우}') }
  }
  const left = visit.split(PART_CUT).map(read).some(({ sides, lone, tail, own }) => sides.some((hit) => hit.value === 'side:lt' && !lone.includes(hit)) || (!own && (tail || lone.length > 0)))
  return memo.split(PART_CUT).every((part) => {
    const { lone, tail, own } = read(part)
    if (tail) return false
    if (!lone.length) return true
    const level = BACK_PROC.test(part) || part.includes('{레벨}') || [...part.matchAll(/\d+/g)].some((hit) => Number(hit[0]) >= 1 && Number(hit[0]) <= 12 && !COUNTED.test(part.slice(hit.index + hit[0].length)))
    return level && (own || !left)
  })
}

/**
 * 배울 문장에 글자로 남은 그 환자 값의 칸 종류(memo-learn-value AC-19001.1~.4, 나온 차례 · 겹침 없음). 비면 배워도 된다.
 * 바꿀 줄 틀(from)에 이미 있는 값은 그 글자가 있는 줄에만 쓰이고, 조건에 있는 부위는 그 부위 환자에게만 쓰이므로 뺀다.
 * 더한 줄의 앞 줄 틀(after)은 보지 않는다: 앞 줄을 못 찾은 진료에도 끝에 더한다
 */
function ownSlots(line: LearnDraftLine, when: LearnWhen, input: AutoLearnInput): SlotKey[] {
  const { words, phrases } = input
  // 차트를 모르니 왼쪽 진료로 보고, 좌우가 따로 있는 줄(L-MBB {레벨} {좌우})의 L만 허리 표기로 넘긴다
  const back = backOnly(line.to, 'Lt', words, phrases.TPL)
  return [...new Set(leftHits(line.to, line.from, when.regions, words, phrases.TPL, back).map((hit) => hit.slot))]
}

/** 그 환자 값을 뺀 글자 · 숫자만(값만 더한 고침인지 견준다) */
function withoutOwn(text: string, input: AutoLearnInput): string {
  const chars = text.split('')
  for (const hit of ownHits(text, input.words, input.phrases.TPL)) chars.fill(' ', hit.at, hit.end)
  return chars.join('').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
}

/**
 * 저절로 학습이 보는 줄: drafts에서 배울 문장에 그 환자 값이 글자로 남는 바꿈 · 더함은 값만 고침(skip 'value', own = 남은 칸 종류)이다. 문장째 배우면 같은 처방의 다른 환자 메모에 그 값이 나온다.
 * 학습이 쓴 줄에 그 환자 값만 더하거나 바꾼 것은 그 학습 탓이 아니라 잇달아 고침(miss)으로 세지 않는다(AC-19002.3).
 * 학습 창 · 저절로 맞추기 증거(learnLines)는 그대로다(AC-19001.5). 묶음 학습 · 예시로 만들기(keepValues)도 그대로다(AC-19001.6)
 */
function autoDrafts(input: AutoLearnInput): Draft[] {
  if (input.keepValues) return drafts(input)
  return drafts(input).map((draft) => {
    const { line, base, diff } = draft
    if (line.skip || line.kind === 'remove') return draft
    const own = ownSlots(line, lineWhen(base, input), input)
    if (!own.length) return draft
    const onlyValue = diff.kind === 'replace' && withoutOwn(diff.old, input) === withoutOwn(diff.new, input)
    return { ...draft, line: { ...line, skip: 'value', own, miss: onlyValue ? null : line.miss } }
  })
}

/** 저절로 학습이 보는 줄(autoLearn과 같은 셈, Worker의 값만 고친 칸 종류가 쓴다) */
export function autoLines(input: AutoLearnInput): LearnDraftLine[] {
  return autoDrafts(input).map((draft) => draft.line)
}

/** 후보·학습 조건(claim-memo-tune design.md 4-2): 바탕 엔진 줄의 줄 정보에 처방 코드·부위가 있으면 그것만(그 줄에서 본다), 없으면 진료 전체 */
function lineWhen(base: string, input: AutoLearnInput): LearnWhen {
  const fact = base ? input.facts?.find((row) => row.line.trim() === base.trim()) : undefined
  const codes = [...new Set((fact?.codes ?? []).map((code) => code.toUpperCase()))]
  const regions = [...new Set((fact?.regions ?? []).filter((key) => LEARN_REGIONS.includes(key)))]
  if (codes.length || regions.length) return { codes, regions, chartWords: [], withCodes: [], doctors: [], line: true }
  return { codes: [...input.when.codes], regions: [...input.when.regions], chartWords: [...input.when.chartWords], withCodes: [...input.when.withCodes], doctors: [...input.when.doctors] }
}

/** 띠 '줄 보기' 한 줄(AC-9408.1): 사람이 한 고침과 그 진료의 옛 줄·새 줄 글. 환자 글자가 있어 화면에만 둔다 */
export type LearnLine = { kind: LearnKind; old: string; new: string }
/**
 * 저절로 학습 결과(claim-memo-tune design.md 4-2). seen = 후보로 볼 줄 고침(번호·날짜 없음, 저장 쪽이 후보·승격을 정한다), misses = 잇달아 고침이 느는 학습(겹침 없음),
 * style = 모양 고침 물음, personal = 개인정보라 학습하지 않은 줄 수, valueOnly = 값만·두 값·약 넣음으로 학습하지 않은 줄 수, lines = seen마다 띠 '줄 보기'
 */
export type AutoLearn = { seen: AutoRule[]; misses: string[]; style: StyleChange[]; personal: number; valueOnly: number; lines: LearnLine[] }

/**
 * 저절로 학습(design.md 5-1절, AC-9301.1·AC-9301.5·AC-9303.1, claim-memo-tune design.md 4절). 보이던 글과 고친 글의 줄마다 autoDrafts로 셈한다:
 * 학습하지 않는 줄(빈칸·빈칸 수·모양·되돌림·값·글자로 남은 그 환자 값·두 값·약·개인정보·빈 틀)은 건너뛰고, 나머지는 줄 조건(없으면 진료 전체)의 후보(seen)다.
 * 조건이 하나도 없는 줄은 후보가 아니다. 받은 값은 고치지 않는다
 */
export function autoLearn(input: AutoLearnInput): AutoLearn {
  const rows = autoDrafts(input)
  const style: StyleChange[] = []
  const misses: string[] = []
  const seen: AutoRule[] = []
  const lines: LearnLine[] = []
  for (const { line, base, diff } of rows) {
    if (line.style && !style.some((item) => item.field === line.style!.field && item.from === line.style!.from && item.to === line.style!.to)) style.push(line.style)
    if (line.miss && !misses.includes(line.miss)) misses.push(line.miss)
    if (line.skip) continue
    const when = lineWhen(base, input)
    if (whenCount(when) === 0) continue
    if (seen.some((rule) => rule.kind === line.kind && rule.from === line.from && rule.after === line.after && rule.to === line.to && sameWhen(rule.when, when))) continue
    seen.push({ name: learnName(when), kind: line.kind, from: line.from, to: line.to, after: line.after, when, on: true, left: 3 })
    lines.push({ kind: diff.kind, old: diff.old, new: diff.new })
  }
  const personal = rows.filter(({ line }) => line.skip === 'personal').length
  const valueOnly = rows.filter(({ line }) => line.skip === 'value' || line.skip === 'many' || line.skip === 'drug').length
  return { seen, misses, style, personal, valueOnly, lines }
}

/**
 * 끝낸 글에서 지킨 학습(claim-memo-tune design.md 4-4, AC-9407.2): 쓰인 학습(used, 겹침은 한 번) 가운데 바꿈·더함은 그 문장 틀(to)과 맞는 줄이 있으면,
 * 뺌은 그 줄 틀(from)과 맞는 줄이 없으면 지킴이다. 틀로 맞추므로 값만 고친 줄도 지킴이다. 목록에 없는 번호는 뺀다
 */
export function keptLearned(input: { used: readonly string[]; rules: readonly LearnRule[]; text: string; words: SlotWords }): string[] {
  const lines = input.text.split('\n').filter((line) => line.trim())
  const hit = (pattern: string) => lines.some((line) => matchPattern(pattern, line, input.words) !== null)
  const kept: string[] = []
  for (const id of input.used) {
    const rule = input.rules.find((item) => item.id === id)
    if (!rule || kept.includes(id)) continue
    if (rule.kind === 'remove' ? !hit(rule.from) : hit(rule.to)) kept.push(id)
  }
  return kept
}

// ── 반대 증거·되돌림(claim-memo-tune design.md 11-2, REQ-9416) ─────────────

/** 줄 틀을 볼 규칙: 학습(LearnRule)·후보(LearnWait) 모두 */
type FromRule = Pick<LearnRule, 'id' | 'kind' | 'from' | 'when'>
/** 글의 줄 모음: 줄마다 앞뒤 빈칸을 빼고 빈 줄은 뺀다 */
const trimmedLines = (text: string) => new Set(text.split('\n').map((line) => line.trim()).filter(Boolean))

/**
 * 엔진 글에서 규칙(후보·학습)의 줄 틀(from)·조건이 잡는 엔진 줄(앞뒤 빈칸 뺀 글, 규칙마다 글 차례로 한 번씩). 바꿈·뺌만 본다.
 * 조건은 덧씌우기와 같다(when.line이면 처방 코드·부위를 그 줄의 줄 정보로, 줄 정보가 없으면 진료 전체로). 켠 조건이 없는 규칙·줄 틀이 빈 규칙·줄 더함은 뺀다.
 * 한 줄을 여러 규칙이 잡으면 모두에 센다. 쉼·켜짐은 보지 않는다. 한 줄 모드(oneLine)는 글 전체가 한 줄이다. 잡은 줄이 없는 규칙은 없다(열쇠는 규칙 차례)
 */
export function fromHits(engine: string, rules: readonly FromRule[], ctx: LearnContext, lineJoin: string | undefined): Map<string, string[]> {
  const hits = new Map<string, string[]>()
  const live = rules.filter((rule) => rule.kind !== 'add' && rule.from && rule.when && whenCount(rule.when) > 0)
  if (!live.length) return hits
  const codes = new Set([...ctx.codes].map((code) => code.toUpperCase()))
  const chart = squash(ctx.chartText)
  const oneLine = lineJoin === 'oneLine'
  const lines = oneLine ? [engine] : engine.split('\n')
  const factAt = oneLine ? lines.map(() => null) : factsOfLines(lines, ctx.facts)
  const bodies = lines.map((line) => splitMark(line, ctx.words.mark).body)
  for (const rule of live) {
    if (!rule.when.line && !whenMet(rule.when, ctx, codes, chart)) continue
    const found: string[] = []
    lines.forEach((line, i) => {
      if (!bodies[i] || !matchPattern(rule.from, bodies[i], ctx.words)) return
      if (rule.when.line && !whenMet(rule.when, ctx, codes, chart, factAt[i])) return
      const key = line.trim()
      if (!found.includes(key)) found.push(key)
    })
    if (found.length) hits.set(rule.id, found)
  }
  return hits
}

/**
 * 반대 증거(AC-9416.1·AC-9416.2): 끝낸 글(text)의 줄 모음(앞뒤 빈칸 뺌)에 그 후보의 fromHits 엔진 줄이 하나라도 그대로 남은 바꿈·뺌 후보 번호(겹침 없음, 후보 목록 차례).
 * 줄 더함 후보는 줄 틀이 없어 보지 않는다. 받은 값은 고치지 않는다
 */
export function counterWaits(input: { waits: readonly LearnWait[]; engine: string; text: string; ctx: LearnContext; lineJoin: string | undefined }): string[] {
  const hits = fromHits(input.engine, input.waits, input.ctx, input.lineJoin)
  if (!hits.size) return []
  const done = trimmedLines(input.text)
  const out: string[] = []
  for (const wait of input.waits) {
    if (!out.includes(wait.id) && hits.get(wait.id)?.some((line) => done.has(line))) out.push(wait.id)
  }
  return out
}

/**
 * 되돌림(AC-9416.3): 보이던 글에 쓰인 학습 가운데 고친 글(edited)이 엔진 글로 돌아간 학습 번호(겹침 없음, 쓰인 차례). 줄은 앞뒤 빈칸을 빼고 견준다.
 * origins(보이던 글의 줄 출처)에서 학습이 쓴 줄마다 — 바꿈: 엔진 줄 ≠ 학습 줄이고 엔진 줄은 고친 글에 있고 학습 줄은 없음 · 더함: 학습 줄이 고친 글에 없음.
 * 뺌(used에 있는 것): 그 학습의 fromHits 엔진 줄이 하나라도 고친 글에 있음. 목록에 없는 학습은 뺀다. 받은 값은 고치지 않는다
 */
export function revertedLearned(input: {
  engine: string
  origins: readonly LineOrigin[]
  used: readonly string[]
  rules: readonly LearnRule[]
  edited: string
  ctx: LearnContext
  lineJoin: string | undefined
}): string[] {
  const edited = trimmedLines(input.edited)
  const ruleOf = (id: string | null) => (id ? input.rules.find((rule) => rule.id === id) : undefined)
  const found = new Set<string>()
  for (const origin of input.origins) {
    const rule = ruleOf(origin.rule)
    if (!rule) continue
    const mine = origin.line.trim()
    if (rule.kind === 'replace') {
      const engine = (origin.engine ?? '').trim()
      if (engine && engine !== mine && edited.has(engine) && !edited.has(mine)) found.add(rule.id)
    } else if (rule.kind === 'add' && mine && !edited.has(mine)) found.add(rule.id)
  }
  const removers = input.used.flatMap((id) => {
    const rule = ruleOf(id)
    return rule?.kind === 'remove' ? [rule] : []
  })
  for (const [id, lines] of fromHits(input.engine, removers, input.ctx, input.lineJoin)) {
    if (lines.some((line) => edited.has(line))) found.add(id)
  }
  // 쓰인 차례(used). used에 없는 번호(출처에만 있는 것)는 그 뒤에 찾은 차례로
  return [...new Set([...input.used.filter((id) => found.has(id)), ...found])]
}

/** 메모 글의 빈칸 수([… 확인]·[약 확인: 이름], AC-9307.1·claim-memo-tune AC-9413.1) */
export function holeCount(text: string): number {
  return text.match(new RegExp(HOLE.source, 'g'))?.length ?? 0
}

// ── 개인정보·한도(design.md 2절) ─────────────

const PHONE = /0\d{1,2}-?\d{3,4}-?\d{4}/
const NATIONAL_ID = /\d{6}-?[1-4]\d{6}/
const MAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/

/**
 * personalHit을 여러 글에 쓸 때(specs/memo-book design.md 1-2, AC-10501.3): 금지어를 한 번만 다듬고(띄어쓰기 지움 · 소문자, 2자 미만 버림)
 * 글마다 personalHit과 같은 판정을 하는 함수를 돌려준다
 */
export function personalTest(forbidden: readonly string[]): (text: string) => boolean {
  const words = [...new Set(forbidden.map((term) => squash(String(term ?? ''))))].filter((word) => word.length >= 2)
  return (text) => {
    if (PHONE.test(text) || NATIONAL_ID.test(text) || MAIL.test(text)) return true
    if (!words.length) return false
    const plain = squash(text)
    return words.some((word) => plain.includes(word))
  }
}

/** 학습에 저장하면 안 되는 글인가(AC-9301.5): 전화·주민번호·메일 모양, 또는 그 진료의 환자 이름·차트번호(2자 이상, 대소문자·띄어쓰기 무시) */
export function personalHit(text: string, forbidden: readonly string[]): boolean {
  return personalTest(forbidden)(text)
}

/** 저장하려는 병원 문구가 한도를 넘는가(AC-9304.3·AC-9403.5): 학습 300개 · 후보 100개 · 처음 학습 종류 2000개 · 설정 글자 200만 자. 서버의 크기 제약(pg_column_size)은 저장 실패로 알린다 */
export function overLearnLimit(next: Phrases): boolean {
  return (
    (next.learned?.length ?? 0) > LEARN_MAX ||
    (next.learnWait?.length ?? 0) > LEARN_WAIT_MAX ||
    (next.learnKinds?.length ?? 0) > LEARN_KINDS_MAX ||
    JSON.stringify(next).length > PHRASES_MAX_CHARS
  )
}
