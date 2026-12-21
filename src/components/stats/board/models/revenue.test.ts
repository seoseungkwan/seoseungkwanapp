// 매출 탭 카드 모델 16개(spec stats-board TASK-12, AC-10011.1~AC-10011.6 · AC-10004.7). 자료는 fixtures/revenue.ts의 지어낸 값이다
import { describe, expect, it } from 'vitest'
import { formatCount } from '@/components/charts/format'
import { formatManWon, formatWon } from '@/components/revenue/money'
import { revenueCells, revenueTabs } from '@/components/stats/revenueView'
import type { RevenueMix } from '@/lib/analytics/board/revenue'
import { compare } from '@/lib/revenue/summary'
import type { BoardCtx, BoardItem, CardModel, RxPick, Viz } from '@/types/statsBoard'
import type { UisCaps } from '@/types/uisMerge'
import { collectAll, type BoardData, type BoardSources } from '../collect'
import type { RevenueDaySums } from '../collect/revenue'
import { REVENUE_FIXTURE_KEYS, revenueInput, revenueSources, revenueTotals, type RevenueFixtureKey } from '../fixtures/revenue'
import { deltaText } from '../format'
import { josa } from '../periods'
import { itemsOf } from '../registry'
import { cardModel, NOT_READY } from './index'
import { MODELS, rateDeltaText, splitCells } from './revenue'

const REVENUE_IDS = ['c1', 'c5', 'c15', 'c2', 'c3', 'c4', 'c9', 'c14', 'c7', 'c8', 'c74', 'c13', 'c10', 'c11', 'c17', 'c16']
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const ctxOf = (over: Partial<BoardCtx> = {}): BoardCtx => ({ ...ALL, ...over })
const dataOf = (key: RevenueFixtureKey, over: Partial<BoardSources> = {}): BoardData => collectAll(revenueSources(key, over))
const item = (id: string): BoardItem => itemsOf('revenue').find((one) => one.id === id)!

function model(id: string, data: BoardData, ctx: BoardCtx = ALL): CardModel {
  return cardModel(item(id), data, ctx)
}
function ok(id: string, data: BoardData, ctx: BoardCtx = ALL) {
  const result = model(id, data, ctx)
  if (result.kind !== 'ok') throw new Error(`${id}: ok가 아니다 (${JSON.stringify(result)})`)
  return result
}
function vizOf<K extends Viz['kind']>(viz: Viz | null, kind: K): Extract<Viz, { kind: K }> {
  if (viz === null || viz.kind !== kind) throw new Error(`그림이 ${kind}가 아니다: ${viz?.kind}`)
  return viz as Extract<Viz, { kind: K }>
}
const floor1 = (x: number) => Math.trunc(x * 10 + 1e-9) / 10
const manValue = (n: number) => formatManWon(n).replace(/ ?원$/, '')
const slice = (data: BoardData) => data.slices.revenue
const groupKey = (data: BoardData, name: string) => data.clinic.groups.find((group) => group.name === name)!.key
const pickGroup = (data: BoardData, name: string): RxPick => ({ kind: 'group', key: groupKey(data, name) })

describe('매출 탭 모델 목록', () => {
  it('항목 16개 모두 모델이 있고 준비 중인 카드가 없다', () => {
    expect(itemsOf('revenue').map((one) => one.id).sort()).toEqual([...REVENUE_IDS].sort())
    expect(Object.keys(MODELS).sort()).toEqual([...REVENUE_IDS].sort())
    const data = dataOf('q30d')
    for (const one of itemsOf('revenue')) expect(cardModel(one, data, ALL)).not.toEqual(NOT_READY)
  })
})

describe('AC-10011.1 이미 있는 카드(1 · 5 · 2 · 3 · 4)는 지금 revenueView와 같은 숫자', () => {
  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 1 총매출·하루 평균 — 큰 숫자 = 총매출, 위 칸 "하루 평균" = 매출 ÷ 진료한 날', (key) => {
    const data = dataOf(key)
    const [total] = revenueCells(revenueInput(key))
    const card = ok('c1', data)
    expect(card.num).toEqual({ value: slice(data).days!.now.total, unit: '원', digits: 0 })
    expect(manValue(card.num!.value)).toBe(total.value)
    const cells = vizOf(card.viz, 'stat4').cells
    const daily = cells.find((cell) => cell.label === '하루 평균')!
    expect(total.notes[0]).toContain(`하루 평균 ${formatManWon(daily.num.value)}`)
    expect(cells.find((cell) => cell.label === '진료한 날')!.num).toEqual({ value: slice(data).days!.now.workDays, unit: '일', digits: 0 })
  })

  it('AC-10011.1: 1 변화 = 바로 전 기간 총매출과의 차 · 비율(앞 값 0이면 비율 없음)', () => {
    const data = dataOf('q30d')
    const { main } = slice(data).days!
    const card = ok('c1', data)
    expect(card.delta).toEqual({ abs: main!.now.total - main!.before.total, pct: compare(main!.now.total, main!.before.total)!.rate, unit: '원', rate: false, better: 'up' })
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 5 건당 진료비가 revenueCells와 같다', (key) => {
    const data = dataOf(key)
    const [, perVisit] = revenueCells(revenueInput(key))
    const card = ok('c5', data)
    expect(formatCount(card.num!.value)).toBe(perVisit.value)
    expect(vizOf(card.viz, 'spark').values).toEqual(slice(data).days!.perVisitTrend)
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 2 매출 추이 막대(만 원) = revenueTabs 매출 추이 막대, 선으로 보기도 있다', (key) => {
    const data = dataOf(key)
    const card = ok('c2', data)
    const bars = vizOf(card.viz, 'bars')
    expect(bars.values).toEqual(slice(data).days!.trend.values)
    expect(bars.unit).toBe('만원')
    expect(vizOf(card.alt, 'lines').series[0].values).toEqual(bars.values)
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1 · AC-10034.1: %s 3 급여·비급여·기타 — 위 칸 "비급여"가 revenueTabs 비급여 몫과 같고, 표 줄은 급여 중 공단부담 · 급여 중 본인부담', (key) => {
    const data = dataOf(key)
    const tabs = revenueTabs(revenueInput(key))
    if (tabs.kind !== 'ready') throw new Error('ready')
    const card = ok('c3', data)
    const cells = vizOf(card.viz, 'stat4').cells
    expect(cells.map((cell) => cell.label)).toEqual(['급여', '비급여', '기타'])
    const nonCovered = cells[1].num
    expect(nonCovered.unit).toBe('%')
    expect(tabs.split.desc).toContain(`비급여 몫 ${nonCovered.value.toFixed(1)}%`)
    expect(card.table.rows.map((row) => row[0])).toEqual(['급여', '급여 중 공단부담', '급여 중 본인부담', '비급여', '기타', '합계'])
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 4 치료별 매출 줄 = revenueTabs 치료별 줄(TreatmentBars), 표 줄 열쇠 = 묶음 열쇠', (key) => {
    const data = dataOf(key)
    const tabs = revenueTabs(revenueInput(key))
    if (tabs.kind !== 'ready') throw new Error('ready')
    const card = ok('c4', data)
    const rows = vizOf(card.viz, 'hbars').rows
    expect(rows.map((row) => row.label)).toEqual(tabs.treatments.rows.map((row) => row.name))
    expect(rows.map((row) => row.text)).toEqual(tabs.treatments.rows.map((row) => row.amount))
    expect(card.table.rowKeys).toEqual(slice(data).treatments!.map((line) => line.key))
  })
})

const signedWon = (n: number) => `${n > 0 ? '+' : ''}${formatWon(n)}`

