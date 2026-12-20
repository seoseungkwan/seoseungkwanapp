// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardCtx, ItemSize, Viz as VizModel } from '@/types/statsBoard'
import { commonScale, labelWidth, NARROW_LABEL, roomyLabels, type VizScale } from './scale'
import { Viz, type VizMode } from './Viz'

// 같은 눈금(spec compare-all TASK-3, REQ-12514, design.md §11): 의원 비교에서 펼친 카드들이 같은 값을 같은 길이로 그리게 선택 칸 scale을 받는다.
// 통계 탭 · 보고 · 받는 HTML은 scale을 주지 않으므로 지금 그림 그대로여야 한다 — 바꾸기 전(bd8aa411) 그림의 자리 · 크기를 아래 NOW에 글자로 떠 두고 견준다.
// 의원 · 숫자는 모두 지어낸 값이다

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const SIZES: ItemSize[] = ['S', 'M', 'L']
type Of<K extends VizModel['kind']> = Extract<VizModel, { kind: K }>

const html = (viz: VizModel, scale?: VizScale | null, size: ItemSize = 'M', mode: VizMode = 'stats') =>
  renderToStaticMarkup(<Viz viz={viz} size={size} ctx={ALL} mode={mode} readOnly={false} scale={scale} />)
const bare = (viz: VizModel, size: ItemSize = 'M', mode: VizMode = 'stats') => renderToStaticMarkup(<Viz viz={viz} size={size} ctx={ALL} mode={mode} readOnly={false} />)

// 여러 줄 선의 강조 x 표시(세로 점선 + 강조 점, 시안 B ui-mockb AC-17205.4)는 그림 자료가 아니라 마우스 자리라 뺀다
const FOCUS = /<g data-focus="[^"]*"[^>]*>(?:<line[^>]*><\/line>|<g[^>]*>(?:<circle[^>]*><\/circle>)*<\/g>)*<\/g>/g

/** 그림의 자리 · 크기만: 네모 'x,y 폭x높이' · 선 d · 점 'x,y' · 가로 막대 폭 % · 칸 그림 단계 */
function marks(text: string): string[] {
  return [...text.replace(FOCUS, '').matchAll(/<(path|rect|circle)\b[^>]*>|width:([\d.]+%)|<td[^>]*\bbg-st-(h\d)\b/g)].flatMap((found) => {
    const only = found[2] ?? found[3]
    if (only !== undefined) return [only]
    const at = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(found[0])?.[1] ?? ''
    if (found[0].includes('transparent') || at('width') === '6') return [] // 글 풍선 칸 · 빗금 무늬
    if (found[1] === 'path') return [at('d')]
    return [found[1] === 'circle' ? `${at('cx')},${at('cy')}` : `${at('x')},${at('y')} ${at('width')}x${at('height')}`]
  })
}

const SPARK: Of<'spark'> = { kind: 'spark', values: [3, 5, 4, 8, 6], partialLast: true }
const BARS: Of<'bars'> = { kind: 'bars', labels: ['1월', '2월', '3월'], values: [120, 140, 30], unit: '건', partialLast: true }
const LINES: Of<'lines'> = { kind: 'lines', labels: ['1월', '2월', '3월'], series: [{ name: '도수', values: [6.2, 6.8, 7.1] }, { name: '주사', values: [9.8, null, 12.4] }], unit: '건' }
const STACK: Of<'stack'> = { kind: 'stack', labels: ['1월', '2월'], series: [{ name: '신환', values: [12, 9] }, { name: '재진', values: [80, 76] }] }
const FALL: Of<'waterfall'> = { kind: 'waterfall', steps: [{ label: '10월', value: 1_000_000 }, { label: '내원', value: 420_000 }, { label: '건당', value: -80_000 }, { label: '11월', value: 1_340_000 }] }
const HBARS: Of<'hbars'> = { kind: 'hbars', rows: [{ label: '가 치료', value: 34, text: '34명' }, { label: '나 치료', value: 17, text: '17명' }, { label: '다 치료', value: 20, text: '20.0%', max: 40 }] }
const HEAT: Of<'heat'> = { kind: 'heat', rows: ['월', '화'], cols: ['9시', '10시'], cells: [[12, 30], [0, null]], unit: '건' }
const TABLE: Of<'table'> = { kind: 'table', table: { head: ['종류', '예약'], rows: [['도수', '412건']], lefts: [0] }, sortable: false, expandable: false, clickRows: false }
const TABS: Of<'tabs'> = { kind: 'tabs', tabs: [{ name: '전체', viz: BARS }, { name: '신환', viz: HBARS, note: '작은 글' }, { name: '표', viz: TABLE }] }

