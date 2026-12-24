// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorInfo } from '@/lib/errors'
import { createPhoneKeys, type KeyBox } from '@/lib/phoneLink/keys'
import { AWAY_MS, POLL_MS } from '@/lib/phoneLink/poll'
import type { LinkRow, PhoneServer, PolledMsg } from '@/lib/phoneLink/server'
import { pairCode, pcCommit } from '@/lib/phoneMemo/crypto'
import type { PcSay, PhoneAsk, PhoneItem, PhonePeriod, PhoneSealed } from '@/types/phoneMemo'
import type { PhoneClient } from '@/workers/phoneClient'
import type { TickSource } from '@/workers/tickClient'
import { PhoneMemo } from './PhoneMemo'

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// 시안의 12월 22일(월). 모두 지어낸 값이며 PC가 알린 기관기호는 시안 예시와 다르게 둔다.
const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const NOW = Date.parse('2025-12-23T14:13:00+09:00')
const DAY = '2025-12-22'
const PERIOD = { from: '2025-12-01', to: '2025-12-23' }
const INSTITUTION = '73518246'
const ASK = { k: 'ask', q: 'state' } as const
const state = (period: PhonePeriod | null = PERIOD): PcSay => ({ k: 'state', period, ready: true, institution: INSTITUTION })
const kim: PhoneItem = {
  id: 'a'.repeat(64), c: '1'.repeat(64), name: '김민수', date: DAY,
  rx: [{ name: '가상 신경차단술', qty: 2, benefit: true }], dx: [{ c: 'M5136', n: '가상 추간판 변성', m: true }],
  memo: 'Lt L4,5 MBB 시행함\n요통 및 하지방사통 지속',
  only: false, on: true, warns: [], today: false, manual: false,
  chart: [{ kind: 'subj', text: '가상 허리 통증 3개월째' }],
  extra: {
    medicaid: false,
    notes: [{ code: 'MM421', name: '가상 처방', text: 'Lt L4,5' }, { code: 'MM422', name: '가상 처방 둘', text: '' }],
    picks: [{ code: 'M5456', name: '가상 요통', n: 2, on: true }, { code: 'M7510', name: '회전근개 증후군', n: 17, on: false }],
  },
}
const park: PhoneItem = {
  id: 'b'.repeat(64), c: '2'.repeat(64), name: '박서진', date: DAY,
  rx: [{ name: '초음파 유도', qty: 1, benefit: false }], dx: [],
  memo: 'Rt knee IA 시행 (초음파 유도)', only: false, on: true, warns: [], today: false, manual: false, chart: [],
}
const lee: PhoneItem = {
  ...park, id: 'c'.repeat(64), c: '3'.repeat(64), name: '이가영', rx: [{ name: '체외충격파', qty: 1, benefit: false }],
  memo: 'Rt shoulder ESWT 시행\n석회성건염 F/U', on: false,
  warns: ['충격파는 같은 부위 한 달에 3번째예요. 메모에 까닭을 적어 주세요.'],
}
const list = (items: PhoneItem[], day = DAY): PcSay => ({ k: 'list', day, items, counts: { go: items.length, check: 4, done: 31 } })
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const click = (name: string) => fireEvent.click(button(name))
const autoSwitch = () => screen.getByRole('switch', { name: '자동 승인' })
const toggle = (name: string, checked: boolean) => fireEvent.click(screen.getByRole('switch', { name: new RegExp(name), checked }))
const textbox = (name: string) => screen.getByRole('textbox', { name }) as HTMLTextAreaElement
// 강조 태그로 나눈 글도 공백 · 문장 부호를 포함해 통째로 맞춘다.
function exact(text: string) {
  return screen.getByText((_, node) => node?.textContent === text && ![...node.children].some((child) => child.textContent === text))
}

/** 실제 짝짓기와 열쇠 보관 순서를 쓰되, 한 시험 안에서만 살아 있는 메모리 상자를 준다. */
async function phone(paired: boolean, before: { auto: number; old: PcSay[] } | null = null) {
  vi.stubGlobal('crypto', webcrypto)
  let time = NOW
  const now = () => time
  const records = new Map<string, unknown>()
  const box: KeyBox = {
    async get(role) { return records.get(role) },
    async all() { return [...records.values()] },
    async put(record) { records.set(record.role, record) },
    async del(role) { records.delete(role) },
  }
  const keys = createPhoneKeys(box, now)
  const pc = await keys.makePc()
  vi.stubGlobal('CryptoKey', pc.ecdh.constructor)
  const record = paired ? await keys.finishPhone(await keys.makePhone(), LINK, pc.pcKey) : null
  const row: LinkRow = {
    state: paired ? 'on' : 'wait', pcSeen: new Date(time).toISOString(), phoneSeen: null,
    pcKey: paired ? pc.pcKey : null, pcNonce: paired ? pc.pcNonce : null,
    phoneKey: record?.phoneKey ?? null, signKey: record?.signKey ?? null,
    label: paired ? '가상 폰' : null, pairedAt: paired ? new Date(time).toISOString() : null,
  }

  // 서버는 번호 · 잠긴 글만 준다. 화면에 보일 값은 Worker의 open에서만 나온다.
  let serial = 0
  const msgs: PolledMsg[] = []
  const server = {
    open: vi.fn<PhoneServer['open']>(),
    on: vi.fn<PhoneServer['on']>(),
    reveal: vi.fn<PhoneServer['reveal']>(),
    // 기다리는 짝은 PC 잠금 값만 준다(PC 열쇠 · 한 번 값은 PC가 드러낼 때 줄에 들어온다)
    findWaiting: vi.fn<PhoneServer['findWaiting']>(async () => ({ id: LINK, pcCommit: await pcCommit(pc.pcKey, pc.pcNonce) })),
    join: vi.fn<PhoneServer['join']>(async (_, phoneKey, signKey, label) => {
      Object.assign(row, { state: 'meet', phoneKey, signKey, label })
      return true
    }),
    readLink: vi.fn<PhoneServer['readLink']>(async () => ({ ...row })),
    off: vi.fn<PhoneServer['off']>(async () => {
      row.state = 'off'
      return true
    }),
    send: vi.fn<PhoneServer['send']>(async () => ++serial),
    poll: vi.fn<PhoneServer['poll']>(async (_link, _side, after) => ({
      state: row.state, otherSeen: row.pcSeen, msgs: msgs.filter((msg) => msg.id > after),
    })),
  } satisfies PhoneServer
  const sealed = (body: string): PhoneSealed => ({ iv: 'AAECAwQFBgcICQoL', body: btoa(body) })
  const approved = sealed('approved')
  const client = {
    open: vi.fn<PhoneClient['open']>(),
    seal: vi.fn<PhoneClient['seal']>(async () => sealed('phone-' + ++serial)),
    approve: vi.fn<PhoneClient['approve']>().mockResolvedValue(approved),
    close: vi.fn(),
  } satisfies Pick<PhoneClient, 'open' | 'seal' | 'approve' | 'close'>

  let ring: (() => void) | undefined
  const ticks = {
    start: vi.fn((_ms: number, cb: () => void) => { ring = cb }),
    stop: vi.fn(() => { ring = undefined }),
  } satisfies TickSource
  async function tick(elapsed = 0) {
    time += elapsed
    await act(async () => {
      expect(ring).toBeTypeOf('function')
      ring?.()
    })
  }
  /** PC의 답. elapsed: 그만큼 잠들었다 깬 첫 묻기에 함께 온다 */
  async function reply(say: PcSay, elapsed = 0) {
    row.pcSeen = new Date(time + elapsed).toISOString()
    const id = ++serial
    const msg = sealed('pc-' + id)
    msgs.push({ id, ...msg })
    client.open.mockResolvedValueOnce(structuredClone(say))
    const key = (await keys.load('phone', LINK))?.key // 마지막 글(bye)을 받으면 열쇠를 지운다
    await tick(elapsed)
    expect(client.open).toHaveBeenLastCalledWith(key, LINK, expect.objectContaining(msg))
  }
  async function sent(ask: PhoneAsk) {
    await waitFor(() => expect(client.seal.mock.calls.at(-1)?.[2]).toStrictEqual(ask))
    const last = client.seal.mock.calls.at(-1)!
    expect(last[0]).toBe(((await keys.load('phone', LINK)) ?? record)?.key)
    expect(last[1]).toBe(LINK)
    const locked = await client.seal.mock.results.at(-1)!.value
    await waitFor(() => expect(server.send).toHaveBeenLastCalledWith(LINK, 'phone', locked))
  }

  // 폰 화면이 닫힌 사이 와 있던 글(번호 1부터)과 켜 둔 자동 승인
  if (before) {
    await keys.setAuto(LINK, before.auto)
    for (const say of before.old) {
      msgs.push({ id: ++serial, ...sealed('pc-' + serial) })
      client.open.mockResolvedValueOnce(structuredClone(say))
    }
  }
  const props = { server, keys, client, ticks, now }
  const view = render(<PhoneMemo {...props} />)
  if (paired) await sent(ASK)
  else await screen.findByRole('button', { name: '이 폰 연결' })
  return { ...props, record, row, pc, approved, view, tick, reply, sent }
}

async function home(period: PhonePeriod | null = PERIOD) {
  const p = await phone(true)
  await p.reply(state(period))
  return p
}

async function showList(items = [kim, park, lee]) {
  const p = await home()
  click('12월 22일 메모 불러오기')
  await p.sent({ k: 'list', day: DAY })
  await p.reply(list(items))
  return p
}

describe('AC-19118.8 PC 상태를 모르는 ③', () => {
  const BUSY: PcSay = { k: 'error', code: 'E-PHONE-BUSY', about: 'state' }
  const asks = (p: Awaited<ReturnType<typeof phone>>) => p.client.seal.mock.calls.filter(([, , ask]) => ask.k === 'ask').length

  it('AC-19118.8 상태 물음에 E-PHONE-BUSY를 받으면 30초마다 저절로 다시 묻고, PC가 비면 날짜를 고르고 불러올 수 있다', async () => {
    const p = await phone(true)
    await p.reply(BUSY)
    expect(screen.getByRole('alert').textContent).toContain('E-PHONE-BUSY')
    expect(asks(p)).toBe(1)
    await p.tick(20_000)
    expect(asks(p)).toBe(1)
    p.row.pcSeen = new Date(p.now()).toISOString()
    await p.tick(10_000)
    await waitFor(() => expect(asks(p)).toBe(2))
    await p.reply(BUSY)
    p.row.pcSeen = new Date(p.now()).toISOString()
    await p.tick(30_000)
    await waitFor(() => expect(asks(p)).toBe(3))
    await p.reply(state(PERIOD))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button('12월 22일 메모 불러오기').disabled).toBe(false)
  })

  it('AC-19118.8 상태를 받은 ③에서는 저절로 다시 묻지 않는다(자동 승인이 꺼져 있을 때)', async () => {
    const p = await home()
    for (let n = 0; n < 5; n++) {
      p.row.pcSeen = new Date(p.now()).toISOString()
      await p.tick(30_000)
    }
    expect(asks(p)).toBe(1)
  })
})

describe('① 처음 · ② 짝 숫자', () => {
  it('AC-19104.1 짝이 없으면 처음 한 번 할 일과 잠금 안내를 시안 그대로 보인다', async () => {
    const p = await phone(false)
    expect(exact('폰으로 청구메모 넣기')).toBeTruthy()
    expect(exact('비트 PC가 켜져 있으면, 폰에서 메모를 보고 [넣기]를 눌러 그 PC의 비트에 넣을 수 있어요. 처음 한 번만 PC 옆에서 짝을 지어 주세요.')).toBeTruthy()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '1비트 PC에서 웹앱 청구 탭을 열고 [폰 연결하기]를 누르세요.',
      '2아래 [이 폰 연결]을 누르세요.',
      '3폰과 PC에 같은 숫자 6개가 나오면, PC에 뜬 창에서 [연결]을 누르세요.',
    ])
    expect(exact('환자 이름 · 메모는 잠근 채로만 서버를 지나요. 이 폰과 그 PC만 풀어 볼 수 있고, 폰에는 저장하지 않아요.')).toBeTruthy()
    expect(button('이 폰 연결').disabled).toBe(false)
    expect(p.server.join).not.toHaveBeenCalled()
  })

  it('AC-19104.4 기다리는 짝에 공개 열쇠 둘을 넣고, PC가 드러낸 열쇠가 잠금 값과 맞으면 그 짝의 숫자를 세 자리씩 보인다', async () => {
    const p = await phone(false)
    click('이 폰 연결')
    await waitFor(() => expect(p.server.join).toHaveBeenCalledTimes(1))
    expect(p.server.findWaiting).toHaveBeenCalledTimes(1)
    expect(p.server.join).toHaveBeenCalledExactlyOnceWith(LINK, expect.any(String), expect.any(String), expect.stringMatching(/^.{1,20}$/u))
    // PC가 열쇠를 드러내기 전: ①에 머물고 [이 폰 연결]은 잠긴다. 숫자는 아직 없다
    await p.tick()
    await p.tick(30_000)
    expect(button('이 폰 연결').disabled).toBe(true)
    expect(screen.queryByText('PC 화면의 숫자와 같은지 보세요')).toBeNull()
    expect(p.server.off).not.toHaveBeenCalled()
    // PC가 드러냈다(서버 줄에 PC 열쇠 · 한 번 값)
    p.row.pcKey = p.pc.pcKey
    p.row.pcNonce = p.pc.pcNonce
    await p.tick()
    expect(await screen.findByText('PC 화면의 숫자와 같은지 보세요')).toBeTruthy()
    const [, phoneKey, signKey] = p.server.join.mock.calls[0]
    const code = await pairCode(LINK, p.pc.pcKey, phoneKey, signKey, p.pc.pcNonce)
    expect(exact(code.slice(0, 3) + ' ' + code.slice(3))).toBeTruthy()
    expect(exact('PC에서 [연결]을 누르기를 기다리는 중…')).toBeTruthy()
    expect(exact('숫자가 다르면 PC 창에서 [취소]를 누르고 처음부터 다시 해 주세요. 숫자가 같아야 이 폰과 그 PC만 메모를 풀어 볼 수 있어요.')).toBeTruthy()
    expect(button('취소')).toBeTruthy()
    expect(await p.keys.load('phone', LINK)).toBeNull()
    p.row.state = 'on'
    p.row.pairedAt = new Date(p.now()).toISOString()
    await p.tick()
    await p.sent(ASK)
    expect(await p.keys.load('phone', LINK)).toMatchObject({ link: LINK, phoneKey, signKey })
    expect(screen.getByText('어느 날 메모를 넣을까요?')).toBeTruthy()
  })

  it('AC-19401.2 onPaired를 받으면 짝이 지어진 뒤 메모 화면으로 가지 않고 그쪽에 알린다(ERP 마감 폰 화면)', async () => {
    const p = await phone(false)
    const onPaired = vi.fn()
    p.view.rerender(<PhoneMemo server={p.server} keys={p.keys} client={p.client} ticks={p.ticks} now={p.now} onPaired={onPaired} />)
    fireEvent.click(await screen.findByRole('button', { name: '이 폰 연결' }))
    await waitFor(() => expect(p.server.join).toHaveBeenCalledTimes(1))
    p.row.pcKey = p.pc.pcKey
    p.row.pcNonce = p.pc.pcNonce
    await p.tick()
    await screen.findByText('PC 화면의 숫자와 같은지 보세요')
    expect(onPaired).not.toHaveBeenCalled()
    p.row.state = 'on'
    p.row.pairedAt = new Date(p.now()).toISOString()
    await p.tick()
    await waitFor(() => expect(onPaired).toHaveBeenCalledTimes(1))
    expect(await p.keys.load('phone', LINK)).toMatchObject({ link: LINK })
    expect(p.server.send).not.toHaveBeenCalled()
  })

  it('AC-19104.4 기다리는 PC가 없으면 짝 없음 오류 카드를 보인다', async () => {
    const p = await phone(false)
    p.server.findWaiting.mockResolvedValue(null)
    click('이 폰 연결')
    const alert = within(await screen.findByRole('alert'))
    expect(alert.getByText('연결을 기다리는 PC가 없어요')).toBeTruthy()
    expect(alert.getByText('비트 PC 청구 탭에서 [폰 연결하기]를 먼저 누르고 10분 안에 [이 폰 연결]을 눌러 주세요.')).toBeTruthy()
    expect(alert.getByText('오류 번호 E-PHONE-NO-PC')).toBeTruthy()
    expect(p.server.join).not.toHaveBeenCalled()
  })

  it('AC-19104.4 PC가 드러낸 열쇠 · 한 번 값이 잠금 값과 다르면 숫자를 보이지 않고 짝을 끊고 E-PHONE-BAD 카드와 함께 ①로 돌아간다', async () => {
    const p = await phone(false)
    click('이 폰 연결')
    await waitFor(() => expect(p.server.join).toHaveBeenCalledTimes(1))
    // 가운데 서버가 다른 PC 열쇠를 넣었다
    p.row.pcKey = (await p.keys.makePc()).pcKey
    p.row.pcNonce = p.pc.pcNonce
    await p.tick()
    const alert = within(await screen.findByRole('alert'))
    expect(alert.getByText('오류 번호 E-PHONE-BAD')).toBeTruthy()
    expect(screen.queryByText('PC 화면의 숫자와 같은지 보세요')).toBeNull()
    expect(p.server.off).toHaveBeenCalledExactlyOnceWith(LINK)
    expect(await p.keys.load('phone', LINK)).toBeNull()
    expect(button('이 폰 연결').disabled).toBe(false)
  })

  it('AC-19104.4 PC가 60초 안에 열쇠를 드러내지 않으면 짝을 끊고 E-PHONE-NO-PC 카드와 함께 ①로 돌아간다', async () => {
    const p = await phone(false)
    click('이 폰 연결')
    await waitFor(() => expect(p.server.join).toHaveBeenCalledTimes(1))
    await p.tick(59_999)
    expect(button('이 폰 연결').disabled).toBe(true)
    expect(p.server.off).not.toHaveBeenCalled()
    await p.tick(1)
    const alert = within(await screen.findByRole('alert'))
    expect(alert.getByText('오류 번호 E-PHONE-NO-PC')).toBeTruthy()
    expect(p.server.off).toHaveBeenCalledExactlyOnceWith(LINK)
    expect(screen.queryByText('PC 화면의 숫자와 같은지 보세요')).toBeNull()
    expect(button('이 폰 연결').disabled).toBe(false)
  })

  it('AC-19104.7 폰에서 취소하면 아직 열쇠가 저장되지 않은 짝도 off로 하고 ①로 돌아간다', async () => {
    const p = await phone(false)
    click('이 폰 연결')
    await waitFor(() => expect(p.server.join).toHaveBeenCalledTimes(1))
    p.row.pcKey = p.pc.pcKey
    p.row.pcNonce = p.pc.pcNonce
    await p.tick()
    fireEvent.click(await screen.findByRole('button', { name: '취소' }))
    expect(await screen.findByRole('button', { name: '이 폰 연결' })).toBeTruthy()
    expect(p.server.off).toHaveBeenCalledExactlyOnceWith(LINK)
    expect(await p.keys.load('phone', LINK)).toBeNull()
    expect(screen.queryByText('PC 화면의 숫자와 같은지 보세요')).toBeNull()
  })
})

