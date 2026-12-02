// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WideDays } from '@/components/stats/useWideDays'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import type { DayPayload } from '@/types/payload'
import { HolidaySection } from './HolidaySection'
import { StatsCard } from './parts'

// 휴일에 따라 (stats-insights REQ-6107 AC-6107.3, 시안 docs/mockups/stats-insights ⑦ — 날씨 줄 없이 휴일만). 내원 수는 지어낸 값이다.
// 오늘 2026-11-18 → 최근 12달 = 2025-11-18 ~ 2026-11-17

const TODAY = '2026-11-18'
const NOTE = '최근 12달, 같은 요일끼리 견줘요. 공휴일은 2025~2027년 것이 들어 있어요.'
// stats-tabs AC-9109.2 이유 한 줄(requirements.md 글 그대로)
const NONE_LINE = '최근 12달에 저장된 진료한 날이 없어서 견줄 수 없어요.'
const HOLIDAY = new Set(HOLIDAYS)

function day(ymd: string, patients: number): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 0, returning: patients, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}
const openDays = (from: string, to: string, visits: (ymd: string) => number) =>
  eachDay({ from, to })
    .filter((ymd) => weekdayOf(ymd) !== 7 && !HOLIDAY.has(ymd))
    .map((ymd) => day(ymd, visits(ymd)))

// 2026-04-27 ~ 06-13: 연휴 다섯(노동절·어린이날·부처님오신날·지방선거·현충일). 평소 100 · 전날 80 · 다음 날 130
const BEFORE = new Set(['2026-04-30', '2026-05-04', '2026-05-23', '2026-06-02', '2026-06-05'])
const AFTER = new Set(['2026-05-02', '2026-05-06', '2026-05-26', '2026-06-04', '2026-06-08'])
const SPRING = openDays('2026-04-27', '2026-06-13', (ymd) => (BEFORE.has(ymd) ? 80 : AFTER.has(ymd) ? 130 : 100))
// 추석 연휴 하나뿐(전날·다음 날 하루씩)
const CHUSEOK = openDays('2026-09-14', '2026-10-02', () => 100)

const wide = (days: readonly DayPayload[], state: WideDays['state'] = 'ready', retry = vi.fn()): WideDays => ({ state, days, retry })
const section = (w: WideDays) => <HolidaySection today={TODAY} wide={w} />
// 진료 운영 카드 안에 놓는다(TASK-7이 잇는 자리, 옆 글은 stats-tabs AC-9102.2)
const inCard = (w: WideDays) => (
  <StatsCard id="stats-ops" title="진료 운영" desc="언제 붐비는지">
    {section(w)}
  </StatsCard>
)

const table = () => screen.getByRole('table')
const head = () => within(table()).getAllByRole('columnheader').map((th) => th.textContent)
const bodyRows = () => within(table()).getAllByRole('row').slice(1)
const cells = () => bodyRows().map((tr) => within(tr).getAllByRole('cell').map((td) => td.textContent))
const vsCell = (row: number) => within(bodyRows()[row]!).getAllByRole('cell')[3]!

afterEach(cleanup)

