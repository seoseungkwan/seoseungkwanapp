import { describe, expect, it } from 'vitest'
import { RX_KEYS, RX_PERIOD, RX_PERIOD_LAST, RX_TODAY, RX_TOTALS, rxDays, rxSources } from '@/components/stats/board/fixtures/rx'
import { treatmentRows } from '@/components/stats/treatmentView'
import { rxPickRows, statsRange, type StatsInput } from '@/components/stats/view'
import { collectRx } from './rx'

// 진료·처방 탭 모으기(stats-board design.md §2): 화면 자료 → 이 탭 합계 조각. board 합계(진료·처방 칸) · 저장된 날 숫자(묶음 · 코드) ·
// 12달 진료만 온 비율 · 매출 코드 합만 담는다. 시험 자료는 fixtures/rx.ts(지어낸 값)

const INPUT = (): StatsInput => ({ days: rxDays(), covered: [{ from: '2026-10-01', to: '2026-12-04' }], range: statsRange(RX_TODAY, '30d') })

describe('AC-10014.1 저장된 날 숫자: 묶음 · 코드 합이 지금 처방별 추세 · 처방 골라 보기 셈과 같다', () => {
  it('AC-10014.1: 묶음 줄(42 · 45)의 건수 · 신환 · 재진 · 비교 건수가 treatmentRows(처방별 추세)와 같다', () => {
    const slice = collectRx(rxSources())
    const range = statsRange(RX_TODAY, '30d')
    expect(range.current).toMatchObject(RX_PERIOD.range)
    expect(range.previous).toMatchObject(RX_PERIOD.prev!)
    const rows = treatmentRows(INPUT(), rxSources().rxGroups)
    for (const row of rows) {
      if (row.kind !== 'ready') throw new Error(row.kind)
      const saved = slice.saved?.groups[row.key]
      expect(saved).toMatchObject({ count: row.row.count, newCount: row.row.newCount, returningCount: row.row.returningCount })
      expect(saved?.prev).toBe(row.row.comparable?.previous ?? null)
    }
  })

  it('AC-10014.1: 코드 줄(43)의 건수 · 신환 · 재진이 rxPickRows(처방 골라 보기)와 같고, 이름은 기간 마지막 날 이름이다', () => {
    const slice = collectRx(rxSources())
    const codes = slice.saved!.codes
    const picks = rxPickRows(
      INPUT(),
      codes.map((c) => ({ code: c.key.slice(5), name: c.name })),
    )
    picks.forEach((row, i) => expect(codes[i]).toMatchObject({ count: row.count, newCount: row.newCount, returningCount: row.returningCount, name: row.name }))
    expect(codes.map((c) => c.key)).toContain('code:ZZ900')
    expect(codes[0]?.key).toBe('code:PT01') // 건수 많은 차례
  })

  it('AC-10014.1: 기간 내원(환자 대비 밑수)은 날 줄 totals.patients 합이고 비교 기간 날 줄이 없으면 비교는 null이다', () => {
    const slice = collectRx(rxSources())
    const inRange = rxDays().filter((d) => d.day >= RX_PERIOD.range.from && d.day <= RX_PERIOD.range.to)
    expect(slice.saved?.visits).toBe(inRange.reduce((s, d) => s + d.totals.patients, 0))
    const late = collectRx(rxSources({ days: rxDays('2026-11-05', '2026-12-04') }))
    expect(Object.values(late.saved!.groups).every((g) => g?.prev === null)).toBe(true)
    expect(late.saved?.prevVisits).toBeNull()
  })

  it('AC-10014.1: 기간 안 어느 날이 그 묶음 열쇠로 세지 않았으면 그 묶음은 null(다시 불러오면 보여요)이다', () => {
    const days = rxDays()
    const target = days.find((d) => d.day === '2026-11-20')!
    const dropped = target.groups[0]!.id
    target.groups = target.groups.slice(1)
    expect(collectRx(rxSources({ days })).saved?.groups[dropped]).toBeNull()
  })

  // 독립 검토(stats-compare): 비교할 기간을 고를 수 있어 묶음을 만들기 전의 날을 고르면 '0건'으로 보였다
  it('AC-12608.3: 비교할 기간 · 작년 같은 때의 어느 날이 그 묶음 열쇠로 세지 않았으면 그 값만 모름(null)이다', () => {
    const days = [...rxDays('2025-11-01', '2025-11-30'), ...rxDays()]
    const key = days[0]!.groups[0]!.id
    const other = days[0]!.groups[1]!.id
    const period = { ...RX_PERIOD_LAST, prev: { from: '2026-10-01', to: '2026-10-31' }, yoy: { from: '2025-11-01', to: '2025-11-30' } }
    const before = collectRx(rxSources({ period, days })).saved!.groups
    const without = (day: string) => days.map((row) => (row.day === day ? { ...row, groups: row.groups.filter((line) => line.id !== key) } : row))
    expect([before[key]!.prev, before[key]!.yoy].every((value) => value !== null && value > 0)).toBe(true)
    expect(collectRx(rxSources({ period, days: without('2026-10-20') })).saved!.groups).toEqual({ ...before, [key]: { ...before[key]!, prev: null } })
    const year = collectRx(rxSources({ period, days: without('2025-11-20') })).saved!.groups
    expect(year).toEqual({ ...before, [key]: { ...before[key]!, yoy: null } })
    expect(year[other]).toEqual(before[other])
  })

  it('AC-10014.1: 작년 같은 때 날 줄이 없으면 yoy는 null, 있으면 그 기간 합이다', () => {
    const last = collectRx(rxSources({ period: RX_PERIOD_LAST }))
    expect(Object.values(last.saved!.groups).every((g) => g?.yoy === null)).toBe(true)
    const withYear = collectRx(rxSources({ period: RX_PERIOD_LAST, days: [...rxDays('2025-11-01', '2025-11-30'), ...rxDays()] }))
    const key = Object.keys(withYear.saved!.groups)[0]!
    expect(withYear.saved!.groups[key]!.yoy).toBeGreaterThan(0)
    expect(withYear.saved!.yoyVisits).toBeGreaterThan(0)
  })

  it('AC-10014.1: 날 줄이 하나도 없으면 saved는 null이다', () => {
    expect(collectRx(rxSources({ days: null })).saved).toBeNull()
    expect(collectRx(rxSources({ days: rxDays('2026-01-01', '2026-01-31') })).saved).toBeNull()
  })
})

