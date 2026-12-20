// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { LinesChart, SparkChart } from '@/components/stats/board/viz/Charts'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { ChartLegend } from './ChartLegend'
import { RateLineChart, type RatePoint } from './RateLineChart'
import { Sparkline } from './Sparkline'
import { TrendLine } from './StackedBarChart'

// 선 긋기 표시 · 어두운 화면 뒤집힘 (ui-glow REQ-17109 AC-17109.1 · AC-17109.3, design.md §4 'ui-draw', ADR-093).
// 움직임은 globals.css의 [data-draw](ui-draw, 움직임 줄이기면 없음)가 하고, 차트는 실선 주 선에 pathLength="1" · data-draw 표시만 단다.
// 덜 끝난 구간 점선(data-partial · strokeDasharray) · 추세 점선 · 범례 점선에는 달지 않는다(점선 무늬를 움직임이 덮지 않게).
// 늘려 맞춘 그림(viewBox를 preserveAspectRatio none으로 늘리고 vectorEffect="non-scaling-stroke")의 선에도 달지 않는다 — 크롬은 pathLength를
// 그림 좌표 길이로 셈하고 대시는 화면 길이로 그어서, 긋는 동안 선이 토막 난 점선처럼 기어가다 끝에 한꺼번에 붙는다(1440 크롬에서 확인).
// 그래서 긋는 선은 작은 선(Sparkline) · 보드 여러 줄 선(LinesChart)이고, 보드 작은 선(SparkChart)은 지금처럼 그대로다.
// 총환자 대비 꺾은선(RateLineChart)은 시안 B(ui-mockb AC-17205.4)에서 늘려 맞춤을 그만두고 끝점 % 선분(<line>)으로 그려 선분마다 긋는다(실제 px라 토막 나지 않음).
// 보드 작은 선의 면은 그라데이션 채움(data-fill)이다. 선 요소의 좌표(points · d)는 바뀌지 않는다. 값 · 이름은 모두 지어낸 것이다

afterEach(cleanup)

const ROOT = process.cwd()
const FOLDERS = ['src/components/charts', 'src/components/stats/board/viz']
const sources = () =>
  FOLDERS.flatMap((dir) =>
    readdirSync(join(ROOT, dir))
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .map((name) => `${dir}/${name}`),
  ).sort()

const draws = (el: Element) => el.hasAttribute('data-draw')
const drawnIn = (root: ParentNode) => [...root.querySelectorAll('[data-draw]')]

