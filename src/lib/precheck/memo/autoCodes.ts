import type { ClaimMonth, RxLine } from '@/types/precheck'
import { enough, type Draft, type FieldSet } from './autoBuild'
import { fieldPath } from './autoFields'
import type { AutoEngine, Evidence } from './autoMeasure'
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
  const picked = [...tally.values()]
    .filter((item) => enough(item.visits.size, item.charts.size) && item.said * SAID_SHARE <= item.visits.size)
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
