// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardCtx, ItemSize, Viz as VizModel } from '@/types/statsBoard'
import { Viz, type VizMode } from './Viz'

// 비교할 쪽을 함께 그리는 그림(spec stats-compare TASK-4, REQ-12609, design.md §9 '새 그림', 시안 docs/mockups/stats-compare의 pair · bars · lines):
// 두 줄 막대(pair) · 카드 폭 두 줄(wide) · 나란히 선 회색 막대(bars.prev · stack.prev) · 가로 막대 아래 얇은 회색 줄(hbars pairNames).
// 이름 · 숫자는 모두 지어낸 값이다

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const SIZES: ItemSize[] = ['S', 'M', 'L']
type Of<K extends VizModel['kind']> = Extract<VizModel, { kind: K }>

const draw = (viz: VizModel, size: ItemSize = 'M', mode: VizMode = 'stats') => render(<Viz viz={viz} size={size} ctx={ALL} mode={mode} readOnly={false} />).container
const html = (viz: VizModel, size: ItemSize = 'M', mode: VizMode = 'stats') => renderToStaticMarkup(<Viz viz={viz} size={size} ctx={ALL} mode={mode} readOnly={false} />)
const cls = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const num = (el: Element, name: string) => Number(el.getAttribute(name))
const widths = (root: Element) => [...root.querySelectorAll<HTMLElement>('.gw')].map((el) => el.style.width)
/** 범례 [네모 색, 이름] */
const legend = (root: Element) =>
  [...root.querySelectorAll('i[aria-hidden="true"]')].filter((i) => cls(i).includes('size-2.5')).map((i) => [cls(i).filter((name) => /^(bg|text)-/.test(name)).join(' '), i.parentElement!.textContent])
/** 눈에는 안 보이고 화면 읽기로만 들리는 줄 */
const said = (root: Element) => [...root.querySelectorAll('ul.sr-only > li')].map((li) => li.textContent)

// ── 두 줄 막대 ──────────────────────────────────────────

const PAIR: Of<'pair'> = { kind: 'pair', rows: [{ name: '12/4 (금)', value: 26, text: '26명' }, { name: '12/11 (금)', value: 31, text: '31명' }] }
/** 줄마다 [이름, 값 글, 막대] */
const lines = (root: Element) => [...root.querySelectorAll('[title]')]

