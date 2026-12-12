// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { phonesOf } from '@/lib/kakao/view'
import type { KakaoMsg } from '@/types/kakao'
import { mobileOf } from './mobile'
import { WaitRows } from './WaitRows'

// 보낼 카톡 묶음 표(spec kakao-alimtalk AC-11302.3 · AC-11302.5 · AC-11302.6, 시안 ?s=wait qTable, TASK-11). 이름 · 차트번호 · 번호는 모두 지어낸 것이다

const APPT = '00000000-0000-4000-8000-000000000a01'
const msg = (over: Partial<KakaoMsg>): KakaoMsg => ({
  id: 'm1',
  person: 'c:1042',
  chart: '1042',
  name: '김하늘',
  day: '2026-12-15',
  stage: 'pre',
  start: 600,
  kinds: '도수',
  template: 'pre',
  dueAt: '2026-12-14T11:00:00+00:00',
  state: 'wait',
  why: null,
  type: null,
  code: null,
  doneAt: null,
  apptId: APPT,
  ...over,
})
const HANEUL = msg({})
const NEW = msg({ id: 'm3', person: 'n:강민재', chart: null, name: '강민재', start: 900 })
const ONE = msg({ id: 'm4', person: 'c:2204', chart: '2204', name: null, stage: 'one', start: null, kinds: null, template: 'inj', apptId: null })
const PHONES = phonesOf(
  [
    { chart: '1042', name: '김하늘', mask: '010-****-1101', kind: 'm' },
    { chart: '2204', name: '박민서', mask: '010-****-1104', kind: 'm' },
  ],
  [],
)

const onPick = vi.fn()
const onSkip = vi.fn()
const onKeep = vi.fn<(msg: KakaoMsg, phone: string) => Promise<boolean>>(async () => true)
type Props = Parameters<typeof WaitRows>[0]
const draw = (rows: KakaoMsg[], over: Partial<Props> = {}) =>
  render(
    <WaitRows
      label="오늘 20:00에 보낼 전날 안내"
      rows={rows}
      phones={PHONES}
      today="2026-12-14"
      selected={null}
      canKeep
      busy={new Set()}
      failed={null}
      onPick={onPick}
      onSkip={onSkip}
      onKeep={onKeep}
      {...over}
    />,
  )
const cells = (at = 0) => [...screen.getAllByRole('row')[at + 1]!.querySelectorAll('td')]
const texts = (at = 0) => cells(at).map((td) => td.textContent)

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('AC-11302.3 묶음 표', () => {
  it('AC-11302.3: 칸은 받는 분 · 휴대폰 · 예약 · 문구 · 상태 · 단추다', () => {
    draw([HANEUL])
    expect(screen.getByRole('table', { name: '오늘 20:00에 보낼 전날 안내' })).toBeTruthy()
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['받는 분', '휴대폰', '예약', '문구', '상태', ''])
    expect(texts()).toEqual(['김하늘차트 1042', '010-****-1101', '내일 10:00도수', '전날 안내', '시험 대기', '보내지 않기'])
  })

  it('AC-11302.3: 신환은 빨간 번호 없음 · 번호 필요 · [번호 넣기]다', () => {
    draw([NEW])
    expect(texts()).toEqual(['강민재신환', '번호 없음', '내일 15:00도수', '전날 안내', '번호 필요', '번호 넣기'])
    expect(within(cells()[1]!).getByText('번호 없음').className).toContain('text-negative')
  })

  it('AC-11302.3: 번호를 넣은 신환은 가린 번호와 시험 대기 · [보내지 않기]다', () => {
    draw([NEW], { phones: phonesOf([], [{ apptId: APPT, mask: '010-****-5678' }]) })
    expect(texts()).toEqual(['강민재신환', '010-****-5678', '내일 15:00도수', '전날 안내', '시험 대기', '보내지 않기'])
  })

  it('AC-11302.3: 보내는 중인 줄은 시험 대기이고 단추가 없다', () => {
    draw([msg({ state: 'going' })])
    expect(texts().slice(4)).toEqual(['시험 대기', ''])
  })
})

