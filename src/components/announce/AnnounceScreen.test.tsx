// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { HiddenTabsProvider } from '@/components/shell/role'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { ANNOUNCE_CHECK, announceLive } from '@/lib/announce/live'
import {
  AnnounceError,
  AnnounceStopped,
  deleteAnnouncement,
  downloadAnnounceFile,
  listAnnouncements,
  markAnnouncementRead,
  readClinics,
  saveAnnouncement,
} from '@/lib/storage/announce'
import { AnnounceScreen } from './AnnounceScreen'
import { ADMIN_ITEMS, before, classes, deferred, ITEMS, N1, N1_BODY, N2, N3, N4, N5, N9, phoneClasses, READS, XLSX } from './announce.test.data'

// 공지사항 화면 — 목록·글 읽기·관리자 쓰기 흐름 (spec announce REQ-2755·REQ-2756·REQ-2757, design.md 6절,
// 승인 시안 docs/mockups/announce/index.html ?s=user·read·admin·admin-read·empty·empty-user·error·view).
// 저장 함수(lib/storage/announce)와 supabaseBrowser는 흉내다(실제 Supabase에 붙지 않는다). 줄 세우기·글자·검사는 진짜 lib/announce를 쓴다.
// 주소 ?id=는 next/navigation 가짜(useSearchParams·useRouter.push)가 들고, push하면 화면이 새 주소로 다시 그린다. 글·의원은 모두 지어낸 것이다

const nav = vi.hoisted(() => {
  let search = ''
  const listeners = new Set<() => void>()
  return {
    get: () => search,
    set(next: string) {
      search = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    push: vi.fn<(href: string) => void>(),
  }
})
vi.mock('next/navigation', async () => {
  const { useMemo, useSyncExternalStore } = await import('react')
  return {
    useSearchParams: () => {
      const search = useSyncExternalStore(nav.subscribe, nav.get, nav.get)
      return useMemo(() => new URLSearchParams(search), [search])
    },
    useRouter: () => ({ push: nav.push, replace: vi.fn(), refresh: vi.fn() }),
    usePathname: () => '/announce',
  }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ fake: 'client' }) }))
// 공지 안 메뉴(specs/tab-tidy AC-16902.4)의 고시·공지 칸 숫자가 읽는다 — 이 시험에서는 모름(숫자 없음)
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
vi.mock('@/lib/storage/announce', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/announce')>()),
  listAnnouncements: vi.fn(),
  readClinics: vi.fn(),
  unreadAnnouncementIds: vi.fn(async () => null),
  markAnnouncementRead: vi.fn(),
  saveAnnouncement: vi.fn(),
  deleteAnnouncement: vi.fn(),
  downloadAnnounceFile: vi.fn(),
}))

const VIEWING: Viewing = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '가짜다른의원' }
const LEAD = '관리자가 올린 안내를 여기서 봐요.'
const FOOT =
  "올린 공지는 모든 의원의 원장님이 봐요(데스크에게는 보이지 않아요). '읽은 의원'은 읽은 의원 수 / 글을 올린 때 가입해 있던 의원 수예요. 누가 읽었는지와 고치기·지우기는 글을 열면 있어요. 파일은 5개까지, 한 파일에 50MB까지 붙일 수 있어요."
const scrollTo = vi.fn()

beforeEach(() => {
  nav.set('')
  nav.push.mockImplementation((href: string) => nav.set(href.includes('?') ? href.slice(href.indexOf('?') + 1) : ''))
  vi.mocked(listAnnouncements).mockResolvedValue(ITEMS)
  vi.mocked(readClinics).mockResolvedValue(READS)
  vi.mocked(markAnnouncementRead).mockResolvedValue(true)
  vi.mocked(downloadAnnounceFile).mockResolvedValue(undefined)
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  act(() => announceLive.set(null))
})

function show(isAdmin: boolean, options: { viewing?: Viewing | null; search?: string } = {}) {
  nav.set(options.search ?? '')
  return render(
    <ViewingProvider viewing={options.viewing ?? null}>
      <AnnounceScreen isAdmin={isAdmin} />
    </ViewingProvider>,
  )
}
const table = () => screen.findByRole('table', { name: '공지사항 글' })
const bodyRows = (t: HTMLElement) => Array.from(t.querySelectorAll('tbody > tr')) as HTMLElement[]
const rowOf = (t: HTMLElement, title: string) => within(t).getByRole('link', { name: title }).closest('tr') as HTMLElement
const titles = (t: HTMLElement) => bodyRows(t).map((row) => row.querySelector('a')?.textContent)
const article = () => screen.findByRole('article')

