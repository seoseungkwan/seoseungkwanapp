// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_TODAY, sampleCodes, sampleData } from '@/lib/cashbook/fixture'
import { CASH_USES_MAX, type CareCodes, type Cashbook, type CashCare, type CashData, type CashRecipe, type CashUse, type SaveResult } from '@/types/cashbook'
import { CareView } from './CareView'

// 치료별 재료비 화면과 재료 적는 창(specs/cashbook REQ-13511, design.md §6 · §7, 시안 docs/mockups/cashbook의 mat() · recipe()). 자료는 지어낸 fixture다

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** 재료를 적은 줄 끝의 단추 셋 */
const DONE = '재료고치기지우기'
const SAVE_FAILED = '저장하지 못했어요. 다시 눌러 주세요'
const PRIVATE = '전화번호나 주민번호처럼 보이는 글은 저장하지 않아요'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}

type Setup = {
  change?: (data: CashData) => void
  codes?: Partial<CareCodes>
  month?: string
  saveGoal?: (goal: number) => Promise<SaveResult>
  saveRecipe?: (recipe: CashRecipe) => Promise<SaveResult>
  saveCares?: (cares: CashCare[]) => Promise<SaveResult>
}

/** 훅처럼 저장이 되면 자료 안 그 줄만 바꿔 다시 그린다 */
function setup({ change, codes, month = '2026-11', saveGoal, saveRecipe, saveCares }: Setup = {}) {
  const first = sampleData()
  change?.(first)
  const say = vi.fn()
  const reload = vi.fn()
  const goalSpy = vi.fn(saveGoal ?? (async (): Promise<SaveResult> => 'ok'))
  const recipeSpy = vi.fn(saveRecipe ?? (async (): Promise<SaveResult> => 'ok'))
  const caresSpy = vi.fn(saveCares ?? (async (): Promise<SaveResult> => 'ok'))
  const never = async (): Promise<SaveResult> => {
    throw new Error('이 화면은 부르지 않는다')
  }
  function Page() {
    const [data, setData] = useState(first)
    const book: Cashbook = {
      state: 'ready',
      data,
      reload: vi.fn(),
      saveLine: never,
      deleteLine: never,
      saveFixed: never,
      deleteFixed: never,
      toggleSkip: never,
      async saveGoal(goal) {
        const result = await goalSpy(goal)
        if (result === 'ok') setData((d) => ({ ...d, goal }))
        return result
      },
      async saveRecipe(recipe) {
        const result = await recipeSpy(recipe)
        if (result === 'ok') setData((d) => ({ ...d, recipes: [...d.recipes.filter((r) => r.groupId !== recipe.groupId), recipe] }))
        return result
      },
      async saveCares(cares) {
        const result = await caresSpy(cares)
        if (result === 'ok') setData((d) => ({ ...d, cares: [...d.cares.filter((c) => !cares.some((s) => s.id === c.id)), ...cares] }))
        return result
      },
    }
    return <CareView data={data} month={month} today={SAMPLE_TODAY} codes={{ state: 'ready', codes: sampleCodes(), reload, ...codes }} book={book} say={say} />
  }
  render(<Page />)
  return { user: userEvent.setup(), say, reload, saveGoal: goalSpy, saveRecipe: recipeSpy, saveCares: caresSpy }
}

const kpis = () => [...document.querySelectorAll<HTMLElement>('[data-kpi]')].map((box) => [...box.children].map((p) => p.textContent))
const table = () => screen.getByRole('table', { name: '11월 치료마다 재료비 비율' })
const rowOf = (name: string) => within(table()).getByRole('cell', { name }).closest('tr') as HTMLTableRowElement
const cellsOf = (row: HTMLElement) => [...row.children].map((td) => td.textContent)
const goalBox = () => screen.getByRole<HTMLInputElement>('textbox', { name: '목표 비율' })
const barOf = (name: string) => rowOf(name).querySelector('[data-bar]') as HTMLElement

const dialog = (name: string) => screen.getByRole('dialog', { name: `${name} 1건에 들어가는 재료` })
const open = async (user: ReturnType<typeof userEvent.setup>, name: string, label = '재료 고치기') => {
  await user.click(screen.getByRole('button', { name: `${name} ${label}` }))
  return within(dialog(name))
}
type Box = Awaited<ReturnType<typeof open>>
const sumOf = (box: Box) => [...box.getByText('1건 받는 돈').closest('dl')!.children].map((d) => [...d.children].map((c) => c.textContent))
const useRows = (box: Box) =>
  box
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.children].map((td) => td.querySelector('input')?.value ?? td.textContent))
const pick = (box: Box) => box.getByRole<HTMLSelectElement>('combobox', { name: '재고에서 고르기' })
const field = (box: Box, name: string) => box.getByRole<HTMLInputElement>('textbox', { name })
const type = async (user: ReturnType<typeof userEvent.setup>, input: HTMLInputElement, text: string) => {
  await user.clear(input)
  await user.type(input, text)
}
const recipe = (data: CashData, groupId: string, uses: CashUse[]) => {
  data.recipes = [...data.recipes.filter((r) => r.groupId !== groupId), { groupId, uses }]
}

describe('위 칸 셋', () => {
  it('AC-13511.1: 그달 산 재료비 · 치료에 들어간 재료값 · 치료로 설명 안 되는 돈을 만 원 단위로 보인다', () => {
    setup()
    expect(kpis()).toEqual([
      ['11월에 산 재료비', '2,562만원', '거래명세서와 장부의 재료비 합계'],
      ['치료에 들어간 재료값', '2,233만원', '치료 건수 × 1건 재료값'],
      ['치료로 설명 안 되는 돈', '328만원', '재고로 남았거나, 재료를 안 적은 치료거나, 새는 돈이에요'],
    ])
  })

  it('AC-13511.1: 산 것보다 많이 썼으면 밑 글이 바뀐다', () => {
    setup({ change: (d) => recipe(d, 'eswt', [{ src: 'own', name: '충격파 젤', price: 10_000, qty: 1 }]) }) // 700건 × 10,000원
    expect(kpis()[2]).toEqual(['치료로 설명 안 되는 돈', '−347만원', '산 것보다 많이 썼어요. 전에 산 재고를 썼거나 쓰는 수가 많게 적혔어요'])
  })

  it('AC-13511.1: 그달 산 재료비를 모르면 0원이 아니라 –이고 차이도 –다', () => {
    setup({
      change: (d) => {
        d.receipts = []
        d.spends = []
      },
    })
    const [bought, used, gap] = kpis()
    expect(bought).toEqual(['11월에 산 재료비', '–', '재고 탭에서 거래명세서를 넣으면 저절로 들어와요'])
    expect(used[1]).toBe('2,233만원')
    expect(gap).toEqual(['치료로 설명 안 되는 돈', '–', '산 재료비가 아직 없어서 셈하지 않았어요'])
  })
})

