// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { addCompany, addPerson, deleteCompany, loadContacts } from '@/lib/storage/contacts'
import { ContactsScreen } from '../ContactsScreen'
import { BOOK, installClipboard, MEDICAL, PHARM, TAX, TOUCH_QUERY } from '../parts/book.test.data'

// 폰 주소록 (specs/phone-app REQ-19311, design.md 8절, 승인 시안 docs/mockups/phone-app/4-contacts.png).
// 저장 함수와 supabaseBrowser는 흉내다. 업체 · 사람 · 번호는 모두 지어낸 것이다(parts/book.test.data)

// Next의 주소 읽기 흉내: 진짜처럼 pushState · replaceState · 뒤로 가기 때 다시 그린다
const nav = vi.hoisted(() => ({ tell: new Set<() => void>(), pops: 0 }))
vi.mock('next/navigation', async () => {
  const { useMemo, useSyncExternalStore } = await import('react')
  const listen = (tell: () => void) => {
    nav.tell.add(tell)
    window.addEventListener('popstate', tell)
    return () => {
      nav.tell.delete(tell)
      window.removeEventListener('popstate', tell)
    }
  }
  return {
    useSearchParams: () => {
      const search = useSyncExternalStore(listen, () => window.location.search)
      return useMemo(() => new URLSearchParams(search), [search])
    },
  }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/contacts')>()),
  loadContacts: vi.fn(),
  addCompany: vi.fn(),
  addPerson: vi.fn(),
  deleteCompany: vi.fn(),
}))

const PHONE = 'screen and (width < 48rem)'
let phone = true
let touch = true
let listeners: (() => void)[] = []
let scrolled = 0
const setPhone = (next: boolean) => {
  phone = next
  act(() => listeners.forEach((listener) => listener()))
}
const settle = () => act(async () => {})

const countPop = () => (nav.pops += 1)

beforeEach(() => {
  nav.pops = 0
  window.addEventListener('popstate', countPop)
  phone = true
  touch = true
  listeners = []
  scrolled = 0
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-21T01:40:00Z'))
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return (query === PHONE && phone) || (query === TOUCH_QUERY && touch)
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: () => {},
  }))
  vi.stubGlobal('scrollTo', (_: number, y: number) => {
    scrolled = y
  })
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrolled })
  installClipboard()
  vi.mocked(loadContacts).mockResolvedValue(BOOK)
  window.history.replaceState(null, '', '/contacts')
  for (const way of ['pushState', 'replaceState'] as const) {
    const real = window.history[way].bind(window.history)
    vi.spyOn(window.history, way).mockImplementation((...args) => {
      real(...args)
      nav.tell.forEach((tell) => tell())
    })
  }
})
afterEach(() => {
  cleanup()
  window.removeEventListener('popstate', countPop)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  Reflect.deleteProperty(navigator, 'clipboard')
  Reflect.deleteProperty(window, 'scrollY')
})

/** id = 대시보드 알림처럼 ?c=로 바로 들어옴. stale = 뒤로 가기로 다시 놓일 때 Next가 넘기는 옛 값(주소는 그대로 둔다) */
async function open({ id, stale }: { id?: string; stale?: string } = {}, viewing: Viewing | null = null) {
  if (id) window.history.replaceState(null, '', `/contacts?c=${id}`)
  render(
    <ViewingProvider viewing={viewing}>
      <ContactsScreen initialCompanyId={id ?? stale} />
    </ViewingProvider>,
  )
  await settle()
}
const scrollList = (y: number) => {
  scrolled = y
  fireEvent.scroll(window)
}
const row = (name: string) => document.querySelector<HTMLElement>(`[data-company="${name}"]`)
const search = () => screen.queryByRole('searchbox') as HTMLInputElement | null
const title = () => screen.queryByRole('heading', { level: 2 })?.textContent ?? null
const button = (name: string) => screen.getByRole('button', { name })
const goBack = async () => {
  act(() => window.history.back())
  await waitFor(() => expect(search()).not.toBeNull())
}

