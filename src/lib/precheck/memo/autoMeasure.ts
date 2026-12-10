import type { Change, FieldEdit } from '@/types/memoAuto'
import { AUTO_LIMITS } from '@/types/memoAuto'
import type { ClaimMonth, Visit } from '@/types/precheck'
import { lastTouchOf, setAt } from './autoFields'
import { wordRe } from './chart'
import { overLearnLimit, type LineOrigin } from './learn'
import { validatePhrases } from './phrases'
import type { LineFact, Phrases } from './types'

// 재기(specs/memo-auto design.md 3절, AC-10701.3 · .5 · AC-10702). 순수 함수만 있다 [환자 자료 구역]
// 재는 기준 하나: 우리 메모(엔진 글 + 학습 덧씌우기)가 비트에 들어간 메모와 normMemo로 같은 진료 수. 후보는 재 보고 나아질 때만 넣는다

/** 글 만들기 꼴. 순수 모듈은 이 꼴만 안다(Worker가 진짜 엔진으로, 시험은 가짜로 채운다) */
export type AutoEngine = {
  /** 진료 번호 → 우리 메모 글(엔진 글에 학습을 덧씌운 글) */
  render(phrases: Phrases): ReadonlyMap<string, string>
  /** 그 진료 메모의 줄 정보 */
  facts(phrases: Phrases, visitKey: string): LineFact[]
  /** 그 진료 메모의 줄 출처(applyLearned 'origins') */
  origins(phrases: Phrases, visitKey: string): LineOrigin[]
}
/** 증거 진료 하나: 진료와 비트 메모 한 글 */
export type Evidence = { visit: Visit; bit: string }
/** 자리 증거를 세는 법: code = 그 코드가 든 증거, field = 지금 우리 메모에 fieldText가 나오는 증거, word = 차트 글에 그 낱말이 든 증거 */
export type GatePlace = { kind: 'code' | 'field' | 'word'; codes?: string[]; fieldText?: string; word?: string }
export type GateCandidate = {
  id: string
  edits: FieldEdit[]
  /** 후보가 닿는 처방 코드(대문자) 또는 모든 코드 */
  touches: string[] | 'all'
  place: GatePlace
  change: Omit<Change, 'id' | 'at' | 'who'>
}
/** 뺀 까닭: 줄어듦 · 바뀜 없음 · 증거 적음 · 검사 못 지남 */
export type DropWhy = 'worse' | 'nochange' | 'thin' | 'invalid'
export type GateResult =
  | { stopped: true }
  | { stopped: false; added: GateCandidate[]; dropped: { id: string; why: DropWhy }[]; before: number; after: number; phrases: Phrases; visits: number }

/** 빈칸 표시 줄([좌우 확인] · [약 확인: …] · [코드 확인: …]) — learn.ts HOLE_LINE과 같은 모양(그 파일은 내보내지 않아 여기 둔다) */
const HOLE_LINE = /\[[^\]\n]*확인[^\]\n]*\]/
/** 이력 메모는 500자에서 잘리므로 500자는 잘렸을 수 있다 */
const BIT_MAX = 500

const upper = (code: string) => code.trim().toUpperCase()

/** 견주는 글(AC-10701.3): 줄바꿈 맞춤 · 탭은 빈칸 · 줄 앞뒤 빈칸 뗌 · 이어진 빈칸 하나로 · 빈 줄 뺌. 글자 · 줄 차례 · 대소문자는 그대로 */
export function normMemo(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .split('\n')
    .map((line) => line.trim().replace(/ {2,}/g, ' '))
    .filter((line) => line !== '')
    .join('\n')
}

const rxCodes = (visit: Visit) => [...new Set(visit.rx.map((row) => upper(row.code)))]

/**
 * 증거 진료(AC-10701.5): 빈 글 아닌 비트 메모가 정확히 하나이고 500자 미만 · 지금 설정으로 만든 우리 메모가 빈 글이 아니고 빈칸 표시가 없음 ·
 * 그 진료 처방 코드에 닿는 마지막 바뀐 날이 없거나 진료 날이 그보다 늦음 — 셋을 다 맞는 진료만, 진료 차례 그대로
 */
