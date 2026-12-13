import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { Clinic, ClinicInput, ConsultTask, Health, Signal, Visit } from '@/types/consulting'
import { makeFacts, makeInput, makeSeries } from './fixtures'
import { clinicRows, sortRows, summaryOf, taskFromSignal, todayList, type SituationInput } from './situation'

// 종합상황실 셈(spec consulting REQ-13210)

const TODAY = '2026-12-13'
const A: Clinic = { id: 'a', name: '가나정형외과', own: true, region: '부산' }
const B: Clinic = { id: 'b', name: '다라통증의학과', own: false, region: '경남' }
const C: Clinic = { id: 'c', name: '마바의원', own: false, region: '경남' }
/** 최근 28일은 now, 그 앞은 before */
const input = (clinic: Clinic, now: number, before: number): ClinicInput => ({
  ...makeInput({
    series: makeSeries({ id: clinic.id, from: '2026-09-01', to: addDays(TODAY, -1), day: (day) => ({ visits: day >= addDays(TODAY, -28) ? now : before, fresh: 10, revenue: (day >= addDays(TODAY, -28) ? now : before) * 50_000 }) }),
    facts: makeFacts({ id: clinic.id }),
    today: TODAY,
  }),
  clinic,
})
const signal = (over: Partial<Signal> = {}): Signal => ({
  id: 'revenue', kind: 'revenue', level: 'danger', title: '하루 평균 매출이 줄었어요', detail: '16% 줄었어요', since: '2026-11-16', evidence: [{ label: '최근 4주', value: '하루 400만 원' }], rule: '15% 넘게', won: 5_000_000,
  subject: null, seasonal: false, ask: '달라진 것이 있었나요?', tip: '날 수를 먼저 봐요', ...over,
})
const health = (id: string, over: Partial<Health> = {}): Health => ({ id, status: 'ok', signals: [], notes: [], score: 0, reasons: [], ...over })
const task = (over: Partial<ConsultTask>): ConsultTask => ({
  id: 't', clinicId: 'a', visitId: null, kind: 'task', category: 'other', title: '과제', detail: null, owner: null, priority: 'mid', due: null, status: 'open', doneOn: null,
  metric: null, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false, createdAt: '', updatedAt: '', ...over,
})
const visit = (over: Partial<Visit>): Visit => ({ id: 'v', clinicId: 'a', kind: 'visit', status: 'done', day: '2026-12-01', nextDay: null, title: '방문', attendee: null, summary: null, requests: null, state: null, createdAt: '', ...over })
const all = (over: Partial<SituationInput> = {}): SituationInput => ({
  today: TODAY, clinics: [A, B, C], inputs: { a: input(A, 80, 100), b: input(B, 120, 100) },
  health: { a: health('a', { status: 'danger', signals: [signal()], score: 50 }), b: health('b') },
  tasks: [], visits: [], ...over,
})

