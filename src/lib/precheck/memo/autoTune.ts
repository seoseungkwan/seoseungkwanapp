import type { Ask, MemoAutoState, MonthStat, TuneResult } from '@/types/memoAuto'
import { AUTO_LIMITS } from '@/types/memoAuto'
import type { ClaimMonth } from '@/types/precheck'
import { blockKey, canon, fieldPath, ownerOf, sameValue, setAt, valueAt, valueHash } from './autoFields'
import { AUTO_RULES, badText, editOf, enough, leafSets, lineDraft, lineGroups, makeRunner, readEvidence, share, siteWordDrafts, tally, type Draft, type Reading, type Tally } from './autoBuild'
import { cartilageDrugDraft, codeEvidence, unusedCodeDraft } from './autoCodes'
import { bundleDrafts } from './autoBundle'
import { chartCopyDraft, copyAddDraft, copyEndingDraft, unusedReasonDrafts } from './autoCopy'
import { evidenceRange, evidenceVisits, normMemo, type AutoEngine } from './autoMeasure'
import { SHAPE_LABELS, SHAPE_SAMPLES, codeName, fillSample, shapeChangeText } from './autoTemplate'
import { memoWarns, type MustMatch } from './autoWarn'
import type { StyleChange, StyleField } from './learn'
import { answersOf } from './onboarding/answers'
import { neutralPhrases } from './phrases'
import type { Phrases } from './types'

// 매번 다듬기 · 물음(specs/memo-auto design.md 5절, REQ-10705). 순수 함수만 있다 [환자 자료 구역]
// 불러올 때마다 우리 메모와 비트 메모를 견줘, 같은 고침이 넉넉하면 다음에 넣을 것(pending)으로, 갈리거나 사람이 정한 칸이면 물음으로 둔다

export type TuneInput = {
  month: ClaimMonth
  /** 지금 설정(없으면 기본 문구) */
  phrases: Phrases | null
  state: MemoAutoState
  /** 저절로 맞추기 켬. 끄면 셈만 한다 */
  on: boolean
  today: string
  /** 불러온 진료 이름 · 차트번호 */
  forbidden: readonly string[]
  stop: () => boolean
  /** 청구 기준 경고 재료(Worker가 약 역할 표 · rules.json으로 채운다). 없으면 경고 없음 */
  warn?: { codesOf: (match: MustMatch) => Iterable<string>; rules: readonly { id: string; title: string }[] }
}

type AskDraft = Omit<Ask, 'id' | 'at'>
type Rec = Record<string, unknown>
const RULE_HAND = ' · 원장님이 정한 문구'

/** 두 보기 글에서 앞뒤 같은 낱말(빈칸으로 끊음)을 뗀 글(30자). 빈 글이면 채운 글 통째(30자) */
export function splitTexts(a: string, b: string): [string, string] {
  const x = a.split(' ')
  const y = b.split(' ')
  let head = 0
  while (head < x.length && head < y.length && x[head] === y[head]) head++
  let tail = 0
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++
  const cut = (words: string[], full: string) => (words.slice(head, words.length - tail).join(' ').trim() || full).slice(0, 30)
  return [cut(x, a), cut(y, b)]
}

// ── 모양 ─────────────

type StyleRow = { field: StyleField; id: string; value: unknown; style: StyleChange; reading: Reading }

/** 진료마다 모양 고침(learnLines style) — 같은 진료의 같은 칸 · 같은 값은 한 번 */
function styleRows(reads: readonly Reading[]): StyleRow[] {
  const out: StyleRow[] = []
  for (const reading of reads) {
    const seen = new Set<string>()
    for (const line of reading.lines) {
      const style = line.skip === 'style' ? line.style : null
      if (!style) continue
      const value = (style.patch.TPL as Rec | undefined)?.[style.field]
      const id = `${style.field}#${canon(value)}`
      if (seen.has(id)) continue
      seen.add(id)
      out.push({ field: style.field, id, value, style, reading })
    }
  }
  return out
}

/** 모양 보이는 글: 좌우 표기 · 레벨 잇기는 처음 질문 보기 글, 레벨 글자 띄어쓰기는 정해 둔 보기, 부위 · 고정 문구는 그 표기 글 */
function styleTexts(field: StyleField, value: unknown, style: StyleChange, phrases: Phrases): { what: string; before: string; after: string; sample: string; current: string } {
  if (field === 'sideStyle' || field === 'levelSep') {
    const now = answersOf(phrases)[field]
    const sample = SHAPE_SAMPLES[field] as (value: unknown) => string
    return { what: SHAPE_LABELS[field], before: shapeChangeText(field, now), after: shapeChangeText(field, value as never), sample: sample(value), current: sample(now) }
  }
  if (field === 'levelTight') {
    const text = (on: boolean) => (on ? 'L4,5' : 'L 4,5')
    return { what: style.label, before: text(!value), after: text(!!value), sample: text(!!value), current: text(!value) }
  }
  return { what: style.label, before: style.from, after: style.to, sample: style.to, current: style.from }
}

