import { describe, expect, it } from 'vitest'
import { perVisit, sumPeriod } from '../summary'
import { calendarOf, rankOf } from './calendar'
import { checkRanges, diffDays } from './check'
import { deepEnd, deepSpan, matchRange, monthPart, toDeepDays, yearOf } from './days'
import { closedRow, madeRow, madeYears } from './fixture'
import { crowdOf, thirdsOf } from './groups'
import { BASE_COLUMNS, extremeOf, MONEY_COLUMNS, monthRows, monthsTsv } from './months'
import { rollOf, shiftOf } from './shift'
import { changeOf, feeOf, perDay, sumDeep } from './sum'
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
    expect(BASE_COLUMNS.map((c) => c.name)).toEqual(['진료한 날', '내원', '하루 평균 내원', '신환', '신환 비율', '재진', '신환 1명당 내원', '매출', '하루 평균 매출', '한 번 평균 진료비', '비급여 비율', '작년보다 내원', '작년보다 매출'])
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

  it('AC-20903.4 표 복사 글은 탭으로 나뉘고 금액은 원 단위 정수, 모르는 칸은 빈칸이다', () => {
    const lines = monthsTsv(rows, BASE_COLUMNS).split('\n').map((l) => l.split('\t'))
    expect(lines).toHaveLength(14)
    expect(lines.every((l) => l.length === 14)).toBe(true)
    expect(lines[0]!.slice(0, 3)).toEqual(['달', '진료한 날', '내원'])
    expect(lines[1]![0]).toBe('2026-12 (24일까지)')
    expect(lines[2]![8]).toBe(String(rows[1]!.sum.revenue))
    expect(lines[2]![5]).toMatch(/^\d+\.\d%$/)
    const none = monthsTsv(monthRows(toDeepDays([], [{ day: '2026-12-01', visits: 10, fresh: 1 }]), '2026-12-01', true), MONEY_COLUMNS).split('\n')
    expect(none[1]).toBe(`2026-12 (1일까지)${'\t'.repeat(9)}`)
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
    expect(diffDays(bit, bare, range)).toEqual({ days: 3, diffs: [], unread: [] })
    const saved = [bit[0]!, { ...bit[1]!, visits: 80, returnVisits: 74 }]
    expect(diffDays(saved, bit, range)).toEqual({
      days: 3, unread: [],
      diffs: [{ day: '2026-12-02', missing: false, changes: [{ name: '내원', from: 80, to: 81 }, { name: '재진', from: 74, to: 75 }] }, { day: '2026-12-03', missing: true, changes: [] }],
    })
    expect(diffDays(bit, bit.slice(0, 2), range).unread).toEqual(['2026-12-03'])
  })
})

describe('말할 거리 · 따로 센 셈 (REQ-20909)', () => {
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