describe('AC-10011.2 · AC-10033 7 매출이 왜 늘고 줄었나(셈은 그대로, 그림은 문장 세 줄)', () => {
  function expected(R1: number, R0: number, V1: number, V0: number, mix: Record<string, [number, number]>, prevMix: Record<string, [number, number]>) {
    const p0 = R0 / V0
    const visitEffect = Math.trunc((V1 - V0) * p0)
    const sum = (m: Record<string, [number, number]>) => Object.values(m).reduce((n, [v]) => n + v, 0)
    const s1 = sum(mix)
    const s0 = sum(prevMix)
    let mixRaw = 0
    for (const g of new Set([...Object.keys(mix), ...Object.keys(prevMix)])) {
      const share1 = (mix[g]?.[0] ?? 0) / s1
      const share0 = (prevMix[g]?.[0] ?? 0) / s0
      const before = prevMix[g]
      const p0g = before !== undefined && before[0] > 0 ? before[1] / before[0] : p0
      mixRaw += (share1 - share0) * V1 * p0g
    }
    const mixEffect = Math.trunc(mixRaw)
    return { visitEffect, mixEffect, perEffect: R1 - R0 - visitEffect - mixEffect }
  }

  /** AC-10033.3 표: 내원 건수(A) · 한 번에 낸 돈(B + D) · └ 비싼·싼 치료(D) · └ 같은 치료 값(B) · 모두 합친 차이 */
  const causeTable = (A: number, B: number, D: number, diff: number) => ({
    head: ['까닭', '매출이 달라진 돈'],
    rows: [
      ['내원 건수', signedWon(A)],
      ['한 번에 낸 돈', signedWon(B + D)],
      ['└ 비싼·싼 치료', signedWon(D)],
      ['└ 같은 치료 값', signedWon(B)],
      ['모두 합친 차이', signedWon(diff)],
    ],
    lefts: [0],
  })

  it.each(['q30d', 'last'] as const)('AC-10011.2 · AC-10033.3: %s 내원 · 구성 · 건당 효과가 정의대로(셈 그대로)이고 표 다섯 줄 금액이 그 값, 세 값의 합 = 매출 차이', (key) => {
    const data = dataOf(key)
    const { main } = slice(data).days!
    const bit = slice(data).bit!
    const card = ok('c7', data)
    const R1 = main!.now.total
    const R0 = main!.before.total
    const want = expected(R1, R0, main!.now.visits!, main!.before.visits!, bit.all.mix, bit.all.prevMix!)
    expect(want.visitEffect + want.perEffect + want.mixEffect).toBe(R1 - R0)
    expect(card.table).toEqual(causeTable(want.visitEffect, want.perEffect, want.mixEffect, R1 - R0))
    expect(card.delta).toEqual({ abs: R1 - R0, pct: compare(R1, R0)?.rate ?? null, unit: '원', rate: false, better: 'up' })
  })

  it('AC-10011.2 · AC-10033.3: 원장님을 고르면 그 원장님 매출 · 내원 · 구성(Worker 합계)으로 나누고, 표는 같은 머리 · 줄 이름', () => {
    const data = dataOf('q30d')
    const doc = slice(data).bit!.byDoc['d:D1']
    const card = ok('c7', data, ctxOf({ doc: 'D1' }))
    const want = expected(doc.rev, doc.prev!.rev, doc.visits, doc.prev!.visits, doc.mix, doc.prevMix!)
    expect(card.table).toEqual(causeTable(want.visitEffect, want.perEffect, want.mixEffect, doc.rev - doc.prev!.rev))
    const rows = vizOf(card.viz, 'sentences').rows
    expect(rows).toHaveLength(3)
    expect(rows[2].text).toContain(`모두 합쳐 ${data.period.prevName} ${formatManWon(doc.prev!.rev)} → ${data.period.name} ${formatManWon(doc.rev)},`)
  })

  it('AC-10011.2: 앞 기간 구성이 없으면(Worker 합계 없음) 빈 자리', () => {
    expect(model('c7', dataOf('q30d', { totals: null })).kind).toBe('empty')
  })

  // 지어낸 앞 · 이번 매출 · 내원 · 구성(묶음 a 1건 30,000원 · 묶음 b 1건 70,000원)으로 문장 갈래를 하나씩 본다
  const PREV_MIX: RevenueMix = { a: [100, 3_000_000], b: [100, 7_000_000] }
  function causeData(R0: number, R1: number, V0: number, V1: number, mix: RevenueMix): BoardData {
    const data = dataOf('q30d')
    const rev = slice(data)
    const days = rev.days!
    const main = days.main!
    const bit = rev.bit!
    return {
      ...data,
      slices: {
        ...data.slices,
        revenue: {
          ...rev,
          days: { ...days, main: { ...main, now: { ...main.now, total: R1, visits: V1 }, before: { ...main.before, total: R0, visits: V0 } } },
          bit: { ...bit, all: { ...bit.all, mix, prevMix: PREV_MIX } },
        },
      },
    }
  }
  const names = () => {
    const days = slice(dataOf('q30d')).days!
    return { before: days.main!.name, now: days.name }
  }
  const NOTE3 = '만 원 아래는 버려서 위 두 금액을 더한 값과 조금 다를 수 있어요.'

  it('AC-10033.1 · AC-10033.2 · AC-10033.3: 내원 줄고 · 비싼 치료 늘고 · 한 번에 낸 돈 오름 — 문장 세 줄 · 머리 글 · 표', () => {
    // A = (180 − 200) × 50,000 = −1,000,000 · D = (0.25 − 0.5) × 180 × 30,000 + (0.75 − 0.5) × 180 × 70,000 = +1,800,000 · B = −550,000 + 1,000,000 − 1,800,000 = −1,350,000
    const card = ok('c7', causeData(10_000_000, 9_450_000, 200, 180, { a: [40, 1_000_000], b: [120, 8_000_000] }))
    const { before, now } = names()
    expect(card.viz).toEqual({
      kind: 'sentences',
      rows: [
        { text: '내원이 200건에서 180건으로 20건 줄었어요. 한 번에 평균 50,000원씩이라 매출이 100만 원 줄었어요.', tone: 'bad', sub: null },
        {
          text: '한 번에 낸 돈은 평균 50,000원에서 52,500원으로 올랐어요. 그래서 매출이 45만 원 늘었어요.',
          tone: 'good',
          sub: '비싼 치료를 받은 내원이 많아져서 +180만 원, 같은 치료인데 낸 돈이 달라져서 −135만 원이에요.',
        },
        { text: `모두 합쳐 ${before} 1,000만 원 → ${now} 945만 원, 55만 원 줄었어요.`, tone: 'bad', sub: NOTE3 },
      ],
    })
    expect(card.phrase).toBe(`${before}보다 매출이 55만 원 줄었어요 · 가장 큰 까닭은 내원 건수예요`)
    expect(card.compare).toBeNull()
    expect(card.alt).toBeNull()
    expect(card.table).toEqual(causeTable(-1_000_000, -1_350_000, 1_800_000, -550_000))
  })

  it('AC-10033.1 · AC-10033.2 · AC-10037.3: 내원 늘고 · 한 번에 낸 돈 내림(구성 그대로 D = 0 → 같은 치료 마디만)', () => {
    // A = 20 × 50,000 = +1,000,000 · D = 0 · B = 600,000 − 1,000,000 = −400,000 · p1 = ⌊10,600,000 ÷ 220⌋ = 48,181
    const card = ok('c7', causeData(10_000_000, 10_600_000, 200, 220, PREV_MIX))
    const { before, now } = names()
    const rows = vizOf(card.viz, 'sentences').rows
    expect(rows[0]).toEqual({ text: '내원이 200건에서 220건으로 20건 늘었어요. 한 번에 평균 50,000원씩이라 매출이 100만 원 늘었어요.', tone: 'good', sub: null })
    expect(rows[1]).toEqual({
      text: '한 번에 낸 돈은 평균 50,000원에서 48,181원으로 내렸어요. 그래서 매출이 40만 원 줄었어요.',
      tone: 'bad',
      sub: '같은 치료인데 낸 돈이 달라져서 −40만 원이에요.',
    })
    expect(rows[2]).toEqual({ text: `모두 합쳐 ${before} 1,000만 원 → ${now} 1,060만 원, 60만 원 늘었어요.`, tone: 'good', sub: NOTE3 })
    expect(card.phrase).toBe(`${before}보다 매출이 60만 원 늘었어요 · 가장 큰 까닭은 내원 건수예요`)
  })

  it('AC-10033.1 · AC-10033.2: 싼 치료가 늘어 한 번에 낸 돈이 더 크게 줄면 까닭은 한 번에 낸 돈', () => {
    // A = −1,000,000 · D = (0.75 − 0.5) × 180 × 30,000 + (0.25 − 0.5) × 180 × 70,000 = −1,800,000 · B = −3,000,000 + 1,000,000 + 1,800,000 = −200,000
    const card = ok('c7', causeData(10_000_000, 7_000_000, 200, 180, { a: [120, 3_600_000], b: [40, 2_800_000] }))
    const { before, now } = names()
    const rows = vizOf(card.viz, 'sentences').rows
    expect(rows[1]).toEqual({
      text: '한 번에 낸 돈은 평균 50,000원에서 38,888원으로 내렸어요. 그래서 매출이 200만 원 줄었어요.',
      tone: 'bad',
      sub: '싼 치료를 받은 내원이 많아져서 −180만 원, 같은 치료인데 낸 돈이 달라져서 −20만 원이에요.',
    })
    expect(rows[2]).toEqual({ text: `모두 합쳐 ${before} 1,000만 원 → ${now} 700만 원, 300만 원 줄었어요.`, tone: 'bad', sub: NOTE3 })
    expect(card.phrase).toBe(`${before}보다 매출이 300만 원 줄었어요 · 가장 큰 까닭은 한 번에 낸 돈이에요`)
  })

  it('AC-10033.1 · AC-10037.3: 한 번에 낸 돈 차이(B + D)가 0이면 그대로예요(색 없음), B · D 둘 다 0이면 작은 글 없음', () => {
    const rows = vizOf(ok('c7', causeData(10_000_000, 9_000_000, 200, 180, PREV_MIX)).viz, 'sentences').rows
    expect(rows[1]).toEqual({
      text: '한 번에 낸 돈은 평균 50,000원 그대로예요.',
      tone: null,
      sub: null,
    })
  })

  it('AC-10037.3: D = 0이면 비싼·싼 마디를 빼고 같은 치료 마디만(+ · −)', () => {
    // A = −1,000,000 · D = 0 · B = 0 + 1,000,000 = +1,000,000
    expect(vizOf(ok('c7', causeData(10_000_000, 10_000_000, 200, 180, PREV_MIX)).viz, 'sentences').rows[1].sub).toBe('같은 치료인데 낸 돈이 달라져서 +100만 원이에요.')
    // A = +1,000,000 · D = 0 · B = −400,000
    expect(vizOf(ok('c7', causeData(10_000_000, 10_600_000, 200, 220, PREV_MIX)).viz, 'sentences').rows[1].sub).toBe('같은 치료인데 낸 돈이 달라져서 −40만 원이에요.')
  })

  it('AC-10037.3: B = 0이면 같은 치료 마디를 빼고 비싼·싼 마디만', () => {
    // A = −1,000,000 · D = +1,800,000 · B = 10,800,000 − 10,000,000 + 1,000,000 − 1,800,000 = 0
    const dear = vizOf(ok('c7', causeData(10_000_000, 10_800_000, 200, 180, { a: [40, 1_000_000], b: [120, 8_000_000] })).viz, 'sentences').rows[1]
    expect(dear.sub).toBe('비싼 치료를 받은 내원이 많아져서 +180만 원이에요.')
    // A = −1,000,000 · D = −1,800,000 · B = 7,200,000 − 10,000,000 + 1,000,000 + 1,800,000 = 0
    const cheap = vizOf(ok('c7', causeData(10_000_000, 7_200_000, 200, 180, { a: [120, 3_600_000], b: [40, 2_800_000] })).viz, 'sentences').rows[1]
    expect(cheap.sub).toBe('싼 치료를 받은 내원이 많아져서 −180만 원이에요.')
  })

  it('AC-10037.3: B · D 둘 다 0이면 2줄 작은 글이 없다(null), 둘 다 0이 아니면 AC-10033.1 그대로', () => {
    expect(vizOf(ok('c7', causeData(10_000_000, 10_000_000, 200, 200, PREV_MIX)).viz, 'sentences').rows[1].sub).toBeNull()
    expect(vizOf(ok('c7', causeData(10_000_000, 9_450_000, 200, 180, { a: [40, 1_000_000], b: [120, 8_000_000] })).viz, 'sentences').rows[1].sub).toBe(
      '비싼 치료를 받은 내원이 많아져서 +180만 원, 같은 치료인데 낸 돈이 달라져서 −135만 원이에요.',
    )
  })

  it('AC-10033.1 · AC-10033.2: 내원 · 매출이 같으면 그대로예요 · 매출이 같아요(색 없음, 조사는 받침대로)', () => {
    const card = ok('c7', causeData(10_000_000, 10_000_000, 200, 200, PREV_MIX))
    const { before, now } = names()
    const rows = vizOf(card.viz, 'sentences').rows
    expect(rows[0]).toEqual({ text: '내원은 200건 그대로예요.', tone: null, sub: null })
    expect(rows[1].tone).toBeNull()
    expect(rows[2]).toEqual({ text: `모두 합쳐 ${before} 1,000만 원 → ${now} 1,000만 원, 매출이 같아요.`, tone: null, sub: NOTE3 })
    expect(card.phrase).toBe(`${before}${josa(before, '과')} 매출이 같아요`)
    expect(card.phrase).toBe('지난 30일과 매출이 같아요')
    expect(card.table.rows.map((row) => row[1])).toEqual(['0원', '0원', '0원', '0원', '0원'])
  })

  it('AC-10033.2: 앞 해와 견줌이면 꼬리 글은 안내 글 그대로, 변화 없음 · 문장 세 줄은 그대로', () => {
    const card = ok('c7', dataOf('q30d'), ctxOf({ cmp: 'yoy' }))
    expect(card.compare).toBe('작년 같은 달과는 견줄 수 없어요')
    expect(card.delta).toBeNull()
    expect(vizOf(card.viz, 'sentences').rows).toHaveLength(3)
    expect(ok('c7', dataOf('q30d')).compare).toBeNull()
  })
})

