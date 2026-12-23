// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { itemById } from '@/components/stats/board/registry'
import { ds } from '@/components/ui/classes'
import type { ItemId } from '@/types/statsBoard'
import { SPECS as OPS } from './cells/ops'
import { SPECS as REVENUE } from './cells/revenue'
import { SPECS as RX } from './cells/rx'
import { SPECS as SUMMARY } from './cells/summary'
import { sortHospitals } from './math'
import { comparePeriod, noteWords } from './period'
import { WHY_LONG } from './reasons'
import { StatsTable, type SideSort } from './StatsTable'
import { ADDED, TEXT } from './texts'
import type { Cell, CompareHospital, HospitalHead, TableCell, TableRow, Why } from './types'

// 의원 비교 표 부품(spec compare-all design.md §10, 시안 docs/mockups/compare-all .cx*). 의원 이름 · 숫자는 모두 지어낸 값, 오늘 2026-12-12
const TODAY = '2026-12-12'
const PERIOD = comparePeriod({ kind: 'month', month: '2026-11' }, TODAY)
const WORDS = noteWords({ kind: 'month', month: '2026-11' }, TODAY)
const SPECS = new Map([...SUMMARY, ...REVENUE, ...RX, ...OPS].map((one) => [one.id, one]))

const clinic = (id: string, name: string, own = false, region = '부산'): CompareHospital => ({ id, name: `${name} 정형외과의원`, own, region })
const GANA = clinic('gana', '가나', true)
const GEONEO = clinic('geoneo', '거너')
const DARA = clinic('dara', '다라', false, '경남')
const SAA = clinic('saa', '사아')
const FOUR = [GANA, GEONEO, DARA, SAA]

const num = (value: number, over: Partial<Extract<Cell, { kind: 'num' }>> = {}): Cell => ({ kind: 'num', value, text: `${value.toFixed(1)}%`, small: null, title: null, late: false, ...over })
const text = (big: string, small: string | null = null, late = false): Cell => ({ kind: 'text', big, small, title: null, late })
const none = (why: Why): Cell => ({ kind: 'none', why, long: WHY_LONG[why] })
type Mark = Pick<TableCell, 'end' | 'tone'>
const PLAIN: Mark = { end: null, tone: 'flat' }

function rowOf(id: ItemId, cells: readonly (Cell | [Cell, Mark])[], over: { mid?: string | null; hospitals?: readonly CompareHospital[] } = {}): TableRow {
  const spec = SPECS.get(id)!
  const hospitals = over.hospitals ?? FOUR
  return {
    spec,
    item: itemById(id)!,
    note: spec.note(WORDS),
    mid: over.mid ?? null,
    cells: hospitals.map((one, i) => {
      const given = cells[i] ?? ({ kind: 'wait' } as const)
      const [cell, mark] = Array.isArray(given) ? given : [given, PLAIN]
      return { hospitalId: one.id, cell, ...mark }
    }),
  }
}
const headOf = (one: CompareHospital, over: Partial<HospitalHead> = {}): HospitalHead => ({ hospitalId: one.id, chip: one.own ? '내 의원' : null, until: null, title: null, ...over })

const C3 = () => rowOf('c3', [[num(38.2), { end: 'high', tone: 'flat' }], num(30), [num(21.5), { end: 'low', tone: 'flat' }], none('의사랑')], { mid: '30.0%' })
const C1 = () => rowOf('c1', [num(100, { text: '1억 2,000만 원', small: '하루 480만 원' }), num(90), num(80), num(70)], { mid: '9,000만 원' })
const C2 = () => rowOf('c2', [text('11월 9일', '812만 원'), text('11월 2일', '700만 원'), none('저장 안 됨'), text('11월 23일')])
const CRX = () => rowOf('cRX', [{ kind: 'open' }, { kind: 'open' }, none('저장 안 됨'), none('의사랑')])
const C101 = () => rowOf('c101', [num(0, { text: '0일' }), num(2, { text: '2일' }), num(1, { text: '1일' }), num(3, { text: '3일' })])
const C92 = () => rowOf('c92', [none('셀 것 없음'), none('셀 것 없음'), none('셀 것 없음'), none('셀 것 없음')])
const C72 = () => rowOf('c72', [num(3, { text: '3가지' }), num(1, { text: '1가지' }), num(2, { text: '2가지' }), num(0, { text: '0가지' })], { mid: '1.5가지' })
const C85 = () => rowOf('c85', [num(81), none('목표 없음'), none('목표 없음'), none('목표 없음')])

