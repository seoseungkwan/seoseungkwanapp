// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DayExpect, PlanCounts } from '@/types/patients'
import type { DoctorChoice } from './doctors'
import { PlanCountTool } from './PlanCountTool'
import type { NamesLink } from './PlanPeople'

// [다음 날짜 요일] 칸(specs/fu-weekday REQ-15902). 오늘은 2026-12-14(월). 수는 모두 지어낸 값이다.
// 9 ~ 11월 월 ~ 토에 날마다 10분 진료, 5분이 받음: 같은 요일 3 · 다음 진료 요일 2(토 → 월), 6일 안 2 · 1주 뒤 3

const TODAY = '2026-12-14'
const NEXT = (w: number, seen = 10) => {
  const to = [0, 0, 0, 0, 0, 0, 0]
  to[w] = 3
  to[(w + 1) % 6] = 2
  return { seen, got: 5, to, gap: [2, 3, 0, 0, 0, 0] }
}
const day = (ymd: string, over: Partial<DayExpect> = {}): DayExpect => ({ day: ymd, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, late: 0, ...over })
const fullMonth = (month: string, of: (ymd: string) => Partial<DayExpect> = (ymd) => ({ next: NEXT(weekdayOf(ymd) - 1) })) =>
  eachDay(monthRange(month))
    .filter((one) => weekdayOf(one) !== 7)
    .map((one) => day(one, of(one)))
const DECEMBER = [day('2026-12-12', { visit: 2, came: 1, missed: 1 }), day(TODAY, { visit: 5, came: 3 })]
const AUTUMN: PlanCounts['months'] = new Map([['2026-09', fullMonth('2026-09')], ['2026-10', fullMonth('2026-10')], ['2026-11', fullMonth('2026-11')], ['2026-12', DECEMBER]])

