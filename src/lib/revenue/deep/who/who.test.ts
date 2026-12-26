import { describe, expect, it } from 'vitest'
import type { MonthSections } from '@/types/payload'
import type { RevenueDayRow } from '@/types/revenue'
import { toDeepDays } from '../days'
import { closedRow, madeRow, madeYears } from '../fixture'
import { earlyDays, makeWho, shownOf, whoRange, type SavedSections, type WhoBook } from './book'
import { DOC_A, DOC_B, madeMonths, madeSections, SAVED_AT } from './fixture'
import { ageGrid, doctorGrid, gridTsv, peakAt, timeGrid, unknownOf } from './grid'
import { ageMoves, agesTsv, peopleExtremes, peopleRows, peopleTsv, perPerson } from './people'
import { talkWho } from './talk'

// 환자 보기 셈(specs/stats-deep-who TASK-1). 이름과 숫자는 모두 지어낸 값이다

const END = '2026-12-24'
const YEARS = madeYears()
const SAVED = madeMonths(YEARS)
const won = (n: number) => `${n}원`
const bookOf = (rows: readonly RevenueDayRow[] = YEARS, saved: readonly SavedSections[] = SAVED, end = END) => makeWho(toDeepDays(rows, []), end, saved)
const swap = (month: string, change: (one: MonthSections) => MonthSections | null, savedAt = SAVED_AT) => SAVED.map((row) => (row.month === month ? { month, savedAt, sections: change(row.sections!) } : row))
const monthIn = (book: WhoBook, month: string) => book.months.find((one) => one.month === month)!

/** 손으로 센 작은 의원: 2025-11 · 2026-10 · 2026-11 세 달 */
function tiny(over: Partial<Record<string, Partial<MonthSections>>> = {}) {
  const months = ['2025-11', '2026-10', '2026-11']
  const visits: Record<string, number[]> = { '2025-11': [6, 4], '2026-10': [5, 4], '2026-11': [7, 5] }
  const rows = madeYears({ from: '2025-11-01', to: '2026-11-30' }).map(({ date }) => {
    const at = Number(date.slice(8)) - 3 // 3일과 4일만 문을 열었다
    const n = visits[date.slice(0, 7)]?.[at]
    return n === undefined ? closedRow(date) : madeRow(date, n, 1, { insurer: n * 1000, copay: 0, noncovered: 1, other: 0 })
  })
  const ages: Record<string, number[]> = { '2025-11': [0, 0, 1, 0, 2, 1, 0, 0, 0, 0], '2026-10': [0, 0, 1, 1, 1, 0, 0, 0, 0, 0], '2026-11': [0, 0, 0, 1, 1, 3, 0, 0, 0, 0] }
  const saved = months.map((month): SavedSections => {
    const base = madeSections(rows, month)
    const people = ages[month]!.reduce((a, b) => a + b, 0)
    const hours = Array.from({ length: 13 }, (_, i) => (i === 1 ? visits[month]![0]! : i === 6 ? visits[month]![1]! : 0))
    return { month, savedAt: SAVED_AT, sections: { ...base, mix: { ...base.mix, people, age: base.mix.age.map(({ name }, i) => ({ name, people: ages[month]![i]! })) }, hours: { ...base.hours, hours }, doctors: [], ...over[month] } }
  })
  return makeWho(toDeepDays(rows, []), '2026-11-30', saved)
}