// 눈금 칸을 만들기 전에 뜬 값(중간 크기). 이 값이 바뀌면 통계 탭 그림이 바뀐 것이다
const NOW: [VizModel, string[]][] = [
  [SPARK, ['M2.0,42.0L114.0,26.8L226.0,34.4L338.0,4.0L338.0,48L2.0,48Z', 'M2.0,42.0L114.0,26.8L226.0,34.4L338.0,4.0', 'M338.0,4.0L450.0,19.2']],
  [BARS, ['57.0,47.9 46.0x118.1', '205.0,28.3 46.0x137.7', '353.0,136.5 46.0x29.5']],
  [LINES, ['M46.0,121.1L245.0,112.0L444.0,107.4', '444.0,107.4', 'M46.0,66.4L444.0,26.9', '444.0,26.9']],
  [STACK, ['97.0,146.6 40.0x19.4', '97.0,16.9 40.0x129.6', '319.0,151.4 40.0x14.6', '319.0,28.3 40.0x123.1']],
  [FALL, ['218.0,17.0 130.0x16', '193.2,51.0 24.8x16', '218.0,95.0 105.2x16']],
  [HBARS, ['100.0%', '50.0%', '50.0%']],
  [HEAT, ['h2', 'h5', 'h0']],
]

// 빈 값 · 끝나지 않는 수 · 음수 · 0뿐인 값까지
const ODD: VizModel[] = [
  { kind: 'spark', values: [Number.NaN, null, 2, Number.POSITIVE_INFINITY, 4], partialLast: false },
  { kind: 'spark', values: [7], partialLast: true },
  { kind: 'spark', values: [0, 0, 0], partialLast: false },
  { kind: 'spark', values: [], partialLast: false },
  { kind: 'bars', labels: ['가', '나'], values: [Number.NaN, -3], unit: '%', partialLast: false },
  { kind: 'bars', labels: ['가'], values: [0], unit: '명', partialLast: false },
  { kind: 'bars', labels: [], values: [], unit: '', partialLast: false },
  { kind: 'lines', labels: ['1월', '2월', '3월'], series: [{ name: '가', values: [0, 0, 0] }, { name: '나', values: [-2, 4, 1] }], unit: '' },
  { kind: 'lines', labels: ['1월', '2월'], series: [{ name: '가', values: [96, 99.5] }], unit: '%' },
  { kind: 'lines', labels: [], series: [], unit: '' },
  { kind: 'stack', labels: ['1월', '2월'], series: [{ name: '가', values: [Number.NaN, 3] }, { name: '나', values: [-1, 0] }] },
  { kind: 'waterfall', steps: [{ label: '가', value: Number.NaN }, { label: '나', value: 0 }, { label: '다', value: -3 }] },
  { kind: 'waterfall', steps: [{ label: '가', value: 5 }] },
  { kind: 'hbars', rows: [{ label: '가', value: Number.NaN, text: '–' }, { label: '나', value: 5, text: '5', max: 0 }] },
  { kind: 'hbars', rows: [] },
  { kind: 'heat', rows: ['월'], cols: ['9시', '10시', '11시'], cells: [[0]], unit: '명' },
]
const EVERY: VizModel[] = [...NOW.map(([viz]) => viz), TABS, TABLE, ...ODD]

