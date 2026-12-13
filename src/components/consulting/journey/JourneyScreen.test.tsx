// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { testClinic, TEST_GROUPS, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeMonth, makeSeries } from '@/lib/consulting/fixtures'
import type { CalSlotRow } from '@/types/calendar'
import type { SunapRow } from '@/types/consulting'
import type { InjWeekSaved } from '@/types/injWeek'
import { ConsultingProvider, useConsulting } from '../provider'
import type { ConsultingStore } from '../store'
import { cardStore } from '../testCards'
import { fakeStore } from '../testStore'
import { JourneyScreen } from './JourneyScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 환자 진료 과정 화면(spec consulting REQ-13212). 통계 저장본은 의원 비교 시험의 지어낸 의원을 그대로 쓴다

const made = testClinic('many')
const who = { id: made.hospital.id, name: made.hospital.name, own: true, region: '부산' }
const groups = [...TEST_GROUPS]
const block = groupKey(groups[0]!.codes, groups[0]!)
const sunap: SunapRow = { visits: 50, fresh: 10, first90: 0, back: 40, block: 5, pt: 20, rsvFresh: 4, rsvFirst90: 0, blockFresh: 3, blockFirst90: 0, blockBack: 2 }
const series = (id: string, from: string) =>
  makeSeries({ id, from, to: addDays(TEST_TODAY, -1), day: () => ({ visits: 50, fresh: 10, revenue: 2_000_000, cohort: 10, back7: 3, back14: 4, back30: 6, sunap }) })
const inj = (month: string, last: string): InjWeekSaved => {
  const cell = { days: 20, fresh: 100, freshInj: 30, again: 400, againInj: 60, amount: 0, once: 12 }
  const follow = { fresh: 100, grpFresh: 42, grpFirst: 30, firstBack: 20, firstRepeat: 50, firstGap: 160 }
  return {
    month, grp: block, group: '블락', savedAt: '',
    page: {
      month: { month, from: `${month}-01`, to: `${month}-28`, last: `${month}-28`, weeks: [], doctors: [{ name: '김가나', weeks: [], total: { ...cell, freshInj: 18, once: 8 } }], total: cell },
      previous: null, fates: [], fees: null,
      cohort: { to: last, last, doctors: [{ name: '김가나', cell: { ...follow, fresh: 60, grpFirst: 18, grpFresh: 24, firstBack: 12, firstRepeat: 24, firstGap: 120 } }], total: follow },
    },
  } as unknown as InjWeekSaved
}
const slot = (day: string, rebook: boolean): CalSlotRow => ({ day, staffId: 's', staffName: '담당', kindId: 'k', kindName: '도수', status: 'cancel', auto: false, start: 600, len: 30, chart: null, mark: { charted: true, rebook } }) as unknown as CalSlotRow

const { store: cards } = cardStore(made)
function Probe() {
  const { handoff } = useConsulting()
  return <output data-testid="handoff">{JSON.stringify(handoff)}</output>
}
const draw = (over: Partial<ConsultingStore> = {}) =>
  render(
    <ConsultingProvider
      today={TEST_TODAY}
      store={fakeStore({
        clinics: [who], today: TEST_TODAY, series, facts: (id) => makeFacts({ id, groups, blockKey: block }),
        months: () => [makeMonth('2026-11', [{ key: 'd:DA', name: '나래봄' }, { key: 'd:DB', name: '도담결' }])],
        over: { cards: cards.cards, board: cards.board, inj: async () => [inj('2026-09', '2026-10-31'), inj('2026-10', '2026-11-30')], slots: async () => [slot('2026-11-20', true), slot('2026-11-21', false)], ...over },
      })}
    >
      <JourneyScreen today={TEST_TODAY} />
      <Probe />
    </ConsultingProvider>,
  )
const region = (name: string) => screen.findByRole('region', { name }, { timeout: 8000 })
const lastMonth = async () => fireEvent.click(await screen.findByRole('button', { name: '지난달' }))

afterEach(cleanup)

