import { describe, expect, it } from 'vitest'
import type { ClinicInput, ConsultTask, DayRow, Saving } from '@/types/consulting'
import { makeFacts, makeInput, makeMonth, makeSeries, makeTask } from './fixtures'
import { ledgerOf, outcomeOf, outcomesOf, verdictLists, type Outcome, type OutcomeDone } from './outcome'
import { sumOf } from './period'

const TODAY = '2026-12-13'
const START = '2026-10-12' // 앞 8주 8.17~10.11, 뒤 8주 10.12~12.6
const base = { visits: 100, fresh: 10, revenue: 5_000_000, cohort: 10, back7: 3, back14: 4, back30: 5 }
type Patch = Partial<DayRow>
const clinic = (id: string, after: Patch = {}, { before = {}, from = '2025-06-01', lastYear = {}, ...patch }: { before?: Patch; lastYear?: Patch; from?: string } & Partial<ClinicInput> = {}) =>
  makeInput({
    series: makeSeries({ id, from, to: '2026-12-12', day: (d) => ({ ...base, ...(d >= START ? after : d >= '2026-01-01' ? before : d >= '2025-10-13' ? lastYear : {}) }) }),
    today: TODAY,
    ...patch,
  })
const task = (patch: Partial<ConsultTask> = {}) => makeTask({ id: 't1', title: '네이버 정보 고치기', metric: 'fresh', startedOn: START, status: 'doing', ...patch })
const others = (n: number, fresh: number) => Array.from({ length: n }, (_, i) => clinic(`o${i}`, { fresh: fresh * 2 }, { before: { fresh: 20 } }))
const done = (o: Outcome): OutcomeDone => {
  if (o.state !== 'done') throw new Error(o.why)
  return o
}
const run = (t: ConsultTask, input: ClinicInput, rest: ClinicInput[] = [], tasks: ConsultTask[] = []) => outcomeOf({ task: t, input, others: rest, tasks })

