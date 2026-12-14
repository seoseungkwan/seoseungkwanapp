// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://n-medi.vercel.app/staff" }
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AnnounceScreen } from '@/components/announce/AnnounceScreen'
import { ContactsScreen } from '@/components/contacts/ContactsScreen'
import { FormsScreen } from '@/components/forms/FormsScreen'
import { InventoryScreen } from '@/components/inventory/InventoryScreen'
import { LibraryScreen } from '@/components/library/LibraryScreen'
import { MediaiScreen } from '@/components/mediai/MediaiScreen'
import { NoticeDetail } from '@/components/notices/detail/NoticeDetail'
import { KeywordsControl } from '@/components/notices/keywords/KeywordsControl'
import { NoticesScreen } from '@/components/notices/list/NoticesScreen'
import { WeekScreen } from '@/components/notices/week/WeekScreen'
import { ClinicProfileCard } from '@/components/settings/ClinicProfileCard'
import { DeskAccounts } from '@/components/settings/DeskAccounts'
import { InstallFilesCard } from '@/components/settings/InstallFilesCard'
import { LeaveScreen } from '@/components/staff/leave/LeaveScreen'
import { PayScreen } from '@/components/staff/pay/PayScreen'
import { RosterScreen } from '@/components/staff/roster/RosterScreen'
import { ScheduleScreen } from '@/components/staff/schedule/ScheduleScreen'
import { openDemoPage, TEST_TODAY } from '../../helper/kit.test.data'
import { makeWorld } from '../../world'
import { pack } from './index'

// 사무 화면들을 체험 묶음에 물려 그려 본다: 켜자마자 자료가 있고, 오류 칸이 없고, 더하기 · 고치기 · 지우기가 다시 그린 화면에 남는다(AC-14004.1)

const nav = vi.hoisted(() => ({ query: '' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/staff',
  useSearchParams: () => new URLSearchParams(nav.query),
}))

const world = makeWorld(TEST_TODAY)
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime('2026-12-14T15:05:00+09:00')
  Object.assign(URL, { createObjectURL: () => 'blob:demo', revokeObjectURL: () => {} })
  Element.prototype.scrollIntoView = () => {}
  await openDemoPage({ world, packs: [pack] })
})
afterEach(() => {
  cleanup()
  nav.query = ''
})

const LONG = { timeout: 8000 }
const body = () => document.body.textContent ?? ''
/** 그리고, 글이 보일 때까지 기다린 뒤 오류 칸이 없는지 본다 */
async function show(ui: ReactNode, ...texts: string[]) {
  render(<>{ui}</>)
  await waitFor(() => {
    for (const text of texts) expect(body()).toContain(text)
  }, LONG)
  expect(body()).not.toMatch(/E-[A-Z]+-|불러오지 못했|읽지 못했|찾지 못했|아직 없어요/)
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const type = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } })

describe('AC-14004.1 직원 화면', () => {
  it('AC-14004.1: 명부에 직원이 있고 새 직원을 더하면 명단에 남는다', async () => {
    const people = world.staff.filter((s) => s.job !== '원장')
    await show(<RosterScreen today={TEST_TODAY} />, ...people.map((s) => s.name))
    fireEvent.click(button(/직원 더하기/))
    type(await screen.findByLabelText(/^이름/), '표○새')
    type(screen.getByLabelText(/^입사일/), '2026-12-01')
    fireEvent.click(button('저장'))
    await waitFor(() => expect(body()).toContain('표○새'), LONG)
    cleanup()
    await show(<RosterScreen today={TEST_TODAY} />, '표○새', people[0].name)
  }, 30_000)

  it('AC-14004.1: 근무표 · 휴가 · 급여가 채워져 있다', async () => {
    const [, , , nurse] = world.staff
    await show(<ScheduleScreen today={TEST_TODAY} />, nurse.name, '08:30')
    cleanup()
    await show(<LeaveScreen today={TEST_TODAY} />, nurse.name)
    cleanup()
    await show(<PayScreen today={TEST_TODAY} initialPart={null} />, nurse.name, '기본급', '인센티브')
  }, 30_000)
})

describe('AC-14004.1 재고 화면', () => {
  it('AC-14004.1: 목록에 알림이 있고, 물품을 더하면 다시 열어도 남는다', async () => {
    await show(<InventoryScreen today={TEST_TODAY} />, '일회용 주사기', '주문')
    fireEvent.click(button('물품 더하기'))
    const panel = await screen.findByRole('dialog')
    type(within(panel).getByLabelText(/^물품 이름/), '체험으로 넣은 물품')
    type(within(panel).getByLabelText(/^단위/), '개')
    type(within(panel).getByLabelText(/^지금 수량/), '12')
    fireEvent.click(within(panel).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), LONG)
    cleanup()
    await show(<InventoryScreen today={TEST_TODAY} />, '체험으로 넣은 물품')
  }, 30_000)

  it('AC-14004.1: 세기 · 들어온 기록 · 월별 화면이 열린다', async () => {
    nav.query = 'tool=count'
    await show(<InventoryScreen today={TEST_TODAY} />, '수량 세기', '일회용 주사기')
    cleanup()
    nav.query = 'tool=in'
    await show(<InventoryScreen today={TEST_TODAY} />, '한빛가상메디칼')
    cleanup()
    nav.query = 'tool=month'
    await show(<InventoryScreen today={TEST_TODAY} />, '치료 소모품', '일회용 주사기')
  }, 30_000)
})

