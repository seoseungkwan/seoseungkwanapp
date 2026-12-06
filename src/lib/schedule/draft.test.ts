import { describe, expect, it } from 'vitest'
import type { Draft } from '@/types/schedule'
import {
  addDay,
  addStart,
  blankDraft,
  canSave,
  deletePlan,
  draftOf,
  draftProblems,
  koreaNow,
  parseTime,
  savePlan,
  setDates,
  setEnd,
  setStart,
  toFields,
} from './draft'
import { ev, eventById, NOW, NOW_MIN, occOf, TODAY } from './schedule.test.data'

// 오른쪽 칸 값·저장 계획 순수 함수 (spec schedule REQ-10103, design.md 4절 draft.ts). 일정·번호·메일은 모두 지어낸 것이다

const timed = (patch: Partial<Draft> = {}): Draft => ({ ...blankDraft('2026-12-09', 840), title: '업체 미팅', ...patch })

describe('AC-10103.1 새 칸 기본값', () => {
  it('AC-10103.1: addStart — 오늘이면 지금 다음 정각(23:00까지), 다른 날은 09:00', () => {
    expect(addStart(TODAY, TODAY, NOW_MIN)).toBe(660) // 10:40 → 11:00
    expect(addStart(TODAY, TODAY, 23 * 60 + 10)).toBe(1380) // 23:10 → 23:00
    expect(addStart(TODAY, TODAY, 600)).toBe(660) // 10:00 정각 → 11:00
    expect(addStart(TODAY, TODAY, 0)).toBe(60)
    expect(addStart('2026-12-08', TODAY, NOW_MIN)).toBe(540)
    expect(addStart('2026-12-06', TODAY, NOW_MIN)).toBe(540)
  })

  it('AC-10103.1: addDay — 월 보기에서 다른 달(해·달)을 보면 그달 1일, 아니면 보는 날', () => {
    expect(addDay('month', '2026-12-07', TODAY)).toBe('2026-12-07')
    expect(addDay('month', '2026-12-20', TODAY)).toBe('2026-12-20')
    expect(addDay('month', '2027-01-15', TODAY)).toBe('2027-01-01')
    expect(addDay('month', '2025-12-15', TODAY)).toBe('2025-12-01')
    expect(addDay('week', '2027-01-13', TODAY)).toBe('2027-01-13')
    expect(addDay('day', '2025-03-02', TODAY)).toBe('2025-03-02')
  })

  it('AC-10103.1: blankDraft — 그날·시작부터 1시간·공작·반복 안 함·빈 제목·빈 메모', () => {
    expect(blankDraft('2026-12-09', 840)).toEqual({
      title: '',
      startDay: '2026-12-09',
      endDay: '2026-12-09',
      allDay: false,
      startMin: 840,
      endMin: 900,
      repeat: 'none',
      color: 'peacock',
      memo: '',
    })
    expect(blankDraft('2026-12-09', 1410).endMin).toBe(1440)
    expect(blankDraft('2026-12-09', 1380, false).endMin).toBe(1440)
  })

  it('AC-10103.1: 하루 종일 칸도 숨은 시각 09:00~10:00을 쥔다', () => {
    expect(blankDraft('2026-12-09', 660, true)).toEqual({
      title: '',
      startDay: '2026-12-09',
      endDay: '2026-12-09',
      allDay: true,
      startMin: 540,
      endMin: 600,
      repeat: 'none',
      color: 'peacock',
      memo: '',
    })
  })

  it('AC-10103.1: koreaNow — 한국 날짜와 0시부터 분', () => {
    expect(koreaNow(new Date('2026-12-07T01:40:00Z'))).toEqual({ day: '2026-12-07', min: 640 })
    expect(koreaNow(NOW)).toEqual({ day: TODAY, min: NOW_MIN })
    expect(koreaNow(new Date('2026-12-07T15:30:00Z'))).toEqual({ day: '2026-12-08', min: 30 })
    expect(koreaNow(new Date('2026-12-31T14:59:00Z'))).toEqual({ day: '2026-12-31', min: 1439 })
    expect(koreaNow(new Date('2026-12-31T15:00:00Z'))).toEqual({ day: '2027-01-01', min: 0 })
  })
})

