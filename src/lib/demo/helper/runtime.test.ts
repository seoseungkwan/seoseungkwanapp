import { afterEach, describe, expect, it, vi } from 'vitest'
import { EXTENSION_ID } from '@/lib/bridge/extensionId'
import { HELPER_URL } from '@/lib/bridge/helperUrl'
import { COMMANDS } from '@/lib/bridge/protocol'
import { compareVersions } from '@/lib/bridge/handshake'
import { EXTRA_HELPER, LATEST_HELPER, REVISIT_EXTENSION } from '@/lib/bridge/versions'
import { readPushReply } from '@/lib/revisit/reply'
import type { PortLike } from '@/types/bridge'
import type { DemoPack } from '../types'
import { openBridge, openTestDemo } from './kit.test.data'

// 비트 흉내(specs/demo design.md 7절)를 진짜 통로(lib/bridge)에 물려 본다. 값은 모두 지어낸 것이다
const BIG = JSON.stringify({ v: 1, rows: Array.from({ length: 9_000 }, (_, i) => `김○하 ${i} 무릎 관절염 😀 물리치료`) })
const pack: DemoPack = {
  tables: () => ({ pc_work: [{ month: '2026-12', drafts: { 'k-1': { memo: '처음 메모' } }, done: {} }] }),
  bit: {
    'claim.dates': (args, _db, w) => ({ small: { days: [{ date: args.from, visits: 3, memoInBit: w.doctors.length }] } }), // 원장님 수 = 세계가 건네졌다는 표시
    'stats.rows': () => ({ text: BIG }),
    'claim.month': () => ({ error: 'E-BIT-READ-FAILED' }),
    'claim.memos': () => {
      throw new Error('자료 실수')
    },
  },
}
const open = (extra: Partial<Parameters<typeof openTestDemo>[0]> = {}) => openTestDemo({ packs: [pack], ...extra })
const period = { from: '2026-12-01', to: '2026-12-31' }

