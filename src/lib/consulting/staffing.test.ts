import { describe, expect, it } from 'vitest'
import type { OpsVisits } from '@/lib/analytics/board/ops'
import type { StayBar, StayTotals } from '@/lib/analytics/board/stays'
import type { DayShift } from '@/lib/staff/schedule'
import type { CalSlotRow } from '@/types/calendar'
import type { ClinicFacts, ClinicMember } from '@/types/consulting'
import type { VisitHours } from '@/types/stats'
import { makeFacts, makeInput, makeSeries } from './fixtures'
import { bottleneckOf, hoursOfArrivals, staffingOf, type BottleneckParts, type StaffingParts } from './staffing'

const TODAY = '2026-11-30'
const RANGE = { from: '2026-11-02', to: '2026-11-29' } // 월 ~ 일 4주, 공휴일 없음
const SHIFT: DayShift = { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 }
const WEEK: DayShift[] = [SHIFT, SHIFT, SHIFT, SHIFT, SHIFT, null, null]
const member = (id: string, job: ClinicMember['job'] = '간호조무사', patch: Partial<ClinicMember> = {}): ClinicMember => ({ id, job, employment: 'regular', weeklyHours: 40, hiredOn: '2025-01-01', leftOn: null, ...patch })
const plan = (staffId: string, week = WEEK, sat: ClinicFacts['plans'][number]['sat'] = 'every') => ({ staffId, from: '2025-01-01', week, sat })
const team = makeFacts({ members: ['a', 'b', 'c', 'd'].map((id) => member(id, id === 'd' ? '원무' : '간호조무사')), plans: ['a', 'b', 'c', 'd'].map((id) => plan(id)) })

// 9~17시 하루 12명씩, 월요일 9시 40명 · 16시 4명, 토요일 9시 10명
const HOURS = Array.from({ length: 13 }, (_, i) => 8 + i)
const perDay = (weekday: number, hour: number) => {
  if (weekday === 6) return hour === 9 ? 10 : 0
  if (weekday > 6 || hour < 9 || hour > 17 || hour === 13) return 0
  return weekday === 1 && hour === 9 ? 40 : weekday === 1 && hour === 16 ? 4 : 12
}
const hours = (open = 4): VisitHours => ({
  hours: HOURS, unknown: 0, peak: null,
  rows: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, openDays: weekday === 7 ? 0 : open, cells: HOURS.map((h) => perDay(weekday, h) * (weekday === 7 ? 0 : open)) })),
})
const input = (facts: ClinicFacts | null = team) => makeInput({ series: makeSeries({ from: '2026-06-01', to: '2026-11-29', day: () => ({ visits: 100, fresh: 10, revenue: 4_000_000 }) }), facts, today: TODAY })
const parts = (patch: Partial<StaffingParts> = {}): StaffingParts => ({ range: RANGE, hours: hours(), ...patch })
const got = <T extends object>(value: T | { why: string }): T => {
  if ('why' in value) throw new Error(value.why)
  return value
}
const cell = (s: ReturnType<typeof staffingOf>, weekday: number, hour: number) => got(s).cells.find((c) => c.weekday === weekday && c.hour === hour)

