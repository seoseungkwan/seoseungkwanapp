// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_OWN } from '@/lib/audit/own'
import type { AuditGroup, AuditView } from '@/types/audit'
import { titleOf } from './report'
import { RiskTab } from './RiskTab'
import type { AuditState } from './useAudit'

vi.mock('@/workers/auditClient', () => ({ createAuditClient: vi.fn() }))

const SIX = ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07']
const SELF = ['IJ-08', 'LA-25', 'IJ-18', 'LA-21', 'VF-01', 'IJ-10', 'LA-27']
const group = (ruleId: string, total: number, more: Partial<AuditGroup> = {}): AuditGroup => ({
  ruleId,
  title: `규칙표 이름 ${ruleId}`,
  message: `${ruleId} 이렇게 고쳐요`,
  basis: [],
  grade: '확인필요',
  kind: 'self',
  total,
  months: total > 0 ? { '2026-11': total } : {},
  last: total > 0 ? '2026-11' : '',
  rows: Array.from({ length: Math.min(total, 3) }, (_, i) => ({ key: `${ruleId}|가상${i}|2026-11-2${i}`, date: `2026-11-2${i}`, chart: `가상${i}`, name: `가상환자${i}`, detail: `걸린 내용 ${i}` })),
  ...more,
})
const COUNTS: Record<string, number> = { 'LA-25': 12, 'IJ-08': 5, 'VF-01': 1 }
const GROUPS = [
  ...SELF.map((ruleId) => group(ruleId, COUNTS[ruleId] ?? 0)),
  group('US-01', 40, { kind: 'rule', basis: [{ doc: '가상 고시', number: '제1호', effective: '2026-01-01', url: 'https://example.com/a' }] }),
  group('CL-17', 2, { kind: 'case' }),
]
const view = (more: Partial<AuditView> = {}): AuditView => ({
  months: SIX.map((month) => ({ month, state: 'done', visits: 100 })),
  ran: [],
  groups: GROUPS,
  drugs: [],
  purchase: { files: [], months: [], loose: 0 },
  ...more,
})
function state(more: Partial<AuditState> = {}): AuditState {
  return {
    today: '2026-12-17',
    period: { back: 6 },
    setPeriod: vi.fn(),
    months: SIX,
    left: [],
    scan: null,
    start: vi.fn(),
    stop: vi.fn(),
    view: view(),
    purchase: null,
    seenAt: new Date('2026-12-17T10:40:00Z').getTime(),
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
    ...more,
  }
}
const OWN = { value: EMPTY_OWN, code: null, change: vi.fn(), retry: vi.fn(), latest: async () => EMPTY_OWN }
function Screen({ audit, first = null }: { audit: AuditState; first?: string | null }) {
  const [rule, setRule] = useState<string | null>(first)
  return <RiskTab audit={audit} rule={rule} onRule={setRule} own={OWN} />
}
afterEach(cleanup)

