// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { collectAll } from '@/components/stats/board/collect'
import { opsData } from '@/components/stats/board/fixtures/ops'
import { rxSources } from '@/components/stats/board/fixtures/rx'
import { Q30, summarySources } from '@/components/stats/board/fixtures/summary'
import { cardModel } from '@/components/stats/board/models'
import { itemById } from '@/components/stats/board/registry'
import type { BoardCtx, CardModel, ItemId, TableModel, Viz } from '@/types/statsBoard'
import { SPECS as OPS } from './cells/ops'
import { SPECS as REVENUE } from './cells/revenue'
import { SPECS as RX } from './cells/rx'
import { SPECS as SUMMARY } from './cells/summary'
import { OpenRow } from './OpenRow'
import { noteWords } from './period'
import { WHY_LONG } from './reasons'
import { ADDED, TEXT } from './texts'
import type { Cell, CompareHospital, HospitalHead, TableRow, Why } from './types'

// 펼친 줄(spec compare-all design.md §11, 시안 docs/mockups/compare-all .xw · .card). 의원 이름 · 숫자는 모두 지어낸 값

// 통계 저장소 · 서버 손잡이: 펼친 카드에서는 한 번도 부르지 않는다(AC-12514.4)
const { calls, spy } = vi.hoisted(() => {
  const calls = { list: [] as string[] }
  const spy = (name: string) => () => {
    calls.list.push(name)
    return Promise.resolve([])
  }
  return { calls, spy }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: spy('supabaseBrowser') }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: spy('readRxPicks'), addRxPick: spy('addRxPick'), removeRxPick: spy('removeRxPick'), clearRxPicks: spy('clearRxPicks') }))
vi.mock('@/lib/storage/doctorLines', () => ({ readDoctorLines: spy('readDoctorLines'), addDoctorLine: spy('addDoctorLine'), removeDoctorLine: spy('removeDoctorLine') }))
vi.mock('@/lib/storage/goals', () => ({ readGoal: spy('readGoal'), saveGoal: spy('saveGoal') }))

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const WORDS = noteWords({ kind: 'month', month: '2026-11' }, '2026-12-12')
const SPECS = new Map([...SUMMARY, ...REVENUE, ...RX, ...OPS].map((one) => [one.id, one]))

const clinic = (id: string, name: string, own = false): CompareHospital => ({ id, name: `${name} 정형외과의원`, own, region: '부산' })
const GANA = clinic('gana', '가나', true)
const GEONEO = clinic('geoneo', '거너')
const DARA = clinic('dara', '다라')
const MABA = clinic('maba', '마바')
const SAA = clinic('saa', '사아')
const TWO = [GANA, GEONEO]

const num = (value: number, text: string, over: Partial<Extract<Cell, { kind: 'num' }>> = {}): Cell => ({ kind: 'num', value, text, small: null, title: null, late: false, ...over })
const text = (big: string, small: string | null): Cell => ({ kind: 'text', big, small, title: null, late: false })
const none = (why: Why, long = WHY_LONG[why]): Cell => ({ kind: 'none', why, long })
const OPEN: Cell = { kind: 'open' }

const TABLE: TableModel = { head: ['이름', '값'], rows: [['가', 1]], lefts: [0] }
const bars = (...values: number[]): Viz => ({ kind: 'bars', labels: values.map((_, i) => `11/${i + 2}`), values, unit: '만원', partialLast: false })
const modelOf = (viz: Viz | null, over: Partial<Extract<CardModel, { kind: 'ok' }>> = {}): CardModel => ({
  kind: 'ok',
  num: null,
  phrase: '모델 글은 쓰지 않아요',
  delta: null,
  viz,
  alt: null,
  compare: null,
  table: TABLE,
  tags: [],
  ...over,
})

