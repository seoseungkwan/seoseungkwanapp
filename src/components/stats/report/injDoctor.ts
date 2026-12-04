import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'

// 원장님 한 분만 보기 — 거르기 (spec doctor-pick REQ-2721 · REQ-2722 · REQ-2723, design.md §1 'injDoctor.ts').
// React 없는 순수 함수: 보이는 장들 → '원장님' 칸 고를 것(이름), 장 하나 → 그 원장님 것만 거른 장.
// 이름 = 장의 month.doctors[].name 그대로. 진료의 코드 둘이 이름 하나를 쓰면 같은 이름 줄이 둘 — 둘 다 남기고 합은 두 줄을 더한다.
// 신환 따라가기(cohort)는 그 이름 칸만 남기고 병원 전체(total)는 그대로 둔다(병원과 견주어 보게). 받은 장은 바꾸지 않는다

/** '원장님' 칸 고를 것: 장 차례 · 그 장 원장님 줄 차례로 이름 한 번씩(AC-2721.1) */
export function injDoctorNames(pages: readonly InjWeekPage[]): string[] {
  return [...new Set(pages.flatMap((page) => page.month.doctors.map((doctor) => doctor.name)))]
}

/** 칸 합. once는 모든 칸에 있을 때만 더한다(하나라도 없으면 옛 저장본 칸처럼 없음) */
function sumCells(cells: readonly InjCell[]): InjCell {
  const add = (pick: (cell: InjCell) => number) => cells.reduce((sum, cell) => sum + pick(cell), 0)
  const total = {
    days: add((cell) => cell.days),
    fresh: add((cell) => cell.fresh),
    freshInj: add((cell) => cell.freshInj),
    again: add((cell) => cell.again),
    againInj: add((cell) => cell.againInj),
    amount: add((cell) => cell.amount),
  }
  return cells.every((cell) => cell.once !== undefined) ? { ...total, once: add((cell) => cell.once ?? 0) } : total
}

/** 그 이름 줄만 남긴 달(합 = 그 줄들 total 합). 그 이름 줄이 없으면 null */
function oneMonth(month: InjWeekMonth, name: string): InjWeekMonth | null {
  const doctors = month.doctors.filter((doctor) => doctor.name === name)
  if (doctors.length === 0) return null
  return { ...month, doctors, total: sumCells(doctors.map((doctor) => doctor.total)) }
}

/** 그 원장님 것만 거른 장. 그 달에 그 이름이 없으면 null(부르는 쪽이 종이 대신 상자를 그린다, AC-2724.1) */
export function injOneDoctor(page: InjWeekPage, name: string): InjWeekPage | null {
  const month = oneMonth(page.month, name)
  if (month === null) return null
  const one: InjWeekPage = {
    month,
    previous: page.previous === null ? null : oneMonth(page.previous, name),
    fates: page.fates.filter((fate) => fate.name === name),
    fees: page.fees === null ? null : page.fees.filter((fee) => fee.name === name),
  }
  const cohort = page.cohort
  return cohort === undefined ? one : { ...one, cohort: { ...cohort, doctors: cohort.doctors.filter((doctor) => doctor.name === name) } }
}
