import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectAll, type BoardSources } from '@/components/stats/board/collect'
import { opsData } from '@/components/stats/board/fixtures/ops'
import { revenueSources } from '@/components/stats/board/fixtures/revenue'
import { cardModel } from '@/components/stats/board/models'
import { itemById } from '@/components/stats/board/registry'
import type { BoardCtx, CardModel, ItemId, TableModel, Viz } from '@/types/statsBoard'
import { SPECS as OPS } from './cells/ops'
import { SPECS as REVENUE } from './cells/revenue'
import { CHART_KEYS, TABLE_KEYS, isDense, openDelta, openMinWidth, openMode, openScales, openSize, openViz } from './openViz'
import type { Cell } from './types'

// 펼친 카드 그림 고르기(spec compare-all design.md §11). 자료는 stats/board/fixtures(모두 지어낸 값)
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const TABLE: TableModel = { head: ['이름', '값'], rows: [['가', 1]], lefts: [0] }
const custom = (key: string): Viz => ({ kind: 'custom', key, data: null, fallback: TABLE })
const bars = (...values: (number | null)[]): Viz => ({ kind: 'bars', labels: values.map((_, i) => `${i + 1}일`), values, unit: '명', partialLast: false })
const lines = (...values: number[]): Viz => ({ kind: 'lines', labels: values.map((_, i) => `${i + 1}월`), series: [{ name: '내원', values }], unit: '건' })
const table: Viz = { kind: 'table', table: TABLE, sortable: true, expandable: false, clickRows: false }
const tabs = (...list: [string, Viz][]): Viz => ({ kind: 'tabs', tabs: list.map(([name, viz]) => ({ name, viz })) })

describe('AC-12514.4 특수 부품: 그려도 되는 것은 목록에 있는 것뿐', () => {
  it('AC-12514.4: 카드 모델이 내는 custom 열쇠는 모두 두 목록 가운데 하나에 있다(새 열쇠가 생기면 여기서 정한다)', () => {
    const dir = join(process.cwd(), 'src/components/stats/board/models')
    const source = readdirSync(dir)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
      .map((name) => readFileSync(join(dir, name), 'utf8'))
      .join('\n')
    const keys = [...source.matchAll(/kind:\s*'custom',\s*key:\s*'([^']+)'/g)].map((match) => match[1]!)
    // 열쇠를 글자 그대로 적지 않은 custom이 있으면 위에서 빠진다 → 개수로 잡는다
    expect(keys).toHaveLength([...source.matchAll(/kind:\s*'custom'/g)].length)
    expect([...new Set(keys)].sort()).toEqual([...CHART_KEYS, ...TABLE_KEYS].sort())
  })

  it('AC-12514.4: 서버를 읽거나 쓰는 다섯과 목록에 없는 열쇠는 표(report)로 그린다', () => {
    expect([...TABLE_KEYS].sort()).toEqual(['c102', 'c43', 'c53b:lines', 'c53d:lines', 'c85'])
    for (const key of [...TABLE_KEYS, 'c999:new']) {
      expect(openMode(custom(key)), key).toBe('report')
      expect(openMode(tabs(['전체', bars(1)], ['하나', custom(key)])), key).toBe('report')
    }
    for (const key of CHART_KEYS) expect(openMode(custom(key)), key).toBe('stats')
    expect(openMode(bars(1, 2))).toBe('stats')
    expect(openMode(tabs(['전체', bars(1)], ['나이', custom('c21')]))).toBe('stats')
  })

  it('AC-17706.1 · AC-17709.1: 23 예약률(c23:rsv) · 6 받은 치료별(c6:care)은 받은 자료만 그리는 부품이라 통계 탭과 같은 그림(stats)이다', () => {
    expect(CHART_KEYS).toEqual(expect.arrayContaining(['c23:rsv', 'c6:care']))
    expect(TABLE_KEYS).not.toEqual(expect.arrayContaining(['c23:rsv']))
    expect(openMode(custom('c23:rsv'))).toBe('stats')
    // 6은 카드 안 탭 [달마다 | 받은 치료별]
    expect(openMode(tabs(['달마다', bars(1, 2)], ['받은 치료별', custom('c6:care')]))).toBe('stats')
  })

  it('AC-17706.3 · AC-17708.1 · AC-17708.5: 51 병원 전체 Block(c51:block) · 53a 원장님별 진료(c53a:fu) · 53c 나눠 보기(c53c:split)는 받은 자료만 그리는 부품이라 통계 탭과 같은 그림(stats)이다', () => {
    const keys = ['c51:block', 'c53a:fu', 'c53c:split']
    expect(CHART_KEYS).toEqual(expect.arrayContaining(keys))
    for (const key of keys) {
      expect(TABLE_KEYS, key).not.toContain(key)
      expect(openMode(custom(key)), key).toBe('stats')
      // 부품을 펼친 카드에 그대로 넘긴다(c43처럼 바꾸지 않음)
      expect(openViz(custom(key)), key).toEqual(custom(key))
    }
  })

  it('AC-12514.4: 그림 크기는 중간, 작은 선만 작은 크기다(의원 카드는 통계 탭 큰 카드보다 좁음)', () => {
    expect(openSize(bars(1, 2))).toBe('M')
    expect(openSize(table)).toBe('M')
    expect(openSize({ kind: 'spark', values: [1, 2], partialLast: false })).toBe('S')
  })
})

