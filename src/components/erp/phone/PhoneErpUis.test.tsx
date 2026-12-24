// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FillJob } from '@/lib/erp/fillJob'
import type { PhoneOn } from '@/lib/phoneLink/keys'
import type { LinkRow, PolledMsg } from '@/lib/phoneLink/server'
import { readPcSay } from '@/lib/phoneMemo/messages'
import type { ErpEnd, ErpPull, ErpRun, PcSay, PhoneSealed } from '@/types/phoneMemo'
import type { PhoneClient } from '@/workers/phoneClient'
import type { ErpPorts } from './erpSession'
import { HOSPITAL } from './phone.test.data'
import { PhoneErp } from './PhoneErp'

// 짝이 없을 때 PhoneMemo가 직접 그린 글도 본다. 이때 따로 여는 열쇠와 서버도 가짜다.
vi.mock('@/lib/phoneLink/keys', () => ({
  createPhoneKeys: () => ({ phones: async () => [], makePhone: async () => ({}) }),
}))
vi.mock('@/lib/phoneLink/server', async (original) => ({
  ...(await original<typeof import('@/lib/phoneLink/server')>()),
  createPhoneServer: () => ({ findWaiting: async () => null }),
}))
afterEach(cleanup)

const LINK = '6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5'
const MIN = 60_000
const NOW = Date.parse('2026-12-24T19:43:00+09:00')
const AT = Date.parse('2026-12-24T18:10:00+09:00')
const DAY = '2026-12-24'
const SPAN = { from: DAY, to: DAY }
const DAYS = ['2026-12-21', '2026-12-22', '2026-12-23']
const MANY = { from: DAYS[0], to: DAYS[2] }
const record = { role: 'phone', stage: 'on', link: LINK, key: {}, sign: {} } as PhoneOn
const pull: ErpPull = { id: 'c'.repeat(32), ...SPAN, i: 1, of: 1, day: DAY, step: 'income' }
const run: ErpRun = { id: 'job-1', ...SPAN, days: 1, i: 1, of: 1, day: DAY, step: 'fill' }
const report = { s: 'done', days: 1, cells: 48, skipped: 0, failed: 0, missed: 0, why: 'none' } as const
const end: ErpEnd = { id: run.id, at: NOW, ...SPAN, days: 1, blank: 83, report }
const login: ErpEnd = { ...end, report: { ...report, s: 'login', days: 0, cells: 0 } }
const state = (over: Partial<Extract<PcSay, { k: 'erpState' }>> = {}): PcSay => ({
  k: 'erpState', institution: 'a'.repeat(20), hospital: HOSPITAL, code: null, run: null, end: null, uis: { pull: null, ready: null }, ...over,
})

// 시안의 가짜 숫자를 담은 의사랑 쪽지. 받은 때는 폰에서 보는 지금, 쪽지를 만든 때와 다르다.
function numbers(many = false): Extract<PcSay, { k: 'erpNums' }> {
  const days = many ? DAYS : [DAY]
  const job: FillJob = {
    v: 1, id: run.id, hospital: HOSPITAL, source: 'uisarang', madeAt: AT - MIN,
    cells: [
      { j: 1, box: '환자현황', row: '합계' }, { j: 1, box: '환자현황', row: '신환' }, { j: 1, box: '환자현황', row: '90일초진' },
      { j: 1, box: '진료 · 치료현황', row: '리푸스' }, { j: 1, box: '진료 · 치료현황', row: '씨암' },
      { j: 1, box: '외래 수입', row: '외래 총매출' }, { j: 1, box: '외래 수입', row: '진료수납액' },
    ],
    days: days.map((date, i) => ({
      date, zero: false,
      values: [many ? ['112', '101', '93'][i] : '96', '8', null, null, null, many ? ['7118400', '6655900', '5902100'][i] : '6284700', '4070000'],
    })),
  }
  return {
    k: 'erpNums', ...(many ? MANY : SPAN), job: JSON.stringify(job), uis: { id: pull.id, at: AT },
    whys: days.map(() => [null, null, 'none', 'unpicked', 'missing', null, null]), warns: [], notes: [],
  }
}

