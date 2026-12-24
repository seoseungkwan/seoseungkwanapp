import type { ClaimMonth, RxLine } from '@/types/precheck'
import { enough, share, type Draft, type FieldSet } from './autoBuild'
import { fieldPath } from './autoFields'
import type { AutoEngine, Evidence } from './autoMeasure'
import { cartilageDrugNamed } from './engine'
import { leftValues, slotWords, type SlotWords } from './learn'
import type { Phrases } from './types'

// 메모에 안 쓰는 코드 제외(specs/memo-auto REQ-10718, design.md 4-4절). 순수 함수다.
// 처방코드 사전에 없는 급여 코드는 시술 줄이 있는 메모마다 엔진이 '[코드 확인: 이름]'을 붙인다. 지금 증거(evidenceVisits)는 빈칸 표시가 든 진료를 빼므로
// 그런 코드가 거의 모든 진료에 붙는 병원(2026-12-10 하이튼튼)은 증거가 0번이 된다. 그 병원 비트 메모에 그 약 이름 · 코드를 거의 쓰지 않으면(5% 이하)
// 처방코드 탭 '제외'와 같은 CODEMAP 줄 `{ n, k: 'skip', rg: null }`로 묶어 바뀜 하나를 만든다. 헷갈리면 쓴 것으로 봐 제외하지 않는다

/** 비트 메모 글자 한계(autoMeasure BIT_MAX와 같음) */
const BIT_MAX = 500
/** 이름 끝에서 떼어 보는 약 꼴 말 */
const FORM_END = /(정|주|캡슐|시럽|액|연고|크림|패취|패치)$/
/** 비트 메모에 이만큼 넘게 쓰면 쓰는 코드다: 쓴 진료 × 20 ≤ 진료 수(5% 이하)만 제외 */
const SAID_SHARE = 20

const upper = (code: string) => code.trim().toUpperCase()
const flat = (text: string) => text.replace(/\s+/g, '').toLowerCase()

/**
 * 넓은 증거(AC-10718.1): 빈 글 아닌 비트 메모가 정확히 하나이고 500자 미만인 진료. 빈칸 표시가 있어도 든다(지금 증거와 다른 점)
 */
export function codeEvidence(month: Pick<ClaimMonth, 'visits'>): Evidence[] {
  const out: Evidence[] = []
  for (const visit of month.visits) {
    const memos = visit.memosInBit.filter((memo) => memo.trim() !== '')
    if (memos.length === 1 && memos[0].length < BIT_MAX) out.push({ visit, bit: memos[0] })
  }
  return out
}

/** 엔진이 그 처방에 붙이는 빈칸 글(engine codeChecks와 같은 모양) */
const holeOf = (row: RxLine) => `[코드 확인: ${String(row.name ?? '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim() || upper(row.code)}]`

/** 사전(CODEMAP)에 줄이 있거나 지운 코드(CODEMAP_DEL)인가 — 엔진 cm · isDeleted와 같은 찾기 */
function known(phrases: Phrases, code: string): boolean {
  const map = phrases.CODEMAP ?? {}
  if ([code, code.trim(), upper(code), code.trim().toLowerCase()].some((key) => Object.hasOwn(map, key) && map[key])) return true
  const deleted = new Set(phrases.CODEMAP_DEL ?? [])
  return [code, upper(code), code.toLowerCase()].some((key) => deleted.has(key))
}

