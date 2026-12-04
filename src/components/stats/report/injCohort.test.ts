import { describe, expect, it } from 'vitest'
import type { InjCell, InjCohort, InjCohortCell, InjWeekMonth, InjWeekPage } from '@/types/injWeek'
import { injCohort, type InjCohortTd } from './injCohort'
import { injColorOf, injPaper, type InjPaperContext } from './injWeekText'

// 신환 따라가기 보기 (spec treat-cohort REQ-2574, design.md §6 'injCohort.ts'). 이름·숫자는 모두 시험 안에서 지은 가짜다.
// 2026년 11월: 그 달 원장님 김하늘 · 박바다 · 이구름(이구름은 신환 0 — cohort.doctors에 없음), 고른 묶음 block
// 따라가는 기간은 다음 달 말일까지(11월 신환 → 12월 31일, 12월 신환 → 다음 해 1월 31일)

const ZERO_CELL: InjCell = { days: 0, fresh: 0, freshInj: 0, again: 0, againInj: 0, amount: 0 }
const doc = (name: string) => ({ name, weeks: [], total: ZERO_CELL })
const month = (names: readonly string[], over: Partial<InjWeekMonth> = {}): InjWeekMonth => ({
  month: '2026-11',
  from: '2026-11-01',
  to: '2026-11-30',
  last: '2026-11-30',
  weeks: [],
  doctors: names.map(doc),
  total: ZERO_CELL,
  ...over,
})
// grpSpan을 주지 않으면 그 열쇠가 없는 칸(cohort-revisit 전 옛 저장본)
const cc = (
  fresh: number,
  back: number,
  visits: number,
  grpVisits: number,
  grpFresh: number,
  grpFirst: number,
  span: number,
  grpSpan?: number,
): InjCohortCell => ({
  fresh,
  back,
  visits,
  grpVisits,
  grpFresh,
  grpFirst,
  span,
  ...(grpSpan === undefined ? {} : { grpSpan }),
})

const KIM = '김하늘 원장'
const PARK = '박바다 원장'
const LEE = '이구름 원장'

// 명세 AC-2584.2의 예 칸(보기는 칸 사이 관계를 검사하지 않는다 — 글 꼴만 본다)
const EXAMPLE = cc(84, 61, 402, 190, 63, 57, 2958, 1537)
const PARK_CELL = cc(10, 4, 18, 3, 2, 1, 40, 5)
const TOTAL = cc(94, 65, 420, 193, 65, 58, 2998, 1542)

const NOV = month([KIM, PARK, LEE])
// Worker 차례와 달라도 줄은 그 달 원장님 차례를 따른다. 다음 달 말일(12월 31일)까지 다 센 장
const COHORT: InjCohort = {
  to: '2026-12-31',
  last: '2026-12-31',
  doctors: [
    { name: PARK, cell: PARK_CELL },
    { name: KIM, cell: EXAMPLE },
  ],
  total: TOTAL,
}
const page = (m: InjWeekMonth, cohort?: InjCohort): InjWeekPage => ({
  month: m,
  previous: null,
  fates: [],
  fees: null,
  ...(cohort === undefined ? {} : { cohort }),
})
const BASE = page(NOV, COHORT)
const CTX: InjPaperContext = { hospitalName: '샘플정형외과', groupName: 'block', loadedOn: '2026-12-01', note: '' }

const td = (text: string, sub?: string, bar?: number): InjCohortTd => ({
  text,
  ...(sub === undefined ? {} : { sub }),
  ...(bar === undefined ? {} : { bar }),
})
// 칸 일곱 차례(AC-2594.1 — cohort-revisit 칸에서 평균 재 g 간격 뺌): 신환 · 첫날 g · 다시 온 신환 · 재진 횟수 · 재진 중 g · 평균 재진 간격 · g 전환율
const TURN = 6
const ZERO_ROW: InjCohortTd[] = [td('0명'), td('0명'), td('0명'), td('0번'), td('0번'), td('–'), td('0명')]
const NO_ONE = cc(0, 0, 0, 0, 0, 0, 0)
const blank = (to: string, last: string): InjCohort => ({ to, last, doctors: [], total: NO_ONE })

const NOTE_BLOCK =
  "신환 = 11월에 비트 신환 표시로 처음 온 환자(한 사람은 한 번), 원장님 = 그 첫날의 원장님 · 첫날 'block' = 첫날 'block' 묶음을 받은 신환 · 재진 횟수 = 첫날 뒤 12월 31일까지 다시 온 날(하루 여러 번 접수해도 1번) · 재진 중 'block' = 그중 'block' 묶음 처방을 받은 날 · 평균 재진 간격 = 다시 온 날 사이 날수의 평균 · 'block' 전환율 = 그 기간에 'block' 묶음을 한 번이라도 받은 신환 ÷ 신환(첫날 = 첫날 받음, 나중 = 첫날엔 안 받고 나중에 받음)"

