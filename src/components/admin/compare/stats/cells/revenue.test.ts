import { describe, expect, it } from 'vitest'
import { blankSources, collectAll, type BoardSources } from '@/components/stats/board/collect'
import { FIXTURE_INVENTORY, FIXTURE_STAFF, revenueInput, revenuePeriod, revenueSources, revenueTotals } from '@/components/stats/board/fixtures/revenue'
import { cardModel } from '@/components/stats/board/models'
import { itemById, itemsOf } from '@/components/stats/board/registry'
import type { BoardCtx, ItemId } from '@/types/statsBoard'
import { compareRange, noteWords, type Span } from '../period'
import { whyOf } from '../reasons'
import type { CellOut } from '../types'
import { SPECS } from './revenue'

// 매출 탭 칸 값 16개(spec compare-all design.md §7 매출). 자료는 stats/board/fixtures/revenue.ts(모두 지어낸 값, 오늘 2026-12-05)
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const Q30 = revenueSources('q30d')
const specOf = (id: ItemId) => SPECS.find((one) => one.id === id)!
const inputOf = (id: ItemId, src: BoardSources) => {
  const data = collectAll(src)
  const item = itemById(id)!
  return { item, data, model: cardModel(item, data, CTX), src, picks: [] }
}
const okOf = (id: ItemId, src: BoardSources = Q30) => {
  const { model } = inputOf(id, src)
  if (model.kind !== 'ok') throw new Error(`${id} 모델이 ok가 아니다`)
  return model
}
const cell = (id: ItemId, src: BoardSources = Q30): CellOut => specOf(id).cell(inputOf(id, src))
const valueOf = (id: ItemId, src?: BoardSources) => {
  const out = cell(id, src)
  if (out?.kind !== 'num') throw new Error(`${id} 숫자 칸이 아니다`)
  return out.value
}
const numText = (id: ItemId, src?: BoardSources) => specOf(id).fmt!(valueOf(id, src))
const textOf = (id: ItemId, src?: BoardSources) => {
  const out = cell(id, src)
  if (out?.kind !== 'text') throw new Error(`${id} 글 칸이 아니다`)
  return out
}
/** 화면에 나올 까닭(저장본 · 날 줄이 있다고 치고) */
const why = (id: ItemId, src: BoardSources) => whyOf({ spec: specOf(id), saved: 'ready', hasDays: true, out: cell(id, src), model: inputOf(id, src).model })?.why ?? null
const noGroups: BoardSources = { ...Q30, rxGroups: [], revenue: revenueInput('q30d', { groups: [] }) }

