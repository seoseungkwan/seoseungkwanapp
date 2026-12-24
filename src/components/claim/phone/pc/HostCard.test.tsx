// @vitest-environment jsdom
// 청구 탭의 늘 연결 카드(specs/phone-always REQ-19701 · AC-19704, 시안 PC ①~④). 도우미는 가짜이고 값은 지어낸 것이다
import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import { errorInfo } from '@/lib/errors'
import type { HostSay, PhoneHostDo, PhoneHostState } from '@/types/bridge'
import { AlwaysAsk, HostButton, HostCard } from './HostCard'
import { usePhoneHost } from './usePhoneHost'

const lane = vi.hoisted(() => ({ wants: false }))
vi.mock('../../bitLane', () => ({ wantsLane: () => lane.wants }))

const NOW = Date.parse('2026-12-24T01:00:00Z')
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const TAB = '7f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e6'
const PHONE = { link: LINK, label: 'Android 폰', pairedAt: '2026-12-23T23:30:00.000Z', seen: '2026-12-24T00:59:30.000Z' as string | null }
const TABLET = { link: TAB, label: 'Android 태블릿', pairedAt: '2026-12-24T00:10:00.000Z', seen: '2026-12-24T00:56:10.000Z' as string | null }
const SAY: HostSay = { v: 1, devices: [], wait: false, adding: false, run: null, erp: null, working: false, code: null }
const host = (over: Partial<PhoneHostState> = {}, say: Partial<HostSay> | null = {}): PhoneHostState => ({ on: true, phase: 'up', say: say === null ? null : { ...SAY, ...say }, age: 1, code: null, ...over })
const OFF = host({ on: false, phase: 'off', age: null }, null)

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  lane.wants = false
})

function draw(state: PhoneHostState, code: string | null = null) {
  const onDo = vi.fn()
  return { onDo, ...render(<HostCard host={state} now={NOW} code={code} onDo={onDo} />) }
}
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))

describe('AC-19701.1 켜기 전', () => {
  it('AC-19701.1: 시안 ①의 글과 [늘 연결 켜기]. 누르면 켠다', async () => {
    const onOn = vi.fn()
    const { container } = render(<AlwaysAsk disabled={false} code={null} onOn={onOn} />)
    expect(container.textContent).toBe('웹앱을 닫아도, 다른 화면을 보고 있어도 넣을 수 있게 할까요?늘 연결 켜기')
    await press('늘 연결 켜기')
    expect(onOn).toHaveBeenCalledTimes(1)
  })

  it('AC-19701.4: 켜지 못했으면 그 번호의 오류 카드가 보이고 다시 누를 수 있다', () => {
    render(<AlwaysAsk disabled={false} code="E-PHONE-HOST" onOn={vi.fn()} />)
    expect(screen.getByRole('alert').textContent).toContain(errorInfo('E-PHONE-HOST').what)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '늘 연결 켜기' }).disabled).toBe(false)
  })
})

describe('AC-19701.2 · AC-19701.4 로그인 창', () => {
  it('AC-19701.2: 창이 떠 있는 동안 시안 ②의 글과 [취소]. 취소하면 창을 닫게 한다', async () => {
    const { container, onDo } = draw(host({ phase: 'login' }, null))
    expect(container.textContent).toBe('폰으로 넣기새로 뜬 창에서 로그인해 주세요. 끝나면 그 창은 저절로 닫혀요.취소')
    await press('취소')
    expect(onDo.mock.calls).toEqual([['cancelLogin']])
  })
})

