import { describe, expect, it } from 'vitest'
import { weekdayOf } from '@/lib/analytics/dates'
import { makeFacts, makeInput, makeSeries } from './fixtures'
import { metricOf } from './metrics'
import { sumOf } from './period'
import { adjust, adjustDays, cellsFrom, daySideOf, hourCells, MEASURES_OF, weekdayCells, type Adjusted, type Cell } from './standardize'

const ok = (r: Adjusted | { why: string }): Adjusted => {
  if ('why' in r) throw new Error(r.why)
  return r
}
const cells = (rows: [string, number, number | null][]): Cell[] => rows.map(([label, n, hit]) => ({ key: label, label, n, hit }))
const side = (name: string, rows: [string, number, number | null][], whole?: { n: number; hit: number | null }) => ({ name, cells: cells(rows), ...(whole ? { whole } : {}) })
const BAN = /더 나은|더 나아|잘하|잘해|못하|못해|우수|뛰어|실력|때문|덕분|F\/U|병원|니다\./

describe('같은 조건으로 맞추기(직접 표준화)', () => {
  // 자동차보험은 1회 8만 원, 건강보험은 4만 원인데 11월에 자동차보험이 줄었다 → 같은 구성으로 맞추면 차이가 없다
  const oct = side('10월', [['건강보험', 500, 20_000_000], ['자동차보험', 500, 40_000_000]])
  const nov = side('11월', [['건강보험', 900, 36_000_000], ['자동차보험', 100, 8_000_000]])

  it('AC-13214.1: 실제 값과 비교 쪽 구성으로 맞춘 값, 몇 % 달라지는지를 함께 준다', () => {
    const r = ok(adjust('insurance', 'perVisit', nov, oct))
    expect(r.a).toEqual({ name: '11월', raw: 44_000, kept: 44_000, adj: 60_000 })
    expect(r.b).toEqual({ name: '10월', raw: 60_000, kept: 60_000 })
    expect([r.covered, r.cells]).toEqual([100, 2])
    expect(r.moved?.kind).toBe('rate')
    expect(r.moved?.value).toBeCloseTo((16 / 44) * 100, 6)
    expect(r.gapRaw?.value).toBeCloseTo((-16 / 60) * 100, 6)
    expect(r.gapAdj?.value).toBeCloseTo(0, 6)
    expect(r.sentences.slice(0, 2)).toEqual(['실제 1회 진료비는 11월 44,000원, 10월 60,000원으로 11월 쪽이 26.6% 낮아요.', '보험 구성을 10월과 같게 맞추면 11월은 60,000원으로, 10월(60,000원)과 거의 같아요.'])
  })
  it('AC-13214.1: 재방문율은 %p로 견주고, 칸마다 두 쪽의 비율과 몫을 준다', () => {
    const a = side('11월', [['20대', 10, 5], ['60대', 30, 12]])
    const b = side('10월', [['20대', 30, 12], ['60대', 10, 4]])
    const r = ok(adjust('age', 'revisit30', a, b))
    expect(r.a.raw).toBeCloseTo(42.5, 6)
    expect(r.a.adj).toBeCloseTo(0.75 * 50 + 0.25 * 40, 6)
    expect(r.gapRaw).toMatchObject({ kind: 'point' })
    expect(r.gapAdj?.value).toBeCloseTo(7.5, 6)
    expect(r.rows[0]).toEqual({ key: '20대', label: '20대', a: { n: 10, share: 25, rate: 50 }, b: { n: 30, share: 75, rate: 40 }, used: true, why: null })
  })
  it('AC-13214.2: 양쪽에 다 있는 칸만 쓰고, 뺀 몫과 뺀 칸을 글로 알리고, 한 조건씩만 맞춘다고 밝힌다', () => {
    const a = side('11월', [['건강보험', 900, 36_000_000], ['자동차보험', 60, 4_800_000], ['산재', 40, 2_000_000]])
    const b = side('10월', [['건강보험', 800, 32_000_000], ['자동차보험', 190, 15_200_000], ['의료급여', 10, 300_000]])
    const r = ok(adjust('insurance', 'perVisit', a, b))
    expect(r.cells).toBe(2)
    expect(r.covered).toBe(96) // 두 쪽 가운데 더 많이 빠진 쪽
    expect(r.b.raw).toBe(47_500)
    expect(r.b.kept).toBeCloseTo(47_200_000 / 990, 4) // 비교 쪽도 같은 칸만으로 다시 센다
    expect(r.a.adj).toBeCloseTo((40_000 * 800 + 80_000 * 190) / 990, 4)
    expect(r.rows.filter((x) => !x.used).map((x) => [x.label, x.why])).toEqual([['산재', '10월에 없는 칸이에요'], ['의료급여', '11월에 없는 칸이에요']])
    const text = r.sentences.join(' ')
    expect(text).toMatch(/4%는 빼고 셌어요\(산재 · 의료급여\)/)
    expect(text).toMatch(/조건은 하나씩만 맞춰요\. 두 조건을 한꺼번에 맞춘 값이 아니에요/)
  })
  it('AC-13214.2: 저장본이 감춘 작은 칸이 있으면 전체 수로 뺀 몫을 센다', () => {
    const a = side('11월', [['20대', 40, 20], ['60대', 40, 20]], { n: 100, hit: 45 })
    const b = side('10월', [['20대', 50, 20], ['60대', 50, 20]])
    const r = ok(adjust('age', 'revisit30', a, b))
    expect(r.covered).toBe(80)
    expect([r.a.raw, r.a.kept]).toEqual([45, 50])
    expect(r.sentences.join(' ')).toMatch(/20%는 빼고/)
  })
  it('AC-13214.3: 표본이 적은 칸은 빼고, 남은 몫이 70%보다 적으면 값을 내지 않고 까닭을 준다', () => {
    const b = side('10월', [['20대', 50, 20], ['60대', 50, 20], ['70대', 9, 9]])
    const r = ok(adjust('age', 'revisit30', side('11월', [['20대', 50, 25], ['60대', 50, 25], ['70대', 20, 10]]), b))
    expect(r.rows[2]).toMatchObject({ used: false, why: '표본이 적어요(신환 10명은 있어야 해요)' })
    const few = adjust('age', 'revisit30', side('11월', [['20대', 60, 25], ['60대', 9, 5], ['70대', 31, 10]]), b)
    expect(few).toEqual({ why: expect.stringMatching(/나이.*45\.8%.*70%/) })
    expect(adjust('insurance', 'perVisit', side('11월', [['건강보험', 19, 800_000]]), side('10월', [['건강보험', 900, 36_000_000]]))).toEqual({ why: expect.stringMatching(/20/) })
  })
  it('AC-13214.3: 자료가 없거나 금액을 모르면 까닭을 준다', () => {
    const b = side('10월', [['건강보험', 900, 36_000_000]])
    expect(adjust('insurance', 'perVisit', side('11월', []), b)).toEqual({ why: '11월의 보험별 자료가 없어요' })
    expect(adjust('insurance', 'perVisit', b, side('9월', []))).toEqual({ why: '9월의 보험별 자료가 없어요' })
    expect(adjust('insurance', 'perVisit', side('11월', [['건강보험', 900, null]]), b)).toEqual({ why: '11월의 1회 진료비를 몰라서 맞출 수 없어요' })
  })
  it('AC-13214.4: 두 쪽의 구성이 같으면 맞춘 값이 실제 값과 같다', () => {
    const a = side('11월', [['20대', 30, 11], ['40대', 60, 31], ['60대', 90, 47]])
    const b = side('10월', [['20대', 10, 3], ['40대', 20, 5], ['60대', 30, 22]])
    const r = ok(adjust('age', 'revisit30', a, b))
    expect(r.a.adj).toBe(r.a.raw)
    expect(r.moved?.value).toBe(0)
    expect(r.sentences[1]).toMatch(/구성이 같아서 맞춰도 값이 그대로예요/)
  })
  it('AC-13214.4: 빼고 남은 칸의 구성이 같으면 그 칸끼리의 차이를 적는다', () => {
    const a = side('11월', [['건강보험', 900, 36_000_000], ['산재', 5, 100_000]])
    const b = side('10월', [['건강보험', 800, 30_000_000], ['자동차보험', 100, 9_000_000]])
    const r = ok(adjust('insurance', 'perVisit', a, b))
    expect([r.a.adj, r.a.kept, r.b.kept]).toEqual([40_000, 40_000, 37_500])
    expect(r.sentences).toContain('남은 칸은 보험 구성이 같아서 맞춰도 그대로고, 11월 쪽이 6.6% 높아요.')
  })
  it('AC-13214.1: 원장님끼리도 같은 함수로 견주고, 어느 쪽이 낫다고 적지 않는다', () => {
    const a = side('김가나 원장님', [['20대', 40, 10], ['60대', 10, 9]])
    const b = side('이다라 원장님', [['20대', 10, 5], ['60대', 40, 30]])
    const r = ok(adjust('age', 'revisit30', a, b, { doctors: true }))
    expect(r.sentences.join(' ')).not.toMatch(BAN)
    expect(r.sentences.at(-1)).toBe('맡은 환자가 서로 달라 생기는 차이를 줄여 본 숫자예요. 진료를 평가하는 숫자가 아니에요.')
    expect(ok(adjust('age', 'revisit30', a, b)).sentences.join(' ')).not.toMatch(/평가/)
  })
})

