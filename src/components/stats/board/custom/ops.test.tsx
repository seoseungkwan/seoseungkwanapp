import { describe, expect, it } from 'vitest'
import type { BoardCtx } from '@/types/statsBoard'
import { blankSources, collectAll } from '../collect'
import { OPS_G1, OPS_PERIODS, opsData } from '../fixtures/ops'
import { MODELS } from '../models/ops'
import { itemsOf } from '../registry'
import { CUSTOM } from './ops'

// 운영·예약 탭 특수 부품(spec stats-board design.md §1 Viz 'custom'). 운영·예약 카드는 102 환자가 머문 시간(new-stay)만 특수 부품
// (코드 띠 · 종류 네 칸 · 1시간 넘게 · 그림 둘)이고 나머지는 모두 공통 그림(heat · bars · lines · donut · spark · table)이다.
// 모델이 'custom'을 내면 부품이 있어야 한다
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const CTXS: BoardCtx[] = [ALL, { ...ALL, doc: '01' }, { ...ALL, rx: { kind: 'group', key: OPS_G1 } }, { ...ALL, cmp: 'yoy' }]

describe('AC-10016.1 · AC-10905.3 운영·예약 특수 부품', () => {
  it('AC-10016.1 · AC-10905.3: 특수 부품은 c102 하나이고, 모델은 c102만 custom 그림(열쇠 c102)을 내며 나머지는 빈 자료 · 찬 자료 어디서도 내지 않는다', () => {
    expect(Object.keys(CUSTOM)).toEqual(['c102'])
    const datas = [collectAll(blankSources(OPS_PERIODS.q30d)), opsData()]
    let custom = 0
    for (const item of itemsOf('ops')) {
      const model = MODELS[item.id]
      expect(model, item.id).toBeDefined()
      for (const data of datas)
        for (const ctx of CTXS) {
          const got = model!(data, ctx)
          if (got.kind !== 'ok' || got.viz?.kind !== 'custom') continue
          expect(item.id).toBe('c102')
          expect(got.viz.key).toBe('c102')
          expect(Object.hasOwn(CUSTOM, got.viz.key)).toBe(true)
          custom += 1
        }
    }
    expect(custom).toBeGreaterThan(0)
  })
})
