import { describe, expect, it } from 'vitest'
import type { StatsGoalsShown } from '@/components/stats/sections/GoalSection'
import { buildAlerts } from '@/lib/analytics/alerts'
import { addDays, eachDay, monthOf, weekdayOf } from '@/lib/analytics/dates'
import { goalPace, statsDayValues } from '@/lib/analytics/goalPace'
import type { CalCountRow } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'
import type { UisCaps } from '@/types/uisMerge'
import {
  CHART_LIKE,
  DAY_LIKE,
  GROUPS,
  K1,
  K2,
  M11,
  TODAY,
  boardTotals as board,
  payload,
  revenueDay,
  revenueInput,
  strings,
  summaryPeriod as period,
  summaryTotals,
  won,
  workDays,
} from '../fixtures/summary'
import { blankSources, type BoardSources } from './index'
import { collectSummary } from './summary'

// 요약 탭 모으기(stats-board design.md §2): 화면 자료(BoardSources) → 요약 카드 아홉이 읽는 합계 조각(SummarySlice).
// 지금 셈 함수(alerts · goalPace · reportData)를 그대로 불러 같은 숫자를 낸다. 시험 자료는 fixtures/summary.ts(모두 지어낸 값).
// 오늘은 2026-12-05(토) — 어제 12/4(금), 이번 주 월요일 11/30

// 이 파일은 하루 숫자를 1년(2025-12-05 ~ 어제)만 둔다(48달 줄 앞쪽이 비는지 보려고)
const DAYS: DayPayload[] = workDays('2025-12-05', '2026-12-04').map(payload)

function goals(over: Partial<StatsGoalsShown> = {}): StatsGoalsShown {
  return {
    today: TODAY,
    goal: { visits: 600, newPatients: null, revenue: 40_000_000 },
    revenue: workDays(addDays(TODAY, -56), addDays(TODAY, -1)).map((day) => ({ day, value: won(day) })),
    onReread: () => {},
    onSave: async () => {},
    ...over,
  }
}

function sources(over: Partial<BoardSources> = {}): BoardSources {
  return {
    ...blankSources(period()),
    clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null },
    rxGroups: GROUPS,
    days: DAYS,
    goals: goals(),
    totals: board(summaryTotals()),
    ...over,
  }
}

describe('AC-10010.1 72 평소와 다른 것: buildAlerts 그대로', () => {
  it('AC-10010.1: 알림 줄은 buildAlerts(오늘 · 저장된 하루 숫자 · 처방 든 묶음 · 예약 줄)의 답과 같고 기간은 이번 주 월~어제다', () => {
    const cal: CalCountRow[] = []
    const slice = collectSummary(sources({ calendar: { rows: cal, today: TODAY, onReread: () => {} } }))
    const expected = buildAlerts({ today: TODAY, days: DAYS, groups: [{ id: K1, name: '도수치료' }, { id: K2, name: '주사' }], cal })
    expect(expected!.length).toBeGreaterThan(0)
    expect(slice.alerts).toEqual({ kind: 'ok', range: '11/30–12/4', rows: expected })
  })

  it('AC-10010.1: 견줄 날이 없으면 none, 하루 숫자를 못 읽었으면 missing', () => {
    expect(collectSummary(sources({ days: [] })).alerts).toEqual({ kind: 'none', range: '11/30–12/4' })
    expect(collectSummary(sources({ days: null })).alerts).toEqual({ kind: 'missing' })
  })
})