type Place = { hospital: CompareHospital; cell: Cell; model?: CardModel; head?: Partial<HospitalHead> }
function draw(id: ItemId, places: readonly Place[], how?: string) {
  const spec = SPECS.get(id)!
  const row: TableRow = {
    spec,
    item: itemById(id)!,
    note: spec.note(WORDS),
    ...(how === undefined ? {} : { how }),
    mid: null,
    // 줄의 칸 차례와 보일 차례가 달라도 의원 id로 찾는다
    cells: [...places].reverse().map(({ hospital, cell }) => ({ hospitalId: hospital.id, cell, end: null, tone: 'flat' as const })),
  }
  return render(
    <OpenRow
      row={row}
      hospitals={places.map((one) => one.hospital)}
      heads={places.map(({ hospital, head }) => ({ hospitalId: hospital.id, chip: hospital.own ? ('내 의원' as const) : null, until: null, title: null, ...head }))}
      models={Object.fromEntries(places.flatMap(({ hospital, model }) => (model === undefined ? [] : [[hospital.id, model]])))}
    />,
  )
}
const cards = () => screen.queryAllByRole('article')
const card = (one: CompareHospital) => screen.getByRole('article', { name: one.name })
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const heights = (one: CompareHospital) => [...card(one).querySelectorAll('svg rect.gb')].map((rect) => Number(rect.getAttribute('height')))

afterEach(() => {
  cleanup()
  calls.list = []
})

describe('AC-12514.1 의원 카드', () => {
  it('AC-12514.1: 숫자가 있는 의원마다 카드 한 장(이름 · 칩 · 작은 글 · 큰 글 · 그림), 없는 의원은 까닭별로 이름만 모인다', () => {
    const { container } = draw('c2', [
      { hospital: GANA, cell: text('706만 원', '11/23'), model: modelOf(bars(500, 706)) },
      { hospital: GEONEO, cell: text('507만 원', '11/16'), model: modelOf(bars(507, 300)), head: { chip: '도우미 옛 판', until: '12/8까지' } },
      { hospital: DARA, cell: none('저장 안 됨') },
      { hospital: MABA, cell: none('셀 것 없음') },
      { hospital: SAA, cell: none('저장 안 됨') },
    ])
    expect(cards().map((one) => within(one).getByRole('heading', { level: 4 }).textContent)).toEqual([GANA.name, GEONEO.name])
    const mine = card(GANA)
    expect(within(mine).getByText('내 의원')).toBeTruthy()
    expect(within(mine).getByText('매출이 가장 높은 날')).toBeTruthy()
    expect(within(mine).getByText('706만 원').textContent).toBe('706만 원 11/23')
    expect(mine.querySelectorAll('svg rect.gb')).toHaveLength(2)
    expect(mine.textContent).not.toContain('모델 글은')
    // 늦은 저장본 의원도 카드는 그대로, 이름 옆에 상태 칩 · 날짜 칩
    expect(within(card(GEONEO)).getByText('도우미 옛 판')).toBeTruthy()
    expect(within(card(GEONEO)).getByText('12/8까지')).toBeTruthy()
    // 까닭별로 이름만
    const why = container.querySelector('[data-part="why"]')!
    expect([...why.querySelectorAll('b')].map((b) => b.textContent)).toEqual([`${DARA.name} · ${SAA.name}`, MABA.name])
    expect(why.textContent).toBe(`${DARA.name} · ${SAA.name} ${WHY_LONG['저장 안 됨']}${MABA.name} ${WHY_LONG['셀 것 없음']}`)
  })

  it('AC-12514.1: 맨 위에 카드 이름과 통계 탭 [?] 글이 나온다', () => {
    draw('c2', [{ hospital: GANA, cell: text('706만 원', '11/23'), model: modelOf(bars(500, 706)) }])
    const title = screen.getByRole('heading', { level: 3, name: '매출 흐름' })
    expect(title.nextElementSibling!.textContent).toBe(itemById('c2')!.how)
  })

  it('AC-18119.6: 줄에 의사랑 설명 글이 있으면(buildRows) 그 글을 보인다', () => {
    draw('c2', [{ hospital: GANA, cell: text('706만 원', '11/23'), model: modelOf(bars(500, 706)) }], '의사랑 의원 설명 글')
    expect(screen.getByRole('heading', { level: 3, name: '매출 흐름' }).nextElementSibling!.textContent).toBe('의사랑 의원 설명 글')
  })

  it('AC-12514.1: 숫자 카드는 큰 숫자이고 단위만 작다(부호 · 억 그대로)', () => {
    draw('c1', [
      { hospital: GANA, cell: num(12_000, '1억 2,000만 원', { small: '하루 480만 원' }) },
      { hospital: GEONEO, cell: num(38.2, '38.2%') },
      { hospital: DARA, cell: num(-5, '−5가지') },
    ])
    const big = (one: CompareHospital) => card(one).querySelector('[data-part="num"]')!
    expect([GANA, GEONEO, DARA].map((one) => [big(one).textContent, big(one).querySelector('small')!.textContent])).toEqual([
      ['1억 2,000만 원', '만 원'],
      ['38.2%', '%'],
      ['−5가지', '가지'],
    ])
    expect(within(card(GANA)).getByText('위는 총매출, 아래는 하루 평균')).toBeTruthy()
  })

  it('AC-12514.1·AC-12509.7: 숫자 카드도 표 칸의 작은 글(하루 평균 · 다른 달 이름)을 큰 숫자 옆에 적고, 없으면 자리도 없다', () => {
    draw('c1', [
      { hospital: GANA, cell: num(51.4, '51.4%', { small: '6월' }) },
      { hospital: GEONEO, cell: num(48, '48.0%') },
    ])
    const small = (one: CompareHospital) => card(one).querySelector('[data-part="small"]')
    expect(small(GANA)!.textContent).toBe('6월')
    expect(small(GANA)!.parentElement).toBe(card(GANA).querySelector('[data-part="num"]')!.parentElement)
    expect(small(GEONEO)).toBeNull()
  })

  it('AC-12514.1: 펼쳐 보기 카드는 이름과 그림뿐이고, 모델이 없거나 그림이 없으면 그림 자리를 비운다', () => {
    draw('cRX', [
      { hospital: GANA, cell: OPEN, model: modelOf({ kind: 'table', table: TABLE, sortable: false, expandable: false, clickRows: false }) },
      { hospital: GEONEO, cell: OPEN },
    ])
    expect(within(card(GANA)).getByRole('table')).toBeTruthy()
    expect(card(GANA).querySelector('[data-part="num"], [data-part="phrase"], [data-part="note"]')).toBeNull()
    expect(card(GEONEO).textContent).toBe(GEONEO.name)
  })

  it('AC-12515.1: 읽는 중 · 못 읽은 의원은 카드 없이 아래 이름 옆에 그 표시가 붙는다', () => {
    const { container } = draw('c2', [
      { hospital: GANA, cell: text('706만 원', '11/23'), model: modelOf(bars(500, 706)) },
      { hospital: DARA, cell: { kind: 'wait' } },
      { hospital: SAA, cell: { kind: 'failed' } },
    ])
    expect(cards()).toHaveLength(1)
    expect(container.querySelector('[data-part="why"]')!.textContent).toBe(`${DARA.name} ${ADDED.waiting}${ADDED.waitingSr}${SAA.name} ${ADDED.failedChip}`)
  })

  it('AC-12514.1: 모두 숫자가 없으면 카드 자리 없이 까닭만 나온다', () => {
    const { container } = draw('c2', [{ hospital: GANA, cell: none('의사랑') }])
    expect(cards()).toHaveLength(0)
    expect(container.querySelector('[data-part="cards"]')).toBeNull()
    expect(container.querySelector('[data-part="why"]')!.textContent).toContain(WHY_LONG['의사랑'])
  })
})

