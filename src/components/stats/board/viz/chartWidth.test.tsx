// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toDeepDays } from '@/lib/revenue/deep/days'
import { madeYears } from '@/lib/revenue/deep/fixture'
import type { Viz } from '@/types/statsBoard'
import { RollCard, ShiftCard } from '../../deep/Lines'
import { BarsChart, LinesChart, SparkChart, StackChart, textWidth, WaterfallChart } from './Charts'

// 폰 · 태블릿 그래프는 카드 폭에 맞춰 다시 짠다(phone-text AC-21704.10). 그림(viewBox)이 카드보다 넓으면 글자가 그림째 줄어 폰에서 못 읽는다.
// jsdom은 배치를 하지 않아 화면 폭(matchMedia)과 카드 폭(ResizeObserver)을 지어낸다. 값은 모두 지어낸 것이다

const boxes = new Set<{ el: Element; tell: (width: number) => void }>()
class FakeObserver {
  private own: { el: Element; tell: (width: number) => void }[] = []
  constructor(private readonly run: (entries: { contentRect: { width: number } }[]) => void) {}
  observe(el: Element) {
    const box = { el, tell: (width: number) => this.run([{ contentRect: { width } }]) }
    this.own.push(box)
    boxes.add(box)
  }
  disconnect() {
    this.own.forEach((box) => boxes.delete(box))
  }
}

/** 화면 폭(px) → 'screen and (width < Nrem)'만 아는 가짜 matchMedia */
const screenIs = (width: number) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width < Number(/width < (\d+)rem/.exec(query)?.[1] ?? 0) * 16,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
const cardIs = (width: number) => act(() => [...boxes].forEach((box) => box.tell(width)))

