// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tabBoard, testClinic, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import { itemById } from '@/components/stats/board/registry'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeInput, makeMonth, makeSeries } from '@/lib/consulting/fixtures'
import { wonShort } from '@/lib/consulting/metrics'
import { staffingOf } from '@/lib/consulting/staffing'
import type { DayShift } from '@/lib/staff/schedule'
import type { Clinic, ClinicFacts, ClinicInput, ClinicMember, MonthBoard } from '@/types/consulting'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { VisitHours } from '@/types/stats'
import { ConsultingProvider, useConsulting } from '../provider'
import type { ConsultingStore } from '../store'
import { cardStore } from '../testCards'
import { fakeStore, NO_NOTES, type FakeStore } from '../testStore'
import { AnalysisScreen } from './AnalysisScreen'
import { BUNDLES } from './bundles'
import { flowOf, monthPairOf } from './calc'
import { StaffingView } from './StaffingView'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 병원 정밀분석(spec consulting TASK-8, REQ-13211 · REQ-13221). 숫자 · 이름은 모두 지어낸 것이다

const TODAY = TEST_TODAY // 2026-12-12 토요일
const A: Clinic = { id: 'a', name: '가나정형외과', own: true, region: '부산' }
const B: Clinic = { id: 'b', name: '다라통증의학과', own: false, region: '경남' }

// 11월부터 하루 100명 · 500만 원, 그 앞은 105명 · 560만 원, 작년은 80명 · 400만 원. 11월은 25일, 10월은 24일 문을 연다
const lineOf = (d: string) =>
  d < '2026-01-01'
    ? { visits: 80, fresh: 8, revenue: 4_000_000, insured: 2_600_000, nonPay: 1_400_000, other: 0 }
    : d >= '2026-11-01'
      ? { visits: 100, fresh: 10, revenue: 5_000_000, insured: 3_200_000, nonPay: 1_800_000, other: 0 }
      : { visits: 105, fresh: 12, revenue: 5_600_000, insured: 3_300_000, nonPay: 2_300_000, other: 0 }
const dayOf = (d: string) => {
  const line = lineOf(d)
  return { ...line, cohort: line.fresh, back7: 3, back14: 4, back30: 5 }
}
const seriesOf = (id: string, from: string) => makeSeries({ id, from, to: addDays(TODAY, -1), day: dayOf })
const MANUAL: StatsRxGroup = { id: 'g1', name: '도수치료', codes: ['MT1'], out: [], cond: [], sortOrder: 1 }
const manual = groupKey(MANUAL.codes, MANUAL)
const doctors = (a: number, b: number) => [{ name: '김가나', key: 'D1', amount: a, visits: 1_300 }, { name: '이다라', key: 'D2', amount: b, visits: 1_200 }]
const MONTHS: MonthBoard[] = [
  makeMonth('2026-09', doctors(50_000_000, 50_000_000), { mix: { [manual]: [380, 34_000_000] } }),
  makeMonth('2026-10', doctors(60_000_000, 74_400_000), { mix: { [manual]: [400, 36_000_000] } }),
  makeMonth('2026-11', doctors(70_000_000, 55_000_000), { mix: { [manual]: [300, 30_000_000] } }),
]
const SHIFT: DayShift = { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 }
const member = (id: string): ClinicMember => ({ id, job: '간호조무사', employment: 'regular', weeklyHours: 40, hiredOn: '2024-01-01', leftOn: null })
const TEAM = ['m1', 'm2', 'm3', 'm4', 'm5']
const PAID: Partial<ClinicFacts> = {
  groups: [MANUAL],
  members: TEAM.map(member),
  plans: TEAM.map((staffId) => ({ staffId, from: '2024-01-01', week: [SHIFT, SHIFT, SHIFT, SHIFT, SHIFT, null, null], sat: 'every' as const })),
  pay: ['2026-10', '2026-11'].map((month) => ({ month, staff: 25_000_000, employer: 2_500_000, byJob: {} })),
}

