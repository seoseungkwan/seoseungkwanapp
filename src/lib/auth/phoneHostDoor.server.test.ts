import { beforeEach, describe, expect, it, vi } from 'vitest'

// 폰을 이어 주는 쪽을 열기 전 계정 확인(specs/phone-always AC-19702.3 · AC-19702.4). 앱 틀(문지기 · 데스크 · 숨긴 탭 · 보는 중)과 같은 함수로 정한다.
// 실제 Supabase에 붙지 않고 읽기 함수만 바꿔 끼운다
const reads = vi.hoisted(() => ({ me: vi.fn(), rows: vi.fn(), view: vi.fn() }))
vi.mock('./hospital.server', async () => {
  class NotSignedInError extends Error {}
  class HospitalReadError extends Error {}
  return { NotSignedInError, HospitalReadError, readMe: reads.me }
})
vi.mock('./tabAccess.server', () => ({ readTabAccessRows: reads.rows }))
vi.mock('./adminView.server', () => ({ readAdminView: reads.view }))

import { HospitalReadError, NotSignedInError } from './hospital.server'
import { readPhoneHostDoor } from './phoneHostDoor.server'

const hospital = (status: string) => ({ id: 'h-1', name: '가상의원', status })
const OPEN = [{ path: '/claim', adminOnly: false }]

beforeEach(() => {
  reads.me.mockReset().mockResolvedValue({ email: 'a@example.com', hospital: hospital('approved'), isAdmin: false })
  reads.rows.mockReset().mockResolvedValue(OPEN)
  reads.view.mockReset().mockResolvedValue(null)
})

describe('AC-19702.3 · AC-19702.4 이어 주는 쪽의 문', () => {
  it('AC-19702.4: 승인된 원장이고 청구 탭이 보이는 계정만 연다', async () => {
    expect(await readPhoneHostDoor()).toEqual({ k: 'ok' })
  })

  it('AC-19702.3: 로그인이 없으면 로그인이 필요하다', async () => {
    reads.me.mockRejectedValue(new NotSignedInError('로그인하지 않았어요'))
    expect(await readPhoneHostDoor()).toEqual({ k: 'login' })
  })

  it('AC-19702.3: 서버에 닿지 못했으면 로그인을 모르는 것이다: 풀렸다고도 됐다고도 하지 않는다', async () => {
    reads.me.mockRejectedValue(new NotSignedInError('로그인하지 않았어요', { cause: Object.assign(new Error('fetch failed'), { name: 'AuthRetryableFetchError' }) }))
    expect(await readPhoneHostDoor()).toEqual({ k: 'unread' })
    reads.me.mockRejectedValue(new Error('쿠키를 읽지 못함'))
    expect(await readPhoneHostDoor()).toEqual({ k: 'unread' })
  })

  it('AC-19702.4: 로그인은 확인했는데 병원 · 숨긴 탭 · 보는 의원을 읽지 못했으면 막고 번호를 알린다', async () => {
    reads.rows.mockRejectedValue(new Error('탭 목록'))
    expect(await readPhoneHostDoor()).toEqual({ k: 'blocked', code: 'E-PAGE-FAILED' })
    reads.me.mockResolvedValue({ email: 'a@example.com', hospital: hospital('approved'), isAdmin: true })
    reads.view.mockRejectedValue(new Error('보는 의원'))
    expect(await readPhoneHostDoor()).toEqual({ k: 'blocked', code: 'E-PAGE-FAILED' })
    reads.me.mockRejectedValue(new HospitalReadError('내 병원을 읽지 못했어요'))
    expect(await readPhoneHostDoor()).toEqual({ k: 'blocked', code: 'E-PAGE-FAILED' })
  })

  it.each([
    ['가입 전', { hospital: null }],
    ['승인 전', { hospital: hospital('pending') }],
    ['거절', { hospital: hospital('rejected') }],
    ['데스크', { hospital: null, desk: { hospitalId: 'h-1', hospitalName: '가상의원' } }],
  ])('AC-19702.4: 청구 탭을 못 쓰는 계정(%s)은 막힌다', async (_, over) => {
    reads.me.mockResolvedValue({ email: 'a@example.com', isAdmin: false, ...over })
    expect(await readPhoneHostDoor()).toEqual({ k: 'blocked', code: 'E-AUTO-OTHER-BIT' })
  })

  it('AC-19702.4: 청구 탭이 관리자만 보는 탭이면 원장은 막히고 관리자는 연다', async () => {
    reads.rows.mockResolvedValue([{ path: '/claim', adminOnly: true }])
    expect(await readPhoneHostDoor()).toEqual({ k: 'blocked', code: 'E-PAGE-FAILED' })
    reads.me.mockResolvedValue({ email: 'a@example.com', hospital: hospital('approved'), isAdmin: true })
    expect(await readPhoneHostDoor()).toEqual({ k: 'ok' })
  })

  it('AC-19702.4: 관리자가 다른 의원을 보는 중이면 막힌다', async () => {
    reads.me.mockResolvedValue({ email: 'a@example.com', hospital: hospital('approved'), isAdmin: true })
    reads.view.mockResolvedValue({ hospitalId: 'h-2', name: '다른가상의원' })
    expect(await readPhoneHostDoor()).toEqual({ k: 'blocked', code: 'E-VIEW-READONLY' })
  })
})

// specs/phone-erp-uis AC-20002.3: 의사랑 이어 주는 쪽은 청구 탭이 아니라 ERP 마감을 쓸 수 있는 계정인지 본다. 병원 번호는 도우미 짝을 맞출 때 쓴다
describe('AC-20002.3 의사랑 이어 주는 쪽의 문(/erp)', () => {
  it('AC-20002.3: 승인된 원장이고 ERP 마감 탭이 보이면 열고 그 병원 번호를 준다. 청구 탭이 숨겨져 있어도 된다', async () => {
    reads.rows.mockResolvedValue([{ path: '/claim', adminOnly: true }, { path: '/erp', adminOnly: false }])
    expect(await readPhoneHostDoor('/erp')).toEqual({ k: 'ok', hospitalId: 'h-1' })
  })

  it.each([
    ['승인 전', { hospital: hospital('pending') }],
    ['데스크', { hospital: null, desk: { hospitalId: 'h-1', hospitalName: '가상의원' } }],
    ['병원이 없는 관리자', { hospital: null, isAdmin: true }],
  ])('AC-20002.3: 병원의 원장이 아니면(%s) 다른 의원 번호로 막힌다', async (_, over) => {
    reads.me.mockResolvedValue({ email: 'a@example.com', isAdmin: false, ...over })
    expect(await readPhoneHostDoor('/erp')).toEqual({ k: 'blocked', code: 'E-UIS-OTHER-CLINIC' })
  })

  it('AC-20002.3: ERP 마감이 관리자만 보는 탭이면 막히고, 다른 의원을 보는 중인 관리자도 막힌다', async () => {
    reads.rows.mockResolvedValue([{ path: '/erp', adminOnly: true }])
    expect(await readPhoneHostDoor('/erp')).toEqual({ k: 'blocked', code: 'E-PAGE-FAILED' })
    reads.me.mockResolvedValue({ email: 'a@example.com', hospital: hospital('approved'), isAdmin: true })
    expect(await readPhoneHostDoor('/erp')).toEqual({ k: 'ok', hospitalId: 'h-1' })
    reads.view.mockResolvedValue({ hospitalId: 'h-2', name: '다른가상의원' })
    expect(await readPhoneHostDoor('/erp')).toEqual({ k: 'blocked', code: 'E-VIEW-READONLY' })
  })
})
