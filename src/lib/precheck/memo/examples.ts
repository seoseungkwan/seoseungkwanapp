import type { Visit } from '@/types/precheck'
import { autoLearnId, fieldPath, parsePath } from './autoFields'
import { siteKeyOf, templateFieldOf, toEngineTemplate } from './autoTemplate'
import { createMemoEngine } from './engine'
import { applyLearned, autoLearn, backOnly, LEARN_REGIONS, leftValues, lineSlots, oddSides, overLearnLimit, personalTest, slotWords, styleChange, toPattern, type LineOrigin, type SlotWords } from './learn'
import { activeGap } from './lineGap'
import { answersOf, applyAnswers, KLG_TEMPLATES, MARK_CHOICES, type Answers } from './onboarding/answers'
import { readMemo } from './onboarding/readMemo'
import { diffPhrases, validatePhrases } from './phrases'
import type { LearnRule, LineFact, MemoCode, MemoVisit, PhraseDiff, Phrases } from './types'

// 예시로 청구메모 설정 만들기(specs/memo-examples REQ-16501 · REQ-16502). 웹앱 설정 › 병원 문구 '예시로 만들기' 탭과 바탕화면 청구메모 설정 HTML 도구가 함께 쓰는 순수 모듈.
// 사람이 전자차트에서 붙인 차트 글 · 처방 목록 · 그때 쓰고 싶은 청구메모로 병원 문구(phrases)를 맞춘다.
// 새 셈법은 작게만 만들고 저장소의 고를 수 있는 값(answers.ts)과 셈(readMemo · styleChange · toEngineTemplate · templateFieldOf · autoLearn · applyLearned)을
// 하나씩 대 보아, 예시 메모가 더 맞게 되는 고침만 받는다. 이미 맞던 예시를 깨는 고침 · '[… 확인]' 구멍을 내는 고침 · 개인정보 모양이 든 고침은 받지 않는다.
// 예시 글은 받기만 하고 결과(phrases)에 넣지 않는다 — 틀 · 학습 줄은 좌우 · 레벨 값과 숫자가 글자로 남은 것을 받지 않는다.
// 환자 자료 구역: 네트워크 · console · 브라우저 저장소 · React · Next · supabase를 쓰지 않는다

// ── 붙인 글 다듬기 ─────────────

/** 예시 하나: 차트 글(그대로 붙인 글) · 처방(붙인 처방 목록이나 '코드 수량' 줄) · 그 진료에 실제로 쓴 청구메모 */
/**
 * 예시 하나: 차트 글 · 처방 · 원하는 메모. pin은 그 예시의 시술 문장(틀)을 넣을 곳이다 —
 * 없으면 공통 칸(Central · Peripheral 등) 가운데 맞는 곳, 'region'이면 그 예시 시술 부위의 부위별 문구(TPL.byRegion), 'code'면 그 예시 시술 코드의 코드별 메모 문구(CODEMAP memo)
 */
export type Example = { chart: string; rx: string; memo: string; pin?: 'region' | 'code' }

/** 차트 글: 줄마다 탭 · 여러 빈칸 · 전각 빈칸을 한 칸으로, 앞뒤 빈칸을 떼고 빈 줄은 뺀다 */
export function cleanChart(text: string): string {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[\t \u00a0\u3000]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

/** 읽은 처방 한 줄 */
export type RxRead = { code: string; qty: number }

/**
 * 코드 모양: 대문자 1~4자 + 숫자 2~8자(+ 뒤 글자 셋까지 · -숫자), 숫자만 9자(약 코드), 또는 !로 시작하는 코드(다른 의원 비트 코드).
 * 소문자로 붙인 코드는 사전에 있을 때만 받는다(이름 낱말을 코드로 읽지 않게)
 */
const CODE_SHAPE = /^(?:[A-Z]{1,4}\d{2,8}[A-Z0-9]{0,3}(?:-\d{1,3})?|\d{9}|![\p{L}\p{N}._+*()/-]{2,39})$/u
/** 수량: 코드 바로 뒤의 작은 수(99 이하, 소수 둘째 자리까지). '×2' · 'x2' · '*2'도 받는다. 쉼표가 든 수(금액)는 수량이 아니다 */
const QTY = /^[x×*]?(\d{1,2}(?:\.\d{1,2})?)$/i

/**
 * 붙인 처방 목록에서 코드와 수량 읽기. 줄을 빈칸 · 탭 · 쉼표 · 세로줄 · 쌍반점으로 끊어, 사전 코드(known, 대소문자 상관없이)나 코드 모양 낱말을 코드로 보고
 * 바로 뒤 낱말이 작은 수면 그 수량(없으면 1)으로 읽는다. 이름 · 금액 · 머리 줄은 건너뛴다. 사전 코드는 사전 글자 그대로 돌려준다
 */
export function readRx(text: string, known: Iterable<string> = []): RxRead[] {
  const byUpper = new Map<string, string>()
  for (const code of known) byUpper.set(code.toUpperCase(), code)
  const out: RxRead[] = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const tokens = line
      .replace(/[\u00a0\u3000]/g, ' ')
      .split(/[\s,|;]+/)
      .filter(Boolean)
    for (let at = 0; at < tokens.length; at++) {
      const token = tokens[at]
      const dictionary = byUpper.get(token.toUpperCase())
      if (dictionary === undefined && !CODE_SHAPE.test(token)) continue
      const qty = at + 1 < tokens.length ? QTY.exec(tokens[at + 1]) : null
      const value = qty ? Number(qty[1]) : 1
      out.push({ code: dictionary ?? token, qty: value > 0 ? value : 1 })
      if (qty) at++
    }
  }
  return out
}

/** 읽은 처방 → '코드 수량' 줄(앱 '메모 시험' 처방 칸 모양) */
export const rxLines = (rows: readonly RxRead[]): string => rows.map((row) => `${row.code} ${row.qty}`).join('\n')

/** 읽은 코드 글: 'LA358 ×2, LA272 ×1' */
export const rxShown = (rows: readonly RxRead[]): string => rows.map((row) => `${row.code} ×${row.qty}`).join(', ')

// ── 메모 견주기 ─────────────

/** 줄 앞 기호로 볼 글자(처음 질문 고르기 기호 + 흔한 글머리 기호) */
const MARKS = [...new Set<string>([...MARK_CHOICES, '•', '●', '■', '▪', '►', '◇', '○', '◎', '★', '☆', 'ㆍ'])]

/** 줄 앞 기호를 뗀 몸(빈칸은 하나로, 앞뒤 빈칸도 뗀다). '-5'처럼 숫자 앞 붙임표는 기호가 아니다 */
export function lineBody(line: string): string {
  const body = String(line ?? '').replace(/[\t \u00a0\u3000]+/g, ' ').trim()
  const mark = MARKS.find((item) => body.startsWith(item))
  return mark && !(mark === '-' && /^-\d/.test(body)) ? body.slice(mark.length).trim() : body
}

/** 견주는 글: 줄마다 앞 기호 · 앞뒤 빈칸을 떼고 빈칸을 하나로, 빈 줄은 뺀다 */
export const memoKey = (text: string): string =>
  String(text ?? '')
    .split(/\r?\n/)
    .map(lineBody)
    .filter(Boolean)
    .join('\n')

/** 원하는 메모와 만든 메모가 같은가(줄 앞 기호 · 빈칸 · 빈 줄은 보지 않는다) */
export const same = (wanted: string, got: string): boolean => memoKey(wanted) === memoKey(got)

/** 두 글 사이 거리(글자 넣기 · 빼기 · 바꾸기 수). 고침이 메모를 원하는 글에 가깝게 하는지 잰다 */
function distance(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length || !b.length) return a.length + b.length
  let prev = new Uint32Array(b.length + 1)
  let next = new Uint32Array(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    next[0] = i
    const ch = a.charCodeAt(i - 1)
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (ch === b.charCodeAt(j - 1) ? 0 : 1))
    ;[prev, next] = [next, prev]
  }
  return prev[b.length]
}

// ── 예시 메모 만들기(웹앱 청구 화면과 같은 셈: 엔진 글 + 학습 줄 덧씌우기) ─────────────