const draw = (over: Partial<FakeStore> = {}, extra?: React.ReactNode) =>
  render(
    <ConsultingProvider today={TODAY} store={fakeStore({ clinics: [A], today: TODAY, series: seriesOf, facts: (id) => makeFacts({ id, ...PAID }), months: () => MONTHS, ...over })}>
      <AnalysisScreen today={TODAY} />
      {extra}
    </ConsultingProvider>,
  )
const open = async (over: Partial<FakeStore> = {}, period = '지난달') => {
  const view = draw(over)
  fireEvent.click(await screen.findByRole('button', { name: period }))
  return view
}
const part = (name: string | RegExp) => screen.getByRole('region', { name })
const rowText = (region: HTMLElement, first: string | RegExp) => {
  const row = within(region).getAllByRole('row').find((r) => (typeof first === 'string' ? r.firstElementChild?.textContent === first : first.test(r.firstElementChild?.textContent ?? '')))
  if (!row) throw new Error(`줄 없음: ${first}`)
  return [...row.children].map((cell) => cell.textContent)
}

// 통계 카드까지 그리는 의원(의원 비교 시험 자료)
const many = testClinic('many')
const withCards = (over: Partial<FakeStore> = {}) => {
  const cards = cardStore(many)
  const { board, cards: reads } = cards.store
  const slots = vi.fn<ConsultingStore['slots']>(async () => [])
  return { board: cards.board, slots, over: { clinics: [many.hospital], months: () => [], over: { board, cards: reads, slots }, ...over } satisfies Partial<FakeStore> }
}

afterEach(cleanup)

describe('병원 정밀분석 — 한눈에', () => {
  it('AC-13211.1: 매출 · 문 연 날 · 하루 평균 내원 · 1회 진료비 · 신환 · 재진이 견준 값과 함께 나온다', async () => {
    await open()
    const text = part('한눈에').textContent!
    for (const want of ['매출', '1억 2,500만 원', '견준 값 1억 3,440만 원', '문 연 날', '25일', '견준 값 24일', '하루 평균 내원', '100명', '견준 값 105명', '1회 진료비', '50,000원', '견준 값 53,333원', '신환', '250명', '견준 값 288명', '재진', '2,250명']) expect(text).toContain(want)
    expect(text).toContain('▼ 6.9%') // 1억 2,500만 ÷ 1억 3,440만
  })
  it('AC-13211.1: 하루 평균으로 맞추면 문 연 날 수를 견준 기간과 같게 본 매출이 보정 꼬리표로 나오고, 다시 끄면 실제로 돌아온다', async () => {
    await open()
    expect(within(part('한눈에')).queryByText('보정')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '하루 평균으로 맞춤' }))
    const text = part('한눈에').textContent!
    expect(text).toContain('1억 2,000만 원') // 500만 × 24일
    expect(text).toContain('240명') // 신환 10명 × 24일
    expect(text).toContain('24일로 맞춤')
    expect(text).toContain('실제 1억 2,500만 원')
    expect(within(part('한눈에')).getAllByText('보정').length).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: '실제 숫자' }))
    expect(within(part('한눈에')).queryByText('보정')).toBeNull()
  })
  it('AC-13211.1: 기간을 바꾸면 숫자가 달라지고, 작년 같은 때와도 견준다', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: '최근 7일' }))
    expect(part('한눈에').textContent).toContain('3,000만 원') // 12월 5일(토)~11일(금) 가운데 6일
    expect(part('한눈에').textContent).not.toContain('1억 2,500만 원')
    fireEvent.click(screen.getByRole('button', { name: '지난달' }))
    fireEvent.change(screen.getByRole('combobox', { name: '견줄 때' }), { target: { value: 'yoy' } })
    expect(part('한눈에').textContent).toContain('견준 값 1억 원') // 2025년 11월 25일 × 400만
  })
  it('AC-13211.1: 견줄 기간 숫자가 빠졌으면 빠진 날 수를 알리고, 견줄 숫자가 하나도 없으면 0과 견주지 않는다', async () => {
    const late = (from: string) => (id: string, first: string) => makeSeries({ id, from: first, to: addDays(TODAY, -1), day: (d) => (d < from ? null : dayOf(d)) })
    await open({ series: late('2026-10-19') })
    expect(part('한눈에').textContent).toMatch(/견줄 기간에 숫자가 빠진 날이 \d+일/)
    // 빠진 날이 있는 합계(매출 · 문 연 날 · 신환 · 재진)는 늘었다고 하지 않고, 하루 평균은 그대로 견준다
    const cards = part('한눈에')
    expect(within(cards).queryAllByText(/▲/)).toHaveLength(0)
    expect(cards.textContent).toContain('▼ 4.7%') // 하루 100명 ÷ 105명
    fireEvent.click(screen.getByRole('button', { name: '하루 평균으로 맞춤' }))
    expect(part('한눈에').textContent).toContain('▼ 10.7%') // 하루 500만 ÷ 560만
    cleanup()
    await open({ series: late('2026-11-01') })
    const text = part('한눈에').textContent!
    expect(text).toContain('1억 2,500만 원')
    expect(text).not.toContain('견준 값')
    expect(text).toContain('견줄 기간에는 저장된 숫자가 없어요')
  })
})

