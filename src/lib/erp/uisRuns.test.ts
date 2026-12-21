import { describe, expect, it } from 'vitest'
import type { UisErpRun } from '@/types/uisDoor'
import { autoDaysText, autoTimeText, dayText, fillProblem, fillResult, howText, missedDays, missedSpan, resultText, runWhen, spanText } from './uisRuns'

// 의사랑 도우미의 ERP 채운 기록 읽기(spec uis-helper REQ-18114). 날짜 · 결과만 있는 지어낸 값

const TODAY = '2026-12-18'
const run = (date: string, result: UisErpRun['result'], over: Partial<UisErpRun> = {}): UisErpRun => ({
  date, at: `${date}T19:30:00+09:00`, by: 'auto', result, cells: result === 'filled' ? 94 : null, code: null, why: null, ...over,
})

describe('AC-18114.2 채울 기간', () => {
  it.each([
    [{ from: '', to: TODAY }, '날짜를 두 칸 모두 골라 주세요.'],
    [{ from: '2026-12-17', to: '2026-12-19' }, '오늘(12월 18일)까지만 고를 수 있어요.'],
    [{ from: '2026-12-18', to: '2026-12-17' }, '끝 날짜가 시작 날짜보다 앞이에요.'],
    [{ from: '2026-10-16', to: '2026-10-20' }, '10월 17일부터 고를 수 있어요.'],
    [{ from: '2026-11-01', to: '2026-12-02' }, '한 번에 31일까지 채울 수 있어요.'],
  ])('AC-18114.2: %j → %s', (span, text) => {
    expect(fillProblem(span, TODAY)).toBe(text)
  })

  it('AC-18114.2: 오늘 하루 · 62일 전 · 꼭 31일은 고를 수 있다', () => {
    for (const span of [
      { from: TODAY, to: TODAY },
      { from: '2026-10-17', to: '2026-11-16' },
    ])
      expect(fillProblem(span, TODAY)).toBeNull()
  })

  it('AC-18114.2: 날짜 글', () => {
    expect(spanText({ from: '2026-12-17', to: '2026-12-17' }, TODAY)).toBe('12월 17일')
    expect(spanText({ from: '2026-12-01', to: '2026-12-18' }, TODAY)).toBe('12월 1일 ~ 12월 18일')
    expect(spanText({ from: '2025-12-30', to: '2026-01-02' }, TODAY)).toBe('2025년 12월 30일 ~ 1월 2일')
    expect(dayText('2026-12-17')).toBe('12월 17일 목')
  })
})

describe('AC-18114.4 채운 기록', () => {
  const runs = [
    run('2026-12-17', 'filled'),
    run('2026-12-16', 'failed', { code: 'E-AUTO-ERP-LOGIN', why: 'ERP 로그인이 풀려 있었어요' }),
    run('2026-12-15', 'failed'),
    run('2026-12-15', 'filled', { at: '2026-12-16T08:10:00+09:00', by: 'late' }),
    run('2026-12-12', 'skipped', { why: 'ERP에서 확정된 날이에요' }),
  ]

  it('AC-18114.4: 못 채운 날 = 그날의 마지막 기록이 못 채움인 날(뒤에 채웠으면 아니다)', () => {
    expect(missedDays(runs)).toEqual(['2026-12-16'])
    expect(missedDays([...runs].reverse())).toEqual(['2026-12-16'])
    expect(missedDays([])).toEqual([])
  })

  it('AC-18114.4: [못 채운 날]은 가장 최근에 못 채운 날부터 거꾸로 이어진 날까지다. 채운 날을 사이에 두지 않는다', () => {
    expect(missedSpan(runs, TODAY)).toEqual({ from: '2026-12-16', to: '2026-12-16' })
    // 일요일처럼 기록이 없는 날은 끊지 않는다
    const three = [run('2026-12-15', 'failed'), run('2026-12-14', 'failed'), run('2026-12-12', 'failed'), run('2026-12-11', 'filled'), run('2026-12-10', 'failed')]
    expect(missedSpan(three, TODAY)).toEqual({ from: '2026-12-12', to: '2026-12-15' })
    expect(missedSpan([run('2026-12-15', 'filled')], TODAY)).toBeNull()
    // 고를 수 없는 옛 날은 빼고, 31일을 넘지 않는다
    expect(missedSpan([run('2026-10-01', 'failed')], TODAY)).toBeNull()
  })

  it('AC-18114.4: 언제 · 어떻게 · 결과 글', () => {
    expect(runWhen('2026-12-14T19:42:10+09:00')).toBe('12/14 19:42')
    expect(runWhen('2026-12-14T23:42:10+00:00')).toBe('12/15 08:42')
    expect(runWhen('모름')).toBe('')
    expect((['auto', 'now', 'span', 'late'] as const).map(howText)).toEqual(['저절로', '지금 채우기', '기간 채우기', '저절로 다시'])
    expect(resultText(run('2026-12-17', 'filled'))).toEqual({ text: '채움 · 칸 94개', tone: 'positive' })
    expect(resultText(run('2026-12-17', 'part', { cells: 60 }))).toEqual({ text: '일부만 채움 · 칸 60개', tone: 'warning' })
    expect(resultText(run('2026-12-17', 'filled', { cells: null }))).toEqual({ text: '채움', tone: 'positive' })
    expect(resultText(run('2026-12-17', 'skipped'))).toEqual({ text: '건너뜀', tone: 'warning' })
    expect(resultText(run('2026-12-17', 'failed'))).toEqual({ text: '못 채움', tone: 'negative' })
  })
})

