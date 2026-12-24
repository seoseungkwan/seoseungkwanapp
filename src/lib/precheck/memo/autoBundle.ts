import type { FieldPath, MemoAutoState } from '@/types/memoAuto'
import { badText, enough, share, type Draft, type FieldSet, type Reading } from './autoBuild'
import { autoLearnId, blockKey, learnPath, ownerOf, setAt } from './autoFields'
import { normMemo, type AutoEngine } from './autoMeasure'
import { codeName, fillSample } from './autoTemplate'
import { applyLearned, autoLearn, backOnly, leftValues, lineSlots, overLearnLimit, slotWords, toPattern, type AutoRule, type SlotWords } from './learn'
import type { LearnRule, Phrases } from './types'

// 묶음 한 문장(specs/memo-auto design.md 4-3절, REQ-10717). 순수 함수만 있다 [환자 자료 구역]
// 처방 묶음 하나를 한 줄로 쓰는 병원에 한 줄 문장 틀(TPL.sentence) + 묶음마다 학습 한 줄을 만든다.
// 틀 글은 서로 다른 환자 2명 이상 · 진료 3번 이상에서 나온 것만 후보가 되고, 보이는 보기 글은 정해 둔 보기 값으로만 채운다(ADR-071)

const upper = (code: unknown) => String(code ?? '').trim().toUpperCase()
const SENTENCE: FieldPath = '/TPL/sentence'

/** 묶음 한 문장 기준(AC-10717.1 · .2 · .3) */
export const BUNDLE_RULES = {
  /** 틀을 만들 묶음 진료(시술 코드 2개 이상) 수 */
  visits: 30,
  /** 줄을 묶어 쓴 묶음 진료 몫(%) */
  share: 60,
  /** 끝 낱말 1등 몫(%) */
  ending: 60,
  /** 묶음 안 비트 모양 1등 몫(%) */
  top: 60,
  /** 틀 + 학습 줄을 넣으려면 같음 수가 바탕보다 늘어야 하는 만큼 */
  gain: 3,
} as const

/** 틀 보기 글의 {시술목록} 보기 값 */
const SAMPLE_LIST = 'IA, FNB, SNB'

export type BundleInput = {
  /** 바탕 설정으로 읽은 증거 진료(readEvidence) */
  reads: readonly Reading[]
  /** 바탕 설정(앞 단계까지 넣은 것) */
  phrases: Phrases
  /** 칸 주인 · 막은 열쇠(Runner의 지금 origin) */
  state: Pick<MemoAutoState, 'origin' | 'blocked'>
  engine: AutoEngine
  /** 불러온 진료 이름 · 차트번호 */
  forbidden: readonly string[]
  today: string
}

/** 빈 줄 없이 다듬은 메모 줄(normMemo) */
const memoLines = (text: string) => normMemo(text).split('\n').filter(Boolean)
/** 글에 칸이 되지 못한 좌우 · 레벨 · 부위 값이 글자로 남았나(AC-10717.2). 빈칸 수는 견주지 않는다(손으로 친 겹빈칸, AC-10720.2) */
const frozen = (text: string, words: SlotWords): boolean => !!text && toPattern(text, words) !== text.replace(/\s+/g, ' ').trim()
/** 글 속 숫자: 칸 `{…}`을 빼고 아라비아 숫자 묶음, K-L · grade 줄이면 로마 숫자 I~IV 낱말도 */
const numbersOf = (text: string): string[] =>
  text
    .replace(/\{[^}]+\}/g, ' ')
    .split('\n')
    .flatMap((line) => [...(line.match(/\d+/g) ?? []), ...(/k-?l|grade/i.test(line) ? (line.match(/\b(?:IV|I{1,3})\b/g) ?? []) : [])])
/** 학습 줄 to · after에 from에 없는 숫자가 글자로 있나 — 진료마다 다른 값(K-L 등급 등)이 굳어 다른 진료에 쓰인다(AC-10717.2) */
const newNumber = (rule: Pick<AutoRule, 'from' | 'to' | 'after'>): boolean => {
  const have = new Set(numbersOf(rule.from))
  return [rule.to, rule.after].some((text) => numbersOf(text ?? '').some((n) => !have.has(n)))
}
/** 메모 줄마다 toPattern(좌우 · 레벨 · 부위 값을 칸으로) */
const patternOf = (text: string, words: SlotWords) =>
  memoLines(text)
    .map((line) => toPattern(line, words))
    .join('\n')