describe('시행 전후(outcome)', () => {
  it('AC-13218.1: 시행 전 8주와 뒤 8주를 하루 평균으로 견주고, 합계 지표도 하루 평균으로 바꿔 본다', () => {
    const o = done(run(task(), clinic('c1', { fresh: 12 })))
    expect(o.windows).toEqual({ kind: 'weeks', before: { from: '2026-08-17', to: '2026-10-11' }, after: { from: START, to: '2026-12-06' } })
    expect(o.metric).toBe('freshPerDay')
    expect([o.before.value, o.after.value]).toEqual([10, 12])
    expect(o.change).toEqual({ kind: 'rate', value: 20, good: true })
    expect(o.sentences[0]).toBe('하루 평균 신환이 시행 전 8주 10명에서 시행 뒤 8주 12명으로 20% 늘었어요.')
  })
  it('AC-13218.1: 목표 달성률 = (지금 − 앞) ÷ (목표 − 앞). 합계로 적은 한 달 목표는 하루 평균으로 나눈다', () => {
    const input = clinic('c1', { fresh: 12 })
    expect(done(run(task({ metric: 'freshPerDay', target: 14 }), input)).progress).toMatchObject({ pct: 50 })
    const open = (sumOf(input.series, { from: '2026-08-17', to: '2026-10-11' }, input.facts, TODAY).openDays / 56) * 30.4
    const monthly = done(run(task({ metric: 'fresh', target: 14 * open }), input)).progress
    expect(monthly && 'pct' in monthly ? monthly.pct : null).toBeCloseTo(50, 6)
    // 비율 지표와 낮을수록 좋은 지표
    expect(done(run(task({ metric: 'revisit30', target: 70 }), clinic('c1', { back30: 6 }))).progress).toMatchObject({ pct: 50 })
    expect(done(run(task({ metric: 'freshPerDay', target: 11 }), input)).progress).toMatchObject({ pct: 200, text: expect.stringMatching(/닿았어요/) })
    expect(done(run(task({ metric: 'freshPerDay', target: 14 }), clinic('c1', { fresh: 8 }))).progress).toMatchObject({ pct: -50, text: expect.stringMatching(/아직/) })
    expect(done(run(task({ metric: 'freshPerDay', target: 9 }), input)).progress).toMatchObject({ why: expect.stringMatching(/시행 전에 이미/) })
    expect(done(run(task({ target: null }), input)).progress).toMatchObject({ why: expect.stringMatching(/목표/) })
  })
  it('AC-13218.1: 시행 뒤 숫자가 든 날이 10일보다 적으면 ‘아직 일러요’이고 변화를 내지 않는다', () => {
    const o = run(task({ startedOn: '2026-12-05' }), clinic('c1', { fresh: 12 }))
    expect(o).toMatchObject({ state: 'early', label: '아직 일러요', days: 7 })
    expect(JSON.stringify(o)).not.toMatch(/change|effect/)
  })
  it('AC-13218.1 · AC-13205.3: 숫자가 빠진 날이 있으면 문 연 날 · 인건비율처럼 합으로 세는 지표는 견주지 않고 까닭을 준다', () => {
    const holed = makeInput({ series: makeSeries({ from: '2025-06-01', to: '2026-12-12', day: (d) => (d >= '2026-09-01' && d <= '2026-09-12' ? null : base) }), today: TODAY })
    expect(run(task({ metric: 'openDays' }), holed)).toMatchObject({ state: 'none', why: expect.stringMatching(/숫자가 빠진 날이 견준 때 \d+일/) })
    expect(run(task({ metric: 'fresh' }), holed).state).toBe('done') // 하루 평균은 견준다
    // 다른 의원 쪽이 빠졌으면 그 의원만 뺀다
    const rest = [...others(3, 10.5), { ...holed, clinic: { ...holed.clinic, id: 'hole' } }]
    expect(done(run(task({ metric: 'openDays' }), clinic('c1'), rest)).peers?.n).toBe(3)
  })
  it('AC-13218.1 · AC-13212.3: 회사 부담금이 든 달과 안 든 달의 인건비는 견주지 않는다', () => {
    const pay = (after: number | null) => ['2026-08', '2026-09', '2026-10', '2026-11'].map((month) => ({ month, staff: 20_000_000, employer: month >= '2026-10' ? after : null, byJob: {} }))
    const of = (after: number | null) => run(task({ metric: 'laborCost', startedOn: '2026-10-01' }), clinic('c1', {}, { facts: makeFacts({ pay: pay(after) }) }))
    expect(of(2_000_000)).toMatchObject({ state: 'none', why: expect.stringMatching(/회사 부담금/) })
    expect(of(null).state).toBe('done')
  })
  it('AC-13218.1: 30일이 안 지난 신환은 재방문율에 넣지 않는다', () => {
    expect(run(task({ metric: 'revisit30', startedOn: '2026-11-10' }), clinic('c1', { back30: 9 }))).toMatchObject({ state: 'early', label: '아직 일러요' })
    const o = done(run(task({ metric: 'revisit30' }), clinic('c1', { back30: 6 })))
    expect(o.change).toEqual({ kind: 'point', value: 10, good: true })
    expect(o.notes.join()).toMatch(/시행 바로 앞/) // 시행 앞 30일 신환은 시행 뒤에 다시 왔을 수 있다
  })
  it('AC-13218.1: 지표나 시행일이 없거나, 아직 시행 전이거나, 시행 전 숫자가 모자라면 까닭을 준다', () => {
    const input = clinic('c1')
    for (const [patch, why] of [[{ metric: null }, /기준 지표/], [{ startedOn: null }, /시행일/], [{ startedOn: '2026-12-20' }, /아직/]] as const) expect(run(task(patch), input)).toMatchObject({ state: 'none', why: expect.stringMatching(why) })
    expect(run(task(), clinic('c1', {}, { from: '2026-10-05' }))).toMatchObject({ state: 'none', why: expect.stringMatching(/시행 전/) })
  })
  it('AC-13218.1: 인건비율처럼 달 단위 지표는 시행한 달을 빼고 앞뒤 두 달을 견준다', () => {
    const pay = ['2026-08', '2026-09', '2026-10', '2026-11'].map((month) => ({ month, staff: month === '2026-11' ? 24_000_000 : 30_000_000, employer: null, byJob: {} }))
    const o = done(run(task({ metric: 'laborCost' }), clinic('c1', {}, { facts: makeFacts({ pay }) })))
    expect(o.windows).toEqual({ kind: 'months', before: { from: '2026-08-01', to: '2026-09-30' }, after: { from: '2026-11-01', to: '2026-11-30' } })
    expect([o.before.value, o.after.value]).toEqual([30_000_000, 24_000_000])
    expect(o.effect).toMatchObject({ won: 6_000_000, kind: 'save', basis: 'estimate' })
    expect(run(task({ metric: 'laborCost', startedOn: '2026-11-12' }), clinic('c1', {}, { facts: makeFacts({ pay }) }))).toMatchObject({ state: 'early' })
  })
})

