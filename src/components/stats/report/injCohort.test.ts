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
const cc = (fresh: number, back: number, visits: number, grpVisits: number, grpFresh: number, grpFirst: number, span: number): InjCohortCell => ({
  fresh,
  back,
  visits,
  grpVisits,
  grpFresh,
  grpFirst,
  span,
})

const KIM = '김하늘 원장'
const PARK = '박바다 원장'
const LEE = '이구름 원장'

// 명세 AC-2574.4의 예 칸(보기는 칸 사이 관계를 검사하지 않는다 — 글 꼴만 본다)
const EXAMPLE = cc(84, 61, 402, 133, 63, 57, 2957)
const PARK_CELL = cc(10, 4, 18, 3, 2, 1, 40)
const TOTAL = cc(94, 65, 420, 136, 65, 58, 2997)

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
const ZERO_ROW: InjCohortTd[] = [td('0명'), td('0명'), td('0번'), td('–'), td('0번'), td('–'), td('0명'), td('–')]
const NO_ONE = cc(0, 0, 0, 0, 0, 0, 0)
const blank = (to: string, last: string): InjCohort => ({ to, last, doctors: [], total: NO_ONE })

const NOTE_BLOCK =
  "신환 = 11월에 비트 신환 표시로 처음 온 환자(한 사람은 한 번), 원장님 = 그 첫날의 원장님 · 총 내원 = 첫날부터 12월 31일까지 온 날(하루 여러 번 접수해도 1번, 첫날 포함) · 'block' 받은 내원 = 그중 'block' 묶음 처방을 받은 날 · 'block' 전환율 = 그 기간에 'block' 묶음을 한 번이라도 받은 신환 ÷ 신환(첫날 = 첫날 받음, 나중 = 첫날엔 안 받고 나중에 받음) · 평균 F/U 주기 = 다시 온 날 사이 날수의 평균"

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
  it('AC-2574.2: 절 제목 = 신환 따라가기 · 작은 글 · 칸 이름 아홉', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.title).toBe('신환 따라가기')
    expect(view.sub).toBe("11월 신환이 12월 31일까지 몇 번 왔고, 그중 'block' 묶음은 몇 번인지")
    expect(view.columns).toEqual([
      '원장님',
      '신환',
      '다시 온 신환',
      '총 내원',
      '1명 평균',
      "'block' 받은 내원",
      '1명 평균',
      "'block' 전환율",
      '평균 F/U 주기',
    ])
  })

  it('AC-2574.2: 묶음 이름 · 달 숫자 · 다음 달 말일이 바뀌면 작은 글 · 칸 이름도 바뀐다(집계 중이어도 다음 달 말일)', () => {
    const feb = month([KIM], { month: '2027-02', from: '2027-02-01', to: '2027-02-10', last: '2027-02-28' })
    const view = injCohort(page(feb, blank('2027-02-10', '2027-03-31')), { ...CTX, groupName: '도수' }, 'clinic')
    expect(view.sub).toBe("2월 신환이 3월 31일까지 몇 번 왔고, 그중 '도수' 묶음은 몇 번인지")
    expect(view.columns[5]).toBe("'도수' 받은 내원")
    expect(view.columns[7]).toBe("'도수' 전환율")
    expect(view.columns).toHaveLength(9)
  })

  it('AC-2574.2: 12월 신환 → 1월 31일까지(N = 1, 다음 해)', () => {
    const dec = month([KIM], { month: '2026-12', from: '2026-12-01', to: '2026-12-31', last: '2026-12-31' })
    const want = "12월 신환이 1월 31일까지 몇 번 왔고, 그중 'block' 묶음은 몇 번인지"
    expect(injCohort(page(dec, blank('2027-01-09', '2027-01-31')), CTX, 'clinic').sub).toBe(want)
    expect(injCohort(page(dec), CTX, 'admin').sub).toBe(want)
  })

  it('AC-2574.2: cohort가 없으면 다음 달 말일을 셈한다(4월 → 5월 31일, 윤년 1월 → 2월 29일)', () => {
    const apr = month([KIM], { month: '2027-04', from: '2027-04-01', to: '2027-04-12', last: '2027-04-30' })
    expect(injCohort(page(apr), CTX, 'clinic').sub).toBe("4월 신환이 5월 31일까지 몇 번 왔고, 그중 'block' 묶음은 몇 번인지")
    const leap = month([KIM], { month: '2028-01', from: '2028-01-01', to: '2028-01-31', last: '2028-01-31' })
    expect(injCohort(page(leap), CTX, 'clinic').sub).toBe("1월 신환이 2월 29일까지 몇 번 왔고, 그중 'block' 묶음은 몇 번인지")
  })
})

