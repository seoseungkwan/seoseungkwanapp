// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://n-medi.vercel.app/cashbook" }
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import { CashbookScreen } from '@/components/cashbook/CashbookScreen'
import { monthRange } from '@/lib/analytics/dates'
import { shortWon, won } from '@/lib/cashbook/format'
import { openDemoPage, openTestDemo, TEST_TODAY } from '../../helper/kit.test.data'
import type { DemoWorld } from '../../types'
import { makeWorld, sumVisits, visitsIn } from '../../world'
import { cashbookPack } from './index'
import { peers } from './peers.test.data'

// 수입지출 화면(specs/demo TASK-11)을 체험 통로 위에 띄운다: 진짜 화면 부품 → 진짜 저장 파일 → 체험 저장소. 다른 탭의 표는 peers가 준다.
// 시험은 차례로 이어진다(한 창에서 계속 쓰는 것처럼). 엑셀은 파일로 적는 마지막 한 걸음만 흉내 낸다

vi.mock('xlsx', async (original) => ({ ...(await original<typeof import('xlsx')>()), writeFile: vi.fn() }))

const packs = [peers, cashbookPack({ stats: peers, office: peers })]
let world: DemoWorld

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 14, 6, 5) })
  vi.stubGlobal('scrollTo', vi.fn())
  world = makeWorld(TEST_TODAY)
  await openDemoPage({ packs, world })
}, 60_000)
afterEach(cleanup)
afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const WAIT = { timeout: 20_000 }
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
const note = () => screen.getByRole('status').textContent
const dialog = () => within(screen.getByRole('dialog'))

/** 화면을 연다(다른 탭에 갔다 온 것과 같다) */
async function open(view?: string): Promise<UserEvent> {
  render(<CashbookScreen />)
  await screen.findByRole('region', { name: '11월 숫자' }, WAIT)
  await waitFor(() => expect(button('엑셀로 받기').disabled).toBe(false), WAIT)
  const user = userEvent.setup()
  if (view) await user.click(button(view))
  return user
}
function healthy() {
  expect(screen.queryByRole('alert')).toBeNull()
  expect(document.body.textContent).not.toMatch(/불러오지 못했어요|찾지 못했어요|아직 없어요|E-[A-Z]+-/)
}
/** 이 창을 새로 고친 것: 저장 자리에 적힌 것만으로 다시 만든 체험 */
const refreshed = () => openTestDemo({ world, packs, storage: window.sessionStorage }).db