/** 이름에서 '(' · '_' · '[' 앞까지 */
const coreOf = (name: string) => name.split(/[(_[]/)[0]!.trim()

/** 비트 메모에서 찾아볼 말: 이름 앞부분 · 약 꼴 말을 뗀 것 · 4자 이상이면 앞 3자(2자 이상), 코드(앞 '!' 뗀 것, 3자 이상) */
function wordsOf(row: RxLine): string[] {
  const core = flat(coreOf(String(row.name ?? '')))
  const words = [core, core.replace(FORM_END, ''), ...(core.length >= 4 ? [core.slice(0, 3)] : [])].filter((word) => word.length >= 2)
  const code = flat(row.code.replace(/^!+/, ''))
  if (code.length >= 3) words.push(code)
  return [...new Set(words)]
}

type Tally = { code: string; key: string; name: string; short: string; visits: Set<string>; charts: Set<string>; said: number }

/**
 * 메모에 안 쓰는 코드(AC-10718.1 · .2): 바탕 설정으로 만든 우리 메모에 '[코드 확인]'이 든 넓은 증거 진료를 코드마다 세고,
 * 진료 3번 · 환자 2명 이상이고 비트 메모에 쓴 진료가 5% 이하인 코드를 묶어 바뀜 하나. 없으면 null
 */
export function unusedCodeDraft(input: { evidence: readonly Evidence[]; phrases: Phrases; engine: AutoEngine }): Draft | null {
  const { evidence, phrases, engine } = input
  if (!evidence.length) return null
  const ours = engine.render(phrases)
  const tally = new Map<string, Tally>()
  for (const { visit, bit } of evidence) {
    const text = ours.get(visit.key) ?? ''
    if (!text.includes('[코드 확인: ')) continue
    const said = flat(bit)
    const seen = new Set<string>()
    for (const row of visit.rx) {
      const key = upper(row.code)
      if (!key || row.benefit === false || seen.has(key) || known(phrases, row.code)) continue
      seen.add(key)
      if (!text.includes(holeOf(row))) continue
      const name = String(row.name ?? '').trim()
      const item = tally.get(key) ?? { code: row.code.trim(), key, name: name || row.code.trim(), short: coreOf(name) || row.code.trim(), visits: new Set(), charts: new Set(), said: 0 }
      item.visits.add(visit.key)
      item.charts.add(visit.chart)
      if (wordsOf(row).some((word) => said.includes(word))) item.said++
      tally.set(key, item)
    }
  }
  // 연골주사 약은 제외하지 않는다: cartilageDrugDraft가 따로 연골주사 약 줄로 넣는다(AC-10721.7)
  const picked = [...tally.values()]
    .filter((item) => enough(item.visits.size, item.charts.size) && item.said * SAID_SHARE <= item.visits.size && !cartilageDrugNamed(item.name))
    .sort((a, b) => b.visits.size - a.visits.size || a.key.localeCompare(b.key))
  if (!picked.length) return null

  const visits = new Set(picked.flatMap((item) => [...item.visits]))
  const charts = new Set(evidence.filter((row) => visits.has(row.visit.key)).map((row) => row.visit.chart))
  const codes = picked.map((item) => item.key)
  const sets: FieldSet[] = picked.map((item) => ({ path: fieldPath('CODEMAP', item.code), after: { n: item.name, k: 'skip', rg: null } }))
  return {
    kind: 'line',
    label: '처방코드',
    what: `메모에 안 쓰는 코드 ${picked.length}개 제외`,
    before: '[코드 확인] 표시',
    after: `제외: ${picked.map((item) => item.short).join(', ')}`,
    n: visits.size,
    of: evidence.length,
    p: charts.size,
    sets,
    touches: codes,
    place: { kind: 'code', codes },
  }
}

// ── 연골주사 약(AC-10721.7) ─────────────
// 연골주사 약을 '제외'하면 엔진이 연골주사 날을 못 알아보고, 안 정한 약이면 연골주사 줄 대신 [약 확인]만 남는다(2026-12-10 하이튼튼 비엠히알주).
// 그래서 사전에 없거나 제외인 연골주사 약은 연골주사 약 줄(cartilage 참)로, 그 진료 시술마다 시술별 약은 '빼기'(약 이름 안 씀)로 넣는다.
// 비트 메모에 늘 같은 회차 조각('Rt 슬관절 콘쥬란 3회차')이 있으면 그 틀을 그 약 줄의 연골주사 문구로 넣고, 이름 짐작에 안 맞는 약(콘쥬란)은 이때만 고른다

/** 연골주사 틀의 {좌우} 자리에 오는 말 */
const SIDE_WORD = /(?<![A-Za-z가-힣])(?:Rt|Lt|Both|RT|LT|BOTH|rt|lt|both|우측|좌측|양측|(?:오른|왼|양)[쪽편])\.?(?![A-Za-z가-힣])/
const ROUND_WORD = /\d+(\s*회차)/
/** K-L 줄(엔진 문장 모드와 같은 알아보기) */
const KL_LINE = /^K-?L\s*grade/i
/** K-L 줄은 그 코드 진료의 이만큼(%) 넘게 똑같아야 붙인다 */
const KL_SHARE = 90
/** 연골주사 문구 길이 한계 */
const SHAPE_MAX = 60

/** 사전 줄 열쇠(엔진 cm과 같은 찾기). 없으면 null */
function keyOf(phrases: Phrases, code: string): string | null {
  const map = phrases.CODEMAP ?? {}
  return [code, code.trim(), upper(code), code.trim().toLowerCase()].find((key) => Object.hasOwn(map, key) && !!map[key]) ?? null
}

/** 엔진 procKeys와 같은 시술 열쇠: 사전 시술 줄(검토 전 아님)이면 표준 코드 또는 코드(대문자) */
function procKey(phrases: Phrases, code: string): string | null {
  const key = keyOf(phrases, code)
  const row = key ? phrases.CODEMAP[key] : undefined
  return row && row.k === 'proc' && row.pendingReview !== true ? upper(row.standardCode || code) : null
}

/** 비트 메모에서 그 약의 회차 조각을 틀로(첫 좌우 말 → {좌우}, 회차 앞 숫자 → {회차}). 없거나 좌우 · 레벨이 글자로 남으면(콘쥬란(우) — 다른 쪽 환자에게도 나온다, memo-learn-batch AC-19803.3) null */
function roundShape(bit: string, short: string, named: boolean, phrases: Phrases, words: SlotWords): string | null {
  const word = flat(short)
  for (const piece of bit.split(/\n|,/)) {
    const text = piece.replace(/\s+/g, ' ').trim()
    if (!ROUND_WORD.test(text) || !((word.length >= 2 && flat(text).includes(word)) || (named && /연골/.test(text)))) continue
    const shape = text.replace(SIDE_WORD, '{좌우}').replace(ROUND_WORD, '{회차}$1')
    return shape.length <= SHAPE_MAX && !leftValues(shape, words, phrases.TPL).some((slot) => slot !== '부위') ? shape : null
  }
  return null
}

type Seen = { visits: Set<string>; charts: Set<string> }
type CartTally = Tally & { named: boolean; procs: Set<string>; shapes: Map<string, Seen>; kls: Map<string, Seen> }

/** 셈에 진료 하나 더하기 */
function count(map: Map<string, Seen>, key: string, visit: { key: string; chart: string }) {
  const seen = map.get(key) ?? { visits: new Set(), charts: new Set() }
  seen.visits.add(visit.key)
  seen.charts.add(visit.chart)
  map.set(key, seen)
}

/** 비트 메모의 K-L 줄(빈칸 하나로). 없으면 null */
function klLine(bit: string): string | null {
  const line = bit.split('\n').map((row) => row.replace(/\s+/g, ' ').trim()).find((row) => KL_LINE.test(row))
  return line && line.length <= SHAPE_MAX ? line : null
}

/** 가장 많은 회차 틀: 진료 3번 · 환자 2명 이상이고 그 코드 진료의 절반 넘게면. 없으면 null */
function topShape(item: CartTally): string | null {
  const most = (map: Map<string, Seen>) => [...map.entries()].sort((a, b) => b[1].visits.size - a[1].visits.size || a[0].localeCompare(b[0]))[0]
  const top = most(item.shapes)
  if (!top || !enough(top[1].visits.size, top[1].charts.size) || top[1].visits.size * 2 <= item.visits.size) return null
  // 그 코드 진료 거의 모두(90% 이상)가 똑같은 K-L 줄을 쓰면 다음 줄로 붙인다. 환자마다 다르면 붙이지 않는다
  const kl = most(item.kls)
  return kl && enough(kl[1].visits.size, kl[1].charts.size) && share(kl[1].visits.size, item.visits.size, KL_SHARE) ? `${top[0]}\n${kl[0]}` : top[0]
}

/**
 * 연골주사 약(AC-10721.7): 넓은 증거에서 사전에 없거나 제외인 코드 가운데 이름 짐작에 맞고 비트 메모에 이름을 안 쓰는(5% 이하) 것,
 * 또는 비트 메모에 늘 같은 회차 조각이 있는 것을 진료 3번 · 환자 2명 이상이면 묶어 바뀜 하나. 없으면 null
 */
export function cartilageDrugDraft(input: { evidence: readonly Evidence[]; phrases: Phrases }): Draft | null {
  const { evidence, phrases } = input
  const words = slotWords(phrases)
  const tally = new Map<string, CartTally>()
  for (const { visit, bit } of evidence) {
    const said = flat(bit)
    const seen = new Set<string>()
    for (const row of visit.rx) {
      const key = upper(row.code)
      if (!key || seen.has(key)) continue
      seen.add(key)
      const at = keyOf(phrases, row.code)
      const saved = at ? phrases.CODEMAP[at] : undefined
      if (saved ? saved.k !== 'skip' : known(phrases, row.code)) continue
      const name = String(row.name ?? '').trim() || String(saved?.n ?? '').trim()
      const short = coreOf(name) || row.code.trim()
      const named = cartilageDrugNamed(name) || cartilageDrugNamed(String(saved?.n ?? ''))
      const item = tally.get(key) ?? { code: row.code.trim(), key, name, short, named, visits: new Set(), charts: new Set(), said: 0, procs: new Set(), shapes: new Map(), kls: new Map() }
      item.visits.add(visit.key)
      item.charts.add(visit.chart)
      if (wordsOf(row).some((word) => said.includes(word))) item.said++
      const shape = roundShape(bit, short, named, phrases, words)
      if (shape) count(item.shapes, shape, visit)
      const kl = klLine(bit)
      if (kl) count(item.kls, kl, visit)
      for (const other of visit.rx) {
        const proc = procKey(phrases, other.code)
        if (proc) item.procs.add(proc)
      }
      tally.set(key, item)
    }
  }
  const picked = [...tally.values()]
    .filter((item) => enough(item.visits.size, item.charts.size) && (item.named ? item.said * SAID_SHARE <= item.visits.size || !!topShape(item) : !!topShape(item)))
    .sort((a, b) => b.visits.size - a.visits.size || a.key.localeCompare(b.key))
  if (!picked.length) return null

  const sets: FieldSet[] = []
  const decided = new Set<string>()
  for (const item of picked) {
    const memo = topShape(item)
    sets.push({ path: fieldPath('CODEMAP', keyOf(phrases, item.code) ?? item.code), after: { n: item.short, k: 'drug', rg: null, cartilage: true, ...(memo ? { cartilageMemo: memo } : {}) } })
    for (const proc of [...item.procs].sort()) {
      const path = fieldPath('procedureDrugs', proc, item.short)
      const drugs = phrases.procedureDrugs ?? {}
      if (decided.has(path) || (Object.hasOwn(drugs, proc) && Object.hasOwn(drugs[proc], item.short))) continue
      decided.add(path)
      sets.push({ path, after: { use: 'exclude' } })
    }
  }
  const visits = new Set(picked.flatMap((item) => [...item.visits]))
  const charts = new Set(evidence.filter((row) => visits.has(row.visit.key)).map((row) => row.visit.chart))
  const codes = picked.map((item) => item.key)
  return {
    kind: 'line',
    label: '처방코드',
    what: `연골주사 약 ${picked.length}개`,
    before: '[코드 확인] 표시 · 제외',
    after: `연골주사 약: ${picked.map((item) => item.short).join(', ')}`,
    n: visits.size,
    of: evidence.length,
    p: charts.size,
    sets,
    touches: codes,
    place: { kind: 'code', codes },
  }
}
