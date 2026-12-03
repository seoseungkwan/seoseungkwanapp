import { addDays, addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { OnceDoctor } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import { labelOf, rateOf, type MonthOnceChoice } from './monthOnceView'
import { codeKey } from './view'

// 원장님별 1회 신환 환자의 화면 숫자 (rx-once-doctor REQ-2304, design.md §3 onceDoctorsView · otherRxOptions). 순수 함수다(React 없음).
// 보는 기간(끝이 오늘 뒤면 어제까지)의 날 줄을 그날이 든 달로 묶고, 그날 원장님 몫(처방 하나 = 그 처방 줄 onceDoctors, 합쳐서 = pickOnce.doctors)을
// 원장님 이름마다 더한다. 같은 날은 뒤의 줄, 그 처방(합쳐서는 고른 처방 하나라도) 신환이 0인 날은 보지 않는다(monthOnceView와 같은 판단).
// 그 달에 못 센 날(셈 끝 날·그 줄 monthOnce 없음 = missing)이나 원장님 몫을 세기 전 날(그 줄 onceDoctors 없음 · 합쳐서 pickOnce 없음·열쇠 다름·doctors 없음 = old)이
// 하나라도 있으면 그 달은 모든 원장님 칸이 모름이다. 지난 달이고 셈 끝 날이 말일이 아니면 신환만 세고 1회는 모름(missing)이다. 이번 달은 집계 중이라 그대로 센다

export type OnceDoctorCell = { newPatients: number | null; once: number | null; rate: number | null }
export type OnceDoctorsRow = { month: string; label: string; counting: boolean; cells: OnceDoctorCell[] } // cells = doctors 차례
export type OnceDoctorsView =
  | { kind: 'none' }
  | { kind: 'ready'; doctors: string[]; rows: OnceDoctorsRow[]; total: OnceDoctorCell[]; missing: boolean; old: boolean }
export type OtherRxOption = { code: string; name: string; newPatients: number }

type Count = { newPatients: number; once: number }
// 달 하나: unknown = 그 달 모든 원장님 칸 모름(신환도), onceUnknown = 1회만 모름
type MonthSum = { doctors: Map<string, Count>; unknown: boolean; onceUnknown: boolean }

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// 보는 기간의 날 줄(끝이 오늘 뒤면 어제까지, 같은 날은 뒤의 줄 — monthOnceView와 같은 규칙)
function spanOf(range: DateRange, today: string): DateRange {
  return { from: range.from, to: compareYmd(range.to, today) > 0 ? addDays(today, -1) : range.to }
}
function daysIn(days: readonly DayPayload[], span: DateRange): Map<string, DayPayload> {
  const byDay = new Map<string, DayPayload>()
  for (const row of days) if (compareYmd(row.day, span.from) >= 0 && compareYmd(row.day, span.to) <= 0) byDay.set(row.day, row)
  return byDay
}

// 그날 볼 원장님 몫. 'skip' = 그날 그 처방(고른 처방) 신환 없음, 'missing' · 'old' = 그 달 모름, 목록 = 원장님 몫을 센 날
function dayDoctors(row: DayPayload, choice: MonthOnceChoice, picked: ReadonlySet<string> | null): 'skip' | 'missing' | 'old' | readonly OnceDoctor[] {
  if (choice.kind === 'rx') {
    const key = codeKey(choice.code)
    const line = row.rx.find((rx) => codeKey(rx.code) === key)
    if (line === undefined || line.newPatients === 0) return 'skip'
    if (row.monthOnceTo === undefined || line.monthOnce === undefined) return 'missing'
    return line.onceDoctors ?? 'old'
  }
  if (!row.rx.some((rx) => picked!.has(codeKey(rx.code)) && rx.newPatients > 0)) return 'skip'
  if (row.monthOnceTo === undefined) return 'missing'
  if (row.pickOnce === undefined || row.pickOnce.key !== choice.set.key || row.pickOnce.doctors === undefined) return 'old'
  return row.pickOnce.doctors
}

export function onceDoctorsView(
  days: readonly DayPayload[],
  choice: MonthOnceChoice,
  range: DateRange,
  today: string,
  order: readonly string[],
): OnceDoctorsView {
  const span = spanOf(range, today)
  const byDay = daysIn(days, span)
  if (byDay.size === 0) return { kind: 'none' }

  const thisMonth = monthOf(today)
  const picked = choice.kind === 'all' ? new Set(choice.set.codes.map(codeKey)) : null
  const sums = new Map<string, MonthSum>()
  let missing = false
  let old = false
  for (const row of byDay.values()) {
    const found = dayDoctors(row, choice, picked)
    if (found === 'skip') continue
    const month = monthOf(row.day)
    const sum = sums.get(month) ?? { doctors: new Map<string, Count>(), unknown: false, onceUnknown: false }
    sums.set(month, sum)
    if (found === 'missing' || found === 'old') {
      sum.unknown = true
      if (found === 'missing') missing = true
      else old = true
      continue
    }
    // 지난 달은 셈 끝 날이 그 달 말일이어야 1회가 굳은 숫자다
    const settled = month === thisMonth || row.monthOnceTo === monthRange(month).to
    if (!settled) {
      sum.onceUnknown = true
      missing = true
    }
    for (const doctor of found) {
      const count = sum.doctors.get(doctor.name) ?? { newPatients: 0, once: 0 }
      count.newPatients += doctor.newPatients
      count.once += doctor.once
      sum.doctors.set(doctor.name, count)
    }
  }

  // 원장님 칸: 아는 달에서 신환이 1명 이상인 이름. order에 있는 이름이 그 차례로 먼저, 나머지는 기간 아는 신환 많은 차례 · 같으면 이름 글자 차례
  const known = new Map<string, number>()
  for (const sum of sums.values()) {
    if (sum.unknown) continue
    for (const [name, count] of sum.doctors) known.set(name, (known.get(name) ?? 0) + count.newPatients)
  }
  const shown = [...known].filter(([, newPatients]) => newPatients > 0).map(([name]) => name)
  const first = order.filter((name, at) => shown.includes(name) && order.indexOf(name) === at)
  const rest = shown.filter((name) => !first.includes(name)).sort((a, b) => known.get(b)! - known.get(a)! || compareText(a, b))
  const doctors = [...first, ...rest]

  const withYear = span.from.slice(0, 4) !== span.to.slice(0, 4)
  const rows: OnceDoctorsRow[] = []
  for (let month = monthOf(span.from); month <= monthOf(span.to); month = addMonths(month, 1)) {
    const sum = sums.get(month)
    const cells = doctors.map((name): OnceDoctorCell => {
      if (sum?.unknown) return { newPatients: null, once: null, rate: null }
      const count = sum?.doctors.get(name) ?? { newPatients: 0, once: 0 }
      const once = sum?.onceUnknown ? null : count.once
      return { newPatients: count.newPatients, once, rate: rateOf(count.newPatients, once) }
    })
    rows.push({
      month,
      label: labelOf(month, span, withYear && (rows.length === 0 || month.endsWith('-01'))),
      counting: month === thisMonth,
      cells,
    })
  }
  const total = doctors.map((_, at): OnceDoctorCell => {
    const cells = rows.map((row) => row.cells[at]!)
    const newPatients = cells.some((c) => c.newPatients === null) ? null : cells.reduce((all, c) => all + c.newPatients!, 0)
    const once =
      newPatients === null || cells.some((c) => (c.newPatients ?? 0) > 0 && c.once === null) ? null : cells.reduce((all, c) => all + (c.once ?? 0), 0)
    return { newPatients, once, rate: rateOf(newPatients, once) }
  })
  return { kind: 'ready', doctors, rows, total, missing, old }
}

// [다른 처방 보기] 목록(AC-2304.7): 보는 기간 처방 줄 신환이 있는 처방을 codeKey로 묶은 기간 합. 이름은 가장 늦은 날 그 처방 줄 이름(빈 글이면 코드).
// 고른 처방(picked, codeKey)은 뺀다. 차례는 신환 많은 차례 · 같으면 code 글자 차례
export function otherRxOptions(days: readonly DayPayload[], range: DateRange, today: string, picked: readonly string[]): OtherRxOption[] {
  const skip = new Set(picked.map(codeKey))
  const byDay = daysIn(days, spanOf(range, today))
  const found = new Map<string, OtherRxOption & { at: string }>()
  for (const row of byDay.values()) {
    for (const line of row.rx) {
      const code = codeKey(line.code)
      if (line.newPatients <= 0 || skip.has(code)) continue
      const name = line.name.trim() === '' ? code : line.name
      const option = found.get(code)
      if (option === undefined) found.set(code, { code, name, newPatients: line.newPatients, at: row.day })
      else {
        option.newPatients += line.newPatients
        if (compareYmd(row.day, option.at) > 0) {
          option.name = name
          option.at = row.day
        }
      }
    }
  }
  return [...found.values()]
    .map(({ code, name, newPatients }) => ({ code, name, newPatients }))
    .sort((a, b) => b.newPatients - a.newPatients || compareText(a.code, b.code))
}