describe('injCohort 줄 (AC-2574.3)', () => {
  it('AC-2574.3: 줄 = 그 달 원장님 차례마다 하나 + 마지막 굵은 병원 전체(Worker 차례와 상관없음)', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows.map((r) => r.name)).toEqual([KIM, PARK, LEE, '병원 전체'])
    expect(view.rows.map((r) => r.total)).toEqual([false, false, false, true])
    for (const row of view.rows) expect(row.cells).toHaveLength(8)
  })

  it('AC-2574.3: 색 = injColorOf(그 달, 이름) — 1장 원장님 표와 같은 색 · 병원 전체 = 원장님 줄 수', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows.slice(0, 3).map((r) => r.color)).toEqual([KIM, PARK, LEE].map((name) => injColorOf(NOV, name)))
    expect(view.rows.slice(0, 3).map((r) => r.color)).toEqual(injPaper(BASE, CTX).rooms.map((room) => room.color))
    expect(view.rows.at(-1)?.color).toBe(3)
  })

  it('AC-2574.3: 칸 = cohort.doctors의 같은 이름 칸, 없는 원장님은 모두 0인 칸 · 병원 전체 = cohort.total', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows).toEqual([
      {
        name: KIM,
        color: 0,
        total: false,
        cells: [
          td('84명'),
          td('61명 (72.6%)'),
          td('402번'),
          td('4.8번'),
          td('133번'),
          td('1.6번'),
          td('63명 (75.0%)', '첫날 57 · 나중 6', 63 / 84),
          td('9.3일'),
        ],
      },
      {
        name: PARK,
        color: 1,
        total: false,
        cells: [
          td('10명'),
          td('4명 (40.0%)'),
          td('18번'),
          td('1.8번'),
          td('3번'),
          td('0.3번'),
          td('2명 (20.0%)', '첫날 1 · 나중 1', 0.2),
          td('5.0일'),
        ],
      },
      { name: LEE, color: 2, total: false, cells: ZERO_ROW },
      {
        name: '병원 전체',
        color: 3,
        total: true,
        cells: [
          td('94명'),
          td('65명 (69.1%)'),
          td('420번'),
          td('4.5번'),
          td('136번'),
          td('1.4번'),
          td('65명 (69.1%)', '첫날 58 · 나중 7', 65 / 94),
          td('9.2일'),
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

describe('injCohort 칸 글 (AC-2574.4)', () => {
  const cellsOf = (cell: InjCohortCell) =>
    injCohort(page(month([KIM]), { to: '2026-12-31', last: '2026-12-31', doctors: [{ name: KIM, cell }], total: cell }), CTX, 'clinic').rows[0]?.cells

  it('AC-2574.4: 명세 예 — 84명 · 61명 (72.6%) · 402번 · 4.8번 · 133번 · 1.6번 · 63명 (75.0%) / 첫날 57 · 나중 6 · 9.3일', () => {
    expect(cellsOf(EXAMPLE)).toEqual([
      td('84명'),
      td('61명 (72.6%)'),
      td('402번'),
      td('4.8번'),
      td('133번'),
      td('1.6번'),
      td('63명 (75.0%)', '첫날 57 · 나중 6', 63 / 84),
      td('9.3일'),
    ])
  })

  it('AC-2574.4: 수는 천 단위 쉼표(둘째 줄 수 포함), 평균·%는 소수 한 자리', () => {
    expect(cellsOf(cc(1234, 1000, 12345, 2345, 1100, 1000, 30000))).toEqual([
      td('1,234명'),
      td('1,000명 (81.0%)'),
      td('12,345번'),
      td('10.0번'),
      td('2,345번'),
      td('1.9번'),
      td('1,100명 (89.1%)', '첫날 1,000 · 나중 100', 1100 / 1234),
      td('2.7일'),
    ])
  })

  it('AC-2574.4: 신환 0이면 두 명 칸은 괄호 없이 0명, 평균 둘은 –, 전환율 칸은 둘째 줄·막대 없음, F/U는 –', () => {
    const cells = cellsOf(cc(0, 0, 0, 0, 0, 0, 0))
    expect(cells).toEqual(ZERO_ROW)
    expect(cells?.[6]).not.toHaveProperty('sub')
    expect(cells?.[6]).not.toHaveProperty('bar')
  })

  it('AC-2574.4: 다시 온 신환이 없으면(visits = fresh) 평균 F/U 주기만 – · 나머지는 글', () => {
    expect(cellsOf(cc(5, 0, 5, 2, 2, 2, 0))).toEqual([
      td('5명'),
      td('0명 (0.0%)'),
      td('5번'),
      td('1.0번'),
      td('2번'),
      td('0.4번'),
      td('2명 (40.0%)', '첫날 2 · 나중 0', 0.4),
      td('–'),
    ])
  })

  it('AC-2574.4: 전환율 막대 폭 = grpFresh ÷ fresh(0~1) — 아무도 안 받았으면 0, 모두 받았으면 1 · 병원 전체 줄에도 있다', () => {
    expect(cellsOf(cc(4, 1, 5, 0, 0, 0, 3))?.[6]).toEqual(td('0명 (0.0%)', '첫날 0 · 나중 0', 0))
    expect(cellsOf(cc(4, 1, 6, 5, 4, 3, 7))?.[6]).toEqual(td('4명 (100.0%)', '첫날 3 · 나중 1', 1))
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.rows.at(-1)?.cells[6]?.bar).toBe(65 / 94)
    expect(view.rows[2]?.cells[6]).not.toHaveProperty('bar')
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

  it('AC-2574.5: 표 아래 글(묶음 이름 · 달 · 말일이 든 글 전체, 계산 줄 없음)', () => {
    const view = injCohort(BASE, CTX, 'clinic')
    expect(view.note).toBe(NOTE_BLOCK)
    expect(view.note.startsWith('계산')).toBe(false)
    expect(view).not.toHaveProperty('foot')
  })

  it('AC-2574.5: 표 아래 글은 묶음 이름 · 달 숫자 · 다음 달 말일({N}월 {last}일)을 따른다', () => {
    const feb = month([KIM], { month: '2027-02', from: '2027-02-01', to: '2027-02-28', last: '2027-02-28' })
    const view = injCohort(page(feb, blank('2027-03-31', '2027-03-31')), { ...CTX, groupName: '도수' }, 'clinic')
    expect(view.note).toBe(NOTE_BLOCK.replaceAll('12월 31일', '3월 31일').replaceAll('11월', '2월').replaceAll("'block'", "'도수'"))
  })

  it('AC-2574.5: 12월 장의 표 아래 글 = 12월 신환 · 첫날부터 1월 31일까지(cohort 있음 · 없음 모두)', () => {
    const dec = month([KIM], { month: '2026-12', from: '2026-12-01', to: '2026-12-31', last: '2026-12-31' })
    const want = NOTE_BLOCK.replaceAll('12월 31일', '1월 31일').replaceAll('11월', '12월')
    expect(want).toContain('신환 = 12월에 비트 신환 표시로')
    expect(want).toContain('첫날부터 1월 31일까지 온 날')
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