async function open(first: PcSay | null = state(), paired = true) {
  let time = NOW
  let ring: (() => void) | undefined
  const row = { state: 'on', pcSeen: new Date(NOW).toISOString(), pairedAt: new Date(NOW).toISOString() } as LinkRow
  const says = new Map<string, PcSay>()
  const msgs: PolledMsg[] = []
  let serial = 0
  const client = {
    open: async (_key: CryptoKey, _link: string, msg: PhoneSealed) => structuredClone(says.get(msg.body)!),
    seal: vi.fn<PhoneClient['seal']>().mockResolvedValue({ iv: 'iv', body: 'sealed' }),
    approveErp: vi.fn(async () => ({ iv: 'iv', body: 'approved' })),
    close: vi.fn(),
  }
  const send = vi.fn(async () => ++serial)
  const ports = {
    keys: { phones: async () => (paired ? [record] : []), drop: async () => undefined },
    server: {
      readLink: async () => ({ ...row }), send,
      poll: async (_l: string, _s: string, after: number) => ({ state: row.state, otherSeen: row.pcSeen, msgs: msgs.filter(({ id }) => id > after) }),
    },
    client,
    ticks: { start: (_ms: number, cb: () => void) => { ring = cb }, stop: () => { ring = undefined } },
    now: () => time,
  } as unknown as ErpPorts
  const props = { ...ports, emr: 'uisarang' as const }
  render(<PhoneErp {...props} />)
  await act(async () => {})
  const tick = async (ms = 0, seen = true) => {
    time += ms
    if (seen) row.pcSeen = new Date(time).toISOString()
    await act(async () => ring?.())
    await act(async () => {})
  }
  const reply = async (say: PcSay) => {
    expect(readPcSay(say)).toStrictEqual(say)
    const body = `pc-${++serial}`
    says.set(body, say)
    msgs.push({ id: serial, iv: 'iv', body })
    await tick()
  }
  if (first) await reply(first)
  return { client, send, tick, reply, asks: () => client.seal.mock.calls.map(([, , ask]) => ask) }
}

const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const press = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)))
const pick = (name: string, value: string) => act(async () => void fireEvent.change(screen.getByLabelText(name), { target: { value } }))
const title = () => screen.getByRole('heading', { level: 1 }).textContent
const text = () => document.body.textContent!
const line = (expected: string) => expect(screen.getByText(expected).textContent).toBe(expected)
const steps = () => screen.getAllByRole('listitem').map((li) => li.textContent!.replace(/^✓/, ''))
const current = () => screen.getByRole('listitem', { current: 'step' }).textContent
const home = '어느 날 마감일지를 채울까요?'
const loginNote = '의사랑 PC에서 의사랑 통계와 ERP가 로그인돼 있어야 해요.'
const received = '오후 6:10에 받은 숫자예요.'

async function chooseMany() {
  await press('여러 날')
  fireEvent.change(screen.getByLabelText('시작 날짜'), { target: { value: MANY.from } })
  fireEvent.change(screen.getByLabelText('끝 날짜'), { target: { value: MANY.to } })
}

async function shown(many = false) {
  const p = await open()
  if (many) await chooseMany()
  await press('숫자 불러오기')
  await p.reply(numbers(many))
  return p
}

describe('AC-20003.2 고를 수 있는 날', () => {
  it('AC-20003.2: 62일 전부터만 고를 수 있다. 그보다 앞이면 언제부터인지 보이고 부르지 않는다', async () => {
    const p = await open()
    await press('여러 날')
    expect((screen.getByLabelText('시작 날짜') as HTMLInputElement).min).toBe('2026-10-23')
    await pick('시작 날짜', '2026-10-22')
    await pick('끝 날짜', '2026-10-25')
    expect(text()).toContain('10월 23일부터 고를 수 있어요.')
    expect(button('숫자 불러오기').disabled).toBe(true)
    await pick('시작 날짜', '2026-10-23')
    expect(text()).not.toContain('10월 23일부터')
    await press('숫자 불러오기')
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpNums', from: '2026-10-23', to: '2026-10-25' })
  })
})