describe('살펴보기 줄', () => {
  it('AC-15302.1 · AC-15302.4: 처음에는 기간을 고르고 [비트에서 살펴보기]를 누른다. 로그인 창과 저절로 올리기를 미리 적는다', async () => {
    const user = userEvent.setup()
    const audit = state({ view: null, left: SIX, seenAt: null })
    render(<Screen audit={audit} />)
    const period = within(screen.getByRole('group', { name: '살펴볼 기간' }))
    expect(period.getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
      ['최근 6달', 'true'],
      ['최근 1년', 'false'],
      ['최근 3년', 'false'],
    ])
    await user.click(period.getByRole('button', { name: '최근 3년' }))
    expect(audit.setPeriod).toHaveBeenCalledWith({ back: 36 })
    expect(screen.getByText(/비트 로그인 창이 뜰 수 있어요/)).toBeTruthy()
    expect(screen.getByText(/살펴보는 동안 저절로 올리기는 기다려요/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '비트에서 살펴보기' }))
    expect(audit.start).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/자율점검에서 걸렸던 항목/)).toBeNull()
  })

  it('AC-15302.1: 통보에서 넘어온 조사 기간을 그대로 보이고, 1년이 넘으면 기준이 달랐을 수 있다고 적는다', () => {
    const months = Array.from({ length: 14 }, (_, i) => `${i < 2 ? 2026 : 2025}-${String(i < 2 ? 2 - i : 14 - i).padStart(2, '0')}`)
    render(<Screen audit={state({ view: null, seenAt: null, period: { from: '2025-01', to: '2026-02' }, months, left: months })} />)
    expect(screen.getByRole('button', { name: '조사 기간' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/2025년 1월 ~ 2026년 2월/)).toBeTruthy()
    expect(screen.getByText(/그때 기준과 다를 수 있어요/)).toBeTruthy()
  })

  it('AC-15302.1 · AC-15302.3: 읽는 동안 읽은 달 수와 남은 시간, [멈추기]가 보인다', async () => {
    const user = userEvent.setup()
    const audit = state({ left: SIX.slice(2), scan: { month: '2026-10', done: 2, total: 6, leftMs: 4 * 60_000 } })
    render(<Screen audit={audit} />)
    expect(screen.getByRole('status').textContent).toMatch(/2026년 10월.*6달 중 2달.*약 4분/)
    await user.click(screen.getByRole('button', { name: '멈추기' }))
    expect(audit.stop).toHaveBeenCalledTimes(1)
  })

  it('AC-15302.2 · AC-15302.3: 멈춘 뒤에는 [이어서 살펴보기]이고, 못 읽은 달과 진료가 없는 달을 적는다', () => {
    const months = SIX.map((month) => ({ month, state: month === '2026-11' ? ('failed' as const) : month === '2026-10' ? ('empty' as const) : ('done' as const), visits: 100 }))
    render(<Screen audit={state({ left: ['2026-11'], view: view({ months }) })} />)
    expect(screen.getByRole('button', { name: '이어서 살펴보기' })).toBeTruthy()
    expect(screen.getByText('2026년 7월 ~ 2026년 12월 · 진료 600건 · 오늘 19:40에 살펴봄')).toBeTruthy()
    expect(screen.getByText(/못 읽은 달: 2026년 11월/)).toBeTruthy()
    expect(screen.getByText(/진료 없음: 2026년 10월/)).toBeTruthy()
  })

  it.each([
    ['E-HELPER-MISSING', /이 PC에서는 비트를 읽을 수 없어요/],
    ['E-HELPER-OLD', /도우미가 옛 판이에요/],
    ['E-BRIDGE-BUSY', /다른 창이 비트를 쓰고 있어요/],
  ])('AC-15302.6: %s의 까닭과 고치는 법, 번호를 보인다', (code, why) => {
    render(<Screen audit={state({ view: null, left: SIX, seenAt: null, code })} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(why)
    expect(alert.textContent).toContain(code)
    expect(within(alert).getByRole('link', { name: '비트 PC 연결 확인' }).getAttribute('href')).toBe('/claim/setup')
  })

  it('AC-15302.3: Worker가 죽었으면 읽은 것이 지워졌다고 알린다', () => {
    render(<Screen audit={state({ view: null, left: SIX, seenAt: null, code: 'E-AUDIT-FAILED', lost: true })} />)
    expect(screen.getByRole('alert').textContent).toMatch(/읽은 달 · 올린 엑셀 · 표시가 지워졌어요.*처음부터 다시.*E-AUDIT-FAILED/)
  })
})

