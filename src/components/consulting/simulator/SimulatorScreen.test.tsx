// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeCost, makeFacts, makeSeries } from '@/lib/consulting/fixtures'
import type { Clinic, ConsultNotes, CostRow, SavedScenario } from '@/types/consulting'
import { ConsultingProvider } from '../provider'
import type { ConsultingStore } from '../store'
import { fakeStore, NO_NOTES } from '../testStore'
import { SimulatorScreen } from './SimulatorScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 경영 시뮬레이터 화면(spec consulting REQ-13215). 숫자는 지어낸 것이다

const TODAY = '2026-12-13'
const A: Clinic = { id: 'a', name: '가나정형외과', own: true, region: '부산' }
const series = (id: string, from: string) => makeSeries({ id, from, to: addDays(TODAY, -1), day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) })
const COST: CostRow = makeCost('2026-01', { id: 'a', rent: 10_000_000, mgmt: 1_000_000, interest: 0, lease: 0, material: 5_000_000, outsourcing: 0, other: 0, doctorPay: 30_000_000, staffPay: 25_000_000 })

type Saved = Parameters<ConsultingStore['saveScenario']>[0]
const draw = (notes: Partial<ConsultNotes> = { costs: [COST] }, over: Partial<ConsultingStore> = {}) =>
  render(
    <ConsultingProvider today={TODAY} store={fakeStore({ clinics: [A], today: TODAY, series, facts: (id) => makeFacts({ id, pay: [] }), notes: { ...NO_NOTES, ...notes }, over })}>
      <SimulatorScreen today={TODAY} />
    </ConsultingProvider>,
  )
const region = (name: string) => screen.findByRole('region', { name })
const result = async () => (await region('이렇게 돼요')).textContent!
/** 결과 표의 그 줄 칸 글 [지금, 낙관, 기본, 보수] */
const line = async (name: string) => {
  const row = within(await region('이렇게 돼요')).getAllByRole('row').find((r) => r.querySelector('td')?.textContent?.startsWith(name))!
  return [...row.querySelectorAll('td')].slice(1).map((td) => td.textContent)
}
const turnOn = async (name: string) => fireEvent.click(within(await region('이렇게 바꾸면')).getByRole('checkbox', { name }))

afterEach(cleanup)