describe('REQ-21202 비트와 맞는 달만', () => {
  it('AC-21202.1 끝난 달만 새 달부터 25달이고 보이는 것은 13달이다. 읽는 범위도 마지막으로 끝난 달부터 25달이다', () => {
    expect(whoRange(END)).toEqual({ from: '2024-11', to: '2026-11' })
    expect(whoRange('2026-12-31')).toEqual({ from: '2024-12', to: '2026-12' })
    // 깊이 보기가 읽은 날 줄(이번 달까지 25달)보다 앞에 한 달이 더 든다. 말일이면 더 읽을 것이 없다
    expect(earlyDays(END)).toEqual({ from: '2024-11-01', to: '2024-11-30' })
    expect(earlyDays('2026-12-31')).toBeNull()
    const rows = madeYears({ from: '2024-10-01' })
    const book = bookOf(rows, madeMonths(rows))
    expect(book.months.map(({ month }) => month)).toEqual(Array.from({ length: 25 }, (_, i) => new Date(Date.UTC(2026, 10 - i, 1)).toISOString().slice(0, 7)))
    expect(book.running).toBe('2026-12')
    expect(shownOf(book)).toHaveLength(13)
    expect(book.months.every(({ state }) => state === 'ok')).toBe(true)
    expect(peopleRows(book).every(({ peopleRate, wonRate }) => peopleRate !== null && wonRate !== null)).toBe(true) // 가장 옛 달도 작년과 견준다
    const year = madeYears({ to: '2026-12-31' })
    const whole = bookOf(year, madeMonths(year, '2027-01-01T01:00:00+00:00'), '2026-12-31')
    expect(whole.months[0]).toMatchObject({ month: '2026-12', state: 'ok' })
    expect(whole.running).toBeNull()
  })

  it('AC-21202.1 · AC-21202.3 끝난 달인데 날 줄이 덜 저장됐으면 덜 끝난 달이 아니라 다시 불러올 달이다', () => {
    const book = bookOf(YEARS.filter(({ date }) => date <= '2026-11-29'))
    expect(book.months[0]).toMatchObject({ month: '2026-11', state: 'stale' })
    expect(book.running).toBe('2026-12')
  })

  it('AC-21202.2 접수 합이 맞아도 달이 끝나기 전에 저장된 것은 쓰지 않는다(한국 시각 다음 달 1일 0시부터)', () => {
    const at = (savedAt: string) => monthIn(bookOf(YEARS, swap('2026-10', (one) => one, savedAt)), '2026-10').state
    expect(at('2026-10-15T03:00:00+00:00')).toBe('stale')
    expect(at('2026-10-31T14:59:59+00:00')).toBe('stale')
    expect(at('2026-10-31T15:00:00+00:00')).toBe('ok')
    expect(at('')).toBe('stale')
  })

  it('AC-21202.2 접수 합이 1건이라도 다르거나, 빠진 날이 있거나, 덜 끝났을 때 저장된 달은 쓰지 않는다', () => {
    const off = bookOf(YEARS, swap('2026-10', (one) => ({ ...one, hours: { ...one.hours, weekdays: one.hours.weekdays.map((n, i) => (i === 0 ? n + 1 : n)) } })))
    expect(monthIn(off, '2026-10')).toMatchObject({ state: 'stale', sections: null })
    // 시각을 모르는 접수까지 더해 맞으면 쓴다
    const vague = bookOf(YEARS, swap('2026-10', (one) => ({ ...one, hours: { ...one.hours, weekdays: one.hours.weekdays.map((n, i) => (i === 0 ? n - 2 : n)), unknown: 2 } })))
    expect(monthIn(vague, '2026-10').state).toBe('ok')
    expect(monthIn(bookOf(YEARS.filter(({ date }) => date !== '2026-10-06')), '2026-10').state).toBe('stale')
    expect(monthIn(bookOf(YEARS, swap('2026-10', (one) => ({ ...one, partial: true }))), '2026-10').state).toBe('stale')
  })

  it('AC-21202.2 접수를 모르는 날이 든 달도 쓰지 않는다', () => {
    const rows = YEARS.map((row) => (row.date === '2026-10-06' ? { ...row, visits: null, newPatients: null, returnVisits: null } : row))
    expect(monthIn(bookOf(rows), '2026-10').state).toBe('stale')
  })

  it('AC-21202.3 저장된 것이 없는 달은 none이고, 저장된 첫 달보다 앞은 없다', () => {
    const book = bookOf(YEARS, swap('2026-10', () => null).filter(({ month }) => month !== '2026-09'))
    expect(monthIn(book, '2026-10').state).toBe('none')
    expect(monthIn(book, '2026-09').state).toBe('none')
    expect(bookOf(YEARS.filter(({ date }) => date >= '2026-05-01')).months.at(-1)!.month).toBe('2026-05')
  })

  it('AC-21202.4 옛 셈으로 저장된 원장님 숫자는 쓰지 않고, 매출은 합이 그 달 매출과 같을 때만 쓴다', () => {
    const book = bookOf(YEARS, swap('2026-10', (one) => one, '2026-12-09T14:59:59+00:00'))
    expect(monthIn(book, '2026-10')).toMatchObject({ state: 'ok', doctors: null, oldDoctors: true })
    expect(monthIn(bookOf(YEARS, swap('2026-10', (one) => one, '2026-12-09T15:00:00+00:00')), '2026-10')).toMatchObject({ oldDoctors: false, doctors: [{}, {}] })
    expect(monthIn(bookOf(YEARS, swap('2026-01', (one) => one, '2026-12-01T00:00:00+00:00')), '2026-01')).toMatchObject({ state: 'ok', oldDoctors: false }) // 한 분만 진료한 달
    const off = bookOf(YEARS, swap('2026-10', (one) => ({ ...one, doctors: one.doctors.map((doctor, i) => (i === 0 ? { ...doctor, amount: doctor.amount + 1 } : doctor)) })))
    expect(monthIn(off, '2026-10').doctors!.every(({ amount }) => amount === null)).toBe(true)
    expect(monthIn(off, '2026-10').doctors![0]!.patients).toBeGreaterThan(0)
    expect(monthIn(off, '2026-11').doctors!.every(({ amount }) => amount !== null)).toBe(true)
  })
})

