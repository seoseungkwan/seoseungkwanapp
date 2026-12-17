import type { RuleDef, RuleSettings } from '@/types/precheck'

// 실사 대비가 늘 돌리는 점검 규칙(specs/audit-ready design.md 3절)

/** 정부 자율점검 항목과 이어진 규칙 일곱(화면 차례) */
export const SELF_RULES: readonly string[] = ['IJ-08', 'LA-25', 'IJ-18', 'LA-21', 'VF-01', 'IJ-10', 'LA-27']
/** 실사 사례와 이어진 그 밖의 규칙(lib/audit/cases.json의 rules). XR-04는 지금 엔진에서 돌지 않는다 */
export const CASE_RULES: readonly string[] = ['LA-13', 'XR-01', 'XR-09', 'CL-17']

const FORCED = [...SELF_RULES, ...CASE_RULES]

/** 병원이 껐어도 두 목록은 돌린다 */
export const withForced = (settings: RuleSettings): RuleSettings => ({ ...settings, off: settings.off.filter((id) => !FORCED.includes(id)), on: [...settings.on, ...FORCED] })

export const isOn = (settings: RuleSettings, rule: RuleDef) => !settings.off.includes(rule.id) && (settings.on.includes(rule.id) || rule.enabled_default)
