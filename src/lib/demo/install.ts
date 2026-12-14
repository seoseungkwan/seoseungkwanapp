import { supabaseEnv } from '@/lib/supabase/env'
import { createAi } from './ai'
import { createFiles, type DemoFiles } from './files'
import { createHelper, type DemoHelper } from './helper/runtime'
import { DEMO_STORE_PREFIX, markDemoInstalled, readDemo } from './mode'
import { collectPacks, PACKS } from './packs'
import { createRest } from './rest'
import type { Ask } from './restQuery'
import { createStore, openKeeper, type DemoStore } from './store'
import type { DemoPack, DemoWorld } from './types'
import { makeWorld } from './world'

// 체험판의 통로 바꿔 끼우기(specs/demo design.md 3절). 화면 부품을 그리기 전에 한 번, 이 창의 바깥 통로(fetch · XMLHttpRequest · 확장 ·
// 웹소켓 · 브라우저 저장소 · 창끼리 신호와 잠금 · 파일 받기)를 모두 체험 것으로 바꾼다. 진짜 화면 코드는 그대로 돌고 바깥으로는 아무것도 안 나간다.
// 진짜 함수는 이 파일 안 변수로만 남는다. 로그인이 아니다 — 진짜 서버에 닿는 열쇠는 하나도 만들지 않는다.
// 화면 Worker는 바꾸지 않는다: 환자 자료 구역이라 네트워크 · 저장소를 쓰지 않고(eslint · guardrails.test.ts), 화면 응답의 CSP connect-src가 'self'뿐이다

export type Demo = DemoHelper & {
  world: DemoWorld
  db: DemoStore
  files: DemoFiles
  /** 저장 · AI 요청이면 체험의 답, 그 밖의 주소면 null */
  answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response | null>
}

/** 체험 뒷단 한 벌. 전역을 건드리지 않는다(시험이 이것만으로 묶음을 물어본다). origin은 저장소 주소 */
export function createDemo(parts: { world: DemoWorld; packs: readonly DemoPack[]; storage: Storage | null; origin: string }): Demo {
  const { world } = parts
  const origin = new URL(parts.origin).origin
  const { tables, files: first, rules, rpc, bit, ai } = collectPacks(parts.packs, world)
  const keeper = openKeeper(parts.storage, world.today)
  const db = createStore({ world, tables, rules, keeper })
  const files = createFiles({ files: first, keeper, origin })
  const rest = createRest({ db, world, rpc, files })
  const app = createAi({ ai, db, world })
  return {
    ...createHelper({ db, world, bit }),
    world,
    db,
    files,
    async answer(input, init) {
      const ask = readAsk(input, init)
      if (ask.url.origin === origin) return rest.answer(ask)
      return ask.url.origin === here().origin && ask.url.pathname.startsWith('/api/') ? app.answer(ask) : null
    },
  }
}

const here = () => new URL(globalThis.location?.href ?? 'http://localhost/')

/** fetch의 인자 둘을 편다(Request로 부른 것도). 주소가 틀리면 진짜처럼 TypeError */
function readAsk(input: RequestInfo | URL, init: RequestInit = {}): Ask {
  const request = typeof input === 'object' && 'headers' in input ? input : null
  return {
    method: (init.method ?? request?.method ?? 'GET').toUpperCase(),
    url: new URL(request?.url ?? String(input), here()),
    headers: new Headers(init.headers ?? request?.headers),
    body: init.body ?? (request ? request.clone().body : null),
  }
}

// ── 갈아 끼울 것들 ──────────────────────────────────────────────

/** 화면을 옮기는 두 일. 시험은 가짜를 준다 */
export type DemoPage = { assign(url: string): void; reload(): void }

type AnyFn = (...args: never[]) => unknown

const refuse = (what: string) => new TypeError(`체험판에서는 바깥으로 나가지 않아요: ${what}`)
const stopped = () => new DOMException('The operation was aborted.', 'AbortError')

function swap(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { configurable: true, enumerable: true, writable: true, value })
}

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    key: (at) => [...map.keys()][at] ?? null,
    getItem: (key) => map.get(String(key)) ?? null,
    setItem: (key, value) => void map.set(String(key), String(value)),
    removeItem: (key) => void map.delete(String(key)),
    clear: () => map.clear(),
  }
}

/** 화면 읽기(RSC)인가 · 미리 읽기인가 */
const isScreen = ({ url, headers }: Ask) => headers.has('rsc') || url.searchParams.has('_rsc')
const isPrefetch = ({ headers }: Ask) =>
  headers.has('next-router-prefetch') || headers.has('next-router-segment-prefetch') || headers.get('purpose') === 'prefetch'
