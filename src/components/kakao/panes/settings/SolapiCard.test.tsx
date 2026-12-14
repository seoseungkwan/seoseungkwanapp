// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { linkPc } from '@/lib/storage/kakao'
import type { KakaoLinkState, KakaoSettings, KakaoTemplate, SolapiChannel, SolapiTemplate } from '@/types/kakao'
import type { KakaoHelper } from '../../useKakaoHelper'
import type { Solapi } from '../../useSolapi'
import { SolapiCard } from './SolapiCard'

// 설정 '솔라피 연결' 칸(spec kakao-alimtalk REQ-11308 · REQ-11323, 시안 ?s=ka0|ka, TASK-12 · TASK-28). 채널 · 문구 읽기(useSolapi)는 흉내 낸다. 번호 · 꼬리표 · 채널은 지어낸 것이다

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
  liveDay: null,
  channelId: null,
  channelName: null,
}
const NO_KEY: KakaoLinkState = { linked: false, pcTag: null, sender: null, test: null, sentToday: 0 }
const LINK: KakaoLinkState = { linked: true, pcTag: PC, sender: '051-***-0000', test: '010-****-0000', sentToday: 0 }
const HINT = '비트 PC에서 도우미 0.21.0 이상이면 쓸 수 있어요'

const OLD = '도우미 0.23.0 이상이면 쓸 수 있어요'
const A: SolapiChannel = { id: 'KA01PF_a', name: '○○정형외과의원', searchId: '@aaa' }
const B: SolapiChannel = { id: 'KA01PF_b', name: '가나의원', searchId: '@bbb' }
const word = (id: string, state: SolapiTemplate['state']): SolapiTemplate => ({ id, channelId: A.id, name: `안내 ${id}`, state, content: '글', title: null, sub: null })
const TMPL = '/patients?tool=kakao&s=tmpl'
const linked = (count: number): KakaoTemplate[] =>
  DEFAULT_TEMPLATES.map((one, at) => (at < count ? { ...one, solapiId: `KA01TP_${at}`, talk: { channelId: A.id, vars: {}, title: null, sub: null } } : one))

const answer = vi.fn()
const onSettings = vi.fn()
const reload = vi.fn()
const pick = vi.fn(async () => {})
const NOT_READ: Solapi = { who: 'other', status: 'idle', code: null, channels: [], templates: [], picking: false, pickFailed: false, reload, pick }
const READY: Solapi = { ...NOT_READ, who: 'me', status: 'ready', channels: [A, B] }

/** 진짜 훅처럼 link · status 답이 오면 이 PC 상태가 바뀐다 */
type HostProps = { settings: KakaoSettings; bit: boolean; link: KakaoLinkState | null; solapi: Solapi; templates: KakaoTemplate[] }
function Host({ settings, bit, link, solapi, templates }: HostProps) {
  const [now, setNow] = useState(settings)
  const [state, setState] = useState(link)
  const helper: KakaoHelper = {
    bit,
    talk: bit,
    patient: bit,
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
      solapi={solapi}
      templates={templates}
      tmplHref={TMPL}
      onSettings={(next) => {
        onSettings(next)
        setNow(next)
      }}
    />
  )
}
type Draw = { pcTag?: string | null; bit?: boolean; link?: KakaoLinkState | null; channel?: SolapiChannel | null; solapi?: Solapi; templates?: KakaoTemplate[] }
const draw = ({ pcTag = null, bit = true, link = NO_KEY, channel = null, solapi = NOT_READ, templates = linked(0) }: Draw = {}) =>
  render(<Host settings={{ ...SETTINGS, pcTag, channelId: channel?.id ?? null, channelName: channel?.name ?? null }} bit={bit} link={link} solapi={solapi} templates={templates} />)
