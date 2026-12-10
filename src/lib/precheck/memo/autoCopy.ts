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

// ── 끝맺음 · 처방에 있으면 이름 넣기(AC-10721.10) ─────────────

/** 기준: 끝맺음은 증거의 60% 이상 같을 때 · 이름 넣기는 빠진 진료의 80% 이상 비트 메모에 쓸 때 */
const ENDING_SHARE = 60
const ADD_SHARE = 80
const ENDING = /시행(?:함|하였음|했음|하였다)?\.?$/
const KL_LINE = /^K-?L\s*grade/i
const nameRe = (name: string) => new RegExp(`(?<![A-Za-z0-9가-힣])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9가-힣])`, 'i')

/** 비트 메모 마지막 줄(K-L 줄 빼고)의 끝맺음 '시행…'. 없으면 null */
function bitEnding(bit: string): string | null {
  const lines = bit.split('\n').map((line) => line.trim()).filter((line) => line && !KL_LINE.test(line))
  const found = lines.length ? lines[lines.length - 1]!.match(ENDING) : null
  return found ? found[0] : null
}

/**
 * 끝맺음(AC-10721.10 가): 틀이 '{차트시술}'뿐(사람 칸 아님)이고 비트 메모 끝맺음이 진료 3번 · 환자 2명 이상 · 60% 이상 같으면
 * 틀을 '{차트시술} 끝맺음'으로 하는 바뀜 하나. 없으면 null
 */
export function copyEndingDraft(input: CopyInput): Draft | null {
  const { evidence, phrases, origin } = input
  if (!evidence.length || String(phrases.TPL.sentence ?? '').trim() !== COPY_TEMPLATE || ownerOf(phrases, origin, SENTENCE) === 'hand') return null
  const tally = new Map<string, Evidence[]>()
  for (const row of evidence) {
    const ending = bitEnding(row.bit)
    if (ending) tally.set(ending, [...(tally.get(ending) ?? []), row])
  }
  const [top] = [...tally.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  if (!top || !enough(top[1].length, chartsOf(top[1])) || !share(top[1].length, evidence.length, ENDING_SHARE)) return null
  const codes = [...new Set(evidence.flatMap((row) => procCodesOf(row.visit.rx.map((line) => line.code), phrases)))].sort()
  return {
    kind: 'shape',
    label: '글 모양',
    what: '끝맺음',
    before: '차트 끝맺음 그대로',
    after: top[0],
    n: top[1].length,
    of: evidence.length,
    p: chartsOf(top[1]),
    sets: [{ path: SENTENCE, after: `${COPY_TEMPLATE} ${top[0]}` }],
    touches: 'all',
    place: { kind: 'code', codes },
  }
}

/** 사전 줄 열쇠(엔진 cm과 같은 찾기). 없으면 null */
function codeKey(phrases: Phrases, code: string): string | null {
  const map = phrases.CODEMAP ?? {}
  return [code, code.trim(), code.trim().toUpperCase(), code.trim().toLowerCase()].find((key) => Object.hasOwn(map, key) && !!map[key]) ?? null
}

/**
 * 처방에 있으면 이름 넣기(AC-10721.10 나): '{차트시술}' 틀에서 처방 시술 코드(사전 proc, add 칸 없음, 급여)의 메모 이름이 우리 메모에 없는 진료를 코드마다 세어,
 * 비트 메모에 그 이름이 있는 진료가 진료 3번 · 환자 2명 이상 · 80% 이상이면 그 코드 줄 add를 참으로 묶은 바뀜 하나. 없으면 null
 */
export function copyAddDraft(input: CopyInput): Draft | null {
  const { evidence, phrases, engine } = input
  if (!evidence.length || !String(phrases.TPL.sentence ?? '').includes(COPY_TEMPLATE)) return null
  const ours = engine.render(phrases)
  const tally = new Map<string, { key: string; name: string; said: Evidence[]; missing: number }>()
  for (const row of evidence) {
    const memo = ours.get(row.visit.key) ?? ''
    const seen = new Set<string>()
    for (const line of row.visit.rx) {
      const key = codeKey(phrases, line.code)
      const entry = key ? phrases.CODEMAP[key] : undefined
      if (!key || !entry || seen.has(key) || entry.k !== 'proc' || entry.add !== undefined || entry.pendingReview === true || line.benefit === false) continue
      const name = String(entry.n ?? '').trim()
      if (name.length < 2 || nameRe(name).test(memo)) continue
      seen.add(key)
      const item = tally.get(key) ?? { key, name, said: [], missing: 0 }
      item.missing++
      if (nameRe(name).test(row.bit)) item.said.push(row)
      tally.set(key, item)
    }
  }
  const picked = [...tally.values()].filter((item) => enough(item.said.length, chartsOf(item.said)) && share(item.said.length, item.missing, ADD_SHARE)).sort((a, b) => a.key.localeCompare(b.key))
  if (!picked.length) return null
  const rows = [...new Set(picked.flatMap((item) => item.said))]
  const codes = picked.map((item) => item.key.toUpperCase())
  return {
    kind: 'line',
    label: '처방코드',
    what: `처방에 있으면 이름 넣기 ${picked.length}개`,
    before: '차트에 없으면 빠짐',
    after: `넣기: ${picked.map((item) => item.name).join(', ')}`,
    n: rows.length,
    of: evidence.length,
    p: chartsOf(rows),
    sets: picked.map((item) => ({ path: `/CODEMAP/${item.key}/add` as FieldPath, after: true })),
    touches: codes,
    place: { kind: 'code', codes },
  }
}