describe('③ 날짜 고르기 · ⑧ PC 답 없음', () => {
  it('AC-19106.1 AC-19120.1 상태를 묻고, PC가 알린 기간과 마지막 연락을 보인다', async () => {
    const p = await phone(true)
    expect(p.ticks.start).toHaveBeenLastCalledWith(POLL_MS.phoneWait, expect.any(Function))
    await p.reply(state())
    expect(p.server.poll).toHaveBeenCalledWith(LINK, 'phone', 0)
    expect(p.ticks.start).toHaveBeenLastCalledWith(POLL_MS.phone, expect.any(Function))
    for (const line of [
      '어느 날 메모를 넣을까요?', '비트 PC', '켜짐 · 방금 답함', '비트 내원내역', '12월 1일 ~ 12월 23일',
      '오늘 12/23', '어제 12/22', '하루 고르기', '기간 고르기',
      'PC 비트의 내원내역 창에 들어 있는 날만 넣을 수 있어요. 다른 날은 PC에서 내원내역 기간을 바꿔 주세요.',
    ]) expect(exact(line)).toBeTruthy()
    expect(button('12월 22일 메모 불러오기').disabled).toBe(false)
    expect(button('이 폰 연결 끊기')).toBeTruthy()
    await p.tick(59_999)
    expect(exact('켜짐 · 방금 답함')).toBeTruthy()
    await p.tick(1)
    expect(exact('켜짐 · 1분 전 답함')).toBeTruthy()
  })

  it('AC-19106.2 AC-19120.1 오늘 · 어제 · 하루 고르기로 바꾼 날을 단추에 보이고 그날 목록을 청한다', async () => {
    const p = await home()
    click('오늘 12/23')
    expect(button('12월 23일 메모 불러오기').disabled).toBe(false)
    click('어제 12/22')
    expect(button('12월 22일 메모 불러오기').disabled).toBe(false)
    click('하루 고르기')
    const date = screen.getByLabelText('하루 고르기', { selector: 'input' }) as HTMLInputElement
    expect([date.type, date.min, date.max]).toEqual(['date', PERIOD.from, PERIOD.to])
    fireEvent.change(date, { target: { value: '2025-12-05' } })
    click('12월 5일 메모 불러오기')
    await p.sent({ k: 'list', day: '2025-12-05' })
  })

  it('AC-19106.2 기간을 모르면 못 불러오고, 기간 밖의 칩과 날짜로는 목록을 청하지 못한다', async () => {
    const p = await home(null)
    expect(button(/메모 불러오기$/).disabled).toBe(true)
    await p.reply(state({ from: '2025-12-02', to: '2025-12-21' }))
    expect(button('오늘 12/23').disabled).toBe(true)
    expect(button('어제 12/22').disabled).toBe(true)
    click('하루 고르기')
    const date = screen.getByLabelText('하루 고르기', { selector: 'input' }) as HTMLInputElement
    expect([date.min, date.max]).toEqual(['2025-12-02', '2025-12-21'])
    for (const value of ['2025-12-01', '2025-12-22']) {
      fireEvent.change(date, { target: { value } })
      const outside = screen.queryByRole('button', { name: /12월 (1|22)일 메모 불러오기/ }) as HTMLButtonElement | null
      if (outside) expect(outside.disabled).toBe(true)
    }
    expect(p.client.seal.mock.calls.map(([, , ask]) => ask)).toEqual([ASK])
  })

  it('AC-19106.3 연결을 끊으면 서버 짝과 폰 열쇠를 없애고 ①로 돌아간다', async () => {
    const p = await home()
    click('이 폰 연결 끊기')
    expect(await screen.findByRole('button', { name: '이 폰 연결' })).toBeTruthy()
    expect(p.server.off).toHaveBeenCalledExactlyOnceWith(LINK)
    expect(await p.keys.load('phone', LINK)).toBeNull()
  })

  it('AC-19106.4 정확히 2분은 ③, 넘으면 ⑧을 보이고 PC가 답하면 누르지 않아도 ③으로 돌아온다', async () => {
    const p = await home()
    await p.tick(AWAY_MS)
    expect(exact('켜짐 · 2분 전 답함')).toBeTruthy()
    await p.tick(1)
    expect(exact('비트 PC가 2분째 답이 없어요')).toBeTruthy()
    await p.tick(119_999)
    expect(exact('비트 PC가 4분째 답이 없어요')).toBeTruthy()
    expect(exact('비트 PC')).toBeTruthy()
    expect(exact('마지막 답 오후 2:13')).toBeTruthy()
    expect(exact('PC의 청구 탭이 닫혔거나, PC가 잠자기에 들어갔을 수 있어요. PC에서 청구 탭을 다시 열면 저절로 이어져요.')).toBeTruthy()
    expect(button('다시 확인')).toBeTruthy()
    expect(button('이 폰 연결 끊기')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /메모 불러오기$/ })).toBeNull()
    await p.reply(state())
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    expect(screen.queryByText('비트 PC가 4분째 답이 없어요')).toBeNull()
  })

  it('AC-19106.4 다시 확인은 상태를 다시 묻는다', async () => {
    const p = await home()
    await p.tick(AWAY_MS + 1)
    p.client.seal.mockClear()
    click('다시 확인')
    await p.sent(ASK)
  })

  it('AC-19106.4 PC가 묻기에는 답해도 보낸 요청(불러오기)에 2분 넘게 답이 없으면 ⑧로 가고 요청을 다시 보내지 않는다. 늦게라도 PC가 답하면 ③으로 돌아온다', async () => {
    const p = await home()
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    const sends = p.server.send.mock.calls.length
    // PC 청구 탭은 묻기마다 살아 있다(마지막 연락은 늘 지금)
    const alive = async (elapsed: number) => {
      p.row.pcSeen = new Date(p.now() + elapsed).toISOString()
      await p.tick(elapsed)
    }
    await alive(AWAY_MS)
    expect(screen.queryByText(/분째 답이 없어요$/)).toBeNull()
    await alive(1)
    expect(exact('비트 PC가 2분째 답이 없어요')).toBeTruthy()
    expect(exact('마지막 답 오후 2:13')).toBeTruthy()
    expect(button('다시 확인')).toBeTruthy()
    await alive(60_000)
    expect(exact('비트 PC가 3분째 답이 없어요')).toBeTruthy()
    expect(p.server.send).toHaveBeenCalledTimes(sends)
    await p.reply(state())
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    expect(screen.queryByText(/분째 답이 없어요$/)).toBeNull()
  })

  it('AC-19106.4 넣기를 보낸 뒤 PC가 2분 넘게 답이 없어도 넣기를 저절로 다시 보내지 않고 ⑧로 간다. 늦게 온 진행이면 ⑥으로 이어 본다', async () => {
    const p = await showList()
    click('2명 비트에 넣기')
    click('넣기')
    await waitFor(() => expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', p.approved))
    p.row.pcSeen = new Date(p.now() + AWAY_MS + 1).toISOString()
    await p.tick(AWAY_MS + 1)
    expect(exact('비트 PC가 2분째 답이 없어요')).toBeTruthy()
    expect(p.client.approve).toHaveBeenCalledTimes(1)
    await p.reply({ k: 'run', order: [kim.id, park.id], done: 1, total: 2 })
    expect(exact('PC가 비트에 넣고 있어요')).toBeTruthy()
    expect(exact('1 / 2명')).toBeTruthy()
    expect(p.client.approve).toHaveBeenCalledTimes(1)
  })
})

describe('④ 목록 · ④-2 고치기', () => {
  it('AC-19107.2 AC-19107.4 목록 제목 · 알약 · 이름 전체 · 증상 · 상병 · 처방내역 · 메모 · 특정내역과 상병을 보이고 해시는 숨긴다', async () => {
    await showList([kim, park])
    for (const line of [
      '12월 22일 · 넣을 메모 2명', '넣기 2', '확인 필요 4', '이미 넣음 31',
      '가상 허리 통증 3개월째', '상병1개', 'M5136 가상 추간판 변성', '가상 신경차단술×2', kim.memo, '특정내역 1 · 상병 1', '초음파 유도×1 · 비급여', park.memo,
    ]) expect(exact(line)).toBeTruthy()
    expect(screen.getByText('김민수')).toBeTruthy()
    expect(screen.getByText('박서진')).toBeTruthy()
    expect(screen.getAllByText('12/22')).toHaveLength(2)
    expect(screen.getAllByRole('switch', { checked: true })).toHaveLength(2)
    for (const hidden of ['차트번호', '비트 메모 바꿈', kim.id, kim.c, park.id, park.c]) {
      expect(document.body.textContent).not.toContain(hidden)
    }
  })

  it('AC-19107.2 목록은 화면에만 두고 탭을 떠나면 버린다', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {})
    const open = vi.fn()
    vi.stubGlobal('indexedDB', { open })
    const p = await showList()
    expect(exact(kim.memo)).toBeTruthy()
    p.view.unmount()
    expect(p.client.close).toHaveBeenCalledTimes(1)
    expect(write).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    await home()
    expect(document.body.textContent).not.toContain(kim.memo)
  })

  it('AC-19107.2 빈 목록에는 그날 넣을 메모가 없다고 알린다', async () => {
    await showList([])
    expect(exact('그날 넣을 메모가 없어요.')).toBeTruthy()
    expect(screen.getAllByRole('switch')).toEqual([autoSwitch()])
  })

  it('AC-19107.3 경고가 있는 줄만 처음에 꺼지고 켜면 넣기 수에 더한다', async () => {
    await showList()
    expect(exact('⚠ 규칙 경고가 있어 꺼 두었어요. 눌러서 경고를 보고 고쳐 주세요.')).toBeTruthy()
    expect(exact('넣기 2')).toBeTruthy()
    toggle('이가영', false)
    expect(screen.getByRole('switch', { name: /이가영/, checked: true })).toBeTruthy()
    expect(exact('넣기 3')).toBeTruthy()
    expect(button('3명 비트에 넣기').disabled).toBe(false)
  })

  it('AC-19107.8 AC-19109.1 [모두 켜기]는 경고가 있는 사람까지 켜고 [모두 끄기]로 바뀌며, 확인 창이 경고 있는 사람 수를 알린다', async () => {
    const p = await showList()
    click('모두 켜기')
    expect(screen.queryAllByRole('switch', { checked: false })).toEqual([autoSwitch()])
    click('3명 비트에 넣기')
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('규칙 경고').parentElement?.textContent).toBe('규칙 경고1명')
    expect(dialog.getByText('규칙 경고가 있는 1명도 함께 넣어요.')).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: '취소' }))
    click('모두 끄기')
    expect(screen.queryAllByRole('switch', { checked: true })).toEqual([])
    expect(button('0명 비트에 넣기').disabled).toBe(true)
    click('모두 켜기')
    click('3명 비트에 넣기')
    click('넣기')
    await waitFor(() => expect(p.client.approve).toHaveBeenCalled())
    expect(p.client.approve.mock.calls[0][0].items).toEqual([kim, park, lee].map(({ id, c }) => ({ id, c })))
  })

  it('AC-19107.8 한 사람이라도 꺼져 있으면 [모두 켜기]이고, 경고 있는 사람이 없으면 확인 창에 경고 줄이 없다', async () => {
    await showList([kim, park])
    expect(button('모두 끄기')).toBeTruthy()
    toggle('김민수', true)
    click('모두 켜기')
    click('2명 비트에 넣기')
    expect(within(screen.getByRole('dialog')).queryByText(/규칙 경고/)).toBeNull()
  })

  it('AC-19107.5 아래에 고치기 안내와 켠 사람 수를 보이고 모두 끄면 넣지 못한다', async () => {
    const p = await showList()
    const note = exact('메모를 누르면 청구메모 · 특정내역 · 상병을 고칠 수 있어요.')
    expect(exact(lee.memo).compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(note.compareDocumentPosition(button('2명 비트에 넣기')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    toggle('김민수', true)
    expect(button('1명 비트에 넣기').disabled).toBe(false)
    toggle('박서진', true)
    expect(exact('넣기 0')).toBeTruthy()
    expect(button('0명 비트에 넣기').disabled).toBe(true)
    click('0명 비트에 넣기')
    expect(screen.queryByText('비트에 청구메모를 넣을까요?')).toBeNull()
    expect(p.client.approve).not.toHaveBeenCalled()
  })

  it('AC-19107.5 아래 [넣기] 줄은 폰 아래 고정 메뉴(--phone-bar, phone-app) 위에 붙어 가려지지 않는다', async () => {
    await showList()
    const dock = button('2명 비트에 넣기').closest('.sticky')!
    expect(dock.className.split(/\s+/)).toEqual(expect.arrayContaining(['sticky', 'bottom-0', 'max-md:bottom-(--phone-bar)']))
  })

  it('AC-19108.1 AC-19108.2 청구메모만 고치면 메모만 잠가 보내고 PC가 새 목록을 줄 때 그 목록으로 돌아온다', async () => {
    const p = await showList()
    fireEvent.click(exact(kim.memo))
    expect(exact('김민수 · 12월 22일')).toBeTruthy()
    expect(textbox('청구메모').value).toBe(kim.memo)
    const memo = kim.memo + ', 통증 지속(VAS 6)'
    fireEvent.change(textbox('청구메모'), { target: { value: memo } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, memo })
    expect(screen.queryByRole('button', { name: /명 비트에 넣기$/ })).toBeNull()
    const revised = { ...kim, memo: 'PC가 돌려준 가상 메모', c: '4'.repeat(64) }
    await p.reply(list([revised, park]))
    expect(exact(revised.memo)).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: '청구메모' })).toBeNull()
    expect(button('2명 비트에 넣기')).toBeTruthy()
  })

  it('AC-19108.2 바꾼 특정내역과 새로 고른 상병만 보내고 되돌린 메모와 그대로 둔 코드는 뺀다', async () => {
    const p = await showList()
    p.client.seal.mockClear()
    p.server.send.mockClear()
    fireEvent.click(exact(kim.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '임시' } })
    fireEvent.change(textbox('청구메모'), { target: { value: kim.memo } })
    const note = textbox('MM421 특정내역 메모')
    fireEvent.change(note, { target: { value: 'Lt L4,5 MBB' } })
    fireEvent.blur(note)
    fireEvent.click(screen.getByRole('checkbox', { name: /^M7510 / }))
    expect(p.client.seal).not.toHaveBeenCalled()
    expect(p.server.send).not.toHaveBeenCalled()
    click('저장')
    await p.sent({
      k: 'edit', day: DAY, id: kim.id,
      notes: [{ code: 'MM421', text: 'Lt L4,5 MBB' }],
      picks: [{ code: 'M7510', on: true }],
    })
    expect(p.client.seal).toHaveBeenCalledTimes(1)
    expect(p.server.send).toHaveBeenCalledTimes(1)
  })

  it('AC-19108.4 경고 카드를 고치다가 취소하면 아무것도 보내지 않고 원래 목록으로 돌아온다', async () => {
    const p = await showList()
    p.client.seal.mockClear()
    p.server.send.mockClear()
    fireEvent.click(exact(lee.memo))
    expect(exact('이가영 · 12월 22일')).toBeTruthy()
    expect(exact('⚠ 규칙 경고')).toBeTruthy()
    expect(exact(lee.warns[0])).toBeTruthy()
    fireEvent.change(textbox('청구메모'), { target: { value: '가상 수정' } })
    click('취소')
    expect(exact(lee.memo)).toBeTruthy()
    expect(button('2명 비트에 넣기')).toBeTruthy()
    expect(p.client.seal).not.toHaveBeenCalled()
    expect(p.server.send).not.toHaveBeenCalled()
  })
})

describe('④-2 고치기 오류', () => {
  it('AC-19108.2 PC가 고치기를 하지 못했다고(오류 about edit) 답하면 고치기 화면을 연 채 그 번호의 오류 카드를 보이고 다시 저장할 수 있다', async () => {
    const p = await showList()
    fireEvent.click(exact(kim.memo))
    const memo = kim.memo + ' 가상 추가'
    fireEvent.change(textbox('청구메모'), { target: { value: memo } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, memo })
    await p.reply({ k: 'error', code: 'E-PHONE-BUSY', about: 'edit' })
    expect(textbox('청구메모').value).toBe(memo)
    const alert = within(screen.getByRole('alert'))
    expect(alert.getByText(errorInfo('E-PHONE-BUSY').what)).toBeTruthy()
    expect(alert.getByText('오류 번호 E-PHONE-BUSY')).toBeTruthy()
    expect(button('저장').disabled).toBe(false)
  })
})

const together = '고른 특정내역 · 상병도 함께 넣어요.'