describe('AC-12514.3: 눈금을 주지 않으면 통계 탭 · 보고 · 받는 HTML 그림이 지금과 같다', () => {
  for (const [viz, now] of NOW) {
    it(`AC-12514.3: ${viz.kind} — 눈금 칸을 만들기 전에 뜬 자리 · 크기와 같다`, () => {
      expect(marks(bare(viz))).toEqual(now)
    })
  }

  it('AC-12514.3: 눈금 칸이 없음 · undefined · null · 빈 눈금이면 모든 종류 × 크기 × 화면이 한 글자도 같다', () => {
    const places: [ItemSize, VizMode][] = [...SIZES.map((size): [ItemSize, VizMode] => [size, 'stats']), ['M', 'preview'], ['M', 'report']]
    for (const viz of EVERY)
      for (const [size, mode] of places) {
        const base = bare(viz, size, mode)
        for (const scale of [undefined, null, {}, { tabs: [] }]) expect(html(viz, scale, size, mode), `${viz.kind} ${size} ${mode} ${JSON.stringify(scale)}`).toBe(base)
      }
  })

  it('AC-12514.3: 끝나지 않는 눈금은 없는 것으로 친다(NaN이 그림에 나오지 않음)', () => {
    for (const viz of EVERY) expect(html(viz, { max: Number.NaN, min: Number.NEGATIVE_INFINITY }), viz.kind).toBe(bare(viz))
  })

  it('AC-12514.3: 통계 탭 카드 · 보고 · 받는 HTML은 눈금을 넘기지 않는다', () => {
    for (const file of ['BoardCard.tsx', 'renderCard.tsx', 'custom/stay.tsx'])
      expect(readFileSync(join(process.cwd(), 'src/components/stats/board', file), 'utf8'), file).not.toMatch(/\bscale=|viz\/scale/)
  })
})

describe('AC-12514.2: commonScale — 자리마다 같은 종류끼리 가장 큰 값(선은 가장 작은 값도)', () => {
  it('AC-12514.2: 막대 · 쌓은 막대 · 증감 막대 · 가로 막대 · 칸 그림은 가장 큰 값', () => {
    expect(commonScale([BARS, { ...BARS, values: [900, null, Number.NaN] }])).toEqual([{ max: 900 }, { max: 900 }])
    // 쌓은 막대 = 한 칸의 합(음수 · 없는 값은 0)
    expect(commonScale([STACK, { ...STACK, series: [{ name: '신환', values: [-5, 50] }, { name: '재진', values: [60, 70] }] }])).toEqual([{ max: 120 }, { max: 120 }])
    // 증감 막대 = 바뀐 값과 그 합의 가장 큰 절댓값(처음 · 끝 매출은 그리지 않음)
    const down: VizModel = { kind: 'waterfall', steps: [{ label: '10월', value: 9_000_000 }, { label: '내원', value: -500_000 }, { label: '건당', value: -300_000 }, { label: '11월', value: 8_200_000 }] }
    expect(commonScale([FALL, down])).toEqual([{ max: 800_000 }, { max: 800_000 }])
    expect(commonScale([HBARS, { kind: 'hbars', rows: [{ label: '가 치료', value: 51, text: '51명' }] }])).toEqual([{ max: 51 }, { max: 51 }])
    expect(commonScale([HEAT, { ...HEAT, cells: [[60, null], [1, 2]] }])).toEqual([{ max: 60 }, { max: 60 }])
  })

  it('AC-12514.2: 선 · 작은 선은 가장 큰 값과 가장 작은 값', () => {
    expect(commonScale([LINES, { ...LINES, series: [{ name: '도수', values: [1, 2, null] }] }])).toEqual([{ max: 12.4, min: 1 }, { max: 12.4, min: 1 }])
    expect(commonScale([SPARK, { kind: 'spark', values: [-4, null, 20], partialLast: false }])).toEqual([{ max: 20, min: -4 }, { max: 20, min: -4 }])
  })

  it('AC-12514.2: 종류가 다르면 따로 맞추고, 그림이 없거나 맞추지 않는 종류 · 그릴 값이 없는 종류는 null이다', () => {
    const big: VizModel = { ...BARS, values: [5000] }
    expect(commonScale([BARS, LINES, null, big, TABLE])).toEqual([{ max: 5000 }, { max: 12.4, min: 6.2 }, null, { max: 5000 }, null])
    const others: VizModel[] = [
      TABLE,
      { kind: 'sentences', rows: [{ text: '글', tone: null, sub: null }] },
      { kind: 'donut', parts: [{ name: '가', value: 3 }] },
      { kind: 'progress', rows: [{ label: '내원', value: 3, goal: 5, unit: '건' }] },
      { kind: 'stat4', cells: [] },
      { kind: 'list', rows: [], foot: '' },
      { kind: 'custom', key: 'c55:rates', data: null, fallback: TABLE.table },
      { kind: 'spark', values: [null], partialLast: false },
      { kind: 'lines', labels: [], series: [], unit: '' },
      { kind: 'bars', labels: ['가'], values: [null], unit: '건', partialLast: false },
      { kind: 'waterfall', steps: [] },
      { kind: 'stack', labels: [], series: [] },
      { kind: 'heat', rows: ['월'], cols: ['9시'], cells: [[null]], unit: '건' },
    ]
    expect(commonScale(others)).toEqual(others.map(() => null))
    expect(commonScale([])).toEqual([])
  })

  it('AC-12514.2: 줄마다 기준(row.max)이 있는 비율 가로 막대는 맞추지 않는다 — 기준 없는 줄만 맞춘다', () => {
    const rate = (value: number): VizModel => ({ kind: 'hbars', rows: [{ label: '가', value, text: `${value}%`, max: 100 }] })
    expect(commonScale([rate(20), rate(80)])).toEqual([null, null])
    const mixed = html(HBARS, { max: 68 })
    expect(marks(mixed)).toEqual(['50.0%', '25.0%', '50.0%']) // 셋째 줄(max 40)은 그대로
  })

  it('AC-12514.2: 의원이 하나뿐이면 눈금을 맞춰도 그림이 한 글자도 같다', () => {
    for (const viz of EVERY) for (const size of SIZES) expect(html(viz, commonScale([viz])[0], size), `${viz.kind} ${size}`).toBe(bare(viz, size))
  })
})