describe('injCohort 머리 띠 (AC-2574.1)', () => {
  it('AC-2574.1: 제목 = {YYYY}년 {M}월 신환 따라가기 · 꼬리표 넷 = 병원 · 기간(그 달 1일 ~ 다음 달 말일) · 원장님 n명 · 치료 묶음: {g} · 오른쪽 두 줄', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.band.title).toBe('2026년 11월 신환 따라가기')
    expect(view.band.chips).toEqual(['샘플정형외과', '2026.11.01 ~ 2026.12.31', '원장님 3명', '치료 묶음: block'])
    expect(view.band.right).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-01 불러옴'])
  })

  it('AC-2574.1: 원장님 n명 = 그 달 원장님 줄 수(신환이 없는 원장님도 셈, 통합 글 없음)', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.band.chips[2]).toBe(`원장님 ${NOV.doctors.length}명`)
    const one = injCohort(page(month([KIM]), { ...COHORT, doctors: [{ name: KIM, cell: EXAMPLE }], total: EXAMPLE }), CTX, 'clinic')
    expect(one.band.chips[2]).toBe('원장님 1명')
  })

  it('AC-2574.1: 집계 중(그 달 안)이면 기간 글 뒤에 ({m}월 {d}일까지) · 오른쪽 두 줄은 1장 머리 띠와 같다(저장본)', () => {
    const partialMonth = month([KIM, PARK, LEE], { to: '2026-11-14' })
    const partial = page(partialMonth, { ...COHORT, to: '2026-11-14' })
    const saved: InjPaperContext = { ...CTX, savedAt: '2026-12-02 09:30' }
    const view = injCohort(partial, saved, 'admin')
    const first = injPaper(partial, saved).band
    expect(view.band.chips[1]).toBe('2026.11.01 ~ 2026.12.31 (11월 14일까지)')
    expect(view.band.right).toEqual(['통계 보고서 · 비트 숫자로 저절로 계산', '2026-12-02 09:30 저장'])
    expect(view.band.right).toEqual(first.right)
  })

  it('AC-2574.1: 그 달은 다 불러오고 다음 달 일부만 센 장 — 기간 글 뒤에 (12월 14일까지)', () => {
    const view = injCohort(page(NOV, { ...COHORT, to: '2026-12-14' }), CTX, 'clinic')
    expect(view.band.chips[1]).toBe('2026.11.01 ~ 2026.12.31 (12월 14일까지)')
  })

  it('AC-2574.1: 다음 달 말일까지 다 셌으면 집계 중 글 없음', () => {
    expect(injCohort(BASE, CTX, 'clinic').band.chips[1]).toBe('2026.11.01 ~ 2026.12.31')
  })

  it('AC-2574.1: cohort가 없으면 기간 끝은 다음 달 말일을 셈하고 집계 중 글은 없다(그 달을 덜 불러왔어도)', () => {
    const view = injCohort(page(month([KIM, PARK, LEE], { to: '2026-11-14' })), CTX, 'admin')
    expect(view.band.chips[1]).toBe('2026.11.01 ~ 2026.12.31')
    expect(injCohort(page(NOV), CTX, 'clinic').band.chips[1]).toBe('2026.11.01 ~ 2026.12.31')
  })

  it('AC-2574.1: 12월 신환은 다음 해 1월 31일까지(cohort 있음 · 없음 모두)', () => {
    const dec = month([KIM], { month: '2026-12', from: '2026-12-01', to: '2026-12-31', last: '2026-12-31' })
    const done = injCohort(page(dec, blank('2027-01-31', '2027-01-31')), CTX, 'clinic')
    expect(done.band.title).toBe('2026년 12월 신환 따라가기')
    expect(done.band.chips[1]).toBe('2026.12.01 ~ 2027.01.31')
    expect(injCohort(page(dec, blank('2027-01-09', '2027-01-31')), CTX, 'clinic').band.chips[1]).toBe('2026.12.01 ~ 2027.01.31 (1월 9일까지)')
    expect(injCohort(page(dec), CTX, 'clinic').band.chips[1]).toBe('2026.12.01 ~ 2027.01.31')
  })

  it('AC-2574.1: 달 숫자는 앞 0 없이(2027-01 → 2027년 1월) · 다음 달 말일은 그 해 2월 말일', () => {
    const jan = month([KIM], { month: '2027-01', from: '2027-01-01', to: '2027-01-31', last: '2027-01-31' })
    const view = injCohort(page(jan, blank('2027-02-28', '2027-02-28')), CTX, 'clinic')
    expect(view.band.title).toBe('2027년 1월 신환 따라가기')
    expect(view.band.chips[1]).toBe('2027.01.01 ~ 2027.02.28')
    // cohort가 없으면 셈한다 — 2028년은 윤년이라 2월 29일
    const leap = month([KIM], { month: '2028-01', from: '2028-01-01', to: '2028-01-31', last: '2028-01-31' })
    expect(injCohort(page(leap), CTX, 'clinic').band.chips[1]).toBe('2028.01.01 ~ 2028.02.29')
  })
})

describe('injCohort 절 제목 · 작은 글 · 칸 이름 (AC-2574.2)', () => {
  it('AC-2574.2 · AC-2584.1 · AC-2594.1: 절 제목 = 신환 따라가기 · 작은 글 · 칸 이름 여덟', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.title).toBe('신환 따라가기')
    expect(view.sub).toBe("11월 신환이 12월 31일까지 몇 번 다시 왔고, 그중 'block' 묶음은 몇 번인지")
    expect(view.columns).toEqual([
      '원장님',
      '신환',
      "첫날 'block'",
      '다시 온 신환',
      '재진 횟수',
      "재진 중 'block'",
      '평균 재진 간격',
      "'block' 전환율",
    ])
  })

  it('AC-2574.2 · AC-2594.1: 묶음 이름 · 달 숫자 · 다음 달 말일이 바뀌면 작은 글 · 칸 이름도 바뀐다(집계 중이어도 다음 달 말일)', () => {
    const feb = month([KIM], { month: '2027-02', from: '2027-02-01', to: '2027-02-10', last: '2027-02-28' })
    const view = injCohort(page(feb, blank('2027-02-10', '2027-03-31')), { ...CTX, groupName: '도수' }, 'clinic')
    expect(view.sub).toBe("2월 신환이 3월 31일까지 몇 번 다시 왔고, 그중 '도수' 묶음은 몇 번인지")
    expect(view.columns[2]).toBe("첫날 '도수'")
    expect(view.columns[5]).toBe("재진 중 '도수'")
    expect(view.columns[7]).toBe("'도수' 전환율")
    expect(view.columns).toHaveLength(8)
  })

  it('AC-2574.2: 12월 신환 → 1월 31일까지(N = 1, 다음 해)', () => {
    const dec = month([KIM], { month: '2026-12', from: '2026-12-01', to: '2026-12-31', last: '2026-12-31' })
    const want = "12월 신환이 1월 31일까지 몇 번 다시 왔고, 그중 'block' 묶음은 몇 번인지"
    expect(injCohort(page(dec, blank('2027-01-09', '2027-01-31')), CTX, 'clinic').sub).toBe(want)
    expect(injCohort(page(dec), CTX, 'admin').sub).toBe(want)
  })

  it('AC-2574.2: cohort가 없으면 다음 달 말일을 셈한다(4월 → 5월 31일, 윤년 1월 → 2월 29일)', () => {
    const apr = month([KIM], { month: '2027-04', from: '2027-04-01', to: '2027-04-12', last: '2027-04-30' })
    expect(injCohort(page(apr), CTX, 'clinic').sub).toBe("4월 신환이 5월 31일까지 몇 번 다시 왔고, 그중 'block' 묶음은 몇 번인지")
    const leap = month([KIM], { month: '2028-01', from: '2028-01-01', to: '2028-01-31', last: '2028-01-31' })
    expect(injCohort(page(leap), CTX, 'clinic').sub).toBe("1월 신환이 2월 29일까지 몇 번 다시 왔고, 그중 'block' 묶음은 몇 번인지")
  })
})