/** 열쇠가 이 PC에 있는 화면 */
const mine = (over: Draw = {}) => draw({ pcTag: PC, link: LINK, solapi: READY, channel: A, ...over })
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
const buttons = () => screen.queryAllByRole('button').map((b) => b.textContent)
const press = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await settle()
}
const text = () => screen.getByRole('region', { name: '솔라피 연결' }).textContent
/** 세 줄 가운데 그 이름의 줄 */
const row = (name: string) => screen.getAllByRole('listitem').find((one) => one.querySelector('b')?.textContent === name)!
/** 줄 앞 표시: 초록 '됨' 아니면 숫자 */
const marks = () => screen.getAllByRole('listitem').map((one) => within(one).queryByRole('img', { name: '됨' }) !== null || one.firstElementChild!.textContent)
const channels = () => within(row('카톡 채널')).getByRole<HTMLSelectElement>('combobox', { name: '카톡 채널' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(linkPc).mockImplementation(async (pcTag) => ({ ...SETTINGS, pcTag }))
})
afterEach(cleanup)

describe('AC-11308.1 열쇠 넣기', () => {
  it('AC-11308.1: 열쇠가 없는 비트 PC에는 무엇을 넣는지와 [열쇠 넣기]만 있다', () => {
    draw()
    expect(row('열쇠').textContent).toContain('솔라피에서 만든 열쇠 두 개를 이 PC 도우미 창에 넣어요')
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
    expect(row('열쇠').textContent).toContain('이 PC에서 보내요 보내는 번호 051-***-0000')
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
    expect(reload).not.toHaveBeenCalled()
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
    // 서버에 적은 뒤에만 솔라피를 다시 읽는다
    expect(reload).toHaveBeenCalledTimes(1)
    expect(text()).toContain('이 PC에서 보내요')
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
    // 새 열쇠의 채널 · 문구를 다시 읽는다(AC-11323.3)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11308.2 다른 PC · 도우미 없음', () => {
  it('AC-11308.2: 보내는 PC가 다른 PC면 다른 PC에서 보내요이고 번호 · [연결 시험] · [열쇠 바꾸기]가 없다. 비트 PC면 [열쇠 넣기]로 이 PC에 옮길 수 있다', async () => {
    answer.mockResolvedValue({ ok: true, reply: { do: 'link', saved: true, ...LINK } })
    draw({ pcTag: OTHER, link: NO_KEY })
    expect(text()).toContain('다른 PC에서 보내요')
    expect(text()).not.toContain('보내는 번호')
    expect(buttons()).toEqual(['열쇠 넣기'])
    await press('열쇠 넣기')
    expect(linkPc).toHaveBeenCalledExactlyOnceWith(PC)
    expect(text()).toContain('이 PC에서 보내요')
  })

  it('AC-11308.2: 이 PC에 옛 열쇠가 남아 있어도 보내는 PC가 다른 PC면 그 번호를 보이지 않는다', () => {
    draw({ pcTag: OTHER, link: LINK })
    expect(text()).toContain('다른 PC에서 보내요')
    expect(text()).not.toContain('051-***-0000')
    expect(buttons()).toEqual(['열쇠 넣기'])
  })

  it.each([
    ['보내는 PC가 있음', OTHER, '다른 PC에서 보내요'],
    ['아직 없음', null, '솔라피에서 만든 열쇠 두 개를 이 PC 도우미 창에 넣어요'],
  ])('AC-11308.2: 도우미가 없거나 0.21.0보다 낮으면(%s) 안내만 있고 단추가 없다', (_, pcTag, shown) => {
    draw({ pcTag, bit: false, link: null })
    expect(text()).toContain(shown)
    expect(text()).toContain(HINT)
    expect(buttons()).toEqual([])
  })

  it('AC-11308.2: 이 PC 열쇠 상태를 아직 모르면 이 PC · 다른 PC를 말하지 않고 단추도 없다', () => {
    draw({ pcTag: PC, link: null })
    expect(row('열쇠').textContent).toContain('연결됨')
    expect(text()).not.toContain('에서 보내요')
    expect(buttons()).toEqual([])
  })
})

describe('AC-11308.4 가린 번호만', () => {
  it('AC-11308.4: 열쇠 · 번호를 적는 칸이 없고, 열쇠는 이 PC에만 있다는 글이 늘 있다', () => {
    const { container } = draw({ pcTag: PC, link: LINK })
    expect(container.querySelectorAll('input, textarea, select')).toHaveLength(0)
    expect(text()).toContain('솔라피는 병원 대신 카톡과 문자를 보내 주는 회사예요. 세 가지를 차례로 이으면 이 웹앱에서 카톡이 나가요.')
    expect(text()).toContain('열쇠는 이 PC의 도우미 창에서만 넣고 이 PC에만 있어요. 웹앱 서버에는 올라가지 않아요.')
  })
})

describe('AC-11323.1 세 줄', () => {
  it('AC-11323.1: 열쇠 · 카톡 채널 · 통과한 문구 차례고, 아직이면 1 · 2 · 3과 할 일이다(시안 ?s=ka0)', () => {
    draw()
    expect(screen.getAllByRole('listitem').map((one) => one.querySelector('b')?.textContent)).toEqual(['열쇠', '카톡 채널', '통과한 문구'])
    expect(marks()).toEqual(['1', '2', '3'])
    expect(row('카톡 채널').textContent).toContain('열쇠를 넣으면 솔라피에 이어 둔 채널을 저절로 찾아와요')
    expect(row('통과한 문구').textContent).toContain('카카오 심사를 통과한 글을 문구 탭에서 골라요')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('AC-11323.1: 된 줄은 초록 표시다(시안 ?s=ka). 한 줄씩 따로 바뀐다', () => {
    mine({ templates: linked(1) })
    expect(marks()).toEqual([true, true, true])
    cleanup()
    mine()
    expect(marks()).toEqual([true, true, '3'])
    cleanup()
    mine({ channel: null })
    expect(marks()).toEqual([true, '2', '3'])
    cleanup()
    // 열쇠를 바꿔 전에 고른 채널이 솔라피에 없으면 채널은 다시 할 일이다
    mine({ channel: { ...A, id: 'KA01PF_gone' } })
    expect(marks()).toEqual([true, '2', '3'])
    expect(channels().value).toBe('')
  })
})

describe('AC-11323.2 카톡만 보내는 열쇠', () => {
  it('AC-11323.2: 보내는 번호가 없는 열쇠면 열쇠 줄에 카톡만 보내는 열쇠다', () => {
    mine({ link: { ...LINK, sender: null } })
    expect(row('열쇠').textContent).toContain('이 PC에서 보내요 카톡만 보내는 열쇠')
    expect(text()).not.toContain('보내는 번호')
    cleanup()
    mine()
    expect(text()).not.toContain('카톡만 보내는 열쇠')
  })
})

describe('AC-11323.3 카톡 채널 고르기', () => {
  it('AC-11323.3: 채널이 여럿이면 고르게 하고, 고르면 그 채널 하나만 준다', () => {
    mine({ channel: null })
    expect([...channels().options].map((one) => [one.value, one.textContent])).toEqual([
      ['', '고르세요'],
      [A.id, A.name],
      [B.id, B.name],
    ])
    expect(channels().value).toBe('')
    fireEvent.change(channels(), { target: { value: B.id } })
    expect(pick).toHaveBeenCalledExactlyOnceWith(B.id)
  })

  it('AC-11323.3: 고른 채널은 고른 모양이고 고르세요가 없다. 하나뿐일 때도 같은 칸이다', () => {
    mine()
    expect(channels().value).toBe(A.id)
    expect([...channels().options].map((one) => one.textContent)).toEqual([A.name, B.name])
    cleanup()
    mine({ solapi: { ...READY, channels: [A] } })
    expect([...channels().options].map((one) => one.textContent)).toEqual([A.name])
    expect(pick).not.toHaveBeenCalled()
  })

  it('AC-11323.3: 저장하는 동안은 또 고를 수 없고, 저장이 안 되면 E-KAKAO-SAVE다', () => {
    mine({ channel: null, solapi: { ...READY, picking: true } })
    expect(channels().disabled).toBe(true)
    cleanup()
    mine({ channel: null, solapi: { ...READY, pickFailed: true } })
    expect(within(row('카톡 채널')).getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
    expect(channels().disabled).toBe(false)
  })

  it('AC-11323.3: 이어 둔 채널이 없으면 그렇다고 하고 [다시 찾기]로 다시 읽는다', async () => {
    mine({ channel: null, solapi: { ...READY, channels: [] } })
    expect(row('카톡 채널').textContent).toContain('솔라피에 이어 둔 채널이 없어요')
    expect(marks()[1]).toBe('2')
    await press('다시 찾기')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it.each(['idle', 'reading'] as const)('AC-11323.3: 읽는 중(%s)에는 고르는 칸 대신 찾는 중이다', (status) => {
    mine({ solapi: { ...READY, status, channels: [] } })
    expect(within(row('카톡 채널')).getByRole('status').textContent).toBe('솔라피에서 채널을 찾는 중이에요')
    expect(screen.queryByRole('combobox')).toBeNull()
  })
})

describe('AC-11323.4 통과한 문구 줄', () => {
  it('AC-11323.4: 이은 문구 수와 심사 중 수, 문구 탭으로 가는 [문구 고르기]다', () => {
    mine({ templates: linked(2), solapi: { ...READY, templates: [word('1', 'ok'), word('2', 'wait'), word('3', 'wait'), word('4', 'wait'), word('5', 'reject'), word('6', 'off')] } })
    expect(row('통과한 문구').textContent).toContain('2개 쓰는 중 심사 중 3개')
    expect(within(row('통과한 문구')).getByRole('link', { name: '문구 고르기' }).getAttribute('href')).toBe(TMPL)
  })

  it('AC-11323.4: 채널을 골랐으면 아직 이은 문구가 없어도 [문구 고르기]와 심사 중 수가 있다', () => {
    mine({ solapi: { ...READY, templates: [word('2', 'wait')] } })
    expect(row('통과한 문구').textContent).toContain('카카오 심사를 통과한 글을 문구 탭에서 골라요 심사 중 1개')
    expect(screen.getByRole('link', { name: '문구 고르기' })).toBeTruthy()
  })

  it('AC-11323.4: 솔라피를 못 읽는 기기에서는 이은 문구 수만 보인다(심사 중은 모름)', () => {
    draw({ pcTag: OTHER, bit: false, link: null, channel: A, templates: linked(1) })
    expect(row('통과한 문구').textContent).toContain('1개 쓰는 중')
    expect(text()).not.toContain('심사 중')
    expect(marks()).toEqual([true, true, true])
  })
})

describe('AC-11323.5 고를 수 없는 기기 · 읽기 실패', () => {
  it('AC-11323.5: 보내는 PC가 아니면 채널은 이름만이고 고르는 칸이 없다. 아직 안 골랐으면 어디서 찾는지 알린다', () => {
    draw({ pcTag: OTHER, channel: A })
    expect(row('카톡 채널').textContent).toContain(A.name)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(text()).not.toContain(OLD)
    cleanup()
    draw({ pcTag: OTHER })
    expect(row('카톡 채널').textContent).toContain('보내는 PC에서 이 화면을 열면 저절로 찾아와요')
  })

  it('AC-11323.5: 낮은 도우미면 이름과 도우미 0.23.0 안내고 고르는 칸이 없다. 열쇠 단추는 그대로 쓴다', () => {
    mine({ solapi: { ...NOT_READ, who: 'old' } })
    expect(row('카톡 채널').textContent).toContain(`${A.name} ${OLD}`)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(buttons()).toEqual(['연결 시험', '열쇠 바꾸기'])
    cleanup()
    mine({ channel: null, solapi: { ...NOT_READ, who: 'old' } })
    expect(row('카톡 채널').textContent).toContain(OLD)
  })

  it('AC-11323.5: 솔라피 읽기가 실패하면 채널 줄 자리에 그 번호의 오류 카드와 [다시 찾기]다', async () => {
    mine({ solapi: { ...READY, status: 'failed', code: 'E-KAKAO-KEY', channels: [] } })
    expect(within(row('카톡 채널')).getByRole('alert').textContent).toContain('E-KAKAO-KEY')
    expect(marks()).toEqual([true, '2', '3'])
    expect(screen.queryByRole('combobox')).toBeNull()
    await press('다시 찾기')
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