describe('AC-2755.1: 목록 화면 차례 — 머리 · 안내 · 표', () => {
  it('AC-2755.1: h1 공지사항 · 글 5개 · 새 글 2개 · 안내 글 → 표(공지사항 글) 차례이고, 원장 표 머리는 제목 · 올린 날이다', async () => {
    show(false)
    const t = await table()
    const h1 = screen.getByRole('heading', { level: 1, name: '공지사항' })
    const count = screen.getByText('글 5개 · 새 글 2개')
    const lead = screen.getByText(LEAD)
    expect(before(h1, count) && before(count, lead) && before(lead, t)).toBe(true)
    expect(classes(count)).toEqual(expect.arrayContaining(['text-small', 'text-muted']))
    expect(classes(lead)).toEqual(expect.arrayContaining(['mt-1', 'text-body', 'text-ink-2']))
    expect(within(t).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['제목', '올린 날'])
  })

  it('AC-2755.1: 안 읽은 글이 없으면 머리 글 수는 "글 {n}개"뿐이다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    show(false)
    await table()
    expect(screen.getByText('글 5개')).toBeTruthy()
    expect(screen.queryByText(/새 글 \d+개/)).toBeNull()
  })

  it('AC-2755.1: 표 감싸개는 옆으로 밀리고(overflow-x-auto), 화면에 폰 전용 모양(화면 폭 앞말)이 없다', async () => {
    const { container } = show(true)
    const t = await table()
    expect(classes(t.parentElement!)).toContain('overflow-x-auto')
    expect(phoneClasses(container)).toEqual([])
  })
})

// 탭 줄 정리(specs/tab-tidy): 탭 띠의 '공지' 자리 하나로 두 화면을 잇는 공지 안 메뉴가 목록 보기의 제목 줄 바로 아래에 온다. 글 읽기에는 없다
describe('AC-16902.4·AC-16902.5: 공지 안 메뉴 자리', () => {
  it.each([false, true])('AC-16902.4·AC-16902.5: 목록 보기(관리자 %s)는 제목 줄(제목 · [새 공지] · 안내 글) 바로 아래 · 표 위에 공지 안 메뉴 [고시·공지 | 공지사항]이 있고 공지사항이 지금 칸이다. 제목 · 안내 · 표는 그대로', async (isAdmin) => {
    show(isAdmin)
    const t = await table()
    const lead = screen.getByText(LEAD)
    const sw = screen.getByRole('navigation', { name: '공지 안 메뉴' })
    expect(lead.nextElementSibling).toBe(sw)
    expect(before(sw, t)).toBe(true)
    expect(before(screen.getByRole('heading', { level: 1, name: '공지사항' }), sw)).toBe(true)
    if (isAdmin) expect(before(screen.getByRole('button', { name: '새 공지' }), sw)).toBe(true)
    expect(within(sw).getAllByRole('link').map((a) => [a.firstChild?.textContent, a.getAttribute('href')])).toEqual([
      ['고시·공지', '/notices'],
      ['공지사항', '/announce'],
    ])
    expect(within(sw).getByRole('link', { name: /^공지사항/ }).getAttribute('aria-current')).toBe('page')
    expect(within(sw).getByRole('link', { name: '고시·공지' }).hasAttribute('aria-current')).toBe(false)
  })

  it('AC-16902.4: 안 메뉴의 공지사항 칸에는 안 읽은 공지 수가 탭과 같은 숫자로 붙는다(announceLive)', async () => {
    act(() => announceLive.set(['n1', 'n2']))
    show(false)
    await table()
    const sw = screen.getByRole('navigation', { name: '공지 안 메뉴' })
    expect(within(sw).getByRole('link', { name: /^공지사항/ }).textContent).toBe('공지사항2안 읽은 공지 2개')
  })

  it('AC-16902.4: 글 읽기(?id=)에는 안 메뉴가 없다(지금 [목록] 길 그대로)', async () => {
    show(false, { search: 'id=n2' })
    await article()
    expect(screen.queryByRole('navigation', { name: '공지 안 메뉴' })).toBeNull()
  })

  it('AC-16902.4: 고시·공지가 숨김이면(관리자만 보는 탭) 안 메뉴가 없다 — 탭 띠의 공지 자리가 바로 공지사항이다', async () => {
    nav.set('')
    render(
      <HiddenTabsProvider hidden={['/notices']}>
        <ViewingProvider viewing={null}>
          <AnnounceScreen isAdmin={false} />
        </ViewingProvider>
      </HiddenTabsProvider>,
    )
    await table()
    expect(screen.queryByRole('navigation', { name: '공지 안 메뉴' })).toBeNull()
    expect(screen.getByText(LEAD).nextElementSibling?.tagName).not.toBe('NAV')
  })

  it('AC-16902.4: 체험판에서 고시·공지를 끄지 않았으면 체험판에도 안 메뉴가 있다', async () => {
    nav.set('')
    render(
      <DemoContext.Provider value>
        <ViewingProvider viewing={null}>
          <AnnounceScreen isAdmin={false} />
        </ViewingProvider>
      </DemoContext.Provider>,
    )
    await table()
    expect(screen.getByRole('navigation', { name: '공지 안 메뉴' })).toBeTruthy()
  })
})