/** 진료 번호 차례(숫자는 수로) */
const byKey = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })
/** 학습 조건의 처방 코드가 그 묶음 코드를 모두 담는가 */
const covers = (rule: Pick<AutoRule, 'when'>, codes: readonly string[]) => {
  const have = new Set(rule.when.codes.map(upper))
  return codes.every((code) => have.has(code))
}
const sameCodes = (a: readonly string[], b: readonly string[]) => [...new Set(a.map(upper))].sort().join('+') === [...new Set(b.map(upper))].sort().join('+')

/**
 * 한 줄 문장 틀 S(AC-10717.1): 묶음 진료가 30번 이상이고, 우리 메모(바탕, 줄 모드)에서 시술 코드가 달린 줄이 2줄 이상인데 비트 메모 줄 수가 그보다 적은
 * 묶음 진료가 60% 이상이면 '{좌우} {시술목록}' + 그 비트 메모 첫 줄 끝 낱말 1등(60% 이상, 금지어 · 날짜 · 토큰 글자가 없을 때). 아니면 null
 */
function sentenceOf(bundles: readonly Reading[], phrases: Phrases, engine: AutoEngine, forbidden: readonly string[]): string | null {
  if (bundles.length < BUNDLE_RULES.visits) return null
  const lines = phrases.TPL.lineJoin === 'oneLine' ? setAt(phrases, '/TPL/lineJoin', 'lines') : phrases
  const packed = bundles.filter((reading) => {
    const procLines = engine.facts(lines, reading.visit.key).filter((fact) => fact.codes.length > 0).length
    return procLines >= 2 && memoLines(reading.bit).length < procLines
  })
  if (!share(packed.length, bundles.length, BUNDLE_RULES.share)) return null
  const ends = new Map<string, number>()
  for (const reading of packed) {
    const word = (memoLines(reading.bit)[0] ?? '').split(' ').at(-1) ?? ''
    if (word) ends.set(word, (ends.get(word) ?? 0) + 1)
  }
  const [word, n] = [...ends].sort((a, b) => b[1] - a[1] || byKey(a[0], b[0]))[0] ?? ['', 0]
  // 끝 낱말이 그 환자 값(양쪽 · 무릎 · 'L4, 5'의 5)이면 모든 묶음에 그 값을 쓰게 된다(memo-learn-batch AC-19802.2)
  const fits = !!word && share(n, packed.length, BUNDLE_RULES.ending) && !/[{}\d]/.test(word) && !badText([word], forbidden) && !leftValues(word, slotWords(phrases), phrases.TPL).length
  return fits ? `{좌우} {시술목록} ${word}` : '{좌우} {시술목록}'
}

type Group = { key: string; codes: string[]; rows: Reading[] }
type Picked = { group: Group; rules: LearnRule[]; n: number; p: number }

/** (정렬한 시술 코드 모음, 우리 메모 toPattern)으로 묶음 진료를 나눈다(AC-10717.2). 진료 수가 많은 묶음부터 */
function groupsOf(bundles: readonly Reading[], ours: (reading: Reading) => string, words: SlotWords): Group[] {
  const map = new Map<string, Group>()
  for (const reading of bundles) {
    const codes = [...new Set(reading.procs.map(upper))].sort()
    const key = `${codes.join('+')}\u0000${patternOf(ours(reading), words)}`
    const group = map.get(key) ?? { key, codes, rows: [] }
    group.rows.push(reading)
    map.set(key, group)
  }
  return [...map.values()].sort((a, b) => b.rows.length - a.rows.length || byKey(a.key, b.key))
}

