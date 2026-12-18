// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DayExpect, PlanCounts, PlanPerson, PlanPersonState } from '@/types/patients'
import type { DoctorChoice } from './doctors'
import { PlanCountTool } from './PlanCountTool'
import type { NamesLink } from './PlanPeople'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// 늦게 오신 분 나누기와 안 오심 평균 화면(specs/fu-late REQ-15802 · 15803). 오늘은 2026-12-14(월). 이름 · 전화 · 수는 모두 지어낸 값이다

const TODAY = '2026-12-14'
const day = (ymd: string, over: Partial<DayExpect> = {}): DayExpect => ({ day: ymd, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, late: 0, ...over })
const person = (n: number, state: PlanPersonState, over: Partial<PlanPerson> = {}): PlanPerson => ({
  key: `f|V${n}|90000${n}|2026-12-12`,
  chart: `90000${n}`,
  name: `가상환자${n}`,
  phone: `010-0000-000${n}`,
  day: '2026-12-12',
  kind: 'visit',
  state,
  cameOn: null,
  lastVisit: '2026-12-05',
  evidence: '1주뒤 f/u',
  contacted: false,
  ...over,
})
const SATURDAY = [person(1, 'missed'), person(2, 'late', { cameOn: '2026-12-14' }), person(3, 'came', { cameOn: '2026-12-12', kind: 'inject' })]
const DECEMBER = [day('2026-12-05', { visit: 4, came: 3, missed: 1 }), day('2026-12-12', { visit: 2, inject: 1, came: 1, missed: 2, late: 1 }), day(TODAY, { visit: 5, inject: 2, came: 3 }), day('2026-12-15', { visit: 2 })]
/** 9 ~ 11월 월 ~ 토마다 진료 2 · 주사 1, 그날 오심 1 · 늦게 1 · 안 오심 1 */
const fullMonth = (month: string, over: Partial<DayExpect> = {}) =>
  eachDay(monthRange(month))
    .filter((one) => weekdayOf(one) !== 7)
    .map((one) => day(one, { visit: 2, inject: 1, came: 1, missed: 2, late: 1, ...over }))
const MONTHS: PlanCounts['months'] = new Map([['2026-12', DECEMBER]])
const AUTUMN: PlanCounts['months'] = new Map([['2026-09', fullMonth('2026-09')], ['2026-10', fullMonth('2026-10')], ['2026-11', fullMonth('2026-11')], ['2026-12', DECEMBER]])