describe('AC-10103.2 draftOf', () => {
  it('AC-10103.2: 시작 날 = 회차 날, 끝 날 = 회차 끝 날이고 나머지는 일정 값이다', () => {
    const e1 = eventById('e1')
    expect(draftOf(occOf(e1, '2026-12-14'))).toEqual({
      title: '주간 회의',
      startDay: '2026-12-14',
      endDay: '2026-12-14',
      allDay: false,
      startMin: 540,
      endMin: 570,
      repeat: 'week',
      color: 'peacock',
      memo: '지난주 할 일 확인, 이번 주 예약 수 보기',
    })
  })

  it('AC-10103.2: 하루 종일이면 숨은 시각 09:00~10:00이다', () => {
    expect(draftOf(occOf(eventById('e5')))).toEqual({
      title: '직원 연말정산 서류 받기',
      startDay: '2026-12-07',
      endDay: '2026-12-09',
      allDay: true,
      startMin: 540,
      endMin: 600,
      repeat: 'none',
      color: 'banana',
      memo: '부양가족 서류는 9일까지',
    })
    const monthly = draftOf(occOf(eventById('e11'), '2027-01-10'))
    expect([monthly.startDay, monthly.endDay, monthly.allDay, monthly.startMin, monthly.endMin, monthly.repeat]).toEqual([
      '2027-01-10',
      '2027-01-10',
      true,
      540,
      600,
      'month',
    ])
  })
})

describe('AC-10103.3 시간 글 읽기', () => {
  it.each([
    ['14:30', 870],
    ['1430', 870],
    ['9', 540],
    [' 9 : 05 ', 545],
    ['24:00', 1440],
    ['0', 0],
    ['00:00', 0],
    ['905', 545],
    ['2400', 1440],
    ['23:55', 1435],
  ])('AC-10103.3: %j → %i분', (text, min) => {
    expect(parseTime(text)).toBe(min)
  })

  it.each(['24:30', '7:61', 'abc', '', '25', '24:05', '12345', '1:2', '14.30', '-1'])('AC-10103.3: %j → format', (text) => {
    expect(parseTime(text)).toBe('format')
  })

  it.each(['14:32', '1433', '9:01'])('AC-10103.3: %j → step', (text) => {
    expect(parseTime(text)).toBe('step')
  })

  it('AC-10103.3: setStart는 길이를 지킨 채 끝도 옮기고 끝은 1440을 넘지 않는다', () => {
    const draft = timed() // 14:00~15:00
    expect(setStart(draft, 870)).toEqual({ ...draft, startMin: 870, endMin: 930 })
    expect(setStart(draft, 1410)).toEqual({ ...draft, startMin: 1410, endMin: 1440 })
    expect(setStart(draft, 1440)).toEqual({ ...draft, startMin: 1435, endMin: 1440 })
    expect(setStart(timed({ startMin: 540, endMin: 570 }), 600)).toMatchObject({ startMin: 600, endMin: 630 })
    expect(draft).toEqual(timed()) // 받은 칸은 바꾸지 않는다
  })

  it('AC-10103.3: setEnd가 시작 이하이면 order, 아니면 끝만 바꾼다', () => {
    const draft = timed()
    expect(setEnd(draft, 960)).toEqual({ ...draft, endMin: 960 })
    expect(setEnd(draft, 845)).toEqual({ ...draft, endMin: 845 })
    expect(setEnd(draft, 840)).toBe('order')
    expect(setEnd(draft, 600)).toBe('order')
    expect(draft.endMin).toBe(900)
  })
})

describe('AC-10103.4 setDates', () => {
  const bar: Draft = { ...blankDraft('2026-12-07', 540, true), title: '서류 받기', endDay: '2026-12-09' }

  it('AC-10103.4: 시작을 바꾸면 끝도 같은 길이로 옮긴다', () => {
    expect(setDates(bar, { start: '2026-12-10' })).toEqual({ ...bar, startDay: '2026-12-10', endDay: '2026-12-12' })
    const one = timed()
    expect(setDates(one, { start: '2026-12-10' })).toEqual({ ...one, startDay: '2026-12-10', endDay: '2026-12-10' })
  })

  it('AC-10103.4: 끝이 시작보다 앞이면 시작으로, 시작 + 30일보다 뒤면 시작 + 30일로 맞춘다', () => {
    const one = timed()
    expect(setDates(one, { end: '2026-12-01' })).toEqual(one)
    expect(setDates(bar, { end: '2026-12-01' })).toEqual({ ...bar, endDay: '2026-12-07' })
    expect(setDates(one, { end: '2027-01-20' })).toMatchObject({ startDay: '2026-12-09', endDay: '2027-01-08' })
    expect(setDates(one, { end: '2027-01-08' })).toMatchObject({ endDay: '2027-01-08' })
  })

  it('AC-10103.4: 여러 날이 되면 하루 종일이 참이 되고 숨은 시각은 그대로다', () => {
    const one = timed({ startMin: 600, endMin: 690 })
    expect(setDates(one, { end: '2026-12-11' })).toEqual({ ...one, endDay: '2026-12-11', allDay: true, startMin: 600, endMin: 690 })
  })

  it('AC-10103.4: 날짜 글이 아니면(지운 칸) 그대로다', () => {
    const one = timed()
    expect(setDates(one, { start: '' })).toEqual(one)
    expect(setDates(one, { end: '2026-02-30' })).toEqual(one)
  })
})