describe('병원 정밀분석 — 흐름', () => {
  it('AC-13211.2: 일 · 주 · 월 · 연 단위 매출 · 내원 그림에 작년 같은 때 선이 있고, 표로 바꾸면 같은 숫자가 나온다', async () => {
    const view = await open()
    const flow = () => part('흐름')
    expect(within(flow()).getAllByText('작년 같은 때').length).toBeGreaterThanOrEqual(2)
    expect(flow().querySelectorAll('svg path.gl').length).toBe(4)
    fireEvent.click(within(flow()).getByRole('button', { name: '월' }))
    await waitFor(() => expect(view.container.textContent).not.toContain('작년 숫자를 더 읽는 중'))
    fireEvent.click(within(flow()).getByRole('button', { name: '표' }))
    expect(rowText(flow(), '2026년 11월')).toEqual(['2026년 11월', '1억 2,500만 원', '1억 원', '▲ 25% 좋아짐', '2,500명', '2,000명', '▲ 25% 좋아짐', '25일'])
    expect(rowText(flow(), '2026년 10월').slice(0, 3)).toEqual(['2026년 10월', '1억 3,440만 원', '8,800만 원']) // 작년 10월은 추석 · 한글날을 뺀 22일
    for (const unit of ['일', '주', '연']) {
      fireEvent.click(within(flow()).getByRole('button', { name: unit }))
      expect(within(flow()).getAllByRole('row').length).toBeGreaterThan(1)
    }
  })
  it('AC-13211.2: 자료가 없는 칸은 0이 아니라 –이고, 숫자가 빠진 날이 든 칸 수를 말한다', async () => {
    const hole = (id: string, from: string) => makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => (d.startsWith('2026-08') || d === '2026-11-10' ? null : dayOf(d)) })
    await open({ series: hole })
    const flow = part('흐름')
    fireEvent.click(within(flow).getByRole('button', { name: '월' }))
    fireEvent.click(within(flow).getByRole('button', { name: '표' }))
    const august = rowText(flow, '2026년 8월')
    expect(august[1]).toBe('–')
    expect(august[4]).toBe('–')
    expect(flow.textContent).not.toMatch(/(^|[^\d,.])0원/)
    expect(flow.textContent).toMatch(/숫자가 빠진 날이 든 칸이 2개/)
  })
  it('AC-13211.2: 작년 같은 때 = 주는 364일 앞, 달은 작년 같은 달(덜 끝난 달은 같은 날까지). 읽은 자료보다 앞이면 비운다', () => {
    const input = makeInput({ series: seriesOf('a', '2025-06-01'), today: TODAY })
    const month = flowOf(input, { from: '2026-12-01', to: '2026-12-11' }, 'month', false)
    const last = month.points.at(-1)!
    expect(last.now.revenue).toBe(50_000_000) // 12월 1~11일 가운데 10일
    expect(last.past.range).toEqual({ from: '2025-12-01', to: '2025-12-11' })
    expect(last.past.revenue).toBe(40_000_000)
    expect(month.ongoing).toBe(true)
    expect(month.points.find((p) => p.range.from === '2026-05-01')?.past.revenue).toBeNull()
    const week = flowOf(input, { from: '2026-11-30', to: '2026-12-06' }, 'week', false).points.at(-1)!
    expect(week.past.range).toEqual({ from: '2025-12-01', to: '2025-12-07' })
    // 하루 평균으로 보면 문 연 날 수와 상관없다
    expect(flowOf(input, { from: '2026-11-01', to: '2026-11-30' }, 'month', true).points.at(-1)!.now.revenue).toBe(5_000_000)
  })
})