/** 묶음 안 비트 모양 1등(진료 3번 · 환자 2명 · 60% 이상), 없으면 null */
function topOf(group: Group, words: SlotWords): { rows: Reading[]; charts: Set<string> } | null {
  const tally = new Map<string, Reading[]>()
  for (const reading of group.rows) {
    const pattern = patternOf(reading.bit, words)
    tally.set(pattern, [...(tally.get(pattern) ?? []), reading])
  }
  const charts = (rows: readonly Reading[]) => new Set(rows.map((row) => row.visit.chart))
  const [, rows] = [...tally].sort((a, b) => b[1].length - a[1].length || charts(b[1]).size - charts(a[1]).size || byKey(a[0], b[0]))[0] ?? ['', []]
  const seen = charts(rows)
  if (!enough(rows.length, seen.size) || !share(rows.length, group.rows.length, BUNDLE_RULES.top)) return null
  return { rows, charts: seen }
}

/**
 * 묶음 진료로 한 줄 문장 틀과 묶음마다 학습 줄 후보를 만든다(AC-10717.1 · .2 · .3 · .4). 받은 값은 고치지 않는다.
 * - TPL.sentence가 빈 글이 아니면 그 틀 T로 학습 줄마다 Draft 하나(kind 'line', label '묶음 문장').
 * - 비었고 'hand'가 아니면 AC-10717.1 조건으로 S를 만들어 S + 학습 줄 전부를 Draft 하나로(kind 'shape', 같음 수가 3 이상 늘어야 함). 조건이 안 맞으면 빈 목록.
 * - 묶음마다 대표 진료(1등 모양 가운데 진료 번호가 가장 작은 것) 하나로 autoLearn → 그 묶음 코드를 모두 담은 seen만 → 금지어 · 날짜가 든 줄이 있으면
 *   그 묶음을 버림 → 막은 열쇠 · 'hand' 칸 · 켠 'hand' 학습과 부딪는 줄은 그 줄만 버림 → 남은 줄로 대표 진료 비트 메모를 그대로 만들지 못하면 그 묶음을 버림 →
 *   바탕 학습 줄 수 + 넣을 줄 수가 학습 한도를 넘게 되면 그 뒤 묶음은 만들지 않는다.
 * - 자리 증거는 학습을 만든 묶음의 코드가 든 진료로 센다('한 줄 문장 틀' 글은 우리 메모에 나오지 않는다).
 */
