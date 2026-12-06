// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ev, eventById, occOf } from '@/lib/schedule/schedule.test.data'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import type { Occurrence } from '@/types/schedule'
import { RepeatDialog } from './RepeatDialog'

// 반복 일정 확인 창 (spec schedule REQ-10109 AC-10109.6·REQ-10110 AC-10110.3, design.md 6절 RepeatDialog, 승인 시안 ?s=repeat·repeat-del).
// 일정은 시험 자료의 지어낸 '주간 회의'(매주 월요일)다

const onConfirm = vi.fn()
const onCancel = vi.fn()

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const WEEKLY = occOf(eventById('e1'), '2026-12-07')
type Opts = { occ?: Occurrence; busy?: boolean; error?: ScheduleErrorKind | null }
const open = (act: 'edit' | 'delete', { occ = WEEKLY, busy = false, error = null }: Opts = {}) =>
  render(<RepeatDialog occ={occ} act={act} busy={busy} error={error} onConfirm={onConfirm} onCancel={onCancel} />)
const box = () => screen.getByRole('alertdialog')
const radio = (name: RegExp) => within(box()).getByRole('radio', { name }) as HTMLInputElement
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

describe('AC-10109.6: 반복 일정 고칠 때 창', () => {
  it("AC-10109.6: h2 '반복 일정을 어디까지 바꿀까요?' · ''주간 회의' · 매주 월요일' · 고르기 둘(처음 '이 일정만') · [취소] [저장](주 단추), 초점은 [취소]", () => {
    open('edit')
    const dialog = screen.getByRole('alertdialog', { name: '반복 일정을 어디까지 바꿀까요?' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(classes(dialog)).toContain('w-100')
    expect(within(dialog).getByText("'주간 회의' · 매주 월요일")).toBeTruthy()
    expect(within(dialog).getByRole('radiogroup', { name: '반복 일정을 어디까지 바꿀까요?' })).toBeTruthy()
    expect(within(dialog).getByText('이 일정만')).toBeTruthy()
    expect(within(dialog).getByText('12월 7일 (월) 하나만 바꿔요. 다른 날은 그대로예요.')).toBeTruthy()
    expect(within(dialog).getByText('앞으로 모두')).toBeTruthy()
    expect(within(dialog).getByText('12월 7일 (월)과 그 뒤의 반복 일정을 모두 바꿔요. 지난 일정은 그대로예요.')).toBeTruthy()
    expect(radio(/^이 일정만/).checked).toBe(true)
    expect(radio(/^앞으로 모두/).checked).toBe(false)
    const buttons = within(dialog).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['취소', '저장'])
    expect(classes(buttons[1]!)).toContain('bg-accent')
    expect(document.activeElement).toBe(buttons[0])
  })

  it("AC-10109.6: [저장]은 고른 범위로 onConfirm — 처음은 'one', '앞으로 모두'를 고르면 'future'", () => {
    open('edit')
    fireEvent.click(within(box()).getByRole('button', { name: '저장' }))
    expect(onConfirm).toHaveBeenLastCalledWith('one')
    fireEvent.click(radio(/^앞으로 모두/))
    expect(radio(/^앞으로 모두/).checked).toBe(true)
    fireEvent.click(within(box()).getByRole('button', { name: '저장' }))
    expect(onConfirm).toHaveBeenLastCalledWith('future')
  })
})

describe('AC-10110.3: 반복 일정 지울 때 창', () => {
  it("AC-10110.3: h2 '반복 일정을 어디까지 지울까요?' · 지울 때 글 · [취소] [지우기](빨간 글자)", () => {
    open('delete')
    const dialog = screen.getByRole('alertdialog', { name: '반복 일정을 어디까지 지울까요?' })
    expect(within(dialog).getByText('12월 7일 (월) 하나만 지워요. 다른 날은 그대로예요.')).toBeTruthy()
    expect(within(dialog).getByText('12월 7일 (월)과 그 뒤의 반복 일정을 모두 지워요. 지난 일정은 남아요.')).toBeTruthy()
    const buttons = within(dialog).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['취소', '지우기'])
    expect(classes(buttons[1]!)).toContain('text-negative')
    fireEvent.click(radio(/^앞으로 모두/))
    fireEvent.click(buttons[1]!)
    expect(onConfirm).toHaveBeenCalledWith('future')
  })

  it("AC-10110.3: '앞으로 모두' 글은 화·수·토면 '와', 월·목·금·일이면 '과'다", () => {
    const tue = occOf(ev('w1', '택배 정리', '2026-12-08', null, '09:00', '09:30', 'week', 'sage', ''))
    open('delete', { occ: tue })
    expect(within(box()).getByText('12월 8일 (화)와 그 뒤의 반복 일정을 모두 지워요. 지난 일정은 남아요.')).toBeTruthy()
    cleanup()
    const sun = occOf(ev('w2', '주간 정리', '2026-12-13', null, null, null, 'week', 'sage', ''))
    open('edit', { occ: sun })
    expect(within(box()).getByText('12월 13일 (일)과 그 뒤의 반복 일정을 모두 바꿔요. 지난 일정은 그대로예요.')).toBeTruthy()
    expect(within(box()).getByText("'주간 정리' · 매주 일요일")).toBeTruthy()
  })
})