describe('injCohort 줄 (AC-2574.3)', () => {
  it('AC-2574.3: 줄 = 그 달 원장님 차례마다 하나 + 마지막 굵은 병원 전체(Worker 차례와 상관없음)', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows.map((r) => r.name)).toEqual([KIM, PARK, LEE, '병원 전체'])
    expect(view.rows.map((r) => r.total)).toEqual([false, false, false, true])
    for (const row of view.rows) expect(row.cells).toHaveLength(7)
  })

  it('AC-2574.3: 색 = injColorOf(그 달, 이름) — 1장 원장님 표와 같은 색 · 병원 전체 = 원장님 줄 수', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows.slice(0, 3).map((r) => r.color)).toEqual([KIM, PARK, LEE].map((name) => injColorOf(NOV, name)))
    expect(view.rows.slice(0, 3).map((r) => r.color)).toEqual(injPaper(BASE, CTX).rooms.map((room) => room.color))
    expect(view.rows.at(-1)?.color).toBe(3)
  })

  it('AC-2574.3 · AC-2594.1: 칸 = cohort.doctors의 같은 이름 칸, 없는 원장님은 모두 0인 칸 · 병원 전체 = cohort.total', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows).toEqual([
      {
        name: KIM,
        color: 0,
        total: false,
        cells: [
          td('84명'),
          td('57명 (67.9%)'),
          td('61명 (72.6%)'),
          td('318번'),
          td('133번 (41.8%)'),
          td('9.3일'),
          td('63명 (75.0%)', '첫날 57 · 나중 6', 63 / 84),
        ],
      },
      {
        name: PARK,
        color: 1,
        total: false,
        cells: [
          td('10명'),
          td('1명 (10.0%)'),
          td('4명 (40.0%)'),
          td('8번'),
          td('2번 (25.0%)'),
          td('5.0일'),
          td('2명 (20.0%)', '첫날 1 · 나중 1', 0.2),
        ],
      },
      { name: LEE, color: 2, total: false, cells: ZERO_ROW },
      {
        name: '병원 전체',
        color: 3,
        total: true,
        cells: [
          td('94명'),
          td('58명 (61.7%)'),
          td('65명 (69.1%)'),
          td('326번'),
          td('135번 (41.4%)'),
          td('9.2일'),
          td('65명 (69.1%)', '첫날 58 · 나중 7', 65 / 94),
        ],
      },
    ])
  })

  it('AC-2574.3: 그 달 원장님 줄에 같은 이름이 둘이면(진료의 코드 둘 · 이름표 하나) 처음 나온 자리에 한 줄만 — 칸이 두 번 나오지 않는다', () => {
    const twice = month([KIM, PARK, KIM])
    const view = injCohort(page(twice, COHORT), CTX, 'clinic')
    expect(view.rows.map((r) => r.name)).toEqual([KIM, PARK, '병원 전체'])
    expect(view.rows.map((r) => r.color)).toEqual([injColorOf(twice, KIM), injColorOf(twice, PARK), 2])
    expect(view.rows.map((r) => r.color)).toEqual([0, 1, 2])
    expect(view.rows.filter((r) => r.cells[0]?.text === '84명')).toHaveLength(1)
    // 꼬리표 원장님 수는 1장 머리 띠처럼 그 달 원장님 줄 수 그대로
    expect(view.band.chips[2]).toBe('원장님 3명')
  })

  it('AC-2574.3: 신환이 아무도 없는 달 — 원장님 줄은 모두 0인 칸, 병원 전체도 0', () => {
    const empty = injCohort(page(NOV, blank('2026-12-31', '2026-12-31')), CTX, 'clinic')
    expect(empty.rows.map((r) => r.name)).toEqual([KIM, PARK, LEE, '병원 전체'])
    for (const row of empty.rows) expect(row.cells).toEqual(ZERO_ROW)
  })
})