describe('연결과 날짜 고르기', () => {
  it('AC-20003.1: 짝이 없으면 의사랑 PC에서 누를 메뉴와 이 폰 연결을 안내한다', async () => {
    await open(null, false)
    expect(button('이 폰 연결').disabled).toBe(false)
    expect(text()).toMatch(/의사랑 PC.*ERP 마감 › 마감하기.*\[폰 연결하기\]/)
    expect(text()).not.toMatch(/비트|청구/)
  })

  it('AC-20004.7: 이 폰 연결을 눌러도 기다리는 PC가 없으면 의사랑 연결 방법을 알린다', async () => {
    await open(null, false)
    await press('이 폰 연결')
    const alert = screen.getByRole('alert').textContent
    expect(alert).toContain('오류 번호 E-PHONE-UIS-NO-PC')
    expect(alert).toContain('의사랑 PC의 ERP 마감 › 마감하기에서 [폰 연결하기]를 먼저 누르고 10분 안에 [이 폰 연결]을 눌러 주세요.')
    expect(alert).not.toMatch(/비트 PC|청구 탭/)
  })

  it('AC-20003.2: 오늘은 진료와 수납 안내, 여러 날은 31일 안내가 로그인 안내 앞에 나온다', async () => {
    const p = await open()
    const today = '오늘 것은 진료와 수납이 다 끝난 뒤에 채워 주세요.'
    const many = '한 번에 31일까지 고를 수 있어요. 날이 많으면 그만큼 오래 걸려요.'
    expect(title()).toBe(home)
    expect(text()).toContain('의사랑 PC켜짐 · 방금 답함')
    expect(button('오늘 12/24').getAttribute('aria-pressed')).toBe('true')
    expect(button('어제 12/23').getAttribute('aria-pressed')).toBe('false')
    line(today)
    line(loginNote)
    expect(text().indexOf(today)).toBeLessThan(text().indexOf(loginNote))
    await chooseMany()
    expect(text()).not.toContain(today)
    line(many)
    line(loginNote)
    expect(text().indexOf(many)).toBeLessThan(text().indexOf(loginNote))
    await press('숫자 불러오기')
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpNums', ...MANY })
    expect(text()).not.toMatch(/병원 PC|비트|하루에 2초/)
  })

  it('AC-20003.3: 마지막 연락이 2분을 넘으면 PC와 의사랑 도우미를 확인하라고 한다', async () => {
    const p = await open()
    await p.tick(2 * MIN, false)
    expect(title()).toBe(home)
    await p.tick(MIN, false)
    expect(title()).toBe('의사랑 PC가 3분째 답이 없어요')
    expect(text()).toMatch(/PC.*의사랑 도우미.*켜져 있는지/)
    expect(text()).not.toMatch(/웹앱|청구 탭|비트 PC|병원 PC/)
    await press('다시 확인')
    expect(p.asks()).toStrictEqual([{ k: 'erp' }, { k: 'erp' }])
  })
})

describe('기다림과 받기', () => {
  it('AC-20004.1 · AC-20004.4: 기다리는 세 걸음과 그만두기를 보인다', async () => {
    const p = await open()
    await press('숫자 불러오기')
    await p.reply({ k: 'erpPull', pull: { ...pull, step: 'wait' } })
    expect(title()).toBe('직원이 의사랑 PC를 쓰고 있어요')
    line('마우스와 키보드를 2분 동안 안 쓰면 저절로 시작해요.')
    expect(steps()).toEqual(['PC가 쉬기를 기다리는 중', '의사랑에서 숫자 받기', '숫자 보여 주기'])
    expect(current()).toBe('PC가 쉬기를 기다리는 중')
    line('도우미가 의사랑 통계 화면을 대신 누르기 때문에, 직원이 쓰는 동안에는 건드리지 않아요. 폰은 꺼도 돼요.')
    await press('그만두기')
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpStop', id: pull.id })
    await p.reply(state())
    expect(title()).toBe(home)
    expect(p.client.approveErp).not.toHaveBeenCalled()
  })

  it('AC-20004.2 · AC-20004.4: 실제 받는 순서와 두 안내 글을 보이고 멈추기로 돌아간다', async () => {
    const p = await open()
    await press('숫자 불러오기')
    const labels = ['매출', '치료 · 처방', '환자 수', '예약']
    for (const [i, step] of (['income', 'rx', 'visits', 'rsv'] as const).entries()) {
      await p.reply({ k: 'erpPull', pull: { ...pull, step } })
      expect(title()).toBe('의사랑에서 숫자를 받고 있어요')
      expect(steps()).toEqual(labels)
      expect(current()).toBe(labels[i])
    }
    line('몇 분 걸릴 수 있어요. 폰은 꺼도 돼요. 이 화면을 다시 열면 받은 숫자가 보여요.')
    line('받은 의사랑 엑셀은 숫자를 센 뒤 그 PC에서 바로 지워요. 환자 이름은 폰으로 오지 않아요.')
    await press('멈추기')
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpStop', id: pull.id })
    await p.reply(state())
    expect(title()).toBe(home)
    expect(p.client.approveErp).not.toHaveBeenCalled()
  })

  it('AC-20004.2: 여러 날 받기를 이어 보면 같은 걸음이어도 몇째 날인지 바뀐다', async () => {
    const first = { ...pull, ...MANY, of: 3, day: MANY.from }
    const p = await open(state({ uis: { pull: first, ready: null } }))
    expect(title()).toBe('의사랑에서 숫자를 받고 있어요')
    line('12월 21일 (월) · 1 / 3일째')
    await p.reply({ k: 'erpPull', pull: { ...first, i: 2, day: DAYS[1] } })
    line('12월 22일 (화) · 2 / 3일째')
    expect(text()).not.toContain('1 / 3일째')
  })

  it('AC-20004.7: 통계 로그인 이외의 실패는 도우미 번호 그대로 오류 카드에 보인다', async () => {
    const p = await open()
    await press('숫자 불러오기')
    await p.reply({ k: 'erpPull', pull })
    await p.reply({ k: 'error', about: 'erpNums', code: 'E-AUTO-UIS-READ' })
    const alert = screen.getByRole('alert').textContent
    expect(alert).toContain('받은 의사랑 엑셀을 읽지 못했어요')
    expect(alert).toContain('오류 번호 E-AUTO-UIS-READ')
    expect(text()).not.toMatch(/비트|병원 PC|청구 탭/)
  })
})

