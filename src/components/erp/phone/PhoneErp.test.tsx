// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bitAll, sampleDay, zeroDay } from '@/lib/erp/erp.test.data'
import type { PhoneOn } from '@/lib/phoneLink/keys'
import type { LinkRow, PolledMsg } from '@/lib/phoneLink/server'
import type { ErpEnd, ErpRun, PcSay, PhoneSealed } from '@/types/phoneMemo'
import type { ErpPorts } from './erpSession'
import { HOSPITAL, sayOf } from './phone.test.data'
import { PhoneErp } from './PhoneErp'

// 폰 ERP 마감 화면의 글과 단추(specs/phone-erp REQ-19401 · 19402 · 19403.1 · 19405, 승인 시안 docs/mockups/phone-erp). 흐름은 erpSession.test.ts가 본다.
// 숫자 · 병원 이름은 지어낸 값이다

const paired = vi.hoisted(() => ({ current: undefined as undefined | (() => void) }))
vi.mock('@/components/claim/phone/mobile/PhoneMemo', () => ({
  PhoneMemo: ({ onPaired }: { onPaired?: () => void }) => {
    paired.current = onPaired
    return <p>이 폰 연결 화면</p>
  },
}))
afterEach(cleanup)

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const NOW = Date.parse('2026-12-23T20:10:00+09:00')
const DAY = '2026-12-23'
const MIN = 60_000
const record = { role: 'phone', stage: 'on', link: LINK, key: {}, sign: {} } as PhoneOn
const run: ErpRun = { id: 'job-1', from: DAY, to: DAY, days: 1, i: 1, of: 1, day: DAY, step: 'fill' }
const report = { s: 'done', days: 1, cells: 111, skipped: 0, failed: 0, missed: 0, why: 'none' } as const
const end: ErpEnd = { id: 'job-1', at: NOW, from: DAY, to: DAY, days: 1, blank: 20, report }
const state = (over: Partial<Extract<PcSay, { k: 'erpState' }>> = {}): PcSay => ({ k: 'erpState', institution: '73518246', hospital: HOSPITAL, code: null, run: null, end: null, ...over })

async function open(first: PcSay | null = state(), pair = true) {
  let time = NOW
  let ring: (() => void) | undefined
  let has = pair
  const row = { state: 'on', pcSeen: new Date(NOW).toISOString(), pairedAt: new Date(NOW).toISOString() } as LinkRow
  const says = new Map<string, PcSay>()
  const msgs: PolledMsg[] = []
  let serial = 0
  const client = {
    open: async (_k: CryptoKey, _l: string, msg: PhoneSealed) => structuredClone(says.get(msg.body)!),
    seal: vi.fn(async () => ({ iv: 'iv', body: 'sealed' })),
    approveErp: vi.fn(async () => ({ iv: 'iv', body: 'approved' })),
    close: vi.fn(),
  }
  const ports = {
    keys: { phones: async () => (has ? [record] : []), drop: async () => undefined },
    server: {
      readLink: async () => ({ ...row }),
      send: async () => ++serial,
      poll: async (_l: string, _s: string, after: number) => ({ state: row.state, otherSeen: row.pcSeen, msgs: msgs.filter(({ id }) => id > after) }),
    },
    client,
    ticks: { start: (_ms: number, cb: () => void) => { ring = cb }, stop: () => { ring = undefined } },
    now: () => time,
  } as unknown as ErpPorts
  const view = render(<PhoneErp {...ports} />)
  await act(async () => {})
  const tick = async (ms = 0, seen = true) => {
    time += ms
    if (seen) row.pcSeen = new Date(time).toISOString()
    await act(async () => ring?.())
    await act(async () => {})
  }
  const reply = async (say: PcSay) => {
    says.set(`pc-${++serial}`, say)
    msgs.push({ id: serial, iv: 'iv', body: `pc-${serial}` })
    await tick()
  }
  if (first) await reply(first)
  return { client, view, tick, reply, pairUp: () => { has = true }, asks: () => (client.seal.mock.calls as unknown as unknown[][]).map(([, , ask]) => ask) }
}
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const press = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)))
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const text = () => document.body.textContent!