/** 예시 한 건의 가짜 진료(앱 tryVisit과 같은 모양: 처방은 모두 급여, 이름은 사전 메모 이름). 환자 자료가 아니다 */
function visitOf(example: Example, phrases: Phrases, n: number): Visit {
  const lines = cleanChart(example.chart).split('\n').filter(Boolean)
  const codemap = phrases.CODEMAP ?? {}
  return {
    key: `ex${n + 1}`,
    chart: '1',
    date: '2026-01-05',
    month: '2026-01',
    name: '예시',
    lines,
    hints: lines.map(() => null),
    rx: readRx(example.rx, knownCodes(phrases)).map(({ code, qty }) => ({ code, name: Object.hasOwn(codemap, code) ? codemap[code].n : code, qty, benefit: true, pay: '급여' })),
    dx: [],
    memosInBit: [],
  }
}

/** 그 진료의 부위 키(workers/precheck/learnJobs.ts visitRegions와 같은 셈: 메모 부위 조각, 목+어깨 묶음은 둘 다) */
function visitRegions(visit: MemoVisit): string[] {
  const keys: string[] = []
  const add = (key: string) => {
    if (LEARN_REGIONS.includes(key) && !keys.includes(key)) keys.push(key)
  }
  for (const part of visit.memos) {
    if (part.rg === 'cx_sh') ['cervical', 'shoulder'].forEach(add)
    else add(part.rg)
    for (const sub of part.sub ?? []) add(sub.rg)
  }
  return keys
}

type Drawn = { text: string; origins: LineOrigin[]; facts: LineFact[]; visit: MemoVisit }

/**
 * 설정 하나로 예시를 그리는 셈(엔진은 한 번만 만든다). 덧씌우기는 learnJobs.ts overlayVisit · learnContext와 같은 값이다. 틀린 설정이면 던진다.
 * need 'text' = 글만 쓴다: 켠 학습 줄이 없으면 덧씌우기가 글을 바꾸지 않으므로 줄 정보(lineFacts) · 덧씌우기를 건너뛴다(origins · facts는 빈 목록)
 */
function drawer(phrases: Phrases, need: 'all' | 'text' = 'all'): (example: Example, n: number) => Drawn {
  const engine = createMemoEngine(phrases, {})
  const rules = Array.isArray(phrases.learned) ? phrases.learned : []
  const plain = need === 'text' && !rules.some((rule) => rule.on)
  const words = plain ? null : slotWords(phrases)
  return (example, n) => {
    const visit = engine.prepareVisit(visitOf(example, phrases, n))
    const text = engine.fullText(visit)
    if (plain || !words) return { text, origins: [], facts: [], visit }
    const facts = engine.lineFacts(visit)
    const ctx = { codes: new Set(visit.rx.map((line) => line.code.toUpperCase())), regions: new Set(visitRegions(visit)), chartText: visit.lines.join('\n'), doctors: visit.doctors ?? [], words, facts, lineGap: activeGap(phrases.TPL) }
    const out = applyLearned(text, rules, ctx, phrases.TPL.lineJoin, 'origins')
    return { text: out.text, origins: out.origins, facts, visit }
  }
}

/**
 * 예시 한 건의 결과: 원하는 메모 · 그 설정으로 만든 메모 · 같은가, 그 예시 처방의 사전에 없는 코드(unknown) · 지운 코드(deleted, CODEMAP_DEL) ·
 * 이번에 이름을 붙여 더한 코드(added), 맞추면 다른 예시를 깨는 예시 차례(conflicts, learnFromExamples만), 사람에게 보일 글(notes)
 */
export type ExampleResult = { wanted: string; got: string; same: boolean; unknown: string[]; deleted: string[]; added: AddedCode[]; conflicts: number[]; notes: string[] }
/** 예시로 이름을 붙여 사전에 더한 코드 */
export type AddedCode = { code: string; n: string; rg: string | null }

/** 처방 읽기에 쓸 사전 코드(사전 + 지운 코드: 소문자로 붙여도 그 코드로 읽는다) */
const knownCodes = (phrases: Phrases): string[] => [...Object.keys(phrases.CODEMAP ?? {}), ...(phrases.CODEMAP_DEL ?? [])]
const hasCode = (list: Iterable<string>, code: string) => [...list].some((item) => item.toUpperCase() === code.toUpperCase())

/** 그 예시 처방의 사전에 없는 코드 · 지운 코드(나온 차례, 겹침 없음) */
export function codeNotes(phrases: Phrases, example: Pick<Example, 'rx'>): { unknown: string[]; deleted: string[] } {
  const unknown: string[] = []
  const deleted: string[] = []
  for (const { code } of readRx(example.rx, knownCodes(phrases))) {
    if (hasCode(phrases.CODEMAP_DEL ?? [], code)) {
      if (!deleted.includes(code)) deleted.push(code)
    } else if (!hasCode(Object.keys(phrases.CODEMAP ?? {}), code) && !unknown.includes(code)) unknown.push(code)
  }
  return { unknown, deleted }
}

/** 결과 글: 더한 코드 · 지운 코드 · 처음 보는 코드 */
/** 받침이 있는 글로 읽히나(숫자는 우리말 읽기 0 영 · 1 일 · 3 삼 · 6 육 · 7 칠 · 8 팔, 영어는 L · M · N · R) — 조사 은/는 · 과/와 고르기 */
function hasFinal(word: string): boolean {
  const last = word.trim().slice(-1)
  if (!last) return false
  const code = last.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0
  if (/\d/.test(last)) return '013678'.includes(last)
  return /[lmnr]/i.test(last)
}
const topic = (word: string) => `${word}${hasFinal(word) ? '은' : '는'}`
const withWord = (word: string) => `${word}${hasFinal(word) ? '과' : '와'}`

/** '달라요'인 예시의 원하는 메모에 설정에 없는 좌우 표기가 있으면 까닭 한 줄(memo-learn-batch AC-19801.4) */
function sideNotes(memo: string): string[] {
  const words = oddSides(memo)
  if (!words.length) return []
  return [`${words.map((word) => `‘${word}’`).join(' · ')}${hasFinal(words[words.length - 1]) ? '은' : '는'} 설정에 없는 좌우 표기예요. 그대로 배우면 다른 환자 메모에도 나와서 넣지 않았어요. Rt · RT · 우측 가운데 하나로 적어 주세요`]
}

function notesOf(row: Pick<ExampleResult, 'unknown' | 'deleted' | 'added'>): string[] {
  return [
    ...row.added.map((item) => `새 코드 ${item.code} → ${item.n} 시술로 더함`),
    ...row.deleted.map((code) => `${topic(code)} 지운 코드라 메모에 안 넣어요`),
    ...row.unknown.map((code) => `처음 보는 코드 ${code} — 메모에 쓸 이름을 적어 주세요`),
  ]
}

/** 설정으로 예시마다 메모를 만들어 견준다. 틀린 설정이면 null(만든 메모 없음). added = 이번에 더한 코드(그 예시 처방에 든 것만 싣는다) */
export function checkExamples(phrases: Phrases, examples: readonly Example[], added: readonly AddedCode[] = []): ExampleResult[] | null {
  const checked = validatePhrases(phrases)
  if (!checked.ok) return null
  try {
    const draw = drawer(checked.value)
    return examples.map((example, n) => {
      const got = draw(example, n).text
      const codes = readRx(example.rx, knownCodes(phrases)).map((row) => row.code)
      const row = { ...codeNotes(phrases, example), added: added.filter((item) => hasCode(codes, item.code)) }
      const ok = same(example.memo, got)
      return { wanted: example.memo, got, same: ok, ...row, conflicts: [], notes: [...notesOf(row), ...(ok ? [] : sideNotes(example.memo))] }
    })
  } catch {
    return null
  }
}

// ── 처음 보는 코드 이름 붙이기(작은 보탬 셈) ─────────────

