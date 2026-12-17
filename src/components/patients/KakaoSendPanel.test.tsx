// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KakaoAnswer, KakaoHelper } from '@/components/kakao/useKakaoHelper'
import { errorInfo } from '@/lib/errors'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { recallSendRows, type SendSource } from '@/lib/patients/kakaoSend'
import { claimSend, KakaoStorageError, listDayPeople, listSends, report, sentToday } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoAsk, KakaoMsg, KakaoReplyOf, KakaoSendLine, KakaoSettings, KakaoTemplate } from '@/types/kakao'
import type { RecallRow } from '@/types/patients'
import type { KakaoSetup } from './KakaoPanel'
import { KakaoSendPanel, type KakaoSendPanelProps } from './KakaoSendPanel'

// 환자 탭 명단의 [카톡 보내기] 칸(spec kakao-fu-send REQ-15004 · 15005, 시안 docs/mockups/kakao-fu-send, TASK-4).
// 서버(차지하기 · 적기)와 도우미는 흉내이고 부른 차례를 한 줄(calls)로 남긴다. 이름 · 차트번호 · 전화는 모두 지어낸 것이다

vi.mock('@/lib/storage/kakao', async (load) => ({
  ...(await load<typeof import('@/lib/storage/kakao')>()),
  claimSend: vi.fn(),
  report: vi.fn(),
  listSends: vi.fn(),
  sentToday: vi.fn(),
  listDayPeople: vi.fn(),
}))

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/kakao-fu-send/index.html'), 'utf8')
const TODAY = '2026-12-15' // 화요일
const DAY = '2026-12-16'
const PC = 'a'.repeat(16)

const linked = (id: string, over: Partial<KakaoTemplate> = {}): KakaoTemplate => ({
  ...DEFAULT_TEMPLATES.find((one) => one.id === id)!,
  body: `안녕하세요 {환자명}님, {병원명}입니다.\n${id}\n▶ 예정일: {예약일시}`,
  solapiId: `KA01TP_${id}`,
  talk: { channelId: 'KA01PF1', title: null, sub: null, vars: { 환자명: '환자명', 병원명: '병원명', 예약일시: '예약일시' } },
  ...over,
})
const MINE: KakaoTemplate = { id: 'mine', name: '연골주사', body: '글', solapiId: null, talk: null, builtin: false, sort: 9 }
const TEMPLATES = [linked('fu'), linked('pre'), linked('inj'), MINE, DEFAULT_TEMPLATES.find(({ id }) => id === 'late')!]
const SETTINGS: KakaoSettings = {
  enabled: true,
  mode: 'me',
  preAt: '20:00',
  dayAt: '08:00',
  confirmDefault: true,
  dayLimit: 300,
  kindMap: {},
  pcTag: PC,
  seenAt: null,
  pausedDay: null,
  resumedDay: null,
  liveDay: TODAY,
  channelId: 'KA01PF1',
  channelName: '@가나',
}
// 칸은 방식을 보지 않는다(도구가 켠 의원에서만 그린다). 방식 글자는 정해 둔 파일에만 둔다(guardrails AC-11320.4)

const src = (name: string, chart: string, over: Partial<SendSource> = {}): SendSource => ({
  keys: [`k-${chart || name}`],
  name,
  chart,
  phone: chart ? `010-****-${chart.padStart(4, '0')}` : '',
  mobile: chart !== '',
  day: DAY,
  time: '',
  kind: 'F/U',
  note: '1주 뒤 재진',
  ...over,
})
const LIST = [src('박민서', '2204', { kind: '주사', note: '수요일 3차 주사' }), src('최유나', '3120'), src('이도윤', '587'), src('정민호', '76', { mobile: false })]

let calls: string[] = []
let nextId = 0
type PatientReply = KakaoReplyOf<'patient'>
const went: PatientReply = { do: 'patient', sent: true, arrived: true, type: 'ATA', code: null }
const refused = (code: string): PatientReply => ({ do: 'patient', sent: false, arrived: false, type: null, code })
/** 환자(차트번호)마다 도우미 답. 정하지 않으면 도착 */
let answers: Record<string, KakaoAnswer<Extract<KakaoAsk, { do: 'patient' }>> | Promise<never>> = {}
/** 비트의 이름(차트번호 → 이름). 구글 예약 명단만 묻는다 */
let bitNames: Record<string, string> = {}
const peopleOf = ({ charts }: Extract<KakaoAsk, { do: 'people' }>): KakaoAnswer<Extract<KakaoAsk, { do: 'people' }>> => ({
  ok: true,
  reply: { do: 'people', people: charts.map((chart) => ({ chart, name: bitNames[chart] ?? '', mask: '010-****-0000', kind: 'm' })), kept: [] },
})

