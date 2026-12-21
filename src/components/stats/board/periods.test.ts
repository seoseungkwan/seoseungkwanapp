import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PICK,
  boardPeriod,
  compareText,
  josa,
  monthPeriodKey,
  periodChoices,
  periodText,
  rangeText,
  savedSales,
  savedStamp,
  statsChoiceOf,
  wantOf,
  type PeriodPick,
} from './periods'
import type { BoardPeriod } from '@/types/statsBoard'
import { rangeOf } from '../view'

// 기간 줄 · 탭 줄 오른쪽 기간 글(spec stats-board REQ-10003, 시안 docs/mockups/stats-board/notes.md '기간 줄' · '탭 줄').
// 오늘은 시안처럼 2026-12-05 (토)로 고정한다. 기간은 지금 통계 화면 · 저장본과 같은 함수(statsRange · pickRange)로 정한다

const TODAY = '2026-12-05'
const SAVED_AT = '2026-12-04T23:55:00.000Z' // 한국 시간 12/5 08:55
const at = (pick: PeriodPick, savedAt: string | null = null) => boardPeriod(pick, { today: TODAY, savedAt })
const names = (list: { name: string }[]) => list.map((one) => one.name)

describe('AC-10003.1 기간 고르기 목록', () => {
  it('AC-10003.1: 최근 7일 · 30일 · 90일 · 12달 · 이번 달 · 지난달 · 올해 누적 · 저장본에 있는 달들(새 달부터) · 직접 고르기 차례다', () => {
    const list = periodChoices({ today: TODAY, savedMonths: ['2025-12', '2026-10', '2026-11', '2026-12', '2026-09'], canCustom: true })
    expect(names(list)).toEqual([
      '최근 7일',
      '최근 30일',
      '최근 90일',
      '최근 12달',
      '이번 달',
      '지난달',
      '올해 누적',
      '2026년 10월',
      '2026년 9월',
      '2025년 12월',
      '직접 고르기',
    ])
    expect(list.map((one) => one.key)).toEqual(['q7d', 'q30d', 'q90d', 'q12m', 'this', 'last', 'ytd', 'm2026-10', 'm2026-09', 'm2025-12', 'custom'])
    // 저장본 달은 따로 묶음(이번 달 · 지난달은 위에 이미 있어 다시 넣지 않는다)
    expect(list.filter((one) => one.group === 'month').map((one) => one.key)).toEqual(['m2026-10', 'm2026-09', 'm2025-12'])
  })

  it('AC-10003.1: 직접 고르기는 비트 PC에서만 있다', () => {
    const list = periodChoices({ today: TODAY, savedMonths: [], canCustom: false })
    expect(names(list)).toEqual(['최근 7일', '최근 30일', '최근 90일', '최근 12달', '이번 달', '지난달', '올해 누적'])
  })

  it('AC-10003.1: 1월에는 올해 누적이 없고, 달 1일에는 이번 달이 없다(셀 날이 없음)', () => {
    expect(names(periodChoices({ today: '2027-01-12', savedMonths: [], canCustom: false }))).not.toContain('올해 누적')
    expect(names(periodChoices({ today: '2026-12-01', savedMonths: [], canCustom: false }))).not.toContain('이번 달')
    expect(names(periodChoices({ today: '2026-12-02', savedMonths: [], canCustom: false }))).toContain('이번 달')
  })

  it('AC-10003.1: 처음 고른 기간은 최근 30일이다(시안과 다른 것 11)', () => {
    expect(DEFAULT_PICK).toEqual({ key: 'q30d' })
    expect(monthPeriodKey('2026-10')).toBe('m2026-10')
  })
})