describe('AC-2755.2: 줄 차례·칩·굵기', () => {
  it('AC-2755.2: 줄은 고정 먼저, 그다음 새로 올린 글부터다(listOrder)', async () => {
    show(false)
    const t = await table()
    expect(titles(t)).toEqual([N1.title, N2.title, N3.title, N4.title, N5.title])
  })

  it('AC-2755.2: 고정·파일·안 읽은 글 줄은 고정 칩(압정) · 제목(600) · 클립 수(붙은 파일 {n}개) · 새 글 칩 · 올린 날이다', async () => {
    show(false)
    const row = rowOf(await table(), N1.title)
    const cells = Array.from(row.querySelectorAll('td'))
    expect(cells.map((td) => td.textContent)).toEqual([`고정${N1.title}2개 파일 붙음새 글`, '12월 4일'])
    const pin = within(row).getByText('고정')
    expect(classes(pin)).toEqual(expect.arrayContaining(['bg-tag', 'text-ink-2']))
    expect(pin.querySelector('svg')).not.toBeNull()
    const link = within(row).getByRole('link', { name: N1.title })
    expect(classes(link)).toEqual(expect.arrayContaining(['font-semibold', 'no-underline', 'hover:underline']))
    expect(link.getAttribute('href')).toBe('/announce?id=n1')
    const clip = row.querySelector('[title="붙은 파일 2개"]') as HTMLElement
    expect(clip.textContent).toBe('2개 파일 붙음')
    expect(clip.querySelector('svg')).not.toBeNull()
    expect(classes(clip.querySelector('span')!)).toContain('sr-only')
    expect(classes(within(row).getByText('새 글'))).toEqual(expect.arrayContaining(['bg-accent-soft', 'text-accent']))
    // 차례: 고정 → 제목 → 클립 → 새 글
    expect(before(pin, link) && before(link, clip) && before(clip, within(row).getByText('새 글'))).toBe(true)
  })

  it('AC-2755.2: 읽은 글은 제목 500이고 새 글 칩이 없으며, 파일 없는 글은 클립이 없다', async () => {
    show(false)
    const t = await table()
    const read = rowOf(t, N3.title)
    expect(classes(within(read).getByRole('link'))).toContain('font-medium')
    expect(within(read).queryByText('새 글')).toBeNull()
    expect(within(read).queryByText('고정')).toBeNull()
    expect(read.querySelector('[title="붙은 파일 1개"]')).not.toBeNull()
    const plain = rowOf(t, N5.title)
    expect(Array.from(plain.querySelectorAll('td')).map((td) => td.textContent)).toEqual([N5.title, '11월 21일'])
    const unreadNoFile = rowOf(t, N2.title)
    expect(unreadNoFile.querySelector('[title^="붙은 파일"]')).toBeNull()
    expect(within(unreadNoFile).getByText('새 글')).toBeTruthy()
  })
})

