import { describe, expect, it } from 'vitest'
import { diffDays } from '@/lib/analytics/dates'
import type { ClinicInfo, ClinicInput } from '@/types/consulting'
import { makeInput, makeSeries } from './fixtures'
import { stageOf } from './stage'

const TODAY = '2026-12-13'
const info = (openedOn: string | null): ClinicInfo => ({ id: 'c1', manager: null, openedOn, district: null, doctors: null, beds: null, rooms: null, memo: null })
/** 하루 매출이 달마다 rate%씩 바뀌는 의원 */
const clinic = (rate: number, openedOn: string | null, from = '2025-11-01', noise = 0): ClinicInput => {
  const revenue = (d: string) => Math.trunc(4_000_000 * (1 + rate / 100) ** (diffDays('2025-12-01', d) / 30.4) * (1 + (Number(d.slice(5, 7)) % 2 ? noise : -noise)))
  return makeInput({ series: makeSeries({ from, to: '2026-12-12', day: (d) => ({ visits: 80, fresh: 10, revenue: revenue(d) }) }), info: info(openedOn), today: TODAY })
}

describe('의원 성장 단계(stage)', () => {
  it('AC-13221.3: 개원 12달까지는 초기, 그 뒤는 흐름으로 성장 · 안정 · 정체를 가른다', () => {
    expect(stageOf(clinic(5, '2026-02-01', '2026-02-01'))).toMatchObject({ stage: 'early', name: '개원 초기', since: { day: '2026-02-01', from: 'typed', months: 10 } })
    expect(stageOf(clinic(2, '2020-05-01'))).toMatchObject({ stage: 'grow', name: '성장' })
    expect(stageOf(clinic(0.2, '2020-05-01'))).toMatchObject({ stage: 'steady', name: '안정' })
    expect(stageOf(clinic(-1, '2020-05-01'))).toMatchObject({ stage: 'flat', name: '정체' })
    expect(stageOf(clinic(0, '2025-12-13')).stage).toBe('early') // 꼭 12달째
    expect(stageOf(clinic(0, '2025-12-12')).stage).toBe('steady')
  })
  it('AC-13221.3: 근거로 달마다 하루 평균 매출과 기울기를 준다', () => {
    const s = stageOf(clinic(2, '2020-05-01'))
    if ('why' in s.trend) throw new Error(s.trend.why)
    expect(s.trend.months).toHaveLength(12)
    expect(s.trend.months[0].month).toBe('2025-12')
    expect(s.trend.months.at(-1)?.month).toBe('2026-11')
    expect(s.trend.monthly).toBeCloseTo(2, 0)
    expect(s.trend.year).toBeGreaterThan(20)
    expect(s.trend).toMatchObject({ key: 'revenue', sure: true })
    expect(s.evidence.length).toBeGreaterThanOrEqual(3)
    expect(s.rule).toMatch(/12달/)
    expect(s.text).toMatch(/성장/)
  })
  it('AC-13221.3: 개원일을 모르면 단계를 정하지 않고 까닭과 자료 첫날 · 흐름만 준다', () => {
    const s = stageOf(clinic(2, null))
    expect(s).toMatchObject({ stage: null, name: null, since: { day: '2025-11-01', from: 'data' }, trend: { kind: 'grow' } })
    expect(s.why).toMatch(/개원일/)
    expect(s.text).toMatch(/2025\.11\.1/)
    expect(stageOf(makeInput({ series: clinic(2, null).series, info: null, today: TODAY })).stage).toBeNull()
  })
  it('AC-13221.3: 달이 여섯보다 적으면 흐름을 내지 않고 까닭을 준다', () => {
    const s = stageOf(clinic(2, '2020-05-01', '2026-08-01'))
    expect(s).toMatchObject({ stage: null, trend: { why: expect.stringMatching(/4달/) }, why: expect.any(String) })
    expect(stageOf(clinic(2, '2026-08-01', '2026-08-01'))).toMatchObject({ stage: 'early', trend: { why: expect.any(String) } })
    expect(stageOf(makeInput({ series: makeSeries({ from: '2026-01-01', to: '2026-12-12', day: () => null }), today: TODAY }))).toMatchObject({ stage: null, since: null, trend: { why: expect.any(String) } })
  })
  it('AC-13221.3: 달마다 들쭉날쭉하면 흐름이 뚜렷하지 않다고 밝힌다', () => {
    const s = stageOf(clinic(1.2, '2020-05-01', '2025-11-01', 0.25))
    expect(s.trend).toMatchObject({ sure: false })
    expect(s.text).toMatch(/뚜렷하지/)
  })
  it('AC-13221.3: 매출을 모르면 내원으로 본다', () => {
    const base = clinic(0, '2020-05-01')
    const s = stageOf({ ...base, series: { ...base.series, days: base.series.days.map((d) => ({ ...d, revenue: null })) } })
    expect(s).toMatchObject({ stage: 'steady', trend: { key: 'visits' } })
  })
  it('AC-13221.3 · AC-13212.6: 확인해 볼 것에 치료나 재방문을 늘리라는 말이 없다', () => {
    for (const s of [stageOf(clinic(5, '2026-02-01', '2026-02-01')), stageOf(clinic(2, '2020-05-01')), stageOf(clinic(0, '2020-05-01')), stageOf(clinic(-2, '2020-05-01')), stageOf(clinic(2, null))]) {
      expect(s.checks.length).toBeGreaterThan(0)
      for (const text of s.checks) {
        expect(text).not.toMatch(/(치료|재방문|주사|시술)[을를율]? ?(더 )?(늘리|권하|유도)/)
        expect(text).toMatch(/요$/)
      }
    }
  })
})
