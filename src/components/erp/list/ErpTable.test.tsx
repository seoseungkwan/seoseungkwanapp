// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildBitList } from '@/lib/erp/bitList'
import { bitAll, rowsNamed, sampleDay, zeroDay } from '@/lib/erp/erp.test.data'
import { WHY_TEXT } from '@/lib/erp/text'
import { allPicked, dayOf } from '@/lib/erp/uis.test.data'
import { buildUisList } from '@/lib/erp/uisList'
import type { ErpList, ErpRow } from '@/types/erp'
import { ErpTable } from './ErpTable'

// 목록 표(specs/erp-tab REQ-11412, 시안 bit-ready · uis-ready의 표). 숫자는 지어낸 값뿐이다

// 131줄 표를 통째로 그려 바쁜 PC에서는 5초를 넘긴다
vi.setConfig({ testTimeout: 60_000 })

afterEach(cleanup)

const FRI = '2026-11-06'
const SUN = '2026-11-08'
const MON = '2026-11-09'

const warned = (date: string) => {
  const day = sampleDay(date)
  return { ...day, warnings: { ...day.warnings, noHistory: true } }
}
const bitList = () => buildBitList([sampleDay(FRI), zeroDay(SUN), warned(MON)], bitAll({ picks: { ...bitAll().picks, ct: [] } }))

function show(list: ErpList, over: Partial<Parameters<typeof ErpTable>[0]> = {}) {
  const onCopy = vi.fn()
  render(<ErpTable list={list} copied={{}} now={null} onCopy={onCopy} {...over} />)
  return onCopy
}
const heads = () => screen.getAllByRole('columnheader').filter((cell) => cell.closest('thead') !== null)
/** 줄 머리(항목 칸)가 그 글로 시작하는 줄 */
const rowOf = (name: string) => screen.getAllByRole('rowheader').filter((cell) => cell.textContent?.startsWith(name))[0]!.closest('tr')!
const cellsOf = (row: HTMLElement) => [...row.querySelectorAll('td')]
const has = (el: Element, ...names: string[]) => names.every((name) => el.classList.contains(name))

describe('머리와 줄', () => {
  it('AC-11412.1: 첫 줄은 항목과 날짜 · 요일이고, 일요일 요일만 주황이다', () => {
    show(bitList())
    expect(heads().map((cell) => cell.textContent)).toEqual(['항목', '11/6 (금)', '11/8 (일)진료 0건', '11/9 (월)확인할 것'])
    const tone = (i: number) => within(heads()[i]!).getByText(/^\(.\)$/).className
    expect(tone(2)).toContain('text-negative')
    expect(tone(1)).not.toContain('text-negative')
    expect(tone(3)).not.toContain('text-negative')
  })

  it('AC-11412.1: 진료 0건인 날은 흐리게 · 까닭을 알려 주고, 확인할 것이 있는 날은 표시가 붙는다', () => {
    show(bitList())
    const [, , sunday, monday] = heads()
    expect(sunday!.title).toBe(`${SUN}에는 비트 진료가 한 건도 없어요.`)
    expect(within(sunday!).getByText('진료 0건').className).toContain('text-muted')
    expect(within(monday!).getByText('확인할 것').className).toContain('text-warning')
    // 0건인 날 숫자는 흐리고 나머지 날은 또렷하다
    const [friday, zero] = cellsOf(rowOf('도수상담')).map((cell) => cell.querySelector('button')!)
    expect(zero!.textContent).toBe('0')
    expect(has(zero!, 'text-muted')).toBe(true)
    expect(has(friday!, 'text-ink')).toBe(true)
  })

  it('AC-11412.1: 의사랑은 날마다 읽은 엑셀 수를 보이고, 여섯이 안 되면 눈에 띄게 한다', () => {
    const full = dayOf({}, '2026-12-07')
    const short = dayOf({ rsvPatients: null }, '2026-12-08')
    show(buildUisList([full, short], allPicked()))
    const [, first, second] = heads()
    expect(within(first!).getByText('엑셀 6/6').className).toContain('text-muted')
    expect(within(second!).getByText('엑셀 5/6').className).toContain('text-warning')
  })

  it('AC-11412.1: 의사랑에서 엑셀은 다 있는데 확인할 것이 있으면 그 표시도 붙는다', () => {
    const odd = dayOf({ visits: { people: 96 } }, '2026-12-07')
    const list = buildUisList([odd], allPicked())
    expect(list.days[0]).toMatchObject({ files: 6, warn: true })
    show(list)
    expect(heads()[1]!.textContent).toBe('12/7 (월)엑셀 6/6 · 확인할 것')
  })

  it('AC-11412.1: 항목 칸은 왼쪽에 · 날짜 머리는 위에 붙고, 밀리는 곳은 표 상자 하나뿐이다', () => {
    show(bitList())
    const box = screen.getByRole('table').parentElement!
    expect(has(box, 'overflow-auto', 'max-w-full')).toBe(true)
    for (const cell of heads()) expect(has(cell, 'sticky', 'top-0'), cell.textContent ?? '').toBe(true)
    expect(has(heads()[0]!, 'left-0')).toBe(true)
    for (const cell of screen.getAllByRole('rowheader')) expect(has(cell, 'sticky', 'left-0'), cell.textContent ?? '').toBe(true)
  })

  it('AC-11412.1: 줄 차례는 목록 차례 그대로이고 묶음 머리 · 열 이름 · 금액(원)이 보인다', () => {
    const list = bitList()
    show(list)
    const body = [...screen.getByRole('table').querySelectorAll('tbody tr')]
    expect(body).toHaveLength(list.lines.length)
    expect(body[0]!.textContent).toBe('업무일지 1')
    expect(body[1]!.textContent).toBe('진료 · 치료현황')
    expect(body.find((row) => row.textContent?.startsWith('치료별 매출'))!.textContent).toBe('치료별 매출금액(원)')
    expect(rowOf('주사 총갯수').querySelector('th')!.textContent).toBe('주사 총갯수')
  })

  it('AC-11412.1: 좁아서 옆으로 밀릴 때만 미는 법을 알려 준다(창 크기가 바뀌면 다시 본다)', () => {
    const HINT = '표를 옆으로 밀면 다른 날짜가 보여요. 항목 칸은 왼쪽에 그대로 있어요.'
    const wide = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1600)
    const view = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    show(bitList())
    expect(screen.getByText(HINT)).toBeTruthy()
    view.mockReturnValue(1600)
    fireEvent(window, new Event('resize'))
    expect(screen.queryByText(HINT)).toBeNull()
    wide.mockRestore()
    view.mockRestore()
  })
})