/** 통로 없이 확장 포트를 직접 열어 받은 봉투를 모은다 */
function rawPort(demo: ReturnType<typeof open>, id = EXTENSION_ID) {
  const port: PortLike = demo.runtime.connect(id)
  const got: Record<string, unknown>[] = []
  let closed = 0
  port.onMessage.addListener((message) => void got.push(message as Record<string, unknown>))
  port.onDisconnect.addListener(() => void (closed += 1))
  return { port, got, closed: () => closed }
}
const until = (check: () => boolean) => vi.waitFor(() => expect(check()).toBe(true))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AC-14005.1 연결된 도우미', () => {
  it('AC-14005.1: hello는 최신 판으로 답하고 통로가 ready가 된다', async () => {
    const { bridge, close } = await openBridge(open().runtime)
    expect(bridge.state()).toBe('ready')
    expect(await bridge.hello()).toEqual({ state: 'ready', helperVersion: LATEST_HELPER, extensionVersion: REVISIT_EXTENSION, helperUpdateAvailable: false })
    expect(compareVersions(LATEST_HELPER, EXTRA_HELPER)).toBeGreaterThanOrEqual(0) // 특정내역 · 상병 칸을 쓰는 판(dx-input AC-18504.2 · AC-18509.3)
    close()
  })

  it('AC-14005.1: 작은 답은 통로의 검사를 지난다(비트 확인 · 등록 · 묶음의 명령)', async () => {
    const demo = open()
    expect(await demo.ask('bit.check')).toMatchObject({ registered: true, steps: [{ ok: true }, { ok: true }, { ok: true }] })
    expect(await demo.ask('bit.register')).toEqual({ registered: true })
    expect(await demo.ask('claim.dates', period)).toEqual({ days: [{ date: '2026-12-01', visits: 3, memoInBit: 3 }] })
    expect(await demo.ask('erp.open', { job: {} })).toMatchObject({ opened: true })
    // 폰에서 시킨 채우기(phone-erp AC-19406.2)도 창을 열지 않고 답만 준다: 채우는 것은 없음
    expect(await demo.ask('erp.fill', { job: '{}' })).toEqual({ v: 1, started: true, browser: 'chrome' })
    expect(await demo.ask('erp.fillState')).toEqual({ v: 1, state: 'none' })
    expect(await demo.ask('erp.fillStop')).toEqual({ v: 1, ok: true })
  })

  it('AC-14005.1: 큰 답은 256KB 아래 조각으로 오고 조각 수 · 바이트 · 해시가 맞는다', async () => {
    const demo = open()
    expect(await demo.ask('stats.rows', period)).toEqual(JSON.parse(BIG))
    const { port, got } = rawPort(demo)
    port.postMessage({ v: 1, id: 'a', cmd: 'stats.rows', args: period })
    await until(() => got.at(-1)?.type === 'end')
    const chunks = got.filter((message) => message.type === 'chunk').map((message) => String(message.data))
    expect(chunks.length).toBeGreaterThan(1)
    expect(got.at(-1)).toMatchObject({ v: 1, id: 'a', count: chunks.length })
    for (const chunk of chunks) {
      expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(256 * 1024)
      expect(chunk.isWellFormed()).toBe(true)
    }
    expect(chunks.join('')).toBe(BIG)
  })

  it('AC-14005.1: 묶음이 준 오류 번호는 그대로, 묶음의 실수와 자료 없는 명령은 눈에 띄는 번호로 온다', async () => {
    const demo = open()
    await expect(demo.ask('claim.month', period)).rejects.toThrow()
    const { port, got } = rawPort(demo)
    const code = async (cmd: string) => {
      port.postMessage({ v: 1, id: cmd, cmd, args: period })
      await until(() => got.some((message) => message.id === cmd))
      return got.find((message) => message.id === cmd)
    }
    expect(await code('claim.month')).toEqual({ v: 1, id: 'claim.month', type: 'error', code: 'E-BIT-READ-FAILED' })
    expect(await code('claim.memos')).toMatchObject({ type: 'error', code: 'E-DEMO-BROKEN' })
    expect(await code('contact.targets')).toMatchObject({ type: 'error', code: 'E-DEMO-NO-ANSWER' })
    expect(await code('없는 명령')).toMatchObject({ type: 'error', code: 'E-HELPER-UNKNOWN-COMMAND' })
  })

  it('AC-14005.1: 명령 표의 명령은 모두 답이 온다(멈춘 채 기다리게 하지 않는다)', async () => {
    const { port, got } = rawPort(open())
    for (const cmd of COMMANDS) port.postMessage({ v: 1, id: cmd, cmd, args: {} })
    await until(() => COMMANDS.every((cmd) => got.some((message) => message.id === cmd && message.type !== 'chunk')))
  })

  it('AC-14005.1: 끊은 뒤에는 답하지 않고, 우리 확장이 아닌 번호로 열면 바로 끊긴다', async () => {
    const demo = open()
    const mine = rawPort(demo)
    mine.port.postMessage({ v: 1, id: 'a', cmd: 'hello', args: {} })
    mine.port.disconnect()
    const other = rawPort(demo, 'abcdefghijklmnopabcdefghijklmnop')
    other.port.postMessage({ v: 1, id: 'a', cmd: 'hello', args: {} })
    await until(() => other.closed() === 1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(mine.got).toEqual([])
    expect(other.got).toEqual([])
  })

  it('AC-14005.1: ERP 마감처럼 바로 잇기로 열어도(웹소켓) 같은 도우미가 답한다', async () => {
    const demo = open()
    const made: string[] = []
    vi.stubGlobal(
      'WebSocket',
      class extends demo.WebSocket {
        constructor(url: string | URL) {
          super(url)
          made.push(String(url))
        }
      },
    )
    const { bridge, ask, close } = await openBridge(undefined, 'granted')
    expect(made).toEqual([HELPER_URL])
    expect(await bridge.hello()).toEqual({ state: 'ready', helperVersion: LATEST_HELPER, link: 'direct', helperUpdateAvailable: false })
    expect(await ask('claim.dates', period)).toEqual({ days: [{ date: '2026-12-01', visits: 3, memoInBit: 3 }] })
    expect(await ask('stats.rows', period)).toEqual(JSON.parse(BIG))
    close()
  })

  it('AC-14003.3: 도우미 주소가 아닌 웹소켓은 열리지 않고 닫힌다', async () => {
    const socket = new (open().WebSocket)('wss://example.com/live')
    const seen: string[] = []
    socket.onopen = () => void seen.push('open')
    socket.onerror = () => void seen.push('error')
    socket.addEventListener('close', () => void seen.push('close'))
    await until(() => seen.includes('close'))
    expect(seen).toEqual(['error', 'close'])
    expect(socket.readyState).toBe(3)
  })
})