export function evidenceVisits(month: Pick<ClaimMonth, 'period' | 'visits'>, phrases: Phrases, changes: readonly Change[], engine: AutoEngine): Evidence[] {
  const ours = engine.render(phrases)
  const touch = lastTouchOf(changes, phrases)
  const out: Evidence[] = []
  for (const visit of month.visits) {
    const memos = visit.memosInBit.filter((memo) => memo.trim() !== '')
    if (memos.length !== 1 || memos[0].length >= BIT_MAX) continue
    const text = ours.get(visit.key) ?? ''
    if (normMemo(text) === '' || HOLE_LINE.test(text)) continue
    const last = touch(rxCodes(visit))
    if (last !== null && visit.date <= last) continue
    out.push({ visit, bit: memos[0] })
  }
  return out
}

/** 잰 기간 두 끝 = 불러온 차트 기간의 두 끝 */
export function evidenceRange(month: Pick<ClaimMonth, 'period'>): { from: string; to: string } {
  return { from: month.period.from, to: month.period.to }
}

/** 증거마다 같은가 */
function sameFlags(rendered: ReadonlyMap<string, string>, evidence: readonly Evidence[]): boolean[] {
  return evidence.map((row) => normMemo(rendered.get(row.visit.key) ?? '') === normMemo(row.bit))
}
const countTrue = (flags: readonly boolean[]) => flags.reduce((sum, flag) => sum + (flag ? 1 : 0), 0)

/** 잰 것(AC-10702.1): 증거 수와 같음 수 */
export function measure(phrases: Phrases, evidence: readonly Evidence[], engine: AutoEngine): { visits: number; same: number } {
  if (!evidence.length) return { visits: 0, same: 0 }
  return { visits: evidence.length, same: countTrue(sameFlags(engine.render(phrases), evidence)) }
}

/**
 * 시술 코드(대문자, 겹침 없이 받은 차례): CODEMAP에 줄이 있고(지운 코드 아님) k가 'proc'이며 pendingReview가 아닌 코드
 */
export function procCodesOf(codes: readonly string[], phrases: Phrases): string[] {
  const deleted = new Set((phrases.CODEMAP_DEL ?? []).map(upper))
  const out: string[] = []
  for (const raw of codes) {
    const code = upper(raw)
    if (!code || out.includes(code) || deleted.has(code)) continue
    const map = phrases.CODEMAP ?? {}
    const key = [code, raw, raw.trim(), code.toLowerCase()].find((name) => Object.hasOwn(map, name))
    const row = key === undefined ? undefined : map[key]
    if (row?.k === 'proc' && !row.pendingReview) out.push(code)
  }
  return out
}

const groupKey = (visit: Visit, phrases: Phrases) => [...procCodesOf(rxCodes(visit), phrases)].sort().join('+')

/** 시술 코드 모음(정렬해 '+'로 이음, 없으면 '')마다 증거 수 · 같음 수 */
export function groupSame(phrases: Phrases, evidence: readonly Evidence[], engine: AutoEngine): Map<string, { visits: number; same: number }> {
  const flags = evidence.length ? sameFlags(engine.render(phrases), evidence) : []
  const out = new Map<string, { visits: number; same: number }>()
  evidence.forEach((row, i) => {
    const key = groupKey(row.visit, phrases)
    const now = out.get(key) ?? { visits: 0, same: 0 }
    out.set(key, { visits: now.visits + 1, same: now.same + (flags[i] ? 1 : 0) })
  })
  return out
}

