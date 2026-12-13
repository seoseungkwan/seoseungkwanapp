import { describe, expect, it } from 'vitest'
import { makeCost, makeFacts, makeInput, makeSeries } from './fixtures'
import { LEVERS, LEVER_GROUPS, type LeverValues } from './levers'
import { baselineOf, DEFAULT_CASES, parseScenario, savedResult, scenarioOf, simulate, withTyped, type Baseline } from './simulate'

const TODAY = '2026-12-13'
const series = makeSeries({ from: '2026-08-01', to: '2026-12-12', day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) })
const costs = [makeCost('2026-01', { rent: 8_000_000, mgmt: 1_000_000, interest: 1_000_000, lease: 2_000_000, material: 12_000_000, outsourcing: 1_000_000, other: 2_000_000, doctorPay: 25_000_000 })]
const facts = makeFacts({ pay: ['2026-09', '2026-10', '2026-11'].map((month) => ({ month, staff: 30_000_000, employer: 3_000_000, byJob: { 물리치료사: { count: 3, total: 9_000_000 } } })) })
const input = makeInput({ series, facts, costs, today: TODAY })
const ready = (): Baseline => {
  const b = baselineOf(input)
  if ('why' in b) throw new Error(b.why)
  return b
}
const run = (levers: LeverValues) => simulate(ready(), levers)

describe('지금 값(baseline)', () => {
  it('AC-13215.1: 최근 다 찬 세 달 평균으로 매출·비용·이익을 내고 어디서 온 값인지 표시한다', () => {
    const b = ready()
    expect(b.months).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(b.revenue).toBe(Math.trunc(b.openDays * 5_000_000))
    expect(b.labor).toEqual({ won: 33_000_000, from: 'actual' })
    expect(b.costs.rent).toEqual({ won: 8_000_000, from: 'typed' })
    expect(run({}).now.profit).toBe(b.revenue - (33_000_000 + 52_000_000))
  })
  it('AC-13215.5: 모르는 비용을 0으로 치지 않고 무엇이 빠졌는지 말한다. 그 자리에서 넣으면 채워진다', () => {
    const b = baselineOf(makeInput({ series, today: TODAY }))
    if ('why' in b) throw new Error(b.why)
    expect(b.costs.rent).toEqual({ won: null, from: 'missing' })
    const out = simulate(b, {})
    expect(out.missing).toEqual(expect.arrayContaining(['월세', '직원 급여', '원장님 급여']))
    expect(out.now.profit).toBeNull()
    expect(out.now.breakevenRevenue).toBeNull()
    const typed = withTyped(b, { rent: 1, mgmt: 1, interest: 1, lease: 1, material: 1, outsourcing: 1, other: 1, doctorPay: 1, staffPay: 1 })
    expect(simulate(typed, {}).missing).toEqual([])
    expect(simulate(typed, {}).now.profit).toBe(b.revenue - 9)
  })
  it('AC-13215.5: 비용을 이번 달에 처음 적었어도 지금 값으로 쓴다(저장하자마자 모름으로 돌아가지 않는다)', () => {
    const b = baselineOf({ ...input, costs: [{ ...costs[0]!, month: '2026-12' }] })
    if ('why' in b) throw new Error(b.why)
    expect(b.costs.rent).toEqual({ won: 8_000_000, from: 'typed' })
    expect(simulate(b, {}).missing).toEqual([])
  })
  it('AC-13215.5: 회사 부담금을 안 적은 급여는 빠졌다고 알리고, 적은 달이 있으면 그 달들로만 평균을 낸다', () => {
    const pay = (employers: (number | null)[]) => makeFacts({ pay: ['2026-09', '2026-10', '2026-11'].map((month, i) => ({ month, staff: 30_000_000, employer: employers[i]!, byJob: {} })) })
    const of = (employers: (number | null)[]) => {
      const b = baselineOf({ ...input, facts: pay(employers) })
      if ('why' in b) throw new Error(b.why)
      return b
    }
    expect(of([null, null, null])).toMatchObject({ labor: { won: 30_000_000, from: 'actual' }, noBurden: true })
    expect(of([null, null, 3_000_000])).toMatchObject({ labor: { won: 33_000_000, from: 'actual' }, noBurden: false })
    expect(withTyped(of([null, null, null]), { staffPay: 33_000_000 }).noBurden).toBe(false)
  })
  it('AC-13215.1: 매출과 내원이 두 달보다 적으면 까닭을 준다', () => {
    expect(baselineOf(makeInput({ series: makeSeries({ from: '2026-12-01', to: '2026-12-12', day: () => ({ visits: 1, fresh: 1, revenue: 1 }) }), today: TODAY }))).toMatchObject({ why: expect.stringMatching(/달/) })
  })
})

