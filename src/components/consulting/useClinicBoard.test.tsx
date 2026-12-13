// @vitest-environment jsdom
import { cleanup, configure, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { exceptionsOf, faceOf, tabBoard, testClinic, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import type { Span } from '@/components/admin/compare/stats/period'
import { cardModel } from '@/components/stats/board/models'
import { BOARD_TABS, itemsOf } from '@/components/stats/board/registry'
import type { BoardCtx } from '@/types/statsBoard'
import { ConsultingProvider } from './provider'
import type { ConsultingStore } from './store'
import { cardStore } from './testCards'
import { MONTHLY_CARDS, useClinicBoard } from './useClinicBoard'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

const clinic = testClinic('many')
const NOV: Span = { kind: 'month', month: '2026-11' }
const mount = (store: ConsultingStore, tab: Parameters<typeof useClinicBoard>[1], span: Span = NOV) =>
  renderHook(() => useClinicBoard([clinic.hospital], tab, span), {
    wrapper: ({ children }: { children: ReactNode }) => <ConsultingProvider today={TEST_TODAY} store={store}>{children}</ConsultingProvider>,
  })

afterEach(cleanup)

describe('한 의원의 통계 카드 자료(useClinicBoard)', () => {
  it('AC-13209.5: 탭마다 통계 탭과 같은 카드 모델이 나오고, 원장님 한 분만 고른 것도 같다', async () => {
    const real = tabBoard(clinic, NOV).data
    const doctor = real.clinic.doctors[0]!
    let drawn = 0
    let byDoctor = 0
    for (const { id: tab } of BOARD_TABS) {
      const { store } = cardStore(clinic)
      const { result, unmount } = mount(store, tab)
      await waitFor(() => expect(result.current.byId[clinic.hospital.id]?.kind).toBe('ready'))
      const state = result.current.byId[clinic.hospital.id]
      if (state?.kind !== 'ready') throw new Error('자료 없음')
      for (const item of itemsOf(tab)) {
        const hows = exceptionsOf(item.id, NOV).map((one) => one.how)
        if (hows.includes('other') || hows.includes('same-data')) continue
        const ctx: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
        expect(faceOf(cardModel(item, state.data, ctx), hows), item.id).toEqual(faceOf(cardModel(item, real, ctx), hows))
        drawn++
        // 열두 달 흐름을 쓰는 카드 셋은 달 조각에 원장님 나눔이 없어 원장님 한 분으로는 견주지 않는다(BoardCards가 숨긴다)
        if (!item.doc || MONTHLY_CARDS.includes(item.id)) continue
        const one: BoardCtx = { ...ctx, doc: doctor.code }
        expect(faceOf(cardModel(item, state.data, one), hows), `${item.id} 원장님`).toEqual(faceOf(cardModel(item, real, one), hows))
        byDoctor++
      }
      unmount()
    }
    expect(drawn).toBeGreaterThan(80)
    expect(byDoctor).toBeGreaterThan(20)
  }, 60_000)

  it('AC-13209.5: 같은 저장본은 한 번만 부르고, 달 흐름 조각과 비트 조각은 지금 함수로 읽는다', async () => {
    const { store, board, snapshot } = cardStore(clinic)
    const { result } = mount(store, 'people')
    await waitFor(() => expect(result.current.byId[clinic.hospital.id]?.kind).toBe('ready'))
    expect(board).toHaveBeenCalledTimes(1)
    expect(board).toHaveBeenCalledWith(clinic.hospital.id, 'm11')
    for (const [, key, part] of snapshot.mock.calls) expect(key === 'months' || !part.startsWith('board:'), `${key} ${part}`).toBe(true)
  })
})