const helper = (over: Partial<KakaoHelper> = {}): KakaoHelper => ({
  bit: true,
  talk: true,
  patient: true,
  link: { linked: true, pcTag: PC, sender: '0510000000', test: '010-****-9999', sentToday: 0 },
  phones: null,
  ask: vi.fn(async (ask: KakaoAsk) => {
    if (ask.do === 'patient') {
      calls.push(`ask ${ask.chart}`)
      return answers[ask.chart] ?? { ok: true, reply: went }
    }
    if (ask.do === 'lookup') return { ok: true, reply: { do: 'lookup', people: [{ chart: '9876', name: '이가상', mask: '010-****-0000', kind: 'm' }], kept: [] } }
    if (ask.do === 'token') return { ok: true, reply: { do: 'token', token: 'a'.repeat(24) } }
    if (ask.do === 'direct') return { ok: true, reply: { ...went, do: 'direct' } }
    if (ask.do === 'people') return peopleOf(ask)
    if (ask.do === 'talks') return { ok: true, reply: { do: 'talks', code: null, channels: [], templates: [{ id: 'KA01TP_x', name: '연골주사', state: 'wait', channelId: 'KA01PF1', content: '', title: null, sub: null }] } }
    return { ok: true, reply: { do: 'status', linked: true, pcTag: PC, sender: null, test: null, sentToday: 0 } }
  }) as unknown as KakaoHelper['ask'],
  look: () => {},
  ...over,
})
const msgOf = (id: string, chart: string, day: string, template: string): KakaoMsg => ({
  id,
  person: `c:${chart}`,
  chart,
  name: null,
  day,
  stage: 'send',
  start: null,
  kinds: null,
  template,
  dueAt: '2026-12-15T05:20:00Z',
  state: 'going',
  why: null,
  type: null,
  code: null,
  doneAt: null,
  apptId: null,
})
const sendLine = (chart: string, over: Partial<KakaoSendLine> = {}): KakaoSendLine => ({ chart, day: DAY, state: 'arrived', code: null, src: 'fu', doneAt: '2026-12-15T14:00:00+09:00', ...over })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-12-15T14:21:00+09:00'))
  calls = []
  nextId = 0
  answers = {}
  bitNames = Object.fromEntries(LIST.map(({ chart, name }) => [chart, name]))
  vi.mocked(listSends).mockReset().mockResolvedValue([])
  vi.mocked(sentToday).mockReset().mockResolvedValue(0)
  vi.mocked(listDayPeople).mockReset().mockResolvedValue({ appts: [], made: [] })
  vi.mocked(claimSend)
    .mockReset()
    .mockImplementation(async (_pc, _src, chart, day, template) => {
      calls.push(`claim ${chart}`)
      const own = TEMPLATES.find(({ id }) => id === template)!
      return { msg: msgOf(`id-${++nextId}`, chart, day, template), body: own.body, solapiId: own.solapiId, talk: own.talk }
    })
  vi.mocked(report)
    .mockReset()
    .mockImplementation(async (id, _pc, { sent, code }) => {
      calls.push(`report ${id} ${sent ? 'sent' : code}`)
      return true
    })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const setup = (over: Partial<KakaoSendPanelProps> = {}, kakao: Partial<KakaoSetup> = {}) => {
  const onSent = vi.fn()
  const own = helper()
  const props: KakaoSendPanelProps = {
    src: 'fu',
    list: LIST,
    day: DAY,
    onDay: vi.fn(),
    kakao: { settings: SETTINGS, templates: TEMPLATES, clinic: { name: '가나정형외과의원', tel: '0510000000' }, helper: own, ...kakao },
    onSent,
    ...over,
  }
  const view = render(<KakaoSendPanel {...props} />)
  return { onSent, own, props, ...view }
}
const flush = () =>
  act(async () => {
    for (let at = 0; at < 8; at += 1) await Promise.resolve()
  })
const region = () => screen.getByRole('region', { name: '카톡 보내기' })
const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
const check = (...names: string[]) => names.forEach((name) => fireEvent.click(box(`${name} 고르기`)))
const mainButton = () => within(region()).getByRole('button', { name: /카톡 보내기$|체크해 주세요$|보내는 중/ })
const dialog = () => screen.queryByRole('dialog', { name: '카톡 보내기 확인' })
/** 확인 창의 [n명에게 보내기]까지 누른다 */
const confirm = async () => {
  fireEvent.click(mainButton())
  fireEvent.click(within(dialog()!).getByRole('button', { name: /명에게 보내기$/ }))
  await flush()
}
const settled = () => waitFor(() => expect(within(region()).queryByRole('status', { name: '보낸 결과' })).toBeTruthy())
const result = () => within(region()).getByRole('status', { name: '보낸 결과' }).textContent
const alert = () => within(region()).queryByRole('alert')?.textContent ?? null
const rowText = (name: string) => box(`${name} 고르기`).closest('tr')!.textContent!
const what = (code: ErrorCode) => errorInfo(code).what