describe('AC-12609.1: 작은 카드 두 줄 막대', () => {
  it('AC-12609.1: 위 줄은 비교할 쪽(회색), 아래 줄은 보는 쪽(파랑)이고 줄마다 이름 · 값 글이 있다', () => {
    const root = draw(PAIR, 'S')
    const [prev, now, ...rest] = lines(root)
    expect(rest).toHaveLength(0)
    expect([prev!.textContent, now!.textContent]).toEqual(['12/4 (금)26명', '12/11 (금)31명'])
    expect(cls(prev!.querySelector('.gw'))).toEqual(expect.arrayContaining(['gw', 'block', 'h-full', 'bg-chart-prev']))
    expect(cls(now!.querySelector('.gw'))).toEqual(expect.arrayContaining(['gw', 'block', 'h-full', 'bg-accent']))
    expect(root.querySelectorAll('.gw')).toHaveLength(2)
  })

  it('AC-12609.1: 눈금은 두 값을 함께 본다(큰 쪽 100%)', () => {
    expect(widths(draw(PAIR, 'S'))).toEqual(['83.9%', '100%'])
    cleanup()
    expect(widths(draw({ ...PAIR, rows: [{ ...PAIR.rows[0]!, value: 40 }, { ...PAIR.rows[1]!, value: 10 }] }, 'S'))).toEqual(['100%', '25%'])
  })

  it('AC-12609.1: 비교 값이 없으면 빈 막대 + 모델이 준 글(–)이고, 보는 쪽 막대는 그대로다', () => {
    const root = draw({ ...PAIR, rows: [{ name: '12/5 (토)', value: null, text: '–' }, PAIR.rows[1]!] }, 'S')
    expect(widths(root)).toEqual(['0%', '100%'])
    expect(lines(root)[0]!.textContent).toBe('12/5 (토)–')
  })

  it('AC-12609.1: 0보다 크면 아주 작아도 2%는 보이고, 0 · 음수 · 끝나지 않는 수는 막대가 없다', () => {
    const at = (value: number) => widths(draw({ ...PAIR, rows: [{ name: '10월', value, text: '글' }, { name: '11월', value: 9000, text: '9,000명' }] }, 'S'))[0]
    expect(at(1)).toBe('2%')
    cleanup()
    for (const value of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(at(value), String(value)).toBe('0%')
      cleanup()
    }
    // 둘 다 0이어도 NaN이 없다
    expect(widths(draw({ kind: 'pair', rows: [{ name: '가', value: 0, text: '0명' }, { name: '나', value: 0, text: '0명' }] }, 'S'))).toEqual(['0%', '0%'])
  })

  it('AC-12609.1: 좁은 카드라 다른 해의 하루 이름은 요일을 뺀다(올해 날 · 주 · 달 이름은 그대로, 뺀 요일은 마우스 글에 있음)', () => {
    const shown = (name: string) => {
      const row = lines(draw({ ...PAIR, rows: [{ ...PAIR.rows[0]!, name }, PAIR.rows[1]!] }, 'S'))[0]!
      const out = [row.firstElementChild!.textContent, row.getAttribute('title')]
      cleanup()
      return out
    }
    expect(shown('2025년 12/11 (목)')).toEqual(['2025년 12/11', '2025년 12/11 (목) · 26명'])
    expect(shown('12/4 (금)')).toEqual(['12/4 (금)', '12/4 (금) · 26명'])
    expect(shown('2025년 12/8 주')[0]).toBe('2025년 12/8 주')
    expect(shown('2025년 11월')[0]).toBe('2025년 11월')
  })

  it('AC-12609.1: 이름 · 값은 한 글자도 자르지 않고 줄을 바꾸지 않는다 — 좁은 카드(1024, 안쪽 130px)의 한 줄에 안 들어갈 만큼 길면 두 줄 모두 값이 막대 옆으로 내려간다', () => {
    const narrow = (pair: Of<'pair'>) => {
      const root = draw(pair, 'S')
      expect(cls(root.firstElementChild)).toContain('@container')
      const out = lines(root).map((row) => [...row.children].map((el) => cls(el).filter((name) => name.startsWith('@max-'))))
      for (const row of lines(root)) {
        expect(cls(row)).toEqual(expect.arrayContaining(['whitespace-nowrap', 'text-caption']))
        for (const el of [row, ...row.children]) expect(cls(el)).not.toContain('truncate')
      }
      cleanup()
      return out
    }
    const row = (name: string, text: string) => ({ name, value: 10, text })
    const none = [[[], [], []], [[], [], []]]
    // 한 줄에 들어가는 보통 글: 넓든 좁든 이름 ↔ 값 아래 막대
    expect(narrow(PAIR)).toEqual(none)
    expect(narrow({ kind: 'pair', rows: [row('2025년 12/11 (목)', '13.2만원'), row('12/11 (금)', '14.8만원')] })).toEqual(none)
    expect(narrow({ kind: 'pair', rows: [row('2025년 11월', '1,234명'), row('11월', '1,310명')] })).toEqual(none)
    // 작년 이름 + 네 자리 만원 · 억: 한 줄이라도 길면 두 줄 모두 같은 모양(막대 바탕 폭도 같음)
    for (const [name, text] of [['2025년 12/11 (목)', '1,300만원'], ['2025년 12/8 주', '7,345만원'], ['2025년 11월', '3억 4,567만원']] as const) {
      const [prev, now] = narrow({ kind: 'pair', rows: [row(name, text), row('11월', '10만원')] })
      expect(prev, name).toEqual([['@max-[12rem]:col-span-2'], ['@max-[12rem]:order-last'], expect.arrayContaining(['@max-[12rem]:col-span-1', '@max-[12rem]:self-center'])])
      expect(now, name).toEqual(prev)
    }
  })

  it('AC-12609.1: 막대는 다른 가로 막대처럼 차례(--i)대로 움직인다', () => {
    expect([...draw(PAIR, 'S').querySelectorAll<HTMLElement>('.gw')].map((el) => el.style.getPropertyValue('--i'))).toEqual(['0', '1'])
  })
})

// ── 나란히 선 막대 ──────────────────────────────────────

const BARS: Of<'bars'> = {
  kind: 'bars',
  labels: ['월', '화', '수'],
  values: [12, 9, 20],
  unit: '명',
  partialLast: false,
  prev: { name: '10/19 주', nowName: '11/30 주', values: [10, null, 5] },
}
const STACK: Of<'stack'> = {
  kind: 'stack',
  labels: ['월', '화'],
  series: [{ name: '신환', values: [4, 2] }, { name: '90일초진', values: [3, 0] }, { name: '재진', values: [53, 48] }],
  prev: { name: '10/19 주', values: [66, null] },
}
const isPrev = (rect: Element) => cls(rect).includes('text-chart-prev')
const bottom = (rect: Element) => num(rect, 'y') + num(rect, 'height')

