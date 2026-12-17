// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { NO_CLINIC_INFO } from '@/lib/patientMessages/fill'
import { readReservations } from '@/lib/patients/reservations'
import { REVISIT_DEFAULTS } from '@/lib/patients/revisit'
import type { KakaoMode } from '@/types/kakao'
import type { FollowupRow, FollowupView, RecallRow, RecallView, RevisitGcalRow } from '@/types/patients'
import { filterFollowup, filterRecall, reservationsHead, reservationsListView } from '@/workers/patients/jobs'
import type { DoctorChoice } from './doctors'
import { FollowupTool } from './FollowupTool'
import { GcalTool } from './GcalTool'
import type { KakaoSetup } from './KakaoPanel'
import type { KakaoSendPanelProps } from './KakaoSendPanel'
import { RecallTool } from './RecallTool'
import { ReservationTool } from './ReservationTool'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// 명단 도구 넷과 [카톡 보내기] 칸의 이음(spec kakao-fu-send AC-15004.1 · 15005.3, TASK-4). 칸(KakaoSendPanel)은 흉내로 받은 값만 본다.
// 칸 자체는 KakaoSendPanel.test.tsx가 본다. 이름 · 차트번호 · 전화는 모두 지어낸 것이다

const panel = vi.hoisted(() => ({ props: null as unknown }))
vi.mock('./KakaoSendPanel', () => ({
  KakaoSendPanel: (props: unknown) => {
    panel.props = props
    return <section aria-label="보내는 칸" />
  },
}))
const given = () => panel.props as KakaoSendPanelProps
const panelOn = () => screen.queryByRole('region', { name: '보내는 칸' }) !== null