describe('injCohort 큰 표 칸 글 (AC-2594.1 — cohort-revisit AC-2584.2·2584.3에서 평균 재 g 간격 칸만 뺌)', () => {
  const cellsOf = (cell: InjCohortCell) =>
    injCohort(page(month([KIM]), { to: '2026-12-31', last: '2026-12-31', doctors: [{ name: KIM, cell }], total: cell }), CTX, 'clinic').rows[0]?.cells

  it('AC-2594.1: 명세 예 — 84명 · 57명 (67.9%) · 61명 (72.6%) · 318번 · 133번 (41.8%) · 9.3일 · 63명 (75.0%) / 첫날 57 · 나중 6', () => {
    expect(cellsOf(EXAMPLE)).toEqual([
      td('84명'),
      td('57명 (67.9%)'),
      td('61명 (72.6%)'),
      td('318번'),
      td('133번 (41.8%)'),
      td('9.3일'),
      td('63명 (75.0%)', '첫날 57 · 나중 6', 63 / 84),
    ])
  })

  it('AC-2594.1: 재진 횟수 = visits − fresh · 재진 중 g = grpVisits − grpFirst(율 분모 = 재진 횟수) · 평균 재진 간격 = span ÷ 재진 · 평균 재 g 간격 칸은 없다', () => {
    // 신환 10 · 내원 30 → 재진 20번, 묶음 날 14 중 첫날 4 → 재진 중 10번 (50.0%), grpSpan 40 ÷ 8 = 5.0일은 그리지 않는다
    const cells = cellsOf(cc(10, 7, 30, 14, 6, 4, 150, 40))
    expect(cells?.[3]).toEqual(td('20번'))
    expect(cells?.[4]).toEqual(td('10번 (50.0%)'))
    expect(cells?.[5]).toEqual(td('7.5일'))
    expect(cells).toHaveLength(7)
    expect(cells?.some((c) => c.text === '5.0일')).toBe(false)
  })

  it('AC-2594.1: 수는 천 단위 쉼표(둘째 줄 수 포함), 평균·%는 소수 한 자리', () => {
    expect(cellsOf(cc(1234, 1000, 12345, 2345, 1100, 1000, 30000, 5000))).toEqual([
      td('1,234명'),
      td('1,000명 (81.0%)'),
      td('1,000명 (81.0%)'),
      td('11,111번'),
      td('1,345번 (12.1%)'),
      td('2.7일'),
      td('1,100명 (89.1%)', '첫날 1,000 · 나중 100', 1100 / 1234),
    ])
  })

  it('AC-2594.1: 신환 0이면 명 칸 셋은 괄호 없이 0명, 재진 중은 괄호 없이 0번, 평균 재진 간격 –, 전환율 칸은 둘째 줄·막대 없음', () => {
    const cells = cellsOf(cc(0, 0, 0, 0, 0, 0, 0, 0))
    expect(cells).toEqual(ZERO_ROW)
    expect(cells?.[TURN]).not.toHaveProperty('sub')
    expect(cells?.[TURN]).not.toHaveProperty('bar')
  })

  it('AC-2594.1: 다시 온 신환이 없으면(visits = fresh) 재진 중 g는 괄호 없이 · 평균 재진 간격 –', () => {
    expect(cellsOf(cc(5, 0, 5, 2, 2, 2, 0, 0))).toEqual([
      td('5명'),
      td('2명 (40.0%)'),
      td('0명 (0.0%)'),
      td('0번'),
      td('0번'),
      td('–'),
      td('2명 (40.0%)', '첫날 2 · 나중 0', 0.4),
    ])
  })

  it('AC-2594.1: 칸에 grpSpan이 없어도(옛 저장본) 큰 표 칸 글은 같다', () => {
    expect(cellsOf(cc(84, 61, 402, 190, 63, 57, 2958))).toEqual(cellsOf(EXAMPLE))
  })

  it('AC-2594.1: 전환율 막대 폭 = grpFresh ÷ fresh(0~1) — 아무도 안 받았으면 0, 모두 받았으면 1 · 병원 전체 줄에도 있다', () => {
    expect(cellsOf(cc(4, 1, 5, 0, 0, 0, 3, 0))?.[TURN]).toEqual(td('0명 (0.0%)', '첫날 0 · 나중 0', 0))
    expect(cellsOf(cc(4, 1, 6, 5, 4, 3, 7, 1))?.[TURN]).toEqual(td('4명 (100.0%)', '첫날 3 · 나중 1', 1))
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows.at(-1)?.cells[TURN]?.bar).toBe(65 / 94)
    expect(view.rows[2]?.cells[TURN]).not.toHaveProperty('bar')
  })
})