describe('가정 넣기(simulate)', () => {
  it('AC-13215.2: 가정 열여덟 가지가 있고 방사선사·원무·간호조무사 채용이 들어 있다', () => {
    expect(LEVERS).toHaveLength(18)
    const names = LEVERS.map((l) => l.name)
    for (const name of ['부원장 채용', '물리치료사 채용', '간호조무사 채용', '방사선사 채용', '원무 채용', '인건비 인상', '토요일 연장', '야간진료', '치료실 추가', '물리치료 베드 추가', '근무시간 변경', '월세 변경', '고정비 변경', '의료장비 구입', '신환 증감', '휴진일 변경']) expect(names).toContain(name)
    expect(new Set(LEVERS.map((l) => l.group))).toEqual(new Set(LEVER_GROUPS.map((g) => g.id)))
    for (const l of LEVERS) for (const f of l.fields) expect(f.min <= f.base && f.base <= f.max, `${l.id}.${f.id}`).toBe(true)
  })
  it('AC-13215.7: 아무 가정도 넣지 않으면 결과가 지금 값과 같다', () => {
    const out = run({})
    for (const c of ['good', 'base', 'bad'] as const) {
      expect(out.cases[c].revenue).toBe(out.now.revenue)
      expect(out.cases[c].cost).toBe(out.now.cost)
      expect(out.cases[c].delta).toEqual({ revenue: 0, cost: 0, profit: 0 })
    }
  })
  it('AC-13215.3: 채용은 급여와 병원 부담금만큼 비용이 늘고, 늘어날 환자를 적지 않으면 매출은 그대로다', () => {
    for (const id of ['nurseHire', 'radiologistHire', 'deskHire'] as const) {
      const { base } = run({ [id]: { count: 1, pay: 2_500_000, visits: 0 } }).cases
      expect(base.delta.revenue).toBe(0)
      expect(base.delta.cost).toBe(2_750_000) // 병원 부담 10%
    }
    const { base } = run({ deskHire: { count: 1, pay: 2_500_000, visits: 5 } }).cases
    expect(base.delta.revenue).toBe(Math.trunc(5 * 50_000 * ready().openDays))
  })
  it('AC-13215.3: 손익분기점과 더 필요한 환자 수 — 그 환자를 더 보면 늘어난 비용과 같아진다', () => {
    const b = ready()
    const out = run({ nurseHire: { count: 2, pay: 2_500_000, visits: 0 } })
    const { base } = out.cases
    const margin = b.perVisit * (1 - b.varRate)
    expect((base.needVisits ?? 0) * margin).toBeGreaterThanOrEqual(5_500_000)
    expect(((base.needVisits ?? 0) - 1) * margin).toBeLessThan(5_500_000)
    const fixed = 85_000_000 - 12_000_000
    expect(out.now.breakevenRevenue).toBe(Math.ceil(fixed / (1 - b.varRate)))
    expect(out.now.breakevenVisitsPerDay).toBeCloseTo(Math.ceil(fixed / (1 - b.varRate)) / b.perVisit / b.openDays, 1)
  })
  it('AC-13215.3: 장비 값은 회수 기간으로, 할부면 다달이 비용으로도 나온다', () => {
    const { cases, invest } = run({ equipment: { price: 60_000_000, perDay: 4, fee: 50_000, supply: 5_000, upkeep: 200_000, months: 0 } })
    expect(invest).toBe(60_000_000)
    const gain = cases.base.delta.profit ?? 0
    expect(gain).toBeGreaterThan(0)
    expect(cases.base.paybackMonths).toBe(Math.ceil((60_000_000 / gain) * 10) / 10)
    const loan = run({ equipment: { price: 60_000_000, perDay: 4, fee: 50_000, supply: 5_000, upkeep: 200_000, months: 60 } }).cases.base
    expect((loan.delta.cost ?? 0) - (cases.base.delta.cost ?? 0)).toBe(1_000_000)
  })
  it('AC-13215.7: 이익이 늘지 않으면 회수 안 됨(null)이다', () => {
    expect(run({ equipment: { price: 60_000_000, perDay: 0, fee: 50_000, supply: 0, upkeep: 200_000, months: 0 } }).cases.base.paybackMonths).toBeNull()
  })
  it('AC-13215.4: 낙관·보수는 늘어날 매출에만 곱하고 비율은 바꿀 수 있다', () => {
    const levers: LeverValues = { ptHire: { count: 1, pay: 3_000_000, perDay: 8, fee: 30_000 } }
    const { good, base, bad } = run(levers).cases
    expect(DEFAULT_CASES).toEqual({ good: 1.2, base: 1, bad: 0.7 })
    expect(good.delta.revenue).toBe(Math.trunc((base.delta.revenue * 12) / 10)) // 1.2·0.7을 곱하면 소수 찌꺼기로 1원이 어긋나 정수로 셈한다
    expect(bad.delta.revenue).toBe(Math.trunc((base.delta.revenue * 7) / 10))
    expect((bad.delta.profit ?? 0) < (base.delta.profit ?? 0) && (base.delta.profit ?? 0) < (good.delta.profit ?? 0)).toBe(true)
    expect(simulate(ready(), levers, { good: 2, base: 1, bad: 0.5 }).cases.good.delta.revenue).toBe(base.delta.revenue * 2)
    // 줄어드는 가정은 보수에서 더 나쁘다
    const drop = run({ fresh: { rate: -20 } }).cases
    expect(drop.bad.delta.revenue).toBeLessThanOrEqual(drop.good.delta.revenue)
  })
  it('AC-13215.2: 신환·휴진일·월세·고정비·인건비·근무시간·토요일·야간 가정이 방향대로 움직인다', () => {
    const b = ready()
    const d = (levers: LeverValues) => run(levers).cases.base.delta
    expect(d({ fresh: { rate: 10 } }).revenue).toBe(Math.trunc(b.freshPerMonth * 0.1 * b.perFresh))
    expect(d({ closedDay: { days: 1 } }).revenue).toBe(-5_000_000)
    expect(d({ closedDay: { days: -1 } }).revenue).toBe(5_000_000)
    expect(d({ rent: { won: 1_000_000 } })).toMatchObject({ revenue: 0, cost: 1_000_000 })
    expect(d({ fixed: { won: -500_000 } }).cost).toBe(-500_000)
    expect(d({ raise: { rate: 5 } }).cost).toBe(Math.trunc(33_000_000 * 0.05))
    const sat = d({ saturday: { hours: 2, visits: 10, pay: 100_000 } })
    expect(sat.revenue).toBeGreaterThan(0)
    expect(sat.cost).toBeGreaterThan(0)
    expect(d({ night: { days: 2, hours: 2, visits: 10, pay: 100_000 } }).revenue).toBeGreaterThan(sat.revenue)
    expect(d({ hours: { hours: -4, pay: 50_000, visits: 0 } }).cost).toBeLessThan(0)
  })
})

