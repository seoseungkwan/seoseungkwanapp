import { addDays, addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { PickSet } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import { codeKey } from './view'

// 카드(RxMonthOnceSection)가 고른 처방을 직접 다시 읽는 통로(design.md §3 useMonthOncePicks). 칸 파일(sections/)은 저장소를 부르지 않는다는
// 규칙(stats AC-513.9, PeriodSummary.test.tsx 섹션 소스 규칙)이 있어 이 파일이 넘겨준다. 부르는 것은 없고 이름만 옮긴다(React 없음)
export { readRxPicks as readMonthOncePicks } from '@/lib/storage/rxPicks'

// 1회 신환 환자의 화면 숫자 (rx-month-once REQ-4306, design.md §3 monthOnceView). 순수 함수다.
// 보는 기간의 날 줄을 그날이 든 달로 묶는다. 처방 하나는 처방 줄 newPatients·monthOnce 합, 고른 처방 합쳐서는 날 줄 pickOnce 합이다.
// 지난 달은 셈 끝 날(monthOnceTo)이 그 달 말일인 날만 굳은 숫자다. 아니면 그 달 1회는 모름(못 센 날)이다. 이번 달은 집계 중이라 그대로 센다.
// 합쳐서 보기는 못 센 날·고르기 바뀐 날이 하나라도 있으면 그 달 신환도 모름이다(합친 신환은 한 사람 한 번이라 처방 줄 합으로 대신할 수 없다).
// 비율은 1회 ÷ 신환을 소수 첫째 자리 아래에서 버린다. 기간 끝이 오늘 뒤면 어제까지 센다(onceView와 같은 규칙)

export type MonthOnceChoice = { kind: 'all'; set: PickSet } | { kind: 'rx'; code: string }
export type MonthOnceRow = {
  month: string // 'YYYY-MM'
  label: string // '9월' · '9월 4일~' · '12월 ~2일' · '12월 4일~20일' · (두 해) '2025년 12월'
  counting: boolean // 이번 달(오늘이 든 달)
  newPatients: number | null // null = 합쳐서 보기에서 그 달에 못 센 날·고르기 바뀐 날이 있음(처방 하나 보기는 늘 수)
  once: number | null // null = 그 달에 못 센 날(또는 고르기 바뀐 날)이 있음
  rate: number | null // ⌊once × 1000 ÷ newPatients⌋ ÷ 10. 신환 0·null 또는 once null이면 null. 화면 글은 rate.toFixed(1)
}
export type MonthOnceTotal = Pick<MonthOnceRow, 'newPatients' | 'once' | 'rate'>
export type MonthOnceView =
  | { kind: 'none' }
  | { kind: 'ready'; rows: MonthOnceRow[]; total: MonthOnceTotal; missing: boolean; setChanged: boolean }

type Sum = { newPatients: number; once: number; unknown: boolean }

const dayNumber = (ymd: string) => Number(ymd.slice(8, 10))

// 원장님별 1회 신환(onceDoctorsView, rx-once-doctor)도 같은 비율·달 칸 글을 쓴다
export function rateOf(newPatients: number | null, once: number | null): number | null {
  return newPatients !== null && newPatients > 0 && once !== null ? Math.floor((once * 1000) / newPatients) / 10 : null
}

// 달 칸 글: 기간에 일부만 든 첫 달·끝 달은 날을 붙이고, 기간이 두 해에 걸치면 첫 줄과 1월 줄 앞에 해를 붙인다
export function labelOf(month: string, span: DateRange, withYear: boolean): string {
  const whole = monthRange(month)
  const start = compareYmd(span.from, whole.from) > 0 ? dayNumber(span.from) : null
  const end = compareYmd(span.to, whole.to) < 0 ? dayNumber(span.to) : null
  const name = `${withYear ? `${Number(month.slice(0, 4))}년 ` : ''}${Number(month.slice(5, 7))}월`
  if (start !== null && end !== null) return `${name} ${start}일~${end}일`
  if (start !== null) return `${name} ${start}일~`
  if (end !== null) return `${name} ~${end}일`
  return name
}

export function monthOnceView(days: readonly DayPayload[], choice: MonthOnceChoice, range: DateRange, today: string): MonthOnceView {
  const span: DateRange = { from: range.from, to: compareYmd(range.to, today) > 0 ? addDays(today, -1) : range.to }
  // 같은 날은 뒤의 줄(view.ts rowsIn과 같은 규칙)
  const byDay = new Map<string, DayPayload>()
  for (const row of days) if (compareYmd(row.day, span.from) >= 0 && compareYmd(row.day, span.to) <= 0) byDay.set(row.day, row)
  if (byDay.size === 0) return { kind: 'none' }

  const thisMonth = monthOf(today)
  const picked = choice.kind === 'all' ? new Set(choice.set.codes.map(codeKey)) : null
  const key = choice.kind === 'rx' ? codeKey(choice.code) : ''
  const sums = new Map<string, Sum>()
  let missing = false
  let setChanged = false
  for (const row of byDay.values()) {
    const month = monthOf(row.day)
    // 지난 달은 셈 끝 날이 그 달 말일이어야 굳은 숫자다
    const settled = month === thisMonth || row.monthOnceTo === monthRange(month).to
    const sum = sums.get(month) ?? { newPatients: 0, once: 0, unknown: false }
    sums.set(month, sum)
    if (choice.kind === 'rx') {
      const line = row.rx.find((rx) => codeKey(rx.code) === key)
      if (line === undefined || line.newPatients === 0) continue
      sum.newPatients += line.newPatients
      if (line.monthOnce === undefined || !settled) {
        sum.unknown = true
        missing = true
      } else sum.once += line.monthOnce
      continue
    }
    if (!row.rx.some((rx) => picked!.has(codeKey(rx.code)) && rx.newPatients > 0)) continue
    if (row.monthOnceTo === undefined) {
      sum.unknown = true
      missing = true
    } else if (row.pickOnce?.key !== choice.set.key) {
      sum.unknown = true
      setChanged = true
    } else {
      sum.newPatients += row.pickOnce.newPatients
      if (settled) sum.once += row.pickOnce.once
      else {
        sum.unknown = true
        missing = true
      }
    }
  }

  const withYear = span.from.slice(0, 4) !== span.to.slice(0, 4)
  const rows: MonthOnceRow[] = []
  for (let month = monthOf(span.from); month <= monthOf(span.to); month = addMonths(month, 1)) {
    const sum = sums.get(month) ?? { newPatients: 0, once: 0, unknown: false }
    const newPatients = sum.unknown && choice.kind === 'all' ? null : sum.newPatients
    const once = sum.unknown ? null : sum.once
    rows.push({
      month,
      label: labelOf(month, span, withYear && (rows.length === 0 || month.endsWith('-01'))),
      counting: month === thisMonth,
      newPatients,
      once,
      rate: rateOf(newPatients, once),
    })
  }
  const newPatients = rows.some((row) => row.newPatients === null) ? null : rows.reduce((total, row) => total + (row.newPatients ?? 0), 0)
  const once =
    newPatients === null || rows.some((row) => (row.newPatients ?? 0) > 0 && row.once === null) ? null : rows.reduce((total, row) => total + (row.once ?? 0), 0)
  return { kind: 'ready', rows, total: { newPatients, once, rate: rateOf(newPatients, once) }, missing, setChanged }
}