describe('AC-2755.3: 줄을 눌러 글 읽기 · 읽음 한 번', () => {
  it('AC-2755.3: 줄을 누르면 /announce?id=로 같은 탭에서 글이 열리고(목록을 다시 읽지 않음), 안 읽은 글이라 읽음 함수 한 번 + 확인 사건 · 숫자가 준다', async () => {
    act(() => announceLive.set(['n1', 'n2']))
    const checks = vi.fn()
    window.addEventListener(ANNOUNCE_CHECK, checks)
    show(false)
    const t = await table()
    fireEvent.click(rowOf(t, N1.title).querySelector('td:last-child')!)
    expect(nav.push).toHaveBeenCalledTimes(1)
    expect(nav.push).toHaveBeenCalledWith('/announce?id=n1')
    await article()
    expect(screen.getByRole('heading', { level: 1, name: N1.title })).toBeTruthy()
    await waitFor(() => expect(checks).toHaveBeenCalledTimes(1))
    expect(markAnnouncementRead).toHaveBeenCalledTimes(1)
    expect(markAnnouncementRead).toHaveBeenCalledWith('n1')
    expect(announceLive.get()).toEqual(['n2'])
    expect(listAnnouncements).toHaveBeenCalledTimes(1)
    window.removeEventListener(ANNOUNCE_CHECK, checks)

    // [목록으로] → 목록, 그 줄은 이제 읽은 글
    fireEvent.click(screen.getByRole('link', { name: '목록으로' }))
    expect(nav.push).toHaveBeenLastCalledWith('/announce')
    const back = await table()
    expect(within(rowOf(back, N1.title)).queryByText('새 글')).toBeNull()
    expect(screen.getByText('글 5개 · 새 글 1개')).toBeTruthy()
    expect(listAnnouncements).toHaveBeenCalledTimes(1)
    expect(markAnnouncementRead).toHaveBeenCalledTimes(1)
  })

  it('AC-2755.3: 제목 링크를 눌러도 한 번만 옮겨 간다', async () => {
    show(false)
    const t = await table()
    fireEvent.click(within(t).getByRole('link', { name: N3.title }))
    expect(nav.push).toHaveBeenCalledTimes(1)
    expect(nav.push).toHaveBeenCalledWith('/announce?id=n3')
    await article()
  })

  it('AC-2755.3: 이미 읽은 글을 열면 읽음 함수를 부르지 않는다', async () => {
    show(false)
    fireEvent.click(within(await table()).getByRole('link', { name: N3.title }))
    await article()
    await Promise.resolve()
    expect(markAnnouncementRead).not.toHaveBeenCalled()
  })

  it('AC-2755.3: 읽음 표시가 실패하면 알리지 않고 새 글 그대로다', async () => {
    vi.mocked(markAnnouncementRead).mockResolvedValue(false)
    show(false, { search: 'id=n2' })
    await article()
    await waitFor(() => expect(markAnnouncementRead).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: '목록으로' }))
    expect(within(rowOf(await table(), N2.title)).getByText('새 글')).toBeTruthy()
  })

  it('AC-2755.3: 주소로 바로 ?id=를 열면 그 글이고, 없는 id면 목록이다', async () => {
    show(false, { search: 'id=n4' })
    expect((await article()).querySelector('h1')?.textContent).toBe(N4.title)
    cleanup()
    show(false, { search: 'id=nope' })
    await table()
    expect(screen.queryByRole('article')).toBeNull()
  })
})

describe('AC-2755.4: 글 읽기 — 날짜 줄 · 내용 · 붙은 파일', () => {
  it('AC-2755.4: [목록으로] · 고정 칩 · h1 · 올린 때 줄 → 내용(글자 노드, http·https만 새 창 링크) → 붙은 파일(mt-6) 차례다', async () => {
    show(false, { search: 'id=n1' })
    const art = await article()
    const back = within(art).getByRole('link', { name: '목록으로' })
    expect(back.getAttribute('href')).toBe('/announce')
    expect(classes(back)).toEqual(expect.arrayContaining(['no-underline', 'hover:underline']))
    const pin = within(art).getByText('고정')
    const h1 = within(art).getByRole('heading', { level: 1, name: N1.title })
    const meta = within(art).getByText('12월 4일 (금) 17:50 올림')
    const body = within(art).getByText((_, el) => el?.textContent === N1_BODY && el.tagName === 'DIV')
    const files = within(art).getByRole('region', { name: '붙은 파일' })
    expect(before(back, pin) && before(pin, h1) && before(h1, meta) && before(meta, body) && before(body, files)).toBe(true)
    expect(classes(art)).toContain('max-w-200')
    expect(classes(body)).toEqual(expect.arrayContaining(['whitespace-pre-wrap', 'mt-5']))
    const link = within(body).getByRole('link')
    expect(link.getAttribute('href')).toBe('https://seoseungkwanapp.vercel.app/library')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(classes(files)).toContain('mt-6')
    expect(within(files).getByText('2개')).toBeTruthy()
    expect(within(files).getByRole('button', { name: `${N1.files[0]!.name} 받기` })).toBeTruthy()
  })

  it('AC-2755.4: 고친 글은 날짜 줄에 · 고침 날짜가 붙고, 내용의 HTML 모양 글은 글자 그대로다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue([{ ...N3, body: '<b>굵게</b> javascript:alert(1)\n둘째 줄' }])
    show(false, { search: 'id=n3' })
    const art = await article()
    const meta = within(art).getByText('12월 3일 (목) 14:10 올림').parentElement!
    expect(meta.textContent).toBe('12월 3일 (목) 14:10 올림·12월 4일 (금) 09:05 고침')
    expect(art.querySelector('b')).toBeNull()
    expect(within(art).queryAllByRole('link').map((a) => a.textContent)).toEqual(['목록으로'])
    expect(within(art).getByText(/<b>굵게<\/b> javascript:alert\(1\)/)).toBeTruthy()
  })

  it('AC-2755.4: [받기]는 받는 동안 기다림(aria-busy)이고 다시 눌러도 한 번만 부른다', async () => {
    const wait = deferred<void>()
    vi.mocked(downloadAnnounceFile).mockReturnValue(wait.promise)
    show(false, { search: 'id=n1' })
    const art = await article()
    const get = within(art).getByRole('button', { name: `${N1.files[0]!.name} 받기` })
    fireEvent.click(get)
    fireEvent.click(get)
    expect(downloadAnnounceFile).toHaveBeenCalledTimes(1)
    expect(downloadAnnounceFile).toHaveBeenCalledWith(N1.files[0])
    expect(get.getAttribute('aria-busy')).toBe('true')
    await act(async () => wait.resolve())
    expect(get.getAttribute('aria-busy')).toBeNull()
  })

  it('AC-2755.4: 받기가 실패하면 내용 아래 · 붙은 파일 칸 바로 위에 E-ANNOUNCE-DOWNLOAD-FAILED 카드다', async () => {
    vi.mocked(downloadAnnounceFile).mockRejectedValue(new AnnounceError('E-ANNOUNCE-DOWNLOAD-FAILED'))
    show(false, { search: 'id=n1' })
    const art = await article()
    fireEvent.click(within(art).getByRole('button', { name: `${N1.files[1]!.name} 받기` }))
    const card = await within(art).findByRole('alert')
    expect(card.textContent).toContain('파일을 받지 못했어요.')
    expect(card.textContent).toContain('오류 번호 E-ANNOUNCE-DOWNLOAD-FAILED')
    const body = within(art).getByText((_, el) => el?.textContent === N1_BODY && el.tagName === 'DIV')
    const files = within(art).getByRole('region', { name: '붙은 파일' })
    expect(before(body, card) && before(card, files)).toBe(true)
  })
})

