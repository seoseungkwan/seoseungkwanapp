// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, TableModel } from '@/types/statsBoard'
import { Table } from './Table'

// 카드 표 그림(stats-board TASK-6, design.md §8, 시안 index.html table · rxTableHTML): 처음 10줄 + `모두 보기 ({n})` ↔ `10줄만 보기`(AC-10002.8),
// 머리 칸 누르기 줄 세우기 · ▸ 펼치기 · 줄 누르기(onRow) · 고른 처방 줄 파랗게 나머지 흐리게(AC-10005.4) · 0인 줄 접기(AC-10004.6)

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const bodyRows = (container: HTMLElement) => [...container.querySelectorAll('tbody tr')]
const firstCells = (container: HTMLElement) => bodyRows(container).map((tr) => tr.querySelector('td')?.textContent?.replace(/^[▸▾]/, ''))

const many = (n: number): TableModel => ({
  head: ['달', '내원'],
  rows: Array.from({ length: n }, (_, i) => [`${i + 1}번`, (i + 1) * 10]),
  lefts: [0],
})

const RX: TableModel = {
  head: ['처방', '환자', '매출', '30일'],
  rows: [
    ['물리치료', 742, '1억 9,400만원', '64.1%'],
    ['도수치료', 129, '3,120만원', '74.5%'],
    ['주사', 361, '2,480만원', '58.8%'],
  ],
  lefts: [0],
  rowKeys: ['tPT', 'tDS', 'tIJ'],
  children: {
    tDS: [
      ['DS030 도수치료 30분', 40, '1,092만원', '70.0%'],
      ['DS060 도수치료 60분', 89, '2,028만원', '76.1%'],
    ],
  },
}

