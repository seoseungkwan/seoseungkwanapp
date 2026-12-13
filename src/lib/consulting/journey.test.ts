import { describe, expect, it } from 'vitest'
import { groupKey } from '@/components/stats/treatmentView'
import type { FreshCounts, RetentionTotals, Split } from '@/lib/analytics/board/retention'
import type { RxLineTotals, RxPairs, RxSet } from '@/lib/analytics/board/rx'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { CalSlotRow } from '@/types/calendar'
import type { ClinicInput, SunapRow } from '@/types/consulting'
import type { InjCell, InjCohortCell, InjWeekSaved } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'
import { makeFacts, makeInput, makeMonth, makeSeries } from './fixtures'
import { doctorNames, journeyOf, type JourneyParts } from './journey'

const TODAY = '2026-12-13'
const RANGE = { from: '2026-09-01', to: '2026-10-31' }
const PREV = { from: '2026-07-01', to: '2026-08-31' }
const BLOCK: StatsRxGroup = { id: 'g1', name: '블락', codes: ['LA241'], out: [], cond: [], sortOrder: 1 }
const PT: StatsRxGroup = { id: 'g2', name: '물리치료', codes: ['MM010'], out: [], cond: [], sortOrder: 2 }
const MANUAL: StatsRxGroup = { id: 'g3', name: '도수치료', codes: ['MX122'], out: [], cond: [], sortOrder: 3 }
const [block, pt, manual] = [BLOCK, PT, MANUAL].map((g) => groupKey(g.codes, g))
const facts = makeFacts({ groups: [BLOCK, PT, MANUAL], blockKey: block, ptKey: pt })

const sunap = (patch: Partial<SunapRow> = {}): SunapRow => ({
  visits: 50, fresh: 10, first90: 0, back: 40, block: 5, pt: 20, rsvFresh: 4, rsvFirst90: 0, blockFresh: 3, blockFirst90: 0, blockBack: 2, ...patch,
})
const series = (withSunap = true) =>
  makeSeries({ from: '2026-07-01', to: '2026-12-12', day: () => ({ visits: 50, fresh: 10, revenue: 2_000_000, cohort: 10, back7: 3, back14: 4, back30: 6, sunap: withSunap ? sunap() : null }) })
const input = (patch: Partial<ClinicInput> = {}) => makeInput({ series: series(), facts, today: TODAY, ...patch })

const counts = (n: number, d30: number): FreshCounts => ({ n, d7: Math.trunc(d30 / 2), d14: d30, d30, later: 0 })
const split = (all: FreshCounts, byRx: Record<string, FreshCounts> = {}, byDoc: Record<string, FreshCounts> = {}): Split<FreshCounts> => ({ all, byRx, byDoc, byDocRx: {} })
const retention = (patch: Partial<RetentionTotals> = {}): RetentionTotals => ({
  fresh: { cur: split(counts(200, 120), { [block]: counts(60, 45) }, { 'd:1': counts(150, 100) }), prev: split(counts(200, 140)) },
  again: { cur: { all: { [block]: { n: 60, d7: 20, d14: 30, d30: 40, once: 18 }, [pt]: { n: 80, d7: 30, d14: 40, d30: 50, once: 20 } }, byDoc: { 'd:1': { [block]: { n: 30, d7: 5, d14: 9, d30: 12, once: 15 } } } }, prev: null },
  gaps: { all: { [block]: { n: 70, steps: [7, 8, 10, null], median: 8, gaps: 90 }, [manual]: { n: 12, steps: [4, 5, null, null], median: 4.5, gaps: 20 } }, byDoc: {} },
  dropoff: { all: [], byDoc: {} },
  follow: {},
  fates: {
    cur: {
      all: [
        { name: '김가나', cohort: 100, same: 50, other: 15, none: 35, waiting: 8 },
        { name: '이다라', cohort: 80, same: 30, other: 10, none: 40, waiting: 2 },
        { name: NO_DOCTOR, cohort: 5, same: 0, other: 2, none: 3, waiting: 0 },
      ],
      byRx: {},
    },
    prev: null,
  },
  flow: {},
  cohort: {},
  lost: { all: {}, byDoc: {} },
  keep: { cur: { all: { n: 0, kept: 0 }, byDoc: {}, byGrp: {} }, prev: null },
  comeBack: { cur: { n7: 20, k7: 6, n14: 20, k14: 9, n30: 18, k30: 12 }, prev: null },
  ...patch,
})
const line = (patch: Partial<RxLineTotals> = {}): RxLineTotals => ({ patients: 0, newPatients: 0, visits: 0, returning: 0, prevVisits: null, cohort: 0, back7: 0, back14: 0, back30: 0, once: 0, ...patch })
const rxSet = (flow: RxPairs, lines: Record<string, RxLineTotals> = {}): RxSet => ({ lines, plain: { visits: 0, plain: 0 }, together: { base: {}, pairs: {} }, flow, dx: null })
const FLOW: RxPairs = { base: { [block]: 60, [pt]: 90, [manual]: 10 }, pairs: { [`${block}>${pt}`]: 12, [`${pt}>${block}`]: 27, [`${manual}>${pt}`]: 2, [`${block}>t0000000000000000`]: 9 } }
const parts = (patch: Partial<JourneyParts> = {}): JourneyParts => ({
  range: RANGE, prev: PREV, retention: retention(), rx: { all: rxSet(FLOW), byDoc: { 'd:1': rxSet({ base: { [block]: 20 }, pairs: { [`${block}>${pt}`]: 5 } }) } }, inj: [], slots: null, ...patch,
})
const got = <T extends object>(value: T | { why: string }): T => {
  if ('why' in value) throw new Error(value.why)
  return value
}