describe('환자 진료 과정', () => {
  it('AC-13212.1: 신환 → 첫날 치료 → 다음 예약 → 30일 안 다시 옴이 흐름으로 나오고 가장 많이 끊긴 단계가 표시된다', async () => {
    draw()
    await lastMonth()
    const flow = await region('신환이 어디서 끊기나요')
    const steps = await within(flow).findAllByRole('listitem')
    expect(steps.map((s) => within(s).getByRole('heading').textContent)).toEqual(['신환', expect.stringMatching(/^첫날 .* 받음$/), '다음 예약 잡음', '30일 안에 다시 옴'])
    for (const step of steps.slice(1)) expect(step.textContent).toMatch(/가운데|신환/)
    expect(within(flow).getAllByText('가장 많이 끊긴 단계')).toHaveLength(1)
    expect(flow.textContent).toContain('끊긴 것으로 치지 않아요')
  })
  it('AC-13212.2: 첫날 블락 받은 신환·뒤에 받은 신환·다시 받은 수·평균 횟수와 간격이 달마다, 원장님별로 나온다', async () => {
    draw()
    const card = await region('첫날 블락 받은 신환')
    await waitFor(() => expect(within(card).getByRole('table').textContent).toContain('2026년 10월'))
    expect(within(card).getByRole('table').textContent).toContain('2.5번')
    expect(within(card).getByRole('table').textContent).toContain('8일')
    fireEvent.click(within(card).getByRole('button', { name: '원장님별' }))
    const rows = within(card).getAllByRole('row')
    expect(rows).toHaveLength(2)
    expect(rows[1]!.textContent).toContain('김가나')
    expect(rows[1]!.textContent).toContain('18명')
    fireEvent.change(within(card).getByLabelText('볼 달'), { target: { value: '2026-09' } })
    expect(within(card).getAllByRole('row')[1]!.textContent).toContain('김가나')
  })
  it('AC-13212.3: 처음 치료에서 다음 치료로 옮겨 간 흐름과 치료별 재방문·회차 간격이 나온다', async () => {
    draw()
    await lastMonth()
    const moves = await region('처음 치료 다음에 무엇을 받았나요')
    expect((await within(moves).findAllByRole('row')).length).toBeGreaterThan(1)
    const again = await region('치료별로 다시 온 신환과 회차 간격')
    const table = await within(again).findByRole('table')
    for (const group of groups) expect(table.textContent).toContain(group.name)
    expect(table.textContent).toMatch(/1→2회/)
  })
  it('AC-13212.4: 원장님별로 같은 원장님·다른 원장님·30일 안에 안 옴·기다리는 중이 나온다', async () => {
    draw()
    await lastMonth()
    const fates = await region('원장님별로 다시 온 신환')
    const table = await within(fates).findByRole('table')
    for (const name of ['같은 원장님께 다시', '다른 원장님께', '30일 안에 안 옴', '아직 기다리는 중']) expect(table.textContent).toContain(name)
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(2)
  })
  it('AC-13212.5: 안 온 예약·안 온 뒤 다시 온 수·취소 뒤 다시 예약·다음 예약 없이 간 신환이 나온다', async () => {
    const slots = vi.fn(async () => [slot('2026-11-20', true), slot('2026-11-21', false)])
    draw({ slots })
    await lastMonth()
    const booked = await region('예약')
    for (const name of ['예약하고 안 온 분', '취소한 예약', '취소 뒤 14일 안 다시 예약', '다음 예약 없이 간 신환']) expect(booked.textContent).toContain(name)
    await waitFor(() => expect(booked.textContent).toContain('2건 가운데 1건'))
    // 다시 예약했는지는 기간 끝 뒤 14일까지 읽어야 안다
    expect(slots).toHaveBeenLastCalledWith(who.id, '2026-11-01', '2026-12-12')
    expect(booked.textContent).toContain('안 온 뒤 다시 온 분')
  })
  it('AC-13212.5: 예약 한 건마다의 자료를 못 읽으면 그 칸만 까닭을 말하고 나머지는 보인다', async () => {
    draw({ slots: () => Promise.reject(new Error('x')) })
    await lastMonth()
    const booked = await region('예약')
    await waitFor(() => expect(booked.textContent).toContain('읽지 못해서'))
    expect(booked.textContent).toContain('다음 예약 없이 간 신환')
  })
  it('AC-13212.6: 치료가 끝난 분과 나눌 수 없음을 밝히고, 늘리라는 말 없이 확인해 볼 것만 적으며 과제로 넘길 수 있다', async () => {
    draw()
    await lastMonth()
    const check = await region('확인해 볼 것')
    await waitFor(() => expect(check.textContent).toContain('저장된 숫자로 나눌 수 없어요'))
    expect(document.body.textContent).not.toMatch(/늘리세요|늘려야|더 받게/)
    fireEvent.click(within(check).getAllByRole('link', { name: /과제로/ })[0]!)
    expect(JSON.parse(screen.getByTestId('handoff').textContent!)).toMatchObject({ draft: { clinicId: who.id, title: expect.any(String) } })
  })
  it('AC-13212.1: 원장님 한 분을 고르면 그 원장님 신환만 세고, 나눌 수 없는 단계는 까닭을 적는다', async () => {
    draw()
    fireEvent.click(await screen.findByRole('button', { name: '최근 90일' }))
    const flow = await region('신환이 어디서 끊기나요')
    await within(flow).findAllByRole('listitem')
    const before = flow.textContent
    fireEvent.change(screen.getByLabelText('원장님'), { target: { value: 'd:DA' } })
    await waitFor(() => expect(flow.textContent).not.toBe(before))
    expect(flow.textContent).toContain('원장님별로 나뉘어 있지 않아요')
  })
})
