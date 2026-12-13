// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeSeries } from '@/lib/consulting/fixtures'
import type { Clinic, ClinicInfo, ClinicMember, ConsultNotes, DayRow } from '@/types/consulting'
import type { SavedSnapshotRow } from '@/types/snapshot'
import { ConsultingProvider, useConsulting, type Handoff } from '../provider'
import { fakeStore, makeTask, NO_NOTES, type FakeStore } from '../testStore'
import { BenchmarkScreen } from './BenchmarkScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 의원 벤치마킹 화면(spec consulting REQ-13216 · AC-13221.4). 숫자는 지어낸 것이다.
// 최근 다 찬 석 달(9 · 10 · 11월): 우리 의원 하루 400만 원 · 90명, 비슷한 다섯 곳 440 ~ 560만 원 · 100명, 큰 의원 하나 1,000만 원 · 500명

const TODAY = '2026-12-13'
const CLINICS: Clinic[] = [
  { id: 'me', name: '가나정형외과', own: true, region: '부산' },
  { id: 'c0', name: '나다정형외과', own: false, region: '부산' },
  { id: 'c1', name: '라마통증의학과의원', own: false, region: '부산' },
  { id: 'c2', name: '바사의원', own: false, region: '부산' },
  { id: 'c3', name: '아자마취통증의학과', own: false, region: '부산' },
  { id: 'c4', name: '차카정형외과의원', own: false, region: '부산' },
  { id: 'far', name: '타파병원', own: false, region: '서울' },
]
const OTHERS = CLINICS.filter((c) => c.id !== 'me').map((c) => c.name)
const DAY: Record<string, Partial<DayRow>> = {
  me: { visits: 90, revenue: 4_000_000, back30: 8 },
  c0: { revenue: 4_400_000 }, c1: { revenue: 4_800_000 }, c2: { revenue: 5_000_000 }, c3: { revenue: 5_200_000 }, c4: { revenue: 5_600_000 },
  far: { visits: 500, revenue: 10_000_000 },
}
const series = (id: string, from: string) => makeSeries({ id, from, to: addDays(TODAY, -1), day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000, cohort: 10, back7: 4, back14: 5, back30: 6, ...DAY[id] }) })
const staff = (n: number): ClinicMember[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, job: '간호조무사', employment: 'regular', weeklyHours: 40, hiredOn: '2024-01-01', leftOn: null }))
const facts = (id: string) => makeFacts({ id, members: staff(id === 'far' ? 60 : 10), doctors: id === 'c0' ? [{ id: 'd1', name: '홍길동' }] : [] })
const info = (id: string): ClinicInfo => ({ id, manager: null, openedOn: null, district: null, doctors: id === 'far' ? 9 : 2, beds: null, rooms: null, memo: null })
const NOTES: ConsultNotes = {
  ...NO_NOTES,
  infos: CLINICS.map((c) => info(c.id)),
  tasks: [
    makeTask({ id: 't1', clinicId: 'c0', title: '나다정형외과 홍길동 원장님 예약 하루 전 안내', category: 'booking', metric: 'noshowRate', status: 'done', doneOn: '2026-11-01', verdict: 'success', shared: true }),
    makeTask({ id: 't2', clinicId: 'c1', title: '안 보여 줄 일', status: 'done', doneOn: '2026-11-01', verdict: 'success' }),
    makeTask({ id: 't3', clinicId: 'me', title: '접수대 안내판 바꾸기', due: '2026-12-20', priority: 'high' }),
    makeTask({ id: 't4', clinicId: 'c2', title: '남의 의원 과제', due: '2026-12-20' }),
  ],
}
function Given() {
  const { picked, handoff } = useConsulting()
  return <output data-testid="given">{JSON.stringify({ picked: picked?.id, handoff })}</output>
}
const given = () => JSON.parse(screen.getByTestId('given').textContent!) as { picked: string; handoff: Handoff | null }
const draw = (over: Partial<FakeStore> = {}) =>
  render(
    <ConsultingProvider today={TODAY} store={fakeStore({ clinics: CLINICS, today: TODAY, series, facts, notes: NOTES, ...over })}>
      <BenchmarkScreen today={TODAY} />
      <Given />
    </ConsultingProvider>,
  )
