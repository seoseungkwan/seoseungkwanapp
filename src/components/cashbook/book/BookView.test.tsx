// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_TODAY, sampleData } from '@/lib/cashbook/fixture'
import { itemChoices } from '@/lib/cashbook/items'
import type { Cashbook, CashData, CashSay, SaveResult } from '@/types/cashbook'
import { BookView } from './BookView'

// 장부 화면(specs/cashbook REQ-13509, design.md §6, 시안 docs/mockups/cashbook의 book() · bookEvents()).
// 자료 훅 대신 Host가 가짜 Cashbook을 쥔다: 저장이 'ok'면 훅처럼 그 줄만 바꿔 다시 그린다

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const NOV = '2026-11'
const DEC = '2026-12'
const FAILED = '저장하지 못했어요. 다시 눌러 주세요'
const BLOCKED = '전화번호나 주민번호처럼 보이는 글은 저장하지 않아요'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}

function setup({ month: first = NOV, data: start = sampleData() }: { month?: string; data?: CashData } = {}) {
  const say = vi.fn<CashSay>()
  const onMonth = vi.fn<(month: string) => void>()
  const saveLine = vi.fn<Cashbook['saveLine']>(async () => 'ok')
  const deleteLine = vi.fn<Cashbook['deleteLine']>(async () => 'ok')
  const toggleSkip = vi.fn<Cashbook['toggleSkip']>(async () => 'ok')
  const none = async (): Promise<SaveResult> => 'failed'
  let goTo: (month: string) => void = () => undefined
  let count = 0
  function Host() {
    const [data, setData] = useState(start)
    const [month, setMonth] = useState(first)
    goTo = setMonth
    const book: Cashbook = {
      state: 'ready', data, reload: () => undefined, saveFixed: none, deleteFixed: none, saveRecipe: none, saveCares: none, saveGoal: none, // prettier-ignore
      async saveLine(input, id) {
        const result = await saveLine(input, id)
        const line = { ...input, id: id ?? `new-${++count}` }
        if (result === 'ok') setData((now) => ({ ...now, lines: id === undefined ? [...now.lines, line] : now.lines.map((l) => (l.id === id ? line : l)) }))
        return result
      },
      async deleteLine(id) {
        const result = await deleteLine(id)
        if (result === 'ok') setData((now) => ({ ...now, lines: now.lines.filter((l) => l.id !== id) }))
        return result
      },
      async toggleSkip(skip, on) {
        const result = await toggleSkip(skip, on)
        if (result === 'ok') setData((now) => ({ ...now, skips: on ? [...now.skips, skip] : now.skips.filter((s) => !(s.month === skip.month && s.key === skip.key)) }))
        return result
      },
    }
    const move = (next: string) => {
      onMonth(next)
      setMonth(next)
    }
    return <BookView data={data} month={month} today={SAMPLE_TODAY} book={book} onMonth={move} say={say} />
  }
  render(<Host />)
  return { user: userEvent.setup(), say, onMonth, saveLine, deleteLine, toggleSkip, goTo: (month: string) => act(() => goTo(month)) }
}

// ── 넣는 줄 ──
const form = () => within(screen.getByRole('form', { name: '장부에 넣기' }))
const dayBox = () => form().getByLabelText<HTMLInputElement>('날짜')
const itemBox = () => form().getByLabelText<HTMLSelectElement>('항목')
const memoBox = () => form().getByLabelText<HTMLInputElement>('내용')
const wonBox = () => form().getByLabelText<HTMLInputElement>('금액(원)')
const addButton = () => form().getByRole('button', { name: '넣기' })
const setDay = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } })
// ── 표 ──
const table = () => screen.getByRole('table')
const days = () => within(table()).queryAllByRole('rowheader').map((cell) => cell.textContent)
const rowOf = (text: string) => within(table()).getByText(text).closest('tr') as HTMLTableRowElement
const cells = (row: HTMLElement) => [...row.querySelectorAll('td')].map((cell) => cell.textContent)
const rowButton = (text: string, name: string) => within(rowOf(text)).getByRole('button', { name: new RegExp(`${name}$`) })
const bodyRows = () => within(table()).getAllByRole('row').filter((row) => row.querySelectorAll('td').length === 6)
const totals = () => screen.getByText(/들어온 돈 .*나간 돈/, { selector: 'p' }).textContent

