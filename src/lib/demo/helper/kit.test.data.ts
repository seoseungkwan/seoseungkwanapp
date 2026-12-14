import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { connectScreenBridge, type ParkingBridge } from '@/lib/bridge/workerSink'
import { isSendCommand, isSmallCommand } from '@/lib/bridge/protocol'
import type { CallCommand, ChromeRuntimeLike, CommandName, PatientCommand } from '@/types/bridge'
import { createAssembler } from '@/workers/precheck/assemble'
import { createDemo, installWith, type Demo } from '../install'
import { demoCookie } from '../mode'
import { PACKS } from '../packs'
import type { DemoPack, DemoWorld } from '../types'
import { makeWorld } from '../world'

// 체험 묶음 시험 도구(specs/demo). 시험만 쓴다 — 앱 코드는 이 파일을 부르지 않는다.
//  openTestDemo  화면 없이: 진짜 supabase-js 클라이언트와 진짜 통로(lib/bridge)를 체험 응답기에 물린다
//  openDemoPage  화면 시험(jsdom)에서: 브라우저 통로를 진짜 installDemo로 바꿔 끼우고, Worker를 같은 창 안에서 돌린다

export const TEST_TODAY = '2026-12-14'
export const TEST_URL = 'https://demo-test.supabase.co'
const TEST_KEY = 'anon-test'

export type TestDemo = Demo & {
  client: SupabaseClient
  /** 비트 명령 하나를 진짜 통로로 부른다. 작은 답은 검사를 지난 값, 조각 답은 다 모은(바이트 수 · 해시까지 맞춰 본) JSON, 보내는 명령은 payload 묶음을 args로 */
  ask(cmd: Exclude<CommandName, 'hello'>, args?: Record<string, unknown>): Promise<unknown>
}

/** 통로를 열고 hello까지 마친다. 조각 · 보내기는 Worker 자리에 둔 포트로 오간다 */
export async function openBridge(runtime: ChromeRuntimeLike | undefined, direct?: 'granted'): Promise<{ bridge: ParkingBridge; ask: TestDemo['ask']; close(): void }> {
  const parts = createAssembler()
  const answers = new Map<number, (message: Record<string, unknown>) => void>()
  let port: MessagePort | null = null
  let ticket = 0
  const bridge = connectScreenBridge({
    runtime,
    ...(direct ? { direct } : {}),
    worker: {
      postMessage(_message, transfer) {
        port = transfer[0] as MessagePort
        port.onmessage = ({ data }) => {
          if (data.type === 'chunk') parts.chunk(data.id, data.seq, data.data)
          else if (data.type === 'end') void parts.end(data.id, data.count, data.bytes, data.sha256)
          else if (data.type === 'abort') parts.abort(data.id, data.code)
          else if (data.type === 'sent') answers.get(data.ticket)?.(data)
        }
      },
    },
  })
  const hello = await bridge.hello()
  if (hello.state !== 'ready') throw new Error(`통로가 ${hello.state}`)
  const collect = async (id: string) => {
    const done = await parts.take(id)
    if (!done.ok) throw new Error('조각이 깨졌다')
    return JSON.parse(done.text) as unknown
  }
  return {
    bridge,
    close() {
      bridge.close()
      port?.close()
    },
    async ask(cmd, args = {}) {
      if (isSendCommand(cmd)) {
        const mine = ++ticket
        const sent = await new Promise<Record<string, unknown>>((resolve) => {
          answers.set(mine, resolve)
          port?.postMessage({ type: 'send', ticket: mine, cmd, payload: JSON.stringify(args) })
        })
        if (sent.ok !== true) throw new Error(String(sent.code))
        return typeof sent.id === 'string' ? collect(sent.id) : { saved: true }
      }
      if (isSmallCommand(cmd)) return bridge.call(cmd as CallCommand, args as never)
      const { id } = await bridge.stream(cmd as PatientCommand, args as never)
      return collect(id)
    },
  }
}

