// @vitest-environment jsdom
// '서류 챙기기' 칸과 저장(usePrep) (specs/audit-ready REQ-15306). Supabase 자리에는 가짜 저장을 둔다. 값은 모두 지어낸 것이다
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_PREP } from '@/lib/audit/prep'
import type { AuditPrep } from '@/types/auditPrep'
import { DocsTab } from './DocsTab'
import { usePrep } from './usePrep'

const store = vi.hoisted(() => ({ row: null as unknown, fail: false, saves: 0, /** 있으면 저장이 이것을 기다린다 */ hold: null as Promise<void> | null }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/auditPrep', () => ({
  readAuditPrep: async () => {
    if (store.fail) throw new Error('secret')
    return store.row
  },
  saveAuditPrep: async (_: unknown, change: (now: AuditPrep) => AuditPrep) => {
    store.saves += 1
    await store.hold
    if (store.fail) throw new Error('secret')
    return (store.row = change(store.row as AuditPrep))
  },
}))

const CHART = '진료기록부 · 엑스레이 사진 · 처방전'
const STAFF = '직원 입사 · 퇴사 · 근무 시간'
const saved = () => (store.row as AuditPrep).docs
const Screen = () => <DocsTab prep={usePrep()} />
const check = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: `${name} 챙김` })
const place = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name: `${name} 있는 곳` })
async function open() {
  render(<Screen />)
  await waitFor(() => expect(check(CHART).disabled).toBe(false))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-17T03:00:00Z') })
  Object.assign(store, { row: EMPTY_PREP, fail: false, saves: 0, hold: null })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('서류 챙기기', () => {
  it("AC-15306.1: 서류 다섯과 견주기 둘이 '언제 것'과 함께 나오고 산 서류와 현황은 그 앞 6달까지라고 적는다", async () => {
    await open()
    expect(screen.getAllByRole('checkbox')).toHaveLength(7)
    expect(screen.getByText('꼭 내야 하는 서류')).toBeTruthy()
    expect(screen.getByText('신고한 것과 실제가 같은지')).toBeTruthy()
    const rowOf = (name: string) => within(screen.getByText(name).closest('tr')!)
    expect(rowOf('약 · 재료 산 서류 (거래명세서, 구입 목록)').getByText('조사 기간 + 그 앞 6달')).toBeTruthy()
    expect(rowOf('병원 현황 · 직원 현황').getByText('조사 기간 + 그 앞 6달')).toBeTruthy()
    expect(rowOf(CHART).getByText('아직')).toBeTruthy()
  })

  it('AC-15306.2: 챙김은 누르는 대로, 있는 곳은 칸을 떠날 때 확인한 날과 함께 저장된다', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(check(CHART))
    await waitFor(() => expect(saved()).toEqual({ chart: { ok: true, place: '', day: '2026-12-17' } }))
    expect(screen.getByText('7가지 중 1가지를 챙겼어요')).toBeTruthy()
    await user.type(place(STAFF), ' 총무과 파일 2번 ')
    expect(store.saves).toBe(1)
    await user.tab()
    await waitFor(() => expect(saved().staff).toEqual({ ok: false, place: '총무과 파일 2번', day: '2026-12-17' }))
    expect(screen.getAllByText('12월 17일')).toHaveLength(2)
    await user.click(check(CHART))
    await waitFor(() => expect(saved().chart).toEqual({ ok: false, place: '', day: '' }))
  })

  it('AC-15306.2: 저장하지 못하면 적은 값은 남고 [다시 저장]으로 이어서 저장한다', async () => {
    const user = userEvent.setup()
    await open()
    store.fail = true
    await user.click(check(CHART))
    await user.type(place(STAFF), '총무과')
    await user.tab()
    expect((await screen.findByRole('alert')).textContent).toContain('E-AUDIT-PREP')
    expect(check(CHART).checked).toBe(true)
    expect(place(STAFF).value).toBe('총무과')
    store.fail = false
    await user.click(screen.getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(saved()).toMatchObject({ chart: { ok: true }, staff: { place: '총무과' } }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-15306.2: 저장하는 사이 또 바꿔도 마지막 값이 남는다', async () => {
    let free = () => {}
    await open()
    store.hold = new Promise((done) => (free = done))
    fireEvent.click(check(CHART))
    fireEvent.click(check(STAFF))
    fireEvent.click(check(CHART))
    expect(store.saves).toBe(1)
    await act(async () => free())
    await waitFor(() => expect(saved()).toMatchObject({ chart: { ok: false }, staff: { ok: true } }))
    expect(check(CHART).checked).toBe(false)
    expect(check(STAFF).checked).toBe(true)
  })

  it('AC-15306.2: 다른 컴퓨터에서 저장한 것이 보이고, 못 읽었으면 적지 못하게 두고 다시 불러온다', async () => {
    store.fail = true
    store.row = { ...EMPTY_PREP, docs: { chart: { ok: true, place: '서류함 2번', day: '2025-12-10' } } }
    render(<Screen />)
    expect((await screen.findByRole('alert')).textContent).toContain('E-AUDIT-PREP')
    expect(check(CHART).disabled).toBe(true)
    expect(screen.queryByText(/가지를 챙겼어요/)).toBeNull()
    store.fail = false
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await waitFor(() => expect(place(CHART).value).toBe('서류함 2번'))
    expect(check(CHART).checked).toBe(true)
    expect(screen.getByText('2025년 12월 10일')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-15306.3: 있는 곳에 전화 · 주민번호 · 메일 모양이 들면 보내지 않고 그 칸에 알린다. 100자까지다', async () => {
    const user = userEvent.setup()
    await open()
    const input = place(CHART)
    expect(input.maxLength).toBe(100)
    await user.type(input, '총무과 010-0000-1234')
    await user.tab()
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toMatch(/전화번호 · 주민번호 · 메일/)
    expect(input.value).toBe('총무과 010-0000-1234')
    expect(store.saves).toBe(0)
    await user.clear(input)
    await user.type(input, '총무과')
    await user.tab()
    await waitFor(() => expect(saved().chart.place).toBe('총무과'))
  })
})