describe('넣는 줄 (AC-13509.1)', () => {
  it('AC-13509.1: 처음에는 나간 돈 · 그 달 마지막 날(이번 달이면 오늘) · 기본 항목 이름 + 달마다 항목 이름이고, 달을 바꾸면 날짜만 따라 바뀐다', async () => {
    const { user, goTo } = setup()
    expect(form().getByRole('button', { name: '나간 돈' }).getAttribute('aria-pressed')).toBe('true')
    expect(dayBox().value).toBe('2026-11-30')
    expect([...itemBox().options].map((o) => o.value)).toEqual(itemChoices('out', sampleData().fixed))
    expect(memoBox().placeholder).toBe('예: 에어컨 수리')
    expect(wonBox().value).toBe('')
    await user.type(memoBox(), '에어컨 수리')
    await user.type(wonBox(), '380000')
    goTo(DEC)
    expect(dayBox().value).toBe(SAMPLE_TODAY)
    goTo('2026-09')
    expect(dayBox().value).toBe('2026-09-30')
    expect([memoBox().value, wonBox().value]).toEqual(['에어컨 수리', '380,000'])
  })

  it('AC-13509.1: 적고 [넣기]를 누르면 저장되고, 장부 · 합계가 바로 바뀌고, 쪽지가 뜨고, 내용 · 금액이 비고, 거르기는 모두로 간다', async () => {
    const { user, say, saveLine, onMonth } = setup()
    expect(totals()).toBe('11월 들어온 돈 214,000,000원 · 나간 돈 160,109,000원')
    await user.click(within(screen.getByRole('group', { name: '볼 줄' })).getByRole('button', { name: '들어온 돈' }))
    await user.selectOptions(itemBox(), '수리 · 집기')
    await user.type(memoBox(), '  에어컨 수리 ')
    await user.type(wonBox(), '380000')
    await user.click(addButton())
    expect(saveLine).toHaveBeenCalledExactlyOnceWith({ day: '2026-11-30', kind: 'out', item: '수리 · 집기', memo: '에어컨 수리', amount: 380_000 }, undefined)
    expect(say).toHaveBeenCalledExactlyOnceWith('장부에 넣었어요')
    expect(onMonth).not.toHaveBeenCalled()
    expect(cells(rowOf('에어컨 수리')).slice(0, 5)).toEqual(['수리 · 집기', '에어컨 수리', '', '380,000', '직접 적음'])
    expect(totals()).toBe('11월 들어온 돈 214,000,000원 · 나간 돈 160,489,000원')
    expect([memoBox().value, wonBox().value]).toEqual(['', ''])
  })

  it('AC-13509.1: 들어온 돈을 고르면 항목이 들어온 돈 이름으로 바뀌고 들어온 돈 칸에 적힌다. Enter로도 넣는다', async () => {
    const { user, saveLine } = setup()
    await user.click(form().getByRole('button', { name: '들어온 돈' }))
    expect([...itemBox().options].map((o) => o.value)).toEqual(['그 밖의 수입', '이자 수입', '임대 수입'])
    await user.selectOptions(itemBox(), '임대 수입')
    await user.type(wonBox(), '700000{Enter}')
    expect(saveLine).toHaveBeenCalledExactlyOnceWith({ day: '2026-11-30', kind: 'in', item: '임대 수입', memo: '', amount: 700_000 }, undefined)
    expect(cells(rowOf('임대 수입')).slice(0, 5)).toEqual(['임대 수입', '–', '700,000', '', '직접 적음'])
    expect(totals()).toBe('11월 들어온 돈 214,700,000원 · 나간 돈 160,109,000원')
  })

  it.each(['', '0'])("AC-13509.1: 금액이 '%s'이면 보내지 않고 '금액을 적어 주세요'라고 알리며 금액 칸에 초점을 둔다", async (typed) => {
    const { user, say, saveLine } = setup()
    if (typed) await user.type(wonBox(), typed)
    await user.type(memoBox(), '에어컨 수리')
    await user.click(addButton())
    expect(say).toHaveBeenCalledExactlyOnceWith('금액을 적어 주세요', 'bad')
    expect(saveLine).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(wonBox())
    expect(memoBox().value).toBe('에어컨 수리')
  })

  it.each(['', '1999-12-31', '2101-01-01'])("AC-13509.1: 날짜가 '%s'이면 보내지 않고 알린다(2000-01-01~2100-12-31)", async (day) => {
    const { user, say, saveLine } = setup()
    setDay(dayBox(), day)
    await user.type(wonBox(), '1000')
    await user.click(addButton())
    expect(say).toHaveBeenCalledExactlyOnceWith('날짜를 2000년부터 2100년 사이로 적어 주세요', 'bad')
    expect(saveLine).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(dayBox())
  })

  it('AC-13509.1: 내용은 50자까지만 적히고, 붙여 넣은 탭 글자는 빈칸으로 보낸다(저장 모듈이 거절하지 않게)', async () => {
    const { user, saveLine } = setup()
    await user.type(memoBox(), '가'.repeat(51))
    expect(memoBox().value).toBe('가'.repeat(50))
    fireEvent.change(memoBox(), { target: { value: '에어컨\t수리 ' } })
    await user.type(wonBox(), '1000')
    await user.click(addButton())
    expect(saveLine.mock.calls[0][0].memo).toBe('에어컨 수리')
  })

  it('AC-13509.1: 다른 달 날짜로 넣으면 저장한 뒤 그 달 장부로 간다', async () => {
    const { user, onMonth } = setup()
    setDay(dayBox(), '2026-10-05')
    await user.type(memoBox(), '지난달 것')
    await user.type(wonBox(), '1000')
    await user.click(addButton())
    expect(onMonth).toHaveBeenCalledExactlyOnceWith('2026-10')
    expect(screen.getByRole('table', { name: '10월 장부' })).toBeTruthy()
    expect(rowOf('지난달 것').className).toContain('bg-accent-soft') // 일곱 날 밖이어도 보인다
    expect(dayBox().value).toBe('2026-10-05') // 같은 달 것을 이어 적는다
  })

  it('AC-13509.1: 다음 달부터의 날짜는 아직 열 수 없는 장부라 그 자리에 있고, 언제 보이는지 쪽지로 알린다(고치기도 같다)', async () => {
    const { user, say, saveLine, onMonth } = setup()
    setDay(dayBox(), '2027-01-04')
    await user.type(wonBox(), '1000')
    await user.click(addButton())
    expect(saveLine).toHaveBeenCalledTimes(1)
    expect(say).toHaveBeenLastCalledWith('장부에 넣었어요. 2027년 1월이 되면 보여요')
    await user.click(rowButton('지역 광고 11월분', '고치기'))
    setDay(within(screen.getByRole('dialog')).getByLabelText('날짜'), '2027-02-01')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenLastCalledWith('저장했어요. 2027년 2월이 되면 보여요')
    expect(onMonth).not.toHaveBeenCalled()
    expect(screen.getByRole('table', { name: '11월 장부' })).toBeTruthy()
  })

  it('AC-13509.1: 넣은 줄은 잠깐 옅은 색이었다가 돌아오고, 일곱 날보다 앞 날짜여도 펼쳐서 보인다', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    setup()
    expect(within(table()).queryByText('11/3 (화)')).toBeNull()
    setDay(dayBox(), '2026-11-03')
    fireEvent.change(memoBox(), { target: { value: '앞 날짜' } })
    fireEvent.change(wonBox(), { target: { value: '1000' } })
    await act(async () => fireEvent.click(addButton()))
    expect(rowOf('앞 날짜').className).toContain('bg-accent-soft')
    expect(rowOf('지역 광고 11월분').className).not.toContain('bg-accent-soft')
    await act(async () => vi.advanceTimersByTime(5000))
    expect(rowOf('앞 날짜').className).not.toContain('bg-accent-soft')
  })

  it('AC-13509.1: 저장하는 동안 단추는 기다림(aria-busy)이고 두 번 눌러도 한 번만 보낸다', async () => {
    const { user, saveLine } = setup()
    const wait = deferred<SaveResult>()
    saveLine.mockReturnValueOnce(wait.promise)
    await user.type(wonBox(), '1000')
    act(() => {
      addButton().click()
      addButton().click()
    })
    await user.click(addButton())
    expect(saveLine).toHaveBeenCalledTimes(1)
    expect(addButton().getAttribute('aria-busy')).toBe('true')
    await act(async () => wait.resolve('ok'))
    expect(addButton().hasAttribute('aria-busy')).toBe(false)
  })
})