describe('두 로그인', () => {
  it('AC-20004.7: 의사랑 통계 로그인이 풀리면 ERP는 채울 때 확인한다고 한다', async () => {
    const p = await open()
    await press('숫자 불러오기')
    await p.reply({ k: 'error', about: 'erpNums', code: 'E-AUTO-UIS-LOGIN' })
    expect(title()).toBe('의사랑 PC에서 로그인이 필요해요')
    line('아직 아무 칸도 바꾸지 않았어요.')
    expect(screen.getByText('의사랑 통계').parentElement?.textContent).toBe('의사랑 통계로그인 필요')
    expect(screen.getByText('ERP').parentElement?.textContent).toBe('ERP채울 때 확인해요')
    expect(text()).not.toMatch(/로그인됨|비트|청구 탭/)
    line('의사랑 PC에서 의사랑 통계에 로그인한 뒤 [다시 하기]를 눌러 주세요. 비밀번호는 저장하지 않아요.')
    expect(button('다시 하기').disabled).toBe(false)
    await press('닫기')
    expect(title()).toBe(home)
    expect(p.client.approveErp).not.toHaveBeenCalled()
  })

  it('AC-20006.3: ERP만 로그인 필요일 때 다시 하기를 누르면 이미 받은 숫자가 나온다', async () => {
    const p = await shown()
    await press('ERP에 채우기')
    await press('채우고 저장')
    await p.reply({ k: 'erpEnd', end: login })
    expect(title()).toBe('의사랑 PC에서 로그인이 필요해요')
    line('아직 아무 칸도 바꾸지 않았어요.')
    expect(screen.getByText('의사랑 통계').parentElement?.textContent).toBe('의사랑 통계로그인됨')
    expect(screen.getByText('ERP').parentElement?.textContent).toBe('ERP로그인 필요')
    expect(text()).not.toMatch(/채울 때 확인해요|비트|청구 탭|병원 PC/)
    expect(button('닫기').disabled).toBe(false)
    await press('다시 하기')
    if (p.asks().length > 2) {
      expect(p.asks().slice(2)).toStrictEqual([{ k: 'erpNums', ...SPAN, kept: true }])
      await p.reply(numbers())
    }
    expect(title()).toBe('12월 24일 (목) 숫자예요')
    line(received)
    expect(p.client.approveErp).toHaveBeenCalledTimes(1)
  })
})