describe('AC-10009.4 85 목표·월말 예상: goalPace 그대로 · 7일까지는 예상 없음 · 다 끝난 달은 채운 수', () => {
  it('AC-10009.4: 오늘이 그 달 7일 이하(12/5)면 지금까지만 있고 월말 예상은 없다(early)', () => {
    const slice = collectSummary(sources())
    const soFar = goalPace({ today: TODAY, goal: 600, days: statsDayValues(DAYS, 'visits') }).soFar
    expect(slice.goal).toMatchObject({ kind: 'pace', month: '2026-12', from: '12/1', to: '12/4', passed: 4, early: true })
    if (slice.goal.kind !== 'pace') throw new Error('pace')
    expect(slice.goal.lines[0]).toEqual({ key: 'visits', soFar, goal: 600, forecast: null, donePct: Math.floor((soFar * 100) / 600), forecastPct: null })
    expect(slice.goal.lines.map((line) => line.key)).toEqual(['visits', 'newPatients', 'revenue'])
  })

  it('AC-10010.1: 8일부터는 지금까지 · 월말 예상 · 채움이 goalPace와 같고 휴진 요일(병원 정보 진료시간)은 남은 날에서 뺀다', () => {
    const today = '2026-11-18'
    const hours = [...Array(6).fill({ open: 540, close: 1080, lunchFrom: null, lunchTo: null }), null] // 일요일 휴진
    const slice = collectSummary(
      sources({
        period: period({ today }),
        clinic: { name: '샘플', emr: 'bit', hours },
        goals: goals({ today, revenue: workDays(addDays(today, -56), addDays(today, -1)).map((day) => ({ day, value: won(day) })) }),
      }),
    )
    if (slice.goal.kind !== 'pace') throw new Error('pace')
    const sundays = eachDay({ from: addDays(today, -56), to: '2026-11-30' }).filter((day) => weekdayOf(day) === 7)
    const visits = goalPace({ today, goal: 600, days: statsDayValues(DAYS, 'visits'), closed: sundays })
    const revenue = goalPace({ today, goal: 40_000_000, days: workDays(addDays(today, -56), addDays(today, -1)).map((day) => ({ day, value: won(day) })), closed: sundays })
    expect(slice.goal.early).toBe(false)
    expect(slice.goal.elapsed).toBe(visits.elapsed)
    expect(slice.goal.lines).toEqual([
      { key: 'visits', soFar: visits.soFar, goal: 600, forecast: visits.forecast, donePct: visits.donePct, forecastPct: visits.forecastPct },
      { key: 'newPatients', soFar: goalPace({ today, goal: 0, days: statsDayValues(DAYS, 'newPatients') }).soFar, goal: null, forecast: goalPace({ today, goal: 0, days: statsDayValues(DAYS, 'newPatients'), closed: sundays }).forecast, donePct: null, forecastPct: null },
      { key: 'revenue', soFar: revenue.soFar, goal: 40_000_000, forecast: revenue.forecast, donePct: revenue.donePct, forecastPct: revenue.forecastPct },
    ])
  })

  it('AC-10009.4: 자료가 없는 지표(하루 매출을 못 읽음)는 지금까지 · 예상이 null이다(모자라요를 그리지 않게)', () => {
    const slice = collectSummary(sources({ goals: goals({ revenue: 'failed' }) }))
    if (slice.goal.kind !== 'pace') throw new Error('pace')
    expect(slice.goal.lines[2]).toEqual({ key: 'revenue', soFar: null, goal: 40_000_000, forecast: null, donePct: null, forecastPct: null })
  })

  it('AC-10009.4: 다 끝난 달(11월)을 고르면 그 달 합계와 목표로 채운 몫만 낸다(done)', () => {
    const nov = workDays('2026-11-01', '2026-11-30')
    const visits = nov.reduce((sum, day) => sum + payload(day).totals.patients, 0)
    const revenue = nov.reduce((sum, day) => sum + won(day), 0)
    const slice = collectSummary(
      sources({
        period: M11,
        goals: goals({ today: '2026-11-15', goal: { visits: 500, newPatients: 60, revenue: 40_000_000 } }),
        revenue: revenueInput(
          nov.map((day) => revenueDay(day, won(day))),
          '2026-11-01',
          '2026-11-30',
        ),
      }),
    )
    expect(slice.goal).toEqual({
      kind: 'done',
      month: '2026-11',
      lines: [
        { key: 'visits', soFar: visits, goal: 500, forecast: null, donePct: Math.floor((visits * 100) / 500), forecastPct: null },
        { key: 'newPatients', soFar: nov.length * 2, goal: 60, forecast: null, donePct: Math.floor((nov.length * 200) / 60), forecastPct: null },
        { key: 'revenue', soFar: revenue, goal: 40_000_000, forecast: null, donePct: Math.floor((revenue * 100) / 40_000_000), forecastPct: null },
      ],
    })
  })

  it('AC-10009.4: 목표가 그 달 것이 아니거나 읽지 못했으면 missing이다(다른 달 목표를 쓰지 않는다)', () => {
    expect(collectSummary(sources({ period: M11 })).goal).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ goals: goals({ goal: 'failed' }) })).goal).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ goals: null })).goal).toEqual({ kind: 'missing' })
  })
})

