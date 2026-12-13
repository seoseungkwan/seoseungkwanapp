import { describe, expect, it } from 'vitest'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import type { FreshCounts } from '@/lib/analytics/board/retention'
import type { ClinicInput } from '@/types/consulting'
import { commonProblems, healthOf, rankClinics, signalsOf } from './signals'
import { makeCost, makeFacts, makeInput, makeMonth, makeSeries } from './fixtures'

const TODAY = '2026-11-30' // 월요일. 마지막 다 끝난 주 = 11.23~29, 최근 4주 = 11.2~11.29, 그 앞 4주 = 10.5~11.1
const RECENT = '2026-11-02'
const base = { visits: 100, fresh: 15, revenue: 5_000_000, cohort: 15, back7: 6, back14: 8, back30: 9 }
type Day = Parameters<typeof makeSeries>[0]['day']
const input = (day: Day, patch: Partial<ClinicInput> = {}, from = '2026-06-01') => makeInput({ series: makeSeries({ from, to: '2026-11-29', day }), today: TODAY, ...patch })
const kinds = (i: ClinicInput) => signalsOf(i).signals.map((s) => `${s.kind}:${s.level}`)
const find = (i: ClinicInput, kind: string) => signalsOf(i).signals.find((s) => s.kind === kind)
const after = (d: string, a: object, b: object = {}) => ({ ...base, ...(d >= RECENT ? a : b) })
const counts = (n: number, d30: number): FreshCounts => ({ n, d7: 0, d14: 0, d30, later: 0 })

