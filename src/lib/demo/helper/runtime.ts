import { EXTENSION_ID } from '@/lib/bridge/extensionId'
import { HELPER_URL } from '@/lib/bridge/helperUrl'
import { COMMANDS, isRecord, isSendCommand, PROTOCOL } from '@/lib/bridge/protocol'
import { LATEST_HELPER, REVISIT_EXTENSION } from '@/lib/bridge/versions'
import type { ChromeRuntimeLike, CommandName, PortLike } from '@/types/bridge'
import type { DemoStore } from '../store'
import type { BitAnswer, DemoPack, DemoWorld, Row } from '../types'

// 비트 흉내(specs/demo design.md 7절): 크롬 확장 포트와 도우미 창구 웹소켓 자리에 앉아 같은 봉투로 답한다. 진짜 확장 · 도우미는 부르지 않는다.
// 답은 묶음의 bit가 만들고, 여기서는 봉투 · 조각 · 해시와 명령 몇 개(연결 확인, 그 PC에 두던 것, 보내는 일의 예시 답)만 맡는다.
// 묶음이 틀리거나 빠뜨리면 멈춘 채 기다리게 하지 않고 번호로 답한다: E-DEMO-NO-ANSWER(자료 없음) · E-DEMO-BROKEN(자료 만들다 실패)

const CHUNK_BYTES = 256 * 1024
const BAD_MESSAGE = { error: 'E-HELPER-BAD-MESSAGE' } as const

type Bit = NonNullable<DemoPack['bit']>
type Say = (message: Row) => void

// ── 그 PC에 두던 것(달 파일 · 연락 기록 · 설정) ─────────────────
// 체험 표 넷에 둔다: pc_work{month, drafts, done, journal} · pc_sunap{month, sunap} · pc_contact{id:'pc', value} · pc_settings{id:'pc', value}.
// 처음 값(고치던 메모 등)은 묶음이 이 표의 줄로 준다. 줄이 없으면 도우미처럼 빈 것이다

function loadStore(args: Row, db: DemoStore): BitAnswer {
  const out: Row = {}
  if (Array.isArray(args.months)) {
    const of = (table: string, month: unknown): Row => db.rows(table).find((row) => row.month === month) ?? {}
    out.months = Object.fromEntries(
      args.months.map((month) => {
        const { drafts = {}, done = {}, journal = {} } = of('pc_work', month)
        return [month, { drafts, done, journal, sunap: of('pc_sunap', month).sunap ?? {} }]
      }),
    )
  }
  const one = (table: string) => db.rows(table)[0]?.value
  if (args.contact === true) out.contact = one('pc_contact') ?? {}
  if (args.settings === true) out.settings = one('pc_settings') ?? null
  return { text: JSON.stringify(out) }
}

function saveStore(args: Row, db: DemoStore): BitAnswer {
  const { month, drafts, done, journal, sunap, contact, settings } = args
  const inMonth = [drafts, done, journal, sunap].some((part) => part !== undefined)
  // 달은 달 칸이 있을 때만, 달 칸은 달이 있을 때만(도우미와 같음)
  if (inMonth !== (typeof month === 'string') || Object.keys(args).length === 0) return BAD_MESSAGE
  const put = (table: string, on: string, row: Row) => void db.upsert(table, [row], { on: [on], ignore: false })
  // 보낸 칸만 통째로 바꾼다. 넣은 기록(journal)은 도우미가 스스로 적는 칸이라 받지 않는다
  if (drafts !== undefined || done !== undefined) put('pc_work', 'month', { month, drafts, done })
  if (sunap !== undefined) put('pc_sunap', 'month', { month, sunap })
  if (contact !== undefined) put('pc_contact', 'id', { id: 'pc', value: contact })
  if (settings !== undefined) put('pc_settings', 'id', { id: 'pc', value: settings })
  return { small: { saved: true } }
}