describe('함께 달라진 것 빼기', () => {
  it('AC-13218.2: 같은 때 다른 의원 변화의 가운데값과 작년 같은 때 변화를 함께 주고, 다른 의원 몫을 뺀 값을 낸다', () => {
    const input = clinic('c1', { fresh: 12 }, { lastYear: { fresh: 11 } })
    const o = done(run(task(), input, others(3, 10.5)))
    expect(o.peers).toEqual({ value: 5, n: 3 })
    expect(o.lastYear?.value).toBeCloseTo(10, 6)
    expect(o.net).toEqual({ value: 15, minus: 'peers' })
    expect(o.sentences.join(' ')).toMatch(/다른 의원 3곳은 가운데값으로 5% 늘었어요.*작년 이맘때는 10% 늘었어요.*15% 더 늘었어요/)
  })
  it('AC-13218.2: 다른 의원이 세 곳보다 적으면 작년 같은 때를 빼고, 둘 다 없으면 아무것도 빼지 않았다고 밝힌다', () => {
    const o = done(run(task(), clinic('c1', { fresh: 12 }, { lastYear: { fresh: 11 } }), others(2, 10.5)))
    expect(o.peers).toBeNull()
    expect(o.peersWhy).toMatch(/2곳/)
    expect(o.net.minus).toBe('lastYear')
    expect(o.net.value).toBeCloseTo(10, 6)
    const bare = done(run(task(), clinic('c1', { fresh: 12 }, { from: '2026-08-01' })))
    expect(bare.net).toEqual({ value: 20, minus: null })
    expect(bare.sentences.join(' ')).toMatch(/아무것도 빼지 않은/)
  })
  it('AC-13218.2: 값이 줄었어도 다른 의원이 더 줄었으면 ‘덜 줄었어요’라고 적는다', () => {
    const text = (fresh: number, rest: number) => done(run(task(), clinic('c1', { fresh }), others(3, rest))).sentences.join(' ')
    expect(text(9, 8)).toMatch(/빼면 10% 덜 줄었어요/)
    expect(text(8, 9)).toMatch(/빼면 10% 더 줄었어요/)
    expect(text(11, 12)).toMatch(/빼면 10% 덜 늘었어요/)
    expect(text(11, 11)).toMatch(/빼면 거의 차이가 없어요/)
  })
  it('AC-13218.2: 어느 글에도 확정하거나 까닭을 단정하는 말이 없고, 실제 값과 추정을 나눠 표시한다', () => {
    const outs = [done(run(task(), clinic('c1', { fresh: 12 }), others(4, 10.5))), done(run(task(), clinic('c1', { fresh: 7 }), others(4, 10.5))), done(run(task({ metric: 'revisit30' }), clinic('c1', { back30: 3 })))]
    for (const o of outs) {
      expect(JSON.stringify(o)).not.toMatch(/때문|덕분|확정|증명|입증|효과를 냈|성공|원인/)
      expect(o.sentences.at(-1)).toMatch(/함께 달라진 숫자예요/)
      expect([o.before.basis, o.after.basis]).toEqual(['actual', 'actual'])
      if ('won' in o.effect) expect(o.effect.basis).toBe('estimate')
    }
  })
  it('AC-13218.4: 추정 효과는 남은 차이에 해당하는 한 달 금액이다. 재방문에는 금액을 매기지 않는다', () => {
    const input = clinic('c1', { fresh: 12 })
    const open = (sumOf(input.series, { from: '2026-08-17', to: '2026-10-11' }, input.facts, TODAY).openDays / 56) * 30.4
    expect(done(run(task(), input, others(3, 10.5))).effect).toMatchObject({ won: Math.trunc(0.15 * 10 * 50_000 * open), kind: 'gain', basis: 'estimate' })
    expect(done(run(task({ metric: 'revisit30' }), clinic('c1', { back30: 6 }))).effect).toMatchObject({ why: expect.stringMatching(/금액/) })
  })
})

