import { describe, expect, it } from 'vitest'
import { AUTO_HELPER, LATEST_HELPER } from '@/lib/bridge/versions'
import { helperCounts, helperStatus, type HelperSeen } from './helperSeen'

// '도우미' 칸의 글과 곳 수 (specs/helper-status REQ-18403 · REQ-18404). 판 · 때는 지어낸 값이다
const TODAY = '2026-12-22'
const at = (day: string, time: string): string => new Date(`${day}T${time}:00+09:00`).toISOString()
const seen = (version: string, seenAt = at(TODAY, '13:58')): HelperSeen => ({ version, seenAt })

describe('helperStatus', () => {
  it('AC-18403.2: 웹이 아는 가장 새 판과 같거나 높으면 새 판, 0.19.0 이상이면 옛 판, 그보다 낮으면 손으로 설치다', () => {
    expect(AUTO_HELPER).toBe('0.19.0')
    const kindOf = (version: string) => helperStatus(seen(version), TODAY).kind
    expect([LATEST_HELPER, '99.0.0'].map(kindOf)).toEqual(['new', 'new'])
    expect(['0.28.0', '0.20.1', '0.19.0'].map(kindOf)).toEqual(['old', 'old', 'old'])
    expect(['0.18.2', '0.9.0', '0.3.0'].map(kindOf)).toEqual(['manual', 'manual', 'manual'])
  })

  it.each([
    [TODAY, '13:58', '오늘 오후 1:58 연결'],
    [TODAY, '09:04', '오늘 오전 9:04 연결'],
    [TODAY, '00:05', '오늘 오전 12:05 연결'],
    ['2026-12-21', '18:12', '어제 오후 6:12 연결'],
    ['2026-12-21', '23:59', '어제 오후 11:59 연결'],
    ['2026-12-20', '12:05', '12월 20일 오후 12:05 연결'],
  ])('AC-18403.3: %s %s의 연결은 "%s"', (day, time, when) => {
    expect(helperStatus(seen('0.30.0', at(day, time)), TODAY)).toMatchObject({ when, stale: false })
  })

  it.each([
    ['2026-12-19', '23:59', '3일째 연결 없음'],
    ['2026-12-17', '09:00', '5일째 연결 없음'],
    ['2025-12-22', '09:00', '365일째 연결 없음'],
  ])('AC-18403.3: 사흘 앞부터는 날 수로 보인다(%s %s → %s)', (day, time, when) => {
    expect(helperStatus(seen('0.30.0', at(day, time)), TODAY)).toMatchObject({ when, stale: true })
  })

  it('AC-18403.3: 이 PC 날짜가 늦어 앞날로 보이는 때도 오늘로 보인다', () => {
    expect(helperStatus(seen('0.30.0', at('2026-12-23', '00:10')), TODAY)).toMatchObject({ when: '오늘 오전 12:10 연결', stale: false })
  })
})

describe('helperCounts', () => {
  it('AC-18404.3: 비트를 쓰는 의원만 세고, 손으로 설치할 판도 옛 판에 넣는다', () => {
    const rows = [
      { id: 'a', emr: 'bit' },
      { id: 'b', emr: 'bit' },
      { id: 'c', emr: 'bit' },
      { id: 'd', emr: 'bit' },
      { id: 'e', emr: 'uisarang' },
      { id: 'f', emr: 'egis' },
      { id: 'g', emr: 'other' },
    ] as const
    const list = new Map([['a', seen(LATEST_HELPER)], ['b', seen('0.28.0')], ['c', seen('0.18.2')], ['e', seen('0.30.0')], ['없는 줄', seen('0.30.0')]])
    expect(helperCounts(rows, list)).toEqual({ bit: 4, fresh: 1, old: 2, none: 1 })
    expect(helperCounts([], list)).toEqual({ bit: 0, fresh: 0, old: 0, none: 0 })
  })
})
