// @vitest-environment jsdom
// 실사 대비 화면 틀(specs/audit-ready REQ-15301). 칸마다의 일은 칸 시험이 보고, 여기서는 칸을 오가도 남는 것과 칸끼리 넘기는 것만 본다
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_PREP } from '@/lib/audit/prep'
import type { AuditView } from '@/types/audit'
import { AuditScreen } from './AuditScreen'
import { useAudit, type AuditState } from './useAudit'

vi.mock('./useAudit', () => ({ useAudit: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/auditPrep', () => ({ readAuditPrep: async () => EMPTY_PREP, saveAuditPrep: async (_: unknown, change: (now: typeof EMPTY_PREP) => typeof EMPTY_PREP) => change(EMPTY_PREP) }))
vi.mock('@/lib/storage/auditOwn', () => ({ readAuditOwn: async () => ({ items: [], cases: [] }), saveAuditOwn: async (_: unknown, change: (now: object) => object) => change({ items: [], cases: [] }) }))

const MONTHS = ['2026-12', '2026-11']
const VIEW: AuditView = {
  months: MONTHS.map((month) => ({ month, state: 'done', visits: 10 })),
  ran: ['VF-01', 'XR-01'],
  groups: ['IJ-08', 'XR-01'].map((ruleId) => ({
    ruleId,
    title: `규칙 ${ruleId}`,
    message: `${ruleId} 고치는 법`,
    basis: [],
    grade: '확인필요',
    kind: ruleId === 'IJ-08' ? 'self' : 'case',
    total: 2,
    months: { '2026-11': 2 },
    last: '2026-11',
    rows: [{ key: `${ruleId}|가상1|2026-11-02`, date: '2026-11-02', chart: '가상1', name: `가상환자 ${ruleId}`, detail: '지어낸 내용' }],
  })),
  drugs: [],
  purchase: { files: [], months: [], loose: 0 },
}
const setPeriod = vi.fn()
const AUDIT: AuditState = {
  today: '2026-12-17',
  period: { back: 6 },
  setPeriod,
  months: MONTHS,
  left: [],
  scan: null,
  start: vi.fn(),
  stop: vi.fn(),
  view: VIEW,
  purchase: VIEW.purchase,
  seenAt: 0,
  basic: false,
  readOnly: false,
  code: null,
  lost: false,
  marks: new Map(),
  mark: vi.fn(),
  dropped: 0,
  excel: vi.fn(),
  saving: false,
  excelCode: null,
  inputs: new Map(),
  setInput: vi.fn(),
  upload: { busy: false, notes: [], ask: null },
  addFiles: vi.fn(),
  choose: vi.fn(),
  skip: vi.fn(),
  clearFiles: vi.fn(),
  rxNames: async () => ({}),
}

beforeEach(() => {
  setPeriod.mockClear()
  vi.mocked(useAudit).mockReturnValue(AUDIT)
})
afterEach(cleanup)

const menu = () => within(screen.getByRole('group', { name: '실사 대비 안 메뉴' }))
const open = (name: string) => fireEvent.click(menu().getByRole('button', { name }))
const here = () => menu().getAllByRole('button', { pressed: true }).map((button) => button.textContent)

describe('실사 대비 화면', () => {
  it('AC-15301.1: 다섯 칸이 차례로 있고 위험한 곳부터 연다', () => {
    render(<AuditScreen />)
    expect(within(screen.getByRole('navigation', { name: '청구 안 메뉴' })).getByRole('link', { current: 'page' }).textContent).toBe('실사 대비')
    expect(menu().getAllByRole('button').map((button) => button.textContent)).toEqual(['위험한 곳', '주사약 맞추기', '서류 챙기기', '통보 받았을 때', '실사 사례'])
    expect(here()).toEqual(['위험한 곳'])
    expect(screen.queryByRole('region', { name: '서류 챙기기' })).toBeNull()
  })

  it('AC-15301.1: 칸을 옮겼다 와도 저장되지 않은 글까지 남는다', async () => {
    render(<AuditScreen />)
    open('서류 챙기기')
    const place = screen.getAllByPlaceholderText<HTMLInputElement>('어디 있는지 적어 두세요')[0]
    await vi.waitFor(() => expect(place.disabled).toBe(false))
    // 전화번호 모양이라 저장하지 않고 칸에만 남는 글
    fireEvent.change(place, { target: { value: '창고 010-0000-0000' } })
    fireEvent.blur(place)
    open('실사 사례')
    open('서류 챙기기')
    expect(screen.getAllByPlaceholderText<HTMLInputElement>('어디 있는지 적어 두세요')[0].value).toBe('창고 010-0000-0000')
  })

  it('AC-15307.3: 통보 칸의 [그 기간 살펴보기]는 조사 기간을 정하고 위험한 곳을 연다', async () => {
    render(<AuditScreen />)
    open('통보 받았을 때')
    const put = (name: string, value: string) => {
      const input = screen.getByLabelText<HTMLInputElement>(name)
      fireEvent.change(input, { target: { value } })
      fireEvent.blur(input)
    }
    await vi.waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('조사하는 진료 기간 첫 달').disabled).toBe(false))
    put('조사하는 진료 기간 첫 달', '2026-03')
    put('조사하는 진료 기간 끝 달', '2026-08')
    fireEvent.click(screen.getByRole('button', { name: '그 기간 살펴보기' }))
    expect(setPeriod.mock.calls).toEqual([[{ from: '2026-03', to: '2026-08' }]])
    expect(here()).toEqual(['위험한 곳'])
  })

  it('AC-15308.2: 사례의 [우리 의원 2건 보기]는 위험한 곳에서 그 규칙의 환자를 연다', () => {
    render(<AuditScreen />)
    expect(screen.queryByText('가상환자 XR-01')).toBeNull()
    open('실사 사례')
    fireEvent.click(screen.getByRole('button', { name: '우리 의원 2건 보기' }))
    expect(here()).toEqual(['위험한 곳'])
    expect(screen.getByText('가상환자 XR-01')).toBeTruthy()
  })
})