describe('겹친 일', () => {
  it('AC-13218.4: 남은 차이가 ‘거의 차이가 없어요’이면 금액으로 바꾸지 않아 추정에 쌓이지 않는다', () => {
    const outcome = run(task(), clinic('c1', { fresh: 11 }), others(3, 11))
    expect(done(outcome).effect).toMatchObject({ why: expect.stringMatching(/거의 차이가 없어/) })
    expect(ledgerOf([{ task: task(), outcome }], [], '2026-12-12').months.every((m) => m.estimateSum === 0)).toBe(true)
  })
  it('AC-13218.3: 공휴일·휴진·원장님 휴무·원장님 바뀜·같은 창의 다른 과제를 알린다', () => {
    const facts = makeFacts({ closedDates: ['2026-11-03', '2026-11-04'], offs: [{ day: '2026-11-10', doctorId: 'd1', part: null }, { day: '2026-11-11', doctorId: 'd1', part: 'am' }] })
    const doc = (name: string) => ({ name, key: `d:${name}`, days: 20 })
    const months = [makeMonth('2026-08', [doc('김가나'), doc('이다라')]), makeMonth('2026-09', [doc('김가나'), doc('이다라')]), makeMonth('2026-10', [doc('김가나'), doc('이다라')]), makeMonth('2026-11', [doc('김가나'), doc('박마바'), { ...doc('하루대진'), days: 1 }])]
    const rest = [
      task(),
      makeTask({ id: 't2', title: '토요일 진료 늘리기', startedOn: '2026-11-02' }),
      makeTask({ id: 't3', title: '작년 과제', startedOn: '2025-11-02' }),
      makeTask({ id: 't4', title: '남의 의원', clinicId: 'x', startedOn: '2026-11-02' }),
      makeTask({ id: 't5', title: '날 없는 과제' }),
    ]
    const o = done(run(task(), clinic('c1', { fresh: 12 }, { facts, months }), [], rest))
    const text = o.overlaps.map((x) => x.text).join(' / ')
    expect(o.overlaps.map((x) => x.kind)).toEqual(['holiday', 'closed', 'off', 'doctor', 'doctor', 'task'])
    expect(text).toMatch(/공휴일.*시행 전 7일.*뒤 0일/)
    expect(text).toMatch(/휴진.*0일.*2일/)
    expect(text).toMatch(/쉰 날.*0일.*1\.5일/)
    expect(text).toContain('박마바')
    expect(text).toContain('이다라')
    expect(text).not.toContain('하루대진')
    expect(text).toContain('토요일 진료 늘리기')
    expect(text).not.toMatch(/작년 과제|남의 의원|날 없는/)
    expect(o.sentences.join(' ')).toMatch(/이 기간에 함께 달라진 것/)
  })
  it('AC-13218.3: 겹친 일이 없으면 빈 목록이고, 숫자가 빠진 날은 따로 알린다', () => {
    const start = '2026-11-02' // 앞 8주 9.7~11.1 — 추석이 들어 있다
    const o = done(run(task({ startedOn: start }), clinic('c1', {}, { facts: makeFacts({ hours: makeFacts().hours }) })))
    expect(o.overlaps.filter((x) => x.kind !== 'holiday')).toEqual([])
    const gap = clinic('c1')
    gap.series.days = gap.series.days.filter((d) => d.day !== '2026-11-12')
    expect(done(run(task(), gap)).notes.join()).toMatch(/숫자가 빠진 날.*뒤 1일/)
  })
})

