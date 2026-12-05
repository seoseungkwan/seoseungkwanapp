import { describe, expect, it } from 'vitest'
import { OCT_PERIOD, Q12, Q30, retentionBoard } from '../fixtures/retention'
import { MODELS } from '../models/retention'
import { CUSTOM } from './retention'

// 재방문·끊김 탭 특수 부품(stats-board design.md §1 Viz 'custom'). 36 환자 흐름은 design.md §20대로 보통 선 그림(lines)으로 그려서
// 이 탭에는 특수 부품이 없다(옛 c36:flow 위아래 막대는 지움)

describe('AC-10035.2 36 환자 흐름은 선 그림이라 특수 부품이 없다', () => {
  it('AC-10035.2: CUSTOM이 비어 있고, 이 탭 카드 모델 어느 것도 custom 그림을 내지 않는다', () => {
    expect(Object.keys(CUSTOM)).toEqual([])
    for (const period of [Q30, OCT_PERIOD, Q12]) {
      for (const id of Object.keys(MODELS)) {
        const m = MODELS[id]!(retentionBoard(period), { doc: null, rx: { kind: 'all' }, cmp: 'prev' })
        expect(m.kind === 'ok' ? m.viz?.kind : null, `${id} ${period.key}`).not.toBe('custom')
      }
    }
  })
})
