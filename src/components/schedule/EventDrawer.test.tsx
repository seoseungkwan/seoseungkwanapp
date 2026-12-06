// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankDraft, draftOf, type RunPlan } from '@/lib/schedule/draft'
import { eventById, occOf } from '@/lib/schedule/schedule.test.data'
import type { Occurrence } from '@/types/schedule'
import { EventDrawer, type EventDrawerState, type RunResult } from './EventDrawer'

// 오른쪽 칸 틀 + 확인 창 (spec schedule REQ-10109·REQ-10110, design.md 6절 EventDrawer, 승인 시안 ?s=add·detail·edit·repeat·repeat-del·delete·saving·failed).
// 저장은 하지 않고 onRun(plan)으로 넘긴다(저장은 TASK-6) — 시험은 onRun을 흉내 내고 약속을 늦게 풀어 바쁜 모양을 본다.
// 화면(ScheduleScreen)처럼 state를 쥐는 작은 틀로 감싼다. 일정은 시험 자료의 지어낸 팀장 일정이다

const onClose = vi.fn()
const onRun = vi.fn<(plan: RunPlan) => Promise<RunResult>>()

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

function Harness({ initial }: { initial: EventDrawerState }) {
  const [state, setState] = useState<EventDrawerState | null>(initial)
  if (state === null) return <p>닫힘</p>
  return (
    <EventDrawer
      state={state}
      onDraftChange={(draft) => setState((prev) => (prev && prev.kind !== 'detail' ? { ...prev, draft } : prev))}
      onEdit={(occ: Occurrence) => setState({ kind: 'edit', draft: draftOf(occ), occ })}
      onClose={() => {
        onClose()
        setState(null)
      }}
      onRun={onRun}
    />
  )
}

const WEEKLY = occOf(eventById('e1'), '2026-12-07') // 주간 회의 · 매주 월요일
const MEETING = occOf(eventById('e8')) // 의료기기 업체 미팅 · 반복 안 함
const addState = (): EventDrawerState => ({ kind: 'add', draft: blankDraft('2026-12-09', 14 * 60) })
const editState = (occ: Occurrence): EventDrawerState => ({ kind: 'edit', draft: draftOf(occ), occ })
const open = (initial: EventDrawerState) => render(<Harness initial={initial} />)

const drawer = () => screen.getByRole('dialog')
const alertBox = () => screen.getByRole('alertdialog')
const titleBox = () => within(drawer()).getByRole('textbox', { name: '제목' }) as HTMLInputElement
const button = (name: string) => within(drawer()).getByRole('button', { name }) as HTMLButtonElement
const saveButton = () => within(drawer()).getByRole('button', { name: /^(저장|저장하는 중…)$/ }) as HTMLButtonElement
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const esc = () => fireEvent.keyDown(document, { key: 'Escape' })

describe('AC-10109.1: 칸 열기', () => {
  it("AC-10109.1: 추가 칸은 오른쪽 칸(role=dialog aria-modal, 폭 460, 뒤 흐림) '일정 추가' · [닫기]이고 초점은 제목 칸이다", () => {
    open(addState())
    const panel = screen.getByRole('dialog', { name: '일정 추가' })
    expect(panel.getAttribute('aria-modal')).toBe('true')
    expect(classes(panel)).toContain('w-115')
    expect(document.querySelector('[data-scrim="drawer"]')).toBeTruthy()
    expect(within(panel).getByRole('button', { name: '닫기' })).toBeTruthy()
    expect(document.activeElement).toBe(titleBox())
    expect((within(panel).getByLabelText('시작 날짜') as HTMLInputElement).value).toBe('2026-12-09')
    expect((within(panel).getByLabelText('시작 시간') as HTMLInputElement).value).toBe('14:00')
  })

  it("AC-10109.1: 고치기 칸은 '일정 고치기'이고 draftOf 값으로 채워지며 초점은 제목 칸이다", () => {
    open(editState(MEETING))
    expect(screen.getByRole('dialog', { name: '일정 고치기' })).toBeTruthy()
    expect(titleBox().value).toBe('의료기기 업체 미팅')
    expect(document.activeElement).toBe(titleBox())
    expect(within(drawer()).queryByText(/반복 일정이에요/)).toBeNull()
  })
})

