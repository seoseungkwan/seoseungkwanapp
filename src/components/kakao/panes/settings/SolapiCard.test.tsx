// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { linkPc } from '@/lib/storage/kakao'
import type { KakaoLinkState, KakaoSettings } from '@/types/kakao'
import type { KakaoHelper } from '../../useKakaoHelper'
import { SolapiCard } from './SolapiCard'

// 설정 '솔라피 연결' 칸(spec kakao-alimtalk REQ-11308, 시안 ?s=set, design.md 9절 2, TASK-12). 번호 · 꼬리표는 지어낸 것이다

vi.mock('@/lib/storage/kakao', () => ({ linkPc: vi.fn(), saveKakaoSettings: vi.fn() }))

const PC = '00112233445566aa'
const OTHER = 'ffffffffffffffff'
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'rec',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: null,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  channelId: null,
  channelName: null,
}
const NO_KEY: KakaoLinkState = { linked: false, pcTag: null, sender: null, test: null, sentToday: 0 }
const LINK: KakaoLinkState = { linked: true, pcTag: PC, sender: '051-***-0000', test: '010-****-0000', sentToday: 0 }
const HINT = '비트 PC에서 도우미 0.21.0 이상이면 쓸 수 있어요'

const answer = vi.fn()
const onSettings = vi.fn()

/** 진짜 훅처럼 link · status 답이 오면 이 PC 상태가 바뀐다 */
function Host({ settings, bit, link }: { settings: KakaoSettings; bit: boolean; link: KakaoLinkState | null }) {
  const [now, setNow] = useState(settings)
  const [state, setState] = useState(link)
  const helper: KakaoHelper = {
    bit,
    talk: bit,
    link: bit ? state : null,
    phones: null,
    look: vi.fn(),
    ask: (async (what: { do: string }) => {
      const reply = await answer(what)
      if (reply.ok && what.do === 'link') {
        const { linked, pcTag, sender, test, sentToday } = reply.reply
        setState({ linked, pcTag, sender, test, sentToday })
      }
      return reply
    }) as KakaoHelper['ask'],
  }
  return (
    <SolapiCard
      settings={now}
      helper={helper}
      onSettings={(next) => {
        onSettings(next)
        setNow(next)
      }}
    />
  )
}
const draw = ({ pcTag = null, bit = true, link = NO_KEY }: { pcTag?: string | null; bit?: boolean; link?: KakaoLinkState | null } = {}) =>
  render(<Host settings={{ ...SETTINGS, pcTag }} bit={bit} link={link} />)
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
const buttons = () => screen.queryAllByRole('button').map((b) => b.textContent)
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const text = () => screen.getByRole('region', { name: '솔라피 연결' }).textContent

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(linkPc).mockImplementation(async (pcTag) => ({ ...SETTINGS, pcTag }))
})
afterEach(cleanup)

describe('AC-11308.1 열쇠 넣기', () => {
  it('AC-11308.1: 열쇠가 없는 비트 PC에는 아직 연결하지 않았어요와 [열쇠 넣기]만 있다', () => {
    draw()
    expect(text()).toContain('아직 연결하지 않았어요')
    expect(buttons()).toEqual(['열쇠 넣기'])
    expect(text()).not.toContain(HINT)
  })

  it('AC-11308.1: [열쇠 넣기]를 누르면 도우미 창을 띄우고(link), 저장되면 꼬리표만 서버에 줘 이 PC가 보내는 PC가 된다', async () => {
    answer.mockResolvedValue({ ok: true, reply: { do: 'link', saved: true, ...LINK } })
    draw()
    await press('열쇠 넣기')
    expect(answer).toHaveBeenCalledExactlyOnceWith({ do: 'link' })
    expect(linkPc).toHaveBeenCalledExactlyOnceWith(PC)
    expect(onSettings).toHaveBeenCalledExactlyOnceWith({ ...SETTINGS, pcTag: PC })
    expect(text()).toContain('연결됨')
    expect(text()).toContain('보내는 PC 이 PC')
    expect(text()).toContain('보내는 번호 051-***-0000')
    expect(buttons()).toEqual(['연결 시험', '열쇠 바꾸기'])
  })

  it('AC-11308.1: 창을 기다리는 동안 단추는 기다림 모양이고 또 눌러도 창은 하나다. 저장하지 않고 닫으면 그대로다', async () => {
    let finish: (value: unknown) => void = () => {}
    answer.mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    draw()
    await press('열쇠 넣기')
    expect(screen.getByRole('button', { name: '열쇠 넣기' }).getAttribute('aria-busy')).toBe('true')
    expect(screen.getByRole('status').textContent).toContain('도우미 창을 띄웠어요')
    await press('열쇠 넣기')
    finish({ ok: true, reply: { do: 'link', saved: false, ...NO_KEY } })
    await settle()
    expect(answer).toHaveBeenCalledTimes(1)
    expect(linkPc).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(buttons()).toEqual(['열쇠 넣기'])
  })

  it('AC-11308.1: 도우미에 저장됐는데 서버에 못 적었으면 E-KAKAO-SAVE고, 다시 누르면 창 없이 서버에만 다시 적는다', async () => {
    answer.mockResolvedValue({ ok: true, reply: { do: 'link', saved: true, ...LINK } })
    vi.mocked(linkPc).mockRejectedValueOnce(new Error('x'))
    draw()
    await press('열쇠 넣기')
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
    await press('열쇠 넣기')
    expect(answer).toHaveBeenCalledTimes(1)
    expect(linkPc).toHaveBeenCalledTimes(2)
    expect(text()).toContain('보내는 PC 이 PC')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-11308.1: 도우미 오류는 번호로 보인다(모르는 번호는 E-KAKAO-FAILED)', async () => {
    answer.mockResolvedValueOnce({ ok: false, code: 'E-BRIDGE-BUSY' }).mockResolvedValueOnce({ ok: false, code: 'E-NEW-ONE' })
    draw()
    await press('열쇠 넣기')
    expect(screen.getByRole('alert').textContent).toContain('E-BRIDGE-BUSY')
    await press('열쇠 넣기')
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-FAILED')
    expect(linkPc).not.toHaveBeenCalled()
  })

  it('AC-11308.1: [연결 시험]은 ping 한 번이고 되면 됐다고, 안 되면 그 번호를 보인다', async () => {
    answer
      .mockResolvedValueOnce({ ok: true, reply: { do: 'ping', ok: true, code: null } })
      .mockResolvedValueOnce({ ok: true, reply: { do: 'ping', ok: false, code: 'E-KAKAO-KEY' } })
    draw({ pcTag: PC, link: LINK })
    await press('연결 시험')
    expect(answer).toHaveBeenCalledExactlyOnceWith({ do: 'ping' })
    expect(screen.getByRole('status').textContent).toBe('솔라피와 잘 이어져 있어요')
    await press('연결 시험')
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-KEY')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('AC-11308.1: [열쇠 바꾸기]도 같은 도우미 창이다(꼬리표는 그대로)', async () => {
    answer.mockResolvedValue({ ok: true, reply: { do: 'link', saved: true, ...LINK, sender: '051-***-1111' } })
    draw({ pcTag: PC, link: LINK })
    await press('열쇠 바꾸기')
    expect(answer).toHaveBeenCalledExactlyOnceWith({ do: 'link' })
    expect(text()).toContain('보내는 번호 051-***-1111')
  })
})

