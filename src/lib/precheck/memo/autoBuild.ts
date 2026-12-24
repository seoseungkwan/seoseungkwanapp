import { addMonthsToDay, isYmd } from '@/lib/analytics/dates'
import type { BuildResult, Change, ChangeKind, FieldEdit, FieldPath, MemoAutoState, OriginMark } from '@/types/memoAuto'
import { AUTO_LIMITS } from '@/types/memoAuto'
import type { ClaimMonth, History, Visit } from '@/types/precheck'
import { autoLearnId, blockKey, canon, fieldPath, learnPath, ownerOf, sameValue, siteWordPath, valueAt, valueHash } from './autoFields'
import { cartilageDrugDraft, codeEvidence, unusedCodeDraft } from './autoCodes'
import { bundleDrafts } from './autoBundle'
import { chartCopyDraft, copyAddDraft, copyEndingDraft, unusedReasonDrafts } from './autoCopy'
import { evidenceVisits, gate, measure, normMemo, procCodesOf, type AutoEngine, type Evidence, type GatePlace } from './autoMeasure'
import {
  SHAPE_LABELS,
  SHAPE_SAMPLES,
  codeName,
  fillSample,
  hasDate,
  shapeChangeText,
  sideTable,
  siteKeyOf,
  siteText,
  templateFieldOf,
  toEngineTemplate,
  visitDrugNames,
  type ShapeKey,
  type TemplateField,
} from './autoTemplate'
import { wordRe } from './chart'
import { backOnly, learnLines, learnName, leftValues, lineSlots, personalTest, slotWords, toPattern, type LearnDraftLine, type SlotWords } from './learn'
import { KLG_TEMPLATES, answersOf, applyAnswers, type Answers, type KlgStyle } from './onboarding/answers'
import { READ_KEYS, readMemo } from './onboarding/readMemo'
import { neutralPhrases } from './phrases'
import type { LearnRule, LearnWhen, Phrases } from './types'

// 처음 만들기(specs/memo-auto design.md 4-2절, REQ-10704)와 다듬기(autoTune.ts)가 함께 쓰는 진료 읽기 · 후보 · 재어 넣기. 순수 함수만 있다 [환자 자료 구역]
// 틀 글은 서로 다른 환자 2명 이상 · 진료 3번 이상에서 나온 것만 후보가 되고, 보이는 보기 글은 정해 둔 보기 값으로만 채운다(ADR-071)

type Rec = Record<string, unknown>
const plain = (value: unknown): value is Rec => !!value && typeof value === 'object' && !Array.isArray(value)
const upper = (code: unknown) => String(code ?? '').trim().toUpperCase()

/** 후보 기준(AC-10704.1 · .2 · .3 · .5 · AC-10705.2 · .4) */
export const AUTO_RULES = {
  /** 처음 만들기에 필요한 이력 메모 수 */
  memos: 30,
  /** 모양 표: 석 달 안 표가 이만큼이면 그것만 */
  recentVotes: 10,
  recentMonths: 3,
  /** 처음 만들기 1등 몫(%) */
  firstShare: 60,
  /** 차트 말 짝 몫(%) */
  wordShare: 80,
  /** 다듬기 후보 몫(%) */
  tuneShare: 70,
  /** 물음 두 쪽의 몫(%) */
  splitShare: 30,
  /** 같은 틀이 나와야 하는 진료 수 · 환자 수 */
  visits: 3,
  patients: 2,
  /** 한 단계에서 재 볼 차트 말 후보 수 */
  words: 20,
} as const

/** n이 of의 pct% 이상인가 */
export const share = (n: number, of: number, pct: number): boolean => of > 0 && n * 100 >= pct * of
/** 진료 3번 · 환자 2명 이상인가 */
export const enough = (n: number, patients: number): boolean => n >= AUTO_RULES.visits && patients >= AUTO_RULES.patients
/** 그대로 둔 줄의 표(틀 글이 될 수 없는 글) */
const KEEP = '\u0000keep'

// ── 진료 읽기 ─────────────

/** 그 시술 코드 줄: 엔진 줄 · 보이던 줄(학습 덧씌운 줄) · 비트 줄 · 그 줄 고침(그대로면 null) */
export type CodeLine = { engine: string; shown: string; bit: string; draft: LearnDraftLine | null }
/** 증거 진료 하나를 그 설정으로 읽은 것(화면 · 서버로 가지 않는다) */
export type Reading = {
  visit: Visit
  bit: string
  shown: string
  same: boolean
  /** 시술 코드가 하나뿐이면 그 코드(대문자) */
  code: string | null
  procs: string[]
  rx: string[]
  drugs: string[]
  /** 진료의가 하나뿐이면 그 코드 */
  doctor: string | null
  lines: LearnDraftLine[]
  line: CodeLine | null
}