describe('AC-10011.3 8 · 74 · 15', () => {
  it('AC-10011.3 · AC-10034.1: 8 요일마다 매출 합(만 원 막대)과 매출 ÷ 내원, 표 머리 · 꼬리 글은 한 번 평균 진료비', () => {
    const data = dataOf('last')
    const { now } = slice(data).days!
    const card = ok('c8', data)
    const bars = vizOf(card.viz, 'bars')
    expect(bars.labels).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(bars.values).toEqual(now.wdRev.slice(0, 6).map((v) => Math.trunc(v / 10_000)))
    expect(card.table.head).toEqual(['요일', '매출', '내원', '한 번 평균 진료비'])
    expect(card.table.rows[0][3]).toBe(`${formatCount(Math.floor(now.wdPvRev[0] / now.wdVisits[0]))}원`)
    expect(card.compare).toMatch(/^한 번 평균 진료비는 [월화수목금토]요일이 가장 낮아요 \([\d,]+원\)$/)
  })

  it('AC-10011.3 · AC-10034.1: 74 시간대별 매출 = 첫 접수 시에 더한 Worker 합계(만 원), 처방 · 원장님도 나눈다, 막대 이름은 {시}시', () => {
    const data = dataOf('q30d')
    const bit = slice(data).bit!
    const card = ok('c74', data)
    const bars = vizOf(card.viz, 'bars')
    const first = bit.all.hourRev.findIndex((v) => v !== 0)
    expect(bars.labels[0]).toBe(`${first}시`)
    expect(bars.values[0]).toBe(Math.trunc(bit.all.hourRev[first] / 10_000))
    const top = bit.all.hourRev.reduce((a, v, h) => (v > bit.all.hourRev[a] ? h : a), first)
    expect(card.phrase).toBe(`${top}시에 접수한 환자 매출이 가장 많아요 · ${formatManWon(bit.all.hourRev[top])}`)
    expect(card.table.head).toEqual(['접수한 시각', '매출'])
    const key = groupKey(data, '주사')
    const rx = vizOf(ok('c74', data, ctxOf({ rx: { kind: 'group', key } })).viz, 'bars')
    expect(rx.values.reduce<number>((n, v) => n + (v ?? 0), 0)).toBe(bit.byRx[key].hourRev.reduce((n, v) => n + Math.trunc(v / 10_000), 0))
  })

  it('AC-10011.3: 15 1시간당 매출 = 총매출 ÷ 진료한 날마다 진료시간(점심 빼고)의 합', () => {
    const data = dataOf('last')
    const { now } = slice(data).days!
    const minutes = now.wdDays.reduce((n, days, wd) => n + days * slice(data).hours![wd], 0)
    const card = ok('c15', data)
    expect(card.num).toEqual({ value: Math.floor((now.total * 60) / minutes), unit: '원', digits: 0 })
    expect(card.compare).toContain(`진료시간 ${formatCount(Math.floor(minutes / 60))}시간`)
    expect(model('c15', dataOf('last', { clinic: { name: '', emr: 'bit', hours: null } })).kind).toBe('empty')
  })
})

