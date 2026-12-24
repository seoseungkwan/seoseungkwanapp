// @vitest-environment jsdom
// ERP 마감 › 마감하기 맨 위 '폰으로 채우기' 카드(specs/phone-erp-uis REQ-20001). 도우미는 가짜이고 값은 지어낸 것이다
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OFF_LINK, UisDoorContext, type UisLink } from '@/components/uispull/UisDoorContext'
import { BridgeError } from '@/lib/bridge/protocol'
import type { HostSay, PhoneHostState } from '@/types/bridge'
import { UisPhoneCard } from './UisPhoneCard'

const START = '폰을 한 번 연결해 두면, 밖에서도 숫자를 보고 마감일지를 채울 수 있어요.'
const OLD = '의사랑 도우미가 새 판으로 바뀌면 쓸 수 있어요. 이 PC를 켜 두면 저절로 바뀌어요.'
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const PHONE = { link: LINK, label: 'Android 폰', pairedAt: '2026-12-23T23:30:00.000Z', seen: null }
const SAY: HostSay = { v: 1, devices: [], wait: false, adding: false, run: null, erp: null, working: false, code: null }
const OFF: PhoneHostState = { on: false, phase: 'off', say: null, age: null, code: null }
const up = (say: Partial<HostSay> = {}, over: Partial<PhoneHostState> = {}): PhoneHostState => ({ on: true, phase: 'up', say: { ...SAY, ...say }, age: 1, code: null, ...over })

/** 도우미가 알고 있는 지금 */
let host: PhoneHostState
let call: ReturnType<typeof vi.fn<(cmd: string, args: { do: string; link?: string }) => Promise<unknown>>>
const did = () => call.mock.calls.map(([, args]) => args.do).filter((what) => what !== 'state')

async function open(over: Partial<UisLink> = {}) {
  const link = { ...OFF_LINK, state: 'ready', version: '1.2.0', door: { call }, ...over } as unknown as UisLink
  const view = render(
    <UisDoorContext.Provider value={link}>
      <UisPhoneCard />
    </UisDoorContext.Provider>,
  )
  await settle()
  return view
}
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole('button', { name })))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime('2026-12-24T01:00:00Z')
  host = OFF
  call = vi.fn(async (_cmd, args) => {
    if (args.do === 'on') host = { ...OFF, on: true, phase: 'login' }
    if (args.do === 'close') host = OFF
    return host
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AC-20001.1 카드가 보이는 때', () => {
  it('AC-20001.1: 이어진 도우미가 1.2.0 이상이면 제목 · 글 · [폰 연결하기]가 보인다', async () => {
    const { container } = await open()
    expect(screen.getByRole('heading', { name: '폰으로 채우기' })).toBeTruthy()
    expect(container.textContent).toBe(`폰으로 채우기${START}폰 연결하기`)
  })

  it('AC-20001.1: 판이 낮으면 단추 대신 안내 글만 보이고 도우미에 묻지 않는다', async () => {
    const { container } = await open({ version: '1.1.0' })
    expect(container.textContent).toBe(`폰으로 채우기${OLD}`)
    expect(screen.queryByRole('button')).toBeNull()
    expect(call).not.toHaveBeenCalled()
  })

  // 비트 병원 · 체험판 · 다른 의원 보는 중에는 통로가 꺼져 있다(UisPullProvider)
  it.each(['off', 'connecting', 'no-helper', 'old-helper', 'other-clinic', 'busy', 'disconnected'] as const)('AC-20001.1: 도우미가 이어지지 않았으면(%s) 카드가 없다', async (state) => {
    const { container } = await open({ state, version: null })
    expect(container.textContent).toBe('')
    expect(call).not.toHaveBeenCalled()
  })

  it('AC-20001.1: 도우미가 아직 답하지 않았거나 명령을 모르면 카드가 없다', async () => {
    call.mockRejectedValue(new BridgeError('E-HELPER-UNKNOWN-COMMAND'))
    expect((await open()).container.textContent).toBe('')
  })
})

describe('AC-20001.2 폰 연결하기', () => {
  it('AC-20001.2: 꺼져 있을 때 누르면 켜고, 로그인 창 글이 보이고, 켜지면 저절로 한 번 폰을 기다린다', async () => {
    const { container } = await open()
    await press('폰 연결하기')
    expect(did()).toEqual(['on'])
    expect(container.textContent).toBe('폰으로 채우기새로 뜬 창에서 로그인해 주세요. 끝나면 그 창은 저절로 닫혀요.취소')
    host = up({}, { phase: 'starting', age: null })
    await settle(3000)
    expect(did()).toEqual(['on'])
    host = up()
    await settle(3000)
    expect(did()).toEqual(['on', 'pair'])
    host = up({ wait: true })
    await settle(3000)
    expect(screen.getByText('폰에서 앱 › 전체 › ERP 마감 › [이 폰 연결]을 누르세요. 숫자가 나오면 아래 창에서 확인해요.')).toBeTruthy()
    host = up({ devices: [PHONE] })
    await settle(9000)
    expect(did()).toEqual(['on', 'pair'])
  })

  it('AC-20001.2: 이미 켜져 있으면 바로 기다린다', async () => {
    host = up()
    await open()
    expect(screen.getByText(START)).toBeTruthy()
    await press('폰 연결하기')
    expect(did()).toEqual(['pair'])
  })

  it('AC-20001.2: 켜지 못했으면 그 번호가 보이고 다시 누를 수 있다', async () => {
    await open()
    call.mockRejectedValueOnce(new BridgeError('E-PHONE-HOST'))
    await press('폰 연결하기')
    expect(screen.getByRole('alert').textContent).toContain('E-PHONE-HOST')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '폰 연결하기' }).disabled).toBe(false)
  })
})

describe('AC-20001.4 이어진 뒤', () => {
  it('AC-20001.4: 기기 이름 · 마지막 연락 · [연결 끊기] · 더 잇기 · [늘 연결 끄기]가 있고, 넣기가 아니라 채우기라고 말한다', async () => {
    host = up({ devices: [PHONE] })
    const { container } = await open()
    expect(container.textContent).toBe(
      '폰으로 채우기늘 연결됨폰Android 폰 · 12월 24일 연결마지막 연락방금연결 끊기웹앱을 닫아도 폰 · 태블릿에서 채울 수 있어요. PC는 켜져 있고 윈도우에 로그인돼 있어야 해요.폰 · 태블릿 더 연결하기늘 연결 끄기',
    )
    await press('Android 폰 연결 끊기')
    expect(call).toHaveBeenLastCalledWith('phone.host', { do: 'unpair', link: LINK })
  })

  it('AC-20001.4: 로그인이 풀렸으면 멈춤과 [다시 로그인]이 보인다', async () => {
    host = up({}, { phase: 'lost', say: null })
    await open()
    expect(screen.getByText('멈춤')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('로그인이 풀려 폰에서 채울 수 없어요.')
    await press('다시 로그인')
    expect(did()).toEqual(['login'])
  })

  it('AC-20002.3: 이어 주는 쪽이 알린 까닭 번호(다른 병원)가 카드에 보인다', async () => {
    host = up({ code: 'E-UIS-OTHER-CLINIC' })
    await open()
    expect(screen.getByRole('alert').textContent).toContain('E-UIS-OTHER-CLINIC')
  })
})