describe('AC-10003.2 탭 줄 오른쪽 기간 글 · BoardPeriod', () => {
  it('AC-10003.2: 최근 30일(오늘 12/5)은 `최근 30일 · 11/5–12/4 · 지난 30일과 비교`다', () => {
    expect(periodText(at({ key: 'q30d' }))).toBe('최근 30일 · 11/5–12/4 · 지난 30일과 비교')
  })

  it('AC-10003.2: 최근 7일 · 90일 · 12달도 같은 꼴이다', () => {
    expect(periodText(at({ key: 'q7d' }))).toBe('최근 7일 · 11/28–12/4 · 지난 7일과 비교')
    expect(periodText(at({ key: 'q90d' }))).toBe('최근 90일 · 9/6–12/4 · 지난 90일과 비교')
    // 저장본 최근 12달은 지난달 말까지(달마다 저장), 이 창에 불러오면 어제까지
    expect(periodText(at({ key: 'q12m' }, SAVED_AT))).toBe('최근 12달 · 1/1–11/30 · 작년 같은 때와 비교')
    expect(periodText(at({ key: 'q12m' }))).toBe('최근 12달 · 1/1–12/4 · 작년 같은 때와 비교')
  })

  it('AC-10003.2: 이번 달 · 지난달 · 저장본 달 · 올해 누적 · 직접도 같은 꼴이고 조사는 받침에 맞춘다', () => {
    expect(periodText(at({ key: 'this' }))).toBe('이번 달 · 12/1–12/4 · 11월과 비교')
    expect(periodText(at({ key: 'last' }))).toBe('지난달 · 11/1–11/30 · 10월과 비교')
    expect(periodText(at({ key: 'm2026-09' }))).toBe('2026년 9월 · 9/1–9/30 · 8월과 비교')
    // 올해 누적: 저장본은 1/1~지난달 말일(시안과 다른 것 3), 이 창에 불러오면 어제까지. '때'는 받침이 없어 '와'
    expect(periodText(at({ key: 'ytd' }, SAVED_AT))).toBe('올해 누적 · 1/1–11/30 · 작년 같은 때와 비교')
    expect(periodText(at({ key: 'ytd' }))).toBe('올해 누적 · 1/1–12/4 · 작년 같은 때와 비교')
    expect(periodText(at({ key: 'custom', from: '2026-10-03', to: '2026-11-12' }))).toBe('직접 고른 기간 · 10/3–11/12 · 바로 전 41일과 비교')
  })

  it('AC-10003.2: BoardPeriod 칸 — 범위 · 비교 범위 · 비교 이름 · 작년 같은 때 · 집계 중 · 저장 시각 · 오늘', () => {
    expect(at({ key: 'q30d' }, SAVED_AT)).toEqual({
      key: 'q30d',
      name: '최근 30일',
      range: { from: '2026-11-05', to: '2026-12-04' },
      prev: { from: '2026-10-06', to: '2026-11-04' },
      prevName: '지난 30일',
      yoy: { from: '2025-11-05', to: '2025-12-04' },
      partial: false,
      savedAt: SAVED_AT,
      today: TODAY,
    })
    expect(at({ key: 'this' })).toMatchObject({
      name: '이번 달',
      range: { from: '2026-12-01', to: '2026-12-04' },
      prev: { from: '2026-11-01', to: '2026-11-04' },
      prevName: '11월',
      yoy: { from: '2025-12-01', to: '2025-12-04' },
      partial: true,
    })
    expect(at({ key: 'last' })).toMatchObject({
      name: '지난달',
      range: { from: '2026-11-01', to: '2026-11-30' },
      prev: { from: '2026-10-01', to: '2026-10-31' },
      yoy: { from: '2025-11-01', to: '2025-11-30' },
      partial: false,
    })
    expect(at({ key: 'ytd' }, SAVED_AT)).toMatchObject({
      range: { from: '2026-01-01', to: '2026-11-30' },
      prev: { from: '2025-01-01', to: '2025-11-30' },
      yoy: { from: '2025-01-01', to: '2025-11-30' },
      partial: false,
    })
    expect(at({ key: 'ytd' })).toMatchObject({ range: { from: '2026-01-01', to: '2026-12-04' }, prev: { from: '2025-01-01', to: '2025-12-04' }, partial: true })
    expect(at({ key: 'q12m' })).toMatchObject({ range: { from: '2026-01-01', to: '2026-12-04' }, partial: true })
    expect(at({ key: 'custom', from: '2026-10-03', to: '2026-11-12' })).toMatchObject({
      key: 'custom',
      range: { from: '2026-10-03', to: '2026-11-12' },
      prev: { from: '2026-08-23', to: '2026-10-02' },
      yoy: { from: '2025-10-03', to: '2025-11-12' },
      partial: false,
    })
  })

  it('AC-10003.2: 해를 넘는 달 비교는 해를 붙인 달 이름이다', () => {
    const jan = boardPeriod({ key: 'this' }, { today: '2027-01-20', savedAt: null })
    expect(jan.prevName).toBe('2026년 12월')
    expect(periodText(jan)).toBe('이번 달 · 1/1–1/19 · 2026년 12월과 비교')
  })

  it('AC-10003.2: 범위 글은 M/D–M/D, 하루면 M/D (요일)이다', () => {
    expect(rangeText({ from: '2026-11-05', to: '2026-12-04' })).toBe('11/5–12/4')
    expect(rangeText({ from: '2026-12-04', to: '2026-12-04' })).toBe('12/4 (금)')
    expect(rangeText({ from: '2026-12-05', to: '2026-12-05' })).toBe('12/5 (토)')
  })

  it('AC-10003.2: 조사 과/와 · 으로/로는 끝 글자 받침(숫자는 읽는 소리)에 맞춘다', () => {
    expect(josa('지난 30일', '과')).toBe('과')
    expect(josa('10월', '과')).toBe('과')
    expect(josa('작년 같은 때', '과')).toBe('와')
    expect(josa('바로 전 41일', '과')).toBe('과')
    expect(josa('도수치료', '으로')).toBe('로')
    expect(josa('신경 차단술', '으로')).toBe('로') // ㄹ 받침은 '로'
    expect(josa('근막 크림', '으로')).toBe('으로')
    expect(josa('DS060', '으로')).toBe('으로') // 0 = 영
    expect(josa('PT102', '으로')).toBe('로') // 2 = 이
  })

  it('AC-10003.2: 기간 줄 비교 글은 비교 이름 · 비교 범위(괄호) · 조사 · 비교다', () => {
    expect(compareText(at({ key: 'q30d' }))).toBe('지난 30일(10/6–11/4)과 비교')
    expect(compareText(at({ key: 'ytd' }, SAVED_AT))).toBe('작년 같은 때(1/1–11/30)와 비교')
    expect(compareText({ ...at({ key: 'q30d' }), prev: null })).toBe('')
    // 작년 같은 때를 고르면 해를 적는다(stats-compare AC-12603.2)
    const yoy = at({ key: 'q30d' }).yoy!
    expect(compareText({ ...at({ key: 'q30d' }), prev: yoy, prevName: '작년 같은 때', vs: 'year' })).toBe('작년 같은 때(2025년 11/5–12/4)와 비교')
    expect(periodText({ ...at({ key: 'q30d' }), prev: null })).toBe('최근 30일 · 11/5–12/4')
  })
})

