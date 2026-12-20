// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Announcement } from '@/lib/announce/announce'
import { AnnouncePopup } from './AnnouncePopup'

// 뜨는 창 한 장 (spec announce REQ-2758 AC-2758.1·2·3·5·7, design.md 6절 '켜 둔 동안', 승인 시안 ?s=popup·popup-2·live의 popHtml).
// 칩 '새 공지'·'고정' · '{i} / {전체}' · 제목 · 올린 날 줄 · 내용 칸(공지 내용, 그 칸만 밀림) · 붙은 파일 · 아래 왼쪽 안내 · [다음에 보기] [확인].
// 받기는 저장 함수(lib/storage/announce)를 흉내 낸다. 글·파일 이름·크기·날짜는 모두 지어낸 값이다

const { downloadAnnounceFile } = vi.hoisted(() => ({ downloadAnnounceFile: vi.fn() }))
vi.mock('@/lib/storage/announce', () => ({ downloadAnnounceFile }))

const MB = 1024 * 1024
const KB = 1024

// 시안 BASE n1(고정·파일 둘) · n2(파일 없음) · n3(고침)
const HELPER: Announcement = {
  id: '0b5c6d7e-1111-4a2b-8c3d-000000000001',
  title: '도우미 새 판 설치 부탁드려요',
  body: ['청구 도우미 0.17.1 판이 나왔어요.', '', '자료실에서도 같은 파일을 받을 수 있어요.', 'https://example.com/library', '', '바꾸다 막히면 전화 주세요.'].join('\n'),
  pinned: true,
  createdAt: '2026-12-04T08:50:00Z', // 한국 12월 4일 (금) 17:50
  editedAt: null,
  files: [
    { id: 'f-1', name: 'precheck-helper-0.17.1.zip', path: '0f8fad5b-d9cb-469f-a165-70867728950e', size: Math.round(1.2 * MB) },
    { id: 'f-2', name: '도우미_새판_까는법.pdf', path: '7c9e6679-7425-40de-944b-e07fc1f90ae7', size: 820 * KB },
  ],
  unread: true,
}
const CHECKUP: Announcement = {
  id: '0b5c6d7e-1111-4a2b-8c3d-000000000002',
  title: '12월 8일 밤 웹앱 점검',
  body: '12월 8일 (화) 밤 10시부터 11시 30분까지 웹앱을 손봐요.\n· 수납일지 마감은 밤 10시 전에 해 주세요.',
  pinned: false,
  createdAt: '2026-12-05T00:30:00Z', // 한국 12월 5일 (토) 09:30
  editedAt: null,
  files: [],
  unread: true,
}
const CLOSING: Announcement = {
  id: '0b5c6d7e-1111-4a2b-8c3d-000000000003',
  title: '연말 청구 마감 일정 안내',
  body: '12월 진료분 청구는 1월 9일 (토)까지 보내 주세요.',
  pinned: false,
  createdAt: '2026-12-03T05:10:00Z', // 한국 12월 3일 (목) 14:10
  editedAt: '2026-12-04T00:05:00Z', // 한국 12월 4일 (금) 09:05
  files: [{ id: 'f-3', name: '12월_청구_마감_일정표.xlsx', path: '16fd2706-8baf-433b-82eb-8c7fada847da', size: 38 * KB }],
  unread: true,
}

const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (el: Element, list: string) => expect(classes(el)).toEqual(expect.arrayContaining(list.split(' ')))

type Props = Parameters<typeof AnnouncePopup>[0]
const onOk = vi.fn()
const onLater = vi.fn()
const popup = (props: Partial<Props> = {}) => <AnnouncePopup item={HELPER} index={0} total={2} onOk={onOk} onLater={onLater} {...props} />

const dialog = () => screen.getByRole('dialog')
const okButton = () => within(dialog()).getByRole('button', { name: '확인' })
const laterButton = () => within(dialog()).getByRole('button', { name: '다음에 보기' })

