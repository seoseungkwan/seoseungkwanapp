// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toDeepDays } from '@/lib/revenue/deep/days'
import { madeYears } from '@/lib/revenue/deep/fixture'
import type { Viz } from '@/types/statsBoard'
import { RollCard, ShiftCard } from '../../deep/Lines'
import { HeatBlock } from './Blocks'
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

  it.each(SHAPES)('AC-21704.10: 폰에서 단추를 눌러 인쇄하면 종이를 짜기 전에 %s 그림이 굳은 폭으로 돌아온다', (_, chart) => {
    screenIs(412)
    const at: number[] = []
    const { container } = render(
      <>
        <button type="button" onClick={() => {
          // window.print()가 하는 차례: 종이를 짜기 바로 전에 알리고, 창이 닫히면 다시 알린다
          window.dispatchEvent(new Event('beforeprint'))
          at.push(widthOf(container))
          window.dispatchEvent(new Event('afterprint'))
          at.push(widthOf(container))
        }}>
          인쇄
        </button>
        {chart('M')}
      </>,
    )
    cardIs(308)
    fireEvent.click(container.querySelector('button')!)
    expect(at).toEqual([456, 308])
  })

  it('AC-21704.10: 화면 폭이 바뀐 신호도 그 자리에서 바로 따른다', () => {
    let tell = () => {}
    let phone = true
    vi.stubGlobal('matchMedia', () => ({ get matches() { return phone }, addEventListener: (_: string, run: () => void) => { tell = run }, removeEventListener: () => {} }))
    const at: number[] = []
    const { container } = render(<><button type="button" onClick={() => { phone = false; tell(); at.push(widthOf(container)) }}>넓게</button><BarsChart viz={bars} size="M" /></>)
    cardIs(308)
    fireEvent.click(container.querySelector('button')!)
    expect(at).toEqual([456])
  })

  it('AC-21704.10: 막대 위 숫자는 옆의 더 높은 막대에 덮이지 않는다', () => {
    screenIs(360)
    // 큰 값 이름이 옆 숫자를 밀어내고 나면, 작은 값의 넓은 숫자가 가운데 막대 위로 걸치는 자료
    const values = Array.from({ length: 14 }, (_, i) => [9812, 7654, 3210, 1200][i % 4]!)
    const labels = values.map((_, i) => `${i + 1}일`)
    const { container } = render(<BarsChart viz={{ ...bars, labels, values }} size="M" />)
    cardIs(278)
    const tall = [...container.querySelectorAll('rect[data-grow]')].map((bar) => {
      const [x, y, w] = ['x', 'y', 'width'].map((name) => Number(bar.getAttribute(name)))
      return { left: x!, right: x! + w!, top: y! }
    })
    const said = [...container.querySelectorAll('text')].filter((text) => !labels.includes(text.textContent ?? ''))
    expect(said.length).toBeGreaterThan(2)
    for (const text of said) {
      const [[left, right]] = spansOf(text.parentElement!, (one) => one === text) as [readonly [number, number]]
      const under = Number(text.getAttribute('y'))
      for (const bar of tall) if (bar.left < right && bar.right > left) expect(bar.top, text.textContent ?? '').toBeGreaterThanOrEqual(under)
    }
  })

  it('AC-21704.10: 아주 좁은 칸의 증감 원인은 이름 · 값을 막대 위에 두어 막대 길이가 값을 따른다', () => {
    screenIs(360)
    const { container } = render(<WaterfallChart viz={fall} size="M" />)
    cardIs(200)
    const wide = [...container.querySelectorAll('rect')].map((bar) => Number(bar.getAttribute('width')))
    expect(wide[0]!).toBeGreaterThan(60)
    expect(wide[1]! / wide[0]!).toBeCloseTo(1_910_000 / 7_680_000, 1)
    // 이름 · 값과 막대가 같은 줄에 놓이지 않는다
    const [bar] = container.querySelectorAll('rect')
    const name = [...container.querySelectorAll('text')].find((text) => text.textContent === '내원 건수')!
    expect(Number(name.getAttribute('y'))).toBeLessThanOrEqual(Number(bar!.getAttribute('y')))
  })

  it('AC-21704.10: 폰 말풍선은 그림 안에 놓이고 줄이 바뀐다. PC는 한 줄 그대로다', () => {
    const four: Extract<Viz, { kind: 'lines' }> = { ...lines, series: ['가', '나', '다', '라'].map((name) => ({ name: `${name} 원장님`, values: DAYS.map((_, i) => 100 + i) })) }
    screenIs(412)
    const phone = render(<LinesChart viz={four} size="M" />)
    cardIs(308)
    for (const at of [0, 14, 29]) {
      fireEvent.mouseEnter(phone.container.querySelectorAll('rect[fill="transparent"]')[at]!)
      const box = phone.container.querySelector('foreignObject')!
      expect(Number(box.getAttribute('x'))).toBeGreaterThanOrEqual(0)
      expect(Number(box.getAttribute('x')) + Number(box.getAttribute('width'))).toBeLessThanOrEqual(308)
      expect(box.querySelector('[data-tip]')!.className.split(' ')).not.toContain('whitespace-nowrap')
    }
    phone.unmount()
    screenIs(1280)
    const wide = render(<LinesChart viz={four} size="M" />)
    fireEvent.mouseEnter(wide.container.querySelectorAll('rect[fill="transparent"]')[14]!)
    expect(wide.container.querySelector('[data-tip]')!.className.split(' ')).toContain('whitespace-nowrap')
  })

  it('AC-21704.11: 원장님별 시간표는 칸 수와 글 폭만큼 최소 폭을 두고 그 표만 밀린다', () => {
    const heat = (cols: number): Extract<Viz, { kind: 'heat' }> => ({ kind: 'heat', rows: ['9시'], cols: Array.from({ length: cols }, (_, i) => `${i + 1}원장님`), cells: [Array.from({ length: cols }, () => 12.3)], unit: '명' })
    const least = (cols: number) => {
      const { container, unmount } = render(<HeatBlock viz={heat(cols)} />)
      const table = container.querySelector('table')!
      expect(table.className).toContain('not-print:max-md:min-w-(--heat)')
      expect(table.parentElement!.className).toContain('not-print:max-md:overflow-x-auto')
      const px = parseInt(table.style.getPropertyValue('--heat'))
      unmount()
      return px
    }
    // 이름 '1원장님'이 들어갈 폭 × 칸 수
    expect(least(8)).toBeGreaterThan(8 * textWidth('1원장님', 12))
    expect(least(8) - least(4)).toBeGreaterThan(4 * textWidth('1원장님', 12))
  })

  it('AC-21704.10: 작은 선(글자 없음)은 폭을 재지 않는다', () => {
    screenIs(412)
    render(<SparkChart viz={{ kind: 'spark', values: [1, 2, 3], partialLast: false }} size="S" />)
    expect(boxes.size).toBe(0)
  })
})