describe('AC-12901.1 최근 12달은 작년 같은 날까지만 견준다', () => {
  const year = (today: string, savedAt: string | null) => boardPeriod({ key: 'q12m' }, { today, savedAt })

  it('AC-12901.1: 저장본은 지난달 말일, 이 창은 어제의 작년 같은 날까지 — 바로 전 기간과 작년 같은 때가 같다', () => {
    const saved = { from: '2025-01-01', to: '2025-11-30' }
    expect(year('2026-12-12', SAVED_AT)).toMatchObject({ range: { from: '2026-01-01', to: '2026-11-30' }, prev: saved, yoy: saved, prevName: '작년 같은 때' })
    const here = { from: '2025-01-01', to: '2025-12-11' }
    expect(year('2026-12-12', null)).toMatchObject({ range: { from: '2026-01-01', to: '2026-12-11' }, prev: here, yoy: here, prevName: '작년 같은 때' })
    expect(compareText(year('2026-12-12', SAVED_AT))).toBe('작년 같은 때(1/1–11/30)와 비교')
  })

  it('AC-12901.1: 윤년 2월 말일에서 끝나면 작년 쪽도 2월 말일이다', () => {
    expect(year('2029-03-10', SAVED_AT).prev).toEqual({ from: '2027-04-01', to: '2028-02-29' })
    expect(year('2028-03-01', null).prev).toEqual({ from: '2026-04-01', to: '2027-02-28' })
  })
})