describe('병원 정밀분석 — 왜 달라졌나요', () => {
  it('AC-13211.3: 네 몫이 폭포 그림 · 문장 · 표로 나오고 더하면 실제 차이와 같다고 말한다', async () => {
    await open()
    const why = part('왜 달라졌나요')
    expect(why.querySelectorAll('svg').length).toBeGreaterThan(0)
    expect(why.textContent).toMatch(/문 연 날이 1일 늘어 약 [\d,]+만 원 늘었어요/)
    expect(why.textContent).toMatch(/1회 진료비가 3,333원 내려 약 [\d,]+만 원 줄었어요/)
    expect(rowText(why, '네 몫의 합')).toContain('−940만 원')
    expect(rowText(why, '1회 진료비').slice(0, 3)).toEqual(['1회 진료비', '53,333원', '50,000원']) // 만 원 아래를 버리면 차이가 안 보인다
    expect(why.textContent).toContain('네 몫을 더하면 −940만 원이고, 실제 매출 차이 −940만 원과 같아요')
    expect(why.textContent).toContain('같은 값으로 보고 나눴어요')
  })
  it('AC-13211.3: 그 아래에 급여 · 비급여, 원장님별, 치료별 차이가 나온다', async () => {
    await open()
    const why = part('왜 달라졌나요')
    expect(rowText(why, '비급여')).toEqual(['비급여', '5,520만 원', '4,500만 원', '−1,020만 원'])
    expect(rowText(why, '김가나')).toEqual(['김가나', '6,000만 원', '7,000만 원', '+1,000만 원'])
    expect(rowText(why, '이다라')).toEqual(['이다라', '7,440만 원', '5,500만 원', '−1,940만 원'])
    expect(rowText(why, '도수치료')).toEqual(['도수치료', '3,600만 원', '3,000만 원', '−600만 원'])
    expect(why.textContent).toContain('원장님별 차이를 더하면 −940만 원')
    expect(why.textContent).toMatch(/여러 치료를 받으면 겹쳐/)
  })
  it('AC-13211.3: 달로 떨어지지 않는 기간은 가장 가까운 다 찬 달로 견준다고 밝히고, 없으면 까닭을 말한다', () => {
    const input = makeInput({ series: seriesOf('a', '2026-01-01'), months: MONTHS, today: TODAY })
    const near = monthPairOf(input, { from: '2026-11-12', to: '2026-12-11' }, { from: '2026-10-13', to: '2026-11-11' }, 'prev')
    expect(near).toMatchObject({ exact: false, now: { month: '2026-11' }, prev: { month: '2026-10' } })
    // 여러 달이면 더해서 견준다
    const two = monthPairOf({ ...input, months: [...MONTHS, makeMonth('2026-08', doctors(1, 2))] }, { from: '2026-10-01', to: '2026-11-30' }, { from: '2026-08-01', to: '2026-09-30' }, 'prev')
    if ('why' in two) throw new Error(two.why)
    expect(two.exact).toBe(true)
    expect(two.now.doctors.find((d) => d.key === 'D1')?.amount).toBe(130_000_000)
    expect(two.now.mix[manual]).toEqual([700, 66_000_000])
    expect(two.prev.doctors.find((d) => d.key === 'D2')?.amount).toBe(50_000_002)
    expect(monthPairOf(input, { from: '2026-11-01', to: '2026-11-30' }, { from: '2025-11-01', to: '2025-11-30' }, 'yoy')).toEqual({ why: expect.stringContaining('열두 달') })
    expect(monthPairOf({ ...input, months: [] }, { from: '2026-11-01', to: '2026-11-30' }, { from: '2026-10-01', to: '2026-10-31' }, 'prev')).toEqual({ why: expect.any(String) })
  })
})

