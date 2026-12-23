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
const nav = vi.hoisted(() => ({ tell: new Set<() => void>() }))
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

beforeEach(() => {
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
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  Reflect.deleteProperty(navigator, 'clipboard')
  Reflect.deleteProperty(window, 'scrollY')
})

async function open(props: { initialCompanyId?: string } = {}, viewing: Viewing | null = null) {
  render(
    <ViewingProvider viewing={viewing}>
      <ContactsScreen {...props} />
    </ViewingProvider>,
  )
  await settle()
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
    scrolled = 640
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
    await waitFor(() => expect(search()).not.toBeNull())
    expect([window.location.search, window.history.length]).toEqual(['', depth]) // 되돌아온 것이지 하나 더 쌓은 것이 아니다
    cleanup()
    window.history.pushState(null, '', `/contacts?c=${MEDICAL.id}`)
    const before = window.history.length
    await open({ initialCompanyId: MEDICAL.id })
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

  it('AC-19311.3: 업체 화면의 차례와 전화 걸기', async () => {
    await open({ initialCompanyId: MEDICAL.id })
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
    await open({ initialCompanyId: TAX.id })
    expect(title()).toBe(TAX.name)
    expect(screen.queryByRole('link', { name: /전화 걸기/ })).toBeNull()
    cleanup()
    touch = false
    await open({ initialCompanyId: MEDICAL.id })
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

  it('AC-19311.4: 다른 의원을 보는 중이면 쓰기 단추가 없다', async () => {
    await open({ initialCompanyId: MEDICAL.id }, { hospitalId: 'h-view', name: '지어낸의원' } as unknown as Viewing)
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