describe('시간대별 인력(staffing)', () => {
  it('AC-13221.1: 요일 · 시간마다 직원 한 사람마다 환자 몇 명인지 나온다', () => {
    const s = staffingOf(input(), parts())
    expect(cell(s, 1, 9)).toEqual({ weekday: 1, hour: 9, arrivals: 40, staff: 4, perStaff: 10, level: 'short' })
    expect(cell(s, 2, 9)).toMatchObject({ arrivals: 12, staff: 4, perStaff: 3, level: 'even' })
    expect(cell(s, 1, 16)).toMatchObject({ arrivals: 4, staff: 4, perStaff: 1, level: 'spare' })
    expect(got(s).average).toBeCloseTo((38 * 12 + 44) / (40 * 4), 6)
    expect(got(s).text).toMatch(/월요일 오전 9시.*10명/)
  })
  it('AC-13221.1: 모자란 시간 · 남는 시간 · 같은 인원으로 옮겨 볼 시간이 나온다', () => {
    const s = got(staffingOf(input(), parts()))
    expect(s.short).toMatchObject([{ weekday: 1, from: 9, to: 10, perStaff: 10 }])
    expect(s.spare).toMatchObject([{ weekday: 1, from: 16, to: 17, perStaff: 1 }])
    expect(s.moves).toMatchObject([{ sameDay: true, from: { weekday: 1, hour: 16, perStaff: 1, after: 4 / 3 }, to: { weekday: 1, hour: 9, perStaff: 10, after: 8 } }])
    expect(s.moves[0].text).toMatch(/월요일 오후 4시.*월요일 오전 9시.*8명/)
  })
  it('AC-13221.1: 근무표로는 아무도 없는데 접수가 있는 시간을 따로 알린다', () => {
    const s = got(staffingOf(input(), parts()))
    expect(s.empty).toMatchObject([{ weekday: 6, from: 9, to: 10, arrivals: 10, staff: 0, perStaff: null }])
    // 격주 토요일 근무는 나온 날만큼만 센다(11월 첫째 · 셋째 토요일 = 네 번 가운데 두 번)
    const sat = makeFacts({ members: [member('a')], plans: [plan('a', [...WEEK.slice(0, 5), { start: 540, end: 780, lunchFrom: null, lunchTo: null }, null], '1-3')] })
    expect(cell(staffingOf(input(sat), parts()), 6, 9)).toMatchObject({ staff: 0.5, perStaff: 20 })
  })
  it('AC-13221.1: 직군을 고르면 그 직군만 세고, 그때 없던 사람과 근무표 없는 사람은 세지 않는다', () => {
    expect(cell(staffingOf(input(), parts({ jobs: ['원무'] })), 2, 9)).toMatchObject({ staff: 1, perStaff: 12 })
    const left = makeFacts({ members: [member('a'), member('b', '간호사', { leftOn: '2026-10-31' }), member('e')], plans: [plan('a'), plan('b')] })
    const s = staffingOf(input(left), parts())
    expect(cell(s, 2, 9)?.staff).toBe(1)
    expect(got(s).caveats.join(' ')).toMatch(/근무표가 없는 직원 1명/)
  })
  it('AC-13221.1: 통계 카드 접수 합계로도 같은 답이 나온다', () => {
    const visits = { open: [4, 4, 4, 4, 4, 4, 0], all: { n: 0, wd: [], mn: hours().rows.flatMap((r) => r.cells.flatMap((n, i) => (n > 0 ? [[r.weekday, (8 + i) * 6, n - 1], [r.weekday, (8 + i) * 6 + 5, 1]] : []))) }, byDoc: {}, byRx: {}, byDocRx: {} } satisfies OpsVisits
    expect(hoursOfArrivals(visits).rows).toEqual(hours().rows)
    expect(staffingOf(input(), parts({ hours: null, arrivals: visits }))).toEqual(staffingOf(input(), parts()))
  })
  it('AC-13221.1: 근무표나 접수 시각이 없으면 까닭을 주고, 날이 적은 요일은 견주지 않는다', () => {
    expect(staffingOf(input(makeFacts()), parts())).toEqual({ why: expect.stringContaining('근무표') })
    expect(staffingOf(input(null), parts())).toEqual({ why: expect.any(String) })
    expect(staffingOf(input(), parts({ hours: null }))).toEqual({ why: expect.stringContaining('접수') })
    const short = got(staffingOf(input(), { range: { from: '2026-11-02', to: '2026-11-08' }, hours: hours(1) }))
    expect(short.short).toEqual([])
    expect(short.moves).toEqual([])
    expect(short.caveats.join(' ')).toMatch(/3일/)
  })
  it('AC-13221.1 · AC-13212.6: 사람을 줄이라거나 치료를 늘리라는 말이 없다', () => {
    const s = got(staffingOf(input(), parts()))
    for (const text of [s.text, s.rule, ...s.caveats, ...s.moves.map((m) => m.text)]) {
      expect(text).not.toMatch(/줄이|감원|내보내|해고|필요 없/)
      expect(text).not.toMatch(/(치료|재방문|주사|시술)[을를율]? ?(더 )?(늘리|권하|유도)/)
    }
  })
})

describe('막히는 곳(bottleneck)', () => {
  const bars = (n: number, values: Record<number, number>, size: number, first: number): StayBar[] => Array.from({ length: size }, (_, i) => ({ n, med: values[first + i] ?? 40 }))
  const stays = (hour: Record<number, number>, n = 50): StayTotals => ({
    all: 400, noPay: 0, noView: 0, withSkip: 0,
    types: [{ n: 400, med: 40, sum: 16_000, over: 30 }],
    days: [bars(60, { 1: 55 }, 7, 1)], hours: [bars(n, hour, 10, 9)],
  })
  const slot = (day: string, start: number, status: CalSlotRow['status'] = 'came'): CalSlotRow => ({ day, staffId: 's', staffName: '김가나', kindId: 'k', kindName: '도수치료', status, auto: null, start, len: 60, chart: null })
  const mondays = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23']
  const bottle = (patch: Partial<BottleneckParts> = {}) => bottleneckOf(input(), { range: RANGE, hours: hours(), stays: stays({ 11: 70 }), slots: [...mondays.flatMap((d) => [slot(d, 660), slot(d, 660), slot(d, 660), slot(d, 900)]), slot('2026-11-02', 900, 'cancel')], ...patch })
  it('AC-13221.5: 접수 · 머문 시간 · 예약에서 가장 막히는 시간과 자리가 나온다', () => {
    const b = got(bottle())
    expect(b.spots.map((s) => s.id)).toEqual(['desk', 'stay', 'booking'])
    expect(b.spots[0]).toMatchObject({ when: '월요일 오전 9시', value: '하루 40명' })
    expect(b.spots[1]).toMatchObject({ when: '오전 11시', value: '70분' })
    expect(b.spots[2]).toMatchObject({ when: '월요일 오전 11시', value: '한 번에 3건' })
    expect(b.worst).toMatchObject({ hour: 11, place: '예약' })
    expect(b.missing).toEqual([])
  })
  it('AC-13221.5: 머문 시간이 저장본에 없으면 그렇다고 말하고 접수로만 본다', () => {
    for (const none of [null, undefined, stays({ 11: 70 }, 3)]) {
      const b = got(bottle({ stays: none, slots: null }))
      expect(b.spots.map((s) => s.id)).toEqual(['desk'])
      expect(b.missing.find((m) => m.id === 'stay')?.why).toMatch(/머문 시간/)
      expect(b.worst).toMatchObject({ hour: 9, place: '접수' })
      expect(b.worst?.text).toMatch(/머문 시간/)
    }
    expect(bottle({ hours: null, stays: null, slots: null })).toEqual({ why: expect.any(String) })
  })
})