const panel = async (name: string | RegExp) => await screen.findByRole('region', { name })
const rowOf = (area: HTMLElement, name: string | RegExp) => {
  const found = within(area).getAllByRole('row').find((r) => (typeof name === 'string' ? r.textContent?.startsWith(name) : name.test(r.textContent ?? '')))
  if (!found) throw new Error(`${name} 줄이 없어요`)
  return found
}
const follow = (link: HTMLElement) => {
  link.addEventListener('click', (e) => e.preventDefault())
  fireEvent.click(link)
}
/** 자료가 다 온 뒤(과제까지) */
const ready = async () => {
  const road = await panel('30 · 60 · 90일 로드맵')
  await waitFor(() => expect(road.textContent).toContain('접수대 안내판 바꾸기'))
  return road
}

afterEach(cleanup)

describe('비슷한 의원', () => {
  it('AC-13216.1: 어떤 의원이 무엇이 얼마나 비슷한지 나오고, 모르는 항목은 빼고 골랐다고 말한다', async () => {
    draw()
    await ready()
    const peers = await panel('비슷한 의원')
    for (const name of OTHERS.slice(0, 5)) expect(peers.textContent).toContain(name)
    const near = rowOf(peers, '나다정형외과')
    expect(near.textContent).toMatch(/\d+점/)
    expect(near.textContent).toContain('1억') // 한 달 매출 값
    expect(near.textContent).toMatch(/비슷해요|거의 같아요/)
    expect(peers.textContent).toMatch(/모르는 항목.*상권.*빼고/)
    expect(peers.textContent!.match(/나이 구성은 몰라서 빼고 골랐어요/g)).toHaveLength(1)
    expect(peers.textContent).not.toMatch(/모르는 항목[^.]*나이/) // 같은 말을 두 번 하지 않는다
  })
  it('AC-13216.1: [나이 구성까지 넣기]를 누르면 의원마다 저장본의 나이대를 읽어 함께 견준다. 못 읽은 의원은 말한다', async () => {
    const board = vi.fn(async (id: string) => {
      if (id === 'c1') throw new Error('끊김')
      const age: [string, number][] = id === 'me' ? [['30대', 50], ['60대', 50]] : [['30대', 10], ['60대', 90]]
      return [{ key: 'q90d', part: 'board', body: { v: 1, totals: { patients: { all: { mix: { all: { people: 100, age, insurance: [], town: [] } } } } } } }] as unknown as SavedSnapshotRow[]
    })
    draw({ over: { board } })
    await ready()
    expect(board).not.toHaveBeenCalled() // 무거워서 누를 때만 읽는다
    const peers = await panel('비슷한 의원')
    fireEvent.click(within(peers).getByRole('button', { name: '나이 구성까지 넣기' }))
    await waitFor(() => expect(within(peers).getByRole('columnheader', { name: '나이 구성' })).toBeTruthy())
    expect(rowOf(peers, '나다정형외과').textContent).toContain('60대 90%')
    expect(peers.textContent).not.toContain('나이 구성은 몰라서')
    expect(peers.textContent).toMatch(/라마통증의학과의원 나이 구성을 읽지 못했어요/)
    expect(board).toHaveBeenCalledWith('me', 'q90d')
  })
  it('AC-13216.1: 석 달이 다 차지 않아 빠진 의원은 까닭과 함께 나온다', async () => {
    draw({ series: (id, from) => series(id, id === 'c4' ? '2026-11-01' : from) })
    await ready()
    expect((await panel('비슷한 의원')).textContent).toMatch(/차카정형외과의원.*9월 숫자가 없어요/)
  })
})