describe('AC-12609.2: 막대마다 이름이 같은 자리에 회색 막대가 나란히 선다', () => {
  it('AC-12609.2: 칸마다 왼쪽 회색(비교할 쪽) · 오른쪽 파랑(보는 쪽)이고 같은 바닥에서 선다', () => {
    const root = draw(BARS)
    const bars = [...root.querySelectorAll('rect.gb')]
    expect(bars.map(isPrev)).toEqual([true, false, false, true, false])
    const [p0, n0, n1, p2, n2] = bars as [Element, Element, Element, Element, Element]
    for (const bar of [n0, n1, n2]) expect(cls(bar)).toContain('text-accent')
    // 사이 3px로 붙어 서고 겹치지 않는다
    for (const [p, n] of [[p0, n0], [p2, n2]] as const) expect(Math.abs(num(n, 'x') - num(p, 'x') - num(p, 'width') - 3)).toBeLessThanOrEqual(0.11)
    for (const bar of bars) expect(Math.abs(bottom(bar) - 166)).toBeLessThanOrEqual(0.11)
    // 화요일은 비교 값이 없어 회색이 없지만 자리는 둔다(파랑이 가운데로 오지 않음)
    expect(Math.abs(num(n2, 'x') - num(n1, 'x') - (num(n1, 'x') - num(n0, 'x')))).toBeLessThanOrEqual(0.11)
  })

  it('AC-12609.2: 눈금은 두 쪽을 함께 본다', () => {
    const tall = draw({ ...BARS, prev: { ...BARS.prev!, values: [40, null, 5] } })
    const [p0, n0] = [...tall.querySelectorAll('rect.gb')]
    expect(num(n0!, 'height') / num(p0!, 'height')).toBeCloseTo(12 / 40, 2)
    expect(num(p0!, 'y')).toBeGreaterThanOrEqual(0)
  })

  it('AC-12609.2: 칸 열넷까지는 두 막대 모두 위에 값 글이 있고(없는 값은 글도 없음), 넘으면 없다', () => {
    const texts = (viz: VizModel) => {
      const root = draw(viz, 'L')
      const out = [...root.querySelectorAll('svg text.gf')].map((el) => el.textContent)
      cleanup()
      return out
    }
    expect(texts(BARS)).toEqual(['10', '12', '9', '5', '20'])
    const many = (n: number): VizModel => ({ ...BARS, labels: Array.from({ length: n }, (_, i) => `${i + 9}시`), values: Array.from({ length: n }, () => 3), prev: { ...BARS.prev!, values: Array.from({ length: n }, () => 4) } })
    expect(texts(many(14))).toHaveLength(28)
    expect(texts(many(15))).toEqual([])
  })

  it('AC-12609.2: 값 글은 서로 겹치지 않는다 — 칸 반에 들어가면 제 막대 위, 안 들어가면 두 막대 위 두 줄(위 비교할 쪽 · 아래 보는 쪽), 칸보다 길면 쓰지 않는다', () => {
    const of = (n: number, value: number): VizModel => ({
      ...BARS,
      labels: Array.from({ length: n }, (_, i) => `${i + 9}시`),
      values: Array.from({ length: n }, () => value),
      prev: { ...BARS.prev!, values: Array.from({ length: n }, () => value) },
    })
    const spots = (viz: VizModel) => {
      const root = draw(viz, 'M')
      const out = [...root.querySelectorAll('svg text.gf')].map((el) => ({ x: num(el, 'x'), y: num(el, 'y'), gray: cls(el).includes('text-st-muted') }))
      cleanup()
      return out
    }
    // 칸 12 · 두 자리: 나란히(같은 높이, 다른 x)
    const side = spots(of(12, 18))
    expect(side).toHaveLength(24)
    expect(side[0]!.y).toBe(side[1]!.y)
    expect(side[0]!.x).toBeLessThan(side[1]!.x)
    // 칸 12 · 세 자리: 칸 가운데에 두 줄, 위가 회색
    const stacked = spots(of(12, 188))
    expect(stacked).toHaveLength(24)
    expect(stacked[0]!.x).toBe(stacked[1]!.x)
    expect(stacked[1]!.y - stacked[0]!.y).toBeGreaterThanOrEqual(12)
    expect([stacked[0]!.gray, stacked[1]!.gray]).toEqual([true, false])
    for (const spot of [...side, ...stacked]) expect(spot.y).toBeGreaterThan(8)
    // 칸 12 · 여섯 자리: 칸보다 길다
    expect(spots(of(12, 123456))).toEqual([])
    // 두 줄 쓰기에서 한쪽만 있으면 그 막대 위(칸 가운데가 아님)
    const alone = spots({ ...(of(12, 188) as Of<'bars'>), prev: { ...BARS.prev!, values: [188] } })
    expect(alone[2]!.x).toBeGreaterThan(stacked[3]!.x)
    expect(alone[2]!.y).toBe(stacked[3]!.y)
    // 비율 글은 '%'까지 친다: 칸 6(칸 반 37px)에서 네 자리 숫자는 나란히, '44.8%'보다 긴 '100.0%'는 두 줄
    const rates = (value: number) => spots({ ...(of(6, value) as Of<'bars'>), unit: '%' })
    expect(rates(44.8)[0]!.x).toBeLessThan(rates(44.8)[1]!.x)
    expect(rates(100)[0]!.x).toBe(rates(100)[1]!.x)
  })

  it('AC-12609.2: 범례는 비교 이름(회색) · 보는 이름(막대 색) 차례다', () => {
    expect(legend(draw(BARS))).toEqual([['bg-chart-prev', '10/19 주'], ['text-accent bg-current', '11/30 주']])
    cleanup()
    expect(legend(draw({ ...BARS, color: 'st-ret' }))[1]).toEqual(['text-st-ret bg-current', '11/30 주'])
  })

  it('AC-12609.2: 한쪽에만 있는 이름도 빠지지 않는다 — 보는 쪽이 null이면 회색만 서고 이름표는 남는다', () => {
    const root = draw({ ...BARS, values: [null, 9, 20], prev: { ...BARS.prev!, values: [10, 8, 5] } })
    const bars = [...root.querySelectorAll('rect.gb')]
    expect(bars.map(isPrev)).toEqual([true, true, false, true, false])
    expect([...root.querySelectorAll('svg text:not(.gf)')].map((el) => el.textContent)).toEqual(['월', '화', '수'])
    // 회색의 자리(칸 왼쪽)는 파랑이 없어도 같다
    expect(Math.abs(num(bars[1]!, 'x') - num(bars[0]!, 'x') - (num(bars[3]!, 'x') - num(bars[1]!, 'x')))).toBeLessThanOrEqual(0.11)
  })

  it('AC-12609.2: 하루끼리(칸 하나 · 이름표 없음)도 한 쌍이고 마우스 글에 빈 줄이 없다', () => {
    const root = draw({ ...BARS, labels: [''], values: [31], prev: { name: '12/4 (금)', nowName: '12/11 (금)', values: [26] } }, 'L')
    expect(root.querySelectorAll('rect.gb')).toHaveLength(2)
    expect(root.querySelector('svg title')!.textContent).toBe('12/4 (금) · 26명\n12/11 (금) · 31명')
    expect(said(root)).toEqual(['12/4 (금) · 26명 · 12/11 (금) · 31명'])
  })

  it('AC-12609.2: 음수 · 끝나지 않는 수 · 길이가 다른 값도 안전하다', () => {
    for (const size of SIZES) {
      const odd = html({ ...BARS, values: [Number.NaN, -3], prev: { ...BARS.prev!, values: [Number.POSITIVE_INFINITY, -1, 0, 7] } }, size)
      expect(odd, size).not.toMatch(/NaN|undefined|Infinity/)
      expect(odd, size).not.toMatch(/height="-/)
    }
  })

  it('AC-12609.2: 작은 카드(48px 상자)에서는 그림이 48px이고 보이는 범례 · 글이 없다(이름은 마우스 · 화면 읽기 글에)', () => {
    const root = draw(BARS, 'S')
    expect(root.querySelector('svg')!.getAttribute('height')).toBe('48')
    expect(legend(root)).toEqual([])
    expect(root.querySelectorAll('svg text')).toHaveLength(0)
    expect(said(root)[0]).toBe('월 · 10/19 주 10명 · 11/30 주 12명')
  })

  it('AC-12609.2: 중간 카드는 그림 + 범례가 220px 안이다(범례 한 줄 22px)', () => {
    for (const viz of [BARS, STACK]) {
      expect(Number(draw(viz).querySelector('svg')!.getAttribute('height')) + 22).toBeLessThanOrEqual(220)
      cleanup()
    }
  })
})

// ── 가로 막대 아래 얇은 회색 줄 ─────────────────────────

const HBARS: Of<'hbars'> = {
  kind: 'hbars',
  pairNames: ['10월', '11월'],
  rows: [
    { label: '도수치료', value: 60, text: '60건', prev: { value: 80, text: '80건' } },
    { label: '체외충격파', value: 20, text: '20건', prev: null },
  ],
}
const rowsOf = (root: Element) => [...root.querySelectorAll('[title]')].filter((el) => el.querySelector('.gw') !== null)

describe('AC-12609.2: 가로 막대는 줄마다 아래에 얇은 회색 막대와 비교 값 글이 있다', () => {
  it('AC-12609.2: 줄 차례는 이름 → 보는 값 → 파란 막대 → 얇은 회색 막대 → 비교 값이고 눈금은 두 쪽을 함께 본다', () => {
    const root = draw(HBARS)
    const [row] = rowsOf(root)
    const fills = [...row!.querySelectorAll<HTMLElement>('.gw')]
    expect(fills.map((el) => el.style.width)).toEqual(['75%', '100%'])
    expect(cls(fills[0])).toContain('bg-accent')
    expect(cls(fills[1])).toContain('bg-chart-prev')
    expect(cls(fills[0]!.parentElement)).toContain('h-3')
    expect(cls(fills[1]!.parentElement)).toContain('h-1.5')
    expect(row!.lastElementChild!.textContent).toContain('80건')
    expect(cls(row!.lastElementChild)).toContain('text-st-muted')
    expect(fills[0]!.compareDocumentPosition(fills[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-12609.2: 비교할 쪽에 없는 이름(null · 안 적음)이면 빈 막대 + –다', () => {
    for (const prev of [null, undefined]) {
      const root = draw({ ...HBARS, rows: [HBARS.rows[0]!, { ...HBARS.rows[1]!, prev }] })
      const row = rowsOf(root)[1]!
      expect([...row.querySelectorAll<HTMLElement>('.gw')].map((el) => el.style.width)).toEqual(['25%', '0%'])
      expect(row.lastElementChild!.textContent).toMatch(/–$/)
      cleanup()
    }
  })

  it('AC-12609.2: 줄 기준(max)이 있으면 두 막대 모두 그 기준이고, keepNames면 이름을 끊지 않는다', () => {
    const root = draw({ ...HBARS, keepNames: true, rows: [{ label: '황보다온누리', value: 30, text: '30.0%', max: 100, prev: { value: 45, text: '45.0%' } }] }, 'S')
    const [row] = rowsOf(root)
    expect(widths(root)).toEqual(['30%', '45%'])
    expect(cls(row)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', '@2xs:grid']))
    expect(cls(row!.firstElementChild)).toEqual(expect.arrayContaining(['whitespace-nowrap', 'flex-[1_0_auto]']))
    for (const el of [...row!.children].slice(2)) expect(cls(el)).toContain('basis-full')
  })

  it('AC-12609.2: 넓을 때는 이름 | 막대 | 값 세 칸 그대로이고 회색 막대 · 비교 값이 같은 칸의 둘째 줄에 선다', () => {
    const [row] = rowsOf(draw(HBARS))
    const [label, value, bar, prevBar, prevText] = [...row!.children]
    expect(cls(row)).toEqual(expect.arrayContaining(['grid', 'grid-cols-[minmax(0,1fr)_auto]', '@2xs:grid-cols-[104px_minmax(0,1fr)_auto]']))
    expect(cls(label)).toEqual(expect.arrayContaining(['@2xs:col-start-1', '@2xs:row-start-1']))
    expect(cls(bar)).toEqual(expect.arrayContaining(['@2xs:col-start-2', '@2xs:row-start-1']))
    expect(cls(value)).toEqual(expect.arrayContaining(['@2xs:col-start-3', '@2xs:row-start-1']))
    expect(cls(prevBar)).toEqual(expect.arrayContaining(['@2xs:col-start-2', '@2xs:row-start-2']))
    expect(cls(prevText)).toEqual(expect.arrayContaining(['@2xs:col-start-3', '@2xs:row-start-2']))
  })

  it('AC-12609.2: 범례는 비교 이름(회색) · 보는 이름(파랑)이고, 줄 마우스 글에 두 쪽이 있다', () => {
    const root = draw(HBARS)
    expect(legend(root)).toEqual([['bg-chart-prev', '10월'], ['bg-accent', '11월']])
    expect(rowsOf(root).map((row) => row.getAttribute('title'))).toEqual(['도수치료\n10월 80건\n11월 60건', '체외충격파\n10월 –\n11월 20건'])
  })
})

// ── 신환 · 90일초진 · 재진(c19) ─────────────────────────

describe('AC-12609.4: 보는 쪽은 세 색, 비교할 쪽은 회색 하나', () => {
  it('AC-12609.4: 쌓은 막대 — 칸마다 왼쪽 회색 하나(합계) · 오른쪽 세 색이고 눈금은 두 합계를 함께 본다', () => {
    const root = draw(STACK, 'L')
    const bars = [...root.querySelectorAll('rect.gb')]
    expect(bars.map((bar) => cls(bar).find((name) => name.startsWith('text-')))).toEqual(['text-chart-prev', 'text-st-doc-1', 'text-st-doc-2', 'text-st-doc-3', 'text-st-doc-1', 'text-st-doc-3'])
    const [gray, a, b, c] = bars
    const stacked = [a!, b!, c!].reduce((sum, bar) => sum + num(bar, 'height'), 0)
    expect(stacked / num(gray!, 'height')).toBeCloseTo(60 / 66, 2)
    for (const bar of [a!, b!, c!]) expect(num(bar, 'x')).toBeGreaterThan(num(gray!, 'x') + num(gray!, 'width'))
    // 두 합계가 막대 위 글로
    expect([...root.querySelectorAll('svg text.gf')].map((el) => el.textContent)).toEqual(['66', '60', '50'])
  })

  it('AC-12609.4: 쌓은 막대 범례 앞에 비교 이름(회색)이 더해진다', () => {
    expect(legend(draw(STACK, 'L'))).toEqual([['bg-chart-prev', '10/19 주'], ['bg-st-doc-1', '신환'], ['bg-st-doc-2', '90일초진'], ['bg-st-doc-3', '재진']])
  })

  const WIDE: Of<'pair'> = {
    kind: 'pair',
    wide: true,
    legend: ['신환', '90일초진', '재진'],
    rows: [{ name: '12/4 (금)', value: 40, text: '40건' }, { name: '12/11 (금)', value: 50, text: '50건', parts: [5, 0, 45] }],
  }

  it('AC-12609.4: 하루끼리는 카드 폭 두 줄 — 비교할 쪽 회색 하나, 보는 쪽은 종류별 색으로 나누고 길이는 두 합계를 함께 본다', () => {
    const root = draw(WIDE, 'L')
    const fills = [...root.querySelectorAll<HTMLElement>('.gw')]
    expect(fills.map((el) => el.style.width)).toEqual(['80%', '100%'])
    const tones = fills.map((el) => [...el.children].map((part) => [cls(part).find((name) => name.startsWith('bg-')), (part as HTMLElement).style.flexGrow]))
    expect(tones).toEqual([[['bg-chart-prev', '1']], [['bg-st-doc-1', '5'], ['bg-st-doc-3', '45']]])
    expect(legend(root)).toEqual([['bg-chart-prev', '12/4 (금)'], ['bg-st-doc-1', '신환'], ['bg-st-doc-2', '90일초진'], ['bg-st-doc-3', '재진']])
  })

  it('AC-12609.4: 넓은 두 줄은 다른 해의 요일도 그대로 쓰고, 비교 값이 없으면 빈 줄 + –이고 범례에 비교 이름이 없다', () => {
    const root = draw({ ...WIDE, rows: [{ name: '2025년 12/11 (목)', value: null, text: '–' }, WIDE.rows[1]!] }, 'L')
    expect(root.textContent).toContain('2025년 12/11 (목)')
    expect(root.textContent).toContain('–')
    expect(widths(root)[0]).toBe('0%')
    expect(legend(root).map(([, name]) => name)).toEqual(['신환', '90일초진', '재진'])
  })

  it('AC-12609.4: 나눌 종류가 없거나 모두 0이면 파란 막대 하나다', () => {
    for (const parts of [undefined, [], [0, 0, 0], [Number.NaN]]) {
      const root = draw({ ...WIDE, rows: [WIDE.rows[0]!, { ...WIDE.rows[1]!, parts }] }, 'L')
      expect([...root.querySelectorAll('.gw')[1]!.children].map((el) => cls(el).find((name) => name.startsWith('bg-'))), JSON.stringify(parts)).toEqual(['bg-accent'])
      cleanup()
    }
  })
})

// ── 화면 읽기 ───────────────────────────────────────────

describe('AC-12609.6: 두 쪽 이름과 값이 글로 읽힌다', () => {
  /** 화면 읽기가 듣는 글: 꾸밈(aria-hidden)을 뺀 나머지 */
  const heard = (root: Element) => {
    const copy = root.cloneNode(true) as Element
    for (const el of copy.querySelectorAll('[aria-hidden="true"]')) el.remove()
    return copy.textContent ?? ''
  }

  it('AC-12609.6: 두 줄 막대는 이름 · 값이 보이는 글 그대로 읽힌다', () => {
    expect(heard(draw(PAIR, 'S'))).toBe('12/4 (금)26명12/11 (금)31명')
  })

  it('AC-12609.6: 넓은 두 줄은 종류별 숫자도 읽힌다', () => {
    const root = draw({ kind: 'pair', wide: true, legend: ['신환', '재진'], rows: [{ name: '12/4 (금)', value: 40, text: '40건' }, { name: '12/11 (금)', value: 50, text: '50건', parts: [5, 45] }] }, 'L')
    for (const text of ['12/4 (금)', '40건', '12/11 (금)', '50건', '신환 5 · 재진 45']) expect(heard(root)).toContain(text)
  })

  it('AC-12609.6: 나란히 선 막대는 칸마다 한 줄 — "{칸} · {비교 이름} {값} · {보는 이름} {값}", 없는 값은 –', () => {
    for (const size of SIZES) {
      const root = draw(BARS, size)
      expect(root.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
      expect(said(root), size).toEqual(['월 · 10/19 주 10명 · 11/30 주 12명', '화 · 10/19 주 – · 11/30 주 9명', '수 · 10/19 주 5명 · 11/30 주 20명'])
      // 마우스 글은 같은 말을 줄마다
      expect([...root.querySelectorAll('svg title')].map((el) => el.textContent)).toEqual(said(root).map((line) => line!.replaceAll(' · ', '\n')))
      cleanup()
    }
  })

  it('AC-12609.6: 쌓은 막대는 칸마다 비교할 쪽 합계와 보는 쪽 합계 · 종류별 숫자가 읽힌다', () => {
    const root = draw(STACK, 'L')
    expect(said(root)).toEqual(['월 · 10/19 주 66 · 합계 60 · 신환 4 · 90일초진 3 · 재진 53', '화 · 10/19 주 – · 합계 50 · 신환 2 · 90일초진 0 · 재진 48'])
    expect(root.querySelector('svg title')!.textContent).toBe('월\n10/19 주 66\n합계 60\n신환 4 · 90일초진 3 · 재진 53')
  })

  it('AC-12609.6: 가로 막대는 값 앞에 어느 쪽인지 읽어 준다(눈에는 안 보임)', () => {
    const [row] = rowsOf(draw(HBARS))
    expect(row!.textContent).toBe('도수치료11월 60건10월 80건')
    expect([...row!.querySelectorAll('.sr-only')].map((el) => el.textContent)).toEqual(['11월 ', '10월 '])
  })
})

// ── 새 칸이 없으면 그대로 ───────────────────────────────
// 이 기능을 넣기 전(f20bddca)에 뜬 글자. 이 값이 바뀌면 여러 날 · 보고 · 받는 HTML 그림이 바뀐 것이다

const SVG = 'width="100%" height="188" preserveAspectRatio="xMidYMid meet" aria-hidden="true" class="block overflow-visible"'
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 text-small @2xs:grid-cols-[104px_minmax(0,1fr)_auto] @2xs:gap-x-3 @2xs:gap-y-0'
const VALUE = 'text-right font-semibold whitespace-nowrap text-st-ink @2xs:order-last @2xs:min-w-16'
const BEFORE: [string, VizModel, string][] = [
  [
    '막대',
    { kind: 'bars', labels: ['1월', '2월'], values: [120, 30], unit: '건', partialLast: false },
    `<svg viewBox="0 0 456 188" ${SVG}><line x1="6" x2="450" y1="166.5" y2="166.5" stroke="currentColor" class="text-st-line-2"></line>` +
      '<g><rect class="gb text-accent" style="--i:0" x="94.0" y="28.3" width="46.0" height="137.7" rx="2" fill="currentColor"><title>1월 · 120건</title></rect>' +
      '<text class="gf text-st-ink-2" style="--i:0" x="117.0" y="22.3" text-anchor="middle" font-size="11" fill="currentColor">120</text>' +
      '<text x="117.0" y="182" text-anchor="middle" font-size="11" fill="currentColor" class="text-st-muted">1월</text></g>' +
      '<g><rect class="gb text-accent" style="--i:1" x="316.0" y="131.6" width="46.0" height="34.4" rx="2" fill="currentColor"><title>2월 · 30건</title></rect>' +
      '<text class="gf text-st-ink-2" style="--i:1" x="339.0" y="125.6" text-anchor="middle" font-size="11" fill="currentColor">30</text>' +
      '<text x="339.0" y="182" text-anchor="middle" font-size="11" fill="currentColor" class="text-st-muted">2월</text></g></svg>',
  ],
  [
    '쌓은 막대',
    { kind: 'stack', labels: ['12/1'], series: [{ name: '도수', values: [12] }, { name: '주사', values: [80] }] },
    '<div><div class="mb-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-caption text-st-muted">' +
      '<span class="inline-flex items-center gap-1.5"><i aria-hidden="true" class="inline-block size-2.5 bg-st-doc-1"></i>도수</span>' +
      '<span class="inline-flex items-center gap-1.5"><i aria-hidden="true" class="inline-block size-2.5 bg-st-doc-2"></i>주사</span></div>' +
      `<svg viewBox="0 0 456 188" ${SVG}><line x1="6" x2="450" y1="166.5" y2="166.5" stroke="currentColor" class="text-st-line-2"></line>` +
      '<g><title>12/1 · 합계 92\n도수 12 · 주사 80</title><rect class="gb text-st-doc-1" style="--i:0" x="208.0" y="146.6" width="40.0" height="19.4" fill="currentColor"></rect>' +
      '<rect class="gb text-st-doc-2" style="--i:1" x="208.0" y="16.9" width="40.0" height="129.6" fill="currentColor"></rect>' +
      '<text x="228.0" y="182" text-anchor="middle" font-size="11" fill="currentColor" class="text-st-muted">12/1</text></g></svg></div>',
  ],
  [
    '가로 막대',
    { kind: 'hbars', rows: [{ label: '도수', value: 34.4, text: '34.4%' }, { label: '주사', value: 21.2, text: '21.2%', max: 40 }] },
    '<div class="@container grid gap-2">' +
      `<div title="도수 · 34.4%" class="${ROW}"><span class="min-w-0 break-keep text-st-ink-2 [overflow-wrap:anywhere]">도수</span><span class="${VALUE}">34.4%</span>` +
      '<span class="col-span-2 h-3 overflow-clip bg-st-h0 @2xs:col-span-1"><span class="gw block h-full bg-accent" style="--i:0;width:100.0%"></span></span></div>' +
      `<div title="주사 · 21.2%" class="${ROW}"><span class="min-w-0 break-keep text-st-ink-2 [overflow-wrap:anywhere]">주사</span><span class="${VALUE}">21.2%</span>` +
      '<span class="col-span-2 h-3 overflow-clip bg-st-h0 @2xs:col-span-1"><span class="gw block h-full bg-accent" style="--i:1;width:53.0%"></span></span></div></div>',
  ],
  [
    '이름 안 끊는 가로 막대',
    { kind: 'hbars', keepNames: true, rows: [{ label: '김하늘', value: 41, text: '41명' }] },
    '<div class="@container grid gap-2"><div title="김하늘 · 41명" class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-small @2xs:grid @2xs:grid-cols-[104px_minmax(0,1fr)_auto] @2xs:items-center @2xs:gap-x-3 @2xs:gap-y-0">' +
      `<span class="min-w-0 break-keep text-st-ink-2 [overflow-wrap:anywhere] flex-[1_0_auto] whitespace-nowrap @2xs:whitespace-normal">김하늘</span><span class="${VALUE} ml-auto">41명</span>` +
      '<span class="basis-full h-3 overflow-clip bg-st-h0"><span class="gw block h-full bg-accent" style="--i:0;width:100.0%"></span></span></div></div>',
  ],
]

// 시안 B(ui-mockb AC-17205.4)는 막대에 움직임 표시(세로 막대 data-grow + 제 칸 바닥 fill-box · 가로 막대 data-stretch)만 더했다 → 그 표시를 빼고 견준다
const withoutMockb = (text: string) => text.replace(/ data-(?:grow|stretch)=""/g, '').replace(/ \[transform-box:fill-box\]/g, '')

describe('AC-12609.2: 비교할 쪽이 없는 그림은 이 기능 앞과 한 글자도 같다(여러 날 · 보고 · 받는 HTML)', () => {
  for (const [name, viz, before] of BEFORE)
    it(`AC-12609.2 · AC-17205.4: ${name}`, () => {
      for (const mode of ['stats', 'preview', 'report'] as const) expect(withoutMockb(html(viz, 'M', mode)), mode).toBe(before)
    })
})
