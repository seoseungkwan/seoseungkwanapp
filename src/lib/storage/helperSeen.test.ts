import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SEEN_WAIT_MS } from '@/lib/autoUpload/helperSeen'
import { keepUisNoted, noteHelperSeen, noteQuietHelper } from './helperSeen'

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

describe('의사랑 도우미 판 적기 (specs/uis-helper-status REQ-20502)', () => {
  const HOUR = 3_600_000

  it('AC-20502.1: 바로 한 번, 이어져 있는 동안 한 시간마다 판만 보내고, 멈추면 더 보내지 않는다', async () => {
    vi.useFakeTimers()
    const stop = keepUisNoted('1.2.0')
    expect(rpc.mock.calls).toEqual([['note_uis_helper_seen', { p_version: '1.2.0' }]])
    await vi.advanceTimersByTimeAsync(HOUR - 1)
    expect(rpc).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(rpc).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(rpc).toHaveBeenCalledTimes(4)
    stop()
    await vi.advanceTimersByTimeAsync(3 * HOUR)
    expect(rpc).toHaveBeenCalledTimes(4)
  })

  it('AC-20502.3: 거절 · 끊김 · 던짐이어도 던지지 않고 다음 때에 다시 적는다', async () => {
    vi.useFakeTimers()
    rpc
      .mockResolvedValueOnce({ data: null, error: { code: '42501' } })
      .mockRejectedValueOnce(new Error('끊김'))
      .mockImplementationOnce(() => { throw new Error('클라이언트 없음') })
    const stop = keepUisNoted('1.2.0')
    await vi.advanceTimersByTimeAsync(3 * HOUR)
    expect(rpc).toHaveBeenCalledTimes(4)
    stop()
  })
})