describe('위험한 곳', () => {
  it("AC-15303.1: 자율점검 항목은 건수가 많은 차례이고 마지막으로 나온 달이 보인다. 0건은 '없음', 필름 중복은 '직접 확인'이다", () => {
    render(<Screen audit={state()} />)
    const list = within(screen.getByRole('region', { name: '자율점검에서 걸렸던 항목' }))
    const items = list.getAllByRole('listitem').map((item) => item.textContent ?? '')
    expect(items).toHaveLength(8)
    expect(items[0]).toContain(titleOf(group('LA-25', 0)))
    expect(items[0]).toMatch(/12건.*2026년 11월에도 있어요/)
    expect(items[1]).toMatch(/5건/)
    expect(items[2]).toMatch(/1건/)
    for (const item of items.slice(3, 7)) expect(item).toContain('없음')
    expect(items[7]).toMatch(/필름.*직접 확인/)
    expect(list.getAllByRole('button')).toHaveLength(3)
  })

  it("AC-15303.2: 그 밖의 점검 규칙은 접혀 있다가 누르면 펼쳐지고, 사례와 이어진 규칙은 따로 있다", async () => {
    const user = userEvent.setup()
    render(<Screen audit={state()} />)
    expect(screen.queryByRole('button', { name: /규칙표 이름 US-01/ })).toBeNull()
    const more = screen.getByRole('button', { name: /그 밖의 점검 규칙/ })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(more.textContent).toMatch(/1가지.*40건/)
    await user.click(more)
    expect(screen.getByRole('button', { name: /규칙표 이름 US-01/ })).toBeTruthy()
    expect(within(screen.getByRole('region', { name: '실사 사례와 이어진 규칙' })).getByRole('button', { name: /규칙표 이름 CL-17/ })).toBeTruthy()
  })

  it('AC-15303.3: 고르면 오른쪽에 고치는 법 · 근거 · 달마다 건수 · 환자 줄이 나온다. 처음에는 가장 많은 항목이다', async () => {
    const user = userEvent.setup()
    render(<Screen audit={state()} />)
    expect(within(screen.getByRole('region', { name: '고른 항목' })).getByText('LA-25 이렇게 고쳐요')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /그 밖의 점검 규칙/ }))
    await user.click(screen.getByRole('button', { name: /규칙표 이름 US-01/ }))
    const detail = within(screen.getByRole('region', { name: '고른 항목' }))
    expect(detail.getByRole('heading', { name: '규칙표 이름 US-01' })).toBeTruthy()
    expect(detail.getByText(/가상 고시 · 제1호/)).toBeTruthy()
    expect(detail.getByRole('link', { name: '원문 열기' }).getAttribute('rel')).toContain('noreferrer')
    expect(within(detail.getByRole('list', { name: '달마다 걸린 수' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['7월0건', '8월0건', '9월0건', '10월0건', '11월40건', '12월0건'])
    expect(detail.getByText('가상환자0')).toBeTruthy()
  })

  it('AC-15303.2: 사례 칸에서 넘어온 규칙이 접힌 묶음 안에 있으면 펼쳐서 보인다', () => {
    render(<Screen audit={state()} first="US-01" />)
    expect(screen.getByRole('button', { name: /규칙표 이름 US-01/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it("AC-15303.4: 표시는 화면을 떠나면 지워진다고 적고, 건수는 위반 판정이 아니라고 적는다", async () => {
    const user = userEvent.setup()
    const audit = state()
    render(<Screen audit={audit} />)
    expect(screen.getByText(/표시는 화면을 떠나면 지워져요/)).toBeTruthy()
    expect(screen.getByText(/건수는 위반 판정이 아니라 확인할 것/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '가상환자0 2026-11-20 잘못 청구' }))
    expect(audit.mark).toHaveBeenCalledWith('LA-25|가상0|2026-11-20', 'wrong')
  })

  it('AC-15303.5: [엑셀 받기]를 누르면 모든 걸린 줄의 엑셀을 받는다', async () => {
    const user = userEvent.setup()
    const audit = state()
    render(<Screen audit={audit} />)
    await user.click(screen.getByRole('button', { name: '엑셀 받기' }))
    expect(audit.excel).toHaveBeenCalledWith('risk')
  })

  it("AC-15303.6: 하나도 안 걸려도 문제가 없다고 쓰지 않고, 못 읽은 달을 요약에 적는다", () => {
    const months = SIX.map((month) => ({ month, state: month === '2026-09' ? ('failed' as const) : ('done' as const), visits: 100 }))
    const { container } = render(<Screen audit={state({ left: ['2026-09'], view: view({ months, groups: SELF.map((ruleId) => group(ruleId, 0)) }) })} />)
    expect(screen.getByText(/2026년 9월은 못 읽어서/)).toBeTruthy()
    expect(container.textContent).not.toMatch(/문제가 없|안전해|괜찮/)
  })

  it("AC-15303.6: 한 달도 못 읽었으면 아직 모른다고 적고, '없음' · 0건을 보이지 않는다", () => {
    const months = SIX.map((month) => ({ month, state: month === '2026-07' ? ('empty' as const) : ('failed' as const), visits: 0 }))
    const { container } = render(<Screen audit={state({ left: SIX.slice(0, 5), view: view({ months, groups: SELF.map((ruleId) => group(ruleId, 0)) }) })} />)
    expect(screen.getByText('읽은 달이 없어 아직 알 수 없어요')).toBeTruthy()
    expect(container.querySelector('dl')?.textContent).toBe('자율점검 항목에 걸린 수-한 달 평균-')
    expect(container.textContent).not.toMatch(/찾지 못했어요/)
    expect(screen.queryByText('없음')).toBeNull()
    expect((screen.getByRole('button', { name: '엑셀 받기' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-15303.4: 다시 살펴보니 걸리지 않아 뺀 잘못 청구 표시가 있으면 알린다', () => {
    const { rerender } = render(<Screen audit={state()} />)
    expect(screen.queryByText(/표시 \d+건을 뺐어요/)).toBeNull()
    rerender(<Screen audit={state({ dropped: 2 })} />)
    expect(screen.getByText(/'잘못 청구' 표시 2건을 뺐어요.*이미 청구한 것이면/)).toBeTruthy()
  })

  it("AC-15304.1: '잘못 청구'가 1건 이상일 때만 [자진신고서 만들기]를 누를 수 있다", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Screen audit={state({ marks: new Map([['LA-25|가상0|2026-11-20', 'ok']]) })} />)
    expect((screen.getByRole('button', { name: '자진신고서 만들기' }) as HTMLButtonElement).disabled).toBe(true)
    rerender(<Screen audit={state({ marks: new Map([['LA-25|가상0|2026-11-20', 'wrong']]) })} />)
    expect(screen.getByText("'잘못 청구'로 고른 1건")).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '자진신고서 만들기' }))
    expect(screen.getByRole('dialog', { name: '자진신고서 만들기' })).toBeTruthy()
  })

  it('AC-15304.1: 살펴보는 동안에는 건수가 바뀌므로 [자진신고서 만들기]를 누를 수 없다', () => {
    const marks = new Map([['LA-25|가상0|2026-11-20', 'wrong' as const]])
    render(<Screen audit={state({ marks, scan: { month: '2026-10', done: 2, total: 6, leftMs: null } })} />)
    expect((screen.getByRole('button', { name: '자진신고서 만들기' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
