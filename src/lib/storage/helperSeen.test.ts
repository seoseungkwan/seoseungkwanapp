import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SEEN_WAIT_MS } from '@/lib/autoUpload/helperSeen'
import { keepUisNoted, noteHelperSeen, noteQuietHelper, noteQuietUis } from './helperSeen'

// 도우미 판 적기 (specs/helper-status REQ-18402). 실제 Supabase에 붙지 않는다
const { rpc, supabaseBrowser } = vi.hoisted(() => {
  const rpc = vi.fn()
  return { rpc, supabaseBrowser: vi.fn(() => ({ rpc })) }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const MARK = 'a'.repeat(64)

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: true, error: null })
  supabaseBrowser.mockReset().mockReturnValue({ rpc })
})

afterEach(() => void vi.useRealTimers())

describe('도우미 판 적기', () => {
  it('AC-18402.2: 로그인한 쪽은 판과 비트 표시만 보낸다', async () => {
    await noteHelperSeen('0.28.0', MARK)
    await noteHelperSeen('0.2.0', null)
    expect(rpc.mock.calls).toEqual([
      ['note_helper_seen', { p_version: '0.28.0', p_bit_mark: MARK }],
      ['note_helper_seen', { p_version: '0.2.0', p_bit_mark: null }],
    ])
  })

  it('AC-18402.1: 조용한 쪽은 준 열쇠 클라이언트로 판만 보내고 로그인 세션을 쓰지 않는다', async () => {
    const quiet = vi.fn().mockResolvedValue({ data: null, error: null })
    await noteQuietHelper({ rpc: quiet } as never, '0.30.0')
    expect(quiet.mock.calls).toEqual([['key_helper_seen', { p_version: '0.30.0' }]])
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it('AC-18402.1 · AC-18402.2: 거절 · 끊김 · 던짐이어도 던지지 않는다', async () => {
    const fails = [() => Promise.resolve({ data: null, error: { code: '42501' } }), () => Promise.reject(new Error('끊김')), () => { throw new Error('클라이언트 없음') }]
    for (const fail of fails) {
      rpc.mockImplementationOnce(fail)
      await expect(noteHelperSeen('0.30.0', MARK)).resolves.toBeUndefined()
      await expect(noteQuietHelper({ rpc: vi.fn(fail) } as never, '0.30.0')).resolves.toBeUndefined()
    }
    supabaseBrowser.mockImplementationOnce(() => { throw new Error('환경 값 없음') })
    await expect(noteHelperSeen('0.30.0', MARK)).resolves.toBeUndefined()
  })

  it('AC-18402.1 · AC-18402.2: 답이 끝없이 안 와도 정한 시간만 기다린다(올리기 · 열쇠 맡기기가 함께 멈추지 않게)', async () => {
    vi.useFakeTimers()
    const never = () => new Promise(() => {})
    rpc.mockImplementationOnce(never)
    const done = vi.fn()
    void Promise.all([noteHelperSeen('0.30.0', MARK), noteQuietHelper({ rpc: vi.fn(never) } as never, '0.30.0')]).then(done)
    await vi.advanceTimersByTimeAsync(SEEN_WAIT_MS - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe('로그인하지 않은 의사랑 PC의 판 적기 (specs/uis-helper-status REQ-20504)', () => {
  it('AC-20504.4: 준 열쇠 클라이언트로 판만 보내고 로그인 세션을 쓰지 않는다', async () => {
    const quiet = vi.fn().mockResolvedValue({ data: null, error: null })
    await noteQuietUis({ rpc: quiet } as never, '1.2.0')
    expect(quiet.mock.calls).toEqual([['uis_key_helper_seen', { p_version: '1.2.0' }]])
    expect(supabaseBrowser).not.toHaveBeenCalled()
  })

  it('AC-20504.3: 거절 · 끊김 · 던짐이어도 던지지 않고, 답이 끝없이 안 와도 정한 시간만 기다린다', async () => {
    const fails = [() => Promise.resolve({ data: null, error: { code: '42501' } }), () => Promise.reject(new Error('끊김')), () => { throw new Error('클라이언트 없음') }]
    for (const fail of fails) await expect(noteQuietUis({ rpc: vi.fn(fail) } as never, '1.2.0')).resolves.toBeUndefined()
    vi.useFakeTimers()
    const done = vi.fn()
    void noteQuietUis({ rpc: vi.fn(() => new Promise(() => {})) } as never, '1.2.0').then(done)
    await vi.advanceTimersByTimeAsync(SEEN_WAIT_MS - 1)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalledTimes(1)
  })
})

describe('의사랑 도우미 판 적기 (specs/uis-helper-status REQ-20502)', () => {
  const HOUR = 3_600_000
  const MINUTE = 60_000
  const CLINIC = '00000000-0000-4000-8000-000000000001'
  const NOTE = ['note_uis_helper_seen', { p_version: '1.2.0', p_hospital_id: CLINIC }]
  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
  beforeEach(() => void vi.useFakeTimers())

  it('AC-20502.1: 짝을 확인하고 바로 한 번, 이어져 있는 동안 한 시간마다 판과 이어진 병원만 보내고, 멈추면 더 묻지도 보내지도 않는다', async () => {
    const paired = vi.fn(async () => ({}))
    const stop = keepUisNoted('1.2.0', CLINIC, paired)
    await settle()
    expect(rpc.mock.calls).toEqual([NOTE])
    await settle(HOUR - 1)
    expect(rpc).toHaveBeenCalledTimes(1)
    await settle(1)
    expect(rpc).toHaveBeenCalledTimes(2)
    await settle(2 * HOUR)
    expect(rpc).toHaveBeenCalledTimes(4)
    stop()
    await settle(3 * HOUR)
    expect([rpc.mock.calls.length, paired.mock.calls.length]).toEqual([4, 4])
  })

  it('AC-20502.1: 통로가 열린 채 짝을 지웠으면 적지 않고 1분마다 다시 묻다가, 짝이 다시 맞으면 적는다', async () => {
    const paired = vi.fn(async (): Promise<unknown> => ({}))
    const stop = keepUisNoted('1.2.0', CLINIC, paired)
    await settle()
    paired.mockRejectedValue(new Error('E-UIS-NOT-PAIRED'))
    await settle(HOUR + 10 * MINUTE)
    expect(rpc).toHaveBeenCalledTimes(1)
    paired.mockResolvedValue({})
    await settle(MINUTE)
    expect(rpc).toHaveBeenCalledTimes(2)
    stop()
  })

  it('AC-20502.1: 짝을 묻는 사이에 끊기면 늦은 답으로 적지 않는다', async () => {
    let answer: (value: unknown) => void = () => {}
    const stop = keepUisNoted('1.2.0', CLINIC, () => new Promise((resolve) => (answer = resolve)))
    stop()
    answer({})
    await settle(2 * HOUR)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-20502.3: 거절 · 끊김 · 던짐 · 끝없는 답이어도 던지지 않고 다음 때에 다시 적는다', async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { code: '42501' } })
      .mockRejectedValueOnce(new Error('끊김'))
      .mockImplementationOnce(() => { throw new Error('클라이언트 없음') })
      .mockImplementationOnce(() => new Promise(() => {}))
    const stop = keepUisNoted('1.2.0', CLINIC, async () => ({}))
    await settle(4 * HOUR + SEEN_WAIT_MS)
    expect(rpc).toHaveBeenCalledTimes(5)
    stop()
  })
})