// 의원 둘(지어낸 값): 작은 의원의 첫 칸 값과 큰 의원의 둘째 칸 값이 100으로 같다
const PAIRS: { name: string; small: VizModel; big: VizModel }[] = [
  { name: '막대', small: { ...BARS, partialLast: false, values: [100, 50, 20] }, big: { ...BARS, partialLast: false, values: [400, 100, 300] } },
  {
    name: '쌓은 막대',
    small: { kind: 'stack', labels: ['1월', '2월'], series: [{ name: '신환', values: [100, 10] }] },
    big: { kind: 'stack', labels: ['1월', '2월'], series: [{ name: '신환', values: [390, 100] }] },
  },
]
/** 네모 'x,y 폭x높이' → [x, y, 폭, 높이] */
const box = (mark: string | undefined) => (mark ?? '').split(/[ ,x]/)

describe('AC-12514.2: 같은 값은 의원끼리 같은 길이(같은 자리 · 같은 색)다', () => {
  for (const { name, small, big } of PAIRS) {
    it(`AC-12514.2: ${name} — 높이가 같다(눈금을 안 맞추면 다르다)`, () => {
      const [a, b] = commonScale([small, big])
      const height = (text: string, at: number) => box(marks(text)[at])[3]
      for (const size of SIZES) {
        expect(height(html(small, a, size), 0), size).toBe(height(html(big, b, size), 1))
        expect(height(bare(small, size), 0), size).not.toBe(height(bare(big, size), 1))
        // 가장 큰 의원의 그림은 그대로다(칸 밖으로 나가지 않음)
        expect(html(big, b, size), size).toBe(bare(big, size))
      }
    })
  }

  it('AC-12514.2: 선 · 작은 선 — 같은 값은 같은 높이에 있고 왼쪽 눈금 글도 같다', () => {
    const small: VizModel = { ...LINES, series: [{ name: '도수', values: [10, 12, 11] }] }
    const big: VizModel = { ...LINES, series: [{ name: '도수', values: [12, 90, 40] }] }
    const [a, b] = commonScale([small, big])
    const ys = (text: string) => marks(text)[0]!.slice(1).split('L').map((xy) => xy.split(',')[1])
    const ticks = (text: string) => [...text.matchAll(/data-part="ytick"[^>]*>([^<]*)</g)].map((found) => found[1])
    expect(ys(html(small, a))[1]).toBe(ys(html(big, b))[0])
    expect(ticks(html(small, a))).toEqual(ticks(html(big, b)))
    expect(ticks(bare(small))).not.toEqual(ticks(bare(big)))
    const s1: VizModel = { kind: 'spark', values: [5, 7, 6], partialLast: false }
    const s2: VizModel = { kind: 'spark', values: [7, 30, 2], partialLast: false }
    const [c, d] = commonScale([s1, s2])
    const line = (text: string) => marks(text)[1]!.slice(1).split('L').map((xy) => xy.split(',')[1])
    expect(line(html(s1, c))[1]).toBe(line(html(s2, d))[0])
  })

  it('AC-12514.2: 증감 막대 — 줄어든 값도 같은 길이다', () => {
    const step = (moves: number[]): VizModel => ({ kind: 'waterfall', steps: [{ label: '앞', value: 1 }, ...moves.map((value, i) => ({ label: `${i}`, value })), { label: '뒤', value: 2 }] })
    const small = step([200_000, -100_000])
    const big = step([-200_000, 900_000])
    const [a, b] = commonScale([small, big])
    const width = (mark: string | undefined) => box(mark)[2]
    expect(width(marks(html(small, a))[0])).toBe(width(marks(html(big, b))[0]))
    expect(width(marks(bare(small))[0])).not.toBe(width(marks(bare(big))[0]))
  })

  it('AC-12514.2: 가로 막대 — 폭이 같고, 칸 그림 — 색 단계가 같다', () => {
    const rows = (values: number[]): VizModel => ({ kind: 'hbars', rows: values.map((value, i) => ({ label: `${i}`, value, text: `${value}명` })) })
    const [a, b] = commonScale([rows([30, 15]), rows([60, 30])])
    expect(marks(html(rows([30, 15]), a))).toEqual(['50.0%', '25.0%'])
    expect(marks(html(rows([60, 30]), b))).toEqual(['100.0%', '50.0%'])
    const cells = (values: number[]): VizModel => ({ kind: 'heat', rows: ['월'], cols: values.map(String), cells: [values], unit: '건' })
    const [c, d] = commonScale([cells([10, 5]), cells([100, 10])])
    expect(marks(html(cells([10, 5]), c))[0]).toBe(marks(html(cells([100, 10]), d))[1])
    expect(marks(bare(cells([10, 5])))[0]).toBe('h5')
  })
})

