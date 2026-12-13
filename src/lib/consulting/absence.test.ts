import { describe, expect, it } from 'vitest'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { ClinicFacts, ClinicInput, MonthBoard } from '@/types/consulting'
import { absenceOf } from './absence'
import { makeFacts, makeInput, makeMonth, makeSeries } from './fixtures'

const TODAY = '2026-11-30'
const doctors = [{ id: 's1', name: '김가나' }, { id: 's2', name: '이다라 원장님' }]
const off = (day: string, doctorId = 's1', part: 'am' | 'pm' | null = null) => ({ day, doctorId, part })
const SIX = ['2026-08-11', '2026-09-08', '2026-09-30', '2026-10-13', '2026-10-28', '2026-11-11']
const months = ['2026-08', '2026-09', '2026-10', '2026-11'].map((m) => makeMonth(m, [{ name: '김가나', visits: 1000, days: 20 }, { name: '이다라', visits: 900, days: 20 }, { name: NO_DOCTOR, visits: 40, days: 10 }]))
type Setup = { offs: ClinicFacts['offs']; low?: string[]; gone?: string[]; closedDates?: string[]; boards?: MonthBoard[]; covered?: boolean }
const setup = ({ offs, low = offs.map((o) => o.day), gone = [], closedDates = [], boards = months, covered = true }: Setup): ClinicInput => {
  const series = makeSeries({
    from: '2026-06-01', to: '2026-11-29',
    day: (d) => (gone.includes(d) ? null : low.includes(d) ? { visits: 60, fresh: 6, revenue: 3_000_000 } : { visits: 95, fresh: 10, revenue: 5_000_000 }),
  })
  return makeInput({ series: { ...series, covers: covered ? [{ from: '2026-06-01', to: '2026-11-29' }] : [] }, facts: makeFacts({ doctors, offs, closedDates }), months: boards, today: TODAY })
}
const got = <T extends object>(value: T | { why: string }): T => {
  if ('why' in value) throw new Error(value.why)
  return value
}
const first = (input: ClinicInput) => got(got(absenceOf(input)).rows[0].effect)

describe('원장님 휴진의 영향(absence)', () => {
  it('AC-13221.2: 쉰 날과 같은 요일 앞뒤 4주 보통 날의 매출 · 내원 차이가 날 수와 함께 나온다', () => {
    const e = first(setup({ offs: SIX.map((d) => off(d)) }))
    expect(e).toMatchObject({
      days: 6, few: false, closedDays: 0,
      visits: { off: 60, normal: 95, gap: -35 }, revenue: { off: 3_000_000, normal: 5_000_000, gap: -2_000_000, rate: -40 }, fresh: { gap: -4 },
      total: { visits: -210, revenue: -12_000_000 },
    })
    expect(e.visits?.rate).toBeCloseTo((-35 / 95) * 100, 6)
    expect(e.text).toMatch(/6일.*35명.*200만 원/)
  })
  it('AC-13221.2: 5일이 안 되면 참고만, 2일이 안 되면 까닭을 준다', () => {
    expect(first(setup({ offs: SIX.slice(0, 3).map((d) => off(d)) })).few).toBe(true)
    const one = got(absenceOf(setup({ offs: [off(SIX[0])] }))).rows[0]
    expect(one).toMatchObject({ name: '김가나', effect: { why: expect.stringMatching(/1일/) } })
  })
  it('AC-13221.2: 다른 원장님이 대신 본 환자를 달 저장본의 하루 평균으로 어림한다', () => {
    // 김가나 원장님은 보통 하루 50명, 쉰 날 내원은 35명만 줄었다 → 15명쯤은 다른 원장님이 봄
    expect(first(setup({ offs: SIX.map((d) => off(d)) })).covered).toMatchObject({ usual: 50, n: 15, basis: 'estimate' })
    const single = months.map((m) => ({ ...m, doctors: m.doctors.filter((d) => d.name !== '이다라') }))
    expect(first(setup({ offs: SIX.map((d) => off(d)), boards: single })).covered).toEqual({ why: expect.stringContaining('한 분') })
    expect(first(setup({ offs: SIX.map((d) => off(d)), boards: [] })).covered).toEqual({ why: expect.stringContaining('저장본') })
    // 이름 뒤 '원장님'은 떼고 잇는다
    expect(first(setup({ offs: SIX.map((d) => off(d, 's2')) })).covered).toMatchObject({ usual: 45, n: 10 })
  })
  it('AC-13221.2: 의원이 함께 쉰 날은 0명으로 치고, 안 불러온 날 · 원래 쉬는 날 · 반차는 뺀다', () => {
    const closed = first(setup({ offs: SIX.map((d) => off(d)), gone: SIX, closedDates: [SIX[0]] }))
    expect(closed).toMatchObject({ days: 6, closedDays: 6, visits: { off: 0, normal: 95, gap: -95 } })
    expect(closed.covered).toMatchObject({ n: 0 })
    const unknown = got(absenceOf(setup({ offs: [...SIX.map((d) => off(d)), off('2026-11-15'), off('2026-11-17', 's1', 'am')], gone: SIX.slice(0, 2), covered: false }))).rows[0]
    expect(unknown).toMatchObject({ skipped: { unknown: 2, half: 1 } })
    expect(got(unknown.effect).days).toBe(4)
  })
  it('AC-13221.2: 견주는 보통 날에서 다른 휴무 날을 빼고, 두 분이 함께 쉰 날은 따로 모은다', () => {
    const offs = [...SIX.map((d) => off(d)), ...SIX.map((d) => off(d, 's2'))]
    const out = got(absenceOf(setup({ offs })))
    expect(out.rows.map((r) => r.skipped.shared)).toEqual([6, 6])
    expect(out.rows[0].effect).toEqual({ why: expect.stringContaining('함께') })
    expect(got(out.all)).toMatchObject({ days: 6, visits: { gap: -35 } })
    // 한 주 뒤 같은 요일에도 쉬었으면 그날은 보통 날이 아니다
    const near = first(setup({ offs: [off('2026-10-13'), off('2026-10-20')] }))
    expect(near.visits).toMatchObject({ off: 60, normal: 95 })
  })
  it('AC-13221.2: 휴무가 없으면 까닭을 주고, 앞으로 쉴 날은 세지 않는다', () => {
    expect(absenceOf(setup({ offs: [] }))).toEqual({ why: expect.stringContaining('휴무') })
    expect(absenceOf(setup({ offs: [off('2026-12-10')] }))).toEqual({ why: expect.stringContaining('휴무') })
    expect(absenceOf({ ...setup({ offs: [] }), facts: null })).toEqual({ why: expect.any(String) })
  })
  it('AC-13221.2 · AC-13212.6: 쉬지 말라거나 치료를 늘리라는 말이 없다', () => {
    const out = got(absenceOf(setup({ offs: SIX.map((d) => off(d)) })))
    for (const text of [...out.caveats, ...out.checks, got(out.rows[0].effect).text]) {
      expect(text).not.toMatch(/(치료|재방문|주사|시술)[을를율]? ?(더 )?(늘리|권하|유도)/)
      expect(text).not.toMatch(/(휴진|휴무|쉬는 날)[을를]? ?줄이/)
      expect(text).toMatch(/요$/)
    }
  })
})
