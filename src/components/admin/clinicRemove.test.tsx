// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminError, type AdminMark, type Application } from '@/lib/auth/admin'
import { errorInfo } from '@/lib/errors'
import { AdminApplications } from './AdminApplications'

// 가입 승인 목록의 숨기기 · 삭제(spec clinic-remove REQ-13601 · REQ-13604, design.md 3). 부르는 층을 흉내로 바꿔 무엇을 몇 번 부르는지 본다.
// 의원 · 사람은 모두 지어낸 것
const fns = vi.hoisted(() => ({
  listApplications: vi.fn(),
  listAdminHospitals: vi.fn(),
  listHidden: vi.fn(),
  setHidden: vi.fn(),
  deleteHospital: vi.fn(),
  removeHospitalFiles: vi.fn(),
  stopAdminView: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: fns.refresh }) }))
vi.mock('@/lib/auth/admin', async (original) => ({
  ...(await original<typeof import('@/lib/auth/admin')>()),
  listApplications: fns.listApplications,
  listAdminHospitals: fns.listAdminHospitals,
}))
vi.mock('@/lib/auth/adminRemove', async (original) => ({
  ...(await original<typeof import('@/lib/auth/adminRemove')>()),
  listHidden: fns.listHidden,
  setHidden: fns.setHidden,
  deleteHospital: fns.deleteHospital,
  removeHospitalFiles: fns.removeHospitalFiles,
}))
vi.mock('@/lib/auth/adminView', async (original) => ({ ...(await original<typeof import('@/lib/auth/adminView')>()), listViewHospitals: async () => [], stopAdminView: fns.stopAdminView }))
vi.mock('@/lib/auth/adminSync', async (original) => ({ ...(await original<typeof import('@/lib/auth/adminSync')>()), listUploadStatus: async () => new Map(), listHelperSeen: async () => new Map(), listClinicHelpers: async () => ({ emrs: new Map(), uisarang: new Map() }) }))
vi.mock('@/lib/storage/memoAuto', async (original) => ({ ...(await original<typeof import('@/lib/storage/memoAuto')>()), readMemoAutoList: async () => new Map() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))

const row = (id: string, name: string, status: Application['status']): Application => ({
  id,
  name,
  status,
  applicantName: `신청 ${id}`,
  phone: null,
  email: `${id}@example.com`,
  createdAt: '2026-12-01T01:00:00+00:00',
  emr: 'bit',
})
const ROWS = [
  row('me', '내 가짜의원', 'approved'),
  row('boss', '주인 가짜의원', 'approved'),
  row('a1', '가나 가짜의원', 'approved'),
  row('a2', '다라 가짜의원', 'approved'),
  row('p1', '대기 가짜의원', 'pending'),
  row('r1', '거절 가짜의원', 'rejected'),
]
const AS_OWNER: AdminMark[] = [{ hospitalId: 'me', mine: true, owner: true }]
const AS_ADMIN: AdminMark[] = [{ hospitalId: 'me', mine: true, owner: false }, { hospitalId: 'boss', mine: false, owner: true }]

const INTRO_TAIL = '숨기기는 이 목록에서만 안 보이게 해요. 삭제는 주 관리자만 할 수 있어요.'
const BODY = '로그인 계정과 이 의원이 저장한 자료(통계 · 매출 · 예약 · 직원 · 재고 · 설정 · 사진)가 모두 지워져요. 되돌릴 수 없어요.'

const table = () => screen.getByRole('table')
const tr = (name: string) => {
  const found = within(table()).getAllByRole('cell').find((c) => c.getAttribute('title') === name)?.closest('tr')
  if (!found) throw new Error(`${name} 줄 없음`)
  return found as HTMLElement
}
const names = () => within(table()).getAllByRole('row').slice(1).map((r) => within(r).queryAllByRole('cell').find((c) => c.hasAttribute('title'))?.getAttribute('title') ?? '(빈 줄)')
const buttons = (name: string) => within(within(tr(name)).getAllByRole('cell').at(-1) as HTMLElement).queryAllByRole('button').map((b) => b.textContent)
const tabs = () => screen.getAllByRole('tab').map((t) => t.textContent?.replace(/\s+/g, ' ').trim())
const press = (name: string, label: string) => within(tr(name)).getByRole('button', { name: label })
const dialog = () => screen.getByRole('dialog', { name: '이 의원을 삭제할까요?' })
const nameBox = () => within(dialog()).getByLabelText('지우려면 의원 이름을 그대로 적어 주세요')
const status = () => screen.getByRole('status').textContent

async function open(tab: '대기' | '승인' | '거절' = '승인') {
  const user = userEvent.setup()
  render(<AdminApplications />)
  await screen.findByRole('tablist', { name: '신청 상태' })
  await user.click(screen.getByRole('tab', { name: new RegExp(`^${tab}`) }))
  return user
}

beforeEach(() => {
  for (const fn of Object.values(fns)) fn.mockReset()
  fns.listApplications.mockResolvedValue(ROWS)
  fns.listAdminHospitals.mockResolvedValue(AS_OWNER)
  fns.listHidden.mockResolvedValue(new Set())
  fns.setHidden.mockResolvedValue(undefined)
  fns.deleteHospital.mockResolvedValue(undefined)
  fns.removeHospitalFiles.mockResolvedValue(true)
  fns.stopAdminView.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('숨기기', () => {
  it('AC-13601.3: [숨기기]를 누르면 확인 창 없이 한 번 부르고 줄 · 개수에서 빠진다', async () => {
    const user = await open()
    expect(tabs()).toEqual(['대기 1', '승인 4', '거절 1'])
    await user.click(press('가나 가짜의원', '숨기기'))
    await waitFor(() => expect(status()).toBe('가나 가짜의원 의원을 목록에서 숨겼어요.'))
    expect(fns.setHidden.mock.calls).toEqual([['a1', true]])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(names()).not.toContain('가나 가짜의원')
    expect(tabs()).toEqual(['대기 1', '승인 3', '거절 1'])
    expect(screen.getByRole('button', { name: '숨긴 의원 1곳 보기' })).toBeTruthy()
  })

  it('AC-13601.3: 실패하면 줄은 그대로이고 E-ADMIN-HIDE 카드가 보인다', async () => {
    fns.setHidden.mockRejectedValue(new AdminError('x'))
    const user = await open('대기')
    await user.click(press('대기 가짜의원', '숨기기'))
    await screen.findByText(errorInfo('E-ADMIN-HIDE').what)
    expect(names()).toEqual(['대기 가짜의원'])
    expect(status()).toBe('')
    expect(fns.setHidden).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(press('대기 가짜의원', '숨기기'))
  })

  it('AC-13601.4: 숨긴 줄은 표 맨 아래에 펴지고 [다시 보이기]로 돌아온다', async () => {
    fns.listHidden.mockResolvedValue(new Set(['a1', 'r1']))
    const user = await open()
    expect(tabs()).toEqual(['대기 1', '승인 3', '거절 0'])
    expect(names()).not.toContain('가나 가짜의원')
    await user.click(screen.getByRole('button', { name: '숨긴 의원 1곳 보기' }))
    expect(names().at(-1)).toBe('가나 가짜의원')
    // 동작 칸만 빼고 흐리다(단추가 막힌 것처럼 보이지 않게)
    const dims = (name: string) => within(tr(name)).getAllByRole('cell').map((c) => c.className.split(' ').includes('opacity-60'))
    expect(dims('가나 가짜의원')).toEqual([...Array<boolean>(12).fill(true), false])
    expect(dims('다라 가짜의원')).toEqual(Array<boolean>(13).fill(false))
    expect(tr('가나 가짜의원').className).not.toContain('opacity-60')
    expect(buttons('가나 가짜의원')).toEqual(['다시 보이기', '삭제'])
    await user.click(screen.getByRole('button', { name: '숨긴 의원 접기' }))
    expect(names()).not.toContain('가나 가짜의원')
    await user.click(screen.getByRole('button', { name: '숨긴 의원 1곳 보기' }))
    await user.click(press('가나 가짜의원', '다시 보이기'))
    await waitFor(() => expect(status()).toBe('가나 가짜의원 의원을 다시 보이게 했어요.'))
    expect(fns.setHidden.mock.calls).toEqual([['a1', false]])
    expect(tabs()).toEqual(['대기 1', '승인 4', '거절 0'])
    expect(screen.queryByRole('button', { name: /숨긴 의원/ })).toBeNull()
    // 다 돌아온 뒤 다른 줄을 숨기면 접힌 채로 숨는다
    await user.click(press('다라 가짜의원', '숨기기'))
    await waitFor(() => expect(status()).toBe('다라 가짜의원 의원을 목록에서 숨겼어요.'))
    expect(names()).not.toContain('다라 가짜의원')
    expect(screen.getByRole('button', { name: '숨긴 의원 1곳 보기' })).toBeTruthy()
  })

  it('AC-13601.4: 모두 숨긴 탭은 빈 탭 글과 펴기 단추를 같이 보인다. 펴면 빈 글 대신 줄이 보인다', async () => {
    fns.listHidden.mockResolvedValue(new Set(['p1']))
    const user = await open('대기')
    expect(screen.getByText('대기 중인 신청이 없어요')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '숨긴 의원 1곳 보기' }))
    expect(screen.queryByText('대기 중인 신청이 없어요')).toBeNull()
    expect(names()).toEqual(['대기 가짜의원'])
    expect(buttons('대기 가짜의원')).toEqual(['다시 보이기', '삭제'])
  })

  it('AC-13601.5: 내 의원 · 주 관리자 의원 줄에는 [숨기기] · [삭제]가 없다', async () => {
    await open()
    expect(buttons('내 가짜의원')).toEqual([])
    cleanup()
    fns.listAdminHospitals.mockResolvedValue(AS_ADMIN)
    await open()
    expect(buttons('내 가짜의원')).toEqual([])
    expect(buttons('주인 가짜의원')).toEqual([])
  })

  it('AC-13601.5: 숨긴 목록을 못 읽어도 화면은 열리고 모두 보인다', async () => {
    fns.listHidden.mockRejectedValue(new AdminError('x'))
    await open()
    expect(tabs()).toEqual(['대기 1', '승인 4', '거절 1'])
    expect(screen.queryByRole('button', { name: /숨긴 의원/ })).toBeNull()
  })

  it('AC-13601.5: 안내 글 끝에 숨기기와 삭제가 무엇인지 적는다', async () => {
    await open()
    expect(screen.getByText((text) => text.endsWith(INTRO_TAIL))).toBeTruthy()
  })
})

describe('삭제', () => {
  it('AC-13604.1 · AC-13604.5: 주 관리자에게만 [삭제]가 있다', async () => {
    const user = await open()
    expect(buttons('가나 가짜의원')).toEqual(['관리자로 정하기', '숨기기', '삭제'])
    await user.click(screen.getByRole('tab', { name: /^대기/ }))
    expect(buttons('대기 가짜의원')).toEqual(['승인', '거절', '숨기기', '삭제'])
    await user.click(screen.getByRole('tab', { name: /^거절/ }))
    expect(buttons('거절 가짜의원')).toEqual(['되돌리기', '숨기기', '삭제'])
    cleanup()
    fns.listAdminHospitals.mockResolvedValue(AS_ADMIN)
    await open()
    expect(buttons('가나 가짜의원')).toEqual(['관리자로 정하기', '숨기기'])
  })

  it('AC-13604.1: 확인 창은 누구를 무엇까지 지우는지 보이고, 이름을 똑같이 적어야 [삭제]가 눌린다', async () => {
    const user = await open()
    await user.click(press('가나 가짜의원', '삭제'))
    const box = within(dialog())
    expect(box.getByText('가나 가짜의원')).toBeTruthy()
    expect(box.getByText('신청 a1 · a1@example.com')).toBeTruthy()
    expect(box.getByText(BODY)).toBeTruthy()
    const go = box.getByRole('button', { name: '삭제' }) as HTMLButtonElement
    expect(document.activeElement).toBe(nameBox())
    expect(go.disabled).toBe(true)
    await user.type(nameBox(), '가나 가짜')
    expect(go.disabled).toBe(true)
    await user.keyboard('{Enter}')
    expect(fns.deleteHospital).not.toHaveBeenCalled()
    await user.type(nameBox(), '의원 ')
    expect(go.disabled).toBe(false)
  })

  it.each(['취소', 'Esc'])('AC-13604.1: %s는 아무것도 하지 않고 누른 단추로 초점을 돌려준다', async (how) => {
    const user = await open()
    await user.click(press('가나 가짜의원', '삭제'))
    await user.type(nameBox(), '가나 가짜의원')
    if (how === 'Esc') await user.keyboard('{Escape}')
    else await user.click(within(dialog()).getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fns.deleteHospital).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(press('가나 가짜의원', '삭제'))
  })

  it('AC-13604.1: Tab은 창 안에서만 돈다(막힌 [삭제]는 건너뛴다)', async () => {
    const user = await open()
    await user.click(press('가나 가짜의원', '삭제'))
    const at = () => document.activeElement
    const cancel = within(dialog()).getByRole('button', { name: '취소' })
    await user.tab()
    expect(at()).toBe(cancel)
    await user.tab()
    expect(at()).toBe(nameBox())
    await user.tab({ shift: true })
    expect(at()).toBe(cancel)
    await user.click(nameBox())
    await user.type(nameBox(), '가나 가짜의원')
    await user.tab({ shift: true })
    expect(at()).toBe(within(dialog()).getByRole('button', { name: '삭제' }))
    await user.tab()
    expect(at()).toBe(nameBox())
  })

  it('AC-13604.2: 지우면 한 번 부르고 줄 · 개수에서 없어지며 파일도 지운다', async () => {
    const user = await open()
    await user.click(press('가나 가짜의원', '삭제'))
    await user.type(nameBox(), '가나 가짜의원')
    await user.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await waitFor(() => expect(status()).toBe('가나 가짜의원 계정과 자료를 삭제했어요.'))
    expect(fns.deleteHospital.mock.calls).toEqual([['a1', '가나 가짜의원']])
    await waitFor(() => expect(fns.removeHospitalFiles.mock.calls).toEqual([['a1']]))
    expect(names()).not.toContain('가나 가짜의원')
    expect(tabs()).toEqual(['대기 1', '승인 3', '거절 1'])
    expect(screen.queryByRole('button', { name: '남은 파일 지우기' })).toBeNull()
  })

  it('AC-13604.2: 숨긴 의원을 지우면 숨긴 수에서도 빠진다', async () => {
    fns.listHidden.mockResolvedValue(new Set(['a1']))
    const user = await open()
    await user.click(screen.getByRole('button', { name: '숨긴 의원 1곳 보기' }))
    await user.click(press('가나 가짜의원', '삭제'))
    await user.type(nameBox(), '가나 가짜의원')
    await user.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await waitFor(() => expect(status()).toBe('가나 가짜의원 계정과 자료를 삭제했어요.'))
    expect(screen.queryByRole('button', { name: /숨긴 의원/ })).toBeNull()
  })

  it('AC-13604.3: 실패하면 줄은 그대로이고 E-ADMIN-DELETE 카드, 파일은 건드리지 않는다', async () => {
    fns.deleteHospital.mockRejectedValue(new AdminError('x'))
    const user = await open()
    await user.click(press('가나 가짜의원', '삭제'))
    await user.type(nameBox(), '가나 가짜의원')
    await user.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await screen.findByText(errorInfo('E-ADMIN-DELETE').what)
    expect(names()).toContain('가나 가짜의원')
    expect(fns.deleteHospital).toHaveBeenCalledTimes(1)
    expect(fns.removeHospitalFiles).not.toHaveBeenCalled()
    // 지워졌는데 답만 못 받은 때도 다시 누르면 줄을 빼고 파일까지 지운다(DB는 오류 없이 끝난다, AC-13602.6)
    fns.deleteHospital.mockResolvedValue(undefined)
    await user.click(press('가나 가짜의원', '삭제'))
    await user.type(nameBox(), '가나 가짜의원')
    await user.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await waitFor(() => expect(fns.removeHospitalFiles.mock.calls).toEqual([['a1']]))
    expect(names()).not.toContain('가나 가짜의원')
    expect(screen.queryByText(errorInfo('E-ADMIN-DELETE').what)).toBeNull()
  })

  it.each([
    ['보는 중', 'a=1; ssk_view=00000000-0000-4000-8000-000000000001', 1],
    ['보는 중 아님', 'a=1', 0],
  ])('AC-13604.6: %s이면 보기를 끝내고 화면 틀을 새로 읽는 수가 맞다', async (_label, cookie, times) => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue(cookie)
    const written = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
    fns.stopAdminView.mockRejectedValue(new Error('끝내기 실패는 넘어간다'))
    const user = await open()
    await user.click(press('가나 가짜의원', '삭제'))
    await user.type(nameBox(), '가나 가짜의원')
    await user.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await waitFor(() => expect(fns.removeHospitalFiles).toHaveBeenCalledTimes(1))
    expect(fns.stopAdminView).toHaveBeenCalledTimes(times)
    expect(fns.refresh).toHaveBeenCalledTimes(times)
    expect(written.mock.calls.filter(([text]) => text.startsWith('ssk_view=;'))).toHaveLength(times)
    expect(status()).toBe('가나 가짜의원 계정과 자료를 삭제했어요.')
  })

  it('AC-13604.4: 파일이 남으면 완료 글과 E-ADMIN-FILES 카드 · [남은 파일 지우기], 다시 눌러 되면 카드가 없어진다', async () => {
    fns.removeHospitalFiles.mockResolvedValueOnce(false).mockResolvedValueOnce(false)
    const user = await open()
    await user.click(press('가나 가짜의원', '삭제'))
    await user.type(nameBox(), '가나 가짜의원')
    await user.click(within(dialog()).getByRole('button', { name: '삭제' }))
    await screen.findByText(errorInfo('E-ADMIN-FILES').what)
    expect(status()).toBe('가나 가짜의원 계정과 자료를 삭제했어요.')
    expect(names()).not.toContain('가나 가짜의원')
    await user.click(screen.getByRole('button', { name: '남은 파일 지우기' }))
    await waitFor(() => expect(fns.removeHospitalFiles).toHaveBeenCalledTimes(2))
    // 탭을 바꿔도 남은 파일 카드는 그대로(여기서만 다시 지울 수 있다)
    await user.click(screen.getByRole('tab', { name: /^대기/ }))
    await user.click(await screen.findByRole('button', { name: '남은 파일 지우기' }))
    await waitFor(() => expect(screen.queryByText(errorInfo('E-ADMIN-FILES').what)).toBeNull())
    expect(fns.removeHospitalFiles.mock.calls).toEqual([['a1'], ['a1'], ['a1']])
    expect(fns.deleteHospital).toHaveBeenCalledTimes(1)
  })
})