describe('진료일수 맞추기', () => {
  const days = (name: string, total: number | null, n: number, open = n) => ({ name, total, days: n, openDays: open })
  it('AC-13214.1: 하루 평균에 비교 쪽 날 수를 곱한다', () => {
    const r = ok(adjustDays('revenue', days('11월', 100_000_000, 20), days('10월', 115_000_000, 23)))
    expect(r).toMatchObject({ dim: 'days', a: { raw: 100_000_000, adj: 115_000_000 }, b: { raw: 115_000_000 }, covered: 100 })
    expect(r.gapRaw?.value).toBeCloseTo((-15 / 115) * 100, 6)
    expect(r.gapAdj?.value).toBe(0)
    expect(r.sentences.slice(0, 2)).toEqual(['실제 매출은 11월 1억 원, 10월 1억 1,500만 원으로 11월 쪽이 13% 낮아요.', '진료일수를 10월과 같게(20일 → 23일) 맞추면 11월은 1억 1,500만 원으로, 10월(1억 1,500만 원)과 거의 같아요.'])
  })
  it('AC-13214.4: 날 수가 같으면 맞춘 값이 실제 값과 같다', () => {
    const r = ok(adjustDays('fresh', days('11월', 101, 23), days('10월', 90, 23)))
    expect(r.a.adj).toBe(101)
    expect(ok(adjustDays('visits', days('11월', 2100, 22), days('10월', 1900, 19))).sentences[1]).toBe('진료일수를 10월과 같게(22일 → 19일) 맞추면 11월은 1,813명으로, 10월(1,900명)보다 4.5% 적어요.')
  })
  it('AC-13214.3: 날이 너무 적거나 숫자를 모르는 날이 많으면 까닭을 준다', () => {
    expect(adjustDays('revenue', days('11월', 5_000_000, 2), days('10월', 115_000_000, 23))).toEqual({ why: expect.stringMatching(/11월.*2일/) })
    expect(adjustDays('revenue', days('11월', null, 0, 20), days('10월', 115_000_000, 23))).toEqual({ why: expect.stringMatching(/11월/) })
    expect(adjustDays('revenue', days('11월', 50_000_000, 10, 20), days('10월', 115_000_000, 23))).toEqual({ why: expect.stringMatching(/50%/) })
    expect(ok(adjustDays('revenue', days('11월', 90_000_000, 18, 20), days('10월', 115_000_000, 23))).sentences.join(' ')).toMatch(/매출을 아는 날만/)
  })
  it('AC-13214.1: 기간 합에서 바로 만든다', () => {
    const series = makeSeries({ from: '2026-11-02', to: '2026-11-28', day: (d) => ({ visits: 100, fresh: 10, revenue: d === '2026-11-03' ? null : 4_000_000 }) })
    const sum = sumOf(series, { from: '2026-11-02', to: '2026-11-28' }, makeFacts(), '2026-12-13')
    expect(daySideOf('11월', 'revenue', sum)).toEqual({ name: '11월', total: 23 * 4_000_000, days: 23, openDays: 24 })
    expect(daySideOf('11월', 'fresh', sum)).toEqual({ name: '11월', total: 240, days: 24, openDays: 24 })
  })
})