describe('REQ-21203 환자 한 분', () => {
  it('AC-21203.1 돌려준 돈이 더 많은 달도 원 미만은 버린다', () => {
    const month = tiny().months[0]!
    expect(perPerson({ ...month, revenue: -12_003 }).won).toBe(-2400) // 5명
  })

  it('AC-21203.1 환자 · 작년보다 · 한 분이 온 횟수 · 한 분당 매출을 달마다 준다', () => {
    const rows = peopleRows(tiny())
    expect(rows.map(({ month }) => month)).toEqual(['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12', '2025-11'])
    // 2026-11: 5명 · 12건 · 12,002원 / 2025-11: 4명 · 10건 · 10,002원
    expect(rows[0]).toMatchObject({ people: 5, peopleRate: 25, times: 2.4, won: 2400, wonRate: -4 })
    expect(rows[1]).toMatchObject({ people: 3, peopleRate: null, times: 3, won: 3000, wonRate: null })
    expect(rows[2]).toMatchObject({ people: null, times: null, won: null })
  })

  it('AC-21203.1 [표 복사]는 원 단위 정수이고 모르는 칸은 빈칸이다', () => {
    const lines = peopleTsv(peopleRows(tiny())).split('\n')
    expect(lines[0]).toBe('달\t환자\t작년보다 환자\t한 분이 온 횟수\t한 분당 매출\t작년보다 한 분당 매출')
    expect(lines[1]).toBe('2026-11\t5\t25.0%\t2.40\t2400\t-4.0%')
    expect(lines[3]).toBe('2026-09 (저장 안 됨)\t\t\t\t\t')
  })

  it('AC-21203.2 쓸 수 있는 달이 셋 이상이면 최고 · 최저 달을 주고, 매출을 모르는 날이 든 달은 한 분당 매출을 모른다', () => {
    const rows = peopleRows(tiny())
    expect(peopleExtremes(rows, 'people')).toEqual({ high: '2026-11', low: '2026-10' })
    expect(peopleExtremes(rows, 'won')).toEqual({ high: '2026-10', low: '2026-11' })
    expect(peopleExtremes(rows.slice(0, 2), 'people')).toEqual({ high: null, low: null })
    const foggy = YEARS.map((row) => (row.date === '2026-10-06' ? { ...row, total: null, roughTotal: null, insurer: null, copay: null, noncovered: null, otherTotal: null, unconfirmed: true } : row))
    const october = peopleRows(bookOf(foggy)).find(({ month }) => month === '2026-10')!
    expect(october.won).toBeNull()
    expect(october.people).toBeGreaterThan(0)
  })
})

describe('REQ-21204 늘고 준 나이대', () => {
  it('AC-21204.1 나이 차례이고 모두 더하면 환자 수 차이와 같으며 양쪽 다 0명인 줄은 없다', () => {
    const view = ageMoves(tiny(), '2026-11', 'year')
    if ('lack' in view) throw new Error('견줄 수 있어야 한다')
    expect(view.rows.map(({ name, from, to }) => [name, from, to])).toEqual([['20대', 1, 0], ['30대', 0, 1], ['40대', 2, 1], ['50대', 1, 3]])
    expect([view.before, view.now]).toEqual([4, 5])
    expect(view.rows.reduce((sum, { from, to }) => sum + to - from, 0)).toBe(1)
    expect(view.other).toBe('2025-11')
    const last = ageMoves(tiny(), '2026-11', 'month')
    expect('lack' in last ? null : last.other).toBe('2026-10')
  })

  it('AC-21204.2 어느 한쪽을 쓸 수 없으면 그 달을 준다', () => {
    expect(ageMoves(tiny(), '2026-10', 'year')).toEqual({ lack: ['2025-10'] })
    expect(ageMoves(tiny(), '2026-09', 'month')).toEqual({ lack: ['2026-09', '2026-08'] })
  })

  it('AC-21208.2 [표 복사]는 두 달 환자 · 비율 · 차이와 모두 줄이다', () => {
    const view = ageMoves(tiny(), '2026-11', 'year')
    if ('lack' in view) throw new Error('견줄 수 있어야 한다')
    expect(agesTsv(view, '2026-11').split('\n')).toEqual([
      '나이대\t2025-11 환자\t2026-11 환자\t2025-11 비율\t2026-11 비율\t차이',
      '20대\t1\t0\t25.0%\t0.0%\t-1',
      '30대\t0\t1\t0.0%\t20.0%\t1',
      '40대\t2\t1\t50.0%\t20.0%\t-1',
      '50대\t1\t3\t25.0%\t60.0%\t2',
      '모두\t4\t5\t\t\t1',
    ])
  })
})