function setup({ doctors, ...over }: Partial<PlanCounts> & { doctors?: DoctorChoice } = {}) {
  const posted: ToolRequest[] = []
  const listeners = new Set<(message: ToolReply) => void>()
  const link: NamesLink = {
    view: { marksLoaded: true, read: { from: '2026-11-15', to: TODAY }, rows: [] } as unknown as NamesLink['view'],
    post: (message) => void posted.push(message),
    listen: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  const want = vi.fn()
  const retry = vi.fn()
  const base: PlanCounts = { today: TODAY, months: MONTHS, reading: null, errors: new Map(), want, retry, ...over }
  const draw = (counts: PlanCounts) => <PlanCountTool counts={counts} labels={[]} names={link} onList={vi.fn()} doctors={doctors} />
  const view = render(draw(base))
  const answer = (rows: PlanPerson[]) => {
    const ask = posted.filter((m) => m.type === 'people').at(-1)!.ask
    act(() => [...listeners].forEach((listener) => listener({ type: 'people', ask, ok: true, rows })))
  }
  return { want, retry, answer, again: (counts: Partial<PlanCounts>) => view.rerender(draw({ ...base, ...counts })) }
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const figures = () => screen.getAllByRole('term').map((term) => [term.textContent, ...[...term.parentElement!.querySelectorAll('dd')].map((one) => one.textContent)].join(' '))
const names = () =>
  within(screen.getByRole('table', { name: '오실 분 이름' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[1]!.textContent)
const table = (name: string) =>
  within(screen.getByRole('table', { name }))
    .getAllByRole('row')
    .map((row) => [...row.children].map((cell) => cell.textContent))

afterEach(cleanup)

describe('AC-15802 숫자 줄 · 달력 · 이름 명단', () => {
  it('AC-15802.1: 지난 날이면 오신 분 · 늦게 오신 분 · 안 오신 분이 비교할 쪽의 차이와 함께 있다', () => {
    setup()
    press('지난 진료일')
    expect(figures().slice(3)).toEqual([
      '오신 분 1명 ▼ 2명12월 5일 (토) 3명',
      '늦게 오신 분 1명 ▲ 1명12월 5일 (토) 0명',
      '안 오신 분 1명 같음12월 5일 (토) 1명',
    ])
    expect(screen.getByText('늦게 오신 분은 예정한 날 뒤에 오신 분이에요. 안 오신 분은 그 뒤로도 아직 안 오신 분이에요.')).toBeTruthy()
  })

  it('AC-15802.1: 오늘 하루면 지금처럼 오신 분 · 아직 안 오신 분이다', () => {
    setup()
    press('오늘')
    expect(figures().slice(3)).toEqual(['오신 분 3명', '아직 안 오신 분 4명'])
    expect(screen.queryByText(/^늦게 오신 분은/)).toBeNull()
  })

  it('AC-15802.2: 달력의 안 오심은 늦게 오신 분을 뺀 수다', () => {
    setup()
    press('달력 · 견주기')
    const cell = (name: RegExp) => within(screen.getByRole('table', { name: '2026년 12월' })).getByRole('button', { name })
    const twelfth = cell(/^12월 12일 \(토\) 진료 2명 주사 1명 안 오심 1명 늦게 오심 1명/)
    expect(twelfth.textContent).toContain('안 오심 1')
    expect(cell(/^12월 5일 \(토\)/).textContent).toContain('안 오심 1')
  })

  it('AC-15802.3: [안 오신 분] · [늦게 오신 분] · [오신 분]마다 그 줄만 남고 사람 수가 숫자 줄과 같다', () => {
    const t = setup()
    press('지난 진료일')
    t.answer(SATURDAY)
    expect(screen.getByText('늦게 오신 분은 예정한 날 뒤에 오신 분이고, 온 날을 적어요. 안 오신 분은 그 뒤로도 아직 안 오신 분이에요.')).toBeTruthy()
    press('안 오신 분 1명')
    expect(names()).toEqual(['가상환자1'])
    press('늦게 오신 분 1명')
    expect(names()).toEqual(['가상환자2'])
    press('오신 분 1명')
    expect(names()).toEqual(['가상환자3'])
  })

  it('AC-15802.3: 오늘 하루면 [늦게 오신 분]이 없고 [아직 안 오신 분]이다', () => {
    const t = setup()
    press('오늘')
    t.answer([person(1, 'today', { day: TODAY }), person(3, 'came', { day: TODAY, cameOn: TODAY })])
    expect(screen.queryByRole('button', { name: /^늦게 오신 분/ })).toBeNull()
    expect(screen.getByRole('button', { name: '아직 안 오신 분 1명' })).toBeTruthy()
  })

  it('AC-15802.4: 늦게 오셨는지 모르는 동안 두 칸은 –이고 읽는 중 글이 있다. 못 읽으면 번호와 [다시 읽기]다', () => {
    const t = setup({ months: new Map([['2026-12', DECEMBER.map(({ late: _late, ...rest }) => rest)]]), reading: { done: 0, total: 2 } })
    press('지난 진료일')
    expect(figures().slice(4)).toEqual(['늦게 오신 분 – 12월 5일 (토) –', '안 오신 분 – 12월 5일 (토) –'])
    expect(screen.getAllByRole('status').map((one) => one.textContent)).toContain('비트에서 지난 기록을 읽는 중이에요 1/2')
    t.again({ reading: null, errors: new Map([['2026-12', 'E-BIT-READ-FAILED']]) })
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    press('다시 읽기')
    expect(t.retry).toHaveBeenCalled()
  })
})

describe('AC-15803 안 오심 평균', () => {
  it('AC-15803.5: [안 오심 평균]을 열기 전에는 평균 달을 바라지 않는다. 열면 최근 3달과 그 뒤 달을 바란다', () => {
    const t = setup({ months: AUTUMN })
    expect(t.want.mock.lastCall![0]).not.toContain('2026-09')
    press('안 오심 평균')
    expect(t.want.mock.lastCall![0]).toEqual(expect.arrayContaining(['2026-09', '2026-10', '2026-11', '2026-12']))
    press('최근 12달')
    expect(t.want.mock.lastCall![0]).toEqual(expect.arrayContaining(['2025-12', '2026-11']))
  })

  it('AC-15803.1 AC-15803.2 AC-15803.3: 기간 제목 · 한 달 평균 · 한 주 평균 · 요일별 하루 평균이 있다. 오실 분이 있던 날이 없는 요일은 줄이 없다', () => {
    setup({ months: AUTUMN })
    press('안 오심 평균')
    expect(screen.getByRole('button', { name: '최근 3달' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('heading', { level: 3, name: '2026년 9월 ~ 11월 안 오심 평균' })).toBeTruthy()
    // 월 ~ 토 78일, 꽉 찬 주 12주(72일)
    expect(table('한 달 · 한 주 평균')).toEqual([
      ['', '오실 분', '오신 분', '늦게 오신 분', '안 오신 분', '안 오신 비율'],
      ['한 달 평균', '78명', '26명', '26명', '26명', '33.3%'],
      ['한 주 평균', '18명', '6명', '6명', '6명', '33.3%'],
    ])
    const weekdays = table('요일별 하루 평균')
    expect(weekdays.map((row) => row[0])).toEqual(['', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'])
    expect(weekdays[1]).toEqual(['월요일', '3명', '1명', '1명', '1명', '33.3%'])
    expect(
      screen.getByText('꽉 찬 달만 셌어요. 한 주는 월요일부터 일요일까지 다 든 주, 요일은 오실 분이 있던 날만 나눴어요. 안 오신 분은 아직 오실 수 있어서 최근 달일수록 조금 줄 수 있어요.'),
    ).toBeTruthy()
  })

  it('AC-15803.4: 기간을 읽는 중이면 몇 번째 조각인지, 못 읽으면 번호와 [다시 읽기]가 있다', () => {
    const t = setup({ months: new Map([...AUTUMN].slice(1)), reading: { done: 2, total: 5 } })
    press('안 오심 평균')
    expect(screen.queryByRole('table', { name: '한 달 · 한 주 평균' })).toBeNull()
    expect(screen.getAllByRole('status').map((one) => one.textContent)).toContain('평균을 내려고 비트에서 지난 기록을 읽는 중이에요 3/5')
    t.again({ reading: null, errors: new Map([['2026-09', 'E-BIT-READ-FAILED']]) })
    const alert = screen.getAllByRole('alert').find((one) => one.textContent?.includes('이 기간을 다 읽지 못했어요.'))!
    expect(alert.textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    fireEvent.click(within(alert).getByRole('button', { name: '다시 읽기' }))
    expect(t.retry).toHaveBeenCalled()
  })

  it('AC-15803.6: 원장님을 고르면 그 원장님이 적은 예정만으로 평균을 낸다', () => {
    const split = (month: string) =>
      fullMonth(month).map((one) => ({
        ...one,
        by: { D1: { visit: 2, inject: 0, therapy: 0, came: 1, missed: 1, late: 0 }, D2: { visit: 0, inject: 1, therapy: 0, came: 0, missed: 1, late: 1 } },
      }))
    const months = new Map([['2026-09', split('2026-09')], ['2026-10', split('2026-10')], ['2026-11', split('2026-11')], ['2026-12', DECEMBER]])
    const doctors: DoctorChoice = { options: [{ code: 'D1', label: '가○상 원장님', name: '가○상' }, { code: 'D2', label: '나○상 원장님', name: '나○상' }], value: 'D1', onPick: vi.fn() }
    setup({ months, doctors })
    press('안 오심 평균')
    expect(table('한 달 · 한 주 평균')[1]).toEqual(['한 달 평균', '52명', '26명', '0명', '26명', '50%'])
  })
})
