// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, GroupChart, ItemSize, Viz as VizModel } from '@/types/statsBoard'
import { Viz } from './Viz'

// 카드 그림 하나(stats-board TASK-6, design.md §1 Viz · §8 'Viz 그림 높이'): Viz 종류 열여섯을 한 곳에서 그린다.
// 지어낸 모델(끝나지 않는 수 · null · 빈 줄 · 0 포함)로 모든 종류 × 크기 셋을 그려 NaN · undefined · Infinity 글자가 없음을 본다(AC-10004.7).
// 집계 중 마지막 칸은 빗금 + 흐리게(AC-10003.4), 움직임 클래스(.gb · .gw · .gl · .gf)는 붙여만 둔다(CSS는 TASK-20)

vi.mock('../custom', () => ({
  CUSTOM: {
    'c85:goal': ({ data, mode, readOnly }: { data: unknown; mode: string; readOnly: boolean }) => (
      <p data-testid="custom-part">
        {String((data as { n: number }).n)} {mode} {readOnly ? '읽기' : '쓰기'}
      </p>
    ),
  },
}))

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const SIZES: ItemSize[] = ['S', 'M', 'L']
const BAD = /NaN|undefined|Infinity/
const NAN = Number.NaN
const INF = Number.POSITIVE_INFINITY

const FALLBACK = { head: ['목표', '채움'], rows: [['내원', '82.1%']], lefts: [0] }

// 종류마다 보통 값 · 끝나지 않는 수와 null이 섞인 값 · 빈 값
const SAMPLES: Record<VizModel['kind'], VizModel[]> = {
  spark: [
    { kind: 'spark', values: [3, 5, 4, 8, 6], partialLast: true },
    { kind: 'spark', values: [NAN, null, 2, INF, 4], partialLast: false },
    { kind: 'spark', values: [], partialLast: false },
    { kind: 'spark', values: [7], partialLast: true },
    { kind: 'spark', values: [0, 0, 0], partialLast: false },
  ],
  bars: [
    { kind: 'bars', labels: ['1월', '2월', '3월'], values: [120, 140, 30], unit: '건', partialLast: true },
    { kind: 'bars', labels: ['가', '나', '다', '라'], values: [NAN, null, INF, -3], unit: '%', partialLast: false, color: 'st-f90' },
    { kind: 'bars', labels: [], values: [], unit: '', partialLast: false },
    { kind: 'bars', labels: Array.from({ length: 31 }, (_, i) => `${i + 1}`), values: Array.from({ length: 31 }, (_, i) => i * 1000), unit: '만원', partialLast: false, color: '없는 색' },
    { kind: 'bars', labels: ['가'], values: [0], unit: '명', partialLast: false },
    // 비교할 쪽과 나란히(stats-compare): 보통 · 끝나지 않는 수와 길이가 다른 값 · 칸 하나 · 칸 많음
    { kind: 'bars', labels: ['월', '화', '수'], values: [12, null, 20], unit: '명', partialLast: true, prev: { name: '10/19 주', nowName: '11/30 주', values: [10, 8, null] } },
    { kind: 'bars', labels: ['월', '화'], values: [NAN, -3], unit: '만원', partialLast: false, prev: { name: '10월', nowName: '11월', values: [INF, NAN, 0, -7] } },
    { kind: 'bars', labels: [''], values: [0], unit: '건', partialLast: false, prev: { name: '12/4 (금)', nowName: '12/11 (금)', values: [0] } },
    { kind: 'bars', labels: Array.from({ length: 24 }, (_, i) => `${i}시`), values: Array.from({ length: 24 }, (_, i) => i), unit: '건', partialLast: false, prev: { name: '10월', nowName: '11월', values: [] } },
  ],
  hbars: [
    { kind: 'hbars', rows: [{ label: '물리치료만', value: 34.4, text: '34.4%' }, { label: '주사', value: 21.2, text: '21.2%', max: 40 }] },
    { kind: 'hbars', rows: [{ label: '가', value: NAN, text: '–' }, { label: '나', value: INF, text: '–', max: 0 }] },
    { kind: 'hbars', rows: [] },
    { kind: 'hbars', keepNames: true, rows: [{ label: '황보다온누리', value: NAN, text: '–' }, { label: '김하늘', value: 41, text: '41명 · 28.4%', max: INF }] },
    { kind: 'hbars', pairNames: ['10월', '11월'], rows: [{ label: '도수치료', value: 60, text: '60건', prev: { value: 80, text: '80건' } }, { label: '주사', value: NAN, text: '–', prev: null }, { label: '충격파', value: 0, text: '0건', prev: { value: INF, text: '–' } }] },
    { kind: 'hbars', keepNames: true, pairNames: ['10월', '11월'], rows: [{ label: '황보다온누리', value: 30, text: '30.0%', max: 100 }] },
    { kind: 'hbars', pairNames: ['10월', '11월'], rows: [] },
  ],
  lines: [
    { kind: 'lines', labels: ['1월', '2월', '3월'], series: [{ name: '도수', values: [6.2, 6.8, 7.1] }, { name: '주사', values: [9.8, null, 12.4] }], unit: '원' },
    { kind: 'lines', labels: ['1월', '2월'], series: [{ name: '가', values: [NAN, INF] }], unit: '%' },
    { kind: 'lines', labels: [], series: [], unit: '' },
    { kind: 'lines', labels: ['1월'], series: [{ name: '가', values: [5] }], unit: '건' },
    { kind: 'lines', labels: ['1월', '2월', '3월'], series: [{ name: '가', values: [0, 0, 0] }, { name: '나', values: [-2, 4, 1] }], unit: '' },
  ],
  stack: [
    { kind: 'stack', labels: ['12/1', '12/2'], series: [{ name: '신환', values: [12, 9] }, { name: '재진', values: [80, 76] }] },
    { kind: 'stack', labels: ['12/1', '12/2'], series: [{ name: '신환', values: [NAN, INF] }, { name: '재진', values: [-1, 0] }] },
    { kind: 'stack', labels: [], series: [] },
    { kind: 'stack', labels: ['월', '화'], series: [{ name: '신환', values: [12, 9] }, { name: '재진', values: [80, 76] }], prev: { name: '10/19 주', values: [88, null] } },
    { kind: 'stack', labels: ['월', '화'], series: [{ name: '신환', values: [NAN, -1] }], prev: { name: '10/19 주', values: [INF, NAN, -4] } },
  ],
  pair: [
    { kind: 'pair', rows: [{ name: '2025년 12/11 (목)', value: 26, text: '26명' }, { name: '12/11 (금)', value: 31, text: '31명' }] },
    { kind: 'pair', rows: [{ name: '12/5 (토)', value: null, text: '–' }, { name: '12/11 (금)', value: 31, text: '31명' }] },
    { kind: 'pair', rows: [{ name: '10월', value: NAN, text: '–' }, { name: '11월', value: INF, text: '–' }] },
    { kind: 'pair', rows: [{ name: '10월', value: 0, text: '0명' }, { name: '11월', value: -2, text: '−2명' }] },
    { kind: 'pair', wide: true, legend: ['신환', '90일초진', '재진'], rows: [{ name: '12/4 (금)', value: 40, text: '40건' }, { name: '12/11 (금)', value: 50, text: '50건', parts: [5, 0, 45] }] },
    { kind: 'pair', wide: true, rows: [{ name: '12/4 (금)', value: null, text: '–' }, { name: '12/11 (금)', value: NAN, text: '–', parts: [NAN, -1, INF] }] },
    { kind: 'pair', rows: [] },
  ],
  donut: [
    { kind: 'donut', parts: [{ name: '공단부담', value: 4610 }, { name: '본인부담', value: 2960 }, { name: '비급여', value: 4710 }] },
    { kind: 'donut', parts: [{ name: '가', value: NAN }, { name: '나', value: INF }, { name: '다', value: -5 }] },
    { kind: 'donut', parts: [] },
    { kind: 'donut', parts: [{ name: '가', value: 0 }] },
  ],
  heat: [
    { kind: 'heat', rows: ['월', '화'], cols: ['9시', '10시'], cells: [[12, 30.5], [0, null]], unit: '건' },
    { kind: 'heat', rows: ['월', '화'], cols: ['9시'], cells: [[NAN], [INF]], unit: '%' },
    { kind: 'heat', rows: [], cols: [], cells: [], unit: '' },
    { kind: 'heat', rows: ['월'], cols: ['9시', '10시', '11시'], cells: [[1]], unit: '명' },
    { kind: 'heat', rows: ['김하늘', '황보다온누리'], cols: ['9시', '10시'], cells: [[3.47, NAN], [null, INF]], unit: '건', docRows: true },
  ],
  table: [
    { kind: 'table', table: { head: ['종류', '예약'], rows: [['도수', '412건'], ['주사', 318]], lefts: [0] }, sortable: true, expandable: false, clickRows: false },
    { kind: 'table', table: { head: ['가', '나'], rows: [['x', NAN], ['y', INF]], lefts: [0] }, sortable: true, expandable: true, clickRows: true },
    { kind: 'table', table: { head: [], rows: [], lefts: [] }, sortable: false, expandable: false, clickRows: false },
  ],
  progress: [
    { kind: 'progress', rows: [{ label: '내원', value: 2310, goal: 2600, unit: '건' }, { label: '매출', value: 12340, goal: 12000, unit: '만원' }] },
    { kind: 'progress', rows: [{ label: '가', value: NAN, goal: 0, unit: '%' }, { label: '나', value: 3, goal: INF, unit: '명' }] },
    { kind: 'progress', rows: [] },
  ],
  waterfall: [
    { kind: 'waterfall', steps: [{ label: '10월', value: 11800 }, { label: '내원', value: 420 }, { label: '구성', value: -80 }, { label: '건당', value: 200 }, { label: '11월', value: 12340 }] },
    { kind: 'waterfall', steps: [{ label: '가', value: NAN }, { label: '나', value: INF }, { label: '다', value: -3 }] },
    { kind: 'waterfall', steps: [] },
    { kind: 'waterfall', steps: [{ label: '가', value: 5 }] },
    { kind: 'waterfall', steps: [{ label: '가', value: 0 }, { label: '나', value: 0 }] },
  ],
  stat4: [
    {
      kind: 'stat4',
      cells: [
        { label: '도수', num: { value: 412, unit: '건', digits: 0 }, delta: { abs: 50, pct: 13.8, unit: '건', rate: false, better: 'up' } },
        { label: '1회 비율', num: { value: 18.27, unit: '%', digits: 1 }, delta: { abs: -1.2, pct: null, unit: '%', rate: true, better: 'down' } },
      ],
    },
    { kind: 'stat4', cells: [{ label: '가', num: { value: NAN, unit: '명', digits: 0 }, delta: { abs: INF, pct: NAN, unit: '명', rate: false, better: 'up' } }] },
    { kind: 'stat4', cells: [] },
  ],
  list: [
    { kind: 'list', rows: [{ dir: 'up', text: '도수치료 신환이 늘었어요', pct: 14.1 }, { dir: 'down', text: '체외충격파가 줄었어요', pct: -11.37 }], foot: '10% 넘게 달라진 것만' },
    { kind: 'list', rows: [{ dir: 'up', text: '가', pct: NAN }, { dir: 'down', text: '나', pct: INF }], foot: '' },
    { kind: 'list', rows: [], foot: '' },
  ],
  tabs: [
    {
      kind: 'tabs',
      tabs: [
        { name: '전체', viz: { kind: 'hbars', rows: [{ label: '40대', value: 24.6, text: '24.6%' }] } },
        { name: '신환', viz: { kind: 'hbars', rows: [{ label: '30대', value: 18.2, text: '18.2%' }] } },
      ],
    },
    { kind: 'tabs', tabs: [] },
    { kind: 'tabs', tabs: [{ name: '가', viz: { kind: 'bars', labels: ['a'], values: [NAN], unit: '건', partialLast: true } }] },
  ],
  custom: [
    { kind: 'custom', key: 'c85:goal', data: { n: 3 }, fallback: FALLBACK },
    { kind: 'custom', key: '없는 부품', data: null, fallback: FALLBACK },
  ],
  sentences: [
    { kind: 'sentences', rows: [{ text: '내원이 10건 늘었어요.', tone: 'good', sub: null }, { text: '한 번에 낸 돈은 그대로예요.', tone: null, sub: '작은 글' }] },
    { kind: 'sentences', rows: [] },
  ],
}