describe('숫자와 확인 창', () => {
  it('AC-20005.1 · AC-20005.2: 하루 쪽지의 네 숫자와 빈칸 까닭 셋, 받은 때와 직접 입력 안내를 보인다', async () => {
    const p = await shown()
    expect(title()).toBe('12월 24일 (목) 숫자예요')
    for (const tile of ['환자 합계96명', '신환8명', '외래 총매출6,284,700', '진료수납액4,070,000']) expect(text()).toContain(tile)
    expect(text()).toContain('90일초진의사랑에 없음')
    await press(/^진료 · 치료현황/)
    expect(text()).toContain('리푸스코드 안 고름')
    expect(text()).toContain('씨암못 읽음')
    line("'의사랑에 없음'은 의사랑 통계에 없는 칸이라 비워 둬요. ERP에서 직접 적어 주세요.")
    line(received)
    await press('다른 날 고르기')
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpDrop', id: pull.id })
    expect(title()).toBe(home)
  })

  it('AC-20005.1: 여러 날은 날마다 매출과 환자 수를 보이고 하루를 열어 볼 수 있다', async () => {
    await shown(true)
    expect(title()).toBe('3일을 채울 수 있어요')
    expect(button(/^12월 21일/).textContent).toBe('12월 21일 (월)7,118,400환자 112명')
    expect(button(/^12월 22일/).textContent).toBe('12월 22일 (화)6,655,900환자 101명')
    expect(button(/^12월 23일/).textContent).toBe('12월 23일 (수)5,902,100환자 93명')
    line('오른쪽은 외래 총매출이에요. 날을 누르면 숫자를 모두 볼 수 있어요.')
    line(received)
    await press(/^12월 22일/)
    expect(title()).toBe('12월 22일 (화) 숫자예요')
    expect(text()).toContain('외래 총매출6,655,900')
    await press('3일 모두 보기')
    expect(button('3일 ERP에 채우기').disabled).toBe(false)
  })

  it('AC-20005.4: 날짜 · 병원 · 칸 수와 세 안내 글을 확인하고 채우고 저장을 눌러야 보낸다', async () => {
    const p = await shown()
    const before = p.send.mock.calls.length
    await press('ERP에 채우기')
    const sheet = screen.getByRole('dialog', { name: 'ERP에 채우고 저장할까요?' })
    expect(sheet.textContent).toContain('날짜12월 24일 (목)')
    expect(sheet.textContent).toContain(`병원${HOSPITAL}`)
    expect(sheet.textContent).toContain('채울 칸4칸')
    expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'ERP에 이미 적어 둔 숫자는 지금 숫자로 바뀌어요.',
      'ERP에서 확정한 날은 건드리지 않아요.',
      '의사랑 PC에 ERP 창이 하나 열려요.',
    ])
    await press('취소')
    expect(screen.queryByRole('dialog')).toBeNull()
    await press('ERP에 채우기')
    expect(p.client.approveErp).not.toHaveBeenCalled()
    expect(p.send).toHaveBeenCalledTimes(before)
    await press('채우고 저장')
    expect(p.client.approveErp).toHaveBeenCalledTimes(1)
    expect(p.send).toHaveBeenCalledTimes(before + 1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(text()).not.toMatch(/비트|병원 PC/)
  })
})

describe('채우기와 결과', () => {
  it('AC-20006.2 · AC-20006.4: 의사랑 PC의 채우기 걸음과 안내를 보이고 그 채우기만 멈춘다', async () => {
    const p = await open(state({ run }))
    expect(title()).toBe('의사랑 PC가 채우고 있어요')
    expect(steps()).toEqual(['ERP 창 열기', '12월 24일 칸 채우기', '저장'])
    expect(current()).toBe('12월 24일 칸 채우기')
    line('폰은 꺼도 돼요. 의사랑 PC가 끝까지 채우고, 이 화면을 다시 열면 결과가 보여요.')
    await press('멈추기')
    expect(p.asks().at(-1)).toStrictEqual({ k: 'erpStop', id: run.id })
    expect(button('멈추는 중…').disabled).toBe(true)
  })

  it('AC-20006.2: 저장한 날과 채운 칸 · 빈칸 까닭 · 확정 안내가 나온다', async () => {
    await open(state({ end }))
    expect(title()).toBe('12월 24일 마감일지를 저장했어요')
    expect(text()).toContain('채운 칸48칸')
    expect(text()).toContain('비워 둔 칸83칸')
    line('비워 둔 칸은 의사랑에 없거나 코드 설정에서 고르지 않은 줄이에요. 담당자 · 지출 · 특이사항처럼 직접 적는 칸은 건드리지 않았어요.')
    line('확정은 하지 않았어요. ERP에서 보고 직접 해 주세요.')
    await press('다른 날 채우기')
    expect(title()).toBe(home)
  })

  it('AC-20006.2: 결과 모름은 의사랑 PC의 ERP 창을 확인하라는 오류 카드다', async () => {
    await open(state({ end: { ...end, report: null } }))
    const alert = screen.getByRole('alert').textContent
    expect(alert).toContain('오류 번호 E-PHONE-UIS-LOST')
    expect(alert).toContain('의사랑 PC의 ERP 창이 닫혔거나 답이 없어요. ERP에서 그날 마감일지를 열어 저장됐는지 확인해 주세요.')
    expect(text()).not.toMatch(/저장했어요|바꾸지 않았어요|비트 PC|청구 탭/)
  })
})
