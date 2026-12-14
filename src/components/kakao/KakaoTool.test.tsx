// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ListHead } from '@/components/patients/PatientsScreen'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { KakaoSettings } from '@/types/kakao'
import type { KakaoTab } from './KakaoScreen'
import { KakaoTool, KakaoToolOpening } from './KakaoTool'
import { useKakao, type KakaoData, type KakaoLoaded } from './useKakao'
import { useKakaoHelper, useKakaoHelperOn, useKakaoWorker, type KakaoBridge, type KakaoHelper, type KakaoWorkerHandle } from './useKakaoHelper'

// 환자 탭 안의 카톡알림 도구(spec kakao-alimtalk AC-11301.2 · AC-11301.5, 시안 page()의 카톡알림, TASK-24). 읽기 · 도우미 · 네 판은 흉내 낸다 —
// 여기서는 둘째 제목 · 환자 탭 주소 · 환자 탭이 쥔 통로와 Worker를 그대로 쓰는지만 본다. 안 탭 · 띠 · 판의 값은 KakaoScreen.test가 본다. 이름 · 번호는 지어낸 것이다

const panes = vi.hoisted(() => {
  const pane = (name: string) => vi.fn<(props: Record<string, unknown>) => ReactNode>(() => <div data-testid={name} />)
  return { WaitPane: pane('wait'), LogPane: pane('log'), TemplatePane: pane('tmpl'), SettingsPane: pane('set') }
})
vi.mock('./panes/WaitPane', () => ({ WaitPane: panes.WaitPane }))
vi.mock('./panes/LogPane', () => ({ LogPane: panes.LogPane }))
vi.mock('./panes/TemplatePane', () => ({ TemplatePane: panes.TemplatePane }))
vi.mock('./panes/SettingsPane', () => ({ SettingsPane: panes.SettingsPane }))
vi.mock('./useKakao', () => ({ useKakao: vi.fn() }))
vi.mock('./useKakaoHelper', () => ({ useKakaoHelper: vi.fn(), useKakaoHelperOn: vi.fn(), useKakaoWorker: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: vi.fn() }))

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
const LOADED: KakaoLoaded = { settings: SETTINGS, templates: [...DEFAULT_TEMPLATES], due: [], until: '2026-12-21', done: 0, usual: null, now: new Date('2026-12-14T14:20:00+09:00'), version: 1 }
const refresh = vi.fn(async () => {})
const look = vi.fn()
const HELPER: KakaoHelper = { bit: true, talk: true, patient: true, link: null, phones: null, ask: vi.fn(), look }
const LINK: KakaoBridge = { state: 'ready', hello: null, stream: vi.fn() }
const WORKER = { fake: 'patients worker' } as unknown as KakaoWorkerHandle

const given = (over: Partial<KakaoData> = {}) =>
  vi.mocked(useKakao).mockReturnValue({ status: 'ready', data: LOADED, refresh, setSettings: vi.fn(), putTemplate: vi.fn(), dropTemplate: vi.fn(), ...over })
const draw = (tab: KakaoTab, logToday?: boolean) => render(<KakaoTool tab={tab} logToday={logToday} link={LINK} worker={WORKER} />)
const tabs = () =>
  within(screen.getByRole('navigation', { name: '카톡알림 안 메뉴' }))
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])

beforeEach(() => {
  vi.clearAllMocks()
  given()
  vi.mocked(useKakaoHelperOn).mockReturnValue(HELPER)
  vi.mocked(useClinicProfile).mockReturnValue({ name: '가나정형외과의원', profile: { phone: '0510000000' }, signupPhone: null } as never)
})
afterEach(cleanup)