describe('AC-17109.1: 실선 주 선만 pathLength="1" · data-draw를 가진다', () => {
  it('AC-17109.1: 작은 선(Sparkline) — 선 polyline에만 있고, 면 path · 끝점에는 없으며 좌표는 그대로다', () => {
    const { container } = render(<Sparkline values={[1, 3, 2]} />)
    const line = container.querySelector('polyline')!
    expect(line.getAttribute('points')).toBe('3,25 44,3 85,14')
    const area = container.querySelector('path')!
    expect(area.getAttribute('d')).toBe('M3,28 L3,25 L44,3 L85,14 L85,28 Z')
    expect(line.getAttribute('pathLength')).toBe('1')
    expect(line.hasAttribute('data-draw')).toBe(true)
    expect(draws(area)).toBe(false)
    expect(draws(container.querySelector('circle')!)).toBe(false)
    expect(drawnIn(container)).toEqual([line])
  })

  it('AC-17109.1: 작은 선(sm)도 같다 — 값이 모두 같으면 가운데 가로줄 하나가 그어진다', () => {
    const { container } = render(<Sparkline values={[4, 4, 4, 4]} size="sm" />)
    const line = container.querySelector('polyline')!
    expect(line.getAttribute('points')).toBe('3,11 19.7,11 36.3,11 53,11')
    expect(line.getAttribute('pathLength')).toBe('1')
    expect(drawnIn(container)).toEqual([line])
  })

  it('AC-17109.1: 통계 보드 여러 줄 선(LinesChart) — 줄마다 선 path.gl에만 있고, 끝점 · 눈금선 · 세로 칸에는 없으며 d는 그대로다', () => {
    const viz = {
      kind: 'lines',
      labels: ['9월', '10월', '11월'],
      series: [
        { name: '김하늘', values: [10, 12, 11] },
        { name: '이바다', values: [8, null, 14] },
      ],
      unit: '명',
    } as const
    const { container } = render(<LinesChart viz={{ ...viz, labels: [...viz.labels], series: viz.series.map((s) => ({ ...s, values: [...s.values] })) }} size="M" />)
    const lines = [...container.querySelectorAll('path.gl')]
    expect(lines.map((path) => path.getAttribute('d'))).toEqual(['M46.0,89.7L245.0,58.3L444.0,74.0', 'M46.0,121.1L444.0,26.9'])
    for (const path of lines) {
      expect(path.getAttribute('pathLength')).toBe('1')
      expect(path.hasAttribute('data-draw')).toBe(true)
      expect(path.getAttribute('stroke-dasharray')).toBeNull()
    }
    expect(drawnIn(container)).toEqual(lines)
    for (const el of container.querySelectorAll('circle, line, rect, text')) expect(draws(el)).toBe(false)
  })

  it('AC-17109.1 · AC-17205.4: 통계 보드 작은 선(SparkChart) — 덜 끝난 구간 점선(data-partial · strokeDasharray)과 면에는 없고, 늘려 맞춘 선이라 주 선도 지금처럼 그대로다(면은 그라데이션 채움)', () => {
    const { container } = render(<SparkChart viz={{ kind: 'spark', values: [3, 5, 4, 8, 6], partialLast: true }} size="S" />)
    const partial = container.querySelector('path[data-partial="true"]')!
    expect(partial.getAttribute('stroke-dasharray')).toBe('3 3')
    expect(draws(partial)).toBe(false)
    const [area, main] = [...container.querySelectorAll('path:not([data-partial])')]
    expect(main!.getAttribute('d')).toBe('M2.0,42.0L71.3,26.8L140.5,34.4L209.8,4.0')
    expect(main!.getAttribute('vector-effect')).toBe('non-scaling-stroke')
    expect(drawnIn(container)).toEqual([])
    expect(area!.hasAttribute('data-fill')).toBe(true)
    expect(area!.getAttribute('fill')).toMatch(/^url\(#.+-fade\)$/)
  })

  it('AC-17109.1 · AC-17205.4: 총환자 대비 꺾은선(RateLineChart) — 값 있는 점 사이 실선 선분(<line>, 끝점 %)마다 있고 늘려 맞춤이 없으며, 점선 추세선에는 없다', () => {
    const points: RatePoint[] = [
      { key: 'a', label: '1', rangeLabel: '11월 1일', value: 10, partial: false },
      { key: 'b', label: '2', rangeLabel: '11월 2일', value: null, partial: false },
      { key: 'c', label: '3', rangeLabel: '11월 3일', value: 20, partial: false },
      { key: 'd', label: '4', rangeLabel: '11월 4일', value: 15, partial: true },
    ]
    const { container } = render(<RateLineChart title="총환자 대비" points={points} trend={{ from: { at: 0, value: 10 }, to: { at: 3, value: 18 } }} />)
    expect(container.querySelector('polyline')).toBeNull()
    const segments = [...container.querySelectorAll('line[data-draw]')]
    expect(segments.map((one) => ['x1', 'y1', 'x2', 'y2'].map((name) => one.getAttribute(name)))).toEqual([
      ['12.5%', '50%', '62.5%', '0%'],
      ['62.5%', '0%', '87.5%', '25%'],
    ])
    for (const one of segments) {
      expect(one.getAttribute('pathLength')).toBe('1')
      expect(one.hasAttribute('vector-effect')).toBe(false)
      expect(one.getAttribute('stroke-dasharray')).toBeNull()
    }
    const trend = [...container.querySelectorAll('line')].find((one) => one.hasAttribute('stroke-dasharray'))!
    expect(trend.getAttribute('stroke-dasharray')).toBe('6 4')
    expect(draws(trend)).toBe(false)
    expect(drawnIn(container)).toEqual(segments)
  })

  it('AC-17109.1: 추세선(TrendLine) · 범례의 추세 점선 · 꺾은선 표시에는 없다', () => {
    const trend = render(<TrendLine trend={{ from: { at: 0, value: 2 }, to: { at: 6, value: 8 } }} cells={7} max={10} />)
    expect(trend.container.querySelector('line')!.getAttribute('stroke-dasharray')).toBe('6 4')
    expect(drawnIn(trend.container)).toEqual([])
    const legend = render(
      <ChartLegend
        items={[
          { label: '총환자 대비 %', mark: 'line' },
          { label: '추세선', mark: 'trend' },
        ]}
      />,
    )
    expect(legend.container.querySelector('line')!.getAttribute('stroke-dasharray')).toBe('3 2')
    expect(drawnIn(legend.container)).toEqual([])
  })
})

// 소스 규칙: data-draw를 단 JSX는 path · polyline이고 pathLength 1, 점선 · 덜 끝남 · 늘려 맞춤 표시가 없다
const parse = (file: string) => {
  const text = readFileSync(join(ROOT, file), 'utf8')
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
}
const attrText = (attr: ts.JsxAttribute) => {
  const init = attr.initializer
  if (!init) return 'true'
  if (ts.isStringLiteral(init)) return init.text
  if (ts.isJsxExpression(init) && init.expression) {
    const e = init.expression
    if (ts.isStringLiteral(e) || ts.isNumericLiteral(e)) return e.text
  }
  return null
}
type Draw = { file: string; tag: string; attrs: Map<string, string | null> }
function drawElements(file: string): Draw[] {
  const found: Draw[] = []
  const source = parse(file)
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attrs = new Map<string, string | null>()
      for (const attr of node.attributes.properties) if (ts.isJsxAttribute(attr)) attrs.set(attr.name.getText(source), attrText(attr))
      if (attrs.has('data-draw')) found.push({ file, tag: node.tagName.getText(source), attrs })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}
function drawProblems(d: Draw): string[] {
  const out: string[] = []
  if (d.tag !== 'path' && d.tag !== 'polyline' && d.tag !== 'line') out.push(`<${d.tag}>`)
  if (d.attrs.get('pathLength') !== '1') out.push('pathLength 1 없음')
  for (const name of ['strokeDasharray', 'data-partial', 'vectorEffect']) if (d.attrs.has(name)) out.push(name)
  return out
}

describe('AC-17109.1 · AC-17109.3: 차트 · 보드 그림 소스의 선 긋기 표시', () => {
  it('AC-17109.1 · AC-17205.4: data-draw는 총환자 대비 꺾은선 · Sparkline · 보드 Charts 세 파일에만 있고, 모두 pathLength 1인 실선 path · polyline · line이다(점선 · 덜 끝남 · 늘려 맞춤 없음)', () => {
    const all = sources().flatMap(drawElements)
    expect([...new Set(all.map((d) => d.file))]).toEqual(['src/components/charts/RateLineChart.tsx', 'src/components/charts/Sparkline.tsx', 'src/components/stats/board/viz/Charts.tsx'])
    for (const d of all) expect(drawProblems(d), `${d.file} <${d.tag}>`).toEqual([])
  })

  it('AC-17109.1: 규칙이 잘못된 표시를 잡는다', () => {
    const bad = (tag: string, attrs: Record<string, string | null>) => drawProblems({ file: 'bad.tsx', tag, attrs: new Map(Object.entries({ 'data-draw': '', ...attrs })) })
    expect(bad('rect', { pathLength: '1' })).toEqual(['<rect>'])
    expect(bad('line', { pathLength: '1' })).toEqual([])
    expect(bad('path', {})).toEqual(['pathLength 1 없음'])
    expect(bad('path', { pathLength: '1', strokeDasharray: '3 3' })).toEqual(['strokeDasharray'])
    expect(bad('path', { pathLength: '1', 'data-partial': 'true' })).toEqual(['data-partial'])
    expect(bad('polyline', { pathLength: '1', vectorEffect: 'non-scaling-stroke' })).toEqual(['vectorEffect'])
    expect(bad('polyline', { pathLength: '1' })).toEqual([])
  })

  it('AC-17109.3: 차트 폴더 · 보드 그림 폴더 소스에 뒤집힘 규칙(AC-17118.1)에 걸리는 class 글이 없다', () => {
    const files = sources()
    expect(files).toEqual(expect.arrayContaining(['src/components/charts/RateLineChart.tsx', 'src/components/charts/Sparkline.tsx', 'src/components/stats/board/viz/Charts.tsx', 'src/components/stats/board/viz/Blocks.tsx']))
    const hits = files.flatMap((file) =>
      classTextsOf(readFileSync(join(ROOT, file), 'utf8'), file).flatMap((text) => darkBreaks(text).map((why) => `${file}: ${why}`)),
    )
    expect(hits).toEqual([])
  })
})
