// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, ItemSize, Viz as VizModel } from '@/types/statsBoard'
import { Viz } from './Viz'

// 카드 그림 하나(stats-board TASK-6, design.md §1 Viz · §8 'Viz 그림 높이'): Viz 종류 열넷을 한 곳에서 그린다.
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
  ],
  hbars: [
    { kind: 'hbars', rows: [{ label: '물리치료만', value: 34.4, text: '34.4%' }, { label: '주사', value: 21.2, text: '21.2%', max: 40 }] },
    { kind: 'hbars', rows: [{ label: '가', value: NAN, text: '–' }, { label: '나', value: INF, text: '–', max: 0 }] },
    { kind: 'hbars', rows: [] },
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
}

describe('AC-10004.7: 모든 Viz 종류 × 크기 셋에 NaN · undefined · Infinity 글자가 없다', () => {
  it('AC-10004.7: 종류 열넷이 모두 시험 자료에 있다', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(['bars', 'custom', 'donut', 'hbars', 'heat', 'lines', 'list', 'progress', 'spark', 'stack', 'stat4', 'table', 'tabs', 'waterfall'])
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

  it('AC-10004.3: 네 칸 숫자는 이름 · 숫자 · 변화 한 모양이다', () => {
    const { container } = render(<Viz viz={SAMPLES.stat4[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    expect(container.textContent).toContain('도수')
    expect(container.textContent).toContain('412건')
    expect(container.textContent).toContain('▲ 50건 +13.8%')
    expect(container.textContent).toContain('18.2%')
    expect(container.textContent).toContain('▼ 1.2%p')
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

  it('AC-10004.1: 폭포 그림은 처음 · 끝 칸이 합계이고 가운데 칸은 + / − 바뀐 값이다', () => {
    const { container } = render(<Viz viz={SAMPLES.waterfall[0]!} size="M" ctx={ALL} mode="stats" readOnly={false} />)
    const text = container.textContent!
    expect(text).toContain('11,800')
    expect(text).toContain('+420')
    expect(text).toContain('−80')
    expect(text).toContain('12,340')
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
