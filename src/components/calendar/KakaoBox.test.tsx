// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nestedBoxes } from '@/testing/boxes'
import type { KakaoMsg, KakaoSettings } from '@/types/kakao'
import { apptLines, KakaoBox, type KakaoBoxProps } from './KakaoBox'

// 예약 더하기 · 고치기 판 '카톡 안내' 칸(spec kakao-alimtalk REQ-11316, 시안 ?s=add|addnew, TASK-13).
// 칸 모양과 줄 고르기만 본다. 저장 차례 · 도우미 물음은 CalendarScreen.test.tsx. 이름 · 번호는 모두 지어낸 것이다. 지금 = 2026-12-14(월) 14:20

const NOW = new Date('2026-12-14T14:20:00+09:00')
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'rec',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: { visit: { pre: null, day: 'day' }, none: { pre: null, day: null } },
  pcTag: null,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  liveDay: null,
  channelId: null,
  channelName: null,
}
const onConfirm = vi.fn()
const onSkip = vi.fn()
const LINES: KakaoBoxProps['lines'] = [
  { stage: 'pre', when: '오늘 20:00', skipped: false },
  { stage: 'day', when: '내일 08:00', skipped: false },
]
const draw = (over: Partial<KakaoBoxProps> = {}) =>
  render(
    <KakaoBox
      mode="rec"
      to={{ text: '010-****-1101', missing: false, hint: '비트에서 찾았어요' }}
      phone={createRef()}
      confirm
      lines={LINES}
      onConfirm={onConfirm}
      onSkip={onSkip}
      {...over}
    />,
  )
const box = () => screen.getByRole('group', { name: '카톡 안내' })
const text = () => (box().textContent ?? '').replace(/\s+/g, ' ').trim()

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('AC-11316.1 카톡 안내 칸', () => {
  it('AC-11316.1: 칩 · 받는 번호 · 확정 안내 체크 · 두 줄 · 밑 글이 시안 글 그대로다', () => {
    const { container } = draw()
    expect(text()).toBe(
      '카톡 안내시험 중 · 기록만받는 번호 010-****-1101 비트에서 찾았어요저장하면 확정 안내 바로 보내기전날 안내오늘 20:00보내지 않기당일 안내내일 08:00보내지 않기예약을 옮기면 새 시간으로 다시 맞추고, 취소하면 같이 취소돼요.',
    )
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: '저장하면 확정 안내 바로 보내기' }).checked).toBe(true)
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-11316.1: 방식 me면 칩이 시험 중 · 내 번호로만이다', () => {
    draw({ mode: 'me' })
    expect(screen.getByText('시험 중 · 내 번호로만')).toBeTruthy()
  })

  it("AC-15006.1: 방식 live면 칩이 '기록만'이고 시험 중이라고 하지 않는다(예약에서 저절로 나가는 카톡은 없다)", () => {
    draw({ mode: 'live' })
    expect(screen.getByText('기록만')).toBeTruthy()
    expect(screen.queryByText(/시험 중/)).toBeNull()
  })

  it('AC-11316.1: 체크와 [보내지 않기] · [되돌리기]는 콜백으로 넘긴다. 보내지 않기를 누른 줄은 그렇게 보인다', () => {
    draw({ confirm: false, lines: [LINES[0]!, { ...LINES[1]!, skipped: true }] })
    const check = screen.getByRole<HTMLInputElement>('checkbox')
    expect(check.checked).toBe(false)
    fireEvent.click(check)
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith(true)
    expect(text()).toContain('당일 안내내일 08:00 · 보내지 않음되돌리기')
    fireEvent.click(screen.getByRole('button', { name: '전날 안내 보내지 않기' }))
    fireEvent.click(screen.getByRole('button', { name: '당일 안내 되돌리기' }))
    expect(onSkip.mock.calls).toEqual([
      ['pre', true],
      ['day', false],
    ])
  })

  it('AC-11316.1: 줄이 없어도(오늘 예약이라 두 때가 다 지남) 확정 안내 체크는 있다', () => {
    draw({ lines: [] })
    expect(screen.queryByText('전날 안내')).toBeNull()
    expect(screen.getByRole('checkbox')).toBeTruthy()
  })

  it('AC-11316.1: 비트에 번호가 없으면 빨간 번호 없음이다', () => {
    draw({ to: { text: '번호 없음', missing: true, hint: null } })
    expect(screen.getByText('번호 없음').className).toContain('text-negative')
  })
})