beforeEach(() => {
  onOk.mockReset()
  onLater.mockReset()
  downloadAnnounceFile.mockReset()
  downloadAnnounceFile.mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('AC-2758.1 뜨는 창 — 시안 popHtml 글자·차례', () => {
  it('AC-2758.1: 가운데 창(role="dialog" aria-modal="true" data-announce-popup)이고 이름은 제목(h2)이다', () => {
    render(popup())
    const box = dialog()
    expect(box.getAttribute('aria-modal')).toBe('true')
    expect(box.hasAttribute('data-announce-popup')).toBe(true)
    const title = within(box).getByRole('heading', { level: 2, name: '도우미 새 판 설치 부탁드려요' })
    expect(box.getAttribute('aria-labelledby')).toBe(title.id)
    expect(screen.getByRole('dialog', { name: '도우미 새 판 설치 부탁드려요' })).toBe(box)
  })

  it('AC-2758.1: 위 줄은 칩 "새 공지" · (고정이면) 칩 "고정" · 오른쪽 "1 / 2"(화면 읽기 "공지 2개 가운데 1번째")', () => {
    render(popup())
    const box = dialog()
    const chip = within(box).getByText('새 공지')
    const pin = within(box).getByText('고정')
    expect(chip.parentElement).toBe(pin.parentElement)
    expect(pin.querySelector('svg')).not.toBeNull() // 압정 그림
    const count = within(box).getByText('1 / 2')
    expect(count.getAttribute('aria-hidden')).toBe('true')
    expect(within(box).getByText('공지 2개 가운데 1번째').className).toContain('sr-only')
    expect(chip.parentElement?.textContent).toBe('새 공지고정1 / 2공지 2개 가운데 1번째')
  })

  it('AC-2758.1: 고정이 아니면 "고정" 칩이 없고, 한 글이어도 "1 / 1"이 늘 보인다', () => {
    render(popup({ item: CHECKUP, index: 0, total: 1 }))
    const box = dialog()
    expect(within(box).queryByText('고정')).toBeNull()
    expect(within(box).getByText('1 / 1')).toBeTruthy()
    expect(within(box).getByText('공지 1개 가운데 1번째')).toBeTruthy()
  })

  it('AC-2758.1: 두 번째 글이면 "2 / 2"(화면 읽기 "공지 2개 가운데 2번째")', () => {
    render(popup({ item: CHECKUP, index: 1, total: 2 }))
    expect(within(dialog()).getByText('2 / 2')).toBeTruthy()
    expect(within(dialog()).getByText('공지 2개 가운데 2번째')).toBeTruthy()
  })

  it('AC-2758.1: 제목 아래 올린 날 줄 "{M}월 {D}일 ({요일}) {HH:mm} 올림"(한국 시각), 고쳤으면 "·" 뒤 "… 고침"', () => {
    const { rerender } = render(popup())
    const title = within(dialog()).getByRole('heading', { level: 2 })
    expect(title.nextElementSibling?.textContent).toBe('12월 4일 (금) 17:50 올림')
    rerender(popup({ item: CLOSING }))
    const meta = within(dialog()).getByRole('heading', { level: 2 }).nextElementSibling as HTMLElement
    expect(meta.textContent).toBe('12월 3일 (목) 14:10 올림·12월 4일 (금) 09:05 고침')
    expect(within(meta).getByText('·').getAttribute('aria-hidden')).toBe('true')
  })

  it('AC-2758.1: 내용 칸은 tabIndex 0 · 화면 읽기 "공지 내용"이고 글자 그대로(줄바꿈)·http(s) 주소는 새 창 링크다', () => {
    render(popup())
    const body = within(dialog()).getByLabelText('공지 내용')
    expect(body.getAttribute('tabindex')).toBe('0')
    expect(body.textContent).toBe(HELPER.body)
    const link = within(body).getByRole('link', { name: 'https://example.com/library' })
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('AC-2758.1: 내용 칸만 밀린다(시안 .pop-body: 최소 88px·최대 360px·세로 밀림·1px 테두리·안쪽 12px 16px)', () => {
    render(popup())
    hasAll(within(dialog()).getByLabelText('공지 내용'), 'min-h-22 max-h-90 overflow-y-auto rounded-control border border-line px-4 py-3 whitespace-pre-wrap')
  })

  it('AC-2758.1: 창 모양은 시안 .dlg.pop(폭 600 · 화면 높이 − 64 · 세로 쌓기 사이 16 · 안쪽 24 · 떠 있는 층)이고, 낮은 화면에서는 창이 세로로 밀려 단추 줄이 잘리지 않는다', () => {
    render(popup())
    expect(dialog().className.split(/\s+/)).not.toContain('overflow-clip')
    hasAll(dialog(), 'fixed top-1/2 left-1/2 z-50 -translate-x-1/2 -translate-y-1/2 w-150 max-w-[calc(100%-32px)] max-h-[calc(100vh-64px)] flex flex-col gap-4 overflow-y-auto p-6 rounded-float border border-line-strong bg-surface shadow-float')
    hasAll(within(dialog()).getByRole('heading', { level: 2 }), 'text-title font-semibold text-ink wrap-anywhere')
  })

  it('AC-2758.1: 붙은 파일 칸(화면 읽기 "붙은 파일", 머리 h3 "붙은 파일 2개")에 파일마다 [{이름} 받기]가 있다', () => {
    render(popup())
    const files = within(dialog()).getByRole('region', { name: '붙은 파일' })
    expect(within(files).getByRole('heading', { level: 3 }).textContent).toBe('붙은 파일 2개')
    expect(within(files).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['precheck-helper-0.17.1.zip 받기', '도우미_새판_까는법.pdf 받기'])
  })

  it('AC-2758.1: 파일이 없으면 붙은 파일 칸이 없다(시안 popup-2)', () => {
    render(popup({ item: CHECKUP, index: 1 }))
    expect(within(dialog()).queryByRole('region', { name: '붙은 파일' })).toBeNull()
  })

  it('AC-2758.1: 아래 줄 왼쪽 안내 "[다음에 보기]를 누르면 다음에 웹앱을 켤 때 다시 떠요." · 오른쪽 [다음에 보기] [확인](주 단추)', () => {
    render(popup())
    const help = within(dialog()).getByText('[다음에 보기]를 누르면 다음에 웹앱을 켤 때 다시 떠요.')
    const row = help.parentElement as HTMLElement
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['다음에 보기', '확인'])
    expect(row).toBe(dialog().lastElementChild)
    hasAll(okButton(), 'bg-action text-on-action h-9')
    hasAll(laterButton(), 'border-line-strong bg-field text-ink h-9')
    for (const b of [okButton(), laterButton()]) {
      expect(b.getAttribute('type')).toBe('button')
      expect(classes(b).filter((c) => c.startsWith('max-md:'))).toEqual([])
    }
  })

  it('AC-2758.1: 열리면 초점이 [확인]에 있고, 다음 글로 바뀌어도 [확인]에 있다', () => {
    const { rerender } = render(popup())
    expect(document.activeElement).toBe(okButton())
    document.body.focus()
    rerender(popup({ item: CHECKUP, index: 1 }))
    expect(document.activeElement).toBe(okButton())
  })

  describe('AC-2758.1: 글 칸에 치던 중 뜨면 초점은 창 자체(치던 스페이스·엔터가 [확인]을 누르지 않게)', () => {
    /** 창 밖에 칸 하나를 붙이고 초점을 둔다(창이 뜨기 전 원장이 치던 곳) */
    function typingIn(html: string) {
      const host = document.createElement('div')
      host.innerHTML = html
      document.body.append(host)
      const field = host.firstElementChild as HTMLElement
      field.focus()
      return { field, remove: () => host.remove() }
    }

    for (const [name, html] of [
      ['글 상자(textarea)', '<textarea aria-label="메모"></textarea>'],
      ['글 칸(input text)', '<input type="text" aria-label="찾기" />'],
      ['숫자 칸(input number)', '<input type="number" aria-label="수" />'],
      ['편집 칸(contenteditable)', '<div contenteditable="true" tabindex="0">메모</div>'],
    ] as const) {
      it(`AC-2758.1: ${name}에 초점이 있었으면 창 자체에 초점이고, 스페이스·엔터로 [확인]이 눌리지 않는다`, () => {
        const { field, remove } = typingIn(html)
        expect(document.activeElement).toBe(field)
        render(popup())
        expect(document.activeElement).toBe(dialog())
        fireEvent.keyDown(dialog(), { key: ' ' })
        fireEvent.keyUp(dialog(), { key: ' ' })
        fireEvent.keyDown(dialog(), { key: 'Enter' })
        expect(onOk).not.toHaveBeenCalled()
        expect(onLater).not.toHaveBeenCalled()
        remove()
      })
    }

    it('AC-2758.1: 글 칸이 아닌 곳(체크 칸·단추)에 초점이 있었으면 그대로 [확인]이다', () => {
      for (const html of ['<input type="checkbox" aria-label="고르기" />', '<button type="button">아무 단추</button>']) {
        const { remove } = typingIn(html)
        render(popup())
        expect(document.activeElement).toBe(okButton())
        cleanup()
        remove()
      }
    })

    it('AC-2758.1: 창 자체에서 Tab이면 창 처음, Shift+Tab이면 [확인]으로 — 창 안을 돈다', () => {
      const { remove } = typingIn('<textarea aria-label="메모"></textarea>')
      render(popup())
      fireEvent.keyDown(dialog(), { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(okButton())
      dialog().focus()
      fireEvent.keyDown(dialog(), { key: 'Tab' })
      expect(document.activeElement).toBe(within(dialog()).getByLabelText('공지 내용'))
      remove()
    })

    it('AC-2758.1: 글 칸에서 뜬 뒤 다른 탭의 [확인]으로 다음 글로 바뀌어도 창 자체에 그대로, [확인]을 눌러 넘기면 [확인]이다', () => {
      const { remove } = typingIn('<textarea aria-label="메모"></textarea>')
      const { rerender } = render(popup())
      expect(document.activeElement).toBe(dialog())
      rerender(popup({ item: CHECKUP, index: 0, total: 1 }))
      expect(document.activeElement).toBe(dialog())
      okButton().focus()
      rerender(popup({ item: CLOSING, index: 0, total: 1 }))
      expect(document.activeElement).toBe(okButton())
      remove()
    })
  })

  it('AC-2758.1: 바깥(가림막)을 눌러도 닫히지 않는다 — 어느 단추 함수도 부르지 않는다', () => {
    const { container } = render(popup())
    const scrim = container.querySelector('[data-scrim]') as HTMLElement
    expect(scrim).not.toBeNull()
    expect(scrim.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(scrim)
    fireEvent.mouseDown(scrim)
    expect(onOk).not.toHaveBeenCalled()
    expect(onLater).not.toHaveBeenCalled()
    expect(dialog()).toBeTruthy()
  })

  it('AC-2758.1: Tab은 창 안에서만 돈다([확인]에서 Tab이면 처음 내용 칸, 처음에서 Shift+Tab이면 [확인])', () => {
    render(popup())
    fireEvent.keyDown(okButton(), { key: 'Tab' })
    expect(document.activeElement).toBe(within(dialog()).getByLabelText('공지 내용'))
    fireEvent.keyDown(document.activeElement as Element, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(okButton())
  })
})

describe('AC-2758.2·AC-2758.3 단추와 Esc', () => {
  it('AC-2758.2: [확인]은 onOk를 한 번 부른다', () => {
    render(popup())
    fireEvent.click(okButton())
    expect(onOk).toHaveBeenCalledTimes(1)
    expect(onLater).not.toHaveBeenCalled()
  })

  it('AC-2758.3: [다음에 보기]는 onLater를 한 번 부른다', () => {
    render(popup())
    fireEvent.click(laterButton())
    expect(onLater).toHaveBeenCalledTimes(1)
    expect(onOk).not.toHaveBeenCalled()
  })

  it('AC-2758.3: Esc는 [다음에 보기]와 같다', () => {
    render(popup())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onLater).toHaveBeenCalledTimes(1)
    expect(onOk).not.toHaveBeenCalled()
  })

  it('AC-2758.3: 창이 빠진 뒤의 Esc는 아무것도 부르지 않는다', () => {
    const { unmount } = render(popup())
    unmount()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onLater).not.toHaveBeenCalled()
  })
})

describe('AC-2758.5 인쇄', () => {
  it('AC-2758.5: 창과 가림막은 인쇄되지 않는다(print:hidden)', () => {
    const { container } = render(popup())
    hasAll(dialog(), 'print:hidden')
    hasAll(container.querySelector('[data-scrim]') as HTMLElement, 'fixed inset-0 z-40 print:hidden')
  })
})

describe('AC-2758.7 창의 [받기] — 글 읽기와 같다', () => {
  it('AC-2758.7: [받기]는 그 파일로 downloadAnnounceFile을 한 번 부르고, 받는 동안 aria-busy이며 다시 눌러도 또 부르지 않는다', async () => {
    let finish: () => void = () => {}
    downloadAnnounceFile.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
    render(popup())
    const get = within(dialog()).getByRole('button', { name: 'precheck-helper-0.17.1.zip 받기' })
    fireEvent.click(get)
    expect(downloadAnnounceFile).toHaveBeenCalledTimes(1)
    expect(downloadAnnounceFile).toHaveBeenCalledWith(HELPER.files[0])
    expect(get.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(get)
    expect(downloadAnnounceFile).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    expect(get.hasAttribute('aria-busy')).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-2758.7: 받기 실패면 단추 줄 바로 위에 E-ANNOUNCE-DOWNLOAD-FAILED 카드, 다시 받으면 카드가 사라진다', async () => {
    downloadAnnounceFile.mockRejectedValueOnce(new Error('가짜 받기 실패'))
    render(popup())
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: '도우미_새판_까는법.pdf 받기' })))
    const card = within(dialog()).getByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-ANNOUNCE-DOWNLOAD-FAILED')
    expect(card.textContent).not.toContain('가짜 받기 실패')
    expect(card.nextElementSibling?.contains(okButton())).toBe(true)
    expect(card.previousElementSibling?.getAttribute('aria-label')).toBe('붙은 파일')
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: '도우미_새판_까는법.pdf 받기' })))
    expect(within(dialog()).queryByRole('alert')).toBeNull()
  })

  it('AC-2758.7: 받기 실패 카드는 다음 글로 바뀌면 사라진다', async () => {
    downloadAnnounceFile.mockRejectedValueOnce(new Error('가짜 받기 실패'))
    const { rerender } = render(popup())
    await act(async () => fireEvent.click(within(dialog()).getByRole('button', { name: 'precheck-helper-0.17.1.zip 받기' })))
    expect(within(dialog()).getByRole('alert')).toBeTruthy()
    rerender(popup({ item: CLOSING, index: 1 }))
    expect(within(dialog()).queryByRole('alert')).toBeNull()
  })
})
