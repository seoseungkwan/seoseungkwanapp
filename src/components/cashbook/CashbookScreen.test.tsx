// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bookRows } from '@/lib/cashbook/book'
import { careRows } from '@/lib/cashbook/care'
import { SAMPLE_TODAY, sampleCodes, sampleData } from '@/lib/cashbook/fixture'
import { monthSum } from '@/lib/cashbook/month'
import { errorInfo } from '@/lib/errors'
import { CashbookStoreError } from '@/lib/storage/cashbook'
import type { CashData, CashFixedInput, CashLineInput, CashRecipe } from '@/types/cashbook'
import { CashbookScreen } from './CashbookScreen'

// 수입지출 화면 틀(specs/cashbook REQ-13508 · AC-13512.1, design.md §6): 달 고르기 · 안쪽 메뉴 · 읽는 중 · 실패 · 엑셀 · 쪽지.
// 한눈에 속은 home/HomeView.test.tsx, 읽기 · 저장은 useCashbook.test.tsx가 본다. 서버 · 엑셀은 가짜다

const mocks = vi.hoisted(() => ({ load: vi.fn(), loadCodes: vi.fn(), download: vi.fn(), saveLine: vi.fn(), setSkip: vi.fn(), saveFixed: vi.fn(), saveRecipe: vi.fn(), saveGoal: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/cashbook', async (original) => ({
  ...(await original<typeof import('@/lib/storage/cashbook')>()),
  createCashbookStore: () => mocks,
}))
vi.mock('@/lib/cashbook/excel', () => ({ downloadCashbook: mocks.download }))

const NOV = '2026-11'
const dataOf = (from: string, to: string): CashData => ({ ...sampleData(), from, to })
const KST_NOON = Date.UTC(2026, 11, 14, 3)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: KST_NOON })
  vi.stubGlobal('scrollTo', vi.fn())
  mocks.load.mockImplementation(async (from: string, to: string) => dataOf(from, to))
  mocks.loadCodes.mockResolvedValue(sampleCodes())
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

const open = async () => {
  render(<CashbookScreen />)
  await act(async () => {})
  return userEvent.setup()
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const menu = () => within(screen.getByRole('group', { name: '수입지출 안쪽 메뉴' })).getAllByRole('button')
const picked = () => menu().filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)
const numbers = (month: string) => screen.queryByRole('region', { name: `${month} 숫자` })
// 쪽지 = 공용 알림 띠(ui-mockb AC-17208.2): 뜰 때만 role=status가 있다. 없으면 빈 글
const note = () => screen.queryByRole('status')?.textContent ?? ''

describe('달 고르기와 안쪽 메뉴 (AC-13508.1)', () => {
  it('AC-13508.1: 처음 열면 지난달의 한눈에이고 안쪽 메뉴는 넷이다', async () => {
    await open()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('수입지출')
    expect(screen.getByText('의원에 들어온 돈과 나간 돈, 남은 돈을 달마다 봐요.')).toBeTruthy()
    expect(screen.getByText('2026년 11월')).toBeTruthy()
    expect(menu().map((b) => b.textContent)).toEqual(['한눈에', '장부', '달마다 나가는 돈', '치료별 재료비'])
    expect(picked()).toEqual(['한눈에'])
    expect(numbers('11월')).toBeTruthy()
    expect(mocks.load.mock.calls).toEqual([['2026-05', '2026-12']])
    expect(mocks.loadCodes.mock.calls).toEqual([[NOV]])
  })

  it('AC-13508.1: [◀][▶]로 달을 바꾸고 이번 달 다음으로는 못 간다. 읽은 달이면 다시 읽지 않는다', async () => {
    const user = await open()
    expect(button('다음 달').disabled).toBe(false)
    await user.click(button('다음 달'))
    expect(screen.getByText('2026년 12월')).toBeTruthy()
    expect(numbers('12월')).toBeTruthy()
    expect(button('다음 달').disabled).toBe(true)
    await user.click(button('앞 달'))
    await user.click(button('앞 달'))
    expect(numbers('10월')).toBeTruthy()
    expect(mocks.load).toHaveBeenCalledTimes(1)
  })

  it('AC-13508.1: 안 읽은 앞 달로 가면 읽는 동안 앞 달 숫자를 새 달 이름으로 보이지 않는다', async () => {
    const user = await open()
    for (let i = 0; i < 5; i++) await user.click(button('앞 달'))
    expect(numbers('6월')).toBeTruthy()
    let answer!: (data: CashData) => void
    mocks.load.mockReturnValueOnce(new Promise<CashData>((resolve) => (answer = resolve)))
    await user.click(button('앞 달'))
    expect(screen.getByText('2026년 5월')).toBeTruthy()
    expect(screen.queryByRole('region')).toBeNull()
    expect(screen.getByText('수입지출을 불러오는 중이에요')).toBeTruthy()
    expect(button('엑셀로 받기').disabled).toBe(true)
    await act(async () => answer(dataOf('2025-11', '2026-12')))
    expect(numbers('5월')).toBeTruthy()
  })

  it('AC-13508.5: 막대를 누르면 그 달로 바뀐다', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: /^8월 들어온 돈/ }))
    expect(screen.getByText('2026년 8월')).toBeTruthy()
    expect(numbers('8월')).toBeTruthy()
  })

  it('AC-13508.1: 안쪽 메뉴를 고르면 그 화면 자리로 바뀌고 달은 그대로다. [모두 보기]는 치료별 재료비로 간다', async () => {
    const user = await open()
    await user.click(button('장부'))
    expect(picked()).toEqual(['장부'])
    expect(numbers('11월')).toBeNull()
    expect(screen.getByText('2026년 11월')).toBeTruthy()
    await user.click(button('한눈에'))
    await user.click(button('모두 보기'))
    expect(picked()).toEqual(['치료별 재료비'])
  })
})