describe('이상 신호(signals)', () => {
  it('AC-13207.1: 고른 숫자에는 신호가 없고, 신호마다 근거·기준·여쭤볼 것·제안이 있다', () => {
    expect(kinds(input(() => base))).toEqual([])
    const s = find(input((d) => after(d, { revenue: 4_500_000 })), 'revenue')
    expect(s).toMatchObject({ level: 'watch', since: RECENT, seasonal: false })
    expect(s?.evidence.length).toBeGreaterThanOrEqual(2)
    expect(s?.rule).toMatch(/4주/)
    expect(s?.ask).toMatch(/[요?]$/)
    expect(s?.tip.length).toBeGreaterThan(5)
    expect(s?.won).toBeGreaterThan(10_000_000) // 하루 50만 원 × 한 달 문 연 날
  })
  it('AC-13207.1: 매출 −15%는 위험, 내원 −12%도 위험', () => {
    expect(kinds(input((d) => after(d, { revenue: 4_000_000 })))).toContain('revenue:danger')
    expect(kinds(input((d) => after(d, { visits: 85 })))).toContain('visits:danger')
  })
  it('AC-13207.1: 공휴일에도 여는 의원은 문 연 날이 같으면 줄었다고 하지 않는다', () => {
    const i = input(() => base)
    const row = i.series.days[0]!
    const days = [...i.series.days, ...HOLIDAYS.filter((d) => d > '2026-06-01' && d < TODAY && weekdayOf(d) < 7).map((day) => ({ ...row, day }))].sort((a, b) => (a.day < b.day ? -1 : 1))
    expect(HOLIDAYS.filter((d) => d >= '2026-10-05' && d < RECENT && weekdayOf(d) < 7).length).toBeGreaterThan(0)
    expect(find({ ...i, series: { ...i.series, days } }, 'days')).toBeUndefined()
    // 앞 4주 공휴일에 두 번 열고 이번에 이틀 쉬었으면 그대로 센다
    expect(find({ ...i, series: { ...i.series, covers: [{ from: '2026-06-01', to: '2026-11-29' }], days: i.series.days.filter((d) => d.day !== '2026-11-10' && d.day !== '2026-11-11' && d.day !== '2026-11-12') } }, 'days')).toBeDefined()
  })
  it('AC-13207.1: 마지막 달에만 회사 부담금을 적었다고 인건비율이 올랐다고 하지 않는다', () => {
    const pay = (last: number | null, staff = 26_000_000) => makeFacts({ pay: ['2026-07', '2026-08', '2026-09', '2026-10'].map((month) => ({ month, staff: month === '2026-10' ? staff : 26_000_000, employer: month === '2026-10' ? last : null, byJob: {} })) })
    expect(find(input(() => base, { facts: pay(8_000_000) }), 'labor')).toBeUndefined()
    const real = find(input(() => base, { facts: pay(8_000_000, 36_000_000) }), 'labor')
    expect(real?.evidence[0]!.label).toContain('회사 부담금 빼고')
    expect(real?.evidence[0]!.value).toContain('3,600만 원')
  })
  it('AC-13207.2: 신환이 3주 이어 줄면 신호가 나온다', () => {
    const week: Record<string, number> = { '2026-11-02': 20, '2026-11-09': 17, '2026-11-16': 14, '2026-11-23': 11 }
    const i = input((d) => ({ ...base, fresh: week[weekStartOf(d)] ?? 20 }))
    expect(find(i, 'freshStreak')).toMatchObject({ level: 'danger', since: '2026-11-09' })
    expect(find(i, 'freshStreak')?.evidence).toHaveLength(4)
  })
  it('AC-13207.2: 내원은 늘었는데 매출이 줄면 신호가 나온다', () => {
    expect(find(input((d) => after(d, { visits: 105, revenue: 4_800_000 })), 'fee')).toMatchObject({ level: 'watch' })
  })
  it('AC-13207.2: 한 원장님 재방문율이 크게 떨어지면 원장님 이름과 함께 나온다', () => {
    const doc = (n: number, d30: number) => [{ name: '김가나', key: 'd:1', revisit: counts(n, d30) }, { name: '이다라', key: 'd:2', revisit: counts(60, 36) }]
    const months = [makeMonth('2026-06', doc(60, 36)), makeMonth('2026-07', doc(60, 36)), makeMonth('2026-08', doc(60, 36)), makeMonth('2026-09', doc(60, 18))]
    const s = find(input(() => base, { months }), 'doctorRevisit')
    expect(s).toMatchObject({ level: 'danger', subject: '김가나' })
    expect(s?.title).toContain('김가나')
  })
  it('AC-13207.2: 진료의 미지정 줄은 원장님이 아니라 신호를 내지 않는다', () => {
    const doc = (n: number, d30: number) => [{ name: NO_DOCTOR, key: null, revisit: counts(n, d30) }]
    const months = [makeMonth('2026-06', doc(60, 36)), makeMonth('2026-07', doc(60, 36)), makeMonth('2026-08', doc(60, 36)), makeMonth('2026-09', doc(60, 18))]
    expect(find(input(() => base, { months }), 'doctorRevisit')).toBeUndefined()
  })
  it('AC-13207.2: 인건비율이 오르면 신호가 나온다', () => {
    const pay = ['2026-07', '2026-08', '2026-09', '2026-10'].map((month) => ({ month, staff: month === '2026-10' ? 36_000_000 : 26_000_000, employer: null, byJob: {} }))
    expect(find(input(() => base, { facts: makeFacts({ pay }) }), 'labor')?.level).toBe('danger')
  })
  it('AC-13207.2: 도수치료 예약 취소가 늘면 종류 이름과 함께 나온다', () => {
    const i = input(() => base)
    const appts = i.series.days.map((d) => ({ day: d.day, kindId: 'k1', kind: '도수치료', n: 10, came: 8, noshow: 0, cancel: d.day >= RECENT ? 3 : 1, moved: 0 }))
    expect(find({ ...i, series: { ...i.series, appts } }, 'cancel')).toMatchObject({ level: 'danger', subject: '도수치료' })
  })
  it('AC-13207.3: 표본이 적거나 우연으로 볼 흔들림이면 신호를 내지 않는다', () => {
    // 하루마다 크게 흔들리는 의원의 9% 차이
    let k = 0
    const noisy = input((d) => after(d, { revenue: k++ % 2 ? 1_500_000 : 7_600_000 }, { revenue: k % 2 ? 2_000_000 : 8_000_000 }))
    expect(kinds(noisy).filter((x) => x.startsWith('revenue'))).toEqual([])
    // 예약 10건에서 취소 3건
    const i = input(() => base)
    const few = { ...i.series, appts: [{ day: '2026-11-10', kindId: 'k', kind: '도수치료', n: 10, came: 7, noshow: 0, cancel: 3, moved: 0 }] }
    expect(kinds({ ...i, series: few })).toEqual([])
    // 원장님 신환 10명
    const months = ['2026-06', '2026-07', '2026-08', '2026-09'].map((m) => makeMonth(m, [{ name: '김가나', revisit: counts(10, m === '2026-09' ? 2 : 7) }]))
    expect(kinds(input(() => base, { months }))).toEqual([])
  })
  it('AC-13207.1: 문 연 날 감소는 공휴일 차이를 빼고 본다', () => {
    const closed = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']
    const i = input((d) => (closed.includes(d) ? null : base), { facts: makeFacts({ closedDates: closed }) })
    expect(find(i, 'days')?.level).toBe('danger')
  })
  it('AC-13207.1: 예상 매출이 한 달 비용보다 적으면 위험, 이번 달 목표에 크게 못 미치면 알린다', () => {
    const costs = [makeCost('2026-01', { rent: 20_000_000, staffPay: 60_000_000, doctorPay: 60_000_000 })]
    expect(find(input(() => base, { costs }), 'breakeven')?.level).toBe('danger')
    const facts = makeFacts({ goals: [{ month: '2026-11', visits: null, fresh: null, revenue: 200_000_000 }] })
    expect(find(input(() => base, { facts }), 'goal')?.level).toBe('danger')
  })
  it('AC-13207.6: 작년 같은 때도 줄었으면 한 단계 낮추고 표시한다', () => {
    const lastYear = '2025-11-03'
    const dip = (d: string) => (d >= RECENT || (d >= lastYear && d < '2025-12-01') ? { ...base, revenue: 4_000_000 } : base)
    const s = find(input(dip, {}, '2025-09-01'), 'revenue')
    expect(s).toMatchObject({ level: 'watch', seasonal: true })
    expect(s?.detail).toContain('작년 이맘때도 줄었어요')
    const mild = signalsOf(input((d) => (dip(d).revenue < 5_000_000 ? { ...base, revenue: 4_500_000 } : base), {}, '2025-09-01'))
    expect(mild.signals.filter((x) => x.kind === 'revenue')).toEqual([])
    expect(mild.notes.join()).toContain('작년 이맘때도')
  })
  it('AC-13212.6: 질문과 제안에 치료·재방문을 늘리라는 말이 없다', () => {
    const many = input((d) => after(d, { revenue: 3_000_000, visits: 70, fresh: 8, back30: 3 }))
    for (const s of signalsOf(many).signals) expect(`${s.ask} ${s.tip}`).not.toMatch(/(치료|재방문|주사|시술)[을를율]? ?(더 )?(늘리|권하|유도)/)
  })
})