describe('⑤ 넣기 전 확인', () => {
  it('AC-19109.1 한국 날짜의 요일과 켠 수, state의 기관기호 뒤 네 자리를 가려 보이고 취소하면 승인하지 않는다', async () => {
    const p = await showList()
    click('2명 비트에 넣기')
    const dialog = within(screen.getByRole('dialog'))
    for (const line of [
      '비트에 청구메모를 넣을까요?', '날짜', '12월 22일(월)', '사람', '2명', '기관기호', '7351****',
      together,
      '넣는 동안 그 PC 화면이 저절로 움직여요. PC 옆에 사람이 있으면 마우스를 놓아 달라고 해 주세요.',
    ]) expect(dialog.getByText(line)).toBeTruthy()
    expect(dialog.queryByText(/비트 메모 바꿈|다른 메모가 있는/)).toBeNull()
    expect(document.body.textContent).not.toContain(INSTITUTION)
    expect(dialog.getByRole('button', { name: '넣기' })).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button('2명 비트에 넣기')).toBeTruthy()
    expect(p.client.approve).not.toHaveBeenCalled()
  })

  it('AC-19107.7 AC-19109.1 비트 메모를 바꾸는 사람은 켠 사람 가운데서만 알약과 확인 창에 세고, 뒤에 붙이는 사람은 세지 않는다', async () => {
    await showList([
      { ...kim, old: { how: 'replace', text: '직원이 넣은 다른 메모' } },
      { ...park, old: { how: 'append', text: '앞에 있던 메모' } },
      { ...lee, old: { how: 'replace', text: '꺼 둔 사람의 메모' } },
    ])
    expect(exact('비트 메모 바꿈 1')).toBeTruthy()
    click('2명 비트에 넣기')
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('비트 메모 바꿈').parentElement?.textContent).toBe('비트 메모 바꿈1명')
    expect(dialog.getByText('비트에 다른 메모가 있는 1명은 그 메모를 지우고 새 메모로 바꿔요.')).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: '취소' }))
    toggle('김민수', true)
    expect(screen.queryByText(/비트 메모 바꿈/)).toBeNull()
  })

  it('AC-19109.1 특정내역 · 상병이 있는 사람을 끄면 함께 넣는다는 줄이 없다', async () => {
    const p = await home()
    const day = '2025-12-23'
    click('오늘 12/23')
    click('12월 23일 메모 불러오기')
    await p.sent({ k: 'list', day })
    await p.reply(list([kim, park].map((item) => ({ ...item, date: day, today: true })), day))
    toggle('김민수', true)
    click('1명 비트에 넣기')
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('12월 23일(화)')).toBeTruthy()
    expect(dialog.getByText('1명')).toBeTruthy()
    expect(dialog.queryByText(together)).toBeNull()
  })

  it('AC-19109.2 확인 창에서 넣기를 눌러야 지금 켠 사람들의 id와 c만 승인하고 그 잠긴 글을 보낸다', async () => {
    const p = await showList()
    toggle('김민수', true)
    toggle('이가영', false)
    click('2명 비트에 넣기')
    expect(p.client.approve).not.toHaveBeenCalled()
    p.server.send.mockClear()
    click('넣기')
    await waitFor(() => expect(p.server.send).toHaveBeenCalledExactlyOnceWith(LINK, 'phone', p.approved))
    expect(p.client.approve).toHaveBeenCalledTimes(1)
    const [input] = p.client.approve.mock.calls[0]
    expect(input.key).toBe(p.record!.key)
    expect(input.sign).toBe(p.record!.sign)
    expect(input).toStrictEqual({
      key: p.record!.key, sign: p.record!.sign, link: LINK, institution: INSTITUTION, day: DAY,
      items: [{ id: park.id, c: park.c }, { id: lee.id, c: lee.c }],
    })
  })
})

// 화면 순서(김, 박)와 PC에서 넣는 순서(박, 김)를 바꿔 둔다.
const run = (done: number): PcSay => ({ k: 'run', order: [park.id, kim.id], done, total: 2 })
async function running() {
  const p = await showList()
  click('2명 비트에 넣기')
  click('넣기')
  await waitFor(() => expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', p.approved))
  await p.reply(run(0))
  return p
}

describe('⑥ 넣는 중 · ⑦ 끝', () => {
  it('AC-19109.5 진행마다 order[done]의 id로 목록에서 이름을 찾는다', async () => {
    const p = await running()
    expect(exact('PC가 비트에 넣고 있어요')).toBeTruthy()
    expect(exact('0 / 2명')).toBeTruthy()
    expect(exact('박서진 넣는 중 · 한 명에 15초쯤')).toBeTruthy()
    await p.reply(run(1))
    expect(exact('1 / 2명')).toBeTruthy()
    expect(exact('김민수 넣는 중 · 한 명에 15초쯤')).toBeTruthy()
    expect(exact('폰 화면을 꺼도 PC는 계속 넣어요. 다시 열면 이어서 보여요.')).toBeTruthy()
    expect(button('멈추기').disabled).toBe(false)
  })

  it('AC-19111.2 멈추기는 한 번만 보내고 진행이 더 와도 끝까지 멈추는 중… 단추를 잠근다', async () => {
    const p = await running()
    p.server.send.mockClear()
    click('멈추기')
    await p.sent({ k: 'stop' })
    expect(button('멈추는 중…').disabled).toBe(true)
    await p.reply(run(1))
    expect(button('멈추는 중…').disabled).toBe(true)
    click('멈추는 중…')
    expect(p.server.send).toHaveBeenCalledTimes(1)
    await p.reply({ k: 'done', entered: 1, stopped: true, lines: [], code: 'E-PHONE-STOPPED', left: 0 })
    expect(exact('1명 넣었어요')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '멈추는 중…' })).toBeNull()
  })

  it('AC-19109.6 끝 글의 넣은 수와 확인할 사람마다 이름 · 날짜 · 까닭을 보이고 다른 날 넣기는 ③으로 간다', async () => {
    const p = await running()
    await p.reply({
      k: 'done', entered: 0, stopped: false, code: null, left: 0,
      lines: [
        { id: kim.id, name: kim.name, date: DAY, reason: '폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요' },
        { id: park.id, name: park.name, date: DAY, reason: '차트를 열지 못함 · PC에서 확인' },
      ],
    })
    for (const line of [
      '0명 넣었어요', '넣음 0', '확인 필요 2',
      '김민수 · 12/22', '폰에서 본 뒤 PC에서 바뀌어 넣지 않았어요', '박서진 · 12/22', '차트를 열지 못함 · PC에서 확인',
      '확인 필요한 사람은 PC 청구 탭의 입력 결과에도 그대로 남아요.',
    ]) expect(exact(line)).toBeTruthy()
    p.client.seal.mockClear()
    click('다른 날 넣기')
    await p.sent(ASK)
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    expect(screen.queryByText('박서진 · 12/22')).toBeNull()
  })

  it('AC-19109.6 끝을 받은 뒤 늦게 온 그 넣기의 진행은 버리고 ⑦을 그대로 둔다', async () => {
    const p = await running()
    await p.reply({ k: 'done', entered: 2, stopped: false, code: null, left: 0, lines: [] })
    await p.reply(run(1))
    expect(exact('2명 넣었어요')).toBeTruthy()
    expect(screen.queryByText('PC가 비트에 넣고 있어요')).toBeNull()
  })

  it('AC-19109.7 진행을 받은 뒤 온 넣기 오류(E-PHONE-SIGN 등)도 받아 ⑥에 갇히지 않고 ③에서 그 번호의 오류 카드를 보인다', async () => {
    const p = await running()
    await p.reply(run(1))
    await p.reply({ k: 'error', code: 'E-PHONE-SIGN', about: 'input' })
    expect(screen.queryByText('PC가 비트에 넣고 있어요')).toBeNull()
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    const alert = within(screen.getByRole('alert'))
    expect(alert.getByText(errorInfo('E-PHONE-SIGN').what)).toBeTruthy()
    expect(alert.getByText('오류 번호 E-PHONE-SIGN')).toBeTruthy()
    expect(button('12월 22일 메모 불러오기').disabled).toBe(false)
  })

  it('AC-19111.2 멈추기를 보낸 뒤 온 넣기 오류도 받아 멈추는 중…에 갇히지 않는다', async () => {
    const p = await running()
    click('멈추기')
    await p.sent({ k: 'stop' })
    await p.reply({ k: 'error', code: 'E-INPUT-STOPPED', about: 'input' })
    expect(screen.queryByRole('button', { name: '멈추는 중…' })).toBeNull()
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    expect(within(screen.getByRole('alert')).getByText('오류 번호 E-INPUT-STOPPED')).toBeTruthy()
  })

  it('AC-19109.7 끝(done)에 멈춘 까닭 번호가 있으면 ⑦에 그 번호의 오류 카드를 보이고, 넣지 못하고 남은 사람은 확인 필요에 더한다', async () => {
    const p = await running()
    await p.reply({
      k: 'done', entered: 1, stopped: true, code: 'E-PHONE-NEED-PC', left: 3,
      lines: [{ id: kim.id, name: kim.name, date: DAY, reason: '차트를 열지 못함 · PC에서 확인' }],
    })
    for (const line of ['1명 넣었어요', '넣음 1', '확인 필요 4', '김민수 · 12/22', '확인 필요한 사람은 PC 청구 탭의 입력 결과에도 그대로 남아요.']) expect(exact(line)).toBeTruthy()
    const alert = within(screen.getByRole('alert'))
    expect(alert.getByText(errorInfo('E-PHONE-NEED-PC').what)).toBeTruthy()
    expect(alert.getByText('오류 번호 E-PHONE-NEED-PC')).toBeTruthy()
    p.client.seal.mockClear()
    click('다른 날 넣기')
    await p.sent(ASK)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-19109.7 멈췄는데 까닭 번호가 없으면(도우미 창 [멈추기] 등) E-INPUT-STOPPED 카드를 보이고, 다 넣었으면 오류 카드가 없다', async () => {
    const p = await running()
    await p.reply({ k: 'done', entered: 0, stopped: true, code: null, left: 2, lines: [] })
    expect(exact('0명 넣었어요')).toBeTruthy()
    expect(exact('확인 필요 2')).toBeTruthy()
    expect(within(screen.getByRole('alert')).getByText('오류 번호 E-INPUT-STOPPED')).toBeTruthy()
    cleanup()
    const q = await running()
    await q.reply({ k: 'done', entered: 2, stopped: false, code: null, left: 0, lines: [] })
    expect(exact('2명 넣었어요')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

const TODAY = '2025-12-23'
const FIVE = 5 * 60_000
const todayAsk = { k: 'list', day: TODAY, auto: true } as const
const busy = (about: 'list' | 'input'): PcSay => ({ k: 'error', code: 'E-PHONE-BUSY', about })
const ids = (items: PhoneItem[]) => items.map(({ id, c }) => ({ id, c }))
type Phone = Awaited<ReturnType<typeof phone>>
/** PC가 살아 있는 채로 시간이 흐른다 */
async function later(p: Phone, ms: number) {
  p.row.pcSeen = new Date(p.now() + ms).toISOString()
  await p.tick(ms)
}
const autoAsks = (p: Phone) => p.client.seal.mock.calls.filter(([, , ask]) => ask.k === 'list' && ask.auto).length
const approvals = (p: Phone) => p.client.approve.mock.calls.map(([input]) => ({ day: input.day, items: input.items }))
/** ③에서 자동 승인을 켜고, 바로 간 오늘 확인에 PC가 쓰는 중이라고 답한 상태 */
async function autoHome() {
  const p = await home()
  fireEvent.click(autoSwitch())
  await p.sent(todayAsk)
  await p.reply(busy('list'))
  return p
}
/** 자동으로 넣기를 보낸 뒤 진행이 온 상태 */
async function autoRunning(items = [kim, park]) {
  const p = await autoHome()
  click('12월 22일 메모 불러오기')
  await p.sent({ k: 'list', day: DAY })
  await p.reply(list(items))
  await waitFor(() => expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', p.approved))
  await p.reply({ k: 'run', order: items.map((item) => item.id), done: 0, total: items.length })
  return p
}
const done = (over: Partial<Extract<PcSay, { k: 'done' }>> = {}): PcSay => ({ k: 'done', entered: 2, stopped: false, code: null, left: 0, lines: [], ...over })

describe('REQ-19119 기다림 줄이기', () => {
  it('AC-19119.2 넣는 중 화면에서는 1초마다 묻고, 끝나면 5초마다 묻는다', async () => {
    const p = await running()
    expect(p.ticks.start).toHaveBeenLastCalledWith(1000, expect.any(Function))
    await p.reply(done())
    expect(p.ticks.start).toHaveBeenLastCalledWith(5000, expect.any(Function))
  })
})

describe('REQ-19116 자동 승인', () => {
  it('AC-19116.1 ③ · ④ · ⑦에 처음엔 꺼진 자동 승인 단추와 설명이 있고, 켠 값은 짝 기록에 남아 다시 열어도 켜져 있다', async () => {
    const p = await running()
    await p.reply(done())
    const about = '켜면 이 화면이 열려 있는 동안 저절로 넣어요. 비트에 있던 메모는 지우고 바꿔요. 규칙 경고가 있는 사람은 빼 두어요.'
    const off = () => {
      expect(autoSwitch().getAttribute('aria-checked')).toBe('false')
      expect(exact(about)).toBeTruthy()
    }
    off()
    click('다른 날 넣기')
    await p.sent(ASK)
    await p.reply(state())
    off()
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([lee]))
    off()
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    expect(await p.keys.load('phone', LINK)).toMatchObject({ link: LINK, auto: expect.any(Number) })
    p.view.unmount()
    render(<PhoneMemo server={p.server} keys={p.keys} client={p.client} ticks={p.ticks} now={p.now} />)
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    click('이 폰 연결 끊기')
    await screen.findByRole('button', { name: '이 폰 연결' })
    expect(await p.keys.load('phone', LINK)).toBeNull()
  })

  it('AC-19116.2 켜져 있으면 목록이 올 때 확인 창 없이 경고 없는 사람만(비트 메모를 바꾸는 사람도) 서명해 보낸다', async () => {
    const p = await autoHome()
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    const swap: PhoneItem = { ...park, old: { how: 'replace', text: '직원이 넣은 다른 메모' } }
    await p.reply(list([kim, swap, lee]))
    await waitFor(() => expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', p.approved))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([kim, swap]) }])
  })

  it('AC-19116.2 보던 목록에서 켜면 손으로 끈 사람을 빼고 그 목록을 보낸다. 끈 사람은 다음 목록에서도 꺼져 있고 저절로 보내지 않는다', async () => {
    const p = await showList()
    toggle('김민수', true)
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([park]) }]))
    await p.reply({ k: 'run', order: [park.id], done: 0, total: 1 })
    await p.reply(done({ entered: 1 }))
    click('다른 날 넣기')
    await p.sent(ASK)
    await p.reply(state())
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([kim, lee]))
    expect(screen.getByRole('switch', { name: '김민수', checked: false })).toBeTruthy()
    expect(approvals(p)).toHaveLength(1)
  })

  it('AC-19116.2 보낼 사람이 없으면 목록을 그대로 보이고, 고친 뒤 온 목록은 저절로 보낸다', async () => {
    const p = await autoHome()
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([lee]))
    expect(exact(lee.memo)).toBeTruthy()
    expect(p.client.approve).not.toHaveBeenCalled()
    fireEvent.click(exact(lee.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '까닭을 적은 가상 메모' } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: lee.id, memo: '까닭을 적은 가상 메모' })
    const fixed: PhoneItem = { ...lee, memo: '까닭을 적은 가상 메모', c: '5'.repeat(64), on: true, warns: [] }
    await p.reply(list([fixed]))
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([fixed]) }]))
  })

  it('AC-19116.2 자동일 때는 경고를 보고 켠 사람을 [비트에 넣기]로 확인 창 없이 바로 보낸다', async () => {
    const p = await autoHome()
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([lee]))
    toggle('이가영', false)
    click('1명 비트에 넣기')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([lee]) }]))
  })

  it('AC-19116.3 켜면 바로, 그 뒤로는 5분마다 auto를 단 오늘 목록을 부른다. PC가 쓰는 중이라고 하면 까닭을 보이고 켜 둔 채 다음에 다시 부른다', async () => {
    const p = await autoHome()
    expect(within(screen.getByRole('alert')).getByText('오류 번호 E-PHONE-BUSY')).toBeTruthy()
    expect(autoSwitch().getAttribute('aria-checked')).toBe('true')
    expect(autoAsks(p)).toBe(1)
    await later(p, FIVE - 1)
    expect(autoAsks(p)).toBe(1)
    await later(p, 1)
    await p.sent(todayAsk)
    expect(autoAsks(p)).toBe(2)
    await p.reply(list([{ ...kim, date: TODAY }], TODAY))
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: TODAY, items: ids([kim]) }]))
  })

  it('AC-19116.3 넣기가 끝난 ⑦에서도 끝난 때부터 5분 뒤에 부른다', async () => {
    const p = await autoRunning()
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(1)
    await p.reply(done())
    expect(exact('2명 넣었어요')).toBeTruthy()
    await later(p, FIVE - 1)
    expect(autoAsks(p)).toBe(1)
    await later(p, 1)
    await p.sent(todayAsk)
  })

  it('AC-19116.3 꺼져 있거나, 오늘이 기간 밖이거나, 화면이 가려졌거나, 다른 날 ④ · 고치는 중이면 저절로 부르지 않는다', async () => {
    const plain = await home()
    await later(plain, FIVE)
    expect(autoAsks(plain)).toBe(0)
    cleanup()

    const outside = await home({ from: '2025-12-01', to: '2025-12-22' })
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    await later(outside, FIVE)
    expect(autoAsks(outside)).toBe(0)
    cleanup()

    const p = await autoHome()
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(1)
    visible.mockReturnValue('visible')
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([lee]))
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(1)
    cleanup()

    const editing = await autoHome()
    await later(editing, FIVE)
    await editing.reply(list([{ ...lee, date: TODAY }], TODAY))
    fireEvent.click(exact(lee.memo))
    await later(editing, FIVE)
    expect(autoAsks(editing)).toBe(2)
    click('취소')
    await later(editing, 0)
    expect(autoAsks(editing)).toBe(3)
  })

  it('AC-19116.4 저절로 한 번 보낸 사람은 내용이 그대로면 다시 보내지 않고, 내용이나 비트 메모가 바뀌면 새로 보낸다', async () => {
    const p = await autoRunning()
    await p.reply(done({ entered: 1, lines: [{ id: park.id, name: park.name, date: DAY, reason: '차트를 열지 못함 · PC에서 확인' }] }))
    const again = async (items: PhoneItem[]) => {
      click('다른 날 넣기')
      await p.sent(ASK)
      await p.reply(state())
      click('12월 22일 메모 불러오기')
      await p.sent({ k: 'list', day: DAY })
      await p.reply(list(items))
    }
    await again([park])
    expect(exact(park.memo)).toBeTruthy()
    expect(approvals(p)).toHaveLength(1)
    p.view.unmount()

    const q = await autoRunning()
    await q.reply(done())
    click('다른 날 넣기')
    await q.sent(ASK)
    await q.reply(state())
    click('12월 22일 메모 불러오기')
    await q.sent({ k: 'list', day: DAY })
    const changed: PhoneItem = { ...park, c: '6'.repeat(64), old: { how: 'replace', text: '그새 적힌 메모' } }
    await q.reply(list([kim, changed]))
    await waitFor(() => expect(approvals(q).at(-1)).toStrictEqual({ day: DAY, items: ids([changed]) }))
  })

  it('AC-19116.4 껐다가 다시 켜면 새 승인이라 같은 사람도 다시 보낸다', async () => {
    const p = await autoRunning([park])
    await p.reply(done({ entered: 0, lines: [{ id: park.id, name: park.name, date: DAY, reason: '차트를 열지 못함 · PC에서 확인' }] }))
    click('다른 날 넣기')
    await p.sent(ASK)
    await p.reply(state())
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([park]))
    expect(approvals(p)).toHaveLength(1)
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('false'))
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(approvals(p)).toHaveLength(2))
  })

  const isOff = async (p: Phone) => {
    await waitFor(async () => expect(await p.keys.load('phone', LINK)).not.toHaveProperty('auto'))
    expect(autoSwitch().getAttribute('aria-checked')).toBe('false')
  }

  it('AC-19116.5 멈추기를 누르면 꺼진다', async () => {
    const p = await autoRunning()
    click('멈추기')
    await p.sent({ k: 'stop' })
    await p.reply(done({ entered: 1, stopped: true, left: 1 }))
    await isOff(p)
    expect(within(screen.getByRole('alert')).getByText('오류 번호 E-INPUT-STOPPED')).toBeTruthy()
  })

  it('AC-19116.5 멈춘 채 끝나면 꺼지고 까닭을 보인다', async () => {
    const p = await autoRunning()
    await p.reply(done({ entered: 0, stopped: true, code: 'E-PHONE-NEED-PC', left: 2 }))
    await isOff(p)
    expect(within(screen.getByRole('alert')).getByText('오류 번호 E-PHONE-NEED-PC')).toBeTruthy()
  })

  it('AC-19116.5 쓰는 중 · 바뀜이 아닌 넣기 오류면 꺼지고 까닭을 보인다', async () => {
    const p = await autoRunning()
    await p.reply({ k: 'error', code: 'E-PHONE-SIGN', about: 'input' })
    await isOff(p)
    expect(within(screen.getByRole('alert')).getByText('오류 번호 E-PHONE-SIGN')).toBeTruthy()
  })

  it.each(['E-PHONE-BUSY', 'E-PHONE-CHANGED'])('AC-19116.5 넣기가 %s로 거절되면 켜 둔 채 다음 확인에 그 사람을 다시 보낸다', async (code) => {
    const p = await autoHome()
    await later(p, FIVE)
    await p.sent(todayAsk)
    await p.reply(list([{ ...kim, date: TODAY }], TODAY))
    await waitFor(() => expect(approvals(p)).toHaveLength(1))
    await p.reply({ k: 'error', code, about: 'input' })
    expect(within(screen.getByRole('alert')).getByText('오류 번호 ' + code)).toBeTruthy()
    expect(autoSwitch().getAttribute('aria-checked')).toBe('true')
    await later(p, FIVE)
    await p.sent(todayAsk)
    await p.reply(list([{ ...kim, date: TODAY }], TODAY))
    await waitFor(() => expect(approvals(p)).toHaveLength(2))
    expect(approvals(p)[1]).toStrictEqual(approvals(p)[0])
  })

  it('AC-19116.3 PC가 준비 안 됨이면 5분마다 상태를 다시 묻고, 준비되면 저절로 오늘 목록을 부른다', async () => {
    const p = await phone(true)
    const notReady: PcSay = { k: 'state', period: null, ready: false, institution: INSTITUTION }
    await p.reply(notReady)
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    const states = () => p.client.seal.mock.calls.filter(([, , ask]) => ask.k === 'ask').length
    expect(states()).toBe(1)
    await later(p, FIVE)
    expect(states()).toBe(2)
    await p.reply(notReady)
    await later(p, FIVE - 1)
    expect(states()).toBe(2)
    await later(p, 1)
    expect(states()).toBe(3)
    await p.reply(state())
    await p.sent(todayAsk)
  })

  it('AC-19116.3 켜 둔 채 날이 바뀌면 상태를 다시 물어 새 오늘을 부른다', async () => {
    const p = await autoHome()
    p.client.seal.mockClear()
    await later(p, 12 * 60 * 60_000)
    await p.sent(ASK)
    await p.reply(state({ from: '2025-12-01', to: '2025-12-24' }))
    await p.sent({ k: 'list', day: '2025-12-24', auto: true })
  })

  it('AC-19116.3 저절로 부른 목록에 답이 없어 ⑧이 되어도 상태를 다시 물어 저절로 이어 가고, 늦게 온 목록도 받는다', async () => {
    const stuck = async () => {
      const p = await home()
      fireEvent.click(autoSwitch())
      await p.sent(todayAsk)
      await later(p, AWAY_MS + 1)
      expect(screen.getByText(/분째 답이 없어요$/)).toBeTruthy()
      return p
    }
    const p = await stuck()
    await later(p, FIVE)
    await p.sent(ASK)
    await p.reply(state())
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    await later(p, 0)
    await p.sent(todayAsk)
    expect(p.client.approve).not.toHaveBeenCalled()
    cleanup()

    const q = await stuck()
    await q.reply(list([{ ...kim, date: TODAY }], TODAY))
    await waitFor(() => expect(approvals(q)).toStrictEqual([{ day: TODAY, items: ids([kim]) }]))
  })

  it('AC-19116.5 폰 화면이 닫힌 사이 멈춘 채 끝났거나 넣기 오류가 났으면 다시 열 때 꺼지고 까닭을 보인다', async () => {
    for (const [old, code] of [
      [done({ entered: 1, stopped: true, left: 2, code: 'E-PHONE-NEED-PC' }), 'E-PHONE-NEED-PC'],
      [done({ entered: 1, stopped: true, left: 2 }), 'E-INPUT-STOPPED'],
      [{ k: 'error', code: 'E-PHONE-SIGN', about: 'input' }, 'E-PHONE-SIGN'],
    ] as [PcSay, string][]) {
      const p = await phone(true, { auto: 1, old: [state(), old] })
      await p.reply(state())
      await isOff(p)
      expect(within(screen.getByRole('alert')).getByText('오류 번호 ' + code)).toBeTruthy()
      await later(p, FIVE)
      expect(autoAsks(p)).toBe(0)
      cleanup()
    }
  })

  it('AC-19116.5 닫힌 사이 끝까지 넣었거나, 바쁨이었거나, 멈춘 뒤에 새로 켠 자동이면 그대로 켜져 있다', async () => {
    for (const [auto, old] of [[1, done()], [1, busy('input')], [1, busy('list')], [2, done({ stopped: true, left: 1 })]] as [number, PcSay][]) {
      const p = await phone(true, { auto, old: [state(), old] })
      await p.reply(state())
      await p.sent(todayAsk)
      expect(autoSwitch().getAttribute('aria-checked')).toBe('true')
      expect(screen.queryByRole('alert')).toBeNull()
      cleanup()
    }
  })

  it('AC-19116.5 서명하는 사이 자동 승인을 끄면 보내지 않는다', async () => {
    const p = await autoHome()
    let sign!: (sealed: PhoneSealed) => void
    p.client.approve.mockReturnValueOnce(new Promise((resolve) => (sign = resolve)))
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([kim]))
    expect(approvals(p)).toHaveLength(1)
    fireEvent.click(autoSwitch())
    await isOff(p)
    p.server.send.mockClear()
    await act(async () => sign(p.approved))
    expect(p.server.send).not.toHaveBeenCalled()
    expect(button('1명 비트에 넣기').disabled).toBe(false)
  })

  it('AC-19116.4 보내기 답만 끊기고 PC는 받아 넣었으면 그 사람을 다시 보내지 않고, PC가 못 받았으면 다음 확인에 다시 보낸다', async () => {
    const lost = async () => {
      const p = await autoHome()
      await later(p, FIVE)
      await p.sent(todayAsk)
      p.server.send.mockRejectedValueOnce(new Error('끊김'))
      await p.reply(list([{ ...kim, date: TODAY }], TODAY))
      await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
      expect(approvals(p)).toHaveLength(1)
      expect(autoSwitch().getAttribute('aria-checked')).toBe('true')
      return p
    }
    const again = async (p: Phone) => {
      await later(p, FIVE)
      await p.sent(todayAsk)
      await p.reply(list([{ ...kim, date: TODAY }], TODAY))
    }
    const p = await lost()
    await p.reply({ k: 'run', order: [kim.id], done: 0, total: 1 })
    await p.reply(done({ entered: 0, lines: [{ id: kim.id, name: kim.name, date: TODAY, reason: '차트를 열지 못함 · PC에서 확인' }] }))
    await again(p)
    expect(exact(kim.memo)).toBeTruthy()
    expect(approvals(p)).toHaveLength(1)
    cleanup()

    const q = await lost()
    await again(q)
    await waitFor(() => expect(approvals(q)).toHaveLength(2))
  })

  it('AC-19107.3 손으로 켠 사람도 그새 새 규칙 경고가 생기면 꺼지고 경고가 보인다', async () => {
    const p = await showList([kim, park])
    toggle('김민수', true)
    toggle('김민수', false)
    click('2명 비트에 넣기')
    click('넣기')
    await waitFor(() => expect(p.client.approve).toHaveBeenCalled())
    await p.reply({ k: 'run', order: [kim.id, park.id], done: 0, total: 2 })
    await p.reply(done())
    click('다른 날 넣기')
    await p.sent(ASK)
    await p.reply(state())
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([{ ...kim, on: false, warns: ['새로 생긴 경고'] }]))
    expect(screen.getByRole('switch', { name: '김민수', checked: false })).toBeTruthy()
    expect(exact('⚠ 규칙 경고가 있어 꺼 두었어요. 눌러서 경고를 보고 고쳐 주세요.')).toBeTruthy()
  })

  it('AC-19107.8 AC-19116.2 모두 켜도 경고가 있는 사람은 자동 승인이 저절로 보내지 않고, 켠 것은 다음 목록에 이어진다', async () => {
    const p = await autoHome()
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([lee]))
    click('모두 켜기')
    expect(p.client.approve).not.toHaveBeenCalled()
    fireEvent.click(exact(lee.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '고친 메모' } })
    click('저장')
    await waitFor(() => expect(p.client.seal.mock.calls.at(-1)?.[2]).toMatchObject({ k: 'edit' }))
    await p.reply(list([lee]))
    expect(screen.getByRole('switch', { name: /이가영/, checked: true })).toBeTruthy()
    expect(p.client.approve).not.toHaveBeenCalled()
  })
})