describe('칸 만들기', () => {
  const day = (d: string) => (weekdayOf(d) === 6 ? { visits: 50, fresh: 4, revenue: 3_000_000, cohort: 4, back7: 1, back14: 1, back30: 2 } : { visits: 100, fresh: 10, revenue: 5_000_000, cohort: 10, back7: 4, back14: 5, back30: 6 })
  const input = makeInput({ series: makeSeries({ from: '2026-09-01', to: '2026-12-12', day }), today: '2026-12-13' })
  const range = { from: '2026-11-02', to: '2026-11-29' }

  it('AC-13214.1: 날 숫자에서 요일 칸을 만들고, 칸을 더하면 지표 셈과 같다', () => {
    const out = weekdayCells(input, range, 'revenuePerDay')
    expect(out.map((c) => [c.label, c.n])).toEqual([['월', 4], ['화', 4], ['수', 4], ['목', 4], ['금', 4], ['토', 4]])
    expect(out[5]).toMatchObject({ key: '6', hit: 12_000_000 })
    for (const id of MEASURES_OF.weekday) {
      const list = weekdayCells(input, { from: '2026-10-01', to: '2026-10-31' }, id)
      const [n, hit] = [list.reduce((s, c) => s + c.n, 0), list.reduce((s, c) => s + (c.hit ?? 0), 0)]
      const value = metricOf(id, input, { from: '2026-10-01', to: '2026-10-31' })
      expect(value.value).not.toBeNull()
      expect(Math.abs((id.startsWith('revisit') ? 100 : 1) * (hit / n) - (value.value ?? 0))).toBeLessThan(1) // 금액 지표는 원 미만을 버린다
    }
  })
  it('AC-13214.1: 요일 구성이 다른 기간도 요일을 맞추면 하루 평균이 같아진다', () => {
    const a = { name: '네 주', cells: weekdayCells(input, { from: '2026-11-02', to: '2026-11-29' }, 'visitsPerDay') }
    const b = { name: '앞 기간', cells: weekdayCells(input, { from: '2026-10-26', to: '2026-11-11' }, 'visitsPerDay') }
    const r = ok(adjust('weekday', 'visitsPerDay', a, b))
    expect(Math.abs(r.a.raw - r.b.raw)).toBeGreaterThan(0.5) // 앞 기간은 월~수가 하루씩 더 많다
    expect(r.a.adj).toBeCloseTo(r.b.raw, 6)
    expect(adjust('weekday', 'visitsPerDay', { name: '한 주', cells: weekdayCells(input, { from: '2026-11-02', to: '2026-11-07' }, 'visitsPerDay') }, b)).toEqual({ why: expect.stringMatching(/요일.*2일/) })
  })
  it('AC-13214.2: 같은 이름 칸은 더하고(여러 달 저장본), 모르는 금액이 섞이면 그 칸은 모름이다', () => {
    expect(cellsFrom([['20대', 10, 4], ['60대', 5, 1], ['20대', 20, 8], ['60대', 5, null], ['없음', null, null]])).toEqual([
      { key: '20대', label: '20대', n: 30, hit: 12 },
      { key: '60대', label: '60대', n: 10, hit: null },
    ])
  })
  it('AC-13214.1: 시간대 칸은 8시 앞과 20시 뒤를 접는다', () => {
    const n = Array.from({ length: 24 }, (_, h) => (h >= 7 && h <= 21 ? 10 : 0))
    const won = n.map((x) => x * 1000)
    const out = hourCells(n, won)
    expect(out[0]).toEqual({ key: '8', label: '9시 전', n: 20, hit: 20_000 })
    expect(out.at(-1)).toEqual({ key: '20', label: '20시부터', n: 20, hit: 20_000 })
    expect(out).toHaveLength(13)
    expect(hourCells(n, null).every((c) => c.hit === null)).toBe(true)
  })
})
