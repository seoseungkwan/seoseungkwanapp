import { describe, expect, it } from 'vitest'
import type { SnapshotKey, SnapshotPart } from '@/types/snapshot'
import { DAY_QUICK_KEYS, dayRead, isDayRow, isSnapshotKey, isStale, lastMonthEnd, monthKeyOf, monthRead, ringMonths, SNAPSHOT_KEYS, yearAgoEnd, ytdRange } from './keys'

// 통계 통째 저장본의 기간 열쇠(spec stats-snapshot AC-4202.1). 오늘은 지어낸 날이다

const TODAY = '2026-12-03'
const PARTS: SnapshotPart[] = ['bit', 'split', 'rx', 'wide', 'report']

describe('AC-4202.1 기간 열쇠 목록', () => {
  it('AC-4202.1·AC-10007.4 열쇠는 빠른 넷 · m01~m12 · 올해 ytd · all 차례이고, 매일 빠른 열쇠는 q7d·q30d·q90d다', () => {
    expect(SNAPSHOT_KEYS).toEqual(['q7d', 'q30d', 'q90d', 'q12m', 'm01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12', 'ytd', 'all'])
    expect(DAY_QUICK_KEYS).toEqual(['q7d', 'q30d', 'q90d'])
  })

  it('AC-4202.1 isSnapshotKey는 목록의 열쇠만 참이다', () => {
    for (const key of SNAPSHOT_KEYS) expect(isSnapshotKey(key)).toBe(true)
    for (const value of ['m00', 'm13', 'm1', 'q1d', 'q12M', 'ALL', '', null, 7, undefined]) expect(isSnapshotKey(value)).toBe(false)
  })

  it("AC-4202.1 monthKeyOf('2026-11') = m11, 1월은 m01", () => {
    expect(monthKeyOf('2026-11')).toBe('m11')
    expect(monthKeyOf('2027-01')).toBe('m01')
    expect(monthKeyOf('2025-12')).toBe('m12')
  })
})

describe('AC-10007.4 올해 누적 열쇠 ytd', () => {
  it('AC-10007.4: isSnapshotKey는 ytd를 안다', () => {
    expect(isSnapshotKey('ytd')).toBe(true)
    expect(isSnapshotKey('YTD')).toBe(false)
  })

  it('AC-10007.4: ytdRange = 올해 1월 1일 ~ 지난달 말일(저장본 ytd 줄이 센 범위)', () => {
    expect(ytdRange(TODAY)).toEqual({ from: '2026-01-01', to: '2026-11-30' })
    expect(ytdRange('2026-02-01')).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(ytdRange('2026-03-15')).toEqual({ from: '2026-01-01', to: '2026-02-28' })
  })

  it('AC-10007.4: 1월이면 지난달 말일이 작년이라 ytd가 없다(null)', () => {
    expect(ytdRange('2027-01-01')).toBeNull()
    expect(ytdRange('2027-01-31')).toBeNull()
  })
})

describe('AC-12901.1 작년 같은 날', () => {
  it('AC-12901.1: 열두 달 앞 같은 날, 달 말일이면 작년 그 달 말일(윤년 2월 포함)', () => {
    expect(yearAgoEnd('2026-12-02')).toBe('2025-12-02')
    expect(yearAgoEnd('2026-11-30')).toBe('2025-11-30')
    expect(yearAgoEnd('2029-02-28')).toBe('2028-02-29')
    expect(yearAgoEnd('2028-02-28')).toBe('2027-02-28')
    expect(yearAgoEnd('2028-02-29')).toBe('2027-02-28')
  })
})