type Over = {
  tab?: string
  rows?: readonly TableRow[]
  hospitals?: readonly CompareHospital[]
  heads?: readonly HospitalHead[]
  sort?: SideSort | null
  open?: readonly ItemId[]
}
function draw(over: Over = {}) {
  const onSort = vi.fn<(next: SideSort) => void>()
  const onOpen = vi.fn<(id: ItemId) => void>()
  const renderOpen = vi.fn((row: TableRow) => <p>{row.item.title} 펼친 내용</p>)
  const hospitals = over.hospitals ?? FOUR
  const view = render(
    <StatsTable
      tab={over.tab ?? '매출'}
      rows={over.rows ?? [C1(), C3()]}
      heads={over.heads ?? hospitals.map((one) => headOf(one))}
      hospitals={hospitals}
      period={PERIOD}
      sort={over.sort ?? null}
      open={new Set(over.open ?? [])}
      onSort={onSort}
      onOpen={onOpen}
      renderOpen={renderOpen}
    />,
  )
  return { ...view, onSort, onOpen, renderOpen }
}
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const bodyTable = () => screen.getByRole('table')
const headTable = (root: HTMLElement) => root.querySelector<HTMLTableElement>('table[aria-hidden="true"]')!
const rowNamed = (title: string) => within(bodyTable()).getByRole('rowheader', { name: new RegExp(`^${title.replace(/[()?·]/g, '\\$&')}`) }).closest('tr')!
const cellsOf = (title: string) => [...rowNamed(title).querySelectorAll('td')]
const headCells = (root: HTMLElement) => [...headTable(root).querySelectorAll('th')]

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AC-12513.2 표 너비: 의원 칸은 139px 넘게, 표 칸만 옆으로 민다', () => {
  it.each([
    [2, 634],
    [6, 1190],
    [10, 1746],
    [30, 4526],
  ])('AC-12513.2: 의원 %i곳이면 두 표의 가장 좁은 너비가 %ipx이고 이름 244px · 가운데값 112px다', (count, width) => {
    const hospitals = Array.from({ length: count }, (_, i) => clinic(`h${i}`, `의원${i}`, i === 0))
    const { container } = draw({ hospitals, rows: [rowOf('c3', hospitals.map((_, i) => num(i)), { hospitals })] })
    for (const table of [headTable(container), bodyTable()]) {
      expect(table.style.minWidth).toBe(`${width}px`)
      expect(tokens(table)).toEqual(expect.arrayContaining(['w-full', 'table-fixed']))
      const cols = [...table.querySelectorAll<HTMLElement>('colgroup > col')]
      expect(cols.map((col) => col.style.width)).toEqual(['244px', '112px', ...Array.from({ length: count }, () => '')])
    }
    expect(cellsOf('급여·비급여·기타')).toHaveLength(count + 1) // 가운데값 + 의원
  })

  // ui-mockb: 고정 열과 스크롤 범위는 그대로 두고 머리 칸만 공용 표 바탕을 쓴다.
  it('AC-12513.2: 본문 표 칸만 옆으로 밀리고(안 보이는 글도 그 칸 안에 갇힘) 이름 · 가운데값 칸은 왼쪽에 붙는다', () => {
    const { container } = draw()
    const wrap = bodyTable().parentElement!
    expect(tokens(wrap)).toEqual(expect.arrayContaining(['overflow-x-auto', 'relative']))
    expect([...container.querySelectorAll('.overflow-x-auto, .overflow-x-scroll')]).toEqual([wrap])
    expect(tokens(headTable(container).parentElement!)).toContain('overflow-x-hidden')
    const [label, mid] = headCells(container)
    expect(tokens(label)).toEqual(expect.arrayContaining(['sticky', 'left-0', ...ds.table.th.replace('whitespace-nowrap ', '').split(' ')]))
    expect(tokens(mid)).toEqual(expect.arrayContaining(['sticky', 'left-61', ...ds.table.th.replace('text-left', 'text-right').split(' ')]))
    const row = '급여·비급여·기타'
    expect(tokens(rowNamed(row).querySelector('th')!)).toEqual(expect.arrayContaining(['sticky', 'left-0', 'bg-surface']))
    expect(tokens(cellsOf(row)[0]!)).toEqual(expect.arrayContaining(['sticky', 'left-61', 'bg-canvas']))
  })
})

