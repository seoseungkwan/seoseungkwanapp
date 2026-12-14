// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://n-medi.vercel.app/stats?tab=1" }
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { EXTENSION_ID } from '@/lib/bridge/extensionId'
import { HELPER_URL } from '@/lib/bridge/helperUrl'
import { connectHelper, openHelper } from '@/lib/helperLink/connect'
import { downloadLibraryFile } from '@/lib/storage/library'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { openBridge, TEST_TODAY, TEST_URL } from './helper/kit.test.data'
import { installWith, type DemoPage } from './install'
import { clearDemoCookie, DEMO_USER_ID, demoCookie, isDemoInstalled } from './mode'
import type { DemoPack } from './types'

// 통로 바꿔 끼우기(specs/demo design.md 3절). 진짜 통로 자리에 세는 가짜를 먼저 두고, 설치한 뒤 한 번도 불리지 않음을 본다.
const HERE = 'https://n-medi.vercel.app'
const pack: DemoPack = {
  tables: () => ({ tasks: [{ id: 't1', title: '장갑 주문' }] }),
  bit: { 'closing.codes': () => ({ small: { v: 1 } }) },
  ai: { '/api/ai/report': () => Response.json({ ok: true }) },
  files: () => ({ 'library/guide': { name: '안내.txt', type: 'text/plain', body: '지어낸 안내' } }),
}
const real = {
  fetch: vi.fn<typeof fetch>(async () => new Response('진짜')),
  socket: vi.fn(),
  connect: vi.fn(),
  sendMessage: vi.fn(),
  xhr: vi.fn(),
  channel: vi.fn(),
  posted: vi.fn(),
  lock: vi.fn(async (_name: string, options: unknown, work?: (lock: unknown) => unknown) => (work ?? (options as () => unknown))({ name: _name })),
  locks: vi.fn(async () => ({ held: [{ name: 'ssk-gsheet' }, { name: 'ssk-demo:내 잠금' }], pending: [] })),
  open: vi.fn(() => null),
  beacon: vi.fn(() => true),
  idb: vi.fn(),
  permission: vi.fn(async () => ({ state: 'denied' })),
}
const page = { assign: vi.fn<(url: string) => void>(), reload: vi.fn<() => void>() } satisfies DemoPage
const downloads: { name: string; blob: Blob }[] = []
const blobs = new Map<string, Blob>()
const leaves: string[] = []

const put = (target: object, name: string, value: unknown) => Object.defineProperty(target, name, { configurable: true, writable: true, value })

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', TEST_URL)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-test')
  localStorage.setItem('남의 설정', '그대로')
  document.cookie = demoCookie()
  document.cookie = 'sb-demo-test-auth-token=진짜 세션'
  put(window, 'fetch', real.fetch)
  put(window, 'WebSocket', class { constructor(url: string) { real.socket(url) } })
  // 지울 수 없는 자리여도 값은 바꿀 수 있어야 한다
  Object.defineProperty(window, 'chrome', { configurable: false, enumerable: true, writable: true, value: { runtime: { connect: real.connect, sendMessage: real.sendMessage } } })
  put(window, 'XMLHttpRequest', class { constructor() { real.xhr() } })
  put(window, 'BroadcastChannel', class extends EventTarget {
    readonly #name: string
    onmessage = null
    constructor(name: string) {
      super()
      this.#name = name
      real.channel(name)
    }
    get name() {
      return this.#name
    }
    postMessage(message: unknown) {
      real.posted(this.#name, message)
    }
    close() {}
  })
  put(navigator, 'locks', { request: real.lock, query: real.locks })
  put(navigator, 'permissions', { query: real.permission })
  put(navigator, 'sendBeacon', real.beacon)
  put(window, 'indexedDB', { open: real.idb })
  put(window, 'open', real.open)
  URL.createObjectURL = (blob) => {
    const url = `blob:${HERE}/${blobs.size}`
    blobs.set(url, blob as Blob)
    return url
  }
  URL.revokeObjectURL = () => {}
  // 문서 밖으로 나가려는 누름(막히지 않은 것)을 적고 jsdom이 옮기지 않게 멈춘다
  window.addEventListener('click', (event) => {
    const link = (event.target as Element).closest?.('a')
    if (!link || event.defaultPrevented) return
    event.preventDefault()
    const blob = blobs.get(link.href)
    if (blob) downloads.push({ name: link.download, blob })
    else leaves.push(link.href)
  })
  expect(isDemoInstalled()).toBe(false)
  await installWith({ today: TEST_TODAY, packs: [pack], page })
})