describe('AC-19701.3 켜진 뒤', () => {
  it('AC-19701.3: 시안 ③ 그대로다: 늘 연결됨 · 기기마다 이름과 마지막 연락과 [연결 끊기] · 안내 · [폰 · 태블릿 더 연결하기] · [늘 연결 끄기]', () => {
    const { container } = draw(host({}, { devices: [PHONE, TABLET] }))
    expect(container.textContent).toBe(
      '폰으로 넣기늘 연결됨폰Android 폰 · 12월 24일 연결마지막 연락방금연결 끊기태블릿Android 태블릿 · 12월 24일 연결마지막 연락3분 전연결 끊기웹앱을 닫아도 폰 · 태블릿에서 넣을 수 있어요. PC는 켜져 있고 윈도우에 로그인돼 있어야 해요.폰 · 태블릿 더 연결하기늘 연결 끄기',
    )
  })

  it('AC-19704.2: 카드의 단추는 도우미에게 시킨다(연결 끊기는 그 기기)', async () => {
    const { onDo } = draw(host({}, { devices: [PHONE, TABLET] }))
    await press('Android 태블릿 연결 끊기')
    await press('폰 · 태블릿 더 연결하기')
    expect(onDo.mock.calls).toEqual([['unpair', TAB], ['pair']])
  })

  it('AC-19704.2: 이은 기기가 없으면 [폰 연결하기], 기다리는 중이면 지금 카드의 글과 [취소]다', async () => {
    const first = draw(host())
    await press('폰 연결하기')
    expect(first.onDo.mock.calls).toEqual([['pair']])
    first.unmount()
    const second = draw(host({}, { wait: true }))
    expect(screen.getByText('폰에서 앱 › 청구 › [이 폰 연결]을 누르세요. 숫자가 나오면 아래 창에서 확인해요.')).toBeTruthy()
    await press('취소')
    expect(second.onDo.mock.calls).toEqual([['cancelPair']])
    second.unmount()
    draw(host({}, { devices: [PHONE], adding: true }))
    expect(screen.getByRole('button', { name: '취소' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '폰 · 태블릿 더 연결하기' })).toBeNull()
  })

  it('AC-19704.2: 폰이 시킨 넣기가 도는 중이면 날짜 · 수와 [멈추기]다. 멈추는 중이면 누를 수 없다', async () => {
    const { onDo, unmount } = draw(host({}, { devices: [PHONE], run: { day: '2026-12-23', total: 14, stopping: false } }))
    expect(screen.getByText('넣는 중')).toBeTruthy()
    expect(screen.getByText('폰에서 누른 12월 23일 메모 14명을 넣고 있어요.')).toBeTruthy()
    await press('멈추기')
    expect(onDo.mock.calls).toEqual([['stop']])
    unmount()
    draw(host({}, { devices: [PHONE], run: { day: '2026-12-23', total: 14, stopping: true } }))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '멈추는 중…' }).disabled).toBe(true)
  })

  it('AC-19704.3 · AC-19702.4: 이어 주는 쪽이 알린 번호(막힌 계정 등)와 ERP 채우는 글을 지금 카드처럼 보인다', () => {
    const { unmount } = draw(host({}, { code: 'E-BIT-NOT-REGISTERED' }))
    expect(screen.getByRole('alert').textContent).toContain('E-BIT-NOT-REGISTERED')
    unmount()
    draw(host({}, { devices: [PHONE], erp: { from: '2026-12-20', to: '2026-12-22' } }))
    expect(screen.getByText('폰에서 누른 12월 20일 ~ 12월 22일 ERP 마감일지를 채우고 있어요.')).toBeTruthy()
  })

  it('AC-19701.3: 화면 없는 쪽을 켜는 중(starting)에는 아직 늘 연결됨이라 하지 않고 기기 단추를 막는다. 끌 수는 있다', () => {
    draw(host({ phase: 'starting' }, { devices: [PHONE] }))
    expect(screen.queryByText('늘 연결됨')).toBeNull()
    expect(screen.getByText('켜는 중')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Android 폰 연결 끊기' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '폰 · 태블릿 더 연결하기' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '늘 연결 끄기' }).disabled).toBe(false)
  })
})

describe('AC-19701.5 끄기', () => {
  it('AC-19701.5: [늘 연결 끄기]는 한 번 묻고, 그만두면 그대로, 한 번 더 누르면 끈다', async () => {
    const { onDo } = draw(host({}, { devices: [PHONE] }))
    await press('늘 연결 끄기')
    expect(onDo).not.toHaveBeenCalled()
    const ask = screen.getByRole('group', { name: '늘 연결을 끌까요? 이은 폰 · 태블릿은 모두 끊겨요.' })
    expect(within(ask).getByText('늘 연결을 끌까요? 이은 폰 · 태블릿은 모두 끊겨요.')).toBeTruthy()
    await userEvent.click(within(ask).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('group')).toBeNull()
    await press('늘 연결 끄기')
    await userEvent.click(within(screen.getByRole('group')).getByRole('button', { name: '늘 연결 끄기' }))
    expect(onDo.mock.calls).toEqual([['close']])
  })
})