describe('AC-12513.3 의원 이름 줄은 바로가기 아래에 붙고 옆으로 같이 밀린다', () => {
  it('AC-12513.3·AC-17202.1: 머리 표 상자가 170px(머리 묶음 117 + 바로가기 띠 53) 자리에 붙고, 본문을 옆으로 밀면 머리 표도 같은 만큼 밀린다', () => {
    const { container } = draw()
    const headBox = headTable(container).parentElement!
    expect(tokens(headBox.parentElement!)).toEqual(expect.arrayContaining(['sticky', 'top-42.5', 'bg-surface']))
    expect(tokens(headBox.parentElement!)).not.toContain('top-38.75')
    expect(tokens(headBox)).toContain('overflow-x-hidden')
    const wrap = bodyTable().parentElement!
    wrap.scrollLeft = 230
    fireEvent.scroll(wrap)
    expect(headBox.scrollLeft).toBe(230)
  })

  it('AC-12513.3: 표 칸의 보이는 너비를 --cw로 알려 준다(펼친 내용이 쓰는 너비)', () => {
    let fit: () => void = () => undefined
    const disconnect = vi.fn()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(run: () => void) {
          fit = run
        }
        observe = vi.fn()
        disconnect = disconnect
      },
    )
    const { unmount } = draw()
    const wrap = bodyTable().parentElement!
    Object.defineProperty(wrap, 'clientWidth', { configurable: true, value: 1184 })
    fit()
    expect(wrap.style.getPropertyValue('--cw')).toBe('1184px')
    unmount()
    expect(disconnect).toHaveBeenCalledTimes(1)
  })
})

describe('AC-17209.1 머리 칸 글은 제 칸 안에서 줄을 바꾼다', () => {
  // 공용 표 머리(ds.table.th)는 한 줄(whitespace-nowrap)이다. 244px 고정 칸의 안내 글과 139px 의원 이름은 넘치면 붙은 가운데값 칸 밑으로 들어가 가려진다
  it('AC-17209.1: 안내 글 칸과 의원 이름 칸은 한 줄로 막지 않고(whitespace-normal) 표 머리 모양(높이 · 바탕 · 글자 · 아래 선)은 그대로다', () => {
    const { container } = draw()
    const [hint, mid, ...hospitals] = headCells(container)
    expect(hint!.textContent).toBe(TEXT.head.hint)
    expect(hospitals).toHaveLength(FOUR.length)
    for (const th of [hint!, ...hospitals]) {
      expect(tokens(th), th.textContent ?? '').not.toContain('whitespace-nowrap')
      expect(tokens(th), th.textContent ?? '').toContain('whitespace-normal')
      expect(tokens(th)).toEqual(expect.arrayContaining(['h-10', 'border-b', 'border-line', 'bg-field', 'font-medium', 'text-ink-2', 'align-bottom']))
    }
    // 가운데값 칸(112px, 글 '가운데값')은 그대로 한 줄
    expect(tokens(mid!)).toContain('whitespace-nowrap')
  })
})