describe('AC-12514.2 의원끼리 같은 눈금', () => {
  it('AC-12514.2: 같은 값은 의원이 달라도 같은 높이이고 안내 글이 붙는다(흐린 의원도 눈금에 든다)', () => {
    draw('c2', [
      { hospital: GANA, cell: text('400만 원', '11/2'), model: modelOf(bars(400, 100)) },
      { hospital: GEONEO, cell: { ...(text('800만 원', '11/3') as Extract<Cell, { kind: 'text' }>), late: true }, model: modelOf(bars(400, 800)), head: { until: '12/8까지' } },
    ])
    const [own, other] = [heights(GANA), heights(GEONEO)]
    expect(own[0]).toBe(other[0])
    expect(other[1]).toBeCloseTo(own[0]! * 2, 0)
    expect(screen.getByRole('heading', { level: 3 }).nextElementSibling!.textContent).toBe(`${itemById('c2')!.how}${TEXT.sameScale}`)
  })

  it('AC-12514.2: 탭 그림은 고른 탭마다 따로 맞춘다', () => {
    const tabs = (a: Viz, b: Viz): Viz => ({ kind: 'tabs', tabs: [{ name: '모두', viz: a }, { name: '도수', viz: b }] })
    draw('c2', [
      { hospital: GANA, cell: text('가', null), model: modelOf(tabs(bars(400), bars(10))) },
      { hospital: GEONEO, cell: text('나', null), model: modelOf(tabs(bars(800), bars(20))) },
    ])
    expect(heights(GEONEO)[0]).toBeCloseTo(heights(GANA)[0]! * 2, 0)
    for (const one of TWO) fireEvent.click(within(card(one)).getByRole('button', { name: '도수' }))
    expect(heights(GEONEO)[0]).toBeCloseTo(heights(GANA)[0]! * 2, 0)
  })

  it('AC-12514.2: 그림 종류가 갈리면 안내 글이 없다', () => {
    draw('c2', [
      { hospital: GANA, cell: text('가', null), model: modelOf(bars(400)) },
      { hospital: GEONEO, cell: text('나', null), model: modelOf({ kind: 'tabs', tabs: [{ name: '모두', viz: bars(3) }] }) },
    ])
    expect(screen.queryByText(new RegExp(TEXT.sameScale.trim()))).toBeNull()
  })
})

