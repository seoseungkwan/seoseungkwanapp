import { describe, expect, it } from 'vitest'
import type { AuditDrug } from '@/types/audit'
import { drugSheet } from './drugSheet'

const drug = (bought: AuditDrug['bought'], claimed: AuditDrug['claimed']): AuditDrug => ({ key: 'a', name: '가상마취주', cls: 'local_anesthetic', bought, claimed, unread: 0 })

describe('산 것과 청구한 것 견주기', () => {
  it('AC-15305.4: 고른 달만 더해 남은 것 + 산 것 × 포장 수 - 청구한 것을 낸다', () => {
    const item = drug({ '2026-09': 100, '2026-10': 2, '2026-11': 1 }, { '2026-10': 40, '2026-11': 25 })
    expect(drugSheet(item, { start: 5, pack: 10 }, ['2026-10', '2026-11'])).toEqual({ bought: 30, claimed: 65, left: -30, over: true })
    expect(drugSheet(item, { start: 5, pack: 10 }, [])).toEqual({ bought: 0, claimed: 0, left: 5, over: false })
  })

  it('AC-15305.5: 적은 값을 고치면 결과가 바뀌고, 소수 찌꺼기 때문에 더 청구로 보이지 않는다', () => {
    const item = drug({ '2026-10': 0.3 }, { '2026-10': 0.1 + 0.2 })
    expect(drugSheet(item, { start: 0, pack: 1 }, ['2026-10'])).toEqual({ bought: 0.3, claimed: 0.3, left: 0, over: false })
    expect(drugSheet(item, { start: 0.1, pack: 2 }, ['2026-10'])).toEqual({ bought: 0.6, claimed: 0.3, left: 0.4, over: false })
  })
})
