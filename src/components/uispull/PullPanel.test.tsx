// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UisPullProgress } from '@/types/uisPull'
import { PullPanel, type PullPanelProps } from './PullPanel'
import type { PullView } from './PullContext'

// 불러오기 알림 상자(spec uis-helper AC-18112.4 ~ .6 · AC-18113.3 · AC-18110.4, 승인 시안 pullPanel)

const TODAY = '2026-12-18'
const SPAN = { from: '2026-11-19', to: TODAY }
const nothing = { rx: [], sheets: [] }
const DONE: PullView = { kind: 'done', span: SPAN, days: 26, files: 94, cards: { all: 89, filled: 77, need: 12 }, gaps: nothing, rsv: true, publish: 'ok' }
const progress = (over: Partial<UisPullProgress> = {}): UisPullProgress => ({ step: 'income', done: 12, total: 52, files: 39, filesTotal: 94, ...over })

function show(view: PullView, over: Partial<PullPanelProps> = {}) {
  const calls = { onStop: vi.fn(), onResume: vi.fn(), onClose: vi.fn(), onRetryPublish: vi.fn(), onReach: vi.fn(), onBooks: vi.fn(), onHelper: vi.fn() }
  const props: PullPanelProps = { view, away: null, updating: null, today: TODAY, savedAt: null, ...calls, ...over }
  const { container } = render(<PullPanel {...props} />)
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  return { ...calls, container, press }
}

const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ')
afterEach(cleanup)

