// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Announcement } from '@/lib/announce/announce'
import { AnnounceError, AnnounceStopped, saveAnnouncement, type SaveOptions } from '@/lib/storage/announce'
import { before, classes, deferred, KB, MB, N3, phoneClasses, pickFile, XLSX } from './announce.test.data'
import { WriteDialog } from './WriteDialog'

// 새 공지 · 고치기 창 (spec announce REQ-2756 AC-2756.2~AC-2756.7, design.md 6절 WriteDialog, 승인 시안 ?s=write·uploading·too-big·edit).
// 저장 함수(lib/storage/announce의 saveAnnouncement)와 supabaseBrowser는 흉내다. 검사·글자는 진짜 lib/announce를 쓴다. 파일 이름·크기는 지어낸 값이다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ fake: 'client' }) }))
vi.mock('@/lib/storage/announce', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/announce')>()),
  saveAnnouncement: vi.fn(),
}))

const onSaved = vi.fn()
const onClose = vi.fn()
const onStopped = vi.fn()

beforeEach(() => {
  vi.mocked(saveAnnouncement).mockResolvedValue('n9')
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function open(item: Announcement | null = null) {
  return render(<WriteDialog item={item} onSaved={onSaved} onClose={onClose} onStopped={onStopped} />)
}
const dialog = () => screen.getByRole('dialog')
const titleBox = () => within(dialog()).getByLabelText('제목') as HTMLInputElement
const bodyBox = () => within(dialog()).getByLabelText('내용') as HTMLTextAreaElement
const pinBox = () => within(dialog()).getByRole('checkbox', { name: /맨 위에 고정/ }) as HTMLInputElement
const pickButton = () => within(dialog()).getByRole('button', { name: '파일 고르기' }) as HTMLButtonElement
const sendButton = (name = '올리기') => within(dialog()).getByRole('button', { name }) as HTMLButtonElement
const fill = (title: string, body: string) => {
  fireEvent.change(titleBox(), { target: { value: title } })
  fireEvent.change(bodyBox(), { target: { value: body } })
}

describe('AC-2756.2: 창 모양 · 글자 수 · 닫힘', () => {
  it('AC-2756.2: 새 공지 창은 제목 · 내용 · 파일 붙이기 · 맨 위에 고정 · [취소] [올리기] 차례이고 초점은 제목 칸이다', () => {
    const { container } = open()
    const box = dialog()
    expect(box.getAttribute('aria-modal')).toBe('true')
    expect(within(box).getByRole('heading', { level: 2 }).textContent).toBe('새 공지')
    expect(screen.getByRole('dialog', { name: '새 공지' })).toBe(box)
    expect(document.activeElement).toBe(titleBox())
    expect(titleBox().getAttribute('maxlength')).toBe('80')
    expect(titleBox().getAttribute('placeholder')).toBe('예) 도우미 새 판 설치 부탁드려요')
    expect(bodyBox().getAttribute('maxlength')).toBe('5000')
    expect(bodyBox().getAttribute('placeholder')).toBe('원장님께 알릴 내용을 적어 주세요. 줄바꿈은 그대로 보이고, 인터넷 주소는 눌러 열 수 있게 돼요.')
    expect(within(box).getByText('0 / 80')).toBeTruthy()
    expect(within(box).getByText('0 / 5,000')).toBeTruthy()
    expect(within(box).getByText('파일 붙이기')).toBeTruthy()
    expect(within(box).getByText('선택')).toBeTruthy()
    expect(within(box).getByText('0 / 5개')).toBeTruthy()
    expect(within(box).getByText('어떤 파일이든 돼요. 5개까지, 한 파일에 50MB까지.')).toBeTruthy()
    expect(pickButton().querySelector('svg')).not.toBeNull()
    expect(pinBox().checked).toBe(false)
    expect(within(box).getByText('목록 맨 위에 늘 보여요.')).toBeTruthy()
    const buttons = within(box).getAllByRole('button').map((b) => b.textContent)
    expect(buttons.slice(-2)).toEqual(['취소', '올리기'])
    expect(sendButton().querySelector('svg')).not.toBeNull()
    expect(before(titleBox(), bodyBox()) && before(bodyBox(), pickButton()) && before(pickButton(), pinBox()) && before(pinBox(), sendButton())).toBe(true)
    // 숨은 파일 칸은 형식 제한이 없고 한 번에 하나다
    const input = container.ownerDocument.querySelector('input[type="file"]') as HTMLInputElement
    expect(input.hasAttribute('accept')).toBe(false)
    expect(input.multiple).toBe(false)
    expect(classes(box)).toContain('w-160')
    expect(phoneClasses(document.body)).toEqual([])
  })

  it('AC-2756.2: 글자 수는 적는 대로 바로 바뀐다(내용은 천 단위 쉼표)', () => {
    open()
    fireEvent.change(titleBox(), { target: { value: '1월 비트 새 판 바꾸기 안내' } })
    expect(within(dialog()).getByText('16 / 80')).toBeTruthy()
    fireEvent.change(bodyBox(), { target: { value: '가'.repeat(1234) } })
    expect(within(dialog()).getByText('1,234 / 5,000')).toBeTruthy()
  })

  it('AC-2756.2: 바깥 누름·Esc로는 닫히지 않고 [취소]로만 닫힌다', () => {
    const { container } = open()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.keyDown(dialog(), { key: 'Escape' })
    fireEvent.click(container.ownerDocument.querySelector('[data-scrim]')!)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(within(dialog()).getByRole('button', { name: '취소' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-2756.2: 고치기 창은 "공지 고치기"이고 제목·내용·붙은 파일·고정이 채워져 있으며 단추는 [저장]이다', () => {
    open({ ...N3, pinned: true })
    expect(screen.getByRole('dialog', { name: '공지 고치기' })).toBeTruthy()
    expect(titleBox().value).toBe(N3.title)
    expect(bodyBox().value).toBe(N3.body)
    expect(pinBox().checked).toBe(true)
    expect(within(dialog()).getByText(`${N3.title.length} / 80`)).toBeTruthy()
    expect(within(dialog()).getByText('1 / 5개')).toBeTruthy()
    const row = within(dialog()).getByText(XLSX.name).closest('li')!
    expect(row.textContent).toContain('38KB')
    expect(within(row).getByRole('button', { name: `${XLSX.name} 빼기` })).toBeTruthy()
    expect(sendButton('저장').querySelector('svg')).toBeNull()
    expect(document.activeElement).toBe(titleBox())
  })
})

describe('AC-2756.3: 파일 고르기', () => {
  it('AC-2756.3: 50MB 넘는 파일은 붙이지 않고 그 파일 이름·크기를 단 E-ANNOUNCE-FILE-SIZE 카드이고, 다른 파일을 고르면 카드가 사라지고 붙는다', () => {
    open()
    pickFile('비트_새판_바꾸는_순서.pdf', Math.round(2.1 * MB))
    pickFile('비트_사진_모음.zip', Math.round(63.4 * MB))
    const card = within(dialog()).getByRole('alert')
    expect(card.textContent).toContain('비트_사진_모음.zip 파일이 너무 커요(63.4MB). 붙이지 않았어요.')
    expect(card.textContent).toContain('한 파일에 50MB까지 붙일 수 있어요. 나눠서 압축하거나 더 작은 파일을 골라 주세요.')
    expect(card.textContent).toContain('오류 번호 E-ANNOUNCE-FILE-SIZE')
    expect(within(dialog()).queryByText('비트_사진_모음.zip')).toBeNull()
    expect(within(dialog()).getByText('1 / 5개')).toBeTruthy()
    // 붙인 파일 줄 아래, 고정 체크 칸 위
    expect(before(within(dialog()).getByText('비트_새판_바꾸는_순서.pdf'), card) && before(card, pinBox())).toBe(true)
    pickFile('바꾼_뒤_확인표.xlsx', 24 * KB)
    expect(within(dialog()).queryByRole('alert')).toBeNull()
    const row = within(dialog()).getByText('바꾼_뒤_확인표.xlsx').closest('li')!
    expect(row.textContent).toBe('바꾼_뒤_확인표.xlsx24KB')
    expect(within(dialog()).getByText('2 / 5개')).toBeTruthy()
  })

  it('AC-2756.3: 다섯을 붙이면 [파일 고르기]가 잠기고 다섯 글이 보이며, X로 빼면 다시 열린다', () => {
    open()
    for (let i = 1; i <= 5; i += 1) pickFile(`파일_${i}.pdf`, 100 * KB)
    expect(within(dialog()).getByText('5 / 5개')).toBeTruthy()
    expect(pickButton().disabled).toBe(true)
    expect(within(dialog()).getByText('5개를 다 붙였어요. 더 붙이려면 하나를 빼 주세요.')).toBeTruthy()
    expect(within(dialog()).queryByText('어떤 파일이든 돼요. 5개까지, 한 파일에 50MB까지.')).toBeNull()
    fireEvent.click(within(dialog()).getByRole('button', { name: '파일_3.pdf 빼기' }))
    expect(within(dialog()).queryByText('파일_3.pdf')).toBeNull()
    expect(within(dialog()).getByText('4 / 5개')).toBeTruthy()
    expect(pickButton().disabled).toBe(false)
  })
})

describe('AC-2756.4: 빈 칸 오류', () => {
  it('AC-2756.4: 제목·내용이 빈칸뿐이면 보내지 않고 칸 아래 두 오류 · aria-invalid · 초점은 제목 칸이다', () => {
    open()
    fill('   ', '\n  ')
    bodyBox().focus()
    fireEvent.click(sendButton())
    expect(saveAnnouncement).not.toHaveBeenCalled()
    expect(within(dialog()).getByText('제목을 적어 주세요.')).toBeTruthy()
    expect(within(dialog()).getByText('내용을 적어 주세요.')).toBeTruthy()
    expect(titleBox().getAttribute('aria-invalid')).toBe('true')
    expect(bodyBox().getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(titleBox())
    expect(before(titleBox(), within(dialog()).getByText('제목을 적어 주세요.'))).toBe(true)
  })

  it('AC-2756.4: 내용만 비면 초점은 내용 칸이고 제목 칸은 오류가 아니다', () => {
    open()
    fill('점검 안내', '')
    fireEvent.click(sendButton())
    expect(saveAnnouncement).not.toHaveBeenCalled()
    expect(within(dialog()).queryByText('제목을 적어 주세요.')).toBeNull()
    expect(titleBox().getAttribute('aria-invalid')).toBeNull()
    expect(bodyBox().getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(bodyBox())
  })
})

describe('AC-2756.5: 올리는 중', () => {
  it('AC-2756.5: 진행 글·MB·막대가 보이고 칸이 잠기며 단추가 "올리는 중…"(aria-busy)이고, 고른 값으로 저장 함수를 부른다', async () => {
    const wait = deferred<string>()
    vi.mocked(saveAnnouncement).mockReturnValue(wait.promise)
    open()
    fill('1월 비트 새 판 바꾸기 안내', '1월 5일 (화)부터 비트 새 판으로 바꿔요.')
    const a = pickFile('비트_새판_바꾸는_순서.pdf', 25 * MB)
    const b = pickFile('바꾼_뒤_확인표.xlsx', 25 * MB)
    fireEvent.click(pinBox())
    fireEvent.click(sendButton())
    expect(saveAnnouncement).toHaveBeenCalledTimes(1)
    const [draft, options] = vi.mocked(saveAnnouncement).mock.calls[0]!
    expect(draft).toEqual({ id: null, title: '1월 비트 새 판 바꾸기 안내', body: '1월 5일 (화)부터 비트 새 판으로 바꿔요.', pinned: true, keep: [], drop: [], add: [a, b] })
    const progress = within(dialog()).getByRole('status')
    expect(progress.textContent).toContain('올리는 중… 0%')
    act(() => (options as SaveOptions).onProgress!(31 * MB, 50 * MB))
    expect(progress.textContent).toContain('올리는 중… 62%')
    expect(progress.textContent).toContain('31.0MB / 50.0MB')
    expect(progress.textContent).toContain('다 올라갈 때까지 이 창을 열어 두세요.')
    expect((progress.querySelector('[data-bar]') as HTMLElement).style.width).toBe('62%')
    expect(titleBox().disabled).toBe(true)
    expect(bodyBox().disabled).toBe(true)
    expect(pinBox().disabled).toBe(true)
    expect(pickButton().disabled).toBe(true)
    expect((within(dialog()).getByRole('button', { name: '비트_새판_바꾸는_순서.pdf 빼기' }) as HTMLButtonElement).disabled).toBe(true)
    const busy = within(dialog()).getByRole('button', { name: '올리는 중…' })
    expect(busy.getAttribute('aria-busy')).toBe('true')
    // 단추 줄 위
    expect(before(progress, busy)).toBe(true)
    fireEvent.click(busy)
    expect(saveAnnouncement).toHaveBeenCalledTimes(1)
    await act(async () => wait.resolve('n9'))
    expect(onSaved).toHaveBeenCalledWith('n9')
  })

  it('AC-2756.5: [취소]는 올리기를 멈추고(signal) 창에 적은 값 그대로 onStopped이며 닫지 않는다', async () => {
    vi.mocked(saveAnnouncement).mockImplementation(
      (_draft, options) => new Promise((_, reject) => options?.signal?.addEventListener('abort', () => reject(new AnnounceStopped()))),
    )
    open()
    fill('1월 비트 새 판 바꾸기 안내', '바꾸는 날 아침 진료 전에 10분쯤 걸려요.')
    pickFile('화면_사진.png', Math.round(1.4 * MB))
    fireEvent.click(sendButton())
    const signal = vi.mocked(saveAnnouncement).mock.calls[0]![1]!.signal!
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: '취소' })))
    expect(signal.aborted).toBe(true)
    expect(onStopped).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(within(dialog()).queryByRole('status')).toBeNull()
    expect(titleBox().value).toBe('1월 비트 새 판 바꾸기 안내')
    expect(titleBox().disabled).toBe(false)
    expect(within(dialog()).getByText('화면_사진.png')).toBeTruthy()
    expect(sendButton().getAttribute('aria-busy')).toBeNull()
  })

  it('AC-2756.5: 고치기는 "저장하는 중… {pct}%" · 단추 "저장하는 중…"이고, 새 파일이 없으면 MB 글이 없다 · 뺀 파일은 drop, 더한 파일은 add다', async () => {
    const wait = deferred<string>()
    vi.mocked(saveAnnouncement).mockReturnValue(wait.promise)
    open(N3)
    fireEvent.click(within(dialog()).getByRole('button', { name: `${XLSX.name} 빼기` }))
    fireEvent.click(sendButton('저장'))
    expect(vi.mocked(saveAnnouncement).mock.calls[0]![0]).toEqual({ id: 'n3', title: N3.title, body: N3.body, pinned: false, keep: [], drop: [XLSX], add: [] })
    const progress = within(dialog()).getByRole('status')
    expect(progress.textContent).toBe('저장하는 중… 0%다 올라갈 때까지 이 창을 열어 두세요.')
    expect(within(dialog()).getByRole('button', { name: '저장하는 중…' }).getAttribute('aria-busy')).toBe('true')
    await act(async () => wait.resolve('n3'))
    expect(onSaved).toHaveBeenCalledWith('n3')
  })

  it('AC-2756.5: 고치기에서 남긴 파일은 keep, 새로 고른 파일은 add다', () => {
    open(N3)
    const added = pickFile('바꾼_뒤_확인표.xlsx', 24 * KB)
    fireEvent.click(sendButton('저장'))
    expect(vi.mocked(saveAnnouncement).mock.calls[0]![0]).toEqual(expect.objectContaining({ id: 'n3', keep: [XLSX], drop: [], add: [added] }))
  })
})

describe('AC-2756.7: 저장 실패', () => {
  it.each([
    ['E-ANNOUNCE-SAVE-FAILED', '공지를 저장하지 못했어요.'],
    ['E-ANNOUNCE-FILE-COUNT', '파일은 5개까지 붙일 수 있어요.'],
  ] as const)('AC-2756.7: %s면 단추 줄 위에 그 번호 카드이고 칸은 적은 값 그대로다', async (code, what) => {
    vi.mocked(saveAnnouncement).mockRejectedValue(new AnnounceError(code))
    open()
    fill('점검 안내', '밤 10시부터 손봐요.')
    pickFile('설치_영상.mp4', Math.round(38.5 * MB))
    fireEvent.click(sendButton())
    const card = await within(dialog()).findByRole('alert')
    expect(card.textContent).toContain(what)
    expect(card.textContent).toContain(`오류 번호 ${code}`)
    expect(before(pinBox(), card) && before(card, sendButton())).toBe(true)
    expect(titleBox().value).toBe('점검 안내')
    expect(bodyBox().value).toBe('밤 10시부터 손봐요.')
    expect(within(dialog()).getByText('설치_영상.mp4')).toBeTruthy()
    expect(titleBox().disabled).toBe(false)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-2756.7: 올리는 중 413(FILE-SIZE)이면 그 파일 이름·크기를 채운 카드다', async () => {
    vi.mocked(saveAnnouncement).mockRejectedValue(new AnnounceError('E-ANNOUNCE-FILE-SIZE', { file: '설치_영상.mp4', size: '38.5MB' }))
    open()
    fill('점검 안내', '밤 10시부터 손봐요.')
    pickFile('설치_영상.mp4', Math.round(38.5 * MB))
    fireEvent.click(sendButton())
    const card = await within(dialog()).findByRole('alert')
    expect(card.textContent).toContain('설치_영상.mp4 파일이 너무 커요(38.5MB). 붙이지 않았어요.')
    expect(before(card, sendButton())).toBe(true)
  })

  it('AC-2756.7: 모르는 실패는 E-ANNOUNCE-SAVE-FAILED 카드이고, 다시 [올리기]하면 카드가 사라진다', async () => {
    vi.mocked(saveAnnouncement).mockRejectedValueOnce(new Error('boom'))
    open()
    fill('점검 안내', '밤 10시부터 손봐요.')
    fireEvent.click(sendButton())
    expect((await within(dialog()).findByRole('alert')).textContent).toContain('오류 번호 E-ANNOUNCE-SAVE-FAILED')
    expect(within(dialog()).queryByText('boom')).toBeNull()
    fireEvent.click(sendButton())
    expect(within(dialog()).queryByRole('alert')).toBeNull()
    await act(async () => {})
    expect(onSaved).toHaveBeenCalledWith('n9')
  })
})