export function bundleDrafts(input: BundleInput): Draft[] {
  const { reads, phrases, state, engine, forbidden, today } = input
  const bundles = reads.filter((reading) => reading.procs.length >= 2)
  if (!bundles.length) return []

  // 1) 틀
  let made: string | null = null
  if (!String(phrases.TPL.sentence ?? '').trim()) {
    if (ownerOf(phrases, state.origin, SENTENCE) === 'hand') return []
    made = sentenceOf(bundles, phrases, engine, forbidden)
    if (!made) return []
  }
  const base = made ? setAt(phrases, SENTENCE, made) : phrases
  const rendered = made ? engine.render(base) : null
  const ours = (reading: Reading) => (rendered ? (rendered.get(reading.visit.key) ?? '') : reading.shown)
  const words = slotWords(base)

  // 2) 묶음 학습
  const blocked = new Set(state.blocked)
  const learned = base.learned ?? []
  const handLearn = (rule: LearnRule) =>
    learned.some((row) => row.on && row.kind === rule.kind && row.from === rule.from && sameCodes(row.when.codes, rule.when.codes) && ownerOf(base, state.origin, learnPath(row.id)) === 'hand')
  const taken: LearnRule[] = []
  const picked: Picked[] = []
  for (const group of groupsOf(bundles, ours, words)) {
    const top = topOf(group, words)
    if (!top) continue
    const rep = [...top.rows].sort((a, b) => byKey(a.visit.key, b.visit.key))[0]
    const shown = ours(rep)
    const origins = engine.origins(base, rep.visit.key)
    const facts = engine.facts(base, rep.visit.key)
    const used = [...new Set(origins.map((row) => row.rule).filter((id): id is string => !!id))]
    const when = { codes: [...rep.procs], regions: [], chartWords: [], withCodes: [], doctors: [] }
    const { seen } = autoLearn({ shown, origins, edited: rep.bit, when, slotsOf: (line) => lineSlots(line, words), words, phrases: base, rules: learned, forbidden, facts, drugs: rep.drugs, used, holes: true, keepValues: true })
    const kept = seen.filter((rule) => covers(rule, group.codes))
    if (!kept.length || badText(kept, forbidden)) continue
    // 칸이 되지 못한 좌우 · 레벨 · 부위 값이 글자로 남은 학습은 다른 쪽 · 다른 레벨 진료에 틀린 값을 쓴다(AC-10717.2)
    if (kept.some((rule) => frozen(rule.to, words) || frozen(rule.after, words))) continue
    // 앱이 모르는 글로 적은 값(오른쪽 · 양쪽 · RT · L4.5 · 허리)도 같다. 허리 표기로 홀로 선 L은 아니다(memo-learn-batch AC-19802.1 · .3)
    const back = backOnly(rep.bit, `${rep.visit.lines.join('\n')}\n${shown}`, words, base.TPL)
    if (kept.some((rule) => leftValues(rule.to, words, base.TPL, { from: rule.from, regions: rule.when.regions, back }).length)) continue
    // 칸이 아닌 숫자(K-L 등급 등)가 글자로 굳은 학습도 다른 진료에 틀린 값을 쓴다(AC-10717.2, 2026-12-10 독립 검토)
    if (kept.some(newNumber)) continue
    const rules: LearnRule[] = []
    for (const row of kept) {
      const id = autoLearnId(row, [...learned, ...taken, ...rules])
      const rule: LearnRule = { id, name: row.name, kind: row.kind, from: row.from, to: row.to, after: row.after, when: row.when, on: true, left: 0, made: today }
      const path = learnPath(id)
      if (blocked.has(blockKey({ path, after: rule })) || ownerOf(base, state.origin, path) === 'hand' || handLearn(rule)) continue
      rules.push(rule)
    }
    if (!rules.length) continue
    const ctx = { codes: new Set(rep.rx), regions: new Set(facts.flatMap((fact) => fact.regions)), chartText: rep.visit.lines.join('\n'), doctors: rep.visit.doctors ?? [], words, facts }
    if (normMemo(applyLearned(shown, rules, ctx, base.TPL.lineJoin).text) !== normMemo(rep.bit)) continue
    if (overLearnLimit({ ...base, learned: [...learned, ...taken, ...rules] })) break
    taken.push(...rules)
    picked.push({ group, rules, n: top.rows.length, p: top.charts.size })
  }
  if (!picked.length) return []

  // 3) 바뀜
  const learnSets = (rules: readonly LearnRule[]): FieldSet[] => rules.map((rule) => ({ path: learnPath(rule.id), after: rule }))
  if (made) {
    const sample = fillSample(made.replaceAll('{시술목록}', SAMPLE_LIST))
    return [
      {
        kind: 'shape',
        label: '글 모양',
        what: `한 줄 문장 · 묶음 ${picked.length}개`,
        before: '줄마다 따로',
        after: sample,
        // ex 없음: after가 이미 보기 글이라 같은 글이 두 번 보이지 않게(AC-10717.3)
        n: picked.reduce((sum, row) => sum + row.n, 0),
        of: bundles.length,
        p: new Set(bundles.map((reading) => reading.visit.chart)).size,
        sets: [{ path: SENTENCE, after: made }, ...learnSets(taken)],
        touches: 'all',
        place: { kind: 'code', codes: [...new Set(picked.flatMap((row) => row.group.codes))].sort() },
        minGain: BUNDLE_RULES.gain,
      },
    ]
  }
  return picked.flatMap(({ group, rules, n, p }) =>
    rules.map(
      (rule): Draft => ({
        kind: 'line',
        label: '묶음 문장',
        what: `${group.codes[0]} ${codeName(base, group.codes[0])} 외 ${group.codes.length - 1}개`,
        before: fillSample(rule.from),
        after: fillSample(rule.to),
        n,
        of: group.rows.length,
        p,
        sets: learnSets([rule]),
        touches: [...group.codes],
        place: { kind: 'code', codes: [...group.codes] },
        learn: rule,
      }),
    ),
  )
}