describe('날짜 고르기', () => {
  it('AC-19401.2: 짝이 없으면 청구 탭과 같은 [이 폰 연결] 화면이고, 짝이 지어지면 날짜 고르기로 이어진다', async () => {
    const p = await open(null, false)
    expect(text()).toContain('이 폰 연결 화면')
    p.pairUp()
    await act(async () => paired.current!())
    await p.reply(state())
    expect(title()).toBe('어느 날 마감일지를 채울까요?')
  })

  it('AC-19401.3: 작은 글 · 제목 · 병원 PC 카드 · 날짜 단추 셋이 시안 그대로이고 처음 고른 것은 오늘이다', async () => {
    const p = await open()
    expect(screen.getByText('ERP 마감')).toBeTruthy()
    expect(title()).toBe('어느 날 마감일지를 채울까요?')
    expect(text()).toContain('병원 PC켜짐 · 방금 답함')
    expect(button('오늘 12/23').getAttribute('aria-pressed')).toBe('true')
    expect(button('어제 12/22').getAttribute('aria-pressed')).toBe('false')
    expect(button('여러 날').getAttribute('aria-pressed')).toBe('false')
    expect(text()).toContain('오늘 것은 진료와 수납이 다 끝난 뒤에 채워 주세요.')
    await press('어제 12/22')
    expect(text()).not.toContain('오늘 것은 진료와')
    await press('숫자 불러오기')
    expect(p.asks().at(-1)).toEqual({ k: 'erpNums', from: '2026-12-22', to: '2026-12-22' })
    expect(button('숫자 불러오기').disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toContain('병원 PC가 비트에서 숫자를 세고 있어요')
  })

  it('AC-19401.3: 상태 답이 오기 전에는 숫자를 부르지 못한다', async () => {
    await open(null)
    expect(button('숫자 불러오기').disabled).toBe(true)
  })

  it('AC-19401.4: 여러 날은 시작 · 끝 칸이 나오고 거꾸로 · 31일 넘음 · 오늘 뒤면 잠긴다', async () => {
    const p = await open()
    await press('여러 날')
    expect(text()).toContain('한 번에 31일까지 고를 수 있어요.')
    const pick = (label: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }))
    const ready = async (from: string, to: string) => {
      await pick('시작 날짜', from)
      await pick('끝 날짜', to)
      return !button('숫자 불러오기').disabled
    }
    expect(await ready('2026-12-18', '2026-12-22')).toBe(true)
    expect(await ready('2026-12-22', '2026-12-18')).toBe(false)
    expect(await ready('2026-11-22', '2026-12-22')).toBe(true)
    expect(await ready('2026-11-21', '2026-12-22')).toBe(false)
    expect(await ready('2026-12-20', '2026-12-24')).toBe(false)
    expect(await ready('', '2026-12-22')).toBe(false)
    await ready('2026-12-18', '2026-12-22')
    await press('숫자 불러오기')
    expect(p.asks().at(-1)).toEqual({ k: 'erpNums', from: '2026-12-18', to: '2026-12-22' })
  })

  it('AC-19401.5 · AC-19706.4: 답이 없으면 몇 분째인지와 까닭 · [다시 확인]을 보인다', async () => {
    const p = await open()
    await p.tick(4 * MIN, false)
    expect(title()).toBe('병원 PC가 4분째 답이 없어요')
    expect(text()).toContain('병원 PC가 꺼졌거나 잠자기에 들어갔을 수 있어요. PC를 켜면 저절로 이어져요. 늘 연결을 켜지 않은 PC라면 청구 탭도 열어 주세요.')
    const before = p.asks().length
    await press('다시 확인')
    expect(p.asks()).toHaveLength(before + 1)
  })

  it('AC-19402.5: 코드 설정이 없으면 오류 카드를 보이고 숫자 불러오기는 잠긴다', async () => {
    await open(state({ code: 'E-PHONE-ERP-SETUP' }))
    expect(screen.getByRole('alert').textContent).toContain('ERP 마감 코드 설정이 아직 없어요')
    expect(button('숫자 불러오기').disabled).toBe(true)
  })
})