describe('신환이 어디서 끊기나(funnel)', () => {
  it('AC-13212.1: 단계마다 사람 수 · 비율 · 끊긴 수와 그 단계의 분모를 준다', () => {
    const funnel = got(journeyOf(input(), parts()).funnel)
    expect(funnel.steps.map((s) => s.id)).toEqual(['fresh', 'firstDay', 'booked', 'back30'])
    const [fresh, first, booked, back] = funnel.steps
    const open = series().days.filter((d) => d.day >= RANGE.from && d.day <= RANGE.to).length
    expect(fresh).toMatchObject({ n: open * 10, base: null, rate: null, lost: null })
    expect(first).toMatchObject({ name: '첫날 블락 받음', base: 200, n: 60, rate: 30, lost: 140, counted: false })
    expect(booked).toMatchObject({ base: open * 10, n: open * 4, rate: 40, lost: open * 6, counted: true })
    expect(back).toMatchObject({ base: 200, n: 120, rate: 60, lost: 80, prevRate: 70, change: -10 })
    expect(back.baseText).toBe('첫 내원 뒤 30일이 지난 신환 200명')
    expect(booked.baseText).toContain('수납일지')
    expect(funnel.linked).toBe(false)
  })
  it('AC-13212.1: 가장 많이 끊긴 단계를 고른다. 첫날 치료를 안 받은 것은 끊긴 것으로 치지 않는다', () => {
    const funnel = got(journeyOf(input(), parts()).funnel)
    expect(funnel.worst?.id).toBe('booked')
    expect(funnel.worst?.text).toMatch(/다음 예약/)
    const low = retention({ fresh: { cur: split(counts(200, 40), { [block]: counts(10, 2) }), prev: null } })
    expect(got(journeyOf(input(), parts({ retention: low })).funnel).worst?.id).toBe('back30')
  })
  it('AC-13212.1: 모르는 단계는 0으로 치지 않고 빼고 까닭을 준다', () => {
    const noSunap = got(journeyOf(input({ series: series(false) }), parts()).funnel)
    expect(noSunap.steps.map((s) => s.id)).toEqual(['fresh', 'firstDay', 'back30'])
    expect(noSunap.skipped).toEqual([{ id: 'booked', name: '다음 예약 잡음', why: expect.stringContaining('수납일지') }])
    expect(noSunap.linked).toBe(false)
    // 저장본이 없으면 첫날 블락은 수납일지로, 다시 옴은 날 숫자로 센다
    const noBoard = got(journeyOf(input(), parts({ retention: null, rx: null })).funnel)
    expect(noBoard.steps.find((s) => s.id === 'firstDay')).toMatchObject({ rate: 30 })
    expect(noBoard.steps.find((s) => s.id === 'firstDay')?.baseText).toContain('수납일지')
    expect(noBoard.steps.find((s) => s.id === 'back30')).toMatchObject({ rate: 60 })
    // 묶음으로 세었는데 아무도 안 받은 것은 0명, 저장본이 그 묶음을 안 셌으면 모름
    const bare = retention({ fresh: { cur: split(counts(200, 120)), prev: null } })
    const zero = journeyOf(input({ series: series(false) }), parts({ retention: bare, rx: { all: rxSet(FLOW, { [block]: line() }), byDoc: {} } }))
    expect(got(zero.funnel).steps.find((s) => s.id === 'firstDay')?.n).toBe(0)
    const unknown = journeyOf(input({ series: series(false) }), parts({ retention: bare, rx: null }))
    expect(got(unknown.funnel).skipped.map((s) => s.id)).toContain('firstDay')
  })
  it('AC-13212.1: 30일이 안 지난 짧은 기간이면 앞 기간 신환으로 보고 그렇다고 적는다', () => {
    const short = retention({ fresh: { cur: split(counts(3, 1)), prev: split(counts(90, 45)) } })
    const j = journeyOf(input(), parts({ retention: short }))
    const back = got(j.funnel).steps.find((s) => s.id === 'back30')
    expect(back).toMatchObject({ base: 90, n: 45, rate: 50, prevRate: null, change: null })
    expect(back?.baseText).toContain('앞 기간')
  })
  it('AC-13212.1: 원장님을 고르면 그 원장님 신환만 세고, 나눌 수 없는 단계는 뺀다', () => {
    const funnel = got(journeyOf(input(), parts({ doctor: 'd:1' })).funnel)
    expect(funnel.steps.find((s) => s.id === 'back30')).toMatchObject({ base: 150, n: 100 })
    expect(funnel.skipped.find((s) => s.id === 'booked')?.why).toContain('원장님')
    expect(doctorNames([makeMonth('2026-09', [{ name: '김가나', key: 'd:1' }, { name: '이다라', key: null }, { name: NO_DOCTOR, key: 'd:0' }])])).toEqual(new Map([['d:1', '김가나']]))
  })
  it('AC-13212.1: 신환 숫자가 하나도 없으면 까닭을 준다', () => {
    const none = journeyOf(makeInput({ series: makeSeries({ from: RANGE.from, to: RANGE.to, day: () => null }), today: TODAY }), parts({ retention: null, rx: null }))
    expect(none.funnel).toEqual({ why: expect.any(String) })
    for (const part of [none.moves, none.treatments, none.fates, none.blockPath]) expect(part).toEqual({ why: expect.any(String) })
  })
})