describe('병원 정밀분석 — 원장님 · 치료별 카드', () => {
  it('AC-13211.4: 묶음마다 고른 카드가 모두 통계 탭 목록에 있고 자기 탭에서 온다', () => {
    expect(BUNDLES.map((b) => b.name)).toEqual(['원장님별 실적', '신환 · 재진 구성', '치료별 환자 구성', '블락 · 도수 · 충격파 · 물리치료', '시간대', '나이 · 지역', '예약 지킴'])
    for (const bundle of BUNDLES) for (const { tab, ids } of bundle.parts) for (const id of ids) expect(itemById(id)?.tab, id).toBe(tab)
  })
  it('AC-13211.4: 열기 전에는 저장본을 읽지 않고, 열면 통계 탭과 같은 카드가 나오며 원장님 · 묶음을 바꾸면 달라진다', async () => {
    const { board, over } = withCards()
    await open(over)
    expect(board).not.toHaveBeenCalled()
    const cards = part('원장님 · 치료별로 보기')
    fireEvent.click(within(cards).getByRole('button', { name: '카드 불러오기' }))
    const title = itemById('c50')!.title
    await within(cards).findByText(title, undefined, { timeout: 10_000 })
    expect(board).toHaveBeenCalledWith(many.hospital.id, 'm11')

    fireEvent.click(within(cards).getByRole('button', { name: '신환 · 재진 구성' }))
    await within(cards).findByText(itemById('c18')!.title, undefined, { timeout: 10_000 })
    expect(within(cards).queryByText(title)).toBeNull()
    const before = cards.textContent
    const doctor = tabBoard(many, { kind: 'month', month: '2026-11' }).data.clinic.doctors[0]!
    fireEvent.change(within(cards).getByRole('combobox', { name: '원장님' }), { target: { value: doctor.code } })
    await waitFor(() => expect(cards.textContent).not.toBe(before))
    const byDoctor = cards.textContent
    const group = tabBoard(many, { kind: 'month', month: '2026-11' }).data.clinic.groups[0]!
    fireEvent.change(within(cards).getByRole('combobox', { name: '치료' }), { target: { value: group.key } })
    await waitFor(() => expect(cards.textContent).not.toBe(byDoctor))
  }, 60_000)
})

describe('병원 정밀분석 — 사람과 돈', () => {
  it('AC-13211.5: 인건비 · 인건비율 · 직원 1인당 매출 · 원장님 1인당 매출이 달마다 나온다', async () => {
    await open()
    const money = part('사람과 돈')
    expect(rowText(money, '2026년 11월')).toEqual(['2026년 11월', '1억 2,500만 원', '2,750만 원', '22%', '5명', '2,500만 원', '2명', '6,250만 원'])
    expect(rowText(money, '2026년 10월').slice(0, 4)).toEqual(['2026년 10월', '1억 3,440만 원', '2,750만 원', '20.4%'])
    expect(rowText(money, '2026년 7월')[2]).toBe('–') // 급여를 안 넣은 달은 0이 아니다
    expect(money.querySelectorAll('svg').length).toBeGreaterThan(0)
    expect(within(money).queryByRole('link', { name: '비용 넣기' })).toBeNull()
  })
  it('AC-13211.5: 급여가 없으면 비용 넣기로 가는 길이 나오고, 적어 넣은 인건비는 그렇게 밝힌다', async () => {
    await open({ facts: (id) => makeFacts({ id, ...PAID, pay: [] }) })
    const money = part('사람과 돈')
    expect(within(money).getByRole('link', { name: '비용 넣기' }).getAttribute('href')).toBe('/consulting/work')
    expect(rowText(money, '2026년 11월')[5]).toBe('2,500만 원') // 인건비를 몰라도 1인당 매출은 나온다
    cleanup()
    const cost = { id: 'a', month: '2026-11', note: null, rent: null, mgmt: null, interest: null, lease: null, material: null, outsourcing: null, other: null, doctorPay: null, staffPay: 25_000_000 }
    await open({ facts: (id) => makeFacts({ id, ...PAID, pay: [] }), notes: { ...NO_NOTES, costs: [cost] } })
    await waitFor(() => expect(rowText(part('사람과 돈'), '2026년 11월')[2]).toBe('2,500만 원(적은 값)'))
  })
})

