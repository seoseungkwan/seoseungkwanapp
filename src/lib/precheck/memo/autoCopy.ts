import type { FieldPath, OriginMark } from '@/types/memoAuto'
import { enough, share, type Draft } from './autoBuild'
import { ownerOf, setAt } from './autoFields'
import { normMemo, procCodesOf, type AutoEngine, type Evidence } from './autoMeasure'
import type { Phrases } from './types'

// 차트 시술 줄 그대로 · 안 쓰는 사유 문장 빼기(specs/memo-auto design.md 4-6절, REQ-10720). 순수 함수만 있다 [환자 자료 구역]
// 비트 메모가 차트 시술 줄을 그대로 옮긴 글인 병원(하이튼튼)은 한 줄 문장 틀을 '{차트시술}'로, 사유 문장을 쓰지 않는 병원은 그 칸을 비우는 후보를 만든다.
// 후보는 숫자와 정해 둔 글만 담는다(차트 글 · 메모 글을 담지 않음, ADR-071)

/** 기준: 차트 시술 줄과 같은 비트 메모가 증거의 이만큼(%) 이상 · 사유를 쓴 진료 × 20 ≤ 사유 붙은 진료(5% 이하)만 뺌 */
export const COPY_RULES = { share: 50, said: 20 } as const
/** 차트 시술 줄을 그대로 옮기는 한 줄 문장 틀 */
export const COPY_TEMPLATE = '{차트시술}'

const SENTENCE: FieldPath = '/TPL/sentence'
/** 비트 메모에 이런 말이 있으면 사유를 쓰는 병원으로 본다 */
const REASON_WORD = /사유|스케[쥴줄]|내원|요하|불가피|부득이/
/** 사유 문장 칸과 바뀜 이름(AC-10720.3) */
const REASONS = [
  { key: 'ia2', what: '2부위 시술 사유 빼기' },
  { key: 'itv', what: '주사 간격 사유 빼기' },
] as const
/** 사유 글 앞 몇 자로 비트 메모에서 찾나(빈칸 뗌) */
const HEAD = 8

export type CopyInput = {
  /** 증거 진료(evidenceVisits) */
  evidence: readonly Evidence[]
  /** 바탕 설정(앞 단계까지 넣은 것) */
  phrases: Phrases
  /** 칸 주인(Runner의 지금 origin) */
  origin: Readonly<Record<FieldPath, OriginMark>>
  engine: AutoEngine
}

const flat = (text: string) => text.replace(/\s+/g, '')
const chartsOf = (rows: readonly Evidence[]) => new Set(rows.map((row) => row.visit.chart)).size

/**
 * 차트 시술 줄 그대로(AC-10720.2): 한 줄 문장 틀이 빈 글이고 사람 칸이 아니면, '{차트시술}'을 얹어 그린 우리 메모가 비트 메모와 같은 증거 진료가
 * 넉넉하고(enough) 증거의 50% 이상일 때만 바뀜 하나. 아니면 null
 */
export function chartCopyDraft(input: CopyInput): Draft | null {
  const { evidence, phrases, origin, engine } = input
  if (!evidence.length || String(phrases.TPL.sentence ?? '').trim() || ownerOf(phrases, origin, SENTENCE) === 'hand') return null
  const ours = engine.render(setAt(phrases, SENTENCE, COPY_TEMPLATE))
  const same = evidence.filter((row) => normMemo(ours.get(row.visit.key) ?? '') === normMemo(row.bit))
  const p = chartsOf(same)
  if (!enough(same.length, p) || !share(same.length, evidence.length, COPY_RULES.share)) return null
  const codes = [...new Set(evidence.flatMap((row) => procCodesOf(row.visit.rx.map((line) => line.code), phrases)))].sort()
  return {
    kind: 'shape',
    label: '글 모양',
    what: '차트 시술 줄 그대로',
    before: '처방마다 문구로 만듦',
    after: '차트의 시술 줄을 그대로 옮겨 씀',
    n: same.length,
    of: evidence.length,
    p,
    sets: [{ path: SENTENCE, after: COPY_TEMPLATE }],
    touches: 'all',
    place: { kind: 'code', codes },
  }
}

/**
 * 안 쓰는 사유 문장 빼기(AC-10720.3): 사유 칸(2부위 · 주사 간격)마다 우리 메모에 그 사유가 붙는 증거 진료가 넉넉한데
 * 비트 메모엔 그 사유(앞 8자)나 사유 같은 말이 5% 이하로만 있으면 그 칸을 빈 글로 하는 바뀜 하나. 빈 칸 · 사람 칸은 건너뛴다
 */
export function unusedReasonDrafts(input: CopyInput): Draft[] {
  const { evidence, phrases, origin, engine } = input
  if (!evidence.length) return []
  const ours = engine.render(phrases)
  const out: Draft[] = []
  for (const { key, what } of REASONS) {
    const path: FieldPath = `/TPL/${key}`
    const reason = String(phrases.TPL[key] ?? '').trim()
    if (!reason || ownerOf(phrases, origin, path) === 'hand') continue
    const rows = evidence.filter((row) => flat(ours.get(row.visit.key) ?? '').includes(flat(reason)))
    const p = chartsOf(rows)
    const head = flat(reason).slice(0, HEAD)
    const said = rows.filter((row) => flat(row.bit).includes(head) || REASON_WORD.test(row.bit)).length
    if (!enough(rows.length, p) || said * COPY_RULES.said > rows.length) continue
    out.push({
      kind: 'line',
      label: '사유 문장',
      what,
      before: reason,
      after: '쓰지 않음',
      n: rows.length,
      of: evidence.length,
      p,
      sets: [{ path, after: '' }],
      touches: 'all',
      place: { kind: 'field', fieldText: reason },
    })
  }
  return out
}