function setup({ doctors, ...over }: Partial<PlanCounts> & { doctors?: DoctorChoice } = {}) {
  const link: NamesLink = {
    view: { marksLoaded: true, read: { from: '2026-11-15', to: TODAY }, rows: [] } as unknown as NamesLink['view'],
    post: () => undefined,
    listen: () => () => undefined,
  }
  const want = vi.fn()
  const retry = vi.fn()
  const base: PlanCounts = { today: TODAY, months: AUTUMN, reading: null, errors: new Map(), want, retry, ...over }
  const draw = (counts: PlanCounts) => <PlanCountTool counts={counts} labels={[]} names={link} onList={vi.fn()} doctors={doctors} />
  const view = render(draw(base))
  return { want, retry, again: (counts: Partial<PlanCounts>) => view.rerender(draw({ ...base, ...counts })) }
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const table = (name: string) =>
  within(screen.getByRole('table', { name }))
    .getAllByRole('row')
    .map((row) => [...row.children].map((cell) => cell.textContent))

afterEach(cleanup)

describe('AC-15902 [다음 날짜 요일]', () => {
  it('AC-15902.5: [다음 날짜 요일]을 열기 전에는 기간 달을 바라지 않는다. 열면 최근 3달과 그 뒤 달을 바란다', () => {
    const t = setup()
    expect(t.want.mock.lastCall![0]).not.toContain('2026-09')
    press('다음 날짜 요일')
    expect(t.want.mock.lastCall![0]).toEqual(expect.arrayContaining(['2026-09', '2026-10', '2026-11', '2026-12']))
    press('최근 12달')
    expect(t.want.mock.lastCall![0]).toEqual(expect.arrayContaining(['2025-12', '2026-11']))
  })

  it('AC-15902.1 AC-15902.2 AC-15902.3: 제목 · 안내 · 표 셋 · 풀이 한 줄', () => {
    setup()
    press('다음 날짜 요일')
    expect(screen.getByRole('button', { name: '최근 3달' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('heading', { level: 3, name: '2026년 9월 ~ 11월 다음 날짜 요일' })).toBeTruthy()
    expect(screen.getByText('진료 본 날 차트에 적은 다음 날짜가 어느 요일로 잡혔는지 세었어요. 한 분이 그날 날짜를 여럿 받았으면 가장 이른 날 하나만 세요. 치료만 받으러 오실 날은 세지 않아요.')).toBeTruthy()
    const first = table('진료 본 요일마다 다음 날짜 요일')
    expect(first[0]).toEqual(['진료 본 요일', '진료 본 분', '다음 날짜 받은 분', '월', '화', '수', '목', '금', '토'])
    expect(first[1]).toEqual(['월요일', '10명', '5명 · 50%', '60%', '40%', '0%', '0%', '0%', '0%'])
    expect(screen.getByText('가로 한 줄이 100%예요. 예: 토요일에 진료 본 분 가운데 다음 날짜가 월요일인 분이 몇 %인지.')).toBeTruthy()
    const second = table('요일마다 잡힌 분은 언제 진료 본 분인가')
    expect(second[0]).toEqual(['잡힌 요일', '하루 평균 잡힌 분', '월에 본 분', '화에 본 분', '수에 본 분', '목에 본 분', '금에 본 분', '토에 본 분'])
    expect(second[1]).toEqual(['월요일', '5명', '60%', '0%', '0%', '0%', '0%', '40%'])
    expect(screen.getByText('가로 한 줄이 100%예요. 예: 월요일로 잡힌 분 가운데 지난 월요일에 진료 본 분이 몇 %인지.')).toBeTruthy()
    expect(screen.getByText('월요일로 잡힌 분(하루 5명)의 60%는 지난 월요일에 진료 본 분이에요. 그다음은 토요일 40%예요.')).toBeTruthy()
    expect(table('진료 본 요일마다 며칠 뒤로 잡았나')[0]).toEqual(['진료 본 요일', '6일 안', '1주 뒤', '8~13일', '2주 뒤', '15~28일', '4주 넘게'])
    expect(table('진료 본 요일마다 며칠 뒤로 잡았나')[1]).toEqual(['월요일', '40%', '60%', '0%', '0%', '0%', '0%'])
    expect(screen.getByText('진료 본 분은 차트에 글이 있는 진료만 세고, 하루 평균은 그 요일에 진료가 있던 날로 나눴어요. 원장님을 고르면 그 원장님이 적은 다음 날짜만 세요.')).toBeTruthy()
  })

  it('AC-15902.4: 기간을 읽는 중이면 몇 번째 조각인지, 못 읽으면 번호와 [다시 읽기]가 있다', () => {
    const t = setup({ months: new Map([...AUTUMN].slice(1)), reading: { done: 2, total: 5 } })
    press('다음 날짜 요일')
    expect(screen.queryByRole('table', { name: '진료 본 요일마다 다음 날짜 요일' })).toBeNull()
    expect(screen.getAllByRole('status').map((one) => one.textContent)).toContain('요일을 세려고 비트에서 지난 기록을 읽는 중이에요 3/5')
    t.again({ reading: null, errors: new Map([['2026-09', 'E-BIT-READ-FAILED']]) })
    const alert = screen.getAllByRole('alert').find((one) => one.textContent?.includes('이 기간을 다 읽지 못했어요.'))!
    expect(alert.textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    fireEvent.click(within(alert).getByRole('button', { name: '다시 읽기' }))
    expect(t.retry).toHaveBeenCalled()
  })

  it('AC-15902.6: 원장님을 고르면 그 원장님의 진료와 그 진료에 적은 다음 날짜만 센다', () => {
    const split = (ymd: string): Partial<DayExpect> => {
      const w = weekdayOf(ymd) - 1
      return { next: NEXT(w), by: { D1: { visit: 0, inject: 0, therapy: 0, came: 0, missed: 0, late: 0, next: NEXT(w, 8) }, D2: { visit: 0, inject: 0, therapy: 0, came: 0, missed: 0, late: 0, next: { seen: 2, got: 0, to: [0, 0, 0, 0, 0, 0, 0], gap: [0, 0, 0, 0, 0, 0] } } } }
    }
    const months = new Map([['2026-09', fullMonth('2026-09', split)], ['2026-10', fullMonth('2026-10', split)], ['2026-11', fullMonth('2026-11', split)], ['2026-12', DECEMBER]])
    const doctors: DoctorChoice = { options: [{ code: 'D1', label: '가○상 원장님', name: '가○상' }, { code: 'D2', label: '나○상 원장님', name: '나○상' }], value: 'D1', onPick: vi.fn() }
    setup({ months, doctors })
    press('다음 날짜 요일')
    expect(table('진료 본 요일마다 다음 날짜 요일')[1]!.slice(0, 3)).toEqual(['월요일', '8명', '5명 · 63%'])
  })
})
