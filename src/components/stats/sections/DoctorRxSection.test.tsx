// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { groupKey } from '@/components/stats/treatmentView'
import type { RxLine } from '@/components/stats/view'
import { ViewingProvider } from '@/components/shell/viewing'
import type { SavedDoctorLine } from '@/types/db'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { BitSectionsView, DoctorLines, DoctorRxBase, DoctorRxView, FreshWindow, PatientMix, Per, RxInterval, RxTimes, Split, VisitHours } from '@/types/stats'
import { BitLoadContext } from './BitEmpty'
import { DoctorRxSection } from './DoctorRxSection'
import { StatsCard } from './parts'
import type { BitSectionsShown } from './PatientMixSection'
import type { DoctorLinesView } from './useDoctorLines'

// 원장님별 진료 칸 (spec room-rx REQ-9905, 시안 docs/mockups/room-rx/index.html 7판). Worker 답(DoctorRxView)은 시험 안에서 지은 가짜다.
// 원장님 이름·묶음·처방 코드·숫자는 모두 지어낸 값이다. 묶음 열쇠는 지금 묶음의 groupKey이고 이름은 화면이 붙인다

afterEach(cleanup)

const TITLE = '원장님별 진료'
const DESC = '원장님마다 함께 받은 치료 · F/U · 신환 재방문 · 처방 비교 · 총투여량'
// stats-tabs AC-9103.7: 원장님별 탭 안 칸 이름 '원장님별 환자·매출'을 가리킨다
const FOOT = "원장님은 접수할 때 정한 진료의예요('원장님별 환자·매출' 칸과 같아요). 묶음은 '묶음별 추세'의 묶음을 함께 써요. 묶음을 고친 뒤에는 다시 불러와야 맞게 나와요."
const OLD_FOOT = "원장님은 접수할 때 정한 진료의예요('원장님별' 칸과 같아요). 묶음은 '묶음별 추세'의 묶음을 함께 써요. 묶음을 고친 뒤에는 다시 불러와야 맞게 나와요."
const WEEK_NOTE = ' 요일별은 그 날짜의 요일로 나눠 셉니다.'
const MONTH_NOTE = ' 월별은 그 날짜가 든 달로 나눠 셉니다. 기간 첫 달·끝 달은 기간 안 날만이에요.'
const PICK_ONE = '견줄 원장님을 한 분 이상 골라 주세요.'
const PERIOD_NOTE = '기간은 위 보는 기간을 따라요. [직접 날짜]로 날짜를 골라 정할 수도 있어요.'

const GROUPS: StatsRxGroup[] = [
  { id: 'g1', name: '도수치료', codes: ['MT20', 'MT30'], sortOrder: 0 },
  { id: 'g2', name: '주사', codes: ['INJA', 'INJB'], sortOrder: 1 },
  { id: 'g3', name: '체외충격파', codes: ['ESWT'], sortOrder: 2 },
]
const keyOf = (name: string) => {
  const group = GROUPS.find((g) => g.name === name)!
  return groupKey(group.codes, group)
}
const MANUAL = keyOf('도수치료')
const INJ = keyOf('주사')
const SHOCK = keyOf('체외충격파')
const GONE = groupKey(['GONE1']) // 불러온 뒤 지운 묶음: 지금 묶음에 이름이 없다

const CATALOG: RxLine[] = [
  { code: 'INJA', name: '주사약 A' },
  { code: 'INJB', name: '주사약 B' },
  { code: 'MT20', name: '도수치료 20분' },
  { code: 'MT30', name: '도수치료 30분' },
  { code: 'ESWT', name: '충격파' },
  { code: 'IVF1', name: '수액 A' },
  { code: 'IVF2', name: '수액 B' },
]

const lineId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const savedLine = (n: number, kind: 'fresh' | 'dose', name: string, codes: string[]): SavedDoctorLine => ({ id: lineId(n), kind, name, codes })
const FRESH_SAVED = [savedLine(1, 'fresh', '주사', ['INJA', 'INJB']), savedLine(2, 'fresh', 'MT20', ['MT20'])]
const DOSE_SAVED = [savedLine(3, 'dose', 'INJA', ['INJA']), savedLine(4, 'dose', '수액', ['IVF1', 'IVF2'])]
const ASKED: DoctorLines = {
  fresh: [
    { name: '주사', codes: ['INJA', 'INJB'] },
    { name: 'MT20', codes: ['MT20'] },
  ],
  dose: [
    { name: 'INJA', codes: ['INJA'] },
    { name: '수액', codes: ['IVF1', 'IVF2'] },
  ],
}

function linesView(over: Partial<DoctorLinesView> = {}): DoctorLinesView {
  return { state: 'ready', fresh: FRESH_SAVED, dose: DOSE_SAVED, asked: ASKED, error: null, busy: false, add: vi.fn(async () => true), remove: vi.fn(), reread: vi.fn(), ...over }
}

// ── 가짜 보기 만들기 ──
type Ready = Extract<DoctorRxView, { kind: 'ready' }>
type Weekly = Record<number, number[]>
type Monthly = Record<string, number[]>
type IntervalSum = { counted: number[]; d7: number[]; d14: number[]; d30: number[]; days: number[] }

function builder(doctors: readonly string[], months: readonly string[]) {
  const per = (values: readonly number[] = []): Per => doctors.map((_, i) => values[i] ?? 0)
  const split = (sum: number[], week: Weekly = {}, month: Monthly = {}): Split<Per> => ({
    sum: per(sum),
    week: Array.from({ length: 7 }, (_, j) => per(week[j])),
    month: months.map((key) => ({ key, value: per(month[key]) })),
  })
  const one = (v?: IntervalSum): RxInterval => ({ counted: per(v?.counted), d7: per(v?.d7), d14: per(v?.d14), d30: per(v?.d30), days: per(v?.days) })
  const interval = (sum: IntervalSum, week: Record<number, IntervalSum> = {}): Split<RxInterval> => ({
    sum: one(sum),
    week: Array.from({ length: 7 }, (_, j) => one(week[j])),
    month: months.map((key) => ({ key, value: one() })),
  })
  const times = (patients: number[], counts: number[][], sum: number[]): RxTimes => ({
    patients: per(patients),
    times: [per(counts[0]), per(counts[1]), per(counts[2]), per(counts[3])],
    sum: per(sum),
  })
  const fresh = (cohort: number[], within: number[], week: Weekly = {}, weekWithin: Weekly = {}): FreshWindow => ({ cohort: split(cohort, week), within: split(within, weekWithin) })
  return { per, split, interval, times, fresh }
}

const NO_INTERVAL: IntervalSum = { counted: [], d7: [], d14: [], d30: [], days: [] }