describe('injCohort 집계 중 · 표 아래 글 (AC-2574.5)', () => {
  it('AC-2574.5: 집계 중(cohort.to < cohort.last)이면 partial = {m}월 {d}일까지 센 숫자예요. {N}월이 끝나면 굳어요.(그 달 안)', () => {
    const partial = page(month([KIM, PARK, LEE], { to: '2026-11-14' }), { ...COHORT, to: '2026-11-14' })
    expect(injCohort(partial, CTX, 'clinic').partial).toBe('11월 14일까지 센 숫자예요. 12월이 끝나면 굳어요.')
    const early = page(month([KIM], { month: '2027-03', from: '2027-03-01', to: '2027-03-05', last: '2027-03-31' }), blank('2027-03-05', '2027-04-30'))
    expect(injCohort(early, CTX, 'clinic').partial).toBe('3월 5일까지 센 숫자예요. 4월이 끝나면 굳어요.')
  })

  it('AC-2574.5: 그 달은 다 불러오고 다음 달 일부만 센 장 — m·d = to의 달·날(11월 장, to 12-14)', () => {
    expect(injCohort(page(NOV, { ...COHORT, to: '2026-12-14' }), CTX, 'clinic').partial).toBe('12월 14일까지 센 숫자예요. 12월이 끝나면 굳어요.')
    // 그 달 말일까지만 센 장도 아직 집계 중
    expect(injCohort(page(NOV, { ...COHORT, to: '2026-11-30' }), CTX, 'clinic').partial).toBe('11월 30일까지 센 숫자예요. 12월이 끝나면 굳어요.')
  })

  it('AC-2574.5: 12월 장 → 1월이 끝나면 굳어요', () => {
    const dec = month([KIM], { month: '2026-12', from: '2026-12-01', to: '2026-12-31', last: '2026-12-31' })
    expect(injCohort(page(dec, blank('2027-01-09', '2027-01-31')), CTX, 'clinic').partial).toBe('1월 9일까지 센 숫자예요. 1월이 끝나면 굳어요.')
    const early = month([KIM], { month: '2026-12', from: '2026-12-01', to: '2026-12-20', last: '2026-12-31' })
    expect(injCohort(page(early, blank('2026-12-20', '2027-01-31')), CTX, 'clinic').partial).toBe('12월 20일까지 센 숫자예요. 1월이 끝나면 굳어요.')
    expect(injCohort(page(dec, blank('2027-01-31', '2027-01-31')), CTX, 'clinic').partial).toBeNull()
  })

  it('AC-2574.5: 다음 달 말일까지 센 장이면 partial = null', () => {
    expect(injCohort(BASE, CTX, 'clinic').partial).toBeNull()
  })

  it('AC-2574.5 · AC-2594.2: 표 아래 글(묶음 이름 · 달 · 말일이 든 글 전체, 계산 줄 없음)', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.note).toBe(NOTE_BLOCK)
    expect(view.note.startsWith('계산')).toBe(false)
    expect(view).not.toHaveProperty('foot')
  })

  it('AC-2594.2: 표 아래 글은 묶음 이름 · 달 숫자 · 다음 달 말일({N}월 {last}일)을 따른다', () => {
    const feb = month([KIM], { month: '2027-02', from: '2027-02-01', to: '2027-02-28', last: '2027-02-28' })
    const view = injCohort(page(feb, blank('2027-03-31', '2027-03-31')), { ...CTX, groupName: '도수' }, 'clinic')
    expect(view.note).toBe(NOTE_BLOCK.replaceAll('12월 31일', '3월 31일').replaceAll('11월', '2월').replaceAll("'block'", "'도수'"))
  })

  it('AC-2574.5: 12월 장의 표 아래 글 = 12월 신환 · 첫날부터 1월 31일까지(cohort 있음 · 없음 모두)', () => {
    const dec = month([KIM], { month: '2026-12', from: '2026-12-01', to: '2026-12-31', last: '2026-12-31' })
    const want = NOTE_BLOCK.replaceAll('12월 31일', '1월 31일').replaceAll('11월', '12월')
    expect(want).toContain('신환 = 12월에 비트 신환 표시로')
    expect(want).toContain('첫날 뒤 1월 31일까지 다시 온 날')
    expect(injCohort(page(dec, blank('2027-01-09', '2027-01-31')), CTX, 'clinic').note).toBe(want)
    expect(injCohort(page(dec), CTX, 'clinic').note).toBe(want)
  })
})

describe('injCohort cohort 없는 장 (AC-2574.6)', () => {
  const OLD = page(NOV)

  it('AC-2574.6: 관리자 — missing 제목 · 그 병원 비트 PC 글, 줄 없음, partial null', () => {
    const view = injCohort(OLD, CTX, 'admin')
    expect(view.missing).toEqual({
      title: '이 달은 신환 따라가기 숫자가 아직 없어요',
      text: '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.',
    })
    expect(view.rows).toEqual([])
    expect(view.partial).toBeNull()
  })

  it('AC-2574.6: 그 병원 — 비트 PC 글', () => {
    expect(injCohort(OLD, CTX, 'clinic').missing).toEqual({
      title: '이 달은 신환 따라가기 숫자가 아직 없어요',
      text: '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.',
    })
  })

  it('AC-2574.6: 집계 중 달이어도 cohort가 없으면 partial null · 머리 띠 기간 글에도 집계 중 글 없음', () => {
    const view = injCohort(page(month([KIM, PARK, LEE], { to: '2026-11-14' })), CTX, 'clinic')
    expect(view.partial).toBeNull()
    expect(view.rows).toEqual([])
    expect(view.band.chips[1]).toBe('2026.11.01 ~ 2026.12.31')
  })

  it('AC-2574.6: 머리 띠 · 절 제목 · 작은 글 · 칸 이름 · 표 아래 글은 cohort 있는 장과 같다', () => {
    const missing = injCohort(OLD, CTX, 'admin')
    const ready = injCohort(BASE, CTX, 'admin')
    expect(missing.band).toEqual(ready.band)
    expect(missing.title).toBe(ready.title)
    expect(missing.sub).toBe(ready.sub)
    expect(missing.columns).toEqual(ready.columns)
    expect(missing.note).toBe(NOTE_BLOCK)
  })

  it('AC-2574.6: cohort가 있으면 missing = null(관리자 · 그 병원 모두)', () => {
    expect(injCohort(BASE, CTX, 'admin').missing).toBeNull()
    expect(injCohort(BASE, CTX, 'clinic').missing).toBeNull()
  })
})

// ── cohort-repeat: 작은 표 '첫날 g 받은 신환 — 다시 g 하러 왔나'(AC-2594.3~2594.5) ──
const withRepeat = (c: InjCohortCell, firstBack: number, firstRepeat: number, firstGap: number): InjCohortCell => ({ ...c, firstBack, firstRepeat, firstGap })
const KIM_R = withRepeat(EXAMPLE, 31, 84, 410)
const PARK_R = withRepeat(PARK_CELL, 1, 1, 7)
const TOTAL_R = withRepeat(TOTAL, 32, 85, 417)
const COHORT_R: InjCohort = {
  ...COHORT,
  doctors: [
    { name: PARK, cell: PARK_R },
    { name: KIM, cell: KIM_R },
  ],
  total: TOTAL_R,
}
const REPEAT_NOTE =
  "첫날 'block' 신환 = 첫날 'block' 묶음을 받은 신환 · 다시 'block' 받은 신환 = 그중 첫날 뒤 12월 31일까지 'block' 묶음을 한 번 더 받은 사람 · 다시 받은 'block' = 그 사람들이 첫날 뒤 'block' 묶음을 받은 날 수(하루 여러 번이어도 1번) · 1명 평균 = 다시 받은 'block' ÷ 다시 'block' 받은 신환 · 다음 'block'까지 = 첫날에서 두 번째 'block'까지 날수의 평균"