beforeEach(() => {
  document.cookie = demoCookie()
  page.assign.mockClear()
  page.reload.mockClear()
  real.fetch.mockClear()
  downloads.length = 0
  leaves.length = 0
})

afterAll(() => {
  vi.unstubAllEnvs()
})

describe('AC-14003.2 fetch', () => {
  it('AC-14003.2: 저장 · AI는 체험이 답하고, 다른 사이트와 모르는 것은 실패이며 아무것도 나가지 않는다', async () => {
    expect(isDemoInstalled()).toBe(true)
    expect(await (await fetch(`${TEST_URL}/rest/v1/tasks?select=title`)).json()).toEqual([{ title: '장갑 주문' }])
    expect(await (await fetch('/api/ai/report')).json()).toEqual({ ok: true })
    expect((await fetch('/api/ai/모름', { method: 'POST', body: '{}' })).status).toBe(404)
    for (const url of ['https://example.com/a', 'http://127.0.0.1:11434/api/chat', 'https://script.google.com/x', `${HERE.replace('https', 'http')}/a`]) {
      await expect(fetch(url)).rejects.toThrow(TypeError)
    }
    await expect(fetch(new Request(`${HERE}/stats`, { method: 'POST', body: 'x' }))).rejects.toThrow(TypeError)
    await expect(fetch('/stats', { method: 'POST', headers: { 'next-action': 'abc' }, body: '[]' })).rejects.toThrow(TypeError)
    expect(real.fetch).not.toHaveBeenCalled()
  })

  it('AC-14003.2: 같은 사이트의 정적 파일과 화면 읽기만 진짜로 나간다', async () => {
    for (const url of ['/poster/fonts/Pretendard-Bold.subset.woff2', '/_next/static/chunks/a.js', `${HERE}/claim?_rsc=1a`]) {
      expect(await (await fetch(url)).text()).toBe('진짜')
    }
    expect(real.fetch).toHaveBeenCalledTimes(3)
  })

  it('AC-14003.2: 멈춘 요청은 진짜처럼 AbortError다', async () => {
    const stop = new AbortController()
    stop.abort()
    await expect(fetch(`${TEST_URL}/rest/v1/tasks`, { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('AC-14003.7 체험 쿠키가 없어졌을 때', () => {
  const settled = async (request: Promise<unknown>) => {
    let done = false
    void request.then(() => (done = true), () => (done = true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    return done
  }

  it('AC-14003.7: 화면으로 가는 읽기면 그 주소를 새로 열고, 화면을 그리지 않게 답하지 않는다', async () => {
    document.cookie = clearDemoCookie()
    expect(await settled(fetch(`${HERE}/claim?_rsc=1a`, { headers: { RSC: '1' } }))).toBe(false)
    expect(page.assign).toHaveBeenCalledExactlyOnceWith(`${HERE}/claim`)
    expect(page.reload).not.toHaveBeenCalled()
    expect(real.fetch).not.toHaveBeenCalled()
  })

  it('AC-14003.7: 미리 읽기면 옮기지 않고 지금 주소를 새로 연다', async () => {
    document.cookie = clearDemoCookie()
    expect(await settled(fetch(`${HERE}/claim?_rsc=1a`, { headers: { RSC: '1', 'Next-Router-Prefetch': '1' } }))).toBe(false)
    expect(page.assign).not.toHaveBeenCalled()
    expect(page.reload).toHaveBeenCalledTimes(1)
    expect(real.fetch).not.toHaveBeenCalled()
  })

  it('AC-14003.7: 쿠키가 있으면 그대로 읽는다', async () => {
    await fetch(`${HERE}/claim?_rsc=1a`, { headers: { RSC: '1' } })
    expect(real.fetch).toHaveBeenCalledTimes(1)
    expect(page.assign).not.toHaveBeenCalled()
  })
})

describe('AC-14003.3 확장 · 도우미', () => {
  it('AC-14003.3: 화면이 쓰는 두 길(확장 · 바로 잇기)이 체험 도우미에 닿고 진짜는 불리지 않는다', async () => {
    const lane = openHelper({ allowPrompt: false })
    expect((await lane.hello()).state).toBe('ready')
    lane.close()
    const direct = await connectHelper({ allowPrompt: false, route: 'direct' })
    expect(direct?.link).toBe('direct')
    expect((await direct?.bridge.hello())?.link).toBe('direct')
    direct?.bridge.close()
    const { runtime } = (window as unknown as { chrome: { runtime: { connect(id: string): unknown; sendMessage?(...a: unknown[]): unknown } } }).chrome
    runtime.connect(EXTENSION_ID)
    runtime.sendMessage?.(EXTENSION_ID, {})
    new WebSocket(HELPER_URL).close()
    const { close } = await openBridge(undefined, 'granted')
    close()
    expect(real.connect).not.toHaveBeenCalled()
    expect(real.sendMessage).not.toHaveBeenCalled()
    expect(real.socket).not.toHaveBeenCalled()
    expect(real.permission).not.toHaveBeenCalled()
  })

  it('AC-14003.3: 화면 코드가 chrome.runtime을 되돌려 놓지 못한다', () => {
    const { chrome } = window as unknown as { chrome: { runtime: unknown } }
    expect(() => {
      chrome.runtime = { connect: real.connect }
    }).toThrow(TypeError)
  })
})

describe('AC-14003.4 로그인한 창과 나누기', () => {
  it('AC-14003.4: localStorage는 빈 메모리이고 진짜 값을 읽거나 바꾸지 않는다', () => {
    expect(localStorage.getItem('남의 설정')).toBeNull()
    expect(localStorage.length).toBe(0)
    localStorage.setItem('a', '1')
    localStorage.setItem('b', '2')
    expect([localStorage.getItem('a'), localStorage.key(1), localStorage.length]).toEqual(['1', 'b', 2])
    localStorage.removeItem('a')
    localStorage.clear()
    expect(localStorage.length).toBe(0)
  })

  it('AC-14003.4: 창끼리 신호와 잠금은 이름 앞에 ssk-demo:가 붙는다', async () => {
    const channel = new BroadcastChannel('ssk-tabs')
    expect(channel.name).toBe('ssk-tabs')
    channel.postMessage('안녕')
    expect(real.channel.mock.calls.map(([name]) => name)).toEqual(['ssk-demo:ssk-tabs'])
    expect(real.posted).toHaveBeenCalledWith('ssk-demo:ssk-tabs', '안녕')
    expect(await navigator.locks.request('ssk-gsheet', { ifAvailable: true }, () => 7)).toBe(7)
    expect(await navigator.locks.request('ssk-revisit', () => 8)).toBe(8)
    expect(real.lock.mock.calls.map(([name]) => name)).toEqual(['ssk-demo:ssk-gsheet', 'ssk-demo:ssk-revisit'])
    expect((await navigator.locks.query()).held?.map((lock) => lock.name)).toEqual(['내 잠금'])
  })

  it('AC-14003.4: indexedDB는 던지고 sendBeacon은 보내지 않는다', () => {
    expect(() => indexedDB.open('x')).toThrow()
    expect(navigator.sendBeacon('/api/x', 'a')).toBe(false)
    expect(real.idb).not.toHaveBeenCalled()
    expect(real.beacon).not.toHaveBeenCalled()
  })

  it('AC-14003.4: 저장소 클라이언트는 지어낸 세션을 쓰고 로그인 쿠키를 읽지도 바꾸지도 않는다', async () => {
    const before = document.cookie
    const { data } = await supabaseBrowser().auth.getSession()
    expect(data.session?.user.id).toBe(DEMO_USER_ID)
    expect((await supabaseBrowser().from('tasks').select('title')).data).toEqual([{ title: '장갑 주문' }])
    await supabaseBrowser().auth.signOut()
    expect(document.cookie).toBe(before)
    expect(document.cookie).toContain('진짜 세션')
    expect(real.fetch).not.toHaveBeenCalled()
  })
})

describe('AC-14003.9 받기 · 올리기', () => {
  it('AC-14003.9: [받기]를 누르면 저장소 주소로 가지 않고 지어낸 파일을 내려받는다', async () => {
    await downloadLibraryFile({ storagePath: 'guide', fileName: '의원 안내 #1.txt' })
    await vi.waitFor(() => expect(downloads).toHaveLength(1))
    expect(downloads[0].name).toBe('의원 안내 #1.txt')
    expect(await downloads[0].blob.text()).toBe('지어낸 안내')
    expect(leaves).toEqual([])
  })

  it('AC-14003.9: 없는 파일 · 가운데 누름도 저장소로 가지 않고, 다른 사이트 링크는 그대로다', () => {
    const link = document.createElement('a')
    document.body.append(link)
    link.href = `${TEST_URL}/storage/v1/object/sign/library/nope?token=demo`
    link.click()
    expect(leaves).toEqual([])
    const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 })
    link.dispatchEvent(middle)
    expect(middle.defaultPrevented).toBe(true)
    link.href = 'https://www.hira.or.kr/'
    link.click()
    expect(leaves).toEqual(['https://www.hira.or.kr/'])
    link.remove()
  })

  it('AC-14003.9: window.open도 저장소 주소면 내려받고, 다른 주소는 그대로 연다', async () => {
    window.open(`${TEST_URL}/storage/v1/object/sign/library/guide?token=demo`, '_blank')
    expect(real.open).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(downloads.map((file) => file.name)).toEqual(['안내.txt']))
    window.open('https://www.hira.or.kr/', '_blank', 'noopener')
    expect(real.open).toHaveBeenCalledExactlyOnceWith('https://www.hira.or.kr/', '_blank', 'noopener')
  })

  it('AC-14003.2: XMLHttpRequest 올리기도 체험이 답하고 진짜는 불리지 않는다', async () => {
    const signed = await supabaseBrowser().storage.from('library').createSignedUploadUrl('새것')
    const sent: number[] = []
    const xhr = new XMLHttpRequest()
    const done = new Promise<void>((resolve) => {
      xhr.onload = () => resolve()
    })
    xhr.open('PUT', String(signed.data?.signedUrl))
    xhr.setRequestHeader('content-type', 'text/plain')
    xhr.upload.onprogress = (event) => void sent.push(event.loaded)
    xhr.send(new File(['abc'], 'a.txt', { type: 'text/plain' }))
    await done
    expect(xhr.status).toBe(200)
    expect(sent).toEqual([3])
    const failed = new XMLHttpRequest()
    const error = new Promise<string>((resolve) => {
      failed.onerror = () => resolve('error')
    })
    failed.open('PUT', 'https://example.com/a')
    failed.send('x')
    expect(await error).toBe('error')
    const stopped = new XMLHttpRequest()
    const aborted = vi.fn()
    stopped.onabort = aborted
    stopped.onload = aborted
    stopped.open('PUT', String(signed.data?.signedUrl))
    stopped.send('x')
    stopped.abort()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(aborted).toHaveBeenCalledTimes(1)
    expect(real.xhr).not.toHaveBeenCalled()
    expect(real.fetch).not.toHaveBeenCalled()
  })
})

describe('AC-14003.2 설치 함수', () => {
  it('AC-14003.2: installDemo는 두 번 불러도 한 번만 돌고 같은 약속을 준다', async () => {
    const { installDemo } = await import('./install')
    const first = installDemo(TEST_TODAY)
    expect(installDemo(TEST_TODAY)).toBe(first)
    await first
    expect(isDemoInstalled()).toBe(true)
  })

  it('AC-14003.3: chrome을 바꿀 수 없으면 던지고 설치됐다고 적지 않는다', async () => {
    vi.resetModules()
    Object.defineProperty(window, 'chrome', { writable: false, value: { runtime: { connect: real.connect } } })
    const { installDemo } = await import('./install')
    await expect(installDemo(TEST_TODAY)).rejects.toThrow(/chrome/)
    expect((await import('./mode')).isDemoInstalled()).toBe(false)
  })
})
