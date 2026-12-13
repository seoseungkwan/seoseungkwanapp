import { isCovered } from '@/lib/analytics/coverage'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
import { dayRevenue, isWorkDay } from '@/lib/revenue/summary'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'
import type { Ask, AskHospital, Metric, NumberRows } from './types'

// 저장된 날 숫자 → 답 글(spec mediai-numbers REQ-13403, 글자는 requirements.md '화면 글자' 그대로). 순수 함수이고 AI를 부르지 않는다.
// 매출은 통계 탭과 같은 그날 매출(dayRevenue)로 센다. 자료가 없는 날은 0건이라고 하지 않고 뺀 날로 적는다

const CLOSED = '이 날은 내원 기록이 없어요. 쉬는 날일 수 있어요.'
const MORE = '아직 다 들어오지 않은 날이 있어 더 늘 수 있어요.'
const NO_FIRST90 = '90일초진은 이 날 자료로 셀 수 없어요. 통계를 다시 불러오면 나와요.'
const LISTED = 5

const won = (n: number) => n.toLocaleString('ko-KR')
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)
const dayText = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일`
const daysText = (days: readonly string[]) => `${days.slice(0, LISTED).map(dayText).join(', ')}${days.length > LISTED ? ' 등' : ''}`
const missingText = (days: readonly string[]) => (days.length > 0 ? [`자료가 없는 ${days.length}일은 뺐어요: ${daysText(days)}`] : [])

/** '12월 3일 목요일' · '12월 1일 ~ 12월 12일'. 올해가 아닌 해가 들면 해를 붙인다 */
function rangeText({ from, to }: DateRange, today: string): string {
  const [first, last, now] = [from, to, today].map((day) => day.slice(0, 4))
  const year = (text: string | undefined) => `${text}년 `
  if (from === to) return `${first === now ? '' : year(first)}${dayText(from)} ${'월화수목금토일'[weekdayOf(from) - 1]}요일`
  return `${first === now && last === now ? '' : year(first)}${dayText(from)} ~ ${first === last ? '' : year(last)}${dayText(to)}`
}

/** 줄과 그 아래 덧붙이는 글. none = 자료가 하나도 없음 */
type Part = { lines: string[]; notes: string[]; none?: boolean }

function visitPart({ days, covered }: NonNullable<NumberRows['stats']>, range: DateRange, metrics: readonly Metric[]): Part {
  const rows = days.filter(({ day }) => day >= range.from && day <= range.to)
  const saved = new Set(rows.map(({ day }) => day))
  const all = eachDay(range)
  const missing = all.filter((day) => !saved.has(day) && !isCovered({ from: day, to: day }, covered))
  if (missing.length === all.length) return { lines: [], notes: [], none: true }
  const worked = rows.filter(({ totals }) => totals.patients > 0)
  const more = rows.some(({ partial }) => partial) ? [MORE] : []
  if (all.length === 1 && worked.length === 0) return { lines: [CLOSED], notes: more }

  const total = (key: 'patients' | 'newPatients' | 'first90' | 'returning' | 'unknown') => sum(worked.map(({ totals }) => totals[key] ?? 0))
  // 90일초진을 모르는 날은 그 수가 재진에 들어 있다. 그런 날이 하루라도 들면 모두 재진에 넣어 말한다
  const split = worked.every(({ totals }) => totals.first90 !== undefined)
  const returning = total('returning') + (split ? 0 : total('first90'))
  const kinds = [
    `신환 ${won(total('newPatients'))}명`,
    ...(split ? [`90일초진 ${won(total('first90'))}건`, `재진 ${won(returning)}건`] : [`재진 ${won(returning)}건, 재진에 90일초진이 들어 있어요`]),
    ...(total('unknown') > 0 ? [`알 수 없음 ${won(total('unknown'))}건`] : []),
  ]
  const average = worked.length > 0 ? `, 하루 평균 ${won(Math.floor(total('patients') / worked.length))}건` : ''
  const text: Partial<Record<Metric, string>> = {
    visits: `내원 ${won(total('patients'))}건 (${kinds.join(' · ')})${all.length > 1 ? ` · 진료한 날 ${worked.length}일${average}` : ''}`,
    new: `신환 ${won(total('newPatients'))}명`,
    first90: split ? `90일초진 ${won(total('first90'))}건` : NO_FIRST90,
    returning: `재진 ${won(returning)}건${split ? '' : ' (90일초진 포함)'}`,
  }
  return {
    lines: metrics.flatMap((metric) => text[metric] ?? []),
    notes: [...more, ...missingText(missing)],
  }
}

function revenuePart(sales: readonly RevenueDayRow[], range: DateRange, today: string): Part {
  const rows = sales.filter(({ date }) => date >= range.from && date <= range.to)
  if (rows.length === 0) return { lines: [], notes: [], none: true }
  const known = rows.filter((row) => dayRevenue(row) !== null)
  const unsure = rows.filter((row) => dayRevenue(row) === null).map(({ date }) => date)
  const worked = known.filter(isWorkDay)
  const all = eachDay(range)
  // 매출 줄에는 덜 찬 표시가 없다. 오늘은 늘 덜 찬 날이다
  const more = known.some(({ date }) => date === today) ? [MORE] : []
  if (all.length === 1 && known.length === 1 && worked.length === 0) return { lines: [CLOSED], notes: more }

  const total = sum(known.map((row) => dayRevenue(row) ?? 0))
  const average = worked.length > 0 ? `, 하루 평균 ${won(Math.trunc(total / worked.length))}원` : ''
  const saved = new Set(rows.map(({ date }) => date))
  return {
    lines: known.length > 0 ? [`매출 ${won(total)}원${all.length > 1 ? ` · 진료한 날 ${worked.length}일${average}` : ''}`] : [],
    notes: [
      ...more,
      ...missingText(all.filter((day) => !saved.has(day))),
      ...(unsure.length > 0 ? [`금액을 확인하지 못한 ${unsure.length}일은 뺐어요: ${daysText(unsure)}`] : []),
    ],
  }
}

function hospitalLines({ stats, sales }: NumberRows, { metrics, range }: Ask, today: string): string[] {
  const visits = stats && visitPart(stats, range, metrics)
  const revenue = sales && revenuePart(sales, range, today)
  const span = range.from === range.to ? '이 날' : '이 기간'
  const none = (what: string) => `${span} ${what}자료가 아직 웹앱에 없어요.`
  if ((visits === null || visits.none) && (revenue === null || revenue.none)) return [none(visits === null ? '매출 ' : '')]
  const first = visits?.none ? { lines: [none('내원 ')], notes: [] } : visits
  const second = revenue?.none ? { lines: [none('매출 ')], notes: [] } : revenue
  // 내원과 매출에 똑같이 붙는 글은 맨 끝에 한 번만
  const both = first?.notes.filter((note) => second?.notes.includes(note)) ?? []
  const part = (one: Part | null) => [...(one?.lines ?? []), ...(one?.notes.filter((note) => !both.includes(note)) ?? [])]
  return [...new Set([...part(first), ...part(second), ...both])]
}

/** 병원마다 머리와 줄. 여럿이면 이름 차례로 빈 줄을 두고 잇는다 */
export function tellNumbers(ask: Ask, rows: ReadonlyMap<AskHospital, NumberRows>, today: string): string {
  return [...ask.hospitals]
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    .map((hospital) => [`${hospital.name} · ${rangeText(ask.range, today)}`, ...hospitalLines(rows.get(hospital) ?? { stats: null, sales: null }, ask, today)].join('\n'))
    .join('\n\n')
}