describe('AC-17117.1: 공지사항 머리말', () => {
  it('AC-17117.1: h1 "공지사항"은 PageHeadline(hero, 시안 B 큰 머리말 — ui-mockb AC-17208.1) 머리말이고 탭 이름과 같아 eyebrow가 없다. 글 {n}개 · [새 공지]는 머리말 오른쪽, 안내 글은 그 바로 아래 그대로', async () => {
    show(true)
    await table()
    const h1 = screen.getByRole('heading', { level: 1, name: '공지사항' })
    expect([...h1.classList]).toEqual(expect.arrayContaining(['text-headline', 'font-semibold', 'text-ink']))
    const head = h1.closest('[data-rise="0"]') as HTMLElement
    expect(head).not.toBeNull()
    expect(head.querySelector('p')).toBeNull()
    expect(head.contains(screen.getByText(/^글 \d+개/))).toBe(true)
    expect(head.contains(screen.getByRole('button', { name: '새 공지' }))).toBe(true)
    expect(head.nextElementSibling).toBe(screen.getByText(LEAD))
  })
})

describe('AC-2755.5: 읽는 중 · 못 읽음 · 빈 목록', () => {
  it('AC-2755.5: 읽는 동안은 h1·안내 글만 있다(글 수·표·[새 공지] 없음)', () => {
    vi.mocked(listAnnouncements).mockReturnValue(new Promise(() => {}))
    show(true)
    expect(screen.getByRole('heading', { level: 1, name: '공지사항' })).toBeTruthy()
    expect(screen.getByText(LEAD)).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/^글 \d+개/)).toBeNull()
    expect(screen.queryByRole('button', { name: '새 공지' })).toBeNull()
  })

  it('AC-2755.5: 못 읽으면 E-ANNOUNCE-READ-FAILED 카드(폭 640) + [다시 읽기]이고, 다시 읽으면 표 + "다시 읽었어요." 알림이다', async () => {
    vi.mocked(listAnnouncements).mockRejectedValueOnce(new AnnounceError('E-ANNOUNCE-READ-FAILED'))
    show(true)
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('공지사항 목록을 읽지 못했어요.')
    expect(card.textContent).toContain('오류 번호 E-ANNOUNCE-READ-FAILED')
    expect(classes(card.parentElement!)).toEqual(expect.arrayContaining(['mt-4', 'max-w-160']))
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/^글 \d+개/)).toBeNull()
    expect(screen.queryByRole('button', { name: '새 공지' })).toBeNull()
    const retry = screen.getByRole('button', { name: '다시 읽기' })
    expect(before(card, retry)).toBe(true)
    fireEvent.click(retry)
    await table()
    expect((await screen.findByRole('status')).textContent).toBe('다시 읽었어요.')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-2755.5: 원장의 빈 목록은 "아직 공지가 없어요" / "관리자가 공지를 올리면 여기에 보여요."이고 글 수가 없다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue([])
    show(false)
    const t = await table()
    const cell = within(t).getByRole('cell')
    expect(cell.getAttribute('colspan')).toBe('2')
    expect(cell.textContent).toBe('아직 공지가 없어요관리자가 공지를 올리면 여기에 보여요.')
    expect(within(cell).queryByRole('button')).toBeNull()
    expect(screen.queryByText(/^글 \d+개/)).toBeNull()
  })
})