describe('맨 위 숫자(summaryOf)', () => {
  it('AC-13205.3: 며칠 숫자가 빠진 의원의 4주 증감은 하루 평균으로 맞춰 견준다', () => {
    const flat = input(A, 100, 100)
    const days = flat.series.days.filter((d) => d.day < '2026-12-10')
    const one = all({ clinics: [A], inputs: { a: { ...flat, series: { ...flat.series, days } } } })
    expect(summaryOf(one).revenue?.change?.value).toBeCloseTo(0, 6)
    expect(clinicRows(one)[0]!.revenue.change?.value).toBeCloseTo(0, 6)
  })
  it('AC-13210.1: 의원 수·상태별 수·4주 매출과 증감·신환·재진·열린 과제·늦은 과제', () => {
    const s = summaryOf(all({ tasks: [task({ id: '1', due: '2026-12-12' }), task({ id: '2', status: 'doing', due: '2026-12-13' }), task({ id: '3', status: 'done' }), task({ id: '4', status: 'dropped', due: '2026-12-01' })] }))
    expect(s.total).toBe(3)
    expect(s.byStatus).toEqual({ danger: 1, watch: 0, ok: 1, none: 1 })
    // 80명 · 120명 × 5만 원 × 문 연 날 수 → 앞 4주 100 · 100과 같음
    expect(s.revenue?.now).toBe(s.revenue?.prev)
    expect(s.revenue?.change?.value).toBe(0)
    expect(s.fresh?.now).toBeGreaterThan(0)
    expect(s.back?.now).toBeGreaterThan(0)
    expect(s.counted).toBe(2)
    expect([s.openTasks, s.lateTasks]).toEqual([2, 1])
  })
  it('AC-13210.1: 앞 4주 숫자가 없는 의원은 두 기간 모두에서 빼고 몇 곳을 셌는지 준다', () => {
    const young = { ...input(B, 120, 100) }
    young.series = makeSeries({ id: 'b', from: addDays(TODAY, -20), to: addDays(TODAY, -1), day: () => ({ visits: 500, fresh: 10, revenue: 90_000_000 }) })
    const s = summaryOf(all({ inputs: { a: input(A, 80, 100), b: young } }))
    expect(s.counted).toBe(1)
    expect(s.revenue!.now).toBeLessThan(s.revenue!.prev!)
  })
  it('AC-13210.1: 숫자가 하나도 없으면 0이 아니라 없음이다', () => {
    const s = summaryOf(all({ inputs: {}, health: {} }))
    expect(s.revenue).toBeNull()
    expect(s.byStatus.none).toBe(3)
  })
})

