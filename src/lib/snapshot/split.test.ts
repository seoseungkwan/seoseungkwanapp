import { describe, expect, it } from 'vitest'
import { snapshotJobs } from '@/components/stats/snapshot/spans'
import { MAX_READ_DAYS } from '@/components/stats/loadPlan'
import { compareYmd, diffDays, monthOf } from '@/lib/analytics/dates'
import { lastMonthEnd, monthRead } from './keys'
import { splitReads } from './split'

// 큰 의원의 달마다 통째 저장 나눠 읽는 창(spec snap-split REQ-10301). 날짜는 모두 지어낸 오늘 기준이다

describe('AC-10301.1 splitReads — 넓은 창(그 달 − 6달 1일 ~ 읽은 끝) · 좁은 창(그 달 − 3달 1일 ~ min(그 달 + 3달 말일, 읽은 끝))', () => {
  it('AC-10301.1 읽은 끝 2026-11-30 · 지난달 2026-11이면 넓은 창 2026-05-01~2026-11-30, 좁은 창 2026-08-01~2026-11-30', () => {
    expect(splitReads('2026-11', '2026-11-30')).toEqual([
      { from: '2026-05-01', to: '2026-11-30' },
      { from: '2026-08-01', to: '2026-11-30' },
    ])
  })

  it('AC-10301.1 가장 옛 달 2026-01이면 넓은 창 2025-07-01~2026-11-30, 좁은 창 2025-10-01~2026-04-30(그 달 + 3달 말일)', () => {
    expect(splitReads('2026-01', '2026-11-30')).toEqual([
      { from: '2025-07-01', to: '2026-11-30' },
      { from: '2025-10-01', to: '2026-04-30' },
    ])
  })

  it('AC-10301.1 좁은 창 끝은 읽은 끝을 넘지 않는다(2026-09 + 3달 = 12월 말일 → 11월 30일), 해를 넘는 달도 맞게 센다', () => {
    expect(splitReads('2026-09', '2026-11-30')).toEqual([
      { from: '2026-03-01', to: '2026-11-30' },
      { from: '2026-06-01', to: '2026-11-30' },
    ])
    expect(splitReads('2026-02', '2027-01-31')).toEqual([
      { from: '2025-08-01', to: '2027-01-31' },
      { from: '2025-11-01', to: '2026-05-31' },
    ])
  })
})

describe('AC-10301.2 두 창은 그 달 열쇠의 센 기간과 견줄 기간을 다 담고 도우미 한 번 읽기 한도 이하다', () => {
  it.each(['2026-12-03', '2027-01-15', '2026-03-01'])('AC-10301.2 오늘 %s의 지난 11달 달 열쇠마다', (today) => {
    const readTo = monthRead(today).to
    expect(readTo).toBe(lastMonthEnd(today))
    const monthJobs = snapshotJobs(today, 'month').filter((job) => job.key.startsWith('m'))
    expect(monthJobs).toHaveLength(11)
    for (const job of monthJobs) {
      const windows = splitReads(monthOf(job.span.from), readTo)
      expect(windows).toHaveLength(2)
      for (const window of windows) {
        expect(compareYmd(window.from, job.span.prevFrom!)).toBeLessThanOrEqual(0)
        expect(compareYmd(window.from, job.span.from)).toBeLessThanOrEqual(0)
        expect(compareYmd(window.to, job.span.to)).toBeGreaterThanOrEqual(0)
        expect(compareYmd(window.to, readTo)).toBeLessThanOrEqual(0)
        expect(diffDays(window.from, window.to) + 1).toBeLessThanOrEqual(MAX_READ_DAYS)
      }
    }
  })
})
