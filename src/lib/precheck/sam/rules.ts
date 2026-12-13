import { statusesOf } from '@/lib/precheck/rules/status'
import { compiled } from '@/lib/precheck/rules/compile'
import type { RuleParams } from '@/lib/precheck/rules/types'
import type { RuleDef, RulesFile, Tables } from '@/types/precheck'
import { EXAMS } from './exams'
import { SITE_PAIRS } from './sites'

// 청구 파일만으로 판정되는 규칙 고르기(REQ-13002, design.md 3절) [환자 자료 구역].
// 청구 파일에는 차트 글이 없다. 글이 없으면 '없음'으로 걸리는 규칙을 돌리면 모든 명세서가 걸린다

const CHART_TYPES: readonly string[] = ['documentation', 'prerequisite']
const CHART_RULES: readonly string[] = ['XR-01', 'VF-01', 'CL-15']
/** 조건 가운데 차트 기록을 보는 칸만 뗀다 */
const CHART_PARAMS: Record<string, string> = { 'AG-06': 'also_require_chart_regex_key', 'TP-08': 'secondary' }
/** 고시에는 있는데 규칙표의 상병 목록에 빠진 것(AC-13006.12): 고시 제2022-51호의 무릎 관절 · 인대 손상(탈구 포함)과 유리체, 뼈 · 연조직의 암, 따로 인정하는 결핵과 산정특례 희귀 · 중증난치질환(류마티스 · 강직척추염 · 결합조직 병. 어느 병인지는 우리 판단) */
const MORE_DX: Record<string, string[]> = { 'MR-06': 'S83 M234 C40 C41 C49 C795 C798 A180 M011 M490 M05 M08 M30 M31 M32 M33 M34 M35 M45'.split(' ') }
/** 자동차보험에는 없는 고치는 법 */
const HEALTH_ONLY = /U항|100\/100|비급여/

const paramsOf = (rule: RuleDef) => (rule.params ?? {}) as RuleParams & { insurance_types?: string[] }

function forCar(rule: RuleDef): RuleDef | null {
  const kinds = paramsOf(rule).insurance_types
  if (rule.type === 'visit_fee' || HEALTH_ONLY.test(rule.message) || (kinds && !kinds.includes('자동차보험'))) return null
  if (!kinds) return rule
  // 엔진은 건강보험 칸이 없는 규칙을 안 돌린다(status.ts). 자동차보험 명세서만 넣으므로 이 칸을 뗀다
  const params = { ...rule.params }
  delete params.insurance_types
  return { ...rule, params }
}

export type SamRules = { file: RulesFile; used: number; skipped: number }
const memo = new WeakMap<RulesFile, Partial<Record<'car' | 'health', SamRules>>>()

export function samRules(file: RulesFile, car: boolean): SamRules {
  const key = car ? 'car' : 'health'
  const known = memo.get(file) ?? {}
  memo.set(file, known)
  return (known[key] ??= pick(file, car))
}

function pick(file: RulesFile, car: boolean): SamRules {
  const changed = car ? file.rules.map(forCar).filter((rule) => rule !== null) : file.rules
  const runnable = (rules: RulesFile) => {
    const statuses = statusesOf(rules)
    return rules.rules.filter((rule) => ['auto', 'hist'].includes(statuses.get(rule.id) ?? ''))
  }
  const rules = runnable({ ...file, rules: changed })
    .filter((rule) => !CHART_TYPES.includes(rule.type) && !CHART_RULES.includes(rule.id) && !(rule.type === 'drug_requirement' && paramsOf(rule).require_any))
    .map((rule) => {
      const drop = CHART_PARAMS[rule.id]
      const more = MORE_DX[rule.id]
      if (!drop && !more) return rule
      const params = { ...rule.params } as Record<string, unknown>
      if (drop) delete params[drop]
      if (more && Array.isArray(params.dx_prefixes)) params.dx_prefixes = [...params.dx_prefixes, ...more]
      return { ...rule, params }
    })
  // 고시로 바뀐 규칙은 같은 번호가 여러 판이다(ruleUpdates). 수는 번호로 센다
  const count = (list: RuleDef[]) => new Set(list.map((rule) => rule.id)).size
  const used = count(rules)
  return { file: { ...file, rules }, used, skipped: Math.max(0, count(runnable(file)) - used) }
}