describe('처음 열기와 실패 (AC-13508.4 · AC-13508.6)', () => {
  it("AC-13508.4: 달마다 나가는 돈과 직접 적은 줄이 하나도 없으면 '세 가지만 하면 다 보여요'이고 [적기]로 그 화면에 간다", async () => {
    mocks.load.mockImplementation(async (from: string, to: string) => ({ ...dataOf(from, to), fixed: [], lines: [] }))
    const user = await open()
    expect(screen.getByRole('heading', { name: '세 가지만 하면 다 보여요' })).toBeTruthy()
    expect(numbers('11월')).toBeNull()
    await user.click(button('달마다 나가는 돈 적기'))
    expect(picked()).toEqual(['달마다 나가는 돈'])
  })

  it('AC-13508.4: 둘 가운데 하나라도 있으면 한눈에다', async () => {
    mocks.load.mockImplementation(async (from: string, to: string) => ({ ...dataOf(from, to), fixed: [] }))
    await open()
    expect(numbers('11월')).toBeTruthy()
  })

  it('AC-13508.6: 못 읽으면 오류 카드와 [다시 불러오기]이고 숫자를 그리지 않는다. 다시 읽으면 보인다', async () => {
    mocks.load.mockRejectedValueOnce(new CashbookStoreError('E-CASH-READ'))
    const user = await open()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(errorInfo('E-CASH-READ').what)
    expect(alert.textContent).toContain('E-CASH-READ')
    expect(screen.queryByRole('region')).toBeNull()
    expect(document.body.textContent).not.toMatch(/0원|세 가지만/)
    expect(button('엑셀로 받기').disabled).toBe(true)
    await user.click(button('다시 불러오기'))
    expect(screen.queryByRole('alert')).toBeNull()
    await waitFor(() => expect(numbers('11월')).toBeTruthy())
  })
})

describe('엑셀로 받기 · 쪽지 (AC-13512.1)', () => {
  it('AC-13512.1: 화면과 같은 달 · 같은 셈으로 엑셀을 만들고 파일 이름을 쪽지로 알린다. 쪽지는 1.8초 뒤 사라진다', async () => {
    const user = await open()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: KST_NOON })
    await act(async () => button('엑셀로 받기').click())
    await act(async () => vi.dynamicImportSettled())
    const data = dataOf('2026-05', '2026-12')
    expect(mocks.download).toHaveBeenCalledExactlyOnceWith({
      month: NOV,
      sum: monthSum(data, NOV, SAMPLE_TODAY),
      rows: bookRows(data, NOV),
      care: careRows(sampleCodes(), data),
    })
    expect(note()).toContain('수입지출_2026-11.xlsx')
    act(() => void vi.advanceTimersByTime(1799))
    expect(note()).not.toBe('')
    act(() => void vi.advanceTimersByTime(1))
    expect(note()).toBe('')
    expect(user).toBeTruthy()
  })

  it('AC-13512.1: 치료 자료를 못 읽었으면 그 시트만 못 읽음으로 준다', async () => {
    mocks.loadCodes.mockRejectedValue(new CashbookStoreError('E-CASH-READ'))
    const user = await open()
    await user.click(button('엑셀로 받기'))
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1))
    expect(mocks.download.mock.calls[0]![0]).toMatchObject({ month: NOV, care: null })
  })

  it('AC-13512.1: 만들다 실패하면 실패했다고 말하고 다시 누를 수 있다', async () => {
    mocks.download.mockImplementationOnce(() => {
      throw new Error('disk')
    })
    const user = await open()
    await user.click(button('엑셀로 받기'))
    await waitFor(() => expect(note()).toContain('엑셀을 만들지 못했어요. 다시 눌러 주세요'))
    expect(note()).not.toContain('disk')
    await user.click(button('엑셀로 받기'))
    await waitFor(() => expect(note()).toContain('수입지출_2026-11.xlsx'))
  })
})