/**
 * 모양 후보 · 물음(AC-10705.1 (가) · .2 · .3 · .4): 칸마다 그 칸을 고친 진료 가운데 같은 값이 진료 3번 · 환자 2명 · 70% 이상이면 후보(사람이 정한 칸이면 hand 물음),
 * 두 값이 둘 다 30% 이상이면 split 물음. 근거 수 of = 그 모양 글이 우리 메모에 나오는 진료, k = 처방 가짓수
 */
function shapeParts(reads: readonly Reading[], phrases: Phrases, state: MemoAutoState, asks: AskDraft[]): Draft[] {
  const rows = styleRows(reads)
  const drafts: Draft[] = []
  for (const field of [...new Set(rows.map((row) => row.field))]) {
    const mine = rows.filter((row) => row.field === field)
    const edited = new Set(mine.map((row) => row.reading)).size
    const [first, second] = tally(mine.map((row) => ({ key: row.id, reading: row.reading })))
    const rowOf = (top: Tally) => mine.find((row) => row.id === top.key)!
    const lead = rowOf(first)
    const of = reads.filter((reading) => reading.shown.includes(lead.style.from)).length
    const setsOf = (top: Tally) => leafSets(phrases, setAt(phrases, fieldPath('TPL', field), rowOf(top).value))
    const editsOf = (top: Tally) => setsOf(top).map((set) => editOf(set.path, valueAt(phrases, set.path), set.after))
    const hand = [first, second].some((top) => top && setsOf(top).some((set) => ownerOf(phrases, state.origin, set.path) === 'hand'))
    const texts = (top: Tally) => styleTexts(field, rowOf(top).value, rowOf(top).style, phrases)
    if (enough(first.n, first.charts.size) && share(first.n, edited, AUTO_RULES.tuneShare)) {
      const shown = texts(first)
      if (hand) {
        const now = setsOf(first).map((set) => editOf(set.path, valueAt(phrases, set.path), valueAt(phrases, set.path)))
        asks.push({ kind: 'hand', key: `hand:${fieldPath('TPL', field)}`, label: `글 모양${RULE_HAND}`, what: shown.what, a: { text: shown.current, n: of - first.n, edits: now }, b: { text: shown.sample, n: first.n, edits: editsOf(first) }, of })
      } else {
        const value = lead.value
        drafts.push({
          kind: 'shape',
          label: '글 모양',
          what: shown.what,
          before: shown.before,
          after: shown.after,
          ex: `예: ${shown.sample}`,
          n: first.n,
          of,
          p: first.charts.size,
          k: new Set(first.rows.map((reading) => [...reading.procs].sort().join('+'))).size,
          sets: (running) => leafSets(running, setAt(running, fieldPath('TPL', field), value)),
          touches: 'all',
          place: { kind: 'field', fieldText: lead.style.from },
        })
      }
    }
    if (!hand && second && enough(first.n, first.charts.size) && enough(second.n, second.charts.size) && share(second.n, edited, AUTO_RULES.splitShare) && share(first.n, edited, AUTO_RULES.splitShare)) {
      asks.push({
        kind: 'split',
        key: `split:${fieldPath('TPL', field)}`,
        label: '글 모양',
        what: texts(first).what,
        a: { text: texts(first).sample, n: first.n, edits: editsOf(first) },
        b: { text: texts(second).sample, n: second.n, edits: editsOf(second) },
        of,
      })
    }
  }
  return drafts
}

// ── 처방 문구 ─────────────

/**
 * 처방 문구 후보 · 물음(AC-10705.1 (나) · .2 · .3 · .4): 코드 · 엔진 칸마다 틀을 고친 진료 가운데 같은 틀이 진료 3번 · 환자 2명 · 70% 이상이면 후보
 * (사람이 정한 칸이면 hand 물음 — a = 지금 틀, b = 직원 고침 틀을 보기 값으로 채운 글), 두 틀이 둘 다 30% 이상이면 split 물음. of = 그 코드 진료 수
 */