/** 그 코드 줄 찾기: 줄 정보에서 그 코드가 든 첫 줄(줄 정보가 없으면 엔진 줄이 하나뿐일 때 그 줄) → 출처의 보이던 줄 → 그 줄 고침 */
function codeLineOf(code: string, reading: Pick<Reading, 'same' | 'lines'>, facts: readonly { line: string; codes: string[] }[], origins: readonly { line: string; engine: string | null }[]): CodeLine | null {
  const fact = facts.find((row) => row.codes.some((item) => upper(item) === code))
  let origin = fact ? origins.find((row) => row.engine !== null && row.engine.trim() === fact.line.trim()) : undefined
  if (!fact) {
    const own = origins.filter((row) => row.engine !== null && row.line.trim())
    if (own.length === 1) origin = own[0]
  }
  if (!origin || origin.engine === null || !origin.line.trim()) return null
  const shown = origin.line.trim()
  if (reading.same) return { engine: origin.engine, shown, bit: shown, draft: null }
  const draft = reading.lines.find((line) => line.old === shown && (line.kind === 'replace' || line.kind === 'remove')) ?? null
  if (draft?.kind === 'remove') return null
  return { engine: origin.engine, shown, bit: draft ? draft.new : shown, draft }
}

/**
 * 증거 진료를 그 설정으로 읽는다(AC-10704.3 (가) · AC-10705.1): 우리 메모와 비트 메모가 normMemo로 같으면 '같음', 다르면 learnLines(지금 학습과 같은
 * 배우지 않는 줄 규칙)로 줄을 가른다. 시술 코드가 하나뿐인 진료는 그 코드 줄(엔진 줄 · 비트 줄 · 고침)을 찾아 둔다
 */
export function readEvidence(evidence: readonly Evidence[], phrases: Phrases, engine: AutoEngine, forbidden: readonly string[]): Reading[] {
  if (!evidence.length) return []
  const rendered = engine.render(phrases)
  const words = slotWords(phrases)
  const slotsOf = (line: string) => lineSlots(line, words)
  return evidence.map(({ visit, bit }) => {
    const shown = rendered.get(visit.key) ?? ''
    const same = normMemo(shown) === normMemo(bit)
    const rx = [...new Set(visit.rx.map((row) => upper(row.code)))]
    const procs = procCodesOf(rx, phrases)
    const code = procs.length === 1 ? procs[0] : null
    const drugs = visitDrugNames(visit, phrases)
    const facts = engine.facts(phrases, visit.key)
    const origins = engine.origins(phrases, visit.key)
    const when: LearnWhen = { codes: procs, regions: [], chartWords: [], withCodes: [], doctors: [] }
    const used = [...new Set(origins.map((row) => row.rule).filter((id): id is string => !!id))]
    const lines = same ? [] : learnLines({ shown, origins, edited: bit, when, slotsOf, words, phrases, rules: phrases.learned ?? [], forbidden, facts, drugs, used, holes: true })
    const doctor = visit.doctors?.length === 1 ? visit.doctors[0] : null
    const line = code ? codeLineOf(code, { same, lines }, facts, origins) : null
    return { visit, bit, shown, same, code, procs, rx, drugs, doctor, lines, line }
  })
}

/** 그 코드 줄의 표: 그대로(같음 · 값만 고침) · 틀 고침(틀로 바꾸지 못하면 null) · 셈하지 않음(빈칸 · 약 · 모양 등) */
export type LineVote = { kind: 'keep' } | { kind: 'edit'; template: string | null } | { kind: 'skip' }

export function lineVote(reading: Reading, field: TemplateField, phrases: Phrases, words: SlotWords): LineVote {
  const draft = reading.line?.draft
  if (!reading.line) return { kind: 'skip' }
  if (!draft || draft.skip === 'value') return { kind: 'keep' }
  if (draft.skip !== null) return { kind: 'skip' }
  const template = toEngineTemplate(draft.new, { phrases, words, drugNames: reading.drugs }, field.path)
  // 좌우 · 레벨이 글자로 남은 틀(오른쪽 어깨 SSNB · MBB L4.5)은 다른 환자 메모에 그 값을 쓴다. 부위 글자는 그 의원이 늘 쓰는 문구일 수 있어 둔다(memo-learn-batch REQ-19803)
  if (template === null) return { kind: 'edit', template }
  const back = backOnly(draft.new, `${reading.visit.lines.join('\n')}\n${reading.line.engine}`, words, phrases.TPL)
  const left = leftValues(template, words, phrases.TPL, { from: field.template, back })
  return { kind: 'edit', template: left.some((slot) => slot !== '부위') ? null : template }
}

/** 시술 코드 · 엔진 칸마다 진료와 표 */
export type LineGroup = { code: string; field: TemplateField; rows: { reading: Reading; vote: LineVote }[] }

/** 시술 하나인 진료를 그 코드 · 엔진 칸(templateFieldOf)으로 묶는다. 진료 수가 많은 차례(AC-10704.7) */
export function lineGroups(reads: readonly Reading[], phrases: Phrases): LineGroup[] {
  const words = slotWords(phrases)
  const groups = new Map<string, LineGroup>()
  for (const reading of reads) {
    if (!reading.code || !reading.line) continue
    const field = templateFieldOf(phrases, reading.code, reading.rx)
    if (!field) continue
    const key = `${reading.code}\u0000${field.path}`
    const group = groups.get(key) ?? { code: reading.code, field, rows: [] }
    group.rows.push({ reading, vote: lineVote(reading, field, phrases, words) })
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.rows.length - a.rows.length || a.code.localeCompare(b.code))
}