// 두 칸(1180 미만)과 컴퓨터처럼(1180부터, REQ-19123)은 그리는 모양만 다르고 고치기 · 저장 · 잠금은 같다(AC-19123.4)
describe.each([
  ['두 칸', 1100, '다음 분 ›'],
  ['컴퓨터처럼', 1720, '↓ 다음 사람'],
] as const)('REQ-19117 · AC-19123.4 태블릿 %s', (_shape, WIDE, NEXT) => {
  const splitOnly = it.runIf(WIDE < 1180)
  /** 창 너비와 화면 크기. 돌리면 창 너비가 바뀐다 */
  function device(width: number, height: number) {
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('screen', { width, height })
  }
  const detail = () => within(screen.getByRole('region', { name: '고른 사람' }))
  const people = () => within(screen.getByRole('list', { name: '넣을 메모' })).getAllByRole('listitem')
  const pick = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + name) }))
  const memoBox = () => detail().getByRole('textbox', { name: '청구메모' }) as HTMLTextAreaElement
  const locked = (element: Element) => element.closest('[inert]') !== null
  const LOCK = '고친 글은 그 PC에 저장돼요. 저장하거나 되돌리면 다른 분을 볼 수 있어요.'
  const choi: PhoneItem = { ...park, id: 'd'.repeat(64), c: '5'.repeat(64), name: '최도윤', memo: 'Lt SNB 시행함\n둘째 줄', old: { how: 'replace', text: '어깨 충격파' } }

  splitOnly('AC-19117.1 왼쪽에 제목 · 알약 · 사람 줄, 오른쪽에 첫 사람의 자세히, 아래에 자동 승인과 넣기를 한 화면에 보인다', async () => {
    device(WIDE, 800)
    await showList([kim, lee, choi])
    expect(exact('12월 22일 · 넣을 메모 3명')).toBeTruthy()
    expect(exact('넣기 2')).toBeTruthy()
    expect(exact('비트 메모 바꿈 1')).toBeTruthy()
    expect(exact('누르면 자세히 나와요')).toBeTruthy()
    // 줄마다 이름 · 꼬리표 · 메모 첫 줄만
    expect(people().map((row) => row.textContent)).toEqual(['김민수Lt L4,5 MBB 시행함', '이가영⚠ 규칙 경고Rt shoulder ESWT 시행', '최도윤비트 메모 바꿈Lt SNB 시행함'])
    expect(within(people()[1]).getByRole('switch', { name: '이가영', checked: false })).toBeTruthy()
    expect(detail().getByRole('heading', { name: /^김민수/ })).toBeTruthy()
    expect(memoBox().value).toBe(kim.memo)
    expect(autoSwitch()).toBeTruthy()
    expect(button('2명 비트에 넣기').disabled).toBe(false)
    expect(button('모두 켜기')).toBeTruthy()
    expect(screen.queryByText('메모를 누르면 청구메모 · 특정내역 · 상병을 고칠 수 있어요.')).toBeNull()
  })

  it.runIf(WIDE < 1180).each([
    ['세로로 든 폰', 412, 915],
    ['가로로 돌린 폰', 915, 412],
    ['좁게 든 작은 태블릿', 600, 960],
  ])('AC-19117.1 %s은 폰 모양 그대로다', async (_, width, height) => {
    device(width, height)
    await showList()
    expect(screen.queryByRole('region', { name: '고른 사람' })).toBeNull()
    expect(exact('메모를 누르면 청구메모 · 특정내역 · 상병을 고칠 수 있어요.')).toBeTruthy()
    fireEvent.click(exact(kim.memo))
    expect(exact('김민수 · 12월 22일')).toBeTruthy()
  })

  splitOnly('AC-19117.2 줄이나 앞 분 · 다음 분으로 고른 사람의 경고 · 증상 · 상병 · 처방 · 비트 메모 · 특정내역 · 넣을 상병을 보인다', async () => {
    device(800, 1280)
    await showList([kim, lee, choi, { ...choi, id: 'e'.repeat(64), name: '정하은', old: { how: 'append', text: '앞선 글' } }, { ...kim, id: 'f'.repeat(64), name: '강지호', only: true, memo: '' }])
    expect(button('‹ 앞 분').disabled).toBe(true)
    expect(detail().getByText('가상 허리 통증 3개월째')).toBeTruthy()
    expect(detail().getByText('M5136')).toBeTruthy()
    expect(detail().getByText('가상 신경차단술')).toBeTruthy()
    expect(detail().getByRole('group', { name: '특정내역 메모' })).toBeTruthy()
    expect(detail().getByRole('group', { name: '넣을 상병' })).toBeTruthy()
    click('다음 분 ›')
    expect(detail().getByRole('heading', { name: /^이가영/ })).toBeTruthy()
    expect(detail().getByText(lee.warns[0])).toBeTruthy()
    expect(button('‹ 앞 분').disabled).toBe(false)
    pick('최도윤')
    expect(detail().getByText('비트에 있는 메모 — 넣으면 지우고 새 메모로 바꿔요')).toBeTruthy()
    expect(detail().getByText('어깨 충격파').className).toContain('line-through')
    expect(memoBox().value).toBe(choi.memo)
    pick('정하은')
    expect(detail().getByText('비트에 있는 메모 — 이 글 뒤에 새 메모를 붙여요')).toBeTruthy()
    expect(detail().getByText('앞선 글').className).not.toContain('line-through')
    click('다음 분 ›')
    expect(detail().getByText('청구메모는 비트에 넣었어요 · 특정내역 · 상병만 넣어요')).toBeTruthy()
    expect(button(NEXT).disabled).toBe(true)
  })

  it('AC-19117.3 고치면 저장하거나 되돌릴 때까지 목록 · 앞/다음 분 · 아래 줄을 잠그고, 되돌리면 아무것도 보내지 않고 풀린다', async () => {
    device(WIDE, 800)
    const p = await showList()
    p.client.seal.mockClear()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(locked(people()[0])).toBe(false)
    expect(locked(button('2명 비트에 넣기'))).toBe(false)
    fireEvent.change(memoBox(), { target: { value: '고치는 중' } })
    expect(exact(LOCK)).toBeTruthy()
    expect(locked(people()[0])).toBe(true)
    expect(locked(button('모두 켜기'))).toBe(true)
    expect(locked(button('2명 비트에 넣기'))).toBe(true)
    expect(locked(autoSwitch())).toBe(true)
    expect(button(NEXT).disabled).toBe(true)
    expect(locked(memoBox())).toBe(false)
    click('되돌리기')
    expect(memoBox().value).toBe(kim.memo)
    expect(screen.queryByText(LOCK)).toBeNull()
    expect(locked(people()[0])).toBe(false)
    expect(locked(button('2명 비트에 넣기'))).toBe(false)
    // 특정내역 · 상병만 바꿔도 같다
    fireEvent.click(detail().getByRole('checkbox', { name: /^M7510 / }))
    expect(locked(button('2명 비트에 넣기'))).toBe(true)
    fireEvent.click(detail().getByRole('checkbox', { name: /^M7510 / }))
    expect(locked(button('2명 비트에 넣기'))).toBe(false)
    expect(p.client.seal).not.toHaveBeenCalled()
  })

  it('AC-19117.3 고치는 동안은 자동 승인이 저절로 부르지 않고, 되돌리면 다시 부른다', async () => {
    device(WIDE, 800)
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...lee, date: TODAY }], TODAY))
    fireEvent.change(memoBox(), { target: { value: '고치는 중' } })
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(2)
    expect(memoBox().value).toBe('고치는 중')
    click('되돌리기')
    await later(p, 0)
    expect(autoAsks(p)).toBe(3)
  })

  it('AC-19117.3 고치는 중에 돌려 좁아져도 두 칸과 고친 글이 남고, 되돌리면 폰 모양이 된다', async () => {
    device(960, 600)
    await showList()
    fireEvent.change(memoBox(), { target: { value: '고치는 중' } })
    vi.stubGlobal('innerWidth', 600)
    fireEvent(window, new Event('resize'))
    expect(memoBox().value).toBe('고치는 중')
    click('되돌리기')
    expect(screen.queryByRole('region', { name: '고른 사람' })).toBeNull()
    // 폰 모양에서 고치는 중에 넓어져도 고친 글이 남는다
    fireEvent.click(exact(kim.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '좁게 고치는 중' } })
    vi.stubGlobal('innerWidth', 960)
    fireEvent(window, new Event('resize'))
    expect(textbox('청구메모').value).toBe('좁게 고치는 중')
    click('취소')
    expect(screen.getByRole('region', { name: '고른 사람' })).toBeTruthy()
  })

  it('AC-19117.4 저장은 바뀐 것만 보내고 새 목록에서 같은 사람을 고른 채 새 글을 보이며, 없어졌으면 첫 사람이다', async () => {
    device(WIDE, 800)
    const p = await showList()
    pick('박서진')
    fireEvent.change(memoBox(), { target: { value: 'Rt knee IA 시행' } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: park.id, memo: 'Rt knee IA 시행' })
    expect(memoBox().readOnly).toBe(true)
    expect(button('저장').disabled).toBe(true)
    await p.reply(list([kim, { ...park, c: '9'.repeat(64), memo: 'PC가 돌려준 글' }, lee]))
    expect(detail().getByRole('heading', { name: /^박서진/ })).toBeTruthy()
    expect(memoBox().value).toBe('PC가 돌려준 글')
    expect(memoBox().readOnly).toBe(false)
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    fireEvent.change(memoBox(), { target: { value: '한 번 더' } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: park.id, memo: '한 번 더' })
    await p.reply(list([kim, lee]))
    expect(detail().getByRole('heading', { name: /^김민수/ })).toBeTruthy()
  })

  it('AC-19117.4 PC가 고치기를 못 했다고 답하면 고친 글을 남긴 채 오류 카드를 보이고 다시 저장할 수 있다', async () => {
    device(WIDE, 800)
    const p = await showList()
    fireEvent.change(memoBox(), { target: { value: '남아야 하는 글' } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, memo: '남아야 하는 글' })
    await p.reply({ k: 'error', code: 'E-PHONE-BUSY', about: 'edit' })
    expect(screen.getByText(errorInfo('E-PHONE-BUSY').what)).toBeTruthy()
    expect(memoBox().value).toBe('남아야 하는 글')
    expect(button('저장').disabled).toBe(false)
  })

  it('AC-19117.4 아무도 누르지 않고 첫 사람을 고쳐 저장해도, 새 목록의 차례가 바뀌면 그 사람을 그대로 보인다', async () => {
    device(WIDE, 800)
    const p = await showList([kim, park])
    fireEvent.change(memoBox(), { target: { value: '첫 사람 글' } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, memo: '첫 사람 글' })
    await p.reply(list([park, { ...kim, c: '8'.repeat(64), memo: '첫 사람 글' }]))
    expect(detail().getByRole('heading', { name: /^김민수/ })).toBeTruthy()
    expect(memoBox().value).toBe('첫 사람 글')
  })

  it('AC-19117.3 상병 코드를 적고 [코드 넣기]를 누르지 않은 것도 고치는 중으로 잠그고 저장을 막는다. 넣거나 되돌리면 풀린다', async () => {
    device(WIDE, 800)
    const typing = '적던 상병 코드는 [코드 넣기]를 누르거나 지워 주세요.'
    const code = () => detail().getByRole('textbox', { name: '상병 코드' }) as HTMLInputElement
    const p = await showList([kim, park])
    p.client.seal.mockClear()
    fireEvent.change(code(), { target: { value: 'M17' } })
    expect(exact(typing)).toBeTruthy()
    expect(locked(button('2명 비트에 넣기'))).toBe(true)
    expect(button('저장').disabled).toBe(true)
    click('되돌리기')
    expect(code().value).toBe('')
    expect(locked(button('2명 비트에 넣기'))).toBe(false)
    fireEvent.change(code(), { target: { value: 'M1711' } })
    click('코드 넣기')
    expect(exact(LOCK)).toBeTruthy()
    expect(button('저장').disabled).toBe(false)
    expect(p.client.seal).not.toHaveBeenCalled()
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, picks: [{ code: 'M1711', on: true }] })
  })

  const AWAY = () => screen.queryByText('오류 번호 E-PHONE-AWAY')
  it('AC-19117.6 고치는 중에 PC 연락이 2분 넘게 끊겨도 고친 글이 남고, 돌아와도 자동 승인이 고치기 전 글을 보내지 않는다', async () => {
    device(WIDE, 800)
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...kim, date: TODAY }], TODAY))
    await waitFor(() => expect(approvals(p)).toHaveLength(1))
    await p.reply(busy('input'))
    fireEvent.change(memoBox(), { target: { value: '고치는 중' } })
    await p.tick(AWAY_MS + 1)
    expect(memoBox().value).toBe('고치는 중')
    expect(AWAY()).toBeTruthy()
    await later(p, FIVE)
    expect(memoBox().value).toBe('고치는 중')
    expect(AWAY()).toBeNull()
    expect(approvals(p)).toHaveLength(1)
    expect(autoAsks(p)).toBe(2)
    // 되돌리면 그때부터 다시 저절로 부른다
    click('되돌리기')
    await later(p, 0)
    expect(autoAsks(p)).toBe(3)
  })

  it('AC-19117.6 저장에 2분 넘게 답이 없으면 고친 글과 오류 카드를 두고 다시 저장할 수 있다', async () => {
    device(WIDE, 800)
    const p = await showList()
    fireEvent.change(memoBox(), { target: { value: '답 없는 저장' } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, memo: '답 없는 저장' })
    await later(p, AWAY_MS + 1)
    expect(memoBox().value).toBe('답 없는 저장')
    await later(p, 5000)
    expect(AWAY()).toBeTruthy()
    expect(button('저장').disabled).toBe(false)
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, memo: '답 없는 저장' })
    expect(AWAY()).toBeNull()
    await p.reply(list([{ ...kim, c: '7'.repeat(64), memo: '답 없는 저장' }, park]))
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(memoBox().value).toBe('답 없는 저장')
  })

  const saved = (memo: string): PcSay => list([{ ...kim, c: '7'.repeat(64), memo }, park])
  /** 첫 사람 메모를 고쳐 저장을 보낸 상태 */
  async function saveMemo(p: Phone, memo: string) {
    fireEvent.change(memoBox(), { target: { value: memo } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: kim.id, memo })
  }

  it.each([
    ['잠들었다 깬 첫 묻기에 답이 함께 오면', async (p: Phone) => p.reply(saved('저장된 글'), AWAY_MS + 1)],
    ['답이 2분을 넘겨 따로 오면', async (p: Phone) => {
      await later(p, AWAY_MS + 1)
      expect(AWAY()).toBeTruthy()
      await p.reply(saved('저장된 글'))
    }],
  ])('AC-19117.6 [저장] 뒤 %s 그 글이 저장된 목록을 받고 오류 카드를 지운다', async (_, answer) => {
    device(WIDE, 800)
    const p = await showList()
    await saveMemo(p, '저장된 글')
    await answer(p)
    expect(AWAY()).toBeNull()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(memoBox().value).toBe('저장된 글')
  })

  it('AC-19117.6 답이 없던 저장 뒤에 더 고쳐 저장하면, 늦게 온 앞 저장의 답을 새 저장의 답으로 받지 않는다', async () => {
    device(WIDE, 800)
    const p = await showList()
    await saveMemo(p, 'A')
    await later(p, AWAY_MS + 1)
    await saveMemo(p, 'AB')
    await p.reply(saved('A'))
    expect(memoBox().value).toBe('AB')
    expect(memoBox().readOnly).toBe(true)
    await p.reply(saved('AB'))
    expect(memoBox().value).toBe('AB')
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
  })

  it('AC-19117.6 답이 없던 저장 뒤 더 고친 글이 있으면 늦게 온 앞 저장의 목록이 그 글을 지우지 않는다', async () => {
    device(WIDE, 800)
    const p = await showList()
    await saveMemo(p, 'A')
    await later(p, AWAY_MS + 1)
    fireEvent.change(memoBox(), { target: { value: 'AB' } })
    await p.reply(saved('A'))
    expect(memoBox().value).toBe('AB')
    expect(button('저장').disabled).toBe(false)
  })

  it('AC-19117.6 앞 저장의 답이 끝내 오지 않아도 다시 저장하면 받는다', async () => {
    device(WIDE, 800)
    const p = await showList()
    await saveMemo(p, 'A')
    await later(p, AWAY_MS + 1)
    await saveMemo(p, 'AB')
    await p.reply(saved('AB')) // 앞 저장(A)의 답으로 보고 건너뛴다
    await later(p, AWAY_MS + 1)
    expect(button('저장').disabled).toBe(false)
    await saveMemo(p, 'ABC')
    await p.reply(saved('ABC'))
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
    expect(memoBox().value).toBe('ABC')
  })

  it('AC-19117.6 저장됐는지 모르거나 PC가 그 사람을 못 찾으면, 되돌리기 · 취소가 날짜 고르기로 보내 다시 불러오게 한다', async () => {
    device(WIDE, 800)
    const silent = await showList()
    await saveMemo(silent, 'A')
    await later(silent, AWAY_MS + 1)
    click('되돌리기')
    await silent.sent(ASK)
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    expect(AWAY()).toBeNull()
    cleanup()

    const gone = await showList()
    await saveMemo(gone, 'A')
    await gone.reply({ k: 'error', code: 'E-PHONE-GONE', about: 'edit' })
    expect(memoBox().value).toBe('A')
    click('되돌리기')
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
    cleanup()

    device(412, 915)
    const small = await showList()
    fireEvent.click(exact(kim.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: 'A' } })
    click('저장')
    await small.reply({ k: 'error', code: 'E-PHONE-GONE', about: 'edit' })
    expect(textbox('청구메모').value).toBe('A')
    click('취소')
    expect(exact('어느 날 메모를 넣을까요?')).toBeTruthy()
  })

  it('AC-19117.6 다시 저장을 보내지 못했으면, 늦게 온 앞 저장의 답이 새로 고친 글을 지우거나 자동으로 들어가지 않는다', async () => {
    device(WIDE, 800)
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...lee, date: TODAY }], TODAY))
    const save = async (memo: string) => {
      fireEvent.change(memoBox(), { target: { value: memo } })
      await act(async () => click('저장'))
    }
    await save('A')
    await p.sent({ k: 'edit', day: TODAY, id: lee.id, memo: 'A' })
    await later(p, AWAY_MS + 1)
    p.server.send.mockRejectedValueOnce(new Error('E-PHONE-LINK'))
    await save('AB')
    await waitFor(() => expect(button('저장').disabled).toBe(false))
    await p.reply(list([{ ...lee, date: TODAY, on: true, warns: [], c: '7'.repeat(64), memo: 'A' }], TODAY))
    expect(memoBox().value).toBe('AB')
    expect(approvals(p)).toHaveLength(0)
  })

  it('AC-19117.6 자동 승인이 켜진 채 저장됐는지 모르는 글을 되돌리면, 자동 승인을 끄고 까닭을 보인다', async () => {
    device(WIDE, 800)
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...lee, date: TODAY }], TODAY))
    fireEvent.change(memoBox(), { target: { value: 'A' } })
    click('저장')
    await p.sent({ k: 'edit', day: TODAY, id: lee.id, memo: 'A' })
    await later(p, AWAY_MS + 1)
    const asks = autoAsks(p)
    click('되돌리기')
    await p.sent(ASK)
    await p.reply(state())
    expect(autoSwitch().getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('오류 번호 E-PHONE-RECHECK')).toBeTruthy()
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(asks)
    expect(approvals(p)).toHaveLength(0)
  })

  it.each(['E-STORE-FAILED', 'E-BRIDGE-BUSY', 'E-PHONE-NEED-PC', 'E-CLAIM-PARTIAL', 'E-PHONE-TOO-BIG'])('AC-19117.6 · AC-19705.5 저장에 %s로 답이 온 글을 되돌리면 PC에 남았을 수 있어, 자동 승인을 끄고 다시 불러오게 한다', async (code) => {
    device(WIDE, 800)
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...lee, date: TODAY }], TODAY))
    fireEvent.change(memoBox(), { target: { value: 'A' } })
    click('저장')
    await p.sent({ k: 'edit', day: TODAY, id: lee.id, memo: 'A' })
    await p.reply({ k: 'error', code, about: 'edit' })
    expect(memoBox().value).toBe('A')
    click('되돌리기')
    await p.sent(ASK)
    await p.reply(state())
    expect(autoSwitch().getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('오류 번호 E-PHONE-RECHECK')).toBeTruthy()
    expect(approvals(p)).toHaveLength(0)
  })

  it('AC-19117.6 저장에 E-PHONE-BUSY로 답이 온 글은 PC에 저장되지 않았으므로, 되돌려도 목록과 자동 승인이 그대로다', async () => {
    device(WIDE, 800)
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...lee, date: TODAY }], TODAY))
    fireEvent.change(memoBox(), { target: { value: 'A' } })
    click('저장')
    await p.sent({ k: 'edit', day: TODAY, id: lee.id, memo: 'A' })
    await p.reply({ k: 'error', code: 'E-PHONE-BUSY', about: 'edit' })
    click('되돌리기')
    expect(memoBox().value).toBe(lee.memo)
    expect(p.client.seal.mock.calls.at(-1)?.[2]).toMatchObject({ k: 'edit' })
  })

  it.each([
    ['Android 태블릿', 800, 1280, 'Mozilla/5.0 (Linux; Android 14; SM-X810) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'],
    ['태블릿', 1280, 800, 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'],
    ['iPad', 1024, 768, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15'],
    ['Android 폰', 412, 915, 'Mozilla/5.0 (Linux; Android 14; SM-S928N) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'],
    ['iPhone', 390, 844, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'],
  ])('AC-19118.7 [이 폰 연결]은 이 기기 이름을 "%s"로 보낸다', async (label, width, height, agent) => {
    device(width, height)
    const seen = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
    try {
      const p = await phone(false)
      click('이 폰 연결')
      await waitFor(() => expect(p.server.join).toHaveBeenCalled())
      expect(p.server.join.mock.calls[0][3]).toBe(label)
    } finally {
      seen.mockRestore()
    }
  })

  it('AC-19117.6 저장을 누르지 않고 끊겼을 때 되돌리면 오류 카드도 바로 없어진다', async () => {
    device(WIDE, 800)
    const p = await showList()
    fireEvent.change(memoBox(), { target: { value: '고치는 중' } })
    await p.tick(AWAY_MS + 1)
    expect(AWAY()).toBeTruthy()
    click('되돌리기')
    expect(AWAY()).toBeNull()
  })

  it('AC-19117.6 폰 고치기도 연락이 끊겨도 글이 남고, 취소하면 ⑧로 간다', async () => {
    const p = await showList()
    fireEvent.click(exact(kim.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '폰에서 고치는 중' } })
    await p.tick(AWAY_MS + 1)
    expect(textbox('청구메모').value).toBe('폰에서 고치는 중')
    expect(AWAY()).toBeTruthy()
    click('취소')
    await p.tick(1000)
    expect(screen.getByText(/분째 답이 없어요$/)).toBeTruthy()
  })

  it('AC-19117.6 자동 승인을 켜는 일이 고치기 시작한 뒤에 끝나면 고치기 전 글을 보내지 않는다', async () => {
    device(WIDE, 800)
    const p = await showList()
    const save = p.keys.setAuto
    let finish = () => {}
    vi.spyOn(p.keys, 'setAuto').mockImplementation(async (link, on) => {
      await new Promise<void>((resolve) => { finish = resolve })
      return save(link, on)
    })
    fireEvent.click(autoSwitch())
    fireEvent.change(memoBox(), { target: { value: '고치는 중' } })
    await act(async () => finish())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    expect(p.client.approve).not.toHaveBeenCalled()
    expect(memoBox().value).toBe('고치는 중')
  })

  splitOnly('AC-19117.1 목록이 오면 두 칸을 화면에 맞춰 밀고, 아래 줄은 화면 바닥에 붙어 늘 보인다', async () => {
    device(WIDE, 800)
    const moved: Element[] = []
    Element.prototype.scrollIntoView = function (this: Element) { moved.push(this) }
    try {
      await showList()
      expect(moved.at(-1)?.tagName).toBe('SECTION')
      const foot = button('2명 비트에 넣기').closest('[data-foot]')!
      expect(foot.className.split(/\s+/)).toEqual(expect.arrayContaining(['sticky', 'bottom-0']))
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('AC-19117.5 비트에 넣기는 가운데 확인 창을 거쳐 켠 사람만 승인한다', async () => {
    device(WIDE, 800)
    const p = await showList()
    click('2명 비트에 넣기')
    const sheet = screen.getByRole('dialog')
    expect(within(sheet).getByText('비트에 청구메모를 넣을까요?')).toBeTruthy()
    expect(sheet.className.split(/\s+/)).toEqual(expect.arrayContaining(['m-auto']))
    expect(locked(people()[0])).toBe(true)
    fireEvent.click(within(sheet).getByRole('button', { name: '취소' }))
    expect(p.client.approve).not.toHaveBeenCalled()
    click('모두 켜기')
    click('3명 비트에 넣기')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '넣기' }))
    await waitFor(() => expect(p.client.approve).toHaveBeenCalledTimes(1))
    expect(JSON.stringify(p.client.approve.mock.calls[0])).toContain(lee.id)
  })
})

