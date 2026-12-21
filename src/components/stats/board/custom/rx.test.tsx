// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rxData } from '@/components/stats/board/fixtures/rx'
import { addRxPick, readRxPicks, removeRxPick } from '@/lib/storage/rxPicks'
import type { BoardCtx, CardModel, Viz } from '@/types/statsBoard'
import { MODELS } from '../models/rx'
import { CUSTOM } from './rx'

// 진료·처방 탭 특수 부품(stats-board TASK-15): 43 처방 골라 보기(지금 처방 고르기 저장을 그대로 씀) · 48 부위 줄 + 기타 [펼치기].
// 저장은 가짜다. 숫자 · 코드 · 이름은 fixtures/rx.ts의 지어낸 값이다

vi.mock('@/lib/storage/rxPicks', () => ({
  readRxPicks: vi.fn(),
  addRxPick: vi.fn(),
  removeRxPick: vi.fn(),
  clearRxPicks: vi.fn(),
}))

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }

function customOf(id: string): Extract<Viz, { kind: 'custom' }> {
  const model: CardModel = MODELS[id]!(rxData(), ALL)
  if (model.kind !== 'ok' || model.viz?.kind !== 'custom') throw new Error(`${id} 특수 부품 아님`)
  return model.viz
}

function draw(id: string, over: { mode?: 'stats' | 'preview' | 'report'; readOnly?: boolean; data?: unknown } = {}) {
  const viz = customOf(id)
  const Part = CUSTOM[viz.key]!
  return render(<>{Part({ data: over.data ?? viz.data, fallback: viz.fallback, ctx: ALL, mode: over.mode ?? 'stats', readOnly: over.readOnly ?? false })}</>)
}

beforeEach(() => {
  vi.mocked(readRxPicks).mockResolvedValue([{ code: 'DS060', name: '도수치료 60분' }])
  vi.mocked(addRxPick).mockResolvedValue('added')
  vi.mocked(removeRxPick).mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('AC-10014.1 43 처방 골라 보기 특수 부품', () => {
  it('AC-10014.1: 부품 열쇠는 c43 · c48 둘이다', () => {
    expect(Object.keys(CUSTOM).sort()).toEqual(['c43', 'c48'])
    expect(customOf('c43').key).toBe('c43')
    expect(customOf('c48').key).toBe('c48')
  })

  it('AC-10014.1 · AC-10034.3: 저장된 고른 처방을 읽어 칩 · 표 줄 · 한 줄 글(고른 처방 n개 · 건수 합)을 그린다', async () => {
    draw('c43')
    expect(screen.getByText('고른 처방을 읽는 중이에요')).toBeTruthy()
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '지난 30일보다'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.textContent).toContain('DS060')
    expect(rows[0]!.textContent).toContain('도수치료 60분')
    const count = (customOf('c43').data as { rows: { code: string; count: number }[] }).rows.find((row) => row.code === 'DS060')!.count
    expect(screen.getByText(`고른 처방 1개 · ${count.toLocaleString('en-US')}건`)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'DS060 빼기' })).toBeTruthy()
  })

  it('AC-10014.1: [+ 처방 고르기]로 찾아 누르면 저장하고 칩이 생긴다', async () => {
    draw('c43')
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '+ 처방 고르기' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '처방 찾기' }), { target: { value: 'ij2' } })
    const option = screen.getByRole('button', { name: /IJ201 관절강 주사/ })
    fireEvent.click(option)
    await waitFor(() => expect(addRxPick).toHaveBeenCalledWith({ code: 'IJ201', name: '관절강 주사' }))
    expect(screen.getByRole('button', { name: 'IJ201 빼기' })).toBeTruthy()
    expect(screen.getByText(/^고른 처방 2개 · /)).toBeTruthy()
  })

  it('AC-10014.1: 찾은 처방 목록 · 부위 목록은 글머리 점이 없다(list-none)', async () => {
    draw('c43')
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '+ 처방 고르기' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '처방 찾기' }), { target: { value: 'ij2' } })
    const found = screen.getByRole('button', { name: /IJ201 관절강 주사/ }).closest('ul')!
    expect(found.className.split(/\s+/)).toContain('list-none')
    cleanup()
    draw('c48')
    fireEvent.click(screen.getByRole('button', { name: '펼치기' }))
    for (const list of document.querySelectorAll('ul, ol')) expect(list.className.split(/\s+/)).toContain('list-none')
  })

  it('AC-10014.1: 칩 [×]를 누르면 저장에서도 뺀다', async () => {
    draw('c43')
    fireEvent.click(await screen.findByRole('button', { name: 'DS060 빼기' }))
    await waitFor(() => expect(removeRxPick).toHaveBeenCalledWith('DS060'))
    expect(screen.queryByRole('button', { name: 'DS060 빼기' })).toBeNull()
    expect(screen.getByText('처방을 고르면 건수 · 신환 · 재진을 견줘요')).toBeTruthy()
  })

  it('AC-10014.1: 이 기간에 숫자가 없는 고른 처방은 건수 0 줄이고 비교는 – 다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([{ code: 'QQ777', name: '지어낸 처방' }])
    draw('c43')
    const table = await screen.findByRole('table')
    const cells = within(within(table).getAllByRole('row')[1]!).getAllByRole('cell').map((td) => td.textContent)
    expect(cells).toEqual(['QQ777', '지어낸 처방', '0건', '0명', '0건', '–'])
  })

  it('AC-17601.4: 칸이 일곱(작년 같은 달보다)이면 숫자가 없는 고른 처방 줄도 일곱 칸이고 비교 두 칸은 – 다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([{ code: 'QQ777', name: '지어낸 처방' }])
    const viz = customOf('c43')
    const shown = viz.data as { head: string[]; rows: unknown[] }
    draw('c43', { data: { ...shown, head: [...shown.head, '작년 같은 달보다'] } })
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader')).toHaveLength(7)
    const cells = within(within(table).getAllByRole('row')[1]!).getAllByRole('cell').map((td) => td.textContent)
    expect(cells).toEqual(['QQ777', '지어낸 처방', '0건', '0명', '0건', '–', '–'])
  })

  it('AC-10014.1: 보기만(관리자 보는 중 · 미리 보기)이면 고르기 · 빼기 단추가 없다', async () => {
    draw('c43', { readOnly: true })
    await screen.findByRole('table')
    expect(screen.queryByRole('button', { name: '+ 처방 고르기' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'DS060 빼기' })).toBeNull()
    expect(screen.getAllByText('DS060').length).toBeGreaterThan(0)
  })

  it('AC-10014.1: 읽지 못하면 [다시 읽기]가 보이고 누르면 다시 읽는다', async () => {
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('가짜 실패'))
    draw('c43')
    fireEvent.click(await screen.findByRole('button', { name: '다시 읽기' }))
    expect(await screen.findByRole('table')).toBeTruthy()
    expect(readRxPicks).toHaveBeenCalledTimes(2)
  })

  it('AC-10014.1 · AC-10034.3: 보고(종이)에서는 저장을 읽지 않고 많은 차례 표(fallback)를 그린다', () => {
    draw('c43', { mode: 'report' })
    expect(readRxPicks).not.toHaveBeenCalled()
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '지난 30일보다'])
    expect(within(table).getAllByRole('row')[1]!.textContent).toContain('PT01')
  })
})

