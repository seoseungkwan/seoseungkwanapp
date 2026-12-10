import type { MemoWarn } from '@/types/memoAuto'
import type { History, RulesFile } from '@/types/precheck'
import type { AutoEngine, Evidence } from './autoMeasure'
import type { Phrases } from './types'

// 청구 기준 경고(specs/memo-auto design.md 6절, REQ-10706). 순수 함수만 있다 [환자 자료 구역]
// 청구 기준이 메모에 꼭 적으라는 것을 우리 메모가 자주 빠뜨리면 알리기만 한다. 메모 · 설정은 바꾸지 않는다(사용자 결정)
// 규칙표(rules.json)는 Worker 표 불러오기(workers/precheck/tables.ts)만 부른다(AC-007.4) — 이름(title) · 코드 묶음은 부르는 쪽이 넘긴다

/** 그 처방을 고르는 법: 약 역할(Worker 약 역할 표) 또는 rules.json code_groups 이름 */
export type MustMatch = { role: string } | { group: string }
/** 메모에 있어야 하는 것 한 줄: 규칙 번호 · 대상 · 있어야 하는 것 · 고르는 법 · 뺄 코드 · 그 처방 메모에 있어야 하는 글 모양 */
export type MemoMust = { ruleId: string; target: string; need: string; match: MustMatch; exclude?: readonly string[]; test: RegExp }

/** 청구 기준이 메모에 적으라는 것(AC-10706.1). 중심부 차단(LA321 · LA322 · LA357)은 좌우가 없어 뺀다 */
export const MEMO_MUSTS: readonly MemoMust[] = [
  { ruleId: 'HY-11', target: '연골주사', need: 'K-L 등급', match: { role: 'cartilage' }, test: /K-?L|등급|grade/i },
  { ruleId: 'LA-21', target: '신경차단술', need: '좌우', match: { group: 'la_all' }, exclude: ['LA321', 'LA322', 'LA357'], test: /\b(Rt|Lt|Both|Bil)\b|우측|좌측|양측|오른|왼/i },
]

const upper = (code: unknown) => String(code ?? '').trim().toUpperCase()
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** rules.json code_groups 한 묶음의 코드(대문자, 겹침 없이). 없는 묶음이면 빈 목록 */
export function groupCodes(rules: Pick<RulesFile, 'code_groups'>, name: string): string[] {
  const group = Object.hasOwn(rules.code_groups ?? {}, name) ? rules.code_groups[name] : undefined
  const rows = plain(group) && Array.isArray(group.codes) ? group.codes : []
  const codes = rows.map((row: unknown) => (typeof row === 'string' ? row : plain(row) ? row.code : null)).filter((code): code is string => typeof code === 'string' && !!code.trim())
  return [...new Set(codes.map(upper))]
}

export type WarnInput = {
  evidence: readonly Evidence[]
  engine: AutoEngine
  phrases: Phrases
  /** 12개월 이력(차트번호 → 날짜 → 처방 코드 · 비트 메모) */
  history: History
  /** 고르는 법 → 그 처방 코드(Worker가 약 역할 표 · rules.json으로 채운다) */
  codesOf: (match: MustMatch) => Iterable<string>
  /** rules.json 규칙의 번호 · 이름 */
  rules: readonly { id: string; title: string }[]
}

/**
 * 청구 기준 경고(AC-10706.2): 줄마다 증거 진료 가운데 맞는 처방(뺄 코드만 든 진료는 빼고)이 든 진료가 3번 이상이고
 * 지금 설정으로 만든 우리 메모의 절반 미만에 test가 맞으면 경고 하나. code = 그 진료들에서 가장 많이 나온 맞는 코드,
 * n · k = 12개월 이력에서 그 코드가 든 진료의 빈 글 아닌 메모 수 · test가 맞는 수. 받은 값은 고치지 않는다
 */
export function memoWarns(input: WarnInput): MemoWarn[] {
  if (!input.evidence.length) return []
  let rendered: ReadonlyMap<string, string> | null = null
  const out: MemoWarn[] = []
  for (const must of MEMO_MUSTS) {
    const codes = new Set([...input.codesOf(must.match)].map(upper))
    const exclude = new Set((must.exclude ?? []).map(upper))
    const counts = new Map<string, number>()
    const hits = input.evidence.filter((row) => {
      const matched = [...new Set(row.visit.rx.map((line) => upper(line.code)))].filter((code) => codes.has(code) && !exclude.has(code))
      for (const code of matched) counts.set(code, (counts.get(code) ?? 0) + 1)
      return matched.length > 0
    })
    if (hits.length < 3) continue
    rendered ??= input.engine.render(input.phrases)
    const good = hits.filter((row) => must.test.test(rendered!.get(row.visit.key) ?? '')).length
    if (good * 2 >= hits.length) continue
    const code = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
    let n = 0
    let k = 0
    for (const days of input.history.values()) {
      for (const day of days.values()) {
        if (!day.memo.trim() || !day.codes.some((item) => upper(item) === code)) continue
        n++
        if (must.test.test(day.memo)) k++
      }
    }
    const title = input.rules.find((rule) => rule.id === must.ruleId)?.title ?? must.ruleId
    out.push({ ruleId: must.ruleId, title, target: must.target, need: must.need, code, n, k })
  }
  return out
}