describe('AC-10004.7: 모든 Viz 종류 × 크기 셋에 NaN · undefined · Infinity 글자가 없다', () => {
  it('AC-10004.7 · AC-10035.1 · AC-12609.1: 종류 열여섯(문장 sentences · 두 줄 막대 pair 포함)이 모두 시험 자료에 있다', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(['bars', 'custom', 'donut', 'hbars', 'heat', 'lines', 'list', 'pair', 'progress', 'sentences', 'spark', 'stack', 'stat4', 'table', 'tabs', 'waterfall'])
  })

  for (const [kind, samples] of Object.entries(SAMPLES)) {
    it(`AC-10004.7: ${kind}`, () => {
      for (const viz of samples) {
        for (const size of SIZES) {
          for (const mode of ['stats', 'report'] as const) {
            const { container } = render(<Viz viz={viz} size={size} ctx={ALL} mode={mode} readOnly={false} />)
            expect(container.innerHTML, `${kind} ${size} ${mode} ${JSON.stringify(viz)}`).not.toMatch(BAD)
            cleanup()
          }
        }
      }
    }, 30_000)
  }
})

describe('AC-10004.1: 그림 높이 — 작은 카드 48px · 중간 카드 220px 안', () => {
  it('AC-10004.1: 작은 카드의 작은 선 · 막대는 높이 48px이다', () => {
    for (const viz of [SAMPLES.spark[0]!, SAMPLES.bars[0]!]) {
      const { container } = render(<Viz viz={viz} size="S" ctx={ALL} mode="stats" readOnly={false} />)
      expect(container.querySelector('svg')!.getAttribute('height'), viz.kind).toBe('48')
      cleanup()
    }
  })

  it('AC-10004.1: 중간 카드의 그래프 높이는 220px 안이다', () => {
    for (const viz of [SAMPLES.bars[0]!, SAMPLES.lines[0]!, SAMPLES.stack[0]!, SAMPLES.waterfall[0]!, SAMPLES.spark[0]!]) {
      const { container } = render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
      const svg = container.querySelector('svg:not([width="0"])')!
      const height = Number(svg.getAttribute('height'))
      expect(height, viz.kind).toBeGreaterThan(0)
      expect(height, viz.kind).toBeLessThanOrEqual(220)
      cleanup()
    }
  })
})