describe('치료 표', () => {
  it('AC-13511.1: 건수 · 받은 돈 · 1건 재료값 · 재료비 · 비율 · 남는 돈이 비율 높은 차례로 있다', () => {
    setup()
    expect(within(table()).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['치료', '건수', '받은 돈(원)', '1건 재료값(원)', '재료비(원)', '비율', '비율 숫자', '재료 빼고 남는 돈(원)', '재료 · 고치기 · 지우기'])
    expect(cellsOf(rowOf('콜라겐 주사'))).toEqual(['콜라겐 주사', '96', '14,400,000', '62,000', '5,952,000', '', '41.3%목표 넘음', '8,448,000', DONE])
    expect(cellsOf(rowOf('관절 주사'))).toEqual(['관절 주사', '310', '24,800,000', '22,700', '7,037,000', '', '28.3%', '17,763,000', DONE])
    expect([...table().querySelectorAll('tbody tr')].map((tr) => tr.firstElementChild?.textContent)).toEqual(['콜라겐 주사', '관절 주사', '수액', '신경차단 주사', '초음파 유도 주사', '체외충격파', '도수치료', '깁스'])
  })

  it('AC-13511.1: 재료를 안 적은 치료는 숫자 대신 글과 [재료 적기]가 있고, 빈 채로 저장한 치료는 재료 없음이고 0.0%다', () => {
    setup({ change: (d) => (d.groups.at(-1)!.codes = ['CAST01']) })
    expect(cellsOf(rowOf('깁스'))).toEqual(['깁스', '41', '3,280,000', '들어가는 재료를 아직 안 적었어요', '재료 적기고치기지우기'])
    expect(cellsOf(rowOf('도수치료'))).toEqual(['도수치료', '250', '25,000,000', '재료 없음', '0', '', '0.0%', '25,000,000', DONE])
  })

  it('AC-13511.1: 막대는 50%가 끝이고 검은 선이 목표 자리다. 목표를 넘은 막대만 색이 다르다', () => {
    setup()
    const [fill, line] = ['[data-fill]', '[data-goal]'].map((q) => barOf('콜라겐 주사').querySelector<HTMLElement>(q)!)
    expect(fill.style.width).toBe('82.6%')
    expect(line.style.left).toBe('60%')
    expect(fill.className).toContain('bg-warning')
    expect(barOf('관절 주사').querySelector('[data-fill]')?.className).not.toContain('bg-warning')
    expect(barOf('콜라겐 주사').getAttribute('aria-hidden')).toBe('true') // 옆 칸 글이 같은 값을 말한다
  })

  it('AC-13511.1: 목표가 50%에 가까우면 막대 끝을 늘려 목표 선이 오른쪽 끝에 붙지 않는다', () => {
    setup({ change: (d) => (d.goal = 70) })
    expect(barOf('콜라겐 주사').querySelector<HTMLElement>('[data-goal]')!.style.left).toBe('87.5%') // 70 ÷ 80
    expect(screen.queryByText('목표 넘음')).toBeNull()
  })

  it('AC-13511.1: 단가 없는 재료가 섞이면 1건 재료값 곁에 알리고, 아는 단가가 하나도 없으면 숫자는 –다', () => {
    setup({ change: (d) => recipe(d, 'eswt', [{ src: 'inv', itemId: 'gauze', qty: 1 }]) })
    const note = '단가 없는 재료가 있어요재고 탭에서 단가를 적어 주세요'
    expect(cellsOf(rowOf('수액')).slice(3, 8)).toEqual([`14,800${note}`, '1,776,000', '', '21.1%', '6,624,000'])
    expect(cellsOf(rowOf('체외충격파')).slice(3, 8)).toEqual([`–${note}`, '–', '', '–', '–'])
    expect(rowOf('관절 주사').textContent).not.toContain('단가 없는')
  })

  it('AC-13511.1: 금액을 모르는 처방이 섞이면 비율과 남는 돈은 –이고 까닭을 적는다', () => {
    setup({ change: (d) => recipe(d, 'cast', [{ src: 'own', name: '석고 붕대', price: 5_000, qty: 2 }]) })
    expect(cellsOf(rowOf('깁스'))).toEqual(['깁스', '43', '3,280,000', '10,000', '430,000', '금액을 모르는 처방이 섞여 있어요', '–', '–', DONE])
    expect(barOf('깁스')).toBeNull()
  })

  it('AC-13511.1: 표 아래에 남는 돈과 건수의 뜻을 적는다', () => {
    setup()
    expect(screen.getByText('남는 돈은 재료비만 뺀 값이에요. 급여와 월세는 들어 있지 않아요. 여기서 치료를 바꿔도 통계 탭은 그대로예요.')).toBeTruthy()
    expect(screen.getByText('건수는 처방 수예요. 한 번 치료에 처방이 여럿 든 묶음은 실제보다 많게 보일 수 있어요.')).toBeTruthy()
  })
})