describe('장부 표 (AC-13509.3 · AC-13509.4)', () => {
  it('AC-13509.3: 날마다 묶어 최근 날부터 보이고, 어디서 왔는지 적혀 있고, 매출에는 단추가 없고 저절로 들어온 줄에는 [빼기], 직접 적은 줄에는 [고치기] · [지우기]가 있다', () => {
    setup()
    expect(within(table()).getAllByRole('columnheader').slice(0, 5).map((th) => th.textContent)).toEqual(['항목', '내용', '들어온 돈', '나간 돈', '어디서 왔나'])
    expect(days()).toEqual(['11/30 (월)', '11/28 (토)', '11/27 (금)', '11/26 (목)', '11/25 (수)', '11/24 (화)', '11/23 (월)'])
    const [sales] = bodyRows()
    expect(cells(sales)).toEqual(['매출', '그날 진료 매출', '9,460,710', '', '매출에서', ''])
    expect(within(sales).queryByRole('button')).toBeNull()
    expect(cells(rowOf('11월 급여 14명'))).toEqual(['직원 급여', '11월 급여 14명', '', '62,400,000', '직원 탭에서', '빼기'])
    expect(cells(rowOf('11월 월세'))[4]).toBe('달마다 나가는 돈')
    expect(cells(rowOf('예시약품 7줄 · 거래명세서'))[4]).toBe('재고 탭에서')
    expect(cells(rowOf('생수 · 종이컵'))[4]).toBe('수납일지에서')
    const own = rowOf('지역 광고 11월분')
    expect(cells(own).slice(0, 5)).toEqual(['광고비', '지역 광고 11월분', '', '4,500,000', '직접 적음'])
    expect(within(own).getAllByRole('button').map((b) => b.textContent)).toEqual(['고치기', '지우기'])
  })

  it('AC-13509.3: [빼기]를 누르면 줄이 빠진 표시로 남고 합계에서 빠지며, [다시 넣기]로 돌아온다', async () => {
    const { user, say, toggleSkip } = setup()
    await user.click(rowButton('생수 · 종이컵', '빼기'))
    expect(toggleSkip).toHaveBeenLastCalledWith({ month: NOV, key: 'sunap:spend-2026-11-30' }, true)
    expect(say).toHaveBeenLastCalledWith('장부에서 뺐어요')
    expect(totals()).toBe('11월 들어온 돈 214,000,000원 · 나간 돈 160,071,000원')
    const row = rowOf('생수 · 종이컵')
    expect(row.querySelector('td')?.className).toContain('line-through')
    expect(within(row).getByText('뺀 줄').className).toContain('sr-only')
    await user.click(rowButton('생수 · 종이컵', '다시 넣기'))
    expect(toggleSkip).toHaveBeenLastCalledWith({ month: NOV, key: 'sunap:spend-2026-11-30' }, false)
    expect(say).toHaveBeenLastCalledWith('다시 넣었어요')
    expect(totals()).toBe('11월 들어온 돈 214,000,000원 · 나간 돈 160,109,000원')
  })

  it('AC-13509.3: 빼는 동안 단추는 기다림이고 두 번 눌러도 한 번만 보낸다. 안 되면 알리고 그대로 둔다', async () => {
    const { say, toggleSkip } = setup()
    const wait = deferred<SaveResult>()
    toggleSkip.mockReturnValueOnce(wait.promise)
    act(() => {
      rowButton('11월 월세', '빼기').click()
      rowButton('11월 월세', '빼기').click()
    })
    expect(toggleSkip).toHaveBeenCalledTimes(1)
    expect(rowButton('11월 월세', '빼기').getAttribute('aria-busy')).toBe('true')
    await act(async () => wait.resolve('failed'))
    expect(say).toHaveBeenCalledExactlyOnceWith(FAILED, 'bad')
    expect(rowButton('11월 월세', '빼기').hasAttribute('aria-busy')).toBe(false)
  })

  it('AC-13509.4: 거르기 넷은 그 줄만 보이고 위 합계는 그 달 전체 그대로다', async () => {
    const { user } = setup()
    const pick = (name: string) => user.click(within(screen.getByRole('group', { name: '볼 줄' })).getByRole('button', { name }))
    await pick('들어온 돈')
    expect(bodyRows().every((row) => cells(row)[2] !== '' && cells(row)[3] === '')).toBe(true)
    await pick('나간 돈')
    expect(bodyRows().every((row) => cells(row)[2] === '' && cells(row)[3] !== '')).toBe(true)
    await pick('직접 적은 것')
    expect(bodyRows().map((row) => cells(row).slice(0, 2))).toEqual([['광고비', '지역 광고 11월분'], ['그 밖의 수입', '자판기 수수료'], ['그 밖의 지출', '–']])
    expect(totals()).toBe('11월 들어온 돈 214,000,000원 · 나간 돈 160,109,000원')
    expect(screen.queryByRole('button', { name: '11월 앞부분 더 보기' })).toBeNull() // 사흘뿐이라 더 볼 것이 없다
    await pick('모두')
    expect(days()).toHaveLength(7)
  })

  it('AC-13509.4: 처음에는 최근 일곱 날만, [11월 앞부분 더 보기]로 모두 보이고, 거르기나 달을 바꾸면 다시 일곱 날이다', async () => {
    const { user, goTo } = setup()
    const more = (month: string) => screen.queryByRole('button', { name: `${month} 앞부분 더 보기` })
    await user.click(more('11월') as HTMLElement)
    expect(days()).toHaveLength(25)
    expect(more('11월')).toBeNull()
    await user.click(within(screen.getByRole('group', { name: '볼 줄' })).getByRole('button', { name: '들어온 돈' }))
    expect(days()).toHaveLength(7)
    await user.click(more('11월') as HTMLElement)
    goTo('2026-10')
    expect(days()).toHaveLength(7)
    expect(more('10월')).not.toBeNull()
    goTo(NOV)
    expect(days()).toHaveLength(7)
  })

  it("AC-13509.4: 보일 줄이 없으면 '보일 줄이 없어요.'이고, 매출을 모르는 달의 들어온 돈은 '–'다", () => {
    setup({ month: '2026-01' })
    expect(within(table()).getByText('보일 줄이 없어요.')).toBeTruthy()
    expect(totals()).toBe('1월 들어온 돈 – · 나간 돈 0원')
    expect(screen.queryByRole('button', { name: /앞부분 더 보기/ })).toBeNull()
  })
})