describe('AC-18112.4 도는 중', () => {
  it('AC-18112.4 받은 엑셀 수와 여섯 단계 · 마우스를 쓰지 말라는 글 · 멈추기', () => {
    const { press, onStop } = show({ kind: 'run', span: SPAN, progress: progress() })
    const box = screen.getByRole('region', { name: '의사랑에서 자료를 불러오고 있어요' })
    expect(textOf(box)).toContain('11월 19일 ~ 12월 18일')
    expect(textOf(box)).toContain('엑셀 39/94개 · 39%')
    expect(within(box).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('39')
    expect(textOf(box)).toContain('끝날 때까지 이 PC의 마우스와 키보드를 쓰지 말아 주세요. 의사랑 도우미가 의사랑 통계 화면을 대신 누르고 있어요.')
    const steps = within(box).getAllByRole('listitem')
    expect(steps.map((step) => step.querySelector('b')?.textContent)).toEqual(['환자 수', '매출', '처방', '예약', '새 엑셀 만들기', '서버에 올리기'])
    expect(steps[1].getAttribute('aria-current')).toBe('step')
    expect(textOf(steps[1])).toContain('일일수입통계 · 12/52')
    press('멈추기')
    expect(onStop).toHaveBeenCalledOnce()
  })

  it('AC-18112.4 올리는 동안에는 마우스를 써도 되니 그 글과 멈추기가 없다', () => {
    show({ kind: 'run', span: SPAN, progress: progress({ step: 'publish', done: 1, total: 4, files: 94 }) })
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('97')
    expect(screen.queryByText(/마우스와 키보드를/)).toBeNull()
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
  })
})

describe('AC-18112.4 올리는 중의 막대', () => {
  it('AC-18112.4 이번에 받은 엑셀이 없어도(못 올린 것만 다시 올릴 때) 막대가 0으로 돌아가지 않는다', () => {
    show({ kind: 'run', span: SPAN, progress: progress({ step: 'publish', done: 0, total: 0, files: 0, filesTotal: 0 }) })
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('97')
  })
})

describe('AC-18112.5 끝남', () => {
  it('AC-18112.5 새로 불러온 진료일 · 엑셀 · 카드 수와 두 칸', () => {
    const { press, onReach, onBooks, onClose } = show(DONE)
    const box = screen.getByRole('region', { name: '의사랑 자료를 불러왔어요' })
    for (const text of ['새로 불러온 진료일26일', '받은 엑셀 · 읽고 바로 지웠어요94개', '채워진 통계 카드 (모두 89개)77개', '의사랑 자료가 더 필요한 카드12개']) expect(textOf(box)).toContain(text)
    expect(textOf(box)).toContain('서버에 올림')
    expect(textOf(box)).toContain('환자 정보를 뺀 새 엑셀만 올렸어요. 이 병원 사용자와 관리자가 어느 PC에서나 볼 수 있어요.')
    expect(textOf(box)).toContain('이 PC에서만')
    expect(textOf(box)).toContain('장기 미방문 · 정기 주사 · 예약 문자 명단과 재고를 바로 쓸 수 있어요. 이름과 전화번호는 서버에 올리지 않아요.')
    press('어디까지 보이나요?')
    press('올린 엑셀 보기')
    press('닫기')
    expect([onReach, onBooks, onClose].map((call) => call.mock.calls.length)).toEqual([1, 1, 1])
  })

  it('AC-18112.5 · AC-18109.3 못 읽은 처방과 못 받은 표는 이름을 알린다', () => {
    show({
      ...DONE,
      gaps: { rx: [{ code: 'MT30', name: '도수치료 30분' }], sheets: [{ day: '2026-12-08', kind: 'paid' }, { day: '2026-12-09', kind: 'dayppl' }] },
      rsv: false,
    } as PullView)
    const box = screen.getByRole('region', { name: '의사랑 자료를 불러왔어요' })
    expect(textOf(box)).toContain('못 읽은 처방: 도수치료 30분. 이 처방이 든 숫자는 적게 나올 수 있어요.')
    expect(textOf(box)).toContain('못 받은 표: 12월 8일 환자별 수납, 12월 9일 환자 목록')
    expect(textOf(box)).toContain('예약은 받지 못했어요.')
  })

  it('AC-18110.4 올리기가 실패하면 알리고 다시 올리기만 보낸다', () => {
    const { press, onRetryPublish } = show({ ...DONE, publish: 'failed' } as PullView)
    const box = screen.getByRole('region', { name: '의사랑 자료를 불러왔어요' })
    expect(textOf(box)).toContain('올리지 못했어요')
    expect(textOf(box)).not.toContain('환자 정보를 뺀 새 엑셀만 올렸어요')
    press('다시 올리기')
    expect(onRetryPublish).toHaveBeenCalledOnce()
  })
})

describe('AC-18108.8 멈춤 · 실패', () => {
  it('AC-18108.8 채운 데까지와 남은 날, 이어서 불러오기', () => {
    const { press, onResume } = show({ kind: 'stopped', span: SPAN, left: { from: '2026-12-10', to: TODAY }, code: 'E-AUTO-NOT-IDLE' })
    const box = screen.getByRole('region', { name: '불러오다가 멈췄어요' })
    expect(textOf(box)).toContain('12월 9일까지 채웠어요')
    expect(textOf(box)).toContain('다른 사람이 마우스를 움직여서 멈췄어요. 받은 날은 그대로 있어요. 남은 날은 12월 10일 ~ 12월 18일이에요.')
    press('이어서 불러오기')
    expect(onResume).toHaveBeenCalledOnce()
  })

  it('AC-18108.8 멈추기를 눌렀고 채운 날이 없으면 채운 날 글이 없다', () => {
    show({ kind: 'stopped', span: SPAN, left: SPAN, code: null })
    const box = screen.getByRole('region', { name: '불러오다가 멈췄어요' })
    expect(textOf(box)).not.toContain('채웠어요')
    expect(textOf(box)).toContain('남은 날은 11월 19일 ~ 12월 18일이에요.')
    expect(textOf(box)).not.toContain('마우스를 움직여서')
  })

  it('AC-18108.8 실패하면 까닭과 번호가 함께 보인다', () => {
    show({ kind: 'stopped', span: SPAN, left: SPAN, code: 'E-AUTO-UIS-WINDOW' })
    expect(textOf(screen.getByRole('alert'))).toContain('의사랑 통계에 모르는 창이 떠서 멈췄어요')
    expect(textOf(screen.getByRole('alert'))).toContain('E-AUTO-UIS-WINDOW')
  })

  it('AC-18112.6 의사랑 통계에 로그인 전이면 로그인 안내이고 비밀번호 칸이 없다', () => {
    const { press, onResume, container } = show({ kind: 'stopped', span: SPAN, left: SPAN, code: 'E-AUTO-UIS-LOGIN' })
    const box = screen.getByRole('region', { name: '의사랑 통계에 로그인해 주세요' })
    expect(textOf(box)).toContain('이 PC에서 의사랑 통계 프로그램을 켜고 로그인한 다음 눌러 주세요. 비밀번호는 저장하지 않아서 대신 로그인할 수 없어요.')
    expect(container.querySelector('input')).toBeNull()
    press('로그인했어요. 다시 불러오기')
    expect(onResume).toHaveBeenCalledOnce()
  })
})

describe('AC-18113.3 다른 PC', () => {
  it('AC-18113.3 도우미가 없는 원장 PC는 올린 숫자를 본다는 띠와 도우미 받기', () => {
    const { press, onHelper, onBooks } = show({ kind: 'idle' }, { away: 'owner', savedAt: '2026-12-18T10:12:00Z' })
    const box = screen.getByRole('region', { name: '의사랑 PC에서 올린 숫자를 보고 있어요' })
    expect(textOf(box)).toContain('오늘 오후 7:12')
    expect(textOf(box)).toContain('새로 불러오기는 의사랑 통계가 있는 PC에서만 할 수 있어요.')
    expect(textOf(box)).toContain('이 PC가 의사랑 PC라면 의사랑 도우미를 한 번만 깔아 주세요.')
    press('의사랑 도우미 받기')
    press('올린 엑셀 보기')
    expect([onHelper, onBooks].map((call) => call.mock.calls.length)).toEqual([1, 1])
  })

  it('AC-18113.3 관리자에게는 도우미 받기가 없다', () => {
    show({ kind: 'idle' }, { away: 'admin' })
    const box = screen.getByRole('region', { name: '의사랑 PC에서 올린 숫자를 보고 있어요' })
    expect(within(box).queryByRole('button', { name: '의사랑 도우미 받기' })).toBeNull()
    expect(textOf(box)).not.toContain('깔아 주세요')
  })

  it('AC-18116.5 새 판으로 바뀌는 중', () => {
    show({ kind: 'idle' }, { updating: { from: '1.1.0', to: '1.2.0' } })
    expect(textOf(screen.getByRole('region', { name: '의사랑 도우미를 새 판으로 바꾸고 있어요' }))).toContain('1.1.0 → 1.2.0')
  })

  it('AC-18112.1 평소에는 아무것도 없다', () => {
    const { container } = show({ kind: 'idle' })
    expect(container.innerHTML).toBe('')
  })
})