/** 체험 응답기 한 벌(화면 없음). packs를 안 주면 진짜 묶음 모두, world를 안 주면 makeWorld(today) */
export function openTestDemo(options: { today?: string; world?: DemoWorld; packs?: readonly DemoPack[]; storage?: Storage | null } = {}): TestDemo {
  const demo = createDemo({
    world: options.world ?? makeWorld(options.today ?? TEST_TODAY),
    packs: options.packs ?? PACKS,
    storage: options.storage ?? null,
    origin: TEST_URL,
  })
  const client = createClient(TEST_URL, TEST_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => (await demo.answer(input, init)) ?? Response.error() },
  })
  let opened: ReturnType<typeof openBridge> | null = null
  return {
    ...demo,
    client,
    ask: async (cmd, args) => {
      opened ??= openBridge(demo.runtime)
      return (await opened).ask(cmd, args)
    },
  }
}

// ── 화면 시험 ───────────────────────────────────────────────────
let loading: Promise<unknown> = Promise.resolve()
let made = 0

/** Worker 파일을 같은 창 안에서 돌린다(jsdom에는 Worker가 없다). 주고받는 값은 진짜처럼 복사한다 */
class InlineWorker extends EventTarget {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onmessageerror: ((event: unknown) => void) | null = null
  private readonly scope: { onmessage: ((event: unknown) => void) | null; postMessage(message: unknown): void }
  private readonly ready: Promise<unknown>
  private alive = true

  constructor(url: URL | string) {
    super()
    const file = /\/(src|@)\/(?:.*\/)?((?:workers|lib)\/[^?]+\.ts)/.exec(String(url))?.[2] ?? `workers/${String(url).split('/').at(-1)?.split('?')[0]}`
    this.scope = {
      onmessage: null,
      postMessage: (message) => {
        const data = structuredClone(message)
        setTimeout(() => {
          if (!this.alive) return
          const event = new MessageEvent('message', { data })
          this.onmessage?.(event)
          this.dispatchEvent(event)
        })
      },
    }
    // Worker 파일을 불러오는 동안 globalThis.self가 이 묶음으로 바뀐다. 그 사이 화면이 self.location · self.setTimeout을 찾아도 되게 창을 뒤에 둔다
    Object.setPrototypeOf(this.scope, globalThis)
    const copy = ++made
    this.ready = loading = loading.then(async () => {
      const before = Object.getOwnPropertyDescriptor(globalThis, 'self')
      Object.defineProperty(globalThis, 'self', { configurable: true, writable: true, value: this.scope })
      try {
        // 부를 때마다 새 Worker가 되게 주소 끝을 바꾼다
        await import(/* @vite-ignore */ `${process.cwd().replaceAll('\\', '/')}/src/${file}?copy=${copy}`)
      } finally {
        if (before) Object.defineProperty(globalThis, 'self', before)
        else Reflect.deleteProperty(globalThis, 'self')
      }
    })
    this.ready.catch((error: unknown) => this.onerror?.(error))
  }

  postMessage(message: unknown, transfer: Transferable[] | { transfer?: Transferable[] } = []): void {
    const ports = (Array.isArray(transfer) ? transfer : (transfer.transfer ?? [])).filter((item): item is MessagePort => 'postMessage' in item)
    const data = ports.length > 0 ? message : structuredClone(message)
    void this.ready.then(() => {
      if (this.alive) this.scope.onmessage?.({ data, ports })
    })
  }

  terminate(): void {
    this.alive = false
  }
}

/**
 * jsdom 창 하나에 체험을 설치한다(시험 파일마다 한 번, beforeAll). 이 뒤 화면 부품을 그리면 묶음의 자료가 보이고, Worker도 같은 창 안에서 돈다.
 * packs를 안 주면 진짜 묶음 모두, world를 안 주면 makeWorld(today)
 */
export async function openDemoPage(options: { today?: string; world?: DemoWorld; packs?: readonly DemoPack[] } = {}): Promise<void> {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', TEST_URL)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', TEST_KEY)
  document.cookie = demoCookie()
  Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: InlineWorker })
  await installWith({ today: TEST_TODAY, ...options })
}
