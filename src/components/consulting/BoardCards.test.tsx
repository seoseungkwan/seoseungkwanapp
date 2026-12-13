// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { testClinic, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import { itemById } from '@/components/stats/board/registry'
import type { ItemId } from '@/types/statsBoard'
import { BoardCards, spanFor } from './BoardCards'
import { ConsultingProvider } from './provider'
import { cardStore } from './testCards'
import type { ConsultingStore } from './store'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 컨설팅 화면 안의 통계 카드(spec consulting REQ-13209 AC-13209.5, design.md §16)

const clinic = testClinic('many')
const NOV = { kind: 'month', month: '2026-11' } as const
const draw = (store: ConsultingStore, over: Partial<Parameters<typeof BoardCards>[0]> = {}, who = clinic) =>
  render(
    <ConsultingProvider today={TEST_TODAY} store={store}>
      <BoardCards clinic={who.hospital} tab="people" ids={['c18', 'c25']} span={NOV} {...over} />
    </ConsultingProvider>,
  )
const titleOf = (id: ItemId) => itemById(id)!.title
afterEach(cleanup)

describe('다른 의원의 통계 카드(BoardCards)', () => {
  it('AC-13209.5: 고른 카드만 통계 탭 카드 모양으로 그리고, 보고에 넣기 메뉴는 없다', async () => {
    draw(cardStore(clinic).store)
    expect(await screen.findByText(titleOf('c18'))).toBeTruthy()
    expect(screen.getByText(titleOf('c25'))).toBeTruthy()
    expect(screen.queryByText(titleOf('c19'))).toBeNull()
    expect(screen.queryByText(/보고에 넣기/)).toBeNull()
  })
  it('AC-13209.5: 한 화면에 묶음이 둘이어도 같은 읽기는 한 번만 부른다', async () => {
    const { store, board } = cardStore(clinic)
    render(
      <ConsultingProvider today={TEST_TODAY} store={store}>
        <BoardCards clinic={clinic.hospital} tab="people" ids={['c18']} span={NOV} />
        <BoardCards clinic={clinic.hospital} tab="people" ids={['c25']} span={NOV} />
      </ConsultingProvider>,
    )
    await screen.findByText(titleOf('c18'))
    await screen.findByText(titleOf('c25'))
    expect(board).toHaveBeenCalledTimes(1)
  })
  it('AC-13209.5: 원장님 한 분을 고르면 달 흐름 카드를 숨기고 까닭을 말한다', async () => {
    draw(cardStore(clinic).store, { tab: 'summary', ids: ['c88', 'c91'], doc: 'D01' })
    expect(await screen.findByText(titleOf('c91'))).toBeTruthy()
    expect(screen.queryByText(titleOf('c88'))).toBeNull()
    expect(screen.getByText(/원장님 한 분으로는/)).toBeTruthy()
  })
  it('AC-13209.5: 치료 묶음으로 거르면 카드마다 그 묶음으로 다시 세고, 거를 수 없는 카드는 흐려진다', async () => {
    const { store } = cardStore(clinic)
    const textOf = async (over: Partial<Parameters<typeof BoardCards>[0]>) => {
      const view = draw(store, { tab: 'summary', ids: ['c91'], ...over })
      await screen.findByText(titleOf('c91'))
      const text = view.container.textContent
      view.unmount()
      return text
    }
    const plain = await textOf({})
    expect(await textOf({})).toBe(plain)
    expect(await textOf({ rx: { kind: 'group', key: '없는 묶음' } })).not.toBe(plain)
  })
  it('AC-13209.2: 못 읽으면 번호와 다시 불러오기가 나오고, 누르면 다시 읽는다', async () => {
    const { store } = cardStore(clinic)
    const real = store.board
    let broken = true
    draw({ ...store, board: vi.fn((id, key) => (broken ? Promise.reject(new Error('끊김')) : real(id, key))) } as ConsultingStore)
    await screen.findByText(/E-CONSULT-READ/)
    broken = false
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(await screen.findByText(titleOf('c18'))).toBeTruthy()
  })
  it('AC-13209.2: 의사랑 의원은 왜 빈 카드가 있는지 말한다', async () => {
    const uis = testClinic('uis')
    draw(cardStore(uis).store, {}, uis)
    expect(await screen.findByText(/의사랑을 쓰는 의원이라/)).toBeTruthy()
  })
})

describe('고른 기간 → 카드 기간(spanFor)', () => {
  const T = '2026-12-13'
  it('AC-13206.5: 저장본이 있는 기간이면 그대로, 아니면 끝날이 든 달로 바꾸고 그렇다고 알린다', () => {
    expect(spanFor({ from: '2026-11-01', to: '2026-11-30' }, T)).toEqual({ span: { kind: 'month', month: '2026-11' }, exact: true })
    expect(spanFor({ from: '2026-12-01', to: '2026-12-12' }, T)).toEqual({ span: { kind: 'month', month: '2026-12' }, exact: true })
    expect(spanFor({ from: '2026-12-06', to: '2026-12-12' }, T)).toEqual({ span: { kind: 'q7d' }, exact: true })
    expect(spanFor({ from: '2026-11-13', to: '2026-12-12' }, T)).toEqual({ span: { kind: 'q30d' }, exact: true })
    expect(spanFor({ from: '2025-12-01', to: '2026-11-30' }, T)).toEqual({ span: { kind: 'q12m' }, exact: false })
    expect(spanFor({ from: '2026-01-01', to: '2026-11-30' }, T).exact).toBe(true)
    expect(spanFor({ from: '2026-01-01', to: '2026-12-12' }, T)).toEqual({ span: { kind: 'q12m' }, exact: false })
    expect(spanFor({ from: '2026-10-05', to: '2026-11-18' }, T)).toEqual({ span: { kind: 'month', month: '2026-11' }, exact: false })
  })
})
