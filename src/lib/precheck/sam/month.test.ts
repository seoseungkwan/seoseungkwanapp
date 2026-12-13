import { describe, expect, it } from 'vitest'
import { fakeSam, type FakeClaim } from '../../../../fixtures/precheck/make-fake-sam'
import { toClaimMonth } from './month'
import { parseSam } from './parse'

const base: FakeClaim = { name: '가상환자01', rrn: '9001011000001', date: '20261207', dx: [['M170', '1']], items: [{ code: 'KK090', price: 10000 }, { code: 'MM070', price: 4000, hang: 'U' }], memos: ['우측 무릎 IA'] }
const read = (claims: FakeClaim[], form: 'H010' | 'H011' | 'C010' = 'H010', billNo?: string) => parseSam(fakeSam(claims, form, { billNo }))!

describe('청구 파일 → 점검 자료', () => {
  it('AC-13001.1 명세서마다 진료 하나: 상병 · 처방 · 특정내역 글이 들어간다', () => {
    const { month, claims, repeated } = toClaimMonth([read([base])])
    expect(claims).toHaveLength(1)
    expect(repeated).toBe(0)
    expect(month.visits[0]).toMatchObject({ date: '2026-12-07', month: '2026-12', lines: ['MX999 우측 무릎 IA'], dx: [{ c: 'M170', m: true }] })
    expect(month.hasDx).toBe(true)
  })

  it('AC-13001.2 U항 줄은 급여가 아닌 줄이다', () => {
    const { month } = toClaimMonth([read([base])])
    expect(month.visits[0].rx.map((line) => [line.code, line.benefit])).toEqual([['KK090', true], ['MM070', false]])
  })

  it('AC-13001.4 사람마다 차례 번호를 주고 이름 · 주민번호를 점검 자료에 싣지 않는다', () => {
    const { month } = toClaimMonth([read([base, { ...base, rrn: '8505052000002' }, { ...base, date: '20261209' }])])
    expect(month.visits.map((visit) => visit.chart)).toEqual(['1', '2', '1'])
    const all = JSON.stringify([month, [...month.rxByDay]])
    for (const secret of ['가상환자', '9001011000001', '8505052000002']) expect(all).not.toContain(secret)
  })

  it('AC-13001.5 같은 명세서가 두 파일에 있으면 한 번만 세고, 종류나 날짜가 다르면 따로 센다', () => {
    const again = read([base], 'H010', '2026120099')
    const result = toClaimMonth([read([base]), again, read([base], 'H011'), read([{ ...base, date: '20261114' }], 'H010', '2026110001')])
    expect(result.claims).toHaveLength(3)
    expect(result.repeated).toBe(1)
  })

  it('AC-13001.1 같은 사람의 앞선 달 처방이 지난 기록이 된다', () => {
    const { month } = toClaimMonth([read([base]), read([{ ...base, date: '20261114' }], 'H010', '2026110001')])
    expect([...month.rxByDay.get('1')!.keys()].sort()).toEqual(['2026-11-14', '2026-12-07'])
    expect(month.visits.map((visit) => visit.date)).toEqual(['2026-11-14', '2026-12-07'])
  })
})
