// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { RoleProvider } from '@/components/shell/role'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { saveKakaoBody } from '@/lib/storage/kakao'
import type { KakaoMsg, KakaoSettings } from '@/types/kakao'
import { KakaoScreen, type KakaoTab } from './KakaoScreen'
import { useKakao, type KakaoData, type KakaoLoaded } from './useKakao'
import { useKakaoHelper, useKakaoWorker, type KakaoHelper } from './useKakaoHelper'

// 카톡알림 화면 틀(spec kakao-alimtalk REQ-11301 · REQ-11303, 시안 docs/mockups/kakao-alimtalk ?s=wait|log|tmpl|set, TASK-10).
// 읽기 · 통로 · 네 판은 흉내 낸다 — 여기서는 제목 · 안 탭 · 시험 중 띠 · 데스크 · 시작 안내와, 판에 넘기는 값만 본다. 이름 · 번호는 지어낸 것이다

const panes = vi.hoisted(() => {
  const pane = (name: string) => vi.fn<(props: Record<string, unknown>) => ReactNode>(() => <div data-testid={name} />)
  return { WaitPane: pane('wait'), LogPane: pane('log'), TemplatePane: pane('tmpl'), SettingsPane: pane('set') }
})
vi.mock('./panes/WaitPane', () => ({ WaitPane: panes.WaitPane }))
vi.mock('./panes/LogPane', () => ({ LogPane: panes.LogPane }))
vi.mock('./panes/TemplatePane', () => ({ TemplatePane: panes.TemplatePane }))
vi.mock('./panes/SettingsPane', () => ({ SettingsPane: panes.SettingsPane }))
vi.mock('./useKakao', () => ({ useKakao: vi.fn() }))
vi.mock('./useKakaoHelper', () => ({ useKakaoHelper: vi.fn(), useKakaoWorker: vi.fn() }))
vi.mock('@/lib/storage/kakao', () => ({ saveKakaoBody: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: vi.fn() }))

const NOW = new Date('2026-12-14T14:20:00+09:00')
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
const DUE: KakaoMsg[] = [
  {
    id: 'm1',
    person: 'c:1042',
    chart: '1042',
    name: '김하늘',
    day: '2026-12-15',
    stage: 'pre',
    start: 600,
    kinds: '도수',
    template: 'pre',
    dueAt: '2026-12-14T11:00:00+00:00',
    state: 'wait',
    why: null,
    type: null,
    code: null,
    doneAt: null,
    apptId: null,
  },
]
const LOADED: KakaoLoaded = { settings: SETTINGS, templates: [...DEFAULT_TEMPLATES], due: DUE, until: '2026-12-21', done: 30, usual: null, now: NOW, version: 3 }
const refresh = vi.fn(async () => {})
const setSettings = vi.fn()
const putTemplate = vi.fn()
const dropTemplate = vi.fn()
const look = vi.fn()
const HELPER: KakaoHelper = { bit: true, talk: true, patient: true, link: null, phones: null, ask: vi.fn(), look }
const WORKER = { fake: 'worker' } as unknown as Worker

function given(over: Partial<KakaoData> = {}, settings: Partial<KakaoSettings> = {}) {
  const data = { ...LOADED, settings: { ...SETTINGS, ...settings } }
  vi.mocked(useKakao).mockReturnValue({ status: 'ready', data, refresh, setSettings, putTemplate, dropTemplate, ...over })
}
const draw = (tab: KakaoTab, { desk = false, logToday }: { desk?: boolean; logToday?: boolean } = {}) =>
  render(
    <RoleProvider desk={desk}>
      <KakaoScreen tab={tab} logToday={logToday} />
    </RoleProvider>,
  )
const nav = () => screen.getByRole('navigation', { name: '카톡알림 안 메뉴' })
const tabs = () => within(nav()).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])
const REC = '시험 중 · 기록만 남겨요'
const ME = '시험 중 · 내 번호로만 보내요'
const SAFE = '환자에게는 아무것도 나가지 않아요. 리비짓 카톡은 지금처럼 그대로 나가요.'
const START = '원장 계정으로 카톡알림을 한 번 열면 시작돼요.'

beforeEach(() => {
  vi.clearAllMocks()
  given()
  vi.mocked(useKakaoWorker).mockReturnValue(WORKER)
  vi.mocked(useKakaoHelper).mockReturnValue(HELPER)
  vi.mocked(useClinicProfile).mockReturnValue({ name: '가나정형외과의원', profile: { phone: '0510000000' }, signupPhone: null } as never)
})
afterEach(cleanup)