describe('AC-12513.4 화면 읽기: 칸마다 의원 이름 · 카드 이름', () => {
  it('AC-12513.4: 눈에 보이는 머리 표는 읽지 않고(누를 것도 없음) 본문 표의 안 보이는 머리 줄에 의원 이름이 있다', () => {
    const { container } = draw({ tab: '재방문·끊김' })
    expect(container.querySelectorAll('table')).toHaveLength(2)
    expect(headTable(container).querySelectorAll('button, a, [tabindex]')).toHaveLength(0)
    const table = screen.getByRole('table', { name: '통계 나란히 보기 · 재방문·끊김' })
    const heads = within(table).getAllByRole('columnheader')
    expect(heads.map((th) => th.textContent)).toEqual([TEXT.head.hint, TEXT.head.mid, ...FOUR.map((one) => one.name)])
    for (const th of heads) {
      expect(th.getAttribute('scope')).toBe('col')
      expect(tokens(th.firstElementChild!)).toContain('sr-only')
    }
  })

  it('AC-12513.4: 줄 머리는 카드 이름 · 작은 글이고 묶음 줄은 그 묶음 줄들의 머리다', () => {
    draw({ rows: [C72(), C85(), rowOf('c88', [num(1), num(2), num(3), num(4)])] })
    const table = bodyTable()
    const label = within(table).getByRole('rowheader', { name: '평소와 다른 것 이번 주 평소와 다른 숫자' })
    expect(label.tagName).toBe('TH')
    expect(label.getAttribute('scope')).toBe('row')
    const groups = [...table.querySelectorAll('th[scope="rowgroup"]')]
    expect(groups.map((th) => th.textContent)).toEqual(['알림·목표2', '흐름·비교·자료 확인1'])
    // 묶음 머리가 그 묶음 줄에만 걸리게 묶음마다 tbody 하나
    expect(groups.map((th) => th.closest('tbody')!.querySelectorAll('th[scope="row"]').length)).toEqual([2, 1])
  })

  it('AC-12513.4: 끝 묶음(c101 · c92)은 다른 묶음 뒤에 따로 모은다', () => {
    draw({ tab: '요약', rows: [C72(), C101(), rowOf('c88', [num(1), num(2), num(3), num(4)]), C92()] })
    const labels = [...bodyTable().querySelectorAll('th[scope="rowgroup"], th[scope="row"]')].map((th) => th.textContent)
    expect(labels.map((one) => one!.slice(0, 8))).toEqual(['알림·목표1', '평소와 다른 것', '흐름·비교·자료', '달마다 내원 건', '높고 낮음을 견', '빠진 자료 있나', '다른 정형외과와'].map((one) => one.slice(0, 8)))
    expect(screen.getByText(TEXT.tail).closest('th')!.textContent).toBe(`${TEXT.tail}2`)
  })
})

describe('AC-12513.5 줄 세우는 중 · 펼치기 표시', () => {
  it('AC-12513.5: 줄 세운 줄 머리만 aria-sort가 있고 그 줄만 바탕이 바뀐다', () => {
    const view = draw({ sort: { id: 'c3', dir: 'desc' } })
    const label = () => rowNamed('급여·비급여·기타').querySelector('th')!
    expect(label().getAttribute('aria-sort')).toBe('descending')
    expect(rowNamed('총매출·하루 평균').querySelector('th')!.hasAttribute('aria-sort')).toBe(false)
    const [mid, mine, other] = cellsOf('급여·비급여·기타')
    expect(tokens(label())).toContain('bg-accent-soft')
    expect(tokens(mid!)).toContain('bg-accent-soft')
    for (const td of [mine!, other!]) expect(tokens(td)).toContain('bg-accent-soft/50')
    const plain = cellsOf('총매출·하루 평균')
    expect(tokens(plain[0]!)).not.toContain('bg-accent-soft')
    expect(tokens(plain[1]!)).toContain('bg-accent-soft/50') // 내 의원 열
    expect(tokens(plain[2]!)).not.toContain('bg-accent-soft/50')
    // 화살표: 높은 차례는 아래, 낮은 차례는 위로
    expect(tokens(label().querySelector('button:last-of-type svg')!)).not.toContain('rotate-180')
    view.unmount()
    draw({ sort: { id: 'c3', dir: 'asc' } })
    expect(label().getAttribute('aria-sort')).toBe('ascending')
    expect(label().querySelector('svg.rotate-180')).not.toBeNull()
  })

  it('AC-12513.5: 펼치기 단추는 aria-expanded를 갖고 자판으로 닿는 진짜 단추다', () => {
    const { onOpen, renderOpen } = draw({ open: ['c1'] })
    const opened = screen.getByRole('button', { name: '총매출·하루 평균 접기' })
    const closed = screen.getByRole('button', { name: '급여·비급여·기타 펼치기' })
    expect(opened.getAttribute('aria-expanded')).toBe('true')
    expect(closed.getAttribute('aria-expanded')).toBe('false')
    for (const button of [opened, closed]) {
      expect(button.tagName).toBe('BUTTON')
      expect(button.hasAttribute('tabindex')).toBe(false)
    }
    // 펼친 내용은 그 줄 바로 아래 줄 하나(칸 모두 이음)이고 단추가 그 줄을 가리킨다
    expect(renderOpen).toHaveBeenCalledTimes(1)
    const inner = rowNamed('총매출·하루 평균').nextElementSibling!
    expect(inner.id).toBe(opened.getAttribute('aria-controls'))
    expect(inner.textContent).toBe('총매출·하루 평균 펼친 내용')
    expect(inner.querySelector('td')!.colSpan).toBe(6)
    fireEvent.click(closed)
    expect(onOpen).toHaveBeenLastCalledWith('c3')
  })

  it('AC-12513.5: 숫자 · 글 칸을 눌러도 펼치고, 숫자 없는 칸은 눌러도 그대로다', () => {
    const { onOpen } = draw({ rows: [C3(), C2()] })
    fireEvent.click(screen.getByText('30.0%', { selector: 'td:nth-of-type(3) *' }))
    expect(onOpen).toHaveBeenLastCalledWith('c3')
    fireEvent.click(screen.getByText('11월 2일'))
    expect(onOpen).toHaveBeenLastCalledWith('c2')
    expect(onOpen).toHaveBeenCalledTimes(2)
    fireEvent.click(cellsOf('급여·비급여·기타')[4]!)
    fireEvent.click(cellsOf('급여·비급여·기타')[0]!)
    expect(onOpen).toHaveBeenCalledTimes(2)
  })
})