describe('AC-14004.1 주소록 · 자료실 · 공지 화면', () => {
  it('AC-14004.1: 주소록에 업체가 있고 새 업체를 더하고 지운다', async () => {
    await show(<ContactsScreen />, '한빛가상메디칼')
    fireEvent.click(button(/업체 더하기/))
    const panel = await screen.findByRole('dialog')
    type(within(panel).getByLabelText(/^업체 이름|^이름/), '체험새상사')
    fireEvent.click(within(panel).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), LONG)
    cleanup()
    await show(<ContactsScreen />, '체험새상사')
    fireEvent.click(screen.getAllByText('체험새상사')[0])
    fireEvent.click(await screen.findByRole('button', { name: '체험새상사 지우기' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '지우기' }))
    await waitFor(() => expect(body()).not.toContain('체험새상사'), LONG)
  }, 30_000)

  it('AC-14004.1: 자료실 · 공지가 채워져 있고 공지를 열면 글과 붙임이 보인다', async () => {
    await show(<LibraryScreen isAdmin={false} />, 'precheck-helper-', '받기')
    cleanup()
    await show(<AnnounceScreen isAdmin={false} />, '휴진 안내문')
    const link = within(await screen.findByRole('table', { name: '공지사항 글' })).getAllByRole('link')[0]
    const title = link.textContent!
    nav.query = new URL(link.getAttribute('href')!, 'https://n-medi.vercel.app').search.slice(1)
    cleanup()
    await show(<AnnounceScreen isAdmin={false} />, title)
    expect(await screen.findByRole('article')).toBeTruthy()
  }, 30_000)
})

describe('AC-14004.1 고시 · 설정 화면', () => {
  it('AC-14004.1: 고시 목록 · 글 · 주간 모음이 보이고 AI에게 묻는다(AC-14007.1)', async () => {
    await show(<NoticesScreen keywords={<KeywordsControl />} />, '(예시)')
    const link = screen.getAllByRole('link').find((a) => a.textContent?.includes('(예시)'))!
    const id = new URL(link.getAttribute('href')!, 'https://n-medi.vercel.app').searchParams.get('id')!
    cleanup()
    await show(<NoticeDetail id={id} />, '(예시)', '메모')
    fireEvent.click(button('AI에게 묻기'))
    type(screen.getByRole('textbox', { name: '물어볼 것' }), '언제부터예요?')
    fireEvent.click(button('묻기'))
    await waitFor(() => expect(body()).toContain('체험판 예시 답'), LONG)
    cleanup()
    await show(<WeekScreen hospitalName="샘플정형외과의원" today={TEST_TODAY} />, '(예시)')
  }, 30_000)

  it('AC-14004.1: 병원 정보 · 설치 파일 · 데스크 계정이 채워져 있다', async () => {
    await show(<ClinicProfileCard />, '병원 정보')
    await waitFor(() => expect(screen.getAllByDisplayValue(world.staff[0].name).length).toBe(1), LONG)
    cleanup()
    await show(<InstallFilesCard />, '설치 파일')
    cleanup()
    await show(<DeskAccounts />, 'desk1@example.com')
  }, 30_000)
})

describe('AC-14007 AI 화면', () => {
  it('AC-14007.1: 서식에서 대충 적고 정리하면 카드가 채워지고 저장하면 목록에 남는다', async () => {
    await show(<FormsScreen today={TEST_TODAY} />, '서식', '2027년 1월')
    type(screen.getByRole('textbox', { name: '대충 적기' }), '3/1 삼일절 휴진')
    fireEvent.click(button('정리하기'))
    await screen.findByDisplayValue('삼일절', {}, LONG)
    fireEvent.click(button('저장'))
    await waitFor(() => expect(body()).toMatch(/2027년 3월/), LONG)
    cleanup()
    await show(<FormsScreen today={TEST_TODAY} />, '2027년 3월')
  }, 30_000)

  it('AC-14007.2: MediAi에 물으면 잠깐 뒤 답과 찾은 곳이 보이고, 없으면 없다고 한다', async () => {
    await show(<MediaiScreen isAdmin={false} hospitalName="샘플정형외과의원" />, '자주 묻는 것', '주차 등록')
    const box = screen.getByRole('textbox', { name: '질문' })
    type(box, '주차 등록은 어떻게 해요?')
    fireEvent.submit(box.closest('form')!)
    await waitFor(() => expect(body()).toContain('체험판 예시 답'), LONG)
    expect(body()).toContain('찾은 곳')
    type(box, '우주여행 보내 주나요')
    fireEvent.submit(box.closest('form')!)
    await screen.findByRole('button', { name: '담당자에게 남기기' }, LONG)
  }, 30_000)
})