describe('절감액과 추정 효과 쌓기', () => {
  const saving = (taskId: string, month: string, amount: number): Saving => ({ taskId, clinicId: 'c1', month, amount, note: null })
  it('AC-13218.4: 실제 절감과 추정 효과를 달마다 따로 쌓고 서로 더하지 않는다', () => {
    const input = clinic('c1', { fresh: 12 })
    const items = outcomesOf([task()], { c1: input })
    const won = items[0].outcome.state === 'done' && 'won' in items[0].outcome.effect ? items[0].outcome.effect.won : 0
    const l = ledgerOf(items, [saving('t1', '2026-11', 300_000), saving('t9', '2026-12', 200_000)], TODAY)
    expect(l.months.map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(l.months.map((m) => m.actual)).toEqual([0, 300_000, 200_000])
    expect(l.months.map((m) => m.actualSum)).toEqual([0, 300_000, 500_000])
    expect(l.months.map((m) => m.estimate)).toEqual([Math.trunc((won * 20) / 31), won, Math.trunc((won * 12) / 31)]) // 시행한 날부터 어제까지
    expect(l.months[2].estimateSum).toBe(l.estimate)
    expect(l.actual).toBe(500_000)
    expect(Object.keys(l)).not.toContain('total')
  })
  it('AC-13218.4: 같은 의원에서 같은 돈을 보는 과제 둘은 달마다 큰 하나만 추정에 넣는다', () => {
    const input = clinic('c1', { fresh: 12, visits: 130, revenue: 6_500_000 })
    const tasks = [task(), task({ id: 't2', metric: 'visits', title: '접수 순서 바꾸기' })]
    const both = ledgerOf(outcomesOf(tasks, { c1: input }), [], TODAY)
    const one = ledgerOf(outcomesOf([tasks[1]], { c1: input }), [], TODAY)
    expect(both.estimate).toBe(one.estimate)
    expect(both.notes.join()).toMatch(/큰 하나만/)
  })
  it('AC-13218.4: 쌓을 것이 없으면 빈 달 목록이다', () => {
    expect(ledgerOf([], [], TODAY)).toMatchObject({ months: [], actual: 0, estimate: 0 })
  })
})

describe('성공 · 실패 사례', () => {
  it('AC-13218.5: 결과를 정한 과제를 성공·일부·실패·모름으로 나누고 새 것부터, 의원마다 이력으로도 준다', () => {
    const tasks = [
      makeTask({ id: 'a', verdict: 'success', doneOn: '2026-09-01', status: 'done' }),
      makeTask({ id: 'b', verdict: 'success', doneOn: '2026-11-01', status: 'done', clinicId: 'c2' }),
      makeTask({ id: 'c', verdict: 'fail', startedOn: '2026-10-01' }),
      makeTask({ id: 'd' }),
      makeTask({ id: 'e', verdict: 'unclear', doneOn: '2026-10-05', status: 'done' }),
    ]
    const { lists, byClinic } = verdictLists(tasks)
    expect(Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.map((t) => t.id)]))).toEqual({ success: ['b', 'a'], partial: [], fail: ['c'], unclear: ['e'] })
    expect(byClinic.c1.map((t) => t.id)).toEqual(['e', 'c', 'a'])
    expect(byClinic.c2.map((t) => t.id)).toEqual(['b'])
  })
})