describe('AC-10011.4 9 처방 단가 추이', () => {
  it('AC-10011.4 · AC-10035.2: 코드마다 달별 금액 ÷ 건수 선(최근 12달)은 선으로 보기(alt), 이번 달은 집계 중', () => {
    const data = dataOf('q30d')
    const card = ok('c9', data)
    const lines = vizOf(card.alt, 'lines')
    expect(lines.labels).toHaveLength(12)
    expect(lines.labels.at(-1)).toBe('12월')
    expect(lines.unit).toBe('원')
    expect(lines.series.length).toBeLessThanOrEqual(3)
    const prices = slice(data).prices!
    const first = prices.series.find((line) => line.name === lines.series[0].name)!
    expect(lines.series[0].values).toEqual(first.values)
    expect(card.tags).toContain('집계 중')
  })

  it('AC-10011.4: 처방을 고르면 그 묶음(코드)의 코드만', () => {
    const data = dataOf('q30d')
    const lines = vizOf(ok('c9', data, ctxOf({ rx: pickGroup(data, '주사') })).alt, 'lines')
    expect(lines.series.map((line) => line.name).sort()).toEqual(['관절강 주사', '주사약'])
    const code = vizOf(ok('c9', data, ctxOf({ rx: { kind: 'code', code: 'mt01' } })).alt, 'lines')
    expect(code.series.map((line) => line.name)).toEqual(['도수치료 60분'])
  })

  it('AC-10035.2: 그림은 코드마다(3개까지) 문장 한 줄 — {이름}: 한 건 {첫 달}원 → {끝 달}원 ({+|−}{n}%), 오르면 good · 내리면 bad', () => {
    const data = dataOf('q30d')
    const card = ok('c9', data)
    const lines = vizOf(card.alt, 'lines')
    const rows = vizOf(card.viz, 'sentences').rows
    expect(rows).toHaveLength(lines.series.length)
    lines.series.forEach((line, i) => {
      const known = line.values.filter((v): v is number => v !== null)
      const start = known[0]
      const end = known.at(-1)!
      const n = Math.floor((Math.abs(end - start) / start) * 1000 + 1e-9) / 10
      const sign = end - start < 0 ? '−' : '+'
      expect(rows[i]).toEqual({
        text: `${line.name}: 한 건 ${formatWon(start)} → ${formatWon(end)} (${sign}${n.toFixed(1)}%)`,
        tone: end > start ? 'good' : end < start ? 'bad' : null,
        sub: null,
      })
    })
    // 지어낸 값: 도수치료 60분은 달마다 500원씩 오르고 체외충격파는 300원씩 내린다
    expect(rows.find((row) => row.text.startsWith('도수치료 60분'))!.tone).toBe('good')
    expect(rows.find((row) => row.text.startsWith('체외충격파'))!.tone).toBe('bad')
  })

  it('AC-10034.1: 머리 글 = {코드 이름} 한 건 값이 첫 달보다 {n}% 올랐어요/내렸어요', () => {
    const data = dataOf('q30d')
    const card = ok('c9', data)
    const first = vizOf(card.alt, 'lines').series[0]
    const known = first.values.filter((v): v is number => v !== null)
    const change = floor1(((known.at(-1)! - known[0]) / known[0]) * 100)
    expect(card.phrase).toBe(`${first.name} 한 건 값이 첫 달보다 ${Math.abs(change).toFixed(1)}% ${change >= 0 ? '올랐어요' : '내렸어요'}`)
    const sw = ok('c9', data, ctxOf({ rx: pickGroup(data, '체외충격파') }))
    expect(sw.phrase).toMatch(/^체외충격파 한 건 값이 첫 달보다 \d+\.\d% 내렸어요$/)
  })
})

describe('AC-10011.5 14 · 13', () => {
  it('AC-10011.5 · AC-10034.1: 14 구간 막대 = 환자·날 진료비 구간마다 내원 건수, 칸 이름 · 머리 글 · 꼬리 글 · 표 머리는 쉬운 말', () => {
    const data = dataOf('q30d')
    const bit = slice(data).bit!
    const card = ok('c14', data)
    const bars = vizOf(card.viz, 'bars')
    const labels = ['1만 원 미만', '1만~3만 원', '3만~10만 원', '10만 원 넘게']
    expect(bars.labels).toEqual(labels)
    expect(bars.values).toEqual(bit.all.bands.counts)
    expect(vizOf(ok('c14', data, ctxOf({ doc: 'D2' })).viz, 'bars').values).toEqual(bit.byDoc['d:D2'].bands.counts)
    const { counts, amounts } = bit.all.bands
    const visits = counts.reduce((n, v) => n + v, 0)
    const money = amounts.reduce((n, v) => n + v, 0)
    expect(card.phrase).toBe(`내원의 ${floor1(((counts[0] + counts[1]) / visits) * 100).toFixed(1)}%는 3만 원 아래로 냈어요`)
    expect(card.compare).toBe(`매출에서 차지한 %: ${labels.map((label, i) => `${label} ${floor1((amounts[i] / money) * 100).toFixed(1)}%`).join(' · ')}`)
    expect(card.table.head).toEqual(['한 번에 낸 진료비', '내원', '매출', '매출 중 %'])
    expect(card.table.rows.map((row) => row[0])).toEqual(labels)
  })

  it('AC-10011.5 · AC-10034.1: 13 많이 낸 10명 중 1명 · 10명 중 2명 · 절반이 낸 매출 비율(표), 머리 글 · 꼬리 글 · 표 머리 · 줄 이름', () => {
    const data = dataOf('q30d')
    const spread = slice(data).bit!.spread!
    const card = ok('c13', data)
    const pct = (i: number) => `${floor1((spread.top[i] / spread.total) * 100).toFixed(1)}%`
    expect(card.table).toEqual({
      head: ['환자', '낸 돈이 매출의 몇 %'],
      rows: [
        ['많이 낸 10명 중 1명', pct(0)],
        ['많이 낸 10명 중 2명', pct(1)],
        ['많이 낸 절반', pct(2)],
        ['모든 환자', '100.0%'],
      ],
      lefts: [0],
    })
    expect(card.phrase).toBe(`진료비를 많이 낸 환자 10명 중 1명이 매출의 ${pct(0)}를 냈어요`)
    expect(card.compare).toBe(`이 기간 환자 ${formatCount(spread.patients)}명 · 10명 중 1명 = ${formatCount(Math.ceil(spread.patients / 10))}명`)
  })

  it('AC-10035.2: 13 그림은 문장 세 줄(전체 줄 없음), 사람 수는 Worker와 같은 올림(10 · 20 · 50%)', () => {
    const data = dataOf('q30d')
    const spread = slice(data).bit!.spread!
    const pct = (i: number) => `${floor1((spread.top[i] / spread.total) * 100).toFixed(1)}%`
    const k = (share: number) => formatCount(Math.ceil((spread.patients * share) / 100))
    expect(ok('c13', data).viz).toEqual({
      kind: 'sentences',
      rows: [
        { text: `진료비를 많이 낸 환자 10명 중 1명(${k(10)}명)이 매출의 ${pct(0)}를 냈어요`, tone: null, sub: null },
        { text: `10명 중 2명(${k(20)}명)이 ${pct(1)}를 냈어요`, tone: null, sub: null },
        { text: `절반(${k(50)}명)이 ${pct(2)}를 냈어요`, tone: null, sub: null },
      ],
    })
  })
})

