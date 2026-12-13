// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Hospital, Me } from '@/lib/auth/hospital.server'
import { currentMe } from '../currentMe.server'
import MediaiPage, { dynamic, metadata } from './page'

// /mediai 페이지(specs/mediai AC-13005.1 · AC-13006.1). 화면 자체는 components/mediai 시험이, 탭 · 문지기는 shell 시험이 본다.
// 여기서는 탭 이름 · 요청마다 그리기 · 앱 틀과 같은 요청 캐시(currentMe)로 관리자인지만 넘기는지 본다
const { MediaiScreen } = vi.hoisted(() => ({ MediaiScreen: vi.fn<(props: Record<string, unknown>) => null>(() => null) }))
vi.mock('@/components/mediai/MediaiScreen', () => ({ MediaiScreen }))
vi.mock('../currentMe.server', () => ({ currentMe: vi.fn() }))

const SOURCE = readFileSync(join(process.cwd(), 'src/app/(app)/mediai/page.tsx'), 'utf8')
const HOSPITAL: Hospital = {
  id: 'h1',
  name: '가나 정형외과의원',
  applicantName: '홍길동',
  phone: null,
  email: 'owner@example.com',
  status: 'approved',
  createdAt: '2026-10-28T01:23:45+00:00',
}

async function propsFor(me: Me) {
  vi.mocked(currentMe).mockResolvedValue(me)
  render(await MediaiPage())
  expect(MediaiScreen).toHaveBeenCalledTimes(1)
  return MediaiScreen.mock.calls[0]![0]
}

beforeEach(() => {
  MediaiScreen.mockClear()
  vi.mocked(currentMe).mockReset()
})
afterEach(() => cleanup())

describe('/mediai 페이지', () => {
  it('AC-13005.1: 탭 이름은 MediAi이고 요청마다 그린다', () => {
    expect(metadata.title).toBe('MediAi')
    expect(dynamic).toBe('force-dynamic')
    expect(SOURCE).not.toMatch(/NotReadyScreen|notReadyFeature/)
  })

  it('AC-13006.1 · AC-13404.1: 승인된 병원 줄이 있는 관리자만 isAdmin 참이고, 그 밖에는 자기 병원 이름만 넘긴다', async () => {
    expect(await propsFor({ email: 'admin@example.com', hospital: HOSPITAL, isAdmin: true })).toEqual({ isAdmin: true, hospitalName: HOSPITAL.name })
    expect(SOURCE).not.toMatch(/guardPage|supabase|hospitalId/)
  })

  it.each<[string, Me]>([
    ['관리자가 아닌 원장', { email: 'owner@example.com', hospital: HOSPITAL, isAdmin: false }],
    ['승인 전 병원의 관리자 줄', { email: 'admin@example.com', hospital: { ...HOSPITAL, status: 'pending' }, isAdmin: true }],
  ])('AC-13006.1: %s는 isAdmin 거짓이다', async (_who, me) => {
    expect(await propsFor(me)).toEqual({ isAdmin: false, hospitalName: HOSPITAL.name })
  })

  it('AC-13404.1: 병원 줄이 없으면 이름은 null이다', async () => {
    expect(await propsFor({ email: 'admin@example.com', hospital: null, isAdmin: true })).toEqual({ isAdmin: false, hospitalName: null })
  })
})
