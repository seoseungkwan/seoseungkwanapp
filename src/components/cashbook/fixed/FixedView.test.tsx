// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_TODAY, sampleData } from '@/lib/cashbook/fixture'
import type { Cashbook, CashFixed, CashSay, SaveResult } from '@/types/cashbook'
import { FixedView } from './FixedView'

// 달마다 나가는 돈 화면(specs/cashbook REQ-13510, design.md §6 · §9, 시안 docs/mockups/cashbook의 fixed() · form() · askDel()).
// 단계 셈(editFixed · endFixed)은 lib/cashbook/fixed.test.ts가 본다. 여기서는 창에 적은 것이 그대로 저장되는지 본다

afterEach(cleanup)

const FAILED = '저장하지 못했어요. 다시 눌러 주세요'
const BLOCKED = '전화번호나 주민번호처럼 보이는 글은 저장하지 않아요'
const STEP_HELP = '처음부터 고치려면 그대로 두고, 이번 달부터 바뀐 거면 이번 달로 골라요.'

const rent = (over: Partial<CashFixed> = {}): CashFixed => ({ id: 'rent', name: '월세', payDay: 31, memo: '', until: null, steps: [{ from: '2026-05', amount: 14_000_000 }], ...over })

function setup({ fixed = sampleData().fixed, month = '2026-11' }: { fixed?: CashFixed[]; month?: string } = {}) {
  const say = vi.fn<CashSay>()
  const saveFixed = vi.fn<Cashbook['saveFixed']>(async () => 'ok')
  const deleteFixed = vi.fn<Cashbook['deleteFixed']>(async () => 'ok')
  const none = async (): Promise<SaveResult> => 'failed'
  function Host() {
    const [data, setData] = useState({ ...sampleData(), fixed })
    const book: Cashbook = {
      state: 'ready', data, reload: () => undefined, saveLine: none, deleteLine: none, toggleSkip: none, saveRecipe: none, saveCares: none, saveGoal: none, // prettier-ignore
      async saveFixed(input, id) {
        const result = await saveFixed(input, id)
        const row = { ...input, id: id ?? 'new' }
        if (result === 'ok') setData((now) => ({ ...now, fixed: id === undefined ? [...now.fixed, row] : now.fixed.map((f) => (f.id === id ? row : f)) }))
        return result
      },
      async deleteFixed(id) {
        const result = await deleteFixed(id)
        if (result === 'ok') setData((now) => ({ ...now, fixed: now.fixed.filter((f) => f.id !== id) }))
        return result
      },
    }
    return <FixedView data={data} month={month} today={SAMPLE_TODAY} book={book} say={say} />
  }
  render(<Host />)
  return { user: userEvent.setup(), say, saveFixed, deleteFixed }
}

const table = () => screen.getByRole('table', { name: '달마다 나가는 돈' })
const cells = (row: HTMLElement) => [...row.querySelectorAll('td, th')].map((cell) => cell.textContent)
const rows = () => within(table()).getAllByRole('row').slice(1).map(cells)
const dialog = (name: string) => within(screen.getByRole('dialog', { name }))
const options = (box: HTMLElement) => [...(box as HTMLSelectElement).options].map((o) => o.textContent)
const picked = (box: HTMLElement) => (box as HTMLSelectElement).selectedOptions[0].textContent