describe('AC-2755.6·AC-2757.3: 관리자 아닌 원장 · 다른 의원 보는 중', () => {
  it('AC-2755.6·AC-2757.3: 원장은 [새 공지]·읽은 의원 칸·표 아래 줄·[고치기]·[지우기]·읽은 의원 칸이 없고 readClinics를 부르지 않는다', async () => {
    show(false)
    const t = await table()
    expect(screen.queryByRole('button', { name: '새 공지' })).toBeNull()
    expect(within(t).queryByText('읽은 의원')).toBeNull()
    expect(screen.queryByText(FOOT)).toBeNull()
    fireEvent.click(within(t).getByRole('link', { name: N3.title }))
    const art = await article()
    expect(within(art).queryByRole('button', { name: '고치기' })).toBeNull()
    expect(within(art).queryByRole('button', { name: '지우기' })).toBeNull()
    expect(within(art).queryByText(/^읽은 의원/)).toBeNull()
    expect(readClinics).not.toHaveBeenCalled()
  })

  it('AC-2755.6·AC-2757.3: 다른 의원 보는 중인 관리자는 쓰기·읽은 의원이 없고, 안 읽은 글을 열어도 읽음 함수를 부르지 않는다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ITEMS)
    show(true, { viewing: VIEWING })
    const t = await table()
    expect(screen.queryByRole('button', { name: '새 공지' })).toBeNull()
    expect(within(t).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['제목', '올린 날'])
    expect(screen.queryByText(FOOT)).toBeNull()
    fireEvent.click(within(t).getByRole('link', { name: N1.title }))
    const art = await article()
    expect(within(art).queryByRole('button', { name: '고치기' })).toBeNull()
    expect(within(art).queryByRole('button', { name: '지우기' })).toBeNull()
    expect(within(art).queryByText(/^읽은 의원/)).toBeNull()
    await Promise.resolve()
    expect(markAnnouncementRead).not.toHaveBeenCalled()
    expect(readClinics).not.toHaveBeenCalled()
  })
})