describe('AC-10011.6 10 · 11 · 17 · 16', () => {
  it('AC-10011.6 · AC-10034.6: 10 결제 수단 — 큰 숫자 = 카드 비율, 변화는 %p 없이 ▲ 앞%→이번%', () => {
    const data = dataOf('q30d')
    const pay = slice(data).days!.now.pay!
    const card = ok('c10', data)
    expect(card.num).toEqual({ value: floor1((pay.card / (pay.card + pay.transfer + pay.cash)) * 100), unit: '%', digits: 1 })
    expect(card.delta === null || card.delta.rate).toBe(true)
    if (card.delta !== null) expect(deltaText(card.delta, card.num!.value)).toMatch(/^(?:[▲▼] \d+\.\d%→\d+\.\d%|– 그대로)$/)
  })

  it('AC-10034.1: 10 결제 수단 — 머리 글 · 꼬리 글 · 범례 계좌이체 · 표 머리', () => {
    const data = dataOf('q30d')
    const { now, main } = slice(data).days!
    const total = (p: NonNullable<typeof now.pay>) => p.card + p.transfer + p.cash
    const card = ok('c10', data)
    const shareText = (p: NonNullable<typeof now.pay>) => `${floor1((p.card / total(p)) * 100).toFixed(1)}%`
    expect(card.phrase).toBe(`받은 돈의 ${shareText(now.pay!)}가 카드예요`)
    expect(card.compare).toBe(`${main!.name}엔 카드 ${shareText(main!.before.pay!)}였어요`)
    expect(vizOf(card.viz, 'donut').parts.map((part) => part.name)).toEqual(['카드', '계좌이체', '현금'])
    expect(card.table.head).toEqual(['내는 방법', '금액', '받은 돈 중 %'])
    expect(card.table.rows.map((row) => row[0])).toEqual(['카드', '계좌이체', '현금'])
  })

  it('AC-11110.8: 합친 의사랑 자료로 그린 10은 카드 아래 마지막 줄이 `계좌이체는 의사랑에서 현금에 들어 있어요.`다(숫자 · 비교 줄은 그대로)', () => {
    const caps: UisCaps = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: '', rxMonths: [] }
    const plain = ok('c10', dataOf('q30d'))
    const merged = ok('c10', dataOf('q30d', { uis: { caps } }))
    expect(merged.num).toEqual(plain.num)
    expect(merged.compare).toBe(`${plain.compare}\n계좌이체는 의사랑에서 현금에 들어 있어요.`)
    expect(plain.compare).not.toContain('계좌이체는 의사랑')
    // 작년 같은 때와 견줄 때도 마지막 줄
    const alone = ok('c10', dataOf('q30d', { uis: { caps } }), ctxOf({ cmp: 'yoy' }))
    expect(alone.compare?.split('\n').at(-1)).toBe('계좌이체는 의사랑에서 현금에 들어 있어요.')
  })

  it('AC-10011.6: 11 받은 미수금 합', () => {
    const data = dataOf('last')
    expect(ok('c11', data).num).toEqual({ value: slice(data).days!.now.receivable, unit: '원', digits: 0 })
  })

  it('AC-10011.6 · AC-10037.2: 17 인건비율 = 급여 합 ÷ 그 달 매출(줄면 좋은 카드), 큰 숫자 없이 변화가 이번 값을 싣는다', () => {
    const data = dataOf('q30d')
    const labor = slice(data).labor!
    const card = ok('c17', data)
    expect(card.num).toBeNull()
    expect(card.delta).toMatchObject({ rate: true, better: 'down', pct: null, now: floor1((labor.now!.pay / labor.now!.rev) * 100) })
    expect(model('c17', dataOf('q30d', { staff: null })).kind).toBe('empty')
  })

  it('AC-10034.1 · AC-10034.6 · AC-10037.2: 17 머리 글 · 꼬리 글 · 표 머리는 쉬운 말, 변화는 ▲ 앞%→이번%', () => {
    const data = dataOf('q30d')
    const now = slice(data).labor!.now!
    const card = ok('c17', data)
    const value = floor1((now.pay / now.rev) * 100)
    const months = now.months.map((month) => `${Number(month.slice(5, 7))}월`).join('·')
    expect(card.num).toBeNull()
    expect(card.phrase).toBe(`매출의 ${value.toFixed(1)}%가 직원 급여로 나갔어요`)
    expect(card.compare).toBe(`${months} 매출 ${formatManWon(now.rev)} 가운데 급여 ${formatManWon(now.pay)}`)
    expect(card.table.head).toEqual(['달', '급여', '매출', '매출 중 급여 %'])
    expect(card.delta).not.toBeNull()
    expect(deltaText(card.delta)).toMatch(/^(?:[▲▼] \d+\.\d%→\d+\.\d%|– 그대로)$/)
  })

  // 3 견줌이 되는 자료: 세 기간 모두 나눔을 못 한 날이 없고, 앞 기간 나눔 = 급여 60% · 비급여 30% · 기타 10%
  function splitData(): BoardData {
    const data = dataOf('q30d')
    const rev = slice(data)
    const days = rev.days!
    const main = days.main!
    const before = { covered: 6_000_000, insurer: 4_000_000, selfPay: 2_000_000, noncovered: 3_000_000, other: 1_000_000, splitTotal: 10_000_000 }
    return {
      ...data,
      slices: {
        ...data.slices,
        revenue: {
          ...rev,
          days: { ...days, now: { ...days.now, noSplit: 0 }, main: { ...main, now: { ...main.now, noSplit: 0 }, before: { ...main.before, split: before, noSplit: 0 } } },
        },
      },
    }
  }

  it('AC-10037.1: 3 머리 변화 · 위 칸 변화는 그 칸 이번 비율 값을 now로 싣고, 큰 숫자 없이도 ▲ 앞%→이번%', () => {
    const RATE_FORM = /^(?:[▲▼] \d+\.\d%→\d+\.\d%|– 그대로)$/
    const card = ok('c3', splitData())
    const cells = vizOf(card.viz, 'stat4').cells
    expect(card.num).toBeNull()
    expect(card.delta).not.toBeNull()
    expect(card.delta!.now).toBe(cells[1].num.value)
    const head = deltaText(card.delta)
    expect(head).toMatch(RATE_FORM)
    if (head !== '– 그대로') expect(head).toContain(`%→${cells[1].num.value.toFixed(1)}%`)
    for (const cell of cells) {
      expect(cell.delta?.now, cell.label).toBe(cell.num.value)
      expect(deltaText(cell.delta)).toMatch(RATE_FORM)
    }
  })

  it('AC-10037.1: 10 결제 수단 비율 변화도 이번 값을 now로 싣는다', () => {
    const card = ok('c10', dataOf('q30d'))
    expect(card.delta).not.toBeNull()
    expect(card.delta!.now).toBe(card.num!.value)
    expect(deltaText(card.delta)).toMatch(/^(?:[▲▼] \d+\.\d%→\d+\.\d%|– 그대로)$/)
  })

  it('AC-10034.1: 16 재료비 — 머리 글(전체 · 묶음 고름 · 값 적은 물품 없는 묶음) · 꼬리 글 · 표 머리', () => {
    const data = dataOf('last')
    const material = slice(data).material!
    const card = ok('c16', data)
    const rate = (i: number) => `${floor1((material[i].cost / material[i].amount) * 100).toFixed(1)}%`
    expect(card.phrase).toBe(`재료비 비율이 가장 큰 치료: ${material[0].name} (매출의 ${rate(0)})`)
    expect(card.compare).toBe(`재고 탭에 물품 값을 적은 치료 ${material.length}가지만 셌어요`)
    expect(card.table.head).toEqual(['치료', '매출', '재료비', '매출 중 재료비 %'])
    expect(vizOf(card.viz, 'custom').fallback.head).toEqual(['치료', '매출', '재료비', '매출 중 재료비 %'])
    const injection = material.findIndex((line) => line.name === '주사')
    expect(ok('c16', data, ctxOf({ rx: pickGroup(data, '주사') })).phrase).toBe(`주사 재료비는 매출의 ${rate(injection)}`)
    expect(ok('c16', data, ctxOf({ rx: pickGroup(data, '도수치료') })).phrase).toBe('도수치료: 재고 탭에 값을 적은 물품이 없어요')
  })

  it('AC-10011.6: 16 재료 원가율 = 원가 ÷ 묶음 매출(단가 적은 묶음만), 처방 줄 열쇠', () => {
    const data = dataOf('last')
    const card = ok('c16', data)
    const viz = vizOf(card.viz, 'custom')
    expect(viz.key).toBe('c16:cost')
    const material = slice(data).material!
    expect(viz.fallback.rows.map((row) => row[0])).toEqual(material.map((line) => line.name))
    expect(viz.fallback.rowKeys).toEqual(material.map((line) => line.key))
    expect(viz.fallback.rows[0][3]).toBe(`${floor1((material[0].cost / material[0].amount) * 100).toFixed(1)}%`)
    expect(model('c16', dataOf('last', { inventory: null })).kind).toBe('empty')
    expect(model('c16', dataOf('last', { inventory: [] })).kind).toBe('empty')
  })
})