// 네 화면 잇기(TASK-8): 한 화면에서 저장하면 다시 읽지 않아도 다른 화면 숫자가 같은 값이 된다
describe('네 화면 잇기 (AC-13509.1 · AC-13510.2 · AC-13511.1 · AC-13512.1)', () => {
  const outOf = () => within(numbers('11월')!).getByText('나간 돈').closest('div')!.textContent

  it('AC-13509.1·AC-13508.1: 장부에서 넣은 줄이 장부에 바로 보이고 한눈에 나간 돈과 엑셀에도 들어간다. 다시 읽지 않는다', async () => {
    mocks.saveLine.mockImplementation(async (line: CashLineInput) => ({ id: 'new-line', ...line }))
    const user = await open()
    const before = outOf()
    await user.click(button('장부'))
    const form = within(screen.getByRole('form', { name: '장부에 넣기' }))
    // 항목을 안 고르고 넣어도 직원 급여 · 재료비로 들어가 남은 돈 · 비율을 바꾸지 않게 처음 항목은 '그 밖의 지출'이다
    expect(form.getByLabelText<HTMLSelectElement>('항목').value).toBe('그 밖의 지출')
    await user.type(form.getByLabelText('내용'), '에어컨 수리')
    await user.type(form.getByLabelText('금액(원)'), '7000000')
    await user.click(form.getByRole('button', { name: '넣기' }))
    expect(mocks.saveLine).toHaveBeenCalledTimes(1)
    expect(note()).toContain('장부에 넣었어요')
    expect(within(screen.getByRole('table', { name: '11월 장부' })).getByText('에어컨 수리')).toBeTruthy()
    await user.click(button('한눈에'))
    expect(outOf()).not.toBe(before)
    await user.click(button('엑셀로 받기'))
    await waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1))
    expect(mocks.download.mock.calls[0]![0].rows.some((row: { text: string }) => row.text === '에어컨 수리')).toBe(true)
    expect(mocks.load).toHaveBeenCalledTimes(1)
  })

  it('AC-13509.1: 다른 달 날짜로 넣으면 그 달 장부로 간다', async () => {
    mocks.saveLine.mockImplementation(async (line: CashLineInput) => ({ id: 'new-line', ...line }))
    const user = await open()
    await user.click(button('장부'))
    const form = within(screen.getByRole('form', { name: '장부에 넣기' }))
    const day = form.getByLabelText('날짜')
    await user.clear(day)
    await user.type(day, '2026-10-05')
    await user.type(form.getByLabelText('금액(원)'), '5000')
    await user.click(form.getByRole('button', { name: '넣기' }))
    expect(screen.getByText('2026년 10월')).toBeTruthy()
    expect(screen.getByRole('table', { name: '10월 장부' })).toBeTruthy()
  })

  it('AC-13510.2: 달마다 나가는 돈에서 더한 항목이 그 달 장부에 저절로 들어간다', async () => {
    mocks.saveFixed.mockImplementation(async (fixed: CashFixedInput) => ({ id: 'new-fixed', ...fixed }))
    const user = await open()
    await user.click(button('달마다 나가는 돈'))
    await user.click(button('항목 더하기'))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('항목'), '정수기 렌탈')
    await user.type(dialog.getByLabelText(/금액/), '99000')
    await user.click(dialog.getByRole('button', { name: '저장' }))
    expect(mocks.saveFixed).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(button('장부'))
    await user.click(screen.getByRole('button', { name: /앞부분 더 보기/ }))
    expect(within(screen.getByRole('table', { name: '11월 장부' })).getAllByText(/정수기 렌탈/).length).toBeGreaterThan(0)
  })

  it('AC-13511.1: 치료별 재료비가 그달 처방으로 보이고, 고친 재료가 한눈에의 비율에도 든다', async () => {
    mocks.saveRecipe.mockImplementation(async (recipe: CashRecipe) => recipe)
    const user = await open()
    await user.click(button('모두 보기'))
    await user.click(within(screen.getByText('콜라겐 주사').closest('tr')!).getByRole('button', { name: /재료 고치기/ }))
    const dialog = within(screen.getByRole('dialog'))
    await user.click(dialog.getAllByRole('button', { name: /지우기/ })[0]!)
    await user.click(dialog.getByRole('button', { name: '저장' }))
    expect(mocks.saveRecipe).toHaveBeenCalledTimes(1)
    await user.click(button('한눈에'))
    expect(document.body.textContent).not.toContain('41.3%')
    expect(mocks.loadCodes).toHaveBeenCalledTimes(1)
  })

  it('AC-13511.1: 치료 자료를 못 읽었으면 그 화면만 실패이고 [다시 불러오기]가 그것만 다시 읽는다', async () => {
    mocks.loadCodes.mockRejectedValueOnce(new CashbookStoreError('E-CASH-READ'))
    const user = await open()
    expect(numbers('11월')).toBeTruthy()
    await user.click(button('치료별 재료비'))
    await user.click(button('다시 불러오기'))
    await waitFor(() => expect(screen.getByText('콜라겐 주사')).toBeTruthy())
    expect(mocks.loadCodes).toHaveBeenCalledTimes(2)
    expect(mocks.load).toHaveBeenCalledTimes(1)
  })
})