describe('AC-6107.3 휴일에 따라 칸', () => {
  it('AC-6107.3: 진료 운영 카드 안 h3 "휴일에 따라" 아래 표(칸 날·날 수·하루 평균 내원·평소보다, 줄 평소·연휴 전날·연휴 다음 날)가 보인다', () => {
    render(inCard(wide(SPRING)))
    expect(screen.getByRole('heading', { level: 3, name: '휴일에 따라' })).toBeTruthy()
    expect(head()).toEqual(['날', '날 수', '하루 평균 내원', '평소보다'])
    expect(cells()).toEqual([
      ['평소', '27일', '100명', '—'],
      ['연휴 전날', '5일', '80명', '−20%'],
      ['연휴 다음 날', '5일', '130명', '+30%'],
    ])
  })

  it('AC-6107.3: 평소보다 적으면 빨강, 많으면 초록 글자다(부호로도 읽힌다)', () => {
    render(inCard(wide(SPRING)))
    expect(vsCell(1).innerHTML).toContain('text-negative')
    expect(vsCell(2).innerHTML).toContain('text-positive')
  })

  it('AC-6107.3: 날 수가 5보다 적은 줄은 평소보다 자리에 "아직 적어요"가 흐리게 보인다. 평소 줄은 늘 "—"', () => {
    render(inCard(wide(CHUSEOK)))
    expect(cells()).toEqual([
      ['평소', '12일', '100명', '—'],
      ['연휴 전날', '1일', '100명', '아직 적어요'],
      ['연휴 다음 날', '1일', '100명', '아직 적어요'],
    ])
    expect(within(vsCell(1)).getByText('아직 적어요').className).toContain('text-st-muted')
  })

  it('AC-6107.3: 연휴가 없는 기간이면 전날·다음 날 줄은 0일 · 하루 평균 "—" · "아직 적어요"다', () => {
    render(inCard(wide(openDays('2026-11-02', '2026-11-14', () => 90))))
    expect(cells()).toEqual([
      ['평소', '12일', '90명', '—'],
      ['연휴 전날', '0일', '—', '아직 적어요'],
      ['연휴 다음 날', '0일', '—', '아직 적어요'],
    ])
  })

  it('AC-6107.3: 맨 아래 세는 법 한 줄이 보인다', () => {
    render(inCard(wide(SPRING)))
    expect(screen.getByText(NOTE)).toBeTruthy()
  })

  // stats-tabs REQ-9109 AC-9109.2: 칸은 늘 자리를 지킨다(지금 '칸을 그리지 않음' 두 경우가 바뀜, 시안 ?s=summary-quiet · notes.md §8)
  it('AC-9109.2: 최근 12달에 저장된 진료한 날이 없으면(holidayEffect null) 칸은 있고 제목 아래 이유 한 줄이며 표·풀이가 없다', () => {
    // 저장된 날 없음 · 12달 밖의 날만 · 12달 안이지만 내원 0인 날만
    for (const days of [[], [day('2024-05-02', 100)], [day('2026-11-02', 0)]]) {
      render(inCard(wide(days)))
      expect(screen.getByRole('heading', { level: 3, name: '휴일에 따라' })).toBeTruthy()
      const line = screen.getByText(NONE_LINE)
      expect(line.tagName).toBe('P')
      expect(line.className.split(/\s+/)).toEqual(expect.arrayContaining(['mt-3', 'text-st-15', 'leading-6', 'text-st-ink-2']))
      expect(screen.queryByRole('table')).toBeNull()
      expect(screen.queryByText(NOTE)).toBeNull()
      expect(screen.queryByRole('alert')).toBeNull()
      cleanup()
    }
  })

  it('AC-9109.2: 넓은 하루를 읽는 중이면 칸은 있고 제목만이며 안은 비어 있다(따로 읽는 중 글 없음)', () => {
    render(inCard(wide(SPRING, 'reading')))
    const region = screen.getByRole('region', { name: '휴일에 따라' })
    const heading = within(region).getByRole('heading', { level: 3, name: '휴일에 따라' })
    expect(Array.from(region.children)).toEqual([heading.parentElement])
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(NONE_LINE)).toBeNull()
    expect(screen.queryByText(NOTE)).toBeNull()
  })

  it('AC-9109.2: 저장된 날이 있으면 이유 한 줄 없이 지금 표와 풀이다', () => {
    render(inCard(wide(SPRING)))
    expect(screen.getByRole('table')).toBeTruthy()
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.queryByText(NONE_LINE)).toBeNull()
  })

  it('AC-6107.3·AC-9109.2: 읽기에 실패하면 제목 아래 오류 카드와 [다시 읽기]가 보이고 누르면 retry를 부른다(지금 그대로)', () => {
    const retry = vi.fn()
    render(inCard(wide([], 'failed', retry)))
    expect(screen.getByRole('heading', { level: 3, name: '휴일에 따라' })).toBeTruthy()
    expect(within(screen.getByRole('alert')).getByText('저장된 통계를 읽지 못했어요')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(NONE_LINE)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

// ── clinic-profile: 병원 휴진일도 연휴로 (REQ-6606 AC-6606.2). 휴진일은 통계 틀(StatsSections)이 병원 정보에서 읽어 넘긴다 ──
describe('AC-6606.2 휴일에 따라 칸이 병원 휴진일을 더해 센다', () => {
  // 2026-11-02(월) ~ 11-14(토) 공휴일 없음. 11/11(수)에 병원이 쉬었다. 11/10(화) 60 · 11/12(목) 120 · 나머지 90
  const CLOSED = '2026-11-11'
  const NOV = openDays('2026-11-02', '2026-11-14', (ymd) => (ymd === '2026-11-10' ? 60 : ymd === '2026-11-12' ? 120 : 90)).filter((row) => row.day !== CLOSED)

  it('AC-6606.2: 휴진일을 넘기면 그 앞뒤 날이 연휴 전날·다음 날 줄에 든다', () => {
    render(<HolidaySection today={TODAY} wide={wide(NOV)} closedDates={[CLOSED]} />)
    expect(cells()).toEqual([
      ['평소', '9일', '90명', '—'],
      ['연휴 전날', '1일', '60명', '아직 적어요'],
      ['연휴 다음 날', '1일', '120명', '아직 적어요'],
    ])
  })

  it('AC-6606.2: 휴진일을 주지 않으면 지금처럼 공휴일만 본다', () => {
    render(<HolidaySection today={TODAY} wide={wide(NOV)} />)
    expect(cells().map((row) => row.slice(0, 2))).toEqual([
      ['평소', '11일'],
      ['연휴 전날', '0일'],
      ['연휴 다음 날', '0일'],
    ])
  })
})