/** 시술 이름으로 보지 않을 낱말(좌우 · 가이드 · 등급 말, 진단 · 검사 · 점수 말 — AC-16502.5) */
const NOT_PROC = new Set(['RT', 'LT', 'BOTH', 'BIL', 'SONO', 'GUIDE', 'C-ARM', 'CARM', 'K-L', 'KL', 'GRADE', 'USG', 'US', 'LBP', 'HNP', 'HIVD', 'OA', 'MRI', 'CT', 'NRS', 'VAS'])
/** 시술 이름 모양: 대문자 두 자 이상(숫자 · 붙임표 섞임 가능), 소문자 없음 — 'GNB' · 'SSNB' · 'C-MBB' (레벨 'L4' · 'C5-6'은 아님) */
const PROC_WORD = /^[A-Z][A-Z0-9-]*[A-Z0-9]$/
const isProcWord = (word: string) => PROC_WORD.test(word) && (word.match(/[A-Z]/g)?.length ?? 0) >= 2 && !NOT_PROC.has(word)
const wordsOf = (text: string) => text.split(/[\s,()/·:;\[\]]+/).map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean)
const wordIn = (text: string, word: string) => wordsOf(text).some((item) => item.toUpperCase() === word.toUpperCase())
/** 사전 이름의 몸: 괄호 덧말과 빈칸을 뗀 대문자('SNRB(root)' → 'SNRB') */
const nameCore = (name: unknown) =>
  String(name ?? '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, '')
    .toUpperCase()
/** 낱말에 그 환자의 좌우 · 레벨이 들었나(RIGHT · R-GNB · MBBL4) — 시술 이름이 되면 그 처방의 다른 환자에게도 나온다(memo-learn-batch AC-19801.1) */
const ownValueIn = (phrases: Phrases) => {
  const words = slotWords(phrases)
  return (word: string) => leftValues(word, words, phrases.TPL).some((slot) => slot !== '부위')
}
/**
 * 그 낱말이 다른 시술 코드의 이름인가: 이 코드 이름(n · templateKey)에 그 낱말이 없고, 다른 시술 코드의 이름 몸이 그 낱말과 같다.
 * 그러면 그 낱말은 다른 시술 몫이라 이 코드 이름으로 쓰지 않는다
 */
function nameOfOther(codemap: Readonly<Record<string, MemoCode>>, code: string, word: string): boolean {
  const up = word.toUpperCase()
  const own = codemap[code]
  if ([own?.n, own?.templateKey].some((name) => wordIn(String(name ?? ''), word) || nameCore(name) === up)) return false
  return Object.entries(codemap).some(([other, row]) => other !== code && row.k === 'proc' && [row.n, row.templateKey].some((name) => nameCore(name) === up))
}

/** 그 낱말이 든 줄의 부위 말(siteKeyOf) — 차트 줄 → 원하는 메모 줄 → 차트 전체 차례 */
function regionOf(word: string, example: Example, phrases: Phrases): string | null {
  const chart = cleanChart(example.chart).split('\n')
  const memo = memoKey(example.memo).split('\n')
  const pools = [chart.filter((line) => wordIn(line, word)), memo.filter((line) => wordIn(line, word)), chart]
  for (const lines of pools) {
    for (const line of lines) {
      for (const item of wordsOf(line)) {
        const key = siteKeyOf(item, phrases)
        if (key) return key
      }
    }
  }
  return null
}

/**
 * 예시 처방의 처음 보는 코드(사전에도 지운 목록에도 없음)에 이름 붙이기. 그 예시에 처음 보는 코드가 하나뿐이고(숫자만인 약 코드는 빼고),
 * 원하는 메모의 시술 이름 낱말 가운데 그 예시의 아는 코드가 이미 설명하지 않는 것(지금 메모 · 아는 코드 이름에 없는 것)이 — 차트 글에도 있는 것을 먼저 — 꼭 하나일 때만
 * 시술(k proc)로 더한다. 부위는 그 낱말이 든 줄의 부위 말, 없으면 비움. 예시끼리 이름이 다르면 더하지 않는다.
 * 더한 뒤 그 코드가 든 예시들의 점수가 나아질 때만 받는다(AC-16502.5: 이름 모양만 보고 엉뚱한 낱말을 붙이지 않게)
 */
function nameUnknownCodes(phrases: Phrases, examples: readonly Example[]): { phrases: Phrases; added: AddedCode[] } {
  const picks = new Map<string, AddedCode | null>()
  /** 코드마다 그 코드가 든 예시 차례 */
  const where = new Map<string, number[]>()
  let draw: ((example: Example, n: number) => Drawn) | null = null
  try {
    draw = drawer(phrases)
  } catch {
    return { phrases, added: [] }
  }
  const ownValue = ownValueIn(phrases)
  examples.forEach((example, n) => {
    const { unknown } = codeNotes(phrases, example)
    if (!unknown.length) return
    if (unknown.length > 1 || /^\d+$/.test(unknown[0]) || !memoKey(example.memo)) {
      for (const code of unknown) picks.set(code, null)
      return
    }
    const code = unknown[0]
    where.set(code, [...(where.get(code) ?? []), n])
    const codemap = phrases.CODEMAP ?? {}
    const explained = new Set<string>()
    for (const word of wordsOf(memoKey(draw!(example, n).text))) explained.add(word.toUpperCase())
    for (const { code: known } of readRx(example.rx, knownCodes(phrases))) {
      const row = Object.hasOwn(codemap, known) ? codemap[known] : undefined
      for (const name of [row?.n, row?.templateKey]) if (typeof name === 'string') for (const word of wordsOf(name)) explained.add(word.toUpperCase())
    }
    const words = [...new Set(wordsOf(memoKey(example.memo)).filter((word) => isProcWord(word) && !explained.has(word.toUpperCase()) && !ownValue(word)))]
    const inChart = words.filter((word) => wordIn(cleanChart(example.chart), word))
    const name = inChart.length === 1 ? inChart[0] : inChart.length === 0 && words.length === 1 ? words[0] : null
    const pick = name ? { code, n: name, rg: regionOf(name, example, phrases) } : null
    const before = picks.get(code)
    picks.set(code, before === undefined ? pick : before && pick && before.n === pick.n ? before : null)
  })
  let next = phrases
  const added: AddedCode[] = []
  for (const pick of picks.values()) {
    if (!pick) continue
    const own = (where.get(pick.code) ?? []).map((n) => examples[n])
    const was = scoreOf(next, own)
    for (const rg of pick.rg ? [pick.rg, null] : [null]) {
      const row: MemoCode = { n: pick.n, k: 'proc', rg }
      const tried = { ...next, CODEMAP: { ...next.CODEMAP, [pick.code]: row } }
      const now = scoreOf(tried, own)
      if (!was || !now || !better(now, was)) continue
      next = tried
      added.push({ ...pick, rg })
      break
    }
  }
  return { phrases: next, added }
}

/** 차트 글 · 처방 한 건의 메모(메모 시험 칸). 틀린 설정 · 엔진 오류면 null */
export function memoFor(phrases: Phrases, chart: string, rx: string): string | null {
  return checkExamples(phrases, [{ chart, rx, memo: '' }])?.[0].got ?? null
}

// ── 고침 후보 ─────────────

/** 고침 하나: 어느 설정에도 다시 댈 수 있는 셈(되대 보기로 필요 없는 고침을 뺀다). target = 그 고침을 만든 예시(먼저 그 예시만 대 본다) */
type Step = { apply(phrases: Phrases): Phrases | null; target?: number }

/** 같은 틀로 볼 문구 칸(Central · Peripheral · 공통 · SNB · CPB) */
const FRAME_KEYS = ['mainPeripheral', 'mainCentral', 'main', 'snb', 'cpb'] as const

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** 문구 칸 하나 바꾸기(undefined면 칸을 지운다) */
const setTpl =
  (key: string, value: unknown): Step['apply'] =>
  (phrases) => {
    const TPL = { ...phrases.TPL } as Record<string, unknown>
    if (value === undefined) delete TPL[key]
    else TPL[key] = clone(value)
    return { ...phrases, TPL: TPL as Phrases['TPL'] }
  }

/** 칸 경로에 값 넣기(TPL.byProc.이름 · CODEMAP.코드.memo). 길에 있는 칸만 새로 만들고 나머지는 나눠 쓴다(바탕 설정은 바꾸지 않는다) */
function setAt(phrases: Phrases, segments: readonly string[], value: unknown): Phrases {
  const next = { ...phrases } as unknown as Record<string, unknown>
  let at = next
  for (const key of segments.slice(0, -1)) {
    const child = at[key]
    at[key] = child && typeof child === 'object' && !Array.isArray(child) ? { ...(child as Record<string, unknown>) } : {}
    at = at[key] as Record<string, unknown>
  }
  at[segments[segments.length - 1]] = value
  return next as unknown as Phrases
}

/**
 * 처음 질문 답 하나 바꾸기(onboarding applyAnswers): 가이드 앞말 · 끝말은 문구 칸과 고정 멘트를 함께 바꾼다.
 * applyAnswers는 K-L 문구도 고르기 값으로 다시 쓰므로 손으로 쓴 K-L 문구는 되돌려 둔다
 */
const setAnswer =
  <K extends keyof Answers>(key: K, value: Answers[K]): Step['apply'] =>
  (phrases) => {
    const next = applyAnswers(phrases, { ...answersOf(phrases), [key]: value })
    if (key !== 'klg') {
      const TPL = { ...next.TPL }
      if (phrases.TPL.klg === undefined) delete TPL.klg
      else TPL.klg = phrases.TPL.klg
      return { ...next, TPL }
    }
    return next
  }

/**
 * 고를 수 있는 값 후보. 원하는 메모에서 읽히는 항목(좌우 표기 · 레벨 사이 · 줄 나눔 · K-L · C-arm · Sono · 끝말)은 onboarding readMemo가 읽은 값만 대 본다
 * (예시끼리 다르면 맞는 쪽만 남는다). 메모로 읽을 수 없는 항목(좌우 기본 · 앞 좌우 · 연골 좌우 말 · 약 모양 · 켜기 칸)은 고르기 목록을 모두 대 본다
 */
function optionSteps(examples: readonly Example[]): Step[] {
  const readings = examples.map((example) => readMemo(example.memo))
  const read = <K extends keyof Answers>(key: K): Answers[K][] => {
    const values: Answers[K][] = []
    for (const reading of readings) {
      const hit = reading[key]
      if (hit && hit !== 'mixed' && !values.includes(hit.value as Answers[K])) values.push(hit.value as Answers[K])
    }
    return values
  }
  const steps: Step[] = []
  for (const value of read('sideStyle')) steps.push({ apply: setTpl('sideStyle', value) })
  for (const value of read('levelSep')) steps.push({ apply: setTpl('levelSep', value) })
  for (const value of read('lineJoin')) steps.push({ apply: setTpl('lineJoin', value) })
  for (const value of read('klg')) steps.push({ apply: setTpl('klg', KLG_TEMPLATES[value]) })
  for (const key of ['carm', 'sono', 'ending'] as const) for (const value of [...read(key), null]) steps.push({ apply: setAnswer(key, value) })
  for (const value of ['quantity', 'chart']) steps.push({ apply: setTpl('sideMode', value) })
  for (const value of ['all', 'adjacent']) steps.push({ apply: setTpl('sideSpread', value) })
  for (const value of ['ko', 'en']) steps.push({ apply: setTpl('cartilageSideLang', value) })
  for (const value of ['paren', 'plain']) steps.push({ apply: setTpl('drugWrap', value) })
  for (const key of ['joinSameFrame', 'levelTight', 'drugQty']) for (const value of [true, undefined]) steps.push({ apply: setTpl(key, value) })
  return steps
}

/** 틀 글에 칸 { } 밖 숫자나 칸이 되지 못한 좌우 · 레벨 · 부위 값이 남았나(다른 진료에 그 값을 쓰게 된다, autoBundle frozen · newNumber와 같은 뜻) */
function frozen(template: string, words: SlotWords): boolean {
  const plain = template.replace(/\s+/g, ' ').trim()
  if (/\d/.test(plain.replace(/\{[^}]*\}/g, ' '))) return true
  return plain
    .split('\n')
    .some((line) => toPattern(line, words) !== line)
}