describe('AC-4202.1 고리 달 · 읽을 범위', () => {
  it('AC-4202.1 오늘이 2026-12-03이면 ringMonths = 2026-01 ~ 2026-12(옛 달부터 12개)', () => {
    expect(ringMonths(TODAY)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(ringMonths('2026-03-15')).toEqual(['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'])
  })

  it('AC-4202.1 lastMonthEnd = 지난달 말일', () => {
    expect(lastMonthEnd(TODAY)).toBe('2026-11-30')
    expect(lastMonthEnd('2026-03-01')).toBe('2026-02-28')
    expect(lastMonthEnd('2028-03-31')).toBe('2028-02-29')
  })

  it('AC-4202.1 dayRead = 오늘 − 180일이 든 달 1일 ~ 어제', () => {
    expect(dayRead(TODAY)).toEqual({ from: '2026-06-01', to: '2026-12-02' })
    expect(dayRead('2026-12-01')).toEqual({ from: '2026-06-01', to: '2026-11-30' })
  })

  it('AC-4202.1 monthRead = 이번 달 − 23달 1일 ~ 지난달 말일(800일 이하)', () => {
    expect(monthRead(TODAY)).toEqual({ from: '2025-01-01', to: '2026-11-30' })
    const { from, to } = monthRead('2028-03-01')
    expect({ from, to }).toEqual({ from: '2026-04-01', to: '2028-02-29' })
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
    expect(days).toBeLessThanOrEqual(800)
  })
})

describe('AC-4202.1 매일 줄 · 오래됨', () => {
  it('AC-4202.1 isDayRow는 q7d·q30d·q90d의 칸, 이번 달 m 열쇠의 칸, all의 report만 참이다', () => {
    const day: [SnapshotKey, SnapshotPart][] = [
      ['q7d', 'bit'],
      ['q30d', 'split'],
      ['q90d', 'rx'],
      ['m12', 'bit'],
      ['m12', 'rx'],
      ['all', 'report'],
    ]
    for (const [key, part] of day) expect(isDayRow(key, part, TODAY)).toBe(true)
    const month: [SnapshotKey, SnapshotPart][] = [
      ['q12m', 'bit'],
      ['m11', 'bit'],
      ['m01', 'split'],
      ['all', 'wide'],
    ]
    for (const [key, part] of month) expect(isDayRow(key, part, TODAY)).toBe(false)
    // 1월이 되면 m01이 매일 줄이고 m12는 달마다 줄이다
    expect(isDayRow('m01', 'bit', '2027-01-05')).toBe(true)
    expect(isDayRow('m12', 'bit', '2027-01-05')).toBe(false)
  })

  it('AC-4202.1 isStale: 매일 줄은 as_of < 어제일 때 참이다', () => {
    expect(isStale('q30d', 'bit', '2026-12-02', TODAY)).toBe(false)
    expect(isStale('q30d', 'bit', '2026-12-01', TODAY)).toBe(true)
    expect(isStale('m12', 'split', '2026-12-01', TODAY)).toBe(true)
    expect(isStale('all', 'report', '2026-12-02', TODAY)).toBe(false)
    expect(isStale('all', 'report', '2026-11-30', TODAY)).toBe(true)
  })

  it('AC-4202.1 isStale: 달마다 줄은 as_of < 지난달 말일일 때 참이다', () => {
    expect(isStale('q12m', 'bit', '2026-11-30', TODAY)).toBe(false)
    expect(isStale('q12m', 'bit', '2026-11-29', TODAY)).toBe(true)
    expect(isStale('m11', 'bit', '2026-11-30', TODAY)).toBe(false)
    expect(isStale('m05', 'rx', '2026-10-31', TODAY)).toBe(true)
    expect(isStale('all', 'wide', '2026-11-30', TODAY)).toBe(false)
    expect(isStale('all', 'wide', '2026-10-31', TODAY)).toBe(true)
  })

  it('AC-4202.1 칸이 달라도 같은 열쇠면 같은 규칙이다', () => {
    for (const part of PARTS.filter((p) => p !== 'wide' && p !== 'report')) {
      expect(isStale('q7d', part, '2026-12-01', TODAY)).toBe(true)
      expect(isStale('m11', part, '2026-12-01', TODAY)).toBe(false)
    }
  })
})