function lineParts(reads: readonly Reading[], phrases: Phrases, state: MemoAutoState, asks: AskDraft[]): Draft[] {
  const drafts: Draft[] = []
  for (const group of lineGroups(reads, phrases)) {
    const of = group.rows.length
    const edits = group.rows.filter((row) => row.vote.kind === 'edit')
    const [first, second] = tally(edits.flatMap(({ reading, vote }) => (vote.kind === 'edit' && vote.template ? [{ key: vote.template, reading }] : [])))
    if (!first) continue
    const path = group.field.path
    const name = codeName(phrases, group.code)
    const what = `${group.code} ${name}`
    const now = valueAt(phrases, path)
    const hand = ownerOf(phrases, state.origin, path) === 'hand'
    if (enough(first.n, first.charts.size) && share(first.n, edits.length, AUTO_RULES.tuneShare)) {
      if (hand) {
        asks.push({
          kind: 'hand',
          key: `hand:${path}`,
          label: `처방 문구${RULE_HAND}`,
          what,
          a: { text: fillSample(group.field.template, name), n: of - edits.length, edits: [editOf(path, now, now)] },
          b: { text: fillSample(first.key, name), n: first.n, edits: [editOf(path, now, first.key)] },
          of,
        })
      } else drafts.push(lineDraft(group, first.key, { n: first.n, of, p: first.charts.size }, phrases))
    }
    if (!hand && second && enough(first.n, first.charts.size) && enough(second.n, second.charts.size) && share(second.n, edits.length, AUTO_RULES.splitShare) && share(first.n, edits.length, AUTO_RULES.splitShare)) {
      const [a, b] = splitTexts(fillSample(first.key, name), fillSample(second.key, name))
      asks.push({ kind: 'split', key: `split:${path}`, label: '처방 문구', what, a: { text: a, n: first.n, edits: [editOf(path, now, first.key)] }, b: { text: b, n: second.n, edits: [editOf(path, now, second.key)] }, of })
    }
  }
  return drafts
}

/** 차트 말 후보(AC-10705.6): 값만 고친 줄 · 틀 고친 줄의 부위 짝. 사람이 정한 줄이면 hand 물음 */
function wordParts(reads: readonly Reading[], phrases: Phrases, state: MemoAutoState, asks: AskDraft[]): Draft[] {
  return siteWordDrafts(reads, phrases, 'tune').filter((draft) => {
    const set = (draft.sets as readonly { path: string; after: unknown }[])[0]
    if (ownerOf(phrases, state.origin, set.path) !== 'hand') return true
    const now = valueAt(phrases, set.path)
    asks.push({
      kind: 'hand',
      key: `hand:${set.path}`,
      label: `차트 말${RULE_HAND}`,
      what: draft.what,
      a: { text: draft.before, n: draft.of - draft.n, edits: [editOf(set.path, now, now)] },
      b: { text: draft.after, n: draft.n, edits: [editOf(set.path, now, set.after)] },
      of: draft.of,
    })
    return false
  })
}

// ── 물음 합치기 ─────────────

/**
 * 물음 정리(AC-10705.5 · AC-10704.6): 답한 물음과 열쇠가 같거나 막은 열쇠(바꾸는 쪽 고침)가 들었거나 금지어 · 날짜 모양이 든 물음은 버리고,
 * 답 안 한 물음과 열쇠가 같으면 그 물음의 수(a.n · b.n · of)만 새로 한다. 새 물음 번호 = 'a' + valueHash(열쇠 + 오늘)
 */
function settleAsks(drafts: readonly AskDraft[], state: MemoAutoState, today: string, forbidden: readonly string[]): Ask[] {
  const blocked = new Set(state.blocked)
  const taken = new Set(state.asks.map((ask) => ask.id))
  const out: Ask[] = []
  for (const ask of drafts) {
    if (out.some((row) => row.key === ask.key) || state.asks.some((row) => row.key === ask.key && row.answer)) continue
    const edits = [...ask.a.edits, ...ask.b.edits]
    if (edits.some((edit) => !sameValue(edit.before, edit.after, edit.path) && blocked.has(blockKey(edit)))) continue
    if (badText([ask.what, ask.a.text, ask.b.text, ...edits.map((edit) => edit.after)], forbidden)) continue
    const open = state.asks.find((row) => row.key === ask.key && !row.answer)
    if (open) {
      out.push({ ...structuredClone(open), a: { ...structuredClone(open.a), n: ask.a.n }, b: { ...structuredClone(open.b), n: ask.b.n }, of: ask.of })
      continue
    }
    let id = `a${valueHash([ask.key, today])}`
    while (taken.has(id)) id = `a${valueHash(`${id}+`)}`
    taken.add(id)
    out.push({ id, at: today, ...ask })
  }
  return out.slice(0, AUTO_LIMITS.asks)
}

// ── 다듬기 ─────────────