describe('AC-12509.3 매출 카드 정의', () => {
  it('AC-12509.3: 열여섯 장이 통계 탭 차례대로 있고 꼴 · 방향 · 작은 글 · 되는 곳이 §7 표와 같다', () => {
    const words = noteWords({ kind: 'q30d' }, '2026-12-12')
    expect(SPECS.map((one) => one.id)).toEqual(itemsOf('revenue').map((one) => one.id))
    expect(SPECS.map((one) => [one.id, one.shape, one.dir, one.note(words), one.snap, one.old, one.uis])).toEqual([
      ['c1', 'num', 1, '위는 총매출, 아래는 하루 평균', false, 'month', true],
      ['c5', 'num', 1, '총매출 ÷ 내원', false, 'month', true],
      ['c15', 'num', 1, '총매출 ÷ 문 연 시간', false, 'month', true],
      ['c2', 'text', 0, '매출이 가장 높은 날', false, 'month', true],
      ['c3', 'num', 0, '매출 가운데 비급여', false, 'month', true],
      ['c4', 'text', 0, '매출이 가장 많은 치료', false, 'month', false],
      ['c9', 'text', 0, '한 건 값이 첫 달보다', false, 'month', false],
      ['c14', 'num', 0, '3만 원 아래로 낸 내원', true, 'no', false],
      ['c7', 'num', 1, '앞 기간과 매출 차이', true, 'no', false],
      ['c8', 'text', 0, '매출이 가장 많은 요일', false, 'month', true],
      ['c74', 'text', 0, '매출이 가장 많은 시각', true, 'no', false],
      ['c13', 'num', 0, '많이 낸 10명 중 1명이 낸 몫', true, 'no', false],
      ['c10', 'num', 0, '받은 돈 가운데 카드', false, 'month', true],
      ['c11', 'num', 0, '이 기간에 받은 미수금', false, 'month', false],
      ['c17', 'num', -1, '직원 급여 ÷ 총매출', false, 'month', true],
      ['c16', 'text', 0, '재료비 비율이 가장 높은 치료', false, 'month', false],
    ])
    for (const one of SPECS) expect(one.fmt !== undefined, one.id).toBe(one.shape === 'num')
  })

  it('AC-12509.3: c2 작은 글의 날 · 달은 모델이 그리는 막대 칸과 같다(여섯 기간)', () => {
    const WORD = { day: '날', week: '주', month: '달' }
    const spans: Span[] = [{ kind: 'month', month: '2026-11' }, { kind: 'q7d' }, { kind: 'q30d' }, { kind: 'q90d' }, { kind: 'q12m' }, { kind: 'ytd' }]
    for (const span of spans) {
      const { range, lastDay } = compareRange(span, '2026-12-05')
      const unit = collectAll({ ...Q30, revenue: revenueInput('q30d', { range, lastDay }) }).slices.revenue.days!.trend.unit
      expect(specOf('c2').note(noteWords(span, '2026-12-05')), span.kind).toBe(`매출이 가장 높은 ${WORD[unit]}`)
    }
  })
})

describe('AC-12506.2 매출 칸은 모델 큰 숫자와 같은 값이다(단위만 바꿈)', () => {
  it('AC-12506.2: c1 · c11은 원을 만 원으로, c5 · c15는 원 그대로, c10은 % 그대로다', () => {
    for (const id of ['c1', 'c11'] as ItemId[]) expect(valueOf(id), id).toBe(okOf(id).num!.value / 10_000)
    for (const id of ['c5', 'c15', 'c10'] as ItemId[]) expect(valueOf(id), id).toBe(okOf(id).num!.value)
  })

  it('AC-12506.2: 칸 글이 통계 탭 글과 같은 금액이다(만 원 단위가 10,000배 틀리지 않는다)', () => {
    const { now } = collectAll(Q30).slices.revenue.days!
    const man = (won: number) => `${Math.trunc(won / 10_000) >= 10_000 ? `${Math.trunc(won / 1e8)}억 ` : ''}${(Math.trunc(won / 10_000) % 10_000).toLocaleString('en-US')}만 원`
    expect(now.total).toBeGreaterThan(1e8)
    expect(numText('c1')).toBe(man(now.total))
    expect(cell('c1')).toMatchObject({ small: `하루 ${man(Math.floor(now.total / now.workDays))}` })
    expect(okOf('c1').phrase).toContain(`하루 평균 ${man(Math.floor(now.total / now.workDays))}`)
    expect(numText('c5')).toBe(`${now.perVisit!.toLocaleString('en-US')}원`)
    expect(numText('c11')).toBe(man(now.receivable!))
    expect(numText('c10')).toMatch(/^(69\.9|70\.0)%$/)
  })
})

