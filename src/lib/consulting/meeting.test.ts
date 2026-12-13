import { describe, expect, it } from 'vitest'
import type { OpsVisits } from '@/lib/analytics/board/ops'
import type { PatientsTotals } from '@/lib/analytics/board/patients'
import type { RevenueTotals } from '@/lib/analytics/board/revenue'
import { addDays } from '@/lib/analytics/dates'
import type { ClinicInput, Signal, Visit } from '@/types/consulting'
import { decompose } from './decompose'
import { makeFacts, makeInput, makeMonth, makeSeries } from './fixtures'
import { compareSame, doctorTable, inScope, pickMeasure, restoreMeeting, SAME_DIMS, talkOf, treatmentTable, type Scope } from './meeting'
import { healthOf } from './signals'

// 원장님 미팅 셈(spec consulting REQ-13213 · REQ-13214). 숫자는 지어낸 것이다

const TODAY = '2026-12-13'
const input = (over: Partial<ClinicInput> = {}, low = 0.7) =>
  makeInput({
    series: makeSeries({ from: '2026-06-01', to: addDays(TODAY, -1), day: (d) => ({ visits: d >= '2026-11-01' ? 100 * low : 100, fresh: 10, revenue: 5_000_000 * (d >= '2026-11-01' ? low : 1), cohort: 10, back7: 3, back14: 4, back30: 6 }) }),
    today: TODAY,
    ...over,
  })
const [NOW, PREV] = [{ from: '2026-11-01', to: '2026-11-30' }, { from: '2026-10-01', to: '2026-10-31' }]

const signal = (over: Partial<Signal>): Signal => ({ id: 'x', kind: 'visits', level: 'danger', title: '제목', detail: '자세히', since: null, evidence: [], rule: '', won: null, subject: null, seasonal: false, ask: '여쭤볼 것', tip: '먼저 볼 것', ...over })

describe('미팅에 쓸 말', () => {
  it('AC-13213.3: 핵심 문제는 급한 신호 셋까지, 질문과 제안은 신호마다 하나씩 겹치지 않게 적는다', () => {
    const list = [1, 2, 3, 4].map((n) => signal({ id: `s${n}`, title: `문제 ${n}`, detail: `자세히 ${n}`, ask: n === 2 ? '여쭤볼 것 1' : `여쭤볼 것 ${n}` }))
    const talk = talkOf(list, { why: '모름' })
    expect(talk.issues).toEqual(['문제 1 — 자세히 1', '문제 2 — 자세히 2', '문제 3 — 자세히 3'])
    expect(talk.asks).toEqual(['여쭤볼 것 1', '여쭤볼 것 3', '여쭤볼 것 4'])
    expect(talk.tips).toEqual(['몰리는 시간의 접수 · 안내 순서를 바꾸고 비는 시간의 예약 자리를 열어요'])
  })
  it('AC-13213.3, AC-13205.3: 빠진 날 때문에 매출이 준 것을 문제로 적지 않는다', () => {
    const one = input({}, 1)
    const hole = { ...one, series: { ...one.series, days: one.series.days.filter((d) => d.day < '2026-11-10') } }
    expect(talkOf([], decompose(hole, NOW, PREV)).issues).toEqual([])
  })
  it('AC-13213.3: 신호가 모자라면 매출을 줄인 까닭으로 채우고, 아무것도 없으면 물어볼 말만 남긴다', () => {
    const one = input()
    const talk = talkOf([], decompose(one, NOW, PREV))
    expect(talk.issues.length).toBeGreaterThan(0)
    expect(talk.issues[0]).toContain('재진')
    expect(talk.issues[0]).toContain('추정')
    const calm = talkOf([], { why: '모름' })
    expect(calm.issues).toEqual([])
    expect(calm.asks.length).toBeGreaterThanOrEqual(2)
  })
  it('AC-13213.3: 진짜 신호에서 만든 글에는 부장이 할 일(정밀분석에서 봐요)이 없다', () => {
    const one = input()
    const talk = talkOf(healthOf(one).signals, decompose(one, NOW, PREV))
    expect(talk.issues.length).toBeGreaterThanOrEqual(2)
    for (const text of [...talk.issues, ...talk.asks, ...talk.tips]) expect(text).not.toMatch(/정밀분석|시뮬레이터/)
  })
})