const REPEAT_ZERO: InjCohortTd[] = [td('0명'), td('0명'), td('0번'), td('–'), td('–')]

describe('injCohort 작은 표 repeat (AC-2594.3)', () => {
  it('AC-2594.3: 제목 · 칸 이름 여섯 · 표 아래 글(묶음 이름 · 다음 달 말일)', () => {
    const repeat = injCohort(page(NOV, COHORT_R), CTX, 'clinic').repeat
    expect(repeat?.title).toBe("첫날 'block' 받은 신환 — 다시 'block' 하러 왔나")
    expect(repeat?.columns).toEqual(['원장님', "첫날 'block' 신환", "다시 'block' 받은 신환", "다시 받은 'block'", '1명 평균', "다음 'block'까지"])
    expect(repeat?.note).toBe(REPEAT_NOTE)
    expect(repeat?.missing).toBeNull()
  })

  it('AC-2594.3: 묶음 이름 · 달이 바뀌면 제목 · 칸 이름 · 표 아래 글도 바뀐다(2월 신환 → 3월 31일, 도수)', () => {
    const feb = month([KIM], { month: '2027-02', from: '2027-02-01', to: '2027-02-28', last: '2027-02-28' })
    const zero = withRepeat(NO_ONE, 0, 0, 0)
    const repeat = injCohort(page(feb, { to: '2027-03-31', last: '2027-03-31', doctors: [], total: zero }), { ...CTX, groupName: '도수' }, 'clinic').repeat
    expect(repeat?.title).toBe("첫날 '도수' 받은 신환 — 다시 '도수' 하러 왔나")
    expect(repeat?.columns[3]).toBe("다시 받은 '도수'")
    expect(repeat?.note).toBe(REPEAT_NOTE.replaceAll('12월 31일', '3월 31일').replaceAll("'block'", "'도수'"))
  })

  it('AC-2594.3: 줄 = 큰 표와 같은 이름 · 색 · 병원 전체(그 달 원장님 차례, 없는 원장님은 모두 0)', () => {
    const view = injCohort(page(NOV, COHORT_R), CTX, 'clinic')
    const rows = view.repeat?.rows ?? []
    expect(rows.map((r) => [r.name, r.color, r.total])).toEqual(view.rows.map((r) => [r.name, r.color, r.total]))
    expect(rows.map((r) => r.name)).toEqual([KIM, PARK, LEE, '병원 전체'])
    expect(rows[2]?.cells).toEqual(REPEAT_ZERO)
  })

  it('AC-2594.3: cohort가 없는 장이면 repeat = null', () => {
    expect(injCohort(page(NOV), CTX, 'admin').repeat).toBeNull()
    expect(injCohort(page(NOV), CTX, 'clinic').repeat).toBeNull()
  })
})

describe('injCohort 작은 표 칸 글 (AC-2594.4)', () => {
  const repeatOf = (cell: InjCohortCell) =>
    injCohort(page(month([KIM]), { to: '2026-12-31', last: '2026-12-31', doctors: [{ name: KIM, cell }], total: cell }), CTX, 'clinic').repeat?.rows[0]?.cells

  it('AC-2594.4: 명세 예 — 57명 · 31명 (54.4%) · 84번 · 2.7번 · 13.2일', () => {
    expect(repeatOf(KIM_R)).toEqual([td('57명'), td('31명 (54.4%)'), td('84번'), td('2.7번'), td('13.2일')])
  })

  it('AC-2594.4: 줄마다 · 병원 전체 칸 글(1명 평균 = 다시 받은 사람 기준)', () => {
    const rows = injCohort(page(NOV, COHORT_R), CTX, 'clinic').repeat?.rows ?? []
    expect(rows.map((r) => r.cells)).toEqual([
      [td('57명'), td('31명 (54.4%)'), td('84번'), td('2.7번'), td('13.2일')],
      [td('1명'), td('1명 (100.0%)'), td('1번'), td('1.0번'), td('7.0일')],
      REPEAT_ZERO,
      [td('58명'), td('32명 (55.2%)'), td('85번'), td('2.7번'), td('13.0일')],
    ])
  })

  it('AC-2594.4: 수는 천 단위 쉼표, 평균·%는 소수 한 자리', () => {
    expect(repeatOf(withRepeat(cc(2000, 1500, 9000, 4000, 1300, 1000, 50000, 20000), 600, 1500, 7200))).toEqual([
      td('1,000명'),
      td('600명 (60.0%)'),
      td('1,500번'),
      td('2.5번'),
      td('12.0일'),
    ])
  })

  it('AC-2594.4: 첫날 g 신환 0이면 둘째 칸은 괄호 없이 0명 · 다시 받은 사람 0이면 평균 둘은 –', () => {
    expect(repeatOf(withRepeat(cc(3, 0, 3, 0, 0, 0, 0, 0), 0, 0, 0))).toEqual(REPEAT_ZERO)
    expect(repeatOf(withRepeat(cc(8, 2, 10, 5, 5, 5, 9, 0), 0, 0, 0))).toEqual([td('5명'), td('0명 (0.0%)'), td('0번'), td('–'), td('–')])
  })
})

