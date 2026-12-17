import { describe, expect, it } from 'vitest'
import { diffDays } from '@/lib/analytics/dates'
import type { AuditView } from '@/types/audit'
import { readRange } from '../dateList'
import { compareOf, dateAsks, monthsOf, periodText, visibleOf } from './months'

const TODAY = '2026-12-17'
const days = ({ from, to }: { from: string; to: string }) => diffDays(from, to) + 1

describe('기간 → 달들', () => {
  it('AC-15302.1: 최근 6달은 오늘이 든 달부터 옛 달 차례이고, 3년은 36달이다', () => {
    expect(monthsOf({ back: 6 }, TODAY)).toEqual(['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07'])
    expect(monthsOf({ back: 12 }, '2026-03-01').at(-1)).toBe('2025-04')
    expect(monthsOf({ back: 36 }, TODAY)).toHaveLength(36)
  })

  it('AC-15302.1: 조사 기간은 끝 달부터 첫 달까지이고, 앞날의 달은 빼며 36달을 넘지 않는다', () => {
    expect(monthsOf({ from: '2026-06', to: '2026-08' }, TODAY)).toEqual(['2026-08', '2026-07', '2026-06'])
    expect(monthsOf({ from: '2026-11', to: '2027-03' }, TODAY)).toEqual(['2026-12', '2026-11'])
    expect(monthsOf({ from: '2020-01', to: '2026-12' }, TODAY)).toHaveLength(36)
    expect(monthsOf({ from: '2026-08', to: '2026-06' }, TODAY)).toEqual([])
    expect(monthsOf({ from: '', to: '' }, TODAY)).toEqual([])
  })

  it('AC-15302.1: 달마다 1일 ~ 말일이고 이달은 오늘까지다. 읽는 기간은 언제나 도우미 한도 35일 안이다', () => {
    expect(visibleOf('2026-12', TODAY)).toEqual({ from: '2026-12-01', to: TODAY })
    expect(visibleOf('2026-11', TODAY)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(visibleOf('2024-02', TODAY)).toEqual({ from: '2024-02-01', to: '2024-02-29' })
    for (const month of monthsOf({ back: 36 }, TODAY)) expect(days(readRange(visibleOf(month, TODAY))), month).toBeLessThanOrEqual(35)
  })

  it('AC-15302.2: 진료한 날은 12달씩 나눠 묻고, 사이가 빈 달들도 400일을 넘기지 않는다', () => {
    const asks = dateAsks(monthsOf({ back: 36 }, TODAY), TODAY)
    expect(asks).toEqual([
      { from: '2026-01-01', to: TODAY },
      { from: '2025-01-01', to: '2025-12-31' },
      { from: '2024-01-01', to: '2024-12-31' },
    ])
    expect(dateAsks(['2026-12', '2024-03'], TODAY)).toEqual([
      { from: '2026-12-01', to: TODAY },
      { from: '2024-03-01', to: '2024-03-31' },
    ])
    for (const ask of asks) expect(days(ask)).toBeLessThanOrEqual(400)
    expect(dateAsks([], TODAY)).toEqual([])
  })

  it('AC-15302.1: 기간 글은 첫 달 ~ 끝 달이고 한 달이면 하나다', () => {
    expect(periodText(['2026-12', '2026-11', '2026-07'])).toBe('2026년 7월 ~ 2026년 12월')
    expect(periodText(['2026-12'])).toBe('2026년 12월')
  })
})

describe('산 것과 청구한 것을 견줄 달', () => {
  const view = (purchase: string[]): AuditView => ({
    months: [
      { month: '2026-12', state: 'done', visits: 10 },
      { month: '2026-11', state: 'done', visits: 10 },
      { month: '2026-10', state: 'empty', visits: 0 },
      { month: '2026-09', state: 'failed', visits: 0 },
      { month: '2026-08', state: 'done', visits: 10 },
    ],
    ran: [],
    groups: [],
    drugs: [],
    purchase: { files: [], months: purchase, loose: 0 },
  })

  it('AC-15305.4: 엑셀이 맡은 달이면서 살펴본 달만 견주고, 이달과 못 읽은 달은 뺀다. 빠진 달을 까닭마다 준다', () => {
    expect(compareOf(view(['2026-07', '2026-09', '2026-10', '2026-11', '2026-12']), TODAY)).toEqual({
      months: ['2026-10', '2026-11'],
      noFile: ['2026-08'],
      notSeen: ['2026-07', '2026-09'],
    })
  })

  it('AC-15305.4: 올린 엑셀이 없으면 견줄 달이 없다', () => {
    expect(compareOf(view([]), TODAY)).toEqual({ months: [], noFile: ['2026-08', '2026-10', '2026-11'], notSeen: [] })
  })
})
