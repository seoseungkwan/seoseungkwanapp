import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CAL_COLORS } from '@/types/calendar'
import { SCHEDULE_COLORS, type Draft } from '@/types/schedule'
import { blankDraft } from './draft'
import { ev, eventById, occOf } from './schedule.test.data'
import {
  barRange,
  blockTime,
  COLOR_NAMES,
  colorVars,
  dateHint,
  dayLabel,
  deleteSummary,
  detailRows,
  durText,
  hm,
  itemLabel,
  periodLabel,
  rangeText,
  repeatHint,
  repeatText,
  scopeHints,
  step,
  timeError,
  timeHint,
  viewRange,
} from './text'

// 일정 탭 글자·기간 순수 함수 (spec schedule REQ-10104, design.md 4절 text.ts, requirements.md '화면 글자' = 시안 글자)

const draft = (patch: Partial<Draft>): Draft => ({ ...blankDraft('2026-12-09', 840), title: '업체 미팅', ...patch })

describe('AC-10104.1 viewRange·periodLabel·step', () => {
  it('AC-10104.1: 2026-12-07(월) 월 보기 = 11-30~01-03 · 2026년 12월', () => {
    expect(viewRange('month', '2026-12-07')).toEqual({ from: '2026-11-30', to: '2027-01-03' })
    expect(periodLabel('month', '2026-12-07')).toBe('2026년 12월')
  })

  it('AC-10104.1: 주 보기 = 12-07~12-13 · 2026년 12월 7일 – 13일', () => {
    expect(viewRange('week', '2026-12-07')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(viewRange('week', '2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(periodLabel('week', '2026-12-10')).toBe('2026년 12월 7일 – 13일')
  })

  it('AC-10104.1: 일 보기 = 그날 · 2026년 12월 7일 (월)', () => {
    expect(viewRange('day', '2026-12-07')).toEqual({ from: '2026-12-07', to: '2026-12-07' })
    expect(periodLabel('day', '2026-12-07')).toBe('2026년 12월 7일 (월)')
    expect(periodLabel('day', '2027-01-03')).toBe('2027년 1월 3일 (일)')
  })

  it('AC-10104.1: 달·해가 걸친 주 글자', () => {
    expect(periodLabel('week', '2026-12-02')).toBe('2026년 11월 30일 – 12월 6일')
    expect(viewRange('week', '2026-12-30')).toEqual({ from: '2026-12-28', to: '2027-01-03' })
    expect(periodLabel('week', '2026-12-30')).toBe('2026년 12월 28일 – 2027년 1월 3일')
  })

  it('AC-10104.1: 월 보기 기간은 그달 1일이 든 주 월요일 ~ 말일이 든 주 일요일', () => {
    // 2027년 2월: 1일 월요일, 28일 일요일 → 네 주
    expect(viewRange('month', '2027-02-15')).toEqual({ from: '2027-02-01', to: '2027-02-28' })
    // 2026년 11월: 1일 일요일, 30일 월요일 → 여섯 주
    expect(viewRange('month', '2026-11-01')).toEqual({ from: '2026-10-26', to: '2026-12-06' })
  })

  it('AC-10104.1: 앞뒤 옮기기 — 일 ±1 · 주 ±7 · 월은 그달 1일', () => {
    expect(step('day', '2026-12-07', 1)).toBe('2026-12-08')
    expect(step('day', '2026-12-01', -1)).toBe('2026-11-30')
    expect(step('week', '2026-12-07', 1)).toBe('2026-12-14')
    expect(step('week', '2026-12-30', -1)).toBe('2026-12-23')
    expect(step('month', '2026-12-07', 1)).toBe('2027-01-01')
    expect(step('month', '2026-12-07', -1)).toBe('2026-11-01')
    expect(step('month', '2027-01-31', -1)).toBe('2026-12-01')
    expect(step('month', '2026-01-31', 1)).toBe('2026-02-01')
  })
})

describe('AC-10104.2 날짜·범위·길이·시각 글', () => {
  it('AC-10104.2: dayLabel = {M}월 {D}일 ({요일})', () => {
    expect(dayLabel('2026-12-07')).toBe('12월 7일 (월)')
    expect(dayLabel('2026-12-13')).toBe('12월 13일 (일)')
    expect(dayLabel('2027-01-01')).toBe('1월 1일 (금)')
  })

  it('AC-10104.2: rangeText — 같은 날·같은 달·다른 달·다른 해', () => {
    expect(rangeText('2026-12-07', '2026-12-07')).toBe('12월 7일 (월)')
    expect(rangeText('2026-12-07', '2026-12-09')).toBe('12월 7일 (월) ~ 9일 (수)')
    expect(rangeText('2026-11-30', '2026-12-02')).toBe('11월 30일 (월) ~ 12월 2일 (수)')
    expect(rangeText('2026-12-31', '2027-01-02')).toBe('12월 31일 (목) ~ 2027년 1월 2일 (토)')
  })

  it('AC-10104.2: durText — n분 · h시간 · h시간 m분', () => {
    expect(durText(5)).toBe('5분')
    expect(durText(30)).toBe('30분')
    expect(durText(60)).toBe('1시간')
    expect(durText(90)).toBe('1시간 30분')
    expect(durText(125)).toBe('2시간 5분')
    expect(durText(1440)).toBe('24시간')
  })

  it('AC-10104.2: hm = HH:MM(1440 → 24:00)', () => {
    expect(hm(0)).toBe('00:00')
    expect(hm(545)).toBe('09:05')
    expect(hm(870)).toBe('14:30')
    expect(hm(1435)).toBe('23:55')
    expect(hm(1440)).toBe('24:00')
  })

  it('AC-10104.2: barRange — 같은 달 {D}~{D}일, 다른 달 {M}/{D}~{M}/{D}', () => {
    expect(barRange('2026-12-07', '2026-12-09')).toBe('7~9일')
    expect(barRange('2026-12-30', '2027-01-02')).toBe('12/30~1/2')
    expect(barRange('2026-11-29', '2026-12-01')).toBe('11/29~12/1')
  })
})

describe('AC-10104.3 반복·도움·말풍선·보기 칸·창 글', () => {
  it('AC-10104.3: repeatText — 안 함 · 매주 {요일}요일 · 매달 {D}일', () => {
    expect(repeatText('none', '2026-12-07')).toBe('안 함')
    expect(repeatText('week', '2026-11-30')).toBe('매주 월요일')
    expect(repeatText('week', '2026-12-09')).toBe('매주 수요일')
    expect(repeatText('month', '2026-12-03')).toBe('매달 3일')
    expect(repeatText('month', '2026-01-31')).toBe('매달 31일')
  })

  it('AC-10104.3: repeatHint — 하루 종일은 같은 시간에 없음, 29~31일은 끝 글', () => {
    expect(repeatHint(draft({ repeat: 'none' }))).toBe('한 번만 보여요')
    expect(repeatHint(draft({ repeat: 'week' }))).toBe('매주 수요일마다 같은 시간에 보여요')
    expect(repeatHint(draft({ repeat: 'week', allDay: true }))).toBe('매주 수요일마다 보여요')
    expect(repeatHint(draft({ repeat: 'month' }))).toBe('매달 9일마다 같은 시간에 보여요')
    expect(repeatHint(draft({ repeat: 'month', allDay: true }))).toBe('매달 9일마다 보여요')
    expect(repeatHint(draft({ repeat: 'month', startDay: '2026-12-28', endDay: '2026-12-28' }))).toBe('매달 28일마다 같은 시간에 보여요')
    expect(repeatHint(draft({ repeat: 'month', startDay: '2026-12-29', endDay: '2026-12-29' }))).toBe(
      '매달 29일마다 같은 시간에 보여요. 29일이 없는 달은 그달 마지막 날에 보여요',
    )
    expect(repeatHint(draft({ repeat: 'month', allDay: true, startDay: '2026-12-31', endDay: '2026-12-31' }))).toBe(
      '매달 31일마다 보여요. 31일이 없는 달은 그달 마지막 날에 보여요',
    )
  })

  it('AC-10104.3: dateHint — 하루 · 여러 날', () => {
    expect(dateHint(draft({}))).toBe('12월 9일 (수) 하루')
    expect(dateHint(draft({ startDay: '2026-12-07', endDay: '2026-12-09', allDay: true }))).toBe('12월 7일 (월) ~ 9일 (수) · 3일')
    expect(dateHint(draft({ startDay: '2026-12-30', endDay: '2027-01-02', allDay: true }))).toBe('12월 30일 (수) ~ 2027년 1월 2일 (토) · 4일')
  })

  it('AC-10104.3: timeHint·timeError', () => {
    expect(timeHint(draft({}))).toBe('1시간 · 1430처럼 쳐도 돼요 · 5분 단위')
    expect(timeHint(draft({ startMin: 900, endMin: 930 }))).toBe('30분 · 1430처럼 쳐도 돼요 · 5분 단위')
    expect(timeHint(draft({ startMin: 540, endMin: 630 }))).toBe('1시간 30분 · 1430처럼 쳐도 돼요 · 5분 단위')
    expect(timeError('format')).toBe('시간을 14:30처럼 적어 주세요')
    expect(timeError('step')).toBe('5분 단위로 적어 주세요 (예: 14:30)')
    expect(timeError('order')).toBe('끝 시간을 시작보다 뒤로 적어 주세요')
  })

  it('AC-10104.3: itemLabel — 말풍선·화면 읽기', () => {
    expect(itemLabel(occOf(eventById('e1'), '2026-12-07'))).toBe('주간 회의 · 09:00–09:30 · 매주 월요일')
    expect(itemLabel(occOf(eventById('e2')))).toBe('새 직원 첫 출근 안내 · 11:00–12:00')
    expect(itemLabel(occOf(eventById('e23')))).toBe('성탄절 휴진 · 하루 종일')
    expect(itemLabel(occOf(eventById('e5')))).toBe('직원 연말정산 서류 받기 · 12월 7일 (월) ~ 9일 (수) 하루 종일')
    expect(itemLabel(occOf(eventById('e11'), '2027-01-10'))).toBe('청구 마감 · 하루 종일 · 매달 10일')
  })

  it('AC-10104.3: blockTime = {HH:MM}–{HH:MM}', () => {
    expect(blockTime(occOf(eventById('e1'), '2026-12-14'))).toBe('09:00–09:30')
    expect(blockTime(occOf(eventById('e20')))).toBe('19:00–21:00')
  })

  it('AC-10104.3: detailRows — 날짜·시간·반복·색·메모(반복 글은 묶음 시작 날 기준)', () => {
    expect(detailRows(occOf(eventById('e1'), '2026-12-07'))).toEqual([
      { label: '날짜', text: '12월 7일 (월)' },
      { label: '시간', text: '09:00 – 09:30 · 30분' },
      { label: '반복', text: '매주 월요일' },
      { label: '색', text: '공작' },
      { label: '메모', text: '지난주 할 일 확인, 이번 주 예약 수 보기' },
    ])
    expect(detailRows(occOf(eventById('e5')))).toEqual([
      { label: '날짜', text: '12월 7일 (월) ~ 9일 (수) · 3일' },
      { label: '시간', text: '하루 종일' },
      { label: '반복', text: '안 함' },
      { label: '색', text: '바나나' },
      { label: '메모', text: '부양가족 서류는 9일까지' },
    ])
    expect(detailRows(occOf(eventById('e4')))[4]).toEqual({ label: '메모', text: '없음' })
    expect(detailRows(occOf(eventById('e20')))[1]).toEqual({ label: '시간', text: '19:00 – 21:00 · 2시간' })
    const jan31 = ev('m31', '월말 서류 정리', '2026-01-31', null, '10:00', '11:30', 'month', 'grape', '')
    expect(detailRows(occOf(jan31, '2026-02-28')).slice(0, 3)).toEqual([
      { label: '날짜', text: '2월 28일 (토)' },
      { label: '시간', text: '10:00 – 11:30 · 1시간 30분' },
      { label: '반복', text: '매달 31일' },
    ])
  })

  it('AC-10104.3: scopeHints — 고치기·지우기 글', () => {
    const occ = occOf(eventById('e1'), '2026-12-07')
    expect(scopeHints(occ, 'edit')).toEqual({
      title: '반복 일정을 어디까지 바꿀까요?',
      sub: "'주간 회의' · 매주 월요일",
      one: '12월 7일 (월) 하나만 바꿔요. 다른 날은 그대로예요.',
      future: '12월 7일 (월)과 그 뒤의 반복 일정을 모두 바꿔요. 지난 일정은 그대로예요.',
    })
    expect(scopeHints(occ, 'delete')).toEqual({
      title: '반복 일정을 어디까지 지울까요?',
      sub: "'주간 회의' · 매주 월요일",
      one: '12월 7일 (월) 하나만 지워요. 다른 날은 그대로예요.',
      future: '12월 7일 (월)과 그 뒤의 반복 일정을 모두 지워요. 지난 일정은 남아요.',
    })
  })

  it.each([
    ['2026-12-07', '월', '과'],
    ['2026-12-08', '화', '와'],
    ['2026-12-09', '수', '와'],
    ['2026-12-10', '목', '과'],
    ['2026-12-11', '금', '과'],
    ['2026-12-12', '토', '와'],
    ['2026-12-13', '일', '과'],
  ])("AC-10104.3: '앞으로 모두' 글 — %s (%s) 뒤는 %s", (day, weekday, particle) => {
    const weekly = ev('w', '점검', day, null, '09:00', '09:30', 'week', 'sage', '')
    const label = `${Number(day.slice(5, 7))}월 ${Number(day.slice(8))}일 (${weekday})`
    expect(scopeHints(occOf(weekly), 'edit').future.startsWith(`${label}${particle} 그 뒤의`)).toBe(true)
    expect(scopeHints(occOf(weekly), 'delete').future.startsWith(`${label}${particle} 그 뒤의`)).toBe(true)
  })

  it('AC-10104.3: deleteSummary — 날짜(범위) + 하루 종일 · 시각', () => {
    expect(deleteSummary(occOf(eventById('e8')))).toBe('12월 8일 (화) 15:00 – 16:00')
    expect(deleteSummary(occOf(eventById('e23')))).toBe('12월 25일 (금) · 하루 종일')
    expect(deleteSummary(occOf(eventById('e5')))).toBe('12월 7일 (월) ~ 9일 (수) · 하루 종일')
  })
})

describe('AC-10104.4 색', () => {
  it('AC-10104.4: 여섯 색 차례와 이름', () => {
    expect(SCHEDULE_COLORS).toEqual(['peacock', 'sage', 'banana', 'tomato', 'grape', 'graphite'])
    expect(SCHEDULE_COLORS.map((color) => COLOR_NAMES[color])).toEqual(['공작', '세이지', '바나나', '토마토', '포도', '흑연'])
    expect(Object.keys(COLOR_NAMES)).toEqual([...SCHEDULE_COLORS])
  })

  it('AC-10104.4·AC-17110.3: 모두 CAL_COLORS 안이고 테두리·옅은 바탕·글자 토큰이 globals.css에 있다', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    for (const color of SCHEDULE_COLORS) {
      expect(CAL_COLORS).toContain(color)
      expect(css).toMatch(new RegExp(`--cal-${color}:`))
      expect(css).toMatch(new RegExp(`--cal-${color}-soft:`))
      expect(css).toMatch(new RegExp(`--cal-${color}-on:`))
    }
  })

  it.each(SCHEDULE_COLORS)('AC-10104.4·AC-17110.3: colorVars(%s)는 옅은 바탕·글자·왼쪽 테두리 토큰을 돌려준다', (color) => {
    expect(colorVars(color)).toEqual({
      background: `var(--cal-${color}-soft)`,
      color: `var(--cal-${color}-on)`,
      borderLeftColor: `var(--cal-${color})`,
    })
  })

  it("AC-10104.4: docs/UI_GUIDE.md '예약 색판' 절에 일정 탭 여섯 색이 적혀 있다", () => {
    const guide = readFileSync(join(process.cwd(), 'docs/UI_GUIDE.md'), 'utf8').replace(/\r\n/g, '\n')
    const section = guide.slice(guide.indexOf('### 예약 색판'), guide.indexOf('\n### ', guide.indexOf('### 예약 색판') + 1))
    expect(section).toContain('일정 탭(`components/schedule`)도 여섯 색(공작·세이지·바나나·토마토·포도·흑연)을 인라인 색 변수로 쓴다')
  })
})
