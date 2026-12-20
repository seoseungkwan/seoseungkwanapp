// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { BarsChart, LinesChart, SparkChart, StackChart, WaterfallChart } from '@/components/stats/board/viz/Charts'
import { Viz } from '@/components/stats/board/viz/Viz'
import type { BoardCtx, Viz as VizModel } from '@/types/statsBoard'
import { InlineBar } from './InlineBar'
import { RankedBars } from './RankedBars'
import { RateLineChart, type RatePoint } from './RateLineChart'
import { StackedBarChart } from './StackedBarChart'

// 앱 그래프 시안 B 모양(ui-mockb REQ-17205 AC-17205.4, design.md §5 통계 '그래프', notes/gap.md 1-10, 시안 plot() · .column · .bar):
// 선 = 3.3 굵기 그라데이션(linearGradient) + 빛(data-line-grad) + 선 긋기(data-draw) + 흰 빛(data-trace, 투명), 면 = 그라데이션 채움(data-fill, .29 → .11 → .02),
// 가로 눈금 점선, 마지막 x 글자 강조, 말풍선 = 세로 점선 + 강조 점 + data-tip(마우스를 대면), 마지막 점은 처음부터 보임,
// 세로 막대 data-grow, 가로 막대 data-stretch(보드 그림은 + 차례 --i, 차트 폴더 부품은 랜딩 미리보기가 inline style을 % 하나로 보므로 차례 없이 함께), 총환자 대비 꺾은선(RateLineChart)도 실제 px 좌표(% 끝점)로 선 긋기를 한다. 값은 모두 지어낸 것이다

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const tokens = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const staticRoot = (element: ReactElement) => {
  const root = document.createElement('div')
  root.innerHTML = renderToStaticMarkup(element)
  return root
}
const gradientOf = (root: ParentNode, paint: string | null) => {
  const id = /^url\(#(.+)\)$/.exec(paint ?? '')?.[1]
  expect(id, paint ?? 'paint').toBeTruthy()
  const gradient = root.querySelector(`linearGradient[id="${id}"]`)
  expect(gradient, id).not.toBeNull()
  return gradient!
}

const ONE: Extract<VizModel, { kind: 'lines' }> = { kind: 'lines', labels: ['9월', '10월', '11월', '12월'], series: [{ name: '내원', values: [410, 455, 430, 502] }], unit: '건' }

describe('AC-17205.4 여러 줄 선(LinesChart) 한 줄', () => {
  it('AC-17205.4: 주 선은 3.3 굵기 · 둥근 끝 · 그라데이션(세 칸) · data-line-grad · data-draw(pathLength 1)다', () => {
    const { container } = render(<LinesChart viz={ONE} size="M" />)
    const line = container.querySelector('path.gl')!
    expect(line.getAttribute('stroke-width')).toBe('3.3')
    expect(line.getAttribute('stroke-linecap')).toBe('round')
    expect(line.hasAttribute('data-line-grad')).toBe(true)
    expect(line.hasAttribute('data-draw')).toBe(true)
    expect(line.getAttribute('pathLength')).toBe('1')
    const stops = [...gradientOf(container, line.getAttribute('stroke')).querySelectorAll('stop')]
    expect(stops.map((stop) => stop.getAttribute('offset'))).toEqual(['0', '0.42', '1'])
  })

  // 평평한 한 줄(값이 모두 같음)의 선은 높이 0 상자다. 기본 objectBoundingBox 그라데이션은 SVG 규격상 그런 상자에 칠하지 않아 추이 선이 사라진다 —
  // 선 그라데이션은 그림 좌표(userSpaceOnUse)로 그 선의 x 범위(첫 점 → 끝 점, 지금 모양과 같은 자리)에 건다
  it.each([
    ['5, 5, 5', [5, 5, 5]],
    ['0, 0, 0', [0, 0, 0]],
    ['오르내림', [410, 455, 430, 502]],
  ])('AC-17205.4: 한 줄 선(%s)의 그라데이션은 그림 좌표(userSpaceOnUse)이고 x1 · x2가 선의 첫 점 · 끝 점 x(끝 있는 수, 가로)라 평평해도 칠해진다', (_name, values) => {
    const labels = values.map((_, i) => `${i + 1}월`)
    const { container } = render(<LinesChart viz={{ kind: 'lines', labels, series: [{ name: '내원', values }], unit: '건' }} size="M" />)
    const line = container.querySelector('path.gl')!
    const gradient = gradientOf(container, line.getAttribute('stroke'))
    expect(gradient.getAttribute('gradientUnits')).toBe('userSpaceOnUse')
    const [x1, x2, y1, y2] = ['x1', 'x2', 'y1', 'y2'].map((name) => Number(gradient.getAttribute(name)))
    for (const value of [x1, x2, y1, y2]) expect(Number.isFinite(value), String(value)).toBe(true)
    expect(y1).toBe(y2)
    // 선 d의 첫 점 · 끝 점 x
    const xs = [...line.getAttribute('d')!.matchAll(/[ML]([\d.-]+),/g)].map((m) => Number(m[1]))
    expect(x1).toBe(xs[0])
    expect(x2).toBe(xs.at(-1))
    expect(x2).toBeGreaterThan(x1!)
  })

  it('AC-17205.4: 선 그라데이션(…-stroke)은 그 그라데이션을 쓰는 그림(한 줄 선)에만 있고 모두 그림 좌표다 — 작은 선(SparkChart)은 면 채움만 쓴다', () => {
    const spark = render(<SparkChart viz={{ kind: 'spark', values: [4, 4, 4], partialLast: false }} size="S" />)
    expect(spark.container.querySelector('linearGradient[id$="-stroke"]')).toBeNull()
    expect(spark.container.querySelector('path[data-fill]')).not.toBeNull()
    cleanup()
    const lines = render(<LinesChart viz={ONE} size="M" />)
    const strokes = [...lines.container.querySelectorAll('linearGradient[id$="-stroke"]')]
    expect(strokes).toHaveLength(1)
    for (const one of strokes) expect(one.getAttribute('gradientUnits')).toBe('userSpaceOnUse')
  })

  it('AC-17205.4: 면은 선 아래 그라데이션 채움(.29 → .11 → .02, data-fill)이고 흰 빛 선(data-trace)은 같은 길에 투명으로 있다', () => {
    const { container } = render(<LinesChart viz={ONE} size="M" />)
    const line = container.querySelector('path.gl')!
    const area = container.querySelector('path[data-fill]')!
    expect(area).not.toBeNull()
    const stops = [...gradientOf(container, area.getAttribute('fill')).querySelectorAll('stop')]
    expect(stops.map((stop) => stop.getAttribute('stop-opacity'))).toEqual(['0.29', '0.11', '0.02'])
    expect(area.getAttribute('d')!.startsWith(line.getAttribute('d')!)).toBe(true)
    const trace = container.querySelector('path[data-trace]')!
    expect(trace.getAttribute('d')).toBe(line.getAttribute('d'))
    expect(trace.getAttribute('pathLength')).toBe('1')
    expect(tokens(trace)).toContain('opacity-0')
  })

  it('AC-17205.4: 가로 눈금은 점선이고, 마지막 x 글자만 강조(accent 600)다', () => {
    const { container } = render(<LinesChart viz={ONE} size="M" />)
    const grid = [...container.querySelectorAll('line')].filter((one) => one.getAttribute('x1') !== one.getAttribute('x2'))
    expect(grid.length).toBeGreaterThan(0)
    for (const one of grid) expect(one.getAttribute('stroke-dasharray')).toBeTruthy()
    const labels = [...container.querySelectorAll('text[data-part="xlabel"]')]
    const last = labels.at(-1)!
    expect(last.textContent).toBe('12월')
    expect(tokens(last)).toEqual(expect.arrayContaining(['text-accent', 'font-semibold']))
    for (const one of labels.slice(0, -1)) expect(tokens(one)).not.toContain('text-accent')
  })

  it('AC-17205.4: 마지막 점(강조 점 + 세로 점선)은 처음부터 보이고, 마우스를 댄 x에는 말풍선(data-tip)이 이름 · 값을 보인다', () => {
    const { container } = render(<LinesChart viz={ONE} size="M" />)
    expect(container.querySelector('[data-tip]')).toBeNull()
    const focus = () => container.querySelector('[data-focus]')!
    expect(focus().getAttribute('data-focus')).toBe('3')
    const cross = focus().querySelector('line')!
    expect(cross.getAttribute('x1')).toBe(cross.getAttribute('x2'))
    expect(cross.getAttribute('stroke-dasharray')).toBeTruthy()
    expect(focus().querySelector('circle')).not.toBeNull()
    const hits = [...container.querySelectorAll('rect[fill="transparent"]')]
    fireEvent.mouseEnter(hits[1]!)
    expect(focus().getAttribute('data-focus')).toBe('1')
    const tip = container.querySelector('[data-tip]')!
    expect(tip.textContent).toContain('10월')
    expect(tip.textContent).toContain('455')
    fireEvent.mouseLeave(container.querySelector('svg')!)
    expect(container.querySelector('[data-tip]')).toBeNull()
    expect(focus().getAttribute('data-focus')).toBe('3')
  })
})

describe('AC-17205.4 막대 · 면 · 가로 막대', () => {
  it('AC-17205.4: 세로 막대(BarsChart · StackChart)는 data-grow + 차례(--i)이고 제 칸 바닥에서 솟는다(fill-box)', () => {
    const bars = render(<BarsChart viz={{ kind: 'bars', labels: ['월', '화', '수'], values: [3, 5, 4], unit: '건', partialLast: false }} size="M" />)
    const rects = [...bars.container.querySelectorAll('rect.gb')] as SVGElement[]
    expect(rects).toHaveLength(3)
    for (const rect of rects) {
      expect(rect.hasAttribute('data-grow')).toBe(true)
      expect(tokens(rect)).toContain('[transform-box:fill-box]')
    }
    expect(rects.map((rect) => rect.style.getPropertyValue('--i'))).toEqual(['0', '1', '2'])
    cleanup()
    const stack = render(<StackChart viz={{ kind: 'stack', labels: ['월', '화'], series: [{ name: '신환', values: [2, 3] }, { name: '재진', values: [5, 4] }] }} size="M" />)
    for (const rect of stack.container.querySelectorAll('rect.gb')) expect(rect.hasAttribute('data-grow')).toBe(true)
  })

  it('AC-17205.4: 가로 막대(가로 막대 그림 · 매출 증감 원인)는 data-stretch + 차례(--i)다', () => {
    const hbars = render(<Viz viz={{ kind: 'hbars', rows: [{ label: '물리치료', value: 34, text: '34건' }, { label: '주사', value: 17, text: '17건' }] }} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const fills = [...hbars.container.querySelectorAll('.gw')] as HTMLElement[]
    expect(fills.length).toBeGreaterThan(0)
    for (const fill of fills) expect(fill.hasAttribute('data-stretch')).toBe(true)
    cleanup()
    const fall = render(
      <WaterfallChart
        viz={{ kind: 'waterfall', steps: [{ label: '앞', value: 100 }, { label: '신환', value: 20 }, { label: '재진', value: -8 }, { label: '이번', value: 112 }] } as Extract<VizModel, { kind: 'waterfall' }>}
        size="M"
      />,
    )
    const rows = [...fall.container.querySelectorAll('rect.gw')]
    expect(rows.length).toBeGreaterThan(0)
    for (const rect of rows) expect(rect.hasAttribute('data-stretch')).toBe(true)
  })

  it('AC-17205.4: 작은 선(SparkChart)의 면은 그라데이션 채움(data-fill)이다', () => {
    const { container } = render(<SparkChart viz={{ kind: 'spark', values: [3, 5, 4, 8], partialLast: false }} size="S" />)
    const area = container.querySelector('path[data-fill]')!
    expect(area).not.toBeNull()
    gradientOf(container, area.getAttribute('fill'))
  })
})

describe('AC-17205.4 차트 폴더 부품', () => {
  const POINTS: RatePoint[] = [
    { key: 'a', label: '1', rangeLabel: '11월 1일', value: 10, partial: false },
    { key: 'b', label: '2', rangeLabel: '11월 2일', value: null, partial: false },
    { key: 'c', label: '3', rangeLabel: '11월 3일', value: 20, partial: false },
    { key: 'd', label: '4', rangeLabel: '11월 4일', value: 15, partial: true },
  ]

  it('AC-17205.4: 총환자 대비 꺾은선은 늘린 그림이 아니라 % 끝점 선분(실제 px)이고 3.3 굵기 · 빛 · 차례 선 긋기(data-draw · --draw-at)다', () => {
    const root = staticRoot(<RateLineChart title="총환자 대비" points={POINTS} />)
    const segments = [...root.querySelectorAll('line[data-draw]')] as SVGElement[]
    expect(segments).toHaveLength(2) // 값 있는 점 셋 → 선분 둘(값 없는 칸은 건너 이음)
    const svg = segments[0]!.closest('svg')!
    expect(svg.hasAttribute('viewBox')).toBe(false)
    expect(svg.hasAttribute('data-line-grad')).toBe(true)
    for (const one of segments) {
      expect(one.getAttribute('pathLength')).toBe('1')
      expect(one.getAttribute('stroke-width')).toBe('3.3')
      expect(one.hasAttribute('vector-effect')).toBe(false)
      for (const name of ['x1', 'y1', 'x2', 'y2']) expect(one.getAttribute(name)).toMatch(/^-?\d+(?:\.\d+)?%$/)
    }
    expect(segments.map((one) => [one.getAttribute('x1'), one.getAttribute('x2')])).toEqual([
      ['12.5%', '62.5%'],
      ['62.5%', '87.5%'],
    ])
    const at = segments.map((one) => parseFloat(one.style.getPropertyValue('--draw-at')))
    expect(at[1]!).toBeGreaterThan(at[0]!)
  })

  it('AC-17205.4: 총환자 대비 꺾은선의 값 있는 점마다 마우스를 대면 보이는 말풍선(data-tip, 기간 · 값)과 세로 점선이 있고, 마지막 점 표시는 처음부터 보인다', () => {
    const root = staticRoot(<RateLineChart title="총환자 대비" points={POINTS} />)
    const tips = [...root.querySelectorAll('[data-tip]')]
    expect(tips.map((tip) => tip.textContent)).toEqual(['11월 1일　10.0%', '11월 3일　20.0%', '11월 4일　15.0%'])
    for (const tip of tips) expect(tokens(tip)).toEqual(expect.arrayContaining(['hidden', 'group-hover/hit:block']))
    const marks = [...root.querySelectorAll('[data-cross]')]
    expect(marks).toHaveLength(3)
    for (const mark of marks) expect(tokens(mark)).toEqual(expect.arrayContaining(['border-l', 'border-dashed']))
    expect(tokens(marks.at(-1))).toContain('block')
    for (const mark of marks.slice(0, -1)) expect(tokens(mark)).toContain('hidden')
  })

  it('AC-17205.4: 쌓은 막대(StackedBarChart)는 칸마다 data-grow이고 style은 높이 % 그대로다(랜딩 미리보기 규칙)', () => {
    const root = staticRoot(
      <StackedBarChart
        title="환자 수"
        unit="명"
        series={[{ name: '신환', tone: 'accent' }]}
        buckets={[
          { key: 'a', label: '1', rangeLabel: '1일', state: 'complete', values: [4] },
          { key: 'b', label: '2', rangeLabel: '2일', state: 'complete', values: [6] },
        ]}
      />,
    )
    const grown = [...root.querySelectorAll('[data-grow]')] as HTMLElement[]
    expect(grown).toHaveLength(2)
    expect(grown.map((one) => one.getAttribute('style'))).toEqual(['height:50%', 'height:75%'])
  })

  it('AC-17205.4: 순위 막대 · 줄 안 막대는 data-stretch이고 style은 폭 % 그대로다(랜딩 미리보기 규칙)', () => {
    const ranked = staticRoot(<RankedBars title="지역" unit="명" items={[{ name: '가동', value: 30 }, { name: '나동', value: 12 }]} />)
    const bars = [...ranked.querySelectorAll('[data-stretch]')] as HTMLElement[]
    expect(bars).toHaveLength(2)
    expect(bars.map((one) => one.getAttribute('style'))).toEqual(['width:100%', 'width:40%'])
    const inline = staticRoot(<InlineBar current={40} previous={30} max={100} />)
    expect(inline.querySelectorAll('[data-stretch]')).toHaveLength(1)
  })
})