describe('AC-11316.2 신환 휴대폰 칸', () => {
  it('AC-11316.2: 칸 이름 · 자리 글 · 안내 글이 시안 글이고, 적은 번호는 ref로만 읽는다(저절로 채우기 끔)', () => {
    const phone = createRef<HTMLInputElement>()
    draw({ to: 'input', phone })
    expect(text()).toContain('휴대폰 신환이라 비트에 번호가 없어요이 PC에만 두고, 차트번호가 생기면 비트 번호로 바꿔요. 비워도 예약은 저장돼요.저장하면')
    const input = screen.getByLabelText<HTMLInputElement>(/^휴대폰/)
    expect([input.placeholder, input.autocomplete, input.name, input.value]).toEqual(['010-0000-0000', 'off', '', ''])
    fireEvent.change(input, { target: { value: '010-1234-5678' } })
    expect(phone.current?.value).toBe('010-1234-5678')
    expect(screen.queryByText(/받는 번호/)).toBeNull()
  })

  it('AC-11316.2: 휴대폰 꼴이 아니면 칸을 벗어날 때 알리고, 비우거나 고치면 사라진다', () => {
    draw({ to: 'input' })
    const input = screen.getByRole('textbox')
    const type = (value: string) => {
      fireEvent.change(input, { target: { value } })
      fireEvent.blur(input)
    }
    type('051-123-4567')
    expect(screen.getByText('휴대폰 번호 10~11자리로 적어 주세요')).toBeTruthy()
    expect(input.getAttribute('aria-invalid')).toBe('true')
    type('')
    expect(screen.queryByText('휴대폰 번호 10~11자리로 적어 주세요')).toBeNull()
    type('01012345678')
    expect(input.getAttribute('aria-invalid')).toBeNull()
  })
})

describe('AC-11316.4 고치기', () => {
  it('AC-11316.4: 확정 안내 체크(confirm null)와 받는 번호 없이 두 줄만 있다', () => {
    draw({ to: null, confirm: null })
    expect(text()).toBe('카톡 안내시험 중 · 기록만전날 안내오늘 20:00보내지 않기당일 안내내일 08:00보내지 않기예약을 옮기면 새 시간으로 다시 맞추고, 취소하면 같이 취소돼요.')
    expect(screen.queryByRole('checkbox')).toBeNull()
  })
})

describe('AC-11316.1 · AC-11316.4 전날 · 당일 줄 고르기', () => {
  const row = (stage: 'pre' | 'day', over: Partial<KakaoMsg> = {}) =>
    ({ stage, day: '2026-12-15', dueAt: stage === 'pre' ? '2026-12-14T11:00:00+00:00' : '2026-12-14T23:00:00+00:00', ...over }) as KakaoMsg
  const lines = (day: string, kindId: string | null, rows: KakaoMsg[] = [], now = NOW) => apptLines({ day, kindId }, SETTINGS, rows, now)

  it.each([
    ['내일 예약', '2026-12-15', 'dosu', ['pre', 'day']],
    ['종류를 아직 안 고름', '2026-12-15', null, ['pre', 'day']],
    ['오늘 예약(전날 20:00 · 오늘 08:00이 지남)', '2026-12-14', 'dosu', []],
    ['전날 안내를 보내지 않는 종류', '2026-12-15', 'visit', ['day']],
    ['둘 다 보내지 않는 종류', '2026-12-15', 'none', []],
  ])('AC-11316.1: %s', (_, day, kindId, stages) => {
    expect(lines(day, kindId).map(({ stage }) => stage)).toEqual(stages)
  })

  it('AC-11316.1: 때는 설정의 시각이다. 전날 20:00이 지났으면 당일 줄만 있다', () => {
    expect(lines('2026-12-15', 'dosu')).toEqual([
      { stage: 'pre', dueAt: '2026-12-14T20:00:00+09:00' },
      { stage: 'day', dueAt: '2026-12-15T08:00:00+09:00' },
    ])
    expect(lines('2026-12-15', 'dosu', [], new Date('2026-12-14T20:00:00+09:00')).map(({ stage }) => stage)).toEqual(['day'])
  })

  it('AC-11316.4: 이미 만든 줄은 그 줄의 시각이고(설정을 바꿔도 그대로), 다른 날로 옮기면 설정의 시각이다', () => {
    const made = [row('pre', { dueAt: '2026-12-14T09:30:00+00:00' })]
    expect(lines('2026-12-15', 'dosu', made)[0]).toEqual({ stage: 'pre', dueAt: '2026-12-14T09:30:00+00:00' })
    expect(lines('2026-12-16', 'dosu', made)[0]).toEqual({ stage: 'pre', dueAt: '2026-12-15T20:00:00+09:00' })
  })
})