describe('원장님 고르기와 빼기', () => {
  const months = [
    makeMonth('2026-10', [{ key: 'd:A', name: '김가나', visits: 1000, fresh: 100, days: 24, amount: 50_000_000, nonPay: 10_000_000, revisit: { n: 80, d7: 10, d14: 20, d30: 40, later: 5 } }, { key: 'd:B', name: '이다라', visits: 500, fresh: 50, days: 20, amount: 20_000_000, revisit: null }]),
    makeMonth('2026-11', [{ key: 'd:A', name: '김가나', visits: 900, fresh: 90, days: 24, amount: 45_000_000, nonPay: 9_000_000, revisit: { n: 60, d7: 10, d14: 20, d30: 36, later: 5 } }, { key: 'd:C', name: '박마바', visits: 100, fresh: 40, days: 5, amount: null, revisit: { n: 8, d7: 1, d14: 1, d30: 2, later: 0 } }]),
  ] as const
  const table = (scope: Scope) => doctorTable(months[1], months[0], scope)

  it('AC-13213.1: 고른 분만 · 고른 분 빼고가 서로 반대다', () => {
    expect([inScope({ mode: 'all', keys: ['a'] }, 'b'), inScope({ mode: 'only', keys: ['a'] }, 'b'), inScope({ mode: 'skip', keys: ['a'] }, 'b'), inScope({ mode: 'skip', keys: ['a'] }, 'a')]).toEqual([true, false, true, false])
    expect(table({ mode: 'only', keys: ['d:A'] }).rows.map((r) => r.name)).toEqual(['김가나'])
    expect(table({ mode: 'skip', keys: ['d:A'] }).rows.map((r) => r.name)).toEqual(['박마바', '이다라'])
  })
  it('AC-13213.1: 고른 분들의 합은 더할 수 있는 것만 더하고, 모르는 금액이 섞이면 금액은 모른다', () => {
    const only = table({ mode: 'only', keys: ['d:A'] }).total
    expect(only.now).toMatchObject({ visits: 900, fresh: 90, amount: 45_000_000, perVisit: 50_000, revisit: { n: 60, back: 36, rate: 60 } })
    expect(only.prev).toMatchObject({ visits: 1000, amount: 50_000_000, revisit: { rate: 50 } })
    const all = table({ mode: 'all', keys: [] })
    expect(all.total.now.amount).toBeNull()
    expect(all.total.now.visits).toBe(1000)
    expect(all.rows.find((r) => r.name === '박마바')!.now!.revisit).toMatchObject({ n: 8, rate: null }) // 무리 10명 미만은 비율을 내지 않는다
    expect(all.rows.find((r) => r.name === '이다라')!.now).toBeNull()
  })
  it('AC-13213.1: 치료 묶음은 고른 것만, 안 고르면 금액 큰 차례로 모두', () => {
    const [a, b] = [makeMonth('2026-11', [], { mix: { t1: [100, 3_000_000], t2: [50, 9_000_000] } }), makeMonth('2026-10', [], { mix: { t1: [120, 4_000_000] } })]
    const names = new Map([['t1', '도수'], ['t2', '블락'], ['t3', '안 쓴 묶음']])
    expect(treatmentTable(a, b, names, []).map((r) => r.name)).toEqual(['블락', '도수'])
    expect(treatmentTable(a, b, names, ['t1'])).toEqual([{ key: 't1', name: '도수', now: { visits: 100, won: 3_000_000 }, prev: { visits: 120, won: 4_000_000 } }])
  })
})