describe('AC-19704.4 멈춤', () => {
  it('AC-19704.4: 시안 ④ 그대로다. 창은 [다시 로그인]을 누를 때만 뜬다', async () => {
    const { container, onDo } = draw(host({ phase: 'lost' }, { devices: [PHONE] }))
    expect(container.textContent).toBe('폰으로 넣기멈춤로그인이 풀려 폰에서 넣을 수 없어요.[다시 로그인]을 누르면 작은 창이 떠요. 폰은 다시 연결하지 않아도 돼요.다시 로그인늘 연결 끄기')
    expect(onDo).not.toHaveBeenCalled()
    await press('다시 로그인')
    expect(onDo.mock.calls).toEqual([['login']])
  })

  it('AC-19704.4: 도우미가 준 번호가 있으면 함께 보인다', () => {
    draw(host({ phase: 'lost', code: 'E-PHONE-HOST' }))
    expect(screen.getAllByRole('alert').some((card) => card.textContent?.includes('E-PHONE-HOST'))).toBe(true)
  })
})

describe('AC-19704.1 결과 칸의 작은 단추', () => {
  it.each([
    [host({}, { devices: [PHONE] }), '폰늘 연결됨'],
    [host({ phase: 'lost' }), '폰멈춤'],
    [host({}, { devices: [PHONE], run: { day: '2026-12-23', total: 3, stopping: false } }), '폰넣는 중'],
    [host({ phase: 'starting' }), '폰켜는 중'],
  ])('AC-19704.1: 카드와 같은 알약이고 누르면 카드를 연다 %#', async (state, text) => {
    const onOpen = vi.fn()
    render(<HostButton host={state} onOpen={onOpen} />)
    expect(screen.getByRole('button').textContent).toBe(text)
    await userEvent.click(screen.getByRole('button'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })
})

describe('AC-19704.1 도우미에게 묻기', () => {
  beforeEach(() => void vi.useFakeTimers())
  type Call = Parameters<typeof usePhoneHost>[0]['call']
  function start(answers: (what: PhoneHostDo, link?: string) => PhoneHostState | Promise<PhoneHostState>, over: Partial<Parameters<typeof usePhoneHost>[0]> = {}) {
    const asked: string[] = []
    const call = vi.fn(async (cmd: string, args: { do: PhoneHostDo; link?: string }) => {
      expect(cmd).toBe('phone.host')
      asked.push(args.link ? `${args.do} ${args.link}` : args.do)
      return answers(args.do, args.link)
    })
    const props = { call: call as unknown as Call, ready: true, offered: true, ...over }
    return { asked, call, ...renderHook((next: typeof props) => usePhoneHost(next), { initialProps: props }), props }
  }
  const wait = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

  it('AC-19701.7: 옛 도우미 · 체험판 · 관리자 보는 중(offered 거짓)이면 묻지 않는다', async () => {
    const h = start(() => OFF, { offered: false })
    await wait(10_000)
    expect(h.asked).toEqual([])
    expect(h.result.current).toMatchObject({ k: 'none' })
  })

  it('AC-19701.1: 꺼져 있으면 붙을 때 한 번만 묻는다. 답이 오기 전에는 모름이다', async () => {
    const h = start(() => OFF)
    expect(h.result.current.k).toBe('asking')
    await wait()
    expect(h.result.current).toMatchObject({ k: 'known', host: OFF })
    await wait(20_000)
    expect(h.asked).toEqual(['state'])
  })

  it('AC-19701.7: 명령을 모르는 도우미(확장으로 이은 것)면 지금 카드 그대로다(none)', async () => {
    const h = start(() => Promise.reject(new BridgeError('E-HELPER-UNKNOWN-COMMAND')))
    await wait()
    expect(h.result.current.k).toBe('none')
    await wait(20_000)
    expect(h.asked).toEqual(['state'])
  })

  it('AC-19704.1: 켜져 있으면 3초마다 묻는다. 답을 기다리는 동안 · 탭이 가려진 동안 · 저절로 올리기가 통로를 바라는 동안은 묻지 않는다', async () => {
    let answer: ((state: PhoneHostState) => void) | null = null
    let slow = false
    const h = start(() => (slow ? new Promise((resolve) => (answer = resolve)) : host({}, { devices: [PHONE] })))
    await wait()
    await wait(9000)
    expect(h.asked).toHaveLength(4)
    slow = true
    await wait(12_000)
    expect(h.asked).toHaveLength(5)
    slow = false
    await act(async () => answer!(host()))
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await wait(9000)
    expect(h.asked).toHaveLength(5)
    seen.mockRestore()
    lane.wants = true
    await wait(9000)
    expect(h.asked).toHaveLength(5)
    lane.wants = false
    await wait(3000)
    expect(h.asked).toHaveLength(6)
  })

  it('AC-19704.1: 잠깐 답을 못 받아도 보던 카드를 두고 다음에 다시 묻는다. 끊겼다 다시 붙으면 바로 묻는다', async () => {
    let bad = false
    const h = start(() => (bad ? Promise.reject(new BridgeError('E-BRIDGE-BUSY')) : host({}, { devices: [PHONE] })))
    await wait()
    bad = true
    await wait(3000)
    expect(h.result.current).toMatchObject({ k: 'known', host: { phase: 'up' } })
    h.rerender({ ...h.props, ready: false })
    const before = h.asked.length
    await wait(9000)
    expect(h.asked).toHaveLength(before)
    expect(h.result.current.k).toBe('known')
    bad = false
    h.rerender({ ...h.props, ready: true })
    await wait()
    expect(h.asked).toHaveLength(before + 1)
  })

  it('AC-19701.2 · AC-19701.4: 시킨 일의 답을 바로 그리고, 실패하면 그 번호를 보인다. 다음에 되면 거둔다', async () => {
    let fail = true
    const h = start((what) => (what === 'on' ? (fail ? Promise.reject(new BridgeError('E-BRIDGE-DISCONNECTED')) : host({ phase: 'login' }, null)) : fail ? OFF : host({ phase: 'login' }, null)))
    await wait()
    await act(() => h.result.current.act('on'))
    expect(h.result.current).toMatchObject({ host: OFF, code: 'E-BRIDGE-DISCONNECTED' })
    fail = false
    await act(() => h.result.current.act('on'))
    expect(h.result.current).toMatchObject({ host: { on: true, phase: 'login' }, code: null })
    await wait(3000)
    expect(h.asked).toEqual(['state', 'on', 'on', 'state'])
  })

  it('AC-19706.2: 처음 켤 때 끊은 기기가 있으면(시안 ⑥은 PC에서 누르는 단계가 없다) 켜진 뒤 그 수만큼 이어질 때까지 폰을 기다리게 한다', async () => {
    let now = host({ phase: 'login' }, null)
    const h = start(() => now)
    await wait()
    await act(() => h.result.current.act('on', undefined, 2))
    await wait(3000)
    now = host({ age: 200 }, { devices: [] }) // 옛 소식이다
    await wait(3000)
    expect(h.asked).not.toContain('pair')
    now = host({ age: 1 }, { devices: [] })
    await wait(3000)
    await wait()
    expect(h.asked.filter((what) => what === 'pair')).toHaveLength(1)
    await wait(9000) // 아직 기다리는 모습이 오지 않았어도 거듭 시키지 않는다
    now = host({ age: 1 }, { wait: true })
    await wait(3000)
    now = host({ age: 1 }, { devices: [PHONE] })
    await wait(3000)
    await wait()
    expect(h.asked.filter((what) => what === 'pair')).toHaveLength(2)
    now = host({ age: 1 }, { devices: [PHONE, TABLET] })
    await wait(9000)
    now = host({ age: 1 }, { devices: [PHONE] })
    await wait(9000)
    expect(h.asked.filter((what) => what === 'pair')).toHaveLength(2)
  })

  it('AC-19701.4 · AC-19706.2: 로그인을 그만뒀다 다시 켜면(이번에는 끊을 기기가 없다) 앞서 끊은 기기를 기다린다', async () => {
    let now = host({ phase: 'login' }, null)
    const h = start((what) => (what === 'cancelLogin' ? (now = OFF) : now))
    await wait()
    await act(() => h.result.current.act('on', undefined, 1))
    await act(() => h.result.current.act('cancelLogin'))
    now = host({ phase: 'starting' }, null)
    await act(() => h.result.current.act('on', undefined, 0))
    now = host()
    await wait(3000)
    await wait()
    expect(h.asked.filter((what) => what === 'pair')).toHaveLength(1)
  })

  it('AC-19704.2: 사람이 [취소]를 누르면 스스로 기다리게 하지 않는다. 끊은 기기가 없으면 처음부터 시키지 않는다', async () => {
    let now = host({ phase: 'login' }, null)
    const h = start(() => now)
    await wait()
    await act(() => h.result.current.act('on', undefined, 2))
    now = host({ age: 1 }, { wait: true })
    await wait(3000)
    await act(() => h.result.current.act('cancelPair'))
    now = host({ age: 1 }, {})
    await wait(9000)
    expect(h.asked).not.toContain('pair')
    const none = start(() => host({ age: 1 }, {}))
    await wait()
    await act(() => none.result.current.act('on', undefined, 0))
    await wait(9000)
    expect(none.asked).not.toContain('pair')
  })
})