describe('AC-11301.2 제목과 안 탭', () => {
  it.each([
    ['wait', '보낼 카톡'],
    ['log', '보낸 기록'],
    ['tmpl', '문구'],
    ['set', '설정'],
  ] as const)('AC-11301.2: %s면 제목 카톡알림, 안 탭 넷이 차례대로고 지금 탭은 %s이며 그 판만 그린다', (tab, label) => {
    draw(tab)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('카톡알림')
    expect(tabs()).toEqual(
      [
        ['보낼 카톡', '/kakao?s=wait'],
        ['보낸 기록', '/kakao?s=log'],
        ['문구', '/kakao?s=tmpl'],
        ['설정', '/kakao?s=set'],
      ].map(([name, href]) => [name, href, name === label ? 'page' : null]),
    )
    for (const id of ['wait', 'log', 'tmpl', 'set']) expect(screen.queryByTestId(id) !== null, id).toBe(id === tab)
  })

  it.each(['tmpl', 'set'] as const)('AC-11301.2: 데스크에게는 보낼 카톡 · 보낸 기록만 있고 ?s=%s로 와도 보낼 카톡이다', (tab) => {
    draw(tab, { desk: true })
    expect(tabs()).toEqual([
      ['보낼 카톡', '/kakao?s=wait', 'page'],
      ['보낸 기록', '/kakao?s=log', null],
    ])
    expect(screen.getByTestId('wait')).toBeTruthy()
    expect(screen.queryByTestId(tab)).toBeNull()
    expect(useKakao).toHaveBeenCalledWith(true)
  })

  it('AC-11301.2: 데스크도 보낸 기록은 그대로 연다', () => {
    draw('log', { desk: true })
    expect(screen.getByTestId('log')).toBeTruthy()
  })
})

describe('AC-11301.4 시작 전 · 불러오기', () => {
  it('AC-11301.4: 데스크가 먼저 열면 안내 글만 보인다(안 탭 · 띠 · 판 없음, 비트 통로도 열지 않음)', () => {
    given({ status: 'notStarted', data: null })
    draw('wait', { desk: true })
    expect(screen.getByText(START)).toBeTruthy()
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.queryByText(REC)).toBeNull()
    expect(screen.queryByTestId('wait')).toBeNull()
    expect(useKakaoHelper).not.toHaveBeenCalled()
  })

  it('AC-11301.4: 못 불러오면 E-KAKAO-READ 카드와 [다시 불러오기]다', () => {
    given({ status: 'failed', data: null })
    draw('wait')
    expect(screen.getByRole('alert').textContent).toContain('카톡알림을 불러오지 못했어요')
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-READ')
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(useKakaoHelper).not.toHaveBeenCalled()
  })

  it('AC-11301.4: 불러오는 중이면 안 탭은 있고 판은 없다', () => {
    given({ status: 'loading', data: null })
    draw('wait')
    expect(nav()).toBeTruthy()
    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.queryByTestId('wait')).toBeNull()
  })
})