beforeEach(() => {
  boxes.clear()
  vi.stubGlobal('ResizeObserver', FakeObserver)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const HOURS = ['9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시', '18시']
const DAYS = Array.from({ length: 30 }, (_, i) => `12/${i + 1}`)
const bars: Extract<Viz, { kind: 'bars' }> = { kind: 'bars', labels: HOURS, values: [1772, 1594, 1473, 737, 104, 1137, 1091, 1097, 855, 195], unit: '건', partialLast: false }
const daily: Extract<Viz, { kind: 'bars' }> = { kind: 'bars', labels: DAYS, values: DAYS.map((_, i) => 100 + i), unit: '건', partialLast: false }
const lines: Extract<Viz, { kind: 'lines' }> = { kind: 'lines', labels: DAYS, series: [{ name: '내원', values: DAYS.map((_, i) => 100 + i) }], unit: '건' }
const stack: Extract<Viz, { kind: 'stack' }> = {
  kind: 'stack',
  labels: DAYS,
  series: [
    { name: '신환', values: DAYS.map(() => 10) },
    { name: '재진', values: DAYS.map(() => 50) },
  ],
}
const fall: Extract<Viz, { kind: 'waterfall' }> = {
  kind: 'waterfall',
  steps: [
    { label: '앞', value: 100_000_000 },
    { label: '내원 건수', value: -7_680_000 },
    { label: '한 번에 낸 돈', value: 1_910_000 },
    { label: '이번', value: 94_230_000 },
  ],
}
const SHAPES: readonly (readonly [string, (size: 'M' | 'L', narrow?: boolean) => ReactElement])[] = [
  ['막대', (size, narrow) => <BarsChart viz={bars} size={size} narrow={narrow} />],
  ['선', (size, narrow) => <LinesChart viz={lines} size={size} narrow={narrow} />],
  ['쌓은 막대', (size, narrow) => <StackChart viz={stack} size={size} narrow={narrow} />],
  ['증감 원인', (size, narrow) => <WaterfallChart viz={fall} size={size} narrow={narrow} />],
]
const widthOf = (root: ParentNode) => Number(root.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[2])
/** 같은 줄(y) 글이 차지하는 [왼쪽, 오른쪽] */
const spansOf = (root: ParentNode, pick: (text: SVGTextElement) => boolean) =>
  [...root.querySelectorAll('text')].filter(pick).map((text) => {
    const wide = textWidth(text.textContent ?? '', Number(text.getAttribute('font-size')))
    const x = Number(text.getAttribute('x'))
    const anchor = text.getAttribute('text-anchor')
    const left = anchor === 'middle' ? x - wide / 2 : anchor === 'end' ? x - wide : x
    return [left, left + wide] as const
  })
const apart = (spans: readonly (readonly [number, number])[]) => {
  const row = [...spans].sort((a, b) => a[0] - b[0])
  return row.every((span, i) => i === 0 || span[0] >= row[i - 1]![1])
}

describe('폰 · 태블릿 그래프 폭(phone-text REQ-21704)', () => {
  it.each(SHAPES)('AC-21704.10: 폰에서는 %s 그림 폭이 카드 폭과 같아 글자가 줄지 않는다', (_, chart) => {
    screenIs(412)
    for (const size of ['M', 'L'] as const) {
      const { container, unmount } = render(chart(size))
      cardIs(308)
      expect(widthOf(container)).toBe(308)
      unmount()
    }
    expect(boxes.size).toBe(0)
  })

  it.each(SHAPES)('AC-21704.10: 태블릿에서도 %s 그림 폭이 카드 폭을 따르되 PC 폭보다 넓어지지 않는다', (_, chart) => {
    screenIs(800)
    const { container } = render(chart('L'))
    cardIs(716)
    expect(widthOf(container)).toBe(716)
    cardIs(1200)
    expect(widthOf(container)).toBe(960)
    // 접힌 카드(폭 0)는 앞 폭을 지킨다
    cardIs(716)
    cardIs(0)
    expect(widthOf(container)).toBe(716)
  })

  it.each(SHAPES)('AC-21704.10: PC · 의원 비교 카드의 %s은 지금 그대로다', (_, chart) => {
    screenIs(1280)
    const wide = render(chart('M'))
    expect(boxes.size).toBe(0)
    expect(widthOf(wide.container)).toBe(456)
    const now = wide.container.innerHTML.replace(/plot[\w-]+|sbhatch[\w-]+/g, 'id')
    wide.unmount()
    // matchMedia가 없는 곳(서버 · 시험)과 같은 그림이다
    vi.stubGlobal('matchMedia', undefined)
    const bare = render(chart('M'))
    expect(bare.container.innerHTML.replace(/plot[\w-]+|sbhatch[\w-]+/g, 'id')).toBe(now)
    bare.unmount()
    screenIs(412)
    const compare = render(chart('M', true))
    expect(boxes.size).toBe(0)
    expect(widthOf(compare.container)).toBe(456)
  })

  it('AC-21704.10: 폰에서 아래 이름표와 막대 위 숫자는 서로 겹치지 않는 것만 쓰고, 가장 큰 값은 늘 쓴다', () => {
    screenIs(360)
    const { container } = render(<BarsChart viz={bars} size="M" />)
    cardIs(278)
    const isName = (text: SVGTextElement) => HOURS.includes(text.textContent ?? '')
    expect(apart(spansOf(container, isName))).toBe(true)
    expect(apart(spansOf(container, (text) => !isName(text)))).toBe(true)
    expect([...container.querySelectorAll('text')].map((text) => text.textContent)).toContain('1,772')
    cleanup()
    for (const chart of [<BarsChart key="b" viz={daily} size="M" />, <LinesChart key="l" viz={lines} size="M" />, <StackChart key="s" viz={stack} size="M" />]) {
      const drawn = render(chart)
      cardIs(278)
      const names = spansOf(drawn.container, (text) => DAYS.includes(text.textContent ?? ''))
      expect(names.length).toBeGreaterThan(2)
      expect(apart(names)).toBe(true)
      // 맨 끝을 빼면 같은 간격이다
      const shown = [...drawn.container.querySelectorAll('text')].map((text) => DAYS.indexOf(text.textContent ?? '')).filter((i) => i >= 0)
      expect(shown[0]).toBe(0)
      expect(shown.at(-1)).toBe(DAYS.length - 1)
      expect(new Set(shown.slice(1, -1).map((at, k) => at - shown[k]!)).size).toBe(1)
      drawn.unmount()
    }
  })

  it('AC-21704.10: 깊이 보기의 선 그림 둘도 폰에서 칸 폭으로 짜고, PC에서는 600 그대로다', () => {
    const days = toDeepDays(madeYears(), [])
    for (const Card of [ShiftCard, RollCard]) {
      screenIs(412)
      const phone = render(<Card days={days} end="2026-12-24" measure="visits" gaps />)
      cardIs(308)
      expect(widthOf(phone.container)).toBe(308)
      phone.unmount()
      screenIs(1280)
      const wide = render(<Card days={days} end="2026-12-24" measure="visits" gaps />)
      expect(boxes.size).toBe(0)
      expect(widthOf(wide.container)).toBe(600)
      wide.unmount()
    }
  })

  it('AC-21704.10: 작은 선(글자 없음)은 폭을 재지 않는다', () => {
    screenIs(412)
    render(<SparkChart viz={{ kind: 'spark', values: [1, 2, 3], partialLast: false }} size="S" />)
    expect(boxes.size).toBe(0)
  })
})