describe('시나리오 저장 모양', () => {
  it('AC-13215.6: 저장할 모양으로 바꿨다 다시 읽으면 같고, 모르는 칸과 범위 밖 값은 버린다', () => {
    const levers: LeverValues = { deskHire: { count: 1, pay: 2_500_000, visits: 3 } }
    const saved = scenarioOf({ levers, cases: DEFAULT_CASES, typed: { rent: 3 }, baseline: ready() })
    expect(parseScenario(JSON.parse(JSON.stringify(saved.body)))).toEqual({ levers, cases: DEFAULT_CASES, typed: { rent: 3 } })
    expect(parseScenario({ v: 1, levers: { nope: { a: 1 }, deskHire: { count: 999, pay: 'x', visits: 2 } }, cases: {}, typed: { rent: -1 } })).toEqual({ levers: { deskHire: { visits: 2 } }, cases: DEFAULT_CASES, typed: {} })
    expect(parseScenario(null)).toBeNull()
    expect(saved.result).toMatchObject({ v: 1 })
  })
})

describe('저장한 결과 다시 읽기(savedResult)', () => {
  it('AC-13215.6: 저장한 날의 결과를 그대로 읽고, 모양이 아니면 없음이다', () => {
    const b = ready()
    const { result } = scenarioOf({ levers: { rent: { won: 1_000_000 } }, cases: DEFAULT_CASES, typed: {}, baseline: b })
    const saved = savedResult(JSON.parse(JSON.stringify(result)))
    expect(saved?.now.revenue).toBe(b.revenue)
    expect(saved?.cases.base.delta.cost).toBe(1_000_000)
    expect(savedResult({})).toBeNull()
    expect(savedResult({ ...result, cases: { base: 1 } })).toBeNull()
    expect(savedResult({ ...result, now: { revenue: '많음' } })).toBeNull()
  })
})