describe('AC-10010.2 91 묶음·주 단위 목표', () => {
  it('AC-10010.2: 주 목표가 있는 묶음만 이번 주 건수와 목표를 묶음 차례로 낸다', () => {
    const slice = collectSummary(sources({ server: { adCosts: [], doctorGoals: [], groupGoals: [{ grp: K2, weekly: 20 }, { grp: K1, weekly: 70 }, { grp: 'tdeadbeefdeadbeef', weekly: 9 }], peers: null } }))
    expect(slice.week).toEqual({
      kind: 'ok',
      from: '11/30',
      to: '12/4',
      rows: [
        { key: K1, name: '도수치료', value: 60, goal: 70 },
        { key: K2, name: '주사', value: 15, goal: 20 },
      ],
    })
  })

  it('AC-10010.2: 목표가 하나도 없으면 noGoals, 이번 주 숫자가 없으면 missing, 의사랑 의원이면 uisarang', () => {
    expect(collectSummary(sources()).week).toEqual({ kind: 'noGoals' })
    const server = { adCosts: [], doctorGoals: [], groupGoals: [{ grp: K1, weekly: 70 }], peers: null }
    expect(collectSummary(sources({ server, totals: null })).week).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ server, totals: board(summaryTotals({ week: null })) })).week).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ server, clinic: { name: 'x', emr: 'uisarang', hours: null } })).week).toEqual({ kind: 'uisarang' })
  })
})

describe('AC-10010.3 89 올해 누적 매출: 저장된 매출 날 숫자', () => {
  it('AC-10010.3: 1/1~어제 매출 합과 작년 1/1~작년 같은 날 매출 합, 달마다 쌓은 값', () => {
    const thisYear = workDays('2026-01-01', '2026-12-04')
    const lastYear = workDays('2025-01-01', '2025-12-04')
    const days = [...lastYear, ...thisYear, '2025-12-20'].map((day) => revenueDay(day, 10_000))
    const slice = collectSummary(sources({ revenue: revenueInput(days, '2025-01-01', '2026-12-04'), goals: goals({ revenue: 'reading' }) }))
    if (slice.ytd.kind !== 'ok') throw new Error('ytd')
    expect(slice.ytd.to).toBe('12/4')
    expect(slice.ytd.now).toBe(thisYear.length * 10_000)
    expect(slice.ytd.prev).toBe(lastYear.length * 10_000)
    expect(slice.ytd.cum).toHaveLength(12)
    expect(slice.ytd.cum[0]).toBe(workDays('2026-01-01', '2026-01-31').length * 10_000)
    expect(slice.ytd.cum[11]).toBe(thisYear.length * 10_000)
  })

  it('AC-10010.3: 읽은 매출 날 줄(매출 탭 · 목표 칸 56일을 합침)이 1/1~어제를 다 덮어야 세고, 작년 같은 때를 덮지 않으면 prev는 null이다', () => {
    const thisYear = workDays('2026-01-01', '2026-10-31')
    // 매출 탭은 1/1~10/31, 목표 칸 56일(10/10~12/4)이 나머지를 덮는다
    const slice = collectSummary(sources({ revenue: revenueInput(thisYear.map((day) => revenueDay(day, 10_000)), '2026-01-01', '2026-10-31') }))
    if (slice.ytd.kind !== 'ok') throw new Error('ytd')
    const tail = workDays('2026-11-01', '2026-12-04')
    expect(slice.ytd.now).toBe(thisYear.length * 10_000 + tail.reduce((sum, day) => sum + won(day), 0))
    expect(slice.ytd.prev).toBeNull()
    // 목표 칸 56일만으로는 1/1부터 덮지 못한다(지어내지 않음)
    expect(collectSummary(sources({ revenue: null })).ytd).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ revenue: null, goals: null })).ytd).toEqual({ kind: 'missing' })
  })
})

describe('AC-10010.5 101 자료 점검', () => {
  it('AC-10010.5: 보는 기간 진료한 날마다 하루 숫자 · 매출이 다 있는지, 빠진 날은 무엇만 있는지', () => {
    const range = workDays('2026-11-05', '2026-12-04')
    // 11/21은 매출만, 11/24는 하루 숫자만 있다
    const days = DAYS.filter((row) => row.day !== '2026-11-21')
    const revenue = revenueInput(range.filter((day) => day !== '2026-11-24').map((day) => revenueDay(day, won(day))), '2026-11-05', '2026-12-04')
    const slice = collectSummary(sources({ days, revenue, goals: goals({ revenue: 'reading' }) }))
    if (slice.check.kind !== 'ok') throw new Error('check')
    expect(slice.check.worked).toBe(range.length)
    expect(slice.check.complete).toBe(range.length - 2)
    expect(slice.check.days.filter((day) => day.has !== 'both')).toEqual([
      { day: '11/21', has: 'revenue' },
      { day: '11/24', has: 'visits' },
    ])
    expect(slice.check.days).toHaveLength(range.length)
  })

  it('AC-10010.5: 하루 숫자나 매출 날 줄을 모르면 missing', () => {
    expect(collectSummary(sources({ revenue: null })).check).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ days: null, revenue: revenueInput([], '2026-11-05', '2026-12-04') })).check).toEqual({ kind: 'missing' })
  })
})