describe('REQ-21205 · REQ-21206 성적표', () => {
  it('AC-21205.1 나이대마다 13달과 모두 줄, 한 번도 없는 나이대는 줄이 없다', () => {
    const grid = ageGrid(tiny(), 'people')
    expect(grid.months).toHaveLength(13)
    expect(grid.rows.map(({ name }) => name)).toEqual(['20대', '30대', '40대', '50대'])
    expect(grid.rows[3]!.values.slice(0, 3)).toEqual([3, 0, null])
    expect(grid.all!.values.slice(0, 3)).toEqual([5, 3, null])
    const share = ageGrid(tiny(), 'share')
    expect(share.rows[3]!.values[0]).toBe(60)
    expect(share.all).toBeNull()
  })

  it('AC-21205.2 쓸 수 있는 달 셋 이상에서 가장 많은 달, 모두 같으면 없음', () => {
    const grid = ageGrid(tiny(), 'people')
    expect(peakAt(grid, grid.rows[3]!)).toBe('2026-11')
    expect(peakAt(grid, { key: 'x', name: '', values: [1, 1, null, null, null, null, null, null, null, null, null, null, 1] })).toBeNull()
    expect(peakAt(grid, { key: 'x', name: '', values: [1, 2, null, null, null, null, null, null, null, null, null, null, null] })).toBeNull()
  })

  it('AC-21206.1 하루 평균은 요일이면 그 요일 문 연 날로, 시간이면 문 연 날 모두로 나눈다', () => {
    // 2026-11-03은 화요일, 04는 수요일. 2025-11-03은 월요일, 04는 화요일
    const day = timeGrid(tiny(), 'weekday', 'day')
    expect(day.rows.map(({ name }) => name)).toEqual(['월요일', '화요일', '수요일', '토요일', '일요일'])
    expect(day.rows.find(({ name }) => name === '화요일')!.values[0]).toBe(7)
    expect(day.rows.find(({ name }) => name === '월요일')!.values[0]).toBeNull()
    expect(day.all!.values[0]).toBe(6)
    const hour = timeGrid(tiny(), 'hour', 'day')
    expect(hour.rows.map(({ name }) => name)).toEqual(['9시대', '14시대'])
    expect(hour.rows[0]!.values[0]).toBe(3.5)
    expect(timeGrid(tiny(), 'hour', 'count').rows[0]!.values[0]).toBe(7)
    expect(timeGrid(tiny(), 'hour', 'count').all!.values[0]).toBe(12)
    expect(timeGrid(tiny(), 'hour', 'share').rows[1]!.values[0]).toBeCloseTo(41.666, 2)
  })

  it('AC-21206.2 시각을 모르는 접수를 보이는 달마다 더한다', () => {
    expect(unknownOf(bookOf())).toBe(0)
    const vague = bookOf(YEARS, swap('2026-10', (one) => ({ ...one, hours: { ...one.hours, weekdays: one.hours.weekdays.map((n, i) => (i === 0 ? n - 2 : n)), unknown: 2 } })))
    expect(unknownOf(vague)).toBe(2)
  })

  it('AC-21205.1 · AC-21208.2 표 복사 글: 명 · 원은 정수, 평균 · 비율은 소수 첫째 자리, 모르면 빈칸', () => {
    const lines = gridTsv(ageGrid(tiny(), 'people'), '나이대').split('\n')
    expect(lines[0]!.split('\t').slice(0, 4)).toEqual(['나이대', '2026-11', '2026-10', '2026-09 (저장 안 됨)'])
    expect(lines.at(-1)!.split('\t').slice(0, 4)).toEqual(['모두', '5', '3', ''])
    expect(gridTsv(timeGrid(tiny(), 'hour', 'day'), '시간').split('\n')[1]!.split('\t')[1]).toBe('3.5')
    expect(gridTsv(ageGrid(tiny(), 'share'), '나이대').split('\n')[4]!.split('\t')[1]).toBe('60.0%')
  })
})