describe('injCohort 작은 표 숫자 없음 (AC-2594.5)', () => {
  it('AC-2594.5: 칸에 새 칸 셋이 없으면(이 기능 전 저장본) 줄 없이 missing 글 — 관리자 · 그 병원', () => {
    const admin = injCohort(BASE, CTX, 'admin').repeat
    expect(admin?.rows).toEqual([])
    expect(admin?.missing).toBe('이 표는 숫자가 아직 없어요. 그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.')
    const clinic = injCohort(BASE, CTX, 'clinic').repeat
    expect(clinic?.rows).toEqual([])
    expect(clinic?.missing).toBe('이 표는 숫자가 아직 없어요. 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 저장돼요.')
  })

  it('AC-2594.5: missing이어도 제목 · 칸 이름 · 표 아래 글은 같다 · 큰 표는 그대로 그린다', () => {
    const old = injCohort(BASE, CTX, 'clinic')
    const ready = injCohort(page(NOV, COHORT_R), CTX, 'clinic')
    expect(old.repeat?.title).toBe(ready.repeat?.title)
    expect(old.repeat?.columns).toEqual(ready.repeat?.columns)
    expect(old.repeat?.note).toBe(ready.repeat?.note)
    expect(old.rows).toEqual(ready.rows)
  })
})

// ── doctor-pick: 원장님 한 분만 보기(spec doctor-pick AC-2723.2, design.md §1 'injCohort.ts') ──
describe('injCohort — 원장님 한 분만 보기(ctx.only)', () => {
  const ONLY: InjPaperContext = { ...CTX, only: PARK }

  it("AC-2723.2: 머리 띠 셋째 꼬리표는 {X}만 보기, 큰 표 줄은 X 줄(첫째 색 0) 하나와 '병원 전체'(둘째 색 1, 병원 모든 신환 그대로)", () => {
    const full = injCohort(BASE, CTX, 'clinic')
    const view = injCohort(BASE, ONLY, 'clinic')
    expect(view.band).toEqual({ ...full.band, chips: [full.band.chips[0], full.band.chips[1], '박바다 원장만 보기', '치료 묶음: block'] })
    expect(view.rows).toEqual([
      { ...full.rows[1]!, color: 0 },
      { ...full.rows[3]!, color: 1 },
    ])
    expect(view.rows.map((r) => [r.name, r.cells[0]?.text])).toEqual([
      [PARK, '10명'],
      ['병원 전체', '94명'],
    ])
    expect([view.title, view.sub, view.columns, view.partial, view.note, view.missing]).toEqual([full.title, full.sub, full.columns, full.partial, full.note, full.missing])
  })

  it("AC-2723.2: 작은 표도 X 줄(색 0) 하나와 '병원 전체'(색 1, 병원 칸 그대로)", () => {
    const full = injCohort(page(NOV, COHORT_R), CTX, 'admin').repeat!
    const view = injCohort(page(NOV, COHORT_R), ONLY, 'admin').repeat!
    expect(view.rows).toEqual([
      { ...full.rows[1]!, color: 0 },
      { ...full.rows[3]!, color: 1 },
    ])
    expect([view.title, view.columns, view.note, view.missing]).toEqual([full.title, full.columns, full.note, full.missing])
  })

  it('AC-2723.2: 그 달 신환 따라가기에 X 칸이 없으면 X 줄은 지금처럼 0 — X가 첫째 원장님이어도 색 0', () => {
    const lee = injCohort(page(NOV, COHORT_R), { ...CTX, only: LEE }, 'clinic')
    expect(lee.rows.map((r) => [r.name, r.color, r.total])).toEqual([
      [LEE, 0, false],
      ['병원 전체', 1, true],
    ])
    expect(lee.rows[0]!.cells).toEqual(ZERO_ROW)
    expect(lee.repeat?.rows[0]!.cells).toEqual(REPEAT_ZERO)
    expect(lee.band.chips[2]).toBe('이구름 원장만 보기')
    expect(injCohort(BASE, { ...CTX, only: KIM }, 'clinic').rows.map((r) => [r.name, r.color])).toEqual([
      [KIM, 0],
      ['병원 전체', 1],
    ])
  })

  it('AC-2723.2: 같은 이름 줄이 둘이어도 X 줄은 하나, cohort가 없는 장이면 줄 없이 missing 그대로', () => {
    const twice = injCohort(page(month([KIM, PARK, KIM]), COHORT), { ...CTX, only: KIM }, 'clinic')
    expect(twice.rows.map((r) => [r.name, r.color])).toEqual([
      [KIM, 0],
      ['병원 전체', 1],
    ])
    const old = injCohort(page(NOV), ONLY, 'admin')
    expect(old.rows).toEqual([])
    expect(old.repeat).toBeNull()
    expect(old.missing).toEqual(injCohort(page(NOV), CTX, 'admin').missing)
    expect(old.band.chips[2]).toBe('박바다 원장만 보기')
  })
})