describe('AC-12514.4 서버를 읽는 특수 부품은 표로', () => {
  const fallback: TableModel = { head: ['기간', '원장 A'], rows: [['30일 안', '41.0%']], lefts: [0] }
  const lined = (key: string) => modelOf({ kind: 'custom', key, data: { kind: 'fresh', catalog: [] }, fallback })

  it('AC-12514.4: 다섯 부품 모두 표이고 저장 · 읽기 요청 · 누르는 것이 하나도 없다', () => {
    const summary = collectAll(summarySources(Q30))
    const ops = opsData()
    const models: [ItemId, Cell, CardModel][] = [
      ['c85', num(20, '20.0%'), cardModel(itemById('c85')!, summary, CTX)],
      ['c102', num(43, '43분'), cardModel(itemById('c102')!, ops, CTX)],
      ['c43', OPEN, cardModel(itemById('c43')!, collectAll(rxSources()), CTX)],
      ['cRX', OPEN, lined('c53b:lines')],
      ['cRX', OPEN, lined('c53d:lines')],
    ]
    for (const [id, cell, model] of models) {
      expect(model.kind === 'ok' && model.viz?.kind === 'custom', id).toBe(true)
      const view = draw(id, [{ hospital: GANA, cell, model }])
      expect(within(card(GANA)).getAllByRole('table').length, id).toBe(1)
      expect(within(card(GANA)).queryAllByRole('button'), id).toHaveLength(0)
      expect(card(GANA).querySelectorAll('input, select, form'), id).toHaveLength(0)
      view.unmount()
    }
    expect(calls.list).toEqual([])
  })

  it('AC-12514.4: 그려도 되는 부품(c72 · c48)도 요청이 없다', () => {
    const list: [ItemId, CardModel][] = [
      ['c72', cardModel(itemById('c72')!, collectAll(summarySources(Q30)), CTX)],
      ['c48', cardModel(itemById('c48')!, collectAll(rxSources()), CTX)],
    ]
    for (const [id, model] of list) {
      expect(model.kind === 'ok' && model.viz?.kind === 'custom', id).toBe(true)
      draw(id, [{ hospital: GANA, cell: num(1, '1가지'), model }]).unmount()
    }
    expect(calls.list).toEqual([])
  })

  it('AC-12514.4: 처방별 한눈에(cRX) 표는 줄을 눌러 거르는 손잡이와 그 안내가 없고 ▸ 펼치기는 된다', () => {
    draw('cRX', [{ hospital: GANA, cell: OPEN, model: cardModel(itemById('cRX')!, collectAll(rxSources()), CTX) }])
    const rows = within(card(GANA)).getAllByRole('row').slice(1)
    expect(rows.length).toBeGreaterThan(1)
    for (const row of rows) expect(row.hasAttribute('tabindex')).toBe(false)
    expect(card(GANA).textContent).not.toContain('줄을 누르면')
    fireEvent.click(within(card(GANA)).getAllByRole('button', { name: /코드 펼치기$/ })[0]!)
    expect(within(card(GANA)).getAllByRole('row').length).toBeGreaterThan(rows.length + 1)
  })

  it('AC-12514.4: c43은 그 의원이 골라 둔 처방만 고른 차례로 보이고 없는 처방은 0건이다', () => {
    const data = collectAll(rxSources())
    const item = itemById('c43')!
    const model = cardModel(item, data, CTX)
    const picks = [
      { code: 'QQ999', name: '안 쓴 처방' },
      { code: 'DS060', name: '도수치료 60분' },
    ]
    draw('c43', [{ hospital: GANA, cell: OPEN, model: SPECS.get('c43')!.view!({ item, data, model, src: rxSources(), picks }) }])
    const rows = within(card(GANA)).getAllByRole('row').slice(1)
    expect(rows.map((row) => row.querySelector('td')!.textContent)).toEqual(['QQ999', 'DS060'])
    expect(rows[0]!.textContent).toContain('0건')
    expect(calls.list).toEqual([])
  })
})