describe('같은 조건으로 비교', () => {
  const bands = (a: number, b: number) => ({ age: [['20대', 100, a, a * 0.8, 1_000_000], ['60대', 100, b, b * 0.2, 4_000_000]], town: [] as never[], from: '', to: '' })
  const doc = (a: number, b: number, visits: [number, number]) => ({ revisit: bands(a, b), ageRx: [], insurance: [['건강보험', 50, visits[0], visits[0] * 30_000], ['자동차보험', 10, visits[1], visits[1] * 90_000]], auto: [0, 0, 0, 0], tiers: {} })
  const patients = { doc: { all: doc(50, 50, [500, 100]), byDoc: { 'd:A': doc(80, 20, [400, 50]), 'd:B': doc(20, 80, [100, 50]) } }, all: { now: [600, 200, 100, 0] }, byDoc: { 'd:A': { now: [450, 200, 100, 0] }, 'd:B': { now: [150, 200, 100, 0] } } } as unknown as PatientsTotals
  const scope = (rev: number, visits: number, days: number) => ({ rev, visits, days, wdDays: [4, 4, 4, 4, 4, 2, 0], wdRev: [1, 1, 1, 1, 1, 0.5, 0].map((x) => x * (rev / 5.5)), wdVisits: [20, 20, 20, 20, 20, 10, 0].map((x) => (x * visits) / 110), hourRev: Array.from({ length: 24 }, (_, h) => (h === 9 || h === 15 ? rev / 2 : 0)), trend: [], prev: null })
  const revenue = { all: scope(30_000_000, 600, 22), byDoc: { 'd:A': scope(20_000_000, 450, 22), 'd:B': scope(8_000_000, 150, 11) } } as unknown as RevenueTotals
  const count = (n: number) => ({ n, wd: [], mn: [[1, 54, n / 2], [2, 91, n / 2]] })
  const arrivals = { open: [4, 4, 4, 4, 4, 2, 0], all: count(600), byDoc: { 'd:A': count(450), 'd:B': count(150) }, byRx: {}, byDocRx: {} } as unknown as OpsVisits
  const parts = { patients, revenue, arrivals }
  const doctors = { kind: 'doctors', a: { key: 'd:A', name: '김가나 원장님' }, b: { key: 'd:B', name: '이다라 원장님' }, parts } as const

  it('AC-13214.1: 두 원장님의 재방문율을 나이 구성을 같게 맞춰 본다', () => {
    const out = compareSame('age', 'revisit30', doctors)
    if ('why' in out) throw new Error(out.why)
    expect([out.a.raw, out.b.raw]).toEqual([68, 32])
    expect([out.a.adj, out.b.kept]).toEqual([32, 32]) // 나이마다 비율이 같으니 맞추면 같아진다
    expect(out.gapAdj!.value).toBe(0)
    expect(out.sentences.at(-1)).toContain('진료를 평가하는 숫자가 아니에요')
  })
  it('AC-13214.1: 두 기간은 진료일수 · 요일을 날 숫자로, 보험 · 시간대를 저장본으로 맞춘다', () => {
    const one = input()
    const period = { kind: 'period', input: one, now: NOW, prev: PREV, nowName: '11월', prevName: '10월', parts: { now: parts, prev: parts } } as const
    const days = compareSame('days', 'revenue', period)
    if ('why' in days) throw new Error(days.why)
    expect(days.a.adj).toBeCloseTo((days.a.raw / 25) * 24, -1)
    for (const [dim, measure] of [['weekday', 'visitsPerDay'], ['insurance', 'perVisit'], ['hour', 'perVisit']] as const) {
      const out = compareSame(dim, measure, period)
      if ('why' in out) throw new Error(`${dim}: ${out.why}`)
      expect(out.rows.length).toBeGreaterThan(1)
    }
  })
  it('AC-13214.3: 저장본이 없으면 값 대신 까닭을 준다', () => {
    const none = { patients: null, revenue: null, arrivals: null }
    for (const dim of ['age', 'insurance', 'hour', 'weekday', 'days'] as const) {
      const out = compareSame(dim, SAME_DIMS.doctors[dim][0], { ...doctors, parts: none })
      expect('why' in out && out.why).toContain('저장')
    }
  })
  it('AC-13214.1: 조건을 바꿔 그 조건으로 못 보는 값이 되면 볼 수 있는 첫 값으로 바꾼다', () => {
    expect(pickMeasure('period', 'insurance', 'revisit30')).toBe('perVisit')
    expect(pickMeasure('period', 'age', 'revisit30')).toBe('revisit30')
    expect(pickMeasure('doctors', 'weekday', 'revisit30')).toBe('revenuePerDay')
  })
})

describe('지난 미팅 다시 열기', () => {
  it('AC-13213.5: 저장한 조건 · 문제 · 답이 그대로 돌아온다', () => {
    const state: Visit['state'] = { v: 1, from: '2026-11-01', to: '2026-11-30', compare: 'custom', customFrom: '2026-09-01', customTo: '2026-09-30', doctors: [], skipped: [{ key: 'd:B', name: '이다라' }], rx: ['t1'], issues: ['문제'], answers: [{ ask: '질문', answer: '답' }], tips: ['제안'] }
    const back = restoreMeeting(state!)
    expect(back.period).toEqual({ range: NOW, compare: { kind: 'custom', range: { from: '2026-09-01', to: '2026-09-30' } } })
    expect(back.scope).toEqual({ mode: 'skip', keys: ['d:B'] })
    expect(back.talk).toEqual({ issues: ['문제'], asks: ['질문'], answers: ['답'], tips: ['제안'] })
    expect(back.rx).toEqual(['t1'])
    void makeFacts
  })
})
