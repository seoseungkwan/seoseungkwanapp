// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveKakaoChannel } from '@/lib/storage/kakao'
import type { KakaoSettings, SolapiChannel, SolapiTemplate } from '@/types/kakao'
import type { KakaoHelper } from './useKakaoHelper'
import { useSolapi } from './useSolapi'

// 솔라피 채널 · 문구 읽기(spec kakao-alimtalk REQ-11323, design.md 3-8). 도우미 · 저장 층은 흉내 낸다. 채널 · 문구는 모두 지어낸 것이다
vi.mock('@/lib/storage/kakao', () => ({ saveKakaoChannel: vi.fn() }))

const PC = '00112233445566aa'
const LINK = { linked: true, pcTag: PC, sender: null, test: '010-****-1234', sentToday: 0 }
const A: SolapiChannel = { id: 'KA01PF1', name: '가나의원', searchId: '@gana' }
const B: SolapiChannel = { id: 'KA01PF2', name: '다라의원', searchId: '@dara' }
const template = (id: string, channelId: string): SolapiTemplate => ({ id, channelId, name: '예약 확정 안내', state: 'ok', content: '#{환자명}님', title: null, sub: null })
const T1 = template('KA01TP1', A.id)
const T2 = template('KA01TP2', B.id)

const ask = vi.fn()
const talks = (channels: SolapiChannel[], templates: SolapiTemplate[] = [], code: string | null = null) => ({ ok: true, reply: { do: 'talks', code, channels, templates } })
const helperOf = (patch: Partial<KakaoHelper> = {}): KakaoHelper => ({ bit: true, talk: true, patient: true, link: LINK, phones: null, ask, look: vi.fn(), ...patch })
type Props = { helper: KakaoHelper; settings: Pick<KakaoSettings, 'pcTag' | 'channelId'>; open: boolean }
const onSettings = vi.fn()
const start = (patch: Partial<Props> = {}) =>
  renderHook((props: Props) => useSolapi({ ...props, onSettings }), { initialProps: { helper: helperOf(), settings: { pcTag: PC, channelId: A.id }, open: true, ...patch } })
const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))

beforeEach(() => {
  ask.mockReset().mockResolvedValue(talks([A, B], [T1, T2]))
  onSettings.mockReset()
  vi.mocked(saveKakaoChannel).mockReset().mockResolvedValue({ channelId: A.id, channelName: A.name } as KakaoSettings)
})
afterEach(cleanup)