describe('AC-18114.2 채우기의 끝', () => {
  const span = { from: '2026-12-15', to: '2026-12-17' }
  const since = Date.parse('2026-12-18T10:00:00+09:00')
  const now = (date: string, result: UisErpRun['result'], over: Partial<UisErpRun> = {}) => run(date, result, { at: '2026-12-18T10:05:00+09:00', by: 'span', ...over })

  it('AC-18114.2: 누른 뒤에 적힌 고른 날의 기록만 센다', () => {
    const runs = [run('2026-12-16', 'failed'), now('2026-12-15', 'filled'), now('2026-12-16', 'part', { cells: 10 }), now('2026-12-17', 'skipped'), now('2026-12-01', 'filled')]
    expect(fillResult(runs, span, since)).toEqual({ kind: 'done', filled: 2, cells: 104, skipped: 1, failed: 0, why: null })
    expect(fillResult([run('2026-12-16', 'filled')], span, since)).toBeNull()
  })

  it('AC-18114.2: 멈춤 · 하나도 못 채움', () => {
    expect(fillResult([now('2026-12-15', 'filled'), now('2026-12-16', 'failed', { code: 'E-AUTO-CANCELLED', why: '멈췄어요' })], span, since)).toMatchObject({ kind: 'stopped', filled: 1 })
    expect(fillResult([now('2026-12-15', 'failed', { code: 'E-AUTO-UIS-SLOW', why: '의사랑이 응답하지 않았어요' })], span, since)).toEqual({
      kind: 'failed', filled: 0, cells: 0, skipped: 0, failed: 1, why: '의사랑이 응답하지 않았어요',
    })
  })

  it.each(['E-AUTO-ERP-LOGIN', 'E-AUTO-UIS-LOGIN'])('AC-18114.6: %s로 못 채웠으면 로그인이 필요하다', (code) => {
    expect(fillResult([now('2026-12-15', 'failed', { code })], span, since)).toMatchObject({ kind: 'login' })
  })
})

describe('AC-18114.3 저절로 채우기 글', () => {
  it('AC-18114.3: 시각 · 요일', () => {
    expect([[19, 30], [9, 5], [0, 0], [12, 0], [14, 20]].map(([h, m]) => autoTimeText(h, m))).toEqual(['저녁 7:30', '오전 9:05', '새벽 12:00', '오후 12:00', '오후 2:20'])
    expect([[1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6, 7], [5, 1, 3], [], [6, 7]].map(autoDaysText)).toEqual(['월 ~ 토', '매일', '월 · 수 · 금', '고른 요일 없음', '토 · 일'])
  })
})
