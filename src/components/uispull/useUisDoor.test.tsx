// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerBy, fakeLoopback, installFakeHelper } from '@/lib/helperLink/fakeHelper.test.data'
import type { UisState } from '@/types/uisDoor'
import { useUisDoor } from './useUisDoor'

// 화면이 의사랑 도우미에 붙는 단 하나의 갈고리(spec uis-helper AC-18107.4 · .5). 가짜 창구만 쓴다

const STATE: UisState = {
  v: 1,
  busy: null,
  fstat: 'running',
  erp: { auto: { on: true, hour: 19, minute: 30, days: [1], which: 'today', missed: true }, codes: 1, run: null, runs: [] },
  update: { version: '1.1.0', applying: false },
  quiet: { on: true, due: false },
}
const script = {
  answer: answerBy({
    hello: [{ type: 'result', data: { helperVersion: '1.1.0', protocol: 1, link: 'direct' } }],
    'uis.pair': [{ type: 'result', data: { paired: true } }],
    'uis.state': [{ type: 'result', data: STATE }],
  }),
}
let loopback: ReturnType<typeof fakeLoopback>
/** 짝 값(SHA-256)과 허용 물음은 진짜 약속이라 여러 번 돌린다 */
const flush = async () => {
  for (let i = 0; i < 10; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 5))))
}
beforeEach(() => {
  loopback = fakeLoopback('granted')
})
afterEach(() => {
  cleanup()
  loopback.restore()
  vi.unstubAllGlobals()
})

describe('REQ-18107 useUisDoor', () => {
  it('AC-18107.5: 꺼져 있으면(비트 병원 · 체험판 · 보는 중 · 데스크) 묻지도 붙지도 않는다', async () => {
    const helper = installFakeHelper(script)
    const { result } = renderHook(() => useUisDoor({ on: false, hospitalId: 'h-1' }))
    await flush()
    expect(result.current.state).toBe('off')
    expect(helper.sockets).toHaveLength(0)
    expect(loopback.query).not.toHaveBeenCalled()
  })

  it('AC-18107.4: 켜지면 허용된 PC에서 저절로 붙고 상태를 읽는다. 짝 값은 병원 번호의 SHA-256이고 원래 번호는 가지 않는다', async () => {
    const helper = installFakeHelper(script)
    const { result } = renderHook(() => useUisDoor({ on: true, hospitalId: 'h-1' }))
    await flush()
    expect(result.current.state).toBe('ready')
    expect(result.current.status).toEqual(STATE)
    const pair = helper.last().sent.find((e) => e.cmd === 'uis.pair')!
    expect(pair.args.clinic).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(helper.last().sent)).not.toContain('h-1')
  })

  it('AC-18107.4: 아직 prompt면 저절로는 붙지 않고, 누르면(connect) 그때 붙는다', async () => {
    loopback.set('prompt')
    const helper = installFakeHelper(script)
    const { result } = renderHook(() => useUisDoor({ on: true, hospitalId: 'h-1' }))
    await flush()
    expect(result.current.state).toBe('no-helper')
    expect(helper.sockets).toHaveLength(0)
    act(() => result.current.connect())
    await flush()
    expect(result.current.state).toBe('ready')
  })

  it('AC-18102.2: 병원이 바뀌면 앞 통로를 닫고 새 짝으로 다시 붙는다', async () => {
    const helper = installFakeHelper(script)
    const { result, rerender, unmount } = renderHook(({ id }) => useUisDoor({ on: true, hospitalId: id }), { initialProps: { id: 'h-1' } })
    await flush()
    rerender({ id: 'h-2' })
    await flush()
    expect(helper.sockets).toHaveLength(2)
    expect(helper.sockets[0].phase).toBe('closed')
    const [a, b] = helper.sockets.map((s) => s.sent.find((e) => e.cmd === 'uis.pair')!.args.clinic)
    expect(a).not.toBe(b)
    expect(result.current.state).toBe('ready')
    unmount()
    expect(helper.sockets[1].phase).toBe('closed')
  })
})