// 12월 15일(월) ~ 19일(금)
const SPAN = { day: '2025-12-15', to: '2025-12-19' }
const rangeList = (items: PhoneItem[], span: { day: string; to?: string } = SPAN): PcSay => ({ k: 'list', ...span, items, counts: { go: items.length, check: 4, done: 31 } })
const coded = (item: PhoneItem, date: string, ...codes: [string, string][]): PhoneItem => ({ ...item, date, rx: codes.map(([code, name]) => ({ code, name, qty: 1, benefit: true })) })
const BLOCK: [string, string] = ['LA358', '신경차단술']
const SONO: [string, string] = ['EB422', '초음파']
const HEAT: [string, string] = ['MM015', '표층열']
const start = () => screen.getByLabelText('시작') as HTMLInputElement
const end = () => screen.getByLabelText('끝') as HTMLInputElement
function pickSpan({ day, to }: { day: string; to: string }) {
  fireEvent.change(start(), { target: { value: day } })
  fireEvent.change(end(), { target: { value: to } })
}
async function askSpan(p: Phone) {
  click('기간 고르기')
  pickSpan(SPAN)
  click('12월 15일 ~ 19일 메모 불러오기')
  await p.sent({ k: 'list', ...SPAN })
}
const days = () => [...document.querySelectorAll('[data-day]')].map((line) => line.textContent)
/** 화면 크기(태블릿이면 두 칸) */
const tablet = () => {
  vi.stubGlobal('innerWidth', 1100)
  vi.stubGlobal('screen', { width: 1100, height: 800 })
}