describe('AC-10109.8: 닫기·바쁠 때', () => {
  it('AC-10109.8: [취소]·뒤 흐림 누름·Esc는 onCancel이다', () => {
    open('edit')
    fireEvent.click(within(box()).getByRole('button', { name: '취소' }))
    fireEvent.click(document.querySelector('[data-scrim="dialog"]')!)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(3)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('AC-10109.8: 바쁠 때는 고르기·[취소]가 잠기고 [저장]은 aria-busy이며, Esc·뒤 흐림·다시 누름에 아무것도 하지 않는다', () => {
    open('edit', { busy: true })
    expect(radio(/^이 일정만/).disabled).toBe(true)
    expect(radio(/^앞으로 모두/).disabled).toBe(true)
    expect((within(box()).getByRole('button', { name: '취소' }) as HTMLButtonElement).disabled).toBe(true)
    const save = within(box()).getByRole('button', { name: '저장' })
    expect(save.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(save)
    fireEvent.click(document.querySelector('[data-scrim="dialog"]')!)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })
})

describe('AC-10109.7·AC-10110.3: 실패 글', () => {
  it.each([
    ['edit', 'failed', '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
    ['edit', 'offline', '인터넷 연결이 끊겨 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'],
    ['edit', 'full', '일정이 너무 많아 더 넣지 못했어요. 지난 일정을 지운 뒤 다시 눌러 주세요.'],
    ['delete', 'failed', '지우지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
    ['delete', 'offline', '인터넷 연결이 끊겨 지우지 못했어요. 연결을 확인하고 다시 눌러 주세요.'],
    ['delete', 'full', '지우지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
  ] as const)('AC-10109.7·AC-10110.3: %s 실패 %s면 창 단추 줄 위에 빨간 글이다', (act, kind, text) => {
    open(act, { error: kind })
    const alert = within(box()).getByRole('alert')
    expect(alert.textContent).toBe(text)
    expect(classes(alert)).toContain('text-negative')
    expect(before(radio(/^앞으로 모두/), alert)).toBe(true)
    expect(before(alert, within(box()).getByRole('button', { name: '취소' }))).toBe(true)
  })

  it('AC-10109.7: 실패가 없으면 빨간 글이 없다', () => {
    open('edit')
    expect(within(box()).queryByRole('alert')).toBeNull()
  })
})

// Tab 가두기: 브라우저는 고르기 묶음(라디오)에서 고른 하나에만 Tab이 멈춘다 — 그래서 창의 맨 앞은 '고른 고르기'다.
// jsdom은 Tab 이동을 흉내 내지 않으므로 창이 keydown을 막고(preventDefault) 초점을 직접 옮겼는지로 본다
describe('AC-10109.6·AC-10110.3: Tab은 창 안에서만', () => {
  it("AC-10109.6: '앞으로 모두'를 고른 채 그 고르기에서 Shift+Tab이면 창 안 마지막 단추로, 마지막 단추에서 Tab이면 고른 고르기로 간다", () => {
    open('edit')
    const future = radio(/^앞으로 모두/)
    fireEvent.click(future)
    expect(future.checked).toBe(true)
    future.focus()
    const save = within(box()).getByRole('button', { name: '저장' })
    expect(fireEvent.keyDown(future, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(save)
    expect(fireEvent.keyDown(save, { key: 'Tab' })).toBe(false)
    expect(document.activeElement).toBe(future)
  })

  it("AC-10110.3: 처음('이 일정만')이면 그 고르기가 맨 앞이고, 가운데 [취소]의 Tab은 막지 않는다(브라우저에 맡김)", () => {
    open('delete')
    const one = radio(/^이 일정만/)
    const cancel = within(box()).getByRole('button', { name: '취소' })
    const remove = within(box()).getByRole('button', { name: '지우기' })
    one.focus()
    expect(fireEvent.keyDown(one, { key: 'Tab', shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(remove)
    expect(fireEvent.keyDown(remove, { key: 'Tab' })).toBe(false)
    expect(document.activeElement).toBe(one)
    cancel.focus()
    expect(fireEvent.keyDown(cancel, { key: 'Tab' })).toBe(true)
    expect(document.activeElement).toBe(cancel)
  })
})