describe('칸', () => {
  it('AC-11412.2: 값 칸은 쉼표 없는 숫자 단추이고, 누르면 그 줄과 날을 넘긴다', () => {
    const list = bitList()
    const onCopy = show(list)
    const row = rowsNamed(list, '치료별 매출', '씨암')[0]!
    const button = within(rowOfKey(list, row)).getAllByRole('button')[0]!
    expect(button.textContent).toBe('1001234')
    expect(button.title).toBe('누르면 복사돼요')
    expect(button.getAttribute('type')).toBe('button')
    fireEvent.click(button)
    expect(onCopy).toHaveBeenCalledTimes(1)
    expect(onCopy).toHaveBeenCalledWith(row, FRI, '1001234')
  })

  it('AC-11412.2: 모든 날이 같은 까닭으로 빈 줄은 이름 옆 꼬리표만 있고 누를 수 없다', () => {
    show(bitList())
    const row = rowOf('CT')
    const tag = within(row).getByText(WHY_TEXT.unpicked.tag)
    expect(tag.title).toBe(WHY_TEXT.unpicked.help)
    expect(cellsOf(row).map((cell) => cell.textContent)).toEqual(['', '', ''])
    expect(within(row).queryByRole('button')).toBeNull()
  })

  it('AC-11412.2: 어떤 날만 빈 칸은 칸 안 작은 글이고 누를 수 없다', () => {
    const list = buildUisList([dayOf({}, '2026-12-07'), dayOf({ income: null }, '2026-12-08')], allPicked())
    show(list)
    const [first, second] = cellsOf(rowOf('외래 총매출'))
    expect(within(first!).getByRole('button')).toBeTruthy()
    expect(within(second!).queryByRole('button')).toBeNull()
    const note = within(second!).getByText(WHY_TEXT.missing.cell)
    expect(note.title).toBe(WHY_TEXT.missing.help)
    expect(note.className).toContain('text-warning')
  })

  it('AC-11412.2: 지금 누른 칸은 파란 테두리, 앞서 누른 칸은 초록 ✓다', () => {
    const list = bitList()
    const row = rowsNamed(list, '치료현황', '도수치료')[0]!
    const [friday, sunday] = row.cells.map((cell) => ('value' in cell ? cell.value : ''))
    show(list, { copied: { [row.key]: { [FRI]: friday!, [SUN]: sunday! } }, now: { key: row.key, date: SUN } })
    const [done, now, plain] = within(rowOfKey(list, row)).getAllByRole('button')
    expect(has(done!, 'bg-positive-soft', 'text-positive')).toBe(true)
    expect(done!.textContent).toContain('✓')
    expect(within(done!).getByText('복사함')).toBeTruthy()
    expect(has(now!, 'bg-accent-soft', 'ring-accent')).toBe(true)
    expect(now!.textContent).not.toContain('✓')
    expect(has(plain!, 'bg-positive-soft')).toBe(false)
    expect(has(plain!, 'ring-accent')).toBe(false)
  })

  it('AC-11412.2: 다시 만든 목록에서 숫자가 달라진 칸은 복사 표시를 남기지 않는다', () => {
    const list = bitList()
    const row = rowsNamed(list, '치료현황', '도수치료')[0]!
    show(list, { copied: { [row.key]: { [FRI]: '99999' } }, now: { key: row.key, date: FRI } })
    const [button] = within(rowOfKey(list, row)).getAllByRole('button')
    expect(has(button!, 'bg-positive-soft')).toBe(false)
    expect(has(button!, 'ring-accent')).toBe(false)
  })
})

/** 목록 줄 → 화면 줄(차례가 같다) */
function rowOfKey(list: ErpList, row: ErpRow): HTMLElement {
  const at = list.lines.findIndex((line) => line.kind === 'row' && line.key === row.key)
  return screen.getByRole('table').querySelectorAll('tbody tr')[at] as HTMLElement
}
