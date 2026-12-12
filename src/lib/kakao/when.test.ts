import { describe, expect, it } from 'vitest'
import { apptLabel, dayWord, dueAtOf, dueLabel, isPast, nextDue, sentDay, stampLabel, visitLabel } from './when'

// 카톡알림 때 글(spec kakao-alimtalk design.md 3-1 when.ts). 오늘 = 2026-12-14(월) 14:20 한국 시각(시안과 같음).
// DB 시각은 UTC로 오므로 한국 날짜로 바뀌는 자리(밤 12시 앞뒤)를 함께 본다

const NOW = new Date('2026-12-14T14:20:00+09:00')
const TIMES = { preAt: '20:00', dayAt: '08:00' }

describe('AC-11302.1 보낼 때 글', () => {
  it('AC-11302.1: dueLabel은 오늘 · 내일 · M월 d일 + 시각이다', () => {
    expect(dueLabel('2026-12-14T11:00:00+00:00', NOW)).toBe('오늘 20:00')
    expect(dueLabel('2026-12-14T23:00:00Z', NOW)).toBe('내일 08:00')
    expect(dueLabel('2026-12-17T20:00:00+09:00', NOW)).toBe('12월 17일 20:00')
    expect(dueLabel('2026-12-13T20:00:00+09:00', NOW)).toBe('12월 13일 20:00')
    expect(dueLabel('2027-01-01T00:00:00+09:00', new Date('2026-12-31T23:59:00+09:00'))).toBe('내일 00:00')
  })

  it('AC-11302.1: 못 읽는 때는 빈 글이다', () => {
    expect(dueLabel('', NOW)).toBe('')
    expect(stampLabel('모름')).toBe('')
  })

  it('AC-11302.1: dayWord는 오늘 · 내일 · M월 d일이다', () => {
    expect(dayWord('2026-12-14', '2026-12-14')).toBe('오늘')
    expect(dayWord('2026-12-15', '2026-12-14')).toBe('내일')
    expect(dayWord('2026-12-16', '2026-12-14')).toBe('12월 16일')
    expect(dayWord('2027-01-01', '2026-12-31')).toBe('내일')
  })

  it('AC-11302.2: dueAtOf는 전날 = 오실 날 하루 전 + 전날 시각, 당일 = 오실 날 + 당일 시각이다(한국 시각)', () => {
    expect(dueAtOf('2026-12-15', 'pre', TIMES)).toBe('2026-12-14T20:00:00+09:00')
    expect(dueAtOf('2026-12-15', 'day', TIMES)).toBe('2026-12-15T08:00:00+09:00')
    expect(dueAtOf('2027-01-01', 'pre', { preAt: '19:30', dayAt: '08:00' })).toBe('2026-12-31T19:30:00+09:00')
    expect(dueLabel(dueAtOf('2026-12-15', 'pre', TIMES), NOW)).toBe('오늘 20:00')
  })

  it('AC-11302.2: isPast는 그 때가 되었거나 지났으면 참이다(DB는 due_at > now()만 만든다)', () => {
    expect(isPast('2026-12-14T14:19:59+09:00', NOW)).toBe(true)
    expect(isPast('2026-12-14T14:20:00+09:00', NOW)).toBe(true)
    expect(isPast('2026-12-14T14:20:01+09:00', NOW)).toBe(false)
    expect(isPast(dueAtOf('2026-12-15', 'pre', TIMES), NOW)).toBe(false)
    expect(isPast(dueAtOf('2026-12-14', 'day', TIMES), NOW)).toBe(true)
  })
})

describe('AC-11321.4 정기 주사 카톡의 보낼 때', () => {
  it('AC-11321.4: 전날 · 당일 시각의 다음 차례다 — 오늘 그 시각 전이면 오늘, 됐거나 지났으면 내일이다(한국 시각)', () => {
    expect(nextDue('pre', TIMES, NOW)).toEqual({ day: '2026-12-14', at: '2026-12-14T20:00:00+09:00' })
    expect(nextDue('day', TIMES, NOW)).toEqual({ day: '2026-12-15', at: '2026-12-15T08:00:00+09:00' })
    expect(nextDue('day', TIMES, new Date('2026-12-14T07:59:59+09:00')).day).toBe('2026-12-14')
    expect(nextDue('day', TIMES, new Date('2026-12-14T08:00:00+09:00')).day).toBe('2026-12-15')
    expect(nextDue('pre', { preAt: '19:30', dayAt: '08:00' }, new Date('2026-12-31T23:00:00+09:00'))).toEqual({ day: '2027-01-01', at: '2027-01-01T19:30:00+09:00' })
    expect(dueLabel(nextDue('pre', TIMES, NOW).at, NOW)).toBe('오늘 20:00')
    expect(dueLabel(nextDue('day', TIMES, NOW).at, NOW)).toBe('내일 08:00')
  })

  it('AC-11321.3: sentDay는 표시한 날 글 12월 14일이다(오늘이어도)', () => {
    expect(sentDay('2026-12-14')).toBe('12월 14일')
    expect(sentDay('2026-01-05')).toBe('1월 5일')
  })
})

describe('AC-11305.4 예약 일시 글', () => {
  it('AC-11305.4: 12월 15일 (화) 10:00, 시각이 없으면 12월 15일 (화)다', () => {
    expect(apptLabel('2026-12-15', 600)).toBe('12월 15일 (화) 10:00')
    expect(apptLabel('2026-12-15', null)).toBe('12월 15일 (화)')
    expect(apptLabel('2026-12-20', 545)).toBe('12월 20일 (일) 09:05')
  })
})

describe('AC-11304.3 표의 때 글', () => {
  it('AC-11304.3: stampLabel은 늘 M월 d일 + 시각이다(오늘이어도)', () => {
    expect(stampLabel('2026-12-14T05:05:00+00:00')).toBe('12월 14일 14:05')
    expect(stampLabel('2026-12-13T15:00:00Z')).toBe('12월 14일 00:00')
  })

  it('AC-11302.2: visitLabel은 예약 칸의 내일 10:00이다(시각이 없으면 날만)', () => {
    expect(visitLabel('2026-12-15', 600, '2026-12-14')).toBe('내일 10:00')
    expect(visitLabel('2026-12-15', null, '2026-12-14')).toBe('내일')
    expect(visitLabel('2026-12-17', 1050, '2026-12-14')).toBe('12월 17일 17:30')
  })
})
