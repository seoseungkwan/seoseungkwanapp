// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuditDrug, AuditView, DrugInput } from '@/types/audit'
import { DrugTab } from './DrugTab'
import type { AuditState, UploadAsk } from './useAudit'

vi.mock('@/workers/auditClient', () => ({ createAuditClient: vi.fn() }))
vi.mock('@/lib/audit/drugSheet', () => ({
  drugSheet: (drug: AuditDrug, input: DrugInput, months: readonly string[]) => {
    const sum = (counts: Record<string, number>) => months.reduce((total, month) => total + (counts[month] ?? 0), 0)
    const bought = sum(drug.bought) * input.pack
    const left = input.start + bought - sum(drug.claimed)
    return { bought, claimed: sum(drug.claimed), left, over: left < 0 }
  },
}))

const SIX = ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07']
const drug = (key: string, name: string, cls: AuditDrug['cls'], claimed: AuditDrug['claimed'], bought: AuditDrug['bought'] = {}, unread = 0): AuditDrug => ({ key, name, cls, claimed, bought, unread })
const DRUGS = [
  drug('a', '가상리도카인주', 'local_anesthetic', { '2026-12': 7, '2026-11': 30, '2026-10': 20 }, { '2026-11': 10, '2026-10': 10 }),
  drug('b', '가상덱사주', 'steroid_injection', { '2026-11': 4 }, { '2026-11': 10 }),
  drug('c', '가상조영주', 'contrast', { '2026-11': 2 }, {}, 3),
]
const purchase: AuditView['purchase'] = { files: [{ name: '가상입고.xlsx', from: '2026-10-01', to: '2026-12-10' }], months: ['2026-10', '2026-11', '2026-12'], loose: 0 }
const view = (more: Partial<AuditView> = {}): AuditView => ({ months: SIX.map((month) => ({ month, state: 'done', visits: 100 })), ran: [], groups: [], drugs: DRUGS, purchase, ...more })
const NONE: AuditView['purchase'] = { files: [], months: [], loose: 0 }
function state(more: Partial<AuditState> = {}): AuditState {
  const seen = more.view === undefined ? view() : more.view
  return {
    today: '2026-12-17',
    period: { back: 6 },
    setPeriod: vi.fn(),
    months: SIX,
    left: [],
    scan: null,
    start: vi.fn(),
    stop: vi.fn(),
    view: seen,
    purchase: seen?.purchase ?? null,
    seenAt: null,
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
const row = (name: string) => screen.getByRole('button', { name }).closest('tr')!
const cells = (name: string) => within(row(name)).getAllByRole('cell').map((cell) => cell.textContent)
afterEach(cleanup)

describe('주사약 맞추기', () => {
  it('AC-15305.1: 세 갈래 약마다 청구한 수를 보이고, 고른 약의 달마다 수를 보인다. 수량을 못 읽은 줄과 자동차보험을 적는다', async () => {
    const user = userEvent.setup()
    render(<DrugTab audit={state({ view: view({ purchase: NONE }) })} />)
    for (const name of ['국소마취제', '스테로이드', '조영제']) expect(screen.getByRole('rowheader', { name })).toBeTruthy()
    expect(cells('가상리도카인주')[4]).toBe('57개')
    expect(cells('가상리도카인주')[6]).toBe('산 기록 없음')
    await user.click(screen.getByRole('button', { name: '가상리도카인주' }))
    const monthly = within(screen.getByRole('table', { name: '가상리도카인주, 달마다' }))
    expect(monthly.getAllByRole('columnheader').slice(1).map((head) => head.textContent)).toEqual(['7월', '8월', '9월', '10월', '11월', '12월', '합'])
    const claimed = monthly.getByRole('rowheader', { name: '청구한 것' }).closest('tr')!
    expect(within(claimed).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['0', '0', '0', '20', '30', '7', '57'])
    expect(screen.getByText(/수량을 못 읽은 청구 3줄/)).toBeTruthy()
    expect(screen.getByText(/자동차보험 처방도 섞여 있어요/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-15305.4: 엑셀이 맡고 살펴본 달만 견주고, 빠진 달과 이달을 적는다', () => {
    render(<DrugTab audit={state()} />)
    expect(cells('가상리도카인주').slice(3)).toEqual(['20개', '50개', '30개 모자람', '청구가 더 많음'])
    expect(cells('가상덱사주').slice(3)).toEqual(['10개', '4개', '6개', '모자라지 않음'])
    expect(screen.getByText(/견준 달: 2026년 10월 ~ 2026년 11월/)).toBeTruthy()
    expect(screen.getByText(/산 약 엑셀에 없는 달: 2026년 7월 · 2026년 8월 · 2026년 9월/)).toBeTruthy()
    expect(screen.getByText(/이달은 끝나지 않아 견주지 않아요/)).toBeTruthy()
  })

  it("AC-15305.4: 남아야 할 것이 0보다 작은 약은 '산 것보다 N 더 청구'로 맨 위에 알린다", () => {
    const { container } = render(<DrugTab audit={state()} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('주사약 2가지는 산 것보다 청구한 것이 더 많아요')
    expect(alert.textContent).toMatch(/가상리도카인주.*산 것보다 30 더 청구/)
    expect(alert.textContent).toMatch(/가상조영주.*산 것보다 2 더 청구/)
    expect(container.firstElementChild?.firstElementChild).toBe(alert)
    expect(cells('가상조영주')[6]).toBe('산 기록 없음')
  })

  it("AC-15305.5: '시작할 때 남은 것' · '한 포장에 든 수'를 고치면 결과가 바로 바뀐다", () => {
    function Screen() {
      const [inputs, setInputs] = useState<ReadonlyMap<string, DrugInput>>(new Map())
      return <DrugTab audit={state({ inputs, setInput: (key, input) => setInputs(new Map(inputs).set(key, input)) })} />
    }
    render(<Screen />)
    const start = screen.getByRole('spinbutton', { name: '가상리도카인주 시작할 때 남은 것' }) as HTMLInputElement
    const pack = screen.getByRole('spinbutton', { name: '가상리도카인주 한 포장에 든 수' }) as HTMLInputElement
    expect([start.value, pack.value]).toEqual(['0', '1'])
    fireEvent.change(start, { target: { value: '15' } })
    expect(cells('가상리도카인주')[5]).toBe('15개 모자람')
    fireEvent.change(pack, { target: { value: '5' } })
    expect(cells('가상리도카인주').slice(3)).toEqual(['100개', '50개', '65개', '모자라지 않음'])
    // 지우는 동안에는 처음 값으로 셈하고 칸은 비어 있다
    fireEvent.change(pack, { target: { value: '' } })
    expect(pack.value).toBe('')
    expect(cells('가상리도카인주')[3]).toBe('20개')
    fireEvent.blur(pack)
    expect(pack.value).toBe('1')
  })

  it('AC-15305.5: 겹친 파일은 나중 것만 썼다고, 가를 수 없는 파일은 받지 않았다고 알린다', () => {
    render(
      <DrugTab
        audit={state({
          upload: {
            busy: false,
            ask: null,
            notes: [
              { name: '가상1.xlsx', state: 'ok', lines: 12, unread: 3, from: '2026-10-01', to: '2026-11-30', overlap: true },
              { name: '가상2.xlsx', state: 'clash', from: '2026-11-01', to: '2026-11-15' },
            ],
          },
        })}
      />,
    )
    expect(screen.getByText(/가상1\.xlsx.*나중에 올린 이 파일만/)).toBeTruthy()
    expect(screen.getByText(/그 기간에 산 약을 한 번에 받아 올려 주세요/)).toBeTruthy()
    expect(screen.getByText(/가상2\.xlsx.*받지 않았어요/)).toBeTruthy()
    expect(screen.getByText(/가상1\.xlsx.*날짜나 수량을 못 읽은 3줄은 더하지 않았어요/)).toBeTruthy()
  })

  it('AC-15305.2: 끌어다 놓은 엑셀을 올리고, 못 여는 파일은 까닭을 보인다. 이을 약을 못 찾은 줄 수를 알린다', () => {
    const audit = state({
      view: view({ purchase: { ...purchase, loose: 4 } }),
      upload: { busy: false, ask: null, notes: [{ name: '못읽음.pdf', state: 'bad', code: 'E-AUDIT-FILE' }] },
    })
    render(<DrugTab audit={audit} />)
    const file = new File(['가상'], '가상입고.xlsx')
    fireEvent.drop(screen.getByRole('region', { name: '산 약 엑셀' }), { dataTransfer: { files: [file] } })
    expect(audit.addFiles).toHaveBeenCalledWith([file])
    expect(screen.getByText(/못읽음\.pdf.*산 약 엑셀을 읽지 못했어요/)).toBeTruthy()
    expect(screen.getByText(/가상입고\.xlsx/)).toBeTruthy()
    expect(screen.getByText(/청구한 약과 잇지 못한 줄 4개/)).toBeTruthy()
  })

  it('AC-15305.2: 칸을 못 찾으면 사람이 고른다. 날짜 칸이 없으면 그 파일의 달을 골라야 읽는다', async () => {
    const user = userEvent.setup()
    const result: UploadAsk['result'] = { state: 'pick', unread: 0, sheet: 1, header: 3, heads: ['품명', '들어온 수', ''], found: { name: 0 } }
    const audit = state({ view: null, left: SIX, upload: { busy: false, notes: [], ask: { name: '가상입고.csv', result } } })
    render(<DrugTab audit={audit} />)
    const form = within(screen.getByRole('region', { name: '칸 고르기' }))
    const read = form.getByRole('button', { name: '이 칸으로 읽기' }) as HTMLButtonElement
    expect((form.getByLabelText('약 이름 칸') as HTMLSelectElement).value).toBe('0')
    expect(read.disabled).toBe(true)
    await user.selectOptions(form.getByLabelText('수량 칸'), '1')
    expect(read.disabled).toBe(true)
    await user.selectOptions(form.getByLabelText('이 파일의 달'), '2026-11')
    await user.click(read)
    expect(audit.choose).toHaveBeenCalledWith({ sheet: 1, header: 3, cols: { name: 0, qty: 1 }, month: '2026-11' })
    await user.selectOptions(form.getByLabelText('날짜 칸'), '2')
    expect(form.queryByLabelText('이 파일의 달')).toBeNull()
    await user.click(read)
    expect(audit.choose).toHaveBeenLastCalledWith({ sheet: 1, header: 3, cols: { name: 0, qty: 1, date: 2 } })
    await user.click(form.getByRole('button', { name: '이 파일 빼기' }))
    expect(audit.skip).toHaveBeenCalledTimes(1)
  })

  it('AC-15303.6: 한 달도 못 읽었으면 청구한 수를 0으로 보이지 않고 아직 알 수 없다고 적는다', () => {
    // 진료가 없던 달이 섞여 있어도 같다
    const months = SIX.map((month) => ({ month, state: month === '2026-07' ? ('empty' as const) : ('failed' as const), visits: 0 }))
    const { container } = render(<DrugTab audit={state({ left: SIX, view: view({ months, drugs: [drug('b', '가상덱사주', 'steroid_injection', {}, { '2026-11': 10 })] }) })} />)
    expect(screen.getByText('읽은 달이 없어 아직 알 수 없어요.')).toBeTruthy()
    expect(container.textContent).not.toMatch(/0개|처방이 없어요|청구한 수만 보여요/)
    expect(screen.queryByRole('table')).toBeNull()
  })

  // 머리글만 있는 파일은 unread가 0이다
  it.each([7, 0])('AC-15305.2: 칸은 다 찾았는데 읽은 줄이 없으면(못 읽은 줄 %i), 칸 이름이 아니라 날짜 · 수량을 못 읽었다고 적는다', (unread) => {
    const result: UploadAsk['result'] = { state: 'pick', unread, sheet: 0, header: 0, heads: ['일자', '코드', '수량'], found: { date: 0, code: 1, qty: 2 } }
    render(<DrugTab audit={state({ upload: { busy: false, notes: [], ask: { name: '가상입고.xlsx', result } } })} />)
    const form = screen.getByRole('region', { name: '칸 고르기' })
    expect(form.textContent).toMatch(/날짜나 수량을 읽을 수 있는 줄이 없어요/)
    expect(form.textContent).not.toMatch(/칸 이름이 달라/)
  })

  it('AC-15305.6: 견준 표가 있으면 [엑셀 받기]로 받는다', async () => {
    const user = userEvent.setup()
    const audit = state()
    const { rerender } = render(<DrugTab audit={audit} />)
    await user.click(screen.getByRole('button', { name: '엑셀 받기' }))
    expect(audit.excel).toHaveBeenCalledWith('drug')
    rerender(<DrugTab audit={state({ view: view({ purchase: NONE }) })} />)
    expect((screen.getByRole('button', { name: '엑셀 받기' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
