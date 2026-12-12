// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bitAll, sampleDay } from '@/lib/erp/erp.test.data'
import { toGroups } from '@/lib/erp/settings'
import { BridgeError } from '@/lib/bridge/protocol'
import type { ClosingDay, ClosingDayArgs } from '@/types/closing'
import type { BitErpSettings } from '@/types/erp'
import { useBitList, type ClosingCall } from './useBitList'

// 날마다 하나씩 closing.day를 부르는 훅(specs/erp-tab design.md 7절). 통로는 열지 않고 call을 받는다. 숫자는 지어낸 값뿐이다

afterEach(cleanup)

type Waiting = { args: ClosingDayArgs; ok(day?: unknown): Promise<void>; fail(error: unknown): Promise<void> }

/** 부른 차례대로 쌓이고, 시험이 하나씩 답하는 가짜 통로 */
function fakeCall() {
  const calls: Waiting[] = []
  const call = vi.fn(
    (cmd: 'closing.day', args: ClosingDayArgs) =>
      new Promise<ClosingDay>((resolve, reject) => {
        expect(cmd).toBe('closing.day')
        calls.push({
          args,
          ok: (day = sampleDay(args.date)) => act(async () => resolve(day as ClosingDay)),
          fail: (error) => act(async () => reject(error)),
        })
      }),
  )
  return { call: call as ClosingCall, calls }
}

type Props = { ready: boolean; settings: BitErpSettings | null }
function setup(props: Partial<Props> = {}) {
  const fake = fakeCall()
  const hook = renderHook((p: Props) => useBitList({ call: fake.call, ...p }), { initialProps: { ready: true, settings: bitAll(), ...props } })
  const begin = (from: string, to: string) => act(async () => hook.result.current.start(from, to))
  const now = () => hook.result.current
  return { ...fake, ...hook, begin, now }
}

const datesOf = (days: readonly ClosingDay[]) => days.map((day) => day.date)

