import { afterEach, describe, expect, it, vi } from 'vitest'
import { NO_SETTINGS } from '@/lib/precheck/rules/engine'
import type { SamOptions, SamReply, SamRequest } from '@/types/sam'
import { createSamClient, SamError } from './samClient'

const OPTIONS: SamOptions = { settings: NO_SETTINGS, updates: [], sam: { pairs: [], cuts: [] } }
function fakeWorker(answer: (request: SamRequest) => SamReply | null) {
  const sent: { request: SamRequest; moved: number }[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<SamReply>) => void) | null,
    onerror: null as ((event: unknown) => void) | null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage(request: SamRequest, moved: Transferable[] = []) {
      sent.push({ request, moved: moved.length })
      const reply = answer(request)
      if (reply) queueMicrotask(() => worker.onmessage?.({ data: reply } as MessageEvent<SamReply>))
    },
  }
  return { worker, sent, make: () => worker as unknown as Worker }
}
const file = (name: string, size = 4) => new File([new Uint8Array(size)], name)
const codeOf = (run: Promise<unknown>) => run.then(() => 'ok', (error: unknown) => (error instanceof SamError ? error.code : 'other'))
afterEach(() => vi.useRealTimers())

describe('SAM점검 Worker 입구', () => {
  it('AC-13005.9: 바이트만 옮겨 주고 파일 이름은 보내지 않는다', async () => {
    const { sent, make } = fakeWorker((request) => ({ id: request.id, ok: true, value: null }))
    await createSamClient(make).check([file('가상환자01_청구.GHP'), file('b.car')], OPTIONS)
    expect(sent[0].moved).toBe(2)
    expect(JSON.stringify(sent[0].request)).not.toMatch(/가상환자|GHP|car/)
  })

  it('AC-13001.3: 12개를 넘거나 32MB를 넘으면 Worker를 부르지 않는다', async () => {
    const { sent, make } = fakeWorker(() => null)
    const client = createSamClient(make)
    const big = file('a')
    Object.defineProperty(big, 'size', { value: 32 * 1024 * 1024 + 1 })
    expect(await codeOf(client.check(Array.from({ length: 13 }, () => file('a')), OPTIONS))).toBe('E-SAM-TOO-BIG')
    expect(await codeOf(client.check([big], OPTIONS))).toBe('E-SAM-TOO-BIG')
    expect(await codeOf(client.notice(big, null))).toBe('E-SAM-TOO-BIG')
    expect(sent).toHaveLength(0)
  })

  it('AC-13007.5: 통로에 넘길 Worker는 일을 시키는 그 Worker고, 화면은 스트림 번호만 건넨다', async () => {
    const { worker, sent, make } = fakeWorker((request) => ({ id: request.id, ok: true, value: null }))
    const create = vi.fn(make)
    const client = createSamClient(create)
    expect(client.handle()).toBe(worker)
    await client.folder('s1')
    await client.checkFound(['s2', 's3'], OPTIONS)
    expect(create).toHaveBeenCalledTimes(1)
    expect(sent.map((item) => item.request)).toEqual([{ id: 1, kind: 'folder', stream: 's1' }, { id: 2, kind: 'found', streams: ['s2', 's3'], options: OPTIONS }])
  })

  it('AC-13005.9: 실패는 번호만이다. 겹쳐 불러도 제 답을 받는다', async () => {
    const { make } = fakeWorker((request) => (request.kind === 'excel' ? { id: request.id, ok: false, code: 'E-SAM-FAILED' } : { id: request.id, ok: true, value: null }))
    const client = createSamClient(make)
    const [bad, good] = await Promise.all([codeOf(client.excel()), codeOf(client.recheck(OPTIONS))])
    expect([bad, good]).toEqual(['E-SAM-FAILED', 'ok'])
  })

  it('AC-13005.9 · AC-13007.8: 비우면(reset) 다음에 새 Worker를 만들고, 화면을 떠나 닫으면(close) 늦은 일이 와도 다시 만들지 않는다', async () => {
    const { worker, make } = fakeWorker((request) => ({ id: request.id, ok: true, value: null }))
    const create = vi.fn(make)
    const client = createSamClient(create)
    client.handle()
    client.reset()
    expect(worker.terminate).toHaveBeenCalledTimes(1)
    await client.recheck(OPTIONS)
    expect(create).toHaveBeenCalledTimes(2)
    const reading = codeOf(client.check([file('a')], OPTIONS)) // 파일을 읽는 사이에 떠난다
    client.close()
    expect(await reading).toBe('E-SAM-FAILED')
    expect(() => client.handle()).toThrow(SamError)
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('AC-13005.9: 60초 안에 답이 없거나 Worker가 멈추면 끝내고, 다음에는 새로 만든다', async () => {
    vi.useFakeTimers()
    const { worker, make } = fakeWorker(() => null)
    const create = vi.fn(make)
    const client = createSamClient(create)
    const late = codeOf(client.recheck(OPTIONS))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await late).toBe('E-SAM-FAILED')
    expect(worker.terminate).toHaveBeenCalledTimes(1)
    const crash = codeOf(client.recheck(OPTIONS))
    worker.onerror?.({})
    expect(await crash).toBe('E-SAM-FAILED')
    expect(create).toHaveBeenCalledTimes(2)
    client.close()
  })
})