describe('AC-12514.5 변화 글', () => {
  const delta = { abs: 3.2, pct: null, unit: '%' as const, rate: true, better: 'up' as const, now: 38.2 }

  it('AC-12514.5: 칸 숫자가 모델 숫자와 같으면 통계 탭 변화 글이 숫자 옆에 나온다', () => {
    draw('c10', [{ hospital: GANA, cell: num(38.2, '38.2%'), model: modelOf(null, { num: { value: 38.2, unit: '%', digits: 1 }, delta }) }])
    const line = card(GANA).querySelector('[data-part="num"]')!.parentElement!
    expect(line.textContent).toBe('38.2%▲ 35.0%→38.2%늘어남')
    expect(tokens(line.lastElementChild!)).toContain('text-positive')
  })

  it('AC-12514.5: 숫자를 바꾼 카드 · 기간이 고정된 카드(c88)는 변화를 적지 않는다', () => {
    const model = modelOf(null, { num: { value: 38.2, unit: '%', digits: 1 }, delta })
    const { unmount } = draw('c10', [{ hospital: GANA, cell: num(19.1, '19.1%'), model }])
    expect(card(GANA).textContent).not.toContain('▲')
    unmount()
    draw('c88', [{ hospital: GANA, cell: num(38.2, '38.2%'), model }])
    expect(card(GANA).textContent).not.toContain('▲')
  })
})

describe('AC-12514.6 보이는 자리에 그대로', () => {
  it('AC-12514.6: 왼쪽에 붙고 너비는 표 칸의 보이는 너비(--cw)이며 카드는 266px보다 좁아지지 않게 줄을 바꾼다', () => {
    const { container } = draw('c2', [{ hospital: GANA, cell: text('706만 원', '11/23'), model: modelOf(bars(1)) }])
    const box = container.firstElementChild as HTMLElement
    expect(tokens(box)).toEqual(expect.arrayContaining(['sticky', 'left-0']))
    expect(box.style.width).toBe('var(--cw, 100%)')
    const grid = container.querySelector<HTMLElement>('[data-part="cards"]')!
    expect(tokens(grid)).toEqual(expect.arrayContaining(['grid', 'grid-cols-[repeat(auto-fill,minmax(266px,1fr))]']))
    expect(tokens(card(GANA))).toContain('min-w-0')
  })

  it('AC-12514.6: 칸 그림은 카드 안에서만 옆으로 밀린다', () => {
    const heat: Viz = { kind: 'heat', rows: ['월'], cols: ['9시', '10시', '11시', '12시', '13시', '14시'], cells: [[1, 2, 3, 4, 5, 6]], unit: '건' }
    draw('c2', [{ hospital: GANA, cell: text('월요일 14시', '하루 6건'), model: modelOf(heat) }])
    const table = within(card(GANA)).getByRole('table')
    const box = table.closest<HTMLElement>('[style*="min-width"]')!
    expect(box.style.minWidth).toBe('268px')
    expect(tokens(box.parentElement!)).toContain('overflow-x-auto')
  })

  it('AC-12513.6: 두 파일에 색 값 · 폰 모양 · 새 움직임이 없고 저장소 · 서버를 부르지 않는다', () => {
    for (const file of ['OpenRow.tsx', 'openViz.ts']) {
      const source = readFileSync(join(process.cwd(), 'src/components/admin/compare/stats', file), 'utf8')
      expect(source, file).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/)
      expect(source, file).not.toMatch(/\b(?:max-|min-)?(?:sm|md|lg|xl):/)
      expect(source, file).not.toMatch(/animate-|duration-|transition-/)
      expect(source, file).not.toMatch(/from '@\/lib\/(storage|supabase)/)
    }
  })
})