describe('AC-10014.3 · AC-10014.4 board 합계 · 12달 · 매출', () => {
  it('AC-10014.3: board 합계의 진료·처방 칸을 그대로 싣고, 없으면 null이다', () => {
    expect(collectRx(rxSources()).totals).toEqual(RX_TOTALS)
    expect(collectRx(rxSources({ totals: null })).totals).toBeNull()
  })

  it('AC-10014.4: 12달은 오늘 달까지 열두 달 차례이고 이번 달은 집계 중, 저장본 없는 달은 null이다', () => {
    const months = collectRx(rxSources()).months
    expect(months.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(months.map((m) => m.partial)).toEqual([...Array(11).fill(false), true])
    expect(months[2]).toEqual({ month: '2026-03', partial: false, all: null, byDoc: {} })
    expect(months[0]).toEqual({ month: '2026-01', partial: false, all: { visits: 2000, plain: 400 }, byDoc: { 'd:01': { visits: 1200, plain: 250 } } })
  })

  it('AC-10014.3: 매출은 매출 코드 합(대소문자 합침)이고 묶음은 넣는 처방 합, 매출 입력이 없으면 null이다', () => {
    const slice = collectRx(rxSources())
    expect(slice.amounts?.['code:PT01']).toBe(9_000_000)
    expect(slice.amounts?.['code:DS030']).toBe(3_000_000)
    expect(slice.amounts?.[RX_KEYS[0]!]).toBe(12_000_000) // PT01 + PT02
    expect(slice.amounts?.[RX_KEYS[1]!]).toBe(18_000_000) // DS030(ds030) + DS060
    expect(slice.amounts?.[RX_KEYS[2]!]).toBe(6_000_000) // IJ201, IJ301은 매출 줄 없음
    expect(slice.amounts?.[RX_KEYS[7]!]).toBe(0)
    expect(Object.values(slice.amounts!).every((v) => Number.isSafeInteger(v))).toBe(true)
    expect(collectRx(rxSources({ revenue: null })).amounts).toBeNull()
  })

  it('AC-10014.2: 코드 이름은 저장된 날 이름(없으면 코드)을 code: 열쇠로 싣는다', () => {
    const names = collectRx(rxSources()).names
    expect(names['code:DS060']).toBe('도수치료 60분')
    expect(names['code:TR01']).toBeUndefined()
  })
})

describe('AC-17705.3 42 묶음 그래프 칸 숫자(saved.charts)', () => {
  const KEY = RX_KEYS[1]! // 도수치료
  const inMonth = (from: string, to: string) => rxDays().filter((d) => d.day >= from && d.day <= to)
  const lineOf = (day: { groups: { id: string; newPatients: number; returning: number }[] }) => day.groups.find((line) => line.id === KEY)!

  it('AC-17705.3: 한 달(30일)은 일별 칸 30개이고 칸 건수 · 총환자는 그날 저장된 날 줄이다(쉰 날은 0)', () => {
    const saved = collectRx(rxSources({ period: RX_PERIOD_LAST })).saved!
    const chart = saved.charts[KEY]!
    expect(chart).toMatchObject({ grain: 'day', name: '11월', prevName: '10월' })
    expect(chart.cells).toHaveLength(30)
    expect(chart.cells.map((cell) => cell.label).slice(0, 3)).toEqual(['11/1', '11/2', '11/3'])
    expect(chart.cells[0]).toMatchObject({ long: '11월 1일 (일)', newCount: 0, returning: 0, patients: 0, partial: false }) // 일요일 — 날 줄 없음
    const days = new Map(inMonth('2026-11-01', '2026-11-30').map((d) => [d.day, d]))
    chart.cells.forEach((cell, i) => {
      const day = days.get(`2026-11-${String(i + 1).padStart(2, '0')}`)
      expect([cell.newCount, cell.returning, cell.patients]).toEqual(day === undefined ? [0, 0, 0] : [lineOf(day).newPatients, lineOf(day).returning, day.totals.patients])
    })
    // 칸 총환자 합 = 기간 내원(42 '전체 내원 중' 밑수), 진료한 날 = 총환자 > 0인 날
    expect(chart.cells.reduce((sum, cell) => sum + cell.patients, 0)).toBe(saved.visits)
    expect(chart.openDays).toBe(days.size)
  })

  it('AC-17705.3: 비교 = 비교 기간 같은 차례 칸 건수(신환 + 재진), 그 칸에 날 줄이 없으면 null', () => {
    const chart = collectRx(rxSources({ period: RX_PERIOD_LAST })).saved!.charts[KEY]!
    const oct1 = lineOf(rxDays().find((d) => d.day === '2026-10-01')!)
    expect(chart.cells[0]!.before).toBe(oct1.newPatients + oct1.returning)
    expect(chart.cells[3]!.before).toBeNull() // 10월 4일은 일요일 — 날 줄 없음
    expect(collectRx(rxSources({ period: { ...RX_PERIOD_LAST, prev: null } })).saved!.charts[KEY]!.cells.every((cell) => cell.before === null)).toBe(true)
  })

  it('AC-17705.3: period.grain 주별이면 월요일 시작 주 칸이고, 기간 밖 날이 걸친 칸은 일부 · 비교 기간에 없는 차례는 null', () => {
    const chart = collectRx(rxSources({ period: { ...RX_PERIOD_LAST, grain: 'week' } })).saved!.charts[KEY]!
    expect(chart.grain).toBe('week')
    expect(chart.cells.map((cell) => cell.label)).toEqual(['11/1', '11/2', '11/9', '11/16', '11/23', '11/30'])
    expect(chart.cells.map((cell) => cell.partial)).toEqual([true, false, false, false, false, true])
    const week = inMonth('2026-11-02', '2026-11-08')
    expect(chart.cells[1]).toMatchObject({
      long: '11월 2일 – 11월 8일',
      newCount: week.reduce((s, d) => s + lineOf(d).newPatients, 0),
      returning: week.reduce((s, d) => s + lineOf(d).returning, 0),
      patients: week.reduce((s, d) => s + d.totals.patients, 0),
    })
    // 10월 주 칸은 다섯(9/28 · 10/5 · 10/12 · 10/19 · 10/26 주) — 여섯째 칸은 견줄 칸이 없다
    const octWeek = inMonth('2026-10-05', '2026-10-11')
    expect(chart.cells[1]!.before).toBe(octWeek.reduce((s, d) => s + lineOf(d).newPatients + lineOf(d).returning, 0))
    expect(chart.cells[5]!.before).toBeNull()
  })

  it('AC-17705.3: 아직 안 끝난 날(partial 날 줄)이 든 칸은 일부다', () => {
    const days = rxDays().map((d) => (d.day === '2026-11-10' ? { ...d, partial: true } : d))
    const cells = collectRx(rxSources({ period: RX_PERIOD_LAST, days })).saved!.charts[KEY]!.cells
    expect(cells.map((cell, i) => (cell.partial ? i : -1)).filter((i) => i >= 0)).toEqual([9])
  })

  it('AC-17705.3: 기간 안 어느 날이 그 묶음 열쇠로 세지 않았으면 그 묶음 그래프는 없고, 비교 칸 날이 세지 않았으면 그 칸 비교만 null', () => {
    const dropped = rxDays().map((d) => (d.day === '2026-11-20' ? { ...d, groups: d.groups.filter((line) => line.id !== KEY) } : d))
    const charts = collectRx(rxSources({ period: RX_PERIOD_LAST, days: dropped })).saved!.charts
    expect(charts[KEY]).toBeUndefined()
    expect(charts[RX_KEYS[0]!]).toBeDefined()
    const prevDropped = rxDays().map((d) => (d.day === '2026-10-02' ? { ...d, groups: d.groups.filter((line) => line.id !== KEY) } : d))
    const cells = collectRx(rxSources({ period: RX_PERIOD_LAST, days: prevDropped })).saved!.charts[KEY]!.cells
    expect(cells[1]!.before).toBeNull()
    expect(cells[2]!.before).not.toBeNull()
  })

  it('AC-17705.3 · AC-10024.1: 그래프 칸에는 날짜 글(YYYY-MM-DD)이 없다', () => {
    const text = JSON.stringify(collectRx(rxSources({ period: { ...RX_PERIOD_LAST, grain: 'week' } })).saved!.charts)
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
  })
})

describe('AC-10024.1 slice는 합계만', () => {
  it('AC-10024.1: slice 글에 숫자 다섯 자리 이상 글 · 날짜 줄 목록이 없다', () => {
    const text = JSON.stringify(collectRx(rxSources()))
    expect(text).not.toMatch(/"\d{5,}"/)
    expect(text).not.toMatch(/\[[^\]]*"\d{4}-\d{2}-\d{2}"/)
  })
})