describe('목표 칸', () => {
  it('AC-13511.1: 목표를 고치고 칸을 나가면 저장되고 목표 넘음 표시가 바로 바뀐다', async () => {
    const { user, say, saveGoal } = setup()
    expect(goalBox().value).toBe('30')
    await type(user, goalBox(), '45')
    expect(saveGoal).not.toHaveBeenCalled()
    await user.tab()
    expect(saveGoal).toHaveBeenCalledExactlyOnceWith(45)
    expect(goalBox().value).toBe('45')
    expect(screen.queryByText('목표 넘음')).toBeNull()
    expect(say).toHaveBeenCalledExactlyOnceWith('저장했어요')
  })

  it('AC-13511.1: Enter로도 저장되고, 저장 중에는 기다림이며 다시 눌러도 나가도 한 번만 보낸다', async () => {
    const wait = deferred<SaveResult>()
    const { user, saveGoal } = setup({ saveGoal: () => wait.promise })
    await type(user, goalBox(), '25')
    await user.keyboard('{Enter}{Enter}')
    fireEvent.blur(goalBox())
    expect(saveGoal).toHaveBeenCalledExactlyOnceWith(25)
    expect(goalBox().getAttribute('aria-busy')).toBe('true')
    await act(async () => wait.resolve('ok'))
    expect(goalBox().hasAttribute('aria-busy')).toBe(false)
    await user.keyboard('{Enter}')
    fireEvent.blur(goalBox())
    expect(saveGoal).toHaveBeenCalledTimes(1) // 안 바뀐 목표는 보내지 않는다
  })

  it('AC-13511.1: 저장에 실패하면 앞 목표로 되돌리고 알린다', async () => {
    const { user, say } = setup({ saveGoal: async () => 'failed' })
    await type(user, goalBox(), '45')
    await user.keyboard('{Enter}')
    expect(goalBox().value).toBe('30')
    expect(say).toHaveBeenCalledExactlyOnceWith(SAVE_FAILED, 'bad')
    expect(screen.getByText('목표 넘음')).toBeTruthy()
  })

  it.each(['', '0'])('AC-13511.1: 1~99가 아닌 목표(%j)는 보내지 않고 앞 목표로 되돌린다', async (text) => {
    const { user, say, saveGoal } = setup()
    await user.clear(goalBox())
    if (text) await user.type(goalBox(), text)
    await user.tab()
    expect(saveGoal).not.toHaveBeenCalled()
    expect(goalBox().value).toBe('30')
    expect(say).toHaveBeenCalledExactlyOnceWith('목표는 1에서 99까지 적어 주세요', 'bad')
  })

  it('AC-13511.1: 두 자리 숫자만 적힌다', async () => {
    const { user, saveGoal } = setup()
    await type(user, goalBox(), '2가.57')
    expect(goalBox().value).toBe('25')
    await user.tab()
    expect(saveGoal).toHaveBeenCalledExactlyOnceWith(25)
  })
})