describe('병원 정밀분석 — 신환의 값', () => {
  it('AC-13211.6: 7 · 14 · 30일 재방문율이 무리 크기와 함께 나오고, 날수가 덜 지난 날은 세지 않는다', async () => {
    await open()
    const text = part('신환의 값').textContent!
    expect(text).toContain('30%') // 7일: 250명 중 75명
    expect(text).toContain('신환 250명 가운데 75명')
    expect(text).toContain('40%')
    expect(text).toContain('신환 230명 가운데 92명') // 11월 27일까지만 14일이 다 지남
    expect(text).toContain('50%')
    expect(text).toContain('신환 90명 가운데 45명') // 11월 11일까지만 30일이 다 지남
  })
  it('AC-13211.6: 신환 1명당 누적 진료비는 열 때만 읽고 통계 탭과 같은 값이 신환 수와 함께 나온다', async () => {
    const { board, over } = withCards()
    await open(over)
    expect(board).not.toHaveBeenCalled()
    const value = part('신환의 값')
    fireEvent.click(within(value).getByRole('button', { name: '누적 진료비 불러오기' }))
    const real = tabBoard(many, { kind: 'month', month: '2026-11' }).data.slices.patients.value!
    expect(real.n).toBeGreaterThan(0)
    await within(value).findAllByText(`${real.average.toLocaleString('ko-KR')}원`, undefined, { timeout: 10_000 })
    expect(value.textContent).toContain(`신환 ${real.n}명`)
    expect(value.textContent).toContain(`평균 ${real.times}번`)
    expect(within(value).getByRole('table', { name: /처음 온 달/ }).querySelectorAll('tbody tr').length).toBeLessThanOrEqual(6)
  }, 60_000)
})