/**
 * 시술 문구 틀이 굳었나: 칸 밖 숫자나 좌우 · 레벨 값이 글자로 남았다. 부위 말('요추부' 등)은 그 병원이 늘 쓰는 문구일 수 있어 둔다
 * (다른 부위 예시와 어긋나면 맞추기가 그 예시를 깨는 고침으로 받지 않고 '어긋남'으로 알린다)
 */
function frameFrozen(template: string, words: SlotWords): boolean {
  const outside = template.replace(/\{[^}]*\}/g, ' ')
  if (/\d/.test(outside)) return true
  const slots = lineSlots(outside.replace(/\s+/g, ' ').trim(), words)
  return slots.좌우 !== undefined || slots.레벨 !== undefined
}

/** 문구 틀 칸만 시술 조각(part, 기본 '{시술}')으로 비운 설정: 시술 줄의 몸(이름 · 레벨 · 좌우)만 보려고. 코드별 메모 문구도 비운다(그 코드 줄이 틀이 되지 않게) */
function bareOf(phrases: Phrases, part = '{시술}'): Phrases {
  const TPL = { ...phrases.TPL, byProc: {}, byRegion: {}, lineJoin: 'lines' } as Record<string, unknown>
  for (const key of FRAME_KEYS) TPL[key] = part
  delete TPL.joinSameFrame
  const CODEMAP: Record<string, MemoCode> = {}
  for (const [code, row] of Object.entries(phrases.CODEMAP ?? {})) {
    const rest = { ...row }
    delete rest.memo
    CODEMAP[code] = rest
  }
  return { ...phrases, TPL: TPL as Phrases['TPL'], CODEMAP }
}

/**
 * '{시술}' 대신 대 볼 시술 조각: 차트 줄을 그대로 옮기지 않고 이름 · 좌우 · 레벨을 엔진 칸으로 다시 엮는다
 * (예 차트 'MBB L 3,4,5 both' → '{부위}-{처방명} {영문방향} {레벨}' = 'L-MBB both 3,4,5'). '{시술}'은 차트 줄의 딴 낱말까지 옮기므로 이 조각을 먼저 대 본다.
 * 엔진은 {시술}과 좌우 · 레벨 칸을 함께 쓰면 제 칸이 있는 좌우 · 레벨(과 {부위}가 있으면 앞 'L-')을 {시술}에서 빼므로 '{부위}-{시술} …'도 대 본다(처방명 조각 뒤).
 * 부위를 앞에 붙인 조각을 먼저 대 본다(같은 결과면 부위 글자 'L'을 틀에 굳히지 않고 {부위} 칸으로). 좌우는 영어 · 한글 · 차트 낱말 그대로({좌우}) 세 가지
 */
const PART_BUILDS: readonly string[] = (() => {
  const out: string[] = []
  for (const name of ['{부위}-{처방명}', '{부위} {처방명}', '{처방명}', '{부위}-{시술}', '{부위} {시술}', '{시술}'])
    for (const side of ['{영문방향}', '{한글방향}', '{좌우}'])
      for (const level of ['{레벨}', '{부위}{레벨}'])
        for (const order of [
          [name, side, level],
          [name, level, side],
          [side, name, level],
        ])
          out.push(order.join(' '))
  return [...new Set(out)]
})()

/**
 * 시술 문구 틀 후보(작은 보탬 셈 — 저장소에 이 셈은 없다): 원하는 줄에서 시술 몸(문구 틀을 비운 엔진 줄)이 처음 나온 자리 앞 글과 마지막으로 끝난 자리 뒤 글을
 * '{앞}{조각}{뒤}' 틀로 본다(예 'sono 가이드하에 Lt shoulder SSNB, SNB 시행함' → 'sono 가이드하에 {시술} 시행함'). 앞뒤 글이 없으면 후보가 아니다
 */
function framesOf(wanted: string, bodies: readonly string[], part = '{시술}'): string[] {
  const frames: string[] = []
  for (const line of memoKey(wanted).split('\n')) {
    let first = -1
    let last = -1
    for (const body of bodies) {
      const at = line.indexOf(body)
      if (at < 0) continue
      if (first < 0 || at < first) first = at
      last = Math.max(last, line.lastIndexOf(body) + body.length)
    }
    if (first < 0) continue
    const frame = `${line.slice(0, first)}${part}${line.slice(last)}`.replace(/\s+/g, ' ').trim()
    if (frame !== part && !frames.includes(frame)) frames.push(frame)
  }
  return frames
}