/** 다른 메시지가 끼어들 틈 */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** 자리 증거 수 */
function placeCount(place: GatePlace, evidence: readonly Evidence[], rendered: ReadonlyMap<string, string>): number {
  if (place.kind === 'code') {
    const codes = new Set((place.codes ?? []).map(upper))
    return evidence.filter((row) => rxCodes(row.visit).some((code) => codes.has(code))).length
  }
  if (place.kind === 'field') {
    const text = place.fieldText ?? ''
    if (!text) return 0
    return evidence.filter((row) => (rendered.get(row.visit.key) ?? '').includes(text)).length
  }
  const word = (place.word ?? '').trim()
  if (!word) return 0
  const re = new RegExp(wordRe(word), 'i')
  return evidence.filter((row) => row.visit.lines.some((line) => re.test(line))).length
}

/**
 * 재 보고 나아질 때만 넣기(AC-10702.2~.6). 후보마다 차례로: 얹은 설정이 검사를 지나고(invalid) · 자리 증거가 넉넉하고(thin) ·
 * 증거 메모가 하나라도 바뀌고(nochange) · 전체 같음 수와 후보가 닿지 않는 시술 코드 묶음마다 같음 수가 줄지 않으면(worse) 넣고 바탕을 바꾼다.
 * 후보마다 한 번 쉬고, stop()이 참이면 stopped만 준다(반만 만든 설정 없음). 받은 바탕은 고치지 않는다
 */
export async function gate(input: { base: Phrases; candidates: readonly GateCandidate[]; evidence: readonly Evidence[]; engine: AutoEngine; stop: () => boolean }): Promise<GateResult> {
  const { base, candidates, evidence, engine, stop } = input
  const groups = evidence.map((row) => groupKey(row.visit, base))
  let phrases = base
  let rendered = engine.render(base)
  let flags = sameFlags(rendered, evidence)
  const before = countTrue(flags)
  const added: GateCandidate[] = []
  const dropped: { id: string; why: DropWhy }[] = []

  for (const candidate of candidates) {
    await breathe()
    if (stop()) return { stopped: true }

    // 값 없이 둔 고침(big)은 얹을 수 없다
    const next = candidate.edits.some((edit) => edit.big) ? null : candidate.edits.reduce((acc, edit) => setAt(acc, edit.path, edit.after), phrases)
    if (!next || !validatePhrases(next).ok || overLearnLimit(next)) {
      dropped.push({ id: candidate.id, why: 'invalid' })
      continue
    }
    const need = candidate.place.kind === 'word' ? AUTO_LIMITS.minWordEvidence : AUTO_LIMITS.minEvidence
    if (placeCount(candidate.place, evidence, rendered) < need) {
      dropped.push({ id: candidate.id, why: 'thin' })
      continue
    }
    const nextRendered = engine.render(next)
    const moved = evidence.some((row) => normMemo(nextRendered.get(row.visit.key) ?? '') !== normMemo(rendered.get(row.visit.key) ?? ''))
    if (!moved) {
      dropped.push({ id: candidate.id, why: 'nochange' })
      continue
    }
    const nextFlags = sameFlags(nextRendered, evidence)
    if (countTrue(nextFlags) < countTrue(flags) || worseOutside(candidate.touches, groups, flags, nextFlags)) {
      dropped.push({ id: candidate.id, why: 'worse' })
      continue
    }
    added.push(candidate)
    phrases = next
    rendered = nextRendered
    flags = nextFlags
  }
  return { stopped: false, added, dropped, before, after: countTrue(flags), phrases, visits: evidence.length }
}

/** 후보가 닿지 않는 시술 코드 묶음 가운데 같음 수가 준 묶음이 있나 */
function worseOutside(touches: string[] | 'all', groups: readonly string[], now: readonly boolean[], next: readonly boolean[]): boolean {
  if (touches === 'all') return false
  const touched = new Set(touches.map(upper))
  const diff = new Map<string, number>()
  groups.forEach((key, i) => {
    if (key.split('+').some((code) => code && touched.has(code))) return
    diff.set(key, (diff.get(key) ?? 0) + (next[i] ? 1 : 0) - (now[i] ? 1 : 0))
  })
  return [...diff.values()].some((delta) => delta < 0)
}