describe('REQ-19120 기간으로 부르기', () => {
  const kim15 = coded(kim, '2025-12-15', BLOCK)
  const park15 = coded(park, '2025-12-15', HEAT)
  const lee17 = coded(lee, '2025-12-17', BLOCK, SONO)
  const three = [kim15, park15, lee17]

  it('AC-19120.1 기간 고르기는 "시작" ~ "끝" 날짜 칸 둘과 저절로 넣지 않는다는 안내를 보인다', async () => {
    await home()
    const about = '기간으로 부르면 자동 승인이 켜져 있어도 저절로 넣지 않아요. 보고 나서 직접 눌러 주세요.'
    expect(screen.queryByText(about)).toBeNull()
    click('기간 고르기')
    for (const input of [start(), end()]) expect([input.type, input.min, input.max]).toEqual(['date', PERIOD.from, PERIOD.to])
    expect(exact(about)).toBeTruthy()
    expect(button('어제 12/22').getAttribute('aria-pressed')).toBe('false')
    click('하루 고르기')
    expect(screen.queryByLabelText('시작')).toBeNull()
    expect(screen.getByLabelText('하루 고르기', { selector: 'input' })).toBeTruthy()
    click('기간 고르기')
    click('오늘 12/23')
    expect(screen.queryByLabelText('시작')).toBeNull()
    expect(button('12월 23일 메모 불러오기').disabled).toBe(false)
  })

  it('AC-19120.2 기간이 맞으면 단추에 기간을 보이고, 그 기간의 목록을 청한다', async () => {
    const p = await home()
    await askSpan(p)
  })

  it('AC-19120.2 달이 다르면 끝에도 달을 붙인다', async () => {
    const p = await home({ from: '2025-11-01', to: '2025-12-23' })
    click('기간 고르기')
    pickSpan({ day: '2025-11-28', to: '2025-12-02' })
    click('11월 28일 ~ 12월 2일 메모 불러오기')
    await p.sent({ k: 'list', day: '2025-11-28', to: '2025-12-02' })
  })

  it('AC-19120.2 시작이 끝보다 뒤거나 · 내원내역 기간 밖이거나 · 35일을 넘거나 · 칸이 비면 눌리지 않는다. 시작과 끝이 같으면 하루로 부른다', async () => {
    const p = await home({ from: '2025-11-01', to: '2025-12-23' })
    click('기간 고르기')
    const load = () => button(/메모 불러오기$/)
    pickSpan({ day: '2025-11-18', to: '2025-12-22' })
    expect(load().disabled).toBe(false)
    for (const span of [
      { day: '2025-12-19', to: '2025-12-15' },
      { day: '2025-10-31', to: '2025-11-05' },
      { day: '2025-12-20', to: '2025-12-24' },
      { day: '2025-11-17', to: '2025-12-22' },
      { day: '', to: '2025-12-22' },
      { day: '2025-12-15', to: '' },
    ]) {
      pickSpan(span)
      expect(load().disabled, JSON.stringify(span)).toBe(true)
    }
    pickSpan({ day: '2025-12-05', to: '2025-12-05' })
    click('12월 5일 메모 불러오기')
    await p.sent({ k: 'list', day: '2025-12-05' })
  })

  it('AC-19120.4 기간 목록은 제목에 기간, 날마다 "{M}월 {D}일({요일})" · "{n}명" 줄 아래 사람을 묶는다. 하루 목록에는 날 줄이 없다', async () => {
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList(three))
    expect(exact('12월 15일 ~ 19일 · 넣을 메모 3명')).toBeTruthy()
    expect(days()).toEqual(['12월 15일(월)2명', '12월 17일(수)1명'])
    const order = [...document.querySelectorAll('[data-day], [role=switch][aria-label]')].map((element) => element.getAttribute('aria-label') ?? element.firstChild!.textContent)
    expect(order).toEqual(['12월 15일(월)', '김민수', '박서진', '12월 17일(수)', '이가영', '자동 승인'])
    cleanup()
    await showList()
    expect(days()).toEqual([])
  })

  it('AC-19120.4 태블릿 왼쪽 목록에도 날 줄이 있다', async () => {
    tablet()
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList(three))
    expect(exact('12월 15일 ~ 19일 · 넣을 메모 3명')).toBeTruthy()
    expect(within(screen.getByRole('list', { name: '넣을 메모' })).getAllByRole('listitem').map((line) => line.textContent)).toEqual([
      '12월 15일(월)2명', '김민수Lt L4,5 MBB 시행함', '박서진Rt knee IA 시행 (초음파 유도)', '12월 17일(수)1명', '이가영⚠ 규칙 경고Rt shoulder ESWT 시행',
    ])
  })

  it('AC-19120.5 고치기에 그 기간을 싣고, 같은 기간의 새 목록만 받는다', async () => {
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList(three))
    fireEvent.click(exact(park15.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '고친 가상 메모' } })
    click('저장')
    await p.sent({ k: 'edit', ...SPAN, id: park.id, memo: '고친 가상 메모' })
    const next = rangeList([kim15, { ...park15, memo: '고친 가상 메모' }, lee17])
    // 시작 날만 같은 하루 목록은 이 고치기의 답이 아니다
    await p.reply(rangeList([kim15], { day: SPAN.day }))
    expect(textbox('청구메모').value).toBe('고친 가상 메모')
    await p.reply(next)
    expect(exact('12월 15일 ~ 19일 · 넣을 메모 3명')).toBeTruthy()
    expect(exact('고친 가상 메모')).toBeTruthy()
  })

  it('AC-19120.5 AC-19120.7 확인 창에 "{M}월 {D}일({요일}) ~ {M}월 {D}일({요일})"을 보이고, 승인에 그 기간을 싣는다', async () => {
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList(three))
    click('2명 비트에 넣기')
    expect(within(screen.getByRole('dialog')).getByText('12월 15일(월) ~ 12월 19일(금)')).toBeTruthy()
    click('넣기')
    await waitFor(() => expect(p.client.approve).toHaveBeenCalledTimes(1))
    expect(p.client.approve.mock.calls[0][0]).toMatchObject({ ...SPAN, items: ids([kim15, park15]) })
  })

  it('AC-19120.6 자동 승인이 켜져 있어도 기간 목록은 저절로 넣지 않고, 보는 동안 저절로 부르지 않으며, 넣기는 확인 창을 거친다', async () => {
    const p = await autoHome()
    await askSpan(p)
    await p.reply(rangeList(three))
    await later(p, FIVE)
    expect(p.client.approve).not.toHaveBeenCalled()
    expect(autoAsks(p)).toBe(1)
    click('2명 비트에 넣기')
    expect(p.client.approve).not.toHaveBeenCalled()
    click('넣기')
    await waitFor(() => expect(p.client.approve).toHaveBeenCalledTimes(1))
    expect(p.client.approve.mock.calls[0][0]).toMatchObject({ ...SPAN, items: ids([kim15, park15]) })
  })

  it('AC-19120.6 기간 고르기에서 시작과 끝이 같은 하루를 불러도 저절로 넣지 않고 확인 창을 거친다. 고친 뒤 온 목록도 같다', async () => {
    const p = await autoHome()
    click('기간 고르기')
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([kim, park]))
    await later(p, FIVE)
    expect(p.client.approve).not.toHaveBeenCalled()
    fireEvent.click(exact(park.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '고친 가상 메모' } })
    click('저장')
    await p.sent({ k: 'edit', day: DAY, id: park.id, memo: '고친 가상 메모' })
    const fixed = { ...park, memo: '고친 가상 메모' }
    await p.reply(list([kim, fixed]))
    await later(p, FIVE)
    expect(p.client.approve).not.toHaveBeenCalled()
    click('2명 비트에 넣기')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(p.client.approve).not.toHaveBeenCalled()
    click('넣기')
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([kim, fixed]) }]))
  })

  it('AC-19120.6 기간 고르기로 부른 오늘 하루 목록은 저절로 넣거나 다시 부르지 않는다', async () => {
    const p = await autoHome()
    click('기간 고르기')
    pickSpan({ day: TODAY, to: TODAY })
    click('12월 23일 메모 불러오기')
    await p.sent({ k: 'list', day: TODAY })
    await p.reply({ ...list([kim]), day: TODAY } as PcSay)
    const asked = autoAsks(p)
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(asked)
    expect(p.client.approve).not.toHaveBeenCalled()
  })

  it('AC-19120.6 기간 목록을 보다가 자동 승인을 켜도 넣거나 부르지 않는다', async () => {
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList(three))
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    await later(p, FIVE)
    expect(p.client.approve).not.toHaveBeenCalled()
    expect(autoAsks(p)).toBe(0)
  })

  it('AC-19120.6 오늘에서 시작하는 기간 목록도 저절로 다시 부르지 않는다', async () => {
    const span = { day: TODAY, to: '2025-12-24' }
    const p = await home({ from: '2025-12-01', to: '2025-12-31' })
    click('기간 고르기')
    pickSpan(span)
    click('12월 23일 ~ 24일 메모 불러오기')
    await p.sent({ k: 'list', ...span })
    await p.reply(rangeList([{ ...kim15, date: TODAY }], span))
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(0)
    expect(p.client.approve).not.toHaveBeenCalled()
  })

  it('AC-19120.4 넣을 메모가 없는 기간이면 기간 고르기로 돌아와 알린다', async () => {
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList([]))
    expect(exact('그 기간에 넣을 메모가 없어요.')).toBeTruthy()
    expect([start().value, end().value]).toEqual([SPAN.day, SPAN.to])
    fireEvent.change(end(), { target: { value: '2025-12-18' } })
    expect(screen.queryByText('그 기간에 넣을 메모가 없어요.')).toBeNull()
  })
})

describe('REQ-19603 비트를 저절로 여는 PC', () => {
  const open = (period: PhonePeriod | null = null): PcSay => ({ k: 'state', period, ready: true, institution: INSTITUTION, opens: true })
  async function openHome(period: PhonePeriod | null = null) {
    const p = await phone(true)
    await p.reply(open(period))
    return p
  }
  const HELP = '비트가 꺼져 있거나 다른 날짜여도 PC가 저절로 열고 날짜를 맞춰요.'
  const OLD = 'PC 비트의 내원내역 창에 들어 있는 날만 넣을 수 있어요. 다른 날은 PC에서 내원내역 기간을 바꿔 주세요.'

  it('AC-19603.3 내원내역이 닫혀 있어도 오늘 · 어제 · 하루 · 기간을 골라 부르고, 안내가 바뀐다', async () => {
    const p = await openHome()
    expect(exact('닫혀 있음 · 넣을 때 저절로 열어요')).toBeTruthy()
    expect(exact(HELP)).toBeTruthy()
    expect(screen.queryByText(OLD)).toBeNull()
    for (const name of ['오늘 12/23', '어제 12/22', '하루 고르기', '기간 고르기']) expect(button(name).disabled, name).toBe(false)
    click('기간 고르기')
    expect([start().min, start().max]).toEqual(['', TODAY])
    pickSpan({ day: '2025-11-28', to: '2025-12-02' })
    click('11월 28일 ~ 12월 2일 메모 불러오기')
    await p.sent({ k: 'list', day: '2025-11-28', to: '2025-12-02' })
  })

  it('AC-19603.3 다른 기간이 떠 있으면 그 기간을 보이고 밖의 날도 부른다. 내일은 부르지 못한다', async () => {
    const p = await openHome({ from: '2025-12-10', to: '2025-12-11' })
    expect(exact('12월 10일 ~ 12월 11일')).toBeTruthy()
    click('하루 고르기')
    const day = screen.getByLabelText('하루 고르기', { selector: 'input' })
    fireEvent.change(day, { target: { value: '2025-12-24' } })
    expect(button(/메모 불러오기$/).disabled).toBe(true)
    fireEvent.change(day, { target: { value: '2025-12-05' } })
    click('12월 5일 메모 불러오기')
    await p.sent({ k: 'list', day: '2025-12-05' })
  })

  it('AC-19603.3 자동 승인은 내원내역 기간을 보지 않고 오늘을 부른다', async () => {
    const p = await openHome()
    fireEvent.click(autoSwitch())
    await p.sent(todayAsk)
  })

  it('AC-19603.3 opens가 없으면 지금과 같다: 기간이 없으면 고르지 못한다', async () => {
    await home(null)
    expect(button('오늘 12/23').disabled).toBe(true)
    expect(button('기간 고르기').disabled).toBe(true)
    expect(exact(OLD)).toBeTruthy()
    expect(screen.queryByText('닫혀 있음 · 넣을 때 저절로 열어요')).toBeNull()
  })
})