describe('AC-12701.5 저장본으로 그릴 때 매출 기간 = 기간 글', () => {
  const sales = (pick: PeriodPick) => savedSales(pick, at(pick, SAVED_AT))

  it('AC-12701.5 올해 누적은 지난달 말일까지이고 비교 기간도 같은 길이로 줄어든다', () => {
    const { range, lastDay } = sales({ key: 'ytd' })
    expect(range.current).toMatchObject({ from: '2026-01-01', to: '2026-11-30' })
    expect(lastDay).toBe('2026-11-30')
    // 1/1–11/30은 334일: 바로 전 334일 · 작년 같은 때
    expect(range.previous).toMatchObject({ from: '2025-02-01', to: '2025-12-31' })
    expect(range.lastYear).toMatchObject({ from: '2025-01-01', to: '2025-11-30' })
  })

  it('AC-12701.5 최근 12달은 끝난 날이 지난달 말일이다(달 범위는 그대로 — 온전한 달만 견준다)', () => {
    const { range, lastDay } = sales({ key: 'q12m' })
    expect(range).toEqual(rangeOf(TODAY, '12m', false))
    expect(lastDay).toBe('2026-11-30')
  })

  it('AC-12701.5 그 밖의 기간은 불러오기 기간 그대로 어제까지다', () => {
    for (const pick of [{ key: 'q7d' }, { key: 'q30d' }, { key: 'q90d' }, { key: 'this' }, { key: 'last' }, { key: 'm2026-08' }] as PeriodPick[]) {
      expect(sales(pick)).toEqual({ range: rangeOf(TODAY, statsChoiceOf(pick, TODAY), false), lastDay: '2026-12-04' })
    }
  })
})

describe('AC-10003.3 저장 시각 글', () => {
  it('AC-10003.3: 저장 시각은 한국 시간 M/D HH:MM이다', () => {
    expect(savedStamp(SAVED_AT)).toBe('12/5 08:55')
    expect(savedStamp('2026-11-30T15:05:00.000Z')).toBe('12/1 00:05')
  })
})

describe('AC-10007.4 기간 고르기 → 지금 불러오기 기간 · 저장본 열쇠', () => {
  it('AC-10007.4: 빠른 넷은 지금 빠른 단추, 이번 달 · 지난달 · 저장본 달은 그 달 일별, 올해 누적은 1/1~어제 월별, 직접은 그 날짜 일별이다', () => {
    expect(statsChoiceOf({ key: 'q7d' }, TODAY)).toBe('7d')
    expect(statsChoiceOf({ key: 'q30d' }, TODAY)).toBe('30d')
    expect(statsChoiceOf({ key: 'q90d' }, TODAY)).toBe('90d')
    expect(statsChoiceOf({ key: 'q12m' }, TODAY)).toBe('12m')
    expect(statsChoiceOf({ key: 'this' }, TODAY)).toEqual({ kind: 'month', unit: 'day', month: '2026-12' })
    expect(statsChoiceOf({ key: 'last' }, TODAY)).toEqual({ kind: 'month', unit: 'day', month: '2026-11' })
    expect(statsChoiceOf({ key: 'm2026-09' }, TODAY)).toEqual({ kind: 'month', unit: 'day', month: '2026-09' })
    expect(statsChoiceOf({ key: 'ytd' }, TODAY)).toEqual({ kind: 'custom', unit: 'month', from: '2026-01-01', to: '2026-12-04' })
    expect(statsChoiceOf({ key: 'custom', from: '2026-11-03', to: '2026-11-20' }, TODAY)).toEqual({ kind: 'custom', unit: 'day', from: '2026-11-03', to: '2026-11-20' })
  })

  it('AC-10007.4: 불러오기 기간의 지금 범위는 이 창 기간 줄(boardPeriod, 저장본 아님)과 같은 날이다(최근 12달은 달 끝까지 잡혀 빼고 본다)', () => {
    const picks: PeriodPick[] = [{ key: 'q7d' }, { key: 'q30d' }, { key: 'q90d' }, { key: 'this' }, { key: 'last' }, { key: 'm2026-09' }, { key: 'ytd' }, { key: 'custom', from: '2026-11-03', to: '2026-11-20' }]
    for (const pick of picks) {
      const { from, to } = rangeOf(TODAY, statsChoiceOf(pick, TODAY), false).current
      expect({ key: pick.key, from, to }).toEqual({ key: pick.key, ...at(pick).range })
    }
  })

  it('AC-10007.4: 저장본 열쇠 — 빠른 넷 q*, 이번 달 · 지난달 · 고리 안 달 m 열쇠, 올해 누적 ytd, 직접 custom', () => {
    expect(wantOf({ key: 'q30d' }, TODAY)).toEqual({ kind: 'key', key: 'q30d', month: null })
    expect(wantOf({ key: 'q12m' }, TODAY)).toEqual({ kind: 'key', key: 'q12m', month: null })
    expect(wantOf({ key: 'this' }, TODAY)).toEqual({ kind: 'key', key: 'm12', month: '2026-12' })
    expect(wantOf({ key: 'last' }, TODAY)).toEqual({ kind: 'key', key: 'm11', month: '2026-11' })
    expect(wantOf({ key: 'm2026-03' }, TODAY)).toEqual({ kind: 'key', key: 'm03', month: '2026-03' })
    expect(wantOf({ key: 'ytd' }, TODAY)).toEqual({ kind: 'key', key: 'ytd', month: null })
    expect(wantOf({ key: 'custom', from: '2026-11-03', to: '2026-11-20' }, TODAY)).toEqual({ kind: 'custom' })
  })

  it('AC-10007.4: 1월에는 올해 누적 열쇠가 없어 custom이다(고르기 목록에도 없다)', () => {
    expect(wantOf({ key: 'ytd' }, '2027-01-15')).toEqual({ kind: 'custom' })
    expect(periodChoices({ today: '2027-01-15', savedMonths: [], canCustom: true }).some((one) => one.key === 'ytd')).toBe(false)
  })
})