describe('차례로 세기', () => {
  it('AC-11410.3: 날마다 하나씩, 앞 답이 온 뒤에 다음 날을 부른다', async () => {
    const { calls, begin, now } = setup()
    expect(now()).toMatchObject({ phase: 'idle', dates: [], answers: [], code: null, stoppedAt: null, madeAt: null, stale: false, canStart: true })

    await begin('2026-11-29', '2026-12-01')
    expect(calls.map((c) => c.args)).toEqual([{ date: '2026-11-29', groups: toGroups(bitAll()) }])
    expect(now()).toMatchObject({ phase: 'loading', dates: ['2026-11-29', '2026-11-30', '2026-12-01'], answers: [] })

    await calls[0]!.ok()
    expect(calls.map((c) => c.args.date)).toEqual(['2026-11-29', '2026-11-30'])
    expect(now().phase).toBe('loading')
    expect(datesOf(now().answers)).toEqual(['2026-11-29'])

    await calls[1]!.ok()
    const before = Date.now()
    await calls[2]!.ok()
    expect(now().phase).toBe('ready')
    expect(datesOf(now().answers)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01'])
    expect(now().used).toEqual(bitAll())
    expect(now().madeAt).toBeGreaterThanOrEqual(before)
    expect(calls).toHaveLength(3)
  })

  it('AC-11410.3: [그만두기]면 처음 상태로 돌아가고, 그 뒤에 온 답은 버린다', async () => {
    const { calls, begin, now } = setup()
    await begin('2026-11-01', '2026-11-03')
    await calls[0]!.ok()
    act(() => now().cancel())
    expect(now()).toMatchObject({ phase: 'idle', dates: [], answers: [], madeAt: null })

    await calls[1]!.ok()
    expect(now()).toMatchObject({ phase: 'idle', answers: [] })
    expect(calls).toHaveLength(2)
  })

  it('AC-11410.3: 그만둔 요청이 아직 안 끝났으면 끝난 뒤에 새 기간을 부른다(한 번에 하나)', async () => {
    const { calls, begin, now } = setup()
    await begin('2026-11-01', '2026-11-03')
    act(() => now().cancel())
    await begin('2026-10-05', '2026-10-05')
    expect(now()).toMatchObject({ phase: 'loading', dates: ['2026-10-05'] })
    expect(calls).toHaveLength(1)

    await calls[0]!.ok()
    expect(calls.map((c) => c.args.date)).toEqual(['2026-11-01', '2026-10-05'])
    await calls[1]!.ok()
    expect(now().phase).toBe('ready')
    expect(datesOf(now().answers)).toEqual(['2026-10-05'])
  })

  it('AC-11410.4: 통로가 준비되지 않았거나 설정을 아직 못 읽었으면 명령을 부르지 않는다', async () => {
    for (const props of [{ ready: false }, { settings: null }]) {
      const { calls, begin, now } = setup(props)
      expect(now().canStart).toBe(false)
      await begin('2026-11-01', '2026-11-01')
      expect(calls).toHaveLength(0)
      expect(now().phase).toBe('idle')
      cleanup()
    }
  })
})

describe('답 모양', () => {
  it('AC-11402.2: 부른 날짜와 다른 날의 답은 E-BRIDGE-BAD-REPLY로 멈추고 쓰지 않는다', async () => {
    const { calls, begin, now } = setup()
    await begin('2026-11-01', '2026-11-02')
    await calls[0]!.ok()
    await calls[1]!.ok(sampleDay('2026-11-01'))
    expect(now()).toMatchObject({ phase: 'error', code: 'E-BRIDGE-BAD-REPLY', stoppedAt: '2026-11-02' })
    expect(datesOf(now().answers)).toEqual(['2026-11-01'])
  })

  it('AC-11402.2: 칸이 빠진 답 · 종류가 다른 답도 E-BRIDGE-BAD-REPLY다', async () => {
    const broken: Partial<ClosingDay> = sampleDay('2026-11-01')
    delete broken.money
    for (const reply of [broken, { ...sampleDay('2026-11-01'), inpatientVisits: '0' }, null]) {
      const { calls, begin, now } = setup()
      await begin('2026-11-01', '2026-11-01')
      await calls[0]!.ok(reply)
      expect(now()).toMatchObject({ phase: 'error', code: 'E-BRIDGE-BAD-REPLY', stoppedAt: '2026-11-01', answers: [], madeAt: null })
      cleanup()
    }
  })
})

describe('멈춤과 이어 세기', () => {
  it('AC-11410.5: 오류가 나면 멈춘 날과 번호를 남기고 더 부르지 않으며, 이어 세기는 멈춘 날부터다', async () => {
    const { calls, begin, now } = setup()
    await begin('2026-11-13', '2026-11-15')
    await calls[0]!.ok()
    await calls[1]!.fail(new BridgeError('E-BIT-READ-FAILED'))
    expect(now()).toMatchObject({ phase: 'error', code: 'E-BIT-READ-FAILED', stoppedAt: '2026-11-14' })
    expect(now().madeAt).not.toBeNull()
    expect(datesOf(now().answers)).toEqual(['2026-11-13'])
    expect(calls).toHaveLength(2)

    await act(async () => now().resume())
    expect(now()).toMatchObject({ phase: 'loading', code: null, stoppedAt: null })
    expect(datesOf(now().answers)).toEqual(['2026-11-13'])
    await calls[2]!.ok()
    await calls[3]!.ok()
    expect(calls.map((c) => c.args.date)).toEqual(['2026-11-13', '2026-11-14', '2026-11-14', '2026-11-15'])
    expect(now().phase).toBe('ready')
    expect(datesOf(now().answers)).toEqual(['2026-11-13', '2026-11-14', '2026-11-15'])
  })

  it('AC-11410.5: 번호가 없는 실패는 E-BRIDGE-REJECTED로만 남긴다(원래 오류 글은 옮기지 않는다)', async () => {
    const { calls, begin, now } = setup()
    await begin('2026-11-13', '2026-11-13')
    await calls[0]!.fail(new Error('원래 오류 글'))
    expect(now().code).toBe('E-BRIDGE-REJECTED')
    expect(JSON.stringify(now())).not.toContain('원래 오류 글')
  })

  it('AC-11410.5: 멈춘 사이 코드 설정이 바뀌었으면 섞이지 않게 처음 날부터 새 설정으로 센다', async () => {
    const { calls, begin, now, rerender } = setup()
    await begin('2026-11-13', '2026-11-14')
    await calls[0]!.ok()
    await calls[1]!.fail(new BridgeError('E-BIT-READ-FAILED'))
    const next = bitAll({ picks: { carm: ['NEW1'] } })
    rerender({ ready: true, settings: next })
    await act(async () => now().resume())
    expect(now().answers).toEqual([])
    expect(calls[2]!.args).toEqual({ date: '2026-11-13', groups: toGroups(next) })
  })

  it('AC-11410.4: 통로가 끊긴 채로는 이어 세지 않는다', async () => {
    const { calls, begin, now, rerender } = setup()
    await begin('2026-11-13', '2026-11-13')
    await calls[0]!.fail(new BridgeError('E-BRIDGE-DISCONNECTED'))
    rerender({ ready: false, settings: bitAll() })
    await act(async () => now().resume())
    expect(calls).toHaveLength(1)
    expect(now().phase).toBe('error')
  })
})

describe('낡음과 떠남', () => {
  it('AC-11410.6: 목록을 만든 뒤 코드 설정이 바뀌면 낡고, 되돌리면 낡지 않는다', async () => {
    const { calls, begin, now, rerender } = setup()
    await begin('2026-11-13', '2026-11-13')
    await calls[0]!.ok()
    expect(now().stale).toBe(false)

    // 내용이 같으면(다시 읽어 새 물건이 되었거나 칸 차례만 다름) 낡지 않는다
    const same = bitAll()
    rerender({ ready: true, settings: { ...same, picks: Object.fromEntries(Object.entries(same.picks).reverse()) } })
    expect(now().stale).toBe(false)

    rerender({ ready: true, settings: bitAll({ overlap: 'carm' }) })
    expect(now().stale).toBe(true)
    expect(now().used).toEqual(bitAll())

    rerender({ ready: true, settings: bitAll() })
    expect(now().stale).toBe(false)
  })

  it('AC-11410.6: 세는 도중 바뀐 설정은 그 목록에 섞지 않고, 다 세면 낡은 목록이다', async () => {
    const { calls, begin, now, rerender } = setup()
    await begin('2026-11-13', '2026-11-14')
    rerender({ ready: true, settings: bitAll({ picks: {} }) })
    await calls[0]!.ok()
    expect(calls[1]!.args.groups).toEqual(toGroups(bitAll()))
    await calls[1]!.ok()
    expect(now()).toMatchObject({ phase: 'ready', stale: true })
  })

  it('AC-11410.6: 화면을 떠난 뒤 온 답은 버리고 다음 날을 부르지 않는다', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { calls, begin, unmount } = setup()
    await begin('2026-11-13', '2026-11-15')
    unmount()
    await calls[0]!.ok()
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})
