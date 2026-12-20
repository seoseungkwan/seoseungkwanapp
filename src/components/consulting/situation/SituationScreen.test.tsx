// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ds } from '@/components/ui/classes'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeSeries } from '@/lib/consulting/fixtures'
import type { Clinic, ConsultNotes } from '@/types/consulting'
import { ConsultingProvider, useConsulting } from '../provider'
import { fakeStore, makeTask, makeVisit, NO_NOTES } from '../testStore'
import { SituationScreen } from './SituationScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 종합상황실 화면(spec consulting REQ-13210). 숫자는 지어낸 것이다

const TODAY = '2026-12-13'
const CLINICS: Clinic[] = [
  { id: 'a', name: '가나정형외과', own: true, region: '부산' },
  { id: 'b', name: '다라통증의학과', own: false, region: '경남' },
  { id: 'c', name: '마바의원', own: false, region: '대구' },
]
/** a · b는 최근 4주에 내원이 크게 줄고 c는 그대로 */
const series = (id: string, from: string) =>
  makeSeries({
    id, from, to: addDays(TODAY, -1),
    day: (day) => {
      const visits = id !== 'c' && day >= addDays(TODAY, -28) ? 60 : 100
      return { visits, fresh: Math.trunc(visits / 10), revenue: visits * 50_000 }
    },
  })
const NOTES: ConsultNotes = {
  ...NO_NOTES,
  visits: [makeVisit({ id: 'v1', clinicId: 'a', day: '2026-12-01' }), makeVisit({ id: 'v2', clinicId: 'b', status: 'planned', day: TODAY, title: '월간 미팅' })],
  tasks: [makeTask({ id: 't1', clinicId: 'b', title: '예약 전화 다시 짜기', due: '2026-12-10', priority: 'high' }), makeTask({ id: 't2', clinicId: 'a', title: '끝난 것', status: 'done' })],
}
function Given() {
  const { picked, handoff } = useConsulting()
  return <output data-testid="given">{JSON.stringify({ picked: picked?.id, handoff })}</output>
}
const draw = (over: Partial<Parameters<typeof fakeStore>[0]> = {}) =>
  render(
    <ConsultingProvider today={TODAY} store={fakeStore({ clinics: CLINICS, today: TODAY, series, facts: (id) => makeFacts({ id }), notes: NOTES, ...over })}>
      <SituationScreen today={TODAY} />
      <Given />
    </ConsultingProvider>,
  )
const panel = async (name: string | RegExp) => await screen.findByRole('region', { name })
const follow = (link: HTMLElement) => {
  link.addEventListener('click', (e) => e.preventDefault())
  fireEvent.click(link)
}
const given = () => JSON.parse(screen.getByTestId('given').textContent!) as { picked: string; handoff: { task?: string; draft?: { clinicId: string; title: string } } | null }

afterEach(cleanup)

it('AC-17209.1 종합상황실 한눈에는 관리하는 의원을 강조한 MetricCard 여섯 칸 격자다', async () => {
  draw()
  const top = await panel('한눈에')
  await waitFor(() => expect(top.textContent).toContain('열린 과제1건'))
  const grid = within(top).getByText('관리하는 의원').closest('.grid')!
  expect(grid).not.toBeNull()
  const cards = [...grid.querySelectorAll('[data-track][data-rise]')]
  const labels = ['관리하는 의원', '최근 4주 매출', '신환', '재진', '열린 과제', '늦은 과제']
  expect(cards).toHaveLength(labels.length)
  cards.forEach((card, index) => {
    expect([...card.classList]).toEqual(expect.arrayContaining(ds.metric.card.split(' ')))
    expect(card.hasAttribute('data-featured')).toBe(index === 0)
    expect(card.textContent).toContain(labels[index])
    expect(card.querySelector('[data-number]')?.textContent).toMatch(/\d/)
  })
  expect(cards[0].textContent).toContain('3곳')
})

it('AC-17209.1 먼저 볼 의원 목록은 줄마다 정밀분석, 미팅, 과제로 링크를 유지한다', async () => {
  draw()
  const urgent = await panel('먼저 볼 의원')
  await within(urgent).findByText('다라통증의학과')
  const rows = within(urgent).getAllByRole('listitem')
  expect(rows).toHaveLength(2)
  for (const row of rows) {
    expect(within(row).getAllByRole('link').map((a) => a.textContent)).toEqual(['정밀분석', '미팅', '과제로'])
    expect([...row.classList]).toEqual(expect.arrayContaining(ds.listLine.row.split(' ')))
  }
})

it('AC-17209.1 의원 전체 표는 머리 열한 칸을 칠하고 매출 정렬 단추를 유지한다', async () => {
  draw()
  const table = within(await panel('의원 전체')).getByRole('table')
  const heads = within(table).getAllByRole('columnheader')
  expect(heads).toHaveLength(11)
  expect(within(table).getByRole('button', { name: /^매출/ })).toBeTruthy()
  const header = ds.table.th.split(' ').filter((c) => c !== 'text-left')
  for (const th of heads) expect([...th.classList]).toEqual(expect.arrayContaining(header))
})

