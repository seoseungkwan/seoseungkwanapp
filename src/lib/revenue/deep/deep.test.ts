import { describe, expect, it } from 'vitest'
import { uisRevenueRow } from '@/lib/parsers/uisarang/money'
import { perVisit, sumPeriod } from '../summary'
import { calendarOf, rankOf } from './calendar'
import { checkRanges, diffDays, runsOf } from './check'
import { deepEnd, deepSpan, matchRange, monthPart, toDeepDays, yearOf } from './days'
import { closedRow, madeRow, madeYears } from './fixture'
import { crowdOf, thirdsOf } from './groups'
import { BASE_COLUMNS, extremeOf, lacksOf, MONEY_COLUMNS, monthRows, monthsTsv } from './months'
import { rollOf, shiftOf } from './shift'
import { changeOf, feeOf, known, perDay, sumDeep } from './sum'
import { talkOf } from './talk'
import { whyOf } from './why'

// 깊이 보기 셈(specs/stats-deep TASK-1). 숫자는 모두 지어낸 값이다

const LAST = '2026-12-24'
const sales = madeYears()
const days = toDeepDays(sales, [])
const end = deepEnd(days, LAST)!

describe('하루 숫자 (REQ-20902)', () => {
  it('AC-20902.1 기간 합 · 한 번 평균 진료비 · 진료한 날이 지금 통계의 셈과 같다', () => {
    for (const range of [{ from: '2026-12-01', to: '2026-12-24' }, { from: '2026-11-01', to: '2026-11-30' }, { from: '2025-01-01', to: '2025-12-31' }, { from: '2024-12-01', to: '2026-12-24' }]) {
      const now = sumPeriod(sales, range)!
      const sum = sumDeep(days, range, true)
      expect(sum.revenue).toBe(now.total)
      expect(sum.visits).toBe(now.visits)
      expect(sum.workDays).toBe(now.workDays)
      expect(feeOf(sum)).toBe(perVisit(now))
      expect(sum.split).toEqual({ insurer: now.insurer, selfPay: now.selfPay, noncovered: now.noncovered, other: now.other, total: now.splitTotal })
      expect(sum.holes).toBe(0)
    }
  })

  it('AC-20902.1 매출은 total이고 없으면 참고 금액이며, 접수 0건이라도 금액이 있으면 진료한 날이다', () => {
    const rough = { ...closedRow('2026-12-02'), visits: 3, newPatients: 1, returnVisits: 2, total: null, insurer: null, noncovered: null, copay: null, otherTotal: null, cash: null, card: null, transfer: null, receivableIn: null, unconfirmed: true, roughTotal: 70_001 }
    const only = madeRow('2026-12-03', 0, 0, { insurer: 0, copay: 0, noncovered: 5_000, other: 0 })
    const [a, b, c] = toDeepDays([closedRow('2026-12-01'), rough, only], [])
    expect([a!.work, a!.revenue]).toEqual([false, 0])
    expect([b!.work, b!.revenue, b!.split]).toEqual([true, 70_001, null])
    expect([c!.work, c!.revenue, c!.visits]).toEqual([true, 5_000, 0])
  })

  it('AC-20902.2 매출 줄이 없는 날은 통계 날 숫자로 접수 · 신환만 채우고 매출은 모르는 것이다', () => {
    const got = toDeepDays([madeRow('2026-12-02', 80, 5, { insurer: 1, copay: 1, noncovered: 1, other: 0 })], [{ day: '2026-12-01', visits: 70, fresh: 4 }, { day: '2026-12-02', visits: 99, fresh: 9 }])
    expect(got.map((d) => [d.day, d.visits, d.fresh, d.revenue, d.work])).toEqual([['2026-12-01', 70, 4, null, true], ['2026-12-02', 80, 5, 3, true]])
    const sum = sumDeep(got, { from: '2026-12-01', to: '2026-12-02' }, true)
    expect([sum.visits, sum.revenue, sum.noRevenue, sum.workDays]).toEqual([150, 3, 1, 2])
  })

  it('AC-20902.2 하루 평균은 그 숫자를 아는 날로만 나눠 매출을 모르는 날이 평균을 낮추지 않는다', () => {
    const got = toDeepDays([madeRow('2026-12-02', 80, 6, { insurer: 900, copay: 100, noncovered: 0, other: 0 })], [{ day: '2026-12-01', visits: 70, fresh: 4 }])
    const sum = sumDeep(got, { from: '2026-12-01', to: '2026-12-02' }, true)
    expect([perDay(sum, 'visits'), perDay(sum, 'fresh'), perDay(sum, 'revenue')]).toEqual([75, 5, 1_000])
    expect(perDay(sumDeep([], { from: '2026-12-01', to: '2026-12-02' }, true), 'visits')).toBeNull()
  })

  it('AC-20902.3 비트 병원은 줄이 없는 날을 빠진 날로 세고 견주지 않는다. 의사랑은 세지 않는다', () => {
    const holed = days.filter((d) => d.day !== '2026-12-09' && d.day !== '2026-12-10')
    const range = { from: '2026-12-01', to: '2026-12-24' }
    expect(sumDeep(holed, range, true).holes).toBe(2)
    expect(sumDeep(holed, range, false).holes).toBe(0)
    const before = sumDeep(days, { from: '2025-12-01', to: '2025-12-24' }, true)
    expect(changeOf(sumDeep(holed, range, true), before, 'visits')).toBeNull()
    expect(changeOf(sumDeep(days, range, true), before, 'visits')).not.toBeNull()
    expect(whyOf(sumDeep(holed, range, true), before)).toHaveProperty('why')
  })

  it('AC-20902.3 의사랑은 줄이 열흘 넘게 이어서 없으면 견주지 않는다', () => {
    const range = { from: '2026-12-01', to: '2026-12-24' }
    const without = (from: string, to: string) => days.filter((d) => d.day < from || d.day > to)
    expect(sumDeep(without('2026-12-05', '2026-12-14'), range, false).thin).toBe(false)
    expect(sumDeep(without('2026-12-05', '2026-12-15'), range, false).thin).toBe(true)
    const before = sumDeep(days, { from: '2025-12-01', to: '2025-12-24' }, false)
    expect(changeOf(sumDeep(without('2026-12-05', '2026-12-15'), range, false), before, 'revenue')).toBeNull()
    expect(changeOf(sumDeep(without('2026-12-05', '2026-12-14'), range, false), before, 'revenue')).not.toBeNull()
  })

  it('AC-20902.2 의사랑은 매출 줄에 신환이 없어 통계 날 숫자의 접수 · 신환을 짝으로 쓰고, 비트는 섞지 않는다', () => {
    const row = uisRevenueRow('2026-12-01', { total: 1_000, covered: 700, insurer: 500, copay: 200, noncovered: 300, paid: 500, cash: 100, card: 400 }, 61)
    const stat = [{ day: '2026-12-01', visits: 60, fresh: 4 }]
    expect(toDeepDays([row], stat, true)[0]).toMatchObject({ visits: 60, fresh: 4, revenue: 1_000 })
    expect(toDeepDays([row], [], true)[0]).toMatchObject({ visits: 61, fresh: null, revenue: 1_000 })
    const dark = { ...madeRow('2026-12-01', 0, 0, { insurer: 1_000, copay: 0, noncovered: 0, other: 0 }), visits: null, newPatients: null, returnVisits: null }
    expect(toDeepDays([dark], stat)[0]).toMatchObject({ visits: null, fresh: null, work: true })
  })

  it('AC-20902.5 신환만 모르는 날이 섞이면 신환 평균은 아는 날로만 나누고, 재진 · 비율은 비우고, 내원은 견준다', () => {
    const one = (day: string, visits: number, fresh: number | null) => ({ ...madeRow(day, visits, fresh ?? 0, { insurer: 1_000, copay: 0, noncovered: 0, other: 0 }), newPatients: fresh, returnVisits: fresh === null ? null : visits - fresh })
    const range = { from: '2026-12-01', to: '2026-12-02' }
    const sum = sumDeep(toDeepDays([one('2026-12-01', 80, null), one('2026-12-02', 70, 6)], []), range, true)
    expect([sum.visits, sum.fresh, sum.back, sum.noVisits, sum.noFresh]).toEqual([150, 6, null, 0, 1])
    expect([perDay(sum, 'visits'), perDay(sum, 'fresh')]).toEqual([75, 6])
    expect([known(sum, 'visits'), known(sum, 'revenue'), known(sum, 'fee'), known(sum, 'fresh'), known(sum, 'back')]).toEqual([true, true, true, false, false])
    const before = sumDeep(toDeepDays([one('2025-12-01', 50, 5), one('2025-12-02', 50, 5)], []), { from: '2025-12-01', to: '2025-12-02' }, true)
    expect([changeOf(sum, before, 'visits'), changeOf(sum, before, 'fresh')]).toEqual([50, null])
    const [row] = monthRows(toDeepDays([one('2026-12-01', 80, null), one('2026-12-02', 70, 6)], []), '2026-12-02', true)
    const value = (name: string) => BASE_COLUMNS.find((c) => c.name === name)!.of(row!)
    expect(['신환 비율', '재진', '신환 1명당 내원'].map(value)).toEqual([null, null, null])
    expect(whyOf(sum, before)).toHaveProperty('why')
  })

  it('AC-20902.5 앞 매출이 0이나 음수(환불)면 몇 %인지 말하지 않는다', () => {
    const day = (ymd: string, won: number) => sumDeep(toDeepDays([madeRow(ymd, 10, 1, { insurer: won, copay: 0, noncovered: 0, other: 0 })], []), { from: ymd, to: ymd }, true)
    expect(changeOf(day('2026-12-01', 5_000), day('2025-12-01', -1_000), 'revenue')).toBeNull()
    expect(changeOf(day('2026-12-01', 5_000), day('2025-12-01', 0), 'revenue')).toBeNull()
    expect(changeOf(day('2026-12-01', -500), day('2025-12-01', 1_000), 'revenue')).toBe(-150)
  })

  it('AC-20902.3 의사랑의 빈 자리는 달을 넘어 이어 세고, 저장된 첫 날보다 앞이 사흘 넘게 들면 견주지 않는다', () => {
    const month = (m: string, list = days) => sumDeep(list, { from: `${m}-01`, to: m === '2026-11' ? `${m}-30` : `${m}-31` }, false)
    const gap = days.filter((d) => d.day < '2026-10-26' || d.day > '2026-11-06') // 열이틀이 두 달에 나뉨
    expect([month('2026-10', gap).thin, month('2026-11', gap).thin, month('2026-08', gap).thin]).toEqual([true, true, false])
    const from = (day: string) => days.filter((d) => d.day >= day)
    expect(month('2026-10', from('2026-10-04')).thin).toBe(false)
    expect(month('2026-10', from('2026-10-05')).thin).toBe(true)
    expect(changeOf(month('2026-11'), month('2026-10', from('2026-10-10')), 'visits')).toBeNull()
  })

  it('AC-20902.4 윤년 2월은 29일까지, 이듬해 2월은 28일까지 견준다', () => {
    expect(monthPart('2028-02', '2028-02-29')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(matchRange('2028-02', '2027-02', '2028-02-29')).toEqual({ from: '2027-02-01', to: '2027-02-28' })
    expect(matchRange('2029-02', '2028-02', '2029-02-28')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(matchRange('2028-03', '2028-02', '2028-03-29')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(yearOf('2028-02-29')).toEqual({ from: '2027-03-01', to: '2028-02-29' })
  })

  it('AC-20902.4 덜 끝난 달은 1일부터 같은 날까지, 끝난 달은 달끼리 견준다', () => {
    expect(monthPart('2026-12', '2026-12-24')).toEqual({ from: '2026-12-01', to: '2026-12-24' })
    expect(matchRange('2026-12', '2025-12', '2026-12-24')).toEqual({ from: '2025-12-01', to: '2025-12-24' })
    expect(matchRange('2026-11', '2025-11', '2026-12-24')).toEqual({ from: '2025-11-01', to: '2025-11-30' })
    expect(matchRange('2026-03', '2026-02', '2026-03-30')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(matchRange('2026-02', '2026-01', '2026-02-28')).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(deepSpan('2026-12-24')).toEqual({ from: '2024-12-01', to: '2026-12-24' })
    expect(yearOf('2026-12-24')).toEqual({ from: '2025-12-25', to: '2026-12-24' })
    expect(deepEnd(days.filter((d) => d.day <= '2026-12-20'), LAST)).toBe('2026-12-20')
    expect(deepEnd(days, '2026-12-10')).toBe('2026-12-10')
    expect(deepEnd([], LAST)).toBeNull()
  })
})

describe('성적표 (REQ-20903)', () => {
  const rows = monthRows(days, end, true)

  it('AC-20903.1 최근 13달이 새 달부터이고 칸은 정해 둔 열셋이다', () => {
    expect(rows.map((r) => r.month)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12'])
    expect(rows.map((r) => r.partial)).toEqual([true, ...Array(12).fill(false)])
    expect(BASE_COLUMNS.map((c) => c.name)).toEqual(['진료한 날', '내원', '작년보다 내원', '하루 평균 내원', '신환', '신환 비율', '재진', '신환 1명당 내원', '매출', '작년보다 매출', '하루 평균 매출', '한 번 평균 진료비', '비급여 비율'])
    const row = rows[0]!
    const value = (name: string) => BASE_COLUMNS.find((c) => c.name === name)!.of(row)
    expect(value('재진')).toBe(row.sum.visits! - row.sum.fresh!)
    expect(value('하루 평균 매출')).toBe(Math.floor(row.sum.revenue! / row.sum.workDays))
    expect(value('신환 1명당 내원')).toBeCloseTo(row.sum.visits! / row.sum.fresh!, 9)
  })

  it('AC-20903.1 저장된 첫 달보다 앞은 줄이 없다', () => {
    expect(monthRows(days.filter((d) => d.day >= '2026-10-12'), end, true).map((r) => r.month)).toEqual(['2026-12', '2026-11', '2026-10'])
  })

  it('AC-20903.2 돈 종류 칸은 아홉이고 넷(공단 · 본인 · 비급여 · 기타)의 합은 나눔이 있는 날 매출이다', () => {
    expect(MONEY_COLUMNS.map((c) => c.name)).toEqual(['매출', '공단부담', '본인부담', '비급여', '기타', '카드', '계좌이체', '현금', '미수금 받은 돈'])
    for (const row of rows) {
      const [, insurer, self, non, other] = MONEY_COLUMNS.map((c) => c.of(row))
      expect(insurer! + self! + non! + other!).toBe(row.sum.split!.total)
    }
  })

  it('AC-20903.3 끝난 달 셋 이상일 때만 최고 · 최저가 있고 덜 끝난 달 · 빠진 날이 있는 달은 빠진다', () => {
    const visits = BASE_COLUMNS[1]!
    const { high, low } = extremeOf(rows, visits)
    const full = rows.filter((r) => !r.partial).map((r) => r.sum.visits!)
    expect(rows.find((r) => r.month === high)!.sum.visits).toBe(Math.max(...full))
    expect(rows.find((r) => r.month === low)!.sum.visits).toBe(Math.min(...full))
    expect(extremeOf(rows.slice(0, 3), visits)).toEqual({ high: null, low: null })
    const holed = monthRows(days.filter((d) => d.day !== '2026-03-10'), end, true)
    expect([extremeOf(holed, visits).high, extremeOf(holed, visits).low]).not.toContain('2026-03')
  })

  it('AC-20903.3 나눔을 모르는 날이 든 달은 그 칸 최고 · 최저에서 빠지고 꼬리표로 알린다', () => {
    const blind = sales.map((row) => (row.date === '2026-03-10' ? { ...row, insurer: null, copay: null, noncovered: null, otherTotal: null, splitUnconfirmed: true } : { ...row, noncovered: row.date.startsWith('2026-03') ? 0 : row.noncovered }))
    const table = monthRows(toDeepDays(blind, []), end, true)
    const march = table.find((r) => r.month === '2026-03')!
    const column = (name: string) => MONEY_COLUMNS.find((c) => c.name === name)!
    expect(extremeOf(table, column('비급여')).low).not.toBe('2026-03')
    expect(march.sum.noSplit).toBeGreaterThan(0)
    expect(lacksOf(march.sum, true)).toContain(`급여 · 비급여 모르는 날 ${march.sum.noSplit}일`)
    // 매출 · 카드는 아는 달이라 견준다
    expect(known(march.sum, 'revenue')).toBe(march.sum.noRevenue === 0)
    expect(known(march.sum, 'split')).toBe(false)
  })

  it('AC-20903.3 꼬리표는 빠진 날 → 내원 → 신환 → 매출 → 급여 · 비급여 차례다', () => {
    const dark = [
      { ...madeRow('2026-12-02', 0, 0, { insurer: 5, copay: 0, noncovered: 0, other: 0 }), visits: null, newPatients: null, returnVisits: null },
      { ...madeRow('2026-12-03', 9, 0, { insurer: 5, copay: 0, noncovered: 0, other: 0 }), newPatients: null, returnVisits: null },
      { ...madeRow('2026-12-04', 9, 1, { insurer: 5, copay: 0, noncovered: 0, other: 0 }), insurer: null, copay: null, noncovered: null, otherTotal: null, splitUnconfirmed: true },
    ]
    const list = toDeepDays(dark, [{ day: '2026-12-05', visits: 7, fresh: 1 }])
    const row = monthRows(list, '2026-12-05', true)[0]!
    const tags = ['빠진 날 1일', '내원 모르는 날 1일', '신환 모르는 날 2일', '매출 모르는 날 1일', '급여 · 비급여 모르는 날 1일']
    expect(lacksOf(row.sum, true)).toEqual(tags)
    expect(lacksOf(row.sum, false)).toEqual(tags.slice(0, 3))
    expect(monthsTsv([row], BASE_COLUMNS).split('\n')[1]!.split('\t')[0]).toBe(`2026-12 (5일까지 · ${tags.join(' · ')})`)
  })

  it('AC-20903.4 표 복사 글은 탭으로 나뉘고 금액은 원 단위 정수, 모르는 칸은 빈칸이다', () => {
    const lines = monthsTsv(rows, BASE_COLUMNS).split('\n').map((l) => l.split('\t'))
    expect(lines).toHaveLength(14)
    expect(lines.every((l) => l.length === 14)).toBe(true)
    expect(lines[0]!.slice(0, 3)).toEqual(['달', '진료한 날', '내원'])
    expect(lines[1]![0]).toBe('2026-12 (24일까지 · 급여 · 비급여 모르는 날 1일)')
    expect(lines[2]![0]).toBe('2026-11')
    expect(lines[2]![9]).toBe(String(rows[1]!.sum.revenue))
    expect(lines[2]![6]).toMatch(/^\d+\.\d%$/)
    const none = monthsTsv(monthRows(toDeepDays([], [{ day: '2026-12-01', visits: 10, fresh: 1 }]), '2026-12-01', true), MONEY_COLUMNS).split('\n')
    expect(none[1]).toBe(`2026-12 (1일까지 · 매출 모르는 날 1일)${'\t'.repeat(9)}`)
  })
})

describe('달력 · 순위 (REQ-20904)', () => {
  it('AC-20904.1 끝 날이 든 주까지 53주 × 월~일이고 다섯 단계 · 쉰 날 · 없는 날 · 아직 안 온 날을 가른다', () => {
    const cal = calendarOf(days.filter((d) => d.day !== '2026-10-06'), end, 'visits')
    expect(cal.weeks).toHaveLength(53)
    expect(cal.weeks.every((w) => w.cells.length === 7)).toBe(true)
    expect(cal.weeks[52]!.start).toBe('2026-12-21')
    const cells = cal.weeks.flatMap((w) => w.cells)
    const of = (day: string) => cells.find((c) => c.day === day)!
    expect(of('2026-12-20').kind).toBe('off')
    expect(of('2026-10-06').kind).toBe('none')
    expect(of('2026-12-25').kind).toBe('future')
    const work = cells.filter((c) => c.kind === 'work')
    expect(new Set(work.map((c) => c.level))).toEqual(new Set([1, 2, 3, 4, 5]))
    // 값이 크면 단계가 낮지 않고, 같은 값이면 같은 단계
    for (const a of work) for (const b of work) if (a.value! >= b.value!) expect(a.level).toBeGreaterThanOrEqual(b.level)
  })

  it('AC-20904.1 의사랑은 줄이 없는 날이 쉰 날이고, 저장된 첫 날보다 앞은 줄이 없는 날이다', () => {
    const list = days.filter((d) => d.day >= '2026-10-12' && d.day !== '2026-11-05')
    const cells = calendarOf(list, end, 'visits', false).weeks.flatMap((w) => w.cells)
    const kind = (day: string) => cells.find((c) => c.day === day)!.kind
    expect([kind('2026-10-10'), kind('2026-10-12'), kind('2026-11-05')]).toEqual(['none', 'work', 'off'])
  })

  it('AC-20904.3 큰 다섯 날 · 작은 다섯 날, 같은 값이면 새 날이 먼저다', () => {
    const list = toDeepDays([['2026-12-01', 50], ['2026-12-02', 90], ['2026-12-03', 90], ['2026-12-04', 10], ['2026-12-05', 10], ['2026-12-06', 0], ['2026-12-07', 70]].map(([d, v]) => (v === 0 ? closedRow(d as string) : madeRow(d as string, v as number, 1, { insurer: 100, copay: 0, noncovered: 0, other: 0 }))), [])
    const { top, bottom } = rankOf(list, { from: '2026-12-01', to: '2026-12-07' }, 'visits', 3)
    expect(top.map((r) => [r.day.day, r.value])).toEqual([['2026-12-03', 90], ['2026-12-02', 90], ['2026-12-07', 70]])
    expect(bottom.map((r) => [r.day.day, r.value])).toEqual([['2026-12-05', 10], ['2026-12-04', 10], ['2026-12-01', 50]])
  })
})

describe('달라진 때 · 계절을 뺀 흐름 (REQ-20905)', () => {
  it('AC-20905.1 내원이 20% 줄어든 주를 찾고 앞뒤 값은 실제 합 ÷ 진료한 날이다', () => {
    const got = shiftOf(days, end, 'visits', true)
    expect(got.weeks).toHaveLength(52)
    expect(got.weeks[51]!.start).toBe('2026-12-14')
    expect(got.found!.week).toBe('2026-08-03')
    const before = sumDeep(days, { from: got.weeks[0]!.start, to: '2026-08-02' }, true)
    const after = sumDeep(days, { from: '2026-08-03', to: '2026-12-20' }, true)
    expect(got.found!.before).toBeCloseTo(before.visits! / before.workDays, 9)
    expect(got.found!.after).toBeCloseTo(after.visits! / after.workDays, 9)
    expect(got.found!.pct).toBeLessThan(-10)
  })

  it('AC-20905.2 고르게 흔들리기만 하면 없음, 12주보다 적으면 모자람', () => {
    const flat = toDeepDays(madeYears({ dip: 1 }), [])
    expect(shiftOf(flat, end, 'visits', true)).toMatchObject({ found: null, why: 'none' })
    expect(shiftOf(days.filter((d) => d.day >= '2026-10-12'), end, 'visits', true)).toMatchObject({ found: null, why: 'short' })
  })

  it('AC-20905.2 뚜렷해도 10%가 안 되면 말하지 않는다', () => {
    const small = toDeepDays(madeYears({ dip: 0.93 }), [])
    expect(shiftOf(small, end, 'visits', true).found).toBeNull()
  })

  it('AC-20905.3 끝난 달마다 12달 합이고 빠진 날이 들면 점이 없다', () => {
    const roll = rollOf(days, end, 'visits', true)
    expect(roll.points.map((p) => p.month)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
    expect(roll.points.at(-1)!.value).toBe(sumDeep(days, { from: '2025-12-01', to: '2026-11-30' }, true).visits)
    expect(roll.points[0]!.value).toBe(sumDeep(days, { from: '2024-12-01', to: '2025-11-30' }, true).visits)
    expect(roll.change).toMatchObject({ from: roll.points[0]!.value, to: roll.points.at(-1)!.value })
    const holed = rollOf(days.filter((d) => d.day !== '2025-06-10'), end, 'visits', true)
    expect(holed.points.filter((p) => p.value === null).map((p) => p.month)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05'])
    expect(rollOf(days.filter((d) => d.day >= '2025-12-01'), end, 'visits', true).change).toBeNull()
  })
})

describe('까닭 (REQ-20906)', () => {
  it('AC-20906.1 네 몫의 합이 실제 차이와 1원까지 같다', () => {
    for (const month of ['2026-12', '2026-11', '2026-10', '2026-08', '2026-02'])
      for (const other of [month.replace('2026', '2025'), '2026-01']) {
        const now = sumDeep(days, monthPart(month, end), true)
        const prev = sumDeep(days, matchRange(month, other, end), true)
        const why = whyOf(now, prev)
        if ('why' in why) throw new Error(why.why)
        expect(why.parts.map((p) => p.name)).toEqual(['진료한 날', '신환', '재진', '한 번 평균 진료비'])
        expect(why.parts.reduce((s, p) => s + p.won, 0)).toBe(now.revenue! - prev.revenue!)
        expect(why.total).toBe(now.revenue! - prev.revenue!)
        expect(why.parts.every((p) => Number.isInteger(p.won))).toBe(true)
      }
  })

  it('AC-20906.1 날 수만 다르면 몫은 모두 진료한 날이다', () => {
    const same = (n: number) => sumDeep(toDeepDays(Array.from({ length: n }, (_, i) => madeRow(`2026-12-0${i + 1}`, 10, 2, { insurer: 1_000, copay: 0, noncovered: 0, other: 0 })), []), { from: '2026-12-01', to: '2026-12-09' }, false)
    const why = whyOf(same(5), same(3))
    if ('why' in why) throw new Error(why.why)
    expect(why.parts.map((p) => p.won)).toEqual([2_000, 0, 0, 0])
  })

  it('AC-20906.2 빠진 날 · 모르는 날 · 내원 0건이면 까닭 대신 한 줄이다', () => {
    const good = sumDeep(days, { from: '2026-11-01', to: '2026-11-30' }, true)
    const none = sumDeep([], { from: '2026-10-01', to: '2026-10-31' }, true)
    const dark = sumDeep(toDeepDays([], [{ day: '2026-10-01', visits: 5, fresh: 1 }]), { from: '2026-10-01', to: '2026-10-01' }, true)
    const zero = sumDeep(toDeepDays([closedRow('2026-10-01')], []), { from: '2026-10-01', to: '2026-10-01' }, true)
    for (const bad of [none, dark, zero]) {
      expect(whyOf(good, bad)).toHaveProperty('why')
      expect(whyOf(bad, good)).toHaveProperty('why')
    }
  })
})

describe('묶음 (REQ-20907)', () => {
  const year = yearOf(end)

  it('AC-20907.1 네 묶음의 날 수 · 내원 · 매출을 더하면 1년이고 내원 범위가 겹치지 않는다', () => {
    const groups = crowdOf(days, year)
    const all = sumDeep(days, year, true)
    expect(groups.map((g) => g.name)).toEqual(['한산한 날', '보통보다 적은 날', '보통보다 많은 날', '붐비는 날'])
    expect(groups.reduce((s, g) => s + g.sum.workDays, 0)).toBe(all.workDays)
    expect(groups.reduce((s, g) => s + g.sum.visits!, 0)).toBe(all.visits)
    expect(groups.reduce((s, g) => s + g.sum.revenue!, 0)).toBe(all.revenue)
    groups.slice(1).forEach((g, i) => expect(g.min).toBeGreaterThan(groups[i]!.max))
  })

  it('AC-20907.1 같은 내원 수가 많아 묶음이 비면 그 묶음은 없다', () => {
    const flat = toDeepDays(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => madeRow(d, 30, 1, { insurer: 10, copay: 0, noncovered: 0, other: 0 })), [])
    expect(crowdOf(flat, { from: '2026-12-01', to: '2026-12-04' }).map((g) => [g.min, g.max, g.sum.workDays])).toEqual([[30, 30, 4]])
  })

  it('AC-20907.2 월초 · 중순 · 월말을 더하면 1년이다', () => {
    const thirds = thirdsOf(days, year)
    const all = sumDeep(days, year, true)
    expect(thirds.map((t) => t.name)).toEqual(['월초', '중순', '월말'])
    expect(thirds.reduce((s, t) => s + t.sum.visits!, 0)).toBe(all.visits)
    expect(thirds.reduce((s, t) => s + t.sum.revenue!, 0)).toBe(all.revenue)
    expect(thirds.reduce((s, t) => s + t.sum.workDays, 0)).toBe(all.workDays)
  })
})

describe('비트와 맞춰 보기 (REQ-20908)', () => {
  it('AC-20908.1 31일씩 새것부터 나누고, 날마다 다른 칸만 알려 준다', () => {
    expect(checkRanges({ from: '2026-11-01', to: '2026-12-24' })).toEqual([{ from: '2026-11-24', to: '2026-12-24' }, { from: '2026-11-01', to: '2026-11-23' }])
    expect(checkRanges({ from: '2026-12-01', to: '2026-12-24' })).toEqual([{ from: '2026-12-01', to: '2026-12-24' }])
    const range = { from: '2026-12-01', to: '2026-12-03' }
    const bit = [madeRow('2026-12-01', 80, 5, { insurer: 100, copay: 20, noncovered: 3, other: 0 }), madeRow('2026-12-02', 81, 6, { insurer: 100, copay: 20, noncovered: 3, other: 0 }), closedRow('2026-12-03')]
    const bare = bit.map((row) => ({ ...row, roughTotal: undefined }))
    expect(diffDays(bit, bare, range)).toEqual({ days: 3, saved: 3, diffs: [], unread: [], unsure: [] })
    const saved = [bit[0]!, { ...bit[1]!, visits: 80, returnVisits: 74 }]
    expect(diffDays(saved, bit, range)).toEqual({
      days: 3, saved: 2, unread: [], unsure: [],
      diffs: [{ day: '2026-12-02', missing: false, changes: [{ name: '내원', from: 80, to: 81 }, { name: '재진', from: 74, to: 75 }] }, { day: '2026-12-03', missing: true, changes: [] }],
    })
    expect(diffDays(bit, bit.slice(0, 2), range).unread).toEqual(['2026-12-03'])
  })

  it('AC-20908.4 비트가 숫자를 정하지 못한 날은 같다고도 다르다고도 하지 않고 따로 센다', () => {
    const range = { from: '2026-12-01', to: '2026-12-05' }
    const row = (date: string) => madeRow(date, 80, 5, { insurer: 100, copay: 20, noncovered: 3, other: 0 })
    const noVisits = { ...row('2026-12-01'), visits: null, newPatients: null, returnVisits: null }
    const noFresh = { ...row('2026-12-02'), newPatients: null, returnVisits: null }
    const noWon = { ...row('2026-12-03'), total: null, insurer: null, copay: null, noncovered: null, otherTotal: null, cash: null, card: null, transfer: null, receivableIn: null, unconfirmed: true, roughTotal: null }
    const noSplit = { ...row('2026-12-04'), insurer: null, copay: null, noncovered: null, otherTotal: null, splitUnconfirmed: true }
    // 저장된 것에도 똑같이 비어 있거나(1일), 저장된 숫자가 비트에서 비었거나(2~4일), 저장된 줄이 아예 없어도(5일) 견준 날이 아니다
    const saved = [noVisits, row('2026-12-02'), row('2026-12-03'), row('2026-12-04')]
    const bit = [noVisits, noFresh, noWon, noSplit, { ...noVisits, date: '2026-12-05' }]
    expect(diffDays(saved, bit, range)).toEqual({ days: 0, saved: 0, diffs: [], unread: [], unsure: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'] })
    // 나눔만 똑같이 비어 있으면 견줄 수 있는 것은 모두 같다
    expect(diffDays([noSplit], [noSplit], { from: '2026-12-04', to: '2026-12-04' })).toEqual({ days: 1, saved: 1, diffs: [], unread: [], unsure: [] })
    // 참고 금액이 확인된 금액으로 바뀐 것은 고칠 날이다
    const rough = { ...noWon, roughTotal: 120 }
    expect(diffDays([rough], [row('2026-12-03')], { from: '2026-12-03', to: '2026-12-03' }).diffs).toHaveLength(1)
  })

  it('AC-20908.3 고칠 자리는 첫 다른 날 ~ 마지막 다른 날이고, 비트가 모르는 날에서 끊는다', () => {
    const diffs = ['2026-12-01', '2026-12-05', '2026-12-07', '2026-12-08'].map((day) => ({ day, missing: true, changes: [] }))
    expect(runsOf({ diffs, unread: [], unsure: [] })).toEqual([{ from: '2026-12-01', to: '2026-12-08' }])
    expect(runsOf({ diffs, unread: ['2026-12-03'], unsure: ['2026-12-06', '2026-12-20'] })).toEqual([
      { from: '2026-12-01', to: '2026-12-01' }, { from: '2026-12-05', to: '2026-12-05' }, { from: '2026-12-07', to: '2026-12-08' },
    ])
    expect(runsOf({ diffs: [], unread: ['2026-12-03'], unsure: [] })).toEqual([])
  })
})

describe('보고할 내용 · 따로 센 셈 (REQ-20909)', () => {
  const won = (n: number) => `${n}원`

  it('AC-20909.1 문장의 숫자는 다른 칸 숫자와 같고 권하는 말이 없다', () => {
    const lines = talkOf({ days, end, gaps: true, won })
    const now = sumDeep(days, { from: '2026-12-01', to: '2026-12-24' }, true)
    const ago = sumDeep(days, { from: '2025-12-01', to: '2025-12-24' }, true)
    expect(lines[0]).toContain(`${now.revenue}원`)
    expect(lines[0]).toContain(`${ago.revenue}원`)
    expect(lines[0]).toContain('12월 1~24일')
    expect(lines.some((l) => l.startsWith('매출이 줄어든 가장 큰 까닭은'))).toBe(true)
    expect(lines.some((l) => l.includes(`신환은 ${now.fresh}명`))).toBe(true)
    expect(lines.some((l) => l.includes('8월 3일 주부터'))).toBe(true)
    const best = rankOf(days, yearOf(end), 'visits', 1).top[0]!
    expect(lines.some((l) => l.includes('가장 많았던 날') && l.includes(`${best.value}건`))).toBe(true)
    expect(lines.join(' ')).not.toMatch(/하세요|늘리|권해|예상/)
  })

  it('AC-20909.1 셀 수 없는 것은 문장이 없다', () => {
    const few = toDeepDays([], [{ day: '2026-12-23', visits: 70, fresh: 3 }, { day: '2026-12-24', visits: 71, fresh: 4 }])
    const lines = talkOf({ days: few, end: '2026-12-24', gaps: true, won })
    expect(lines).toEqual(['최근 1년에 내원이 가장 많았던 날은 12월 24일(목) 71건이에요.'])
  })

  it('AC-20909.3 저장소 셈을 쓰지 않는 단순한 다시 세기와 아홉 칸 숫자가 모두 같다', () => {
    // 여기서는 원래 줄(sales)을 하나씩 더하기만 한다
    const money = (r: (typeof sales)[number]) => r.total ?? r.roughTotal ?? 0
    const pick = (test: (d: string) => boolean) => {
      const list = sales.filter((r) => test(r.date) && (r.visits! > 0 || money(r) !== 0))
      const add = (f: (r: (typeof sales)[number]) => number | null) => list.reduce((s, r) => s + (f(r) ?? 0), 0)
      return { list, n: list.length, visits: add((r) => r.visits), fresh: add((r) => r.newPatients), won: add(money), non: add((r) => r.noncovered), card: add((r) => r.card), cash: add((r) => r.cash), transfer: add((r) => r.transfer), owed: add((r) => r.receivableIn) }
    }
    for (const row of monthRows(days, end, true)) {
      const plain = pick((d) => d.startsWith(row.month) && d <= end)
      const ago = pick((d) => d.startsWith(`${Number(row.month.slice(0, 4)) - 1}${row.month.slice(4)}`) && (!row.partial || d.slice(8) <= '24'))
      expect([row.sum.workDays, row.sum.visits, row.sum.fresh, row.sum.revenue, row.sum.split!.noncovered, row.sum.card, row.sum.cash, row.sum.transfer, row.sum.receivable]).toEqual([plain.n, plain.visits, plain.fresh, plain.won, plain.non, plain.card, plain.cash, plain.transfer, plain.owed])
      expect(row.visitsChange).toBe(Math.trunc(((plain.visits - ago.visits) / ago.visits) * 1000 + Math.sign(plain.visits - ago.visits) * 1e-8) / 10 || 0)
    }
    const inYear = (d: string) => d >= '2025-12-25' && d <= end
    const third = (from: number, to: number) => pick((d) => inYear(d) && Number(d.slice(8)) >= from && Number(d.slice(8)) <= to)
    expect(thirdsOf(days, yearOf(end)).map((t) => [t.sum.workDays, t.sum.visits, t.sum.fresh, t.sum.revenue])).toEqual([third(1, 10), third(11, 20), third(21, 31)].map((t) => [t.n, t.visits, t.fresh, t.won]))
    const best = pick(inYear).list.map(money).sort((a, b) => b - a)
    expect(rankOf(days, yearOf(end), 'revenue', 5).top.map((r) => r.value)).toEqual(best.slice(0, 5))
    expect(rankOf(days, yearOf(end), 'revenue', 5).bottom.map((r) => r.value)).toEqual(best.slice(-5).reverse())
    for (const point of rollOf(days, end, 'revenue', true).points) {
      const [y, m] = [Number(point.month.slice(0, 4)), Number(point.month.slice(5))]
      expect(point.value).toBe(pick((d) => d > `${y - 1}-${String(m).padStart(2, '0')}-31` && d <= `${point.month}-31`).won)
    }
  })
})
