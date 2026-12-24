// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SignOutButton } from './SignOutButton'

// 실제 Supabase에 붙지 않는다. signOut을 부르는지와 그 뒤 어디로 가는지만 본다(보기 끝 stopAdminView도 가짜)
const { signOut, stopAdminView, isDemoInstalled } = vi.hoisted(() => ({ signOut: vi.fn(), stopAdminView: vi.fn(), isDemoInstalled: vi.fn(() => false) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut } }) }))
vi.mock('@/lib/auth/adminView', () => ({ stopAdminView }))
// 이 문서가 체험인지(통로를 바꿔 끼웠는지)만 시험마다 정한다
vi.mock('@/lib/demo/mode', async (original) => ({ ...(await original<typeof import('@/lib/demo/mode')>()), isDemoInstalled }))

// jsdom의 location.assign은 바꿔 끼울 수 없다 → location을 통째로 가짜로
const assign = vi.fn()
const replace = vi.fn()

beforeEach(() => {
  signOut.mockReset()
  signOut.mockResolvedValue({ error: null })
  stopAdminView.mockReset()
  stopAdminView.mockResolvedValue(undefined)
  assign.mockReset()
  replace.mockReset()
  vi.stubGlobal('location', { origin: 'http://localhost:3000', href: 'http://localhost:3000/pending', assign, replace })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('SignOutButton', () => {
  it('AC-003.6: [로그아웃]은 signOut()을 기다린 뒤 /login을 새로 연다(location.assign)', async () => {
    let finish: (value: { error: null }) => void = () => {}
    signOut.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(signOut).toHaveBeenCalledWith() // 기본(전역) 로그아웃 → 갱신 토큰까지 끊는다
    expect(assign).not.toHaveBeenCalled() // signOut을 기다린 뒤에 간다
    finish({ error: null })
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(assign).toHaveBeenCalledTimes(1)
    expect(replace).not.toHaveBeenCalled()
  })

  it.each([
    ['안드로이드 폰 · 태블릿', 5, 'Linux armv81', [{ scope: 'local' }]],
    ['터치 되는 윈도우 PC', 10, 'Win32', []],
    ['맥', 0, 'MacIntel', []],
  ])('AC-20008.5: %s의 [로그아웃]: 폰 · 태블릿만 그 기기의 로그인만 푼다(병원 PC의 늘 연결은 그대로)', async (_, touch, platform, args) => {
    vi.stubGlobal('navigator', Object.create(window.navigator, { maxTouchPoints: { value: touch }, platform: { value: platform } }))
    render(<SignOutButton />)
    screen.getByRole('button', { name: '로그아웃' }).click()
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(signOut).toHaveBeenCalledExactlyOnceWith(...args)
  })

  it('AC-003.6: signOut()이 던져도 /login으로 간다', async () => {
    signOut.mockRejectedValue(new Error('network'))
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
  })

  it('AC-003.6: signOut()이 오류를 돌려줘도 /login으로 간다(오류 내용은 보이지 않는다)', async () => {
    signOut.mockResolvedValue({ error: new Error('session missing') })
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(document.body.textContent).not.toContain('session missing')
  })

  it('AC-003.6: [다른 계정으로 로그인]처럼 글자를 바꿔도 같은 동작', async () => {
    const user = userEvent.setup()
    render(<SignOutButton>다른 계정으로 로그인</SignOutButton>)
    expect(screen.queryByRole('button', { name: '로그아웃' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '다른 계정으로 로그인' }))
    expect(signOut).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
  })

  it('AC-003.6: 링크가 아니라 type="button" 단추이고, 모양은 쓰는 곳이 준 className을 단다', () => {
    render(<SignOutButton className="secondary-look" />)
    const button = screen.getByRole('button', { name: '로그아웃' })
    expect(button.tagName).toBe('BUTTON')
    expect(button.getAttribute('type')).toBe('button')
    expect(button.className).toBe('secondary-look')
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })

  it('AC-003.6: 그리기만 해서는 로그아웃하지도 이동하지도 않는다', () => {
    render(<SignOutButton />)
    expect(signOut).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })

  it('AC-8006.5: 보는 중이 아니면(보기 쿠키 없음) 보기 끝(stopAdminView)을 부르지 않는다', async () => {
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(stopAdminView).not.toHaveBeenCalled()
  })
})

// announce REQ-2758 AC-2758.3: [로그아웃]은 그 탭의 공지 '다음에 보기'(sessionStorage 한 키)를 지운다 — 로그아웃을 부르기 전에.
// 다시 로그인하면 [다음에 보기]한 공지가 다시 뜬다. id는 지어낸 값이다
describe('AC-2758.3 SignOutButton — 공지 다음에 보기 지우기', () => {
  const LATER_KEY = 'ssk-announce-later'
  const IDS = ['0b5c6d7e-1111-4a2b-8c3d-000000000001', '0b5c6d7e-1111-4a2b-8c3d-000000000002']

  beforeEach(() => window.sessionStorage.setItem(LATER_KEY, JSON.stringify(IDS)))
  afterEach(() => {
    window.sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it('AC-2758.3: [로그아웃]을 누르면 signOut()을 부르기 전에 다음에 보기를 지우고 /login으로 간다(다른 sessionStorage 값은 그대로)', async () => {
    window.sessionStorage.setItem('other-key', 'keep')
    const seen: (string | null)[] = []
    signOut.mockImplementation(async () => {
      seen.push(window.sessionStorage.getItem(LATER_KEY))
      return { error: null }
    })
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(seen).toEqual([null])
    expect(window.sessionStorage.getItem(LATER_KEY)).toBeNull()
    expect(window.sessionStorage.getItem('other-key')).toBe('keep')
  })

  it('AC-2758.3: 그리기만 해서는 다음에 보기를 지우지 않는다', () => {
    render(<SignOutButton />)
    expect(window.sessionStorage.getItem(LATER_KEY)).toBe(JSON.stringify(IDS))
  })

  it('AC-2758.3: 브라우저 저장소가 막혀도(지우기가 던짐) 로그아웃하고 /login으로 간다', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('저장소 막힘')
    })
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(signOut).toHaveBeenCalledTimes(1)
  })
})

// admin-view REQ-8006 AC-8006.5: 로그아웃도 보기 쿠키(ssk_view)를 지운다 — 로그아웃을 부르기 전에(다음 로그인이 남의 의원으로 이어지지 않게)
describe('AC-8006.5 SignOutButton — 보기 쿠키 지우기', () => {
  const CLEAR = 'ssk_view=; Path=/; SameSite=Lax; Secure; Max-Age=0'
  let writes: string[] = []

  beforeEach(() => {
    writes = []
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => 'ssk_view=33333333-3333-4333-8333-333333333333',
      set: (text: string) => void writes.push(text),
    })
  })
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).cookie
  })

  it('AC-8006.5: [로그아웃]을 누르면 signOut()을 부르기 전에 보기 쿠키를 지우고, 그 뒤 /login으로 간다', async () => {
    const seen: string[][] = []
    signOut.mockImplementation(async () => {
      seen.push([...writes])
      return { error: null }
    })
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(seen).toEqual([[CLEAR]])
    expect(writes).toEqual([CLEAR])
  })

  it('AC-8006.5: signOut()이 던져도 쿠키는 이미 지웠고 /login으로 간다', async () => {
    signOut.mockRejectedValue(new Error('network'))
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(writes).toEqual([CLEAR])
  })

  it('AC-8006.5: 그리기만 해서는 쿠키를 쓰지 않는다', () => {
    render(<SignOutButton />)
    expect(writes).toEqual([])
    expect(stopAdminView).not.toHaveBeenCalled()
  })

  it('AC-8006.5: 보는 중이면 보기를 끝내고(stopAdminView 한 번 — 쿠키를 지우기 전, 머리가 남아 있을 때) 그 뒤 쿠키를 지우고 signOut한다', async () => {
    const order: string[] = []
    stopAdminView.mockImplementation(async () => {
      order.push(`stop:${writes.length}`)
    })
    signOut.mockImplementation(async () => {
      order.push(`signOut:${writes.length}`)
      return { error: null }
    })
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(stopAdminView).toHaveBeenCalledTimes(1)
    expect(stopAdminView).toHaveBeenCalledWith()
    expect(order).toEqual(['stop:0', 'signOut:1'])
    expect(writes).toEqual([CLEAR])
  })

  it('AC-8006.5: 보기 끝(stopAdminView)이 실패해도 쿠키를 지우고 signOut한 뒤 /login으로 간다(오류는 보이지 않는다)', async () => {
    stopAdminView.mockRejectedValue(new Error('가짜 보기 끝 실패'))
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(writes).toEqual([CLEAR])
    expect(document.body.textContent).not.toContain('가짜 보기 끝 실패')
  })
})