describe('AC-12514.2: 탭이 있는 그림은 탭마다 따로 맞춘다', () => {
  const rows = (values: number[]): VizModel => ({ kind: 'hbars', rows: values.map((value, i) => ({ label: `${i}`, value, text: `${value}명` })) })
  const A: VizModel = { kind: 'tabs', tabs: [{ name: '전체', viz: rows([100, 50]) }, { name: '신환', viz: rows([10, 5]) }, { name: '표', viz: TABLE }] }
  const B: VizModel = { kind: 'tabs', tabs: [{ name: '신환', viz: rows([40, 10]) }, { name: '전체', viz: rows([200, 100]) }, { name: '가 의원만', viz: rows([7]) }] }

  it('AC-12514.2: 이름이 같은 탭끼리만 — 탭 차례 · 수가 의원마다 달라도 된다. 맞출 것이 없는 탭은 null', () => {
    expect(commonScale([A, B])).toEqual([{ tabs: [{ max: 200 }, { max: 40 }, null] }, { tabs: [{ max: 40 }, { max: 200 }, { max: 7 }] }])
    // 맞출 탭이 하나도 없으면 그 자리는 null, 탭 없는 같은 종류 그림과는 섞지 않는다
    expect(commonScale([{ kind: 'tabs', tabs: [{ name: '표', viz: TABLE }] }, rows([900]), null, { kind: 'tabs', tabs: [] }])).toEqual([null, { max: 900 }, null, null])
    // 한 의원 안에 같은 이름 탭이 둘이면 차례로 짝을 짓는다
    const twice: VizModel = { kind: 'tabs', tabs: [{ name: '전체', viz: rows([1]) }, { name: '전체', viz: rows([3]) }] }
    expect(commonScale([twice, A])).toEqual([{ tabs: [{ max: 100 }, { max: 3 }] }, { tabs: [{ max: 100 }, { max: 10 }, null] }])
  })

  it('AC-12514.2: 탭을 누르면 그 탭의 눈금으로 그린다', () => {
    const widths = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.gw')].map((bar) => bar.style.width)
    const [a] = commonScale([A, B])
    const { container } = render(<Viz viz={A} size="M" ctx={ALL} mode="stats" readOnly={false} scale={a} />)
    expect(widths(container)).toEqual(['50%', '25%'])
    fireEvent.click(screen.getByRole('button', { name: '신환' }))
    expect(widths(container)).toEqual(['25%', '12.5%'])
    cleanup()
    const plain = render(<Viz viz={A} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(widths(plain.container)).toEqual(['100%', '50%'])
  })
})

describe('AC-12514.6: 좁은 카드(의원 비교)의 아래 이름표 — 겹치지 않게 덜 쓰고 크게 쓴다', () => {
  const DAYS = Array.from({ length: 26 }, (_, i) => (i < 22 ? `11/${i + 5}` : `12/${i - 21}`))
  const YEAR = ['25년 12월', ...Array.from({ length: 11 }, (_, i) => `${i + 1}월`)]
  const PICTURES: [string, VizModel][] = [
    ['날 막대', { kind: 'bars', labels: DAYS, values: DAYS.map((_, i) => 100 + i), unit: '건', partialLast: false }],
    ['12달 막대', { kind: 'bars', labels: YEAR, values: YEAR.map((_, i) => 100 + i), unit: '건', partialLast: false }],
    ['12달 선', { kind: 'lines', labels: YEAR, series: [{ name: '신환', values: YEAR.map((_, i) => 100 + i) }], unit: '건' }],
    ['날 쌓은 막대', { kind: 'stack', labels: DAYS, series: [{ name: '신환', values: DAYS.map((_, i) => 1 + i) }] }],
  ]
  const narrow = (viz: VizModel) => renderToStaticMarkup(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly narrow />)
  /** 아래 이름표(글 · 왼쪽 · 오른쪽 끝) */
  const names = (text: string) =>
    [...text.matchAll(/<text\b([^>]*\bdata-part="xlabel"[^>]*)>([^<]*)<\/text>/g)].map(([, attrs = '', label = '']) => {
      const x = Number(/ x="([^"]*)"/.exec(attrs)![1])
      const anchor = /text-anchor="([^"]*)"/.exec(attrs)![1]
      const left = anchor === 'start' ? x : anchor === 'end' ? x - labelWidth(label) : x - labelWidth(label) / 2
      return { label, left, right: left + labelWidth(label), attrs }
    })

  it.each(PICTURES)('AC-12514.6: %s — 이웃 이름표가 겹치지 않고, 맨 끝 이름표는 늘 있고, 글자가 크다', (_, viz) => {
    const list = names(narrow(viz))
    const labels = (viz as Of<'bars'>).labels
    expect(list.length).toBeGreaterThan(2)
    expect(list.at(-1)!.label).toBe(labels.at(-1))
    expect(list[0]!.label).toBe(labels[0])
    list.slice(1).forEach((one, i) => expect(one.left - list[i]!.right, `${list[i]!.label} · ${one.label}`).toBeGreaterThanOrEqual(8))
    for (const one of list) expect(one.attrs).toContain(`font-size:${NARROW_LABEL}px`)
  })

  it('AC-12514.6: 탭 그림 안의 그림에도 이어진다', () => {
    const viz: VizModel = { kind: 'tabs', tabs: [{ name: '날', viz: PICTURES[0]![1] }] }
    expect(names(narrow(viz)).map((one) => one.label)).toEqual(names(narrow(PICTURES[0]![1])).map((one) => one.label))
  })

  it('AC-12514.6: 이름표가 몇 안 되면 모두 쓰고, 빈 이름표는 자리를 차지하지 않는다', () => {
    expect([...roomyLabels([[0, 40], [60, 100], [120, 160]])]).toEqual([0, 1, 2])
    expect([...roomyLabels([[0, 40], null, [50, 90], [60, 100]])]).toEqual([0, 3])
    expect([...roomyLabels([null, null])]).toEqual([])
    expect([...roomyLabels([[0, 40], [10, 50]])]).toEqual([1])
  })

  it.each(PICTURES)('AC-12514.3: %s — narrow를 주지 않으면(통계 탭 · 보고 · 받는 HTML) 지금 그림과 한 글자도 같다', (_, viz) => {
    expect(renderToStaticMarkup(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly narrow={false} />)).toBe(renderToStaticMarkup(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly />))
  })
})