/** 표 세기: 같은 열쇠끼리 진료 수 · 환자(차트번호) 수, 많은 차례 */
export type Tally = { key: string; n: number; charts: Set<string>; rows: Reading[] }
export function tally(items: readonly { key: string; reading: Reading }[]): Tally[] {
  const out = new Map<string, Tally>()
  for (const { key, reading } of items) {
    const row = out.get(key) ?? { key, n: 0, charts: new Set<string>(), rows: [] }
    row.n++
    row.charts.add(reading.visit.chart)
    row.rows.push(reading)
    out.set(key, row)
  }
  return [...out.values()].sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

// ── 후보 ─────────────

/** 칸 하나에 쓸 값 */
export type FieldSet = { path: FieldPath; after: unknown }
/**
 * 재어 볼 후보(바뀜이 되기 전). sets는 넣을 때 그때 설정에서 계산할 수 있다(모양은 앞에서 넣은 것 위에 얹는다).
 * learn = 학습 줄 후보면 그 줄(켠 'hand' 학습과 부딪는지 본다)
 */
export type Draft = {
  kind: ChangeKind
  label: string
  what: string
  before: string
  after: string
  ex?: string
  n: number
  of: number
  p: number
  k?: number
  sets: readonly FieldSet[] | ((running: Phrases) => FieldSet[])
  touches: string[] | 'all'
  place: GatePlace
  learn?: LearnRule
  /** gate를 지난 뒤 같음 수가 바탕보다 이만큼 늘어야 넣는다(묶음 한 문장, AC-10717.3). 없으면 gate만 본다 */
  minGain?: number
}

/** 칸 고침 한 줄(before · after가 없음이면 칸을 두지 않는다) */
export function editOf(path: FieldPath, before: unknown, after: unknown): FieldEdit {
  return { path, ...(before !== undefined ? { before: structuredClone(before) } : {}), ...(after !== undefined ? { after: structuredClone(after) } : {}) }
}

/** 두 설정의 다른 칸(객체는 끝 잎까지, 목록은 통째) */
export function leafSets(from: Phrases, to: Phrases): FieldSet[] {
  const out: FieldSet[] = []
  const walk = (a: unknown, b: unknown, segments: string[]) => {
    if (sameValue(a, b)) return
    if (plain(a) && plain(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) walk(Object.hasOwn(a, key) ? a[key] : undefined, Object.hasOwn(b, key) ? b[key] : undefined, [...segments, key])
      return
    }
    if (segments.length) out.push({ path: fieldPath(...segments), after: b })
  }
  walk(from, to, [])
  return out
}

/** 처방 문구 후보(AC-10704.3 (라) · AC-10705.1 (나)): 그 엔진 칸에 새 틀 */
export function lineDraft(group: LineGroup, template: string, counts: { n: number; of: number; p: number }, phrases: Phrases): Draft {
  const name = codeName(phrases, group.code)
  return {
    kind: 'line',
    label: '처방 문구',
    what: `${group.code} ${name}`,
    before: group.field.template,
    after: template,
    ex: `예: ${fillSample(template, name)}`,
    ...counts,
    sets: [{ path: group.field.path, after: template }],
    touches: group.field.touches,
    place: { kind: 'code', codes: [group.code] },
  }
}

/** 학습 줄 후보(원장님마다 · 차트 말): from = 지금 엔진 줄 틀, to = 비트 줄 틀 */
function learnDraft(input: {
  kind: ChangeKind
  label: string
  what: string
  code: string
  when: LearnWhen
  from: string
  to: string
  counts: { n: number; of: number; p: number }
  place: GatePlace
  phrases: Phrases
  today: string
}): Draft {
  const { from, to, when, phrases } = input
  const id = autoLearnId({ kind: 'replace', from, to, after: '', when }, phrases.learned ?? [])
  const rule: LearnRule = { id, name: learnName(when), kind: 'replace', from, to, after: '', when, on: true, left: 0, made: input.today }
  return {
    kind: input.kind,
    label: input.label,
    what: input.what,
    before: from,
    after: to,
    ex: `예: ${fillSample(to, codeName(phrases, input.code))}`,
    ...input.counts,
    sets: [{ path: learnPath(id), after: rule }],
    touches: [input.code],
    place: input.place,
    learn: rule,
  }
}

// ── 차트 말 ─────────────

/** 차트 글의 낱말(wordRe가 끊는 낱말: 한글 2~10자 · 영문 2~20자), 대소문자 겹침 없이 */
export function chartWordsOf(lines: readonly string[]): string[] {
  const out = new Map<string, string>()
  for (const line of lines) {
    for (const found of String(line ?? '').matchAll(/[가-힣]+|[A-Za-z]+/g)) {
      const word = found[0]
      const ko = /[가-힣]/.test(word)
      if (word.length < 2 || word.length > (ko ? 10 : 20)) continue
      if (!out.has(word.toLowerCase())) out.set(word.toLowerCase(), word)
    }
  }
  return [...out.values()]
}

const hasWord = (visit: Visit, word: string) => {
  const re = new RegExp(wordRe(word), 'i')
  return visit.lines.some((line) => re.test(line))
}

/**
 * 차트 말 줄 후보(AC-10704.5 · AC-10705.6): 시술 X 진료 가운데 차트에 낱말 w가 든 진료의 비트 X 줄 부위가 한 부위 s와 진료 3번 · 환자 2명 이상 · 80% 이상 짝이고,
 * w가 없는 X 진료는 s와 짝인 것이 절반 미만이며(w가 부위를 가름 — X 진료 모두에 있는 낱말은 가르지 못해 뺌), 엔진 글의 그 줄 부위가 s가 아니거나 빈칸인 진료가 있으면
 * `{ codes: [X], word: w, site: s }` 줄. before는 처음 만들기 '(없음)', 다듬기는 엔진 부위 글(빈칸이면 '부위를 빈칸으로 둠')
 */
export function siteWordDrafts(reads: readonly Reading[], phrases: Phrases, mode: 'first' | 'tune'): Draft[] {
  const words = slotWords(phrases)
  const siteOf = (line: string) => {
    const word = lineSlots(line, words).부위
    return word ? { key: siteKeyOf(word, phrases), text: word } : null
  }
  type Row = { reading: Reading; bit: string | null; engine: { key: string | null; text: string } | null }
  const byCode = new Map<string, Row[]>()
  for (const reading of reads) {
    const line = reading.line
    if (!reading.code || !line || (line.draft && line.draft.skip !== null && line.draft.skip !== 'value')) continue
    const rows = byCode.get(reading.code) ?? []
    rows.push({ reading, bit: siteOf(line.bit)?.key ?? null, engine: siteOf(line.engine) })
    byCode.set(reading.code, rows)
  }
  const out: Draft[] = []
  for (const [code, rows] of byCode) {
    for (const word of chartWordsOf(rows.flatMap((row) => row.reading.visit.lines))) {
      const inside = rows.filter((row) => hasWord(row.reading.visit, word))
      const outside = rows.filter((row) => !inside.includes(row))
      if (inside.length < AUTO_RULES.visits || !outside.length) continue
      const top = tally(inside.filter((row) => row.bit).map((row) => ({ key: row.bit!, reading: row.reading })))[0]
      if (!top || !enough(top.n, top.charts.size) || !share(top.n, inside.length, AUTO_RULES.wordShare)) continue
      const site = top.key
      if (outside.filter((row) => row.bit === site).length * 2 >= outside.length) continue
      const changing = inside.filter((row) => row.bit === site && row.engine?.key !== site)
      if (!changing.length) continue
      const blank = changing.filter((row) => !row.engine).length * 2 >= changing.length
      const shownSite = tally(changing.filter((row) => row.engine).map((row) => ({ key: row.engine!.text, reading: row.reading })))[0]?.key ?? ''
      out.push({
        kind: 'word',
        label: '차트 말',
        what: `차트에 ‘${word}’`,
        before: mode === 'first' ? '(없음)' : blank ? '부위를 빈칸으로 둠' : `부위 ${shownSite}`,
        after: `부위 ${siteText(site)}`,
        n: top.n,
        of: inside.length,
        p: top.charts.size,
        sets: [{ path: siteWordPath({ codes: [code], word }), after: { codes: [code], word, site } }],
        touches: [code],
        place: { kind: 'word', word },
      })
    }
  }
  return out.sort((a, b) => b.n - a.n).slice(0, AUTO_RULES.words)
}

/** 그 코드 줄 표의 열쇠: 그대로 = KEEP, 틀 고침 = 그 틀, 그 밖 = null */
type VoteRow = { reading: Reading; key: string | null }
const voteRows = (group: LineGroup): VoteRow[] =>
  group.rows.map(({ reading, vote }) => ({ reading, key: vote.kind === 'keep' ? KEEP : vote.kind === 'edit' && vote.template ? vote.template : null }))

/** 1등 표: 그 진료의 60% 이상(strict면 진료 3번 · 환자 2명 이상도)일 때만 */
function topVote(rows: readonly VoteRow[], strict: boolean): Tally | null {
  const top = tally(rows.filter((row) => row.key !== null).map((row) => ({ key: row.key!, reading: row.reading })))[0]
  if (!top || !share(top.n, rows.length, AUTO_RULES.firstShare) || (strict && !enough(top.n, top.charts.size))) return null
  return top
}

/**
 * 학습 쌍: from = 그 진료들의 지금 설정 엔진 줄 틀(앞 단계에서 넣은 것이 반영된 줄 — 학습이 그 줄에 맞게), to = 비트 줄 틀(toPattern).
 * 학습 칸은 좌우 · 레벨 · 부위만 알아 {약제} · {회차}가 든 틀은 학습 후보가 아니다. 그대로 표 · 같은 글이면 null
 */
function learnPair(top: Tally, now: ReadonlyMap<string, Reading>, words: SlotWords): { from: string; to: string } | null {
  if (top.key === KEEP || /\{(약제|회차)\}/.test(top.key)) return null
  const pick = (rows: { key: string; reading: Reading }[]) => tally(rows.filter((row) => row.key))[0]?.key ?? ''
  const from = pick(top.rows.flatMap((reading) => {
    const line = now.get(reading.visit.key)?.line
    return line ? [{ key: toPattern(line.engine, words), reading }] : []
  }))
  const to = pick(top.rows.flatMap((reading) => (reading.line ? [{ key: toPattern(reading.line.bit, words), reading }] : [])))
  return from && to && from !== to ? { from, to } : null
}

/**
 * 원장님마다 학습 줄 후보(AC-10704.4): 처방 문구 단계의 표(3)의 틀)를 진료의가 하나인 진료끼리 다시 세어, 그 원장님 1등 틀이 그 원장님 진료의 60% 이상
 * (진료 3번 · 환자 2명 이상)이고 병원 1등과 다르면 when.doctors 학습
 */
function doctorDrafts(groups: readonly LineGroup[], now: readonly Reading[], phrases: Phrases, names: ReadonlyMap<string, string | null> | undefined, today: string): Draft[] {
  const words = slotWords(phrases)
  const byKey = new Map(now.map((reading) => [reading.visit.key, reading]))
  const out: Draft[] = []
  for (const group of groups) {
    const rows = voteRows(group)
    const hospital = topVote(rows, false)
    const doctors = [...new Set(rows.map((row) => row.reading.doctor).filter((doctor): doctor is string => !!doctor))].sort()
    for (const doctor of doctors) {
      const mine = rows.filter((row) => row.reading.doctor === doctor)
      const own = topVote(mine, true)
      const pair = own && own.key !== hospital?.key ? learnPair(own, byKey, words) : null
      if (!own || !pair) continue
      const code = group.code
      const when: LearnWhen = { codes: [code], regions: [], chartWords: [], withCodes: [], doctors: [doctor], line: true }
      const what = `${code} ${codeName(phrases, code)} · ${names?.get(doctor) || doctor}`
      const counts = { n: own.n, of: mine.length, p: own.charts.size }
      out.push(learnDraft({ kind: 'doctor', label: '원장님마다', what, code, when, ...pair, counts, place: { kind: 'code', codes: [code] }, phrases, today }))
    }
  }
  return out
}

/** 차트 말 학습 줄 후보(AC-10704.5 끝): 같은 코드에서 w가 든 진료와 안 든 진료의 1등 틀(처방 문구 단계의 표)이 다르고 각각 60% 이상이면 when.chartWords 학습 */
function chartWordDrafts(groups: readonly LineGroup[], now: readonly Reading[], phrases: Phrases, today: string): Draft[] {
  const words = slotWords(phrases)
  const byKey = new Map(now.map((reading) => [reading.visit.key, reading]))
  const out: Draft[] = []
  for (const group of groups) {
    const rows = voteRows(group)
    for (const word of chartWordsOf(rows.flatMap((row) => row.reading.visit.lines))) {
      const inside = rows.filter((row) => hasWord(row.reading.visit, word))
      const outside = rows.filter((row) => !inside.includes(row))
      const own = outside.length ? topVote(inside, true) : null
      const rest = own ? topVote(outside, false) : null
      const pair = own && rest && own.key !== rest.key ? learnPair(own, byKey, words) : null
      if (!own || !pair) continue
      const code = group.code
      const when: LearnWhen = { codes: [code], regions: [], chartWords: [word], withCodes: [], doctors: [], line: true }
      const counts = { n: own.n, of: inside.length, p: own.charts.size }
      out.push(learnDraft({ kind: 'word', label: '차트 말', what: `차트에 ‘${word}’`, code, when, ...pair, counts, place: { kind: 'word', word }, phrases, today }))
    }
  }
  return out.sort((a, b) => b.n - a.n).slice(0, AUTO_RULES.words)
}

// ── 모양 ─────────────

/** 모양 항목 한 표의 결과: 1등 값 · 1등 표 수 · 모든 표 수 · 환자 수 · 처방 가짓수 */
export type ShapeVote<K extends ShapeKey = ShapeKey> = { value: Answers[K]; n: number; of: number; p: number; k: number }
export type ShapeVotes = { [K in ShapeKey]?: ShapeVote<K> }

/**
 * 모양 표(AC-10704.2): since 전 메모가 30건 이상이면 그것만, 아니면 모든 이력 메모에 readMemo를 돌려 항목마다 값을 센다('mixed' · 못 찾음은 표가 아님).
 * 그 메모들 끝 날에서 석 달 안 표가 10개 이상이면 그것만, 아니면 모든 표로 다수결해 1등이 60% 이상인 항목만 준다
 */
export function shapeVotes(history: History, since: string | null): ShapeVotes {
  const all: { chart: string; date: string; codes: string[]; memo: string }[] = []
  for (const [chart, days] of history) for (const [date, day] of days) if (day.memo.trim()) all.push({ chart, date, codes: day.codes, memo: day.memo })
  const old = since ? all.filter((row) => row.date < since) : []
  const memos = old.length >= AUTO_RULES.memos ? old : all
  if (!memos.length) return {}
  const end = memos.reduce((last, row) => (row.date > last ? row.date : last), '')
  const from = isYmd(end) ? addMonthsToDay(end, -AUTO_RULES.recentMonths) : ''
  const reads = memos.map((row) => ({ row, read: readMemo(row.memo) }))
  const out: Record<string, ShapeVote> = {}
  for (const key of READ_KEYS) {
    const votes = reads.flatMap(({ row, read }) => {
      const found = read[key]
      return found && found !== 'mixed' ? [{ row, value: found.value as unknown }] : []
    })
    const recent = votes.filter((vote) => vote.row.date >= from)
    const pool = recent.length >= AUTO_RULES.recentVotes ? recent : votes
    const counts = new Map<string, { value: unknown; rows: typeof pool }>()
    for (const vote of pool) {
      const id = canon(vote.value)
      const now = counts.get(id) ?? { value: vote.value, rows: [] }
      now.rows.push(vote)
      counts.set(id, now)
    }
    const top = [...counts.values()].sort((a, b) => b.rows.length - a.rows.length)[0]
    if (!top || !share(top.rows.length, pool.length, AUTO_RULES.firstShare)) continue
    out[key] = {
      value: top.value as never,
      n: top.rows.length,
      of: pool.length,
      p: new Set(top.rows.map((vote) => vote.row.chart)).size,
      k: new Set(top.rows.map((vote) => [...new Set(vote.row.codes.map(upper))].sort().join('+'))).size,
    }
  }
  return out as ShapeVotes
}

/** 모양 자리 글(design.md 4-2절 place = 바뀌는 칸의 지금 글): 지금 설정의 그 항목이 우리 메모에 쓰는 글. 없으면 ''(그 자리 진료 없음) */
function shapePlace<K extends ShapeKey>(key: K, now: Answers): string {
  switch (key) {
    case 'sideStyle':
      return sideTable(now.sideStyle).rt
    case 'carm':
      return now.carm ?? ''
    case 'sono':
      return now.sono ?? ''
    case 'ending':
      return now.ending ?? ''
    case 'levelSep':
      return now.levelSep === 'dash' ? '-' : now.levelSep === 'repeat' ? ', ' : ','
    case 'klg':
      return (KLG_TEMPLATES[now.klg as KlgStyle] ?? '').split(/[({]/)[0].trim()
    case 'mark':
      return now.mark
    default:
      return now.lineJoin === 'oneLine' ? ', ' : '\n'
  }
}

/** 처음 만들기 모양 후보(AC-10704.2): applyAnswers로 1등 값을 얹어 바뀐 칸 전부가 한 바뀜(지금 설정 위에서 셈) */
function shapeDraft<K extends ShapeKey>(key: K, vote: ShapeVote<K>, running: Phrases): Draft | null {
  const now = answersOf(running)
  if (sameValue(now[key], vote.value)) return null
  const sample = SHAPE_SAMPLES[key] as (value: Answers[K]) => string
  return {
    kind: 'shape',
    label: '글 모양',
    what: SHAPE_LABELS[key],
    before: shapeChangeText(key, now[key]),
    after: shapeChangeText(key, vote.value),
    ex: `예: ${sample(vote.value)}`,
    n: vote.n,
    of: vote.of,
    p: vote.p,
    k: vote.k,
    sets: (current) => {
      const answers = answersOf(current)
      return leafSets(applyAnswers(current, answers), applyAnswers(current, { ...answers, [key]: vote.value }))
    },
    touches: 'all',
    place: { kind: 'field', fieldText: shapePlace(key, now) },
  }
}

// ── 거르기 · 재어 넣기 ─────────────

/** 칸 값 안의 글(번호 · 날짜 칸은 뺌) */
function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(stringsOf)
  if (plain(value)) return Object.entries(value).flatMap(([key, item]) => (['id', 'made', 'used'].includes(key) ? [] : stringsOf(item)))
  return []
}

/** 후보 글 거르기(AC-10704.6 (가) · (다)): 개인정보 모양 · 금지어 · 날짜 모양이 든 글이 하나라도 있으면 참 */
export function badText(texts: readonly unknown[], forbidden: readonly string[]): boolean {
  const personal = personalTest(forbidden)
  return texts.flatMap(stringsOf).some((text) => personal(text) || hasDate(text))
}

/** 바뀜 번호 = 'c' + valueHash(at + what + canon(edits) + 차례). 같은 번호가 있으면 다시 해시(autoState와 같은 셈) */
export function changeId(at: string, what: string, edits: readonly FieldEdit[], index: number, taken: Set<string>): string {
  let id = `c${valueHash(at + what + canon(edits) + index)}`
  while (taken.has(id)) id = `c${valueHash(`${id}+`)}`
  taken.add(id)
  return id
}

const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text)

/** 후보를 하나씩 재어 넣는 것(처음 만들기 · 다듬기가 함께 씀) */
export type Runner = {
  readonly phrases: Phrases
  readonly origin: Record<FieldPath, OriginMark>
  readonly changes: Change[]
  /** 거르고 재어 넣는다: 'added' · 'dropped' · 'stopped' */
  add(draft: Draft): Promise<'added' | 'dropped' | 'stopped'>
}

/**
 * 거르기(AC-10704.6) → 재기(gate, 후보 하나씩 — 앞에서 넣은 것 위에 얹어 잰다). mode 'first'는 'blank' 칸(이번에 이미 쓴 칸 포함)만,
 * 'tune'은 'hand'가 아닌 칸만 바꾼다. 넣은 칸은 origin에 { who: 'auto', v }
 */
export function makeRunner(input: {
  phrases: Phrases
  state: MemoAutoState
  evidence: readonly Evidence[]
  engine: AutoEngine
  stop: () => boolean
  today: string
  forbidden: readonly string[]
  mode: 'first' | 'tune'
}): Runner {
  const { state, evidence, engine, stop, today, forbidden, mode } = input
  let phrases = input.phrases
  const origin: Record<FieldPath, OriginMark> = { ...state.origin }
  const changes: Change[] = []
  const written = new Set<FieldPath>()
  const blocked = new Set(state.blocked)
  const taken = new Set([...state.changes, ...state.pending].map((change) => change.id))

  const allowed = (path: FieldPath) => {
    const owner = ownerOf(phrases, origin, path)
    return mode === 'first' ? owner === 'blank' || written.has(path) : owner !== 'hand'
  }
  /** 켠 'hand' 학습과 할 일 · from · when.codes가 같은가(AC-10704.6 (바)) */
  const handLearn = (rule: LearnRule) =>
    (phrases.learned ?? []).some(
      (row) =>
        row.on &&
        row.kind === rule.kind &&
        row.from === rule.from &&
        canon([...new Set(row.when.codes.map(upper))].sort()) === canon([...new Set(rule.when.codes.map(upper))].sort()) &&
        ownerOf(phrases, origin, learnPath(row.id)) === 'hand',
    )

  const runner: Runner = {
    get phrases() {
      return phrases
    },
    origin,
    changes,
    async add(draft) {
      const sets = typeof draft.sets === 'function' ? draft.sets(phrases) : draft.sets
      const edits = sets.flatMap((set) => {
        const before = valueAt(phrases, set.path)
        return sameValue(before, set.after, set.path) ? [] : [editOf(set.path, before, set.after)]
      })
      if (!edits.length || draft.p < AUTO_RULES.patients) return 'dropped'
      if (badText([draft.what, draft.before, draft.after, draft.ex ?? '', ...edits.map((edit) => edit.after)], forbidden)) return 'dropped'
      if (edits.some((edit) => blocked.has(blockKey(edit)) || !allowed(edit.path))) return 'dropped'
      if (draft.learn && handLearn(draft.learn)) return 'dropped'
      const id = changeId(today, draft.what, edits, changes.length, taken)
      const shown: Omit<Change, 'id' | 'at' | 'who'> = {
        kind: draft.kind,
        label: draft.label,
        what: clip(draft.what, 40),
        before: clip(draft.before, AUTO_LIMITS.text),
        after: clip(draft.after, AUTO_LIMITS.text),
        ...(draft.ex ? { ex: clip(draft.ex, AUTO_LIMITS.text) } : {}),
        n: draft.n,
        of: draft.of,
        p: draft.p,
        ...(draft.k !== undefined ? { k: draft.k } : {}),
        edits,
        ...(mode === 'first' ? { group: 'first' as const } : {}),
      }
      const result = await gate({ base: phrases, candidates: [{ id, edits, touches: draft.touches, place: draft.place, change: shown }], evidence, engine, stop })
      if (result.stopped) return 'stopped'
      if (!result.added.length) return 'dropped'
      if (draft.minGain !== undefined && result.after - result.before < draft.minGain) return 'dropped'
      phrases = result.phrases
      for (const edit of edits) {
        origin[edit.path] = { who: 'auto', v: valueHash(edit.after, edit.path) }
        written.add(edit.path)
      }
      changes.push({ id, at: today, who: 'auto', ...shown })
      return 'added'
    },
  }
  return runner
}

// ── 처음 만들기 ─────────────

export type BuildInput = {
  month: ClaimMonth
  /** 바탕 설정(없으면 기본 문구) */
  phrases?: Phrases | null
  state: MemoAutoState
  /** 우리 프로그램이 메모를 넣기 시작한 날 */
  since: string | null
  today: string
  /** 불러온 진료 이름 · 차트번호 */
  forbidden: readonly string[]
  stop: () => boolean
}

/** 이력 가운데 빈 글이 아닌 메모가 든 진료 수 */
function memoCount(history: History): number {
  let count = 0
  for (const days of history.values()) for (const day of days.values()) if (day.memo.trim()) count++
  return count
}

/**
 * 처음 만들기(AC-10704): 메모 수가 30 미만이면 few. 모양 → 처방 문구(진료 많은 코드부터) → 원장님마다 → 차트 말(차트 말 줄 → 차트 말 학습) → 묶음 한 문장(AC-10717) 차례로
 * 후보를 만들어 거르고 하나씩 재어 넣는다. 처방 문구 · 원장님마다 · 차트 말은 앞 단계까지 넣은 설정으로 다시 읽어 만든다(학습 from이 바뀐 엔진 줄과 맞게).
 * 넣은 것이 있으면 made, 없으면 none, 멈추면 stopped. 받은 값은 고치지 않는다
 */
export async function buildFirst(input: BuildInput, engine: AutoEngine): Promise<BuildResult> {
  const { month, today, forbidden, stop } = input
  const memos = memoCount(month.history)
  if (memos < AUTO_RULES.memos) return { kind: 'few', memos }
  if (stop()) return { kind: 'stopped' }
  const given = input.phrases ?? neutralPhrases()
  // 0) 메모에 안 쓰는 코드 제외(AC-10718.3): '[코드 확인]'이 든 진료도 드는 넓은 증거로 먼저 재고, 넣었으면 그 설정으로 증거를 다시 고른다
  const wide = codeEvidence(month)
  const pre = makeRunner({ phrases: given, state: input.state, evidence: wide, engine, stop, today, forbidden, mode: 'first' })
  const codes = unusedCodeDraft({ evidence: wide, phrases: given, engine })
  if (codes && (await pre.add(codes)) === 'stopped') return { kind: 'stopped' }
  // 연골주사 약(AC-10721.7): 제외 바로 뒤
  const cartilage = cartilageDrugDraft({ evidence: wide, phrases: pre.phrases })
  if (cartilage && (await pre.add(cartilage)) === 'stopped') return { kind: 'stopped' }
  const base = pre.phrases
  const evidence = evidenceVisits(month, base, [], engine)
  const before = measure(given, evidence, engine).same
  const run = makeRunner({ phrases: base, state: { ...input.state, origin: pre.origin, changes: [...input.state.changes, ...pre.changes] }, evidence, engine, stop, today, forbidden, mode: 'first' })
  const read = () => readEvidence(evidence, run.phrases, engine, forbidden)

  const votes = shapeVotes(month.history, input.since)
  for (const key of READ_KEYS) {
    const vote = votes[key]
    const draft = vote ? shapeDraft(key, vote as ShapeVote<typeof key>, run.phrases) : null
    if (draft && (await run.add(draft)) === 'stopped') return { kind: 'stopped' }
  }
  // 안 쓰는 사유 문장 빼기 → 차트 시술 줄 그대로(4-6절, AC-10720.2 · .3): 모양 뒤, 처방 문구 앞
  for (const draft of unusedReasonDrafts({ evidence, phrases: run.phrases, origin: run.origin, engine })) if ((await run.add(draft)) === 'stopped') return { kind: 'stopped' }
  const copy = chartCopyDraft({ evidence, phrases: run.phrases, origin: run.origin, engine })
  if (copy && (await run.add(copy)) === 'stopped') return { kind: 'stopped' }
  // 끝맺음 · 처방에 있으면 이름 넣기(AC-10721.10): 차트 시술 줄 그대로 바로 뒤
  for (const make of [copyEndingDraft, copyAddDraft]) {
    const draft = make({ evidence, phrases: run.phrases, origin: run.origin, engine })
    if (draft && (await run.add(draft)) === 'stopped') return { kind: 'stopped' }
  }

  const groups = lineGroups(read(), run.phrases)
  const lines = groups.flatMap((group) => {
    const votesOf = group.rows.flatMap(({ reading, vote }) =>
      vote.kind === 'keep' ? [{ key: KEEP, reading }] : vote.kind === 'edit' && vote.template ? [{ key: vote.template, reading }] : [],
    )
    const top = tally(votesOf)[0]
    const of = group.rows.length
    if (!top || top.key === KEEP || !enough(top.n, top.charts.size) || !share(top.n, of, AUTO_RULES.firstShare)) return []
    return [lineDraft(group, top.key, { n: top.n, of, p: top.charts.size }, run.phrases)]
  })
  for (const draft of lines) if ((await run.add(draft)) === 'stopped') return { kind: 'stopped' }

  for (const draft of doctorDrafts(groups, read(), run.phrases, month.doctorNames, today)) if ((await run.add(draft)) === 'stopped') return { kind: 'stopped' }
  for (const draft of siteWordDrafts(read(), run.phrases, 'first')) if ((await run.add(draft)) === 'stopped') return { kind: 'stopped' }
  for (const draft of chartWordDrafts(groups, read(), run.phrases, today)) if ((await run.add(draft)) === 'stopped') return { kind: 'stopped' }
  // 묶음 한 문장(4-3절): 차트 말 뒤에, 앞 단계까지 넣은 설정으로 다시 읽어 만든다
  for (const draft of bundleDrafts({ reads: read(), phrases: run.phrases, state: { origin: run.origin, blocked: input.state.blocked }, engine, forbidden, today }))
    if ((await run.add(draft)) === 'stopped') return { kind: 'stopped' }

  const changes = [...pre.changes, ...run.changes]
  if (!changes.length) return { kind: 'none', memos, visits: evidence.length, before }
  return { kind: 'made', phrases: run.phrases, changes, origin: run.origin, memos, visits: evidence.length, before, after: measure(run.phrases, evidence, engine).same }
}