/** 줄 순서에 그 코드들을 이 차례로(다른 코드의 앞뒤 차례는 그대로, 1부터 다시 매김). 999개를 넘으면 null */
function withOrder(phrases: Phrases, codes: readonly string[]): Phrases | null {
  const order = phrases.memoRules?.order ?? {}
  const list = Object.entries(order)
    .sort((a, b) => a[1] - b[1])
    .map(([code]) => code)
  const mine = (code: string) => codes.includes(code.toUpperCase())
  const first = list.findIndex(mine)
  const rest = list.filter((code) => !mine(code))
  const at = first < 0 ? rest.length : list.slice(0, first).filter((code) => !mine(code)).length
  const next = [...rest.slice(0, at), ...codes, ...rest.slice(at)]
  if (next.length > 999) return null
  return { ...phrases, memoRules: { ...phrases.memoRules, order: Object.fromEntries(next.map((code, i) => [code, i + 1])) } }
}

/** 원하는 메모를 지금 기호로(학습 줄 셈이 기호 차이를 고침으로 읽지 않게). 사유 문장(마침표로 끝남) · 확인 표시([…]) 줄은 엔진도 기호를 붙이지 않는다 */
function withMark(text: string, mark: string): string {
  return memoKey(text)
    .split('\n')
    .filter(Boolean)
    .map((body) => (/[.。]$/.test(body) || body.startsWith('[') ? body : `${mark}${body}`))
    .join('\n')
}

/** 그 예시에서 나온 후보: 모양 고침(styleChange) · 시술 문구 틀 · 코드별 메모 문구 · 줄 순서 · 학습 줄(autoLearn) */
/**
 * 시술 메모 이름(CODEMAP n) 후보 [코드, 낱말]: 차트의 시술 낱말(붙임표 앞뒤 조각 포함)이 원하는 메모에도 있으면 처방에 있는 시술 코드 이름으로 대 본다.
 * 사전 이름이 차트 낱말과 맞지 않으면 엔진이 차트 글을 옮기지 않고 이름을 찍는다(예 'SNRB(root)' → 'SNRB'면 'L-SNRB both 3, S1'을 옮긴다).
 * 붙임표 조각('L-SNRB'의 'SNRB')을 먼저 대 본다: 점수가 같으면 먼저 대 본 것을 받으니, 다른 부위('C-SNRB')에도 맞는 짧은 이름이 남는다.
 * 다른 시술 코드의 이름인 낱말은 이 코드 이름으로 대 보지 않는다(예 처방은 LA354 SNRB(root)인데 차트가 'MBB'면, MBB는 LA358 이름이라 LA354를 MBB로 바꾸지 않는다).
 * 이 코드 이름에 이미 든 낱말('SNRB(root)'의 'SNRB')은 이 코드 몫이다
 */
function nameFixes(phrases: Phrases, example: Example, rxCodes: readonly string[]): [string, string][] {
  const codemap = phrases.CODEMAP ?? {}
  const ownValue = ownValueIn(phrases)
  const chartWords = new Set<string>()
  const memoParts = new Set(wordsOf(memoKey(example.memo)).flatMap((word) => [word, ...word.split('-')].map((part) => part.toUpperCase())))
  for (const word of wordsOf(cleanChart(example.chart))) for (const part of [...word.split('-'), word]) if (isProcWord(part) && memoParts.has(part.toUpperCase()) && !ownValue(part)) chartWords.add(part)
  const out: [string, string][] = []
  for (const code of new Set(rxCodes)) {
    const row: MemoCode | undefined = Object.hasOwn(codemap, code) ? codemap[code] : undefined
    if (!row || row.k !== 'proc') continue
    for (const word of chartWords) if (word !== row.n && !nameOfOther(codemap, code, word)) out.push([code, word])
  }
  return out
}
/** 이름 후보 하나를 넣는 고침(그 코드가 사전에 없으면 null) */
const withName =
  ([code, word]: [string, string]) =>
  (base: Phrases): Phrases | null =>
    Object.hasOwn(base.CODEMAP ?? {}, code) ? setAt(base, ['CODEMAP', code, 'n'], word) : null

/** 지금 설정으로 그린 예시에서 시술 코드 줄의 부위 키(엔진 lineFacts, 예 'lumbar'). 시술 줄이 없으면 그린 줄 모두의 부위 */
function regionsOfDrawn(phrases: Phrases, drawn: Drawn): string[] {
  const codemap = phrases.CODEMAP ?? {}
  const proc = (code: string) => Object.entries(codemap).some(([key, row]) => key.toUpperCase() === code.toUpperCase() && row.k === 'proc')
  const own = drawn.facts.filter((fact) => fact.codes.some(proc)).flatMap((fact) => fact.regions)
  return [...new Set(own.length ? own : drawn.facts.flatMap((fact) => fact.regions))]
}
/**
 * 예시 시술 부위: 지금 설정으로 그린 줄에서, 못 읽으면(사전 이름이 차트 낱말과 달라 시술 줄을 못 알아봄, 예 'SNRB(root)')
 * 이름 후보(nameFixes)를 넣고 그린 줄에서 읽는다
 */
function regionsOfExample(phrases: Phrases, example: Example, n: number, drawn: Drawn): string[] {
  const first = regionsOfDrawn(phrases, drawn)
  if (first.length) return first
  for (const fix of nameFixes(phrases, example, drawn.visit.rx.map((line) => line.code))) {
    const named = withName(fix)(phrases)
    if (!named) continue
    try {
      const found = regionsOfDrawn(named, drawer(named)(example, n))
      if (found.length) return found
    } catch {
      continue
    }
  }
  return []
}
/** 예시 시술의 부위 키(화면 '이 부위에 고정'의 부위). 틀린 설정 · 그릴 수 없으면 빈 목록 */
export function exampleRegions(phrases: Phrases, example: Example): string[] {
  if (!validatePhrases(phrases).ok) return []
  try {
    return regionsOfExample(phrases, example, 0, drawer(phrases)(example, 0))
  } catch {
    return []
  }
}

/**
 * 시술 몸 그리기 캐시(AC-16502.8): bodies = '예시 차례 · 조각 · 문구 틀을 뺀 설정' → 시술 몸 줄(맞추기 한 번 동안 바퀴를 넘어 쓴다),
 * drawers = '조각 · 문구 틀을 뺀 설정' → 그 설정의 그리기(한 바퀴 안에서 예시끼리 나눠 쓴다)
 */
type BodyCache = { bodies: Map<string, string[]>; drawers: Map<string, ((example: Example, n: number) => Drawn) | null> }
const newBodyCache = (): BodyCache => ({ bodies: new Map(), drawers: new Map() })