describe('AC-12514.4 그릴 그림 다듬기: 거르기 손잡이 없음 · 좁은 카드', () => {
  it('AC-12514.4: 줄을 누르면 다른 카드가 걸러지는 표는 누르지 않는 표로 바꾼다(탭 안도)', () => {
    const click: Viz = { ...table, clickRows: true } as Viz
    expect(openViz(click)).toEqual(table)
    expect(openViz(tabs(['전체', bars(1)], ['표', click]))).toEqual(tabs(['전체', bars(1)], ['표', table]))
    expect(openViz(bars(1))).toEqual(bars(1))
    expect(openViz(custom('c43'))).toEqual({ kind: 'custom', key: 'c43', data: null, fallback: { ...TABLE, split: true } })
    expect(openViz(custom('c85'))).toEqual(custom('c85'))
  })

  it('AC-12514.6: 칸 그림은 칸마다 자리가 있어야 읽힌다 → 가장 좁은 너비를 주고 카드 안에서만 민다', () => {
    const heat = (cols: number, docRows = false): Viz => ({ kind: 'heat', rows: ['월'], cols: Array.from({ length: cols }, (_, i) => `${i + 9}시`), cells: [[1]], unit: '건', docRows })
    expect(openMinWidth(heat(10))).toBe(64 + 10 * 34)
    expect(openMinWidth(heat(4, true))).toBe(92 + 4 * 46)
    expect(openMinWidth(tabs(['전체', bars(1)], ['칸', heat(10)]))).toBe(404)
    expect(openMinWidth(bars(1, 2))).toBeNull()
    expect(openMinWidth(tabs(['전체', bars(1)]))).toBeNull()
  })

  it('AC-12514.1: 막대가 열 개 넘으면 막대 위 숫자를 더 작게 쓴다(서로 닿지 않게)', () => {
    const many = (n: number) => bars(...Array.from({ length: n }, () => 1150))
    expect([7, 9, 10, 12].map((n) => isDense(many(n)))).toEqual([false, false, true, true])
    expect(isDense(tabs(['요일', many(7)], ['시간', many(12)]))).toBe(true)
    expect(isDense(table)).toBe(false)
  })
})

describe('AC-12514.2 같은 눈금과 안내', () => {
  it('AC-12514.2: 같은 종류 그림이 둘 이상이면 눈금을 맞추고 안내를 붙인다', () => {
    expect(openScales([bars(10, 20), null, bars(40, 5)])).toEqual({ scales: [{ max: 40 }, null, { max: 40 }], same: true })
    expect(openScales([lines(10, 20), lines(4, 8)])).toEqual({ scales: [{ max: 20, min: 4 }, { max: 20, min: 4 }], same: true })
    const both = openScales([tabs(['전체', bars(1, 9)], ['표', table]), tabs(['전체', bars(3)], ['표', table])])
    expect(both.same).toBe(true)
    expect(both.scales).toEqual([{ tabs: [{ max: 9 }, null] }, { tabs: [{ max: 9 }, null] }])
  })

  it('AC-12514.2: 의원이 하나 · 맞추지 않는 그림 · 종류가 갈리는 그림(c39 탭 유무 · c54 선과 칸)이면 안내가 없다', () => {
    const heat: Viz = { kind: 'heat', rows: ['가'], cols: ['1주'], cells: [[5]], unit: '%' }
    const lists: (Viz | null)[][] = [
      [],
      [null, null],
      [bars(10), null],
      [table, table],
      [custom('c48'), custom('c48')],
      [bars(10), tabs(['모두', bars(20)], ['도수', bars(3)])],
      [lines(1, 2), heat],
      [bars(10), bars(20), lines(1, 2)],
      [tabs(['모두', bars(20)], ['도수', bars(3)]), tabs(['모두', bars(20)], ['주사', bars(3)])],
      [tabs(['모두', bars(20)]), tabs(['모두', lines(1, 2)])],
      [tabs(['표', table]), tabs(['표', table])],
      [bars(10), bars(null)],
    ]
    for (const list of lists) expect(openScales(list).same, JSON.stringify(list)).toBe(false)
    // 안내가 없어도 맞출 수 있는 것끼리는 맞춘다
    expect(openScales([bars(10), bars(20), lines(1, 2)]).scales).toEqual([{ max: 20 }, { max: 20 }, { max: 2, min: 1 }])
  })

  it('AC-12514.2: 탭 차례만 다르면 이름끼리 맞추고 안내도 붙인다', () => {
    const { scales, same } = openScales([tabs(['모두', bars(20)], ['도수', bars(3)]), tabs(['도수', bars(7)], ['모두', bars(5)])])
    expect(same).toBe(true)
    expect(scales).toEqual([{ tabs: [{ max: 20 }, { max: 7 }] }, { tabs: [{ max: 7 }, { max: 20 }] }])
  })
})