describe('AC-14005.2 비트에 넣기 · 보내기', () => {
  it('AC-14005.2: bit.input은 거절한다. 묶음이 덮지 못한다', async () => {
    await expect(open().ask('bit.input', { items: [] })).rejects.toThrow('E-BRIDGE-REJECTED')
    expect(() => openTestDemo({ packs: [{ bit: { 'bit.input': () => ({ text: '{}' }) } }] })).toThrow(/bit\.input/)
    expect(() => openTestDemo({ packs: [{ bit: { 'store.save': () => ({ small: { saved: true } }) } }] })).toThrow(/store\.save/)
  })

  it('AC-14005.2: 리비짓 넣기는 보내지 않고 예시 숫자만 준다', async () => {
    const demo = open()
    const payload = { v: 1, run: 'manual', from: '2026-12-14', to: '2026-12-14', tagNames: [], tags: {} }
    expect(readPushReply(await demo.ask('revisit.push', { ...payload, dry: true }))).toMatchObject({ dry: true })
    expect(readPushReply(await demo.ask('revisit.push', { ...payload, dry: false }))).toMatchObject({ dry: false, more: false, left: 0 })
  })
})

describe('AC-14004.2 그 PC에 두던 것', () => {
  it('AC-14004.2: 고치던 메모 · 완료 · 장부 · 설정을 적고 다시 읽는다', async () => {
    const demo = open()
    expect(await demo.ask('store.load', { months: ['2026-12'] })).toEqual({
      months: { '2026-12': { drafts: { 'k-1': { memo: '처음 메모' } }, done: {}, journal: {}, sunap: {} } },
    })
    await demo.ask('store.save', { month: '2026-12', done: { 'k-1': true } })
    await demo.ask('store.save', { month: '2026-11', sunap: { '2026-11-02': { cash: 1 } } })
    await demo.ask('store.save', { contact: { a: 1 }, settings: { b: 2 } })
    expect(await demo.ask('store.load', { months: ['2026-12', '2026-11', '2026-10'], contact: true, settings: true })).toEqual({
      months: {
        '2026-12': { drafts: { 'k-1': { memo: '처음 메모' } }, done: { 'k-1': true }, journal: {}, sunap: {} },
        '2026-11': { drafts: {}, done: {}, journal: {}, sunap: { '2026-11-02': { cash: 1 } } },
        '2026-10': { drafts: {}, done: {}, journal: {}, sunap: {} },
      },
      contact: { a: 1 },
      settings: { b: 2 },
    })
    expect(await open().ask('store.load', { contact: true, settings: true })).toEqual({ contact: {}, settings: null })
  })

  it('AC-14004.2: 달 없이 달 칸을 보내면 도우미처럼 거절한다', async () => {
    await expect(open().ask('store.save', { drafts: {} })).rejects.toThrow('E-HELPER-BAD-MESSAGE')
    await expect(open().ask('store.save', { month: '2026-12' })).rejects.toThrow('E-HELPER-BAD-MESSAGE')
  })
})
