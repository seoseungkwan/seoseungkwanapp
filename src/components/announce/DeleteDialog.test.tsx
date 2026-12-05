// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AnnounceError, deleteAnnouncement } from '@/lib/storage/announce'
import { before, classes, deferred, N1, N2, N3 } from './announce.test.data'
import { DeleteDialog } from './DeleteDialog'

// 지우기 확인 창 (spec announce REQ-2756 AC-2756.8, design.md 6절 DeleteDialog, 승인 시안 ?s=delete: alertdialog 폭 400).
// 저장 함수(deleteAnnouncement)와 supabaseBrowser는 흉내다. 글은 지어낸 값이다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ fake: 'client' }) }))
vi.mock('@/lib/storage/announce', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/announce')>()),
  deleteAnnouncement: vi.fn(),
}))

const onDone = vi.fn()
const onClose = vi.fn()

beforeEach(() => {
  vi.mocked(deleteAnnouncement).mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const open = (item = N3) => render(<DeleteDialog item={item} onDone={onDone} onClose={onClose} />)
const box = () => screen.getByRole('alertdialog')

describe('AC-2756.8: 지우기 확인 창', () => {
  it("AC-2756.8: '{제목}' 공지를 지울까요? · 사라짐 + 붙은 파일 {n}개 · 되돌릴 수 없음 · [취소] [지우기](빨간 글자)이고 초점은 [취소]다", () => {
    open()
    const dialog = screen.getByRole('alertdialog', { name: "'연말 청구 마감 일정 안내' 공지를 지울까요?" })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(classes(dialog)).toContain('w-100')
    expect(within(dialog).getByText('모든 의원의 공지사항에서 사라져요. 붙은 파일 1개도 함께 지워져요.')).toBeTruthy()
    const note = within(dialog).getByText('지우면 되돌릴 수 없어요.')
    expect(classes(note)).toEqual(expect.arrayContaining(['text-small', 'text-muted']))
    const buttons = within(dialog).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['취소', '지우기'])
    expect(classes(buttons[1]!)).toContain('text-negative')
    expect(document.activeElement).toBe(buttons[0])
  })

  it('AC-2756.8: 파일 없는 글은 파일 문장이 없고, 파일 둘이면 "붙은 파일 2개도"다', () => {
    open(N2)
    expect(within(box()).getByText('모든 의원의 공지사항에서 사라져요.')).toBeTruthy()
    cleanup()
    open(N1)
    expect(within(box()).getByText('모든 의원의 공지사항에서 사라져요. 붙은 파일 2개도 함께 지워져요.')).toBeTruthy()
  })

  it('AC-2756.8: [취소]·바깥 누름·Esc는 지우지 않고 닫는다', () => {
    const { container } = open()
    fireEvent.click(within(box()).getByRole('button', { name: '취소' }))
    fireEvent.click(container.ownerDocument.querySelector('[data-scrim]')!)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(3)
    expect(deleteAnnouncement).not.toHaveBeenCalled()
  })

  it('AC-2756.8: [지우기]는 그 글로 deleteAnnouncement를 한 번 부르고(기다리는 동안 다시 눌러도 한 번), 되면 onDone이다', async () => {
    const wait = deferred<void>()
    vi.mocked(deleteAnnouncement).mockReturnValue(wait.promise)
    open()
    const del = within(box()).getByRole('button', { name: '지우기' })
    fireEvent.click(del)
    fireEvent.click(del)
    expect(deleteAnnouncement).toHaveBeenCalledTimes(1)
    expect(deleteAnnouncement).toHaveBeenCalledWith(N3)
    expect(del.getAttribute('aria-busy')).toBe('true')
    // 지우는 동안은 닫히지 않는다
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => wait.resolve())
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('AC-2756.8: 실패면 창 그대로 단추 줄 위에 E-ANNOUNCE-DELETE-FAILED 카드다', async () => {
    vi.mocked(deleteAnnouncement).mockRejectedValue(new AnnounceError('E-ANNOUNCE-DELETE-FAILED'))
    open()
    fireEvent.click(within(box()).getByRole('button', { name: '지우기' }))
    const card = await within(box()).findByRole('alert')
    expect(card.textContent).toContain('공지를 지우지 못했어요.')
    expect(card.textContent).toContain('오류 번호 E-ANNOUNCE-DELETE-FAILED')
    expect(before(within(box()).getByText('지우면 되돌릴 수 없어요.'), card)).toBe(true)
    expect(before(card, within(box()).getByRole('button', { name: '취소' }))).toBe(true)
    expect(onDone).not.toHaveBeenCalled()
    expect(within(box()).getByRole('button', { name: '지우기' }).getAttribute('aria-busy')).toBeNull()
  })
})