describe('블락 받은 신환(blockPath)', () => {
  const cell = (patch: Partial<InjCohortCell> = {}): InjCohortCell => ({ fresh: 100, back: 60, visits: 250, grpVisits: 90, grpFresh: 42, grpFirst: 30, span: 900, grpSpan: 400, firstBack: 20, firstRepeat: 50, firstGap: 160, ...patch })
  const inj = (patch: Partial<InjCell> = {}): InjCell => ({ days: 20, fresh: 100, freshInj: 30, again: 400, againInj: 60, amount: 0, once: 12, ...patch })
  const page = (month: string, last: string, to: string, all = cell(), grp = block): InjWeekSaved => ({
    month, grp, group: '블락', savedAt: '',
    page: {
      month: { month, from: `${month}-01`, to: `${month}-28`, last: `${month}-28`, weeks: [], doctors: [{ name: '김가나', weeks: [], total: inj({ freshInj: 18, once: 8 }) }], total: inj() },
      previous: null, fates: [], fees: null,
      cohort: { to, last, doctors: [{ name: '김가나', cell: cell({ fresh: 60, grpFirst: 18, grpFresh: 24, firstBack: 12, firstRepeat: 24, firstGap: 120 }) }], total: all },
    },
  })
  it('AC-13212.2: 첫날 받음 · 뒤에 받음 · 그 달 안에 다시 받음 · 평균 횟수 · 평균 간격이 달마다, 원장님별로 나온다', () => {
    const path = got(journeyOf(input(), parts({ inj: [page('2026-10', '2026-11-30', '2026-11-30'), page('2026-09', '2026-10-31', '2026-10-31')] })).blockPath)
    expect(path.group).toBe('블락')
    expect(path.months.map((m) => m.month)).toEqual(['2026-09', '2026-10'])
    expect(path.months[0].all).toEqual({ fresh: 100, first: 30, later: 12, backInMonth: 18, back: 20, backRate: (20 / 30) * 100, repeat: 2.5, gap: 8 })
    expect(path.months[0].doctors).toEqual([{ name: '김가나', fresh: 60, first: 18, later: 6, backInMonth: 10, back: 12, backRate: (12 / 18) * 100, repeat: 2, gap: 10 }])
    expect(path.total).toMatchObject({ fresh: 200, first: 60, back: 40, repeat: 2.5, gap: 8 })
  })
  it('AC-13212.2: 덜 지난 달은 표시하고 합에서 빼며, 옛 저장본이 모르는 칸은 비운다', () => {
    const old = cell({ firstBack: undefined, firstRepeat: undefined, firstGap: undefined })
    const path = got(journeyOf(input(), parts({ inj: [page('2026-09', '2026-10-31', '2026-10-31'), page('2026-11', '2026-12-31', '2026-12-12'), page('2026-08', '2026-09-30', '2026-09-30', old)] })).blockPath)
    expect(path.months.map((m) => m.partial)).toEqual([false, false, true])
    expect(path.months[0].all).toMatchObject({ first: 30, back: null, backRate: null, repeat: null, gap: null })
    expect(path.total).toMatchObject({ fresh: 200, first: 60, back: 20, backRate: (20 / 30) * 100 })
  })
  it('AC-13212.2: 수납일지 블락 묶음의 저장본을 먼저 쓰고, 없으면 달이 가장 많은 묶음을 쓴다', () => {
    const other = { ...page('2026-09', '2026-10-31', '2026-10-31', cell({ fresh: 7 }), 't1111111111111111'), group: '주사' }
    expect(got(journeyOf(input(), parts({ inj: [other, page('2026-09', '2026-10-31', '2026-10-31')] })).blockPath).group).toBe('블락')
    expect(got(journeyOf(input(), parts({ inj: [other] })).blockPath).group).toBe('주사')
    expect(journeyOf(input(), parts()).blockPath).toEqual({ why: expect.stringContaining('주사') })
  })
})

