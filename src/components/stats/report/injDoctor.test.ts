import { describe, expect, it } from 'vitest'
import type { InjCell, InjCohort, InjCohortCell, InjFate, InjFee, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { injDoctorNames, injOneDoctor, injSkipDoctor } from './injDoctor'

// 원장님 한 분만 보기 — 거르기 (spec doctor-pick REQ-2721 · REQ-2722 · REQ-2723, design.md §1 'injDoctor.ts'). 이름·숫자는 모두 시험 안에서 지은 가짜다.
// 2026년 11월: 김하늘 · 박바다, 앞 달 10월: 박바다 · 이구름

/** once(1회 신환)는 줄 때만 칸에 싣는다(옛 저장본에는 없다) */
const c = (days: number, fresh: number, freshInj: number, again: number, againInj: number, amount: number, once?: number): InjCell => ({
  days,
  fresh,
  freshInj,
  again,
  againInj,
  amount,
  ...(once === undefined ? {} : { once }),
})
const cc = (fresh: number, back: number): InjCohortCell => ({ fresh, back, visits: fresh + back, grpVisits: back, grpFresh: back, grpFirst: back, span: 10 * back })

const KIM = '김하늘 원장'
const PARK = '박바다 원장'
const LEE = '이구름 원장'

const row = (name: string, total: InjCell) => ({ name, weeks: [total, null], total })
const NOV_WEEKS = [
  { from: '2026-11-01', to: '2026-11-14', loaded: true },
  { from: '2026-11-15', to: '2026-11-30', loaded: false },
]
const month = (doctors: InjWeekMonth['doctors'], total: InjCell, over: Partial<InjWeekMonth> = {}): InjWeekMonth => ({
  month: '2026-11',
  from: '2026-11-01',
  to: '2026-11-14',
  last: '2026-11-30',
  weeks: NOV_WEEKS,
  doctors,
  total,
  ...over,
})
const OCT_SPAN = { month: '2026-10', from: '2026-10-01', to: '2026-10-31', last: '2026-10-31', weeks: [] }

const KIM_NOV = row(KIM, c(10, 30, 20, 300, 200, 9_000_000, 5))
const PARK_NOV = row(PARK, c(8, 10, 6, 100, 50, 4_000_000, 2))
const NOV = month([KIM_NOV, PARK_NOV], c(12, 40, 26, 400, 250, 13_000_000, 7))
const PARK_OCT = row(PARK, c(9, 8, 4, 90, 40, 3_000_000, 1))
const LEE_OCT = row(LEE, c(7, 5, 3, 60, 30, 2_000_000, 0))
const OCT = month([PARK_OCT, LEE_OCT], c(11, 13, 7, 150, 70, 5_000_000, 1), OCT_SPAN)

const FATES: InjFate[] = [
  { name: KIM, cohort: 20, same: 10, other: 2, none: 8, waiting: 3 },
  { name: PARK, cohort: 6, same: 2, other: 1, none: 3, waiting: 1 },
]
const FEES: InjFee[] = [
  { name: KIM, inj: { n: 100, amount: 8_000_000 }, plain: { n: 50, amount: 3_000_000 } },
  { name: PARK, inj: { n: 30, amount: 2_100_000 }, plain: { n: 20, amount: 1_300_000 } },
]
const COHORT: InjCohort = {
  to: '2026-12-14',
  last: '2026-12-31',
  doctors: [
    { name: KIM, cell: cc(30, 12) },
    { name: PARK, cell: cc(10, 4) },
  ],
  total: cc(40, 16),
}
const PAGE: InjWeekPage = { month: NOV, previous: OCT, fates: FATES, fees: FEES, cohort: COHORT }

describe('injDoctorNames — 원장님 칸 고를 것', () => {
  it('AC-2721.1: 장 차례 · 그 장 원장님 줄 차례로 이름 한 번씩(같은 이름 줄이 둘이어도 한 번), 장이 없으면 []', () => {
    const oct: InjWeekPage = { month: OCT, previous: null, fates: [], fees: null }
    expect(injDoctorNames([PAGE, oct])).toEqual([KIM, PARK, LEE])
    expect(injDoctorNames([oct, PAGE])).toEqual([PARK, LEE, KIM])
    const twice: InjWeekPage = { ...PAGE, month: month([PARK_NOV, KIM_NOV, row(PARK, c(1, 1, 1, 1, 1, 1, 1))], NOV.total) }
    expect(injDoctorNames([twice])).toEqual([PARK, KIM])
    expect(injDoctorNames([])).toEqual([])
  })
})

describe('injOneDoctor — 그 원장님 것만 거른 장', () => {
  it('AC-2722.1 · AC-2722.3 · AC-2723.2: 그 달 · 앞 달은 그 이름 줄만(합 = 그 줄 합), 신환 행방 · 치료한 날 진료비는 그 이름 줄만, 신환 따라가기는 그 이름 칸 + 병원 전체 그대로', () => {
    expect(injOneDoctor(PAGE, PARK)).toEqual({
      month: { ...NOV, doctors: [PARK_NOV], total: PARK_NOV.total },
      previous: { ...OCT, doctors: [PARK_OCT], total: PARK_OCT.total },
      fates: [FATES[1]],
      fees: [FEES[1]],
      cohort: { ...COHORT, doctors: [COHORT.doctors[1]], total: COHORT.total },
    })
  })

  it('AC-2722.1: 앞 달에 그 이름이 없으면 previous = null, 그 달에 없으면 null(부르는 쪽이 상자를 그린다)', () => {
    expect(injOneDoctor(PAGE, KIM)?.previous).toBeNull()
    expect(injOneDoctor(PAGE, KIM)?.month.doctors).toEqual([KIM_NOV])
    expect(injOneDoctor(PAGE, LEE)).toBeNull()
    expect(injOneDoctor({ ...PAGE, previous: null }, PARK)?.previous).toBeNull()
  })

  it('AC-2722.3 · AC-2723.2: fees가 null(옛 도우미)이면 null, cohort가 없는 장(옛 저장본)이면 cohort 열쇠도 없다, 신환 행방에 그 이름이 없으면 []', () => {
    const one = injOneDoctor({ month: NOV, previous: OCT, fates: [FATES[0]!], fees: null }, PARK)
    expect(one?.fees).toBeNull()
    expect(one?.fates).toEqual([])
    expect(one).not.toHaveProperty('cohort')
  })

  it('AC-2722.1: 같은 이름 줄이 둘이면(진료의 코드 둘 · 이름표 하나) 둘 다 남기고 합은 두 줄 total 합 — once는 둘 다 있을 때만 더한다', () => {
    const second = row(PARK, c(3, 2, 1, 20, 10, 500_000, 1))
    const twice = { ...PAGE, month: month([PARK_NOV, KIM_NOV, second], NOV.total) }
    expect(injOneDoctor(twice, PARK)?.month).toEqual({ ...NOV, doctors: [PARK_NOV, second], total: c(11, 12, 7, 120, 60, 4_500_000, 3) })
    const old = row(PARK, c(3, 2, 1, 20, 10, 500_000))
    const mixed = { ...PAGE, month: month([PARK_NOV, KIM_NOV, old], NOV.total) }
    expect(injOneDoctor(mixed, PARK)?.month.total).toEqual(c(11, 12, 7, 120, 60, 4_500_000))
    expect(injOneDoctor(mixed, PARK)?.month.total).not.toHaveProperty('once')
  })

  it('AC-2722.1: 한 줄이면 그 줄 total에 once가 없을 때(옛 저장본) 합에도 once가 없다 · 받은 장은 바꾸지 않는다', () => {
    const old = row(PARK, c(8, 10, 6, 100, 50, 4_000_000))
    const page: InjWeekPage = { ...PAGE, month: month([KIM_NOV, old], NOV.total) }
    const before = structuredClone(page)
    expect(injOneDoctor(page, PARK)?.month.total).toEqual(c(8, 10, 6, 100, 50, 4_000_000))
    expect(page).toEqual(before)
  })
})

// ── doctor-skip: 원장님 한 분 빼고 보기(spec doctor-skip REQ-2732, design.md §1 'injDoctor.ts') ──
describe('injSkipDoctor — 그 원장님만 뺀 장', () => {
  it('AC-2732.1 · AC-2732.2: 그 달은 X 아닌 줄만(합 = 나머지 줄 합), 앞 달도 같은 방법, 신환 행방 · 치료한 날 진료비는 X 아닌 줄만, 신환 따라가기는 X 칸만 빼고 병원 전체 그대로', () => {
    // 앞 달 10월에는 김하늘이 없다 — 앞 달도 줄 합으로 센다. 진료일수만 줄 합(9 + 7 = 16)과 병원 칸 진료일수(11) 가운데 작은 값(같은 날 겹쳐 세지 않게)
    expect(injSkipDoctor(PAGE, [KIM])).toEqual({
      month: { ...NOV, doctors: [PARK_NOV], total: PARK_NOV.total },
      previous: { ...OCT, doctors: [PARK_OCT, LEE_OCT], total: c(11, 13, 7, 150, 70, 5_000_000, 1) },
      fates: [FATES[1]],
      fees: [FEES[1]],
      cohort: { ...COHORT, doctors: [COHORT.doctors[1]], total: COHORT.total },
    })
  })

  it('AC-2732.1: 원장님 셋에서 가운데 한 분을 빼면 나머지 둘(줄 차례 그대로), 앞 달 나머지 = X 아닌 줄들', () => {
    const lee = row(LEE, c(4, 5, 2, 50, 20, 1_000_000, 1))
    const three: InjWeekPage = { ...PAGE, month: month([KIM_NOV, PARK_NOV, lee], c(14, 45, 28, 450, 270, 14_000_000, 8)) }
    const skip = injSkipDoctor(three, [PARK])
    expect(skip?.month).toEqual({ ...three.month, doctors: [KIM_NOV, lee], total: c(14, 35, 22, 350, 220, 10_000_000, 6) })
    expect(skip?.previous).toEqual({ ...OCT, doctors: [LEE_OCT], total: LEE_OCT.total })
    expect(skip?.fates).toEqual([FATES[0]])
    expect(skip?.fees).toEqual([FEES[0]])
    expect(skip?.cohort).toEqual({ ...COHORT, doctors: [COHORT.doctors[0]], total: COHORT.total })
  })

  it('AC-2732.1: 앞 달에 나머지 원장님이 없으면 previous = null, 앞 달이 없으면 null', () => {
    const onlyPark: InjWeekMonth = { ...OCT, doctors: [PARK_OCT], total: PARK_OCT.total }
    expect(injSkipDoctor({ ...PAGE, previous: onlyPark }, [PARK])?.previous).toBeNull()
    expect(injSkipDoctor({ ...PAGE, previous: null }, [KIM])?.previous).toBeNull()
  })

  it('AC-2732.3: 그 달에 X가 없으면 받은 장 그대로(앞 달에 X가 있어도 — 숫자가 전체 보기와 같다)', () => {
    expect(injSkipDoctor(PAGE, [LEE])).toBe(PAGE)
    expect(injSkipDoctor(PAGE, ['없는 원장'])).toBe(PAGE)
  })

  it('AC-2732.1: 그 달 원장님이 X뿐이면 null(부르는 쪽이 종이 대신 상자를 그린다)', () => {
    const lone: InjWeekPage = { ...PAGE, month: month([PARK_NOV], PARK_NOV.total) }
    expect(injSkipDoctor(lone, [PARK])).toBeNull()
    const twice: InjWeekPage = { ...PAGE, month: month([PARK_NOV, row(PARK, c(1, 1, 1, 1, 1, 1, 1))], NOV.total) }
    expect(injSkipDoctor(twice, [PARK])).toBeNull()
  })

  it('AC-2732.1: 같은 이름 줄이 둘이면(진료의 코드 둘 · 이름표 하나) 둘 다 뺀다 · 나머지 합의 once는 모두 있을 때만 더한다', () => {
    const second = row(KIM, c(3, 2, 1, 20, 10, 500_000, 1))
    const twice: InjWeekPage = { ...PAGE, month: month([KIM_NOV, PARK_NOV, second], NOV.total) }
    expect(injSkipDoctor(twice, [KIM])?.month).toEqual({ ...NOV, doctors: [PARK_NOV], total: PARK_NOV.total })
    const old = row(LEE, c(3, 2, 1, 20, 10, 500_000))
    const mixed: InjWeekPage = { ...PAGE, month: month([KIM_NOV, PARK_NOV, old], NOV.total) }
    expect(injSkipDoctor(mixed, [KIM])?.month.total).toEqual(c(11, 12, 7, 120, 60, 4_500_000))
    expect(injSkipDoctor(mixed, [KIM])?.month.total).not.toHaveProperty('once')
  })

  it('AC-2732.1 · AC-2732.2: fees가 null(옛 도우미)이면 null, cohort가 없는 장(옛 저장본)이면 cohort 열쇠도 없다 · 받은 장은 바꾸지 않는다', () => {
    const page: InjWeekPage = { month: NOV, previous: OCT, fates: [FATES[0]!], fees: null }
    const before = structuredClone(page)
    const skip = injSkipDoctor(page, [KIM])
    expect(skip?.fees).toBeNull()
    expect(skip?.fates).toEqual([])
    expect(skip).not.toHaveProperty('cohort')
    expect(page).toEqual(before)
  })
})

// ── doctor-check: 뺀 이름 여럿(spec doctor-check AC-2742.4, design.md §1 'injDoctor.ts') ──
describe('injSkipDoctor — 뺀 이름 여럿', () => {
  const CHOI = '최바람 원장'
  const LEE_NOV = row(LEE, c(4, 5, 2, 50, 20, 1_000_000, 1))
  const CHOI_NOV = row(CHOI, c(3, 2, 1, 20, 10, 500_000, 1))
  // 원장님 넷인 11월. 병원 칸 진료일수 12(같은 날 여러 원장님 — 줄 합보다 작다)
  const FOUR: InjWeekPage = { ...PAGE, month: month([KIM_NOV, PARK_NOV, LEE_NOV, CHOI_NOV], c(12, 47, 29, 470, 280, 14_500_000, 9)) }

  it('AC-2742.4: 이름 둘을 빼면 남은 줄만(차례 그대로) — 합 = 남은 줄 합, 진료일수는 줄 합(14)과 병원 진료일수(12) 가운데 작은 값, 앞 달 · 신환 행방 · 진료비 · 신환 따라가기도 둘 다 뺀다', () => {
    expect(injSkipDoctor(FOUR, [PARK, CHOI])).toEqual({
      month: { ...FOUR.month, doctors: [KIM_NOV, LEE_NOV], total: c(12, 35, 22, 350, 220, 10_000_000, 6) },
      previous: { ...OCT, doctors: [LEE_OCT], total: LEE_OCT.total },
      fates: [FATES[0]],
      fees: [FEES[0]],
      cohort: { ...COHORT, doctors: [COHORT.doctors[0]], total: COHORT.total },
    })
  })

  it('AC-2742.4: 이름 차례는 결과에 상관없다 · 앞 달 원장님이 모두 뺀 이름이면 previous = null · 받은 장은 바꾸지 않는다', () => {
    const before = structuredClone(FOUR)
    expect(injSkipDoctor(FOUR, [CHOI, PARK])).toEqual(injSkipDoctor(FOUR, [PARK, CHOI]))
    const skip = injSkipDoctor(FOUR, [PARK, LEE])
    expect(skip?.month.doctors).toEqual([KIM_NOV, CHOI_NOV])
    expect(skip?.month.total).toEqual(c(12, 32, 21, 320, 210, 9_500_000, 6))
    expect(skip?.previous).toBeNull()
    expect(FOUR).toEqual(before)
  })

  it('AC-2742.4: 그 달에 없는 이름은 상관없다(앞 달에서도 빼지 않음) — 하나도 없으면(또는 빈 목록이면) 받은 장 그대로, 일부만 있으면 있는 이름만 뺀 장', () => {
    expect(injSkipDoctor(PAGE, [LEE, '없는 원장'])).toBe(PAGE)
    expect(injSkipDoctor(PAGE, [])).toBe(PAGE)
    expect(injSkipDoctor(PAGE, [LEE, KIM])).toEqual(injSkipDoctor(PAGE, [KIM]))
  })

  it('AC-2742.4: 그 달 원장님이 모두 뺀 이름이면 null(부르는 쪽이 종이 대신 상자를 그린다)', () => {
    expect(injSkipDoctor(PAGE, [KIM, PARK])).toBeNull()
    expect(injSkipDoctor(PAGE, [PARK, LEE, KIM])).toBeNull()
    expect(injSkipDoctor(FOUR, [KIM, PARK, LEE, CHOI])).toBeNull()
  })
})