describe('AC-11303.1 시험 중 띠', () => {
  it.each([
    ['rec', REC],
    ['me', ME],
  ] as const)('AC-11303.1: 방식 %s면 보낼 카톡 · 보낸 기록 맨 위가 "%s"와 안내, 원장에게는 설정으로 가는 [보내기 방식 바꾸기]다', (mode, title) => {
    for (const tab of ['wait', 'log'] as const) {
      given({}, { mode })
      draw(tab)
      expect(screen.getByText(title)).toBeTruthy()
      expect(screen.getByText(SAFE)).toBeTruthy()
      expect(screen.getByRole('link', { name: '보내기 방식 바꾸기' }).getAttribute('href')).toBe('/kakao?s=set')
      const strip = screen.getByText(title)
      expect(strip.compareDocumentPosition(screen.getByTestId(tab)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      cleanup()
    }
  })

  it("AC-15006.1: 방식 'live'면 '시험 중'이라고 하지 않고 명단에서 체크한 분에게만 간다고 적는다", () => {
    for (const tab of ['wait', 'log'] as const) {
      given({}, { mode: 'live' })
      draw(tab)
      expect(screen.getByText('환자에게 보내기 켜짐 · 명단에서 체크한 분에게만 가요')).toBeTruthy()
      expect(screen.getByText('저절로 나가는 카톡은 없어요. 리비짓 카톡은 지금처럼 그대로 나가요.')).toBeTruthy()
      expect(screen.queryByText(/시험 중/)).toBeNull()
      expect(screen.queryByText(SAFE)).toBeNull()
      cleanup()
    }
  })

  it('AC-11303.1: 데스크에게는 띠만 있고 [보내기 방식 바꾸기]가 없다', () => {
    draw('wait', { desk: true })
    expect(screen.getByText(REC)).toBeTruthy()
    expect(screen.queryByText('보내기 방식 바꾸기')).toBeNull()
  })

  it.each(['tmpl', 'set'] as const)('AC-11303.1: 문구 · 설정(%s)에는 띠가 없다', (tab) => {
    draw(tab)
    expect(screen.queryByText(REC)).toBeNull()
    expect(screen.queryByText(SAFE)).toBeNull()
  })
})

describe('AC-11301.2 판이 받는 값', () => {
  const propsOf = (pane: keyof typeof panes) => panes[pane].mock.calls.at(-1)![0]
  const clinic = { name: '가나정형외과의원', tel: '0510000000' }

  it('AC-11301.2: 보낼 카톡 — 설정 · 문구 · 보낼 줄 · 오늘 수 · 병원 이름과 전화 · 도우미 · 다시 읽기 · 오늘 기록 주소', () => {
    draw('wait')
    expect(propsOf('WaitPane')).toEqual({
      desk: false,
      settings: SETTINGS,
      templates: LOADED.templates,
      due: DUE,
      until: '2026-12-21',
      done: 30,
      usual: null,
      now: NOW,
      clinic,
      helper: HELPER,
      refresh,
      logHref: '/kakao?s=log',
      todayLogHref: '/kakao?s=log&p=today',
      saveBody: expect.any(Function),
    })
  })

  it('AC-11322.1 · AC-11322.2: 원장의 saveBody는 그 문구의 글만 바꿔 저장하고 저장된 값을 화면에 둔다. 데스크는 없다', async () => {
    const before = { id: 'pre', name: '예약 전날 안내', body: '옛 글', solapiId: null, talk: null, builtin: true, sort: 1 }
    const after = { ...before, body: '새 글' }
    vi.mocked(saveKakaoBody).mockResolvedValueOnce(after)
    draw('wait')
    const { saveBody } = propsOf('WaitPane') as { saveBody: (template: typeof before, body: string) => Promise<void> }
    await saveBody(before, '새 글')
    expect(saveKakaoBody).toHaveBeenCalledExactlyOnceWith('pre', '새 글')
    expect(putTemplate).toHaveBeenCalledExactlyOnceWith(after)
    cleanup()
    draw('wait', { desk: true })
    expect((propsOf('WaitPane') as { saveBody?: unknown }).saveBody).toBeUndefined()
  })

  it('AC-11301.2: 보낸 기록 — 처음 기간이 오늘인지 · 다시 읽을 때를 알리는 version', () => {
    draw('log', { logToday: true })
    expect(propsOf('LogPane')).toEqual({ startToday: true, now: NOW, version: 3, helper: HELPER })
  })

  it('AC-11301.2: 문구 · 설정 — 저장한 값을 화면에 바로 쓰는 길을 받는다', () => {
    const solapi = expect.objectContaining({ who: 'other', status: 'idle', channels: [], templates: [] })
    draw('tmpl')
    expect(propsOf('TemplatePane')).toEqual({ settings: SETTINGS, templates: LOADED.templates, now: NOW, clinic, solapi, onTemplate: putTemplate, onDrop: dropTemplate, onSettings: setSettings })
    cleanup()
    draw('set')
    expect(propsOf('SettingsPane')).toEqual({ settings: SETTINGS, clinic, helper: HELPER, solapi, templates: LOADED.templates, tmplHref: '/kakao?s=tmpl', onSettings: setSettings, refresh })
  })

  it('AC-11323.3: 솔라피 채널 · 문구는 보내는 PC에서 문구 · 설정 탭을 처음 열 때 한 번만 읽어 두 판이 같이 쓴다', async () => {
    const pc = '00112233445566aa'
    const ask = vi.fn(async () => ({ ok: true, reply: { do: 'talks', code: null, channels: [], templates: [] } }))
    const sender = { ...HELPER, ask: ask as unknown as KakaoHelper['ask'], link: { linked: true, pcTag: pc, sender: null, test: '010-****-0000', sentToday: 0 } }
    vi.mocked(useKakaoHelper).mockReturnValue(sender)
    given({}, { pcTag: pc })
    const view = draw('wait')
    expect(ask).not.toHaveBeenCalled()
    const go = (tab: KakaoTab) =>
      view.rerender(
        <RoleProvider desk={false}>
          <KakaoScreen tab={tab} />
        </RoleProvider>,
      )
    go('set')
    await waitFor(() => expect(propsOf('SettingsPane')).toMatchObject({ solapi: { who: 'me', status: 'ready' } }))
    go('tmpl')
    expect(propsOf('TemplatePane')).toMatchObject({ solapi: { who: 'me', status: 'ready' } })
    expect(ask.mock.calls).toEqual([[{ do: 'talks' }]])
  })

  it('AC-11302.6: 보낼 줄의 가린 번호를 도우미에 찾아 달라고 한다. 병원 정보에 전화가 없으면 전화는 null이다(AC-11305.4 빈 글)', () => {
    vi.mocked(useClinicProfile).mockReturnValue({ name: '가나', profile: { phone: null }, signupPhone: '0511112222' } as never)
    draw('wait')
    expect(useKakaoHelper).toHaveBeenCalledWith(WORKER)
    expect(look).toHaveBeenCalledWith(DUE)
    expect(propsOf('WaitPane').clinic).toEqual({ name: '가나', tel: null })
  })

  it('AC-11302.6: Worker가 생기기 전에는 통로를 열지 않는다', () => {
    vi.mocked(useKakaoWorker).mockReturnValue(null)
    draw('wait')
    expect(useKakaoHelper).not.toHaveBeenCalled()
    expect(screen.queryByTestId('wait')).toBeNull()
  })
})