// demo REQ-14001 AC-14001.5(specs/demo design.md 1절): 체험의 [로그아웃]은 체험 쿠키 · 체험에서 적은 것을 지우고 /login으로 간다.
// 체험인지는 쿠키가 아니라 '이 문서가 체험 통로로 바뀌었나'로 가린다 — 진짜로 로그인한 화면에 쿠키만 남았을 때 로그아웃을 건너뛰면 안 된다
describe('AC-14001.5 SignOutButton — 체험 끝내기', () => {
  const CLEAR = 'ssk_demo=; Path=/; SameSite=Lax; Secure; Max-Age=0'
  const DEMO_KEYS = ['ssk-demo:calendar_appts', 'ssk-demo:sunap_edits', 'ssk-demo:@day']
  let cookie = ''
  let writes: string[] = []

  beforeEach(() => {
    cookie = 'ssk_demo=1'
    writes = []
    Object.defineProperty(document, 'cookie', { configurable: true, get: () => cookie, set: (text: string) => void writes.push(text) })
    for (const key of DEMO_KEYS) window.sessionStorage.setItem(key, '[]')
    window.sessionStorage.setItem('other-key', 'keep')
  })
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).cookie
    isDemoInstalled.mockReturnValue(false)
    window.sessionStorage.clear()
    vi.restoreAllMocks()
  })

  const press = async () => {
    const user = userEvent.setup()
    render(<SignOutButton />)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'))
    expect(assign).toHaveBeenCalledTimes(1)
  }

  it('AC-14001.5: 체험이면 쿠키 · 체험 저장 · 공지 다음에 보기를 지우고 /login으로 간다, Supabase 로그아웃 · 보기 끝은 부르지 않는다', async () => {
    isDemoInstalled.mockReturnValue(true)
    window.sessionStorage.setItem('ssk-announce-later', '["x"]')
    await press()
    expect(writes).toEqual([CLEAR])
    expect(Object.keys(window.sessionStorage)).toEqual(['other-key'])
    expect(signOut).not.toHaveBeenCalled()
    expect(stopAdminView).not.toHaveBeenCalled()
  })

  it('AC-14001.5: 저장소가 막혀 있어도 쿠키를 지우고 /login으로 간다', async () => {
    isDemoInstalled.mockReturnValue(true)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('저장소 막힘')
    })
    await press()
    expect(writes).toEqual([CLEAR])
  })

  it('AC-14001.4·AC-14001.5: 체험 통로로 바뀌지 않은 문서에 쿠키만 남았으면 쿠키를 지우고 진짜 로그아웃도 한다(로그인이 남지 않게)', async () => {
    await press()
    expect(writes).toContain(CLEAR)
    expect(Object.keys(window.sessionStorage)).toEqual(['other-key'])
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('AC-14001.5: 체험 쿠키가 없는 진짜 화면의 [로그아웃]은 지금 그대로다(체험 쿠키를 쓰지 않는다)', async () => {
    cookie = 'a=b'
    await press()
    expect(writes.some((text) => text.startsWith('ssk_demo'))).toBe(false)
    expect(signOut).toHaveBeenCalledTimes(1)
  })
})
