import { describe, expect, it } from 'vitest'
import { addMonths } from '@/lib/analytics/dates'
import type { YearBody } from '@/types/freshYear'
import { yearBodyOf } from './check'
import { passed, STEPS } from './span'
import { talkYear } from './talk'
import { bandRows, firstRows, firstTsv, monthRows, monthsTsv, newerYear, shareRows, sharesTsv, topRows, yearFacts } from './view'

// 신환 1년: 저장된 합계 → 칸마다 줄 · 문장(spec fresh-year REQ-21904 ~ REQ-21909). 숫자는 모두 지어낸 값이다

const TO = '2026-11'
const won = (n: number) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}원`
/** 앞 열두 달은 달마다 신환 10명, 뒤 열두 달은 8명 */
export function made(patch: Partial<YearBody> = {}): YearBody {
  const months = Array.from({ length: 24 }, (_, i) => {
    const month = addMonths('2024-12', i)
    const n = i < 12 ? 10 : 8
    const steps = (values: readonly number[]) => STEPS.map((step, k) => (passed(month, step, TO) ? values[k]! * n : null))
    return { month, n, sums: steps(i < 12 ? [50_000, 100_003, 150_000, 180_000, 200_007] : [60_000, 110_000, 165_000, 170_000, 0]), days: steps([1, 3, 5, 6, 8]), once: passed(month, 365, TO) ? 3 : null }
  })
  return {
    v: 1,
    from: '2024-12',
    to: TO,
    names: { pt: '도수치료', inj: '주사' },
    months,
    bands: [12, 24, 60, 12, 6, 6],
    first: [
      { id: 'inj', n: 60, sum: 60 * 150_001, days: 60 * 6 + 5, once: 20 },
      { id: 'pt', n: 24, sum: 24 * 900_000, days: 24 * 20, once: 1 },
      { id: null, n: 40, sum: 40 * 30_000, days: 60, once: 30 },
    ],
    shares: Array.from({ length: 12 }, (_, i) => ({ month: addMonths('2025-12', i), people: [8, 20, 70] as [number, number, number], sums: (i === 11 ? [0, 0, 0] : [1_000_000, 3_000_000, 6_000_000]) as [number, number, number] })),
    top: { people: 500, sum: 110_000_000, tops: [{ percent: 1, people: 5, sum: 11_000_000 }, { percent: 5, people: 25, sum: 33_000_000 }, { percent: 10, people: 50, sum: 55_000_000 }, { percent: 20, people: 100, sum: 77_000_000 }, { percent: 50, people: 250, sum: 104_500_000 }] },
    ...patch,
  }
}
const BODY = made()
const noFresh = made({ months: BODY.months.map((one) => ({ ...one, n: 0, sums: one.sums.map((sum) => (sum === null ? null : 0)), days: one.days.map((n) => (n === null ? null : 0)), once: one.once === null ? null : 0 })), bands: [0, 0, 0, 0, 0, 0], first: [] })

describe('칸마다 줄', () => {
  it('보기 자료가 저장 몸 검사를 지난다', () => {
    expect(yearBodyOf(BODY)).toEqual(BODY)
  })
  it('AC-21904.1: 다섯 기간마다 한 분당 매출(원 미만 버림) · 1년 매출 가운데 % · 한 분당 온 날, 다시 안 오신 분', () => {
    const facts = yearFacts(BODY)!
    expect(facts).toMatchObject({ n: 120, from: '2024-12', to: '2025-11', once: { people: 36, share: 30 } })
    expect(facts.steps.map(({ name, won: per, days }) => [name, per, days])).toEqual([
      ['처음 온 날', 50_000, 1],
      ['30일 안', 100_003, 3],
      ['90일 안', 150_000, 5],
      ['180일 안', 180_000, 6],
      ['1년 안', 200_007, 8],
    ])
    expect(facts.steps[0]!.share).toBeCloseTo((50_000 / 200_007) * 100, 9)
    expect(facts.steps[4]!.share).toBe(100)
  })
  it('AC-21904.1: 원 미만은 0 쪽으로 버리고, 1년 매출이 0원 이하면 몇 %는 없다', () => {
    const sums = (values: number[]) => made({ months: BODY.months.map((one, i) => (i === 0 ? { ...one, n: 10, sums: values } : { ...one, n: 0, sums: one.sums.map((sum) => (sum === null ? null : 0)), days: one.days.map((n) => (n === null ? null : 0)), once: one.once === null ? null : 0 })) })
    expect(yearFacts(sums([19, 19, 19, 19, 19]))!.steps[0]!.won).toBe(1)
    const minus = yearFacts(sums([-19, -19, -19, -19, -19]))!.steps
    expect(minus.map(({ won: per, share }) => [per, share])).toEqual(Array(5).fill([-1, null]))
  })
  it('AC-21904.2: 여섯 나눔마다 분 수와 %', () => {
    expect(bandRows(BODY)).toEqual([
      { name: '5만 원 미만', people: 12, share: 10 },
      { name: '5만 ~ 10만 원', people: 24, share: 20 },
      { name: '10만 ~ 30만 원', people: 60, share: 50 },
      { name: '30만 ~ 50만 원', people: 12, share: 10 },
      { name: '50만 ~ 100만 원', people: 6, share: 5 },
      { name: '100만 원 이상', people: 6, share: 5 },
    ])
  })
  it('AC-21904.3: 1년이 다 지난 신환이 없으면 줄이 없다', () => {
    expect(yearFacts(noFresh)).toBeNull()
    expect(bandRows(noFresh)).toEqual([])
  })
  it('AC-21905.1: 받은 치료마다 한 분당 1년 매출 · 온 날 · 하루만 오신 비율, 묶음에 든 처방 없음은 맨 끝. 표 복사도 같은 값', () => {
    const rows = firstRows(BODY)
    expect(rows.map(({ name, n, won: per }) => [name, n, per])).toEqual([['주사', 60, 150_001], ['도수치료', 24, 900_000], ['묶음에 든 처방 없음', 40, 30_000]])
    expect(rows[0]!.days).toBeCloseTo(365 / 60, 9)
    expect(rows[2]!.once).toBe(75)
    expect(firstTsv(rows).split('\n')).toEqual(['처음 온 날 받은 치료\t신환\t한 분당 1년 매출\t한 분당 온 날\t하루만 오신 %', '주사\t60\t150001\t6.0\t33.3', '도수치료\t24\t900000\t20.0\t4.1', '묶음에 든 처방 없음\t40\t30000\t1.5\t75.0'])
  })
  it('AC-21906.1, AC-21906.2: 새 달이 위이고 맨 위에 열두 달 합. 매출이 없는 달의 %는 없다. 복사는 분 수까지', () => {
    const rows = shareRows(BODY)
    expect(rows).toHaveLength(13)
    expect(rows[0]).toEqual({ key: 'all', name: '열두 달', sum: 110_000_000, parts: [{ people: null, sum: 11_000_000, share: 10 }, { people: null, sum: 33_000_000, share: 30 }, { people: null, sum: 66_000_000, share: 60 }] })
    expect(rows[1]).toMatchObject({ key: '2026-11', name: '2026년 11월', sum: 0, parts: [{ people: 8, sum: 0, share: null }, { share: null }, { share: null }] })
    expect(rows[2]).toMatchObject({ key: '2026-10', sum: 10_000_000, parts: [{ share: 10 }, { share: 30 }, { share: 60 }] })
    const lines = sharesTsv(rows).split('\n')
    expect(lines[0]).toBe('달\t매출\t그 달 신환(명)\t매출\t%\t1년 안에 처음 오신 분(명)\t매출\t%\t그보다 먼저 오신 분(명)\t매출\t%')
    expect(lines[1]).toBe('열두 달\t110000000\t\t11000000\t10.0\t\t33000000\t30.0\t\t66000000\t60.0')
    expect(lines[2]).toBe('2026년 11월\t0\t8\t0\t\t20\t0\t\t70\t0\t')
  })
  it('AC-21907.1: 위 몇 %마다 분 수 · 매출 · 가운데 %', () => {
    expect(topRows(BODY).map(({ name, people, sum, share }) => [name, people, sum, share])).toEqual([
      ['위 1%', 5, 11_000_000, 10],
      ['위 5%', 25, 33_000_000, 30],
      ['위 10%', 50, 55_000_000, 50],
      ['위 20%', 100, 77_000_000, 70],
      ['위 50%', 250, 104_500_000, 95],
    ])
  })
  it('AC-21908.1: 새 달이 위이고, 안 지난 칸과 신환이 없는 달은 비운다', () => {
    const rows = monthRows(BODY, 'sums')
    expect(rows.map(({ month }) => month).slice(0, 3)).toEqual(['2026-11', '2026-10', '2026-09'])
    expect(rows[0]).toMatchObject({ name: '2026년 11월', n: 8, cells: [60_000, null, null, null, null] })
    expect(rows[23]).toMatchObject({ n: 10, cells: [50_000, 100_003, 150_000, 180_000, 200_007] })
    expect(monthRows(BODY, 'days')[23]!.cells).toEqual([1, 3, 5, 6, 8])
    expect(monthRows(noFresh, 'sums')[23]).toMatchObject({ n: 0, cells: [null, null, null, null, null] })
  })
  it('AC-21908.2: 표 복사에는 매출과 온 날이 모두 든다', () => {
    const lines = monthsTsv(BODY).split('\n').map((line) => line.split('\t'))
    expect(lines).toHaveLength(25)
    expect(lines[0]).toEqual(['처음 온 달', '신환', ...['처음 온 날', '30일 안', '90일 안', '180일 안', '1년 안'].map((name) => `${name} 매출`), ...['처음 온 날', '30일 안', '90일 안', '180일 안', '1년 안'].map((name) => `${name} 온 날`)])
    expect(lines[1]).toEqual(['2026년 11월', '8', '60000', '', '', '', '', '1.0', '', '', '', ''])
    expect(lines[24]).toEqual(['2024년 12월', '10', '50000', '100003', '150000', '180000', '200007', '1.0', '3.0', '5.0', '6.0', '8.0'])
  })
  it('AC-21903.5: 더 새 달까지 셀 수 있으면 그 달', () => {
    expect(newerYear('2026-11', '2026-12-26')).toBeNull()
    expect(newerYear('2026-11', '2026-12-31')).toBe('2026-12')
    expect(newerYear('2026-11', '2026-11-30')).toBeNull()
  })
})

describe('원장님께 보고할 내용', () => {
  it('AC-21909.1: 다른 칸과 같은 셈으로 만든 일곱 문장', () => {
    expect(talkYear(BODY, won)).toEqual([
      '2024년 12월 ~ 2025년 11월에 처음 오신 신환 120명은 1년 동안 한 분당 매출이 200,007원이에요. 처음 온 날 매출은 50,000원이에요.',
      '그 1년 매출의 74.9%가 처음 온 날부터 90일 안에 나왔어요.',
      '처음 온 날 뒤로 1년 동안 다시 안 오신 신환은 36명(30.0%)이에요.',
      '2026년 6월 ~ 8월 신환의 90일 매출은 한 분당 165,000원으로 한 해 앞 같은 석 달 150,000원보다 10.0% 많아요.',
      '최근 열두 달 매출의 10.0%는 그 달 신환, 30.0%는 1년 안에 처음 오신 분, 60.0%는 그보다 먼저 오신 분에게서 나왔어요.',
      '최근 열두 달 매출이 많은 위 10%(50명)에게서 그 매출의 50.0%가 나왔어요.',
      '처음 온 날 받은 치료로 나누면 도수치료 신환의 1년 매출이 가장 커요(24명, 한 분당 900,000원).',
    ])
  })
  it('AC-21909.1: 적어졌거나 같으면 그렇게 말한다. 1년 매출이 같은 치료는 모두 말한다', () => {
    const recent = (won90: number) => made({ months: BODY.months.map((one, i) => (i >= 18 && i <= 20 ? { ...one, sums: one.sums.map((sum, k) => (k === 2 ? won90 * 8 : sum)) } : one)) })
    expect(talkYear(recent(120_000), won)[3]).toBe('2026년 6월 ~ 8월 신환의 90일 매출은 한 분당 120,000원으로 한 해 앞 같은 석 달 150,000원보다 20.0% 적어요.')
    expect(talkYear(recent(150_000), won)[3]).toBe('2026년 6월 ~ 8월 신환의 90일 매출은 한 분당 150,000원으로 한 해 앞 같은 석 달과 같아요.')
    expect(talkYear(recent(150_010), won)[3]).toBe('2026년 6월 ~ 8월 신환의 90일 매출은 한 분당 150,010원으로 한 해 앞 같은 석 달 150,000원과 거의 같아요.')
    const same = made({ first: BODY.first.map((one) => (one.id === 'inj' ? { ...one, sum: 60 * 900_000 } : one)) })
    expect(talkYear(same, won).at(-1)).toBe('처음 온 날 받은 치료로 나누면 주사 · 도수치료 신환의 1년 매출이 가장 커요(한 분당 900,000원).')
  })
  it('AC-21909.2: 신환이 20명 안 되거나 견줄 것이 없으면 그 문장이 없다', () => {
    expect(talkYear(noFresh, won)).toEqual([
      '최근 열두 달 매출의 10.0%는 그 달 신환, 30.0%는 1년 안에 처음 오신 분, 60.0%는 그보다 먼저 오신 분에게서 나왔어요.',
      '최근 열두 달 매출이 많은 위 10%(50명)에게서 그 매출의 50.0%가 나왔어요.',
    ])
    const empty = { ...noFresh, shares: BODY.shares.map((one) => ({ ...one, sums: [0, 0, 0] as [number, number, number] })), top: { people: 0, sum: 0, tops: [] } }
    expect(talkYear(empty, won)).toEqual([])
    // 이름이 있는 치료가 하나뿐이면 가장 크다고 하지 않는다
    expect(talkYear(made({ first: BODY.first.slice(1) }), won).some((line) => line.includes('가장 커요'))).toBe(false)
  })
})