describe('AC-11301.2 환자 탭 안의 제목 · 주소', () => {
  it.each([
    ['wait', '보낼 카톡'],
    ['log', '보낸 기록'],
    ['tmpl', '문구'],
    ['set', '설정'],
  ] as const)('AC-11301.2: 안 탭 %s — 둘째 제목(h2) 카톡알림 하나, 안 탭 넷의 주소가 환자 탭 주소이고 지금 탭은 %s이며 그 판만 그린다', (tab, label) => {
    draw(tab)
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.getAllByRole('heading').map((h) => [h.tagName, h.textContent])).toEqual([['H2', '카톡알림']])
    expect(tabs()).toEqual(
      [
        ['보낼 카톡', '/patients?tool=kakao&s=wait'],
        ['보낸 기록', '/patients?tool=kakao&s=log'],
        ['문구', '/patients?tool=kakao&s=tmpl'],
        ['설정', '/patients?tool=kakao&s=set'],
      ].map(([name, href]) => [name, href, name === label ? 'page' : null]),
    )
    for (const id of ['wait', 'log', 'tmpl', 'set']) expect(screen.queryByTestId(id) !== null, id).toBe(id === tab)
  })

  it('AC-11301.2: 제목 글자는 환자 탭 다른 도구 머리의 제목과 같은 모양이다', () => {
    draw('wait')
    const mine = screen.getByRole('heading', { level: 2 }).className
    cleanup()
    render(<ListHead tool="followup" />)
    expect(mine).toBe(screen.getByRole('heading', { level: 2 }).className)
  })

  it('AC-11301.2: 판 안의 주소(보낸 기록 · 오늘 기록 · 보내기 방식 바꾸기)도 환자 탭 주소다', () => {
    draw('wait')
    expect(panes.WaitPane.mock.calls.at(-1)![0]).toMatchObject({
      desk: false,
      logHref: '/patients?tool=kakao&s=log',
      todayLogHref: '/patients?tool=kakao&s=log&p=today',
    })
    expect(screen.getByRole('link', { name: '보내기 방식 바꾸기' }).getAttribute('href')).toBe('/patients?tool=kakao&s=set')
    expect(document.body.innerHTML).not.toContain('"/kakao')
  })

  it('AC-11303.2: 보낸 기록을 오늘로 연다(p=today)', () => {
    draw('log', true)
    expect(panes.LogPane.mock.calls.at(-1)![0]).toMatchObject({ startToday: true, helper: HELPER })
  })
})

describe('AC-11301.5 환자 탭의 통로 · Worker를 함께 쓴다', () => {
  it('AC-11301.5: 받은 통로와 Worker로 도우미를 만들고, 자기 통로 · 자기 Worker는 만들지 않는다', () => {
    draw('wait')
    expect(useKakaoHelperOn).toHaveBeenCalledWith(LINK, WORKER)
    expect(useKakaoHelper).not.toHaveBeenCalled()
    expect(useKakaoWorker).not.toHaveBeenCalled()
    expect(panes.WaitPane.mock.calls.at(-1)![0]).toMatchObject({ helper: HELPER })
    expect(look).toHaveBeenCalledWith(LOADED.due)
  })

  it('AC-11301.4: 불러오는 중 · 실패면 도우미에 묻지 않는다. 실패면 E-KAKAO-READ 카드와 [다시 불러오기]다', () => {
    given({ status: 'loading', data: null })
    draw('wait')
    expect(screen.getByRole('status').textContent).toBe('카톡알림을 불러오는 중이에요')
    cleanup()
    given({ status: 'failed', data: null })
    draw('wait')
    expect(screen.getByRole('alert').textContent).toContain('E-KAKAO-READ')
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(useKakaoHelperOn).not.toHaveBeenCalled()
  })

  it('AC-11301.5: Worker가 생기기 전의 틀은 제목과 불러오는 중 글뿐이고 자료를 읽지 않는다', () => {
    render(<KakaoToolOpening />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('카톡알림')
    expect(screen.getByRole('status').textContent).toBe('카톡알림을 불러오는 중이에요')
    expect(useKakao).not.toHaveBeenCalled()
  })
})