describe('AC-10110.1: 일정 보기 칸', () => {
  it("AC-10110.1: 보기 칸은 '일정' · 제목(색 막대) · 날짜·시간·반복·색·메모 · [지우기](빨간 글자) [고치기](주 단추)이고 초점은 [고치기]다", () => {
    open({ kind: 'detail', occ: WEEKLY })
    const panel = screen.getByRole('dialog', { name: '일정' })
    expect(within(panel).getByText('주간 회의')).toBeTruthy()
    const terms = Array.from(panel.querySelectorAll('dt')).map((dt) => dt.textContent)
    const values = Array.from(panel.querySelectorAll('dd')).map((dd) => dd.textContent)
    expect(terms).toEqual(['날짜', '시간', '반복', '색', '메모'])
    expect(values).toEqual(['12월 7일 (월)', '09:00 – 09:30 · 30분', '매주 월요일', '공작', '지난주 할 일 확인, 이번 주 예약 수 보기'])
    expect(panel.querySelector('[data-bar]')?.getAttribute('style')).toContain('var(--cal-peacock)')
    const buttons = within(panel).getAllByRole('button').slice(-2)
    expect(buttons.map((b) => b.textContent)).toEqual(['지우기', '고치기'])
    expect(classes(buttons[0]!)).toContain('text-negative')
    expect(classes(buttons[1]!)).toContain('bg-accent')
    expect(document.activeElement).toBe(buttons[1])
  })

  it("AC-10110.1: 여러 날 하루 종일은 '{범위} · {n}일' · '하루 종일'이고 메모가 없으면 옅은 '없음'이다", () => {
    open({ kind: 'detail', occ: occOf(eventById('e5')) })
    const values = Array.from(drawer().querySelectorAll('dd')).map((dd) => dd.textContent)
    expect(values.slice(0, 4)).toEqual(['12월 7일 (월) ~ 9일 (수) · 3일', '하루 종일', '안 함', '바나나'])
    cleanup()
    open({ kind: 'detail', occ: occOf(eventById('e4')) })
    const memo = Array.from(drawer().querySelectorAll('dd')).at(-1)!
    expect(memo.textContent).toBe('없음')
    expect(classes(memo)).toContain('text-muted')
  })

  it('AC-10110.1: [고치기]는 같은 회차의 고치기 칸이다(onEdit(occ))', () => {
    open({ kind: 'detail', occ: WEEKLY })
    fireEvent.click(button('고치기'))
    expect(screen.getByRole('dialog', { name: '일정 고치기' })).toBeTruthy()
    expect(titleBox().value).toBe('주간 회의')
    expect((within(drawer()).getByLabelText('시작 날짜') as HTMLInputElement).value).toBe('2026-12-07')
    expect(document.activeElement).toBe(titleBox())
  })
})

