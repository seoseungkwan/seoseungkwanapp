import { describe, expect, it } from 'vitest'
import type { BoardCtx } from '@/types/statsBoard'
import { blankSources, collectAll } from '../collect'
import { OPS_G1, OPS_PERIODS, opsData } from '../fixtures/ops'
import { MODELS } from '../models/ops'
import { itemsOf } from '../registry'
import { CUSTOM } from './ops'

// 운영·예약 탭 특수 부품(spec stats-board design.md §1 Viz 'custom'). 운영·예약 12개는 모두 공통 그림(heat · bars · lines ·
// donut · spark · table)으로 그려서 특수 부품이 없다. 모델이 'custom'을 내면 부품이 있어야 한다
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const CTXS: BoardCtx[] = [ALL, { ...ALL, doc: '01' }, { ...ALL, rx: { kind: 'group', key: OPS_G1 } }, { ...ALL, cmp: 'yoy' }]

describe('AC-10016.1 운영·예약 특수 부품', () => {
  it('AC-10016.1: 운영·예약 카드는 모두 공통 그림이라 특수 부품이 없고, 모델은 빈 자료 · 찬 자료 어디서도 custom 그림을 내지 않는다', () => {
    expect(Object.keys(CUSTOM)).toEqual([])
    const datas = [collectAll(blankSources(OPS_PERIODS.q30d)), opsData()]
    for (const item of itemsOf('ops')) {
      const model = MODELS[item.id]
      expect(model, item.id).toBeDefined()
      for (const data of datas)
        for (const ctx of CTXS) {
          const got = model!(data, ctx)
          if (got.kind === 'ok') expect(got.viz?.kind, item.id).not.toBe('custom')
        }
    }
  })
})