describe('경영 시뮬레이터', () => {
  it('AC-13215.1: 지금 매출·비용·이익·손익분기가 먼저 나오고 실제와 넣은 값 꼬리표가 다르다', async () => {
    draw()
    const now = await region('지금')
    await waitFor(() => expect(now.textContent).toContain('7,100만 원'))
    for (const text of ['한 달 매출', '한 달 비용', '한 달 이익', '손익분기 매출', '실제', '넣은 값']) expect(now.textContent).toContain(text)
  })
  it('AC-13215.7: 아무 가정도 켜지 않으면 세 경우가 모두 지금과 같고 투자금도 없다', async () => {
    draw()
    await waitFor(async () => expect((await line('한 달 비용'))[0]).toContain('7,100만 원'))
    const [now, ...cases] = await line('한 달 매출')
    expect(new Set(cases)).toEqual(new Set([now]))
    expect((await line('투자금 회수'))[2]).toBe('투자 없음')
  })
  it('AC-13215.2: 방사선사·원무 채용을 켜고 사람 수를 바꾸면 비용이 바로 늘고, 늘어날 환자를 적기 전에는 매출이 그대로다', async () => {
    draw()
    await waitFor(async () => expect((await line('한 달 비용'))[0]).toContain('7,100만 원'))
    await turnOn('방사선사 채용')
    expect((await line('한 달 비용'))[2]).toContain('7,430만 원')
    await turnOn('원무 채용')
    expect((await line('한 달 비용'))[2]).toContain('7,705만 원')
    const many = screen.getAllByLabelText(/^사람 수/)[0]!
    fireEvent.change(many, { target: { value: '2' } })
    expect((await line('한 달 비용'))[2]).toContain('8,035만 원')
    const sales = await line('한 달 매출')
    expect(sales[2]).toBe(sales[0])
    expect(await result()).toContain('늘어날 환자를 적지 않은 가정')
  })
  it('AC-13215.2: 슬라이더로도 같은 칸이 움직이고, 끄면 처음으로 돌아온다', async () => {
    draw()
    await waitFor(async () => expect((await line('한 달 비용'))[0]).toContain('7,100만 원'))
    await turnOn('월세 변경')
    fireEvent.change(screen.getByRole('slider', { name: /한 달에 바뀌는 금액/ }), { target: { value: '2000000' } })
    expect((await line('한 달 비용'))[2]).toContain('7,300만 원')
    expect(screen.getByLabelText<HTMLInputElement>(/^한 달에 바뀌는 금액$/).value).toBe('2,000,000')
    await turnOn('월세 변경')
    expect((await line('한 달 비용'))[2]).toContain('7,100만 원')
  })
  it('AC-13215.4: 낙관·기본·보수가 나란히 있고 곱하는 비율을 바꾸면 그 경우만 바뀐다', async () => {
    draw()
    await waitFor(async () => expect((await line('한 달 비용'))[0]).toContain('7,100만 원'))
    await turnOn('신환 증감')
    fireEvent.change(screen.getByLabelText(/신환이 바뀌는 비율$/), { target: { value: '50' } })
    const before = await line('한 달 매출')
    expect(new Set(before).size).toBe(4)
    fireEvent.change(screen.getByLabelText(/낙관.*비율/), { target: { value: '200' } })
    const after = await line('한 달 매출')
    expect(after[1]).not.toBe(before[1])
    expect([after[0], after[2], after[3]]).toEqual([before[0], before[2], before[3]])
  })
  it('AC-13215.5: 모르는 비용은 0으로 셈하지 않고 무엇이 빠졌는지 말하며, 그 자리에서 넣어 저장할 수 있다', async () => {
    const saveCost = vi.fn(async (row: CostRow) => row)
    draw({ costs: [{ ...COST, rent: null }] }, { saveCost })
    const now = await region('지금')
    await waitFor(() => expect(now.textContent).toContain('월세'))
    expect((await line('한 달 이익'))[0]).toBe('–')
    expect(now.textContent).toContain('몰라서')
    fireEvent.change(within(now).getByLabelText('월세'), { target: { value: '10000000' } })
    expect((await line('한 달 비용'))[0]).toContain('7,100만 원')
    fireEvent.click(within(now).getByRole('button', { name: /비용으로 저장/ }))
    await waitFor(() => expect(saveCost).toHaveBeenCalledTimes(1))
    expect(saveCost.mock.calls[0]![0]).toMatchObject({ id: 'a', month: '2026-11', rent: 10_000_000, mgmt: 1_000_000, staffPay: 25_000_000 })
  })
  it('AC-13215.5: 비용을 처음 저장한 뒤에도 이익이 그대로 보인다(모름으로 돌아가지 않는다)', async () => {
    const server: CostRow[] = []
    const saveCost = vi.fn(async (row: CostRow) => {
      server.push(row)
      return row
    })
    draw({}, { saveCost, notes: async () => ({ ...NO_NOTES, costs: [...server] }) })
    const now = await region('지금')
    for (const name of ['월세', '관리비', '이자', '리스', '재료비', '외주비', '그 밖의 비용', '원장님 급여', '직원 급여']) fireEvent.change(await within(now).findByLabelText(name), { target: { value: '1000000' } })
    const profit = (await line('한 달 이익'))[0]
    expect(profit).not.toBe('–')
    fireEvent.click(within(now).getByRole('button', { name: /비용으로 저장/ }))
    await waitFor(() => expect(within(now).queryByRole('button', { name: /비용으로 저장/ })).toBeNull())
    expect((await line('한 달 이익'))[0]).toBe(profit)
  })
  it.each([['읽는 중', () => new Promise<ConsultNotes>(() => undefined), /비용을 불러오는 중/], ['못 읽음', () => Promise.reject(new Error('끊김')), /비용을 읽지 못했어요/]])(
    'AC-13215.5, AC-13209.2: 적어 둔 비용을 %s이면 모름이라 하지 않고 넣거나 저장하게 하지 않는다',
    async (_name, notes, text) => {
      draw({}, { notes })
      const now = await region('지금')
      await waitFor(() => expect(now.textContent).toMatch(text))
      expect(now.textContent).not.toContain('모름')
      expect(within(now).queryByLabelText('월세')).toBeNull()
      expect(within(now).queryByRole('button', { name: /비용으로 저장/ })).toBeNull()
    },
  )
  it('AC-13215.5: 직원 탭 급여에 회사 부담금이 없으면 빠졌다고 말한다', async () => {
    render(
      <ConsultingProvider today={TODAY} store={fakeStore({ clinics: [A], today: TODAY, series, facts: (id) => makeFacts({ id, pay: ['2026-10', '2026-11'].map((month) => ({ month, staff: 25_000_000, employer: null, byJob: {} })) }), notes: { ...NO_NOTES, costs: [COST] } })}>
        <SimulatorScreen today={TODAY} />
      </ConsultingProvider>,
    )
    const now = await region('지금')
    await waitFor(() => expect(now.textContent).toContain('회사 부담금이 빠져 있어요'))
  })
  it('AC-13215.6: 이름을 붙여 저장하고, 저장한 것을 네 개까지 나란히 견주고 다시 열 수 있다', async () => {
    // 저장한 뒤 틀이 기록을 한 번 더 읽으므로 가짜 서버도 저장한 것을 기억한다
    const server: SavedScenario[] = []
    const saveScenario = vi.fn(async (draft: Saved): Promise<SavedScenario> => {
      const row = { ...draft, id: 's9', createdAt: '2026-12-13T00:00:00Z', updatedAt: '2026-12-13T00:00:00Z' }
      server.push(row)
      return row
    })
    draw({}, { saveScenario, notes: async () => ({ ...NO_NOTES, costs: [COST], scenarios: [...server] }) })
    await waitFor(async () => expect((await line('한 달 비용'))[0]).toContain('7,100만 원'))
    await turnOn('월세 변경')
    fireEvent.change(screen.getByLabelText(/^한 달에 바뀌는 금액$/), { target: { value: '1000000' } })
    const saved = await region('저장한 시나리오')
    fireEvent.change(within(saved).getByLabelText('시나리오 이름'), { target: { value: '월세 100만 원 오름' } })
    fireEvent.click(within(saved).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(saveScenario).toHaveBeenCalledTimes(1))
    expect(saveScenario.mock.calls[0]![0]).toMatchObject({ clinicId: 'a', name: '월세 100만 원 오름', body: { v: 1, levers: { rent: { won: 1_000_000 } } } })
    const pick = await within(saved).findByRole('checkbox', { name: /월세 100만 원 오름/ })
    fireEvent.click(pick)
    expect(within(saved).getByRole('table').textContent).toContain('7,200만 원')
    await turnOn('월세 변경')
    fireEvent.click(within(saved).getByRole('button', { name: /열기/ }))
    expect((await line('한 달 비용'))[2]).toContain('7,200만 원')
  })
  it('AC-13215.1: 다 찬 달이 두 달보다 적으면 셈하지 않고 까닭을 말한다', async () => {
    render(
      <ConsultingProvider today={TODAY} store={fakeStore({ clinics: [A], today: TODAY, series: (id) => makeSeries({ id, from: '2026-12-01', to: '2026-12-12', day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) }) })}>
        <SimulatorScreen today={TODAY} />
      </ConsultingProvider>,
    )
    expect(await screen.findByText(/두 달은 있어야/)).toBeTruthy()
  })
})
