import { describe, expect, it } from 'vitest'
import { weekdayOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import { forecast, monthlyCost, nextMonthRisk } from './forecast'
import { makeCost, makeFacts, makeInput, makeSeries } from './fixtures'

const TODAY = '2026-11-16' // 월요일
const flat = (from = '2026-06-01', to = '2026-11-15') =>
  makeSeries({ from, to, day: (d) => ({ visits: weekdayOf(d) === 1 ? 120 : 80, fresh: 10, revenue: weekdayOf(d) === 1 ? 6_000_000 : 4_000_000 }) })
const ready = (out: ReturnType<typeof forecast>) => {
  if ('why' in out) throw new Error(out.why)
  return out
}

describe('앞으로 예상(forecast)', () => {
  it('AC-13208.1: 날마다 요일에 맞는 예상을 주고 쉬는 날은 0이다', () => {
    const out = ready(forecast(makeInput({ series: flat(), today: TODAY, facts: makeFacts({ closedDates: ['2026-11-18'] }) }), 30))
    expect(out.days).toHaveLength(30)
    expect(out.days[0]).toMatchObject({ day: '2026-11-16', visits: 120, fresh: 10, revenue: 6_000_000 })
    expect(out.days.find((d) => d.day === '2026-11-18')?.visits).toBe(0) // 휴진일
    expect(out.days.find((d) => d.day === '2026-11-22')?.visits).toBe(0) // 일요일
    expect(out.total.visits.mid).toBe(out.days.reduce((s, d) => s + d.visits, 0))
  })
  it('AC-13208.1: 공휴일은 0, 지난 1년 공휴일에 절반 넘게 열었으면 연 날로 본다', () => {
    const christmas = (input: Parameters<typeof forecast>[0]) => ready(forecast(input, 45)).days.find((d) => d.day === '2026-12-25')?.visits
    expect(christmas(makeInput({ series: flat(), today: TODAY }))).toBe(0)
    const open = flat()
    const row = { ...open.days[0], visits: 80, fresh: 10, revenue: 4_000_000 }
    // 여름부터 가을까지 공휴일마다 문을 열었다
    const days = [...open.days, ...HOLIDAYS.filter((d) => d > '2026-06-01' && d < TODAY && weekdayOf(d) < 7).map((day) => ({ ...row, day }))].sort((a, b) => (a.day < b.day ? -1 : 1))
    expect(christmas(makeInput({ series: { ...open, days }, today: TODAY }))).toBe(80)
  })
  it('AC-13208.1: 한 달쯤 숫자가 안 들어와도 그 요일을 쉬는 날로 보지 않는다', () => {
    const whole = ready(forecast(makeInput({ series: flat(), today: TODAY }), 30)).total.revenue.mid
    const cut = { ...flat(), days: flat().days.filter((d) => d.day < '2026-10-26') }
    expect(ready(forecast(makeInput({ series: cut, today: TODAY }), 30)).total.revenue.mid).toBe(whole)
    // 일요일에 한 번 열었다고 일요일마다 여는 것은 아니다
    const sunday = { ...flat(), days: [...flat().days, { ...flat().days[0]!, day: '2026-11-08' }].sort((a, b) => (a.day < b.day ? -1 : 1)) }
    expect(ready(forecast(makeInput({ series: sunday, today: TODAY }), 30)).days.find((d) => d.day === '2026-11-22')?.visits).toBe(0)
  })
  it('AC-13208.1: 범위가 낮게 ≤ 예상 ≤ 높게이고 흔들림이 크면 넓어진다', () => {
    let i = 0
    const noisy = makeSeries({ from: '2026-06-01', to: '2026-11-15', day: () => ({ visits: 50 + ((i++ * 7919) % 81), fresh: 10, revenue: 4_000_000 }) })
    const a = ready(forecast(makeInput({ series: noisy, today: TODAY }), 30)).total.visits
    const b = ready(forecast(makeInput({ series: flat(), today: TODAY }), 30)).total.visits
    for (const t of [a, b]) {
      expect(t.low).toBeLessThanOrEqual(t.mid)
      expect(t.mid).toBeLessThanOrEqual(t.high)
    }
    expect((a.high - a.low) / a.mid).toBeGreaterThan((b.high - b.low) / b.mid)
  })
  it('AC-13208.2: 같은 방법으로 지난 30일을 맞춰 본 오차(%)를 준다', () => {
    const out = ready(forecast(makeInput({ series: flat(), today: TODAY }), 30))
    expect(out.error?.visits).toBeLessThan(1)
    const drop = makeSeries({ from: '2026-06-01', to: '2026-11-15', day: (d) => ({ visits: d >= '2026-10-17' ? 50 : 100, fresh: 10, revenue: 4_000_000 }) })
    expect(ready(forecast(makeInput({ series: drop, today: TODAY }), 30)).error?.visits).toBeGreaterThan(50)
  })
  it('AC-13208.3: 지난 8주에 문 연 날이 20일보다 적으면 예상하지 않고 까닭을 준다', () => {
    const out = forecast(makeInput({ series: flat('2026-11-01', '2026-11-15'), today: TODAY }), 30)
    expect(out).toMatchObject({ why: expect.stringMatching(/20일/) })
  })
  it('AC-13208.4: 비용을 모르면 손익분기는 빈칸과 안내, 알면 한 달 비용을 더한다', () => {
    const input = makeInput({ series: flat(), today: TODAY })
    expect(monthlyCost(input, '2026-12')).toMatchObject({ known: 0, ready: false })
    const risk = nextMonthRisk(input)
    if ('why' in risk) throw new Error(risk.why)
    expect(risk.breakeven).toBeNull()
    expect(risk.notes).toContain('비용을 넣으면 볼 수 있어요')
    const costs = [makeCost('2026-01', { rent: 10_000_000, staffPay: 60_000_000, doctorPay: 60_000_000, material: 20_000_000 })]
    expect(monthlyCost({ ...input, costs }, '2026-12')).toMatchObject({ known: 150_000_000, ready: true })
  })
  it('AC-13208.4: 목표·손익분기·작년보다 크게 낮으면 위험이 높다', () => {
    const facts = makeFacts({ goals: [{ month: '2026-12', visits: null, fresh: null, revenue: 200_000_000 }] })
    const costs = [makeCost('2026-01', { rent: 10_000_000, staffPay: 60_000_000, doctorPay: 60_000_000 })]
    const high = nextMonthRisk(makeInput({ series: flat(), today: TODAY, facts, costs }))
    if ('why' in high) throw new Error(high.why)
    expect(high.level).toBe('high')
    expect(high.month).toBe('2026-12')
    expect(high.reasons.length).toBeGreaterThanOrEqual(2)
    const low = nextMonthRisk(makeInput({ series: flat(), today: TODAY, costs: [makeCost('2026-01', { rent: 1, staffPay: 1, doctorPay: 1 })] }))
    expect(low).toMatchObject({ level: 'low', reasons: [] })
  })
})