describe('AC-10103.5 draftProblems·canSave', () => {
  it('AC-10103.5: 문제가 없으면 빈 묶음이고 저장할 수 있다', () => {
    expect(draftProblems(timed())).toEqual({})
    expect(canSave(draftProblems(timed()))).toBe(true)
    expect(draftProblems({ ...blankDraft('2026-12-09', 0, true), title: '휴진' })).toEqual({})
  })

  it('AC-10103.5: 제목이 빈칸뿐이면 title', () => {
    for (const title of ['', '   ', '\t']) {
      const problems = draftProblems(timed({ title }))
      expect(problems).toEqual({ title: true })
      expect(canSave(problems)).toBe(false)
    }
  })

  it('AC-10103.5: 시각 오류는 time(format·step·order), 하루 종일이면 시각을 보지 않는다', () => {
    expect(draftProblems(timed({ startMin: 842, endMin: 900 }))).toEqual({ time: 'step' })
    expect(draftProblems(timed({ startMin: 840, endMin: 840 }))).toEqual({ time: 'order' })
    expect(draftProblems(timed({ startMin: 900, endMin: 840 }))).toEqual({ time: 'order' })
    expect(draftProblems(timed({ startMin: -5, endMin: 60 }))).toEqual({ time: 'format' })
    expect(draftProblems(timed({ startMin: 60, endMin: 1445 }))).toEqual({ time: 'format' })
    expect(draftProblems(timed({ startMin: 1.5, endMin: 60 }))).toEqual({ time: 'format' })
    expect(canSave(draftProblems(timed({ startMin: 840, endMin: 840 })))).toBe(false)
    expect(draftProblems(timed({ allDay: true, startMin: 840, endMin: 840 }))).toEqual({})
  })

  it('AC-10103.5: 제목·메모가 전화·주민번호·메일 모양이면 그 칸 문제다', () => {
    expect(draftProblems(timed({ title: '거래처 010-0000-0000' }))).toEqual({ privacyTitle: true })
    expect(draftProblems(timed({ memo: '메일 fake@example.com 으로 보내기' }))).toEqual({ privacyMemo: true })
    expect(draftProblems(timed({ memo: '900101-1000000 확인' }))).toEqual({ privacyMemo: true })
    const both = draftProblems(timed({ title: ' ', memo: '010-0000-0000', startMin: 841 }))
    expect(both).toEqual({ title: true, time: 'step', privacyMemo: true })
    expect(canSave(both)).toBe(false)
  })
})

