import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { claimKey } from './claimKey'

// 로그인 없이 첫 열쇠 (specs/quiet-upload AC-18207.6). 도우미와 서버는 가짜이고 번호 · 숫자는 지어낸 것이다. 서버 판정은 supabase/quietClaim.rls.test.ts가 증명한다
const claimUploadKey = vi.hoisted(() => vi.fn())
vi.mock('@/lib/storage/uploadKey', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/uploadKey')>()), claimUploadKey }))

const TODAY = '2026-12-22'
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const OK = { steps: [{ name: 'db', ok: true }], registered: true, institutionCode: '19990001' }
const dayOf = (date: string) => ({ date, visits: 50, newPatients: 4, returnVisits: 46, total: null, unconfirmed: true })
let check: Record<string, unknown>
let calls: [string, Record<string, unknown>][]
const lane = {
  call: vi.fn(async (cmd: string, args: Record<string, unknown>) => {
    calls.push([cmd, args])
    if (cmd === 'revenue.days') {
      const days = []
      for (let at = args.from as string; at <= (args.to as string); at = addDays(at, 1)) days.push(dayOf(at))
      return { days, codes: [] }
    }
    return typeof args.uploadKey === 'string' ? { ...check, uploadKey: sha(args.uploadKey) } : check
  }),
}
const run = (signal = new AbortController().signal) => claimKey({ lane: lane as never, today: TODAY, signal })
const ranges = () => calls.filter(([cmd]) => cmd === 'revenue.days').map(([, { from, to }]) => [from, to])

beforeEach(() => {
  calls = []
  check = OK
  claimUploadKey.mockReset()
  claimUploadKey.mockResolvedValue(true)
})

describe('claimKey', () => {
  it('AC-18207.6: 어제까지 31일의 {날 · 내원 수 · 신환 수 · 매출 합계}와 비트 표시 · 열쇠의 SHA-256만 보내고, 참이면 원문을 도우미에 맡긴다', async () => {
    const key = await run()
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(ranges()).toEqual([['2026-11-21', '2026-12-21']])
    expect(claimUploadKey).toHaveBeenCalledTimes(1)
    const [mark, hash, days] = claimUploadKey.mock.calls[0]!
    expect([mark, hash]).toEqual([sha('19990001'), sha(key!)])
    expect(days).toHaveLength(31)
    expect(days[0]).toEqual({ day: '2026-11-21', visits: 50, new_patients: 4, total: null })
    expect(calls.at(-1)).toEqual(['bit.check', { uploadKey: key }])
    expect(JSON.stringify(claimUploadKey.mock.calls)).not.toContain(key)
  })

  it('AC-18207.6: 거짓이면 그 앞 31일씩 네 번까지만 묻고, 끝내 모르면 맡기지 않는다', async () => {
    claimUploadKey.mockResolvedValue(false)
    expect(await run()).toBeNull()
    expect(ranges()).toEqual([
      ['2026-11-21', '2026-12-21'],
      ['2026-10-21', '2026-11-20'],
      ['2026-09-20', '2026-10-20'],
      ['2026-08-20', '2026-09-19'],
    ])
    expect(new Set(claimUploadKey.mock.calls.map(([, hash]) => hash)).size).toBe(1)
    expect(calls.filter(([cmd, args]) => cmd === 'bit.check' && 'uploadKey' in args)).toEqual([])
  })

  it('AC-18207.6: 요양기관번호를 주지 않는 비트면 묻지 않고 모르는 것으로 끝낸다', async () => {
    check = { steps: OK.steps, registered: true }
    expect(await run()).toBeNull()
    expect(claimUploadKey).not.toHaveBeenCalled()
    expect(ranges()).toEqual([])
  })

  it('AC-18207.6: 비트에 못 붙음 · 등록 없음 · 서버 끊김 · 도우미가 맡지 못함은 던진다(끝난 것으로 보지 않고 다음에 다시)', async () => {
    check = { ...OK, steps: [{ name: 'db', ok: false }] }
    await expect(run()).rejects.toThrow()
    check = { ...OK, registered: false }
    await expect(run()).rejects.toThrow()
    check = OK
    claimUploadKey.mockRejectedValueOnce(new Error('끊김'))
    await expect(run()).rejects.toThrow()
    lane.call.mockImplementationOnce(async () => OK as never)
    lane.call.mockImplementationOnce(async () => ({ days: [dayOf('2026-12-21')], codes: [] }) as never)
    lane.call.mockImplementationOnce(async () => ({ ...OK, uploadKey: '' }) as never)
    await expect(run()).rejects.toThrow()
  })

  it('AC-18207.6: 묻는 사이 멈추면(사람이 옴) 더 읽지도 맡기지도 않는다', async () => {
    const stop = new AbortController()
    claimUploadKey.mockImplementation(async () => {
      stop.abort()
      return false
    })
    await expect(run(stop.signal)).rejects.toThrow()
    expect(ranges()).toHaveLength(1)
  })
})