describe('AC-10010.6 92 비슷한 병원 평균', () => {
  const peers = [
    { metric: 'visits', median: 650, n: 7 },
    { metric: 'revisit30', median: 57, n: 9 },
    { metric: 'onceRate', median: 35.2, n: 6 },
  ]
  it('AC-10010.6: 받은 지표마다 우리 값(저장본 peer) · 가운데값 · 병원 수, 병원 수는 가장 큰 값', () => {
    const slice = collectSummary(sources({ server: { adCosts: [], doctorGoals: [], groupGoals: [], peers } }))
    expect(slice.peers).toEqual({
      kind: 'ok',
      n: 9,
      rows: [
        { metric: 'visits', ours: 700, median: 650, n: 7 },
        { metric: 'revisit30', ours: 62.4, median: 57, n: 9 },
        { metric: 'onceRate', ours: 31.8, median: 35.2, n: 6 },
      ],
    })
  })

  it('AC-10010.6: 0줄이면 few, 못 읽었으면 missing, 우리 숫자가 없으면 notLoaded, 의사랑 의원이면 uisarang', () => {
    const server = (list: typeof peers | null) => ({ adCosts: [], doctorGoals: [], groupGoals: [], peers: list })
    expect(collectSummary(sources({ server: server([]) })).peers).toEqual({ kind: 'few' })
    expect(collectSummary(sources({ server: server(null) })).peers).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ server: server(peers), totals: null })).peers).toEqual({ kind: 'notLoaded' })
    expect(collectSummary(sources({ server: server(peers), clinic: { name: 'x', emr: 'uisarang', hours: null } })).peers).toEqual({ kind: 'uisarang' })
  })
})

describe('AC-10010.1 88 달마다 내원 · 87 달라진 것 · 원장님 달 숫자', () => {
  it('AC-10010.1: 달마다 내원은 이번 달까지 12달(48달은 90만 썼다 — 90 뺌), 저장된 날 숫자의 합(날이 없는 달은 null)이고 묶음 · 코드 줄도 있다', () => {
    const slice = collectSummary(sources())
    if (slice.monthly === null) throw new Error('monthly')
    expect(slice.monthly.months).toHaveLength(12)
    expect(slice.monthly.months.at(-1)).toBe('2026-12')
    expect(slice.monthly.months[0]).toBe('2026-01')
    const nov = workDays('2026-11-01', '2026-11-30')
    expect(slice.monthly.all.at(-2)).toBe(nov.reduce((sum, day) => sum + payload(day).totals.patients, 0))
    const late = collectSummary(sources({ days: (sources().days ?? []).filter((row) => row.day >= '2026-06-01') })).monthly
    expect(late?.all[0]).toBeNull()
    expect(late?.all[5]).not.toBeNull()
    expect(slice.monthly.byRx[K1]!.at(-2)).toBe(nov.reduce((sum, day) => sum + payload(day).groups[0]!.patients, 0))
    expect(slice.monthly.byRx['code:DS060']!.at(-2)).toBe(nov.reduce((sum, day) => sum + payload(day).rx[0]!.patients, 0))
    expect(collectSummary(sources({ days: null })).monthly).toBeNull()
  })

  it("AC-10010.1·AC-10026.1: 원장님 달 숫자는 저장본 달 board(months)의 docs에서('d:' + 코드 열쇠), 그 달 board가 없으면 null", () => {
    const month = (visits: number, revenue: number | null) => board(summaryTotals({ docs: [{ key: 'd:D01', now: { visits, newPatients: 1, revenue }, prev: null }] }))
    const slice = collectSummary(sources({ months: { '2026-11': month(400, 2_000_000), '2026-10': month(380, null), '2026-12': board(summaryTotals({ docs: [] })) } }))
    expect(slice.docMonths.months).toHaveLength(12)
    expect(slice.docMonths.months.at(-1)).toBe('2026-12')
    expect(Object.keys(slice.docMonths.visits)).toEqual(['d:D01'])
    expect(slice.docMonths.visits['d:D01']!.slice(-3)).toEqual([380, 400, 0])
    expect(slice.docMonths.revenue['d:D01']!.slice(-3)).toEqual([null, 2_000_000, 0])
    expect(slice.docMonths.visits['d:D01']![0]).toBeNull()
  })

  it('AC-10010.1: 달라진 것 후보는 보는 기간 · 비교 기간의 내원 · 신환 · 매출 · 묶음 건수이고 원장님 줄은 board docs다', () => {
    const slice = collectSummary(sources({ period: M11 }))
    if (slice.changes.kind !== 'ok') throw new Error('changes')
    const sum = (from: string, to: string, value: (row: DayPayload) => number) => workDays(from, to).reduce((total, day) => total + value(payload(day)), 0)
    expect(slice.changes.rows).toEqual([
      { name: '내원', unit: '건', now: sum('2026-11-01', '2026-11-30', (row) => row.totals.patients), before: sum('2026-10-01', '2026-10-31', (row) => row.totals.patients) },
      { name: '신환', unit: '명', now: sum('2026-11-01', '2026-11-30', (row) => row.totals.newPatients), before: sum('2026-10-01', '2026-10-31', (row) => row.totals.newPatients) },
      { name: '도수치료', unit: '건', now: sum('2026-11-01', '2026-11-30', (row) => row.groups[0]!.patients), before: sum('2026-10-01', '2026-10-31', (row) => row.groups[0]!.patients) },
      { name: '주사', unit: '건', now: sum('2026-11-01', '2026-11-30', () => 3), before: sum('2026-10-01', '2026-10-31', () => 3) },
    ])
    expect(slice.docs).toEqual(summaryTotals().docs)
    expect(collectSummary(sources({ period: { ...M11, prev: null } })).changes).toEqual({ kind: 'missing' })
    expect(collectSummary(sources({ totals: null })).docs).toBeNull()
  })
})