describe('REQ-21207 원장님', () => {
  it('AC-21207.1 두 분 이상 진료한 달만 숫자가 있고 많이 본 차례다', () => {
    const grid = doctorGrid(bookOf(), 'patients')!
    expect(grid.rows.map(({ name }) => name)).toEqual([DOC_A, DOC_B])
    const at = (month: string) => grid.months.findIndex((one) => one.month === month)
    expect(grid.rows[0]!.values[at('2026-02')]).toBeGreaterThan(0)
    expect(grid.rows[0]!.values[at('2026-01')]).toBeNull()
    const [money, per] = [doctorGrid(bookOf(), 'won')!, doctorGrid(bookOf(), 'per')!]
    expect(per.rows[0]!.values[0]).toBe(Math.floor(money.rows[0]!.values[0]! / grid.rows[0]!.values[0]!))
    expect(money.all!.values[0]).toBe(money.rows[0]!.values[0]! + money.rows[1]!.values[0]!)
    // 한 환자가 두 분께 받을 수 있어 환자 · 신환 · 한 분당 매출은 더하지 않는다
    expect([grid.all, per.all, doctorGrid(bookOf(), 'fresh')!.all]).toEqual([null, null, null])
  })

  it('AC-21207.1 그 달에 진료하지 않은 원장님은 0이 아니라 모름이다', () => {
    const book = bookOf(YEARS, swap('2026-10', (one) => ({ ...one, doctors: [one.doctors[0]!, { ...one.doctors[1]!, name: '사아자' }] })))
    const grid = doctorGrid(book, 'patients')!
    expect(grid.rows.map(({ name }) => name).sort()).toEqual([DOC_A, DOC_B, '사아자'].sort())
    expect(grid.rows.find(({ name }) => name === DOC_B)!.values[1]).toBeNull()
  })

  it('AC-21207.2 두 분 이상 진료한 달이 없으면 null이다', () => {
    expect(doctorGrid(tiny(), 'patients')).toBeNull()
  })
})

describe('REQ-21208 보고할 내용', () => {
  it('AC-21208.1 마지막으로 끝난 달을 다른 칸과 같은 숫자로 말한다', () => {
    expect(talkWho(tiny(), won)).toEqual([
      '11월에 다녀간 환자는 5명이에요. 작년 같은 때 4명보다 25.0% 늘었어요.',
      '환자 한 분이 한 달에 평균 2.40번 왔어요. 작년 같은 달은 2.50번이에요.',
      '환자 한 분당 매출은 2400원이에요. 작년 같은 때 2500원보다 4.0% 줄었어요.',
      '작년 같은 달보다 가장 많이 늘어난 나이대 — 50대: 1명에서 3명이 됐어요.',
      '작년 같은 달보다 가장 많이 줄어든 나이대 — 20대: 1명에서 0명이 됐어요.',
      '하루 평균 접수가 가장 많은 요일은 화요일(7.0건)이고, 가장 많은 시간은 9시대(3.5건)예요.',
    ])
  })

  it('AC-21208.1 작년을 모르면 견주지 않고, 마지막으로 끝난 달을 쓸 수 없으면 말하지 않는다', () => {
    const alone = bookOf(YEARS, SAVED.filter(({ month }) => month === '2026-11'))
    const lines = talkWho(alone, won)
    expect(lines).toHaveLength(4)
    expect(lines.join('\n')).not.toContain('작년')
    expect(talkWho(bookOf(YEARS, SAVED.filter(({ month }) => month !== '2026-11')), won)).toEqual([])
  })

  it('AC-21208.1 생년월일 없음은 늘고 준 나이대로 말하지 않는다', () => {
    const more = tiny({ '2026-11': { mix: { people: 5, age: ['10세 미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80세 이상', '생년월일 없음'].map((name, i) => ({ name, people: [0, 0, 0, 0, 0, 1, 0, 0, 0, 4][i]! })), insurance: [], town: [] } } })
    expect(talkWho(more, won).join('\n')).not.toMatch(/늘어난 나이대|생년월일/)
    expect(talkWho(more, won).join('\n')).toContain('줄어든 나이대 — 40대: 2명에서 0명이 됐어요.')
  })
})
