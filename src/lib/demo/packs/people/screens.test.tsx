// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://n-medi.vercel.app/patients" }
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { CalendarScreen } from '@/components/calendar/CalendarScreen'
import { KakaoGate } from '@/components/kakao/KakaoGate'
import { PatientsEntry } from '@/components/patients/PatientsEntry'
import type { PatientsTool } from '@/components/patients/tools'
import { ScheduleScreen } from '@/components/schedule/ScheduleScreen'
import { RevisitSetting } from '@/components/settings/RevisitSetting'
import { RoleProvider } from '@/components/shell/role'
import { openDemoPage, TEST_TODAY } from '../../helper/kit.test.data'
import { pack } from './index'

// 진짜 화면 부품 → 체험 통로 → 진짜 Worker 코드 → 화면. 어느 화면에도 오류 카드가 없고 내용이 있는지 본다(TASK-8)

const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => '/patients', useSearchParams: () => new URLSearchParams() }))

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TEST_TODAY}T15:05:00+09:00`) })
  await openDemoPage({ packs: [pack] })
})
afterAll(() => {
  vi.useRealTimers()
})
afterEach(cleanup)

vi.setConfig({ testTimeout: 90_000, hookTimeout: 60_000 })
const SLOW = { timeout: 40_000 }
const noError = () => {
  expect(screen.queryByText(/오류 번호/)).toBeNull()
  expect(screen.queryAllByRole('alert').map((node) => node.textContent)).toEqual([])
}
const desk = (children: ReactNode) => <RoleProvider desk>{children}</RoleProvider>
/** 표 안에서 이름으로 고른 체크 칸(좁은 화면용 줄은 뺀다). 줄이 많은 표라 역할 찾기(느림) 대신 바로 찾는다 */
const boxes = (name: RegExp) => [...document.querySelectorAll<HTMLInputElement>('table input[type="checkbox"]')].filter((box) => name.test(box.getAttribute('aria-label') ?? ''))
const blocks = (name: RegExp) => [...document.querySelectorAll<HTMLElement>('button[data-block="appt"]')].filter((block) => name.test(block.getAttribute('aria-label') ?? ''))
const openTool = (tool: PatientsTool) => render(<PatientsEntry tool={tool} />)

describe('AC-14005.1 예약 화면', () => {
  it('AC-14005.1 · AC-14005.4: 이번 주 예약이 차 있고, 구글 캘린더를 안 이은 채 오류 카드가 없다', async () => {
    render(<CalendarScreen initialToday={TEST_TODAY} />)
    await waitFor(() => expect(blocks(/○/).length).toBeGreaterThan(60), SLOW)
    await screen.findAllByText(/비트/, undefined, SLOW)
    noError()
  })

  it('AC-14004.1: 화면에서 예약을 더하면 예약표에 나오고 다시 열어도 있다', async () => {
    const view = render(<CalendarScreen initialToday={TEST_TODAY} />)
    await waitFor(() => expect(blocks(/○/).length).toBeGreaterThan(60), SLOW)
    fireEvent.click(screen.getByLabelText('예약 더하기'))
    const panel = await screen.findByRole('dialog', { name: '예약 더하기' }, SLOW)
    fireEvent.change(within(panel).getByLabelText('이름'), { target: { value: '새체험' } })
    fireEvent.click(within(within(panel).getByRole('group', { name: '담당' })).getByRole('button', { name: /조○민/ }))
    fireEvent.click(within(within(panel).getByRole('group', { name: '종류' })).getByRole('button', { name: /^도수/ }))
    fireEvent.click(within(panel).getByRole('button', { name: /저장$/ }))
    await waitFor(() => expect(blocks(/새체험/)).toHaveLength(1), SLOW)
    view.unmount()
    render(<CalendarScreen initialToday={TEST_TODAY} />)
    await waitFor(() => expect(blocks(/새체험/)).toHaveLength(1), SLOW)
    noError()
  })
})

describe('AC-14005.4 일정 화면', () => {
  it('AC-14005.4: 이번 달 일정이 보이고 오류 카드가 없다', async () => {
    render(<ScheduleScreen />)
    expect((await screen.findAllByText(/주간 회의/, undefined, SLOW)).length).toBeGreaterThan(0)
    noError()
  })
})

describe('AC-14005.1 환자 탭', () => {
  it('AC-14004.1: F/U 명단이 나오고 [연락함]을 누르면 다시 열어도 남는다', async () => {
    const view = openTool('followup')
    const rows = () => boxes(/○.* 연락함$/).map((box) => `${box.getAttribute('aria-label')} ${box.checked}`)
    await waitFor(() => expect(rows().length).toBeGreaterThan(5), SLOW)
    const before = rows()
    expect(before.some((row) => row.endsWith('true'))).toBe(true)
    const at = before.findIndex((row) => row.endsWith('false'))
    fireEvent.click(boxes(/○.* 연락함$/)[at]!)
    const after = before.with(at, before[at]!.replace('false', 'true'))
    await waitFor(() => expect(rows()).toEqual(after), SLOW)
    noError()
    view.unmount()
    openTool('followup')
    await waitFor(() => expect(rows()).toEqual(after), SLOW)
  })

  it.each([
    ['reservations', /○.* 보냄$/],
    ['lapsed', /○.* 연락함$/],
  ] as const)('AC-14005.1: %s 명단에 환자가 나오고 오류 카드가 없다', async (tool, name) => {
    openTool(tool)
    await waitFor(() => expect(boxes(name).length).toBeGreaterThan(3), SLOW)
    noError()
  })

  it('AC-14005.1: 정기 주사 명단과 구글 예약 명단(리비짓)에 환자가 나온다', async () => {
    const view = openTool('recall')
    expect((await screen.findAllByText(/[가-힣]○[가-힣]/, undefined, SLOW)).length).toBeGreaterThan(0)
    noError()
    view.rerender(<PatientsEntry tool="gcal" />)
    await screen.findByRole('heading', { name: '구글 예약 명단' }, SLOW)
    await waitFor(() => expect(screen.getAllByText(/[가-힣]○[가-힣]/).length).toBeGreaterThan(5), SLOW)
    noError()
  })

  it('AC-14004.1: 문자 문구가 병원 이름을 넣은 글로 보인다', async () => {
    openTool('messages')
    expect((await screen.findAllByText(/샘플정형외과의원/, undefined, SLOW)).length).toBeGreaterThan(0)
    expect(screen.queryByText(/설정 필요/)).toBeNull()
    noError()
  })
})

describe('AC-14005.3 카톡알림 · 리비짓', () => {
  it('AC-14005.3: 데스크의 카톡알림은 보낼 분이 차 있고 가린 번호가 보인다', async () => {
    render(desk(<KakaoGate tab="wait" logToday={false} />))
    expect((await screen.findAllByText(/010-\*{4}-\d{4}/, undefined, SLOW)).length).toBeGreaterThan(5)
    noError()
    expect(replace).not.toHaveBeenCalled()
  })

  it('AC-14005.3: 원장의 카톡알림은 환자 탭으로 옮겨 가고, 보낸 기록이 있다', async () => {
    render(<KakaoGate tab="log" logToday={false} />)
    expect(replace).toHaveBeenCalledWith('/patients?tool=kakao&s=log')
    cleanup()
    render(<PatientsEntry tool="kakao" kakao={{ tab: 'log', logToday: false }} />)
    expect((await screen.findAllByText(/카톡 도착/, undefined, SLOW)).length).toBeGreaterThan(0)
    noError()
  })

  it('AC-14005.3: [시험 카톡 보내기]가 도착으로 끝난다', async () => {
    render(<PatientsEntry tool="kakao" kakao={{ tab: 'set', logToday: false }} />)
    const button = await screen.findByRole('button', { name: '시험 카톡 보내기' }, SLOW)
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBeNull(), SLOW)
    fireEvent.click(button)
    await screen.findByText(/도착/, { selector: '[role="status"] *' }, SLOW)
    noError()
  })

  it('AC-14005.3: 문구 판에 카톡 가능 · 심사 중 문구가 함께 보인다', async () => {
    render(<PatientsEntry tool="kakao" kakao={{ tab: 'tmpl', logToday: false }} />)
    expect((await screen.findAllByText('카톡 가능', undefined, SLOW)).length).toBeGreaterThan(0)
    expect((await screen.findAllByText('심사 중', undefined, SLOW)).length).toBeGreaterThan(0)
    noError()
  })

  it('AC-14005.3: 리비짓은 연결된 상태로 보이고 [지금 넣기]가 예시 결과로 끝난다', async () => {
    render(<RevisitSetting />)
    const push = await screen.findByRole('button', { name: '지금 넣기' }, SLOW)
    await waitFor(() => expect(push.getAttribute('aria-disabled')).not.toBe('true'), SLOW)
    noError()
    fireEvent.click(push)
    await screen.findByText(/넣었어요/, undefined, SLOW)
    noError()
  })
})

describe('AC-14909.2 예정 인원 · 정기 주사 정하기', () => {
  const figures = () => [...document.querySelectorAll('dl dd:first-of-type')].map((node) => node.textContent ?? '')

  // 늦게 오신 분 칸이 더해져 여섯 숫자다(spec fu-late AC-15802.1)
  it('AC-14909.2 AC-15802.1: 지어낸 자료로 이번 달 · 지난달을 세어 여섯 숫자(오실 분 · 진료 · 주사 · 오신 분 · 늦게 오신 분 · 안 오신 분)가 다 나오고 오류 카드가 없다', async () => {
    openTool('plan')
    fireEvent.click(await screen.findByRole('button', { name: '한 달' }, SLOW))
    // 지난달까지 다 세면(늦게 오신 분까지) '읽는 중' 글이 없다
    await waitFor(() => expect(screen.queryByText(/비트에서 지난 기록을 읽는 중이에요/)).toBeNull(), SLOW)
    expect(figures()).toHaveLength(6)
    for (const text of figures()) expect(text).toMatch(/^[1-9][\d,]*명$/)
    expect(document.querySelector('[data-tool-slot="plan"]')!.textContent).not.toContain('–명')
    // 이름 명단(specs/fu-missed AC-15504.1)도 같은 자료로 나온다
    await waitFor(() => expect(document.querySelectorAll('table[aria-label="오실 분 이름"] tbody tr').length).toBeGreaterThan(20), SLOW)
    noError()
  })

  it('AC-14909.2: 정기 주사 정하기가 기본값으로 열린다', async () => {
    openTool('recall')
    fireEvent.click(await screen.findByRole('button', { name: '정기 주사 정하기' }, SLOW))
    await waitFor(() => expect(screen.getAllByRole('textbox', { name: '주사 이름' }).map((box) => (box as HTMLInputElement).value)).toEqual(['연골주사', '비타민D']), SLOW)
    noError()
  })
})