// ── doctor-skip: 원장님 한 분 빼고 보기(spec doctor-skip AC-2732.2 · AC-2732.3, design.md §1 'injRate.ts · injCohort.ts') ──
describe('injCohort — 원장님 한 분 빼고 보기(ctx.skip)', () => {
  const SKIP: InjPaperContext = { ...CTX, skip: [KIM] }

  it("AC-2732.2: 머리 띠 셋째 꼬리표는 {X} 빼고 보기, 큰 표 줄은 X 아닌 원장님 줄(그 달 차례, 색 = 나머지 차례)과 '병원 전체'(병원 모든 신환 그대로, 색 = 나머지 줄 수)", () => {
    const full = injCohort(BASE, CTX, 'clinic')
    const view = injCohort(BASE, SKIP, 'clinic')
    expect(view.band).toEqual({ ...full.band, chips: [full.band.chips[0], full.band.chips[1], '김하늘 원장 빼고 보기', '치료 묶음: block'] })
    expect(view.rows).toEqual([
      { ...full.rows[1]!, color: 0 },
      { ...full.rows[2]!, color: 1 },
      { ...full.rows[3]!, color: 2 },
    ])
    expect(view.rows.map((r) => [r.name, r.cells[0]?.text])).toEqual([
      [PARK, '10명'],
      [LEE, '0명'],
      ['병원 전체', '94명'],
    ])
    expect([view.title, view.sub, view.columns, view.partial, view.note, view.missing]).toEqual([full.title, full.sub, full.columns, full.partial, full.note, full.missing])
  })

  it("AC-2732.2: 작은 표도 X 아닌 원장님 줄(색 = 나머지 차례)과 '병원 전체'(병원 칸 그대로)", () => {
    const full = injCohort(page(NOV, COHORT_R), CTX, 'admin').repeat!
    const view = injCohort(page(NOV, COHORT_R), SKIP, 'admin').repeat!
    expect(view.rows).toEqual([
      { ...full.rows[1]!, color: 0 },
      { ...full.rows[2]!, color: 1 },
      { ...full.rows[3]!, color: 2 },
    ])
    expect([view.title, view.columns, view.note, view.missing]).toEqual([full.title, full.columns, full.note, full.missing])
  })

  it('AC-2732.2: 가운데 원장님을 빼면 첫째 색 0 · 셋째 색 1 · 병원 전체 색 2, 같은 이름 줄이 둘이면 둘 다 빠진다', () => {
    expect(injCohort(BASE, { ...CTX, skip: [PARK] }, 'clinic').rows.map((r) => [r.name, r.color, r.total])).toEqual([
      [KIM, 0, false],
      [LEE, 1, false],
      ['병원 전체', 2, true],
    ])
    const twice = injCohort(page(month([KIM, PARK, KIM]), COHORT), SKIP, 'clinic')
    expect(twice.rows.map((r) => [r.name, r.color])).toEqual([
      [PARK, 0],
      ['병원 전체', 1],
    ])
    expect(twice.rows[1]!.cells).toEqual(injCohort(BASE, CTX, 'clinic').rows[3]!.cells)
  })

  it('AC-2732.3: 그 달에 X가 없으면 두 표 줄 · 숫자 · 색은 전체 보기 그대로이고 셋째 꼬리표만 {X} 빼고 보기', () => {
    const full = injCohort(page(NOV, COHORT_R), CTX, 'clinic')
    const view = injCohort(page(NOV, COHORT_R), { ...CTX, skip: ['최바람 원장'] }, 'clinic')
    expect(view).toEqual({ ...full, band: { ...full.band, chips: [full.band.chips[0], full.band.chips[1], '최바람 원장 빼고 보기', full.band.chips[3]] } })
  })

  it('AC-2732.2: cohort가 없는 장이면 줄 없이 missing 그대로, 꼬리표는 {X} 빼고 보기', () => {
    const old = injCohort(page(NOV), SKIP, 'admin')
    expect(old.rows).toEqual([])
    expect(old.repeat).toBeNull()
    expect(old.missing).toEqual(injCohort(page(NOV), CTX, 'admin').missing)
    expect(old.band.chips[2]).toBe('김하늘 원장 빼고 보기')
  })
})

// ── doctor-check: 뺀 이름 여럿(spec doctor-check AC-2742.4, design.md §1 'injRate.ts · injCohort.ts') ──
describe('injCohort — 뺀 이름 여럿(ctx.skip)', () => {
  const TWO: InjPaperContext = { ...CTX, skip: [KIM, LEE] }

  it("AC-2742.4: 뺀 이름 둘이면 셋째 꼬리표 '{뺀 이름들} 빼고 보기', 큰 표 · 작은 표 줄은 둘 다 뺀 원장님 줄(색 = 남은 차례)과 '병원 전체'(병원 모든 신환 그대로, 색 = 남은 줄 수)", () => {
    const full = injCohort(page(NOV, COHORT_R), CTX, 'clinic')
    const view = injCohort(page(NOV, COHORT_R), TWO, 'clinic')
    expect(view.band).toEqual({ ...full.band, chips: [full.band.chips[0], full.band.chips[1], '김하늘 원장 · 이구름 원장 빼고 보기', full.band.chips[3]] })
    expect(view.rows).toEqual([
      { ...full.rows[1]!, color: 0 },
      { ...full.rows[3]!, color: 1 },
    ])
    expect(view.repeat?.rows).toEqual([
      { ...full.repeat!.rows[1]!, color: 0 },
      { ...full.repeat!.rows[3]!, color: 1 },
    ])
    expect([view.title, view.sub, view.columns, view.partial, view.note, view.missing]).toEqual([full.title, full.sub, full.columns, full.partial, full.note, full.missing])
  })

  it('AC-2742.4: 가운데 · 끝 원장님을 빼면 첫째 색 0, 같은 이름 줄이 둘이면 둘 다 빠진다', () => {
    expect(injCohort(BASE, { ...CTX, skip: [PARK, LEE] }, 'clinic').rows.map((r) => [r.name, r.color, r.total])).toEqual([
      [KIM, 0, false],
      ['병원 전체', 1, true],
    ])
    const twice = injCohort(page(month([KIM, PARK, KIM, LEE]), COHORT), TWO, 'clinic')
    expect(twice.rows.map((r) => [r.name, r.color])).toEqual([
      [PARK, 0],
      ['병원 전체', 1],
    ])
  })

  it("AC-2742.4: 그 달에 뺀 이름이 하나도 없으면 두 표 줄 · 숫자 · 색은 전체 보기 그대로이고 셋째 꼬리표만 '{뺀 이름들} 빼고 보기'", () => {
    const full = injCohort(page(NOV, COHORT_R), CTX, 'clinic')
    const view = injCohort(page(NOV, COHORT_R), { ...CTX, skip: ['최바람 원장', '정없음 원장'] }, 'clinic')
    expect(view).toEqual({ ...full, band: { ...full.band, chips: [full.band.chips[0], full.band.chips[1], '최바람 원장 · 정없음 원장 빼고 보기', full.band.chips[3]] } })
  })
})
