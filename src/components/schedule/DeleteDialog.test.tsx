// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { eventById, occOf } from '@/lib/schedule/schedule.test.data'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import type { Occurrence } from '@/types/schedule'
import { DeleteDialog } from './DeleteDialog'

// 지우기 확인 창(반복 아닌 일정) (spec schedule REQ-10110 AC-10110.2, design.md 6절 DeleteDialog, 승인 시안 ?s=delete: alertdialog 폭 400).
// 일정은 시험 자료의 지어낸 '의료기기 업체 미팅'·'직원 연말정산 서류 받기'다

const onConfirm = vi.fn()
const onCancel = vi.fn()

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const MEETING = occOf(eventById('e8'))
type Opts = { occ?: Occurrence; busy?: boolean; error?: ScheduleErrorKind | null }
const open = ({ occ = MEETING, busy = false, error = null }: Opts = {}) =>
  render(<DeleteDialog occ={occ} busy={busy} error={error} onConfirm={onConfirm} onCancel={onCancel} />)
const box = () => screen.getByRole('alertdialog')
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

describe('AC-10110.2: 지우기 확인 창', () => {
  it("AC-10110.2: h2 ''{제목}' 일정을 지울까요?' · 날짜 시각 · '지우면 되돌릴 수 없어요.' · [취소] [지우기](빨간 글자), 초점은 [취소]", () => {
    open()
    const dialog = screen.getByRole('alertdialog', { name: "'의료기기 업체 미팅' 일정을 지울까요?" })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(classes(dialog)).toContain('w-100')
    expect(within(dialog).getByText('12월 8일 (화) 15:00 – 16:00')).toBeTruthy()
    const note = within(dialog).getByText('지우면 되돌릴 수 없어요.')
    expect(classes(note)).toEqual(expect.arrayContaining(['text-small', 'text-muted']))
    const buttons = within(dialog).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['취소', '지우기'])
    expect(classes(buttons[1]!)).toContain('text-negative')
    expect(document.activeElement).toBe(buttons[0])
  })

  it("AC-10110.2: 하루 종일 여러 날이면 '{날짜 범위} · 하루 종일'이다", () => {
    open({ occ: occOf(eventById('e5')) })
    expect(within(box()).getByText('12월 7일 (월) ~ 9일 (수) · 하루 종일')).toBeTruthy()
  })

  it('AC-10110.2: [지우기]는 onConfirm, [취소]·뒤 흐림 누름·Esc는 onCancel이다', () => {
    open()
    fireEvent.click(within(box()).getByRole('button', { name: '지우기' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    fireEvent.click(within(box()).getByRole('button', { name: '취소' }))
    fireEvent.click(document.querySelector('[data-scrim="dialog"]')!)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(3)
  })

  it('AC-10110.2: 바쁠 때는 [취소]가 잠기고 [지우기]는 aria-busy이며, Esc·뒤 흐림·다시 누름에 아무것도 하지 않는다', () => {
    open({ busy: true })
    expect((within(box()).getByRole('button', { name: '취소' }) as HTMLButtonElement).disabled).toBe(true)
    const del = within(box()).getByRole('button', { name: '지우기' })
    expect(del.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(del)
    fireEvent.click(document.querySelector('[data-scrim="dialog"]')!)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it.each([
    ['failed', '지우지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
    ['offline', '인터넷 연결이 끊겨 지우지 못했어요. 연결을 확인하고 다시 눌러 주세요.'],
  ] as const)('AC-10110.2: 실패 %s면 창 단추 줄 위에 빨간 글이다', (kind, text) => {
    open({ error: kind })
    const alert = within(box()).getByRole('alert')
    expect(alert.textContent).toBe(text)
    expect(classes(alert)).toContain('text-negative')
    expect(before(within(box()).getByText('지우면 되돌릴 수 없어요.'), alert)).toBe(true)
    expect(before(alert, within(box()).getByRole('button', { name: '취소' }))).toBe(true)
  })

  it('AC-10110.2: 실패가 없으면 빨간 글이 없다', () => {
    open()
    expect(within(box()).queryByRole('alert')).toBeNull()
  })
})
