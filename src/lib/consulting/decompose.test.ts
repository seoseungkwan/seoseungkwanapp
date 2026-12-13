import { describe, expect, it } from 'vitest'
import { decompose, shapley, splitByDoctor, splitByPay } from './decompose'
import { makeInput, makeMonth, makeSeries } from './fixtures'

const PREV = { from: '2026-10-01', to: '2026-10-31' }
const NOW = { from: '2026-11-01', to: '2026-11-30' }
const make = (day: (d: string) => Record<string, number | null> | null) => makeInput({ series: makeSeries({ from: PREV.from, to: NOW.to, day }), today: '2026-12-20' })

describe('매출 변화 나눠 보기(decompose)', () => {
  it('AC-13206.1: 네 몫의 합이 실제 차이와 1원도 다르지 않다', () => {
    let seed = 7
    const rnd = (a: number, b: number) => { seed = (seed * 48271) % 2147483647; return a + (seed % (b - a + 1)) }
    for (let i = 0; i < 30; i++) {
      const input = make(() => { const fresh = rnd(0, 30); return { visits: fresh + rnd(20, 150), fresh, revenue: rnd(500_000, 9_000_001) } })
      const out = decompose(input, NOW, PREV)
      if ('why' in out) throw new Error(out.why)
      expect(out.parts.reduce((s, p) => s + p.won, 0)).toBe(out.total)
      expect(out.parts.every((p) => Number.isSafeInteger(p.won))).toBe(true)
      expect(out.total).toBe(out.used.now.revenue - out.used.prev.revenue)
    }
  })
  it('AC-13206.2: 요인의 차례를 바꿔도 몫이 같다', () => {
    const f = (v: number[]) => v[0] * (v[1] + v[2]) * v[3]
    const g = (v: number[]) => v[3] * (v[2] + v[0]) * v[1] // 자리만 바꾼 같은 식
    const a = shapley([25, 10, 90, 50_000], [23, 12, 80, 48_000], f)
    const b = shapley([90, 50_000, 10, 25], [80, 48_000, 12, 23], g)
    expect(b[3]).toBeCloseTo(a[0], 6)
    expect(b[2]).toBeCloseTo(a[1], 6)
    expect(b[0]).toBeCloseTo(a[2], 6)
    expect(b[1]).toBeCloseTo(a[3], 6)
  })
  it('AC-13205.3, AC-13206.3: 숫자가 안 들어온 날을 쉰 날로 보고 매출 까닭을 지어내지 않는다', () => {
    // 하루 매출은 늘 같은데 10월 1~15일 숫자만 없다
    const out = decompose(make((d) => (d <= '2026-10-15' ? null : { visits: 100, fresh: 10, revenue: 5_000_000 })), NOW, PREV)
    if ('why' in out) throw new Error(out.why)
    expect(out.missing.now).toBe(0)
    expect(out.missing.prev).toBeGreaterThan(8)
    expect(out.sentences).toEqual([])
    expect(out.parts[0]!.name).toBe('숫자가 있는 날 수')
    expect(out.holes).toContain(`${out.missing.prev}일`)
    expect(out.parts.reduce((s, p) => s + p.won, 0)).toBe(out.total)
    const whole = decompose(make(() => ({ visits: 100, fresh: 10, revenue: 5_000_000 })), NOW, PREV)
    expect(whole).toMatchObject({ holes: null, missing: { now: 0, prev: 0 } })
  })
  it('AC-13206.1: 한 요인만 바뀌면 그 몫에만 금액이 있다', () => {
    const out = decompose(make((d) => ({ visits: d < NOW.from ? 100 : 90, fresh: d < NOW.from ? 20 : 10, revenue: (d < NOW.from ? 100 : 90) * 50_000 })), NOW, PREV)
    if ('why' in out) throw new Error(out.why)
    const won = Object.fromEntries(out.parts.map((p) => [p.id, p.won]))
    expect(won.back).toBe(0)
    expect(won.fee).toBe(0)
    expect(won.fresh).toBeLessThan(0)
  })
  it('AC-13206.3: 매출이나 내원을 모르는 날은 빼고 뺀 날 수를 알린다', () => {
    const out = decompose(make((d) => ({ visits: 100, fresh: 10, revenue: d === '2026-11-10' ? null : 5_000_000 })), NOW, PREV)
    if ('why' in out) throw new Error(out.why)
    expect(out.dropped).toEqual({ now: 1, prev: 0 })
    expect(out.used.now.days).toBe(24)
    const none = decompose(make((d) => (d < NOW.from ? null : { visits: 100, fresh: 10, revenue: 1 })), NOW, PREV)
    expect(none).toMatchObject({ why: expect.stringMatching(/견줄/) })
  })
  it('AC-13206.4: 쉬운 문장과 함께, 1회 진료비를 같은 값으로 본다는 글이 있다', () => {
    const out = decompose(make((d) => ({ visits: d < NOW.from ? 100 : 98, fresh: d < NOW.from ? 12 : 10, revenue: (d < NOW.from ? 100 : 98) * 50_000 })), NOW, PREV)
    if ('why' in out) throw new Error(out.why)
    expect(out.sentences.some((s) => /신환이 하루 2명 줄어 약 [\d,]+만 원 줄었어요/.test(s))).toBe(true)
    expect(out.note).toMatch(/신환과 재진의 1회 진료비/)
  })
  it('AC-13211.3: 급여·비급여 나눔과 원장님별 차이', () => {
    const pay = splitByPay(make((d) => ({ visits: 100, fresh: 10, revenue: 5_000_000, insured: d < NOW.from ? 3_000_000 : 2_500_000, nonPay: d < NOW.from ? 2_000_000 : 2_500_000, other: 0 })), NOW, PREV)
    if ('why' in pay) throw new Error(pay.why)
    expect(pay.rows.map((r) => r.id)).toEqual(['insured', 'nonPay', 'other'])
    expect(pay.rows.reduce((s, r) => s + r.now - r.prev, 0)).toBe(pay.total.now - pay.total.prev)
    const doc = splitByDoctor(makeMonth('2026-11', [{ name: '가', key: 'd:1', amount: 100 }, { name: '나', amount: 50 }]), makeMonth('2026-10', [{ name: '가', key: 'd:1', amount: 70 }, { name: '다', amount: 20 }]))
    expect(doc.map((r) => [r.name, r.now, r.prev])).toEqual([['나', 50, null], ['가', 100, 70], ['다', null, 20]])
  })
})