function makeView({ doctors = ['김원장', '이원장'], months = ['2026-10', '2026-11'] }: { doctors?: string[]; months?: string[] } = {}): Ready {
  const { per, split, interval, times, fresh } = builder(doctors, months)
  const plainBase = (key: string, others: string[], base: number[]): DoctorRxBase => ({
    key,
    with: others,
    base: split(base),
    withCounts: others.map(() => split([])),
    only: split(base),
    interval: { visit: interval(NO_INTERVAL), base: interval(NO_INTERVAL) },
    waiting: 0,
    times: { visit: times([], [], []), base: times([], [], []) },
  })
  const injection: DoctorRxBase = {
    key: INJ,
    with: [MANUAL, SHOCK, GONE],
    base: split([40, 5], { 0: [10, 10], 1: [10, 0], 3: [10, 10], 5: [10, 10] }),
    withCounts: [split([10, 2], { 0: [1, 5], 1: [3, 0], 3: [0, 2], 5: [2, 2] }), split([4, 0]), split([1, 1])],
    only: split([26, 3], { 0: [5, 5], 1: [5, 0], 3: [5, 5], 5: [5, 5] }),
    interval: {
      visit: interval({ counted: [30, 4], d7: [9, 1], d14: [15, 2], d30: [21, 3], days: [210, 20] }),
      base: interval({ counted: [30, 4], d7: [3, 0], d14: [6, 1], d30: [12, 1], days: [180, 14] }),
    },
    waiting: 3,
    times: {
      visit: times([20, 4], [[8, 2], [6, 1], [4, 1], [2, 0]], [42, 7]),
      base: times([20, 4], [[12, 3], [5, 1], [2, 0], [1, 0]], [32, 5]),
    },
  }
  return {
    kind: 'ready',
    doctors,
    visits: split([120, 80], { 0: [10, 5], 1: [8, 0], 3: [5, 5], 5: [3, 2] }, { [months[0]!]: [60, 40], [months[1]!]: [60, 40] }),
    bases: [plainBase(MANUAL, [INJ, SHOCK, GONE], [30, 8]), injection, plainBase(SHOCK, [MANUAL, INJ, GONE], [0, 0]), plainBase(GONE, [MANUAL, INJ, SHOCK], [5, 5])],
    fresh: [
      { line: null, d7: fresh([40, 14], [5, 1]), d14: fresh([38, 13], [8, 2]), d30: fresh([36, 12], [12, 3]) },
      { line: 0, d7: fresh([10, 4], [1, 0]), d14: fresh([9, 4], [2, 1]), d30: fresh([8, 3], [2, 1]) },
      { line: 1, d7: fresh([6, 2], [2, 1]), d14: fresh([6, 2], [2, 1]), d30: fresh([5, 2], [3, 1]) },
    ],
    compare: [
      { key: MANUAL, counts: split([30, 8]), codes: [{ code: 'MT20', counts: per([10, 2]) }, { code: 'MT30', counts: per([20, 6]) }] },
      { key: INJ, counts: split([40, 5]), codes: [{ code: 'INJA', counts: per([30, 5]) }, { code: 'INJB', counts: per([10, 0]) }] },
      { key: SHOCK, counts: split([6, 4]), codes: [{ code: 'ESWT', counts: per([6, 4]) }] },
      { key: GONE, counts: split([50, 1]), codes: [{ code: 'GONE1', counts: per([50, 1]) }] },
    ],
    dose: [
      { line: 0, n: split([10, 4], { 0: [10, 4] }), q: split([1234.5, 3.25], { 0: [1234.5, 3.25] }) },
      { line: 1, n: split([0, 2]), q: split([0, 1.5]) },
    ],
    hasDose: true,
  }
}

const MIX: PatientMix = { total: { people: 10, visits: 12 }, compared: false, age: [], insurance: [], city: [], town: [] }
const HOURS: VisitHours = { hours: [9], rows: [], unknown: 0, peak: null }
const bit = (doctorRx?: DoctorRxView, mix: PatientMix = MIX): BitSectionsView => ({
  kind: 'ready',
  mix: { all: mix, new: mix },
  hours: HOURS,
  doctors: { kind: 'single' },
  ...(doctorRx === undefined ? {} : { doctorRx }),
})

type DrawOptions = { groups?: readonly StatsRxGroup[]; lines?: DoctorLinesView; asked?: DoctorLines | null; onEditGroups?: () => void }
const element = (view: BitSectionsShown, { groups = GROUPS, lines = linesView(), asked, onEditGroups }: DrawOptions = {}) => (
  <DoctorRxSection view={view} groups={groups} catalog={CATALOG} lines={lines} asked={asked} rxId="stats-rx" onEditGroups={onEditGroups} />
)
const draw = (view: BitSectionsShown, options: DrawOptions = {}) => render(element(view, options))
const drawReady = (view: DoctorRxView = makeView(), options: DrawOptions = {}) => draw(bit(view), options)

// ── 찾기 도우미 ──
const section = () => screen.getByRole('heading', { level: 2, name: TITLE }).closest('section')!
const part = (name: string) => screen.getByRole('region', { name })
const queryPart = (name: string) => screen.queryByRole('region', { name })
const press = (name: string, scope: HTMLElement = document.body) => fireEvent.click(within(scope).getByRole('button', { name }))
const pressed = (group: string) =>
  within(screen.getByRole('group', { name: group }))
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent)
const chips = () =>
  within(screen.getByRole('group', { name: '견줄 원장님' }))
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('aria-pressed'))
const rowsOf = (scope: HTMLElement, kind: 'line' | 'code' = 'line') => [...scope.querySelectorAll<HTMLElement>(`[data-line="${kind}"]`)]
const labelOf = (row: Element) => row.querySelector('[data-label]')!.textContent
const subOf = (row: Element) => row.querySelector('[data-sub]')?.textContent ?? null
const labels = (scope: HTMLElement, kind: 'line' | 'code' = 'line') => rowsOf(scope, kind).map(labelOf)
const rowNamed = (scope: HTMLElement, label: string, kind: 'line' | 'code' = 'line') => rowsOf(scope, kind).find((row) => labelOf(row) === label)!
const childWith = (row: Element, attribute: string) => [...row.children].find((child) => child.hasAttribute(attribute))
const barsOf = (row: Element) =>
  [...childWith(row, 'data-bars')!.children].map((bar) => {
    const fill = bar.querySelector<HTMLElement>('[data-fill]')!
    return {
      who: bar.querySelector('[data-who]')!.textContent,
      width: fill.style.width,
      tone: [...fill.classList].find((name) => name.startsWith('bg-cat-')),
      text: bar.querySelector('[data-value]')!.textContent,
      faint: bar.hasAttribute('data-faint'),
    }
  })
const diffOf = (row: Element) => childWith(row, 'data-diff')!.textContent
const heatNamed = (scope: HTMLElement, label: string) => [...scope.querySelectorAll<HTMLElement>('[data-heat]')].find((block) => labelOf(block) === label)!
const heatTable = (block: HTMLElement) => within(block).getByRole('table') as HTMLTableElement
const heatText = (block: HTMLElement) => [...heatTable(block).rows].map((row) => [...row.cells].map((cell) => cell.textContent))
const heatTones = (block: HTMLElement) =>
  [...heatTable(block).tBodies[0]!.rows].map((row) => [...row.querySelectorAll('td')].map((cell) => [...cell.classList].find((name) => /^bg-st-h\d$/.test(name))))
const MIX_PART = '주사 받은 날 함께 받은 치료'
const FU_PART = '주사 환자 F/U'
const FRESH_PART = '신환 재방문'
const COMPARE_PART = '처방별 비교'
const DOSE_PART = '총투여량'
const PARTS = [MIX_PART, FU_PART, FRESH_PART, COMPARE_PART, DOSE_PART]

describe('AC-9905.1: 칸 머리', () => {
  it('AC-9905.1: 제목·옆 설명이 있고 오른쪽 글자 단추 `묶음 고치기`는 처방 칸(#stats-rx)으로 옮겨 가는 링크다', () => {
    drawReady()
    expect(section().textContent).toContain(DESC)
    const link = within(section()).getByRole('link', { name: '묶음 고치기' })
    expect(link.getAttribute('href')).toBe('#stats-rx')
    // 시안 .tbtn: 밑줄은 올렸을 때만(브라우저 기본 링크 밑줄 없음)
    expect([...link.classList].filter((name) => /(^|:)(no-)?underline$/.test(name)).sort()).toEqual(['hover:underline', 'no-underline'])
  })

  it('AC-9905.1: 진료 운영 카드 안이면 제목은 h3이고 다섯 부분 제목은 h4다', () => {
    render(<StatsCard title="진료 운영">{element(bit(makeView()))}</StatsCard>)
    expect(screen.getByRole('heading', { level: 3, name: TITLE })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent)).toEqual(PARTS)
  })
})

