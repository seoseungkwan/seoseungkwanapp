// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { claim, linkPc, report, saveKakaoSettings, saveKakaoTemplate, type KakaoClaim } from '@/lib/storage/kakao'
import type { KakaoLinkState, KakaoMsg, KakaoSettings } from '@/types/kakao'
import type { KakaoHelper } from '../useKakaoHelper'
import { SettingsPane } from './SettingsPane'
import { sendAsk } from './settings/model'

// 안 탭 '설정'(spec kakao-alimtalk REQ-11307 · AC-11308.3 · AC-11308.4, 시안 docs/mockups/kakao-alimtalk ?s=set, TASK-12).
// 저장 층 · 도우미는 흉내 낸다. 번호 · 꼬리표는 모두 지어낸 것이다. 솔라피 연결 칸의 자세한 것은 settings/SolapiCard.test.tsx

vi.mock('@/lib/storage/kakao', () => ({ saveKakaoSettings: vi.fn(), saveKakaoTemplate: vi.fn(), linkPc: vi.fn(), claim: vi.fn(), report: vi.fn() }))

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/kakao-alimtalk/index.html'), 'utf8')
const PC = '00112233445566aa'
const CLINIC = { name: '가나정형외과의원', tel: '0510000000' }
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'rec',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: PC,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  channelId: null,
  channelName: null,
}
const LINK: KakaoLinkState = { linked: true, pcTag: PC, sender: '051-***-0000', test: '010-****-0000', sentToday: 1 }
const ID = '00000000-0000-4000-8000-000000000b01'
const TEST_MSG: KakaoMsg = {
  id: ID,
  person: 't:000000000000',
  chart: null,
  name: null,
  day: '2026-12-14',
  stage: 'test',
  start: null,
  kinds: null,
  template: 'pre',
  dueAt: '2026-12-14T05:20:00+00:00',
  state: 'going',
  why: null,
  type: null,
  code: null,
  doneAt: null,
  apptId: null,
}
const CLAIM: KakaoClaim = { msg: TEST_MSG, body: DEFAULT_TEMPLATES[1]!.body, solapiId: null, talk: null }

const ask = vi.fn()
const onSettings = vi.fn()
const refresh = vi.fn(async () => {})
const helperOf = (over: Partial<KakaoHelper> = {}): KakaoHelper => ({ bit: true, talk: true, link: LINK, phones: null, ask: ask as KakaoHelper['ask'], look: vi.fn(), ...over })

function Host({ settings, helper }: { settings: KakaoSettings; helper: KakaoHelper }) {
  const [now, setNow] = useState(settings)
  return (
    <SettingsPane
      settings={now}
      clinic={CLINIC}
      helper={helper}
      refresh={refresh}
      onSettings={(next) => {
        onSettings(next)
        setNow(next)
      }}
    />
  )
}
const draw = (settings: Partial<KakaoSettings> = {}, helper: Partial<KakaoHelper> = {}) => render(<Host settings={{ ...SETTINGS, ...settings }} helper={helperOf(helper)} />)
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
const card = (name: string) => screen.getByRole('region', { name })
const modes = () => within(card('보내기 방식')).getByRole('group', { name: '보내기 방식' })
const mode = (name: string) => within(modes()).getByRole('button', { name: new RegExp(`^${name}`) })
const test = () => screen.getByRole('button', { name: /^(시험 문자 보내기|보내는 중…)$/ })
const press = async (button: HTMLElement) => {
  fireEvent.click(button)
  await settle()
}
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } })
/** 저장 층의 쓰기 · 도우미 물음을 하나도 안 했다 */
const expectNothing = () => {
  for (const write of [saveKakaoSettings, saveKakaoTemplate, linkPc, claim, report]) expect(write).not.toHaveBeenCalled()
  expect(ask).not.toHaveBeenCalled()
  expect(onSettings).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(saveKakaoSettings).mockImplementation(async (patch) => ({ ...SETTINGS, ...patch }))
  vi.mocked(claim).mockResolvedValue(CLAIM)
  vi.mocked(report).mockResolvedValue(true)
  ask.mockResolvedValue({ ok: true, reply: { do: 'send', sent: true, arrived: true, type: 'LMS', code: null } })
})
afterEach(cleanup)