describe('AC-10003.4: 집계 중인 마지막 칸은 빗금 · 흐리게', () => {
  it('AC-10003.4: 막대의 마지막 칸만 빗금 무늬(같은 그림 안 pattern)로 칠하고 흐리게 한다', () => {
    const { container } = render(<Viz viz={SAMPLES.bars[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const bars = [...container.querySelectorAll('rect.gb')]
    expect(bars).toHaveLength(3)
    const last = bars[2]!
    expect(last.getAttribute('data-partial')).toBe('true')
    const fill = last.getAttribute('fill')!
    expect(fill).toMatch(/^url\(#.+\)$/)
    const id = fill.slice(5, -1)
    expect(container.querySelector(`pattern[id="${id}"]`)).not.toBeNull()
    expect(Number(last.getAttribute('opacity'))).toBeLessThan(1)
    for (const bar of bars.slice(0, 2)) {
      expect(bar.getAttribute('data-partial')).toBeNull()
      expect(bar.getAttribute('fill')).toBe('currentColor')
    }
  })

  it('AC-10003.4: 집계 중이 아니면 빗금이 없다', () => {
    const { container } = render(<Viz viz={{ ...SAMPLES.bars[0]!, partialLast: false } as VizModel} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.querySelector('[data-partial]')).toBeNull()
  })

  it('AC-10003.4: 작은 선의 집계 중 마지막 칸은 점선으로 따로 그린다', () => {
    const { container } = render(<Viz viz={SAMPLES.spark[0]!} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    const dashed = container.querySelector('path[data-partial="true"]')
    expect(dashed).not.toBeNull()
    expect(dashed!.getAttribute('stroke-dasharray')).toBeTruthy()
  })
})

describe('TASK-6 그림: 움직임 클래스 · 글자', () => {
  it('AC-10004.1: 막대 .gb · 가로 막대 .gw · 선 .gl(pathLength 1) · 칸 .gf를 붙인다', () => {
    const bars = render(<Viz viz={SAMPLES.bars[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(bars.container.querySelectorAll('.gb').length).toBe(3)
    cleanup()
    const hbars = render(<Viz viz={SAMPLES.hbars[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(hbars.container.querySelectorAll('.gw').length).toBe(2)
    cleanup()
    const lines = render(<Viz viz={SAMPLES.lines[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const paths = [...lines.container.querySelectorAll('path.gl')]
    expect(paths.length).toBeGreaterThanOrEqual(2)
    for (const path of paths) expect(path.getAttribute('pathLength')).toBe('1')
    cleanup()
    const heat = render(<Viz viz={SAMPLES.heat[0]!} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect(heat.container.querySelectorAll('td.gf').length).toBe(3)
    cleanup()
    const donut = render(<Viz viz={SAMPLES.donut[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(donut.container.querySelectorAll('circle.gf').length).toBe(3)
  })

  it('AC-12609.1 · AC-12609.2: 비교할 쪽이 든 그림도 svg는 꾸밈이고 색은 토큰 클래스 + currentColor다(16진수 색 없음)', () => {
    const paired = [...SAMPLES.pair.slice(0, 1), ...[SAMPLES.bars, SAMPLES.stack, SAMPLES.hbars].flat().filter((viz) => 'prev' in viz || 'pairNames' in viz)]
    expect(paired).toHaveLength(10)
    for (const viz of paired) {
      const { container } = render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
      for (const svg of container.querySelectorAll('svg')) expect(svg.getAttribute('aria-hidden'), viz.kind).toBe('true')
      expect(container.innerHTML, viz.kind).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      if (viz.kind !== 'hbars' || viz.rows.length > 0) expect(container.innerHTML, JSON.stringify(viz)).toContain('chart-prev')
      cleanup()
    }
  })

  it('AC-10004.1: 그림 svg는 꾸밈(aria-hidden)이고 색은 토큰 클래스 + currentColor다(16진수 색 없음)', () => {
    for (const viz of [SAMPLES.bars[0]!, SAMPLES.lines[0]!, SAMPLES.spark[0]!, SAMPLES.stack[0]!, SAMPLES.donut[0]!, SAMPLES.waterfall[0]!]) {
      const { container } = render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
      for (const svg of container.querySelectorAll('svg')) expect(svg.getAttribute('aria-hidden'), viz.kind).toBe('true')
      expect(container.innerHTML, viz.kind).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      cleanup()
    }
  })

  it('AC-10004.3: 여러 줄 선 · 쌓은 막대는 이름표(범례)가 있다', () => {
    render(<Viz viz={SAMPLES.lines[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(screen.getByText('도수')).toBeTruthy()
    expect(screen.getByText('주사')).toBeTruthy()
    cleanup()
    render(<Viz viz={SAMPLES.stack[0]!} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect(screen.getByText('신환')).toBeTruthy()
    expect(screen.getByText('재진')).toBeTruthy()
  })

  it('AC-10004.3 · AC-10034.6: 네 칸 숫자는 이름 · 숫자 · 변화 한 모양이고, 비율 변화는 %p 없이 ▼ 앞%→이번%다', () => {
    const { container } = render(<Viz viz={SAMPLES.stat4[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.textContent).toContain('도수')
    expect(container.textContent).toContain('412건')
    expect(container.textContent).toContain('▲ 50건 +13.8%')
    expect(container.textContent).toContain('18.2%')
    // 그 칸 값 18.27%, 변화 −1.2 → 앞 = 18.27 − (−1.2) = 19.47 → 19.4%, 이번 18.2%(둘 다 소수 첫째 자리 아래 버림)
    const rate = (SAMPLES.stat4[0] as Extract<VizModel, { kind: 'stat4' }>).cells[1]!
    const cut = (x: number) => (Math.trunc(x * 10) / 10).toFixed(1)
    const expected = `▼ ${cut(rate.num.value - rate.delta!.abs)}%→${cut(rate.num.value)}%`
    expect(expected).toBe('▼ 19.4%→18.2%')
    expect(container.textContent).toContain(expected)
    expect(container.textContent).not.toContain('%p')
  })

  it('AC-10004.3: 목록은 ▲/▼ · 글 · 비율이고 아래 한 줄이 있다', () => {
    const { container } = render(<Viz viz={SAMPLES.list[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.textContent).toContain('도수치료 신환이 늘었어요')
    expect(container.textContent).toContain('+14.1%')
    expect(container.textContent).toContain('−11.3%')
    expect(container.textContent).toContain('10% 넘게 달라진 것만')
  })

  it('AC-10004.1: 네 칸 숫자는 좁으면 한 줄에 한 칸으로 내려 숫자 · 원 · 변화가 옆 칸에 잘리지 않는다(두 칸 고정 격자 아님)', () => {
    const { container } = render(<Viz viz={SAMPLES.stat4[0]!} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    const box = container.querySelector('.cnt')!.closest('b')!.parentElement!.parentElement!
    const tokens = (el: Element) => el.className.split(/\s+/)
    // 칸은 글 폭만큼(늘 수 있음) · 적어도 반 칸, 둘이 안 들어가면 줄을 바꾼다
    expect(tokens(box)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-3']))
    expect(tokens(box)).not.toContain('grid-cols-2')
    const cells = [...box.children]
    expect(cells.length).toBe(2)
    for (const cell of cells) expect(tokens(cell)).toEqual(expect.arrayContaining(['min-w-[calc(50%_-_6px)]', 'flex-[1_1_auto]']))
    // 칸 하나보다 긴 숫자는 칸 안에서 줄을 바꾼다(밖으로 넘쳐 옆 칸 밑에 숨지 않음)
    expect(tokens(cells[0]!.querySelector('b')!)).toContain('[overflow-wrap:anywhere]')
  })

  it('AC-10004.3: 목록에서 버려서 0인 변화는 화살표 없이 – 0이다(+0.0% ▲를 쓰지 않는다)', () => {
    const flat: VizModel = { kind: 'list', rows: [{ dir: 'up', text: '신환 52명', pct: 0 }, { dir: 'flat', text: '주사 78건', pct: 0.04 }, { dir: 'down', text: '도수 10건', pct: -0.05 }], foot: '' }
    const { container } = render(<Viz viz={flat} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.textContent).not.toMatch(/[▲▼]/)
    expect(container.textContent).not.toContain('0.0%')
    expect(container.textContent).not.toContain('늘어남')
    expect(container.textContent).not.toContain('줄어듦')
    expect([...container.querySelectorAll('em')].map((em) => em.textContent)).toEqual(['– 0', '– 0', '– 0'])
  })

  it('AC-10004.3: 목록에서 앞 값이 0이라 비율이 없으면(null) 화살표 + –다', () => {
    const fresh: VizModel = { kind: 'list', rows: [{ dir: 'up', text: '도수치료 5건', pct: null }], foot: '' }
    const { container } = render(<Viz viz={fresh} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.textContent).toContain('▲')
    expect(container.querySelector('em')?.textContent).toBe('–')
  })

  it('AC-10004.1: 비율 칸 그림(unit %)은 칸 글이 늘 소수 첫째 자리다("29"와 "16.6"이 섞이지 않게 — 29.0 · 16.6), 건수 칸 그림은 그대로', () => {
    const rate: VizModel = { kind: 'heat', rows: ['물리치료', '도수치료'], cols: ['주사', '초음파'], cells: [[29, 16.68], [5, null]], unit: '%' }
    const { container } = render(<Viz viz={rate} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect([...container.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['29.0', '16.6', '5.0', '–'])
    cleanup()
    const count: VizModel = { kind: 'heat', rows: ['월'], cols: ['9', '10'], cells: [[2, 0]], unit: '명' }
    const counted = render(<Viz viz={count} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect([...counted.container.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['2', '0'])
  })

  it('AC-10004.1: 가로 막대 이름은 자르지 않고(…) 낱말 단위로 줄을 바꾼다(치료 넘어감 흐름 "도수치료 → 체외충격파")', () => {
    const long: VizModel = { kind: 'hbars', rows: [{ label: '도수치료 → 체외충격파', value: 4, text: '4명' }] }
    const { container } = render(<Viz viz={long} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const label = [...container.querySelectorAll('span')].find((el) => el.textContent === '도수치료 → 체외충격파')!
    expect(label.className).not.toContain('truncate')
    expect(label.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'break-keep']))
  })

  it('AC-10004.1: 목표 막대는 채운 값 / 목표 · 채운 몫이고 목표가 0이면 몫이 –다', () => {
    const { container } = render(<Viz viz={SAMPLES.progress[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.textContent).toContain('2,310건 / 2,600건')
    expect(container.textContent).toContain('88.8%')
    expect(container.textContent).toContain('1억 2,340만원 / 1억 2,000만원')
    cleanup()
    const zero = render(<Viz viz={SAMPLES.progress[1]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(zero.container.textContent).toContain('–')
  })

  it('AC-10004.1: 칸 그림(heat)은 값이 없으면 –이고 큰 값일수록 진한 단계다', () => {
    const { container } = render(<Viz viz={SAMPLES.heat[0]!} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    const cells = [...container.querySelectorAll('tbody td')]
    expect(cells.map((td) => td.textContent)).toEqual(['12', '30.5', '0', '–'])
    expect(cells[1]!.className).toContain('bg-st-h5')
    expect(cells[2]!.className).toContain('bg-st-h0')
  })
})

describe('TASK-6 그림: 카드 안 탭 · 특수 부품', () => {
  it('AC-10004.1: 카드 안 탭(전체 | 신환)은 단추로 고르고 고른 탭 그림만 보인다', () => {
    render(<Viz viz={SAMPLES.tabs[0]!} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    const all = screen.getByRole('button', { name: '전체' })
    expect(all.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('40대')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '신환' }))
    expect(screen.getByRole('button', { name: '신환' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText('40대')).toBeNull()
    expect(screen.getByText('30대')).toBeTruthy()
  })

  it('TASK-6: custom 그림은 CUSTOM[key] 부품에 자료 · 모드 · 읽기 전용을 넘겨 그린다', () => {
    render(<Viz viz={SAMPLES.custom[0]!} size="M" ctx={ALL} mode="stats" readOnly />)
    expect(screen.getByTestId('custom-part').textContent).toBe('3 stats 읽기')
  })

  it('TASK-6: 부품이 없거나 받는 HTML(report)이면 fallback 표를 그린다', () => {
    const missing = render(<Viz viz={SAMPLES.custom[1]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(missing.container.textContent).toContain('82.1%')
    expect(missing.container.querySelector('table')).not.toBeNull()
    cleanup()
    const report = render(<Viz viz={SAMPLES.custom[0]!} size="M" ctx={ALL} mode="report" readOnly={false} />)
    expect(report.queryByTestId('custom-part')).toBeNull()
    expect(report.container.textContent).toContain('82.1%')
  })

  it('AC-10005.2: 표 그림은 줄 누르기를 onRow로 넘긴다', () => {
    const onRow = vi.fn()
    const viz: VizModel = { kind: 'table', table: { head: ['처방', '환자'], rows: [['도수', 3]], lefts: [0], rowKeys: ['tDS'] }, sortable: true, expandable: true, clickRows: true }
    const { container } = render(<Viz viz={viz} size="L" ctx={ALL} mode="stats" readOnly={false} onRow={onRow} />)
    fireEvent.click(container.querySelector('tbody tr')!)
    expect(onRow).toHaveBeenCalledWith('tDS')
  })
})

// ── 42 표 그림의 묶음 그래프(stats-restore TASK-11 ①): Viz가 표에 charts · mode를 넘긴다 ─────────
describe('AC-17705.1: 표 그림 charts를 통계 탭(stats)에서만 그래프로 연다', () => {
  // 지어낸 묶음 둘(주사 줄은 그래프 자료 없음) · 사흘 칸
  const chart = (counts: number[]): GroupChart => ({
    grain: 'day',
    cells: counts.map((count, i) => ({ label: `11/${i + 1}`, long: `11월 ${i + 1}일`, newCount: 1, returning: count - 1, patients: 40, before: count, partial: false })),
    openDays: 3,
    name: '11월',
    prevName: '10월',
  })
  const GROUPS: VizModel = {
    kind: 'table',
    table: {
      head: ['치료 묶음', '신환 (명)', '재진 (건)', '전체 내원 중', '10월보다'],
      rows: [
        ['물리치료', '9명', '120건', '53.9%', '▼ −6.4%'],
        ['도수치료', '41명', '271건', '13.8%', '▲ +6.8%'],
        ['주사', '58명', '392건', '19.9%', '▼ −4.0%'],
      ],
      lefts: [0],
      rowKeys: ['tPT', 'tDS', 'tIJ'],
    },
    sortable: true,
    expandable: false,
    clickRows: false,
    charts: { tPT: chart([40, 42, 44]), tDS: chart([10, 12, 14]) },
  }
  const FOOT = '줄을 누르면 그 묶음 그래프가 열려요 · 맨 위 칸 이름을 누르면 큰 차례로 줄 세워요'
  const firsts = (container: HTMLElement) => [...container.querySelector('table')!.tBodies[0]!.rows].map((tr) => tr.querySelector('td')?.textContent)
  const rowOf = (name: string) => screen.getAllByRole('row').find((tr) => tr.querySelector('td')?.textContent?.replace(/^[▸▾]/, '') === name)!

  it('AC-17705.1: stats 모드면 그래프 자료가 있는 줄마다 ▸ · 표 아래 안내 글이고, 줄을 누르면 ▾ + 그 줄 그래프가 열린다', () => {
    const { container } = render(<Viz viz={GROUPS} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect(firsts(container)).toEqual(['▸물리치료', '▸도수치료', '주사'])
    expect(screen.getByText(FOOT)).toBeTruthy()
    expect(screen.queryAllByRole('region')).toHaveLength(0)
    fireEvent.click(rowOf('도수치료'))
    expect(rowOf('도수치료').querySelector('td')?.textContent).toBe('▾도수치료')
    expect(screen.getAllByRole('region').map((el) => el.getAttribute('aria-label'))).toEqual(['도수치료 그래프'])
    fireEvent.click(rowOf('도수치료'))
    expect(screen.queryAllByRole('region')).toHaveLength(0)
  })

  it('AC-17705.1: 카드 안 탭의 표 그림도 같은 모드로 그래프를 연다', () => {
    const viz: VizModel = { kind: 'tabs', tabs: [{ name: '묶음', viz: GROUPS }] }
    const { container } = render(<Viz viz={viz} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect(firsts(container)).toEqual(['▸물리치료', '▸도수치료', '주사'])
    fireEvent.click(rowOf('물리치료'))
    expect(screen.getAllByRole('region').map((el) => el.getAttribute('aria-label'))).toEqual(['물리치료 그래프'])
  })

  it('AC-17705.1 · AC-17705.4: 보고 미리 보기(preview) · 받는 HTML(report)은 ▸ · 그래프 · 새 아래 글 없이 표만 그린다', () => {
    for (const mode of ['preview', 'report'] as const) {
      const { container, unmount } = render(<Viz viz={GROUPS} size="L" ctx={ALL} mode={mode} readOnly />)
      expect(firsts(container), mode).toEqual(['물리치료', '도수치료', '주사'])
      expect(screen.queryByText(FOOT)).toBeNull()
      fireEvent.click(rowOf('도수치료'))
      expect(screen.queryAllByRole('region')).toHaveLength(0)
      unmount()
    }
    const html = renderToStaticMarkup(<Viz viz={GROUPS} size="L" ctx={ALL} mode="report" readOnly />)
    expect(html).not.toContain('▸')
    expect(html).not.toContain('그래프')
  })
})

// ── 매출 증감 원인 나누기(카드 7): 가운데 줄 기준 가로 막대(REQ-10029, design.md §14) ─────────

// 앞 · 이번 매출(처음 · 끝 단계)은 막대로 그리지 않는다. 세 값의 합 = 84,567,001원
const CAUSES: VizModel = {
  kind: 'waterfall',
  steps: [
    { label: '10월', value: 500_000_000 },
    { label: '환자 수', value: -35_429_999 },
    { label: '건당 진료비', value: 120_005_300 },
    { label: '치료 구성', value: -8_300 },
    { label: '11월', value: 584_567_001 },
  ],
}
const causesOf = (moves: number[]): VizModel => ({
  kind: 'waterfall',
  steps: [{ label: '앞', value: 1 }, ...moves.map((value, i) => ({ label: ['환자 수', '건당 진료비', '치료 구성'][i] ?? `칸${i}`, value })), { label: '이번', value: 2 }],
})
const classOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
const num = (el: Element, name: string) => Number(el.getAttribute(name))
/** 가운데 세로 줄의 x */
function midOf(container: HTMLElement): number {
  const mid = [...container.querySelectorAll('line')].filter((line) => line.getAttribute('x1') === line.getAttribute('x2'))
  expect(mid).toHaveLength(1)
  return num(mid[0]!, 'x1')
}
const textsOf = (container: HTMLElement) => [...container.querySelectorAll('text')].map((t) => t.textContent)

describe('REQ-10029 매출 증감 원인 나누기: 가운데 줄 기준 가로 막대', () => {
  it('AC-10029.1: 네 줄(환자 수 · 건당 진료비 · 치료 구성 · 합계)을 그리고 앞 · 이번 매출은 막대로 그리지 않는다', () => {
    const { container } = render(<Viz viz={CAUSES} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(textsOf(container)).toEqual(['환자 수', '−3,542만 원', '건당 진료비', '+1억 2,000만 원', '치료 구성', '−8,300원', '합계', '+8,456만 원', '◀ 줄어듦', '늘어남 ▶'])
    expect(container.textContent).not.toContain('10월')
    expect(container.textContent).not.toContain('11월')
    expect(container.querySelectorAll('rect')).toHaveLength(4)
    expect(container.querySelectorAll('rect.gb')).toHaveLength(0)
  })

  it('AC-10029.1: 늘어난 값은 가운데 줄 오른쪽(positive) · 줄어든 값은 왼쪽(negative)으로 뻗는다', () => {
    const { container } = render(<Viz viz={CAUSES} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const mid = midOf(container)
    const [patients, per, mix, total] = [...container.querySelectorAll('rect')]
    for (const left of [patients!, mix!]) {
      expect(num(left, 'x') + num(left, 'width')).toBeCloseTo(mid, 0)
      expect(classOf(left)).toContain('text-negative')
      expect(classOf(left)).not.toContain('text-positive')
    }
    for (const right of [per!, total!]) {
      expect(num(right, 'x')).toBeCloseTo(mid, 0)
      expect(classOf(right)).toContain('text-positive')
      expect(classOf(right)).not.toContain('text-negative')
    }
  })

  it('AC-10029.1: 길이는 네 값 가운데 가장 큰 절댓값에 비례하고 0이 아니면 적어도 2px다', () => {
    const { container } = render(<Viz viz={CAUSES} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const [patients, per, mix, total] = [...container.querySelectorAll('rect')].map((rect) => num(rect, 'width'))
    expect(per!).toBeGreaterThan(100)
    expect(patients! / per!).toBeCloseTo(35_429_999 / 120_005_300, 2)
    expect(total! / per!).toBeCloseTo(84_567_001 / 120_005_300, 2)
    expect(mix).toBe(2)
    // 같은 크기면 부호가 달라도 길이가 같다(바닥을 자른 축이 없음, AC-10029.4)
    const even = render(<Viz viz={causesOf([-5_000_000, 5_000_000, 0])} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const widths = [...even.container.querySelectorAll('rect')].map((rect) => num(rect, 'width'))
    expect(widths[0]).toBe(widths[1])
  })

  it('AC-10029.2: 숫자 글은 만 원 위면 억 · 만 표기 + "만 원"(만 원 아래 버림), 아니면 원, 0이면 "0원"이고 막대와 같은 색이다', () => {
    const { container } = render(<Viz viz={causesOf([12_345, -9_999, 0])} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(textsOf(container).slice(0, 8)).toEqual(['환자 수', '+1만 원', '건당 진료비', '−9,999원', '치료 구성', '0원', '합계', '+2,346원'])
    const rects = [...container.querySelectorAll('rect')]
    expect(rects).toHaveLength(3)
    const values = [...container.querySelectorAll('text')].filter((t) => /원$/.test(t.textContent ?? ''))
    expect(classOf(values[0]!)).toContain('text-positive')
    expect(classOf(values[1]!)).toContain('text-negative')
    expect(classOf(values[0]!)).toContain('gf')
    // 맨 아래 방향 글
    expect(container.textContent).toContain('◀ 줄어듦')
    expect(container.textContent).toContain('늘어남 ▶')
    cleanup()
    // 억이 딱 떨어지면 '1억 원'('1억만 원'이 아님)
    const eok = render(<Viz viz={causesOf([100_000_000, 0, 0])} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(textsOf(eok.container)).toContain('+1억 원')
  })

  it('AC-10029.1: 합계 줄은 위에 얇은 줄로 나누고 이름 · 숫자가 굵다(다른 줄은 굵지 않다)', () => {
    const { container } = render(<Viz viz={CAUSES} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const texts = [...container.querySelectorAll('text')]
    const bold = texts.filter((t) => classOf(t).includes('font-semibold')).map((t) => t.textContent)
    expect(bold).toEqual(['합계', '+8,456만 원'])
    const rects = [...container.querySelectorAll('rect')]
    const mixBottom = num(rects[2]!, 'y') + num(rects[2]!, 'height')
    const totalTop = num(rects[3]!, 'y')
    const dividers = [...container.querySelectorAll('line')].filter((line) => line.getAttribute('y1') === line.getAttribute('y2'))
    expect(dividers).toHaveLength(1)
    const y = num(dividers[0]!, 'y1')
    expect(y).toBeGreaterThan(mixBottom)
    expect(y).toBeLessThan(totalTop)
  })

  it('AC-10029.4: 작은 카드는 글자 없이 막대만, NaN · 무한은 0으로, 단계가 3개보다 적으면 그리지 않는다', () => {
    const small = render(<Viz viz={CAUSES} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    expect(small.container.querySelectorAll('text')).toHaveLength(0)
    expect(small.container.querySelectorAll('rect')).toHaveLength(4)
    expect(small.container.querySelector('svg')!.getAttribute('height')).toBe('48')
    cleanup()
    const odd = render(<Viz viz={causesOf([Number.NaN, Number.POSITIVE_INFINITY, -3])} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(textsOf(odd.container).slice(0, 8)).toEqual(['환자 수', '0원', '건당 진료비', '0원', '치료 구성', '−3원', '합계', '−3원'])
    expect(odd.container.innerHTML).not.toMatch(BAD)
    cleanup()
    for (const steps of [[], [{ label: '가', value: 5 }], [{ label: '가', value: 5 }, { label: '나', value: 9 }]]) {
      const none = render(<Viz viz={{ kind: 'waterfall', steps }} size="M" ctx={ALL} mode="stats" readOnly={false} />)
      expect(none.container.innerHTML).toBe('')
      cleanup()
    }
  })

  it('AC-10029.5: 막대(.gw)는 가운데 줄에서 바깥으로 자란다 — 오른쪽 막대는 왼쪽 끝, 왼쪽 막대는 오른쪽 끝 기준(fill-box)', () => {
    const { container } = render(<Viz viz={CAUSES} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const rects = [...container.querySelectorAll('rect')] as SVGRectElement[]
    expect(rects.every((rect) => classOf(rect).includes('gw'))).toBe(true)
    expect(rects.map((rect) => rect.style.getPropertyValue('--i'))).toEqual(['0', '1', '2', '3'])
    for (const rect of rects) expect(rect.style.getPropertyValue('transform-box')).toBe('fill-box')
    expect(rects.map((rect) => rect.style.getPropertyValue('transform-origin'))).toEqual(['100% 50%', '0% 50%', '100% 50%', '0% 50%'])
  })
})

// ── 카드 안 나눠 보기 칸: 줄 넘김 · 칸마다 글(REQ-10030, design.md §15) ─────────

const DROP = (n: number): VizModel => ({ kind: 'hbars', rows: [{ label: '1회', value: 100, text: `${n}명`, max: 100 }] })
const MANY: VizModel = {
  kind: 'tabs',
  tabs: [
    { name: '도수치료', viz: DROP(767), note: '도수치료 신환 767명 · 2회째에 가장 많이 빠져요 (30.0%)' },
    { name: '체외충격파', viz: DROP(412), note: '체외충격파 신환 412명 · 3회째에 가장 많이 빠져요 (21.4%)' },
    { name: 'C-arm', viz: DROP(64), note: 'C-arm 신환 64명 · 2회째에 가장 많이 빠져요 (32.8%)' },
    { name: 'SONO', viz: DROP(51) },
    { name: '냉각치료', viz: DROP(40) },
    { name: '기본PT', viz: DROP(33) },
    { name: 'Block', viz: DROP(20) },
  ],
}

describe('REQ-10030 카드 안 나눠 보기 칸', () => {
  it('AC-10030.1: 칸마다 따로 테두리 단추이고 모자라면 다음 줄로 넘긴다(사이 8px), 칸 이름은 한 줄이다', () => {
    render(<Viz viz={MANY} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['도수치료', '체외충격파', 'C-arm', 'SONO', '냉각치료', '기본PT', 'Block'])
    const row = classOf(buttons[0]!.parentElement!)
    expect(row).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-2']))
    expect(row).not.toContain('inline-flex')
    expect(row).not.toContain('border')
    for (const button of buttons) {
      expect(classOf(button)).toEqual(expect.arrayContaining(['rounded-control', 'border', 'whitespace-nowrap']))
      expect(classOf(button)).not.toContain('border-l')
      expect(classOf(button)).not.toContain('first:border-l-0')
    }
  })

  it('AC-10030.1: 고른 칸은 눌린 모양(accent 바탕 · 글 · 테두리), 나머지는 보통 테두리다', () => {
    render(<Viz viz={MANY} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const at = (name: string) => screen.getByRole('button', { name })
    expect(at('도수치료').getAttribute('aria-pressed')).toBe('true')
    expect(classOf(at('도수치료'))).toEqual(expect.arrayContaining(['bg-accent-soft', 'text-accent', 'border-accent']))
    expect(classOf(at('C-arm'))).toContain('border-line-strong')
    expect(classOf(at('C-arm'))).not.toContain('border-accent')
    fireEvent.click(at('C-arm'))
    expect(at('C-arm').getAttribute('aria-pressed')).toBe('true')
    expect(at('도수치료').getAttribute('aria-pressed')).toBe('false')
    expect(classOf(at('C-arm'))).toEqual(expect.arrayContaining(['bg-accent-soft', 'border-accent']))
    expect(classOf(at('도수치료'))).not.toContain('bg-accent-soft')
  })

  it('AC-10030.2: 고른 칸의 note를 그림 바로 아래 작은 글로 보이고, 칸을 바꾸면 글도 바뀐다(note가 없으면 없다)', () => {
    const { container } = render(<Viz viz={MANY} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const noteOf = () => [...container.querySelectorAll('p')].find((p) => p.textContent?.includes('신환'))
    const first = noteOf()!
    expect(first.textContent).toBe('도수치료 신환 767명 · 2회째에 가장 많이 빠져요 (30.0%)')
    expect(classOf(first)).toEqual(expect.arrayContaining(['mt-3', 'text-small', 'text-st-muted']))
    // 그림(767명 막대) 뒤에 온다
    const chart = screen.getByText('767명')
    expect(chart.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'C-arm' }))
    expect(noteOf()!.textContent).toBe('C-arm 신환 64명 · 2회째에 가장 많이 빠져요 (32.8%)')
    fireEvent.click(screen.getByRole('button', { name: 'SONO' }))
    expect(noteOf()).toBeUndefined()
    expect(screen.getByText('51명')).toBeTruthy()
  })
})

// ── 마우스를 대면 숫자 · 뜻(REQ-10031, design.md §16) ─────────
// 숫자 글 상자: SVG 그림은 <title> 자식, HTML 그림은 title 칸. 낱말 뜻: 범례 · 네 칸 이름 · 가로 막대 이름이 낱말 목록에 있으면 점선 밑줄 + title

const svgTips = (container: HTMLElement) => [...container.querySelectorAll('svg title')].map((t) => t.textContent)
const attrTips = (container: HTMLElement) => [...container.querySelectorAll('[title]')].map((el) => el.getAttribute('title'))
const TERM = ['underline', 'decoration-dotted', 'underline-offset-2', 'cursor-help']
const MEAN = {
  신환: "신환: 비트 접수에 '신환'으로 표시된 내원이에요.",
  재진: '재진: 신환 · 90일초진이 아닌 내원이에요.',
  '90일초진': '90일초진: 예전에 왔던 환자가 90일 넘게 지나 다시 와서 비트 접수에 초진으로 표시된 내원이에요.',
  공단부담: '공단부담: 급여 가운데 건강보험공단이 내는 금액이에요.',
  본인부담: '본인부담: 급여 가운데 환자가 낸 금액이에요.',
  비급여: '비급여: 보험이 안 되는 항목의 금액이에요.',
  '한 번 평균 진료비': '한 번 평균 진료비: 매출을 내원 건수로 나눈 값이에요.',
} as const

describe('REQ-10031 마우스를 대면 숫자', () => {
  it('AC-10031.1: 막대마다 <title> "{label} · {값}"이고 값은 화면 글과 같은 단위 · 모양이다(작은 · 중간 · 큰 카드 모두)', () => {
    const cases: [VizModel, string[]][] = [
      [{ kind: 'bars', labels: ['1월', '2월', '3월'], values: [120, 1234, null], unit: '건', partialLast: true }, ['1월 · 120건', '2월 · 1,234건']],
      [{ kind: 'bars', labels: ['10월', '11월'], values: [12345, 9800], unit: '만원', partialLast: false }, ['10월 · 1억 2,345만원', '11월 · 9,800만원']],
      [{ kind: 'bars', labels: ['가'], values: [23.47], unit: '%', partialLast: false }, ['가 · 23.4%']],
    ]
    for (const [viz, tips] of cases) {
      for (const size of SIZES) {
        const { container } = render(<Viz viz={viz} size={size} ctx={ALL} mode="stats" readOnly={false} />)
        const bars = [...container.querySelectorAll('rect.gb')]
        expect(bars.map((bar) => bar.querySelector('title')?.textContent), `${size} ${JSON.stringify(viz)}`).toEqual(tips)
        expect(svgTips(container)).toEqual(tips)
        cleanup()
      }
    }
  })

  it('AC-10031.1: 쌓은 막대는 x마다 <title> 하나 — 첫 줄 "{label} · 합계 {합}", 둘째 줄 "{name} {값}"을 " · "로 잇는다(천 단위 쉼표)', () => {
    const viz: VizModel = { kind: 'stack', labels: ['12/1', '12/2'], series: [{ name: '신환', values: [12, 9] }, { name: '재진', values: [1080, 0] }] }
    const { container } = render(<Viz viz={viz} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect(svgTips(container)).toEqual(['12/1 · 합계 1,092\n신환 12 · 재진 1,080', '12/2 · 합계 9\n신환 9 · 재진 0'])
    // 글 상자는 그 x의 쌓은 칸을 함께 묶는다
    const titles = [...container.querySelectorAll('svg title')]
    expect(titles.map((t) => t.parentElement!.querySelectorAll('rect.gb').length)).toEqual([2, 1])
  })

  it('AC-10031.1: 여러 줄 선은 x마다 보이지 않는 세로 칸(fill transparent) — 칸 수 = x 수, 첫 줄 "{label}", 다음 줄마다 "{줄 name} {값}"', () => {
    const viz: VizModel = {
      kind: 'lines',
      labels: ['10월', '11월', '12월'],
      series: [{ name: '신환', values: [12.34, 15, 9] }, { name: '재진', values: [null, 40.06, 51.2] }],
      unit: '%',
    }
    for (const size of SIZES) {
      const { container } = render(<Viz viz={viz} size={size} ctx={ALL} mode="stats" readOnly={false} />)
      const cols = [...container.querySelectorAll('rect[fill="transparent"]')]
      expect(cols, size).toHaveLength(3)
      expect(cols.map((col) => col.querySelector('title')?.textContent)).toEqual(['10월\n신환 12.3%\n재진 –', '11월\n신환 15.0%\n재진 40.0%', '12월\n신환 9.0%\n재진 51.2%'])
      expect(svgTips(container)).toHaveLength(3)
      // 칸은 선 위에 놓여 마우스를 받고(선보다 뒤 차례), 빈틈 없이 이어지며 그림 높이를 다 덮는다
      const lastLine = [...container.querySelectorAll('path.gl')].at(-1)!
      for (const col of cols) expect(lastLine.compareDocumentPosition(col) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      const svgHeight = Number(container.querySelector('svg')!.getAttribute('height'))
      for (const [i, col] of cols.entries()) {
        expect(Number(col.getAttribute('width'))).toBeGreaterThan(0)
        expect(Number(col.getAttribute('height'))).toBe(svgHeight)
        const next = cols[i + 1]
        if (next) expect(Number(col.getAttribute('x')) + Number(col.getAttribute('width'))).toBeCloseTo(Number(next.getAttribute('x')), 1)
      }
      cleanup()
    }
  })

  it('AC-10031.1: 여러 줄 선의 x 수는 이름표와 값 가운데 긴 쪽이다(줄 하나여도 칸이 있다)', () => {
    const viz: VizModel = { kind: 'lines', labels: ['1월', '2월'], series: [{ name: '내원', values: [5, 6, 1200] }], unit: '건' }
    const { container } = render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.querySelectorAll('rect[fill="transparent"]')).toHaveLength(3)
    expect(svgTips(container)).toEqual(['1월\n내원 5건', '2월\n내원 6건', '\n내원 1,200건'])
  })

  it('AC-10031.1: 도넛 조각마다 <title> "{name} · {값(천 단위)} · {⌊값 ÷ 합 × 1000⌋ ÷ 10}%"', () => {
    const { container } = render(<Viz viz={SAMPLES.donut[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const slices = [...container.querySelectorAll('circle.gf')]
    // 합 12,280 — 4,610 → 375.4 → 37.5 · 2,960 → 241.0 → 24.1 · 4,710 → 383.5 → 38.3
    expect(slices.map((c) => c.querySelector('title')?.textContent)).toEqual(['공단부담 · 4,610 · 37.5%', '본인부담 · 2,960 · 24.1%', '비급여 · 4,710 · 38.3%'])
  })

  it('AC-10031.1: 칸 그림은 칸마다 title "{row} · {col} · {값}"(빈 칸은 없음), 값은 칸 글 + 단위다', () => {
    const count = render(<Viz viz={SAMPLES.heat[0]!} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect([...count.container.querySelectorAll('tbody td')].map((td) => td.getAttribute('title'))).toEqual(['월 · 9시 · 12건', '월 · 10시 · 30.5건', '화 · 9시 · 0건', '화 · 10시 · 없음'])
    cleanup()
    const rate: VizModel = { kind: 'heat', rows: ['물리치료', '도수치료'], cols: ['주사', '초음파'], cells: [[29, 16.68], [5]], unit: '%' }
    const rated = render(<Viz viz={rate} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect([...rated.container.querySelectorAll('tbody td')].map((td) => td.getAttribute('title'))).toEqual([
      '물리치료 · 주사 · 29.0%',
      '물리치료 · 초음파 · 16.6%',
      '도수치료 · 주사 · 5.0%',
      '도수치료 · 초음파 · 없음',
    ])
  })

  it('AC-10031.1: 목표 막대는 줄마다 title "{label} · {값} / 목표 {goal}"', () => {
    const { container } = render(<Viz viz={SAMPLES.progress[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(attrTips(container)).toEqual(['내원 · 2,310건 / 목표 2,600건', '매출 · 1억 2,340만원 / 목표 1억 2,000만원'])
    // 줄 전체(이름 · 숫자 · 막대)가 글 상자를 받는다
    const row = container.querySelector('[title]')!
    expect(row.querySelector('.gw')).not.toBeNull()
  })

  it('AC-10031.1: 가로 막대는 줄마다 title "{label} · {text}"', () => {
    const { container } = render(<Viz viz={SAMPLES.hbars[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(attrTips(container)).toEqual(['물리치료만 · 34.4%', '주사 · 21.2%'])
    expect(container.querySelector('[title]')!.querySelector('.gw')).not.toBeNull()
  })

  it('AC-10031.1 · AC-10031.3: 작은 선 · 네 칸 숫자 · 목록 · 표 · 문장(카드 7) · 매출 증감 원인에는 숫자 글 상자가 없다', () => {
    const plain: VizModel[] = [SAMPLES.spark[0]!, SAMPLES.stat4[0]!, SAMPLES.list[0]!, SAMPLES.table[0]!, SAMPLES.sentences[0]!, SAMPLES.waterfall[0]!, CAUSES]
    for (const viz of plain) {
      for (const size of SIZES) {
        const { container } = render(<Viz viz={viz} size={size} ctx={ALL} mode="stats" readOnly={false} />)
        expect(container.querySelectorAll('title, [title]'), `${viz.kind} ${size}`).toHaveLength(0)
        cleanup()
      }
    }
  })

  it('AC-10031.1: 받은 HTML(서버 그리기 글)에도 같은 <title> 글이 있다', () => {
    const html = renderToStaticMarkup(<Viz viz={SAMPLES.bars[0]!} size="M" ctx={ALL} mode="report" readOnly />)
    expect(html).toContain('<title>1월 · 120건</title>')
    expect(html).toContain('<title>3월 · 30건</title>')
  })
})

describe('REQ-10031 마우스를 대면 낱말 뜻', () => {
  it('AC-10031.2: 쌓은 막대 범례 이름이 낱말이면 점선 밑줄 · 도움말 커서 + title "{낱말}: {뜻}", 아니면 그대로다', () => {
    const viz: VizModel = { kind: 'stack', labels: ['12/1'], series: [{ name: '신환', values: [3] }, { name: '90일초진', values: [2] }, { name: '도수', values: [1] }] }
    render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    for (const word of ['신환', '90일초진'] as const) {
      const name = screen.getByText(word)
      expect(name.getAttribute('title')).toBe(MEAN[word])
      expect(name.getAttribute('class')!.split(/\s+/)).toEqual(expect.arrayContaining(TERM))
    }
    const other = screen.getByText('도수')
    expect(other.getAttribute('title')).toBeNull()
    expect(other.className).not.toContain('decoration-dotted')
  })

  it('AC-10031.2: 여러 줄 선 범례는 뒤 " (…)"를 빼고 견준다', () => {
    const viz: VizModel = { kind: 'lines', labels: ['1월', '2월'], series: [{ name: '재진 (건)', values: [5, 6] }, { name: '주사', values: [1, 2] }], unit: '건' }
    render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(screen.getByText('재진 (건)').getAttribute('title')).toBe(MEAN['재진'])
    expect(screen.getByText('주사').getAttribute('title')).toBeNull()
  })

  it('AC-10031.2: 도넛 이름 목록(범례)도 낱말이면 뜻이 뜬다', () => {
    const { container } = render(<Viz viz={SAMPLES.donut[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const names = [...container.querySelectorAll('li')].map((li) => li.querySelector('span')!)
    expect(names.map((el) => el.getAttribute('title'))).toEqual([MEAN['공단부담'], MEAN['본인부담'], MEAN['비급여']])
    for (const el of names) expect(el.getAttribute('class')!.split(/\s+/)).toEqual(expect.arrayContaining([...TERM, 'truncate']))
  })

  it('AC-10031.2: 네 칸 숫자 이름이 낱말이면 title "{낱말}: {뜻}"(숫자 글 상자는 없다)', () => {
    const viz: VizModel = {
      kind: 'stat4',
      cells: [
        { label: '한 번 평균 진료비', num: { value: 52000, unit: '원', digits: 0 }, delta: null },
        { label: '도수', num: { value: 12, unit: '건', digits: 0 }, delta: null },
      ],
    }
    const { container } = render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(attrTips(container)).toEqual([MEAN['한 번 평균 진료비']])
    const label = screen.getByText('한 번 평균 진료비')
    expect(label.getAttribute('title')).toBe(MEAN['한 번 평균 진료비'])
    expect(label.getAttribute('class')!.split(/\s+/)).toEqual(expect.arrayContaining([...TERM, 'block']))
    expect(screen.getByText('도수').getAttribute('title')).toBeNull()
  })

  it('AC-10031.2: 가로 막대 이름이 낱말이면 이름에 뜻, 줄에는 숫자 글 상자가 함께 있다', () => {
    const viz: VizModel = { kind: 'hbars', rows: [{ label: '90일초진', value: 12, text: '12명' }, { label: '도수치료만', value: 3.5, text: '3.5%' }] }
    const { container } = render(<Viz viz={viz} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(attrTips(container)).toEqual(['90일초진 · 12명', MEAN['90일초진'], '도수치료만 · 3.5%'])
    const label = screen.getByText('90일초진')
    expect(label.getAttribute('class')!.split(/\s+/)).toEqual(expect.arrayContaining([...TERM, 'break-keep']))
  })
})

describe('AC-10031.4: 글 상자는 그림 자료의 값뿐 · 그림 모양은 그대로', () => {
  it('AC-10031.4: 모든 그림 × 크기의 글 상자 글에 NaN · undefined · Infinity가 없고, 글 상자는 그림 자료의 이름으로 시작한다', () => {
    for (const [kind, samples] of Object.entries(SAMPLES)) {
      for (const viz of samples) {
        for (const size of SIZES) {
          const { container } = render(<Viz viz={viz} size={size} ctx={ALL} mode="stats" readOnly={false} />)
          const tips = [...svgTips(container), ...attrTips(container)]
          const names = JSON.stringify(viz)
          for (const tip of tips) {
            expect(tip, `${kind} ${size}`).not.toMatch(BAD)
            const head = tip!.split(/ · |\n|: /)[0]!
            expect(head === '' || names.includes(JSON.stringify(head).slice(1, -1)), `${kind} ${size} ${tip}`).toBe(true)
          }
          cleanup()
        }
      }
    }
  }, 30_000)

  it('AC-10031.4: 움직임 클래스 · 막대 수는 그대로이고 보이지 않는 세로 칸에는 움직임 클래스 · 색이 없다', () => {
    const bars = render(<Viz viz={SAMPLES.bars[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    // 빗금 무늬(pattern) 안 네모는 빼고 센다
    expect([...bars.container.querySelectorAll('rect')].filter((rect) => rect.closest('pattern') === null)).toHaveLength(3)
    expect(bars.container.querySelectorAll('.gb')).toHaveLength(3)
    cleanup()
    const lines = render(<Viz viz={SAMPLES.lines[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    for (const col of lines.container.querySelectorAll('rect[fill="transparent"]')) {
      expect(col.getAttribute('class')).toBeNull()
      expect(col.getAttribute('style')).toBeNull()
      expect(col.getAttribute('stroke')).toBeNull()
    }
    for (const svg of lines.container.querySelectorAll('svg')) expect(svg.getAttribute('aria-hidden')).toBe('true')
    cleanup()
    const heat = render(<Viz viz={SAMPLES.heat[0]!} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect(heat.container.querySelectorAll('td.gf')).toHaveLength(3)
  })
})

describe('AC-10037.8: 선 그림 세로 눈금', () => {
  const axis = (container: HTMLElement) => [...container.querySelectorAll('svg text[data-part="ytick"]')].map((el) => el.textContent ?? '')

  it('AC-10037.8: 위 · 아래 끝 차이가 3보다 작으면 눈금은 소수 첫째 자리까지라 0, 0, 0이 되지 않는다', () => {
    const { container } = render(<Viz viz={{ kind: 'lines', labels: ['9시', '10시', '11시'], series: [{ name: '원장 A', values: [0.2, 0.4, 0.3] }], unit: '건' }} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    const ticks = axis(container)
    expect(ticks).toHaveLength(3)
    expect(new Set(ticks).size).toBe(3)
    for (const tick of ticks) expect(tick).toMatch(/^\d+\.\d$/)
  })

  it('AC-10037.8: 단위가 %이고 가장 큰 값이 100 이하이면 위 끝 눈금은 100을 넘지 않는다', () => {
    const { container } = render(<Viz viz={{ kind: 'lines', labels: ['1주', '2주', '3주'], series: [{ name: '원장 A', values: [80, 100, 90] }], unit: '%' }} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    const ticks = axis(container).map((tick) => Number(tick.replace('%', '')))
    expect(ticks).toHaveLength(3)
    expect(Math.max(...ticks)).toBeLessThanOrEqual(100)
  })
})

describe('AC-10037.10: 선 그림 아래 이름표 맞춤', () => {
  const xlabels = (container: HTMLElement) =>
    [...container.querySelectorAll('svg text[data-part="xlabel"]')].map((el) => [el.textContent ?? '', el.getAttribute('text-anchor')])

  it('AC-10037.10: 맨 앞 이름은 왼쪽 · 맨 끝 이름은 오른쪽 · 나머지는 가운데 맞춤이다', () => {
    const { container } = render(
      <Viz viz={{ kind: 'lines', labels: ['11/8–11/14', '11/15–11/21', '12/1–12/5 (아직 세는 중)'], series: [{ name: '원장 A', values: [10, 20, 30] }], unit: '%' }} size="L" ctx={ALL} mode="stats" readOnly={false} />,
    )
    expect(xlabels(container)).toEqual([
      ['11/8–11/14', 'start'],
      ['11/15–11/21', 'middle'],
      ['12/1–12/5 (아직 세는 중)', 'end'],
    ])
  })

  it('AC-10037.10: 이름이 하나뿐이면 가운데 맞춤이다', () => {
    const { container } = render(<Viz viz={{ kind: 'lines', labels: ['11월'], series: [{ name: '원장 A', values: [10] }], unit: '%' }} size="L" ctx={ALL} mode="stats" readOnly={false} />)
    expect(xlabels(container)).toEqual([['11월', 'middle']])
  })
})

// ── 원장님 칸 색표 · 받은 HTML 두 줄 표(REQ-10049 AC-10049.5 · AC-10049.1, design.md §32 '그리기' · '받은 HTML') ─────────

describe('AC-10049.5: docRows 칸 색표(줄 = 원장님)', () => {
  const DOC_HEAT: VizModel = {
    kind: 'heat',
    rows: ['김하늘', '황보다온누리'],
    cols: ['9시', '10시', '11시'],
    cells: [[3.47, 3, 0], [null, 12.04, 7.5]],
    unit: '건',
    docRows: true,
  }
  const DOC_RATE: VizModel = {
    kind: 'heat',
    rows: ['김하늘', '이바다'],
    cols: ['11/1–11/7', '11/29–11/30 (아직 세는 중)'],
    cells: [[29.68, null], [5, 100]],
    unit: '%',
    docRows: true,
  }
  const tokens = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

  it('AC-10049.5: 이름 칸은 폭 92px(머리 첫 칸 w-23) · 한 줄 말줄임(truncate) · title = 이름', () => {
    const { container } = render(<Viz viz={DOC_HEAT} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const corner = container.querySelector('thead th')!
    expect(tokens(corner)).toContain('w-23')
    expect(tokens(corner)).not.toContain('w-16')
    const names = [...container.querySelectorAll('tbody th')]
    expect(names.map((th) => th.textContent)).toEqual(['김하늘', '황보다온누리'])
    expect(names.map((th) => th.getAttribute('title'))).toEqual(['김하늘', '황보다온누리'])
    for (const th of names) expect(tokens(th)).toContain('truncate')
  })

  it('AC-10049.5: 칸 머리 글은 낱말 단위로 줄을 바꿀 수 있다(whitespace-normal · break-keep)', () => {
    const { container } = render(<Viz viz={DOC_RATE} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const heads = [...container.querySelectorAll('thead th')].slice(1)
    expect(heads.map((th) => th.textContent)).toEqual(['11/1–11/7', '11/29–11/30 (아직 세는 중)'])
    for (const th of heads) {
      expect(tokens(th)).toEqual(expect.arrayContaining(['whitespace-normal', 'break-keep']))
      expect(tokens(th)).not.toContain('whitespace-nowrap')
    }
  })

  it('AC-10049.5: 칸 글은 소수 첫째 자리 버림(3.4 · 3.0), 단위 건은 붙이지 않고 title = {줄} · {칸} · {글} · 빈 칸은 – · 없음', () => {
    const { container } = render(<Viz viz={DOC_HEAT} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const cells = [...container.querySelectorAll('tbody td')]
    expect(cells.map((td) => td.textContent)).toEqual(['3.4', '3.0', '0.0', '–', '12.0', '7.5'])
    expect(cells.map((td) => td.getAttribute('title'))).toEqual([
      '김하늘 · 9시 · 3.4',
      '김하늘 · 10시 · 3.0',
      '김하늘 · 11시 · 0.0',
      '황보다온누리 · 9시 · 없음',
      '황보다온누리 · 10시 · 12.0',
      '황보다온누리 · 11시 · 7.5',
    ])
  })

  it('AC-10049.5: 단위가 %면 칸 글 끝에 %(29.6%) · title도 같은 글', () => {
    const { container } = render(<Viz viz={DOC_RATE} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const cells = [...container.querySelectorAll('tbody td')]
    expect(cells.map((td) => td.textContent)).toEqual(['29.6%', '–', '5.0%', '100.0%'])
    expect(cells.map((td) => td.getAttribute('title'))).toEqual([
      '김하늘 · 11/1–11/7 · 29.6%',
      '김하늘 · 11/29–11/30 (아직 세는 중) · 없음',
      '이바다 · 11/1–11/7 · 5.0%',
      '이바다 · 11/29–11/30 (아직 세는 중) · 100.0%',
    ])
  })

  it('AC-10049.5: 진하기 여섯 단계 · 칸 높이 · 움직임 차례는 docRows가 없을 때와 같다', () => {
    const { container } = render(<Viz viz={DOC_HEAT} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const filled = [...container.querySelectorAll<HTMLElement>('tbody td.gf')]
    expect(filled).toHaveLength(5)
    expect(tokens(filled[3])).toContain('bg-st-h5')
    expect(tokens(filled[2])).toContain('bg-st-h0')
    expect(filled.map((td) => td.style.getPropertyValue('--i'))).toEqual(['0', '1', '2', '3', '4'])
    for (const td of container.querySelectorAll('tbody td')) expect(tokens(td)).toContain('h-6.5')
  })

  it('AC-10049.5: docRows가 없으면 지금 그대로(머리 첫 칸 w-16 · 줄 머리 title 없음 · 칸 머리 한 줄 · 칸 글 · title 그대로)', () => {
    const { container } = render(<Viz viz={{ ...DOC_HEAT, docRows: undefined }} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(tokens(container.querySelector('thead th'))).toContain('w-16')
    for (const th of container.querySelectorAll('tbody th')) {
      expect(th.getAttribute('title')).toBeNull()
      expect(tokens(th)).not.toContain('truncate')
    }
    for (const th of [...container.querySelectorAll('thead th')].slice(1)) expect(tokens(th)).toContain('whitespace-nowrap')
    expect([...container.querySelectorAll('tbody td')].map((td) => td.textContent)).toEqual(['3.4', '3', '0', '–', '12.0', '7.5'])
    expect([...container.querySelectorAll('tbody td')].map((td) => td.getAttribute('title'))[0]).toBe('김하늘 · 9시 · 3.4건')
  })
})

describe('AC-10049.1: 받은 HTML(report)도 split fallback 표를 두 줄로 그린다', () => {
  const SPLIT_FALLBACK = {
    head: ['원장님', '7일 안', '14일 안'],
    rows: [
      ['김하늘', '30.4% · 23명 중 7명', '–'],
      ['이바다', '–', '–'],
    ],
    lefts: [0],
    split: true,
    tips: [[null, '김하늘 7일 안', null], [null, null, null]],
  }

  it('AC-10049.1 · AC-10049.3: report 모드 custom은 fallback 표를 두 줄 칸 · 칸 풍선으로 그리고 – 뿐인 원장님 줄도 남긴다', () => {
    const viz: VizModel = { kind: 'custom', key: 'c85:goal', data: { n: 3 }, fallback: SPLIT_FALLBACK }
    const { container } = render(<Viz viz={viz} size="M" ctx={ALL} mode="report" readOnly />)
    expect(screen.queryByTestId('custom-part')).toBeNull()
    const top = screen.getByText('30.4%')
    expect(top.className.split(/\s+/)).toEqual(expect.arrayContaining(['block', 'font-semibold']))
    const sub = screen.getByText('23명 중 7명')
    expect(sub.className.split(/\s+/)).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-st-muted']))
    expect(top.closest('td')).toBe(sub.closest('td'))
    expect(top.closest('td')!.getAttribute('title')).toBe('김하늘 7일 안')
    expect([...container.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td')!.textContent)).toEqual(['김하늘', '이바다'])
  })

  it('AC-10049.1: 받은 HTML 글(서버 그리기)도 같은 두 줄 칸이다', () => {
    const viz: VizModel = { kind: 'custom', key: '없는 부품', data: null, fallback: SPLIT_FALLBACK }
    const html = renderToStaticMarkup(<Viz viz={viz} size="M" ctx={ALL} mode="report" readOnly />)
    expect(html).toMatch(/<span class="block font-semibold">30\.4%<\/span><span class="block text-caption text-st-muted">23명 중 7명<\/span>/)
  })

  it('AC-10049.1: [표로 보기]와 같은 table 그림도 split이면 두 줄이다', () => {
    const viz: VizModel = { kind: 'table', table: SPLIT_FALLBACK, sortable: false, expandable: false, clickRows: false }
    render(<Viz viz={viz} size="M" ctx={ALL} mode="report" readOnly />)
    expect(screen.getByText('23명 중 7명').className).toContain('text-st-muted')
  })
})

// ── 원장님 탭 묶음 고르기(REQ-10053 · AC-10053.5 · AC-10053.7, design.md §33 '고르기 부품'): 탭 그림 pick + onPick이면 탭 줄 끝에 `묶음 고르기` ──
// 손으로 만든 pick 칸 탭 그림(모델 아님). 묶음 이름은 지어낸 값이다
const PICKED: VizModel = {
  kind: 'tabs',
  tabs: [
    { name: '주사', viz: DROP(31) },
    { name: '도수치료', viz: DROP(22) },
  ],
  pick: {
    card: 'c54',
    items: [
      { name: '주사', none: false },
      { name: '도수치료', none: false },
      { name: '체외충격파', none: false },
    ],
    chosen: ['주사', '도수치료'],
  },
}
const PICK_ONE: VizModel = { kind: 'tabs', tabs: [{ name: '체외충격파', viz: DROP(9) }], pick: { card: 'c55', items: [{ name: '주사', none: false }, { name: '체외충격파', none: false }], chosen: ['체외충격파'] } }
const PICK_BUTTON = '묶음 고르기'

describe('AC-10053.5 · AC-10053.7: 카드 안 탭 줄 `묶음 고르기`', () => {
  it('AC-10053.5: pick + onPick이면 탭 줄 맨 끝(탭 단추 뒤)에 `묶음 고르기` 단추가 있고 줄은 items-center다', () => {
    render(<Viz viz={PICKED} size="M" ctx={ALL} mode="stats" readOnly={false} onPick={() => {}} />)
    const tab = screen.getByRole('button', { name: '주사' })
    const row = tab.parentElement!
    const pickButton = screen.getByRole('button', { name: PICK_BUTTON })
    expect(row.contains(pickButton)).toBe(true)
    expect(row.lastElementChild!.contains(pickButton)).toBe(true)
    expect(classOf(row)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-2', 'items-center']))
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['주사', '도수치료', PICK_BUTTON])
  })

  it('AC-10053.5: 탭이 하나여도 탭 줄(탭 단추 하나 + `묶음 고르기`)을 그린다', () => {
    render(<Viz viz={PICK_ONE} size="M" ctx={ALL} mode="stats" readOnly={false} onPick={() => {}} />)
    expect(screen.getByRole('button', { name: '체외충격파' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: PICK_BUTTON })).toBeTruthy()
  })

  it('AC-10053.5: pick이 없거나 onPick이 없으면 단추가 없고 탭 줄은 지금 그대로(items-center 없음)다', () => {
    render(<Viz viz={MANY} size="M" ctx={ALL} mode="stats" readOnly={false} onPick={() => {}} />)
    expect(screen.queryByRole('button', { name: PICK_BUTTON })).toBeNull()
    expect(classOf(screen.getByRole('button', { name: '도수치료' }).parentElement!)).not.toContain('items-center')
    cleanup()
    render(<Viz viz={PICKED} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(screen.queryByRole('button', { name: PICK_BUTTON })).toBeNull()
    const row = screen.getByRole('button', { name: '주사' }).parentElement!
    expect(classOf(row)).not.toContain('items-center')
    expect([...row.children].map((el) => el.textContent)).toEqual(['주사', '도수치료'])
  })

  it('AC-10053.7: 둘째 탭을 고른 뒤 체크를 바꾸면 onPick을 한 번 부르고 첫 탭이 보인다(창은 열린 채)', () => {
    const onPick = vi.fn()
    render(<Viz viz={PICKED} size="M" ctx={ALL} mode="stats" readOnly={false} onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: '도수치료' }))
    expect(screen.getByText('22명')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: PICK_BUTTON }))
    fireEvent.click(screen.getByRole('checkbox', { name: '체외충격파' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c54', ['주사', '도수치료', '체외충격파'], ['주사', '도수치료', '체외충격파'])
    expect(screen.getByRole('button', { name: '주사' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('31명')).toBeTruthy()
    expect(screen.queryByText('22명')).toBeNull()
    expect(screen.getByRole('group', { name: '보여 줄 묶음' })).toBeTruthy()
  })
})
