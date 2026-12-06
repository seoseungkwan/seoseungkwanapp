// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Viz as VizModel } from '@/types/statsBoard'
import { DonutChart, LinesChart, SERIES, StackChart, seriesAt } from './Charts'

// 여러 줄 선 · 쌓은 칸 · 원 그래프의 색 차례(stats-board TASK-57, REQ-10048 AC-10048.2, design.md §32 '색').
// 원장님 색 12가지(st-doc-1~12)를 그림에 보이는 차례대로 붙이고, 열세 번째부터 1번 색이 다시 돈다(design.md §28 — 원장님마다 고정하지 않음).
// 이름 · 숫자는 모두 시험 안에서 지은 가짜다

afterEach(cleanup)

type Lines = Extract<VizModel, { kind: 'lines' }>
type Stack = Extract<VizModel, { kind: 'stack' }>
type Donut = Extract<VizModel, { kind: 'donut' }>

const NAMES = ['김하늘', '이바다', '박구름', '최노을', '정새벽', '한아침', '윤바람', '서이슬', '조달빛', '황보다온누리', '가람', '나래', '다솜']
const lines = (n: number): Lines => ({
  kind: 'lines',
  labels: ['9월', '10월', '11월'],
  series: NAMES.slice(0, n).map((name, k) => ({ name, values: [10 + k, 12 + k, 11 + k] })),
  unit: '명',
})
const stack = (n: number): Stack => ({
  kind: 'stack',
  labels: ['9월', '10월', '11월'],
  series: NAMES.slice(0, n).map((name, k) => ({ name, values: [5 + k, 6 + k, 7 + k] })),
})
const donut = (n: number): Donut => ({ kind: 'donut', parts: NAMES.slice(0, n).map((name, k) => ({ name, value: 20 + k })) })
const classes = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const docClass = (el: Element | null | undefined, kind: 'text' | 'bg') => classes(el).find((name) => name.startsWith(`${kind}-st-doc-`))

describe('AC-10048.2: 원장님 색 12가지 — SERIES · seriesAt', () => {
  it('AC-10048.2: SERIES 열두 칸은 차례대로 text-st-doc-{n} · bg-st-doc-{n}(n = 1~12)이고 모두 다르다', () => {
    expect(SERIES).toHaveLength(12)
    expect(SERIES.map((s) => ({ text: s.text, bg: s.bg }))).toEqual(Array.from({ length: 12 }, (_, k) => ({ text: `text-st-doc-${k + 1}`, bg: `bg-st-doc-${k + 1}` })))
    expect(new Set(SERIES.map((s) => s.text)).size).toBe(12)
    expect(new Set(SERIES.map((s) => s.bg)).size).toBe(12)
  })

  it('AC-10048.2: seriesAt(i)는 (i mod 12) + 1번 색 — 열세 번째(12)부터 1번 색이 다시 돈다', () => {
    for (let i = 0; i < 30; i++) {
      expect(seriesAt(i).text, `i=${i}`).toBe(`text-st-doc-${(i % 12) + 1}`)
      expect(seriesAt(i).bg, `i=${i}`).toBe(`bg-st-doc-${(i % 12) + 1}`)
    }
    expect(seriesAt(12)).toBe(SERIES[0])
    expect(seriesAt(13)).toBe(SERIES[1])
  })

  it('AC-10048.2: 첫 두 색 값은 지금(accent · st-f90)과 같다', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    const value = (name: string) => css.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`))?.[1]?.toUpperCase()
    expect(value('--st-doc-1')).toBe(value('--accent'))
    expect(value('--st-doc-2')).toBe(value('--st-f90'))
  })
})

describe('AC-10048.2: 그림에 보이는 차례대로 색이 붙는다', () => {
  it('AC-10048.2: 여러 줄 선 — 셋째 줄 g는 text-st-doc-3, 범례 셋째 네모는 bg-st-doc-3', () => {
    const { container } = render(<LinesChart viz={lines(3)} size="M" />)
    const groups = [...container.querySelectorAll('svg g')].filter((g) => g.querySelector('path.gl') !== null)
    expect(groups).toHaveLength(3)
    expect(groups.map((g) => docClass(g, 'text'))).toEqual(['text-st-doc-1', 'text-st-doc-2', 'text-st-doc-3'])
    const keys = [...container.querySelectorAll('i[aria-hidden="true"]')]
    expect(keys.map((i) => docClass(i, 'bg'))).toEqual(['bg-st-doc-1', 'bg-st-doc-2', 'bg-st-doc-3'])
  })

  it('AC-10048.2: 줄 열셋이면 열두 색이 모두 다르고 열셋째 줄은 다시 1번 색', () => {
    const { container } = render(<LinesChart viz={lines(13)} size="L" />)
    const groups = [...container.querySelectorAll('svg g')].filter((g) => g.querySelector('path.gl') !== null)
    const colors = groups.map((g) => docClass(g, 'text'))
    expect(colors).toEqual([...Array.from({ length: 12 }, (_, k) => `text-st-doc-${k + 1}`), 'text-st-doc-1'])
    expect(new Set(colors.slice(0, 12)).size).toBe(12)
  })

  it('AC-10048.2: 쌓은 칸 — 칸마다 셋째 조각은 text-st-doc-3, 범례 셋째 네모는 bg-st-doc-3', () => {
    const { container } = render(<StackChart viz={stack(3)} size="M" />)
    const columns = [...container.querySelectorAll('svg > g')].filter((g) => g.querySelector('rect.gb') !== null)
    expect(columns).toHaveLength(3)
    for (const column of columns) expect([...column.querySelectorAll('rect.gb')].map((rect) => docClass(rect, 'text'))).toEqual(['text-st-doc-1', 'text-st-doc-2', 'text-st-doc-3'])
    const keys = [...container.querySelectorAll('i[aria-hidden="true"]')]
    expect(keys.map((i) => docClass(i, 'bg'))).toEqual(['bg-st-doc-1', 'bg-st-doc-2', 'bg-st-doc-3'])
  })

  it('AC-10048.2: 원 그래프 — 조각 · 목록 네모가 차례대로 st-doc-1~(i mod 12) + 1', () => {
    const { container } = render(<DonutChart viz={donut(13)} />)
    const slices = [...container.querySelectorAll('circle.gf')]
    expect(slices.map((c) => docClass(c, 'text'))).toEqual([...Array.from({ length: 12 }, (_, k) => `text-st-doc-${k + 1}`), 'text-st-doc-1'])
    const keys = [...container.querySelectorAll('li i[aria-hidden="true"]')]
    expect(keys.map((i) => docClass(i, 'bg'))).toEqual([...Array.from({ length: 12 }, (_, k) => `bg-st-doc-${k + 1}`), 'bg-st-doc-1'])
  })
})
