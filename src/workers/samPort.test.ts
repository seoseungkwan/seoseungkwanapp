import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSamPort } from './samPort'

const send = (port: ReturnType<typeof createSamPort>, id: string, value: unknown, change: object = {}) => {
  const text = JSON.stringify(value)
  const half = Math.ceil(text.length / 2)
  port.onPort({ type: 'chunk', id, seq: 0, data: text.slice(0, half) })
  port.onPort({ type: 'chunk', id, seq: 1, data: text.slice(half) })
  port.onPort({ type: 'end', id, count: 2, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex'), ...change })
}
afterEach(() => vi.useRealTimers())

describe('SAM점검 통로 포트', () => {
  it('AC-13007.5: 조각을 이어 물은 차례대로 낸다. 늦게 와도 기다린다', async () => {
    const port = createSamPort()
    send(port, 'b', { n: 2 })
    const taken = port.take(['a', 'b'])
    send(port, 'a', { n: 1 })
    expect(await taken).toEqual([{ n: 1 }, { n: 2 }])
  })

  it('AC-13007.5: 하나라도 끊기거나 검사에 걸리면 아무것도 내지 않는다. 이상한 메시지에 멈추지 않는다', async () => {
    const port = createSamPort()
    for (const message of [null, 'x', {}, { type: 'chunk', id: 1 }, { type: 'chunk', id: 'x' }, { type: 'end', id: 'y' }]) port.onPort(message)
    send(port, 'a', { n: 1 })
    port.onPort({ type: 'abort', id: 'b', code: 'E-SAM-GONE' })
    expect(await port.take(['a', 'b'])).toBeNull()
    send(port, 'c', { n: 1 }, { sha256: '0' })
    expect(await port.take(['c'])).toBeNull()
    expect(await port.take(['x'])).toBeNull()
  })

  it('AC-13007.5: 30초 안에 다 오지 않으면 그만 기다린다', async () => {
    vi.useFakeTimers()
    const taken = createSamPort().take(['a'])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await taken).toBeNull()
  })
})
