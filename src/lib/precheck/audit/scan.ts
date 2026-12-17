import { compareYmd } from '@/lib/analytics/dates'
import type { AuditGroup, AuditOptions, AuditRow } from '@/types/audit'
import type { DateRange } from '@/types/dates'
import type { ClaimMonthJson, RuleDef, Tables } from '@/types/precheck'
import { drugRoles } from '../drugRoles'
import { ruleStatuses, runRules } from '../rules/engine'
import { withRuleUpdates } from '../ruleUpdates'
import { shapeClaimMonth } from '../shape'
import { GRADES } from '../tables'
import { chartNames, claimDays } from './days'
import { drugUses, type DrugUse } from './drugs'
import { CASE_RULES, isOn, SELF_RULES, withForced } from './items'
import { BLANK, BLANK_RULE, blankHits, ownHits, rxNames } from './own'

// 한 달 살펴보기(REQ-15302 · REQ-15303) [환자 자료 구역]. 달 자료는 여기서 쓰고 버린다: 차트 글 · 이력은 결과에 없다

export type AuditHit = Pick<AuditGroup, 'ruleId' | 'title' | 'message' | 'basis' | 'grade' | 'kind'> & { row: AuditRow }
/** hits는 최근 날부터. names = 차트번호 → 이름(차트 글이 있는 진료에만 이름이 온다) */
export type MonthScan = { visits: number; ran: string[]; hits: AuditHit[]; uses: DrugUse[]; names: ReadonlyMap<string, string> }

/** 그날 도는 판(고시로 바뀐 규칙은 같은 번호가 날짜를 나눠 갖는다) */
const onDay = (rules: readonly RuleDef[], ruleId: string, date: string) =>
  rules.find(({ id, effective_from: from, effective_to: to }) => id === ruleId && (!from || compareYmd(from, date) <= 0) && (!to || compareYmd(date, to) <= 0))!

/** 모양이 틀린 달이면 PrecheckError('E-CLAIM-PARTIAL'). rxNames는 달마다 쌓지 않게 따로 준다 */
export function scanMonth(raw: unknown, visible: DateRange, tables: Tables, { settings, updates, own }: AuditOptions): MonthScan & { rxNames: Record<string, string> } {
  const month = shapeClaimMonth(raw)
  const merged = withRuleUpdates(tables, updates).tables
  const { rules } = merged.rules
  const forced = withForced(settings)
  const statuses = ruleStatuses(merged)
  const { rows } = runRules(month, merged, forced, drugRoles(month.catalog, tables.drugInfo, {}))

  // 지난 내원을 보는 규칙이 있어 앞쪽 날까지 돌린 뒤 고른 날짜만 남긴다
  const visits = new Map(month.visits.filter(({ date }) => compareYmd(visible.from, date) <= 0 && compareYmd(date, visible.to) <= 0).map((visit) => [visit.key, visit]))
  const hits = new Map<string, AuditHit>()
  for (const { visitKey, finding } of rows) {
    const visit = visits.get(visitKey)
    if (!visit) continue
    const { ruleId, grade, detail } = finding
    const rule = onDay(rules, ruleId, visit.date)
    const kind = SELF_RULES.includes(ruleId) ? 'self' : isOn(settings, rule) && grade === '확인필요' ? 'rule' : CASE_RULES.includes(ruleId) ? 'case' : null
    if (!kind) continue
    const key = `${ruleId}|${visit.chart}|${visit.date}`
    const same = hits.get(key)
    if (!same) {
      // 고치는 법은 규칙의 글이다(finding.message에는 그 진료에만 맞는 말이 섞인다)
      hits.set(key, { ruleId, title: rule.title, message: rule.message, basis: rule.basis, grade, kind, row: { key, date: visit.date, chart: visit.chart, name: visit.name, detail } })
      continue
    }
    // 같은 날 내원번호가 둘이면 같은 처방 목록으로 두 번 걸린다
    if (!same.row.detail.split(' / ').includes(detail)) same.row.detail += ` / ${detail}`
    if (kind === 'rule') same.kind = kind
    if (GRADES.indexOf(grade) < GRADES.indexOf(same.grade)) same.grade = grade
  }
  // 상병 자료가 오지 않은 달은 '상병이 없음'을 가릴 수 없다
  const items = own.filter(({ kind }) => kind !== 'dx' || month.hasDx)
  const days = claimDays(raw as ClaimMonthJson, month, visible)
  for (const { ruleId, day, detail } of [...blankHits(days), ...ownHits(days, items, month.catalog)]) {
    const key = `${ruleId}|${day.chart}|${day.date}`
    const about = ruleId === BLANK_RULE ? BLANK : { ...BLANK, ruleId, kind: 'own' as const, title: '', message: '', basis: [] }
    hits.set(key, { ...about, row: { key, date: day.date, chart: day.chart, name: day.name, detail } })
  }
  return {
    visits: visits.size,
    ran: [...new Set(rules.filter((rule) => ['auto', 'hist'].includes(statuses.get(rule.id)!) && isOn(forced, rule)).map((rule) => rule.id)), BLANK_RULE, ...items.map(({ id }) => id)],
    hits: [...hits.values()].sort((a, b) => compareYmd(b.row.date, a.row.date)),
    uses: drugUses(month, visible, tables),
    names: chartNames(month),
    rxNames: rxNames(month.catalog),
  }
}