describe('직접 적은 줄 고치기 · 지우기 (AC-13509.2)', () => {
  const dialog = () => within(screen.getByRole('dialog', { name: '장부 줄 고치기' }))

  it('AC-13509.2: [고치기] 창에 날짜 · 항목 · 내용 · 금액이 들어 있고, 고쳐 저장하면 줄 · 합계가 바로 바뀐다', async () => {
    const { user, say, saveLine, onMonth } = setup()
    await user.click(rowButton('지역 광고 11월분', '고치기'))
    expect(dialog().getByLabelText<HTMLInputElement>('날짜').value).toBe('2026-11-28')
    expect(dialog().getByLabelText<HTMLSelectElement>('항목').value).toBe('광고비')
    expect(dialog().getByLabelText<HTMLInputElement>('내용').value).toBe('지역 광고 11월분')
    const won = dialog().getByLabelText<HTMLInputElement>('금액(원)')
    expect(won.value).toBe('4,500,000')
    setDay(dialog().getByLabelText('날짜'), '2026-11-27')
    await user.selectOptions(dialog().getByLabelText('항목'), '수리 · 집기')
    await user.clear(dialog().getByLabelText('내용'))
    await user.type(dialog().getByLabelText('내용'), '간판 수리')
    await user.clear(won)
    await user.type(won, '4000000')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(saveLine).toHaveBeenCalledExactlyOnceWith({ day: '2026-11-27', kind: 'out', item: '수리 · 집기', memo: '간판 수리', amount: 4_000_000 }, 'line-2026-11-ad')
    expect(say).toHaveBeenCalledExactlyOnceWith('저장했어요')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onMonth).not.toHaveBeenCalled()
    expect(cells(rowOf('간판 수리')).slice(0, 4)).toEqual(['수리 · 집기', '간판 수리', '', '4,000,000'])
    expect(totals()).toBe('11월 들어온 돈 214,000,000원 · 나간 돈 159,609,000원')
  })

  it("AC-13509.2: 내용을 안 적은 줄은 창에 '–'가 아니라 빈 칸이고, 기본 이름에 없는 항목도 고른 채로 있다", async () => {
    const start = sampleData()
    const lines = start.lines.map((l) => (l.id === 'line-blank' ? { ...l, item: '없어진 항목' } : l))
    const { user, saveLine } = setup({ data: { ...start, lines } })
    await user.click(rowButton('없어진 항목', '고치기'))
    expect(dialog().getByLabelText<HTMLInputElement>('내용').value).toBe('')
    expect(dialog().getByLabelText<HTMLSelectElement>('항목').value).toBe('없어진 항목')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(saveLine).toHaveBeenCalledExactlyOnceWith({ day: '2026-11-25', kind: 'out', item: '없어진 항목', memo: '', amount: 55_000 }, 'line-blank')
  })

  it('AC-13509.2: 날짜를 다른 달로 고치면 저장한 뒤 그 달 장부로 간다', async () => {
    const { user, onMonth } = setup()
    await user.click(rowButton('자판기 수수료', '고치기'))
    expect([...dialog().getByLabelText<HTMLSelectElement>('항목').options].map((o) => o.value)).toEqual(['그 밖의 수입', '이자 수입', '임대 수입'])
    setDay(dialog().getByLabelText('날짜'), '2026-12-10')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(onMonth).toHaveBeenCalledExactlyOnceWith(DEC)
  })

  it('AC-13509.2: 창에서도 금액이 없거나 날짜가 틀리면 보내지 않고 알리며 창은 그대로다. [취소]는 저장하지 않는다', async () => {
    const { user, say, saveLine } = setup()
    await user.click(rowButton('지역 광고 11월분', '고치기'))
    await user.clear(dialog().getByLabelText('금액(원)'))
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenLastCalledWith('금액을 적어 주세요', 'bad')
    expect(document.activeElement).toBe(dialog().getByLabelText('금액(원)'))
    await user.type(dialog().getByLabelText('금액(원)'), '1000')
    setDay(dialog().getByLabelText('날짜'), '')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenLastCalledWith('날짜를 2000년부터 2100년 사이로 적어 주세요', 'bad')
    await user.click(dialog().getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(saveLine).not.toHaveBeenCalled()
  })

  it('AC-13509.2: [지우기]는 한 번 묻고, 지우면 줄이 없어지고 합계가 바로 바뀐다', async () => {
    const { user, say, deleteLine } = setup()
    await user.click(rowButton('지역 광고 11월분', '지우기'))
    const ask = within(screen.getByRole('alertdialog', { name: '이 줄을 지울까요?' }))
    expect(ask.getByText('광고비 · 지역 광고 11월분 · 4,500,000원')).toBeTruthy()
    expect(ask.queryByRole('checkbox')).toBeNull()
    expect(deleteLine).not.toHaveBeenCalled()
    await user.click(ask.getByRole('button', { name: '지우기' }))
    expect(deleteLine).toHaveBeenCalledExactlyOnceWith('line-2026-11-ad')
    expect(say).toHaveBeenCalledExactlyOnceWith('지웠어요')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(within(table()).queryByText('지역 광고 11월분')).toBeNull()
    expect(totals()).toBe('11월 들어온 돈 214,000,000원 · 나간 돈 155,609,000원')
  })
})

