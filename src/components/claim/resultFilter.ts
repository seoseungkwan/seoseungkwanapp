import type { ClaimVisitView, Grade } from '@/types/precheck'
import { topGrade } from './rows/grade'

// 점검 결과 거르기(AC-013.3, 목업 화면 3 '.filters'). 순수 계산이다. 안 보는 규칙은 useRuleHide가 의원 설정에 남긴다.
// 등급 수는 진료의 가장 높은 등급으로 센다(목업: 확인 필요 + 알림 + 참고 = 규칙 경고가 있는 환자).
// 상병 경고만 있는 진료도 '경고 있는 환자'다: 처음 목록에서 사라지면 경고가 없는 것처럼 보인다

export type VisitFilter = 'warned' | Grade | 'dx' | 'clean'

export type RuleGroup = { ruleId: string; title: string; visitKeys: readonly string[] }
type VisibleVisit = ClaimVisitView & { hiddenCount?: number }

/** 규칙 목록 끝의 '추천 상병 확인' 줄. 규칙은 아니지만 같은 자리에서 끌 수 있다(끄면 '경고 있는 환자'에서만 빠진다) */
export const DX_GROUP_ID = '추천:상병'

/** 고를 수 있는 줄: 걸린 규칙 + (추천 상병을 확인할 진료가 있으면) '추천 상병 확인' */
export function pickGroups(groups: readonly RuleGroup[], visits: readonly ClaimVisitView[]): readonly RuleGroup[] {
  const visitKeys = visits.filter((visit) => visit.dx.needsCheck).map((visit) => visit.key)
  return visitKeys.length ? [...groups, { ruleId: DX_GROUP_ID, title: '추천 상병 확인', visitKeys }] : groups
}

// 규칙 선택이 바뀔 때 한 번만 나눈다. 탭 이동과 이름 검색은 이미 나눈 목록을 쓴다.
// 다른 규칙을 꺼도 추천 상병을 확인할 진료는 '경고 있는 환자'에 남는다. 숨긴 경고만 있는 진료를 '경고 없음'으로 옮기지 않는다.
export function visitsByFilter(visits: readonly ClaimVisitView[], selected: ReadonlySet<string> | null) {
  const rows: Record<VisitFilter, VisibleVisit[]> = {
    warned: [], 확인필요: [], 알림: [], 참고: [], dx: [], clean: [],
  }
  const showDx = !selected || selected.has(DX_GROUP_ID)
  for (const visit of visits) {
    if (!visit.findings.length && !visit.dx.needsCheck) {
      rows.clean.push(visit)
      continue
    }
    const findings = selected ? visit.findings.filter((item) => selected.has(item.ruleId)) : visit.findings
    if (!findings.length && !visit.dx.needsCheck) continue
    const hiddenCount = visit.findings.length - findings.length
    const visible = hiddenCount ? { ...visit, findings, hiddenCount } : visit
    if (visit.dx.needsCheck) rows.dx.push(visible)
    const grade = topGrade(findings)
    if (grade) rows[grade].push(visible)
    if (grade || (showDx && visit.dx.needsCheck)) rows.warned.push(visible)
  }
  return rows
}

export function searchVisits(visits: readonly VisibleVisit[], query: string) {
  const word = query.trim().toLowerCase()
  return word ? visits.filter((visit) => visit.name.toLowerCase().includes(word) || visit.chart.toLowerCase().includes(word)) : visits
}