describe('칸 그리기(시안 .cx)', () => {
  it('AC-12512.2: 높음 · 낮음 표시는 방향에 따라 초록 · 주황 · 회색이고 그 숫자만 굵다', () => {
    const marks: [Cell, Mark][] = [
      [num(50), { end: 'high', tone: 'good' }],
      [num(10), { end: 'low', tone: 'bad' }],
      [num(30), { end: 'high', tone: 'flat' }],
    ]
    draw({ rows: [rowOf('c3', [...marks, num(20)], { mid: '25.0%' })] })
    const [, high, low, flat, plain] = cellsOf('급여·비급여·기타')
    expect(high!.textContent).toBe('높음50.0%')
    expect(low!.textContent).toBe('낮음10.0%')
    expect(plain!.textContent).toBe('20.0%')
    expect(tokens(within(high!).getByText('높음'))).toEqual(expect.arrayContaining(['bg-positive-soft', 'text-positive']))
    expect(tokens(within(low!).getByText('낮음'))).toEqual(expect.arrayContaining(['bg-negative-soft', 'text-negative']))
    expect(tokens(within(flat!).getByText('높음'))).toEqual(expect.arrayContaining(['bg-st-h0', 'text-st-muted']))
    expect(tokens(within(high!).getByText('50.0%'))).toContain('font-semibold')
    expect(tokens(within(plain!).getByText('20.0%'))).toContain('font-medium')
  })

  it('AC-12510.1: 숫자 없는 칸은 – 와 짧은 까닭이고 올리면 긴 글이다', () => {
    draw({ rows: [C3()] })
    const cell = cellsOf('급여·비급여·기타')[4]!
    expect(cell.textContent).toBe('–의사랑')
    expect(cell.title).toBe(WHY_LONG['의사랑'])
  })

  it('AC-12515.1: 읽는 중은 …(불러오는 중), 못 읽은 의원 칸은 –다', () => {
    draw({ rows: [rowOf('c3', [num(1), { kind: 'wait' }, { kind: 'failed' }, num(2)])] })
    const [, , wait, failed] = cellsOf('급여·비급여·기타')
    expect(within(wait!).getByText(ADDED.waiting).getAttribute('aria-hidden')).toBe('true')
    expect(tokens(within(wait!).getByText(ADDED.waitingSr))).toContain('sr-only')
    expect(within(failed!).getByText(ADDED.failedCell)).toBeTruthy()
    expect(tokens(within(failed!).getByText(ADDED.failedChip))).toContain('sr-only')
  })

  it('AC-12509.7: 작은 글 · 칸 title · 기간이 정해진 카드의 노란 꼬리표가 나온다', () => {
    draw({ rows: [C72(), C85(), rowOf('c1', [num(1, { text: '1억 원', small: '하루 480만 원', title: '11월 1일 – 11월 30일' }), num(2), num(3), num(4)])] })
    const cell = cellsOf('총매출·하루 평균')[1]!
    expect(cell.title).toBe('11월 1일 – 11월 30일')
    expect(within(cell).getByText('하루 480만 원')).toBeTruthy()
    const tag = within(rowNamed('평소와 다른 것')).getByText('이번 주')
    expect(tokens(tag)).toEqual(expect.arrayContaining(['bg-warning-soft', 'text-st-warn-ink', 'rounded-full']))
    expect(within(rowNamed('목표를 얼마나 채웠나요?')).getByText('11월')).toBeTruthy()
    // 보는 기간을 따르는 카드는 꼬리표가 없다(기간은 표 제목에 있음)
    expect(within(rowNamed('총매출·하루 평균')).queryByText(PERIOD.name)).toBeNull()
  })

  it('AC-12512.1: 가운데값이 없는 숫자 줄은 –다', () => {
    draw({ rows: [C85()] })
    expect(cellsOf('목표를 얼마나 채웠나요?')[0]!.textContent).toBe('–')
  })
})

