import { describe, expect, it } from 'vitest'
import { kakaoFrom, kakaoToolHref, PATIENTS_TOOLS, toolFrom, toolHref } from './tools'

// 환자 탭 도구와 주소(AC-610.2·AC-610.5, 비트 명단 두 도구 AC-2802.1, 구글 예약 명단 AC-9001.1, 카톡알림 kakao-alimtalk AC-11301.1). 주소에는 도구 이름만, 카톡알림은 안 탭 이름까지만 들어간다

const IDS = ['followup', 'plan', 'reservations', 'gcal', 'recall', 'lapsed', 'messages', 'kakao'] as const

describe('PATIENTS_TOOLS (AC-610.2·AC-2802.1·AC-9001.1)', () => {
  it('AC-9001.1·AC-2802.1·AC-2806.3·AC-11301.1·AC-14907.1: 도구 여덟이 차례대로 F/U 명단 · 예정 인원 · 예약 문자 명단 · 구글 예약 명단 · 정기 주사 문자 명단 · 장기 미방문 명단 · 문자 문구 · 맨 끝 카톡알림이다', () => {
    expect(PATIENTS_TOOLS.map(({ id, label }) => [id, label])).toEqual([
      ['followup', 'F/U 명단'],
      ['plan', '예정 인원'],
      ['reservations', '예약 문자 명단'],
      ['gcal', '구글 예약 명단'],
      ['recall', '정기 주사 문자 명단'],
      ['lapsed', '장기 미방문 명단'],
      ['messages', '문자 문구'],
      ['kakao', '카톡알림'],
    ])
  })

  it('AC-2802.1: 지금 세 도구의 아이콘은 그대로이고 새 둘도 아이콘이 있다', () => {
    const icon = Object.fromEntries(PATIENTS_TOOLS.map(({ id, icon }) => [id, icon]))
    expect(icon).toMatchObject({ followup: 'cal', recall: 'clock', messages: 'doc' })
    expect(icon.reservations).toBeTruthy()
    expect(icon.lapsed).toBeTruthy()
  })

  it('AC-14907.1: 예정 인원의 아이콘은 시안의 막대(chart)이고 주소는 ?tool=plan이다', () => {
    expect(PATIENTS_TOOLS.find((tool) => tool.id === 'plan')?.icon).toBe('chart')
    expect(toolHref('plan')).toBe('/patients?tool=plan')
  })

  it('AC-9001.1: 구글 예약 명단의 아이콘은 달력(cal)이다', () => {
    expect(PATIENTS_TOOLS.find((tool) => tool.id === 'gcal')?.icon).toBe('cal')
  })

  it('AC-11301.1: 카톡알림의 아이콘은 말풍선(talk)이다', () => {
    expect(PATIENTS_TOOLS.find((tool) => tool.id === 'kakao')?.icon).toBe('talk')
  })
})

describe('toolFrom (AC-610.2·AC-2802.1·AC-9001.1)', () => {
  it.each(IDS)('AC-610.2·AC-2802.1·AC-9001.1: ?tool=%s는 그 도구다', (id) => {
    expect(toolFrom(id)).toBe(id)
  })

  it.each([
    ['없음', undefined],
    ['빈 글자', ''],
    ['모르는 값', 'stats'],
    ['대문자', 'RECALL'],
    ['대문자 gcal', 'GCAL'],
    ['단수형', 'reservation'],
    ['객체 기본 열쇠', 'constructor'],
    ['__proto__', '__proto__'],
    ['여러 값', ['recall', 'messages']],
    ['값 하나짜리 배열', ['gcal']],
    ['빈 배열', []],
  ])('AC-610.2: %s이면 F/U 명단이다', (_name, param) => {
    expect(toolFrom(param)).toBe('followup')
  })
})

describe('toolHref (AC-610.5·AC-2802.1·AC-9001.1)', () => {
  it.each(IDS)('AC-610.5·AC-2802.1·AC-9001.1: %s의 주소에는 도구 이름만 있다', (id) => {
    expect(toolHref(id)).toBe(`/patients?tool=${id}`)
  })

  it('AC-9001.1: 구글 예약 명단 주소는 /patients?tool=gcal이다', () => {
    expect(toolHref('gcal')).toBe('/patients?tool=gcal')
  })
})

describe('카톡알림 안 탭 주소 (kakao-alimtalk AC-11301.2)', () => {
  it.each([
    [{ s: 'wait' }, { tab: 'wait', logToday: false }],
    [{ s: 'log' }, { tab: 'log', logToday: false }],
    [{ s: 'log', p: 'today' }, { tab: 'log', logToday: true }],
    [{ s: 'tmpl' }, { tab: 'tmpl', logToday: false }],
    [{ s: 'set' }, { tab: 'set', logToday: false }],
    [{}, { tab: 'wait', logToday: false }],
    [{ s: '' }, { tab: 'wait', logToday: false }],
    [{ s: 'LOG', p: 'month' }, { tab: 'wait', logToday: false }],
    [{ s: 'constructor' }, { tab: 'wait', logToday: false }],
    [{ s: ['log', 'set'], p: ['today'] }, { tab: 'wait', logToday: false }],
  ])('AC-11301.2: 주소 %j면 %j다(없거나 틀리면 보낼 카톡)', (search, want) => {
    expect(kakaoFrom(search)).toEqual(want)
  })

  it.each(['wait', 'log', 'tmpl', 'set'] as const)('AC-11301.2: 환자 탭 안의 %s 주소는 도구 이름과 안 탭 이름뿐이다', (tab) => {
    expect(kakaoToolHref(tab)).toBe(`/patients?tool=kakao&s=${tab}`)
  })
})
