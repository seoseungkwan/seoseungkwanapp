import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_SETTINGS } from '@/lib/precheck/rules/engine'
import type { AuditOptions, AuditReply, AuditRequest } from '@/types/audit'
import { AuditError, createAuditClient } from './auditClient'

const OPTIONS: AuditOptions = { settings: NO_SETTINGS, updates: [], own: [] }
const OCT = { from: '2026-10-01', to: '2026-10-31' }
let answer: (request: AuditRequest) => AuditReply | null
const made: FakeWorker[] = []

class FakeWorker {
  onmessage: ((event: { data: AuditReply }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onmessageerror: ((event: unknown) => void) | null = null
  terminate = vi.fn()
  sent: { request: AuditRequest; moved: number }[] = []
  constructor(readonly url: URL) {
    made.push(this)
  }
  postMessage(request: AuditRequest, moved: Transferable[] = []) {
    this.sent.push({ request, moved: moved.length })
    const reply = answer(request)
    if (reply) queueMicrotask(() => this.onmessage?.({ data: reply }))
  }
}
const codeOf = (run: Promise<unknown>) => run.then(() => 'ok', (error: unknown) => (error instanceof AuditError ? error.code : 'other'))

beforeEach(() => {
  made.length = 0
  answer = (request) => ({ id: request.id, ok: true, value: null })
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('실사 대비 Worker 입구', () => {
  it('AC-15309.1: 통로에 붙일 Worker는 일을 시키는 이 기능의 Worker 하나고, 화면은 스트림 번호만 건넨다', async () => {
    const client = createAuditClient(vi.fn())
    expect(made).toHaveLength(0)
    expect(client.worker()).toBe(made[0])
    await client.month('2026-10', OCT, 's1', OPTIONS)
    await client.mark('2026-09', 'empty')
    await client.view(['2026-10'], [])
    await client.excel({ what: 'risk', months: ['2026-10'], marks: [], own: [] })
    await client.clearPurchase()
    await client.clear()
    await client.names()
    expect(made).toHaveLength(1)
    expect(made[0].url.href).toMatch(/audit\.worker\.ts$/)
    expect(made[0].sent.map((item) => item.request)).toEqual([
      { id: 1, kind: 'month', month: '2026-10', visible: OCT, stream: 's1', options: OPTIONS },
      { id: 2, kind: 'mark', month: '2026-09', state: 'empty' },
      { id: 3, kind: 'view', months: ['2026-10'], own: [] },
      { id: 4, kind: 'excel', what: 'risk', months: ['2026-10'], marks: [], own: [] },
      { id: 5, kind: 'purchaseClear' },
      { id: 6, kind: 'clear' },
      { id: 7, kind: 'names' },
    ])
  })

  it('AC-15305.2: 엑셀은 바이트를 옮겨 주고, 읽지 못하거나 32MB를 넘으면 Worker를 부르지 않는다', async () => {
    const client = createAuditClient(vi.fn())
    const file = new File([new Uint8Array(4)], '입고.xlsx')
    await client.purchase(file, null)
    expect(made[0].sent).toMatchObject([{ moved: 1, request: { kind: 'purchase', name: '입고.xlsx', pick: null } }])
    const big = new File([new Uint8Array(4)], 'big.xlsx')
    Object.defineProperty(big, 'size', { value: 32 * 1024 * 1024 + 1 })
    const gone = new File([new Uint8Array(4)], 'gone.xlsx')
    gone.arrayBuffer = () => Promise.reject(new Error('잠김'))
    expect([await codeOf(client.purchase(big, null)), await codeOf(client.purchase(gone, null))]).toEqual(['E-AUDIT-FILE', 'E-AUDIT-FILE'])
    expect(made[0].sent).toHaveLength(1)
  })

  it('AC-15302.3: 실패는 번호만이고 다른 일과 Worker는 그대로다', async () => {
    const onLost = vi.fn()
    answer = (request) => (request.kind === 'month' ? { id: request.id, ok: false, code: 'E-CLAIM-PARTIAL' } : { id: request.id, ok: true, value: null })
    const client = createAuditClient(onLost)
    expect(await Promise.all([codeOf(client.month('2026-10', OCT, 's1', OPTIONS)), codeOf(client.mark('2026-10', 'failed'))])).toEqual(['E-CLAIM-PARTIAL', 'ok'])
    expect(onLost).not.toHaveBeenCalled()
    expect(made[0].terminate).not.toHaveBeenCalled()
  })

  it('AC-15302.3: Worker가 죽으면 기다리던 일을 모두 끝내고 onLost를 한 번만 부른다. 다음에는 새로 만든다', async () => {
    const onLost = vi.fn()
    answer = () => null
    const client = createAuditClient(onLost)
    const waiting = [codeOf(client.view([], [])), codeOf(client.month('2026-10', OCT, 's1', OPTIONS))]
    made[0].onerror?.({})
    made[0].onmessageerror?.({})
    expect(await Promise.all(waiting)).toEqual(['E-AUDIT-FAILED', 'E-AUDIT-FAILED'])
    expect(onLost).toHaveBeenCalledTimes(1)
    expect(made[0].terminate).toHaveBeenCalledTimes(1)
    answer = (request) => ({ id: request.id, ok: true, value: null })
    expect(await codeOf(client.clear())).toBe('ok')
    made[0].onerror?.({}) // 버린 Worker가 늦게 낸 오류는 새 Worker를 건드리지 않는다
    expect([made.length, onLost.mock.calls.length, made[1].terminate.mock.calls.length]).toEqual([2, 1, 0])
  })

  it('AC-15302.3: 일을 건네지 못하면 그 일만 실패하고, 읽어 둔 달이 든 Worker는 그대로다', async () => {
    const onLost = vi.fn()
    const client = createAuditClient(onLost)
    client.worker()
    made[0].postMessage = () => {
      throw new Error('못 건넴')
    }
    expect(await codeOf(client.clear())).toBe('E-AUDIT-FAILED')
    expect([onLost.mock.calls.length, made[0].terminate.mock.calls.length]).toEqual([0, 0])
  })

  it('AC-15302.3: 한 일이 180초를 넘으면 Worker를 끝낸다', async () => {
    vi.useFakeTimers()
    const onLost = vi.fn()
    answer = () => null
    const late = codeOf(createAuditClient(onLost).month('2026-10', OCT, 's1', OPTIONS))
    await vi.advanceTimersByTimeAsync(179_999)
    expect(onLost).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await late).toBe('E-AUDIT-FAILED')
    expect(onLost).toHaveBeenCalledTimes(1)
  })

  it('AC-15302.3: 화면을 떠나 닫으면 onLost 없이 끝내고 늦은 일이 와도 다시 만들지 않는다', async () => {
    const onLost = vi.fn()
    const client = createAuditClient(onLost)
    client.worker()
    const reading = codeOf(client.purchase(new File([new Uint8Array(4)], '입고.xlsx'), null)) // 파일을 읽는 사이에 떠난다
    client.close()
    expect(await reading).toBe('E-AUDIT-FAILED')
    expect(() => client.worker()).toThrow(AuditError)
    expect([made.length, made[0].terminate.mock.calls.length, onLost.mock.calls.length]).toEqual([1, 1, 0])
  })
})
