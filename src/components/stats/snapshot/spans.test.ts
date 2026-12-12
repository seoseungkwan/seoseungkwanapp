import { describe, expect, it } from 'vitest'
import type { StatsChoice } from '@/components/stats/periodPick'
import { rangeOf, statsRange } from '@/components/stats/view'
import { keyOfChoice, snapshotJobs } from './spans'

// 통째 저장 열쇠마다 센 기간(spec stats-snapshot AC-4202.2). 통계 화면과 같은 기간 함수(statsRange·rangeOf)를 쓰는지 본다. 오늘은 지어낸 날이다

const TODAY = '2026-12-03'
const month = (m: string) => ({ kind: 'month', unit: 'day', month: m }) as const

describe('AC-4202.2 snapshotJobs — 매일 일', () => {
  it('AC-4202.2 매일 일은 이번 달 m, q90d, q30d, q7d 열쇠이고 기간은 통계 화면과 같다', () => {
    const jobs = snapshotJobs(TODAY, 'day')
    expect(jobs.map((job) => job.key)).toEqual(['m12', 'q90d', 'q30d', 'q7d'])
    expect(jobs.find((job) => job.key === 'q7d')!.range).toEqual(statsRange(TODAY, '7d'))
    expect(jobs.find((job) => job.key === 'q30d')!.range).toEqual(statsRange(TODAY, '30d'))
    expect(jobs.find((job) => job.key === 'q90d')!.range).toEqual(statsRange(TODAY, '90d'))
    expect(jobs.find((job) => job.key === 'm12')!.range).toEqual(rangeOf(TODAY, month('2026-12'), false))
  })

  it('AC-4202.2 span = 지금 기간 첫날 ~ min(끝 날, 어제), 견줄 기간 그대로', () => {
    const spans = Object.fromEntries(snapshotJobs(TODAY, 'day').map((job) => [job.key, job.span]))
    expect(spans).toEqual({
      q7d: { from: '2026-11-26', to: '2026-12-02', prevFrom: '2026-11-19', prevTo: '2026-11-25' },
      q30d: { from: '2026-11-03', to: '2026-12-02', prevFrom: '2026-10-04', prevTo: '2026-11-02' },
      q90d: { from: '2026-09-04', to: '2026-12-02', prevFrom: '2026-06-06', prevTo: '2026-09-03' },
      m12: { from: '2026-12-01', to: '2026-12-02', prevFrom: '2026-11-01', prevTo: '2026-11-02' },
    })
  })

  it('AC-4202.2 오늘이 1일이면 이번 달 열쇠가 없다', () => {
    expect(snapshotJobs('2026-12-01', 'day').map((job) => job.key)).toEqual(['q90d', 'q30d', 'q7d'])
  })
})