// ── stats-tabs: [묶음 고치기]가 처방 탭 '묶음별 추세'로 (AC-9103.7) ──
// 통계 화면(원장님별 탭)은 onEditGroups를 준다: 누르면 처방 탭 + 카드 안 탭 '묶음별 추세' + 처방 카드 제목 초점(그 일은 화면이 한다).
// 주지 않으면 지금 링크 그대로다(위 AC-9905.1)
describe('AC-9103.7: [묶음 고치기] 글자 단추', () => {
  const editButton = () => within(section()).getByRole('button', { name: '묶음 고치기' })

  it('AC-9103.7: onEditGroups를 주면 [묶음 고치기]는 링크가 아니라 글자 단추이고 누르면 onEditGroups를 한 번 부른다(주소 #로 건너뛰지 않음)', () => {
    const onEditGroups = vi.fn()
    drawReady(makeView(), { onEditGroups })
    expect(within(section()).queryByRole('link', { name: '묶음 고치기' })).toBeNull()
    const button = editButton()
    expect(button.tagName).toBe('BUTTON')
    expect(button.getAttribute('type')).toBe('button')
    expect(button.hasAttribute('href')).toBe(false)
    fireEvent.click(button)
    expect(onEditGroups).toHaveBeenCalledTimes(1)
  })

  it('AC-9103.7: 단추 모양은 지금 링크와 같은 글자 단추다(밑줄은 올렸을 때만)', () => {
    drawReady(makeView(), { onEditGroups: vi.fn() })
    expect([...editButton().classList].filter((name) => /(^|:)(no-)?underline$/.test(name)).sort()).toEqual(['hover:underline', 'no-underline'])
  })

  it('AC-9103.7: 처방 묶음이 없다는 안내(doctorRx 없음)일 때도 [묶음 고치기]는 같은 단추다', () => {
    const onEditGroups = vi.fn()
    draw(bit(), { onEditGroups })
    expect(within(section()).getByText('처방 묶음이 없어요')).toBeTruthy()
    fireEvent.click(editButton())
    expect(onEditGroups).toHaveBeenCalledTimes(1)
  })

  it("AC-9103.7: 칸 아래 글은 `원장님은 접수할 때 정한 진료의예요('원장님별 환자·매출' 칸과 같아요). …`이고 옛 글은 없다", () => {
    drawReady(makeView(), { onEditGroups: vi.fn() })
    expect(screen.getByText(FOOT)).toBeTruthy()
    expect(screen.queryByText(OLD_FOOT)).toBeNull()
  })
})