describe('AC-12509.3 매출 칸 값', () => {
  it('AC-12509.3: c2는 가장 높은 칸의 금액과 그 칸 이름이다(날로 그리면 날짜, 달로 그리면 달)', () => {
    const day = textOf('c2')
    expect(okOf('c2').phrase).toContain(`가장 높은 날 ${day.small} ${day.big}`)
    expect(day.small).toMatch(/^\d+\/\d+$/)
    expect(day.big).toMatch(/^\d{3}만 원$/)
    const month = textOf('c2', revenueSources('q12m'))
    expect(month.small).toMatch(/^\d+월$/)
    expect(month.big).toMatch(/^1억 [\d,]+만 원$/)
  })

  it('AC-12509.3: c3은 매출 가운데 비급여 몫이다', () => {
    const split = collectAll(Q30).slices.revenue.days!.now.split!
    expect(valueOf('c3')).toBeCloseTo((split.noncovered / split.splitTotal) * 100, 9)
    expect(okOf('c3').phrase).toBe(`매출의 ${numText('c3')}가 비급여예요`)
  })

  it('AC-12509.3: c4는 나머지 줄을 뺀 첫 치료와 매출 몫이다. 묶음이 없으면 묶음 없음이다', () => {
    const out = textOf('c4')
    expect(okOf('c4').phrase).toBe(`가장 많은 치료는 ${out.big} · ${out.small}`)
    expect(out.small).toMatch(/^매출의 \d+\.\d%$/)
    expect(why('c4', noGroups)).toBe('묶음 없음')
    expect(why('c4', blankSources(revenuePeriod('q30d')))).toBe('저장 안 됨')
  })

  it('AC-12509.3: c9는 금액이 가장 큰 코드의 첫 달 → 끝 달 변화다', () => {
    const out = textOf('c9')
    expect(out).toMatchObject({ kind: 'text', big: '도수치료 60분' })
    const line = collectAll(Q30).slices.revenue.prices!.series.find((one) => one.name === '도수치료 60분')!
    const [first, last] = [line.values[0]!, line.values.at(-1)!]
    expect(last).toBeGreaterThan(first)
    expect(out.small).toBe(`+${(Math.trunc(((last - first) / first) * 1000) / 10).toFixed(1)}%`)
  })

  it('AC-12509.3: c9는 값 있는 달이 하나뿐이면 셀 것 없음, 묶음이 없으면 묶음 없음이다', () => {
    const one = revenueInput('q30d').monthCodes.filter((row) => row.month === '2026-11')
    expect(why('c9', { ...Q30, revenue: revenueInput('q30d', { monthCodes: one }) })).toBe('셀 것 없음')
    expect(why('c9', noGroups)).toBe('묶음 없음')
    expect(why('c9', blankSources(revenuePeriod('q30d')))).toBe('저장 안 됨')
  })

  it('AC-12509.3: c14는 첫 두 칸 ÷ 모두다', () => {
    const { counts } = collectAll(Q30).slices.revenue.bit!.all.bands
    expect(valueOf('c14')).toBeCloseTo(((counts[0] + counts[1]) / counts.reduce((n, v) => n + v, 0)) * 100, 9)
    expect(okOf('c14').phrase).toBe(`내원의 ${numText('c14')}는 3만 원 아래로 냈어요`)
  })

  it('AC-12509.3: c7은 앞 기간과 매출 차이(±만 원)이고 앞 기간 구성이 없으면 저장 안 됨이다', () => {
    const { main } = collectAll(Q30).slices.revenue.days!
    const diff = main!.now.total - main!.before.total
    expect(diff).not.toBe(0)
    expect(valueOf('c7')).toBe(diff / 10_000)
    expect(numText('c7')).toMatch(diff > 0 ? /^\+[\d,]+만 원$/ : /^−[\d,]+만 원$/)
    const totals = revenueTotals('q30d')
    const noMix: BoardSources = { ...Q30, totals: { ...totals, revenue: { ...totals.revenue!, all: { ...totals.revenue!.all, prevMix: null } } } }
    expect(why('c7', noMix)).toBe('저장 안 됨')
  })

  it('AC-12509.3: c8은 매출 합이 가장 큰 요일과 그 요일 하루 평균이다', () => {
    const { wdRev, wdDays } = collectAll(Q30).slices.revenue.days!.now
    const top = wdRev.indexOf(Math.max(...wdRev))
    const name = `${'월화수목금토일'[top]}요일`
    expect(textOf('c8')).toEqual({ kind: 'text', big: name, small: `하루 ${Math.trunc(wdRev[top] / wdDays[top] / 10_000)}만 원` })
    expect(okOf('c8').phrase).toMatch(new RegExp(`^${name} `))
  })

  it('AC-12509.3: c74는 매출이 가장 많은 시각과 몫이다', () => {
    const { hourRev } = collectAll(Q30).slices.revenue.bit!.all
    const top = hourRev.indexOf(Math.max(...hourRev))
    const pct = (hourRev[top] / hourRev.reduce((n, v) => n + v, 0)) * 100
    expect(textOf('c74')).toEqual({ kind: 'text', big: `${top}시`, small: `매출의 ${(Math.trunc(pct * 10 + 1e-9) / 10).toFixed(1)}%` })
    expect(okOf('c74').phrase).toMatch(new RegExp(`^${top}시에 접수한`))
  })

  it('AC-12509.3: c13은 많이 낸 10명 중 1명이 낸 몫이다', () => {
    const { spread } = collectAll(Q30).slices.revenue.bit!
    expect(valueOf('c13')).toBeCloseTo((spread!.top[0] / spread!.total) * 100, 9)
    expect(okOf('c13').phrase).toContain(`매출의 ${numText('c13')}를`)
  })

  it('AC-12509.3: c17은 급여 ÷ 매출이고 급여 줄이 없으면 셀 것 없음이다', () => {
    const { now } = collectAll(Q30).slices.revenue.labor!
    expect(valueOf('c17')).toBeCloseTo((now!.pay / now!.rev) * 100, 9)
    expect(okOf('c17').phrase).toBe(`매출의 ${numText('c17')}가 직원 급여로 나갔어요`)
    expect(why('c17', { ...Q30, staff: [] })).toBe('셀 것 없음')
    expect(why('c17', { ...Q30, staff: null })).toBe('셀 것 없음')
    expect(why('c17', { ...blankSources(revenuePeriod('q30d')), staff: FIXTURE_STAFF })).toBe('저장 안 됨')
  })

  it('AC-12509.3: c16은 재료비 비율이 가장 높은 치료다. 단가를 적은 물품이 없으면 재고 단가 없음이다', () => {
    const out = textOf('c16')
    expect(okOf('c16').phrase).toBe(`재료비 비율이 가장 큰 치료: ${out.big} (${out.small})`)
    expect(why('c16', { ...Q30, inventory: FIXTURE_INVENTORY.map((item) => ({ ...item, unitPrice: null })) })).toBe('재고 단가 없음')
    // 저장본이 없어도 된다(코드 매출 합 · 묶음 · 단가만)
    expect(cell('c16', { ...Q30, totals: null })).toEqual(out)
  })

  it('AC-12509.3: c15는 진료시간이 없으면(모두 쉼 포함) 진료시간 없음이다', () => {
    expect(numText('c15')).toMatch(/^[\d,]+원$/)
    expect(why('c15', { ...Q30, clinic: { ...Q30.clinic, hours: null } })).toBe('진료시간 없음')
    expect(why('c15', { ...Q30, clinic: { ...Q30.clinic, hours: [null, null, null, null, null, null, null] } })).toBe('진료시간 없음')
    expect(why('c15', { ...blankSources(revenuePeriod('q30d')), clinic: Q30.clinic })).toBe('저장 안 됨')
  })
})

describe('AC-12509.7 빈 자료', () => {
  it('AC-12509.7: 자료가 하나도 없으면 어느 카드도 값을 내지 않고 까닭은 저장 안 됨이다', () => {
    const blank = blankSources(revenuePeriod('q30d'))
    for (const one of SPECS) {
      expect(cell(one.id, blank), one.id).toBeNull()
      expect(why(one.id, blank), one.id).toBe('저장 안 됨')
    }
  })

  it('AC-12509.7: 저장본이 없어도 매출 줄만 쓰는 카드 열둘은 값을 낸다', () => {
    const noBit: BoardSources = { ...Q30, totals: null }
    const shown = SPECS.filter((one) => ['num', 'text'].includes(cell(one.id, noBit)?.kind ?? '')).map((one) => one.id)
    expect(shown).toEqual(SPECS.filter((one) => !one.snap).map((one) => one.id))
    expect(shown).toHaveLength(12)
  })
})