describe('AC-4202.2 snapshotJobs — 달마다 일', () => {
  it('AC-4202.2 달마다 일은 고리 달 가운데 지난 11달(옛 달부터)과 q12m이다', () => {
    const jobs = snapshotJobs(TODAY, 'month')
    expect(jobs.map((job) => job.key)).toEqual(['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'ytd', 'q12m'])
    expect(jobs.find((job) => job.key === 'm11')!.range).toEqual(rangeOf(TODAY, month('2026-11'), false))
    expect(jobs.find((job) => job.key === 'q12m')!.range).toEqual(statsRange(TODAY, '12m'))
  })

  it('AC-12901.2 최근 12달의 견줄 기간은 작년 첫날 ~ 지난달 말일의 작년 같은 날이다(윤년 2월 말일 포함)', () => {
    const prevOf = (today: string) => {
      const { prevFrom, prevTo } = snapshotJobs(today, 'month').find((job) => job.key === 'q12m')!.span
      return [prevFrom, prevTo]
    }
    expect(prevOf('2026-12-12')).toEqual(['2025-01-01', '2025-11-30'])
    expect(prevOf('2027-01-01')).toEqual(['2025-02-01', '2025-12-31'])
    expect(prevOf('2029-03-10')).toEqual(['2027-04-01', '2028-02-29'])
  })

  it('AC-4202.2 지난 달은 한 달 다 차고, q12m은 지난달 말일에서 끝난다(이번 달 날 없음)', () => {
    const spans = Object.fromEntries(snapshotJobs(TODAY, 'month').map((job) => [job.key, job.span]))
    expect(spans.m01).toEqual({ from: '2026-01-01', to: '2026-01-31', prevFrom: '2025-12-01', prevTo: '2025-12-31' })
    expect(spans.m11).toEqual({ from: '2026-11-01', to: '2026-11-30', prevFrom: '2026-10-01', prevTo: '2026-10-31' })
    expect(spans.q12m).toEqual({ from: '2026-01-01', to: '2026-11-30', prevFrom: '2025-01-01', prevTo: '2025-11-30' }) // 작년 쪽도 같은 날까지(AC-12901.2)
  })

  it('AC-4202.2 달마다 일은 1일에도 지난 11달이다', () => {
    const jobs = snapshotJobs('2027-01-01', 'month')
    // 1월이면 올해 1/1~지난달 말일이 없어 ytd가 없다(spec stats-board AC-10007.3)
    expect(jobs.map((job) => job.key)).toEqual(['m02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12', 'q12m'])
    expect(jobs[0]!.span.from).toBe('2026-02-01')
    expect(jobs[10]!.span).toEqual({ from: '2026-12-01', to: '2026-12-31', prevFrom: '2026-11-01', prevTo: '2026-11-30' })
    expect(jobs[11]!.span.to).toBe('2026-12-31')
  })
})

describe('AC-10007.3 snapshotJobs — 올해(ytd)', () => {
  it('AC-10007.3: 달마다 일의 ytd = 올해 1월 1일 ~ 지난달 말일, 견줄 기간 = 작년 같은 범위, 기간은 직접 날짜(월별)와 같다', () => {
    const ytd = snapshotJobs(TODAY, 'month').find((job) => job.key === 'ytd')!
    expect(ytd.span).toEqual({ from: '2026-01-01', to: '2026-11-30', prevFrom: '2025-01-01', prevTo: '2025-11-30' })
    expect(ytd.range).toEqual(rangeOf(TODAY, { kind: 'custom', unit: 'month', from: '2026-01-01', to: '2026-11-30' }, false))
  })

  it('AC-10007.3: 2월이면 ytd는 1월 한 달, 3월 1일이면 1·2월(윤년 아님)', () => {
    expect(snapshotJobs('2027-02-10', 'month').find((job) => job.key === 'ytd')!.span).toEqual({ from: '2027-01-01', to: '2027-01-31', prevFrom: '2026-01-01', prevTo: '2026-01-31' })
    expect(snapshotJobs('2027-03-01', 'month').find((job) => job.key === 'ytd')!.span).toEqual({ from: '2027-01-01', to: '2027-02-28', prevFrom: '2026-01-01', prevTo: '2026-02-28' })
  })

  it('AC-10007.3: 매일 일에는 ytd가 없다', () => {
    expect(snapshotJobs(TODAY, 'day').map((job) => job.key)).not.toContain('ytd')
  })
})

describe('AC-4202.2 keyOfChoice', () => {
  it("AC-4202.2 빠른 단추 '7d'·'30d'·'90d'·'12m' → q7d·q30d·q90d·q12m(month null)", () => {
    const quick: [StatsChoice, string][] = [
      ['7d', 'q7d'],
      ['30d', 'q30d'],
      ['90d', 'q90d'],
      ['12m', 'q12m'],
    ]
    for (const [choice, key] of quick) expect(keyOfChoice(choice, TODAY)).toEqual({ kind: 'key', key, month: null })
  })

  it('AC-4202.2 고리 안 달 고르기 → 그 m 열쇠와 그 달(일별·주별 같음)', () => {
    expect(keyOfChoice(month('2026-11'), TODAY)).toEqual({ kind: 'key', key: 'm11', month: '2026-11' })
    expect(keyOfChoice(month('2026-12'), TODAY)).toEqual({ kind: 'key', key: 'm12', month: '2026-12' })
    expect(keyOfChoice(month('2026-01'), TODAY)).toEqual({ kind: 'key', key: 'm01', month: '2026-01' })
    expect(keyOfChoice({ kind: 'month', unit: 'week', month: '2026-05' }, TODAY)).toEqual({ kind: 'key', key: 'm05', month: '2026-05' })
  })

  it('AC-4202.2 고리보다 옛 달 → old', () => {
    expect(keyOfChoice(month('2025-12'), TODAY)).toEqual({ kind: 'old' })
    expect(keyOfChoice(month('2020-01'), TODAY)).toEqual({ kind: 'old' })
  })

  it('AC-4202.2 해 고르기·직접 날짜 → custom', () => {
    expect(keyOfChoice({ kind: 'year', year: '2026' }, TODAY)).toEqual({ kind: 'custom' })
    expect(keyOfChoice({ kind: 'custom', unit: 'day', from: '2026-11-01', to: '2026-11-30' }, TODAY)).toEqual({ kind: 'custom' })
  })
})

describe('AC-10007.4 keyOfChoice — 올해 누적', () => {
  it("AC-10007.4: 'ytd'를 고르면 저장본 ytd 열쇠(month null)를 읽는다", () => {
    expect(keyOfChoice('ytd', TODAY)).toEqual({ kind: 'key', key: 'ytd', month: null })
    expect(keyOfChoice('ytd', '2026-02-01')).toEqual({ kind: 'key', key: 'ytd', month: null })
  })

  it("AC-10007.4: 1월에는 ytd 줄이 없으므로 'ytd'는 custom이다(작년 12월에 저장한 옛 ytd 줄을 올해처럼 그리지 않는다)", () => {
    expect(keyOfChoice('ytd', '2027-01-01')).toEqual({ kind: 'custom' })
    expect(keyOfChoice('ytd', '2027-01-20')).toEqual({ kind: 'custom' })
  })
})
