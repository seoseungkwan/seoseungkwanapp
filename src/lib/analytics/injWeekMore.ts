import type { InjCohort, InjCohortCell, InjFate, InjFee } from '@/types/injWeek'
import { addDays, addMonths, compareYmd, diffDays, monthRange } from './dates'
import { seenDays } from './doctorRx'
import { doctorLabel, loadedInMonth, type InjWeekInput } from './injWeek'
import type { ValuePay } from './patientValue'

// 주차별 주사치료 현황 2장(원장님 비교) [환자 자료 구역] (spec inj-week AC-8401.9·AC-8401.10, design.md §1-2)
// + 신환 따라가기(spec treat-cohort REQ-2571, design.md §1) · 재 묶음 간격 grpSpan(spec cohort-revisit REQ-2581, design.md §1)
// · 첫날 묶음 신환 칸 셋 firstBack·firstRepeat·firstGap(spec cohort-repeat REQ-2591, design.md §1).
// 환자·날·원장님·신환·주사 판정은 1장(injWeekMonth)과 같고(seenDays, 같은 이름 규칙), 원장님 줄은 이름으로 묶는다 —
// 코드가 달라도 이름이 같으면 한 줄이다. 결과에는 원장님 이름·숫자와 신환 따라가기의 날짜 둘(센 끝 날 to·다음 달 말일 last)만 있다
// (환자 번호·환자별 날짜·환자별 금액 없음)

export type InjMoreInput = Omit<InjWeekInput, 'doctorDays'> & {
  pays: readonly ValuePay[] | null // 환자·날 금액 줄(bit.pays, 금액 줄이 없는 답이면 null)
  order: readonly string[] // 장의 원장님 이름 차례(injWeekMonth 결과 doctors[].name). 이 차례에 있는 이름만 줄이 된다
}

const WINDOW = 30 // 신환 날 + 30일 안 재방문(room-rx 신환 재방문과 같은 규칙)
const dayKey = (p: number, d: string) => `${p}|${d}`
// Worker가 만드는 칸은 늘 grpSpan·firstBack·firstRepeat·firstGap을 갖는다(빈 칸도 0)
const newCell = (): Required<InjCohortCell> => ({
  fresh: 0,
  back: 0,
  visits: 0,
  grpVisits: 0,
  grpFresh: 0,
  grpFirst: 0,
  span: 0,
  grpSpan: 0,
  firstBack: 0,
  firstRepeat: 0,
  firstGap: 0,
})

