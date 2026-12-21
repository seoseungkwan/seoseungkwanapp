// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, GroupChart, TableModel } from '@/types/statsBoard'
import { Table } from './Table'

// 카드 표 그림(stats-board TASK-6, design.md §8, 시안 index.html table · rxTableHTML): 처음 12줄 + `모두 보기 ({n})` ↔ `12줄만 보기`(AC-10049.4가 AC-10002.8의 10줄을 대신함),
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

describe('AC-10049.4: 큰 표는 처음 12줄만(AC-10002.8의 10줄을 대신함)', () => {
  it('AC-10049.4 · AC-10002.8: 25줄이면 12줄 + `모두 보기 (25)`, 누르면 다 보이고 `12줄만 보기`로 돌아간다', () => {
    const { container } = render(<Table table={many(25)} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(container)).toHaveLength(12)
    fireEvent.click(screen.getByRole('button', { name: '모두 보기 (25)' }))
    expect(bodyRows(container)).toHaveLength(25)
    fireEvent.click(screen.getByRole('button', { name: '12줄만 보기' }))
    expect(bodyRows(container)).toHaveLength(12)
    expect(screen.getByRole('button', { name: '모두 보기 (25)' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '10줄만 보기' })).toBeNull()
  })

  it('AC-10049.4: 12줄이면 단추 없이 다 보인다(원장님 열 분 + 진료의 미지정 + 합계)', () => {
    const { container } = render(<Table table={many(12)} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(container)).toHaveLength(12)
    expect(screen.queryByRole('button', { name: /모두 보기|줄만 보기/ })).toBeNull()
  })

  it('AC-10049.4: 13줄이면 12줄 + `모두 보기 (13)`', () => {
    const { container } = render(<Table table={many(13)} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(container)).toHaveLength(12)
    expect(screen.getByRole('button', { name: '모두 보기 (13)' })).toBeTruthy()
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

// ── 두 줄 칸 · 칸 풍선 · split 표 줄 접기(REQ-10049, design.md §32 '그리기') ─────────

const cls = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const DOCS: TableModel = {
  head: ['원장님', '6월', '7월'],
  rows: [
    ['김하늘 · 신환 23명', '40.0% · 10/25명', '–'],
    ['이바다', '5.0% · 1/20명', 7],
    ['박구름 · 신환 4명', '100.0% · 3/3명', '0건'],
    ['최노을', '–', '555.0 · 222건 · 한 번 평균 2.5'],
  ],
  lefts: [0],
  split: true,
  tips: [
    [null, '신환 25명 중 10명이 다시 안 왔어요', null],
    [null, '신환 20명 중 1명이 다시 안 왔어요', ''],
    [null, '신환 3명 중 3명이 다시 안 왔어요', null],
    [null, '그 달 신환 없음', null],
  ],
}
const cellsOf = (container: HTMLElement, row: number) => [...bodyRows(container)[row]!.querySelectorAll('td')]

describe('AC-10049.1: split 표는 칸 글을 첫 ` · `에서 두 줄로 그린다', () => {
  it('AC-10049.1: 숫자 칸은 윗줄 block font-semibold · 아랫줄 block text-caption text-st-muted, 한 칸 안에 둘', () => {
    const { container } = render(<Table table={DOCS} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    const td = cellsOf(container, 0)[1]!
    const [top, sub] = [...td.children]
    expect(top!.textContent).toBe('40.0%')
    expect(cls(top)).toEqual(expect.arrayContaining(['block', 'font-semibold']))
    expect(sub!.textContent).toBe('10/25명')
    expect(cls(sub)).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-st-muted']))
    expect(td.children).toHaveLength(2)
    expect(td.textContent).toBe('40.0%10/25명')
  })

  it('AC-10049.1: 이름 칸(lefts)의 윗줄은 지금 굵기(font-semibold 없음) · 아랫줄은 작은 흐린 글', () => {
    const { container } = render(<Table table={DOCS} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    const [name] = cellsOf(container, 0)
    const [top, sub] = [...name!.children]
    expect(top!.textContent).toBe('김하늘')
    expect(cls(top)).toContain('block')
    expect(cls(top)).not.toContain('font-semibold')
    expect(sub!.textContent).toBe('신환 23명')
    expect(cls(sub)).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-st-muted']))
  })

  it('AC-10049.1: 첫 ` · `에서만 나누고 뒤 나머지는 모두 아랫줄이다', () => {
    const { container } = render(<Table table={DOCS} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    const td = cellsOf(container, 3)[2]!
    expect([...td.children].map((el) => el.textContent)).toEqual(['555.0', '222건 · 한 번 평균 2.5'])
  })

  it('AC-10049.1: ` · `가 없는 칸(– · 숫자 · 0건 · 이름만)은 한 줄 글 그대로다', () => {
    const { container } = render(<Table table={DOCS} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    const row1 = cellsOf(container, 1)
    expect(row1[0]!.textContent).toBe('이바다')
    expect(row1[0]!.children).toHaveLength(0)
    expect(row1[2]!.textContent).toBe('7')
    expect(row1[2]!.children).toHaveLength(0)
    expect(cellsOf(container, 0)[2]!.textContent).toBe('–')
    expect(cellsOf(container, 0)[2]!.children).toHaveLength(0)
    expect(cellsOf(container, 2)[2]!.textContent).toBe('0건')
    expect(cellsOf(container, 2)[2]!.children).toHaveLength(0)
  })

  it('AC-10049.1: split이 없거나 거짓이면 지금처럼 한 줄(칸 안에 나눈 글이 없다)', () => {
    for (const split of [undefined, false]) {
      const { container } = render(<Table table={{ ...DOCS, split }} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
      const td = cellsOf(container, 0)[1]!
      expect(td.textContent, String(split)).toBe('40.0% · 10/25명')
      expect(td.children, String(split)).toHaveLength(0)
      expect(cellsOf(container, 0)[0]!.textContent).toBe('김하늘 · 신환 23명')
      cleanup()
    }
  })

  it('AC-10049.1: 줄 세우기는 칸 글 전체의 첫 숫자로 한다(두 줄이어도) · 빈 칸은 늘 아래', () => {
    const { container } = render(<Table table={DOCS} sortable expandable={false} clickRows={false} ctx={ALL} />)
    fireEvent.click(screen.getByRole('button', { name: '6월' }))
    expect(bodyRows(container).map((tr) => tr.querySelector('td')!.textContent)).toEqual(['박구름신환 4명', '김하늘신환 23명', '이바다', '최노을'])
    fireEvent.click(screen.getByRole('button', { name: '6월' }))
    expect(bodyRows(container).map((tr) => tr.querySelector('td')!.textContent)).toEqual(['이바다', '김하늘신환 23명', '박구름신환 4명', '최노을'])
  })
})

describe('AC-10049.3: 칸 풍선(tips)은 그 칸 td의 title', () => {
  it('AC-10049.3: tips 글이 있으면 td title, null · 빈 글이면 title 없음', () => {
    const { container } = render(<Table table={DOCS} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(bodyRows(container).map((tr) => [...tr.querySelectorAll('td')].map((td) => td.getAttribute('title')))).toEqual([
      [null, '신환 25명 중 10명이 다시 안 왔어요', null],
      [null, '신환 20명 중 1명이 다시 안 왔어요', null],
      [null, '신환 3명 중 3명이 다시 안 왔어요', null],
      [null, '그 달 신환 없음', null],
    ])
  })

  it('AC-10049.3: 줄 세우기 뒤에도 풍선이 그 칸을 따라간다', () => {
    const { container } = render(<Table table={DOCS} sortable expandable={false} clickRows={false} ctx={ALL} />)
    fireEvent.click(screen.getByRole('button', { name: '6월' }))
    expect(bodyRows(container).map((tr) => [tr.querySelector('td')!.textContent, tr.querySelectorAll('td')[1]!.getAttribute('title')])).toEqual([
      ['박구름신환 4명', '신환 3명 중 3명이 다시 안 왔어요'],
      ['김하늘신환 23명', '신환 25명 중 10명이 다시 안 왔어요'],
      ['이바다', '신환 20명 중 1명이 다시 안 왔어요'],
      ['최노을', '그 달 신환 없음'],
    ])
  })

  it('AC-10049.3: 0 줄 접기 뒤에도 풍선이 그 칸을 따라간다(split 없는 표)', () => {
    const table: TableModel = {
      head: ['원장님', '신환', '재진'],
      rows: [['김하늘', '–', '–'], ['이바다', '12.5%', '0.0%']],
      lefts: [0],
      tips: [[null, '김하늘 신환', null], [null, '이바다 신환 1/8명', '이바다 재진 0/4건']],
    }
    const { container } = render(<Table table={table} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(firstCells(container)).toEqual(['이바다'])
    expect([...bodyRows(container)[0]!.querySelectorAll('td')].map((td) => td.getAttribute('title'))).toEqual([null, '이바다 신환 1/8명', '이바다 재진 0/4건'])
  })

  it('AC-10049.3: tips가 없으면 표 칸에 title이 없다(머리 칸 낱말 풀이는 그대로)', () => {
    const { container } = render(<Table table={{ ...DOCS, tips: undefined }} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(container.querySelectorAll('tbody [title]')).toHaveLength(0)
  })
})

describe('AC-10049.1: split 표는 값 칸이 모두 0 · – 인 원장님 줄도 접지 않는다', () => {
  const ZERO: TableModel = {
    head: ['원장님', '7일 안', '14일 안'],
    rows: [['김하늘', '30.4% · 23명 중 7명', '–'], ['이바다', '–', '–'], ['박구름', '0.0%', 0]],
    lefts: [0],
  }

  it('AC-10049.1: split: true면 모든 원장님 줄이 남는다', () => {
    const { container } = render(<Table table={{ ...ZERO, split: true }} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(firstCells(container)).toEqual(['김하늘', '이바다', '박구름'])
  })

  it('AC-10049.1: split: true면 모든 줄이 – 여도 표를 그린다', () => {
    const { container } = render(
      <Table table={{ head: ['원장님', '7일 안'], rows: [['김하늘', '–'], ['이바다', null]], lefts: [0], split: true }} sortable={false} expandable={false} clickRows={false} ctx={ALL} />,
    )
    expect(firstCells(container)).toEqual(['김하늘', '이바다'])
  })

  it('AC-10049.1 · AC-10004.6: split이 없는 표는 지금처럼 접는다', () => {
    const { container } = render(<Table table={ZERO} sortable={false} expandable={false} clickRows={false} ctx={ALL} />)
    expect(firstCells(container)).toEqual(['김하늘'])
  })
})

describe('AC-17705.1 · AC-17705.4 42 표: 줄을 누르면 그 묶음 그래프', () => {
  // 지어낸 묶음 셋(주사 줄은 그래프 자료 없음) · 사흘 칸 그래프
  const cellsOf = (counts: number[]): GroupChart['cells'] =>
    counts.map((count, i) => ({ label: `11/${i + 1}`, long: `11월 ${i + 1}일`, newCount: 1, returning: count - 1, patients: 40, before: count, partial: false }))
  const chart = (counts: number[]): GroupChart => ({ grain: 'day', cells: cellsOf(counts), openDays: 3, name: '11월', prevName: '10월' })
  const GROUPS: TableModel = {
    head: ['치료 묶음', '신환 (명)', '재진 (건)', '전체 내원 중', '10월보다'],
    rows: [
      ['물리치료', '9명', '120건', '53.9%', '▼ −6.4%'],
      ['도수치료', '41명', '271건', '13.8%', '▲ +6.8%'],
      ['주사', '58명', '392건', '19.9%', '▼ −4.0%'],
    ],
    lefts: [0],
    rowKeys: ['tPT', 'tDS', 'tIJ'],
  }
  const CHARTS: Record<string, GroupChart> = { tPT: chart([40, 42, 44]), tDS: chart([10, 12, 14]) }
  const FOOT = '줄을 누르면 그 묶음 그래프가 열려요 · 맨 위 칸 이름을 누르면 큰 차례로 줄 세워요'
  // 바깥 표의 줄만(열린 그래프 안 화면 읽기 표 줄은 빼고)
  const outerRows = (container: HTMLElement) => [...container.querySelector('table')!.tBodies[0]!.rows]
  const rowOf = (name: string) => screen.getAllByRole('row').find((tr) => tr.querySelector('td')?.textContent?.replace(/^[▸▾]/, '') === name) as HTMLTableRowElement
  const graphs = () => screen.queryAllByRole('region')
  const draw = (mode?: 'stats' | 'preview' | 'report') =>
    render(<Table table={GROUPS} sortable expandable={false} clickRows={false} ctx={ALL} charts={CHARTS} {...(mode === undefined ? {} : { mode })} />)

  it('AC-17705.1: 그래프 자료가 있는 묶음 줄마다 ▸, 표 아래 글은 그래프 · 줄 세우기 안내다', () => {
    const { container } = draw('stats')
    const firsts = bodyRows(container).map((tr) => tr.querySelector('td')?.textContent)
    expect(firsts).toEqual(['▸물리치료', '▸도수치료', '주사'])
    expect(screen.getByText(FOOT)).toBeTruthy()
    expect(graphs()).toHaveLength(0)
  })

  it('AC-17705.1: 줄을 누르면 ▾가 되고 그 줄 바로 아래 그래프가 열리며, 다시 누르면 닫힌다', () => {
    const { container } = draw('stats')
    fireEvent.click(rowOf('도수치료'))
    expect(rowOf('도수치료').querySelector('td')?.textContent).toBe('▾도수치료')
    expect(graphs().map((el) => el.getAttribute('aria-label'))).toEqual(['도수치료 그래프'])
    expect(screen.getByText('도수치료 · 일별 건수')).toBeTruthy()
    // 그래프 줄은 도수치료 줄 바로 다음
    const trs = outerRows(container)
    expect(trs.indexOf(graphs()[0]!.closest('tr')!)).toBe(trs.indexOf(rowOf('도수치료')) + 1)
    expect(within(rowOf('도수치료')).getByRole('button', { name: '도수치료 그래프' }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(rowOf('도수치료'))
    expect(graphs()).toHaveLength(0)
    expect(rowOf('도수치료').querySelector('td')?.textContent).toBe('▸도수치료')
  })

  it('AC-17705.1: 한 번에 한 줄만 열리고, ▸ 단추 · Enter로도 열린다', () => {
    draw('stats')
    fireEvent.click(rowOf('도수치료'))
    fireEvent.click(within(rowOf('물리치료')).getByRole('button', { name: '물리치료 그래프' }))
    expect(graphs().map((el) => el.getAttribute('aria-label'))).toEqual(['물리치료 그래프'])
    expect(rowOf('도수치료').querySelector('td')?.textContent).toBe('▸도수치료')
    fireEvent.keyDown(rowOf('도수치료'), { key: 'Enter' })
    expect(graphs().map((el) => el.getAttribute('aria-label'))).toEqual(['도수치료 그래프'])
    // 그래프 자료가 없는 줄은 눌러도 열리지 않는다
    fireEvent.click(rowOf('주사'))
    expect(graphs().map((el) => el.getAttribute('aria-label'))).toEqual(['도수치료 그래프'])
  })

  it('AC-17705.1: 칸 이름 눌러 줄 세우기는 그대로이고 열린 그래프는 제 줄을 따라간다', () => {
    const { container } = draw('stats')
    fireEvent.click(rowOf('도수치료'))
    fireEvent.click(screen.getByRole('button', { name: '신환 (명)' }))
    const rows = outerRows(container).filter((tr) => tr.querySelector('[role="region"]') === null)
    expect(rows.map((tr) => tr.querySelector('td')?.textContent?.replace(/^[▸▾]/, ''))).toEqual(['주사', '도수치료', '물리치료'])
    const trs = outerRows(container)
    expect(trs.indexOf(graphs()[0]!.closest('tr')!)).toBe(trs.indexOf(rowOf('도수치료')) + 1)
  })

  it('AC-17705.4: 받는 HTML(report) · 보고 미리 보기(preview) · 모드를 주지 않은 표는 ▸ · 그래프 · 새 아래 글이 없고 표만 지금 그대로다', () => {
    for (const mode of ['report', 'preview', undefined] as const) {
      const { container, unmount } = draw(mode)
      expect(bodyRows(container).map((tr) => tr.querySelector('td')?.textContent)).toEqual(['물리치료', '도수치료', '주사'])
      expect(screen.queryByText(FOOT)).toBeNull()
      expect(container.querySelector('p')).toBeNull()
      fireEvent.click(rowOf('도수치료'))
      expect(graphs()).toHaveLength(0)
      expect(screen.queryAllByRole('button', { name: /그래프$/ })).toHaveLength(0)
      unmount()
    }
  })
})
