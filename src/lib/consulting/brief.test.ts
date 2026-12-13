import { describe, expect, it } from 'vitest'
import type { ConsultNotes, ConsultTask, DayRow, Signal, Visit } from '@/types/consulting'
import { briefOf } from './brief'
import { makeInput, makeSeries } from './fixtures'

const TODAY = '2026-12-13'
const visit = (patch: Partial<Visit> = {}): Visit => ({
  id: 'v1', clinicId: 'c1', kind: 'visit', status: 'done', day: '2026-11-12', nextDay: null, title: '방문', attendee: null, summary: null, requests: null, state: null, createdAt: '2026-11-12T05:00:00Z', ...patch,
})
const task = (patch: Partial<ConsultTask> = {}): ConsultTask => ({
  id: 't1', clinicId: 'c1', visitId: null, kind: 'task', category: 'other', title: '신환 경로 적기', detail: null, owner: null, priority: 'mid', due: null, status: 'open', doneOn: null,
  metric: null, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false, createdAt: '2026-11-01T05:00:00Z', updatedAt: '2026-11-01T05:00:00Z', ...patch,
})
const signal = (patch: Partial<Signal> = {}): Signal => ({
  id: 'fee', kind: 'fee', level: 'danger', title: '내원은 늘었는데 매출이 줄었어요', detail: '', since: null, evidence: [], rule: '', won: null, subject: null, seasonal: false, ask: '쉬고 있는 장비가 있을까요?', tip: '', ...patch,
})
const notes = (patch: Partial<ConsultNotes> = {}): Pick<ConsultNotes, 'visits' | 'tasks'> => ({ visits: [], tasks: [], ...patch })
// 방문한 날(11월 12일)까지 하루 100명 · 500만 원, 그 뒤 하루 90명 · 600만 원
const day = (d: string): Partial<DayRow> => (d <= '2026-11-12' ? { visits: 100, fresh: 10, revenue: 5_000_000, cohort: 10, back14: 5 } : { visits: 90, fresh: 12, revenue: 6_000_000, cohort: 12, back14: 3 })
const input = makeInput({ series: makeSeries({ from: '2026-06-01', to: '2026-12-12', day }), today: TODAY })
const numberOf = (id: string, n = notes({ visits: [visit()] })) => {
  const found = briefOf(input, { signals: [] }, n).numbers.find((m) => m.id === id)!
  return [found.now.value, found.prev.value, found.change?.value]
}