describe('AC-2755.7: 다른 곳에서 안 읽은 글이 바뀌면 조용히 다시 읽기', () => {
  it('AC-2755.7: announceLive가 지금 표와 다른 안 읽음으로 바뀌면 표를 그대로 둔 채 다시 읽고, 같으면 다시 읽지 않는다', async () => {
    show(false)
    const t = await table()
    act(() => announceLive.set(['n2', 'n1']))
    expect(listAnnouncements).toHaveBeenCalledTimes(1)
    const again = deferred<typeof ITEMS>()
    vi.mocked(listAnnouncements).mockReturnValueOnce(again.promise)
    act(() => announceLive.set(['n1', 'n2', 'n9']))
    expect(listAnnouncements).toHaveBeenCalledTimes(2)
    // 다시 읽는 동안 표 그대로(읽는 중 모양이 아니다)
    expect(screen.getByRole('table', { name: '공지사항 글' })).toBe(t)
    await act(async () => again.resolve([...ITEMS, { ...N9, unread: true }]))
    expect(titles(t)[1]).toBe(N9.title)
    expect(screen.getByText('글 6개 · 새 글 3개')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('AC-2755.7: 조용히 다시 읽다가 못 읽어도 지금 표를 그대로 두고 오류 카드·[다시 읽기]를 내지 않는다', async () => {
    show(false)
    const t = await table()
    vi.mocked(listAnnouncements).mockRejectedValueOnce(new Error('network'))
    await act(async () => announceLive.set(['n1', 'n2', 'n9']))
    expect(listAnnouncements).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('table', { name: '공지사항 글' })).toBe(t)
    expect(screen.getByText('글 5개 · 새 글 2개')).toBeTruthy()
    expect(screen.queryByText('E-ANNOUNCE-READ-FAILED')).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 읽기' })).toBeNull()
  })
})

describe('AC-2756.1·AC-2757.1: 관리자 목록', () => {
  it('AC-2756.1·AC-2757.1: 관리자는 [새 공지](머리 오른쪽) · 표 머리 제목·읽은 의원(오른쪽 맞춤)·올린 날 · 줄마다 {읽은 수} / {전체} · 표 아래 줄이다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    show(true)
    const t = await table()
    const add = screen.getByRole('button', { name: '새 공지' })
    expect(add.querySelector('svg')).not.toBeNull()
    expect(classes(add)).toContain('bg-action')
    expect(before(screen.getByRole('heading', { level: 1 }), add) && before(add, t)).toBe(true)
    const heads = within(t).getAllByRole('columnheader')
    expect(heads.map((h) => h.textContent)).toEqual(['제목', '읽은 의원', '올린 날'])
    expect(classes(heads[1]!)).toContain('text-right')
    const cells = Array.from(rowOf(t, N1.title).querySelectorAll('td'))
    expect(cells[1]!.textContent).toBe('3 / 55곳 가운데 3곳 읽음')
    expect(within(cells[1]!).getByText('3 / 5').getAttribute('aria-hidden')).toBe('true')
    expect(classes(within(cells[1]!).getByText('5곳 가운데 3곳 읽음'))).toContain('sr-only')
    expect(classes(cells[1]!)).toContain('text-right')
    expect(rowOf(t, N2.title).querySelectorAll('td')[1]!.textContent).toBe('2 / 66곳 가운데 2곳 읽음')
    const foot = screen.getByText(FOOT)
    expect(before(t, foot)).toBe(true)
    expect(readClinics).toHaveBeenCalledTimes(1)
  })

  it('AC-2756.1: 관리자의 빈 목록은 "아직 올린 공지가 없어요" + 안내 + [새 공지]이고 표 아래 줄이 없으며, [새 공지]가 창을 연다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue([])
    vi.mocked(readClinics).mockResolvedValue(new Map())
    show(true)
    const t = await table()
    const cell = within(t).getByRole('cell')
    expect(cell.getAttribute('colspan')).toBe('3')
    expect(within(cell).getByText('아직 올린 공지가 없어요')).toBeTruthy()
    expect(within(cell).getByText('[새 공지]로 첫 공지를 올려 보세요. 올린 공지는 모든 의원의 원장님이 여기서 봐요.')).toBeTruthy()
    expect(screen.queryByText(FOOT)).toBeNull()
    fireEvent.click(within(cell).getByRole('button', { name: '새 공지' }))
    expect(screen.getByRole('dialog', { name: '새 공지' })).toBeTruthy()
  })

  it('AC-2757.3: 읽은 의원을 못 읽으면 목록 전체가 E-ANNOUNCE-READ-FAILED 카드다', async () => {
    vi.mocked(readClinics).mockRejectedValue(new AnnounceError('E-ANNOUNCE-READ-FAILED'))
    show(true)
    const card = await screen.findByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-ANNOUNCE-READ-FAILED')
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('button', { name: '다시 읽기' })).toBeTruthy()
  })

  it('AC-2757.2: 관리자 글 읽기는 날짜 줄 바로 아래 · 내용 위에 읽은 의원 칸이 있고, 글 폭 오른쪽 위에 [고치기] [지우기](빨간 글자)다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    show(true, { search: 'id=n1' })
    const art = await article()
    const meta = within(art).getByText('12월 4일 (금) 17:50 올림')
    const panel = art.querySelector('details') as HTMLElement
    const body = within(art).getByText((_, el) => el?.textContent === N1_BODY && el.tagName === 'DIV')
    expect(before(meta, panel) && before(panel, body)).toBe(true)
    expect(panel.querySelector('summary')?.textContent).toContain('3 / 5')
    const edit = within(art).getByRole('button', { name: '고치기' })
    const del = within(art).getByRole('button', { name: '지우기' })
    expect(before(edit, del) && before(del, panel)).toBe(true)
    expect(classes(del)).toContain('text-negative')
    expect(markAnnouncementRead).not.toHaveBeenCalled()
  })
})

describe('AC-2756.6: 저장 성공', () => {
  it('AC-2756.6: 새 글을 올리면 창이 닫히고 새 줄이 옅은 파랑 · 맨 위로 스크롤 · 알림이며, [새 공지]를 다시 누르면 파랑이 지워진다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    vi.mocked(saveAnnouncement).mockResolvedValue('n9')
    show(true)
    await table()
    fireEvent.click(screen.getByRole('button', { name: '새 공지' }))
    const dialog = screen.getByRole('dialog', { name: '새 공지' })
    fireEvent.change(within(dialog).getByLabelText('제목'), { target: { value: N9.title } })
    fireEvent.change(within(dialog).getByLabelText('내용'), { target: { value: N9.body } })
    vi.mocked(listAnnouncements).mockResolvedValue([...ADMIN_ITEMS, N9])
    fireEvent.click(within(dialog).getByRole('button', { name: '올리기' }))
    expect((await screen.findByText('공지를 올렸어요. 모든 의원의 원장님께 보여요.')).getAttribute('role')).toBe('status')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(saveAnnouncement).toHaveBeenCalledWith(
      { id: null, title: N9.title, body: N9.body, pinned: false, keep: [], drop: [], add: [] },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(scrollTo).toHaveBeenCalledWith(0, 0)
    const t = await table()
    await waitFor(() => expect(titles(t)).toContain(N9.title))
    expect(classes(rowOf(t, N9.title))).toContain('bg-accent-soft')
    expect(classes(rowOf(t, N1.title))).not.toContain('bg-accent-soft')
    fireEvent.click(screen.getByRole('button', { name: '새 공지' }))
    expect(classes(rowOf(t, N9.title))).not.toContain('bg-accent-soft')
  })

  it('AC-2756.6: 고치기를 저장하면 글 읽기에 고침 날짜가 붙고 "고친 내용을 저장했어요."다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    vi.mocked(saveAnnouncement).mockResolvedValue('n4')
    show(true, { search: 'id=n4' })
    const art = await article()
    expect(within(art).queryByText(/고침$/)).toBeNull()
    fireEvent.click(within(art).getByRole('button', { name: '고치기' }))
    const dialog = screen.getByRole('dialog', { name: '공지 고치기' })
    fireEvent.change(within(dialog).getByLabelText('제목'), { target: { value: '자료실에 설명서 두 개 올렸어요' } })
    vi.mocked(listAnnouncements).mockResolvedValue(
      ADMIN_ITEMS.map((item) => (item.id === 'n4' ? { ...item, title: '자료실에 설명서 두 개 올렸어요', editedAt: '2026-12-05T01:40:00Z' } : item)),
    )
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    expect((await screen.findByText('고친 내용을 저장했어요.')).getAttribute('role')).toBe('status')
    expect(saveAnnouncement).toHaveBeenCalledWith(
      { id: 'n4', title: '자료실에 설명서 두 개 올렸어요', body: N4.body, pinned: false, keep: [], drop: [], add: [] },
      expect.anything(),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await within(art).findByText('12월 5일 (토) 10:40 고침')).toBeTruthy()
    expect(within(art).getByRole('heading', { level: 1 }).textContent).toBe('자료실에 설명서 두 개 올렸어요')
  })
})