describe('재료 적는 창 — 넣기와 저장', () => {
  it('AC-13511.2: 창에 1건 받는 돈 · 1건 재료값 · 비율 · 목표와 적어 둔 재료가 있다', async () => {
    const { user } = setup()
    const box = await open(user, '콜라겐 주사')
    expect(sumOf(box)).toEqual([
      ['1건 받는 돈', '150,000원'],
      ['1건 재료값', '62,000원'],
      ['재료비 비율', '41.3%'],
      ['목표', '30% 아래'],
    ])
    expect(box.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['재료', '단가(원)', '쓰는 수', '값(원)', '지우기'])
    expect(useRows(box).slice(0, 4)).toEqual([
      ['콜라겐 주사제', '54,000', '1', '54,000', '지우기'],
      ['조영제', '3,000', '1', '3,000', '지우기'],
      ['국소마취제 앰플', '1,200', '1', '1,200', '지우기'],
      ['주사기 · 바늘', '650', '2', '1,300', '지우기'],
    ])
    expect(box.getByText('재고에서 고른 재료의 단가는 재고 탭을 따라 저절로 바뀌어요. 직접 적은 재료는 여기서 고쳐요.')).toBeTruthy()
  })

  it('AC-13511.2: 재고에서 고르면 한 개가 들어가고 숫자가 바로 바뀌며, [저장]해야 남는다', async () => {
    const { user, say, saveRecipe } = setup()
    const box = await open(user, '체외충격파')
    await user.selectOptions(pick(box), '알코올솜 · 200원')
    expect(pick(box).value).toBe('')
    expect(useRows(box)).toEqual([
      ['충격파 젤', '350', '1', '350', '지우기'],
      ['알코올솜', '200', '1', '200', '지우기'],
    ])
    expect(sumOf(box).slice(1, 3)).toEqual([
      ['1건 재료값', '550원'],
      ['재료비 비율', '0.7%'],
    ])
    expect(cellsOf(rowOf('체외충격파'))[3]).toBe('350') // 아직 저장 전
    expect(saveRecipe).not.toHaveBeenCalled()
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveRecipe).toHaveBeenCalledExactlyOnceWith({
      groupId: 'eswt',
      uses: [
        { src: 'inv', itemId: 'gel', qty: 1 },
        { src: 'inv', itemId: 'swab', qty: 1 },
      ],
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(say).toHaveBeenCalledExactlyOnceWith('저장했어요')
    expect(cellsOf(rowOf('체외충격파'))[3]).toBe('550')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '체외충격파 재료 고치기' }))
  })

  it('AC-13511.2: 고르기 목록에는 이미 넣은 것과 안 씀이 없고, 단가를 안 적은 것은 단가 없음이다. 지우면 다시 나온다', async () => {
    const { user } = setup()
    const box = await open(user, '체외충격파')
    const names = () => [...pick(box).options].map((o) => o.textContent)
    expect(names()[0]).toBe('재고에서 고르기')
    expect(names()).toHaveLength(1 + 13) // 물품 15 − 안 씀 1 − 이미 넣은 충격파 젤 1
    expect(names()).toContain('멸균 거즈 · 단가 없음')
    expect(names().join()).not.toMatch(/충격파 젤 ·|안 쓰는 주사기/)
    await user.click(box.getByRole('button', { name: '충격파 젤 지우기' }))
    expect(names()).toContain('충격파 젤 · 350원')
  })

  it('AC-13511.2: 이름과 단가를 직접 적어 넣고(Enter), 하나라도 비면 넣지 않고 알린다', async () => {
    const { user, say, saveRecipe } = setup()
    const box = await open(user, '깁스', '재료 적기')
    expect(box.getByText('아래에서 재료를 골라 넣어요.')).toBeTruthy()
    await user.type(field(box, '재료 이름'), '  석고 붕대 ')
    await user.click(box.getByRole('button', { name: '넣기' }))
    expect(say).toHaveBeenCalledExactlyOnceWith('재료 이름과 단가를 적어 주세요', 'bad')
    expect(box.getByText('아래에서 재료를 골라 넣어요.')).toBeTruthy()
    await user.type(field(box, '단가'), '4500{Enter}')
    expect(useRows(box)).toEqual([['석고 붕대', '4,500', '1', '4,500', '지우기']])
    expect([field(box, '재료 이름').value, field(box, '단가').value]).toEqual(['', ''])
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveRecipe).toHaveBeenCalledExactlyOnceWith({ groupId: 'cast', uses: [{ src: 'own', name: '석고 붕대', price: 4_500, qty: 1 }] })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '깁스 재료 고치기' })) // 단추 글이 바뀌어도 초점이 돌아온다
  })

  it('AC-13511.2: 직접 적던 재료를 [넣기] 전에 [저장]하면 말없이 버리지 않고 알린다', async () => {
    const { user, say, saveRecipe } = setup()
    const box = await open(user, '콜라겐 주사')
    await user.type(field(box, '재료 이름'), '방수포')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveRecipe).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledExactlyOnceWith('직접 적던 재료가 남아 있어요. [넣기]를 누르거나 지워 주세요', 'bad')
    expect(dialog('콜라겐 주사')).toBeTruthy()
  })

  it.each(['취소', '닫기', 'Esc'])('AC-13511.2: %s로 닫으면 저장하지 않고 그대로다', async (how) => {
    const { user, saveRecipe } = setup()
    const box = await open(user, '콜라겐 주사')
    await user.click(box.getByRole('button', { name: '콜라겐 주사제 지우기' }))
    expect(sumOf(box)[1]).toEqual(['1건 재료값', '8,000원'])
    if (how === 'Esc') await user.keyboard('{Escape}')
    else await user.click(box.getByRole('button', { name: how }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(saveRecipe).not.toHaveBeenCalled()
    expect(cellsOf(rowOf('콜라겐 주사'))[3]).toBe('62,000')
    const again = await open(user, '콜라겐 주사')
    expect(useRows(again)).toHaveLength(6)
  })

  it('AC-13511.2: 재료를 모두 지우면 빈 채로 저장할 때의 뜻을 알리고, 저장하면 재료 없음이다', async () => {
    const { user, saveRecipe } = setup()
    const box = await open(user, '체외충격파')
    const hint = '재료 없이 저장하면 재료가 안 드는 치료로 적혀요.'
    expect(box.queryByText(hint)).toBeNull()
    await user.click(box.getByRole('button', { name: '충격파 젤 지우기' }))
    expect(box.getByText(hint)).toBeTruthy()
    expect(dialog('체외충격파').contains(document.activeElement)).toBe(true) // 지운 단추와 함께 초점이 사라지지 않는다
    expect(sumOf(box).slice(1, 3)).toEqual([
      ['1건 재료값', '0원'],
      ['재료비 비율', '0.0%'],
    ])
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveRecipe).toHaveBeenCalledExactlyOnceWith({ groupId: 'eswt', uses: [] })
    expect(cellsOf(rowOf('체외충격파'))[3]).toBe('재료 없음')
  })

  it.each<[SaveResult, string]>([
    ['failed', SAVE_FAILED],
    ['blocked', PRIVATE],
  ])('AC-13511.2: 저장이 안 되면(%s) 창과 적은 것을 그대로 두고 알린다', async (result, text) => {
    const { user, say, saveRecipe } = setup({ saveRecipe: async () => result })
    const box = await open(user, '체외충격파')
    await type(user, field(box, '충격파 젤 쓰는 수'), '3')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenCalledExactlyOnceWith(text, 'bad')
    expect(field(box, '충격파 젤 쓰는 수').value).toBe('3')
    expect(box.getByRole('button', { name: '저장' }).hasAttribute('aria-busy')).toBe(false)
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveRecipe).toHaveBeenCalledTimes(2)
  })

  it('AC-13511.2: 저장 중에는 기다림이고 두 번 눌러도 한 번만 보내며 닫히지 않는다', async () => {
    const wait = deferred<SaveResult>()
    const { user, saveRecipe } = setup({ saveRecipe: () => wait.promise })
    const box = await open(user, '체외충격파')
    const save = box.getByRole('button', { name: '저장' })
    act(() => {
      save.click()
      save.click()
    })
    expect(saveRecipe).toHaveBeenCalledTimes(1)
    expect(save.getAttribute('aria-busy')).toBe('true')
    expect(box.getByRole<HTMLButtonElement>('button', { name: '취소' }).disabled).toBe(true)
    expect(field(box, '충격파 젤 쓰는 수').matches(':disabled')).toBe(true)
    await user.keyboard('{Escape}')
    expect(dialog('체외충격파')).toBeTruthy()
    await act(async () => wait.resolve('ok'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-13511.2: 재료가 한도까지 차면 더 넣을 수 없다고 알린다', async () => {
    const full = Array.from({ length: CASH_USES_MAX }, (_, i): CashUse => ({ src: 'own', name: `재료 ${i + 1}`, price: 100, qty: 1 }))
    const { user } = setup({ change: (d) => recipe(d, 'eswt', full) })
    const box = await open(user, '체외충격파')
    expect(box.getByText('재료는 50개까지 적을 수 있어요.')).toBeTruthy()
    expect(pick(box).disabled).toBe(true)
    expect(box.getByRole<HTMLButtonElement>('button', { name: '넣기' }).disabled).toBe(true)
    await user.click(box.getByRole('button', { name: '재료 50 지우기' }))
    expect(pick(box).disabled).toBe(false)
  })
})