describe('치료 흐름 · 재방문 · 원장님별 행방', () => {
  it('AC-13212.3: 첫 치료에서 다음 내원의 다른 치료로 옮겨 간 흐름을 많은 차례로 준다', () => {
    const moves = got(journeyOf(input(), parts()).moves)
    expect(moves.rows.map((m) => [m.fromName, m.toName, m.n, m.base, m.rate])).toEqual([
      ['물리치료', '블락', 27, 90, 30],
      ['블락', '물리치료', 12, 60, 20],
      ['도수치료', '물리치료', 2, 10, 20],
    ])
    expect(moves.starts).toEqual([{ key: pt, name: '물리치료', n: 90 }, { key: block, name: '블락', n: 60 }, { key: manual, name: '도수치료', n: 10 }])
    expect(got(journeyOf(input(), parts({ doctor: 'd:1' })).moves).rows).toMatchObject([{ n: 5, base: 20, rate: 25 }])
  })
  it('AC-13212.3: 치료별 재방문과 회차 간격이 함께 나오고 모르는 칸은 비운다', () => {
    const rows = got(journeyOf(input(), parts()).treatments)
    expect(rows.map((r) => r.name)).toEqual(['블락', '물리치료', '도수치료'])
    expect(rows[0]).toMatchObject({ cohort: 60, back30: 40, rate: (40 / 60) * 100, once: 18, started: 70, steps: [7, 8, 10, null], gap: 8 })
    expect(rows[1]).toMatchObject({ cohort: 80, back30: 50, started: null, gap: null })
    expect(rows[2]).toMatchObject({ cohort: null, rate: null, gap: 4.5 })
    expect(got(journeyOf(input(), parts({ doctor: 'd:1' })).treatments)).toMatchObject([{ name: '블락', cohort: 30, back30: 12 }])
  })
  it('AC-13212.4: 같은 원장님 · 다른 원장님 · 30일 안에 안 옴 · 기다리는 중이 원장님별로 나온다', () => {
    const fates = got(journeyOf(input(), parts()).fates)
    expect(fates.rows.map((r) => r.name)).toEqual(['김가나', '이다라'])
    expect(fates.rows[0]).toEqual({ name: '김가나', cohort: 100, same: 50, other: 15, none: 35, waiting: 8, sameRate: 50, otherRate: 15, noneRate: 35 })
    expect(fates.total).toMatchObject({ cohort: 185, same: 80, other: 27, none: 78, waiting: 10 })
    expect(fates.unnamed).toBe(5)
    const one = retention({ fates: { cur: { all: [{ name: '김가나', cohort: 40, same: 20, other: 0, none: 20, waiting: 0 }], byRx: {} }, prev: null } })
    expect(got(journeyOf(input(), parts({ retention: one })).fates).single).toBe(true)
  })
})