vi.mock('@/lib/storage/messageTemplates', () => ({ readTemplates: vi.fn(async () => []) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/kakao', () => ({ addLate: vi.fn(), addOne: vi.fn(), listDayPeople: vi.fn(async () => ({ appts: [], made: [] })), loadKakao: vi.fn() }))
vi.mock('./useGcalDay', async (load) => ({
  ...(await load<typeof import('./useGcalDay')>()),
  useGcalDay: (day: string) => ({ phase: 'ready', appts: APPTS, day, linked: true, pulledAt: null, pullCode: null, pulling: false, retry: () => {} }),
}))
const APPTS: never[] = []

const TODAY = '2026-12-15' // 화요일
const DAY = '2026-12-16'
const kakaoOf = (mode: KakaoMode): KakaoSetup => ({
  settings: {
    enabled: true,
    mode,
    preAt: '20:00',
    dayAt: '08:00',
    confirmDefault: true,
    dayLimit: 300,
    kindMap: {},
    pcTag: 'a'.repeat(16),
    seenAt: null,
    pausedDay: null,
    resumedDay: null,
    liveDay: null,
    channelId: null,
    channelName: null,
  },
  templates: [...DEFAULT_TEMPLATES],
  clinic: { name: '가나정형외과의원', tel: '0510000000' },
})

/** 흉내 Worker: 보낸 것을 모으고, answer가 준 답을 바로 돌려준다 */
function wire(answer: (message: ToolRequest) => ToolReply | null) {
  const listeners = new Set<(message: ToolReply) => void>()
  const posted: ToolRequest[] = []
  const reply = (message: ToolReply) => {
    for (const listener of [...listeners]) listener(message)
  }
  const post = (message: ToolRequest) => {
    posted.push(message)
    const back = answer(message)
    // 구글 예약 답은 진짜 Worker처럼 조금 뒤에 온다(물을 때는 아직 듣기 전이다)
    if (back?.type === 'gcal-view') void Promise.resolve().then(() => reply(back))
    else if (back !== null) reply(back)
  }
  const listen = (listener: (message: ToolReply) => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  return { posted, post, listen, reply: (message: ToolReply) => act(() => reply(message)) }
}
const head = (right: ReactNode) => <div>{right}</div>
const common = { clinic: NO_CLINIC_INFO, active: true, reload: () => {}, head }

const fuRow = (name: string, chart: string, next = DAY): FollowupRow => ({
  key: `f|${chart}|${next}`,
  chart,
  name,
  phone: `010-0000-${chart.padStart(4, '0')}`,
  lastVisit: '2026-12-09',
  next,
  nextLabel: next,
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: '1주 뒤 재진',
  contacted: false,
})
const FU: FollowupView = {
  read: { from: '2026-11-16', to: TODAY },
  base: TODAY,
  rows: [fuRow('가상가', '1'), fuRow('가상나', '2'), fuRow('다음주', '3', '2026-12-22')],
  undecided: [],
  phoneLoaded: true,
  marksLoaded: true,
}
const shot = (name: string, chart: string, due: string): RecallRow => ({
  key: `r|vitd|${chart}|${due}`,
  ruleId: 'vitd',
  label: '비타민D',
  months: 3,
  chart,
  name,
  phone: `010-0000-${chart.padStart(4, '0')}`,
  last: '2026-09-16',
  due,
  status: '',
  evidence: '',
  contacted: false,
})
const RC: RecallView = { rows: [shot('가상가', '1', DAY), shot('가상나', '2', '2026-12-20')], coverage: { records: 2, from: null, short: [], trimmed: 0 } }
const RESERVED = readReservations({
  v: 1,
  kind: 'reservation',
  from: '2026-11-15',
  to: '2026-12-29',
  today: TODAY,
  rows: [
    ['11', '예약가', '010-0000-0011', '202612160930', 'WR', null, 0, null],
    ['12', '예약나', '010-0000-0012', '202612171000', 'WR', null, 0, null],
  ],
})
const READ = { today: TODAY, readAt: Date.UTC(2026, 11, 15, 5, 0), total: 2, ...reservationsHead(RESERVED, TODAY) }
const GOOGLE: RevisitGcalRow = { key: 'g|20261216|21', name: '구글가', chart: '21', phone: '010-0000-0021', time: '10:00', items: '도수', note: '', fu: false, revisit: false }

const followup = (kakao?: KakaoSetup, view = FU, doctors?: DoctorChoice) => {
  const w = wire((m) => (m.type === 'filter' && m.tool === 'followup' ? { type: 'filtered', tool: 'followup', ...filterFollowup(view, m.filters) } : null))
  render(<FollowupTool view={view} post={w.post} listen={w.listen} kakao={kakao} doctors={doctors} {...common} />)
  return w
}
const recall = (kakao?: KakaoSetup) => {
  const w = wire((m) => (m.type === 'filter' && m.tool === 'recall' ? { type: 'filtered', tool: 'recall', ...filterRecall(RC, m.filters, TODAY) } : null))
  render(<RecallTool view={RC} today={TODAY} post={w.post} listen={w.listen} kakao={kakao} {...common} />)
  return w
}
const reservation = (kakao?: KakaoSetup, marks: Record<string, string> | null = {}) => {
  const w = wire((m) => (m.type === 'filter' && m.tool === 'reservations' ? { type: 'filtered', tool: 'reservations', ...reservationsListView(RESERVED, TODAY, m.filters, marks) } : null))
  const markMany = vi.fn()
  render(<ReservationTool read={READ} post={w.post} listen={w.listen} markMany={markMany} reloadStore={() => {}} kakao={kakao} {...common} />)
  return { ...w, markMany }
}
const google = (kakao?: KakaoSetup) => {
  const w = wire((m) => (m.type === 'gcal-list' ? { type: 'gcal-view', ask: m.ask, ok: true, view: { day: m.day, rows: [GOOGLE], cancelled: 0, marksLoaded: true } } : null))
  const settings = { state: 'ready', enabled: true, defaults: REVISIT_DEFAULTS, saveDefaults: vi.fn(async () => 'ok' as const) } as const
  render(<GcalTool followup={FU} today={TODAY} lapsedSettled post={w.post} listen={w.listen} reload={() => {}} head={head} revisit={{ settings, closed: null }} kakao={kakao} />)
  return w
}
const TOOLS = { followup, recall, reservation, google }

const flush = () =>
  act(async () => {
    for (let at = 0; at < 6; at += 1) await Promise.resolve()
  })
const buttons = () => screen.queryAllByRole('button', { name: '카톡 보내기' })
const openPanel = () => fireEvent.click(buttons()[0]!)
const marked = (key: string, ok = true): ToolReply => (ok ? { type: 'marked', key, ok: true } : { type: 'marked', key, ok: false, code: 'E-STORE-FAILED' }) as ToolReply

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T14:20:00+09:00'))
  panel.props = null
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AC-15004.1 어느 명단 · 어느 방식에 [카톡 보내기]가 있나', () => {
  it.each(Object.keys(TOOLS) as (keyof typeof TOOLS)[])('AC-15004.1 환자에게 보내기를 켠 의원: %s 명단에 단추가 하나 있고, 누르면 보내는 칸이 펼쳐지고 다시 누르면 접힌다', async (name) => {
    TOOLS[name](kakaoOf('live'))
    await flush()
    expect(buttons()).toHaveLength(1)
    expect([buttons()[0]!.getAttribute('aria-expanded'), buttons()[0]!.getAttribute('aria-disabled'), panelOn()]).toEqual(['false', null, false])
    openPanel()
    expect([buttons()[0]!.getAttribute('aria-expanded'), panelOn()]).toEqual(['true', true])
    expect(screen.queryByText(/시험 중/)).toBeNull()
    openPanel()
    expect(panelOn()).toBe(false)
  })

  it.each(['rec', 'me'] as const)('AC-15004.1 방식 %s면 F/U · 정기 주사는 지금 시험 칸이고 예약 문자 · 구글 예약에는 단추가 없다', async (mode) => {
    followup(kakaoOf(mode))
    await flush()
    openPanel()
    expect(panelOn()).toBe(false)
    expect(screen.getByText(/^시험 중 · /)).toBeTruthy()
    cleanup()
    recall(kakaoOf(mode))
    await flush()
    expect(buttons()[0]!.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(screen.getByRole('checkbox', { name: '가상가 고르기' }))
    openPanel()
    expect(panelOn()).toBe(false)
    expect(screen.getByText(/^시험 중 · /)).toBeTruthy()
    for (const name of ['reservation', 'google'] as const) {
      cleanup()
      TOOLS[name](kakaoOf(mode))
      await flush()
      expect(buttons(), name).toEqual([])
    }
  })

  it.each(Object.keys(TOOLS) as (keyof typeof TOOLS)[])('AC-15004.1 카톡알림을 안 켠 의원은 %s 명단에 단추가 없다', async (name) => {
    TOOLS[name]()
    await flush()
    expect(buttons()).toEqual([])
  })
})

describe('AC-15703.6 고른 원장님의 명단만 보낸다(spec fu-doctor)', () => {
  const BOTH: FollowupView = { ...FU, doctors: [{ code: 'D1', name: '가○상' }, { code: 'D2', name: '나○상' }], rows: FU.rows.map((row, i) => ({ ...row, doctor: i === 1 ? 'D2' : 'D1' })) }
  const picked = (value: string | undefined): DoctorChoice => ({ options: [{ code: 'D1', label: '가○상 원장님', name: '가○상' }, { code: 'D2', label: '나○상 원장님', name: '나○상' }], value, onPick: () => {} })

  it('AC-15703.6 환자에게 보내기를 켠 의원: 보낼 줄은 고른 원장님 것만이고, 겹침을 보라고 그날 명단 전체도 함께 준다', async () => {
    followup(kakaoOf('live'), BOTH, picked('D2'))
    await flush()
    openPanel()
    expect(given().list.map((row) => row.name)).toEqual(['가상나'])
    expect(given().all!.map((row) => row.name)).toEqual(['가상가', '가상나'])
    cleanup()
    followup(kakaoOf('live'), BOTH, picked(undefined))
    await flush()
    openPanel()
    expect(given().list.map((row) => row.name)).toEqual(['가상가', '가상나'])
  })

  it('AC-15703.6 시험 중인 의원의 카톡 칸에도 고른 원장님의 줄만 있다', async () => {
    followup(kakaoOf('me'), BOTH, picked('D2'))
    await flush()
    openPanel()
    await flush()
    const trial = within(screen.getByText(/^시험 중 · /).closest('section')!)
    expect(trial.queryAllByText(/가상나/).length).toBeGreaterThan(0)
    expect(trial.queryByText(/가상가/)).toBeNull()
  })
})

describe('AC-15005.3 간 분의 명단 표시', () => {
  it('AC-15005.3 F/U: 내일 오실 줄을 주고, 간 분은 연락함으로 찍는다. 날을 바꾸면 그날 줄이다', async () => {
    const t = followup(kakaoOf('live'))
    await flush()
    openPanel()
    expect(given()).toMatchObject({ src: 'fu', day: DAY, marks: true })
    expect(given().list.map((row) => row.name)).toEqual(['가상가', '가상나'])
    act(() => given().onSent!([`f|1|${DAY}`]))
    expect(t.posted.filter((m) => m.type === 'mark')).toEqual([{ type: 'mark', key: `f|1|${DAY}`, on: true, today: TODAY }])
    t.reply(marked(`f|1|${DAY}`))
    expect((screen.getAllByRole('checkbox', { name: /^가상가 연락함$/ })[0]! as HTMLInputElement).checked).toBe(true)
    act(() => given().onDay!('2026-12-22'))
    expect([given().day, given().list.map((row) => row.name)]).toEqual(['2026-12-22', ['다음주']])
  })

  it('AC-15005.3 F/U: 연락 표시를 못 불러왔으면 찍지 않고 칸에도 알린다', async () => {
    const t = followup(kakaoOf('live'), { ...FU, marksLoaded: false })
    await flush()
    openPanel()
    expect(given().marks).toBe(false)
    act(() => given().onSent!([`f|1|${DAY}`]))
    expect(t.posted.filter((m) => m.type === 'mark')).toEqual([])
  })

  it('AC-15005.3 정기 주사: 명단 전체를 주고(고르기와 상관없이), 간 분은 보낸 날로 보냄이 찍히며 칸은 그대로 열려 있다', async () => {
    const t = recall(kakaoOf('live'))
    await flush()
    openPanel()
    expect(given()).toMatchObject({ src: 'recall', day: null })
    expect(given().list.map((row) => [row.name, row.day])).toEqual([
      ['가상가', DAY],
      ['가상나', '2026-12-20'],
    ])
    const key = `r|vitd|1|${DAY}`
    act(() => given().onSent!([key]))
    expect(t.posted.filter((m) => m.type === 'recall-mark')).toEqual([{ type: 'recall-mark', keys: [key], on: true, today: TODAY }])
    t.reply(marked(key))
    expect(panelOn()).toBe(true)
    expect(screen.getByText('12월 15일 보냄')).toBeTruthy()
    expect(screen.queryByText(/보냄으로 표시했어요/)).toBeNull()
  })

  it('AC-15005.3 정기 주사: 표시를 저장하지 못하면 그 줄에 알린다', async () => {
    const t = recall(kakaoOf('live'))
    await flush()
    openPanel()
    const key = `r|vitd|1|${DAY}`
    act(() => given().onSent!([key]))
    t.reply(marked(key, false))
    expect(screen.getByText('오류 번호 E-STORE-FAILED')).toBeTruthy()
  })

  it('AC-15005.3 예약 문자: 고른 날 예약을 주고 간 분은 보냄을 저장 한 번에 찍는다. 날을 바꾸면 명단의 날도 바뀐다', async () => {
    const t = reservation(kakaoOf('live'))
    await flush()
    openPanel()
    expect(given()).toMatchObject({ src: 'res', day: DAY, marks: true, lastDay: '2026-12-29' })
    expect(given().list.map((row) => [row.chart, row.time])).toEqual([['11', '09:30']])
    act(() => given().onSent!(['s|11|202612160930']))
    expect(t.markMany.mock.calls).toEqual([[['s|11|202612160930'], TODAY]])
    act(() => given().onDay!('2026-12-17'))
    await flush()
    expect([given().day, given().list.map((row) => row.chart)]).toEqual(['2026-12-17', ['12']])
    expect((screen.getByLabelText('예약 날짜') as HTMLInputElement).value).toBe('2026-12-17')
  })

  it('AC-15005.3 예약 문자: 표시를 못 불러왔으면 찍지 않는다', async () => {
    const t = reservation(kakaoOf('live'), null)
    await flush()
    openPanel()
    expect(given().marks).toBe(false)
    act(() => given().onSent!(['s|11|202612160930']))
    expect(t.markMany).not.toHaveBeenCalled()
  })

  it('AC-15005.3 구글 예약: 그날 예약을 주고 표시 칸이 없다. 날을 바꾸면 리비짓 칸의 날도 같이 바뀐다', async () => {
    google(kakaoOf('live'))
    await flush()
    openPanel()
    expect(given()).toMatchObject({ src: 'gcal', day: DAY })
    expect(given().onSent).toBeUndefined()
    expect(given().list).toMatchObject([{ name: '구글가', chart: '21', time: '10:00', kind: '도수', day: DAY }])
    act(() => given().onDay!('2026-12-18'))
    await flush()
    expect(given().day).toBe('2026-12-18')
    expect(within(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' })).getAllByText(/12월 18일/).length).toBeGreaterThan(0)
  })
})