describe('AC-10014.5 48 부위 줄 · 기타 [펼치기]', () => {
  it('AC-10014.5: 부위 줄마다 이름 · 환자 · 매출 글을 그린다(환자 많은 차례, 기타는 끝)', () => {
    draw('c48')
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '')
    expect(items[0]).toContain('허리')
    expect(items[0]).toContain('412명 · 3,502만원')
    expect(items.at(-1)).toContain('기타')
  })

  it('AC-10014.5: 기타 [펼치기]를 누르면 코드 · N명과 그 밖 한 줄이 보이고 [접기]로 닫는다', () => {
    draw('c48')
    expect(screen.queryByText('M7966')).toBeNull()
    const open = screen.getByRole('button', { name: '펼치기' })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(open)
    const code = screen.getByText('M7966')
    expect(code.className).toContain('font-mono')
    expect(screen.getByText('12명')).toBeTruthy()
    expect(screen.getByText('R51')).toBeTruthy()
    expect(screen.getByText('그 밖 4개 코드')).toBeTruthy()
    expect(screen.getByText('9명')).toBeTruthy()
    const close = screen.getByRole('button', { name: '접기' })
    expect(close.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(close)
    expect(screen.queryByText('M7966')).toBeNull()
  })

  it('AC-10014.5: 기타에 든 코드가 없으면 [펼치기]가 없고, 보고(종이)에서도 없다', () => {
    const data = customOf('c48').data as { other: unknown[] }
    draw('c48', { data: { ...data, other: [] } })
    expect(screen.queryByRole('button', { name: '펼치기' })).toBeNull()
    cleanup()
    draw('c48', { mode: 'report' })
    expect(screen.queryByRole('button', { name: '펼치기' })).toBeNull()
  })
})

describe('AC-17501.1 숫자 칸 머리 글은 숫자와 같은 쪽', () => {
  const classesOf = (table: HTMLElement) =>
    within(table)
      .getAllByRole('columnheader')
      .map((th) => th.className.split(' '))
  function expectAligned(table: HTMLElement) {
    const heads = classesOf(table)
    expect(heads).toHaveLength(6)
    // 글 칸(코드 · 이름)은 왼쪽, 숫자 칸(건수 · 신환 · 재진 · ○○보다)은 오른쪽 — 아래 숫자 칸(tdNum)과 같은 쪽
    heads.forEach((names, i) => {
      if (i < 2) {
        expect(names, `머리 ${i}`).toContain('text-left')
        expect(names, `머리 ${i}`).not.toContain('text-right')
      } else {
        expect(names, `머리 ${i}`).toContain('text-right')
        expect(names, `머리 ${i}`).not.toContain('text-left')
      }
    })
    const cells = within(table).getAllByRole('row')[1]!.querySelectorAll('td')
    cells.forEach((td, i) => expect(td.className.split(' ').includes('text-right'), `칸 ${i}`).toBe(i >= 2))
  }

  it('AC-17501.1: 고른 처방 표의 숫자 칸 머리 글은 오른쪽 정렬이다', async () => {
    draw('c43')
    expectAligned(await screen.findByRole('table'))
  })

  it('AC-17501.1: 보고(종이) fallback 표도 같다', () => {
    draw('c43', { mode: 'report' })
    expectAligned(screen.getByRole('table'))
  })
})
