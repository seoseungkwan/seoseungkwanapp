import { addDays, diffDays } from '@/lib/analytics/dates'
import type { ClinicInput, ConsultNotes, ConsultTask, MetricId, Signal, Value, Visit } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { changeOf, metricOf, type Change } from './metrics'
import { sumOf } from './period'
import { byUrgency, dayText, isLate, isOpenTask, lastVisitOf, nextVisitOf, requestLines, titleOf, type NextVisit } from './timeline'

// 방문 전 한 장(spec consulting AC-13217.7): 지난 방문 뒤 달라진 숫자 · 열린 과제 · 지난 요청 · 여쭤볼 것을 한 번에.
// 두 기간은 늘 같은 날 수이고 하루 평균으로 견준다. 지난 방문이 없거나 며칠 전이거나 너무 오래됐으면 최근 4주와 그 앞 4주를 보고 까닭을 적는다

const WEEKS = 28
const FEW_DAYS = 7 // 이보다 짧으면 요일 탓에 흔들려 견주지 않는다
const FAR_DAYS = 210 // 앞쪽 같은 날 수까지 읽어 둔 자료(430일)에 들어가는 길이
const REQUEST_RECORDS = 3 // 요청이 적힌 기록을 새것부터 이만큼

export type BriefNumber = { id: MetricId; now: Value; prev: Value; change: Change | null }
export type BriefRequest = { key: string; day: string; visitId: string; text: string; /** 이 요청으로 만든 과제 */ task: ConsultTask | null }
export type Brief = {
  last: Visit | null
  next: NextVisit | null
  since: 'visit' | 'weeks'
  now: DateRange
  prev: DateRange
  /** 무엇과 무엇을 견줬는지 */
  basis: string
  numbers: BriefNumber[]
  signals: Signal[]
  late: ConsultTask[]
  open: ConsultTask[]
  /** 지난 방문 뒤(없으면 최근 4주) 끝낸 과제 */
  finished: ConsultTask[]
  requests: BriefRequest[]
  asks: { key: string; text: string; /** 왜 여쭤보는지 */ from: string }[]
}

type Windows = Pick<Brief, 'since' | 'now' | 'prev' | 'basis'>

function windowsOf(last: Visit | null, today: string): Windows {
  const yesterday = addDays(today, -1)
  const pair = (days: number) => ({ now: { from: addDays(today, -days), to: yesterday }, prev: { from: addDays(today, -2 * days), to: addDays(today, -days - 1) } })
  const weeks = (why: string): Windows => ({ since: 'weeks', ...pair(WEEKS), basis: `${why} 최근 4주와 그 앞 4주를 견줬어요.` })
  if (last === null) return weeks('아직 다녀온 기록이 없어요.')
  const days = diffDays(last.day, yesterday)
  const day = dayText(last.day, today)
  if (days < FEW_DAYS) return weeks(days <= 0 ? `${day} 방문 뒤 숫자가 아직 없어요.` : `${day} 방문 뒤 아직 ${days}일이라 견주기 일러요.`)
  if (days > FAR_DAYS) return weeks(`마지막 방문(${day})이 ${days}일 전이에요.`)
  return { since: 'visit', ...pair(days), basis: `${day} 방문 뒤 ${days}일과 그 앞 ${days}일을 견줬어요.` }
}

/** 재방문율은 그 날수가 다 지난 신환만 세므로 짧은 기간에는 짧은 것을 쓴다 */
const revisitFor = (days: number): MetricId => (days >= 45 ? 'revisit30' : days >= 21 ? 'revisit14' : 'revisit7')

function numbersOf(input: ClinicInput, { now, prev }: Windows): BriefNumber[] {
  const [a, b] = [now, prev].map((range) => sumOf(input.series, range, input.facts, input.today))
  const ids: MetricId[] = ['revenuePerDay', 'visitsPerDay', 'freshPerDay', 'perVisit', revisitFor(diffDays(now.from, now.to) + 1), 'noshowRate']
  return ids.map((id) => {
    const [x, y] = [metricOf(id, input, now, a), metricOf(id, input, prev, b)]
    return { id, now: x, prev: y, change: changeOf(id, x.value, y.value) }
  })
}

function requestsOf(visits: readonly Visit[], tasks: readonly ConsultTask[]): BriefRequest[] {
  const records = visits.filter((v) => v.status === 'done' && requestLines(v.requests).length > 0).sort((a, b) => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt))
  return records.slice(0, REQUEST_RECORDS).flatMap((visit) =>
    requestLines(visit.requests).map((text, i) => ({ key: `${visit.id}-${i}`, day: visit.day, visitId: visit.id, text, task: tasks.find((t) => t.visitId === visit.id && t.title === titleOf(text)) ?? null })),
  )
}

export function briefOf(input: ClinicInput, health: { signals: Signal[] } | null, notes: Pick<ConsultNotes, 'visits' | 'tasks'>): Brief {
  const { today, clinic } = input
  const visits = notes.visits.filter((v) => v.clinicId === clinic.id)
  const tasks = notes.tasks.filter((t) => t.clinicId === clinic.id)
  const last = lastVisitOf(visits, clinic.id, today)
  const windows = windowsOf(last, today)
  const left = tasks.filter(isOpenTask).sort(byUrgency)
  const late = left.filter((t) => isLate(t, today))
  const from = last?.day ?? windows.now.from
  const signals = health?.signals ?? []
  const asks = [
    ...signals.map((s) => ({ key: s.id, text: s.ask, from: s.title })),
    ...late.map((t) => ({ key: t.id, text: `${dayText(t.due!, today)}까지 하기로 한 ‘${t.title}’, 어디까지 됐나요?`, from: '기한이 지난 과제' })),
  ]
  return {
    ...windows,
    last,
    next: nextVisitOf(visits, clinic.id, today),
    numbers: numbersOf(input, windows),
    signals,
    late,
    open: left.filter((t) => !isLate(t, today)),
    finished: tasks.filter((t) => t.status === 'done' && t.doneOn !== null && t.doneOn >= from).sort((a, b) => b.doneOn!.localeCompare(a.doneOn!)),
    requests: requestsOf(visits, tasks),
    asks: asks.filter((one, i) => asks.findIndex((other) => other.text === one.text) === i),
  }
}