describe('켜자마자', () => {
  it('AC-14006.3: 한눈에의 매출은 세계의 총진료비이고 네 칸 · 쓴 곳 · 그래프 · 치료 넷이 모두 차 있다', async () => {
    await open()
    healthy()
    const numbers = within(screen.getByRole('region', { name: '11월 숫자' }))
    for (const name of ['들어온 돈', '나간 돈', '남은 돈', '재료비 비율']) {
      const cell = numbers.getByText(name).closest('[data-kpi]')!
      expect(cell.textContent, name).toMatch(/\d/)
      expect(cell.textContent, name).not.toContain('–')
    }
    const range = monthRange('2026-11')
    const sum = sumVisits(visitsIn(world, range.from, range.to))
    const incomes = within(screen.getByRole('region', { name: '11월에 들어온 돈' }))
    expect(incomes.getByRole('row', { name: /^공단에서 받을 돈/ }).textContent).toContain(won(sum.claim))
    expect(incomes.queryByText('그 밖의 진료비')).toBeNull()
    const spent = within(screen.getByRole('region', { name: '어디에 썼나' }))
    for (const name of ['직원 급여', '월세', '재료비', '광고비']) expect(spent.getByRole('row', { name: new RegExp(`^${name}`) }).textContent).toMatch(/\d{2,}/)
    expect(within(screen.getByRole('region', { name: '재료비 비율이 높은 치료' })).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByRole('region', { name: '재료비 비율이 높은 치료' })).getByText('목표 넘음')).toBeTruthy()
    expect(button(new RegExp(`^11월 들어온 돈`))).toBeTruthy()
    expect(shortWon(sum.total).length).toBeGreaterThan(3)
  })

  it('AC-14004.1: 이번 달은 14일까지의 매출이고, 열두 달 앞까지 가도 비지 않는다', async () => {
    const user = await open()
    await user.click(button('다음 달'))
    expect(screen.getByRole('note').textContent).toContain('12월은 아직 안 끝났어요. 12월 14일까지 들어온 매출이에요.')
    await user.click(button('장부'))
    expect(within(screen.getByRole('table', { name: '12월 장부' })).getAllByText('직접 적음').length).toBeGreaterThan(0)
    for (let i = 0; i < 7; i++) await user.click(button('앞 달'))
    expect(within(screen.getByRole('table', { name: '5월 장부' })).getAllByText('직접 적음').length).toBeGreaterThan(0)
  })

  it('AC-14004.1: 네 화면 모두 오류와 빈 자리가 없다', async () => {
    const user = await open('장부')
    healthy()
    expect(within(screen.getByRole('table', { name: '11월 장부' })).getAllByRole('row').length).toBeGreaterThan(15)
    for (const from of ['매출에서', '직원 탭에서', '재고 탭에서', '수납일지에서', '달마다 나가는 돈', '직접 적음']) {
      if (screen.queryByRole('button', { name: '11월 앞부분 더 보기' })) await user.click(button('11월 앞부분 더 보기'))
      expect(screen.getAllByText(from).length, from).toBeGreaterThan(0)
    }
    await user.click(button('달마다 나가는 돈'))
    healthy()
    const fixed = within(screen.getByRole('table', { name: '달마다 나가는 돈' }))
    expect(fixed.getAllByRole('row').length).toBeGreaterThan(8)
    expect(fixed.getByText(/^2027년 1월부터 [\d,]+원$/)).toBeTruthy()
    await user.click(button('치료별 재료비'))
    healthy()
    expect(within(screen.getByRole('table', { name: '11월 치료마다 재료비 비율' })).getAllByRole('row')).toHaveLength(7)
  })
})