describe('처방 · 원장님 거르기', () => {
  it('처방 묶음을 고르면 1 · 5 · 2는 그 처방이 든 내원의 Worker 합계', () => {
    const data = dataOf('q30d')
    const key = groupKey(data, '도수치료')
    const scope = slice(data).bit!.byRx[key]
    const ctx = ctxOf({ rx: { kind: 'group', key } })
    expect(ok('c1', data, ctx).num!.value).toBe(scope.rev)
    expect(ok('c5', data, ctx).num!.value).toBe(Math.floor(scope.rev / scope.visits))
    expect(vizOf(ok('c2', data, ctx).viz, 'bars').values).toEqual(scope.trend.map((v) => Math.trunc(v / 10_000)))
  })

  it('원장님을 고르면 Worker 원장님 합계, 원장님 × 처방은 함께', () => {
    const data = dataOf('q30d')
    const bit = slice(data).bit!
    expect(ok('c1', data, ctxOf({ doc: 'D1' })).num!.value).toBe(bit.byDoc['d:D1'].rev)
    const key = groupKey(data, '도수치료')
    expect(ok('c1', data, ctxOf({ doc: 'D1', rx: { kind: 'group', key } })).num!.value).toBe(bit.byDocRx['d:D1'][key].rev)
    expect(model('c1', data, ctxOf({ doc: 'D1', rx: { kind: 'code', code: 'MT01' } })).kind).toBe('empty')
  })

  it("AC-10026.1: 원장님 칸 열쇠는 'd:' + 코드이고, 숫자만 6자리 원장님 코드를 골라도 docKey로 읽어 1 · 3 · 7 · 14가 같다", () => {
    const data = dataOf('q30d')
    expect(Object.keys(slice(data).bit!.byDoc).sort()).toEqual(['d:D1', 'd:D2'])
    const src = revenueSources('q30d')
    const swap = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll('"d:D1"', '"d:123456"')) as T
    const renamed = collectAll({ ...src, totals: swap(src.totals), months: swap(src.months) })
    for (const id of ['c1', 'c3', 'c7', 'c14']) {
      expect(model(id, renamed, ctxOf({ doc: '123456' })), id).toEqual(model(id, data, ctxOf({ doc: 'D1' })))
    }
    const key = groupKey(data, '도수치료')
    expect(ok('c1', renamed, ctxOf({ doc: '123456', rx: { kind: 'group', key } })).num!.value).toBe(slice(data).bit!.byDocRx['d:D1'][key].rev)
  })

  it('처방 코드를 고르면 code: 열쇠', () => {
    const data = dataOf('q30d')
    expect(ok('c1', data, ctxOf({ rx: { kind: 'code', code: 'ij01' } })).num!.value).toBe(slice(data).bit!.byRx['code:IJ01'].rev)
  })

  it('AC-10034.1: 4 치료별 매출 — 머리 글 셋(전체 · 묶음 · 처방 코드) · 표 머리 · 처방 건수 칸', () => {
    const data = dataOf('last')
    const lines = slice(data).treatments!
    const whole = lines.reduce((n, line) => n + (line.amount ?? 0), 0)
    const shareOf = (amount: number | null) => `${floor1(((amount ?? 0) / whole) * 100).toFixed(1)}%`
    const card = ok('c4', data)
    const top = lines.find((line) => !line.rest && line.amount !== null)!
    expect(card.phrase).toBe(`가장 많은 치료는 ${top.name} · 매출의 ${shareOf(top.amount)}`)
    expect(card.table.head).toEqual(['치료', '매출', '매출 중 %', '처방 건수'])
    const first = lines.find((line) => !line.rest)!
    expect(card.table.rows[lines.indexOf(first)][3]).toBe(`${formatCount(first.count)}건`)
    const injection = lines.find((line) => line.name === '주사')!
    expect(ok('c4', data, ctxOf({ rx: pickGroup(data, '주사') })).phrase).toBe(`주사 ${formatManWon(injection.amount!)} · 매출의 ${shareOf(injection.amount)}`)
    const code = slice(data).codes.find((one) => one.code === 'code:IJ01')!
    expect(ok('c4', data, ctxOf({ rx: { kind: 'code', code: 'IJ01' } })).phrase).toBe(`처방 IJ01 ${formatManWon(code.amount)} · 주사에 들어 있어요`)
  })

  it('AC-10034.1: 3 급여·비급여·기타 — 머리 글 · 꼬리 글(비교 · 원장님 고름) · 표 머리', () => {
    const data = dataOf('last')
    const { now, main } = slice(data).days!
    const shareText = (split: NonNullable<typeof now.split>) => `${floor1((split.noncovered / split.splitTotal) * 100).toFixed(1)}%`
    const card = ok('c3', data)
    expect(card.phrase).toBe(`매출의 ${shareText(now.split!)}가 비급여예요`)
    if (card.compare !== null) expect(card.compare).toBe(`${main!.name}엔 비급여 ${shareText(main!.before.split!)}였어요`)
    expect(card.table.head).toEqual(['구분', '매출', '매출 중 %'])
    const doc = slice(dataOf('q30d')).bit!.byDoc['d:D1']
    const docCard = ok('c3', dataOf('q30d'), ctxOf({ doc: 'D1' }))
    expect(docCard.phrase).toBe(`매출의 ${floor1((doc.nonPay! / doc.rev) * 100).toFixed(1)}%가 비급여예요`)
    expect(docCard.compare).toBe(`매출 ${formatManWon(doc.rev)} 가운데 비급여 ${formatManWon(doc.nonPay!)}`)
    expect(docCard.table.head).toEqual(['구분', '매출', '매출 중 %'])
  })

  it('AC-10034.1: 5 한 번 평균 진료비 — 표 줄 이름은 한 번 평균 진료비 · 내원(전체 · 거르기)', () => {
    const data = dataOf('q30d')
    expect(ok('c5', data).table.rows.map((row) => row[0])).toEqual(['한 번 평균 진료비', '내원'])
    expect(ok('c5', data, ctxOf({ doc: 'D1' })).table.rows.map((row) => row[0])).toEqual(['한 번 평균 진료비', '내원'])
  })

  it('AC-10005.4: 4 · 16은 처방을 고르면 그 처방 줄 열쇠가 표에 있고 한 줄 글이 그 처방이다', () => {
    const data = dataOf('last')
    const key = groupKey(data, '주사')
    const card = ok('c4', data, ctxOf({ rx: { kind: 'group', key } }))
    expect(card.table.rowKeys).toContain(key)
    expect(card.phrase).toContain('주사')
  })

  it('원장님별로 셀 자료가 없는 4 · 10은 원장님을 고르면 흐리게', () => {
    const data = dataOf('q30d')
    expect(model('c4', data, ctxOf({ doc: 'D1' }))).toEqual({ kind: 'dim', why: 'doc' })
    expect(model('c10', data, ctxOf({ doc: 'D1' }))).toEqual({ kind: 'dim', why: 'doc' })
  })

  it('3은 원장님을 고르면 Worker 비급여 합 ÷ 그 원장님 매출(0.18.0 전 도우미면 빈 자리)', () => {
    const data = dataOf('q30d')
    const doc = slice(data).bit!.byDoc['d:D1']
    const cells = vizOf(ok('c3', data, ctxOf({ doc: 'D1' })).viz, 'stat4').cells
    expect(cells.find((cell) => cell.label === '비급여')!.num.value).toBe(floor1((doc.nonPay! / doc.rev) * 100))
    const old = dataOf('q30d', { totals: revenueTotals('q30d', 6), helper: { version: '0.17.0', board: false } })
    expect(model('c3', old, ctxOf({ doc: 'D1' }))).toEqual({ kind: 'empty', note: { title: '', text: '도우미를 업데이트하면 보여요' } })
  })
})

