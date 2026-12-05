// 매출 탭 카드 모델 16개(spec stats-board TASK-12, AC-10011.1~AC-10011.6 · AC-10004.7). 자료는 fixtures/revenue.ts의 지어낸 값이다
import { describe, expect, it } from 'vitest'
import { formatCount } from '@/components/charts/format'
import { formatManWon } from '@/components/revenue/money'
import { revenueCells, revenueTabs } from '@/components/stats/revenueView'
import { compare } from '@/lib/revenue/summary'
import type { BoardCtx, BoardItem, CardModel, RxPick, Viz } from '@/types/statsBoard'
import { collectAll, type BoardData, type BoardSources } from '../collect'
import { REVENUE_FIXTURE_KEYS, revenueInput, revenueSources, revenueTotals, type RevenueFixtureKey } from '../fixtures/revenue'
import { itemsOf } from '../registry'
import { cardModel, NOT_READY } from './index'
import { MODELS } from './revenue'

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

  it.each(REVENUE_FIXTURE_KEYS)('AC-10011.1: %s 3 급여·비급여·기타 몫 — 위 칸 "비급여"가 revenueTabs 비급여 몫과 같다', (key) => {
    const data = dataOf(key)
    const tabs = revenueTabs(revenueInput(key))
    if (tabs.kind !== 'ready') throw new Error('ready')
    const card = ok('c3', data)
    const cells = vizOf(card.viz, 'stat4').cells
    expect(cells.map((cell) => cell.label)).toEqual(['급여', '비급여', '기타'])
    const nonCovered = cells[1].num
    expect(nonCovered.unit).toBe('%')
    expect(tabs.split.desc).toContain(`비급여 몫 ${nonCovered.value.toFixed(1)}%`)
    expect(card.table.rows.map((row) => row[0])).toEqual(['급여', '공단부담', '본인부담', '비급여', '기타', '합계'])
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

describe('AC-10011.2 7 매출 증감 원인 나누기', () => {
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

  it.each(['q30d', 'last'] as const)('AC-10011.2: %s 내원 · 구성 · 건당 효과가 정의대로이고 세 값의 합 = 매출 차이(원 단위)', (key) => {
    const data = dataOf(key)
    const { main } = slice(data).days!
    const bit = slice(data).bit!
    const card = ok('c7', data)
    const steps = vizOf(card.viz, 'waterfall').steps
    expect(steps.map((step) => step.label)).toEqual([main!.name, '환자 수', '건당 진료비', '치료 구성', slice(data).days!.name])
    const R1 = main!.now.total
    const R0 = main!.before.total
    const want = expected(R1, R0, main!.now.visits!, main!.before.visits!, bit.all.mix, bit.all.prevMix!)
    expect(steps[0].value).toBe(R0)
    expect(steps[4].value).toBe(R1)
    expect(steps[1].value).toBe(want.visitEffect)
    expect(steps[3].value).toBe(want.mixEffect)
    expect(steps[2].value).toBe(want.perEffect)
    expect(steps[1].value + steps[2].value + steps[3].value).toBe(R1 - R0)
    expect(steps.every((step) => Number.isInteger(step.value))).toBe(true)
  })

  it('AC-10011.2: 원장님을 고르면 그 원장님 매출 · 내원 · 구성(Worker 합계)으로 나누고 합이 매출 차이와 같다', () => {
    const data = dataOf('q30d')
    const doc = slice(data).bit!.byDoc['d:D1']
    const steps = vizOf(ok('c7', data, ctxOf({ doc: 'D1' })).viz, 'waterfall').steps
    const want = expected(doc.rev, doc.prev!.rev, doc.visits, doc.prev!.visits, doc.mix, doc.prevMix!)
    expect(steps.map((step) => step.value)).toEqual([doc.prev!.rev, want.visitEffect, want.perEffect, want.mixEffect, doc.rev])
  })

  it('AC-10011.2: 앞 기간 구성이 없으면(Worker 합계 없음) 빈 자리', () => {
    expect(model('c7', dataOf('q30d', { totals: null })).kind).toBe('empty')
  })
})

describe('AC-10011.3 8 · 74 · 15', () => {
  it('AC-10011.3: 8 요일마다 매출 합(만 원 막대)과 매출 ÷ 내원', () => {
    const data = dataOf('last')
    const { now } = slice(data).days!
    const card = ok('c8', data)
    const bars = vizOf(card.viz, 'bars')
    expect(bars.labels).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(bars.values).toEqual(now.wdRev.slice(0, 6).map((v) => Math.trunc(v / 10_000)))
    expect(card.table.head).toEqual(['요일', '매출', '내원', '건당 진료비'])
    expect(card.table.rows[0][3]).toBe(`${formatCount(Math.floor(now.wdPvRev[0] / now.wdVisits[0]))}원`)
  })

  it('AC-10011.3: 74 시간대별 매출 = 첫 접수 시에 더한 Worker 합계(만 원), 처방 · 원장님도 나눈다', () => {
    const data = dataOf('q30d')
    const bit = slice(data).bit!
    const bars = vizOf(ok('c74', data).viz, 'bars')
    const first = bit.all.hourRev.findIndex((v) => v !== 0)
    expect(bars.labels[0]).toBe(String(first))
    expect(bars.values[0]).toBe(Math.trunc(bit.all.hourRev[first] / 10_000))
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
  it('AC-10011.4: 코드마다 달별 금액 ÷ 건수 선(최근 12달), 이번 달은 집계 중', () => {
    const data = dataOf('q30d')
    const card = ok('c9', data)
    const lines = vizOf(card.viz, 'lines')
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
    const lines = vizOf(ok('c9', data, ctxOf({ rx: pickGroup(data, '주사') })).viz, 'lines')
    expect(lines.series.map((line) => line.name).sort()).toEqual(['관절강 주사', '주사약'])
    const code = vizOf(ok('c9', data, ctxOf({ rx: { kind: 'code', code: 'mt01' } })).viz, 'lines')
    expect(code.series.map((line) => line.name)).toEqual(['도수치료 60분'])
  })
})

describe('AC-10011.5 14 · 13', () => {
  it('AC-10011.5: 14 구간 막대 = 환자·날 진료비 구간마다 내원 건수', () => {
    const data = dataOf('q30d')
    const bit = slice(data).bit!
    const bars = vizOf(ok('c14', data).viz, 'bars')
    expect(bars.labels).toEqual(['1만 미만', '1~3만', '3~10만', '10만 넘게'])
    expect(bars.values).toEqual(bit.all.bands.counts)
    expect(vizOf(ok('c14', data, ctxOf({ doc: 'D2' })).viz, 'bars').values).toEqual(bit.byDoc['d:D2'].bands.counts)
  })

  it('AC-10011.5: 13 위 10% · 20% · 50% 환자가 낸 매출 몫', () => {
    const data = dataOf('q30d')
    const spread = slice(data).bit!.spread!
    const card = ok('c13', data)
    const rows = vizOf(card.viz, 'hbars').rows
    expect(rows.map((row) => row.label)).toEqual(['상위 10%', '상위 20%', '상위 50%', '전체'])
    expect(rows[0].value).toBe(floor1((spread.top[0] / spread.total) * 100))
    expect(rows[3].value).toBe(100)
    expect(card.phrase).toBe(`상위 10% 환자가 매출의 ${rows[0].value.toFixed(1)}%`)
  })
})

describe('AC-10011.6 10 · 11 · 17 · 16', () => {
  it('AC-10011.6: 10 결제 수단 — 큰 숫자 = 카드 몫, 변화는 %p', () => {
    const data = dataOf('last')
    const pay = slice(data).days!.now.pay!
    const card = ok('c10', data)
    expect(card.num).toEqual({ value: floor1((pay.card / (pay.card + pay.transfer + pay.cash)) * 100), unit: '%', digits: 1 })
    expect(card.delta === null || card.delta.rate).toBe(true)
  })

  it('AC-10011.6: 11 받은 미수금 합', () => {
    const data = dataOf('last')
    expect(ok('c11', data).num).toEqual({ value: slice(data).days!.now.receivable, unit: '원', digits: 0 })
  })

  it('AC-10011.6: 17 인건비율 = 급여 합 ÷ 그 달 매출(줄면 좋은 카드)', () => {
    const data = dataOf('q30d')
    const labor = slice(data).labor!
    const card = ok('c17', data)
    expect(card.num).toEqual({ value: floor1((labor.now!.pay / labor.now!.rev) * 100), unit: '%', digits: 1 })
    expect(card.delta).toMatchObject({ rate: true, better: 'down', pct: null })
    expect(model('c17', dataOf('q30d', { staff: null })).kind).toBe('empty')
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
  it('AC-10004.6: 이 기기 합계도 저장본도 없으면 비트 칸 카드는 지금 BitEmpty 글', () => {
    expect(model('c74', dataOf('q30d', { totals: null }))).toEqual({
      kind: 'empty',
      note: { title: '비트 PC에서 불러오면 보여요', text: '진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.' },
    })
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
