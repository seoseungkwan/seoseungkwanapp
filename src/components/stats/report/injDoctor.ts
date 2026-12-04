import type { InjCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'

// 원장님 한 분만 보기 — 거르기 (spec doctor-pick REQ-2721 · REQ-2722 · REQ-2723, design.md §1 'injDoctor.ts').
// React 없는 순수 함수: 보이는 장들 → '원장님' 칸 고를 것(이름), 장 하나 → 그 원장님 것만 거른 장.
// 이름 = 장의 month.doctors[].name 그대로. 진료의 코드 둘이 이름 하나를 쓰면 같은 이름 줄이 둘 — 둘 다 남기고 합은 두 줄을 더한다.
// 신환 따라가기(cohort)는 그 이름 칸만 남기고 병원 전체(total)는 그대로 둔다(병원과 견주어 보게). 받은 장은 바꾸지 않는다
// 원장님 한 분 빼고 보기(spec doctor-skip REQ-2732, design.md §1): injSkipDoctor = 그 이름이 아닌 줄만 남긴 장(같은 거르기 · 같은 합 규칙).
// 그 달에 그 이름이 없으면 받은 장 그대로(숫자가 '전체'와 같다, AC-2732.3), 그 달 원장님이 그 이름뿐이면 null(부르는 쪽이 상자를 그린다, AC-2732.4)
// 원장님 체크 칸(spec doctor-check AC-2742.4, design.md §1): injSkipDoctor는 뺀 이름 여럿을 받아 그 이름 줄을 모두 뺀다(같은 합 규칙 · 진료일수 min 규칙).
// 그 달에 뺀 이름이 하나도 없으면 받은 장 그대로, 남은 줄이 없으면 null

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

/**
 * 이름이 keep에 맞는 줄만 남긴 달(합 = 그 줄들 total 합). 남은 줄이 없으면 null.
 * 진료일수만 줄 합과 병원 칸 진료일수 가운데 작은 값 — 병원 칸은 날짜를 한 번씩 센 수라(Worker injWeek), 원장님 여럿이 같은 날 진료하면
 * 줄 합은 그날을 겹쳐 센다(하루 재진 · 일평균 진료비가 작아짐). 줄이 하나면 원장님 진료일수 ≤ 병원 진료일수라 그대로다
 */
function keptMonth(month: InjWeekMonth, keep: (name: string) => boolean): InjWeekMonth | null {
  const doctors = month.doctors.filter((doctor) => keep(doctor.name))
  if (doctors.length === 0) return null
  const total = sumCells(doctors.map((doctor) => doctor.total))
  return { ...month, doctors, total: { ...total, days: Math.min(total.days, month.total.days) } }
}

/** 이름이 keep에 맞는 것만 거른 장. 그 달에 남은 줄이 없으면 null. 신환 따라가기 병원 전체(total)는 그대로 */
function keptPage(page: InjWeekPage, keep: (name: string) => boolean): InjWeekPage | null {
  const month = keptMonth(page.month, keep)
  if (month === null) return null
  const kept: InjWeekPage = {
    month,
    previous: page.previous === null ? null : keptMonth(page.previous, keep),
    fates: page.fates.filter((fate) => keep(fate.name)),
    fees: page.fees === null ? null : page.fees.filter((fee) => keep(fee.name)),
  }
  const cohort = page.cohort
  return cohort === undefined ? kept : { ...kept, cohort: { ...cohort, doctors: cohort.doctors.filter((doctor) => keep(doctor.name)) } }
}

/** 그 원장님 것만 거른 장. 그 달에 그 이름이 없으면 null(부르는 쪽이 종이 대신 상자를 그린다, AC-2724.1) */
export function injOneDoctor(page: InjWeekPage, name: string): InjWeekPage | null {
  return keptPage(page, (doctor) => doctor === name)
}

/**
 * 뺀 이름들 줄을 모두 뺀 장(doctor-skip AC-2732.1 · AC-2732.2, doctor-check AC-2742.4) — 그 달 · 앞 달은 남은 줄 합(앞 달에 남은 줄이 없으면 previous = null).
 * 그 달에 없는 이름은 상관없다(앞 달에서도 빼지 않음): 하나도 없으면 받은 장 그대로(AC-2732.3), 그 달 원장님이 모두 뺀 이름이면 null(부르는 쪽이 종이 대신 상자를 그린다)
 */
export function injSkipDoctor(page: InjWeekPage, names: readonly string[]): InjWeekPage | null {
  const dropped = new Set(page.month.doctors.map((doctor) => doctor.name).filter((name) => names.includes(name)))
  if (dropped.size === 0) return page
  return keptPage(page, (doctor) => !dropped.has(doctor))
}
