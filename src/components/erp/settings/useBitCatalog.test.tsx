// @vitest-environment jsdom
import { act, cleanup, configure, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import type { HelperGate } from '@/types/erp'
import { useBitCatalog, type BitCatalogCall } from './useBitCatalog'

// 비트 코드 목록 훅: closing.codes · closing.findCodes를 받은 call로만 부른다(통로는 열지 않는다). 코드 · 이름은 지어낸 값이다

// 여러 시험이 나란히 돌아 PC가 바쁠 때도 시간으로 떨어지지 않게 한다
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 })

afterEach(cleanup)

const CODES = { codes: [{ code: 'CA101', name: '지어낸 주사', visits: 2314 }, { code: 'MT101', name: null, visits: 12 }], kinds: [{ kind: '1', name: '주사' }] }
const FOUND = { codes: [{ code: 'LA358', name: '지어낸 시술' }] }

type Fake = (cmd: string, args: unknown) => Promise<unknown>
const ok: Fake = async (cmd) => (cmd === 'closing.codes' ? CODES : FOUND)

function start(fake: Fake = ok, first: { gate?: HelperGate; open?: boolean } = {}) {
  const call = vi.fn(fake)
  const hook = renderHook((props: { gate: HelperGate; open: boolean }) => useBitCatalog({ call: call as unknown as BitCatalogCall, ...props }), {
    initialProps: { gate: first.gate ?? 'ready', open: first.open ?? true },
  })
  const asked = (cmd: string) => call.mock.calls.filter(([name]) => name === cmd)
  return { ...hook, call, asked, list: () => hook.result.current.list }
}

describe('AC-11413.1 비트 코드 목록(closing.codes)', () => {
  it('AC-11413.1: 도우미가 되고 화면이 열렸을 때 한 번 불러 목록 · 예약 메모 · 이름을 준다', async () => {
    const t = start()
    expect(t.list()).toEqual({ phase: 'loading' })
    await waitFor(() => expect(t.list()).toEqual({ phase: 'ready', ...CODES }))
    expect(t.call.mock.calls).toEqual([['closing.codes', {}]])
    expect(t.result.current.nameOf('ca101')).toBe('지어낸 주사')
    expect(t.result.current.nameOf('MT101')).toBeNull()
    expect(t.result.current.nameOf('없음')).toBeNull()
  })

  it('AC-11413.1: 코드 설정을 열기 전에는 부르지 않고, 연 뒤 닫아도 이어 받아 다시 부르지 않는다', async () => {
    const t = start(ok, { open: false })
    expect(t.call).not.toHaveBeenCalled()
    t.rerender({ gate: 'ready', open: true })
    t.rerender({ gate: 'ready', open: false })
    await waitFor(() => expect(t.list().phase).toBe('ready'))
    t.rerender({ gate: 'ready', open: true })
    expect(t.asked('closing.codes')).toHaveLength(1)
  })

  it.each<[HelperGate, unknown]>([
    ['wait', { phase: 'finding', asking: false }],
    ['ask', { phase: 'finding', asking: true }],
    ['old', { phase: 'off', old: true }],
    ['missing', { phase: 'off', old: false }],
    ['blocked', { phase: 'off', old: false }],
    ['busy', { phase: 'off', old: false }],
    ['error', { phase: 'off', old: false }],
  ])('AC-11413.1: 관문이 %s면 부르지 않고 그 상태를 준다', async (gate, list) => {
    const t = start(ok, { gate })
    await act(async () => {})
    expect(t.call).not.toHaveBeenCalled()
    expect(t.list()).toEqual(list)
    expect(t.result.current.find).toBeNull()
  })

  it('AC-11413.1: 목록을 받은 뒤 도우미가 끊겨도 목록은 남고, 도우미에 묻는 길만 없어진다', async () => {
    const t = start()
    await waitFor(() => expect(t.list().phase).toBe('ready'))
    t.rerender({ gate: 'missing', open: true })
    expect(t.list().phase).toBe('ready')
    expect(t.result.current.find).toBeNull()
  })

  it('AC-11413.1: 명령이 오류로 끝나면 그 번호를 주고, 다시 부를 수 있다', async () => {
    let fail = true
    const t = start(async (cmd, args) => {
      if (fail) throw new BridgeError('E-BIT-READ-FAILED')
      return ok(cmd, args)
    })
    await waitFor(() => expect(t.list()).toEqual({ phase: 'failed', code: 'E-BIT-READ-FAILED' }))
    fail = false
    act(() => t.result.current.retry())
    expect(t.list()).toEqual({ phase: 'loading' })
    await waitFor(() => expect(t.list().phase).toBe('ready'))
  })

  it('AC-11413.1: 도우미가 모르는 명령이면(E-HELPER-UNKNOWN-COMMAND) 옛 판이다', async () => {
    const t = start(async () => {
      throw new BridgeError('E-HELPER-UNKNOWN-COMMAND')
    })
    await waitFor(() => expect(t.list()).toEqual({ phase: 'off', old: true }))
    expect(t.result.current.find).toBeNull()
  })

  it('AC-11413.1: 끊겼다 다시 이어지면 처음부터 받고, 앞 연결의 늦은 답은 쓰지 않는다', async () => {
    const waits: { resolve(value: unknown): void; reject(error: unknown): void }[] = []
    const t = start(() => new Promise((resolve, reject) => void waits.push({ resolve, reject })))
    t.rerender({ gate: 'missing', open: true })
    t.rerender({ gate: 'ready', open: true })
    expect(waits).toHaveLength(2)
    await act(async () => waits[0]!.reject(new BridgeError('E-BRIDGE-DISCONNECTED')))
    expect(t.list()).toEqual({ phase: 'loading' })
    await act(async () => waits[1]!.resolve(CODES))
    expect(t.list().phase).toBe('ready')
  })
})

describe('AC-11413.5 등록 코드 찾기(closing.findCodes)', () => {
  it('AC-11413.5: 글자로 물어 답을 주고, 받은 이름은 칩에 쓰려고 기억한다', async () => {
    const t = start()
    await waitFor(() => expect(t.list().phase).toBe('ready'))
    const find = t.result.current.find!
    let answer: unknown
    await act(async () => {
      answer = await find('LA')
    })
    expect(t.asked('closing.findCodes')).toEqual([['closing.findCodes', { text: 'LA' }]])
    expect(answer).toEqual(FOUND)
    expect(t.result.current.nameOf('LA358')).toBe('지어낸 시술')
    expect(t.result.current.find).toBe(find)
  })

  it('AC-11413.5: 오류면 던지지 않고 번호로 답한다', async () => {
    const t = start(async (cmd) => {
      if (cmd === 'closing.codes') return CODES
      throw new Error('원래 글')
    })
    await waitFor(() => expect(t.list().phase).toBe('ready'))
    await expect(t.result.current.find!('LA')).resolves.toEqual({ error: 'E-BRIDGE-REJECTED' })
  })
})