describe('AC-11307.1 보내기 방식', () => {
  it('AC-11307.1: 세 칸이 시안 글 그대로고 지금 방식만 눌린 모양이며 환자에게 보내기에는 잠김 칩이 있다', () => {
    draw()
    const buttons = within(modes()).getAllByRole('button')
    expect(buttons.map((b) => [...b.children].map((line) => line.textContent))).toEqual([
      ['기록만 남기기', '아무에게도 보내지 않아요. 누구에게 언제 나갈지 기록만 남겨요.'],
      ['내 번호로만 보내기', '환자 대신 아래 시험 번호로 문자가 와요. 하루 10건까지.'],
      ['환자에게 보내기 잠김', '병원 사업자등록증으로 카톡 채널을 바꾸고 문구 심사를 통과하면 열려요.'],
    ])
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect(buttons.map((b) => b.getAttribute('aria-disabled'))).toEqual([null, null, 'true'])
  })

  it('AC-11307.1: 환자에게 보내기는 누르기 · 두 번 누르기 · 자판(Enter · Space) 어느 길로도 저장 · 도우미를 부르지 않고 눌린 모양도 안 된다', async () => {
    for (const now of ['rec', 'me'] as const) {
      draw({ mode: now })
      const live = mode('환자에게 보내기')
      const user = userEvent.setup()
      await user.click(live)
      await user.dblClick(live)
      live.focus()
      await user.keyboard('{Enter} ')
      fireEvent.click(within(live).getByText('잠김'))
      fireEvent.submit(live)
      await settle()
      expectNothing()
      expect(live.getAttribute('aria-pressed')).toBe('false')
      cleanup()
    }
  })

  it('AC-11307.1: 내 번호로만 · 기록만을 고르면 방식 한 칸만 바로 저장하고, 이미 고른 것은 저장하지 않는다', async () => {
    draw()
    await press(mode('기록만 남기기'))
    expectNothing()
    await press(mode('내 번호로만 보내기'))
    expect(saveKakaoSettings).toHaveBeenCalledExactlyOnceWith({ mode: 'me' })
    expect(onSettings).toHaveBeenCalledTimes(1)
    expect(mode('내 번호로만 보내기').getAttribute('aria-pressed')).toBe('true')
    await press(mode('기록만 남기기'))
    expect(saveKakaoSettings).toHaveBeenLastCalledWith({ mode: 'rec' })
  })

  it('AC-11307.1: 저장이 안 되면 방식은 그대로고 E-KAKAO-SAVE다', async () => {
    vi.mocked(saveKakaoSettings).mockRejectedValue(new Error('x'))
    draw()
    await press(mode('내 번호로만 보내기'))
    expect(mode('기록만 남기기').getAttribute('aria-pressed')).toBe('true')
    expect(within(card('보내기 방식')).getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
  })
})

describe('AC-11307.2 열쇠 먼저', () => {
  it('AC-11307.2: 보내는 PC가 없으면 내 번호로만 보내기를 골라도 바꾸지 않고 안내를 보인다', async () => {
    draw({ pcTag: null }, { link: null })
    await press(mode('내 번호로만 보내기'))
    expect(screen.getByText('먼저 아래 솔라피 연결에서 열쇠를 넣어 주세요')).toBeTruthy()
    expectNothing()
    expect(mode('기록만 남기기').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('AC-11307.3 보낼 시간 · 하루 한도', () => {
  const time = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
  const save = () => within(card('보낼 시간')).getByRole('button', { name: '저장' })
  const confirm = () => screen.getByRole<HTMLInputElement>('checkbox', { name: '예약을 넣을 때 ‘확정 안내’를 처음부터 켜 두기' })
  const limit = () => screen.getByRole<HTMLInputElement>('textbox', { name: '하루 건수' })

  it('AC-11307.3: 전날 · 당일 시각과 확정 안내 체크는 [저장]을 눌러야 세 칸만 저장된다', async () => {
    draw()
    expect([time('전날').value, time('당일').value, confirm().checked]).toEqual(['20:00', '08:00', true])
    type(time('전날'), '19:30')
    type(time('당일'), '7:00')
    fireEvent.click(confirm())
    expectNothing()
    await press(save())
    expect(saveKakaoSettings).toHaveBeenCalledExactlyOnceWith({ preAt: '19:30', dayAt: '07:00', confirmDefault: false })
    expect(onSettings).toHaveBeenCalledTimes(1)
    expect([time('전날').value, time('당일').value, confirm().checked]).toEqual(['19:30', '07:00', false])
    expect(within(card('보낼 시간')).getByRole('status').textContent).toBe('저장했어요')
  })

  it.each(['05:59', '22:01', '24:00', '8시', '', '12:60'])('AC-11307.3: 시각 "%s"은(06:00~22:00 밖이나 틀린 꼴) 저장하지 않고 까닭을 보인다', async (value) => {
    draw()
    type(time('전날'), value)
    await press(save())
    expectNothing()
    expect(time('전날').getAttribute('aria-invalid')).toBe('true')
    expect(within(card('보낼 시간')).getByRole('alert').textContent).toBe('시각은 06:00~22:00으로 적어 주세요')
  })

  it.each(['06:00', '22:00'])('AC-11307.3: 끝 시각 %s는 저장된다', async (value) => {
    draw()
    type(time('당일'), value)
    await press(save())
    expect(saveKakaoSettings).toHaveBeenCalledExactlyOnceWith({ preAt: '20:00', dayAt: value, confirmDefault: true })
  })

  it('AC-11307.3: 하루 {n}건은 칸을 떠나거나 Enter를 누르면 그 칸만 저장되고, 안 바꿨으면 저장하지 않는다', async () => {
    draw()
    const user = userEvent.setup()
    await user.click(limit())
    await user.tab()
    expectNothing()
    await user.clear(limit())
    await user.type(limit(), '1000{Enter}')
    await settle()
    expect(saveKakaoSettings).toHaveBeenCalledExactlyOnceWith({ dayLimit: 1_000 })
    expect(within(card('안전장치')).getByRole('status').textContent).toBe('저장했어요')
    await user.clear(limit())
    await user.type(limit(), '1')
    await user.tab()
    await settle()
    expect(saveKakaoSettings).toHaveBeenLastCalledWith({ dayLimit: 1 })
    expect(saveKakaoSettings).toHaveBeenCalledTimes(2)
  })

  it.each(['0', '1001', '', '삼백', '1.5'])('AC-11307.3: 하루 "%s"건(1~1,000 밖)은 저장하지 않고 까닭을 보인다', async (value) => {
    draw()
    type(limit(), value)
    fireEvent.blur(limit())
    await settle()
    expectNothing()
    expect(within(card('안전장치')).getByRole('alert').textContent).toBe('1~1,000건으로 적어 주세요')
  })

  it('AC-11307.3: 저장이 안 되면 E-KAKAO-SAVE고 적은 값은 그대로다', async () => {
    vi.mocked(saveKakaoSettings).mockRejectedValue(new Error('x'))
    draw()
    type(time('전날'), '19:00')
    await press(save())
    type(limit(), '50')
    fireEvent.blur(limit())
    await settle()
    expect(screen.getAllByRole('alert').map((one) => one.textContent!.includes('E-KAKAO-SAVE'))).toEqual([true, true])
    expect([time('전날').value, limit().value]).toEqual(['19:00', '50'])
    expect(onSettings).not.toHaveBeenCalled()
  })
})

describe('AC-11307.4 안전장치 · 자물쇠 상자', () => {
  it('AC-11307.4: 화면의 글은 모두 시안 글 그대로다(열쇠가 이 PC에 있을 때 — 보내는 PC 이름만 design.md 9절)', () => {
    const { container } = draw()
    const own = new Set([LINK.sender, LINK.test, '이 PC'])
    const nodes = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
    const odd: string[] = []
    while (nodes.nextNode()) {
      const text = nodes.currentNode.textContent!.trim()
      if (text !== '' && !own.has(text) && !MOCKUP.includes(text)) odd.push(text)
    }
    expect(odd).toEqual([])
    expect(container.textContent).toContain('환자 휴대폰 번호는 웹앱 서버에 저장하지 않아요. 접수 PC 도우미가 비트에서 찾아 솔라피로 바로 보내요. 비트에는 아무것도 쓰지 않아요.')
    expect(card('안전장치').textContent).toContain('건을 넘으면 멈추고 알려 주기')
    expect(card('안전장치').textContent).toContain('‘환자에게 보내기’가 열린 뒤에 쓰여요.')
  })

  it('AC-11307.4: 카톡이 실패하면 문자로 대신 보내기는 켜진 모양 그대로 막혀 있고, 누르기 · 글 누르기 · 자판 어느 길로도 바뀌거나 저장하지 않는다', async () => {
    draw({ mode: 'me' })
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: '카톡이 실패하면 문자로 대신 보내기' })
    const user = userEvent.setup()
    await user.click(box)
    await user.click(screen.getByText('카톡이 실패하면 문자로 대신 보내기'))
    box.focus()
    await user.keyboard(' {Enter}')
    fireEvent.click(box)
    await settle()
    expect(box.disabled).toBe(true)
    expect(box.checked).toBe(true)
    expectNothing()
  })
})

describe('AC-11308.3 시험 문자 보내기', () => {
  it.each([
    ['방식이 기록만', { mode: 'rec' }, {}],
    ['보내는 PC가 다른 PC', { mode: 'me', pcTag: 'ffffffffffffffff' }, {}],
    ['비트 PC가 아님', { mode: 'me' }, { bit: false, link: null }],
    ['열쇠 상태를 아직 모름', { mode: 'me' }, { link: null }],
    ['보내는 PC가 없음', { mode: 'me', pcTag: null }, { link: { ...LINK, linked: false, pcTag: null } }],
  ] as const)('AC-11308.3: %s이면 [시험 문자 보내기]가 눌리지 않는다', async (_, settings, helper) => {
    draw(settings, helper)
    expect(test().getAttribute('aria-disabled')).toBe('true')
    await press(test())
    expectNothing()
  })

  it('AC-11308.3: 방식이 내 번호로만이고 이 PC가 보내는 PC면 시험 줄을 차지해 도우미에 한 번 시키고 결과를 적은 뒤 기록을 다시 읽는다', async () => {
    draw({ mode: 'me' })
    await press(test())
    expect(claim).toHaveBeenCalledExactlyOnceWith(PC, true)
    expect(ask).toHaveBeenCalledTimes(1)
    const sent = ask.mock.calls[0]![0]
    // 받는 번호 칸이 없다 — 도우미가 저장된 시험 번호로만 보낸다. 글은 시안 예시 값으로 채우고 이름 자리는 남긴다(도우미가 가려 채움)
    expect(sent).toEqual({ do: 'send', id: ID, name: '김하늘', text: expect.any(String) })
    expect(sent.text).toContain('안녕하세요 {환자명}님, 가나정형외과의원입니다.')
    expect(sent.text).toContain('▶ 예약 일시: 12월 15일 (화) 10:00\n▶ 진료 항목: 도수')
    expect(sent.text).toContain('051-000-0000')
    expect(report).toHaveBeenCalledExactlyOnceWith(ID, PC, { sent: true, arrived: true, type: 'LMS', code: null })
    expect(refresh).toHaveBeenCalled()
    expect(within(card('보내기 방식')).getByRole('status').textContent).toBe('문자 도착시험 문자 · 45원')
  })

  it('AC-11308.3: 보내는 동안 또 눌러도 한 번만 나간다', async () => {
    let finish: (value: unknown) => void = () => {}
    ask.mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    draw({ mode: 'me' })
    await press(test())
    expect(test().getAttribute('aria-busy')).toBe('true')
    await press(test())
    finish({ ok: true, reply: { do: 'send', sent: true, arrived: false, type: 'SMS', code: null } })
    await settle()
    expect([vi.mocked(claim).mock.calls.length, ask.mock.calls.length, vi.mocked(report).mock.calls.length]).toEqual([1, 1, 1])
    expect(test().getAttribute('aria-busy')).toBeNull()
  })

  it('AC-11308.3: 솔라피가 거절하면 그 번호를 적고 오류로 보인다', async () => {
    ask.mockResolvedValue({ ok: true, reply: { do: 'send', sent: false, arrived: false, type: null, code: 'E-KAKAO-MONEY' } })
    draw({ mode: 'me' })
    await press(test())
    expect(report).toHaveBeenCalledExactlyOnceWith(ID, PC, { sent: false, arrived: false, type: null, code: 'E-KAKAO-MONEY' })
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-MONEY')
  })

  it('AC-11308.3: 통로 오류로 답을 못 받으면 결과를 적지 않고(10분 뒤 확인 못 함) 다시 보내지도 않는다', async () => {
    ask.mockResolvedValue({ ok: false, code: 'E-BRIDGE-DISCONNECTED' })
    draw({ mode: 'me' })
    await press(test())
    expect(report).not.toHaveBeenCalled()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert').textContent).toContain('E-BRIDGE-DISCONNECTED')
    expect(refresh).toHaveBeenCalled()
  })

  it('AC-11308.3: 줄을 못 차지하면(오늘 10건 다 씀) 도우미를 부르지 않고 E-KAKAO-LIMIT다. 차지하다 실패하면 E-KAKAO-SAVE', async () => {
    vi.mocked(claim).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('x'))
    draw({ mode: 'me' })
    await press(test())
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-LIMIT')
    await press(test())
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-SAVE')
    expect(ask).not.toHaveBeenCalled()
    expect(report).not.toHaveBeenCalled()
  })
})

describe('AC-11326.2 차지한 줄 → 도우미에 시킬 것', () => {
  const TALK = { channelId: 'KA01PF_fake', vars: { 이름: '환자명', 날짜: '예약일시', 전화: '병원전화' }, title: null, sub: null } as const
  const LINKED: KakaoClaim = { msg: { ...TEST_MSG, stage: 'day', name: '홍길동', chart: '1042', day: '2026-12-15', start: 600, kinds: '도수' }, body: '{환자명}님 {예약일시}', solapiId: 'KA01TP_fake', talk: { ...TALK } }
  const VARS = [
    ['이름', '{환자명}'],
    ['날짜', '12월 15일 (화) 10:00'],
    ['전화', '051-000-0000'],
  ]

  it('AC-11326.2: 이은 문구면 talk다 — 채널 · 문구 번호 · 빈칸 값 · 이름뿐이고 글 · 받는 번호 칸이 없다. 빈칸 값의 이름 자리는 남긴다', () => {
    expect(sendAsk(LINKED, CLINIC)).toEqual({ do: 'talk', id: ID, channel: 'KA01PF_fake', template: 'KA01TP_fake', vars: VARS, name: '홍길동' })
  })

  it('AC-11326.2: 이름 없는 줄은 차트번호로 찾게 하고, 시험 줄은 예시 값 · 예시 이름이다', () => {
    expect(sendAsk({ ...LINKED, msg: { ...LINKED.msg, name: null } }, CLINIC)).toEqual({ do: 'talk', id: ID, channel: 'KA01PF_fake', template: 'KA01TP_fake', vars: VARS, chart: '1042' })
    // 시험할 문구(fu)는 예정일 문구라 시각이 없다 — 미리 보기와 같은 값이다
    expect(sendAsk({ ...LINKED, msg: { ...TEST_MSG, template: 'fu' } }, CLINIC)).toEqual({
      do: 'talk',
      id: ID,
      channel: 'KA01PF_fake',
      template: 'KA01TP_fake',
      vars: [VARS[0], ['날짜', '12월 15일 (화)'], VARS[2]],
      name: '김하늘',
    })
  })

  it('AC-11326.2: 안 이은 문구면 지금처럼 문자(send)다', () => {
    expect(sendAsk({ ...LINKED, solapiId: null, talk: null }, CLINIC)).toEqual({ do: 'send', id: ID, text: '{환자명}님 12월 15일 (화) 10:00', name: '홍길동' })
  })
})

describe('AC-11308.4 번호와 열쇠', () => {
  it('AC-11308.4: 시험 번호는 가린 글을 보이는 읽기 칸이고(적는 칸 아님), 화면 어디에도 열쇠 · 번호를 적는 칸이 없다', () => {
    const { container } = draw({ mode: 'me' })
    expect(screen.getByLabelText('시험 번호').textContent).toBe('010-****-0000')
    const fields = [...container.querySelectorAll('input, textarea, select, [contenteditable]')]
    expect(fields.map((field) => field.getAttribute('aria-label') ?? field.closest('label')?.textContent)).toEqual([
      '전날',
      '당일',
      '예약을 넣을 때 ‘확정 안내’를 처음부터 켜 두기',
      '하루 건수',
      '카톡이 실패하면 문자로 대신 보내기',
    ])
  })

  it('AC-11308.4: 이 PC에 시험 번호가 없으면 시험 번호 칸은 —다', () => {
    draw({ mode: 'me' }, { bit: false, link: null })
    expect(screen.getByLabelText('시험 번호').textContent).toBe('—')
  })
})