describe('표와 저절로 들어오는 것 (AC-13510.1)', () => {
  it('AC-13510.1: 지금 쓰는 항목마다 한 달 금액 · 나가는 날 · 언제부터 · 메모와 단추 둘, 맨 아래 합계가 있고 끝난 항목은 없다', () => {
    setup()
    expect(within(table()).getAllByRole('columnheader').slice(0, 5).map((th) => th.textContent)).toEqual(['항목', '한 달 금액(원)', '나가는 날', '언제부터', '메모'])
    expect(rows()).toEqual([
      ['월세', '14,000,000', '말일', '2026년 5월', '', '고치기 지우기'],
      ['원장님 급여', '30,000,000', '25일', '2026년 5월', '', '고치기 지우기'],
      ['세금 · 4대보험', '8,900,000', '10일', '2026년 10월', '세무사 안내 금액', '고치기 지우기'],
      ['장비 리스', '6,500,000', '25일', '2026년 5월', '체외충격파 · 초음파, 2028년 5월까지', '고치기 지우기'],
      ['관리비', '3,200,000', '말일', '2026년 11월', '달마다 달라서 고쳐 적음', '고치기 지우기'],
      ['청소 · 세무 외주비', '2,150,000', '말일', '2026년 5월', '', '고치기 지우기'],
      ['이자', '1,840,000', '20일', '2026년 12월', '', '고치기 지우기'],
      ['합계', '66,590,000', ''],
    ])
    expect(screen.getByText('한 번 적어 두면 매달 저절로 장부에 들어가요. 금액이 바뀌면 그 달부터 바꿔요.')).toBeTruthy()
    expect(screen.getByText('4대보험 병원 부담분을 직원 탭에 적었으면 여기에는 빼고 적어요.')).toBeTruthy()
  })

  it("AC-13510.1: 다음에 바뀔 금액이 있으면 '언제부터' 칸 둘째 줄에 적힌다", () => {
    setup({ fixed: [rent({ steps: [{ from: '2026-05', amount: 14_000_000 }, { from: '2027-01', amount: 15_500_000 }] })] })
    const cell = within(table()).getByText('2026년 5월').closest('td') as HTMLElement
    expect(within(cell).getByText('2027년 1월부터 15,500,000원')).toBeTruthy()
    expect(rows().at(-1)).toEqual(['합계', '14,000,000', ''])
  })

  it('AC-13510.1: 저절로 들어오는 것 네 가지가 있다', () => {
    setup()
    const list = within(screen.getByRole('region', { name: '저절로 들어오는 것' }))
    expect(list.getByText('다른 탭에 이미 적은 돈은 다시 적지 않아요.')).toBeTruthy()
    expect(list.getAllByRole('listitem').map((li) => [...li.querySelectorAll('p, span')].map((el) => el.textContent))).toEqual([
      ['매출', '통계에 저장된 날마다 매출', '날마다'],
      ['직원 급여', '직원 탭 [급여]에 적은 금액 + 병원 부담분', '급여를 저장하면'],
      ['재료비', '재고 탭에서 넣은 거래명세서 금액', '입고를 저장하면'],
      ['자잘한 지출', '수납일지에 적은 그날 지출', '날마다'],
    ])
  })

  it('AC-13510.1: 적은 항목이 없으면 합계 없이 무엇을 하면 되는지 말한다', () => {
    setup({ fixed: [] })
    expect(within(table()).getByText('아직 적은 항목이 없어요. [항목 더하기]를 눌러 월세부터 적어 주세요.')).toBeTruthy()
    expect(within(table()).queryByText('합계')).toBeNull()
  })
})