describe('의원 상태와 차례(healthOf · rankClinics)', () => {
  it('AC-13207.4: 위험 · 주의 · 정상 · 자료 없음', () => {
    expect(healthOf(input((d) => after(d, { revenue: 4_000_000 }))).status).toBe('danger')
    expect(healthOf(input((d) => after(d, { revenue: 4_500_000 }))).status).toBe('watch')
    expect(healthOf(input(() => base)).status).toBe('ok')
    const none = healthOf(input((d) => (d > '2026-11-10' ? null : base)))
    expect(none.status).toBe('none')
    expect(none.reasons.join()).toMatch(/14일/)
  })
  it('AC-13207.1: 문 여는 날 사흘째 숫자가 안 들어오면 알린다', () => {
    expect(find(input((d) => (d > '2026-11-25' ? null : base)), 'stale')?.level).toBe('watch')
  })
  it('AC-13207.5: 신호 무게·영향·늦은 과제·마지막 방문으로 차례를 정하고 까닭을 준다', () => {
    const bad = healthOf(input((d) => after(d, { revenue: 4_000_000 })))
    const mild = healthOf(input((d) => after(d, { revenue: 4_500_000 })))
    const busy = healthOf(input(() => base), { overdue: 2, lastVisit: '2026-08-01' })
    expect(busy.reasons).toEqual(expect.arrayContaining([expect.stringMatching(/기한이 지난 중요한 과제 2개/), expect.stringMatching(/121일/)]))
    expect(rankClinics([mild, busy, bad]).map((h) => h.score)).toEqual([bad.score, busy.score, mild.score].sort((a, b) => b - a))
    expect(bad.score).toBeGreaterThan(mild.score)
  })
  it('AC-13210.5: 두 곳 넘게, 그리고 30% 넘는 의원에 함께 나온 문제를 묶는다', () => {
    const bad = (id: string) => ({ ...healthOf(input((d) => after(d, { revenue: 4_000_000 }))), id })
    const ok = (id: string) => ({ ...healthOf(input(() => base)), id })
    expect(commonProblems([bad('a'), bad('b'), ok('c')])).toMatchObject([{ kind: 'revenue', clinics: ['a', 'b'] }])
    expect(commonProblems([bad('a'), ok('b'), ok('c')])).toEqual([])
    expect(commonProblems([bad('a'), bad('b'), ...['c', 'd', 'e', 'f', 'g'].map(ok)])).toEqual([])
  })
})