describe('종합상황실', () => {
  it('AC-13210.1: 맨 위에 의원 수·상태별 수·4주 매출과 증감·신환·재진·열린 과제·늦은 과제가 있다', async () => {
    draw()
    const top = await panel('한눈에')
    await waitFor(() => expect(top.textContent).toMatch(/열린 과제1/))
    for (const text of ['관리하는 의원', '3곳', '위험', '최근 4주 매출', '신환', '재진', '열린 과제', '늦은 과제']) expect(top.textContent).toContain(text)
    expect(top.textContent).toMatch(/▼ \d/)
  })
  it('AC-13210.2: 급한 의원이 까닭·추정 금액·바로 가기와 함께 나오고, 멀쩡한 의원은 나오지 않는다', async () => {
    draw()
    const urgent = await panel('먼저 볼 의원')
    await waitFor(() => expect(urgent.textContent).toContain('가나정형외과'))
    expect(urgent.textContent).toContain('다라통증의학과')
    expect(urgent.textContent).not.toContain('마바의원')
    expect(urgent.textContent).toContain('추정')
    const row = within(urgent).getAllByRole('listitem').find((li) => li.textContent?.includes('다라통증의학과'))!
    follow(within(row).getByRole('link', { name: /정밀분석/ }))
    expect(given().picked).toBe('b')
    expect(within(row).getByRole('link', { name: /미팅/ }).getAttribute('href')).toBe('/consulting/meeting')
    follow(within(row).getByRole('link', { name: /과제로/ }))
    expect(given().handoff?.draft).toMatchObject({ clinicId: 'b' })
  })
  it('AC-13210.3: 의원 표에 정해 둔 칸이 있고 머리를 누르면 차례가 바뀐다', async () => {
    draw()
    const table = within(await panel('의원 전체')).getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent?.replace(/[▲▼]|차례.*$/g, '').trim())).toEqual(['의원', '상태', '매출', '내원', '신환', '재진', '재방문율', '인건비율', '가장 큰 신호', '마지막 컨설팅', '열린 과제'])
    const names = () => within(table).getAllByRole('row').slice(1).map((r) => r.querySelector('td')!.textContent)
    fireEvent.click(within(table).getByRole('button', { name: /^매출/ }))
    expect(names()[0]).toContain('마바의원')
    expect(within(table).getByRole('columnheader', { name: /^매출/ }).getAttribute('aria-sort')).toBe('descending')
    fireEvent.click(within(table).getByRole('button', { name: /^매출/ }))
    expect(names()[2]).toContain('마바의원')
    expect(table.textContent).toContain('12월 1일')
  })
  it('AC-13210.4: 오늘 방문과 늦은 과제가 나오고 누르면 업무관리로 그 줄을 넘긴다', async () => {
    draw()
    const today = await panel('오늘 할 일')
    const link = await within(today).findByRole('link', { name: /예약 전화 다시 짜기/ })
    expect(today.textContent).toContain('월간 미팅')
    expect(today.textContent).toContain('3일 지났어요')
    expect(link.getAttribute('href')).toBe('/consulting/work')
    follow(link)
    expect(given()).toMatchObject({ picked: 'b', handoff: { task: 't1' } })
  })
  it('AC-13210.5: 두 곳 넘게 함께 나타난 문제는 의원 이름과 함께 묶인다', async () => {
    draw()
    const common = await panel('여러 의원에 함께 나타난 문제')
    expect(common.textContent).toContain('가나정형외과')
    expect(common.textContent).toContain('다라통증의학과')
  })
  it('AC-13210.6: 앞으로 30일 내원 예상과 다음 달 위험이 추정으로 나온다', async () => {
    draw()
    const ahead = await panel('앞으로 30일과 다음 달')
    expect(ahead.textContent).toContain('추정')
    expect(within(ahead).getAllByRole('row')).toHaveLength(4)
    expect(ahead.textContent).toMatch(/낮음|보통|높음/)
  })
  it('AC-13209.2: 숫자가 없는 의원은 0이 아니라 –이고, 기록을 못 읽었으면 할 일이 없다고 하지 않는다', async () => {
    draw({ broken: ['c'], over: { notes: () => Promise.reject(new Error('끊김')) } })
    const table = within(await panel('의원 전체')).getByRole('table')
    const row = within(table).getAllByRole('row').find((r) => r.textContent?.includes('마바의원'))!
    expect(row.textContent).toContain('–')
    expect(row.textContent).not.toMatch(/\b0원/)
    await waitFor(() => expect(screen.getByRole('region', { name: '오늘 할 일' }).textContent).toContain('읽지 못했어요'))
    expect(screen.queryByText(/오늘 할 일이 없어요/)).toBeNull()
  })
})