describe('AC-10109.5: 새 일정·반복 아닌 일정 저장', () => {
  it("AC-10109.5: [저장]은 onRun({ kind: 'add' })이고, 기다리는 동안 '저장하는 중…'(aria-busy)·칸 잠김·닫히지 않으며, 되면 칸이 닫힌다", async () => {
    const wait = deferred<RunResult>()
    onRun.mockReturnValue(wait.promise)
    open(addState())
    type(titleBox(), '업체 미팅')
    fireEvent.click(saveButton())
    fireEvent.click(saveButton())
    expect(onRun).toHaveBeenCalledTimes(1)
    expect(onRun).toHaveBeenCalledWith({ kind: 'add', notice: '일정을 저장했어요.' })
    expect(saveButton().textContent).toBe('저장하는 중…')
    expect(saveButton().getAttribute('aria-busy')).toBe('true')
    expect(titleBox().disabled).toBe(true)
    esc()
    fireEvent.click(document.querySelector('[data-scrim="drawer"]')!)
    fireEvent.click(button('닫기'))
    expect(onClose).not.toHaveBeenCalled()
    expect(drawer()).toBeTruthy()
    await act(async () => wait.resolve('ok'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("AC-10109.5: 반복 아닌 일정 고치기는 onRun({ kind: 'update', id })이다", async () => {
    onRun.mockResolvedValue('ok')
    open(editState(MEETING))
    type(titleBox(), '의료기기 업체 미팅 (견적)')
    await act(async () => fireEvent.click(saveButton()))
    expect(onRun).toHaveBeenCalledWith({ kind: 'update', id: 'e8', notice: '일정을 고쳤어요.' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-10109.4: 개인정보 모양이면 [저장]을 눌러도 onRun을 부르지 않는다', () => {
    open(addState())
    type(titleBox(), '거래처 010-0000-0000')
    fireEvent.click(saveButton())
    expect(onRun).not.toHaveBeenCalled()
    expect(within(drawer()).getByText('전화번호·주민번호·메일 주소는 적을 수 없어요')).toBeTruthy()
  })
})

describe('AC-10109.6: 반복 일정 고치기', () => {
  it("AC-10109.6: 안내 글이 있고 [저장]은 반복 확인 창(처음 '이 일정만')을 열며, 창 [저장]은 onRun({ kind: 'change', scope: 'one' })이다", async () => {
    const wait = deferred<RunResult>()
    onRun.mockReturnValue(wait.promise)
    open(editState(WEEKLY))
    expect(within(drawer()).getByText('반복 일정이에요. [저장]을 누르면 이 일정만 바꿀지, 앞으로 모두 바꿀지 골라요.')).toBeTruthy()
    fireEvent.click(saveButton())
    expect(onRun).not.toHaveBeenCalled()
    const dialog = screen.getByRole('alertdialog', { name: '반복 일정을 어디까지 바꿀까요?' })
    expect((within(dialog).getByRole('radio', { name: /^이 일정만/ }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    expect(onRun).toHaveBeenCalledWith({ kind: 'change', id: 'e1', day: '2026-12-07', scope: 'one', notice: '이 일정만 고쳤어요.' })
    expect(within(alertBox()).getByRole('button', { name: '저장' }).getAttribute('aria-busy')).toBe('true')
    esc()
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    await act(async () => wait.resolve('ok'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("AC-10109.6: '앞으로 모두'를 고르면 scope 'future'이고 알림 글은 앞으로의 반복 일정을 모두 고쳤어요.", async () => {
    onRun.mockResolvedValue('ok')
    open(editState(WEEKLY))
    fireEvent.click(saveButton())
    fireEvent.click(within(alertBox()).getByRole('radio', { name: /^앞으로 모두/ }))
    await act(async () => fireEvent.click(within(alertBox()).getByRole('button', { name: '저장' })))
    expect(onRun).toHaveBeenCalledWith({ kind: 'change', id: 'e1', day: '2026-12-07', scope: 'future', notice: '앞으로의 반복 일정을 모두 고쳤어요.' })
  })

  it('AC-10109.7: 반복 창 저장이 실패하면 창 단추 줄 위에 빨간 글이고 창은 그대로, 다시 누를 수 있다', async () => {
    onRun.mockResolvedValueOnce('offline').mockResolvedValueOnce('ok')
    open(editState(WEEKLY))
    fireEvent.click(saveButton())
    await act(async () => fireEvent.click(within(alertBox()).getByRole('button', { name: '저장' })))
    expect(within(alertBox()).getByRole('alert').textContent).toBe('인터넷 연결이 끊겨 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.')
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(within(alertBox()).getByRole('button', { name: '저장' })))
    expect(onRun).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('AC-10109.7: 저장 실패', () => {
  it.each([
    ['failed', '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
    ['offline', '인터넷 연결이 끊겨 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'],
    ['full', '일정이 너무 많아 더 넣지 못했어요. 지난 일정을 지운 뒤 다시 눌러 주세요.'],
    ['blocked', '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
  ] as const)('AC-10109.7: %s면 단추 줄 위에 그 글이고 칸은 적은 값 그대로, 다시 [저장]할 수 있다', async (kind, text) => {
    onRun.mockResolvedValueOnce(kind).mockResolvedValueOnce('ok')
    open(addState())
    type(titleBox(), '보건소 서류 내기')
    await act(async () => fireEvent.click(saveButton()))
    const alert = within(drawer()).getByRole('alert')
    expect(alert.textContent).toBe(text)
    expect(before(alert, button('취소'))).toBe(true)
    expect(titleBox().value).toBe('보건소 서류 내기')
    expect(titleBox().disabled).toBe(false)
    expect(saveButton().textContent).toBe('저장')
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(saveButton()))
    expect(onRun).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-10109.7: onRun이 던지면 저장하지 못했어요 글이다', async () => {
    onRun.mockRejectedValue(new Error('x'))
    open(addState())
    type(titleBox(), '보건소 서류 내기')
    await act(async () => fireEvent.click(saveButton()))
    expect(within(drawer()).getByRole('alert').textContent).toBe('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.')
  })
})

describe('AC-10109.8: 칸 닫기', () => {
  it.each([
    ['[취소]', () => fireEvent.click(button('취소'))],
    ['[닫기]', () => fireEvent.click(button('닫기'))],
    ['뒤 흐림 누름', () => fireEvent.click(document.querySelector('[data-scrim="drawer"]')!)],
    ['Esc', esc],
  ])('AC-10109.8: %s면 닫힌다', (_, act) => {
    open(addState())
    act()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onRun).not.toHaveBeenCalled()
  })

  it('AC-10109.8: 보기 칸도 [닫기]·Esc로 닫힌다', () => {
    open({ kind: 'detail', occ: WEEKLY })
    esc()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-10109.8: 확인 창이 떠 있을 때 Esc·창 뒤 흐림·창 [취소]는 확인 창만 닫는다', () => {
    open(editState(WEEKLY))
    fireEvent.click(saveButton())
    esc()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(drawer()).toBeTruthy()
    fireEvent.click(saveButton())
    fireEvent.click(document.querySelector('[data-scrim="dialog"]')!)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    fireEvent.click(saveButton())
    fireEvent.click(within(alertBox()).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(drawer()).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    expect(onRun).not.toHaveBeenCalled()
  })
})

describe('AC-10110.2: 반복 아닌 일정 지우기', () => {
  it("AC-10110.2: [지우기]는 지우기 확인 창(초점 [취소])을 열고 창 [지우기]는 onRun({ kind: 'delete', id })이며 되면 칸·창이 닫힌다", async () => {
    const wait = deferred<RunResult>()
    onRun.mockReturnValue(wait.promise)
    open({ kind: 'detail', occ: MEETING })
    fireEvent.click(button('지우기'))
    const dialog = screen.getByRole('alertdialog', { name: "'의료기기 업체 미팅' 일정을 지울까요?" })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '취소' }))
    expect(onRun).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: '지우기' }))
    expect(onRun).toHaveBeenCalledWith({ kind: 'delete', id: 'e8', notice: '일정을 지웠어요.' })
    expect(within(alertBox()).getByRole('button', { name: '지우기' }).getAttribute('aria-busy')).toBe('true')
    esc()
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    await act(async () => wait.resolve('ok'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('AC-10110.2: 지우기 실패면 창 단추 위에 빨간 글이고 창·칸은 그대로다', async () => {
    onRun.mockResolvedValue('offline')
    open({ kind: 'detail', occ: MEETING })
    fireEvent.click(button('지우기'))
    await act(async () => fireEvent.click(within(alertBox()).getByRole('button', { name: '지우기' })))
    expect(within(alertBox()).getByRole('alert').textContent).toBe('인터넷 연결이 끊겨 지우지 못했어요. 연결을 확인하고 다시 눌러 주세요.')
    expect(onClose).not.toHaveBeenCalled()
    esc()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('dialog', { name: '일정' })).toBeTruthy()
  })
})

describe('AC-10110.3: 반복 일정 지우기', () => {
  it("AC-10110.3: [지우기]는 반복 확인 창(지울 때 글)을 열고 창 [지우기]는 고른 범위로 onRun({ kind: 'change' })이다", async () => {
    onRun.mockResolvedValue('ok')
    open({ kind: 'detail', occ: WEEKLY })
    fireEvent.click(button('지우기'))
    const dialog = screen.getByRole('alertdialog', { name: '반복 일정을 어디까지 지울까요?' })
    expect(within(dialog).getByText('12월 7일 (월) 하나만 지워요. 다른 날은 그대로예요.')).toBeTruthy()
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: '지우기' })))
    expect(onRun).toHaveBeenCalledWith({ kind: 'change', id: 'e1', day: '2026-12-07', scope: 'one', notice: '이 일정만 지웠어요.' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("AC-10110.3: '앞으로 모두'면 scope 'future'이고 알림 글은 앞으로의 반복 일정을 모두 지웠어요.", async () => {
    onRun.mockResolvedValue('ok')
    open({ kind: 'detail', occ: WEEKLY })
    fireEvent.click(button('지우기'))
    fireEvent.click(within(alertBox()).getByRole('radio', { name: /^앞으로 모두/ }))
    await act(async () => fireEvent.click(within(alertBox()).getByRole('button', { name: '지우기' })))
    expect(onRun).toHaveBeenCalledWith({ kind: 'change', id: 'e1', day: '2026-12-07', scope: 'future', notice: '앞으로의 반복 일정을 모두 지웠어요.' })
  })
})

// 닫으면 연 곳으로 초점(design.md 6절 EventDrawer '닫히면 연 곳으로 초점'). 칸 안 제목 칸·[고치기]가 먼저 초점을 가져가도
// 연 곳은 칸을 열기 전에 초점이 있던 단추다 — 화면처럼 칸 밖 단추로 연다
function OpenerHarness({ initial }: { initial: EventDrawerState }) {
  const [state, setState] = useState<EventDrawerState | null>(null)
  return (
    <>
      <button type="button" onClick={() => setState(initial)}>
        여는 단추
      </button>
      {state === null ? null : (
        <EventDrawer
          state={state}
          onDraftChange={(draft) => setState((prev) => (prev && prev.kind !== 'detail' ? { ...prev, draft } : prev))}
          onEdit={(occ: Occurrence) => setState({ kind: 'edit', draft: draftOf(occ), occ })}
          onClose={() => {
            onClose()
            setState(null)
          }}
          onRun={onRun}
        />
      )}
    </>
  )
}

function openFrom(initial: EventDrawerState) {
  render(<OpenerHarness initial={initial} />)
  const opener = screen.getByRole('button', { name: '여는 단추' })
  opener.focus()
  fireEvent.click(opener)
  return opener
}

describe('AC-10109.8·AC-10110.1: 칸이 닫히면 연 곳으로 초점', () => {
  it.each([
    ['[취소]', () => fireEvent.click(button('취소'))],
    ['[닫기]', () => fireEvent.click(button('닫기'))],
    ['뒤 흐림 누름', () => fireEvent.click(document.querySelector('[data-scrim="drawer"]')!)],
    ['Esc', esc],
  ])('AC-10109.8: 추가 칸을 %s로 닫으면 초점이 연 단추로 돌아간다(열 때는 제목 칸)', (_, close) => {
    const opener = openFrom(addState())
    expect(document.activeElement).toBe(titleBox())
    close()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('AC-10109.5·AC-10109.8: 추가 칸 저장이 되어 닫혀도 초점이 연 단추로 돌아간다', async () => {
    onRun.mockResolvedValue('ok')
    const opener = openFrom(addState())
    type(titleBox(), '업체 미팅')
    await act(async () => fireEvent.click(saveButton()))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it.each([
    ['[닫기]', () => fireEvent.click(button('닫기'))],
    ['Esc', esc],
  ])('AC-10110.1·AC-10109.8: 보기 칸을 %s로 닫으면 초점이 연 단추로 돌아간다(열 때는 [고치기])', (_, close) => {
    const opener = openFrom({ kind: 'detail', occ: MEETING })
    expect(document.activeElement).toBe(button('고치기'))
    close()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('AC-10110.1·AC-10109.8: 보기 칸 → [고치기] → 고치기 칸 [취소]로 닫아도 처음 연 단추로 돌아간다', () => {
    const opener = openFrom({ kind: 'detail', occ: MEETING })
    fireEvent.click(button('고치기'))
    expect(document.activeElement).toBe(titleBox())
    fireEvent.click(button('취소'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('AC-10109.6·AC-10110.2: 확인 창에서 [저장]·[지우기]가 되어 칸·창이 함께 닫혀도 연 단추로 돌아간다', async () => {
    onRun.mockResolvedValue('ok')
    const opener = openFrom(editState(WEEKLY))
    fireEvent.click(saveButton())
    await act(async () => fireEvent.click(within(alertBox()).getByRole('button', { name: '저장' })))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
    cleanup()

    const again = openFrom({ kind: 'detail', occ: MEETING })
    fireEvent.click(button('지우기'))
    await act(async () => fireEvent.click(within(alertBox()).getByRole('button', { name: '지우기' })))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(again)
  })
})