function exampleSteps(phrases: Phrases, example: Example, n: number, drawn: Drawn, today: string | undefined, cache: BodyCache = newBodyCache()): Step[] {
  const steps: Step[] = []
  const words = slotWords(phrases)
  const gotLines = memoKey(drawn.text).split('\n')
  const wantLines = memoKey(example.memo).split('\n')
  const rxCodes = drawn.visit.rx.map((line) => line.code)

  // ① 줄 하나가 모양 고침 하나만 다를 때(learn.ts styleChange: 좌우 표기 · 부위 영어 · 고정 멘트 · 레벨 사이 글자 · 레벨 붙여 쓰기)
  if (gotLines.length === wantLines.length) {
    gotLines.forEach((line, i) => {
      const change = styleChange(line, wantLines[i], phrases)
      const value = change?.patch.TPL?.[change.field as keyof Phrases['TPL']]
      if (change && value !== undefined) steps.push({ apply: setTpl(change.field, value), target: n })
    })
  }

  // ② 시술 문구 틀(Central · Peripheral · 공통 · SNB · CPB, 그 시술 이름별 문구) — 같은 틀 묶기를 켠 것도 함께 대 본다
  // 시술 조각은 칸으로 엮은 것(PART_BUILDS)을 먼저, 차트 줄을 옮기는 '{시술}'을 뒤에 대 본다(점수가 같으면 먼저 대 본 것을 받는다).
  // 코드별 메모 문구는 '{시술}'이 든 것만 그 줄 틀이 되므로 '{시술}' 틀만 거기에 대 본다
  const byProcPaths = new Set<string>()
  for (const code of rxCodes) {
    const field = templateFieldOf(phrases, code, rxCodes)
    const segments = field ? parsePath(field.path) : []
    if (segments[0] === 'TPL' && segments[1] === 'byProc' && segments.length === 3) byProcPaths.add(JSON.stringify(segments))
  }
  const codemap0 = phrases.CODEMAP ?? {}
  const procCodes = [...new Set(rxCodes)].filter((code) => Object.hasOwn(codemap0, code) && codemap0[code].k === 'proc')
  // 조각에 [확인] 구멍이 나거나 원하는 메모에 없는 조각이 있으면, 이름을 고친 뒤의 조각으로도 틀을 대 본다(이름 고침 + 틀이 한 걸음 —
  // 예시마다 한 걸음 거리가 같아야 앞 예시가 먼저 맞는다, AC-16502.2)
  const fixes = nameFixes(phrases, example, rxCodes)
  const wantedKey = memoKey(example.memo)
  // 부위 고정인데 부위를 못 읽으면 고정 없이 맞춘다(화면이 '부위를 못 읽어 고정 없이 맞춰요'로 알린다)
  const pinRegions = example.pin === 'region' ? regionsOfExample(phrases, example, n, drawn) : []
  const pin = example.pin === 'region' && !pinRegions.length ? undefined : example.pin
  /** 문구 틀을 뺀 설정 글(조각 자리는 비움): 이것 · 조각 · 예시가 같으면 시술 몸도 같다 */
  const bareKeys = new Map<Phrases, string>()
  const bareKeyOf = (from: Phrases) => {
    let key = bareKeys.get(from)
    if (key === undefined) {
      key = JSON.stringify(bareOf(from, ''))
      bareKeys.set(from, key)
    }
    return key
  }
  const bodiesOf = (from: Phrases, part: string): string[] => {
    const bare = bareKeyOf(from)
    const key = `${n}\u0000${part}\u0000${bare}`
    const hit = cache.bodies.get(key)
    if (hit) return hit
    let lines: string[] = []
    try {
      const drawKey = `${part}\u0000${bare}`
      let draw = cache.drawers.get(drawKey)
      if (draw === undefined) {
        try {
          draw = drawer(bareOf(from, part), 'text')
        } catch {
          draw = null
        }
        cache.drawers.set(drawKey, draw)
      }
      if (draw) lines = memoKey(draw(example, n).text).split('\n')
    } catch {
      lines = []
    }
    cache.bodies.set(key, lines)
    return lines
  }
  const named = fixes.map((fix) => ({ pre: withName(fix), from: withName(fix)(phrases) }))
  /** 틀에 좌우 · 레벨 값이 글자로 남았나(오른쪽 {시술}). 부위 말은 frameFrozen처럼 둔다. 같은 틀은 한 번만 본다(memo-learn-batch AC-19801.3) */
  const leftFrames = new Map<string, boolean>()
  /** 원하는 메모의 홀로 선 L이 허리 표기인가 */
  const back = backOnly(example.memo, `${example.chart}\n${drawn.text}`, words, phrases.TPL)
  const leavesValue = (template: string) => {
    let hit = leftFrames.get(template)
    if (hit === undefined) {
      hit = leftValues(template, words, phrases.TPL, { back }).some((slot) => slot !== '부위')
      leftFrames.set(template, hit)
    }
    return hit
  }
  for (const part of [...PART_BUILDS, '{시술}']) {
    const plain = bodiesOf(phrases, part)
    const tries: { pre: ((base: Phrases) => Phrases | null) | null; bodies: string[] }[] = [{ pre: null, bodies: plain }]
    if (plain.some((body) => HOLE.test(body) || (body.length >= 2 && !wantedKey.includes(body))))
      for (const { pre, from } of named) if (from) tries.push({ pre, bodies: bodiesOf(from, part) })
    for (const { pre, bodies } of tries)
      for (const frame of framesOf(
        example.memo,
        bodies.filter((body) => body.length >= 2 && !HOLE.test(body)),
        part,
      )) {
      // 넣을 곳: 고정이 없으면 공통 칸 · 이름별 문구 · ('{시술}'만) 코드별 문구 하나씩. 부위 고정이면 그 부위 문구, 코드 고정이면 시술 코드 모두에 같은 문구
      const targets: [string[][], string][] =
        pin === 'region'
          ? pinRegions.map((rg): [string[][], string] => [[['TPL', 'byRegion', rg]], fieldPath('TPL', 'byRegion', rg)])
          : pin === 'code'
            ? procCodes.length
              ? [[procCodes.map((code) => ['CODEMAP', code, 'memo']), fieldPath('CODEMAP', procCodes[0], 'memo')]]
              : []
            : [
                ...FRAME_KEYS.map((key): [string[][], string] => [[['TPL', key]], fieldPath('TPL', key)]),
                ...[...byProcPaths].map((text): [string[][], string] => {
                  const segments = JSON.parse(text) as string[]
                  return [[segments], fieldPath(...segments)]
                }),
                ...(part === '{시술}' ? procCodes.map((code): [string[][], string] => [[['CODEMAP', code, 'memo']], fieldPath('CODEMAP', code, 'memo')]) : []),
              ]
      for (const [places, path] of targets) {
        // 틀 글 그대로와, 좌우 · 레벨 · 부위 말을 칸으로 바꾼 글(autoTemplate toEngineTemplate)을 함께 대 본다
        const shaped = part === '{시술}' ? toEngineTemplate(frame, { phrases, words }, path) : null
        for (const template of new Set([frame, ...(shaped ? [shaped] : [])])) {
          if (!template.includes(part) || frameFrozen(template, words) || leavesValue(template)) continue
          const put = (base: Phrases) => {
            let out: Phrases = base
            for (const segments of places) {
              if (segments[0] === 'CODEMAP' && !Object.hasOwn(out.CODEMAP ?? {}, segments[1])) return null
              out = setAt(out, segments, template)
            }
            return out
          }
          const apply = (base: Phrases) => {
            const from = pre ? pre(base) : base
            return from ? put(from) : null
          }
          steps.push({ apply, target: n })
          // 같은 틀 한 문장으로: 엔진이 줄마다 그린 뒤 앞뒤 같은 낱말로 묶는다(좌우 · 레벨 칸이 있는 틀도, memo-code-text)
          steps.push({ apply: (base) => setTpl('joinSameFrame', true)(apply(base) ?? base), target: n })
        }
      }
    }
  }

  // ③ 코드별 메모 문구(CODEMAP memo): 엔진 줄에 없는 원하는 줄을 그 진료 코드 줄의 문구로
  const codemap = phrases.CODEMAP ?? {}
  const have = new Set(gotLines)
  for (const line of wantLines) {
    if (!line || have.has(line)) continue
    for (const code of new Set(rxCodes)) {
      const row: MemoCode | undefined = Object.hasOwn(codemap, code) ? codemap[code] : undefined
      if (!row || row.k === 'skip') continue
      const template = toEngineTemplate(line, { phrases, words }, fieldPath('CODEMAP', code, 'memo'))
      // 부위 글자도 그 코드의 부위가 아니면 넣지 않는다(다른 부위 환자에게 쓰인다). 부위 조건이 붙는 ⑤ 학습 줄이 이어서 맞춘다
      if (!template || frozen(template, words) || leftValues(template, words, phrases.TPL, { regions: row.rg ? [row.rg] : [], back }).length) continue
      steps.push({ apply: (base) => (Object.hasOwn(base.CODEMAP ?? {}, code) ? setAt(base, ['CODEMAP', code, 'memo'], template) : null), target: n })
    }
  }

  // ③-2 시술 메모 이름(CODEMAP n) 하나만 고치기(nameFixes)
  for (const fix of fixes) steps.push({ apply: withName(fix), target: n })

  // ④ 줄 순서(memoRules.order): 줄은 같고 차례만 다르면, 원하는 차례대로 그 줄 코드(엔진 lineFacts)에 번호를 준다
  if (gotLines.join('\n') !== wantLines.join('\n') && [...gotLines].sort().join('\n') === [...wantLines].sort().join('\n')) {
    const codes: string[] = []
    for (const line of wantLines) {
      const fact = drawn.facts.find((row) => lineBody(row.line) === line)
      for (const code of fact?.codes ?? []) if (!codes.includes(code.toUpperCase())) codes.push(code.toUpperCase())
    }
    if (codes.length >= 2) steps.push({ apply: (base) => withOrder(base, codes), target: n })
  }

  // ⑤ 학습 줄(learn.ts autoLearn: 줄 바꿈 · 더함 · 뺌). 만든 날이 있어야 쉼(90일) 셈이 맞아 오늘을 받을 때만
  if (today) {
    const learned = Array.isArray(phrases.learned) ? phrases.learned : []
    const procs = [...new Set(drawn.visit.rx.filter((line) => codemap[line.code]?.k === 'proc').map((line) => line.code.toUpperCase()))]
    const { seen } = autoLearn({
      shown: drawn.text,
      origins: drawn.origins,
      edited: withMark(example.memo, String(phrases.TPL.mark ?? '◈')),
      when: { codes: procs, regions: visitRegions(drawn.visit), chartWords: [], withCodes: [], doctors: [] },
      slotsOf: (line) => lineSlots(line, words),
      words,
      phrases,
      rules: learned,
      forbidden: [],
      facts: drawn.facts,
      drugs: [],
      used: [],
      keepValues: true,
    })
    const safe = seen.filter((rule) => !frozen(rule.to, words) && !frozen(rule.after, words) && !leftValues(rule.to, words, phrases.TPL, { from: rule.from, regions: rule.when.regions, back }).length)
    // 버린 줄이 있으면 줄 빼기도 버린다: 두 줄을 한 줄로 합친 메모에서 합친 줄은 버리고 빼기만 남으면 시술 하나가 메모에서 빠진다(memo-learn-batch AC-19801.1)
    const kept = safe.length === seen.length ? safe : safe.filter((rule) => rule.kind !== 'remove')
    if (kept.length) {
      steps.push({
        target: n,
        apply: (base) => {
          const list = [...(base.learned ?? [])]
          for (const row of kept) list.push({ ...row, id: autoLearnId(row, list), on: true, left: 0, made: today } as LearnRule)
          const next = { ...base, learned: list }
          return overLearnLimit(next) ? null : next
        },
      })
    }
  }
  return steps
}