describe('AC-15004.2 칸을 열면', () => {
  it('AC-15004.2 아무도 체크되어 있지 않고 칩 · 날 · 안내 · 표 머리 · 단추가 시안 글이며 처음 문구는 진료 예정일이다', async () => {
    setup()
    await flush()
    expect(screen.getAllByRole('checkbox').map((one) => (one as HTMLInputElement).checked)).toEqual([false, false, false, false, false])
    const text = region().textContent!
    for (const part of ['환자에게 진짜로 가요', '누르면 바로 나가요. 밤 9시부터 아침 8시까지는 보내지 않아요.', '오실 날 12월 16일 (수)', '바꾸기']) expect(text).toContain(part)
    for (const part of ['환자에게 진짜로 가요', '누르면 바로 나가요. 밤 9시부터 아침 8시까지는 보내지 않아요.', '같은 날짜로는 어느 명단에서든 한 분께 한 번만 가요.']) expect(MOCKUP).toContain(part)
    expect(screen.getAllByRole('columnheader').map((one) => one.textContent)).toEqual(['', '받는 분', '휴대폰', '구분', '문구', '원장님이 쓴 말'])
    expect(screen.getByRole('button', { name: '문구 고르기' }).textContent).toBe('진료 예정일 안내')
    expect(mainButton().textContent).toBe('보낼 분을 체크해 주세요')
    expect(mainButton().getAttribute('aria-disabled')).toBe('true')
    expect(text).toContain('같은 날짜로는 어느 명단에서든 한 분께 한 번만 가요. 오늘 0명 보냄 · 첫날이라 5명까지')
    expect(text).not.toContain('시험')
    expect(calls).toEqual([])
  })

  it('AC-15004.2 맨 위 칸은 보낼 수 있는 분만 모두 고르고 다시 누르면 모두 뺀다', async () => {
    setup()
    await flush()
    fireEvent.click(box('모두 고르기'))
    expect(mainButton().textContent).toBe('3명에게 카톡 보내기')
    expect(box('정민호 고르기').checked).toBe(false)
    fireEvent.click(box('모두 고르기'))
    expect(mainButton().textContent).toBe('보낼 분을 체크해 주세요')
  })

  it('AC-15004.2 정기 주사는 날을 바꾸는 칸이 없고, 날을 바꾸면 도구에 알리며 지난 날은 받지 않는다', async () => {
    const first = setup()
    await flush()
    fireEvent.click(screen.getByRole('button', { name: '바꾸기' }))
    const input = screen.getByLabelText('오실 날')
    fireEvent.change(input, { target: { value: '2026-12-14' } })
    fireEvent.change(input, { target: { value: '0002-12-18' } })
    expect(first.props.onDay).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '2026-12-18' } })
    expect(first.props.onDay).toHaveBeenCalledExactlyOnceWith('2026-12-18')
    cleanup()
    setup({ src: 'recall', list: [], day: null, onDay: undefined })
    await flush()
    expect(screen.queryByRole('button', { name: '바꾸기' })).toBeNull()
    expect(screen.getByRole('button', { name: '문구 고르기' }).textContent).toBe('주사 예정일 안내')
  })

  it('AC-15004.2 날이 바뀌면 체크가 모두 풀리고 그날 보낸 줄을 다시 읽는다', async () => {
    const t = setup()
    await flush()
    check('박민서')
    t.rerender(<KakaoSendPanel {...t.props} day="2026-12-17" list={LIST.map((row) => ({ ...row, day: '2026-12-17' }))} />)
    await flush()
    expect(vi.mocked(listSends).mock.calls).toEqual([[[DAY]], [['2026-12-17']]])
    t.rerender(<KakaoSendPanel {...t.props} />)
    await flush()
    expect(mainButton().textContent).toBe('보낼 분을 체크해 주세요')
  })

  it('AC-15004.2 보낸 줄을 못 읽으면 표 대신 오류 줄과 [다시 불러오기]다', async () => {
    vi.mocked(listSends).mockRejectedValueOnce(new KakaoStorageError('offline'))
    setup()
    await flush()
    expect(region().textContent).toContain('E-KAKAO-READ')
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await flush()
    expect(screen.getByRole('table')).toBeTruthy()
  })
})

describe('AC-15004.1 보낼 수 없는 PC', () => {
  it('AC-15004.1 안 이어짐 · 낮은 도우미 · 열쇠 없는 PC는 까닭만 보이고 보내는 단추가 없다', async () => {
    const draw = async (own: KakaoHelper | undefined) => {
      cleanup()
      setup({}, { helper: own })
      await flush()
      expect(screen.queryByRole('button', { name: /체크해 주세요$/ })).toBeNull()
      return region().textContent
    }
    expect(await draw(undefined)).toContain('비트 PC에서 보낼 수 있어요.')
    expect(await draw(helper({ patient: false }))).toContain('도우미 0.25.0 이상이면 쓸 수 있어요.')
    expect(await draw(helper({ link: { linked: true, pcTag: 'b'.repeat(16), sender: null, test: null, sentToday: 0 } }))).toContain('열쇠를 넣은 PC에서만 보낼 수 있어요.')
    expect(await draw(helper({ link: { linked: false, pcTag: null, sender: null, test: null, sentToday: 0 } }))).toContain('열쇠를 넣은 PC에서만 보낼 수 있어요.')
  })
})