describe('AC-12514.5 변화 글: 칸 숫자가 모델 숫자와 같은 카드만', () => {
  const cellOf = (value: number): Cell => ({ kind: 'num', value, text: String(value), small: null, title: null, late: false })
  const shown = (specs: readonly (typeof REVENUE)[number][], data: ReturnType<typeof collectAll>, src: BoardSources) =>
    specs.flatMap((spec) => {
      const item = itemById(spec.id)!
      const model = cardModel(item, data, CTX)
      const out = spec.cell({ item, data, model, src, picks: [] })
      if (out?.kind !== 'num') return []
      return openDelta(item, cellOf(out.value), model) === null ? [] : [spec.id]
    })

  it('AC-12514.5: 매출 탭에서 변화가 나오는 카드는 큰 숫자가 같은 카드뿐이다(차이 금액 c7 · 몫을 낸 c13 · c14는 없음)', () => {
    const src = revenueSources('q30d')
    const data = collectAll(src)
    // 이 자료는 급여 · 비급여를 못 나눈 날이 있어 c3 변화가 없다 → 다 나눈 자료로 바꾼다(비급여 몫이 앞 기간 30.0%)
    expect(shown(REVENUE, data, src)).toEqual(['c1', 'c5', 'c15', 'c10', 'c11', 'c17'])
    const days = data.slices.revenue.days!
    const main = days.main!
    const before = { covered: 6_000_000, insurer: 4_000_000, selfPay: 2_000_000, noncovered: 3_000_000, other: 1_000_000, splitTotal: 10_000_000 }
    const split = { ...days, now: { ...days.now, noSplit: 0 }, main: { ...main, now: { ...main.now, noSplit: 0 }, before: { ...main.before, split: before, noSplit: 0 } } }
    const full = { ...data, slices: { ...data.slices, revenue: { ...data.slices.revenue, days: split } } }
    expect(shown(REVENUE, full, src)).toEqual(['c1', 'c5', 'c15', 'c3', 'c10', 'c11', 'c17'])
  })

  it('AC-12514.5: 운영 탭에서 접수 가운데 비율로 바꾼 c75 · 기간이 정해진 c93 · c77에는 변화가 없다', () => {
    const src = revenueSources('q30d')
    const ids = shown(OPS, opsData(), src)
    for (const id of ['c75', 'c76', 'c93', 'c77', 'c71'] as ItemId[]) expect(ids).not.toContain(id)
    expect(ids).toEqual(expect.arrayContaining(['c69', 'c97', 'c98']))
  })

  it('AC-12514.5: 글 칸 · 변화 없는 모델 · 다른 단위 · 기간이 고정된 카드는 없다', () => {
    const c1 = itemById('c1')!
    const model = (over: Partial<Extract<CardModel, { kind: 'ok' }>>): CardModel => ({ kind: 'ok', num: { value: 30, unit: '%', digits: 1 }, phrase: null, delta: { abs: 2, pct: null, unit: '%', rate: true, better: 'up', now: 30 }, viz: null, alt: null, compare: null, table: TABLE, tags: [], ...over })
    expect(openDelta(c1, cellOf(30), model({}))).not.toBeNull()
    // 큰 숫자가 없는 모델은 변화가 실은 이번 값과 견준다
    expect(openDelta(c1, cellOf(30), model({ num: null }))).not.toBeNull()
    expect(openDelta(c1, cellOf(31), model({ num: null }))).toBeNull()
    // 비율은 보이는 자리(소수 첫째)까지 같으면 같은 숫자다
    expect(openDelta(c1, cellOf(30.04), model({}))).not.toBeNull()
    expect(openDelta(c1, cellOf(30.1), model({}))).toBeNull()
    // 원 → 만 원으로 바꾼 값은 같은 숫자다
    expect(openDelta(c1, cellOf(1234.5), model({ num: { value: 12_345_000, unit: '원', digits: 0 } }))).not.toBeNull()
    expect(openDelta(c1, cellOf(31), model({}))).toBeNull()
    expect(openDelta(c1, cellOf(30), model({ delta: null }))).toBeNull()
    expect(openDelta(c1, { kind: 'text', big: '30', small: null, title: null, late: false }, model({}))).toBeNull()
    expect(openDelta(c1, cellOf(30), { kind: 'empty', note: { title: '', text: '' } })).toBeNull()
    for (const id of ['c88', 'c35', 'c32', 'c89', 'c85'] as ItemId[]) expect(openDelta(itemById(id)!, cellOf(30), model({})), id).toBeNull()
  })
})