// ── 맞추기 ─────────────

/**
 * 예시 점수. 예시마다 맞음 · 확인 구멍 수(원하는 메모에 없는 '[… 확인]') · 줄 수 차이(원하는 메모보다 많거나 적은 줄) · 차트 옮김 줄 수(원하는 메모에 없는 줄이 차트 줄을 그대로 옮긴 것) · 글 거리.
 * 견줄 때는 맞은 수 → 구멍 → 줄 수 차이 → 차트 옮김 → 거리 차례로 본다(남는 줄 · 차트 옮김은 거의 맞은 한 줄보다 못하다)
 */
type Score = { same: boolean[]; dist: number[]; holes: number[]; sameN: number; holeN: number; extra: number; copies: number; total: number }

/** 엔진이 채우지 못한 칸 표시('[부위 확인]' · '[레벨 확인]' · '[코드 확인: X]' 등) */
const HOLE = /\[[^\]\n]*확인[^\]\n]*\]/
const HOLES = new RegExp(HOLE.source, 'g')
const holeCount = (text: string) => text.match(HOLES)?.length ?? 0
const squash = (text: string) => text.replace(/\s+/g, '').toLowerCase()

/** 원하는 메모에 없는 줄 가운데 차트 줄을 그대로 옮긴 줄 수('MBB L 3,4,5 both'를 원하는 모양으로 바꾸지 않고 따로 찍은 줄) */
function chartCopies(gotLines: readonly string[], wantLines: readonly string[], chart: string): number {
  const chartLines = cleanChart(chart).split('\n').map(squash).filter(Boolean)
  const want = new Set(wantLines)
  return gotLines.filter((line) => {
    const plain = squash(line)
    return !want.has(line) && plain.length >= 3 && chartLines.some((row) => row.includes(plain))
  }).length
}

/** 예시 한 건의 점수 줄 */
type Row = { same: boolean; dist: number; holes: number; extra: number; copies: number }
const SKIPPED: Row = { same: false, dist: 0, holes: 0, extra: 0, copies: 0 }

function rowOf(text: string, example: Example): Row {
  const got = memoKey(text)
  const want = memoKey(example.memo)
  const gotLines = got ? got.split('\n') : []
  const wantLines = want ? want.split('\n') : []
  return {
    same: got === want,
    dist: distance(got, want),
    holes: Math.max(0, holeCount(got) - holeCount(want)),
    extra: Math.abs(gotLines.length - wantLines.length),
    copies: chartCopies(gotLines, wantLines, example.chart),
  }
}

/**
 * 설정 하나의 예시 줄 셈(AC-16502.8): 검사 · 엔진은 한 번, 예시마다 그릴 때 한 번만 그리고 기억한다. 틀린 설정이면 invalid.
 * rows는 이미 그린 줄(같은 설정을 다른 고침이 또 만들면 다시 쓴다). 그리다 오류면 던진다
 */
type Rows = { invalid: boolean; rows: Map<number, Row>; at(n: number): Row }
function rowsFor(phrases: Phrases, examples: readonly Example[]): Rows {
  let draw: ((example: Example, n: number) => Drawn) | null = null
  const out: Rows = {
    invalid: !validatePhrases(phrases).ok,
    rows: new Map(),
    at(n) {
      const hit = out.rows.get(n)
      if (hit) return hit
      if (out.invalid) throw new Error('invalid')
      draw ??= drawer(phrases, 'text')
      const row = rowOf(draw(examples[n], n).text, examples[n])
      out.rows.set(n, row)
      return row
    },
  }
  return out
}

/** 줄 셈으로 점수 매기기(only = 그 예시 하나만). 그리다 오류면 던진다 */
function scoreFrom(rows: Rows, count: number, only?: number): Score {
  const list = Array.from({ length: count }, (_, n) => (only !== undefined && n !== only ? SKIPPED : rows.at(n)))
  return scoreOfRows(list)
}

/** 설정의 예시 점수(틀린 설정 · 엔진 오류면 null). only = 그 예시 하나만 */
function scoreOf(phrases: Phrases, examples: readonly Example[], only?: number): Score | null {
  try {
    const rows = rowsFor(phrases, examples)
    return rows.invalid ? null : scoreFrom(rows, examples.length, only)
  } catch {
    return null
  }
}

/** 줄 점수들을 모아 점수로 */
function scoreOfRows(rows: readonly Row[]): Score {
  const sum = (key: 'dist' | 'holes' | 'extra' | 'copies') => rows.reduce((total, row) => total + row[key], 0)
  return {
    same: rows.map((row) => row.same),
    dist: rows.map((row) => row.dist),
    holes: rows.map((row) => row.holes),
    sameN: rows.filter((row) => row.same).length,
    holeN: sum('holes'),
    extra: sum('extra'),
    copies: sum('copies'),
    total: sum('dist'),
  }
}

/** 맞던 예시를 깨거나, 어느 예시에든 원하는 메모에 없는 확인 구멍을 더 냈다(받지 않는다) */
const breaks = (a: Score, b: Score) => b.same.some((ok, n) => ok && !a.same[n]) || a.holes.some((count, n) => count > (b.holes[n] ?? 0))
/** 맞은 수가 같으면 앞 예시가 맞는 쪽(양수 = a): 같은 칸을 다르게 바라면 앞 예시를 따르고 뒤 예시에 알린다(AC-16502.2) */
const earlier = (a: Score, b: Score) => {
  const n = a.same.findIndex((ok, i) => ok !== b.same[i])
  return n < 0 ? 0 : a.same[n] ? 1 : -1
}
/** a와 b 견주기(양수 = a가 낫다): 맞은 수 → 앞 예시 → 구멍 → 남는 줄 → 차트 옮김 → 거리 */
const compare = (a: Score, b: Score) => a.sameN - b.sameN || earlier(a, b) || b.holeN - a.holeN || b.extra - a.extra || b.copies - a.copies || b.total - a.total
/** a가 b보다 나은가: 맞던 예시를 깨지 않고 구멍을 내지 않으며 견주기에서 앞선다 */
const better = (a: Score, b: Score) => !breaks(a, b) && compare(a, b) > 0
/** a가 b보다 못하지 않은가(되대 보기에서 고침을 뺄 때) */
const notWorse = (a: Score, b: Score) => !breaks(a, b) && compare(a, b) >= 0

const ROUNDS_MAX = 12

/**
 * 원하는 메모의 줄 앞 기호(뒤 빈칸까지, 예 '* '). 엔진이 기호를 붙이는 줄(사유 문장 · 확인 표시 줄이 아닌 줄)마다 기호 글을 읽어(기호가 없으면 '') 모두 같으면 그것.
 * 기호 없이 적은 메모만 있으면 '기호 없음'('')을 배운다. 예시끼리 다르면 바꾸지 않는다(null)
 */