describe('AC-12510.9 의원 머리 칸: 이름 · 지역 · 상태 칩 · 날짜 칩 · title', () => {
  it('AC-12510.9: 늦은 저장본이면 날짜 칩과 title, 아니면 title만, 저장본이 없으면 title이 없다', () => {
    const { container } = draw({
      heads: [
        headOf(GANA, { until: '12/8까지', title: '12월 8일까지 저장된 숫자' }),
        headOf(GEONEO, { title: '12월 11일까지 저장된 숫자' }),
        headOf(DARA, { chip: '저장 안 됨' }),
        headOf(SAA, { chip: '의사랑' }),
      ],
    })
    const [, , gana, geoneo, dara, saa] = headCells(container)
    expect([gana, geoneo, dara, saa].map((th) => th!.title)).toEqual(['12월 8일까지 저장된 숫자', '12월 11일까지 저장된 숫자', '', ''])
    const until = within(gana!).getByText('12/8까지')
    expect(tokens(until)).toEqual(expect.arrayContaining(['bg-warning-soft', 'text-st-warn-ink']))
    // 상태 칩 옆에 함께, 자리가 모자라면 줄을 바꾼다
    expect(until.previousElementSibling!.textContent).toBe('내 의원')
    expect(tokens(until.parentElement!)).toContain('flex-wrap')
    expect(geoneo!.textContent).not.toContain('까지')
    // 내 의원은 지역 대신 칩, 다른 의원은 지역 + 칩
    expect(gana!.textContent).toBe('가나 정형외과의원내 의원12/8까지')
    expect(dara!.textContent).toBe('다라 정형외과의원경남저장 안 됨')
    expect(saa!.textContent).toBe('사아 정형외과의원부산의사랑')
  })

  it('AC-12510.9: 의원 이름은 정형외과의원 앞에서 두 줄로 끊는다(띄어 쓰지 않은 이름도, 그 글이 없는 이름은 그대로)', () => {
    const hospitals = [GANA, { ...GEONEO, name: '거너정형외과의원' }, { ...DARA, name: '다라 마취통증의학과의원' }, { ...SAA, name: '정형외과의원' }]
    const { container } = draw({ hospitals })
    const names = headCells(container).slice(2).map((th) => th.querySelector('span')!)
    expect(names.map((one) => one.textContent)).toEqual(hospitals.map((one) => one.name))
    expect(names.map((one) => one.querySelectorAll('br').length)).toEqual([1, 1, 0, 0])
  })
})