describe('AC-11110.5 · AC-11110.7 의사랑 의원 91 · 92 · 87: 합친 자료가 있으면 비트 길, 없으면 지금 그대로', () => {
  const CAPS: UisCaps = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: '', rxMonths: [] }
  const uisarang = { name: 'x', emr: 'uisarang' as const, hours: null }
  const server = { adCosts: [], doctorGoals: [], groupGoals: [{ grp: K1, weekly: 70 }], peers: [{ metric: 'visits', median: 650, n: 7 }] }

  it('AC-11110.7: 합친 자료(uis)가 없으면(null · 칸 없음) 91 · 92는 uisarang이고 87은 묶음 줄을 건너뛴다', () => {
    const noField: Partial<BoardSources> = sources({ server, period: M11, clinic: uisarang })
    delete noField.uis
    for (const src of [sources({ server, period: M11, clinic: uisarang, uis: null }), noField as BoardSources]) {
      const slice = collectSummary(src)
      expect(slice.week).toEqual({ kind: 'uisarang' })
      expect(slice.peers).toEqual({ kind: 'uisarang' })
      if (slice.changes.kind !== 'ok') throw new Error('changes')
      expect(slice.changes.rows.map((row) => row.name)).toEqual(['내원', '신환'])
    }
  })

  it('AC-11110.5: 합친 자료(uis)가 있으면 의사랑 의원도 91 · 92 · 87을 비트 의원과 같은 길로 모은다', () => {
    const bit = collectSummary(sources({ server, period: M11 }))
    const merged = collectSummary(sources({ server, period: M11, clinic: uisarang, uis: { caps: CAPS } }))
    expect(merged.week).toEqual(bit.week)
    expect(merged.week.kind).toBe('ok')
    expect(merged.peers).toEqual(bit.peers)
    expect(merged.peers.kind).toBe('ok')
    expect(merged.changes).toEqual(bit.changes)
    if (merged.changes.kind !== 'ok') throw new Error('changes')
    expect(merged.changes.rows.map((row) => row.name)).toEqual(['내원', '신환', '도수치료', '주사'])
  })
})

describe('AC-10010.1 slice는 합계만이다', () => {
  it('AC-10010.1: 모은 조각의 어느 글에도 숫자만 5자리 넘는 글 · YYYY-MM-DD 글이 없다', () => {
    const slice = collectSummary(
      sources({
        period: M11,
        revenue: revenueInput(workDays('2026-11-01', '2026-11-30').map((day) => revenueDay(day, won(day))), '2026-10-01', '2026-11-30'),
        server: { adCosts: [], doctorGoals: [], groupGoals: [{ grp: K1, weekly: 70 }], peers: [{ metric: 'visits', median: 650, n: 7 }] },
        calendar: { rows: [], today: TODAY, onReread: () => {} },
      }),
    )
    for (const text of strings(slice)) {
      expect(text).not.toMatch(CHART_LIKE)
      expect(text).not.toMatch(DAY_LIKE)
    }
    expect(monthOf(TODAY)).toBe('2026-12')
  })
})