describe('AC-9905.2: 위 고르기 상자', () => {
  it('AC-9905.2: 견줄 원장님 단추는 원장님마다 색 네모·이름·진료 건이고 처음엔 모두 눌렸으며, 둘 이상이면 [모두]가 있다', () => {
    drawReady()
    expect(chips().map((chip) => [chip.textContent, chip.getAttribute('aria-pressed')])).toEqual([
      ['김원장 120건', 'true'],
      ['이원장 80건', 'true'],
    ])
    expect(chips().map((chip) => [...chip.querySelector('[data-swatch]')!.classList].find((name) => name.startsWith('bg-cat-')))).toEqual(['bg-cat-1', 'bg-cat-2'])
    expect(within(screen.getByRole('group', { name: '견줄 원장님' })).getByRole('button', { name: '모두' })).toBeTruthy()
    expect(screen.queryByText(/진료 건 많은 5분을 먼저 보여요/)).toBeNull()
  })

  it('AC-9905.2: 원장님이 다섯 분 넘으면 처음엔 앞 다섯 분만 눌리고 안내가 있으며, 눌러서 더하고 [모두]로 다 고른다. 여섯째 막대 색은 cat-1로 돌아온다', () => {
    const doctors = ['김원장', '이원장', '박원장', '최원장', '정원장', '강원장', '조원장']
    drawReady(makeView({ doctors }))
    expect(chips().map((chip) => chip.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true', 'true', 'true', 'false', 'false'])
    expect(screen.getByText('원장님이 7분이라 진료 건 많은 5분을 먼저 보여요. 눌러서 더하거나 뺄 수 있어요.')).toBeTruthy()
    expect(barsOf(rowNamed(part(MIX_PART), '+ 도수치료')).map((bar) => bar.who)).toEqual(doctors.slice(0, 5))
    press('강원장 0건')
    const bars = barsOf(rowNamed(part(MIX_PART), '+ 도수치료'))
    expect(bars.map((bar) => bar.who)).toEqual(doctors.slice(0, 6))
    expect(bars.map((bar) => bar.tone)).toEqual(['bg-cat-1', 'bg-cat-2', 'bg-cat-3', 'bg-cat-4', 'bg-cat-5', 'bg-cat-1'])
    press('모두')
    expect(chips().every((chip) => chip.getAttribute('aria-pressed') === 'true')).toBe(true)
  })

  it('AC-9905.2: 아무도 안 눌렸으면 다섯 부분 대신 안내 한 줄이고 맨 끝 글은 그대로다', () => {
    drawReady()
    press('김원장 120건')
    press('이원장 80건')
    expect(screen.getByText(PICK_ONE)).toBeTruthy()
    expect(screen.queryAllByRole('heading', { level: 4 })).toEqual([])
    expect(screen.getByText(FOOT)).toBeTruthy()
    press('이원장 80건')
    expect(screen.queryByText(PICK_ONE)).toBeNull()
    expect(barsOf(rowNamed(part(MIX_PART), '+ 도수치료')).map((bar) => bar.who)).toEqual(['이원장'])
  })

  it('AC-9905.2: 원장님 목록이 바뀌면 견줄 원장님은 처음 값이다', () => {
    const { rerender } = drawReady()
    press('김원장 120건')
    expect(pressed('견줄 원장님')).toEqual(['이원장 80건'])
    rerender(element(bit(makeView({ doctors: ['박원장', '최원장'] }))))
    expect(pressed('견줄 원장님')).toEqual(['박원장 120건', '최원장 80건'])
  })

  it('AC-9905.2·AC-9110.3: 나눠 보기 단추 묶음은 [기간 합계](처음) [요일별] [월별]이고 옆에 기간 안내 글이다(없어진 [기간 고르기] 대신 [직접 날짜])', () => {
    drawReady()
    const group = screen.getByRole('group', { name: '나눠 보기' })
    expect(within(group).getAllByRole('button').map((button) => button.textContent)).toEqual(['기간 합계', '요일별', '월별'])
    expect(pressed('나눠 보기')).toEqual(['기간 합계'])
    expect(screen.getByText(PERIOD_NOTE)).toBeTruthy()
    press('요일별')
    expect(pressed('나눠 보기')).toEqual(['요일별'])
  })
})

describe('AC-9905.3: 막대 그림(기간 합계)', () => {
  // 폭은 bar-scale AC-5701.1이 바꿨다: 그림의 가장 큰 값이 아니라 그 줄 비율 %(끝 = 100%)
  it('AC-9905.3·AC-5701.1: 줄마다 원장님 막대(이름·폭 = 그 줄 비율 %·색 차례·값 글)와 차이(%p)이고, 분모 10 미만은 흐리다', () => {
    drawReady()
    const mix = part(MIX_PART)
    expect(labels(mix)).toEqual(['+ 도수치료', '+ 체외충격파', '주사만'])
    expect(barsOf(rowNamed(mix, '+ 도수치료'))).toEqual([
      { who: '김원장', width: '25%', tone: 'bg-cat-1', text: '25.0% · 10건', faint: false },
      { who: '이원장', width: '40%', tone: 'bg-cat-2', text: '40.0% · 2건', faint: true },
    ])
    expect(diffOf(rowNamed(mix, '+ 도수치료'))).toBe('차이 15.0%p')
    // 흐린 줄은 굵은 첫 값도 흐리다(시안 .b.faint .v b). 굵은 값 줄 높이는 값 글(12px 줄)과 같은 16px
    const leads = [...childWith(rowNamed(mix, '+ 도수치료'), 'data-bars')!.children].map((bar) => bar.querySelector('[data-value] b')!)
    for (const lead of leads) expect([...lead.classList]).toEqual(expect.arrayContaining(['text-small/4', 'in-data-faint:text-st-muted']))
    expect(leads[1]!.closest('[data-faint]')).not.toBeNull()
    expect(barsOf(rowNamed(mix, '주사만')).map((bar) => [bar.width, bar.text])).toEqual([
      ['65%', '65.0% · 26건'],
      ['60%', '60.0% · 3건'],
    ])
    expect(diffOf(rowNamed(mix, '주사만'))).toBe('차이 5.0%p')
  })

  it('AC-9905.3: 막대 트랙은 aria-hidden이고 값 글은 늘 보인다', () => {
    drawReady()
    const row = rowNamed(part(MIX_PART), '+ 도수치료')
    for (const fill of row.querySelectorAll('[data-fill]')) expect(fill.closest('[aria-hidden="true"]')).not.toBeNull()
    for (const value of row.querySelectorAll('[data-value]')) expect(value.closest('[aria-hidden="true"]')).toBeNull()
  })

  it('AC-9905.3: 눌린 원장님이 둘 미만이면 차이는 `–`다', () => {
    drawReady()
    press('이원장 80건')
    expect(diffOf(rowNamed(part(MIX_PART), '+ 도수치료'))).toBe('–')
  })
})

describe('AC-9905.4: 요일별·월별 색 칸 표', () => {
  it('AC-9905.4: 요일별은 줄마다 h5 + 원장님 × 진료 건 있는 요일 표이고, 칸은 값 글 + 건수, 색은 표 안 0 아닌 값의 가장 작은~가장 큰 값 다섯 단계(값 없음·0은 h0)다', () => {
    drawReady()
    press('요일별')
    const mix = part(MIX_PART)
    expect(rowsOf(mix)).toEqual([])
    const block = heatNamed(mix, '+ 도수치료')
    expect(block.querySelector('h5')).not.toBeNull()
    expect(heatText(block)).toEqual([
      ['', '월', '화', '목', '토'],
      ['김원장', '10.0%1건', '30.0%3건', '0.0%0건', '20.0%2건'],
      ['이원장', '50.0%5건', '–0건', '20.0%2건', '20.0%2건'],
    ])
    expect(heatTones(block)).toEqual([
      ['bg-st-h1', 'bg-st-h3', 'bg-st-h0', 'bg-st-h2'],
      ['bg-st-h5', 'bg-st-h0', 'bg-st-h2', 'bg-st-h2'],
    ])
    expect(heatTable(block).closest('.overflow-x-auto')).not.toBeNull()
  })

  it('AC-9905.4: 0 아닌 값이 모두 같으면 h3다', () => {
    drawReady()
    press('요일별')
    expect(heatTones(heatNamed(part(MIX_PART), '주사만'))).toEqual([
      ['bg-st-h3', 'bg-st-h3', 'bg-st-h3', 'bg-st-h3'],
      ['bg-st-h3', 'bg-st-h0', 'bg-st-h3', 'bg-st-h3'],
    ])
  })

  it('AC-9905.4: 월별 머리는 `{M}월`이고 기간이 두 해에 걸치면 `{YYYY}년 {M}월`이다', () => {
    drawReady()
    press('월별')
    expect(heatText(heatNamed(part(MIX_PART), '+ 도수치료'))[0]).toEqual(['', '10월', '11월'])
    cleanup()
    drawReady(makeView({ months: ['2025-12', '2026-01'] }))
    press('월별')
    expect(heatText(heatNamed(part(MIX_PART), '+ 도수치료'))[0]).toEqual(['', '2025년 12월', '2026년 1월'])
  })

  it('AC-9905.4: 부분 아래 글 끝에 요일별·월별 안내가 붙는다', () => {
    drawReady()
    press('요일별')
    expect(within(part(MIX_PART)).getByText((text) => text.endsWith(WEEK_NOTE) && text.startsWith('주사 받은 날,'))).toBeTruthy()
    press('월별')
    expect(within(part(MIX_PART)).getByText((text) => text.endsWith(MONTH_NOTE) && text.startsWith('주사 받은 날,'))).toBeTruthy()
  })
})

describe('AC-9905.5: 함께 받은 치료', () => {
  const NOTE =
    "주사 받은 날, 같은 날 함께 받은 묶음의 비율이에요. 한 날에 둘 이상 받으면 칸마다 세서, 더하면 100%가 넘을 수 있어요. '주사만'은 그날 도수치료·체외충격파 없이 받은 날이에요."

  it('AC-9905.5: 처음 기준 묶음은 이름에 `주사`가 든 첫 묶음이고, 고르기에는 이름 있는 묶음만 불러온 차례로 있다', () => {
    drawReady()
    const select = within(part(MIX_PART)).getByRole('combobox', { name: '기준 묶음' }) as HTMLSelectElement
    expect([...select.options].map((option) => option.textContent)).toEqual(['도수치료', '주사', '체외충격파'])
    expect(select.value).toBe(INJ)
    expect(within(part(MIX_PART)).getByText(NOTE)).toBeTruthy()
  })

  it('AC-9905.5: 이름에 `주사`가 든 묶음이 없으면 첫 묶음이 기준이다', () => {
    const groups = GROUPS.map((group) => (group.name === '주사' ? { ...group, name: '신경차단' } : group))
    drawReady(makeView(), { groups })
    expect(part('도수치료 받은 날 함께 받은 치료')).toBeTruthy()
    expect(labels(part('도수치료 받은 날 함께 받은 치료'))).toEqual(['+ 신경차단', '+ 체외충격파', '도수치료만'])
  })

  it('AC-9905.5: 기준 묶음을 바꾸면 제목·줄·아래 글이 그 묶음 기준이다', () => {
    drawReady()
    fireEvent.change(within(part(MIX_PART)).getByRole('combobox', { name: '기준 묶음' }), { target: { value: MANUAL } })
    const mix = part('도수치료 받은 날 함께 받은 치료')
    expect(labels(mix)).toEqual(['+ 주사', '+ 체외충격파', '도수치료만'])
    expect(within(mix).getByText((text) => text.includes("'도수치료만'은 그날 주사·체외충격파 없이 받은 날이에요."))).toBeTruthy()
    expect(part('도수치료 환자 F/U')).toBeTruthy()
  })
})

describe('AC-9905.6: 기준 묶음 환자 F/U', () => {
  const VISIT_NOTE =
    '방문 기준은 무슨 진료로든 다시 온 날을 셉니다. 간격은 주사 받은 다음 날부터 세고, 30일이 다 지나지 않은 날은 아직 셀 수 없어 빼요. 평균 F/U 주기는 30일 안에 다시 온 경우만이에요. 몇 번 왔나는 고른 기간 안 횟수이고, 원장님은 그 환자가 기간 안 처음 주사 받은 날의 원장님이에요. 10건이 안 되는 칸은 흐리게 보여요.'
  const h5s = () => within(part(FU_PART)).getAllByRole('heading', { level: 5 }).map((heading) => heading.textContent)
  const line = (text: string) => within(part(FU_PART)).getByText((_, node) => node?.tagName === 'P' && node.textContent!.startsWith(text)).textContent

  it('AC-9905.6: 방문 기준(처음) — 다시 온 간격 네 줄·평균 F/U 주기, 몇 번 왔나 네 줄·평균 횟수, 아래 글', () => {
    drawReady()
    const fu = part(FU_PART)
    expect(pressed('무엇으로 셀까')).toEqual(['방문 기준'])
    expect(within(screen.getByRole('group', { name: '무엇으로 셀까' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['방문 기준', '주사 기준'])
    expect(h5s()).toEqual(['다시 온 간격 · 주사 받은 뒤 다음 방문까지', '몇 번 왔나 · 기간 안 방문 횟수, 주사 받은 환자'])
    expect(labels(fu)).toEqual(['7일 안', '14일 안', '30일 안', '30일 안에 안 옴', '1회 환자', '2회 환자', '3회 환자', '4회 이상 환자'])
    expect(barsOf(rowNamed(fu, '7일 안')).map((bar) => bar.text)).toEqual(['30.0% · 9건', '25.0% · 1건'])
    expect(barsOf(rowNamed(fu, '30일 안에 안 옴')).map((bar) => bar.text)).toEqual(['30.0% · 9건', '25.0% · 1건'])
    expect(barsOf(rowNamed(fu, '1회 환자')).map((bar) => bar.text)).toEqual(['40.0% · 8명', '50.0% · 2명'])
    expect(line('평균 F/U 주기:')).toBe('평균 F/U 주기: 김원장 10.0일 · 이원장 6.6일')
    expect(line('평균 횟수:')).toBe('평균 횟수: 김원장 2.1회 · 이원장 1.7회')
    expect(within(fu).getByText(VISIT_NOTE)).toBeTruthy()
  })

  it('AC-9905.6: [주사 기준]을 누르면 기준 묶음 날로 세고 글이 바뀐다', () => {
    drawReady()
    press('주사 기준')
    const fu = part(FU_PART)
    expect(h5s()).toEqual(['다시 온 간격 · 주사 받은 뒤 다음 주사까지', '몇 번 왔나 · 기간 안 주사 횟수, 주사 받은 환자'])
    expect(barsOf(rowNamed(fu, '7일 안')).map((bar) => bar.text)).toEqual(['10.0% · 3건', '0.0% · 0건'])
    expect(barsOf(rowNamed(fu, '1회 환자')).map((bar) => bar.text)).toEqual(['60.0% · 12명', '75.0% · 3명'])
    expect(line('평균 F/U 주기:')).toBe('평균 F/U 주기: 김원장 15.0일 · 이원장 14.0일')
    expect(line('평균 횟수:')).toBe('평균 횟수: 김원장 1.6회 · 이원장 1.2회')
    expect(within(fu).getByText((text) => text.startsWith('주사 기준은 주사 다시 받은 날만 셉니다. 간격은 주사 받은 다음 날부터 세고,'))).toBeTruthy()
  })

  it('AC-9905.6: 요일별·월별이면 몇 번 왔나는 안내 한 줄이고 평균 줄이 없다', () => {
    drawReady()
    press('요일별')
    const fu = part(FU_PART)
    expect(within(fu).getByText('몇 번 왔나는 기간 합계로만 봐요(한 환자가 여러 요일·달에 걸쳐 와서).')).toBeTruthy()
    expect(within(fu).queryByText(/^평균/)).toBeNull()
    expect([...fu.querySelectorAll('[data-heat]')].map(labelOf)).toEqual(['7일 안', '14일 안', '30일 안', '30일 안에 안 옴'])
    expect(within(fu).getByText(VISIT_NOTE + WEEK_NOTE)).toBeTruthy()
  })

  it('AC-9905.6: 센 날 합이 0이면 다시 온 간격 그림 대신 안내이고, 30일 안이 0인 원장님 평균은 `–`다', () => {
    const view = makeView()
    const injection = view.bases[1]!
    const zero = { ...injection.interval.visit, sum: { counted: [0, 0], d7: [0, 0], d14: [0, 0], d30: [0, 0], days: [0, 0] } }
    drawReady({ ...view, bases: [view.bases[0]!, { ...injection, interval: { ...injection.interval, visit: zero } }, ...view.bases.slice(2)] })
    const fu = part(FU_PART)
    expect(within(fu).getByText('30일이 다 지난 날이 없어 아직 셀 수 없어요. 더 앞 기간을 고르면 보여요.')).toBeTruthy()
    expect(labels(fu)).toEqual(['1회 환자', '2회 환자', '3회 환자', '4회 이상 환자'])
    cleanup()
    const someZero = { ...injection.interval.base, sum: { ...injection.interval.base.sum, d30: [12, 0] } }
    drawReady({ ...view, bases: [view.bases[0]!, { ...injection, interval: { ...injection.interval, base: someZero } }, ...view.bases.slice(2)] })
    press('주사 기준')
    expect(line('평균 F/U 주기:')).toBe('평균 F/U 주기: 김원장 15.0일 · 이원장 –')
  })
})

describe('AC-9905.7: 신환 재방문', () => {
  const note = (days: number) =>
    `신환은 우리 병원에 처음 온 환자이고, 원장님은 그 첫날의 원장님이에요. 코드 하나인 줄은 첫날 그 코드를 받은 신환, 묶은 줄은 첫날 그 코드 중 하나라도 받은 신환이에요. '모든 신환'과 견주면 그 처방 뒤에 덜 오는지 보여요. 다시 온 것은 무슨 진료로든 다시 접수한 날이에요. 온 뒤 ${days}일이 다 지난 신환만 세요(12/36명 = 다시 온 신환/센 신환). 만든 줄은 이 병원 계정에 저장돼 다음에도 그대로예요.`

  it('AC-9905.7: 머리 옆 글·날수 단추(처음 30일 안)·줄 만들기 상자·모든 신환 + 만든 줄(덧글)·값 글 `{x.x}% · {within}/{cohort}명`·아래 글', () => {
    drawReady()
    const fresh = part(FRESH_PART)
    expect(within(fresh).getByText('처음 온 환자가 온 다음 날부터 그 날수 안에 다시 온 비율')).toBeTruthy()
    expect(within(screen.getByRole('group', { name: '며칠 안' })).getAllByRole('button').map((button) => button.textContent)).toEqual(['7일 안', '14일 안', '30일 안'])
    expect(pressed('며칠 안')).toEqual(['30일 안'])
    expect(within(fresh).getByRole('textbox', { name: '코드 찾기' })).toBeTruthy()
    expect(rowsOf(fresh).map((row) => [labelOf(row), subOf(row)])).toEqual([
      ['모든 신환', null],
      ['주사 받은 신환', '묶음 · INJA·INJB'],
      ['MT20 받은 신환', '도수치료 20분'],
    ])
    expect(barsOf(rowNamed(fresh, '모든 신환')).map((bar) => [bar.text, bar.faint])).toEqual([
      ['33.3% · 12/36명', false],
      ['25.0% · 3/12명', false],
    ])
    expect(barsOf(rowNamed(fresh, '주사 받은 신환')).map((bar) => [bar.text, bar.faint])).toEqual([
      ['25.0% · 2/8명', true],
      ['33.3% · 1/3명', true],
    ])
    expect(within(fresh).getByText(note(30))).toBeTruthy()
  })

  it('AC-9905.7: [7일 안]을 누르면 7일 창 숫자와 글이다', () => {
    drawReady()
    press('7일 안', screen.getByRole('group', { name: '며칠 안' }))
    const fresh = part(FRESH_PART)
    expect(barsOf(rowNamed(fresh, '모든 신환')).map((bar) => bar.text)).toEqual(['12.5% · 5/40명', '7.1% · 1/14명'])
    expect(within(fresh).getByText(note(7))).toBeTruthy()
  })

  it('AC-9905.7: 줄 이름은 이 보기를 센 줄(asked)에서 온다', () => {
    drawReady(makeView(), { asked: { fresh: [{ name: '옛 주사', codes: ['INJA'] }, { name: 'MT20', codes: ['MT20'] }], dose: ASKED.dose } })
    expect(labels(part(FRESH_PART))).toEqual(['모든 신환', '옛 주사 받은 신환', 'MT20 받은 신환'])
    expect(subOf(rowNamed(part(FRESH_PART), '옛 주사 받은 신환'))).toBe('주사약 A')
  })
})

describe('AC-9905.8: 처방별 비교', () => {
  // 코드 줄 폭은 bar-scale AC-5701.2가 바꿨다: 그 줄 가장 큰 값이 아니라 그 줄 비율 %(끝 = 100%)
  it('AC-9905.8·AC-5701.2: 기간 합계 — 옆 글·차이 큰 곳 요약(1.0%p 이상 최대 셋)·차이 큰 차례 묶음 줄·처음엔 첫 줄만 펼침·코드 줄은 건수 합 큰 차례', () => {
    drawReady()
    const compare = part(COMPARE_PART)
    expect(within(compare).getByText('진료 100건 중 몇 건 · 차이 큰 차례')).toBeTruthy()
    const summary = screen.getByLabelText('차이가 큰 곳')
    expect([...summary.children].map((line) => line.textContent)).toEqual([
      '주사 — 가장 많은 김원장 33.3%, 가장 적은 이원장 6.2% (27.1%p 차이)',
      '도수치료 — 가장 많은 김원장 25.0%, 가장 적은 이원장 10.0% (15.0%p 차이)',
    ])
    expect(labels(compare)).toEqual(['주사', '도수치료', '체외충격파'])
    expect(rowsOf(compare).map(subOf)).toEqual(['처방 2개', '처방 2개', '처방 1개'])
    const toggles = within(compare).getAllByRole('button').filter((button) => button.hasAttribute('aria-expanded'))
    expect(toggles.map((button) => button.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false'])
    expect(barsOf(rowNamed(compare, '주사')).map((bar) => bar.text)).toEqual(['33.3% · 40건', '6.2% · 5건'])
    expect(diffOf(rowNamed(compare, '주사'))).toBe('차이 27.1%p')
    expect(rowsOf(compare, 'code').map((row) => [labelOf(row), subOf(row)])).toEqual([
      ['INJA', '주사약 A'],
      ['INJB', '주사약 B'],
    ])
    expect(barsOf(rowNamed(compare, 'INJB', 'code')).map((bar) => [bar.width, bar.text])).toEqual([
      ['8.3%', '8.3% · 10건'],
      ['0%', '0.0% · 0건'],
    ])
    fireEvent.click(toggles[1]!)
    expect(labels(compare, 'code')).toEqual(['INJA', 'INJB', 'MT30', 'MT20'])
    fireEvent.click(toggles[0]!)
    expect(labels(compare, 'code')).toEqual(['MT30', 'MT20'])
    expect(within(compare).getByText('진료 건 = 그 원장님이 본 환자·날이에요. 묶음 줄을 누르면 그 안 처방 코드별로 펼쳐져요.')).toBeTruthy()
  })

  it('AC-9905.8: 요일별·월별은 요약·펼치기 없이 묶음마다 표이고 글이 다르다', () => {
    drawReady()
    press('월별')
    const compare = part(COMPARE_PART)
    expect(within(compare).getByText('진료 100건 중 몇 건')).toBeTruthy()
    expect(screen.queryByLabelText('차이가 큰 곳')).toBeNull()
    expect(within(compare).queryAllByRole('button')).toEqual([])
    expect([...compare.querySelectorAll('[data-heat]')].map(labelOf)).toEqual(['도수치료', '주사', '체외충격파'])
    expect(within(compare).getByText(`진료 건 = 그 원장님이 본 환자·날이에요. 처방 코드별은 기간 합계에서 묶음을 펼쳐 봐요.${MONTH_NOTE}`)).toBeTruthy()
  })
})

describe('AC-9905.9: 총투여량', () => {
  const NOTE =
    '만든 줄은 이 병원 계정에 저장돼 다음에도 그대로예요. 묶은 줄은 그 코드들의 양을 그대로 더하니 단위가 같은 처방끼리 묶어 주세요. 줄끼리는 더하지 않고, 막대는 줄마다 가장 큰 원장님을 끝으로 그려요.'

  it('AC-9905.9: 옆 글·줄 만들기 상자·줄(덧글)·막대 폭은 그 줄의 가장 큰 원장님 기준·값 글 `{q} · {n}건 · 1건당 {r}`·차이 칸 없음', () => {
    drawReady()
    const dose = part(DOSE_PART)
    expect(within(dose).getByText('고른 처방 · 투여량 × 일수의 합')).toBeTruthy()
    expect(within(dose).getByRole('textbox', { name: '코드 찾기' })).toBeTruthy()
    expect(rowsOf(dose).map((row) => [labelOf(row), subOf(row)])).toEqual([
      ['INJA', '주사약 A'],
      ['수액', '묶음 · IVF1·IVF2'],
    ])
    expect(barsOf(rowNamed(dose, 'INJA')).map((bar) => [bar.width, bar.text, bar.tone])).toEqual([
      ['100%', '1,234.5 · 10건 · 1건당 123.45', 'bg-cat-1'],
      ['0.26%', '3.25 · 4건 · 1건당 0.81', 'bg-cat-2'],
    ])
    expect(rowNamed(dose, 'INJA').querySelector('[data-value] b')!.textContent).toBe('1,234.5')
    expect(barsOf(rowNamed(dose, '수액')).map((bar) => [bar.width, bar.text])).toEqual([
      ['0%', '0 · 0건 · 1건당 –'],
      ['100%', '1.5 · 2건 · 1건당 0.75'],
    ])
    expect(diffOf(rowNamed(dose, 'INJA'))).toBe('')
    expect(within(dose).getByText(NOTE)).toBeTruthy()
  })

  it('AC-9905.9: 요일별 칸은 `{q}` + 작은 `{n}건`이다', () => {
    drawReady()
    press('요일별')
    const block = heatNamed(part(DOSE_PART), 'INJA')
    expect(heatText(block)[1]).toEqual(['김원장', '1,234.510건', '00건', '00건', '00건'])
    expect(within(part(DOSE_PART)).getByText(NOTE + WEEK_NOTE)).toBeTruthy()
  })

  it('AC-9905.9: 양이 없으면(v5 이하) 그림 대신 도우미 안내다', () => {
    drawReady({ ...makeView(), hasDose: false })
    const dose = part(DOSE_PART)
    expect(rowsOf(dose)).toEqual([])
    expect(within(dose).getByText('도우미를 올리면 총투여량이 보여요')).toBeTruthy()
    expect(within(dose).getByText('지금 도우미는 처방 양을 보내지 않아요. 비트 PC 연결 화면에서 업데이트할 수 있어요.')).toBeTruthy()
  })
})

describe('AC-9905.10: 줄 만들기 상자(칸 안)', () => {
  it('AC-9905.10: 신환 재방문 상자에서 더하면 종류 fresh로, 총투여량 상자에서 빼면 그 줄을 지운다', () => {
    const lines = linesView()
    drawReady(makeView(), { lines })
    const fresh = part(FRESH_PART)
    fireEvent.change(within(fresh).getByRole('textbox', { name: '코드 찾기' }), { target: { value: 'inja' } })
    press('+ INJA 주사약 A', fresh)
    press('줄로 더하기', fresh)
    expect(lines.add).toHaveBeenCalledWith([{ kind: 'fresh', name: 'INJA', codes: ['INJA'] }])
    press('INJA 빼기', part(DOSE_PART))
    expect(lines.remove).toHaveBeenCalledWith(DOSE_SAVED[0])
    expect(within(fresh).getByRole('button', { name: 'MT20 빼기' })).toBeTruthy()
  })

  it('AC-9905.10: 저장 실패는 그 종류 상자 아래 한 줄이고, 읽기 실패는 두 상자 모두다', () => {
    drawReady(makeView(), { lines: linesView({ error: { code: 'E-STATS-LINE-SAVE-FAILED', kind: 'dose' } }) })
    expect(within(part(DOSE_PART)).getByRole('alert').textContent).toContain('만든 줄을 저장하지 못했어요')
    expect(within(part(FRESH_PART)).queryByRole('alert')).toBeNull()
    cleanup()
    const lines = linesView({ state: 'read-failed', error: { code: 'E-STATS-LINE-READ-FAILED', kind: null } })
    drawReady(makeView(), { lines })
    for (const name of [FRESH_PART, DOSE_PART]) expect(within(part(name)).getByRole('alert').textContent, name).toContain('만든 줄을 읽지 못했어요')
    press('다시 읽기', part(FRESH_PART))
    expect(lines.reread).toHaveBeenCalledTimes(1)
  })
})

describe('AC-9905.11: 숫자 모양', () => {
  it('AC-9905.11: 비율은 소수 첫째 자리 버림, 차이는 두 비율 글자의 차, 건수는 천 단위 쉼표, 분모 0은 `–`', () => {
    const view = makeView()
    const injection = view.bases[1]!
    const { split } = builder(view.doctors, ['2026-10', '2026-11'])
    const odd: DoctorRxBase = { ...injection, base: split([3000, 0]), withCounts: [split([2000, 0]), split([1, 0]), split([0, 0])], only: split([1999, 0]) }
    drawReady({ ...view, bases: [view.bases[0]!, odd, ...view.bases.slice(2)] })
    const mix = part(MIX_PART)
    expect(barsOf(rowNamed(mix, '+ 도수치료')).map((bar) => bar.text)).toEqual(['66.6% · 2,000건', '– · 0건'])
    expect(barsOf(rowNamed(mix, '+ 체외충격파')).map((bar) => bar.text)).toEqual(['0.0% · 1건', '– · 0건'])
    expect(diffOf(rowNamed(mix, '+ 도수치료'))).toBe('–')
    // 33.3% − 6.2% = 27.1%p(부동소수 빼기 27.099…가 아니다)
    expect(diffOf(rowNamed(part(COMPARE_PART), '주사'))).toBe('차이 27.1%p')
  })
})

describe('AC-9905.12·AC-9103.7: 맨 끝 글', () => {
  it('AC-9905.12·AC-9103.7: 칸 맨 끝에 원장님·묶음 안내 글(새 칸 이름 `원장님별 환자·매출`)이 있다', () => {
    drawReady()
    const foot = screen.getByText(FOOT)
    const all = [...section().querySelectorAll('p')]
    expect(all.at(-1)).toBe(foot)
  })
})

describe('AC-9905.13: 상태', () => {
  it.each<[string, BitSectionsShown, string[]]>([
    ['불러오지 않음', null, ['비트 PC에서 불러오면 보여요', '진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.']],
    ['이 기간 안 불러옴', { kind: 'none' }, ['이 기간은 아직 불러오지 않았어요', '[이 기간 불러오기]를 누르면 보여요.']],
    ['옛 도우미', { kind: 'old-helper' }, ['도우미를 업데이트하면 보여요', '새 도우미가 나이·보험·동네·접수 시각·원장님을 함께 읽어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.']],
    ['접수 없음', bit(makeView(), { ...MIX, total: { people: 0, visits: 0 } }), ['자료 없음', '이 기간에 불러온 접수가 없어요.']],
  ])('AC-9905.13·AC-9104.2·AC-9104.3: %s이면 원장님별 환자·매출과 같은 빈 자리 상자이고 `묶음 고치기`가 없다', (_name, view, texts) => {
    draw(view, { onEditGroups: vi.fn() })
    const box = section().querySelector('[data-bit-empty]')!
    expect([...box.querySelectorAll('p')].map((p) => p.textContent)).toEqual(texts)
    expect(within(section()).queryByRole('link', { name: '묶음 고치기' })).toBeNull()
    expect(within(section()).queryByRole('button', { name: '묶음 고치기' })).toBeNull()
    expect(screen.queryAllByRole('heading', { level: 4 })).toEqual([])
  })

  it.each<[string, BitSectionsShown, boolean]>([
    ['불러오지 않음', null, true],
    ['이 기간 안 불러옴', { kind: 'none' }, true],
    ['옛 도우미', { kind: 'old-helper' }, false],
    ['접수 없음', bit(makeView(), { ...MIX, total: { people: 0, visits: 0 } }), false],
  ])('AC-9104.2: %s · 문맥 있음 → 상자 단추 [이 기간 불러오기]는 안 불러옴 · 이 기간 없음에만 있고 누르면 onLoad', (_name, view, shown) => {
    const onLoad = vi.fn()
    render(<BitLoadContext.Provider value={{ onLoad, busy: false, loading: false }}>{element(view)}</BitLoadContext.Provider>)
    const load = within(section()).queryByRole('button', { name: '이 기간 불러오기' })
    expect(load !== null).toBe(shown)
    if (load) {
      fireEvent.click(load)
      expect(onLoad).toHaveBeenCalledTimes(1)
    }
  })

  it('AC-9905.13: 답을 기다리는 동안은 제목·설명만이다', () => {
    draw('waiting')
    expect(section().textContent).toContain(DESC)
    expect(screen.queryByRole('group')).toBeNull()
    expect(screen.queryAllByRole('heading', { level: 4 })).toEqual([])
  })

  it('AC-9905.13: doctorRx가 없으면 처방 묶음이 없다는 안내다', () => {
    draw(bit())
    expect(within(section()).getByText("'묶음별 추세'의 [묶음 고치기]에서 묶음을 만들고 다시 불러오면 보여요.", { exact: false })).toBeTruthy()
    expect(within(section()).getByText('처방 묶음이 없어요')).toBeTruthy()
    expect(within(section()).getByRole('link', { name: '묶음 고치기' })).toBeTruthy()
  })

  it('AC-9905.13·AC-9103.5: 원장님이 한 분이면 나누어 볼 것이 없다는 한 줄(지금 글 그대로)이다', () => {
    draw(bit({ kind: 'one' }))
    expect(within(section()).getByText('원장님이 한 분이라 나누어 볼 것이 없어요.')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '견줄 원장님' })).toBeNull()
  })

  it('AC-9905.13: 고른 기준 묶음의 기준 날이 0이면 첫째·둘째 부분 대신 안내이고 나머지 부분은 그대로다', () => {
    drawReady()
    fireEvent.change(within(part(MIX_PART)).getByRole('combobox', { name: '기준 묶음' }), { target: { value: SHOCK } })
    const mix = part('체외충격파 받은 날 함께 받은 치료')
    expect(within(mix).getByText('이 기간에 체외충격파 받은 날이 없어요.')).toBeTruthy()
    expect(rowsOf(mix)).toEqual([])
    expect(queryPart('체외충격파 환자 F/U')).toBeNull()
    for (const name of [FRESH_PART, COMPARE_PART, DOSE_PART]) expect(part(name), name).toBeTruthy()
  })
})

describe('AC-9905.14: 묶음 열쇠 → 이름', () => {
  it('AC-9905.14: 지금 묶음에 없는 열쇠의 기준·줄은 보이지 않는다', () => {
    drawReady()
    expect(within(part(MIX_PART)).queryByText('GONE1')).toBeNull()
    expect(labels(part(COMPARE_PART))).not.toContain('GONE1')
    expect(rowsOf(part(COMPARE_PART))).toHaveLength(3)
  })

  it('AC-9905.14: 이름은 sortOrder 차례로 붙이고 같은 열쇠는 앞 묶음, 처방 없는 묶음은 건너뛴다', () => {
    const groups: StatsRxGroup[] = [
      { id: 'g5', name: '주사 둘째', codes: ['INJB', 'INJA'], sortOrder: 5 },
      ...GROUPS,
      { id: 'g6', name: '빈 묶음', codes: [], sortOrder: 6 },
    ]
    drawReady(makeView(), { groups })
    expect(labels(part(COMPARE_PART))).toEqual(['주사', '도수치료', '체외충격파'])
  })
})

// ── bar-scale: 비율 막대는 0~100% 기준 (spec bar-scale REQ-5701) ──
// 폭 = 그 줄 비율 %(값 글과 같은 수, 0~100에서 자름). 그림·줄 안 가장 큰 값으로 나누지 않는다. 분모 0이면 폭 0
const widthsOf = (row: Element) => barsOf(row).map((bar) => [bar.width, bar.text])

describe('AC-5701.1: 원장님별 비율 막대 그림 넷의 폭 = 그 줄 %', () => {
  it('AC-5701.1: 함께 받은 치료 — 폭은 값 글의 %이고, 100%를 넘는 값은 100%에서 자르며 분모 0이면 0%다', () => {
    const view = makeView()
    const injection = view.bases[1]!
    const { split } = builder(view.doctors, ['2026-10', '2026-11'])
    const odd: DoctorRxBase = { ...injection, base: split([10, 0]), withCounts: [split([20, 0]), split([1, 0]), split([0, 0])], only: split([5, 0]) }
    drawReady({ ...view, bases: [view.bases[0]!, odd, ...view.bases.slice(2)] })
    const mix = part(MIX_PART)
    expect(widthsOf(rowNamed(mix, '+ 도수치료'))).toEqual([
      ['100%', '200.0% · 20건'],
      ['0%', '– · 0건'],
    ])
    expect(widthsOf(rowNamed(mix, '+ 체외충격파'))).toEqual([
      ['10%', '10.0% · 1건'],
      ['0%', '– · 0건'],
    ])
    expect(widthsOf(rowNamed(mix, '주사만'))).toEqual([
      ['50%', '50.0% · 5건'],
      ['0%', '– · 0건'],
    ])
  })

  it('AC-5701.1: 다시 온 간격 — 네 줄 모두 폭 = 그 줄 %(그림의 가장 큰 75.0%로 나누지 않음)', () => {
    drawReady()
    const fu = part(FU_PART)
    expect(widthsOf(rowNamed(fu, '7일 안'))).toEqual([
      ['30%', '30.0% · 9건'],
      ['25%', '25.0% · 1건'],
    ])
    expect(widthsOf(rowNamed(fu, '14일 안'))).toEqual([
      ['50%', '50.0% · 15건'],
      ['50%', '50.0% · 2건'],
    ])
    expect(widthsOf(rowNamed(fu, '30일 안'))).toEqual([
      ['70%', '70.0% · 21건'],
      ['75%', '75.0% · 3건'],
    ])
    expect(widthsOf(rowNamed(fu, '30일 안에 안 옴'))).toEqual([
      ['30%', '30.0% · 9건'],
      ['25%', '25.0% · 1건'],
    ])
  })

  it('AC-5701.1: 몇 번 왔나 — 네 줄 모두 폭 = 그 줄 %(그림의 가장 큰 50.0%로 나누지 않음)', () => {
    drawReady()
    const fu = part(FU_PART)
    expect(widthsOf(rowNamed(fu, '1회 환자'))).toEqual([
      ['40%', '40.0% · 8명'],
      ['50%', '50.0% · 2명'],
    ])
    expect(widthsOf(rowNamed(fu, '2회 환자'))).toEqual([
      ['30%', '30.0% · 6명'],
      ['25%', '25.0% · 1명'],
    ])
    expect(widthsOf(rowNamed(fu, '3회 환자'))).toEqual([
      ['20%', '20.0% · 4명'],
      ['25%', '25.0% · 1명'],
    ])
    expect(widthsOf(rowNamed(fu, '4회 이상 환자'))).toEqual([
      ['10%', '10.0% · 2명'],
      ['0%', '0.0% · 0명'],
    ])
  })

  it('AC-5701.1: 신환 재방문 — 줄 셋 모두 폭 = 그 줄 %(그림의 가장 큰 60.0%로 나누지 않음)', () => {
    drawReady()
    const fresh = part(FRESH_PART)
    expect(widthsOf(rowNamed(fresh, '모든 신환'))).toEqual([
      ['33.3%', '33.3% · 12/36명'],
      ['25%', '25.0% · 3/12명'],
    ])
    expect(widthsOf(rowNamed(fresh, '주사 받은 신환'))).toEqual([
      ['25%', '25.0% · 2/8명'],
      ['33.3%', '33.3% · 1/3명'],
    ])
    expect(widthsOf(rowNamed(fresh, 'MT20 받은 신환'))).toEqual([
      ['60%', '60.0% · 3/5명'],
      ['50%', '50.0% · 1/2명'],
    ])
  })
})

describe('AC-5701.2: 처방별 비교 묶음 줄·코드 줄 폭 = 그 줄 %', () => {
  it('AC-5701.2: 묶음 줄 폭은 그 줄 %(카드의 가장 큰 33.3%로 나누지 않음)', () => {
    drawReady()
    const compare = part(COMPARE_PART)
    expect(widthsOf(rowNamed(compare, '주사'))).toEqual([
      ['33.3%', '33.3% · 40건'],
      ['6.2%', '6.2% · 5건'],
    ])
    expect(widthsOf(rowNamed(compare, '도수치료'))).toEqual([
      ['25%', '25.0% · 30건'],
      ['10%', '10.0% · 8건'],
    ])
    expect(widthsOf(rowNamed(compare, '체외충격파'))).toEqual([
      ['5%', '5.0% · 6건'],
      ['5%', '5.0% · 4건'],
    ])
  })

  it('AC-5701.2: 펼친 코드 줄 폭도 그 줄 %(코드 줄 안 가장 큰 값으로 나누지 않음)', () => {
    drawReady()
    const compare = part(COMPARE_PART)
    expect(widthsOf(rowNamed(compare, 'INJA', 'code'))).toEqual([
      ['25%', '25.0% · 30건'],
      ['6.2%', '6.2% · 5건'],
    ])
    expect(widthsOf(rowNamed(compare, 'INJB', 'code'))).toEqual([
      ['8.3%', '8.3% · 10건'],
      ['0%', '0.0% · 0건'],
    ])
  })

  it('AC-5701.2: 같은 %는 묶음 줄과 코드 줄에서 같은 길이다(체외충격파 묶음 줄 = ESWT 코드 줄, 도수치료 묶음 줄 김원장 = INJA 코드 줄 김원장)', () => {
    drawReady()
    const compare = part(COMPARE_PART)
    const toggles = within(compare).getAllByRole('button').filter((button) => button.hasAttribute('aria-expanded'))
    fireEvent.click(toggles[2]!)
    expect(labels(compare, 'code')).toEqual(['INJA', 'INJB', 'ESWT'])
    const group = barsOf(rowNamed(compare, '체외충격파'))
    const code = barsOf(rowNamed(compare, 'ESWT', 'code'))
    expect(code.map((bar) => bar.text)).toEqual(group.map((bar) => bar.text))
    expect(code.map((bar) => bar.width)).toEqual(group.map((bar) => bar.width))
    expect(code.map((bar) => bar.width)).toEqual(['5%', '5%'])
    const manual = barsOf(rowNamed(compare, '도수치료'))[0]!
    const inja = barsOf(rowNamed(compare, 'INJA', 'code'))[0]!
    expect(inja.text).toBe(manual.text)
    expect(inja.width).toBe(manual.width)
  })
})

// 보는 의원(읽기만): 저장본으로 채워진 카드에 쓰기 자리를 그리지 않는다('묶음별 추세' 카드와 같은 규칙, spec stats-snapshot AC-4204.7)
describe('AC-4204.7: 보는 중(읽기만)에는 [묶음 고치기]·줄 만들기 상자가 없다', () => {
  afterEach(cleanup)
  const asViewer = (node: ReactNode) => <ViewingProvider viewing={{ hospitalId: 'h-fake', name: '가짜의원' }}>{node}</ViewingProvider>

  it('AC-4204.7: 보는 중이면 [묶음 고치기] 단추도 링크도 없고, 신환 재방문·총투여량에 코드 찾기 칸이 없다', () => {
    render(asViewer(element(bit(makeView()), { onEditGroups: vi.fn() })))
    expect(within(section()).queryByRole('button', { name: '묶음 고치기' })).toBeNull()
    expect(within(section()).queryByRole('link', { name: '묶음 고치기' })).toBeNull()
    expect(within(part(FRESH_PART)).queryByRole('textbox', { name: '코드 찾기' })).toBeNull()
    expect(within(part(DOSE_PART)).queryByRole('textbox', { name: '코드 찾기' })).toBeNull()
    expect(within(section()).queryByText('줄 만들기')).toBeNull()
  })

  it('AC-4204.7: 보는 중에도 신환 재방문·총투여량 칸과 그 병원이 만든 줄의 숫자 줄(모든 신환 포함)은 그대로 보인다', () => {
    render(element(bit(makeView())))
    const fresh = labels(part(FRESH_PART))
    const dose = labels(part(DOSE_PART))
    cleanup()
    render(asViewer(element(bit(makeView()))))
    expect(fresh).toContain('모든 신환')
    expect(labels(part(FRESH_PART))).toEqual(fresh)
    expect(labels(part(DOSE_PART))).toEqual(dose)
  })

  it('AC-4204.7: 보는 중이 아니면 지금 그대로 [묶음 고치기]와 코드 찾기 칸이 있다', () => {
    render(element(bit(makeView()), { onEditGroups: vi.fn() }))
    expect(within(section()).getByRole('button', { name: '묶음 고치기' })).toBeTruthy()
    expect(within(part(FRESH_PART)).getByRole('textbox', { name: '코드 찾기' })).toBeTruthy()
    expect(within(part(DOSE_PART)).getByRole('textbox', { name: '코드 찾기' })).toBeTruthy()
  })
})
