import { addDays, compareYmd } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { ClaimVisitView, Finding } from '@/types/precheck'
import { dayLabel, inPeriod, type DateRow } from '../dateList'
import { DX_GROUP_ID } from '../resultFilter'

// 저절로 점검의 순수한 셈(specs/claim-morning design.md 2절): 점검할 기간 · 제목의 날짜 · 고칠 환자. 네트워크 · 저장소를 쓰지 않는다

/** 저절로 점검이 보는 날 수: 오늘 앞 7일(그보다 앞은 사람이 고른다) */
const LOOK_BACK_DAYS = 7

/** 저절로 볼 날: 오늘 앞 7일 안의 덜 끝난 날. 오늘은 아직 진료 중이라 넣지 않는다 */
export function leftDays(rows: readonly DateRow[], today: string): DateRow[] {
  const look = { from: addDays(today, -LOOK_BACK_DAYS), to: addDays(today, -1) }
  return rows.filter((row) => !row.done && inPeriod(row.date, look))
}

/** 저절로 점검할 기간(AC-20701.1): 저절로 볼 첫날 ~ 끝날. 할 날이 없으면 null */
export function morningPeriod(rows: readonly DateRow[], today: string): DateRange | null {
  const dates = leftDays(rows, today).map((row) => row.date).sort(compareYmd)
  return dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null
}

/** 기간 글: 하루면 '12/19 (토)', 여러 날이면 '12/18 (금) ~ 12/19 (토)' */
export const spanText = ({ from, to }: DateRange): string => (from === to ? dayLabel(from) : `${dayLabel(from)} ~ ${dayLabel(to)}`)

/** 제목의 날짜(AC-20702.1): 어제 하루면 '어제', 아니면 그 기간 */
export const daysText = (period: DateRange, today: string): string =>
  period.from === period.to && period.from === addDays(today, -1) ? '어제' : spanText(period)

/** 고칠 환자 한 명: 고칠 경고(보이는 것만)와, 진료에 상병이 아예 없으면 그 까닭(없음 · 배제상병뿐) */
export type FixVisit = { visit: ClaimVisitView; finds: Finding[]; noDx: 'none' | 'ruledOut' | null }
export type FixList = { fix: FixVisit[]; /** 경고는 있지만 고치지 않아도 되는 사람(알림 · 참고 · 안 보기로 한 규칙) */ rest: number; clean: number }

/** 고칠 경고(AC-20702.3): '확인 필요'이거나, 있어야 할 상병이 없는데 '참고'가 아닌 것 */
const mustFix = (finding: Finding) => finding.grade === '확인필요' || (finding.dxNeed !== undefined && finding.grade !== '참고')

/** 고칠 환자와 나머지 수. fix.length + rest + clean = (기간 안) 환자 수. 기간을 주면 그 기간만 센다 */
export function fixVisits(visits: readonly ClaimVisitView[], hidden: readonly string[], period?: DateRange): FixList {
  const off = new Set(hidden)
  const list: FixList = { fix: [], rest: 0, clean: 0 }
  for (const visit of visits) {
    if (period && !inPeriod(visit.date, period)) continue
    if (!visit.findings.length && !visit.dx.needsCheck) {
      list.clean += 1
      continue
    }
    const finds = visit.findings.filter((finding) => mustFix(finding) && !off.has(finding.ruleId))
    const noDx = off.has(DX_GROUP_ID) ? null : visit.dx.onlyRuledOut ? 'ruledOut' : visit.dx.missingDx ? 'none' : null
    if (finds.length || noDx) list.fix.push({ visit, finds, noDx })
    else list.rest += 1
  }
  return list
}
