import { compareYmd, eachDay, monthOf } from '@/lib/analytics/dates'
import { addQty } from '@/lib/parsers/uisarang/erp/rxCode'
import type { DateRange } from '@/types/dates'
import type { RxlogRow, Ymd } from '@/types/uisMerge'
import { emptyDraft, putPaid, putPaysum, putPeople, putRsv, putRxlog, putRxqty, putVisits, savedOf, type MonthDraft, type MonthSaved } from './blob'

// 시험 전용: 불러오기가 이 PC에 두는 달 덩이를 합성 자료로 만든다(specs/uis-helper TASK-11). 앱 코드는 이 파일을 부르지 않는다.
// 불러오기와 같은 함수(blob.ts put…)로 넣어 '다 받은 날' 셈이 실제와 같다. 환자 글자는 모두 지어낸 것이다

type Person = { chart: string; isNew?: boolean; rx?: Record<string, number> }
/** 날 → 그날 오신 분. 없는 날은 쉰 날 */
export type LocalTestDays = Record<Ymd, Person[]>

type LocalTestInput = DateRange & {
  today: Ymd
  came: LocalTestDays
  /** 안 불러온 날 */
  missing?: readonly DateRange[]
  /** 예약환자통계를 받은 날 → [차트번호, 온 분인가] */
  rsv?: Record<Ymd, Array<[chart: string, visited: boolean]>>
  /** 처방량을 하루씩이 아니라 그 달치 하나로 받음 */
  monthQty?: boolean
  /** 환자별로 받은 처방 코드. 없으면 모두 */
  pulled?: readonly string[]
}

const NAMES: Record<string, string> = { IN03: '관절강내주사', PT01: '물리치료 표층열', MT30: '도수치료 30분' }
const EMPTY_PERSON = { birth: null, sex: null, area: null, insurance: null, room: null }

function qtyOf(people: readonly Person[]) {
  const sums = new Map<string, number>()
  for (const { rx = {} } of people) for (const [code, qty] of Object.entries(rx)) sums.set(code, addQty(sums.get(code) ?? 0, qty))
  return { v: 1 as const, rows: [...sums].map(([code, qty]) => ({ code, name: NAMES[code] ?? code, qty, amount: 0 })), total: 0 }
}

function putDay(draft: MonthDraft, day: Ymd, people: readonly Person[], { today, monthQty = false, pulled }: LocalTestInput) {
  putPeople(draft, day, people.map(({ chart, isNew = false }) => ({ ...EMPTY_PERSON, chart, day, isNew })), today)
  putPaid(
    draft,
    day,
    people.map(({ chart }) => ({ chart, day, insurance: null, total: 0, covered: null, insurer: null, copay: null, noncovered: null, paid: null, cash: null, card: null, cashReceipt: null })),
    today,
  )
  const newPatients = people.filter((person) => person.isNew).length
  putPaysum(draft, day, { date: day, visits: people.length, newPatients, returnVisits: people.length - newPatients, total: 0, insurer: 0, noncovered: 0, copay: 0 } as Parameters<typeof putPaysum>[2], today)
  const rows = people.flatMap(({ chart, rx = {} }) =>
    Object.entries(rx)
      .filter(([code]) => pulled === undefined || pulled.includes(code))
      .map(([code, dose]): RxlogRow => ({ chart, day, code, name: NAMES[code] ?? code, doctor: null, first: null, room: null, patient: null, dose })),
  )
  putRxlog(draft, day, rows, today)
  if (!monthQty) putRxqty(draft, { from: day, to: day }, qtyOf(people), today)
}

/** from ~ to를 불러온 달 덩이들(앞 달부터) */
export function localMonths(input: LocalTestInput): MonthSaved[] {
  const { from, to, today, came, missing = [], rsv = {} } = input
  const got = eachDay({ from, to }).filter((day) => !missing.some((gap) => compareYmd(gap.from, day) <= 0 && compareYmd(day, gap.to) <= 0))
  return [...new Set(got.map(monthOf))].map((month) => {
    const draft = emptyDraft(month)
    const days = got.filter((day) => monthOf(day) === month)
    const peopleOf = (day: Ymd) => came[day] ?? []
    for (const day of days) putVisits(draft, { day, patients: peopleOf(day).length, newPatients: peopleOf(day).filter((person) => person.isNew).length }, today)
    for (const day of days) if (peopleOf(day).length > 0) putDay(draft, day, peopleOf(day), input)
    if (input.monthQty) putRxqty(draft, { from: days[0]!, to: days.at(-1)! }, qtyOf(days.flatMap(peopleOf)), today)
    for (const day of days) {
      const rows = rsv[day]
      if (rows !== undefined) putRsv(draft, day, { total: rows.length, visited: rows.filter(([, visited]) => visited).length, rows }, today)
    }
    return savedOf(draft, `${today} 09:00`)
  })
}