describe('AC-12603.5 하루 · 한 주 · 한 달의 기간 글(spec stats-compare)', () => {
  const span = (name: string, prevName: string, kind: 'day' | 'week' | 'month') => ({
    ...boardPeriod({ key: 'q7d' }, { today: TODAY, savedAt: null }),
    name,
    prevName,
    span: kind,
  })

  it('AC-12603.5: 이름이 곧 날짜라 범위를 다시 적지 않는다', () => {
    expect(periodText(span('11/30 주', '10/19 주', 'week'))).toBe('11/30 주 · 10/19 주와 비교')
    expect(periodText(span('12/4 (금)', '12/3 (목)', 'day'))).toBe('12/4 (금) · 12/3 (목)과 비교')
    expect(periodText(span('11월', '10월', 'month'))).toBe('11월 · 10월과 비교')
  })

  it('AC-12603.5: 조사는 닫는 괄호를 떼고 끝 글자로 정한다', () => {
    expect(['12/11 (금)', '12/5 (토)', '12/7 주', '11월'].map((word) => `${word}${josa(word, '은')}`)).toEqual(['12/11 (금)은', '12/5 (토)는', '12/7 주는', '11월은'])
    expect(['12/5 (토)', '11월'].map((word) => josa(word, '이'))).toEqual(['가', '이'])
    expect(josa('12월 (1–11일)', '과')).toBe('과')
  })
})

describe('AC-17704.3 한 해 기간 줄 글(stats-restore)', () => {
  const yearPeriod = (range: { from: string; to: string }, prev: { from: string; to: string }, name: string, prevName: string): BoardPeriod => ({
    key: 'custom',
    name,
    range,
    prev,
    prevName,
    yoy: null,
    partial: false,
    savedAt: null,
    today: '2026-12-21',
    span: 'year',
    grain: 'month',
  })

  it('AC-17704.3: 끝나지 않은 해는 `1/1–12/20` · `2025년 같은 때(1/1–12/20)와 비교`, 다 찬 해는 `2024년(1/1–12/31)과 비교`다', () => {
    const open = yearPeriod({ from: '2026-01-01', to: '2026-12-20' }, { from: '2025-01-01', to: '2025-12-20' }, '2026년', '2025년')
    expect(rangeText(open.range)).toBe('1/1–12/20')
    expect(compareText(open)).toBe('2025년 같은 때(1/1–12/20)와 비교')
    const full = yearPeriod({ from: '2025-01-01', to: '2025-12-31' }, { from: '2024-01-01', to: '2024-12-31' }, '2025년', '2024년')
    expect(rangeText(full.range)).toBe('1/1–12/31')
    expect(compareText(full)).toBe('2024년(1/1–12/31)과 비교')
    expect(periodText(open)).toBe('2026년 · 2025년과 비교')
  })
})