describe('지표마다 자리', () => {
  it('AC-13216.2: 이 의원 · 전체 평균 · 비슷한 의원 평균 · 상위 25% · 자리가 실제 숫자로 나오고 그림은 글과 함께다', async () => {
    draw()
    await ready()
    const table = await panel('지표마다 견주기')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['지표', '이 의원', '전체 평균', '비슷한 의원 평균', '상위 25%', '자리', '어디쯤(오른쪽이 앞)'])
    const cells = within(rowOf(table, '하루 평균 매출')).getAllByRole('cell').map((c) => c.textContent)
    expect(cells[1]).toContain('400만 원')
    expect(cells[2]).toMatch(/583만 원.*6곳/)
    expect(cells[3]).toMatch(/500만 원.*5곳/)
    expect(cells[4]).toContain('520만 원')
    expect(cells[5]).toContain('7곳 중 7번째')
    expect(rowOf(table, '하루 평균 매출').textContent).toContain('약점')
    expect(within(rowOf(table, '하루 평균 매출')).getByTestId('spot').getAttribute('style')).toContain('0%') // 맨 뒤 = 왼쪽 끝
  })
  it('AC-13216.2: 값이 같은 의원이 있으면 공동 자리라고 하고 점을 그 가운데에 둔다', async () => {
    draw()
    await ready()
    const row = rowOf(await panel('지표마다 견주기'), '문 연 날')
    expect(row.textContent).toContain('7곳 중 공동 1번째')
    expect(within(row).getByTestId('spot').style.left).toBe('50%')
  })
  it('AC-13216.2: 지표를 누르면 의원마다 값이 좋은 차례로 나오고 이 의원 자리가 그 안에 있다', async () => {
    draw()
    await ready()
    const table = await panel('지표마다 견주기')
    fireEvent.click(within(table).getByRole('button', { name: '하루 평균 매출' }))
    const detail = within(table).getByRole('table', { name: /하루 평균 매출 의원마다/ })
    const names = within(detail).getAllByRole('row').slice(1).map((r) => r.querySelectorAll('td')[1]!.textContent)
    expect(names).toEqual(['타파병원', '차카정형외과의원', '아자마취통증의학과', '바사의원', '라마통증의학과의원', '나다정형외과', '가나정형외과(이 의원)'])
  })
  it('AC-13216.2: 견줄 의원이 세 곳보다 적으면 평균 대신 까닭이 나온다', async () => {
    draw({ clinics: CLINICS.slice(0, 3) })
    await ready()
    const none = await panel('견줄 수 없는 지표')
    expect(rowOf(none, '하루 평균 매출').textContent).toMatch(/400만 원.*견줄 수 없어요.*견줄 수 있는 의원이 2곳뿐이에요/)
    expect((await panel('지표마다 견주기')).textContent).toContain('견줄 수 있는 지표가 아직 없어요')
    expect((await panel('비슷한 의원')).textContent).toMatch(/비슷한 의원이 2곳뿐이라/)
  })
  it('AC-13216.3: 견줄 수 없는 지표는 표에서 빼고 견줄 수 없어요와 까닭을 보인다', async () => {
    draw()
    await ready()
    expect(rowOf(await panel('견줄 수 없는 지표'), '인건비율').textContent).toMatch(/견줄 수 없어요.*급여/)
    expect(within(await panel('지표마다 견주기')).queryByText('인건비율')).toBeNull()
  })
  it('AC-13216.2: 이 의원 석 달이 다 차지 않았으면 까닭을 말하고 로드맵은 그대로 보인다', async () => {
    draw({ series: (id, from) => series(id, id === 'me' ? '2026-10-20' : from) })
    await ready()
    expect((await panel('아직 견줄 수 없어요')).textContent).toMatch(/9월/)
    expect(screen.queryByRole('region', { name: '지표마다 견주기' })).toBeNull()
  })
})