describe('저장 실패 (AC-13509.5)', () => {
  it.each<[SaveResult, string]>([
    ['failed', FAILED],
    ['blocked', BLOCKED],
  ])("AC-13509.5: 넣기가 '%s'면 알리고 적은 것을 그대로 둔다", async (result, text) => {
    const { user, say, saveLine, onMonth } = setup()
    saveLine.mockResolvedValueOnce(result)
    setDay(dayBox(), '2026-10-05')
    await user.selectOptions(itemBox(), '이자')
    await user.type(memoBox(), '은행')
    await user.type(wonBox(), '1000')
    await user.click(addButton())
    expect(say).toHaveBeenCalledExactlyOnceWith(text, 'bad')
    expect([dayBox().value, itemBox().value, memoBox().value, wonBox().value]).toEqual(['2026-10-05', '이자', '은행', '1,000'])
    expect(onMonth).not.toHaveBeenCalled()
  })

  it('AC-13509.5: 고치기가 안 되면 알리고 창과 적은 것을 그대로 둔다. 다시 눌러 저장할 수 있다', async () => {
    const { user, say, saveLine } = setup()
    saveLine.mockResolvedValueOnce('failed')
    await user.click(rowButton('지역 광고 11월분', '고치기'))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('내용'), ' 둘째')
    await user.click(dialog.getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenCalledExactlyOnceWith(FAILED, 'bad')
    expect(dialog.getByLabelText<HTMLInputElement>('내용').value).toBe('지역 광고 11월분 둘째')
    await user.click(dialog.getByRole('button', { name: '저장' }))
    expect(saveLine).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-13509.5: 지우기가 안 되면 묻는 창이 남아 실패했다고 말하고 줄도 그대로다', async () => {
    const { user, say, deleteLine } = setup()
    deleteLine.mockResolvedValueOnce('failed')
    await user.click(rowButton('지역 광고 11월분', '지우기'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '지우기' }))
    expect(within(screen.getByRole('alertdialog')).getByRole('alert').textContent).toBe('지우지 못했어요. 다시 눌러 주세요')
    expect(say).not.toHaveBeenCalled()
    expect(rowOf('지역 광고 11월분')).toBeTruthy()
  })
})