describe('AC-11323.3 보내는 PC에서 설정 · 문구 탭을 열면 읽는다', () => {
  it('AC-11323.3: 탭이 열려 있을 때 talks를 한 번만 묻고 고른 채널의 문구만 준다', async () => {
    const hook = start({ open: false })
    await flush()
    expect(ask).not.toHaveBeenCalled()
    expect(hook.result.current).toMatchObject({ who: 'me', status: 'idle' })
    const props = { helper: helperOf(), settings: { pcTag: PC, channelId: A.id } }
    hook.rerender({ ...props, open: true })
    expect(hook.result.current.status).toBe('reading')
    await flush()
    hook.rerender({ ...props, open: false })
    hook.rerender({ ...props, open: true })
    await flush()
    expect(ask.mock.calls).toEqual([[{ do: 'talks' }]])
    expect(hook.result.current).toMatchObject({ status: 'ready', code: null, channels: [A, B], templates: [T1] })
    expect(saveKakaoChannel).not.toHaveBeenCalled()
  })

  it('AC-11323.3: 채널이 하나뿐이고 아직 안 골랐으면 저절로 골라 번호 · 이름만 저장한다', async () => {
    ask.mockResolvedValue(talks([A], [T1]))
    start({ settings: { pcTag: PC, channelId: null } })
    await flush()
    expect(vi.mocked(saveKakaoChannel).mock.calls).toEqual([[{ id: A.id, name: A.name }]])
    expect(onSettings).toHaveBeenCalledWith({ channelId: A.id, channelName: A.name })
  })

  it('AC-11323.3: 이미 고른 채널이면 다시 저장하지 않고, 여럿이면 사람이 고를 때만 저장한다', async () => {
    ask.mockResolvedValue(talks([A], [T1]))
    start()
    await flush()
    expect(saveKakaoChannel).not.toHaveBeenCalled()
    cleanup()
    ask.mockResolvedValue(talks([A, B], [T1, T2]))
    const hook = start({ settings: { pcTag: PC, channelId: null } })
    await flush()
    expect(saveKakaoChannel).not.toHaveBeenCalled()
    expect(hook.result.current.templates).toEqual([])
    await act(() => hook.result.current.pick('KA01PF9'))
    expect(saveKakaoChannel).not.toHaveBeenCalled()
    await act(() => hook.result.current.pick(B.id))
    expect(vi.mocked(saveKakaoChannel).mock.calls).toEqual([[{ id: B.id, name: B.name }]])
  })

  it('AC-11323.3: 이어 둔 채널이 없으면 빈 목록이고, 고르기 저장이 안 되면 그렇다고 알린다', async () => {
    ask.mockResolvedValue(talks([]))
    const none = start({ settings: { pcTag: PC, channelId: null } })
    await flush()
    expect(none.result.current).toMatchObject({ status: 'ready', channels: [], templates: [] })
    cleanup()
    ask.mockResolvedValue(talks([A], [T1]))
    vi.mocked(saveKakaoChannel).mockRejectedValue(new Error('x'))
    const hook = start({ settings: { pcTag: PC, channelId: null } })
    await flush()
    expect(hook.result.current).toMatchObject({ status: 'ready', picking: false, pickFailed: true })
    expect(onSettings).not.toHaveBeenCalled()
  })
})

describe('AC-11323.5 읽을 수 없는 기기 · 실패', () => {
  it.each([
    ['다른 PC', { link: { ...LINK, pcTag: 'ffffffffffffffff' } }, 'other'],
    ['비트 PC가 아님', { bit: false, link: null, talk: false }, 'other'],
    ['낮은 도우미', { talk: false }, 'old'],
  ] as const)('AC-11323.5: %s이면 묻지 않는다', async (_, patch, who) => {
    const hook = start({ helper: helperOf(patch) })
    await flush()
    act(() => hook.result.current.reload())
    await flush()
    expect(ask).not.toHaveBeenCalled()
    expect(hook.result.current).toMatchObject({ who, status: 'idle', channels: [] })
  })

  it('AC-11323.5: 솔라피가 거절하거나 통로가 끊기면 번호를 알리고, [다시 찾기]로 다시 읽는다', async () => {
    ask.mockResolvedValueOnce(talks([], [], 'E-KAKAO-KEY')).mockResolvedValueOnce({ ok: false, code: '모르는 번호' })
    const hook = start()
    await flush()
    expect(hook.result.current).toMatchObject({ status: 'failed', code: 'E-KAKAO-KEY' })
    act(() => hook.result.current.reload())
    await flush()
    expect(hook.result.current).toMatchObject({ status: 'failed', code: 'E-KAKAO-FAILED' })
    act(() => hook.result.current.reload())
    await flush()
    expect(hook.result.current).toMatchObject({ status: 'ready', code: null, templates: [T1] })
  })

  it('AC-11323.5: 읽는 중에 도우미가 끊기면 늦은 답을 버리고, 다시 이어지면 다시 읽는다', async () => {
    let late: (answer: unknown) => void = () => undefined
    ask.mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
    const settings = { pcTag: PC, channelId: A.id }
    const hook = start()
    hook.rerender({ helper: helperOf({ bit: false, link: null, talk: false }), settings, open: true })
    late(talks([B], [T2]))
    await flush()
    expect(hook.result.current).toMatchObject({ who: 'other', status: 'idle', channels: [] })
    expect(saveKakaoChannel).not.toHaveBeenCalled()
    hook.rerender({ helper: helperOf(), settings, open: true })
    await flush()
    expect(hook.result.current).toMatchObject({ status: 'ready', templates: [T1] })
  })
})