describe('AC-2756.5: [취소]로 멈춤 — 올리기·저장 각자의 알림', () => {
  const stopOnAbort = (_draft: unknown, options?: { signal?: AbortSignal }) =>
    new Promise<string>((_, reject) => options?.signal?.addEventListener('abort', () => reject(new AnnounceStopped())))

  it('AC-2756.5: 새 글 올리는 중 [취소]면 "올리기를 멈췄어요. 아무것도 올라가지 않았어요."이고 창에 적은 값 그대로다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    vi.mocked(saveAnnouncement).mockImplementation(stopOnAbort)
    show(true)
    await table()
    fireEvent.click(screen.getByRole('button', { name: '새 공지' }))
    const dialog = screen.getByRole('dialog', { name: '새 공지' })
    fireEvent.change(within(dialog).getByLabelText('제목'), { target: { value: N9.title } })
    fireEvent.change(within(dialog).getByLabelText('내용'), { target: { value: N9.body } })
    fireEvent.click(within(dialog).getByRole('button', { name: '올리기' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }))
    expect((await screen.findByText('올리기를 멈췄어요. 아무것도 올라가지 않았어요.')).getAttribute('role')).toBe('status')
    expect(screen.getByRole('dialog', { name: '새 공지' })).toBe(dialog)
    expect((within(dialog).getByLabelText('제목') as HTMLInputElement).value).toBe(N9.title)
  })

  it('AC-2756.5: 고치기 저장 중 [취소]면 "저장을 멈췄어요. 고치기 전 글 그대로예요."다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    vi.mocked(saveAnnouncement).mockImplementation(stopOnAbort)
    show(true, { search: 'id=n3' })
    fireEvent.click(within(await article()).getByRole('button', { name: '고치기' }))
    const dialog = screen.getByRole('dialog', { name: '공지 고치기' })
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }))
    expect((await screen.findByText('저장을 멈췄어요. 고치기 전 글 그대로예요.')).getAttribute('role')).toBe('status')
    expect(screen.getByRole('dialog', { name: '공지 고치기' })).toBeTruthy()
    expect(saveAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ id: 'n3', keep: [XLSX], drop: [], add: [] }), expect.anything())
  })
})

describe('AC-2756.8: 지우기 성공', () => {
  it('AC-2756.8: 글 읽기 [지우기] → 확인 창 [지우기]면 목록으로 가고 그 글이 없으며 "공지를 지웠어요."다', async () => {
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS)
    vi.mocked(deleteAnnouncement).mockResolvedValue(undefined)
    show(true, { search: 'id=n3' })
    fireEvent.click(within(await article()).getByRole('button', { name: '지우기' }))
    const dialog = screen.getByRole('alertdialog', { name: `'${N3.title}' 공지를 지울까요?` })
    vi.mocked(listAnnouncements).mockResolvedValue(ADMIN_ITEMS.filter((item) => item.id !== 'n3'))
    fireEvent.click(within(dialog).getByRole('button', { name: '지우기' }))
    expect((await screen.findByRole('status')).textContent).toBe('공지를 지웠어요.')
    expect(deleteAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ id: 'n3', files: [XLSX] }))
    expect(nav.push).toHaveBeenLastCalledWith('/announce')
    const t = await table()
    expect(titles(t)).not.toContain(N3.title)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})