describe('실제로 써 보기', () => {
  it('AC-14004.1 · AC-14004.2: 장부에 넣고 고치고 지운 것이 바로 보이고, 나갔다 와도 새로 고쳐도 남는다', async () => {
    let user = await open('장부')
    const form = within(screen.getByRole('form', { name: '장부에 넣기' }))
    await user.selectOptions(form.getByLabelText('항목'), '수리 · 집기')
    await user.type(form.getByLabelText('내용'), '대기실 전등')
    await user.type(form.getByLabelText('금액(원)'), '45000')
    await user.click(form.getByRole('button', { name: '넣기' }))
    await waitFor(() => expect(note()).toContain('장부에 넣었어요'))

    cleanup()
    user = await open('장부')
    await user.click(button('11월 30일 수리 · 집기 대기실 전등 고치기'))
    await user.clear(dialog().getByLabelText('금액(원)'))
    await user.type(dialog().getByLabelText('금액(원)'), '90000')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    await waitFor(() => expect(note()).toContain('저장했어요'))
    expect(refreshed().rows('cashbook_lines').filter((row) => row.memo === '대기실 전등')).toEqual([expect.objectContaining({ day: '2026-11-30', amount: 90_000 })])

    cleanup()
    user = await open('장부')
    await user.click(button('11월 30일 수리 · 집기 대기실 전등 지우기'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '지우기' }))
    await waitFor(() => expect(note()).toContain('지웠어요'))
    expect(screen.queryByText('대기실 전등')).toBeNull()
    expect(refreshed().rows('cashbook_lines').some((row) => row.memo === '대기실 전등')).toBe(false)
  })

  it('AC-14004.1: 저절로 들어온 줄을 빼고, 빠져 있던 줄을 다시 넣는다', async () => {
    let user = await open('장부')
    await user.click(button('11월 앞부분 더 보기'))
    const back = button(/다시 넣기$/).getAttribute('aria-label')!
    await user.click(button(back))
    await waitFor(() => expect(note()).toContain('다시 넣었어요'))
    await user.click(button(/^11월 30일 월세 .*빼기$/))
    await waitFor(() => expect(note()).toContain('장부에서 뺐어요'))

    cleanup()
    user = await open('장부')
    await user.click(button('11월 앞부분 더 보기'))
    expect(button(/다시 넣기$/).getAttribute('aria-label')).toMatch(/^11월 30일 월세 /)
    expect(refreshed().rows('cashbook_skips').filter((row) => row.month === '2026-11')).toHaveLength(1)
  })

  it('AC-14004.1: 달마다 나가는 돈을 더하고 고치고 지운다', async () => {
    let user = await open('달마다 나가는 돈')
    await user.click(button('항목 더하기'))
    await user.type(dialog().getByLabelText('항목'), '화재보험')
    await user.type(dialog().getByLabelText('한 달 금액(원)'), '120000')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    cleanup()
    user = await open('달마다 나가는 돈')
    await user.click(button('화재보험 고치기'))
    await user.clear(dialog().getByLabelText('한 달 금액(원)'))
    await user.type(dialog().getByLabelText('한 달 금액(원)'), '150000')
    await user.click(dialog().getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('row', { name: /^화재보험/ }).textContent).toContain('150,000')
    expect(refreshed().rows('cashbook_fixed').find((row) => row.name === '화재보험')?.steps).toEqual([{ from: '2026-11', amount: 150_000 }])

    await user.click(button('화재보험 지우기'))
    await user.click(screen.getByRole('checkbox'))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: '지우기' }))
    await waitFor(() => expect(screen.queryByRole('row', { name: /^화재보험/ })).toBeNull())
    expect(refreshed().rows('cashbook_fixed').some((row) => row.name === '화재보험')).toBe(false)
  })

  it('AC-14004.1: 안 적은 치료에 재료를 적고 목표를 바꾼다', async () => {
    let user = await open('치료별 재료비')
    await user.click(button('C-arm 주사 재료 적기'))
    await user.selectOptions(dialog().getByLabelText('재고에서 고르기'), 'i-syringe')
    await user.type(dialog().getByLabelText('재료 이름'), '멸균 덮개')
    await user.type(dialog().getByLabelText('단가'), '1200')
    await user.click(dialog().getByRole('button', { name: '넣기' }))
    await user.click(dialog().getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const goal = screen.getByLabelText('목표 비율')
    await user.clear(goal)
    await user.type(goal, '25{Enter}')
    await waitFor(() => expect(note()).toContain('저장했어요'))

    cleanup()
    user = await open('치료별 재료비')
    expect(screen.getByLabelText<HTMLInputElement>('목표 비율').value).toBe('25')
    expect(screen.getByRole('row', { name: /^C-arm 주사/ }).textContent).toContain('1,330')
    expect(refreshed().rows('cashbook_settings')).toEqual([expect.objectContaining({ goal: 25 })])
  })

  it('AC-14004.1: 엑셀로 받으면 시트 셋이 화면과 같은 숫자로 만들어진다', async () => {
    const user = await open()
    await user.click(button('엑셀로 받기'))
    await waitFor(() => expect(XLSX.writeFile).toHaveBeenCalledTimes(1), WAIT)
    const [book, name] = vi.mocked(XLSX.writeFile).mock.calls[0]
    expect(name).toBe('수입지출_2026-11.xlsx')
    expect(book.SheetNames).toEqual(['한눈에', '장부', '치료별 재료비'])
    const total = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets['한눈에'], { header: 1 }).find((row) => row[0] === '나간 돈')![1]
    expect(screen.getByRole('region', { name: '어디에 썼나' }).textContent).toContain(won(Number(total)))
    await waitFor(() => expect(note()).toContain('수입지출_2026-11.xlsx'))
  })
})