describe('재료 적는 창 — 고치기와 지우기', () => {
  it('AC-13511.3: 재고 재료는 쓰는 수만 고치고, 직접 적은 재료는 이름 · 단가 · 쓰는 수를 고친다', async () => {
    const { user, saveRecipe } = setup()
    const box = await open(user, '관절 주사')
    expect(box.queryByRole('textbox', { name: '관절 주사약 단가' })).toBeNull()
    expect(box.queryByRole('textbox', { name: '관절 주사약 이름' })).toBeNull()
    await type(user, field(box, '일회용 방수포 단가'), '2500')
    await type(user, field(box, '일회용 방수포 쓰는 수'), '2')
    expect(useRows(box).at(-1)).toEqual(['일회용 방수포', '2,500', '2', '5,000', '지우기'])
    expect(sumOf(box)[1]).toEqual(['1건 재료값', '26,400원'])
    await type(user, field(box, '일회용 방수포 이름'), '방수 덮개')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveRecipe.mock.calls[0][0].uses.at(-1)).toEqual({ src: 'own', name: '방수 덮개', price: 2_500, qty: 2 })
    expect(saveRecipe.mock.calls[0][0].uses[0]).toEqual({ src: 'inv', itemId: 'hyal', qty: 1 })
  })

  it('AC-13511.3: 직접 적은 재료의 이름이나 단가를 비우고 나가면 앞 값으로 돌아온다', async () => {
    const { user } = setup()
    const box = await open(user, '관절 주사')
    await user.clear(field(box, '일회용 방수포 이름'))
    await user.clear(field(box, '일회용 방수포 단가'))
    expect(field(box, '일회용 방수포 이름').value).toBe('일회용 방수포')
    await user.tab()
    expect(field(box, '일회용 방수포 단가').value).toBe('1,300')
  })

  it.each([
    ['0.5', '0.5', '175'],
    ['0.01', '0.01', '3'],
    ['1.239', '1.23', '430'],
    ['120', '99', '34,650'],
  ])('AC-13511.3: 쓰는 수 %s은 나가면 %s이고 값은 %s원이다', async (text, shown, cost) => {
    const { user } = setup()
    const box = await open(user, '체외충격파')
    await type(user, field(box, '충격파 젤 쓰는 수'), text)
    expect(useRows(box)[0][3]).toBe(cost) // 나가기 전에도 값은 바로 바뀐다
    await user.tab()
    expect(useRows(box)[0]).toEqual(['충격파 젤', '350', shown, cost, '지우기'])
  })

  it.each(['0', '두 개', '-1'])('AC-13511.3: 쓰는 수 %s은 안 받고 앞 값으로 돌아온다', async (text) => {
    const { user } = setup()
    const box = await open(user, '콜라겐 주사')
    await type(user, field(box, '주사기 · 바늘 쓰는 수'), '3')
    await user.tab()
    fireEvent.change(field(box, '주사기 · 바늘 쓰는 수'), { target: { value: text } })
    expect(useRows(box)[3][3]).toBe('1,950')
    fireEvent.blur(field(box, '주사기 · 바늘 쓰는 수'))
    expect(useRows(box)[3]).toEqual(['주사기 · 바늘', '650', '3', '1,950', '지우기'])
  })

  it('AC-13511.3: 안 씀 물품은 줄에 남고, 재고에서 사라진 물품은 없어진 재료로 보이며 지울 수 있다', async () => {
    const { user, saveRecipe } = setup({
      change: (d) =>
        recipe(d, 'eswt', [
          { src: 'inv', itemId: 'old', qty: 1 },
          { src: 'inv', itemId: 'gone', qty: 2 },
          { src: 'inv', itemId: 'gauze', qty: 1 },
        ]),
    })
    const box = await open(user, '체외충격파')
    expect(useRows(box)).toEqual([
      ['안 쓰는 주사기', '500', '1', '500', '지우기'],
      ['없어진 재료', '–', '2', '–', '지우기'],
      ['멸균 거즈', '단가 없음', '1', '–', '지우기'],
    ])
    expect(sumOf(box)[1]).toEqual(['1건 재료값', '500원'])
    expect(box.getByText('단가 없는 재료는 빼고 셈했어요. 재고 탭에서 단가를 적으면 저절로 들어가요.')).toBeTruthy()
    await user.click(box.getByRole('button', { name: '없어진 재료 지우기' }))
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveRecipe.mock.calls[0][0].uses.map((u) => u.src === 'inv' && u.itemId)).toEqual(['old', 'gauze'])
  })

  it('AC-13511.3: 금액을 모르는 처방이 섞인 치료는 1건 받는 돈과 비율이 –이고 까닭을 적는다', async () => {
    const { user } = setup()
    const box = await open(user, '깁스', '재료 적기')
    await user.selectOptions(pick(box), '멸균 장갑 · 900원')
    expect(sumOf(box).slice(0, 3)).toEqual([
      ['1건 받는 돈', '–'],
      ['1건 재료값', '900원'],
      ['재료비 비율', '–'],
    ])
    expect(box.getByText('금액을 모르는 처방이 섞여 있어요')).toBeTruthy()
  })
})