describe('방문 전 한 장(briefOf)', () => {
  it('AC-13217.7: 마지막으로 끝난 방문 뒤와 그 앞 같은 날 수를 하루 평균으로 견준다', () => {
    const brief = briefOf(input, { signals: [] }, notes({ visits: [visit(), visit({ id: 'v0', day: '2026-08-01' })] }))
    expect(brief.last?.id).toBe('v1')
    expect(brief.since).toBe('visit')
    expect(brief.now).toEqual({ from: '2026-11-13', to: '2026-12-12' })
    expect(brief.prev).toEqual({ from: '2026-10-14', to: '2026-11-12' })
    expect(brief.basis).toContain('11월 12일')
    expect(numberOf('revenuePerDay')).toEqual([6_000_000, 5_000_000, 20])
    expect(numberOf('visitsPerDay')).toEqual([90, 100, -10])
    expect(numberOf('freshPerDay')).toEqual([12, 10, 20])
    expect(numberOf('revisit14')).toEqual([25, 50, -25])
  })
  it('AC-13217.7: 방문한 적이 없으면 그렇다고 말하고 최근 4주와 그 앞 4주로 견준다', () => {
    const brief = briefOf(input, { signals: [] }, notes({ visits: [visit({ status: 'canceled' }), visit({ id: 'v2', kind: 'call' }), visit({ id: 'v3', clinicId: 'other' })] }))
    expect(brief.last).toBeNull()
    expect(brief.since).toBe('weeks')
    expect(brief.now).toEqual({ from: '2026-11-15', to: '2026-12-12' })
    expect(brief.prev).toEqual({ from: '2026-10-18', to: '2026-11-14' })
    expect(brief.basis).toContain('아직 다녀온 기록이 없어요')
  })
  it('AC-13217.7: 지난 방문이 며칠 전이거나 너무 오래됐으면 억지로 견주지 않고 4주씩 보며 까닭을 말한다', () => {
    const few = briefOf(input, { signals: [] }, notes({ visits: [visit({ day: '2026-12-10' })] }))
    expect([few.since, few.last?.day]).toEqual(['weeks', '2026-12-10'])
    expect(few.basis).toContain('2일')
    const today = briefOf(input, { signals: [] }, notes({ visits: [visit({ day: TODAY })] }))
    expect(today.since).toBe('weeks')
    const old = briefOf(input, { signals: [] }, notes({ visits: [visit({ day: '2026-01-05' })] }))
    expect(old.since).toBe('weeks')
    expect(old.now.from).toBe('2026-11-15')
  })
  it('AC-13217.7: 열린 과제와 늦은 과제를 나누고 급한 차례로 놓는다. 방문 뒤 끝낸 과제도 있다', () => {
    const brief = briefOf(input, { signals: [] }, notes({
      visits: [visit()],
      tasks: [
        task({ id: 'low', priority: 'low' }), task({ id: 'late', due: '2026-12-10' }), task({ id: 'high', priority: 'high', due: '2026-12-30' }), task({ id: 'soon', due: '2026-12-13' }),
        task({ id: 'done', status: 'done', doneOn: '2026-11-20' }), task({ id: 'old', status: 'done', doneOn: '2026-11-01' }), task({ id: 'drop', status: 'dropped' }), task({ id: 'no', clinicId: 'other' }),
      ],
    }))
    expect(brief.late.map((t) => t.id)).toEqual(['late'])
    expect(brief.open.map((t) => t.id)).toEqual(['high', 'soon', 'low'])
    expect(brief.finished.map((t) => t.id)).toEqual(['done'])
  })
  it('AC-13217.7: 지난 요청은 줄마다 나오고 과제로 만든 것은 그 과제와 이어진다', () => {
    const brief = briefOf(input, { signals: [] }, notes({
      visits: [visit({ requests: '- 신환 경로 적기\n안내판 바꾸기' }), visit({ id: 'v2', kind: 'call', day: '2026-12-02', requests: '야간 진료 검토' })],
      tasks: [task({ visitId: 'v1', status: 'doing' })],
    }))
    expect(brief.requests.map((r) => [r.day, r.text, r.task?.id ?? null])).toEqual([['2026-12-02', '야간 진료 검토', null], ['2026-11-12', '신환 경로 적기', 't1'], ['2026-11-12', '안내판 바꾸기', null]])
  })
  it('AC-13217.7: 여쭤볼 것은 신호의 물음(겹치면 하나)과 늦은 과제다', () => {
    const brief = briefOf(input, { signals: [signal(), signal({ id: 'x', title: '또' }), signal({ id: 'y', ask: '광고를 바꾸셨나요?', title: '신환' })] }, notes({ visits: [visit()], tasks: [task({ due: '2026-12-10' })] }))
    expect(brief.asks.map((a) => a.text)).toEqual(['쉬고 있는 장비가 있을까요?', '광고를 바꾸셨나요?', '12월 10일까지 하기로 한 ‘신환 경로 적기’, 어디까지 됐나요?'])
    expect(brief.asks[0].from).toBe('내원은 늘었는데 매출이 줄었어요')
  })
  it('AC-13217.7: 숫자가 없으면 0이 아니라 없음과 까닭이다', () => {
    const empty = briefOf(makeInput({ series: makeSeries({ from: '2026-06-01', to: '2026-12-12', day: () => null }), today: TODAY }), null, notes())
    for (const one of empty.numbers) {
      expect(one.now.value).toBeNull()
      expect(one.change).toBeNull()
    }
    expect(empty.signals).toEqual([])
  })
  it('AC-13217.7: 다음 방문 날이 함께 나온다', () => {
    expect(briefOf(input, null, notes({ visits: [visit({ nextDay: '2026-12-15' })] })).next).toMatchObject({ day: '2026-12-15' })
  })
})