describe('강점 · 약점과 로드맵', () => {
  it('AC-13216.4: 강점 · 약점 · 개선 여지가 추정 금액과 함께 나오고 금액을 더하지 말라고 말한다', async () => {
    draw()
    await ready()
    const area = await panel('강점과 약점')
    const list = (name: string) => within(area).getByRole('list', { name }).textContent
    expect(list('강점')).toContain('신환 30일 재방문율')
    expect(list('약점')).toContain('하루 평균 매출 400만 원 — 비슷한 의원 5곳 평균(500만 원)보다 20% 낮아요')
    expect(list('개선 여지가 큰 것')).toMatch(/하루 평균 매출.*400만 원.*520만 원.*한 달 [\d,억 ]+만 원쯤/)
    expect(list('개선 여지가 큰 것')).not.toContain('재방문')
    expect(within(area).getByText('추정')).toBeTruthy()
    expect(area.textContent).toContain('더하지 않아요')
  })
  it('AC-13221.4: 30 · 60 · 90일 칸에 할 일이 놓이고 [과제로]가 새 과제의 첫 값을 업무관리로 넘긴다', async () => {
    draw()
    const road = await ready()
    const first = within(road).getByRole('list', { name: '30일 안' })
    for (const name of ['30일 안', '60일 안', '90일 안']) expect(within(road).getByRole('list', { name })).toBeTruthy()
    expect(road.textContent).not.toContain('남의 의원 과제')
    const step = within(first).getAllByRole('listitem').find((li) => li.textContent?.includes('신환 · 재진 · 1회 진료비'))!
    const link = within(step).getByRole('link', { name: /과제로/ })
    expect(link.getAttribute('href')).toBe('/consulting/work')
    follow(link)
    expect(given().handoff?.draft).toMatchObject({ clinicId: 'me', category: 'revenue', metric: 'revenuePerDay', due: '2027-01-12', kind: 'task', status: 'open' })
  })
  it('AC-13221.4: 이미 과제인 줄은 그렇게 표시하고 새로 만들지 않고 그 과제로 간다', async () => {
    draw()
    const road = await ready()
    const mine = within(road).getAllByRole('listitem').find((li) => li.textContent?.includes('접수대 안내판 바꾸기'))!
    expect(mine.textContent).toContain('이미 과제')
    expect(within(mine).queryByRole('link', { name: /과제로 옮기기/ })).toBeNull()
    follow(within(mine).getByRole('link', { name: /과제 보기/ }))
    expect(given().handoff).toEqual({ task: 't3' })
  })
  it('AC-13221.4: 과제를 읽지 못했으면 겹칠 수 있다고 말한다', async () => {
    draw({ over: { notes: () => Promise.reject(new Error('끊김')) } })
    const road = await panel('30 · 60 · 90일 로드맵')
    await waitFor(() => expect(road.textContent).toMatch(/적어 둔 과제를 읽지 못해.*겹쳐 나올 수 있어요/))
    const cases = await panel('다른 의원에서 잘된 일') // 못 읽은 것을 '없다'고 하지 않는다
    expect(cases.textContent).toContain('읽지 못해')
    expect(cases.textContent).not.toContain('아직 없어요')
  })
})

describe('이름 없이 보이기', () => {
  it('AC-13216.5: 성공 사례는 비슷한 규모의 의원으로만 나오고 의원 · 원장님 이름이 없다', async () => {
    draw()
    await ready()
    const cases = await panel('다른 의원에서 잘된 일')
    expect(cases.textContent).toContain('비슷한 규모의 의원')
    expect(cases.textContent).toContain('예약 하루 전 안내')
    expect(cases.innerHTML).not.toMatch(/나다|홍길동|안 보여 줄 일/)
  })
  it('AC-13216.5: [원장님께 보일 모양]을 켜면 다른 의원 이름 · 자리 · 추정 금액 · 로드맵이 화면 어디에도 없고, 끄면 돌아온다', async () => {
    draw({ broken: ['c4'] })
    await ready()
    expect(document.body.textContent).toContain('차카정형외과의원 숫자를 읽지 못했어요')
    fireEvent.click(screen.getByRole('button', { name: '원장님께 보일 모양' }))
    const owner = await panel('비슷한 의원과 견준 우리 의원')
    const html = document.body.innerHTML.replace(/<output[\s\S]*<\/output>/, '')
    for (const name of OTHERS) expect(html).not.toContain(name)
    for (const word of ['홍길동', '번째', '추정', '로드맵', '약점', '과제로']) expect(html).not.toContain(word)
    expect(owner.textContent).toContain('비슷한 의원 5곳 평균')
    expect(rowOf(owner, '하루 평균 매출').textContent).toMatch(/400만 원/)
    expect(owner.textContent).toContain('가나정형외과')
    fireEvent.click(screen.getByRole('button', { name: '내가 볼 모양' }))
    expect((await panel('비슷한 의원')).textContent).toContain('나다정형외과')
  })
})