describe('의원 표(clinicRows · sortRows)', () => {
  it('AC-13210.3: 의원마다 상태·증감·가장 큰 신호·마지막 컨설팅 날·열린 과제가 있고, 자료 없는 의원도 줄로 남는다', () => {
    const rows = clinicRows(all({ visits: [visit({ day: '2026-11-01' }), visit({ id: 'v2', day: '2026-12-05' }), visit({ id: 'v3', day: '2026-12-20', status: 'planned' })], tasks: [task({})] }))
    expect(rows.map((r) => r.clinic.id)).toEqual(['a', 'b', 'c'])
    const [a, , c] = rows
    expect(a!.top?.title).toBe('하루 평균 매출이 줄었어요')
    expect(a!.lastVisit).toBe('2026-12-05')
    expect(a!.openTasks).toBe(1)
    expect(a!.revenue.change!.value).toBeCloseTo(-20, 0)
    expect(c!.status).toBe('none')
    expect(c!.revenue.value).toBeNull()
  })
  it('AC-13210.3: 칸마다 차례를 바꿀 수 있고 값이 없는 의원은 늘 끝이다', () => {
    const rows = clinicRows(all())
    expect(sortRows(rows, 'revenue', 'down').map((r) => r.clinic.id)).toEqual(['b', 'a', 'c'])
    expect(sortRows(rows, 'revenue', 'up').map((r) => r.clinic.id)).toEqual(['a', 'b', 'c'])
    expect(sortRows(rows, 'name', 'up').map((r) => r.clinic.name)).toEqual(['가나정형외과', '다라통증의학과', '마바의원'])
    expect(sortRows(rows, 'status', 'down').map((r) => r.clinic.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('오늘 할 일(todayList)', () => {
  it('AC-13210.4: 오늘 방문·오늘까지 과제·7일 안 방문·60일 넘게 안 간 의원이 차례로 나온다', () => {
    const list = todayList(
      all({
        clinics: [A, B, C, { id: 'd', name: '사아의원', own: false, region: '대구' }],
        visits: [visit({ id: 'v1', clinicId: 'a', status: 'planned', day: TODAY, title: '정기 방문' }), visit({ id: 'v2', clinicId: 'd', status: 'planned', day: '2026-12-18' }), visit({ id: 'v3', clinicId: 'b', day: '2026-12-01', nextDay: '2026-12-19' }), visit({ id: 'v4', clinicId: 'c', day: '2026-09-01' }), visit({ id: 'v5', clinicId: 'a', day: '2026-12-01', status: 'canceled', nextDay: TODAY })],
        tasks: [task({ id: 't1', due: TODAY }), task({ id: 't2', due: '2026-12-10', title: '늦은 것' }), task({ id: 't3', due: '2026-12-20' }), task({ id: 't4', due: TODAY, status: 'done' })],
      }),
    )
    expect(list.map((l) => l.kind)).toEqual(['visitToday', 'late', 'due', 'visitSoon', 'visitSoon', 'away'])
    expect(list[1]).toMatchObject({ hand: { task: 't2' }, clinicId: 'a' })
    expect(list[1]!.text).toContain('3일 지났어요')
    expect(list.at(-1)).toMatchObject({ clinicId: 'c' })
    expect(list.at(-1)!.text).toContain('103일')
  })
  it('AC-13210.4: 다음 방문 예정일 뒤로 새 방문을 따로 잡았으면 둘 다 나오지 않고 새로 잡은 것만 나온다', () => {
    const list = todayList(all({ visits: [visit({ id: 'v1', day: '2026-12-01', nextDay: '2026-12-15' }), visit({ id: 'v2', status: 'planned', day: '2026-12-17' })] }))
    expect(list.filter((l) => l.kind === 'visitSoon').map((l) => l.day)).toEqual(['2026-12-17'])
  })
  it('AC-13210.4: 다음 방문을 적은 뒤 이미 다녀왔으면 예정으로 다시 나오지 않는다', () => {
    const list = todayList(all({ visits: [visit({ id: 'v1', day: '2026-12-01', nextDay: '2026-12-14' }), visit({ id: 'v2', day: '2026-12-12' })] }))
    expect(list.filter((l) => l.kind === 'visitSoon')).toEqual([])
  })
  it('AC-13210.4: 전화는 다음 방문을 채우거나 마지막 방문이 되지 않는다', () => {
    const call = (day: string) => visit({ id: 'call', kind: 'call', day, createdAt: '2026-12-05T00:00:00Z' })
    const soon = todayList(all({ visits: [visit({ id: 'v1', day: '2026-12-01', nextDay: '2026-12-15' }), call('2026-12-05')] }))
    expect(soon.find((i) => i.clinicId === 'a')).toMatchObject({ kind: 'visitSoon', day: '2026-12-15' })
    const visits = [visit({ id: 'v1', day: '2026-09-01' }), call('2026-12-01')]
    expect(todayList(all({ visits })).find((i) => i.clinicId === 'a')).toMatchObject({ kind: 'away', day: '2026-09-01' })
    expect(clinicRows(all({ visits }))[0]!.lastVisit).toBe('2026-09-01')
  })
  it('AC-13210.4: 한 번도 간 적 없는 의원은 안 간 날을 지어내지 않고 기록이 없다고 한다', () => {
    const list = todayList(all({ visits: [visit({ clinicId: 'a', day: '2026-12-01' }), visit({ id: 'v2', clinicId: 'b', day: '2026-12-01' })] }))
    expect(list).toEqual([expect.objectContaining({ kind: 'away', clinicId: 'c', text: '컨설팅 기록이 아직 없어요' })])
  })
})

describe('신호 → 과제(taskFromSignal)', () => {
  it('AC-13210.2: 신호 종류에 맞는 분류와 기준 지표가 들어간 첫 값을 만든다', () => {
    expect(taskFromSignal(signal(), 'a')).toMatchObject({ clinicId: 'a', kind: 'problem', category: 'revenue', metric: 'revenuePerDay', priority: 'high' })
    expect(taskFromSignal(signal({ kind: 'cancel', level: 'watch', subject: '도수치료' }), 'a')).toMatchObject({ category: 'booking', metric: 'cancelRate', priority: 'mid' })
    const doc = taskFromSignal(signal({ kind: 'doctorRevisit', subject: '김원장' }), 'a')
    expect(doc).toMatchObject({ category: 'revisit', metric: 'revisit30' })
    expect(doc.detail).toContain('최근 4주')
    // DB 칸은 제목 80자까지다
    expect(taskFromSignal(signal({ title: '가'.repeat(120) }), 'a').title).toHaveLength(80)
  })
})