// ── 묶음이 안 주면 쓰는 답(묶음의 bit가 먼저다) ──────────────────
const DEFAULTS: Bit = {
  'bit.check': () => ({
    small: { steps: ['find', 'db', 'registration'].map((name) => ({ name, ok: true })), registered: true, institutionCode: '00000000' },
  }),
  'bit.register': () => ({ small: { registered: true } }),
  // 보내지 않고 예시 숫자만(lib/revisit/reply.ts readPushReply의 모양)
  'revisit.push': ({ dry }) => ({
    text: JSON.stringify(
      dry === true
        ? { v: 1, dry: true, picked: 42, visit: 38, tagOnly: 4, batches: 1 }
        : { v: 1, dry: false, picked: 42, visit: 38, tagOnly: 4, sent: 42, created: 6, updated: 31, same: 5, noPhone: 0, rejected: 0, duplicate: 0, left: 0, more: false },
    ),
  }),
  // 창을 열지 않고 연 것처럼 답한다
  'erp.open': () => ({ small: { v: 1, opened: true, browser: 'chrome' } }),
  // 폰에서 시킨 채우기도 같다: 넘긴 것처럼 답하고 실제로 채우는 것은 늘 없음
  'erp.fill': () => ({ small: { v: 1, started: true, browser: 'chrome' } }),
  'erp.fillState': () => ({ small: { v: 1, state: 'none' } }),
  'erp.fillStop': () => ({ small: { v: 1, ok: true } }),
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** UTF-8 글자 가운데를 자르지 않고 256KB씩 */
function* chunksOf(bytes: Uint8Array): Generator<string> {
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  for (let from = 0; from < bytes.length || from === 0; ) {
    let to = Math.min(from + CHUNK_BYTES, bytes.length)
    while (to < bytes.length && (bytes[to] & 0xc0) === 0x80) to -= 1
    yield decoder.decode(bytes.subarray(from, to))
    if (to === from) return
    from = to
  }
}

export type DemoHelper = { runtime: ChromeRuntimeLike & { sendMessage(): void }; WebSocket: new (url: string | URL) => WebSocket }

export function createHelper({ db, world, bit }: { db: DemoStore; world: DemoWorld; bit: Bit }): DemoHelper {
  const hello = (link: 'extension' | 'direct') =>
    link === 'direct'
      ? { helperVersion: LATEST_HELPER, protocol: PROTOCOL, link }
      : { helperVersion: LATEST_HELPER, protocol: PROTOCOL, extensionVersion: REVISIT_EXTENSION, extensionProtocol: PROTOCOL }

  function work(link: 'extension' | 'direct', cmd: string, given: Row): BitAnswer {
    if (cmd === 'hello') return { small: hello(link) }
    if (!(COMMANDS as readonly string[]).includes(cmd)) return { error: 'E-HELPER-UNKNOWN-COMMAND' }
    if (cmd === 'bit.input') return { error: 'E-BRIDGE-REJECTED' } // 체험은 비트에 넣지 않는다(AC-14005.2)
    let args = given
    if (isSendCommand(cmd)) {
      // Worker가 만든 JSON 글자. 묶음에는 풀어서 준다
      try {
        args = JSON.parse(String(given.payload)) as Row
      } catch {
        return BAD_MESSAGE
      }
      if (!isRecord(args)) return BAD_MESSAGE
    }
    if (cmd === 'store.load') return loadStore(args, db)
    if (cmd === 'store.save') return saveStore(args, db)
    const make = bit[cmd as CommandName] ?? DEFAULTS[cmd as CommandName]
    if (make === undefined) return { error: 'E-DEMO-NO-ANSWER' }
    try {
      return make(args, db, world)
    } catch {
      return { error: 'E-DEMO-BROKEN' }
    }
  }

  async function handle(link: 'extension' | 'direct', message: unknown, say: Say): Promise<void> {
    if (!isRecord(message) || typeof message.id !== 'string' || typeof message.cmd !== 'string') return
    const head = { v: PROTOCOL, id: message.id }
    await Promise.resolve() // 답은 늘 나중에 온다(진짜 통로처럼)
    const answer = work(link, message.cmd, isRecord(message.args) ? message.args : {})
    if ('error' in answer) return say({ ...head, type: 'error', code: answer.error })
    if ('small' in answer) return say({ ...head, type: 'result', data: answer.small })
    const bytes = new TextEncoder().encode(answer.text)
    const hash = await sha256(bytes)
    let count = 0
    for (const data of chunksOf(bytes)) say({ ...head, type: 'chunk', seq: count++, data })
    say({ ...head, type: 'end', count, bytes: bytes.length, sha256: hash })
  }

  const runtime: DemoHelper['runtime'] = {
    connect(id): PortLike {
      const heard: ((message: unknown) => void)[] = []
      const ended: (() => void)[] = []
      let alive = id === EXTENSION_ID
      // 우리 확장이 아닌 번호: 그런 확장이 없는 것처럼 바로 끊긴다
      if (!alive) setTimeout(() => ended.forEach((fn) => fn()))
      const say: Say = (message) => {
        if (alive) heard.forEach((fn) => fn(message))
      }
      return {
        postMessage: (message) => {
          if (alive) void handle('extension', structuredClone(message), say)
        },
        disconnect: () => {
          alive = false
        },
        onMessage: { addListener: (fn) => void heard.push(fn) },
        onDisconnect: { addListener: (fn) => void ended.push(fn) },
      }
    },
    sendMessage() {},
  }

  /** 도우미 창구 자리의 웹소켓. 도우미 주소만 열리고, 다른 주소는 열리지 않고 닫힌다(어디로도 나가지 않는다) */
  class DemoSocket extends EventTarget {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readonly CONNECTING = 0
    readonly OPEN = 1
    readonly CLOSING = 2
    readonly CLOSED = 3
    readonly url: string
    readonly protocol = ''
    readonly extensions = ''
    readonly bufferedAmount = 0
    binaryType: BinaryType = 'blob'
    readyState = 0
    onopen: ((event: Event) => void) | null = null
    onmessage: ((event: MessageEvent) => void) | null = null
    onerror: ((event: Event) => void) | null = null
    onclose: ((event: Event) => void) | null = null

    constructor(url: string | URL) {
      super()
      this.url = new URL(String(url)).href
      const ours = this.url === new URL(HELPER_URL).href
      setTimeout(() => {
        if (this.readyState !== 0) return
        this.readyState = ours ? 1 : 3
        if (ours) return this.fire('open', new Event('open'))
        this.fire('error', new Event('error'))
        this.fire('close', new Event('close'))
      })
    }

    send(text: unknown): void {
      if (this.readyState !== 1) throw new DOMException('아직 열리지 않았어요', 'InvalidStateError')
      void handle('direct', JSON.parse(String(text)), (message) => {
        if (this.readyState === 1) this.fire('message', new MessageEvent('message', { data: JSON.stringify(message) }))
      })
    }

    close(): void {
      if (this.readyState === 3) return
      this.readyState = 3
      setTimeout(() => this.fire('close', new Event('close')))
    }

    private fire(type: 'open' | 'message' | 'error' | 'close', event: Event): void {
      ;(this[`on${type}`] as ((event: Event) => void) | null)?.(event)
      this.dispatchEvent(event)
    }
  }

  return { runtime, WebSocket: DemoSocket as unknown as DemoHelper['WebSocket'] }
}