describe('AC-10004.6 빈 자리 까닭', () => {
  it('AC-10004.6 · AC-10034.1: 이 기기 합계도 저장본도 없으면 비트 칸 카드는 BitEmpty 글(쉬운 말)', () => {
    expect(model('c74', dataOf('q30d', { totals: null }))).toEqual({
      kind: 'empty',
      note: {
        title: '비트 PC에서 불러오면 보여요',
        text: '환자 한 명 한 명의 진료 기록은 인터넷에 올리지 않아서, 비트가 깔린 PC에서 불러온 화면에서만 볼 수 있어요.',
      },
    })
  })

  it('AC-10004.6 · AC-10034.1: 셀 자료가 없으면 이 기간에 셀 자료가 없어요', () => {
    expect(model('c15', dataOf('last', { clinic: { name: '', emr: 'bit', hours: null } }))).toEqual({ kind: 'empty', note: { title: '', text: '이 기간에 셀 자료가 없어요' } })
    expect(model('c1', dataOf('q30d', { revenue: null }))).toEqual({ kind: 'empty', note: { title: '', text: '이 기간에 셀 자료가 없어요' } })
  })

  it('AC-10004.6: 옛 도우미면 도우미를 업데이트하면 보여요, 의사랑 의원이면 의사랑 의원은 셀 수 없어요', () => {
    const old = dataOf('q30d', { totals: null, helper: { version: '0.10.0', board: false } })
    expect(model('c13', old)).toEqual({ kind: 'empty', note: { title: '', text: '도우미를 업데이트하면 보여요' } })
    const uis = dataOf('q30d', { totals: null, clinic: { name: '', emr: 'uisarang', hours: null } })
    expect(model('c14', uis)).toEqual({ kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } })
  })

  it('AC-10004.6: 매출 날 줄이 없으면 1 · 5 · 2 · 3 · 4 · 8 · 10 · 11은 빈 자리', () => {
    const data = dataOf('q30d', { revenue: null })
    for (const id of ['c1', 'c5', 'c2', 'c3', 'c4', 'c8', 'c10', 'c11']) expect(model(id, data).kind, id).toBe('empty')
  })
})

describe('비교: 작년 같은 달', () => {
  it('매출 날 숫자 카드는 작년 같은 때와 견준다(고른 달)', () => {
    const data = dataOf('last')
    const { yoy } = slice(data).days!
    const card = ok('c1', data, ctxOf({ cmp: 'yoy' }))
    expect(card.delta).toMatchObject({ abs: yoy!.now.total - yoy!.before.total })
  })

  it('Worker 합계 카드 · 작년이 없는 기간은 작년 같은 달과는 견줄 수 없어요 · 변화 없음', () => {
    const data = dataOf('q30d')
    for (const id of ['c74', 'c1', 'c14']) {
      const card = ok(id, data, ctxOf({ cmp: 'yoy' }))
      expect(card.compare, id).toBe('작년 같은 달과는 견줄 수 없어요')
      expect(card.delta, id).toBeNull()
    }
  })
})