describe('숫자 보기', () => {
  it('AC-19402.1: 제목 · 네 칸 · 확인할 것 · 묶음이 있고 환자현황만 펼쳐져 있다', async () => {
    const p = await open()
    await press('숫자 불러오기')
    const day = { ...sampleDay(DAY), warnings: { ...sampleDay().warnings, unpaidVisits: 2 } }
    await p.reply(sayOf([day], bitAll({ picks: { ...bitAll().picks, ct: [] } })))
    expect(title()).toBe('12월 23일 (수) 숫자예요')
    expect(text()).toContain('환자 합계84명')
    expect(text()).toContain('외래 총매출11,668,530')
    expect(screen.getByText('확인할 것 · 수납이 끝나지 않은 진료 2건이 있어요.')).toBeTruthy()
    expect(button(/^환자현황/).getAttribute('aria-expanded')).toBe('true')
    expect(button(/^진료 · 치료현황/).textContent).toBe('진료 · 치료현황9칸 · 빈칸 1')
    expect(button(/^진료 · 치료현황/).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('코드 안 고름')).toBeNull()
    await press(/^진료 · 치료현황/)
    expect(screen.getByText('코드 안 고름')).toBeTruthy()
    await press(/^진료 · 치료현황/)
    expect(screen.queryByText('코드 안 고름')).toBeNull()
    // 업무일지 2는 작은 묶음을 한 번 더 펼쳐 숫자까지 모두 볼 수 있다
    await press(/^업무일지 2/)
    await press(/^연령별/)
    expect(screen.getByText('10대미만 · 신환')).toBeTruthy()
    await press('다른 날 고르기')
    expect(title()).toBe('어느 날 마감일지를 채울까요?')
  })

  it('AC-19402.2: 여러 날은 날짜 줄이고, 날을 누르면 그날 숫자를 보고 돌아올 수 있다. 진료 0건 날은 누를 수 없다', async () => {
    const p = await open()
    await press('여러 날')
    fireEvent.change(screen.getByLabelText('시작 날짜'), { target: { value: '2026-12-18' } })
    fireEvent.change(screen.getByLabelText('끝 날짜'), { target: { value: '2026-12-22' } })
    await press('숫자 불러오기')
    const unpaid = { ...sampleDay('2026-12-22'), warnings: { ...sampleDay().warnings, unpaidVisits: 2 } }
    await p.reply(sayOf([sampleDay('2026-12-18'), zeroDay('2026-12-20'), unpaid]))
    expect(title()).toBe('2일을 채울 수 있어요')
    expect(button(/^12월 18일 \(금\)/).textContent).toBe('12월 18일 (금)11,668,530환자 84명')
    expect(button(/^12월 20일 \(일\)/).disabled).toBe(true)
    expect(button(/^12월 20일 \(일\)/).textContent).toBe('12월 20일 (일)진료 0건이라 건너뛰어요')
    expect(button(/^12월 22일 \(화\)/).textContent).toContain('확인할 것 1')
    expect(text()).toContain('오른쪽은 외래 총매출이에요. 날을 누르면 숫자를 모두 볼 수 있어요.')
    await press(/^12월 22일/)
    expect(title()).toBe('12월 22일 (화) 숫자예요')
    expect(screen.queryByRole('button', { name: /ERP에 채우기/ })).toBeNull()
    await press('2일 모두 보기')
    expect(title()).toBe('2일을 채울 수 있어요')
    expect(button('2일 ERP에 채우기')).toBeTruthy()
  })

  it('AC-19402.3: 채울 날이 없으면 채우기 단추가 없다', async () => {
    const p = await open()
    await press('숫자 불러오기')
    await p.reply(sayOf([zeroDay(DAY)]))
    expect(title()).toBe('채울 수 있는 날이 없어요')
    expect(screen.getAllByRole('button').map((el) => el.textContent)).toEqual(['다른 날 고르기'])
  })
})

describe('승인', () => {
  it('AC-19403.1: 판에 날짜 · 병원 · 채울 칸과 세 글이 있고, [채우고 저장]을 누르기 전에는 아무것도 보내지 않는다', async () => {
    const p = await open()
    await press('숫자 불러오기')
    await p.reply(sayOf([sampleDay(DAY)]))
    await press('ERP에 채우기')
    const sheet = within(screen.getByRole('dialog', { name: 'ERP에 채우고 저장할까요?' }))
    const body = screen.getByRole('dialog').textContent!
    expect(body).toContain('날짜12월 23일 (수)')
    expect(body).toContain(`병원${HOSPITAL}`)
    expect(body).toMatch(/채울 칸1[0-9]{2}칸/)
    expect(sheet.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'ERP에 이미 적어 둔 숫자는 지금 숫자로 바뀌어요.',
      'ERP에서 확정한 날은 건드리지 않아요.',
      '병원 PC에 ERP 창이 하나 열려요.',
    ])
    expect(p.client.approveErp).not.toHaveBeenCalled()
    await press('취소')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(p.client.approveErp).not.toHaveBeenCalled()
    await press('ERP에 채우기')
    await press('채우고 저장')
    expect(p.client.approveErp).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button('ERP에 채우기').disabled).toBe(true)
  })

  it('AC-19403.1: 여러 날은 판에 기간과 날 수가 있다', async () => {
    const p = await open()
    await press('여러 날')
    fireEvent.change(screen.getByLabelText('시작 날짜'), { target: { value: '2026-12-18' } })
    fireEvent.change(screen.getByLabelText('끝 날짜'), { target: { value: '2026-12-22' } })
    await press('숫자 불러오기')
    await p.reply(sayOf([sampleDay('2026-12-18'), sampleDay('2026-12-22')]))
    await press('2일 ERP에 채우기')
    expect(screen.getByRole('dialog').textContent).toContain('날짜12월 18일 ~ 12월 22일 · 2일')
  })
})