describe('AC-15004.3 문구 고르기', () => {
  it('AC-15004.3 문구가 모두 보이고 이은 것만 고를 수 있으며 나머지는 까닭이 보인다(심사 중은 솔라피에 물어 안다)', async () => {
    setup()
    await flush()
    const opener = screen.getByRole('button', { name: '문구 고르기' })
    fireEvent.click(opener)
    await flush()
    const options = screen.getAllByRole('option')
    expect(options.map((one) => one.textContent)).toEqual([
      '진료 예정일 안내통과',
      '예약 전날 안내통과',
      '주사 예정일 안내통과',
      '연골주사심사 중',
      '지난 예정일 안내솔라피 문구를 잇지 않았어요',
    ])
    expect(options.map((one) => one.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false', 'false'])
    fireEvent.click(options[3]!)
    expect(opener.textContent).toBe('진료 예정일 안내')
    fireEvent.click(options[2]!)
    expect(opener.textContent).toBe('주사 예정일 안내')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(rowText('박민서')).toContain('주사 예정일')
    expect(rowText('박민서')).not.toContain('주사 예정일 안내')
  })

  it('AC-15004.3 처음 문구가 이어지지 않았으면 까닭을 보이고 보내지 못한다', async () => {
    setup({}, { templates: [DEFAULT_TEMPLATES.find(({ id }) => id === 'fu')!, linked('inj')] })
    await flush()
    check('박민서')
    expect(mainButton().getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(mainButton())
    expect(dialog()).toBeNull()
    expect(region().textContent).toContain('솔라피 문구를 잇지 않았어요')
  })
})

describe('AC-15004.4 보낼 수 없는 분', () => {
  it('AC-15004.4 체크할 수 없고 문구 칸에 까닭 칩이 보인다: 휴대폰 아님 · 예약 있음 · 이미 보냄', async () => {
    vi.mocked(listSends).mockResolvedValue([sendLine('3120', { src: 'recall' })])
    vi.mocked(listDayPeople).mockResolvedValue({ appts: ['587'], made: [] })
    setup()
    await flush()
    expect(['박민서', '최유나', '이도윤', '정민호'].map((name) => box(`${name} 고르기`).disabled)).toEqual([false, true, true, true])
    expect(rowText('최유나')).toContain('오늘 정기 주사 명단에서 보냄')
    expect(rowText('이도윤')).toContain('구글 예약 명단에 있어요')
    expect(rowText('정민호')).toContain('휴대폰이 아니에요')
    expect(rowText('박민서')).toContain('차트 2204')
  })

  it('AC-15004.4 예약이 있는지는 F/U만 미리 읽는다(예약 명단은 예약이 있는 분들이다)', async () => {
    setup({ src: 'res' })
    await flush()
    expect(listDayPeople).not.toHaveBeenCalled()
  })
})

describe('AC-15004.5 미리 보기', () => {
  it('AC-15004.5 줄을 누르면 솔라피에서 통과한 글에 그분 값이 채워져 보인다', async () => {
    setup()
    await flush()
    expect(region().textContent).toContain('박민서님께 갈 카톡')
    fireEvent.click(screen.getByText('이도윤'))
    const text = region().textContent!
    expect(text).toContain('이도윤님께 갈 카톡')
    expect(text).toContain('솔라피에서 통과한 글')
    expect(text).toContain('안녕하세요 이도윤님, 가나정형외과의원입니다.')
    expect(text).toContain('▶ 예정일: 12월 16일 (수)')
    expect(box('이도윤 고르기').checked).toBe(false)
  })
})

describe('AC-15005.1 확인 창', () => {
  it('AC-15005.1 단추를 누르면 받는 분 · 문구 · 요금 · 겹침 경고가 뜨고, 아직 아무것도 부르지 않는다', async () => {
    setup()
    await flush()
    check('박민서', '최유나')
    fireEvent.click(mainButton())
    const text = dialog()!.textContent!
    for (const part of [
      '2명에게 진짜 카톡을 보낼까요?',
      '박민서, 최유나',
      '진료 예정일 안내 · 오실 날 12월 16일 (수)',
      '약 26원 (한 통 13원, 부가세 별도)',
      '보낸 카톡은 되돌릴 수 없어요. 이분들을 리비짓 캘린더에도 올렸다면 리비짓 카톡까지 두 번 받아요.',
    ])
      expect(text).toContain(part)
    await flush()
    expect(calls).toEqual([])
    expect(claimSend).not.toHaveBeenCalled()
  })

  it('AC-15005.1 [취소] · Esc로 닫으면 아무것도 나가지 않고, 초점은 되돌릴 수 있는 [취소]에서 시작해 창 안에서 돈다', async () => {
    setup()
    await flush()
    check('박민서')
    mainButton().focus()
    fireEvent.click(mainButton())
    const cancel = within(dialog()!).getByRole('button', { name: '취소' })
    const send = within(dialog()!).getByRole('button', { name: '1명에게 보내기' })
    expect(document.activeElement).toBe(cancel)
    send.focus()
    fireEvent.keyDown(send, { key: 'Tab' })
    expect(document.activeElement).toBe(cancel)
    // 누르고 있는 Enter의 자동 반복은 단추를 누르지 않는다
    expect(fireEvent.keyDown(send, { key: 'Enter', repeat: true })).toBe(false)
    fireEvent.click(cancel)
    expect(dialog()).toBeNull()
    expect(document.activeElement).toBe(mainButton())
    fireEvent.click(mainButton())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(dialog()).toBeNull()
    await flush()
    expect(calls).toEqual([])
  })

  it('AC-15005.1 [n명에게 보내기]를 두 번 눌러도 한 번만 돈다', async () => {
    setup()
    await flush()
    check('박민서')
    fireEvent.click(mainButton())
    const send = within(dialog()!).getByRole('button', { name: '1명에게 보내기' })
    act(() => {
      send.click()
      send.click()
    })
    await flush()
    await settled()
    expect(calls).toEqual(['claim 2204', 'ask 2204', 'report id-1 sent'])
    // 둘째 누름은 아무 일도 하지 않는다: 보낸 기록도 처음과 다 보낸 뒤, 두 번만 읽는다
    expect(listSends).toHaveBeenCalledTimes(2)
  })
})

describe('AC-15005.2 한 분씩 차례로', () => {
  it('AC-15005.2 차지 → 도우미 → 적기가 끝나야 다음 분이고, 서버와 도우미에 이름 · 전화를 주지 않는다', async () => {
    const t = setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(calls).toEqual(['claim 2204', 'ask 2204', 'report id-1 sent', 'claim 3120', 'ask 3120', 'report id-2 sent'])
    expect(vi.mocked(claimSend).mock.calls).toEqual([
      [PC, 'fu', '2204', DAY, 'fu'],
      [PC, 'fu', '3120', DAY, 'fu'],
    ])
    const asked = vi.mocked(t.own.ask).mock.calls.map(([ask]) => ask).filter((ask) => ask.do === 'patient')
    expect(asked[0]).toEqual({
      do: 'patient',
      id: 'id-1',
      chart: '2204',
      channel: 'KA01PF1',
      template: 'KA01TP_fu',
      vars: [
        ['환자명', '{환자명}'],
        ['병원명', '가나정형외과의원'],
        ['예약일시', '12월 16일 (수)'],
      ],
    })
    const out = JSON.stringify([vi.mocked(claimSend).mock.calls, asked, vi.mocked(report).mock.calls])
    for (const secret of ['박민서', '최유나', '010-', '재진', '3차 주사']) expect(out).not.toContain(secret)
  })

  it('AC-15005.2 보내는 중에는 `보내는 중… 1/2`이고 체크 · 문구 · 날 · 단추가 잠긴다', async () => {
    let finish: (value: never) => void = () => {}
    answers = { '2204': new Promise((resolve) => (finish = resolve)) }
    setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    expect(mainButton().textContent).toBe('보내는 중… 1/2')
    expect(mainButton().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getAllByRole('checkbox').every((one) => (one as HTMLInputElement).disabled)).toBe(true)
    for (const name of ['문구 고르기', '바꾸기']) {
      expect(screen.getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(screen.getByRole('button', { name }))
    }
    expect(screen.queryByRole('listbox')).toBeNull()
    fireEvent.click(mainButton())
    expect(dialog()).toBeNull()
    expect(calls).toEqual(['claim 2204', 'ask 2204'])
    finish({ ok: true, reply: went } as never)
    await settled()
    expect(calls).toHaveLength(6)
  })

  it('AC-15005.2 again · appt · NOTALK · PHONE은 넘어가고 다음 분을 보낸다', async () => {
    const people = ['1', '2', '3', '4', '5'].map((chart) => src(`분${chart}`, chart))
    const usual = vi.mocked(claimSend).getMockImplementation()!
    vi.mocked(claimSend).mockImplementation(async (...args) => {
      if (args[2] === '1') return { why: 'again' }
      if (args[2] === '2') return { why: 'appt' }
      return usual(...args)
    })
    answers = { '3': { ok: true, reply: refused('E-KAKAO-NOTALK') }, '4': { ok: true, reply: refused('E-KAKAO-PHONE') } }
    const t = setup({ list: people })
    await flush()
    fireEvent.click(box('모두 고르기'))
    await confirm()
    await settled()
    expect(calls).toEqual(['claim 3', 'ask 3', 'report id-1 E-KAKAO-NOTALK', 'claim 4', 'ask 4', 'report id-2 E-KAKAO-PHONE', 'claim 5', 'ask 5', 'report id-3 sent'])
    expect(result()).toBe(
      '1명에게 보냈어요. 명단의 ‘연락함’도 저절로 표시했어요. 1명은 카톡을 안 쓰는 번호라 못 보냈어요. 그분은 [명단 복사]로 문자를 보내 주세요. 1명은 비트에서 휴대폰 번호를 찾지 못해 못 보냈어요. 2명은 이미 보냈거나 예약이 있어 보내지 않았어요.',
    )
    expect(alert()).toBeNull()
    expect(t.onSent.mock.calls).toEqual([[['k-5']]])
    expect(rowText('분2')).toContain('구글 예약 명단에 있어요')
    expect(rowText('분3')).toContain('못 보냄 · 카톡을 안 쓰는 번호예요')
  })

  it.each([
    ['night', 'E-KAKAO-NIGHT'],
    ['limit', 'E-KAKAO-DAYMAX'],
  ] as const)('AC-15005.2 차지할 때 %s면 멈추고 %s를 보인다', async (why, code) => {
    vi.mocked(claimSend).mockResolvedValue({ why })
    setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(claimSend).toHaveBeenCalledTimes(1)
    expect(report).not.toHaveBeenCalled()
    expect(alert()).toContain(what(code))
    expect(result()).toBe('보낸 분이 없어요. 남은 2명은 보내지 않았어요.')
  })

  it('AC-15005.2 방식이 꺼졌거나 보내는 PC가 바뀌었으면(off) 멈추고 설정을 보라고 한다', async () => {
    vi.mocked(claimSend).mockResolvedValue({ why: 'off' })
    setup()
    await flush()
    check('박민서')
    await confirm()
    await settled()
    expect(alert()).toContain('카톡알림 › 설정')
    expect(calls).toEqual([])
  })

  it.each(['E-KAKAO-MONEY', 'E-KAKAO-KEY', 'E-KAKAO-TEMPLATE', 'E-KAKAO-FAILED'] as const)('AC-15005.2 도우미가 %s로 거절하면 그 번호로 적고 멈춘다', async (code) => {
    answers = { '2204': { ok: true, reply: refused(code) } }
    const t = setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(calls).toEqual(['claim 2204', 'ask 2204', `report id-1 ${code}`])
    expect(alert()).toContain(code)
    expect(result()).toBe('보낸 분이 없어요. 남은 1명은 보내지 않았어요.')
    expect(t.onSent).not.toHaveBeenCalled()
  })

  it('AC-15005.2 도우미 하루 한도(E-KAKAO-LIMIT)는 시험 10건 글이 아니라 오늘 보낼 수 있는 수 글이다', async () => {
    answers = { '2204': { ok: true, reply: refused('E-KAKAO-LIMIT') } }
    setup()
    await flush()
    check('박민서')
    await confirm()
    await settled()
    expect(alert()).toContain(what('E-KAKAO-DAYMAX'))
  })

  it.each([
    ['통로가 끊김', { ok: false, code: 'E-BRIDGE-DISCONNECTED' }],
    ['시간이 넘음', { ok: false, code: 'E-HELPER-TIMEOUT' }],
    ['답 모양이 틀림', { ok: false, code: 'E-BRIDGE-BAD-REPLY' }],
    ['Worker가 멈춤', { ok: false, code: 'E-ANALYZE-FAILED' }],
    ['솔라피 연결이 끊김', { ok: true, reply: refused('E-KAKAO-NET') }],
    ['이 줄을 이미 부른 적 있음', { ok: true, reply: refused('E-KAKAO-AGAIN') }],
    ['안 갔다면서 까닭이 없음', { ok: true, reply: { ...went, sent: false, arrived: false, type: null } }],
  ] as const)('AC-15005.2 %s: E-KAKAO-NET으로 적고 멈추며, 다시 보내지 않고 표시도 하지 않는다', async (_name, answer) => {
    answers = { '2204': answer }
    const t = setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(calls).toEqual(['claim 2204', 'ask 2204', 'report id-1 E-KAKAO-NET'])
    expect(vi.mocked(report).mock.calls[0]).toEqual(['id-1', PC, { sent: false, arrived: false, type: null, code: 'E-KAKAO-NET' }])
    expect(alert()).toContain('E-KAKAO-NET')
    expect(t.onSent).not.toHaveBeenCalled()
    expect(rowText('박민서')).toContain('보냈는지 확인이 안 돼요')
    expect(box('박민서 고르기').disabled).toBe(true)
  })

  it('AC-15005.2 도우미가 끝내 답하지 않으면 기다리다 E-KAKAO-NET으로 적고 멈춘다', async () => {
    vi.useRealTimers()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T14:21:00+09:00'))
    answers = { '2204': new Promise<never>(() => {}) }
    setup()
    await flush()
    check('박민서')
    await confirm()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180_000)
    })
    expect(calls).toEqual(['claim 2204', 'ask 2204', 'report id-1 E-KAKAO-NET'])
    expect(alert()).toContain('E-KAKAO-NET')
  })

  it.each(['E-BIT-DB-LOGIN', 'E-STORE-FAILED'])('AC-15005.2 비트가 안 열리거나 저장이 안 되면(%s) 안 나간 것이라 그 번호로 적고 멈춘다 — 다시 고를 수 있다', async (code) => {
    answers = { '2204': { ok: false, code } }
    setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(calls).toEqual(['claim 2204', 'ask 2204', `report id-1 ${code}`])
    expect(box('박민서 고르기').disabled).toBe(false)
  })

  it('AC-15005.2 차지하기가 실패하면 도우미를 부르지 않고 멈춘다', async () => {
    vi.mocked(claimSend).mockRejectedValue(new KakaoStorageError('offline'))
    const t = setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(claimSend).toHaveBeenCalledTimes(1)
    expect(vi.mocked(t.own.ask).mock.calls.some(([ask]) => ask.do === 'patient')).toBe(false)
    expect(alert()).toContain('E-KAKAO-SAVE')
  })

  it.each([
    ['던짐', () => vi.mocked(report).mockRejectedValue(new KakaoStorageError('offline'))],
    ['거짓', () => vi.mocked(report).mockResolvedValue(false)],
  ])('AC-15005.2 적기가 실패하면(%s) 다시 보내지 않고 멈추지만, 간 분의 표시는 남긴다', async (_name, fail) => {
    fail()
    const t = setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(calls).toEqual(['claim 2204', 'ask 2204'])
    expect(report).toHaveBeenCalledTimes(1)
    expect(alert()).toContain('E-KAKAO-SAVE')
    expect(t.onSent.mock.calls).toEqual([[['k-2204']]])
    expect(result()).toBe('1명에게 보냈어요. 명단의 ‘연락함’도 저절로 표시했어요. 남은 1명은 보내지 않았어요.')
  })

  it('AC-15005.2 확인한 글과 다른 글로 바뀌었으면 보내지 않고 멈춘다', async () => {
    const usual = vi.mocked(claimSend).getMockImplementation()!
    vi.mocked(claimSend).mockImplementation(async (...args) => ({ ...(await usual(...args)), body: '다른 글' }))
    setup()
    await flush()
    check('박민서')
    await confirm()
    await settled()
    expect(calls).toEqual(['claim 2204', 'report id-1 E-KAKAO-TEMPLATE'])
    expect(alert()).toContain('E-KAKAO-TEMPLATE')
  })

  it('AC-15005.2 화면을 떠나면 하던 분까지만 적고 다음 분은 차지하지 않는다', async () => {
    let finish: (value: never) => void = () => {}
    answers = { '2204': new Promise((resolve) => (finish = resolve)) }
    const t = setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    t.unmount()
    finish({ ok: true, reply: went } as never)
    await flush()
    expect(calls).toEqual(['claim 2204', 'ask 2204', 'report id-1 sent'])
    expect(t.onSent.mock.calls).toEqual([[['k-2204']]])
  })

  it('AC-15005.2 첫 차지 전에 도우미와의 연결이 끊겼으면 차지하지 않고 멈춘다', async () => {
    const t = setup()
    await flush()
    check('박민서')
    fireEvent.click(mainButton())
    t.rerender(<KakaoSendPanel {...t.props} kakao={{ ...t.props.kakao, helper: helper({ bit: false, patient: false, link: null }) }} />)
    const send = within(dialog()!).getByRole('button', { name: '1명에게 보내기' })
    fireEvent.click(send)
    await flush()
    expect(calls).toEqual([])
  })
})

describe('AC-15005.3 결과', () => {
  it('AC-15005.3 간 분만 표시하고, 줄에는 보낸 때가 보이며 다시 체크할 수 없다. 오늘 보낸 수도 는다', async () => {
    answers = { '3120': { ok: true, reply: refused('E-KAKAO-NOTALK') } }
    vi.mocked(sentToday).mockResolvedValueOnce(0).mockResolvedValue(1)
    const t = setup()
    await flush()
    check('박민서', '최유나')
    await confirm()
    await settled()
    expect(result()).toBe('1명에게 보냈어요. 명단의 ‘연락함’도 저절로 표시했어요. 1명은 카톡을 안 쓰는 번호라 못 보냈어요. 그분은 [명단 복사]로 문자를 보내 주세요.')
    expect(t.onSent.mock.calls).toEqual([[['k-2204']]])
    expect(rowText('박민서')).toContain('12월 15일 14:21 보냄')
    expect(['박민서', '최유나'].map((name) => [box(`${name} 고르기`).disabled, box(`${name} 고르기`).checked])).toEqual([
      [true, false],
      [true, false],
    ])
    expect(region().textContent).toContain('오늘 1명 보냄')
    expect(mainButton().textContent).toBe('보낼 분을 체크해 주세요')
    // 다른 분을 고르면 지난 결과는 지운다
    check('이도윤')
    expect(within(region()).queryByRole('status', { name: '보낸 결과' })).toBeNull()
  })

  it('AC-15005.3 도착을 못 확인한 보냄(sent)도 간 것이다', async () => {
    answers = { '2204': { ok: true, reply: { ...went, arrived: false } } }
    const t = setup()
    await flush()
    check('박민서')
    await confirm()
    await settled()
    expect(vi.mocked(report).mock.calls[0]![2]).toEqual({ sent: true, arrived: false, type: 'ATA', code: null })
    expect(t.onSent).toHaveBeenCalledTimes(1)
  })

  it('AC-15005.3 표시를 저장할 수 없는 때(marks 거짓)와 구글 예약은 표시 글이 없다', async () => {
    setup({ marks: false })
    await flush()
    check('박민서')
    await confirm()
    await settled()
    expect(result()).toBe('1명에게 보냈어요.')
    cleanup()
    setup({ src: 'gcal', onSent: undefined })
    await flush()
    check('박민서')
    await confirm()
    await settled()
    expect(result()).toBe('1명에게 보냈어요.')
    expect(vi.mocked(claimSend).mock.calls.at(-1)).toEqual([PC, 'gcal', '2204', DAY, 'pre'])
  })
})

describe('AC-15004.6 구글 예약 명단의 이름', () => {
  const asksOf = (own: KakaoHelper, what: KakaoAsk['do']) => vi.mocked(own.ask).mock.calls.map(([ask]) => ask).filter((ask) => ask.do === what)
  const google = (over: Partial<KakaoSendPanelProps> = {}, kakao: Partial<KakaoSetup> = {}) => setup({ src: 'gcal', onSent: undefined, ...over }, kakao)
  const row = (name: string) => [box(`${name} 고르기`).disabled, rowText(name)] as const

  it('AC-15004.6 칸을 열면 비트 이름을 묻고, 다르거나 비트에 없는 분은 까닭이 보이고 고를 수 없다', async () => {
    bitNames = { 2204: '박 민서', 3120: '딴사람' }
    const { own } = google()
    await flush()
    expect(asksOf(own, 'people')).toEqual([{ do: 'people', charts: ['2204', '3120', '587', '76'], appts: [] }])
    expect(row('박민서')[0]).toBe(false)
    expect(row('최유나')).toEqual([true, expect.stringContaining('비트 이름과 달라요')])
    expect(row('이도윤')).toEqual([true, expect.stringContaining('비트 이름을 확인하지 못했어요')])
    expect(document.body.textContent).not.toContain('딴사람')
  })

  it('AC-15004.6 답이 오기 전 · 못 받았을 때는 모두 막는다. 다른 세 명단은 묻지 않는다', async () => {
    for (const answer of [new Promise<never>(() => {}), Promise.resolve({ ok: false as const, code: 'E-BIT-READ-FAILED' })]) {
      const own = helper()
      const usual = vi.mocked(own.ask).getMockImplementation()!
      vi.mocked(own.ask).mockImplementation(((ask: KakaoAsk) => (ask.do === 'people' ? answer : usual(ask))) as never)
      google({}, { helper: own })
      await flush()
      expect(row('박민서')).toEqual([true, expect.stringContaining('비트 이름을 확인하지 못했어요')])
      cleanup()
    }
    for (const src of ['fu', 'res', 'recall'] as const) {
      const { own } = setup({ src })
      await flush()
      expect(asksOf(own, 'people')).toEqual([])
      expect(row('박민서')[0]).toBe(false)
      cleanup()
    }
  })

  it('AC-15004.6 100명씩 나눠 묻고, 도우미가 거절할 차트번호 · 없는 차트번호는 묻지 않는다', async () => {
    const many = Array.from({ length: 130 }, (_, at) => src(`환자${at}`, String(1000 + at)))
    const { own } = google({ list: [...many, src('신환', ''), src('글자', 'c-1')] })
    await flush()
    expect(asksOf(own, 'people').map((ask) => (ask.do === 'people' ? [ask.charts.length, ask.charts[0]] : null))).toEqual([[100, '1000'], [30, '1100']])
  })

  it('AC-15004.6 확인 창을 연 뒤 비트 이름이 달라졌으면 차지하지 않고 다음 분을 보낸다', async () => {
    const { own } = google()
    await flush()
    check('박민서', '최유나')
    fireEvent.click(mainButton())
    bitNames['2204'] = '딴사람'
    fireEvent.click(within(dialog()!).getByRole('button', { name: /명에게 보내기$/ }))
    await flush()
    await settled()
    expect(calls).toEqual(['claim 3120', 'ask 3120', 'report id-1 sent'])
    expect(result()).toBe('1명에게 보냈어요. 남은 1명은 보내지 않았어요.')
    expect(row('박민서')).toEqual([true, expect.stringContaining('비트 이름과 달라요')])
    // 보내기 바로 전에 한 분씩 다시 묻고, 이름은 서버 · 환자 보내기 물음에 없다
    expect(asksOf(own, 'people').slice(1)).toEqual([{ do: 'people', charts: ['2204'], appts: [] }, { do: 'people', charts: ['3120'], appts: [] }])
    const given = JSON.stringify([vi.mocked(claimSend).mock.calls, vi.mocked(report).mock.calls, asksOf(own, 'patient')])
    for (const name of ['박민서', '최유나', '딴사람']) expect(given).not.toContain(name)
  })

  it('AC-15004.6 보내는 중에 예약의 이름이나 차트번호가 바뀌거나 예약이 없어지면 그분께는 보내지 않는다', async () => {
    for (const changed of [[LIST[0]!, { ...LIST[1]!, name: '딴사람' }], [LIST[0]!, { ...LIST[1]!, chart: '3121' }], [LIST[0]!]]) {
      calls = []
      let finish = () => {}
      answers = { 2204: new Promise((resolve) => (finish = () => resolve({ ok: true, reply: went } as never))) }
      const { props, rerender } = google()
      await flush()
      check('박민서', '최유나')
      await confirm()
      rerender(<KakaoSendPanel {...props} list={changed} />)
      finish()
      await flush()
      await settled()
      expect(calls.filter((call) => !call.startsWith('report'))).toEqual(['claim 2204', 'ask 2204'])
      expect(result()).toBe('1명에게 보냈어요. 남은 1명은 보내지 않았어요.')
      cleanup()
    }
  })

  it('AC-15004.6 보낼 때 비트 이름을 못 물으면 차지하지 않고 멈추며, 그 사이 화면을 떠나도 차지하지 않는다', async () => {
    const { own } = google()
    await flush()
    check('박민서', '최유나')
    const usual = vi.mocked(own.ask).getMockImplementation()!
    vi.mocked(own.ask).mockImplementation((async (ask: KakaoAsk) => (ask.do === 'people' ? { ok: false, code: 'E-BIT-READ-FAILED' } : usual(ask))) as never)
    await confirm()
    await settled()
    expect(calls).toEqual([])
    expect(alert()).toContain(what('E-BIT-READ-FAILED'))
    expect(result()).toBe('보낸 분이 없어요. 남은 2명은 보내지 않았어요.')

    let finish = () => {}
    vi.mocked(own.ask).mockImplementation(((ask: KakaoAsk) => (ask.do === 'people' ? new Promise((resolve) => (finish = () => resolve(peopleOf(ask)))) : usual(ask))) as never)
    check('박민서')
    await confirm()
    cleanup()
    finish()
    await flush()
    expect(calls).toEqual([])
  })
})

describe('AC-15005.1 정기 주사', () => {
  const rc = (name: string, chart: string, due: string): RecallRow => ({
    key: `r|vitd|${chart}|${due}`,
    ruleId: 'vitd',
    label: '비타민D',
    months: 3,
    chart,
    name,
    phone: `010-0000-${chart.padStart(4, '0')}`,
    last: '2026-09-16',
    due,
    status: '1일 남음',
    evidence: '',
    contacted: false,
  })

  it('AC-15005.1 저마다 자기 다음 예정일로 차지하고, 지난 분은 지난 예정일 안내를 골라야 보낸다', async () => {
    const list = recallSendRows([rc('하은결', '2090', DAY), rc('오지환', '1290', '2026-12-17'), rc('서하윤', '1507', '2026-11-12')])
    const t = setup({ src: 'recall', list, day: null, onDay: undefined }, { templates: [linked('inj'), linked('late')] })
    await flush()
    expect(vi.mocked(listSends).mock.calls).toEqual([[['2026-11-12', DAY, '2026-12-17']]])
    expect(box('서하윤 고르기').disabled).toBe(true)
    check('하은결', '오지환')
    fireEvent.click(mainButton())
    expect(dialog()!.textContent).toContain('주사 예정일 안내 · 저마다 자기 다음 예정일')
    fireEvent.click(within(dialog()!).getByRole('button', { name: '2명에게 보내기' }))
    await flush()
    await settled()
    expect(vi.mocked(claimSend).mock.calls.map((args) => args.slice(1))).toEqual([
      ['recall', '2090', DAY, 'inj'],
      ['recall', '1290', '2026-12-17', 'inj'],
    ])
    expect(t.onSent.mock.calls.flat(2)).toEqual(['r|vitd|2090|2026-12-16', 'r|vitd|1290|2026-12-17'])
    fireEvent.click(screen.getByRole('button', { name: '문구 고르기' }))
    fireEvent.click(screen.getByRole('option', { name: /^지난 예정일 안내/ }))
    expect(box('서하윤 고르기').disabled).toBe(false)
  })
})

it('명단 밖 차트번호는 비트에서 다시 확인하고 확인창에서만 발송한다', async () => {
  bitNames['4433'] = '이가상'
  const { onSent } = setup({list: []})
  await flush()
  fireEvent.click(screen.getByText('+ 받는 분 직접 추가'))
  await flush()
  fireEvent.change(screen.getByLabelText('이름 또는 차트번호'), {target: {value: '4433'}})
  fireEvent.click(screen.getByText('환자 검색'))
  await flush()
  fireEvent.click(screen.getByText('추가'))
  check('이가상')
  expect(claimSend).not.toHaveBeenCalled()
  await confirm()
  expect(calls).toContain('ask 4433')
  expect(onSent).not.toHaveBeenCalled()
})

it('이름 검색과 직접 입력은 기존 명단과 분리하고 서버에는 번호를 보내지 않는다', async () => {
  const own = helper({ direct: true })
  setup({}, {helper: own})
  await flush()
  fireEvent.click(screen.getByText('+ 받는 분 직접 추가'))
  await flush()
  fireEvent.change(screen.getByLabelText('이름 또는 차트번호'), {target: {value: '이가'}})
  fireEvent.click(screen.getByText('환자 검색'))
  await flush()
  fireEvent.click(screen.getByText('추가'))
  expect(box('이가상 고르기').checked).toBe(false)
  fireEvent.click(screen.getByText('휴대폰 번호 직접 입력'))
  fireEvent.change(screen.getByLabelText('받는 분 이름'), {target: {value: '김가상'}})
  fireEvent.change(screen.getByLabelText('휴대폰 번호'), {target: {value: '010-0000-1234'}})
  fireEvent.click(screen.getByText('번호 추가'))
  await flush()
  check('김가상')
  expect(claimSend).not.toHaveBeenCalled()
  await confirm()
  expect(claimSend).toHaveBeenCalledTimes(1)
  expect(vi.mocked(claimSend).mock.calls[0]?.[2]).toBe('n:@' + 'a'.repeat(24))
  expect(own.ask).toHaveBeenCalledWith(expect.objectContaining({ do: 'direct', phone: '01000001234' }))
})