describe('AC-11302.4 줄 고르기', () => {
  it('AC-11302.4: 줄이나 이름을 누르면 그 줄을 고르고, 고른 줄이 표시된다. 줄 안 다른 단추를 누르면 고르지 않는다', () => {
    draw([HANEUL, NEW], { selected: 'm1' })
    expect(screen.getByRole('button', { name: '김하늘' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '강민재' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(cells(1)[2]!)
    expect(onPick).toHaveBeenLastCalledWith('m3')
    fireEvent.click(screen.getByRole('button', { name: '김하늘' }))
    expect(onPick.mock.calls).toEqual([['m3'], ['m1']])
    fireEvent.click(screen.getByRole('button', { name: '보내지 않기' }))
    expect(onPick).toHaveBeenCalledTimes(2)
  })
})

describe('AC-11302.5 보내지 않기 · 되돌리기', () => {
  it('AC-11302.5: [보내지 않기]는 그 줄을 켜고, 보내지 않음 줄의 [되돌리기]는 끈다', () => {
    draw([HANEUL, msg({ id: 'm2', state: 'skip' })])
    expect(texts(1).slice(4)).toEqual(['보내지 않음', '되돌리기'])
    fireEvent.click(screen.getByRole('button', { name: '보내지 않기' }))
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    expect(onSkip.mock.calls).toEqual([
      ['m1', true],
      ['m2', false],
    ])
  })

  it('AC-11302.5: 저장 답을 기다리는 줄은 다시 눌러도 부르지 않고, 저장이 안 된 줄 아래에 까닭이 있다', () => {
    draw([HANEUL, msg({ id: 'm2' })], { busy: new Set(['m1']), failed: { id: 'm2', code: 'E-KAKAO-SAVE' } })
    const [first] = screen.getAllByRole('button', { name: '보내지 않기' })
    expect(first!.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(first!)
    expect(onSkip).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('카톡알림을 저장하지 못했어요')
  })
})

describe('AC-11302.6 비트 PC가 아닐 때', () => {
  it('AC-11302.6: 휴대폰은 비트 PC에서 보여요, 이름 없는 줄(환자 탭)은 차트 2204다', () => {
    draw([HANEUL, ONE], { phones: null, canKeep: false })
    expect(texts(0).slice(0, 2)).toEqual(['김하늘차트 1042', '비트 PC에서 보여요'])
    expect(texts(1).slice(0, 4)).toEqual(['차트 2204', '비트 PC에서 보여요', '내일', '예정일 안내'])
  })

  it('AC-11302.6: 비트 PC면 이름 없는 줄도 비트 이름으로 보인다', () => {
    draw([ONE])
    expect(texts().slice(0, 2)).toEqual(['박민서차트 2204', '010-****-1104'])
  })
})

describe('AC-11302.3 [번호 넣기] 칸(design.md 9절 7)', () => {
  it('AC-11302.3: 보내는 PC가 아니면 잠기고 까닭이 있다(눌러도 칸이 안 열린다)', () => {
    draw([NEW], { canKeep: false })
    const button = screen.getByRole('button', { name: '번호 넣기' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('보내는 PC에서 넣을 수 있어요')).toBeTruthy()
    fireEvent.click(button)
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('AC-11302.3: 누르면 작은 칸이 열리고, 숫자만 넘기며, 넣어지면 닫힌다', async () => {
    draw([NEW])
    expect(screen.queryByText('보내는 PC에서 넣을 수 있어요')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '번호 넣기' }))
    const input = screen.getByLabelText<HTMLInputElement>(/^휴대폰/)
    expect(input.placeholder).toBe('010-0000-0000')
    expect(input.autocomplete).toBe('off')
    expect(screen.getByText('이 PC에만 두고, 차트번호가 생기면 비트 번호로 바꿔요.')).toBeTruthy()
    fireEvent.change(input, { target: { value: '010-1234-5678' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(onKeep).toHaveBeenCalledExactlyOnceWith(NEW, '01012345678')
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })

  it('AC-11302.3: 휴대폰 꼴이 아니면 넘기지 않고 까닭을 보인다. 못 넣으면 칸과 적은 번호가 남고, [취소]로 닫힌다', async () => {
    onKeep.mockResolvedValueOnce(false)
    draw([NEW])
    fireEvent.click(screen.getByRole('button', { name: '번호 넣기' }))
    const input = screen.getByRole<HTMLInputElement>('textbox')
    fireEvent.change(input, { target: { value: '051-123-4567' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(onKeep).not.toHaveBeenCalled()
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('휴대폰 번호 10~11자리로 적어 주세요')).toBeTruthy()
    fireEvent.change(input, { target: { value: '01012345678' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(onKeep).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: '저장' }).getAttribute('aria-busy')).toBeNull())
    expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('01012345678')
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it.each([
    ['010-1234-5678', '01012345678'],
    ['010 1234 5678', '01012345678'],
    ['0111234567', '0111234567'],
    ['0101234567890', null],
    ['02-123-4567', null],
    ['01512345678', null],
    ['', null],
  ])('AC-11314.2: 휴대폰 꼴 %s → %s(도우미 검사와 같은 꼴)', (text, digits) => {
    expect(mobileOf(text)).toBe(digits)
  })
})