describe('AC-10004.7 어느 칸에도 NaN · undefined · Infinity가 없다', () => {
  const variants: [string, Partial<BoardSources>][] = [
    ['모든 자료', {}],
    ['이 기기 합계 없음', { totals: null }],
    ['매출 날 줄 없음', { revenue: null }],
    ['도우미 v6', { totals: revenueTotals('q30d', 6) }],
    ['재고 · 급여 · 진료시간 없음', { inventory: [], staff: [], clinic: { name: '', emr: 'bit', hours: null } }],
  ]

  function walk(value: unknown, path: string): void {
    if (value === undefined) throw new Error(`${path}: undefined`)
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error(`${path}: ${value}`)
    } else if (typeof value === 'string') {
      if (/NaN|undefined|Infinity/.test(value)) throw new Error(`${path}: ${value}`)
    } else if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${path}[${i}]`))
    else if (value !== null && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walk(v, `${path}.${k}`))
  }

  // 꼬리표(tags)의 '집계 중'은 카드 틀이 알아보는 글이라 빼고 본다
  function words(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value)
    else if (Array.isArray(value)) value.forEach((item) => words(item, out))
    else if (value !== null && typeof value === 'object') Object.entries(value).forEach(([k, v]) => (k === 'tags' ? undefined : words(v, out)))
    return out
  }

  it.each(REVENUE_FIXTURE_KEYS)('AC-10034.6 · AC-10034.1: %s — 어느 글에도 %p · 몫 · 건당 · 원가율 · 인건비율 · 상위 · 구성 · 추이가 없고, 비율 변화 칸은 앞%→이번%', (key) => {
    const banned = /%p|몫|건당|원가율|인건비율|상위|구성|추이/
    for (const [, over] of variants) {
      const data = dataOf(key, over)
      for (const filter of [{}, { rx: pickGroup(data, '주사') }, { rx: { kind: 'code', code: 'IJ01' } as RxPick }, { doc: 'D1' }] as Partial<BoardCtx>[]) {
        for (const cmp of ['prev', 'yoy'] as const) {
          for (const one of itemsOf('revenue')) {
            const card = cardModel(one, data, ctxOf({ ...filter, cmp }))
            for (const text of words(card)) expect(text, `${key}/${one.id}`).not.toMatch(banned)
            if (card.kind !== 'ok') continue
            if (card.delta?.rate && card.num !== null) expect(deltaText(card.delta, card.num.value), one.id).toMatch(/^(?:[▲▼] −?\d+\.\d%→−?\d+\.\d%|– 그대로)$/)
            if (card.viz?.kind === 'stat4') {
              for (const cell of card.viz.cells) if (cell.delta?.rate) expect(deltaText(cell.delta, cell.num.value), one.id).toMatch(/^(?:[▲▼] −?\d+\.\d%→−?\d+\.\d%|– 그대로)$/)
            }
          }
        }
      }
    }
  })

  it.each(REVENUE_FIXTURE_KEYS)('AC-10004.7: %s — 카드 16개 × 거르기(전체 · 묶음 · 코드 · 원장님 · 원장님×묶음) × 비교 둘 × 자료 갈래', (key) => {
    for (const [, over] of variants) {
      const data = dataOf(key, over)
      const filters: Partial<BoardCtx>[] = [
        {},
        { rx: pickGroup(data, '도수치료') },
        { rx: { kind: 'code', code: '641900010' } },
        { doc: 'D2' },
        { doc: 'D1', rx: pickGroup(data, '주사') },
        { doc: 'D9' },
      ]
      for (const filter of filters) {
        for (const cmp of ['prev', 'yoy'] as const) {
          for (const one of itemsOf('revenue')) walk(cardModel(one, data, ctxOf({ ...filter, cmp })), `${key}/${one.id}/${JSON.stringify(filter)}/${cmp}`)
        }
      }
    }
  })
})

// ── stats-restore ①: 한 달을 바로 앞과 견줄 때 3도 작년 같은 때와 견준다(AC-17701.3 · AC-17701.4) ──────────
describe('AC-17701.3 · AC-17701.4 3 급여·비급여·기타 — 10월 · 작년 같은 때 두 비교 표', () => {
  type Split = NonNullable<RevenueDaySums['split']>
  // 지어낸 나눔: 이번(11월) 76.3 · 18.4 · 5.3%, 10월 77.2 · 17.2 · 5.6%, 작년 11월 78.0 · 16.3 · 5.7%
  const NOW: Split = { covered: 76_300_000, insurer: 50_000_000, selfPay: 26_300_000, noncovered: 18_400_000, other: 5_300_000, splitTotal: 100_000_000 }
  const OCT: Split = { covered: 77_200_000, insurer: 50_000_000, selfPay: 27_200_000, noncovered: 17_200_000, other: 5_600_000, splitTotal: 100_000_000 }
  const YEAR: Split = { covered: 78_000_000, insurer: 52_000_000, selfPay: 26_000_000, noncovered: 16_300_000, other: 5_700_000, splitTotal: 100_000_000 }
  type Over = { nowNoSplit?: number; before?: Split | null; beforeNoSplit?: number; yoy?: 'none' | Split | null; yoyNoSplit?: number }

  /** 한 달 보기(11월 ↔ 10월) 자료: 이번 · 10월 · 작년 11월 나눔을 바꿔 끼운다 */
  function yearData(over: Over = {}): BoardData {
    const data = dataOf('last')
    const rev = slice(data)
    const days = rev.days!
    const main = days.main!
    const now = { ...days.now, split: NOW, noSplit: over.nowNoSplit ?? 0 }
    const yoy = over.yoy === 'none' ? null : { now, before: { ...days.now, split: over.yoy === undefined ? YEAR : over.yoy, noSplit: over.yoyNoSplit ?? 0 } }
    return {
      ...data,
      slices: {
        ...data.slices,
        revenue: {
          ...rev,
          days: { ...days, now, main: { ...main, now, before: { ...main.before, split: over.before === undefined ? OCT : over.before, noSplit: over.beforeNoSplit ?? 0 } }, yoy },
        },
      },
    }
  }

  it('AC-17701.3: rateDeltaText = 비율 증감 ▲|▼ 앞%→이번% · 같으면 – 그대로(%p를 쓰지 않는다)', () => {
    expect(rateDeltaText(76.3, 77.2)).toBe('▼ 77.2%→76.3%')
    expect(rateDeltaText(18.4, 16.3)).toBe('▲ 16.3%→18.4%')
    expect(rateDeltaText(5.3, 5.3)).toBe('– 그대로')
    expect(rateDeltaText(18.4, 17.2)).not.toContain('%p')
  })

  it('AC-17701.3: 세 기간 모두 나눔이 있으면 그림은 표 — 구분 · 매출 · 매출 중 % · 10월보다 · 작년 같은 때보다, 줄은 급여 · 비급여 · 기타', () => {
    const card = ok('c3', yearData())
    expect(card.viz).toEqual({
      kind: 'table',
      table: {
        head: ['구분', '매출', '매출 중 %', '10월보다', '작년 같은 때보다'],
        rows: [
          ['급여', formatManWon(NOW.covered), '76.3%', '▼ 77.2%→76.3%', '▼ 78.0%→76.3%'],
          ['비급여', formatManWon(NOW.noncovered), '18.4%', '▲ 17.2%→18.4%', '▲ 16.3%→18.4%'],
          ['기타', formatManWon(NOW.other), '5.3%', '▼ 5.6%→5.3%', '▼ 5.7%→5.3%'],
        ],
        lefts: [0],
      },
      sortable: false,
      expandable: false,
      clickRows: false,
    })
    expect(formatManWon(NOW.covered)).toBe('7,630만 원')
  })

  it('AC-17701.3: 큰 줄 글 · 증감 · 비교 줄 · 도넛(다른 그림) · [표로 보기] 표는 작년 칸이 없을 때와 같다', () => {
    const card = ok('c3', yearData())
    const plain = ok('c3', yearData({ yoy: 'none' }))
    expect(plain.viz?.kind).toBe('stat4')
    expect({ ...card, viz: null }).toEqual({ ...plain, viz: null })
    expect(card.phrase).toBe('매출의 18.4%가 비급여예요')
    expect(deltaText(card.delta)).toBe('▲ 17.2%→18.4%')
    expect(card.compare).toBe('10월엔 비급여 17.2%였어요')
    expect(vizOf(card.alt, 'donut').parts.map((part) => part.name)).toEqual(['공단부담', '본인부담', '비급여', '기타'])
    expect(card.table.head).toEqual(['구분', '매출', '매출 중 %'])
  })

  it('AC-17701.3: 위 칸 매출 중 비급여가 읽는 칸(splitCells)은 그림이 표여도 지금 stat4 칸과 같다', () => {
    const plain = vizOf(ok('c3', yearData({ yoy: 'none' })).viz, 'stat4').cells
    expect(splitCells(yearData(), ALL)).toEqual(plain)
    expect(splitCells(yearData(), ctxOf({ cmp: 'yoy' }))).toEqual(vizOf(ok('c3', yearData(), ctxOf({ cmp: 'yoy' })).viz, 'stat4').cells)
  })

  it('AC-17701.4: 작년 쪽 나눔이 없으면(작년 매출 없음 · 작년 나눔 못 한 날 · 나눔 모름) 지금 stat4다', () => {
    for (const over of [{ yoy: 'none' }, { yoy: null }, { yoyNoSplit: 1 }] as Over[]) {
      expect(ok('c3', yearData(over)).viz?.kind, JSON.stringify(over)).toBe('stat4')
    }
  })

  it('AC-17701.4: 10월 쪽 나눔이 없고 작년만 있어도 · 이번 달 나눔 못 한 날이 있어도 지금 stat4다', () => {
    for (const over of [{ before: null }, { beforeNoSplit: 2 }, { nowNoSplit: 1 }] as Over[]) {
      const card = ok('c3', yearData(over))
      expect(card.viz?.kind, JSON.stringify(over)).toBe('stat4')
      expect(card.viz).toEqual(ok('c3', yearData({ ...over, yoy: 'none' })).viz)
    }
  })

  it('AC-17701.4: 두 비교 조건이 아니면(작년 같은 때로 견줌 · 원장님 고름 · 달 하나가 아님 · 비교할 달이 작년 같은 달) 표가 아니다', () => {
    const data = yearData()
    expect(ok('c3', data, ctxOf({ cmp: 'yoy' })).viz?.kind).toBe('stat4')
    expect(ok('c3', data, ctxOf({ doc: 'D1' })).viz?.kind).not.toBe('table')
    const notMonth = { ...data, period: { ...data.period, key: 'q30d' as const } }
    expect(ok('c3', notMonth).viz?.kind).toBe('stat4')
    const yearly = { ...data, period: { ...data.period, prev: data.period.yoy } }
    expect(ok('c3', yearly).viz?.kind).toBe('stat4')
  })
})