describe('병원 정밀분석 — 더 깊이', () => {
  const HOURS = Array.from({ length: 13 }, (_, i) => 8 + i)
  const count = (weekday: number, hour: number) => (weekday > 6 || hour < 9 || hour > 17 || hour === 13 ? 0 : weekday === 6 ? (hour === 9 ? 10 : 0) : weekday === 1 && hour === 9 ? 40 : weekday === 1 && hour === 16 ? 4 : 12)
  const hours: VisitHours = { hours: HOURS, unknown: 0, peak: null, rows: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, openDays: weekday === 7 ? 0 : 4, cells: HOURS.map((h) => count(weekday, h) * 4) })) }
  const staffed = (): ClinicInput => makeInput({ series: seriesOf('a', '2026-06-01'), facts: makeFacts(PAID), today: TODAY })

  it('AC-13221.1: 요일 × 시간 표에 직원 1명당 환자가 나오고 모자람 · 남음 · 빈 시간은 글자로도 적히며, 옮겨 볼 시간이 나온다', () => {
    const staffing = staffingOf(staffed(), { range: { from: '2026-11-02', to: '2026-11-29' }, hours })
    if ('why' in staffing) throw new Error(staffing.why)
    render(<StaffingView staffing={staffing} />)
    const monday = screen.getAllByRole('row').find((r) => r.firstElementChild?.textContent === '월요일')!
    const cells = [...monday.children].map((c) => c.textContent)
    expect(cells).toContain('8모자람') // 월 9시 40명 ÷ 5명
    expect(cells).toContain('0.8남음') // 월 16시 4명 ÷ 5명
    const saturday = screen.getAllByRole('row').find((r) => r.firstElementChild?.textContent === '토요일')!
    expect(saturday.textContent).toContain('빈 시간')
    expect(document.body.textContent).toMatch(/월요일 오후 4시 근무 한 사람을 월요일 오전 9시로 옮겨 보면/)
    expect(document.body.textContent).toContain(staffing.rule)
    for (const caveat of staffing.caveats) expect(document.body.textContent).toContain(caveat)
  })
  it('AC-13221.1 · AC-13221.5: 시간대 자료는 열 때만 읽고, 근무표나 머문 시간이 없으면 그렇다고 말한다', async () => {
    const { board, slots, over } = withCards({ facts: (id) => makeFacts({ id }) })
    await open(over)
    const deep = part('시간대별 사람과 막히는 곳')
    expect(board).not.toHaveBeenCalled()
    expect(slots).not.toHaveBeenCalled()
    fireEvent.click(within(deep).getByRole('button', { name: '시간대 자료 불러오기' }))
    await within(deep).findByText(/근무표가 없어서/, undefined, { timeout: 10_000 })
    await within(deep).findByText(/접수는 .*에 가장 몰려요\(하루 평균/)
    expect(slots).toHaveBeenCalledWith(many.hospital.id, '2026-11-01', '2026-11-30')
    expect(deep.textContent).toContain('예약 탭에 이 기간 예약이 없어요')
  }, 60_000)
  it('AC-13221.1: 근무표가 있으면 저장본 접수로 표가 그려진다', async () => {
    const { over } = withCards()
    await open(over)
    const deep = part('시간대별 사람과 막히는 곳')
    fireEvent.click(within(deep).getByRole('button', { name: '시간대 자료 불러오기' }))
    await within(deep).findByRole('table', { name: /직원 한 사람마다 환자/ }, { timeout: 10_000 })
  }, 60_000)

  const off = (day: string) => ({ day, doctorId: 'd1', part: null })
  const AWAY = ['2026-11-04', '2026-11-11', '2026-11-18']
  const offSeries = (id: string, from: string) => makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => (AWAY.includes(d) ? { ...dayOf(d), visits: 60, revenue: 3_000_000 } : dayOf(d)) })
  it('AC-13221.2: 원장님이 쉰 날과 보통 날의 차이가 날 수와 함께 나오고, 5일이 안 되면 참고만이라고 적는다', async () => {
    await open({ series: offSeries, facts: (id) => makeFacts({ id, ...PAID, doctors: [{ id: 'd1', name: '김가나 원장님' }], offs: AWAY.map(off) }) })
    const away = part('원장님이 쉰 날')
    const row = rowText(away, /^김가나/)
    expect(row[1]).toBe('3일참고만')
    // 앞뒤 4주 같은 수요일(다른 쉰 날 빼고): 103.3 · 102.5 · 102명 평균에서 60명을 뺀 값
    expect(row[2]).toBe('−42.6명 (−41.5%)')
    expect(row[3]).toBe('−231만 원 (−43.5%)')
    expect(within(away).getAllByText('추정').length).toBeGreaterThan(0)
    cleanup()
    await open()
    expect(part('원장님이 쉰 날').textContent).toContain('원장님 휴무가 없어요')
  })
  it('AC-13221.3: 성장 단계와 근거가 나오고, 개원일을 모르면 자료 첫날부터 본 흐름이라고 밝힌다', async () => {
    const info = { id: 'a', manager: null, openedOn: '2019-03-02', district: null, doctors: null, beds: null, rooms: null, memo: null }
    await open({ notes: { ...NO_NOTES, infos: [info] } })
    await waitFor(() => expect(part('성장 단계').textContent).toMatch(/지금은 ‘(성장|안정|정체)’ 단계로 보여요/))
    expect(part('성장 단계').textContent).toContain('2019.3.2')
    expect(part('성장 단계').textContent).toContain('한 달마다 바뀐 정도')
    cleanup()
    await open()
    const stage = part('성장 단계')
    expect(stage.textContent).toContain('읽은 자료의 첫날')
    expect(within(stage).getByRole('link', { name: '개원일 적기' }).getAttribute('href')).toBe('/consulting/work')
  })
})