describe('AC-11308.2 다른 PC · 도우미 없음', () => {
  it('AC-11308.2: 보내는 PC가 다른 PC면 보내는 PC 다른 PC이고 번호 · [연결 시험] · [열쇠 바꾸기]가 없다. 비트 PC면 [열쇠 넣기]로 이 PC에 옮길 수 있다', async () => {
    answer.mockResolvedValue({ ok: true, reply: { do: 'link', saved: true, ...LINK } })
    draw({ pcTag: OTHER, link: NO_KEY })
    expect(text()).toContain('보내는 PC 다른 PC')
    expect(text()).not.toContain('보내는 번호')
    expect(buttons()).toEqual(['열쇠 넣기'])
    await press('열쇠 넣기')
    expect(linkPc).toHaveBeenCalledExactlyOnceWith(PC)
    expect(text()).toContain('보내는 PC 이 PC')
  })

  it('AC-11308.2: 이 PC에 옛 열쇠가 남아 있어도 보내는 PC가 다른 PC면 그 번호를 보이지 않는다', () => {
    draw({ pcTag: OTHER, link: LINK })
    expect(text()).toContain('보내는 PC 다른 PC')
    expect(text()).not.toContain('051-***-0000')
    expect(buttons()).toEqual(['열쇠 넣기'])
  })

  it.each([
    ['보내는 PC가 있음', OTHER, '보내는 PC 다른 PC'],
    ['아직 없음', null, '아직 연결하지 않았어요'],
  ])('AC-11308.2: 도우미가 없거나 0.21.0보다 낮으면(%s) 안내만 있고 단추가 없다', (_, pcTag, shown) => {
    draw({ pcTag, bit: false, link: null })
    expect(text()).toContain(shown)
    expect(text()).toContain(HINT)
    expect(buttons()).toEqual([])
  })

  it('AC-11308.2: 이 PC 열쇠 상태를 아직 모르면 이 PC · 다른 PC를 말하지 않고 단추도 없다', () => {
    draw({ pcTag: PC, link: null })
    expect(text()).toContain('연결됨')
    expect(text()).not.toContain('보내는 PC')
    expect(buttons()).toEqual([])
  })
})

describe('AC-11308.4 가린 번호만', () => {
  it('AC-11308.4: 열쇠 · 번호를 적는 칸이 없고, 열쇠는 이 PC에만 있다는 글이 늘 있다', () => {
    const { container } = draw({ pcTag: PC, link: LINK })
    expect(container.querySelectorAll('input, textarea, select')).toHaveLength(0)
    expect(text()).toContain('솔라피는 병원 대신 카톡과 문자를 보내 주는 회사예요. 기록만 남길 때는 연결하지 않아도 돼요.')
    expect(text()).toContain('열쇠는 이 PC의 도우미 창에서만 넣고 이 PC에만 있어요. 웹앱 서버에는 올라가지 않아요.')
  })
})