describe('AC-12510.10 흐린 칸: 값은 그대로, 흐리게', () => {
  it('AC-12510.10: 늦은 숫자 · 글 칸은 옅고 보통 굵기이고 title에 날짜, 화면 읽기에 날짜 칩 글이 붙는다', () => {
    const late = num(44, { late: true, title: '12월 8일까지 저장된 숫자', small: '하루 1건' })
    draw({
      rows: [rowOf('c3', [late, num(30), num(20), num(10)], { mid: '20.0%' }), rowOf('c2', [text('11월 9일', '812만 원', true), text('11월 2일'), text('11월 3일'), text('11월 4일')])],
      heads: [headOf(GANA, { until: '12/8까지' }), headOf(GEONEO), headOf(DARA), headOf(SAA)],
    })
    const [, cell, fresh] = cellsOf('급여·비급여·기타')
    expect(cell!.title).toBe('12월 8일까지 저장된 숫자')
    const value = within(cell!).getByText('44.0%')
    expect(tokens(value)).toContain('font-normal')
    expect(tokens(value)).not.toContain('font-medium')
    expect(tokens(cell!)).toContain('text-st-muted')
    expect(tokens(within(cell!).getByText('12/8까지'))).toContain('sr-only')
    expect(tokens(fresh!)).toContain('text-st-ink')
    expect(within(fresh!).queryByText('12/8까지')).toBeNull()
    const word = cellsOf('매출 흐름')[1]!
    expect(tokens(word)).toContain('text-st-muted')
    expect(tokens(within(word).getByText('11월 9일'))).toContain('font-normal')
  })
})