describe('항목 더하기 · 고치기 (AC-13510.2)', () => {
  it('AC-13510.2: 금액을 그대로 두고 뒤 달을 고르면 시작 달은 그대로이고, 그렇다고 말한다', async () => {
    const { user, say, saveFixed } = setup({ fixed: [rent()] })
    await user.click(screen.getByRole('button', { name: '월세 고치기' }))
    const box = within(screen.getByRole('dialog'))
    await user.selectOptions(box.getByLabelText('언제부터'), '2027년 1월')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveFixed.mock.calls[0]![0].steps).toEqual(rent().steps)
    expect(say).toHaveBeenCalledExactlyOnceWith('저장했어요. 금액이 같아서 시작 달은 그대로예요')
  })

  it('AC-13510.2: [항목 더하기] 창은 말일 · 고른 달로 시작하고, 적어 저장하면 표와 합계가 바뀐다', async () => {
    const { user, say, saveFixed } = setup({ fixed: [rent()] })
    await user.click(screen.getByRole('button', { name: '항목 더하기' }))
    const box = dialog('달마다 나가는 돈 더하기')
    expect(options(box.getByLabelText('나가는 날'))).toEqual(['5일', '10일', '15일', '20일', '25일', '말일'])
    expect(picked(box.getByLabelText('나가는 날'))).toBe('말일')
    expect(picked(box.getByLabelText('언제부터'))).toBe('2026년 11월')
    const months = options(box.getByLabelText('언제부터'))
    expect([months.length, months[0], months.at(-1)]).toEqual([14, '2025년 12월', '2027년 1월']) // 열두 달 앞 ~ 다음 달
    expect(box.queryByText(STEP_HELP)).toBeNull()
    await user.type(box.getByLabelText('항목'), ' 정수기 빌림 ')
    await user.type(box.getByLabelText('한 달 금액(원)'), '88000')
    await user.selectOptions(box.getByLabelText('나가는 날'), '15일')
    await user.type(box.getByLabelText('메모'), '2027년까지')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveFixed).toHaveBeenCalledExactlyOnceWith({ name: '정수기 빌림', payDay: 15, memo: '2027년까지', until: null, steps: [{ from: '2026-11', amount: 88_000 }] }, undefined)
    expect(say).toHaveBeenCalledExactlyOnceWith('저장했어요')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(rows().slice(1)).toEqual([['정수기 빌림', '88,000', '15일', '2026년 11월', '2027년까지', '고치기 지우기'], ['합계', '14,088,000', '']])
  })

  it("AC-13510.2: 고르는 달 밖의 달을 보고 있어도 '언제부터'에 그 달이 차례대로 한 번 들어 있다", async () => {
    const { user } = setup({ month: '2025-03' })
    await user.click(screen.getByRole('button', { name: '항목 더하기' }))
    const box = dialog('달마다 나가는 돈 더하기').getByLabelText('언제부터')
    expect(picked(box)).toBe('2025년 3월')
    expect(options(box).slice(0, 2)).toEqual(['2025년 3월', '2025년 12월'])
  })

  it("AC-13510.2: [고치기] 창에 지금 값이 들어 있고, '언제부터'를 그대로 두면 그 단계 금액만 바뀐다. 메모 · 나가는 날도 바뀐다", async () => {
    const { user, saveFixed } = setup({ fixed: [rent({ payDay: 7, memo: '건물주' })] })
    await user.click(screen.getByRole('button', { name: '월세 고치기' }))
    const box = dialog('월세 고치기')
    expect(box.getByLabelText<HTMLInputElement>('항목').value).toBe('월세')
    expect(box.getByLabelText<HTMLInputElement>('한 달 금액(원)').value).toBe('14,000,000')
    expect(options(box.getByLabelText('나가는 날'))).toEqual(['5일', '7일', '10일', '15일', '20일', '25일', '말일']) // 여섯 + 지금 값
    expect(picked(box.getByLabelText('나가는 날'))).toBe('7일')
    expect(picked(box.getByLabelText('언제부터'))).toBe('2026년 5월')
    expect(options(box.getByLabelText('언제부터')).filter((o) => o === '2026년 5월')).toHaveLength(1)
    expect(box.getByLabelText<HTMLInputElement>('메모').value).toBe('건물주')
    const help = document.getElementById(box.getByLabelText('언제부터').getAttribute('aria-describedby') as string)
    expect(help?.textContent).toBe(STEP_HELP)
    await user.clear(box.getByLabelText('한 달 금액(원)'))
    await user.type(box.getByLabelText('한 달 금액(원)'), '15000000')
    await user.selectOptions(box.getByLabelText('나가는 날'), '말일')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveFixed).toHaveBeenCalledExactlyOnceWith({ name: '월세', payDay: 31, memo: '건물주', until: null, steps: [{ from: '2026-05', amount: 15_000_000 }] }, 'rent')
  })

  it("AC-13510.2: '언제부터'를 더 뒤 달로 고르면 앞 금액은 남고 그 달부터 새 금액이다", async () => {
    const { user, saveFixed } = setup({ fixed: [rent()] })
    await user.click(screen.getByRole('button', { name: '월세 고치기' }))
    const box = dialog('월세 고치기')
    await user.clear(box.getByLabelText('한 달 금액(원)'))
    await user.type(box.getByLabelText('한 달 금액(원)'), '15500000')
    await user.selectOptions(box.getByLabelText('언제부터'), '2027년 1월')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveFixed.mock.calls[0][0].steps).toEqual([{ from: '2026-05', amount: 14_000_000 }, { from: '2027-01', amount: 15_500_000 }])
    expect(within(table()).getByText('2027년 1월부터 15,500,000원')).toBeTruthy()
  })

  it.each([
    ['이름이 없으면', '   ', '1000', '항목'],
    ['금액이 없으면', '관리비', '', '한 달 금액(원)'],
    ['금액이 0이면', '관리비', '0', '한 달 금액(원)'],
  ])("AC-13510.2: %s '이름과 금액을 적어 주세요'라고 알리고 보내지 않으며 빈 칸에 초점을 둔다", async (_, name, won, focus) => {
    const { user, say, saveFixed } = setup()
    await user.click(screen.getByRole('button', { name: '항목 더하기' }))
    const box = dialog('달마다 나가는 돈 더하기')
    await user.type(box.getByLabelText('항목'), name)
    if (won) await user.type(box.getByLabelText('한 달 금액(원)'), won)
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenCalledExactlyOnceWith('이름과 금액을 적어 주세요', 'bad')
    expect(saveFixed).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(box.getByLabelText(focus))
  })

  it('AC-13510.2: 이름은 30자 · 메모는 50자까지만 적힌다', async () => {
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: '항목 더하기' }))
    const box = dialog('달마다 나가는 돈 더하기')
    await user.type(box.getByLabelText('항목'), '가'.repeat(31))
    await user.type(box.getByLabelText('메모'), '나'.repeat(51))
    expect(box.getByLabelText<HTMLInputElement>('항목').value).toHaveLength(30)
    expect(box.getByLabelText<HTMLInputElement>('메모').value).toHaveLength(50)
  })

  it.each<[SaveResult, string]>([
    ['failed', FAILED],
    ['blocked', BLOCKED],
  ])("AC-13510.2: 저장이 '%s'면 알리고 창과 적은 것을 그대로 둔다", async (result, text) => {
    const { user, say, saveFixed } = setup()
    saveFixed.mockResolvedValueOnce(result)
    await user.click(screen.getByRole('button', { name: '항목 더하기' }))
    const box = dialog('달마다 나가는 돈 더하기')
    await user.type(box.getByLabelText('항목'), '보안 업체')
    await user.type(box.getByLabelText('한 달 금액(원)'), '90000')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenCalledExactlyOnceWith(text, 'bad')
    expect(box.getByLabelText<HTMLInputElement>('항목').value).toBe('보안 업체')
    expect(box.getByLabelText<HTMLInputElement>('한 달 금액(원)').value).toBe('90,000')
  })

  it('AC-13510.2: 저장하는 동안 단추는 기다림이고 두 번 눌러도 한 번만 보낸다', async () => {
    const { user, saveFixed } = setup()
    let finish!: (result: SaveResult) => void
    saveFixed.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await user.click(screen.getByRole('button', { name: '월세 고치기' }))
    const save = dialog('월세 고치기').getByRole('button', { name: '저장' })
    act(() => {
      save.click()
      save.click()
    })
    expect(saveFixed).toHaveBeenCalledTimes(1)
    expect(save.getAttribute('aria-busy')).toBe('true')
    expect(dialog('월세 고치기').getByRole<HTMLButtonElement>('button', { name: '취소' }).disabled).toBe(true)
    await act(async () => finish('ok'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('항목 지우기 (AC-13510.3)', () => {
  const ask = () => within(screen.getByRole('alertdialog', { name: '월세 항목을 지울까요?' }))
  const CHECK = '지난달까지 들어간 것도 모두 지우기'

  it('AC-13510.3: 한 번 묻고, 지우면 지난달까지만 들어가게 끝내고 표에서 빠진다', async () => {
    const { user, say, saveFixed, deleteFixed } = setup()
    await user.click(screen.getByRole('button', { name: '월세 지우기' }))
    expect(ask().getByText('이번 달부터 장부에 안 들어가요. 지난달까지 들어간 기록은 그대로 남아요.')).toBeTruthy()
    expect(ask().getByRole<HTMLInputElement>('checkbox', { name: CHECK }).checked).toBe(false)
    expect(saveFixed).not.toHaveBeenCalled()
    await user.click(ask().getByRole('button', { name: '지우기' }))
    expect(saveFixed).toHaveBeenCalledExactlyOnceWith({ name: '월세', payDay: 31, memo: '', until: '2026-11', steps: [{ from: '2026-05', amount: 14_000_000 }] }, 'rent')
    expect(deleteFixed).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledExactlyOnceWith('지웠어요')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(within(table()).queryByText('월세')).toBeNull()
  })

  it.each([
    ['체크하면', true, '2026-05'],
    ['지난달까지 들어간 적이 없으면 체크하지 않아도', false, '2026-12'],
  ])('AC-13510.3: %s 줄을 통째로 지운다', async (_, check, from) => {
    const { user, say, saveFixed, deleteFixed } = setup({ fixed: [rent({ steps: [{ from, amount: 14_000_000 }] })] })
    await user.click(screen.getByRole('button', { name: '월세 지우기' }))
    if (check) await user.click(ask().getByRole('checkbox', { name: CHECK }))
    await user.click(ask().getByRole('button', { name: '지우기' }))
    expect(deleteFixed).toHaveBeenCalledExactlyOnceWith('rent')
    expect(saveFixed).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledExactlyOnceWith('지웠어요')
  })

  it('AC-13510.3: 안 되면 묻는 창이 남아 실패했다고 말하고 항목은 그대로다', async () => {
    const { user, say, saveFixed } = setup()
    saveFixed.mockResolvedValueOnce('failed')
    await user.click(screen.getByRole('button', { name: '월세 지우기' }))
    await user.click(ask().getByRole('button', { name: '지우기' }))
    expect(ask().getByRole('alert').textContent).toBe('지우지 못했어요. 다시 눌러 주세요')
    expect(say).not.toHaveBeenCalled()
    expect(within(table()).getByText('월세')).toBeTruthy()
  })
})
