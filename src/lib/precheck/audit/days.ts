import { compareYmd } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { ClaimMonth, ClaimMonthJson, RxLine } from '@/types/precheck'
import { chartKey, readDx } from '../shape'

// 처방이 있는 날 모두(specs/audit-own design.md 3절) [환자 자료 구역]. 점검 규칙이 보는 진료(month.visits)에는 차트 글이 없는 날이 빠져 있다

/** text: 그날 차트 글(줄바꿈으로 이음). null = 글이 하나도 없다. dx: 배제상병을 뺀 상병 코드. null = 그날의 내원을 찾지 못해 모른다 */
export type ClaimDay = { chart: string; date: string; name: string; rx: RxLine[]; text: string | null; dx: string[] | null }

/** 차트번호 → 이름. 글이 있는 진료에만 이름이 온다 */
export const chartNames = (month: ClaimMonth): Map<string, string> => new Map(month.visits.filter(({ name }) => name).map(({ chart, name }) => [chart, name]))

const keyOf = (chart: string, date: string) => `${chartKey(chart)}|${date}`

/** 날 → 상병 코드. 글이 없는 내원은 12개월 이력의 내원번호로 날을 안다. raw는 shapeClaimMonth를 지난 것이다 */
function dxByDay({ history, s83d }: ClaimMonthJson): Map<string, string[]> {
  const byVisit = readDx(s83d)
  const days = new Map<string, string[]>()
  for (const row of history) {
    if (typeof row?.v !== 'string' || !row.v.trim() || typeof row.p !== 'string' || typeof row.d !== 'string') continue
    const key = keyOf(row.p, row.d)
    const mine = (byVisit.get(row.v.trim()) ?? []).filter((item) => item.h === chartKey(row.p) && item.m !== 'x').map((item) => item.c)
    days.set(key, [...new Set([...(days.get(key) ?? []), ...mine])])
  }
  return days
}

/** 고른 날짜의 처방이 있는 날 모두. 같은 날 내원번호가 둘이어도 하루다 */
export function claimDays(raw: ClaimMonthJson, month: ClaimMonth, visible: DateRange): ClaimDay[] {
  const names = chartNames(month)
  const dx = dxByDay(raw)
  const texts = new Map<string, string[]>()
  for (const visit of month.visits) {
    const key = keyOf(visit.chart, visit.date)
    texts.set(key, [...(texts.get(key) ?? []), ...visit.lines])
    // 이력에 없는 내원(차트만 적은 날)의 상병
    const codes = visit.dx.filter(({ m }) => m !== 'x').map(({ c }) => c)
    dx.set(key, [...new Set([...(dx.get(key) ?? []), ...codes])])
  }
  const days: ClaimDay[] = []
  for (const [chart, dates] of month.rxByDay) {
    for (const [date, rx] of dates) {
      if (compareYmd(date, visible.from) < 0 || compareYmd(date, visible.to) > 0) continue
      const key = keyOf(chart, date)
      days.push({ chart, date, name: names.get(chart) ?? '', rx, text: texts.get(key)?.join('\n') ?? null, dx: dx.get(key) ?? null })
    }
  }
  return days
}
