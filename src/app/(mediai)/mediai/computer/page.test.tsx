import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ComputerWindow } from '@/components/mediai/computer/ComputerWindow'
import { AdminViewReadError, readAdminView } from '@/lib/auth/adminView.server'
import { guardPage } from '@/lib/auth/guard.server'
import { NotSignedInError, readMe, type Hospital, type Me } from '@/lib/auth/hospital.server'
import ComputerPage, { dynamic, metadata } from './page'

// /mediai/computer AI 컴퓨터 창 페이지 (spec mediai AC-13004.1, design.md 7절). 창이 하는 일은 ComputerWindow 시험이 본다.
// 읽기(readMe · readAdminView)만 흉내 내고, 어디로 보낼지(guard · gate)는 진짜를 쓴다. 병원 · 메일은 지어낸 값이다

vi.mock('@/lib/auth/hospital.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/hospital.server')>()),
  readMe: vi.fn(),
}))
vi.mock('@/lib/auth/adminView.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/adminView.server')>()),
  readAdminView: vi.fn(),
}))
vi.mock('@/lib/auth/guard.server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/auth/guard.server')>()
  return { ...real, guardPage: vi.fn(real.guardPage) }
})
// redirect()는 Next에서 던져서 그리기를 멈춘다 → 같은 모양으로 흉내 낸다
const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((to: string): never => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  }),
}))
vi.mock('next/navigation', () => ({ redirect }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))

const read = vi.mocked(readMe)
const view = vi.mocked(readAdminView)
const HOSPITAL: Hospital = {
  id: 'h1',
  name: '가나 정형외과의원',
  applicantName: '홍길동',
  phone: null,
  email: 'admin@example.com',
  status: 'approved',
  createdAt: '2026-10-28T01:23:45+00:00',
}
const me = (status: Hospital['status'] | null, isAdmin: boolean): Me => ({
  email: 'admin@example.com',
  hospital: status === null ? null : { ...HOSPITAL, status },
  isAdmin,
})

beforeEach(() => {
  read.mockReset().mockResolvedValue(me('approved', true))
  view.mockReset().mockResolvedValue(null)
  vi.mocked(guardPage).mockClear()
  redirect.mockClear()
})

describe('/mediai/computer 페이지 (AC-13004.1)', () => {
  it('AC-13004.1: 관리자면 앱 틀 없이 AI 컴퓨터 창만 그린다', async () => {
    const page = (await ComputerPage()) as ReactElement
    expect(page.type).toBe(ComputerWindow)
    expect(page.props).toEqual({})
    expect(guardPage).toHaveBeenCalledExactlyOnceWith('/admin')
    expect(redirect).not.toHaveBeenCalled()
    const html = renderToStaticMarkup(page)
    expect(html).toContain('AI를 켜고 있어요')
    expect(html).not.toMatch(/<(?:header|nav|button|a)\b/)
  })

  it.each([
    ['관리자가 아닌 원장', me('approved', false), '/dashboard'],
    ['데스크', { ...me(null, false), desk: { hospitalId: 'h1', hospitalName: '가나 정형외과의원' } }, '/sunap'],
    ['승인 대기', me('pending', true), '/pending'],
    ['병원 없음', me(null, true), '/signup'],
  ])('AC-13004.1: %s이면 다른 앱 주소로 보내고 보는 의원은 읽지 않는다', async (_who, who, to) => {
    read.mockResolvedValue(who)
    await expect(ComputerPage()).rejects.toThrow(`NEXT_REDIRECT ${to}`)
    expect(redirect).toHaveBeenCalledExactlyOnceWith(to)
    expect(view).not.toHaveBeenCalled()
  })

  it('AC-13004.1: 로그인이 풀렸으면 /login으로 보낸다', async () => {
    read.mockRejectedValue(new NotSignedInError())
    await expect(ComputerPage()).rejects.toThrow('NEXT_REDIRECT /login')
  })

  it('AC-13004.1: 관리자라도 다른 의원을 보는 중이면 /dashboard로 보낸다', async () => {
    view.mockResolvedValue({ hospitalId: 'h2', name: '다라 의원' })
    await expect(ComputerPage()).rejects.toThrow('NEXT_REDIRECT /dashboard')
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/dashboard')
  })

  it('AC-13004.1: 보는 의원을 읽지 못하면 열지 않고 그대로 던진다(오류 화면)', async () => {
    view.mockRejectedValue(new AdminViewReadError('읽기 실패'))
    await expect(ComputerPage()).rejects.toBeInstanceOf(AdminViewReadError)
  })

  it('AC-13004.1: 탭 이름은 시안 그대로 MediAi AI 컴퓨터이고, 요청마다 그린다', () => {
    expect(metadata.title).toBe('MediAi AI 컴퓨터')
    expect(dynamic).toBe('force-dynamic')
  })
})