/** 같은 사이트의 정적 파일: 빌드 조각 또는 확장자가 있는 파일 */
const isStatic = ({ url }: Ask) => url.pathname.startsWith('/_next/') || /\.[A-Za-z0-9]+$/.test(url.pathname)

function demoFetch(demo: Demo, real: typeof fetch, page: DemoPage): typeof fetch {
  return async (input, init) => {
    const ask = readAsk(input, init)
    const signal = init?.signal ?? (typeof input === 'object' && 'signal' in input ? input.signal : null)
    const { url, method } = ask
    if (signal?.aborted) throw stopped()
    const answered = await demo.answer(input, init)
    if (signal?.aborted) throw stopped()
    if (answered !== null) return answered
    if (url.protocol === 'data:' || url.protocol === 'blob:') return real(input, init)
    if (url.origin !== here().origin || method !== 'GET') throw refuse(`${method} ${url.origin}${url.pathname}`)
    if (isScreen(ask)) {
      if (readDemo(document.cookie)) return real(input, init)
      // 다른 창에서 로그인해 체험이 끝났다(AC-14003.7): 진짜 화면을 가짜 통로 위에 그리지 않게 페이지를 새로 연다. 새로 열릴 때까지 답하지 않는다
      url.searchParams.delete('_rsc')
      if (isPrefetch(ask)) page.reload()
      else page.assign(url.href)
      return new Promise<never>(() => {})
    }
    if (!isStatic(ask)) throw refuse(`${method} ${url.pathname}`)
    return real(input, init)
  }
}

/** 올리기(서명 주소에 PUT, 진행률 · 멈춤)가 쓰는 XMLHttpRequest. 답은 바꿔 끼운 fetch가 한다 */
function demoXhr(send: typeof fetch): new () => XMLHttpRequest {
  const fire = (target: EventTarget, type: string, size = 0) => {
    const event = new ProgressEvent(type, { lengthComputable: size > 0, loaded: size, total: size })
    ;(target as unknown as Record<string, ((event: Event) => void) | null | undefined>)[`on${type}`]?.(event)
    target.dispatchEvent(event)
  }
  class DemoXhr extends EventTarget {
    readonly upload = new EventTarget()
    readyState = 0
    status = 0
    statusText = ''
    responseText = ''
    responseURL = ''
    responseType = ''
    timeout = 0
    withCredentials = false
    private ask: { method: string; url: string } | null = null
    private readonly headers = new Headers()
    private answered = new Headers()
    private over = false

    get response(): string {
      return this.responseText
    }
    open(method: string, url: string | URL): void {
      this.ask = { method, url: String(url) }
      this.readyState = 1
    }
    setRequestHeader(name: string, value: string): void {
      this.headers.append(name, value)
    }
    getResponseHeader(name: string): string | null {
      return this.answered.get(name)
    }
    getAllResponseHeaders(): string {
      return [...this.answered].map(([name, value]) => `${name}: ${value}\r\n`).join('')
    }
    send(body: XMLHttpRequestBodyInit | null = null): void {
      const { ask } = this
      if (ask === null) throw new DOMException('open을 먼저 불러요', 'InvalidStateError')
      void (async () => {
        const answer = await send(ask.url, { method: ask.method, headers: this.headers, body })
        const text = await answer.text()
        if (this.over) return
        if (body instanceof Blob) fire(this.upload, 'progress', body.size)
        fire(this.upload, 'load')
        Object.assign(this, { status: answer.status, statusText: answer.statusText, responseText: text, responseURL: ask.url, answered: answer.headers })
        this.finish('load')
      })().catch(() => {
        if (!this.over) this.finish('error')
      })
    }
    abort(): void {
      if (this.over || this.ask === null) return
      this.status = 0
      this.finish('abort')
    }
    private finish(type: 'load' | 'error' | 'abort'): void {
      this.over = true
      this.readyState = 4
      fire(this, 'readystatechange')
      fire(this, type)
      fire(this, 'loadend')
    }
  }
  return DemoXhr as unknown as new () => XMLHttpRequest
}

const BLOB_KEEP_MS = 10_000 // 내려받기가 시작된 뒤 주소를 거둔다

function save({ name, blob }: { name: string; blob: Blob }): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), BLOB_KEEP_MS)
}

/** 저장소 주소로 가는 것이면 막고(참) 지어낸 파일을 내려받는다. 없는 파일이면 막기만 한다 */
function takeFile(files: DemoFiles, url: string): boolean {
  if (!files.owns(url)) return false
  const file = files.open(url)
  if (file !== null) save(file)
  return true
}