describe('AC-10002.8: 큰 표는 처음 10줄만', () => {
  it('AC-10002.8: 25줄이면 10줄 + `모두 보기 (25)`, 누르면 다 보이고 `10줄만 보기`로 돌아간다', () => {
    const { container } = render(<Table table={many(25)} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(container)).toHaveLength(10)
    fireEvent.click(screen.getByRole('button', { name: '모두 보기 (25)' }))
    expect(bodyRows(container)).toHaveLength(25)
    fireEvent.click(screen.getByRole('button', { name: '10줄만 보기' }))
    expect(bodyRows(container)).toHaveLength(10)
    expect(screen.getByRole('button', { name: '모두 보기 (25)' })).toBeTruthy()
  })

  it('AC-10002.8: 10줄 이하면 단추가 없다', () => {
    const { container } = render(<Table table={many(10)} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(container)).toHaveLength(10)
    expect(screen.queryByRole('button', { name: /모두 보기/ })).toBeNull()
  })

  it('AC-10002.8: 첫 칸(lefts)은 왼쪽 맞춤, 숫자 칸은 오른쪽 맞춤이고 숫자는 쉼표로 쓴다', () => {
    const { container } = render(<Table table={{ head: ['달', '매출'], rows: [['11월', 1234567]], lefts: [0] }} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    const [label, value] = [...container.querySelectorAll('tbody td')]
    expect(label!.className).toContain('text-left')
    expect(value!.className).toContain('text-right')
    expect(value!.textContent).toBe('1,234,567')
    expect(container.querySelector('thead th')!.className).toContain('text-left')
  })
})

describe('TASK-6 표 그림: 머리 칸 줄 세우기 · ▸ 펼치기 · 줄 누르기', () => {
  it('AC-10002.8: 머리 칸을 누르면 그 칸으로 큰 차례, 다시 누르면 반대 차례 · 이름 칸은 가나다 차례다', () => {
    const { container } = render(<Table table={RX} sortable expandable={false} clickRows={false} ctx={ALL} />)
    expect(firstCells(container)).toEqual(['물리치료', '도수치료', '주사'])
    const head = screen.getByRole('button', { name: '환자' })
    fireEvent.click(head)
    expect(firstCells(container)).toEqual(['물리치료', '주사', '도수치료'])
    expect(head.closest('th')!.getAttribute('aria-sort')).toBe('descending')
    fireEvent.click(head)
    expect(firstCells(container)).toEqual(['도수치료', '주사', '물리치료'])
    expect(head.closest('th')!.getAttribute('aria-sort')).toBe('ascending')
    fireEvent.click(screen.getByRole('button', { name: '30일' }))
    expect(firstCells(container)).toEqual(['도수치료', '물리치료', '주사'])
    fireEvent.click(screen.getByRole('button', { name: '매출' }))
    expect(firstCells(container)).toEqual(['물리치료', '도수치료', '주사'])
    fireEvent.click(screen.getByRole('button', { name: '처방' }))
    expect(firstCells(container)).toEqual(['도수치료', '물리치료', '주사'])
  })

  it('AC-10002.8: 줄 세우기가 꺼진 표는 머리 칸이 단추가 아니다', () => {
    render(<Table table={RX} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(screen.queryByRole('button', { name: '환자' })).toBeNull()
  })

  it('AC-10002.8: ▸를 누르면 그 묶음 코드 줄이 아래에 펼쳐지고(▾) 다시 누르면 접힌다', () => {
    const { container } = render(<Table table={RX} sortable expandable clickRows={false} ctx={ALL} />)
    expect(bodyRows(container)).toHaveLength(3)
    const toggle = screen.getByRole('button', { name: '도수치료 코드 펼치기' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toBe('▸')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.textContent).toBe('▾')
    expect(firstCells(container)).toEqual(['물리치료', '도수치료', 'DS030 도수치료 30분', 'DS060 도수치료 60분', '주사'])
    fireEvent.click(toggle)
    expect(bodyRows(container)).toHaveLength(3)
    // 펼칠 코드 줄이 없는 묶음은 ▸가 없다
    expect(screen.queryByRole('button', { name: '물리치료 코드 펼치기' })).toBeNull()
  })

  it("AC-10005.2: 줄을 누르거나 Enter를 치면 onRow(줄 열쇠), 코드 줄은 'code:' + 코드이고 ▸는 줄 누르기가 아니다", () => {
    const onRow = vi.fn()
    const { container } = render(<Table table={RX} sortable expandable clickRows ctx={ALL} onRow={onRow} />)
    fireEvent.click(bodyRows(container)[1]!)
    expect(onRow).toHaveBeenLastCalledWith('tDS')
    fireEvent.keyDown(bodyRows(container)[2]!, { key: 'Enter' })
    expect(onRow).toHaveBeenLastCalledWith('tIJ')
    const calls = onRow.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: '도수치료 코드 펼치기' }))
    expect(onRow.mock.calls.length).toBe(calls)
    fireEvent.click(bodyRows(container)[3]!)
    expect(onRow).toHaveBeenLastCalledWith('code:DS060')
    expect(bodyRows(container)[0]!.getAttribute('tabindex')).toBe('0')
  })

  it('AC-10005.2 · AC-10034.3: 줄을 누르는 표는 아래에 쓰는 법 한 줄이 있다(§19-C 쉬운 말)', () => {
    render(<Table table={RX} sortable expandable clickRows ctx={ALL} onRow={() => {}} />)
    expect(screen.getByText('줄을 누르면 다른 카드도 그 처방 숫자로 바뀌어요 · ▸를 누르면 코드가 펼쳐져요 · 맨 위 칸 이름을 누르면 큰 차례로 줄 세워요')).toBeTruthy()
  })

  it('AC-10034.3: 펼치기 · 줄 세우기가 없는 표는 그 조각을 빼고 쓴다', () => {
    const { container } = render(<Table table={RX} sortable={false} expandable={false} clickRows ctx={ALL} onRow={() => {}} />)
    expect(container.querySelector('p')!.textContent).toBe('줄을 누르면 다른 카드도 그 처방 숫자로 바뀌어요')
    cleanup()
    const sorted = render(<Table table={RX} sortable expandable={false} clickRows ctx={ALL} onRow={() => {}} />)
    expect(sorted.container.querySelector('p')!.textContent).toBe('줄을 누르면 다른 카드도 그 처방 숫자로 바뀌어요 · 맨 위 칸 이름을 누르면 큰 차례로 줄 세워요')
  })

  it('AC-10002.8: 줄을 누르지 않는 표는 줄이 초점을 받지 않고 쓰는 법 줄이 없다', () => {
    const { container } = render(<Table table={RX} sortable expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(container)[0]!.getAttribute('tabindex')).toBeNull()
    expect(screen.queryByText(/줄을 누르면/)).toBeNull()
  })
})

describe('AC-10005.4: 고른 처방 줄은 파랗게, 나머지는 흐리게', () => {
  it('AC-10005.4: 묶음을 고르면 그 줄은 hi(accent-soft), 나머지 줄은 fade(st-muted)다', () => {
    const { container } = render(<Table table={RX} sortable={false} expandable clickRows ctx={{ ...ALL, rx: { kind: 'group', key: 'tDS' } }} />)
    const rows = bodyRows(container)
    expect(rows.map((tr) => tr.getAttribute('data-state'))).toEqual(['fade', 'hi', 'fade'])
    expect(rows[1]!.className).toContain('bg-accent-soft')
    expect(rows[0]!.className).toContain('text-st-muted')
  })

  it('AC-10005.4: 코드를 고르면 펼친 코드 줄 가운데 그 코드 줄이 hi다', () => {
    const { container } = render(<Table table={RX} sortable={false} expandable clickRows ctx={{ ...ALL, rx: { kind: 'code', code: 'DS060' } }} />)
    fireEvent.click(within(container).getByRole('button', { name: '도수치료 코드 펼치기' }))
    expect(bodyRows(container).map((tr) => tr.getAttribute('data-state'))).toEqual(['fade', 'fade', 'fade', 'hi', 'fade'])
  })

  it('AC-10005.4: 처방 전체이거나 고른 처방 줄이 표에 없으면 흐리게 하지 않는다', () => {
    const all = render(<Table table={RX} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(all.container).map((tr) => tr.getAttribute('data-state'))).toEqual([null, null, null])
    cleanup()
    const none = render(<Table table={RX} sortable={false} expandable={false} clickRows={false} ctx={{ ...ALL, rx: { kind: 'group', key: 'tZZ' } }} />)
    expect(bodyRows(none.container).map((tr) => tr.getAttribute('data-state'))).toEqual([null, null, null])
  })
})