describe('빈 자리 · 읽는 중 · 실패', () => {
  it('AC-13511.4: 치료 묶음이 없으면 표 대신 통계 탭에서 만들라고 말하고 그 탭으로 가는 단추를 준다', () => {
    setup({ change: (d) => (d.groups = []) })
    expect(screen.getByText('[치료 추가]로 넣거나, 통계 탭 › 처방별 추세에서 치료 묶음을 만들면 여기에 보여요.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '통계로 가기' }).getAttribute('href')).toBe('/stats')
    expect(screen.queryByRole('table')).toBeNull()
    expect(kpis().map((k) => k[1])).toEqual(['2,562만원', '–', '–'])
  })

  it('AC-13511.4: 그달 처방 자료가 없으면 통계 탭에서 그 달을 불러오라고 말한다', () => {
    setup({ codes: { codes: [] }, month: '2026-10' })
    expect(screen.getByText('10월 치료 자료가 아직 없어요. 통계 탭에서 10월을 불러오면 보여요.')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(kpis()[1]).toEqual(['치료에 들어간 재료값', '–', '치료 자료가 있어야 셈해요'])
  })

  it('AC-13513.6: 치료도 그달 자료도 없으면 못 누르는 [치료 추가] 대신 자료부터 불러오라고 한다', () => {
    setup({ change: (d) => (d.groups = []), codes: { codes: [] }, month: '2026-10' })
    expect(screen.getByText('10월 치료 자료가 아직 없어요. 통계 탭에서 10월을 불러오면 보여요.')).toBeTruthy()
  })

  it('AC-13513.6: 처방은 있는데 치료에 든 처방이 없으면 치료마다 이 처방이 없다고 보이고 위 칸은 모름이다', () => {
    setup({ codes: { codes: [{ code: 'XRAY01', count: 3, amount: 100 }] } })
    expect(cellsOf(rowOf('콜라겐 주사'))).toEqual(['콜라겐 주사', '0', '11월에는 이 처방이 없어요', DONE])
    expect(within(table()).getAllByText('11월에는 이 처방이 없어요')).toHaveLength(8)
    expect(kpis().map((k) => k[1])).toEqual(['2,562만원', '–', '–'])
  })

  it('AC-13511.4: 처방을 읽는 중이면 읽는 중이라고 하고 없다고 하지 않는다', () => {
    setup({ codes: { state: 'loading', codes: [] } })
    expect(screen.getByText('11월 치료 자료를 불러오는 중이에요').getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByText(/아직 없어요/)).toBeNull()
    expect(kpis().map((k) => k[1])).toEqual(['2,562만원', '–', '–'])
  })

  it('AC-13511.4: 처방을 못 읽으면 오류 카드와 [다시 불러오기]가 있고 0으로 그리지 않는다', async () => {
    const { user, reload } = setup({ codes: { state: 'failed', codes: [] } })
    expect(screen.getByRole('alert').textContent).toContain('E-CASH-READ')
    expect(kpis().map((k) => k[1])).toEqual(['2,562만원', '–', '–'])
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

// ── 치료 줄 추가 · 고치기 · 지우기(REQ-13513, 시안 careForm() · careDel()) ──

const NAMES: Record<string, string> = { SONO01: '초음파 유도', XRAY01: '엑스레이 촬영', BLK02: '신경차단술 큰 신경', COL01: '콜라겐 주사제', SW01: '체외충격파 치료', HYAL01: '관절강 주사', hyal02: '관절강 주사(양쪽)' }
const named = () => sampleCodes().map((c) => (NAMES[c.code] ? { ...c, name: NAMES[c.code] } : c))
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const careDialog = (title: string) => within(screen.getByRole('dialog', { name: title }))
const searchBox = (box: Box) => box.getByRole<HTMLInputElement>('searchbox', { name: '처방 찾기' })
const payBox = (box: Box) => box.getByRole<HTMLInputElement>('textbox', { name: '1건 받는 돈' })
const foundRows = (box: Box) => box.queryAllByRole('listitem').map((li) => li.textContent)
/** 고른 처방 표의 줄들 */
const pickedRows = (box: Box) => (box.queryByRole('table') === null ? [] : box.getAllByRole('row').slice(1).map((row) => [...row.children].map((td) => td.textContent)))
const careOf = (id: string, over: Partial<CashCare> = {}): CashCare => ({ id, name: null, codes: null, pay: null, hidden: false, ...over })

describe('치료 표 — 추가 · 고치기 · 지우기 자리', () => {
  it('AC-13513.6: 표 머리에 [치료 추가]가 있고 줄마다 재료 · 고치기 · 지우기가 있다', () => {
    setup()
    expect(button('치료 추가').disabled).toBe(false)
    const line = within(rowOf('콜라겐 주사'))
    expect(line.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['콜라겐 주사 재료 고치기', '콜라겐 주사 고치기', '콜라겐 주사 지우기'])
  })

  it('AC-13513.6: 처방 자료를 읽는 중이거나 그달 자료가 없으면 [치료 추가]는 아직 못 누른다', () => {
    setup({ codes: { state: 'loading', codes: [] } })
    expect(button('치료 추가').disabled).toBe(true)
    cleanup()
    setup({ codes: { codes: [] } })
    expect(button('치료 추가').disabled).toBe(true)
  })

  it('AC-13513.6: 그달 건수가 0인 치료는 맨 뒤에 보이고, 처방이 하나도 없는 치료는 그렇다고 말한다', () => {
    setup({
      change: (d) => {
        d.groups[0].codes = ['없는코드']
        d.cares = [careOf('new', { name: '빈 치료', codes: [] })]
      },
    })
    const trs = [...table().querySelectorAll<HTMLElement>('tbody tr')]
    expect(trs.slice(-2).map(cellsOf)).toEqual([
      ['콜라겐 주사', '0', '11월에는 이 처방이 없어요', DONE],
      ['빈 치료', '0', '세는 처방이 없어요', '재료 적기고치기지우기'],
    ])
    expect(trs).toHaveLength(9)
  })

  it('AC-13513.6: 받은 돈이 0원인 줄은 비율을 모른다고 하고 [1건 받는 돈 적기]로 바로 금액을 적는다', async () => {
    const { user, saveCares } = setup({ codes: { codes: named().map((c) => (c.code === 'SONO01' ? { ...c, amount: 0 } : c)) } })
    expect(cellsOf(rowOf('초음파 유도 주사'))).toEqual(['초음파 유도 주사', '380', '0', '5,350', '2,033,000', '처방 금액이 0원이라 비율을 몰라요.1건 받는 돈 적기', DONE])
    await user.click(button('초음파 유도 주사 1건 받는 돈 적기'))
    const box = careDialog('초음파 유도 주사 고치기')
    expect(box.getByText('이 처방은 비트에 0원으로 들어 있어요. 환자에게 받는 돈을 직접 적으면 비율이 나와요.')).toBeTruthy()
    expect(document.activeElement).toBe(payBox(box))
    await user.keyboard('70000')
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveCares).toHaveBeenCalledExactlyOnceWith([careOf('sono', { pay: 70_000 })])
    expect(cellsOf(rowOf('초음파 유도 주사')).slice(1, 8)).toEqual(['380', '26,600,000', '5,350', '2,033,000', '', '7.6%', '24,567,000'])
    expect(document.activeElement).toBe(button('치료 추가')) // 누른 단추가 사라져도 초점을 잃지 않는다
  })

  it('AC-13513.6: 치료 묶음이 하나도 없어도 [치료 추가]로 시작한다', async () => {
    const { user } = setup({ change: (d) => (d.groups = []), codes: { codes: named() } })
    await user.click(button('치료 추가'))
    const box = careDialog('치료 추가')
    await user.type(box.getByRole('textbox', { name: '치료 이름' }), '촬영')
    await user.type(searchBox(box), '엑스')
    await user.click(box.getByRole('button', { name: '엑스레이 촬영 넣기' }))
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(cellsOf(rowOf('촬영'))).toEqual(['촬영', '640', '9,600,000', '들어가는 재료를 아직 안 적었어요', '재료 적기고치기지우기'])
  })
})

describe('치료 추가 · 고치기 창', () => {
  it('AC-13513.7: 이름을 적고 처방을 찾아 넣어 저장하면 줄이 생기고 위 칸은 그대로다', async () => {
    const { user, say, saveCares } = setup({ codes: { codes: named() } })
    await user.click(button('치료 추가'))
    const box = careDialog('치료 추가')
    expect(document.activeElement).toBe(box.getByRole('textbox', { name: '치료 이름' }))
    expect(box.getByText('처방을 고르면 보여요')).toBeTruthy()
    await user.type(box.getByRole('textbox', { name: '치료 이름' }), ' 촬영 ')
    await user.type(searchBox(box), 'xray')
    expect(foundRows(box)).toEqual(['엑스레이 촬영 XRAY01 · 11월 640건 · 15,000원넣기'])
    await user.click(box.getByRole('button', { name: '엑스레이 촬영 넣기' }))
    expect(pickedRows(box)).toEqual([['엑스레이 촬영 XRAY01', '640', '15,000', '빼기']])
    expect(searchBox(box).value).toBe('')
    expect(document.activeElement).toBe(searchBox(box))
    expect(box.getByText('1건 15,000원')).toBeTruthy()
    await user.click(box.getByRole('button', { name: '저장' }))
    const [[saved]] = saveCares.mock.calls
    expect(saved).toEqual([careOf(saved[0].id, { name: '촬영', codes: ['XRAY01'] })])
    expect(saved[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/)
    expect(say).toHaveBeenCalledExactlyOnceWith('치료를 추가했어요')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(cellsOf(rowOf('촬영')).slice(0, 3)).toEqual(['촬영', '640', '9,600,000'])
  })

  it('AC-13513.7: 찾기는 이름과 코드로 하고 건수 많은 차례로 다섯까지다. 이미 넣은 처방과 나머지 줄은 안 나오고, 없으면 없다고 말한다', async () => {
    const { user } = setup({ codes: { codes: named() } })
    await user.click(button('치료 추가'))
    const box = careDialog('치료 추가')
    await user.type(searchBox(box), '0')
    expect(foundRows(box)).toHaveLength(5)
    expect(foundRows(box)[0]).toContain('SW01 · 11월 700건')
    expect(box.getByText('더 있어요. 이름을 조금 더 적어 주세요')).toBeTruthy()
    await user.clear(searchBox(box))
    await user.type(searchBox(box), '관절강')
    expect(foundRows(box).map((text) => text?.split(' · ')[0])).toEqual(['관절강 주사 HYAL01', '관절강 주사(양쪽) hyal02'])
    expect(box.queryByText(/더 있어요/)).toBeNull()
    await user.clear(searchBox(box))
    await user.type(searchBox(box), '_REST')
    expect(foundRows(box)).toEqual([])
    expect(box.getByText('찾는 처방이 없어요. 11월에 나온 처방에서 찾아요')).toBeTruthy()
    await user.keyboard('{Enter}') // 찾는 중 Enter는 저장이 아니다
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('AC-13513.7: 다른 치료에 든 처방은 어디에 있는지 보이고 [옮겨 넣기]다. 저장하면 그 치료에서 빠진다', async () => {
    const { user, saveCares } = setup({ codes: { codes: named() } })
    await user.click(button('도수치료 고치기'))
    const box = careDialog('도수치료 고치기')
    expect(pickedRows(box)).toEqual([['MT01', '250', '100,000', '빼기']]) // 이름을 모르면 코드만
    await user.type(searchBox(box), '큰 신경')
    expect(foundRows(box)).toEqual(['신경차단술 큰 신경 BLK02 · 11월 120건 · 90,000원 · 지금은 신경차단 주사에 있어요옮겨 넣기'])
    await user.click(box.getByRole('button', { name: '신경차단술 큰 신경 옮겨 넣기' }))
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveCares).toHaveBeenCalledExactlyOnceWith([careOf('manual', { codes: ['MT01', 'BLK02'] })])
    expect(cellsOf(rowOf('도수치료'))[1]).toBe('370')
    expect(cellsOf(rowOf('신경차단 주사'))[1]).toBe('300')
  })

  it('AC-13513.7: 처방을 빼고 이름을 바꾸고 1건 받는 돈을 직접 적으면 표와 위 칸이 바로 바뀐다', async () => {
    const { user, say, saveCares } = setup({ codes: { codes: named() } })
    await user.click(button('관절 주사 고치기'))
    const box = careDialog('관절 주사 고치기')
    expect(box.getByRole<HTMLInputElement>('textbox', { name: '치료 이름' }).value).toBe('관절 주사')
    await user.click(box.getByRole('button', { name: '관절강 주사(양쪽) 빼기' }))
    expect(document.activeElement).toBe(searchBox(box))
    await type(user, box.getByRole('textbox', { name: '치료 이름' }), '무릎 주사')
    await user.click(box.getByRole('button', { name: '직접 적기' }))
    expect(document.activeElement).toBe(payBox(box))
    await user.type(payBox(box), '100000')
    const used = kpis()[1][1]
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveCares).toHaveBeenCalledExactlyOnceWith([careOf('joint', { name: '무릎 주사', codes: ['HYAL01'], pay: 100_000 })])
    expect(say).toHaveBeenCalledExactlyOnceWith('저장했어요')
    expect(cellsOf(rowOf('무릎 주사')).slice(1, 4)).toEqual(['250', '25,000,000', '22,700']) // 재료는 그대로 따라온다
    expect(kpis()[1][1]).not.toBe(used)
    expect(document.activeElement).toBe(button('무릎 주사 고치기'))
  })

  it('AC-13513.7: 직접 적은 돈이 있던 치료는 그 금액으로 열리고, [처방 금액대로]로 되돌리면 통계 묶음 그대로다', async () => {
    const { user, saveCares } = setup({ change: (d) => (d.cares = [careOf('eswt', { pay: 90_000 })]) })
    await user.click(button('체외충격파 고치기'))
    const box = careDialog('체외충격파 고치기')
    expect(payBox(box).value).toBe('90,000')
    await user.click(box.getByRole('button', { name: '처방 금액대로' }))
    expect(box.getByText('1건 70,000원')).toBeTruthy()
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveCares).toHaveBeenCalledExactlyOnceWith([careOf('eswt')])
  })

  it('AC-13513.7: 이름이 없거나 · 같은 이름이 있거나 · 처방이 없거나 · 직접 적기에 금액이 없으면 저장하지 않고 무엇이 빠졌는지 말한다', async () => {
    const { user, say, saveCares } = setup({ codes: { codes: named() } })
    await user.click(button('치료 추가'))
    const box = careDialog('치료 추가')
    const name = box.getByRole<HTMLInputElement>('textbox', { name: '치료 이름' })
    const save = () => user.click(box.getByRole('button', { name: '저장' }))
    await save()
    expect(say).toHaveBeenLastCalledWith('치료 이름을 적어 주세요', 'bad')
    expect(document.activeElement).toBe(name)
    await user.type(name, '수액')
    await save()
    expect(say).toHaveBeenLastCalledWith('같은 이름의 치료가 이미 있어요', 'bad')
    await type(user, name, '촬영')
    await save()
    expect(say).toHaveBeenLastCalledWith('처방을 하나 이상 넣어 주세요', 'bad')
    expect(document.activeElement).toBe(searchBox(box))
    await user.type(searchBox(box), 'xray')
    await user.click(box.getByRole('button', { name: '엑스레이 촬영 넣기' }))
    await user.click(box.getByRole('button', { name: '직접 적기' }))
    await save()
    expect(say).toHaveBeenLastCalledWith('1건 받는 돈을 적어 주세요', 'bad')
    expect(document.activeElement).toBe(payBox(box))
    expect(saveCares).not.toHaveBeenCalled()
  })

  it.each<[SaveResult, string]>([
    ['failed', SAVE_FAILED],
    ['blocked', PRIVATE],
  ])('AC-13513.7: 저장이 안 되면(%s) 창과 적은 것을 그대로 두고, 다시 눌러도 같은 치료다', async (result, text) => {
    const { user, say, saveCares } = setup({ codes: { codes: named() }, saveCares: async () => result })
    await user.click(button('치료 추가'))
    const box = careDialog('치료 추가')
    await user.type(box.getByRole('textbox', { name: '치료 이름' }), '촬영')
    await user.type(searchBox(box), 'xray')
    await user.click(box.getByRole('button', { name: '엑스레이 촬영 넣기' }))
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(say).toHaveBeenCalledExactlyOnceWith(text, 'bad')
    expect(pickedRows(box)).toHaveLength(1)
    await user.click(box.getByRole('button', { name: '저장' }))
    expect(saveCares.mock.calls[1][0][0].id).toBe(saveCares.mock.calls[0][0][0].id) // 두 줄이 생기지 않는다
  })

  it('AC-13513.7: [취소]하면 저장하지 않고 그대로다', async () => {
    const { user, saveCares } = setup()
    await user.click(button('수액 고치기'))
    const box = careDialog('수액 고치기')
    await type(user, box.getByRole('textbox', { name: '치료 이름' }), '다른 이름')
    await user.click(box.getByRole('button', { name: '취소' }))
    expect(saveCares).not.toHaveBeenCalled()
    expect(rowOf('수액')).toBeTruthy()
  })

  it('AC-13513.7: 금액을 모르는 처방이 섞였거나 그달에 안 나온 처방이면 1건 금액 대신 까닭을 적는다', async () => {
    const { user } = setup({ change: (d) => (d.groups[0].codes = ['없는코드']) })
    await user.click(button('깁스 고치기'))
    expect(careDialog('깁스 고치기').getByText('금액을 모르는 처방이 섞여 있어요')).toBeTruthy()
    expect(pickedRows(careDialog('깁스 고치기'))[1]).toEqual(['CAST02', '2', '–', '빼기'])
    await user.keyboard('{Escape}')
    await user.click(button('콜라겐 주사 고치기'))
    const box = careDialog('콜라겐 주사 고치기')
    expect(pickedRows(box)).toEqual([['없는코드', '0', '–', '빼기']])
    expect(box.getByText('11월에는 이 처방이 없어요')).toBeTruthy()
  })
})

describe('치료 지우기 · 다시 넣기', () => {
  it('AC-13513.8: 한 번 묻고 지우면 표에서 빠지고, [지운 치료 n개 다시 넣기]로 재료까지 돌아온다', async () => {
    const { user, say, saveCares } = setup()
    const was = cellsOf(rowOf('콜라겐 주사'))
    expect(screen.queryByRole('button', { name: /다시 넣기/ })).toBeNull()
    await user.click(button('콜라겐 주사 지우기'))
    const ask = within(screen.getByRole('alertdialog', { name: '콜라겐 주사 치료를 지울까요?' }))
    expect(ask.getByText('이 표에서만 없어져요. 통계 탭은 그대로이고, 표 아래에서 다시 넣을 수 있어요.')).toBeTruthy()
    await user.click(ask.getByRole('button', { name: '지우기' }))
    expect(saveCares).toHaveBeenLastCalledWith([careOf('regen', { hidden: true })])
    expect(say).toHaveBeenLastCalledWith('지웠어요')
    expect(within(table()).queryByRole('cell', { name: '콜라겐 주사' })).toBeNull()
    expect(document.activeElement).toBe(button('치료 추가'))

    await user.click(button('수액 지우기'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '지우기' }))
    await user.click(button('지운 치료 2개 다시 넣기'))
    expect(saveCares).toHaveBeenLastCalledWith([careOf('regen'), careOf('iv')])
    expect(say).toHaveBeenLastCalledWith('다시 넣었어요')
    expect(cellsOf(rowOf('콜라겐 주사'))).toEqual(was)
    expect(screen.queryByRole('button', { name: /다시 넣기/ })).toBeNull()
  })

  it('AC-13513.8: 지우기가 안 되면 창에 알리고 줄은 그대로다', async () => {
    const { user, say } = setup({ saveCares: async () => 'failed' })
    await user.click(button('수액 지우기'))
    const ask = within(screen.getByRole('alertdialog'))
    await user.click(ask.getByRole('button', { name: '지우기' }))
    expect(ask.getByRole('alert').textContent).toBe('지우지 못했어요. 다시 눌러 주세요')
    expect(say).not.toHaveBeenCalled()
    expect(rowOf('수액')).toBeTruthy()
  })

  it('AC-13513.8: 모두 지워도 다시 넣을 수 있다', async () => {
    const { user } = setup({ change: (d) => (d.cares = d.groups.map((g) => careOf(g.id, { hidden: true }))) })
    expect(screen.queryByRole('table')).toBeNull()
    await user.click(button('지운 치료 8개 다시 넣기'))
    expect(rowOf('콜라겐 주사')).toBeTruthy()
  })

  it('AC-13513.6: 건수가 0인 치료의 재료 창도 열리고 1건 받는 돈을 적었으면 비율이 나온다', async () => {
    const { user } = setup({
      change: (d) => {
        d.groups[0].codes = ['없는코드']
        d.cares = [careOf('regen', { pay: 124_000 })]
      },
    })
    const box = await open(user, '콜라겐 주사')
    expect(sumOf(box).slice(0, 3)).toEqual([
      ['1건 받는 돈', '124,000원'],
      ['1건 재료값', '62,000원'],
      ['재료비 비율', '50.0%'],
    ])
  })
})