function swapLocks(locks: LockManager): void {
  const given = DEMO_STORE_PREFIX
  const own = (list: LockInfo[] = []) => list.flatMap((lock) => (lock.name?.startsWith(given) ? { ...lock, name: lock.name.slice(given.length) } : []))
  swap(navigator, 'locks', {
    request: (name: string, ...rest: never[]) => (locks.request as AnyFn).call(locks, ...([given + name, ...rest] as never[])),
    query: async () => {
      const { held, pending } = await locks.query()
      return { held: own(held), pending: own(pending) }
    },
  })
}

function swapPermissions(real: Permissions | undefined): void {
  swap(navigator, 'permissions', {
    // 크롬 '이 기기의 다른 앱과 서비스 접근'은 묻지 않고 허용된 것으로(가짜 도우미에 닿는 길, lib/helperLink/loopback.ts)
    query: async (wanted: PermissionDescriptor) => {
      if (/^(loopback|local)-network/.test(wanted.name)) return Object.assign(new EventTarget(), { name: wanted.name, state: 'granted', onchange: null })
      if (real === undefined) throw refuse(`permission ${wanted.name}`)
      return real.query(wanted)
    },
  })
}

function swapChrome(realm: typeof globalThis, runtime: DemoHelper['runtime']): void {
  const mine = Object.freeze({ runtime: Object.freeze(runtime) })
  // 이미 있는 자리는 성질(지울 수 있나 · 바꿀 수 있나)을 건드리지 않고 값만 바꾼다. 못 바꾸는 자리면 여기서 던진다
  if (Object.getOwnPropertyDescriptor(realm, 'chrome')) Object.defineProperty(realm, 'chrome', { value: mine })
  else swap(realm, 'chrome', mine)
  if ((realm as { chrome?: unknown }).chrome !== mine) throw new Error('chrome을 바꾸지 못했어요')
}

function sessionBox(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** 통로를 모두 바꿔 끼운다. 하나라도 못 바꾸면 던지고 설치됐다고 적지 않는다(화면을 그리지 않는다, AC-14003.5) */
export async function installWith(parts: { today: string; world?: DemoWorld; packs?: readonly DemoPack[]; page?: DemoPage }): Promise<void> {
  const { today, world = makeWorld(today), packs = PACKS } = parts
  const page = parts.page ?? { assign: (url) => window.location.assign(url), reload: () => window.location.reload() }
  const realm: typeof globalThis = window
  const demo = createDemo({ world, packs, storage: sessionBox(), origin: supabaseEnv().url })

  // 1. 로그인한 창과 나누는 자리(AC-14003.4)
  swap(realm, 'localStorage', memoryStorage())
  const closed = () => {
    throw refuse('indexedDB')
  }
  swap(realm, 'indexedDB', { open: closed, deleteDatabase: closed, databases: closed, cmp: closed })
  const Channel = realm.BroadcastChannel
  if (Channel) {
    swap(
      realm,
      'BroadcastChannel',
      class extends Channel {
        constructor(name: string) {
          super(DEMO_STORE_PREFIX + name)
          Object.defineProperty(this, 'name', { value: String(name) })
        }
      },
    )
  }
  if (navigator.locks) swapLocks(navigator.locks)

  // 2 · 3. 확장과 도우미 창구(AC-14003.3)
  swapChrome(realm, demo.runtime)
  swap(realm, 'WebSocket', demo.WebSocket)
  swapPermissions(navigator.permissions)

  // 4. 서버 · AI · 다른 사이트(AC-14003.2)
  const answer = demoFetch(demo, realm.fetch.bind(realm), page)
  swap(realm, 'fetch', answer)
  swap(realm, 'XMLHttpRequest', demoXhr(answer))
  swap(navigator, 'sendBeacon', () => false)

  // 5. 파일 받기(AC-14003.9). 다른 사이트로 가는 보통 링크는 사람이 누른 새 창이라 그대로 둔다
  const open = realm.open.bind(realm)
  swap(realm, 'open', (url?: string | URL, target?: string, features?: string) =>
    url !== undefined && takeFile(demo.files, new URL(String(url), here()).href) ? null : open(url, target, features),
  )
  const onClick = (event: Event) => {
    const link = event.composedPath().find((node) => node instanceof HTMLAnchorElement)
    if (link && takeFile(demo.files, link.href)) event.preventDefault()
  }
  realm.addEventListener('click', onClick, true)
  realm.addEventListener('auxclick', onClick, true)

  markDemoInstalled()
}

let installing: Promise<void> | null = null

/** 이 창에 체험을 설치한다. 두 번 불러도 한 번만 돌고 같은 약속을 준다(실패도 같다 — 새로 고쳐야 다시 해 본다) */
export function installDemo(today: string): Promise<void> {
  installing ??= installWith({ today })
  return installing
}