describe('REQ-19311 폰 주소록', () => {
  it('AC-19311.1: 목록이 한 칸으로 다 들어오고 자세히 칸이 없다', async () => {
    await open()
    expect(document.querySelector('[data-contacts-frame]')).toBeNull()
    expect(document.querySelector('[class*="min-w-180"]')).toBeNull()
    expect(document.querySelectorAll('[data-company]')).toHaveLength(BOOK.companies.length)
    expect(screen.queryByText('업체를 골라 주세요')).toBeNull()
    expect(screen.getByRole('group', { name: '분류' })).toBeTruthy()
  })

  it('AC-19311.2: 업체를 누르면 그 업체 화면만 맨 위부터 보이고, 뒤로 가기로 찾던 말 · 분류 · 보던 자리 그대로 돌아온다', async () => {
    await open()
    fireEvent.change(search()!, { target: { value: '예시' } })
    fireEvent.click(button('거래처 3'))
    scrollList(640)
    fireEvent.click(row(PHARM.name)!)
    expect(title()).toBe(PHARM.name)
    expect(search()).toBeNull()
    expect([window.location.search, scrolled]).toEqual([`?c=${PHARM.id}`, 0])
    await goBack()
    expect(window.location.search).toBe('')
    expect([search()!.value, button('거래처 3').getAttribute('aria-pressed'), scrolled]).toEqual(['예시', 'true', 640])
  })

  it('AC-19311.2: [목록]은 뒤로 가기와 같고, 알림에서 바로 들어온 화면에서도 목록으로 간다', async () => {
    await open()
    fireEvent.click(row(PHARM.name)!)
    const depth = window.history.length
    fireEvent.click(button('목록'))
    expect(search()).not.toBeNull()
    await waitFor(() => expect(window.location.search).toBe(''))
    expect([search() !== null, window.history.length]).toEqual([true, depth]) // 되돌아온 것이지 하나 더 쌓은 것이 아니다
    cleanup()
    window.history.pushState(null, '', `/contacts?c=${MEDICAL.id}`)
    const before = window.history.length
    await open({ id: MEDICAL.id })
    expect(title()).toBe(MEDICAL.name)
    fireEvent.click(button('목록'))
    expect(search()).not.toBeNull()
    expect([window.location.search, window.history.length]).toEqual(['', before])
  })

  it('AC-19311.2: 업체 화면에서 메뉴의 주소록을 다시 누르면(주소가 /contacts로) 목록이다', async () => {
    await open()
    fireEvent.click(row(PHARM.name)!)
    act(() => window.history.pushState(null, '', '/contacts'))
    expect(search()).not.toBeNull()
  })

  it('AC-19311.2: 다른 탭에 갔다가 뒤로 와도 보이는 업체는 주소와 같다', async () => {
    await open()
    fireEvent.click(row(PHARM.name)!)
    cleanup() // 다른 탭으로 감. 뒤로 오면 주소는 ?c=인데 Next가 옛 값(없음)으로 다시 놓는다
    await open()
    expect(title()).toBe(PHARM.name)
    fireEvent.click(button('목록'))
    await waitFor(() => expect([window.location.search, search() !== null]).toEqual(['', true]))
    cleanup() // 알림으로 들어와 [목록]을 누른 뒤 다른 탭. 뒤로 오면 주소에 업체가 없는데 옛 값은 그 업체다
    await open({ stale: MEDICAL.id })
    expect(search()).not.toBeNull()
  })

  it('AC-19311.2: 컴퓨터 폭에서 고른 업체도 폰 폭이 되면 주소와 맞고, 뒤로 가기는 목록이다', async () => {
    phone = false
    await open()
    fireEvent.click(row(PHARM.name)!)
    setPhone(true)
    expect([title(), window.location.search]).toEqual([PHARM.name, `?c=${PHARM.id}`])
    const depth = window.history.length
    setPhone(false)
    fireEvent.click(row(MEDICAL.name)!)
    expect(window.location.search).toBe(`?c=${PHARM.id}`) // 컴퓨터 폭에서는 주소를 바꾸지 않는다
    setPhone(true)
    expect([title(), window.location.search, window.history.length]).toEqual([MEDICAL.name, `?c=${MEDICAL.id}`, depth])
    await goBack()
    expect(window.location.search).toBe('')
  })

  it('AC-19311.2: 목록에서 자리를 옮긴 뒤 새 업체를 열었다 와도 마지막에 보던 자리다', async () => {
    await open()
    scrollList(640)
    fireEvent.click(row(PHARM.name)!)
    await goBack()
    scrollList(120)
    act(() => window.history.forward())
    await waitFor(() => expect(title()).toBe(PHARM.name))
    await goBack()
    expect(scrolled).toBe(120)
  })

  it('AC-19311.2: 주소는 목록이 보이는 동안(맨 위로 올리기 전에) 쌓는다 — 크롬이 그때 자리를 기억했다가 뒤로 가기 때 되돌린다', async () => {
    await open()
    scrollList(640)
    const spots: number[] = []
    const push = vi.mocked(window.history.pushState)
    const real = push.getMockImplementation()!
    push.mockImplementation((...args) => {
      spots.push(search() ? scrolled : -1)
      real(...args)
    })
    fireEvent.click(row(PHARM.name)!)
    expect([spots, title(), scrolled]).toEqual([[640], PHARM.name, 0])
  })

  it('AC-19311.3: 업체 화면의 차례와 전화 걸기', async () => {
    await open({ id: MEDICAL.id })
    expect(screen.getByRole('link', { name: '대표 전화 걸기' }).getAttribute('href')).toBe('tel:020000001')
    expect(screen.getAllByRole('region').map((el) => el.getAttribute('aria-label'))).toEqual(['담당자', '업체 정보', '장비'])
    const call = screen.getByRole('link', { name: '김예시에게 전화 걸기' })
    expect(call.getAttribute('href')).toBe('tel:01000000001')
    expect(call.className).toMatch(/\bsize-11\b/)
    const info = screen.getByRole('region', { name: '업체 정보' })
    expect(info.querySelector('dt')?.textContent).toBe('대표 전화')
    expect(info.querySelector('dd')?.textContent).toContain('02-000-0001')
    expect(button(`${MEDICAL.name} 고치기`)).toBeTruthy()
  })

  it('AC-19311.3: 대표 전화가 없으면 전화 걸기가 없고, 마우스 기기면 번호를 눌러 복사한다', async () => {
    await open({ id: TAX.id })
    expect(title()).toBe(TAX.name)
    expect(screen.queryByRole('link', { name: /전화 걸기/ })).toBeNull()
    cleanup()
    touch = false
    await open({ id: MEDICAL.id })
    expect(screen.queryByRole('link', { name: /전화 걸기/ })).toBeNull()
    expect(within(screen.getByRole('region', { name: '담당자' })).getByRole('button', { name: /^010-0000-0001/ })).toBeTruthy()
  })

  it('AC-19311.4: 담당자 더하기가 되고, 업체를 지우면 목록으로 돌아간다', async () => {
    vi.mocked(addPerson).mockResolvedValue({ id: 'p9' } as never)
    vi.mocked(deleteCompany).mockResolvedValue(undefined as never)
    await open()
    fireEvent.click(row(MEDICAL.name)!)
    fireEvent.click(button('담당자 더하기'))
    const form = screen.getByRole('form', { name: '담당자 더하기' })
    fireEvent.change(within(form).getAllByRole('textbox')[0]!, { target: { value: '새예시' } })
    fireEvent.click(within(form).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(addPerson).toHaveBeenCalledTimes(1))
    await settle()
    expect(title()).toBe(MEDICAL.name)
    fireEvent.click(button(`${MEDICAL.name} 지우기`))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /^지우기/ }))
    await waitFor(() => expect(search()).not.toBeNull())
    expect(deleteCompany).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('AC-19311.4: 지운 업체 주소로 앞으로 가면 목록이고 주소에도 남지 않는다', async () => {
    vi.mocked(deleteCompany).mockResolvedValue(undefined as never)
    await open()
    fireEvent.click(row(MEDICAL.name)!)
    fireEvent.click(button(`${MEDICAL.name} 지우기`))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /^지우기/ }))
    await waitFor(() => expect([window.location.search, search() !== null]).toEqual(['', true]))
    act(() => window.history.forward())
    await waitFor(() => expect(nav.pops).toBeGreaterThan(1))
    await waitFor(() => expect([window.location.search, search() !== null]).toEqual(['', true]))
    cleanup()
    await open({ id: 'c-none' }) // 없는 업체 주소로 들어와도 같다
    expect([window.location.search, search() !== null]).toEqual(['', true])
  })

  it('AC-19311.4: 지우기 답이 늦게 와도 그 사이 고른 다른 업체는 그대로다(컴퓨터 · 폰)', async () => {
    for (const wide of [true, false]) {
      let answer!: () => void
      vi.mocked(deleteCompany).mockReturnValueOnce(new Promise<never>((resolve) => (answer = () => resolve(undefined as never))))
      phone = !wide
      await open()
      fireEvent.click(row(MEDICAL.name)!)
      fireEvent.click(button(`${MEDICAL.name} 지우기`))
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: /^지우기/ }))
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
      if (!wide) await goBack()
      fireEvent.click(row(PHARM.name)!)
      await act(async () => answer())
      expect(title()).toBe(PHARM.name)
      cleanup()
      window.history.replaceState(null, '', '/contacts')
    }
  })

  it('AC-19311.4: 폰을 돌려도 적던 칸과 확인 창이 그대로다', async () => {
    await open({ id: MEDICAL.id })
    fireEvent.click(button('담당자 더하기'))
    const typed = () => (within(screen.getByRole('form', { name: '담당자 더하기' })).getAllByRole('textbox')[0] as HTMLInputElement).value
    fireEvent.change(within(screen.getByRole('form', { name: '담당자 더하기' })).getAllByRole('textbox')[0]!, { target: { value: '새예시' } })
    for (const next of [false, true]) {
      setPhone(next)
      expect(typed()).toBe('새예시')
    }
    fireEvent.click(button('장비 더하기'))
    fireEvent.change(within(screen.getByRole('form', { name: '장비 더하기' })).getAllByRole('textbox')[0]!, { target: { value: '새장비' } })
    fireEvent.click(button(`${MEDICAL.name} 지우기`))
    setPhone(false)
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect((within(screen.getByRole('form', { name: '장비 더하기' })).getAllByRole('textbox')[0] as HTMLInputElement).value).toBe('새장비')
  })

  it('AC-19311.4: 새 업체를 저장하면 그 업체 화면이고, 뒤로 가기는 목록이다', async () => {
    const added = { ...PHARM, id: 'c-new', name: '예시새업체' }
    vi.mocked(addCompany).mockResolvedValue(added as never)
    await open()
    vi.mocked(loadContacts).mockResolvedValue({ ...BOOK, companies: [...BOOK.companies, added] })
    fireEvent.click(button('업체 더하기'))
    const panel = screen.getByRole('dialog')
    fireEvent.change(within(panel).getByLabelText(/^업체 이름/), { target: { value: added.name } })
    fireEvent.click(within(panel).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(title()).toBe(added.name))
    await goBack()
    expect(row(added.name)).not.toBeNull()
  })

  it('AC-19311.4: 저장 답이 오기 전에 다른 탭으로 갔으면 그 탭 주소를 건드리지 않는다', async () => {
    let answer!: (value: unknown) => void
    vi.mocked(addCompany).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never)
    await open()
    fireEvent.click(button('업체 더하기'))
    const panel = screen.getByRole('dialog')
    fireEvent.change(within(panel).getByLabelText(/^업체 이름/), { target: { value: '예시새업체' } })
    fireEvent.click(within(panel).getByRole('button', { name: '저장' }))
    cleanup()
    window.history.pushState(null, '', '/dashboard')
    await act(async () => answer({ ...PHARM, id: 'c-new', name: '예시새업체' }))
    expect(window.location.pathname + window.location.search).toBe('/dashboard')
  })

  it('AC-19311.4: 다른 의원을 보는 중이면 쓰기 단추가 없다', async () => {
    await open({ id: MEDICAL.id }, { hospitalId: 'h-view', name: '지어낸의원' } as unknown as Viewing)
    expect(title()).toBe(MEDICAL.name)
    expect(screen.queryAllByRole('button', { name: /(고치기|지우기|더하기)$/ })).toEqual([])
    expect(screen.getByRole('link', { name: '대표 전화 걸기' })).toBeTruthy()
  })

  it('AC-19311.5: 768px 이상이면 두 칸 그대로이고 주소를 바꾸지 않는다. 폭을 오가도 고른 업체가 그대로다', async () => {
    phone = false
    await open()
    const depth = window.history.length
    fireEvent.click(row(PHARM.name)!)
    expect(document.querySelector('[data-contacts-frame] h2')?.textContent).toBe(PHARM.name)
    expect([window.location.search, window.history.length]).toEqual(['', depth])
    expect(screen.queryByRole('button', { name: '목록' })).toBeNull()
    setPhone(true)
    expect(title()).toBe(PHARM.name)
    expect(search()).toBeNull()
    fireEvent.click(button('목록'))
    expect(search()).not.toBeNull()
  })
})