/**
 * 매번 다듬기(AC-10705): 증거 진료(evidenceVisits — 지금 설정 · 지금 바뀜)를 재어 eval · months를 세고, on이면 줄을 갈라 모양 → 처방 문구(진료 많은 코드부터) → 차트 말
 * 차례로 후보를 만들어 거르고 하나씩 재어(gate, 바탕 = 지금 설정, 앞에서 넣은 것 위에 얹음) 지난 것만 pending에 둔다. 물음은 새로 만들었거나 수를 새로 한 것만 준다.
 * on이 거짓이거나 멈추면(stop) pending · asks · warns는 빈 목록이고 eval · months만 준다. 받은 값은 고치지 않는다
 */
export async function tuneLoad(input: TuneInput, engine: AutoEngine): Promise<TuneResult> {
  const { month, state, today, forbidden, stop } = input
  const phrases = input.phrases ?? neutralPhrases()
  const evidence = evidenceVisits(month, phrases, state.changes, engine)
  const rendered = evidence.length ? engine.render(phrases) : new Map<string, string>()
  const months: Record<string, MonthStat> = {}
  let same = 0
  for (const { visit, bit } of evidence) {
    const equal = normMemo(rendered.get(visit.key) ?? '') === normMemo(bit)
    if (equal) same++
    const row = (months[visit.month] ??= { v: 0, e: 0 })
    row.v++
    if (!equal) row.e++
  }
  const evalRow = { at: today, ...evidenceRange(month), visits: evidence.length, same }
  const quiet = (): TuneResult => ({ pending: [], asks: [], eval: evalRow, months, warns: [] })
  if (!input.on) return quiet()

  const reads = readEvidence(evidence, phrases, engine, forbidden)
  const asks: AskDraft[] = []
  const drafts = [...shapeParts(reads, phrases, state, asks), ...lineParts(reads, phrases, state, asks), ...wordParts(reads, phrases, state, asks)]
  // 메모에 안 쓰는 코드 제외(AC-10718.4): 넓은 증거로 먼저 재어 pending 맨 앞에(다음 불러오기에 넣음)
  const wide = codeEvidence(month)
  const pre = makeRunner({ phrases, state, evidence: wide, engine, stop, today, forbidden, mode: 'tune' })
  const codes = unusedCodeDraft({ evidence: wide, phrases, engine })
  if (codes && (await pre.add(codes)) === 'stopped') return quiet()
  // 연골주사 약(AC-10721.7): 제외 바로 뒤
  const cartilage = cartilageDrugDraft({ evidence: wide, phrases: pre.phrases })
  if (cartilage && (await pre.add(cartilage)) === 'stopped') return quiet()
  const run = makeRunner({ phrases: pre.phrases, state: { ...state, origin: pre.origin, changes: [...state.changes, ...pre.changes] }, evidence, engine, stop, today, forbidden, mode: 'tune' })
  for (const draft of drafts) if ((await run.add(draft)) === 'stopped') return quiet()
  // 안 쓰는 사유 문장 빼기 → 차트 시술 줄 그대로(design.md 4-6절, AC-10720.2 · .3): 묶음 한 문장 앞
  for (const draft of unusedReasonDrafts({ evidence, phrases: run.phrases, origin: run.origin, engine })) if ((await run.add(draft)) === 'stopped') return quiet()
  const copy = chartCopyDraft({ evidence, phrases: run.phrases, origin: run.origin, engine })
  if (copy && (await run.add(copy)) === 'stopped') return quiet()
  // 끝맺음 · 처방에 있으면 이름 넣기(AC-10721.10): 차트 시술 줄 그대로 바로 뒤
  for (const make of [copyEndingDraft, copyAddDraft]) {
    const draft = make({ evidence, phrases: run.phrases, origin: run.origin, engine })
    if (draft && (await run.add(draft)) === 'stopped') return quiet()
  }
  // 묶음 한 문장(design.md 4-3절, AC-10717.5): 지금 후보들 뒤에, 넣은 후보까지 얹은 설정으로 다시 읽어 만든다
  const bundleReads = run.phrases === pre.phrases && pre.phrases === phrases ? reads : readEvidence(evidence, run.phrases, engine, forbidden)
  const bundle = bundleDrafts({ reads: bundleReads, phrases: run.phrases, state: { origin: run.origin, blocked: state.blocked }, engine, forbidden, today })
  for (const draft of bundle) if ((await run.add(draft)) === 'stopped') return quiet()

  const warns = input.warn ? memoWarns({ evidence, engine, phrases, history: month.history, codesOf: input.warn.codesOf, rules: input.warn.rules }) : []
  return { pending: [...pre.changes, ...run.changes].slice(0, AUTO_LIMITS.pending), asks: settleAsks(asks, state, today, forbidden), eval: evalRow, months, warns }
}