describe('예약(bookings)', () => {
  const slot = (day: string, status: CalSlotRow['status'], mark: { charted: boolean; rebook: boolean }): CalSlotRow => ({
    day, staffId: 's1', staffName: '김가나', kindId: 'k1', kindName: '도수치료', status, auto: null, start: 600, len: 30, chart: null, mark,
  })
  const appts = [{ day: '2026-09-10', kindId: 'k1', kind: '도수치료', n: 100, came: 80, noshow: 8, cancel: 12, moved: 0 }]
  const booked = input({ series: { ...series(), appts } })
  it('AC-13212.5: 안 온 예약 · 다시 온 수 · 취소 뒤 다시 예약 · 다음 예약 없이 간 신환이 나온다', () => {
    const slots = [
      slot('2026-09-10', 'cancel', { charted: true, rebook: true }),
      slot('2026-09-11', 'cancel', { charted: true, rebook: false }),
      slot('2026-09-12', 'cancel', { charted: false, rebook: false }), // 차트번호가 없으면 다시 예약했는지 모른다
      slot('2026-08-12', 'cancel', { charted: true, rebook: true }), // 기간 밖
      slot('2026-09-12', 'came', { charted: true, rebook: true }),
    ]
    const { noshow, comeBack, rebook, noNext } = journeyOf(booked, parts({ slots })).bookings
    expect(noshow).toMatchObject({ n: 100, noshow: 8, cancel: 12, noshowRate: 8, cancelRate: 12 })
    expect(got(comeBack)).toEqual([{ days: 7, n: 20, back: 6, rate: 30 }, { days: 14, n: 20, back: 9, rate: 45 }, { days: 30, n: 18, back: 12, rate: (12 / 18) * 100 }])
    expect(rebook).toMatchObject({ n: 2, back: 1, rate: 50 })
    const days = got(noNext).days
    expect(noNext).toMatchObject({ n: days * 6, base: days * 10, rate: 60 })
  })
  it('AC-13212.5: 14일이 안 지난 취소는 세지 않고, 자료가 없으면 까닭을 준다', () => {
    const late = journeyOf(booked, parts({ range: { from: '2026-12-01', to: '2026-12-12' }, slots: [slot('2026-12-05', 'cancel', { charted: true, rebook: false })] }))
    expect(late.bookings.rebook).toEqual({ why: expect.stringContaining('14일') })
    const empty = journeyOf(input({ series: series(false) }), parts({ retention: null }))
    expect(empty.bookings).toEqual({ noshow: { why: expect.any(String) }, comeBack: { why: expect.any(String) }, rebook: { why: expect.any(String) }, noNext: { why: expect.any(String) } })
  })
})

describe('재방문 해석', () => {
  it('AC-13212.6: 끝난 환자와 다시 와야 하는 환자를 나눌 수 없다고 밝히고, 치료나 재방문을 늘리라고 하지 않는다', () => {
    const worse = retention({ fresh: { cur: split(counts(200, 30)), prev: split(counts(200, 140)) }, comeBack: { cur: { n7: 30, k7: 1, n14: 30, k14: 2, n30: 30, k30: 3 }, prev: null } })
    for (const j of [journeyOf(input(), parts()), journeyOf(input(), parts({ retention: worse })), journeyOf(input(), parts({ retention: null, rx: null }))]) {
      expect(j.caveats.join(' ')).toMatch(/치료가 끝나서 안 오신 분.*나눌 수 없어요/)
      expect(j.checks.length).toBeGreaterThan(0)
      for (const text of j.checks) {
        expect(text).not.toMatch(/(치료|재방문|주사|시술)[을를율]? ?(더 )?(늘리|권하|유도)/)
        expect(text).toMatch(/요$/)
      }
    }
  })
})