function wantedMark(examples: readonly Example[]): string | null {
  const found = new Set<string>()
  for (const example of examples) {
    if (readMemo(example.memo).mark === 'mixed') return null
    for (const line of String(example.memo).split(/\r?\n/)) {
      const raw = line.replace(/[\t \u00a0\u3000]+/g, ' ').trim()
      const body = lineBody(raw)
      if (!body || /[.。]$/.test(body) || body.startsWith('[')) continue
      // lineBody가 뗀 기호 글(뒤 빈칸 하나까지). 뗀 것이 없으면 기호 없음
      found.add(body === raw ? '' : raw.slice(0, raw.length - body.length))
    }
  }
  return found.size === 1 ? [...found][0] : null
}

/** 그 고침으로 새로 생긴 글(같은 자리의 글이 다르거나 없던 글) */
function newTexts(before: unknown, after: unknown, out: string[] = []): string[] {
  if (typeof after === 'string') {
    if (after !== before) out.push(after)
  } else if (after && typeof after === 'object') {
    const old = before && typeof before === 'object' ? (before as Record<string, unknown>) : {}
    for (const [key, value] of Object.entries(after as Record<string, unknown>)) newTexts(Object.hasOwn(old, key) ? old[key] : undefined, value, out)
  }
  return out
}
/** 개인정보 모양(전화 · 주민번호 · 메일, learn.ts personalTest)이 든 고침인가: 그 고침은 받지 않는다 */
const personal = personalTest([])
const leaksPersonal = (before: Phrases, after: Phrases) => newTexts(before, after).some(personal)

export type LearnOptions = {
  /** 오늘(한국 날짜 YYYY-MM-DD). 있을 때만 학습 줄(phrases.learned)을 만든다(만든 날이 있어야 90일 쉼 셈이 맞다) */
  today?: string
}
/** 맞춘 결과: 새 설정 · 예시마다 결과 · 바뀐 것(diffPhrases) */
export type LearnOutcome = { phrases: Phrases; results: ExampleResult[]; changed: PhraseDiff; added: AddedCode[] }
/** 어긋남: 그 예시를 맞추는 고침이 이미 맞은 다른 예시(with, 받은 예시 목록의 차례)를 깬다. labels = 그 고침이 바꾸는 칸(diffPhrases 이름) */
type Conflict = { with: number; labels: string[] }

/**
 * 예시로 설정 맞추기. start(지금 설정, 처음이면 neutralPhrases)에서 시작해 ⓪ 처음 보는 처방 코드에 이름을 붙일 수 있으면 더하고(지운 코드는 그대로) ① 원하는 메모의 줄 앞 기호를 읽어 넣고
 * ② 후보 고침(고를 수 있는 값 · 모양 고침 · 시술 문구 틀 · 코드별 메모 문구 · 학습 줄)을 하나씩 대 보아 가장 나은 것을 받기를 되풀이하고(맞던 예시를 깨는 고침은 받지 않음)
 * ③ 받은 고침을 하나씩 빼 보아 빼도 못하지 않은 고침은 버린다(필요 없는 칸은 그대로 둔다). 메모가 빈 예시는 보지 않는다. start가 틀린 설정이면 던진다
 */
export function learnFromExamples(start: Phrases, examples: readonly Example[], options: LearnOptions = {}): LearnOutcome {
  if (!validatePhrases(start).ok) throw new Error('지금 설정에 틀린 칸이 있어 예시로 맞출 수 없어요. 틀린 칸을 먼저 고쳐 주세요.')
  const usedAt = examples.flatMap((example, i) => (memoKey(example.memo) !== '' ? [i] : []))
  const used = usedAt.map((i) => examples[i])
  const conflicts = new Map<number, Conflict[]>()
  const named = nameUnknownCodes(start, used)
  let base = named.phrases
  const mark = wantedMark(used)
  if (mark !== null && mark !== String(base.TPL.mark ?? '◈')) base = setTpl('mark', mark)(base) ?? base

  const options0 = optionSteps(used)
  let current = base
  let score = scoreOf(current, used)
  const taken: Step[] = []
  const cache = newBodyCache()
  for (let round = 0; score && round < ROUNDS_MAX && score.sameN < used.length; round++) {
    const draw = drawer(current)
    cache.drawers.clear()
    const steps = [...options0, ...used.flatMap((example, n) => (score!.same[n] ? [] : exampleSteps(current, example, n, draw(example, n), options.today, cache)))]
    const before = JSON.stringify(current)
    /** 이 바퀴에서 견준 설정(같은 설정이 된 고침은 줄 셈을 다시 쓴다). 개인정보 모양이면 personal */
    const tried = new Map<string, { personal: boolean; rows: Rows }>()
    let best: { step: Step; phrases: Phrases; score: Score } | null = null
    for (const step of steps) {
      const next = step.apply(current)
      if (!next) continue
      const key = JSON.stringify(next)
      if (key === before) continue
      let seen = tried.get(key)
      if (!seen) {
        const personal = leaksPersonal(current, next)
        seen = { personal, rows: personal ? { invalid: true, rows: new Map(), at: () => SKIPPED } : rowsFor(next, used) }
        tried.set(key, seen)
      }
      if (seen.personal || seen.rows.invalid) continue
      const rows = seen.rows
      const now = score
      try {
        let fixes = false
        if (step.target !== undefined) {
          const one = rows.at(step.target)
          if (!one.same && one.dist >= now.dist[step.target]) continue
          fixes = one.same
        }
        if (fixes && step.target !== undefined) {
          // 그 예시를 맞추지만 맞던 다른 예시를 깬다: 받지 않고 어긋남으로 적어 둔다
          const broken = now.same.flatMap((ok, j) => (ok && !rows.at(j).same ? [j] : []))
          if (broken.length) {
            const labels = [...new Set(diffPhrases(current, next).map((row) => row.label))]
            const list = conflicts.get(step.target) ?? []
            for (const j of broken) if (!list.some((item) => item.with === j)) list.push({ with: j, labels })
            conflicts.set(step.target, list)
            continue
          }
        } else if (now.same.some((ok, j) => ok && !rows.at(j).same)) continue
        // 맞던 예시를 깨지 않을 때만 나머지 예시를 그린다. 남은 예시가 모두 맞아도 지금 가장 나은 고침보다 맞은 수가 적으면 그만 그린다(견주기는 맞은 수가 먼저)
        if (best) {
          const bar = best.score.sameN
          let sameSoFar = 0
          let short = false
          for (let j = 0; j < used.length; j++) {
            if (sameSoFar + (used.length - j) < bar) {
              short = true
              break
            }
            if (rows.at(j).same) sameSoFar++
          }
          if (short) continue
        }
        const nextScore = scoreFrom(rows, used.length)
        if (!better(nextScore, now)) continue
        if (!best || better(nextScore, best.score)) best = { step, phrases: next, score: nextScore }
      } catch {
        continue
      }
    }
    if (!best) break
    taken.push(best.step)
    current = best.phrases
    score = best.score
  }

  // 되대 보기: 뒤에서부터 고침을 하나씩 빼 보고, 빼도 못하지 않으면 버린다
  if (score && taken.length > 1) {
    let keep = [...taken]
    for (let i = keep.length - 1; i >= 0; i--) {
      const rest = keep.filter((_, j) => j !== i)
      let next: Phrases | null = base
      for (const step of rest) next = next ? step.apply(next) : null
      const nextScore = next ? scoreOf(next, used) : null
      if (next && nextScore && notWorse(nextScore, score)) {
        keep = rest
        current = next
        score = nextScore
      }
    }
  }

  const results =
    checkExamples(current, examples, named.added) ??
    examples.map((example) => ({ wanted: example.memo, got: '', same: false, unknown: [], deleted: [], added: [], conflicts: [], notes: [] }))
  for (const [n, list] of conflicts) {
    const row = results[usedAt[n]]
    if (!row || row.same) continue
    for (const item of list) {
      const other = usedAt[item.with]
      if (!results[other]?.same) continue
      row.conflicts.push(other)
      row.notes.push(`${withWord(`예시 ${other + 1}`)} 같은 칸(${item.labels.join(', ')})을 다르게 바라요`)
    }
  }
  return { phrases: current, results, changed: diffPhrases(start, current), added: named.added }
}