describe('REQ-19121 처방코드로 고르기', () => {
  const kimB = coded(kim, DAY, BLOCK)
  const parkH = coded(park, DAY, HEAT)
  const leeBS = coded(lee, DAY, BLOCK, SONO)
  const three = [kimB, parkH, leeBS]
  const people = () => screen.getAllByRole('switch').map((row) => row.getAttribute('aria-label')).filter((name) => name !== '자동 승인')
  const type = (value: string) => fireEvent.change(textbox('처방코드로 고르기'), { target: { value } })
  const LA358 = 'LA358 신경차단술 2명'
  const others = (n: number) => `다른 처방 ${n}명은 넣지 않아요. 켜고 끈 것은 그대로 남아요.`

  it('AC-19121.1 처방이 있는 목록에는 알약 아래 처방코드 칸이 있고, 처방이 하나도 없으면 없다', async () => {
    await showList(three)
    const box = within(screen.getByRole('group', { name: '처방코드로 고르기' }))
    expect(box.getAllByRole('button').map((chip) => chip.textContent)).toEqual(['모두 3명', LA358, 'EB422 초음파 1명', 'MM015 표층열 1명'])
    cleanup()
    await showList(three.map((item) => ({ ...item, rx: [] })))
    expect(screen.queryByRole('group', { name: '처방코드로 고르기' })).toBeNull()
  })

  it('AC-19121.2 적은 글이 든 처방이 있는 사람만 보이고, [지우기]로 처음으로 돌아간다', async () => {
    const p = await showList(three)
    const asked = p.client.seal.mock.calls.length
    type('la 358')
    expect(people()).toEqual(['김민수', '이가영'])
    type('표층')
    expect(people()).toEqual(['박서진'])
    type('도수')
    expect(people()).toEqual([])
    expect(exact("'도수' 처방이 있는 사람이 없어요")).toBeTruthy()
    expect(button('도수 0명 비트에 넣기').disabled).toBe(true)
    expect(button(/^모두 (켜기|끄기)$/).disabled).toBe(true)
    click('지우기')
    expect(people()).toEqual(['김민수', '박서진', '이가영'])
    expect(textbox('처방코드로 고르기').value).toBe('')
    expect(button('2명 비트에 넣기').disabled).toBe(false)
    expect(p.client.seal.mock.calls).toHaveLength(asked)
  })

  it('AC-19121.3 AC-19121.4 칩을 누르면 PC에 묻지 않고 그 코드가 있는 사람만 보이고, 넣기 · 모두 켜기는 보이는 사람에게만 쓰인다', async () => {
    const p = await showList(three)
    const asked = p.client.seal.mock.calls.length
    click(LA358)
    expect(people()).toEqual(['김민수', '이가영'])
    expect(exact(others(1))).toBeTruthy()
    expect(button('LA358 1명 비트에 넣기').disabled).toBe(false)
    click('모두 켜기')
    expect(button('LA358 2명 비트에 넣기')).toBeTruthy()
    click('모두 끄기')
    expect(button('LA358 0명 비트에 넣기').disabled).toBe(true)
    toggle('이가영', false)
    expect(p.client.seal.mock.calls).toHaveLength(asked)
    // 풀면 안 보이던 사람은 그대로, 보이던 사람은 누른 대로다
    click('모두 3명')
    expect(screen.queryByText(/^다른 처방/)).toBeNull()
    expect(['김민수', '박서진', '이가영'].map((name) => screen.getByRole('switch', { name }).getAttribute('aria-checked'))).toEqual(['false', 'true', 'true'])
    expect(button('2명 비트에 넣기')).toBeTruthy()
  })

  it('AC-19121.4 AC-19121.5 거른 채 넣으면 확인 창에 처방코드 줄이 있고, 사람 · 안내를 보이는 사람으로 세고, 그 사람만 승인한다', async () => {
    const p = await showList([kimB, { ...parkH, old: { how: 'replace', text: '다른 메모' } }, leeBS])
    click(LA358)
    click('모두 켜기')
    click('LA358 2명 비트에 넣기')
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('처방코드').parentElement?.textContent).toBe('처방코드LA358 신경차단술')
    expect(dialog.getByText('사람').parentElement?.textContent).toBe('사람2명')
    expect(dialog.getByText('규칙 경고').parentElement?.textContent).toBe('규칙 경고1명')
    expect(dialog.queryByText('비트 메모 바꿈')).toBeNull()
    expect(dialog.getByText(together)).toBeTruthy()
    fireEvent.click(dialog.getByRole('button', { name: '넣기' }))
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([kimB, leeBS]) }]))
  })

  it.each([
    ['코드 하나로 모이면 그 코드', 'la358', 'LA358 1명 비트에 넣기', 'LA358 신경차단술'],
    ['모이지 않으면 적은 글', ' 5 ', '5 2명 비트에 넣기', '5'],
  ])('AC-19121.4 AC-19121.5 글로 걸러 %s를 단추와 확인 창에 보인다', async (_, typed, name, line) => {
    await showList(three)
    type(typed)
    click(name)
    expect(within(screen.getByRole('dialog')).getByText('처방코드').parentElement?.textContent).toBe('처방코드' + line)
  })

  it('AC-19121.5 거르지 않은 확인 창에는 처방코드 줄이 없다', async () => {
    await showList(three)
    click('2명 비트에 넣기')
    expect(within(screen.getByRole('dialog')).queryByText('처방코드')).toBeNull()
  })

  /** 자동 승인이 켜진 채 온 오늘 목록. 경고가 있는 사람뿐이라 아직 보내지 않았다 */
  async function autoToday() {
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...leeBS, date: TODAY }], TODAY))
    return p
  }

  it('AC-19121.6 거르는 동안은 자동 승인이 켜져 있어도 저절로 부르지 않고 넣기는 확인 창을 거친다. 풀면 다시 부른다', async () => {
    const p = await autoToday()
    expect(autoAsks(p)).toBe(2)
    click('LA358 신경차단술 1명')
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(2)
    toggle('이가영', false)
    click('LA358 1명 비트에 넣기')
    expect(within(screen.getByRole('dialog')).getByText('비트에 청구메모를 넣을까요?')).toBeTruthy()
    click('취소')
    // 확인 창을 닫아도 거르는 동안은 부르지 않는다
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(2)
    expect(p.client.approve).not.toHaveBeenCalled()
    click('모두 1명')
    await later(p, 0)
    expect(autoAsks(p)).toBe(3)
  })

  it('AC-19121.6 거르는 동안 고쳐 온 새 목록도 저절로 넣지 않고, 풀면 넣는다', async () => {
    const p = await autoToday()
    click('LA358 신경차단술 1명')
    fireEvent.click(exact(lee.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '까닭을 적은 가상 메모' } })
    click('저장')
    await p.sent({ k: 'edit', day: TODAY, id: lee.id, memo: '까닭을 적은 가상 메모' })
    const fixed: PhoneItem = { ...leeBS, date: TODAY, memo: '까닭을 적은 가상 메모', c: '5'.repeat(64), on: true, warns: [] }
    await p.reply(list([fixed], TODAY))
    expect(button('LA358 1명 비트에 넣기')).toBeTruthy()
    await later(p, 1000)
    expect(p.client.approve).not.toHaveBeenCalled()
    click('모두 1명')
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: TODAY, items: ids([fixed]) }]))
  })

  it('AC-19121.6 거르는 동안 자동 승인을 켜도 넣지 않고, 풀면 넣는다', async () => {
    const p = await showList(three)
    click(LA358)
    fireEvent.click(autoSwitch())
    await waitFor(() => expect(autoSwitch().getAttribute('aria-checked')).toBe('true'))
    await later(p, 1000)
    expect(p.client.approve).not.toHaveBeenCalled()
    click('모두 3명')
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([kimB, parkH]) }]))
  })

  it('AC-19121.6 태블릿에서 거른 채 고치는 중에는 되돌려도 거르기가, 저장하면 고치기 잠금이 서로를 풀지 않는다', async () => {
    tablet()
    const p = await autoToday()
    click('LA358 신경차단술 1명')
    fireEvent.change(textbox('청구메모'), { target: { value: '고치는 중' } })
    click('되돌리기')
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(2)
    click('모두 1명')
    fireEvent.change(textbox('청구메모'), { target: { value: '고치는 중' } })
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(2)
    click('되돌리기')
    await later(p, 0)
    expect(autoAsks(p)).toBe(3)
  })

  it('AC-19121.7 거른 채 고쳐 같은 날의 새 목록이 오면 거르기가 그대로이고, 그 코드의 사람이 없어졌으면 풀린다', async () => {
    const p = await showList(three)
    click(LA358)
    const save = async (memo: string, next: PhoneItem[]) => {
      fireEvent.click(exact(leeBS.memo))
      fireEvent.change(textbox('청구메모'), { target: { value: memo } })
      click('저장')
      await p.sent({ k: 'edit', day: DAY, id: lee.id, memo })
      await p.reply(list(next))
    }
    await save('한 번', three)
    expect(people()).toEqual(['김민수', '이가영'])
    expect(button(LA358).getAttribute('aria-pressed')).toBe('true')
    await save('두 번', [parkH])
    expect(people()).toEqual(['박서진'])
    expect(button('모두 1명').getAttribute('aria-pressed')).toBe('true')
    expect(button('1명 비트에 넣기')).toBeTruthy()
  })

  it('AC-19121.7 다른 날의 목록에서는 거르기가 풀려 있다', async () => {
    const p = await showList(three)
    click(LA358)
    click('LA358 1명 비트에 넣기')
    click('넣기')
    await waitFor(() => expect(p.server.send).toHaveBeenLastCalledWith(LINK, 'phone', p.approved))
    await p.reply(done({ entered: 1 }))
    click('다른 날 넣기')
    await p.sent(ASK)
    await p.reply(state())
    click('오늘 12/23')
    click('12월 23일 메모 불러오기')
    await p.sent({ k: 'list', day: TODAY })
    await p.reply(list(three.map((item) => ({ ...item, date: TODAY })), TODAY))
    expect(people()).toEqual(['김민수', '박서진', '이가영'])
    expect(button('모두 3명').getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-19121.8 코드 칸이 없는 옛 PC의 목록은 이름으로 거른다', async () => {
    await showList()
    type('충격파')
    expect(people()).toEqual(['이가영'])
    expect(button('충격파 0명 비트에 넣기').disabled).toBe(true)
  })

  it('AC-19120.4 AC-19121.3 기간 목록을 거르면 날 줄은 보이는 사람만 세고, 보이는 사람이 없는 날은 줄도 없다', async () => {
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList([{ ...kimB, date: '2025-12-15' }, { ...parkH, date: '2025-12-15' }, { ...parkH, id: 'd'.repeat(64), name: '최도윤', date: '2025-12-16' }, { ...leeBS, date: '2025-12-17' }]))
    click(LA358)
    expect(days()).toEqual(['12월 15일(월)1명', '12월 17일(수)1명'])
  })

  it('AC-19121.1 태블릿에서 목록이 오거나 거를 때는 사람 줄을 따라 밀지 않아 처방코드 칸이 가려지지 않고, [다음 분]으로 넘길 때만 따라간다', async () => {
    tablet()
    const moved: string[] = []
    Element.prototype.scrollIntoView = function (this: Element) { if (this.tagName === 'LI') moved.push(this.textContent!) }
    try {
      await showList(three)
      click(LA358)
      type('la358')
      click('지우기')
      fireEvent.click(screen.getByRole('button', { name: /^박서진/ }))
      click(LA358)
      expect(moved).toEqual([])
      click('다음 분 ›')
      expect(moved).toHaveLength(1)
      expect(moved[0]).toContain('이가영')
      click('‹ 앞 분')
      expect(moved).toHaveLength(2)
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('AC-19121.4 태블릿에서 고른 사람이 거르기로 빠지면 보이는 첫 사람을, 아무도 없으면 빈 칸을 보이고, 풀면 그대로 이어진다', async () => {
    tablet()
    await showList(three)
    const name = () => within(screen.getByRole('region', { name: '고른 사람' })).getByRole('heading').textContent
    fireEvent.click(screen.getByRole('button', { name: /^박서진/ }))
    expect(name()).toBe('박서진 12/22')
    click(LA358)
    expect(name()).toBe('김민수 12/22')
    click('다음 분 ›')
    expect(name()).toBe('이가영 12/22')
    expect(button('다음 분 ›').disabled).toBe(true)
    expect(exact(others(1))).toBeTruthy()
    expect(button('LA358 1명 비트에 넣기')).toBeTruthy()
    type('도수')
    expect(screen.queryByRole('region', { name: '고른 사람' })).toBeNull()
    expect(exact("'도수' 처방이 있는 사람이 없어요")).toBeTruthy()
    click('지우기')
    expect(name()).toBe('이가영 12/22')
    expect(people()).toEqual(['김민수', '박서진', '이가영'])
  })
})

// ── 키보드로 환자 옮기기(REQ-19122) ─────────────
describe('REQ-19122 키보드로 환자 옮기기', () => {
  const press = (key: string, over: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...over })
  const name = () => within(screen.getByRole('region', { name: '고른 사람' })).getByRole('heading').textContent
  const row = (who: string) => screen.getByRole('button', { name: new RegExp('^' + who) })
  /** 카드마다 화면 속 자리(위, 아래)를 정한다. 위에 붙는 줄에 가린 것은 아래가 0보다 작다 */
  function place(spots: Record<string, [number, number]>) {
    return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const spot = Object.entries(spots).find(([who]) => this.textContent?.startsWith(who))?.[1] ?? [0, 0]
      return { top: spot[0], bottom: spot[1], height: spot[1] - spot[0], left: 0, right: 0, width: 0, x: 0, y: spot[0], toJSON: () => null }
    })
  }

  it('AC-19122.1 태블릿에서 ↓ · ↑가 [다음 분] · [앞 분]처럼 사람을 옮기고 왼쪽 줄이 따라가며, 처음과 끝에서는 그대로다', async () => {
    tablet()
    const moved: string[] = []
    Element.prototype.scrollIntoView = function (this: Element) { if (this.tagName === 'LI') moved.push(this.textContent!) }
    try {
      await showList()
      expect(name()).toBe('김민수 12/22')
      press('ArrowUp')
      expect(name()).toBe('김민수 12/22')
      expect(press('ArrowDown')).toBe(false)
      expect(name()).toBe('박서진 12/22')
      expect(row('박서진').getAttribute('aria-current')).toBe('true')
      expect(moved).toHaveLength(1)
      expect(moved[0]).toContain('박서진')
      press('ArrowDown')
      press('ArrowDown')
      expect(name()).toBe('이가영 12/22')
      press('ArrowUp')
      expect(name()).toBe('박서진 12/22')
      expect(moved).toHaveLength(3)
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('AC-19122.1 태블릿 왼쪽 줄에 초점이 있었으면 초점도 새 줄로 가고, 다른 곳에 있었으면 빼앗지 않는다', async () => {
    tablet()
    await showList()
    row('김민수').focus()
    press('ArrowDown')
    expect(document.activeElement).toBe(row('박서진'))
    screen.getByRole('switch', { name: '박서진' }).focus()
    press('ArrowDown')
    expect(document.activeElement).toBe(row('이가영'))
    autoSwitch().focus()
    press('ArrowUp')
    expect(name()).toBe('박서진 12/22')
    expect(document.activeElement).toBe(autoSwitch())
  })

  it('AC-19122.1 태블릿에서 처방코드로 거르면 보이는 사람 가운데서만 옮긴다', async () => {
    tablet()
    await showList([coded(kim, DAY, BLOCK), coded(park, DAY, HEAT), coded(lee, DAY, BLOCK)])
    click('LA358 신경차단술 2명')
    press('ArrowDown')
    expect(name()).toBe('이가영 12/22')
    press('ArrowUp')
    expect(name()).toBe('김민수 12/22')
  })

  it('AC-19122.2 폰에서 ↓는 화면에 보이는 첫 카드부터 다음 카드로, ↑는 앞 카드로 초점을 옮기고 그 카드를 보인다', async () => {
    const seen: string[] = []
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.textContent!.slice(0, 3)) }
    const rects = place({ 김민수: [-300, -20], 박서진: [-10, 200], 이가영: [210, 420] })
    try {
      await showList()
      seen.length = 0
      expect(press('ArrowDown')).toBe(false)
      expect(document.activeElement).toBe(row('박서진'))
      press('ArrowDown')
      expect(document.activeElement).toBe(row('이가영'))
      press('ArrowDown')
      expect(document.activeElement).toBe(row('이가영'))
      press('ArrowUp')
      press('ArrowUp')
      press('ArrowUp')
      expect(document.activeElement).toBe(row('김민수'))
      expect(seen).toEqual(['박서진', '이가영', '박서진', '김민수'])
      screen.getByRole('switch', { name: '김민수' }).focus()
      press('ArrowDown')
      expect(document.activeElement).toBe(row('박서진'))
      // Enter는 단추의 보통 동작(누르기)이다
      fireEvent.click(document.activeElement!)
      expect(textbox('청구메모').value).toBe(park.memo)
    } finally {
      rects.mockRestore()
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('AC-19122.2 폰에서 카드에 초점이 없을 때 ↑는 보이는 첫 카드의 앞 카드로 간다', async () => {
    const rects = place({ 김민수: [-300, -20], 박서진: [-10, 200], 이가영: [210, 420] })
    try {
      await showList()
      press('ArrowUp')
      expect(document.activeElement).toBe(row('김민수'))
    } finally {
      rects.mockRestore()
    }
  })

  it('AC-19122.3 글 칸 · 고치는 중 · 함께 누른 키 · 한글 조합 중에는 사람을 옮기지 않는다', async () => {
    tablet()
    await showList()
    const memo = textbox('청구메모')
    memo.focus()
    expect(press('ArrowDown')).toBe(true)
    expect(name()).toBe('김민수 12/22')
    memo.blur()
    for (const over of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }]) expect(press('ArrowDown', over)).toBe(true)
    expect(name()).toBe('김민수 12/22')
    fireEvent.change(memo, { target: { value: '고치는 중' } })
    expect(press('ArrowDown')).toBe(true)
    expect(name()).toBe('김민수 12/22')
    click('되돌리기')
    press('ArrowDown')
    expect(name()).toBe('박서진 12/22')
  })

  it('AC-19122.3 확인 창이 떠 있거나 PC 답을 기다리는 동안에는 사람을 옮기지 않는다', async () => {
    tablet()
    const p = await showList()
    click('2명 비트에 넣기')
    expect(press('ArrowDown')).toBe(true)
    expect(name()).toBe('김민수 12/22')
    // 고친 글도 확인 창도 없이 답만 기다린다
    click('넣기')
    await waitFor(() => expect(p.client.approve).toHaveBeenCalled())
    expect(button('다음 분 ›').disabled).toBe(true)
    expect(press('ArrowDown')).toBe(true)
    expect(name()).toBe('김민수 12/22')
  })

  it.each([['계정 메뉴', { role: 'menu' }], ['보는 의원 고르기', { role: 'dialog' }], ['공지 · 전체 메뉴', { role: 'dialog', 'aria-modal': 'true' }]])('AC-19122.3 %s가 떠 있으면 키를 그쪽에 두고, 닫히면 다시 옮긴다', async (_, marks) => {
    const rects = place({ 김민수: [10, 200], 박서진: [210, 400], 이가영: [410, 600] })
    const layer = document.createElement('div')
    for (const [key, value] of Object.entries(marks)) layer.setAttribute(key, value)
    try {
      await showList()
      document.body.append(layer)
      expect(press('ArrowDown')).toBe(true)
      expect(document.activeElement).toBe(document.body)
      layer.remove()
      press('ArrowDown')
      expect(document.activeElement).toBe(row('김민수'))
    } finally {
      layer.remove()
      rects.mockRestore()
    }
  })

  it('AC-19122.2 위에 붙은 머리에 다 가린 카드는 건너뛰고 그 아래 첫 카드부터다', async () => {
    const rects = place({ 김민수: [-80, 100], 박서진: [110, 300], 이가영: [310, 500] })
    try {
      await showList()
      for (const card of document.querySelectorAll<HTMLElement>('[data-person]')) card.style.scrollMarginTop = '125px'
      press('ArrowDown')
      expect(document.activeElement).toBe(row('박서진'))
    } finally {
      rects.mockRestore()
    }
  })

  it('AC-19122.1 기간 목록에서도 날 줄을 넘어 다음 날 사람으로 옮긴다', async () => {
    tablet()
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList([coded(kim, '2025-12-15', BLOCK), coded(park, '2025-12-15', HEAT), coded(lee, '2025-12-17', BLOCK)]))
    expect(days()).toHaveLength(2)
    row('김민수').focus()
    press('ArrowDown')
    expect(document.activeElement).toBe(row('박서진'))
    press('ArrowDown')
    expect(name()).toBe('이가영 12/17')
    expect(document.activeElement).toBe(row('이가영'))
  })
})