describe('AC-10103.6 savePlan·deletePlan', () => {
  const once = eventById('e8') // 반복 안 함
  const weekly = eventById('e1') // 매주(2026-11-30 시작)
  const draft = timed()

  it('AC-10103.6: 새 일정은 add · 일정을 저장했어요.', () => {
    expect(savePlan(null, draft)).toEqual({ kind: 'add', notice: '일정을 저장했어요.' })
    expect(savePlan(null, draft, 'one')).toEqual({ kind: 'add', notice: '일정을 저장했어요.' })
  })

  it('AC-10103.6: 반복 아닌 일정 고치기는 update · 일정을 고쳤어요.', () => {
    expect(savePlan(occOf(once), draft)).toEqual({ kind: 'update', id: 'e8', notice: '일정을 고쳤어요.' })
    expect(savePlan(occOf(once), draft, 'future')).toEqual({ kind: 'update', id: 'e8', notice: '일정을 고쳤어요.' })
  })

  it('AC-10103.6: 반복 일정인데 범위가 없으면 ask(반복 확인 창)', () => {
    expect(savePlan(occOf(weekly, '2026-12-07'), draft)).toEqual({ kind: 'ask' })
    expect(deletePlan(occOf(weekly, '2026-12-07'))).toEqual({ kind: 'ask' })
  })

  it("AC-10103.6: 반복 일정 '이 일정만' 고치기는 change one · 이 일정만 고쳤어요.", () => {
    expect(savePlan(occOf(weekly, '2026-12-07'), draft, 'one')).toEqual({
      kind: 'change',
      id: 'e1',
      day: '2026-12-07',
      scope: 'one',
      notice: '이 일정만 고쳤어요.',
    })
  })

  it("AC-10103.6: 반복 일정 '앞으로 모두' 고치기는 첫 회차든 아니든 change future · 앞으로의 반복 일정을 모두 고쳤어요.", () => {
    const notice = '앞으로의 반복 일정을 모두 고쳤어요.'
    expect(savePlan(occOf(weekly, '2026-11-30'), draft, 'future')).toEqual({ kind: 'change', id: 'e1', day: '2026-11-30', scope: 'future', notice })
    expect(savePlan(occOf(weekly, '2026-12-14'), draft, 'future')).toEqual({ kind: 'change', id: 'e1', day: '2026-12-14', scope: 'future', notice })
  })

  it('AC-10103.6: 반복 아닌 일정 지우기는 delete · 일정을 지웠어요.', () => {
    expect(deletePlan(occOf(once))).toEqual({ kind: 'delete', id: 'e8', notice: '일정을 지웠어요.' })
    expect(deletePlan(occOf(once), 'one')).toEqual({ kind: 'delete', id: 'e8', notice: '일정을 지웠어요.' })
  })

  it("AC-10103.6: 반복 일정 지우기는 change(새 값 없음) · '이 일정만'·'앞으로 모두' 글", () => {
    const monthly = eventById('e3')
    expect(deletePlan(occOf(monthly, '2027-01-03'), 'one')).toEqual({ kind: 'change', id: 'e3', day: '2027-01-03', scope: 'one', notice: '이 일정만 지웠어요.' })
    const notice = '앞으로의 반복 일정을 모두 지웠어요.'
    expect(deletePlan(occOf(monthly), 'future')).toEqual({ kind: 'change', id: 'e3', day: '2026-12-03', scope: 'future', notice })
    expect(deletePlan(occOf(monthly, '2027-01-03'), 'future')).toEqual({ kind: 'change', id: 'e3', day: '2027-01-03', scope: 'future', notice })
  })
})

describe('AC-10103.7 toFields', () => {
  it('AC-10103.7: 제목·메모는 앞뒤 빈칸을 빼고 보내는 칸은 아홉이다', () => {
    const fields = toFields(timed({ title: '  주간 회의 ', memo: '\n자료 챙기기  ', repeat: 'week', color: 'sage' }))
    expect(fields).toEqual({
      title: '주간 회의',
      start_day: '2026-12-09',
      end_day: '2026-12-09',
      all_day: false,
      start_min: 840,
      end_min: 900,
      repeat: 'week',
      color: 'sage',
      memo: '자료 챙기기',
    })
    expect(Object.keys(fields)).toEqual(['title', 'start_day', 'end_day', 'all_day', 'start_min', 'end_min', 'repeat', 'color', 'memo'])
  })

  it('AC-10103.7: 하루 종일이면 시각이 null이고 끝 날은 그대로다', () => {
    const bar: Draft = { ...blankDraft('2026-12-07', 540, true), title: '서류 받기', endDay: '2026-12-09' }
    expect(toFields(bar)).toMatchObject({ start_day: '2026-12-07', end_day: '2026-12-09', all_day: true, start_min: null, end_min: null })
  })

  it('AC-10103.7: 시간 일정이면 끝 날 = 시작 날이다', () => {
    expect(toFields(timed({ endDay: '2026-12-11' }))).toMatchObject({ start_day: '2026-12-09', end_day: '2026-12-09', all_day: false })
  })

  it('AC-10103.7: draftOf로 연 칸을 그대로 저장하면 원래 일정의 칸과 같다', () => {
    const e7 = ev('x7', '세무사 통화', '2026-12-07', null, '16:00', '16:30', 'none', 'graphite', '12월 부가세 자료 물어보기')
    expect(toFields(draftOf(occOf(e7)))).toEqual({
      title: '세무사 통화',
      start_day: '2026-12-07',
      end_day: '2026-12-07',
      all_day: false,
      start_min: 960,
      end_min: 990,
      repeat: 'none',
      color: 'graphite',
      memo: '12월 부가세 자료 물어보기',
    })
  })
})
