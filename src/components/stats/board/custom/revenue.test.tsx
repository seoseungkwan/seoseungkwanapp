// @vitest-environment jsdom
// 매출 탭 특수 부품(spec stats-board TASK-12, AC-10011.6 · AC-10005.4 · AC-10004.7): 16 치료별 재료 원가율 표(원가율 막대). 숫자는 지어낸 값이다
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardCtx, TableModel } from '@/types/statsBoard'
import { collectAll } from '../collect'
import { revenueSources } from '../fixtures/revenue'
import { cardModel } from '../models'
import { itemsOf } from '../registry'
import { CUSTOM } from './index'
import { CUSTOM as REVENUE } from './revenue'

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const HEAD = ['치료', '매출', '재료비', '매출 중 재료비 %']
const FALLBACK: TableModel = { head: HEAD, rows: [['주사', '100만 원', '18만 원', '18.4%']], lefts: [0], rowKeys: ['tA'] }
const DATA = {
  rows: [
    { key: 'tA', name: '주사', amount: '100만 원', cost: '18만 원', rate: 18.4 },
    { key: 'tB', name: '물리치료', amount: '200만 원', cost: '9만 원', rate: 4.6 },
  ],
}

const Cost = REVENUE['c16:cost']

describe('AC-10011.6 16 치료별 재료 원가율 부품', () => {
  it('묶음 파일(CUSTOM)에 c16:cost 열쇠로 들어 있다', () => {
    expect(Object.keys(REVENUE)).toEqual(['c16:cost'])
    expect(CUSTOM['c16:cost']).toBe(Cost)
  })

  it('AC-10011.6: 머리 칸 · 줄마다 치료 · 매출 · 재료비 · 매출 중 재료비 %(막대 + 글)', () => {
    render(<Cost data={DATA} fallback={FALLBACK} ctx={ALL} mode="stats" readOnly={false} />)
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(HEAD)
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getAllByRole('cell').map((td) => td.textContent))).toEqual([
      ['주사', '100만 원', '18만 원', '18.4%'],
      ['물리치료', '200만 원', '9만 원', '4.6%'],
    ])
    // 막대 폭은 가장 큰 원가율이 100%
    const bars = table.querySelectorAll<HTMLElement>('[data-bar]')
    expect([...bars].map((bar) => bar.style.width)).toEqual(['100%', '25%'])
  })

  it('AC-10004.5: 숫자 칸(매출 · 재료 원가 · 원가율)은 머리 칸도 오른쪽 맞춤이라 숫자 칸 위에 머리가 선다(첫 칸만 왼쪽)', () => {
    render(<Cost data={DATA} fallback={FALLBACK} ctx={ALL} mode="stats" readOnly={false} />)
    const heads = within(screen.getByRole('table')).getAllByRole('columnheader')
    const align = (el: HTMLElement) => el.className.split(/\s+/).filter((one) => one === 'text-left' || one === 'text-right')
    expect(heads.map(align)).toEqual([['text-left'], ['text-right'], ['text-right'], ['text-right']])
    const first = within(screen.getByRole('table')).getAllByRole('row')[1]!
    expect(within(first).getAllByRole('cell').map(align)).toEqual([[], ['text-right'], ['text-right'], ['text-right']])
  })

  it('AC-10005.4: 처방 묶음을 고르면 그 줄은 파랗게(data-picked), 나머지 줄은 흐리게(data-dim)', () => {
    render(<Cost data={DATA} fallback={FALLBACK} ctx={{ ...ALL, rx: { kind: 'group', key: 'tB' } }} mode="stats" readOnly={false} />)
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows[1].getAttribute('data-picked')).toBe('true')
    expect(rows[0].getAttribute('data-dim')).toBe('true')
    expect(rows[1].getAttribute('data-dim')).toBeNull()
  })

  it('AC-10004.7: 모양이 틀린 자료면 fallback 표를 그대로 그린다(NaN 없음)', () => {
    const { container } = render(<Cost data={{ rows: [{ name: 1 }] }} fallback={FALLBACK} ctx={ALL} mode="report" readOnly />)
    expect(screen.getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual(['주사100만 원18만 원18.4%'])
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('AC-10034.1: 시험 자료 모델로 그리면 머리 칸이 쉬운 말(치료 · 매출 · 재료비 · 매출 중 재료비 %)', () => {
    const data = collectAll(revenueSources('last'))
    const model = cardModel(itemsOf('revenue').find((one) => one.id === 'c16')!, data, ALL)
    if (model.kind !== 'ok' || model.viz?.kind !== 'custom') throw new Error('custom 그림이 아니다')
    render(<Cost data={model.viz.data} fallback={model.viz.fallback} ctx={ALL} mode="stats" readOnly={false} />)
    expect(within(screen.getByRole('table')).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(HEAD)
  })

  it('AC-10004.7: 시험 자료 모델의 data로 그려도 NaN · undefined · Infinity가 없다', () => {
    const data = collectAll(revenueSources('last'))
    const model = cardModel(itemsOf('revenue').find((one) => one.id === 'c16')!, data, ALL)
    if (model.kind !== 'ok' || model.viz?.kind !== 'custom') throw new Error('custom 그림이 아니다')
    const { container } = render(<Cost data={model.viz.data} fallback={model.viz.fallback} ctx={ALL} mode="stats" readOnly={false} />)
    expect(screen.getAllByRole('row')).toHaveLength(model.viz.fallback.rows.length + 1)
    expect(container.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })
})