// ── 넓은 태블릿은 컴퓨터처럼(REQ-19123, 시안 tablet-pc.html) ─────────────
describe('REQ-19123 넓은 태블릿', () => {
  const wide = (width = 1720) => {
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('screen', { width, height: 1000 })
  }
  const detail = () => within(screen.getByRole('region', { name: '고른 사람' }))
  const people = () => within(screen.getByRole('list', { name: '넣을 메모' })).getAllByRole('listitem')
  const locked = (element: Element) => element.closest('[inert]') !== null
  const dateButton = () => screen.getByRole('button', { name: /^날짜 고르기/ }) as HTMLButtonElement
  const dates = () => within(screen.getByRole('dialog', { name: '날짜 고르기' }))
  const cells = (table: HTMLElement) => within(table).getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent))
  const choi: PhoneItem = { ...park, id: 'd'.repeat(64), c: '5'.repeat(64), name: '최도윤', memo: 'Lt SNB 시행함', old: { how: 'replace', text: '어깨 충격파' } }

  it('AC-19123.1 위에 청구 안 메뉴 · 제목 · 알약 · 날짜, 그 아래 처방코드 · 자동 승인 · 넣기, 그 아래 명단과 고른 사람이고 아래에 붙는 줄이 없다', async () => {
    wide()
    await showList([coded(kim, DAY, BLOCK), coded(lee, DAY, SONO), coded(choi, DAY, BLOCK)])
    const desk = document.querySelector('[data-desk]')!
    const inside = within(desk as HTMLElement)
    expect(inside.getByRole('navigation', { name: '청구 안 메뉴' })).toBeTruthy()
    expect(exact('12월 22일 · 넣을 메모 3명')).toBeTruthy()
    for (const pill of ['넣기 2', '확인 필요 4', '비트 메모 바꿈 1', '이미 넣음 31']) expect(exact(pill)).toBeTruthy()
    expect(dateButton().textContent).toBe('12/22 (월)')
    expect(textbox('처방코드로 고르기')).toBeTruthy()
    expect(button('LA358 신경차단술 2명')).toBeTruthy()
    expect(exact('켜면 저절로 넣어요')).toBeTruthy()
    // 차례: 위 두 줄 → 명단 → 자세히
    const order = [dateButton(), button('2명 비트에 넣기'), people()[0], screen.getByRole('region', { name: '고른 사람' })]
    for (const [i, element] of order.slice(1).entries()) expect(order[i].compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelector('[data-foot]')).toBeNull()
    expect(screen.queryByText('누르면 자세히 나와요')).toBeNull()
  })

  it.each([['세로로 든 큰 태블릿', 1074, 1720, true], ['좁은 가로', 1179, 800, true], ['가로로 돌린 폰', 1200, 480, false]])('AC-19123.1 %s은 지금 모양 그대로다', async (_, width, height, split) => {
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('screen', { width, height })
    await showList()
    expect(document.querySelector('[data-desk]')).toBeNull()
    expect(document.querySelector('[data-foot]') !== null).toBe(split)
  })

  it('AC-19123.2 명단 머리에 [모두 켜기]가 있고, 줄마다 번호 · 이름 · 날짜 · 꼬리표 · 켜기 단추다', async () => {
    wide()
    await showList([kim, lee, choi, { ...choi, id: 'e'.repeat(64), name: '정하은', old: { how: 'append', text: '앞선 글' } }, { ...kim, id: 'f'.repeat(64), name: '강지호', only: true, memo: '' }])
    expect(exact('입력할 사람 5명')).toBeTruthy()
    expect(people().map((row) => row.textContent)).toEqual([
      '1김민수12/22 (월)새 메모',
      '2이가영12/22 (월)새 메모⚠ 경고',
      '3최도윤12/22 (월)메모 바꿈',
      '4정하은12/22 (월)뒤에 붙임',
      '5강지호12/22 (월)특정내역 · 상병만',
    ])
    expect(within(people()[1]).getByRole('switch', { name: '이가영', checked: false })).toBeTruthy()
    click('모두 켜기')
    expect(within(people()[1]).getByRole('switch', { name: '이가영', checked: true })).toBeTruthy()
    expect(button('모두 끄기')).toBeTruthy()
    fireEvent.click(within(people()[0]).getByRole('switch', { name: '김민수' }))
    expect(button('4명 비트에 넣기')).toBeTruthy()
  })

  it('AC-19123.2 기간 목록은 날마다 날 줄이 있고 번호는 이어진다', async () => {
    wide()
    const p = await home()
    await askSpan(p)
    await p.reply(rangeList([coded(kim, '2025-12-15', BLOCK), coded(park, '2025-12-15', HEAT), coded(lee, '2025-12-17', BLOCK)]))
    expect(days()).toEqual(['12월 15일(월)2명', '12월 17일(수)1명'])
    expect(people().filter((row) => row.querySelector('[role="switch"]')).map((row) => row.textContent!.slice(0, 4))).toEqual(['1김민수', '2박서진', '3이가영'])
    expect(dateButton().textContent).toBe('12/15 (월) ~ 12/19 (금)')
  })

  it('AC-19123.3 고른 사람은 머리와 세 칸(우리 메모 · 비트 메모 · 특정내역 · 넣을 상병 | 증상 · 상병 표 | 처방내역 표)이다', async () => {
    wide()
    await showList([{ ...kim, old: { how: 'replace', text: '옛 메모' }, warns: ['가상 경고'], rx: [{ code: 'LA358', name: '신경차단술', qty: 2.5, benefit: true }, { name: '코드 없는 처방', qty: null, benefit: false }] }, park])
    const view = detail()
    expect(view.getByRole('heading', { name: '김민수' })).toBeTruthy()
    expect(view.getByText('입력할 사람 1 / 2')).toBeTruthy()
    expect(exact('진료일 12/22 (월)')).toBeTruthy()
    expect(button('↑ 앞 사람').disabled).toBe(true)
    expect(view.getByText('가상 경고')).toBeTruthy()
    expect((view.getByRole('textbox', { name: '청구메모' }) as HTMLTextAreaElement).value).toBe(kim.memo)
    expect(view.getByText('비트에 저장된 청구메모 — 넣으면 지우고 바꿔요')).toBeTruthy()
    expect(view.getByText('옛 메모').className).toContain('line-through')
    expect(view.getByRole('group', { name: '특정내역 메모' })).toBeTruthy()
    expect(view.getByRole('group', { name: '넣을 상병' })).toBeTruthy()
    expect(within(view.getByRole('region', { name: '증상 · 차트 원문' })).getByText('가상 허리 통증 3개월째')).toBeTruthy()
    expect(cells(within(view.getByRole('region', { name: '상병' })).getByRole('table'))[0]).toEqual(['구분', '코드', '상병명'])
    expect(within(view.getByRole('region', { name: '상병' })).getByText('M5136')).toBeTruthy()
    expect(cells(within(view.getByRole('region', { name: '처방내역' })).getByRole('table'))).toEqual([
      ['코드', '처방명', '총투여량', '급여'],
      ['LA358', '신경차단술', '×2.5', '급여'],
      ['', '코드 없는 처방', '×?', '비급여'],
    ])
    click('↓ 다음 사람')
    expect(detail().getByRole('heading', { name: '박서진' })).toBeTruthy()
    expect(detail().queryByText(/^비트에 저장된 청구메모/)).toBeNull()
    expect(button('↓ 다음 사람').disabled).toBe(true)
  })

  it('AC-19123.3 뒤에 붙이는 사람과 메모를 이미 넣은 사람은 그렇게 적는다', async () => {
    wide()
    await showList([{ ...choi, old: { how: 'append', text: '앞선 글' } }, { ...kim, only: true, memo: '' }])
    expect(detail().getByText('비트에 저장된 청구메모 — 이 글 뒤에 붙여요')).toBeTruthy()
    expect(detail().getByText('앞선 글').className).not.toContain('line-through')
    click('↓ 다음 사람')
    expect(detail().getByText('청구메모는 비트에 넣었어요 · 특정내역 · 상병만 넣어요')).toBeTruthy()
  })

  it('AC-19122.1 AC-19123.2 키보드로 옮기고, 처방코드로 거르면 번호 · 사람 수도 보이는 사람만이다', async () => {
    wide()
    await showList([coded(kim, DAY, BLOCK), coded(park, DAY, HEAT), coded(lee, DAY, BLOCK)])
    click('LA358 신경차단술 2명')
    expect(exact('입력할 사람 2명')).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(detail().getByRole('heading', { name: '이가영' })).toBeTruthy()
    expect(detail().getByText('입력할 사람 2 / 2')).toBeTruthy()
    expect(exact('다른 처방 1명은 넣지 않아요. 켜고 끈 것은 그대로 남아요.')).toBeTruthy()
  })

  it('AC-19123.4 고치면 위 두 줄 · 명단을 잠그고 ① 칸 아래 [저장]이 나오며, 좁아져도 고친 글이 남고 되돌리면 좁은 모양이 된다', async () => {
    wide()
    await showList()
    const memo = () => detail().getByRole('textbox', { name: '청구메모' }) as HTMLTextAreaElement
    fireEvent.change(memo(), { target: { value: '고치는 중' } })
    for (const element of [dateButton(), autoSwitch(), button('2명 비트에 넣기'), people()[0]]) expect(locked(element)).toBe(true)
    expect(locked(button('저장'))).toBe(false)
    vi.stubGlobal('innerWidth', 1000)
    fireEvent(window, new Event('resize'))
    expect(memo().value).toBe('고치는 중')
    expect(document.querySelector('[data-desk]')).toBeTruthy()
    click('되돌리기')
    expect(document.querySelector('[data-desk]')).toBeNull()
    expect(screen.getByRole('region', { name: '고른 사람' })).toBeTruthy()
  })

  it('AC-19123.5 날짜 단추에서 다른 날을 골라 부르면 그 날 목록이 되고, 기다리는 동안 명단과 넣기를 잠근다', async () => {
    wide()
    const p = await showList()
    fireEvent.click(dateButton())
    for (const chip of [/^오늘/, /^어제/, '하루 고르기', '기간 고르기']) expect(dates().getByRole('button', { name: chip })).toBeTruthy()
    fireEvent.click(dates().getByRole('button', { name: /^오늘/ }))
    fireEvent.click(dates().getByRole('button', { name: '12월 23일 메모 불러오기' }))
    await p.sent({ k: 'list', day: TODAY })
    expect(screen.queryByRole('dialog', { name: '날짜 고르기' })).toBeNull()
    expect(dateButton().textContent).toBe('불러오는 중…')
    expect(dateButton().disabled).toBe(true)
    expect(locked(people()[0])).toBe(true)
    expect(button('2명 비트에 넣기').disabled).toBe(true)
    await p.reply(list([{ ...lee, date: TODAY }], TODAY))
    expect(exact('12월 23일 · 넣을 메모 1명')).toBeTruthy()
    expect(dateButton().textContent).toBe('12/23 (화)')
  })

  it('AC-19123.5 기간도 부를 수 있고, 넣을 메모가 없는 날이면 날짜 고르기 화면에 까닭이 보인다', async () => {
    wide()
    const p = await showList()
    fireEvent.click(dateButton())
    fireEvent.click(dates().getByRole('button', { name: '기간 고르기' }))
    pickSpan(SPAN)
    fireEvent.click(dates().getByRole('button', { name: '12월 15일 ~ 19일 메모 불러오기' }))
    await p.sent({ k: 'list', ...SPAN })
    await p.reply(rangeList([]))
    expect(screen.getByText('어느 날 메모를 넣을까요?')).toBeTruthy()
    expect(screen.getByText('그 기간에 넣을 메모가 없어요.')).toBeTruthy()
  })

  it('AC-19123.5 못 부르면 보던 목록과 오류 카드가 보인다', async () => {
    wide()
    const p = await showList()
    fireEvent.click(dateButton())
    fireEvent.click(dates().getByRole('button', { name: /^오늘/ }))
    fireEvent.click(dates().getByRole('button', { name: '12월 23일 메모 불러오기' }))
    await p.sent({ k: 'list', day: TODAY })
    await p.reply(busy('list'))
    expect(screen.getByText(errorInfo('E-PHONE-BUSY').what)).toBeTruthy()
    expect(exact('12월 22일 · 넣을 메모 3명')).toBeTruthy()
    expect(dateButton().textContent).toBe('12/22 (월)')
  })

  it('AC-19123.5 Esc · 바깥 누름으로 닫히고, 열려 있는 동안 ↑ · ↓는 사람을 옮기지 않는다', async () => {
    wide()
    await showList()
    fireEvent.click(dateButton())
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(detail().getByRole('heading', { name: '김민수' })).toBeTruthy()
    fireEvent.pointerDown(dates().getByRole('button', { name: '하루 고르기' }))
    expect(dates()).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '날짜 고르기' })).toBeNull()
    fireEvent.click(dateButton())
    fireEvent.pointerDown(people()[0])
    expect(screen.queryByRole('dialog', { name: '날짜 고르기' })).toBeNull()
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(detail().getByRole('heading', { name: '박서진' })).toBeTruthy()
  })

  /** 날짜 단추로 부르기를 PC가 거절해 보던 목록이 그대로 남은 상태 */
  async function refused(p: Phone, pick: () => void, load: string, ask: PhoneAsk) {
    fireEvent.click(dateButton())
    pick()
    fireEvent.click(dates().getByRole('button', { name: load }))
    await p.sent(ask)
    await p.reply(busy('list'))
  }
  async function saveMemo(p: Phone, ask: PhoneAsk) {
    fireEvent.change(detail().getByRole('textbox', { name: '청구메모' }), { target: { value: '고친 가상 메모' } })
    click('저장')
    await p.sent(ask)
  }

  it('AC-19123.5 AC-19120.6 기간 목록에서 다른 하루를 부르다 거절된 뒤 고쳐 저장해도, 자동 승인이 확인 창 없이 넣지 않는다', async () => {
    wide()
    const p = await autoHome()
    await askSpan(p)
    const day = coded(kim, SPAN.day, BLOCK)
    await p.reply(rangeList([day]))
    await refused(p, () => fireEvent.click(dates().getByRole('button', { name: /^오늘/ })), '12월 23일 메모 불러오기', { k: 'list', day: TODAY })
    await saveMemo(p, { k: 'edit', ...SPAN, id: kim.id, memo: '고친 가상 메모' })
    await p.reply(rangeList([{ ...day, c: '7'.repeat(64), memo: '고친 가상 메모' }]))
    await later(p, FIVE)
    expect(p.client.approve).not.toHaveBeenCalled()
  })

  it('AC-19123.5 하루 목록에서 기간을 부르다 거절된 뒤 고쳐 저장하면, 자동 승인은 하던 대로 이어진다', async () => {
    wide()
    const p = await autoHome()
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([lee]))
    await refused(p, () => {
      fireEvent.click(dates().getByRole('button', { name: '기간 고르기' }))
      pickSpan(SPAN)
    }, '12월 15일 ~ 19일 메모 불러오기', { k: 'list', ...SPAN })
    expect(p.client.approve).not.toHaveBeenCalled()
    await saveMemo(p, { k: 'edit', day: DAY, id: lee.id, memo: '고친 가상 메모' })
    const fixed = { ...lee, c: '7'.repeat(64), memo: '고친 가상 메모', warns: [], on: true }
    await p.reply(list([fixed]))
    await waitFor(() => expect(approvals(p)).toStrictEqual([{ day: DAY, items: ids([fixed]) }]))
  })

  it('AC-19123.5 목록을 켜 둔 채 날이 바뀌면, 날짜 단추를 열 때 오늘 · 어제를 새로 세고 PC 상태도 다시 묻는다', async () => {
    wide()
    const p = await showList()
    const asks = () => p.client.seal.mock.calls.filter(([, , ask]) => ask.k === 'ask').length
    fireEvent.click(dateButton())
    expect(dates().getByRole('button', { name: /^오늘/ }).textContent).toBe('오늘 12/23')
    expect(asks()).toBe(1)
    fireEvent.click(dateButton())
    await later(p, 24 * 60 * 60_000)
    fireEvent.click(dateButton())
    await p.sent(ASK)
    expect(dates().getByRole('button', { name: /^오늘/ }).textContent).toBe('오늘 12/24')
    expect(dates().getByRole('button', { name: /^어제/ }).textContent).toBe('어제 12/23')
    await p.reply(state({ from: '2025-12-01', to: '2025-12-24' }))
    fireEvent.click(dates().getByRole('button', { name: /^오늘/ }))
    fireEvent.click(dates().getByRole('button', { name: '12월 24일 메모 불러오기' }))
    await p.sent({ k: 'list', day: '2025-12-24' })
    expect(asks()).toBe(2)
  })

  it('AC-19123.5 날짜를 고르는 동안 자동 승인이 저절로 부르지 않는다', async () => {
    wide()
    const p = await autoHome()
    await later(p, FIVE)
    await p.reply(list([{ ...lee, date: TODAY }], TODAY))
    const before = autoAsks(p)
    fireEvent.click(dateButton())
    await later(p, FIVE)
    expect(autoAsks(p)).toBe(before)
    fireEvent.click(dateButton())
    await later(p, 0)
    expect(autoAsks(p)).toBe(before + 1)
  })
})

// ── 늘 연결(specs/phone-always REQ-19706, 시안 ⑥) ─────────────
describe('AC-19706.1 웹앱을 닫아도 이어 주는 PC(always)의 답 없음 글', () => {
  const ALWAYS = { ...state(), always: true } as PcSay
  const LOOK = '비트 PC가 켜져 있고 윈도우에 로그인돼 있는지 봐 주세요.'

  it('AC-19706.1 always를 받은 폰의 ⑧은 청구 탭 대신 PC가 켜져 있는지 보라고 한다', async () => {
    const p = await home()
    await p.reply(ALWAYS)
    await p.tick(AWAY_MS + 1)
    expect(exact('비트 PC가 2분째 답이 없어요')).toBeTruthy()
    expect(exact(LOOK)).toBeTruthy()
    expect(document.body.textContent).not.toContain('청구 탭')
    // 늘 연결을 끈 PC가 다시 답하면(always 없음) 지금 글로 돌아간다
    await p.reply(state())
    await p.tick(AWAY_MS + 1)
    expect(document.body.textContent).toContain('PC의 청구 탭이 닫혔거나')
  })

  it('AC-19706.1 폰 화면을 닫은 사이 온 상태 글에 always가 있었으면 다시 열어 답이 없을 때도 같다', async () => {
    const p = await phone(true, { auto: 0, old: [ALWAYS] })
    await p.tick()
    await p.tick(AWAY_MS + 1)
    expect(exact(LOOK)).toBeTruthy()
  })

  it('AC-19706.1 고치는 중에 끊긴 카드(E-PHONE-AWAY)도 같은 안내다. 쓰던 글이 남아 있다는 말은 그대로다', async () => {
    const p = await phone(true)
    await p.reply(ALWAYS)
    click('12월 22일 메모 불러오기')
    await p.sent({ k: 'list', day: DAY })
    await p.reply(list([kim]))
    fireEvent.click(exact(kim.memo))
    fireEvent.change(textbox('청구메모'), { target: { value: '고치는 중' } })
    await p.tick(AWAY_MS + 1)
    const alert = within(screen.getByRole('alert'))
    expect(alert.getByText('오류 번호 E-PHONE-AWAY')).toBeTruthy()
    expect(alert.getByText(new RegExp(LOOK.replaceAll('.', '\\.')))).toBeTruthy()
    expect(alert.getByText(/고친 글은 이 화면에 그대로 있어요\./)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).not.toContain('청구 탭')
  })
})

describe('AC-19706.5 늘 연결로 이어진 폰의 넣은 결과 아래 글', () => {
  const LEFT = '확인 필요한 사람은 PC 청구 탭에 아직 안 넣은 사람으로 남아요.'
  const RESULT = '확인 필요한 사람은 PC 청구 탭의 입력 결과에도 그대로 남아요.'
  const END: PcSay = { k: 'done', entered: 1, stopped: false, code: null, left: 0, lines: [{ id: kim.id, name: kim.name, date: DAY, reason: '차트를 열지 못함 · PC에서 확인' }] }

  it('AC-19706.5 이어 주는 쪽이 넣은 결과는 PC 입력 결과에 없으므로, 아직 안 넣은 사람으로 남는다고 한다', async () => {
    const p = await running()
    await p.reply({ ...state(), always: true } as PcSay)
    await p.reply(END)
    expect(exact(LEFT)).toBeTruthy()
    expect(screen.queryByText(RESULT)).toBeNull()
  })

  it('AC-19706.5 청구 탭으로 이은 폰은 지금 글 그대로다', async () => {
    const p = await running()
    await p.reply(END)
    expect(exact(RESULT)).toBeTruthy()
    expect(screen.queryByText(LEFT)).toBeNull()
  })
})

describe('AC-19706.2 늘 연결을 켜서 끊긴 폰(시안 ⑥)', () => {
  const BYE = { k: 'bye', always: true } as PcSay
  afterEach(() => void vi.unstubAllGlobals())
  const only = () => [...document.querySelectorAll('section > *')].map((node) => node.textContent)
  const SIX = (name: string) => [
    `이 ${name}을 한 번만 다시 연결해 주세요.`,
    'PC에서 늘 연결을 켰어요. 다시 연결하면 그 뒤로는 PC에서 웹앱을 열어 두지 않아도 돼요.',
    `1비트 PC 앞에서 아래 [이 ${name} 연결]을 누르세요.2폰과 PC에 같은 숫자 6개가 나오면, PC에 뜬 창에서 [연결]을 누르세요.`,
    `이 ${name} 연결`,
  ]

  it('AC-19706.2 열어 둔 폰이 마지막 글(bye)을 받으면 짝과 열쇠를 지우고 시안 ⑥이다', async () => {
    const p = await home()
    await p.reply(BYE)
    await screen.findByRole('button', { name: '이 폰 연결' })
    expect(only()).toEqual(SIX('폰'))
    expect(document.querySelector('h1 em')?.textContent).toBe('한 번만')
    await waitFor(() => expect(p.server.off).toHaveBeenCalledExactlyOnceWith(LINK))
    expect(await p.keys.load('phone', LINK)).toBeNull()
  })

  it('AC-19706.2 닫아 둔 폰도 열면 남아 있던 bye를 읽고 시안 ⑥이다', async () => {
    await phone(true, { auto: 0, old: [state(), BYE] })
    await screen.findByRole('button', { name: '이 폰 연결' })
    expect(only()).toEqual(SIX('폰'))
  })

  it('AC-19706.2 태블릿이면 제목 · 단추가 태블릿이다', async () => {
    vi.stubGlobal('screen', { width: 1280, height: 800 })
    await phone(true, { auto: 0, old: [BYE] })
    await screen.findByRole('button', { name: '이 태블릿 연결' })
    expect(only()).toEqual(SIX('태블릿'))
  })

  it('AC-19706.1 · AC-19706.2 다시 연결할 때 기다리는 PC가 없으면 켜져 있는지 보라고 하고 시안 ⑥에 머문다. 이어지면 평소 화면이다', async () => {
    const p = await home()
    await p.reply(BYE)
    p.server.findWaiting.mockResolvedValueOnce(null)
    fireEvent.click(await screen.findByRole('button', { name: '이 폰 연결' }))
    const alert = within(await screen.findByRole('alert'))
    expect(alert.getByText('오류 번호 E-PHONE-NO-PC')).toBeTruthy()
    expect(alert.getByText(/^비트 PC가 켜져 있고 윈도우에 로그인돼 있는지 봐 주세요\./)).toBeTruthy()
    expect(screen.getByText(/다시 연결해 주세요\.$/)).toBeTruthy()
    Object.assign(p.row, { state: 'wait', pcKey: null, pcNonce: null })
    click('이 폰 연결')
    await waitFor(() => expect(p.server.join).toHaveBeenCalledTimes(1))
    Object.assign(p.row, { pcKey: p.pc.pcKey, pcNonce: p.pc.pcNonce })
    await p.tick()
    await screen.findByText('PC 화면의 숫자와 같은지 보세요')
    Object.assign(p.row, { state: 'on', pairedAt: new Date(p.now()).toISOString() })
    await p.tick()
    await p.sent(ASK)
    expect(screen.getByText('어느 날 메모를 넣을까요?')).toBeTruthy()
    // 새 짝을 끊으면 처음 화면(①)이다
    fireEvent.click(await screen.findByRole('button', { name: '이 폰 연결 끊기' }))
    expect(await screen.findByText('폰으로 청구메모 넣기')).toBeTruthy()
  })
})