describe('진행과 결과', () => {
  const step = (name: string) => screen.getByText(name).closest('li')!

  it('AC-19405.1: 걸음 셋과 멈추기가 있고, 멈추기를 누르면 멈추는 중이다', async () => {
    const p = await open(state({ run }))
    expect(title()).toBe('병원 PC가 채우고 있어요')
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['✓ERP 창 열기', '12월 23일 칸 채우기', '저장'])
    expect(step('12월 23일 칸 채우기').getAttribute('aria-current')).toBe('step')
    expect(text()).toContain('폰은 꺼도 돼요. 병원 PC가 끝까지 채우고, 이 화면을 다시 열면 결과가 보여요.')
    await press('멈추기')
    expect(button('멈추는 중…').disabled).toBe(true)
    expect(p.asks().at(-1)).toEqual({ k: 'erpStop', id: 'job-1' })
    await p.reply({ k: 'erpRun', run: { ...run, step: 'save' } })
    expect(step('저장').getAttribute('aria-current')).toBe('step')
  })

  it('AC-19405.1: 여러 날은 지금 날과 몇째 날인지를 보인다', async () => {
    await open(state({ run: { ...run, from: '2026-12-18', to: '2026-12-22', days: 4, i: 2, of: 4, day: '2026-12-19' } }))
    expect(screen.getAllByRole('listitem')[1].textContent).toBe('12월 19일 칸 채우기2 / 4일째')
  })

  it('AC-19405.3: 다 저장하면 채운 칸 · 비워 둔 칸 · 확정 안내와 [다른 날 채우기]가 있다', async () => {
    await open(state({ end }))
    expect(title()).toBe('12월 23일 마감일지를 저장했어요')
    expect(text()).toContain('채운 칸111칸')
    expect(text()).toContain('비워 둔 칸20칸')
    expect(text()).toContain('확정은 하지 않았어요. ERP에서 보고 직접 해 주세요.')
    await press('다른 날 채우기')
    expect(title()).toBe('어느 날 마감일지를 채울까요?')
  })

  it('AC-19405.4: 다 저장하지 못했으면 저장했다는 표시(✓)가 없다', async () => {
    await open(state({ end: { ...end, report: { ...report, s: 'blocked', days: 0, cells: 0, why: 'dialog' } } }))
    expect(title()).toBe('채우지 못하고 멈췄어요')
    expect(text()).toContain('저장한 날0일')
    expect(text()).not.toContain('✓')
  })

  it('AC-19405.5: 결과를 모르면 확인하라는 오류 카드이고, 저장했다고도 안 했다고도 하지 않는다', async () => {
    await open(state({ end: { ...end, report: null } }))
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-PHONE-ERP-LOST')
    expect(text()).not.toMatch(/저장했어요|바꾸지 않았어요/)
    expect(button('다른 날 채우기')).toBeTruthy()
  })

  it('AC-19405.6: 로그인이 풀렸으면 로그인 안내와 [다시 하기] · [닫기]다', async () => {
    const p = await open(state({ end: { ...end, report: { ...report, s: 'login', days: 0, cells: 0 } } }))
    expect(title()).toBe('병원 PC에서 ERP 로그인이 필요해요')
    expect(text()).toContain('아직 아무 칸도 바꾸지 않았어요.')
    expect(text()).toContain("병원 PC에 열린 ERP 창에서 로그인해 주세요. 로그인할 때 '자동 로그인'을 켜 두면 30일 동안 다시 묻지 않아요.")
    await press('다시 하기')
    expect(p.asks().at(-1)).toEqual({ k: 'erpNums', from: DAY, to: DAY })
  })

  it('AC-19402.6: 숫자는 주소 · 제목 · 저장소에 남지 않는다', async () => {
    const local = vi.spyOn(Storage.prototype, 'setItem')
    const p = await open()
    await press('숫자 불러오기')
    await p.reply(sayOf([sampleDay(DAY)]))
    expect(local).not.toHaveBeenCalled()
    expect(document.title + window.location.href).not.toContain('11,668,530')
  })
})