const SITE_WORD = /lesion|joint|site|knee|shoulder/
/** 같은 부위 · 같은 관절이라야 맞는 규칙인가. 부위 글이 없으면 엔진은 같은 부위로 보므로 결과를 낮춰 알린다 */
export function needsSite(rule: RuleDef): boolean {
  const p = rule.params as { same_site?: unknown; group_by?: unknown; window?: { group_by?: unknown }; previous?: { same_site?: unknown }; episode?: { group_by?: unknown } }
  if (p.same_site || p.previous?.same_site) return true
  return [p.group_by, p.window?.group_by, p.episode?.group_by].some((value) => SITE_WORD.test(String(value ?? '')))
}

// ── 처방 이름 ─────────────
// 한 의원의 별명 사전(codeMap)은 쓰지 않는다. 규칙표 코드 묶음 이름 · 약제급여목록 성분 · 아래 수가 이름(비트 수가표에서 확인)만 쓴다
const XRAY: Record<string, string> = {
  G11: '두부', G16: '측두하악관절', G20: '관골', G21: '흉부', G23: '폐첨부', G31: '쇄골', G32: '견갑골', G33: '견관절', G34: '흉골', G35: '늑골', G41: '경추', G43: '흉추', G45: '요추', G47: '천골·미골',
  G49: '전척추', G51: '골반', G52: '고관절', G56: '하지', G61: '전박골', G62: '주관절', G63: '상박골', G64: '수관절', G66: '수근골', G71: '대퇴골', G72: '슬관절', G73: '하퇴골',
  G74: '족관절', G75: '족골', G77: '슬개골', G81: '수지골', G82: '족지골',
}
const OTHERS: Record<string, string> = {
  AL801: '외래환자 의약품관리료', M0111: '단순처치', M0121: '염증성처치', M0031: '피부·피하조직·근육내 이물제거술', T6163: '반창고부착술-주관절·슬관절·완관절·족관절부',
  N0531: '늑골골절 비관혈적 정복술', N0643: '사지골절도수정복술(전완골)', N0644: '사지골절도수정복술(수근골·족근골)', N0645: '사지골절도수정복술(중수골·중족골·지골)',
  D0113: 'C-반응성단백(정량)', D1850: 'ALT(SGPT)', D1860: 'AST(SGOT)', D2280: '크레아티닌', D2300: '요소질소', D2310: '요산', D3022: '당검사(정량)', D3065: '헤모글로빈A1C', D7813: 'RA factor(정량)', D8130: '항CCP항체',
}

/** 처방 코드 → 이름. 모르면 빈 글 */
export function samNames(tables: Pick<Tables, 'rules' | 'drugInfo'>): (code: string) => string {
  const names = new Map<string, string>(Object.entries(OTHERS))
  for (const pair of SITE_PAIRS) for (const code of pair.codes) if (/^T6/.test(code)) names.set(code, `${/^T615/.test(code) ? '부목' : '석고붕대'}-${pair.site}`)
  // 검사 · 영상은 코드마다 이름이 길고 규칙표에는 '명칭 확인 필요'로 적힌 것도 있어, 상병표의 이름을 앞자리로 찾아 쓴다
  const exams = [...EXAMS, ...SITE_PAIRS.filter((pair) => /^(?:H|EB)/.test(pair.codes[0]))].flatMap((item) => item.codes.map((code) => [code, item.name.replace(/ 검사$/, '')] as const))
  for (const group of compiled(tables.rules).GROUPS.values()) for (const [code, name] of group.names) if (!names.has(code)) names.set(code, name.replace(/\((?:병원 코드|마-)[^)]*\)/g, '').trim())
  return (code) => {
    if (/^\d{9}$/.test(code)) return Object.hasOwn(tables.drugInfo.map, code) ? String(tables.drugInfo.map[code][2] ?? '') : ''
    const xray = /^(G\d\d)0([1-5])/.exec(code)
    if (xray && XRAY[xray[1]]) return `${XRAY[xray[1]]} ${xray[2]}매${xray[2] === '5' ? ' 이상' : ''}`
    const known = Object.hasOwn(OTHERS, code.slice(0, 5)) ? OTHERS[code.slice(0, 5)] : exams.find(([prefix]) => code.startsWith(prefix))?.[1]
    return known ?? names.get(code) ?? names.get(code.slice(0, 5)) ?? ''
  }
}