export function injWeekMore(input: InjMoreInput): { fates: InjFate[]; fees: InjFee[] | null; cohort: InjCohort } {
  const { range } = input
  const { from, to } = loadedInMonth(range, input.month)
  const inside = (d: string) => compareYmd(d, from) >= 0 && compareYmd(d, to) <= 0
  const nameOf = (doc: string | null) => doctorLabel(input.doctors, doc)

  // 환자·날은 불러온 범위 전체로 한 번 만든다(다음 첫 환자·날을 찾으려고). 하루의 원장님·주사는 그날 줄만 보므로 1장과 같다
  const seen = seenDays(input, [input.group])
  const patientDays = new Map<number, string[]>() // 환자 → 환자·날(오름차순)
  for (const { p, d } of seen.values()) {
    const list = patientDays.get(p)
    if (list === undefined) patientDays.set(p, [d])
    else list.push(d)
  }
  for (const list of patientDays.values()) list.sort(compareYmd)
  const month = [...seen.values()].filter(({ d }) => inside(d))

  // ── 신환 행방(AC-8401.9) ──
  const freshKeys = new Set<string>()
  for (const { patient, date, firstVisit } of input.days) {
    if (firstVisit && inside(date)) freshKeys.add(dayKey(patient, date))
  }
  const fates = new Map<string, InjFate>()
  for (const { p, d, doc } of month) {
    if (!freshKeys.has(dayKey(p, d))) continue
    const name = nameOf(doc)
    let fate = fates.get(name)
    if (fate === undefined) {
      fate = { name, cohort: 0, same: 0, other: 0, none: 0, waiting: 0 }
      fates.set(name, fate)
    }
    const until = addDays(d, WINDOW)
    if (compareYmd(until, range.to) > 0) {
      fate.waiting++
      continue
    }
    fate.cohort++
    const list = patientDays.get(p)!
    const next = list[list.indexOf(d) + 1] // 그 환자의 d 다음 첫 환자·날
    if (next === undefined || compareYmd(next, until) > 0) fate.none++
    else if (nameOf(seen.get(dayKey(p, next))!.doc) === name) fate.same++
    else fate.other++
  }

  // ── 주사한 날 진료비(AC-8401.10): 같은 환자·같은 날 금액 줄은 합, 그 달 ∩ 범위 환자·날 가운데 금액 줄이 있는 날만 센다 ──
  let fees: Map<string, InjFee> | null = null
  if (input.pays !== null) {
    const paid = new Map<string, number>()
    for (const { p, d, amount } of input.pays) {
      const key = dayKey(p, d)
      paid.set(key, (paid.get(key) ?? 0) + amount)
    }
    fees = new Map()
    for (const { p, d, doc, groups } of month) {
      const amount = paid.get(dayKey(p, d))
      if (amount === undefined) continue
      const name = nameOf(doc)
      let fee = fees.get(name)
      if (fee === undefined) {
        fee = { name, inj: { n: 0, amount: 0 }, plain: { n: 0, amount: 0 } }
        fees.set(name, fee)
      }
      const part = groups[0] === true ? fee.inj : fee.plain
      part.n++
      part.amount += amount
    }
  }

  // ── 신환 따라가기(treat-cohort AC-2571.1~AC-2571.4): 한 사람은 한 번 — 그 달 안 불러온 신환 표시 날 가운데 가장 이른 날이 첫날,
  // 원장님 = 첫날 원장님. 첫날부터 followTo까지 그 환자 내원 날(다음 달 것도)을 첫날 원장님 줄과 병원 전체에 센다(뒤 내원 날의 원장님은 안 봄).
  // last = 다음 달 말일, followTo = 불러온 범위 끝 날과 last 가운데 이른 날(그 달을 덜 불러왔으면 range.to = 그 달 안 끝 날) ──
  const last = monthRange(addMonths(input.month, 1)).to
  const followTo = compareYmd(range.to, last) < 0 ? range.to : last
  const firstDay = new Map<number, string>() // 환자 → 첫날
  for (const { p, d } of month) {
    if (!freshKeys.has(dayKey(p, d))) continue
    const was = firstDay.get(p)
    if (was === undefined || compareYmd(d, was) < 0) firstDay.set(p, d)
  }
  const cohorts = new Map<string, { name: string; cell: Required<InjCohortCell> }>()
  const total = newCell() // 모든 신환(= 원장님 줄의 합)
  for (const [p, first] of firstDay) {
    const name = nameOf(seen.get(dayKey(p, first))!.doc)
    let row = cohorts.get(name)
    if (row === undefined) {
      row = { name, cell: newCell() }
      cohorts.set(name, row)
    }
    // 첫날부터 followTo까지 그 환자 내원 날(오름차순 목록에서 첫날 자리부터): k = visits, 그 묶음 날 = grpVisits,
    // 처음·마지막 묶음 날 = grpStart·grpEnd(cohort-revisit AC-2581.1), 첫날 뒤 묶음 날 수 = repeat · 그 가운데 처음 것 = second(cohort-repeat AC-2591.1)
    const list = patientDays.get(p)!
    let visits = 0
    let grpVisits = 0
    let lastSeen = first
    let grpStart: string | null = null
    let grpEnd: string | null = null
    let repeat = 0
    let second: string | null = null
    for (let i = list.indexOf(first); i < list.length && compareYmd(list[i]!, followTo) <= 0; i++) {
      const d = list[i]!
      visits++
      if (seen.get(dayKey(p, d))!.groups[0] === true) {
        grpVisits++
        grpStart ??= d
        grpEnd = d
        if (d !== first) {
          repeat++
          second ??= d
        }
      }
      lastSeen = d
    }
    // 묶음 날이 둘 이상이면 (마지막 묶음 날 − 처음 묶음 날). 하나면 처음 = 마지막이라 0, 없으면 0
    const grpSpan = grpStart !== null && grpEnd !== null ? diffDays(grpStart, grpEnd) : 0
    const grpFirst = seen.get(dayKey(p, first))!.groups[0] === true
    for (const c of [row.cell, total]) {
      c.fresh++
      c.visits += visits
      c.grpVisits += grpVisits
      if (visits >= 2) {
        c.back++
        c.span += diffDays(first, lastSeen)
      }
      if (grpVisits > 0) c.grpFresh++
      if (grpFirst) c.grpFirst++
      c.grpSpan += grpSpan
      // 첫날 묶음 신환만: 첫날 뒤 묶음 날 r을 firstRepeat에, r ≥ 1이면 firstBack +1 · firstGap += (두 번째 묶음 날 − 첫날)
      // (첫날 안 받고 나중에 받은 신환은 더하지 않는다)
      if (grpFirst) {
        c.firstRepeat += repeat
        if (second !== null) {
          c.firstBack++
          c.firstGap += diffDays(first, second)
        }
      }
    }
  }

  // 줄은 장의 원장님 차례(같은 이름은 첫 차례 한 번), 센 것이 있는 이름만
  const names = [...new Set(input.order)]
  const inOrder = <T>(rows: ReadonlyMap<string, T>) => names.flatMap((name) => rows.get(name) ?? [])
  return {
    fates: inOrder(fates),
    fees: fees === null ? null : inOrder(fees),
    cohort: { to: followTo, last, doctors: inOrder(cohorts), total },
  }
}