describe('병원 정밀분석 — 신호와 네 상태', () => {
  it('AC-13211.1 · AC-13207.4: 의원 상태와 신호가 나오고, [과제로]는 신호를 과제 첫 값으로 들고 업무관리로 간다', async () => {
    const Hand = () => {
      const { handoff, picked } = useConsulting()
      return <output>{JSON.stringify({ picked: picked?.id, draft: handoff?.draft })}</output>
    }
    draw({}, <Hand />)
    const status = await screen.findByRole('region', { name: /지금 상태/ })
    expect(within(status).getByText('하루 평균 매출이 줄었어요')).toBeTruthy()
    expect(within(status).getAllByText('주의').length).toBeGreaterThan(0)
    const link = within(status).getAllByRole('link', { name: '과제로' })[0]
    expect(link.getAttribute('href')).toBe('/consulting/work')
    link.addEventListener('click', (e) => e.preventDefault())
    fireEvent.click(link)
    const given = JSON.parse(screen.getByRole('status', { name: '' }).textContent!) as { picked: string; draft: Record<string, string> }
    expect(given).toMatchObject({ picked: 'a', draft: { clinicId: 'a', title: '하루 평균 매출이 줄었어요', kind: 'problem', priority: 'mid' } })
    expect(given.draft.detail).not.toBe('')
  })
  it('AC-13209.2: 읽는 중 · 일부 실패 · 자료 없음 · 의사랑이 서로 다른 글이다', async () => {
    draw({ hold: true })
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/없어요/)
    cleanup()

    draw({ clinics: [A, B], broken: ['b'] })
    expect((await screen.findByText(/다라통증의학과 숫자를 읽지 못했어요/)).textContent).toContain('나머지 의원만 보여요')
    expect(part('한눈에')).toBeTruthy()
    cleanup()

    draw({ series: (id, from) => makeSeries({ id, from, to: addDays(TODAY, -1), day: () => null }) })
    expect(await screen.findByText('저장된 숫자가 아직 없어요')).toBeTruthy()
    expect(screen.queryByRole('region', { name: '한눈에' })).toBeNull()
    cleanup()

    draw({ facts: (id) => makeFacts({ id, emr: 'uisarang' }) })
    expect(await screen.findByText(/의사랑을 쓰는 의원이라/)).toBeTruthy()
    expect(part('한눈에')).toBeTruthy()
  })
  it('AC-13211.1: 묶음 바로가기가 같은 화면의 자리로 가고, 제목(h1)을 또 그리지 않으며, 글이 ~요로 끝난다', async () => {
    const { container } = await open()
    const nav = screen.getByRole('navigation', { name: '화면 안 바로가기' })
    const links = within(nav).getAllByRole('link')
    expect(links.length).toBeGreaterThanOrEqual(7)
    for (const link of links) {
      expect(container.querySelector(link.getAttribute('href')!), link.textContent!).toBeTruthy()
      expect(link.className.split(' ')).toContain('no-underline') // 앱에는 밑줄 초기화가 없다
    }
    // 앱 초기화가 안쪽 여백을 0으로 해서, 점을 그대로 두면 카드 밖으로 나간다
    for (const list of container.querySelectorAll('ul')) expect(list.className.split(' ').some((name) => name === 'list-none' || name === 'pl-5'), list.textContent!).toBe(true)
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(container.textContent).not.toMatch(/니다|병원|F\/U|NaN|undefined|Infinity/)
  })
  it('AC-13211.1: 의원을 바꾸면 그 의원 숫자로 바뀐다', async () => {
    await open({ clinics: [A, B], series: (id, from) => makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => (id === 'b' ? { ...dayOf(d), revenue: 2_000_000, insured: null, nonPay: null } : dayOf(d)) }) })
    expect(part('한눈에').textContent).toContain('1억 2,500만 원')
    fireEvent.click(screen.getByRole('button', { name: /가나정형외과/ }))
    fireEvent.click(screen.getByRole('option', { name: /다라통증의학과/ }))
    expect(part('한눈에').textContent).toContain(wonShort(50_000_000))
    expect(part('왜 달라졌나요').textContent).toContain('급여와 비급여를 나눈 매출이 두 기간에 다 있어야')
  })
})