describe('AC-10004.6: 0.0% 줄만 있는 표는 줄을 접는다', () => {
  it('AC-10004.6: 값 칸이 모두 0인 줄은 보이지 않고 수에도 들지 않는다', () => {
    const table: TableModel = {
      head: ['묶음', '몫', '건'],
      rows: [['물리', '12.5%', 3], ['도수', '0.0%', 0], ['주사', '0.0%', '–'], ['충격파', '1.0%', 1]],
      lefts: [0],
    }
    const { container } = render(<Table table={table} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(firstCells(container)).toEqual(['물리', '충격파'])
  })

  it('AC-10004.6: 모든 줄이 0이면 표를 그리지 않는다', () => {
    const table: TableModel = { head: ['묶음', '몫'], rows: [['도수', '0.0%'], ['주사', '0.0%']], lefts: [0] }
    const { container } = render(<Table table={table} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(container.innerHTML).toBe('')
  })
})

describe('AC-10004.7: 표에 NaN · undefined · Infinity 글자가 없다', () => {
  it('AC-10004.7: 끝나지 않는 수 · null · 모자란 칸은 –로 그린다', () => {
    const table: TableModel = {
      head: ['이름', '값', '몫'],
      rows: [['가', Number.NaN, null], ['나', Number.POSITIVE_INFINITY, 1.25], ['다', 3]],
      lefts: [0],
    }
    const { container } = render(<Table table={table} sortable expandable clickRows={false} ctx={ALL} />)
    fireEvent.click(screen.getByRole('button', { name: '값' }))
    expect(container.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
    expect(bodyRows(container)[0]!.querySelectorAll('td')).toHaveLength(3)
  })
})

// ── 표 머리 낱말 뜻(REQ-10031, design.md §16) ─────────

const TERM = ['underline', 'decoration-dotted', 'underline-offset-2', 'cursor-help']
const WORDS: TableModel = {
  head: ['처방', '신환 (명)', '재진 (건)', '내원 (건)', '한 번 평균 진료비', '매출'],
  rows: [
    ['도수', 3, 10, 13, '5만원', '65만원'],
    ['주사', 7, 2, 9, '3만원', '27만원'],
  ],
  lefts: [0],
}
const TIPS = [
  null,
  "신환: 비트 접수에 '신환'으로 표시된 내원이에요.",
  '재진: 신환 · 90일초진이 아닌 내원이에요.',
  '내원: 비트 외래 접수 한 건이에요.',
  '한 번 평균 진료비: 매출을 내원 건수로 나눈 값이에요.',
  null,
]

describe('AC-10031.2: 표 머리 칸이 낱말이면 뜻이 뜬다', () => {
  for (const sortable of [false, true]) {
    it(`AC-10031.2: 뒤 " (…)"를 뺀 머리 글이 낱말이면 점선 밑줄 · 도움말 커서 + title "{낱말}: {뜻}"(줄 세우기 ${sortable ? '켬' : '끔'})`, () => {
      const { container } = render(<Table table={WORDS} sortable={sortable} expandable={false} clickRows={false} ctx={ALL} />)
      const heads = [...container.querySelectorAll('thead th')]
      expect(heads.map((th) => th.textContent)).toEqual(WORDS.head)
      expect(heads.map((th) => th.querySelector('[title]')?.getAttribute('title') ?? null)).toEqual(TIPS)
      for (const th of heads) {
        const term = th.querySelector('[title]')
        if (term) {
          expect(term.getAttribute('class')!.split(/\s+/)).toEqual(expect.arrayContaining(TERM))
          expect(term.textContent).toBe(th.textContent)
        }
      }
      // 표 칸(몸)에는 글 상자가 없다
      expect(container.querySelectorAll('tbody [title]')).toHaveLength(0)
    })
  }

  it('AC-10031.2: 줄 세우기 단추 이름 · 누르기는 그대로다', () => {
    const { container } = render(<Table table={WORDS} sortable expandable={false} clickRows={false} ctx={ALL} />)
    fireEvent.click(screen.getByRole('button', { name: '신환 (명)' }))
    expect(firstCells(container)).toEqual(['주사', '도수'])
    expect(screen.getByRole('button', { name: '신환 (명)' }).closest('th')!.getAttribute('aria-sort')).toBe('descending')
  })
})