describe('AC-12512.3 글 · 펼쳐 보기 · 끝 묶음 줄은 줄을 세우지 않는다', () => {
  it('AC-12512.3: 글 카드는 가운데값이 비고 이름을 누르면 펼친다', () => {
    const { onSort, onOpen } = draw({ rows: [C2()] })
    expect(cellsOf('매출 흐름')[0]!.textContent).toBe('')
    const name = screen.getByRole('button', { name: '매출 흐름' })
    expect(name.title).toBe('')
    expect(name.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(name)
    expect(onOpen).toHaveBeenLastCalledWith('c2')
    expect(onSort).not.toHaveBeenCalled()
  })

  it('AC-12512.3: 펼쳐 보기 줄은 의원 칸을 이어 [펼쳐 보기]와 안내 글이고, 펼치면 [접기]다', () => {
    const { onSort, onOpen, unmount } = draw({ tab: '진료·처방', rows: [CRX()] })
    const [mid, wide, ...rest] = cellsOf('처방별 한눈에')
    expect(mid!.textContent).toBe('')
    expect(rest).toHaveLength(0)
    expect(wide!.colSpan).toBe(4)
    expect(wide!.textContent).toBe(`${TEXT.open.show} ${TEXT.open.note}`)
    fireEvent.click(within(wide!).getByRole('button', { name: '펼쳐 보기' }))
    fireEvent.click(screen.getByRole('button', { name: '처방별 한눈에' }))
    expect(onOpen.mock.calls).toEqual([['cRX'], ['cRX']])
    expect(onSort).not.toHaveBeenCalled()
    unmount()
    draw({ tab: '진료·처방', rows: [CRX()], open: ['cRX'] })
    expect(within(cellsOf('처방별 한눈에')[1]!).getByRole('button', { name: '접기' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('AC-12512.3: 끝 묶음 c101은 가운데값 · 표시 없이 흐리고 누르면 펼치며, c92는 안내 글뿐 누를 것이 없다', () => {
    const marked = { ...C101(), mid: '1.5일' }
    marked.cells = marked.cells.map((one, i) => (i === 3 ? { ...one, end: 'high' as const } : one))
    const { onSort, onOpen } = draw({ tab: '요약', rows: [marked, C92()], open: ['c92'] })
    const [mid, , , , last] = cellsOf('빠진 자료 있나요?')
    expect(mid!.textContent).toBe('')
    expect(last!.textContent).toBe('3일')
    expect(tokens(last!)).toContain('text-st-muted')
    fireEvent.click(screen.getByRole('button', { name: '빠진 자료 있나요?' }))
    expect(onOpen).toHaveBeenLastCalledWith('c101')
    expect(onSort).not.toHaveBeenCalled()
    const row = rowNamed('다른 정형외과와 견주면?')
    expect(within(row).queryAllByRole('button')).toHaveLength(0)
    const [blank, why] = cellsOf('다른 정형외과와 견주면?')
    expect(blank!.textContent).toBe('')
    expect(why!.colSpan).toBe(4)
    expect(why!.textContent).toBe(TEXT.c92)
    expect(row.nextElementSibling).toBeNull()
  })
})

describe('AC-12512.4 이름을 누르면 의원 칸이 줄을 선다', () => {
  // 부르는 쪽(새 표 구역)처럼 줄 세우기 상태로 의원 차례를 정한다
  function Harness({ rows }: { rows: readonly TableRow[] }) {
    const [sort, setSort] = useState<SideSort | null>(null)
    const row = rows.find((one) => one.spec.id === sort?.id)
    const hospitals =
      sort === null || row === undefined
        ? FOUR
        : sortHospitals(
            FOUR.map((hospital) => ({ hospital, cell: row.cells.find((one) => one.hospitalId === hospital.id)!.cell })),
            sort.dir,
          ).map((one) => one.hospital)
    return (
      <StatsTable
        tab="매출"
        rows={rows}
        heads={FOUR.map((one) => headOf(one))}
        hospitals={hospitals}
        period={PERIOD}
        sort={sort}
        open={new Set()}
        onSort={setSort}
        onOpen={() => undefined}
        renderOpen={() => null}
      />
    )
  }
  const order = () => within(bodyTable()).getAllByRole('columnheader').slice(2).map((th) => th.textContent!.slice(0, 2))

  it('AC-12512.4: 처음 누르면 높은 차례, 다시 누르면 낮은 차례이고 숫자 없는 의원은 늘 뒤다', () => {
    const { container } = render(<Harness rows={[C1(), rowOf('c3', [num(30), num(38.2), num(21.5), none('의사랑')])]} />)
    const press = () => fireEvent.click(screen.getByRole('button', { name: '급여·비급여·기타' }))
    expect(screen.getByRole('button', { name: '급여·비급여·기타' }).title).toBe(TEXT.sortHint)
    expect(order()).toEqual(['가나', '거너', '다라', '사아'])
    press()
    expect(order()).toEqual(['거너', '가나', '다라', '사아'])
    // 눈에 보이는 머리 표 · 모든 줄의 칸이 같은 차례다
    expect(headCells(container).slice(2).map((th) => th.textContent!.slice(0, 2))).toEqual(['거너', '가나', '다라', '사아'])
    expect(cellsOf('총매출·하루 평균').slice(1).map((td) => td.textContent)).toEqual(['90.0%', '1억 2,000만 원하루 480만 원', '80.0%', '70.0%'])
    press()
    expect(order()).toEqual(['다라', '가나', '거너', '사아'])
    press()
    expect(order()).toEqual(['거너', '가나', '다라', '사아'])
  })

  it('AC-12512.4: 다른 카드를 누르면 그 카드의 높은 차례부터다', () => {
    const { onSort } = draw({ sort: { id: 'c3', dir: 'desc' } })
    fireEvent.click(screen.getByRole('button', { name: '총매출·하루 평균' }))
    expect(onSort).toHaveBeenLastCalledWith({ id: 'c1', dir: 'desc' })
    fireEvent.click(screen.getByRole('button', { name: '급여·비급여·기타' }))
    expect(onSort).toHaveBeenLastCalledWith({ id: 'c3', dir: 'asc' })
  })
})

describe('AC-12513.6 색은 토큰만 · 폰 전용 모양 없음', () => {
  it('AC-12513.6: 파일에 색 값 · max-md 같은 폰 모양 · 새 움직임이 없다', () => {
    // 붙는 머리 줄의 폰 자리 하나만 예외(specs/phone-app AC-19305.2)
    const all = readFileSync(join(process.cwd(), 'src/components/admin/compare/stats/StatsTable.tsx'), 'utf8')
    expect(all.split(' max-md:top-13.25 ')).toHaveLength(2)
    const source = all.replace(' max-md:top-13.25 ', ' ')
    expect(source).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/)
    expect(source).not.toMatch(/\b(?:max-|min-)?(?:sm|md|lg|xl):/)
    expect(source).not.toMatch(/animate-|duration-|transition-/)
  })
})
