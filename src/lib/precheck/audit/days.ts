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

/**
 * 날 → 차트 글과 상병. 글은 증상 칸의 원문이다(visit.lines는 'PE)' · 'Dx:' 같은 머리말을 떼어 낸 글이라 찾을 말에 쓰지 않는다).
 * 내원번호로 12개월 이력의 내원 날짜에 둔다: 글이 없는 내원의 상병과, 다른 날 적은 차트의 글이 처방한 날에 온다.
 * 이력에 없는 내원만 차트를 적은 날에 둔다(그날 다른 내원의 빈 차트를 가리지 않게). raw는 shapeClaimMonth를 지난 것이다
 */
function writtenDays({ history, s83, s83d }: ClaimMonthJson, { visits }: ClaimMonth) {
  const dxOf = readDx(s83d)
  const texts = new Map<string, string[]>() // 내원번호 → 글
  for (const row of s83) {
    const [id, text] = [row.내원번호?.trim() ?? '', row.증상?.trim()]
    if (text) texts.set(id, [...(texts.get(id) ?? []), text])
  }
  const charts = new Map(visits.map(({ key, chart }) => [key, chartKey(chart)]))
  const days = new Map<string, { texts: Set<string>; dx: Set<string> }>()
  const add = (visit: string, chart: string, date: string) => {
    const key = keyOf(chart, date)
    const day = days.get(key) ?? { texts: new Set(), dx: new Set() }
    days.set(key, day)
    if (charts.get(visit) === chartKey(chart)) for (const text of texts.get(visit) ?? []) day.texts.add(text)
    for (const item of dxOf.get(visit) ?? []) if (item.h === chartKey(chart) && item.m !== 'x') day.dx.add(item.c)
  }
  const dated = new Set<string>()
  for (const row of history) {
    if (typeof row?.v !== 'string' || !row.v.trim() || typeof row.p !== 'string' || typeof row.d !== 'string') continue
    add(row.v.trim(), row.p, row.d)
    dated.add(row.v.trim())
  }
  for (const { key, chart, date } of visits) if (!dated.has(key)) add(key, chart, date)
  return days
}

/** 고른 날짜의 처방이 있는 날 모두. 같은 날 내원번호가 둘이어도 하루다 */
export function claimDays(raw: ClaimMonthJson, month: ClaimMonth, visible: DateRange): ClaimDay[] {
  const names = chartNames(month)
  const written = writtenDays(raw, month)
  const days: ClaimDay[] = []
  for (const [chart, dates] of month.rxByDay) {
    for (const [date, rx] of dates) {
      if (compareYmd(date, visible.from) < 0 || compareYmd(date, visible.to) > 0) continue
      const day = written.get(keyOf(chart, date))
      days.push({ chart, date, name: names.get(chart) ?? '', rx, text: day?.texts.size ? [...day.texts].join('\n') : null, dx: day ? [...day.dx] : null })
    }
  }
  return days
}
