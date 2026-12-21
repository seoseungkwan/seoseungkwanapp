// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { pickRange } from '@/components/stats/periodPick'
import { pickSetOf } from '@/components/stats/pickSet'
import type { StatsInput } from '@/components/stats/view'
import { readRxPicks } from '@/lib/storage/rxPicks'
import type { OnceDoctor } from '@/types/monthOnce'
import type { DayPayload } from '@/types/payload'
import type { RxPick } from '@/types/rxPicks'
import { OnceAddon } from './OnceAddon'

// 고른 처방 1회 신환 덧칸(spec stats-restore REQ-17707, design.md §7, 시안 docs/mockups/stats-restore/index.html ⑦).
// 32 '한 번만 온 신환' · 52 '원장님별 1회 신환' 카드 바로 아래. 셈은 옛 '1회 신환 환자' 칸(monthOnceView · onceDoctorsView) 그대로다.
// 고른 처방 저장소는 가짜다. 처방 코드 · 이름 · 원장님 이름 · 숫자는 모두 이 파일에서 지어낸 값이다

vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn() }))

const TODAY = '2026-12-05'
const SW: RxPick = { code: 'SW01', name: '체외충격파' }
const MT: RxPick = { code: 'MT30', name: '도수치료 30분' }
const PICKS = [SW, MT]
const KEY = pickSetOf(PICKS)!.key

const MONTH_TITLE = '1회 신환 환자'
const MONTH_DESC = '첫 내원일에 고른 처방 중 하나라도 받은 신환 가운데 그 달 말일까지 고른 처방을 하나도 다시 안 받은 신환을 달마다 봐요.'
const MONTH_DESC_RX = '첫 내원일에 이 처방을 받은 신환 가운데 그 달 말일까지 이 처방을 다시 안 받은 신환을 달마다 봐요.'
const MONTH_NOTE = '막대는 그 달 신환 중 1회 신환 환자 비율이에요. 처방은 진료·처방 탭 › 처방 골라 보기에서 고른 것이에요.'
const DOC_TITLE = '원장님별'
const DOC_DESC = '이 기간 합계예요. 신환은 첫 내원일에 진료한 원장님 몫으로 세요.'
const READING = '고른 처방을 읽는 중이에요'
const NO_PICK = '처방 탭 › 처방 골라 보기에서 처방을 고르면 여기서 볼 수 있어요.'
const NO_DATA = '이 기간에 불러온 자료가 없어요.'

type Month = { ymd: string; to: string; all: [number, number]; sw: [number, number]; doctors?: OnceDoctor[] }
function day({ ymd, to, all, sw, doctors }: Month, extra: { code: string; newPatients: number }[] = []): DayPayload {
  const line = (code: string, name: string, newPatients: number, monthOnce?: number) => ({
    code,
    name,
    type: '3',
    patients: newPatients + 5,
    newPatients,
    returning: 5,
    ...(monthOnce === undefined ? {} : { monthOnce }),
  })
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 300, newPatients: all[0], returning: 300 - all[0], unknown: 0 },
    rx: [
      line(SW.code, SW.name, sw[0], sw[1]),
      line(MT.code, MT.name, all[0] - sw[0], 0),
      ...extra.map((item) => line(item.code, `지어낸 처방 ${item.code}`, item.newPatients)),
    ],
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
    monthOnceTo: to,
    pickOnce: { key: KEY, newPatients: all[0], once: all[1], ...(doctors === undefined ? {} : { doctors }) },
  }
}

// 6월 ~ 11월(시안 숫자): 합쳐서 98/27 · 104/26 · 96/28 · 101/25 · 112/30 · 107/29 → 합계 618/165(26.6%)
const MONTHS: Month[] = [
  { ymd: '2026-06-15', to: '2026-06-30', all: [98, 27], sw: [60, 15] },
  { ymd: '2026-07-15', to: '2026-07-31', all: [104, 26], sw: [62, 16] },
  { ymd: '2026-08-14', to: '2026-08-31', all: [96, 28], sw: [55, 14] },
  { ymd: '2026-09-15', to: '2026-09-30', all: [101, 25], sw: [58, 13] },
  { ymd: '2026-10-15', to: '2026-10-31', all: [112, 30], sw: [64, 17] },
  { ymd: '2026-11-16', to: '2026-11-30', all: [107, 29], sw: [61, 15] },
]
const HALF = pickRange(TODAY, { kind: 'custom', unit: 'month', from: '2026-06-01', to: '2026-11-30' }, true)
const inputOf = (days: readonly DayPayload[], range = HALF): StatsInput => ({ days, covered: [{ from: range.current.from, to: range.current.to }], range })
const MONTH_INPUT = inputOf(MONTHS.map((month) => day(month, [{ code: 'QX9', newPatients: 7 }])))

// 52: 11월 한 달 · 원장님 두 분(김원장 58/14 · 이원장 49/15 → 합계 107/29(27.1%))
const NOV = pickRange(TODAY, { kind: 'custom', unit: 'day', from: '2026-11-01', to: '2026-11-30' }, true)
const DOCTORS: OnceDoctor[] = [
  { name: '이원장', newPatients: 49, once: 15 },
  { name: '김원장', newPatients: 58, once: 14 },
]
const DOC_INPUT = inputOf([day({ ymd: '2026-11-16', to: '2026-11-30', all: [107, 29], sw: [61, 15], doctors: DOCTORS })], NOV)

const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000e7', name: '가짜샘플정형외과' }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const region = (name: string) => screen.getByRole('region', { name })
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent)
const bodyRows = (box: HTMLElement) => within(box).getAllByRole('row').slice(1)
const chips = (box: HTMLElement) => within(within(box).getByRole('group', { name: '처방' })).getAllByRole('button')

beforeEach(() => {
  vi.mocked(readRxPicks).mockResolvedValue(PICKS)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('AC-17707.1 32 덧칸 — 1회 신환 환자 달마다', () => {
  it('AC-17707.1: 제목 · 설명 · 칩 [고른 처방 합쳐서] + 고른 처방, 머리 달 · 고른 처방 신환 · 1회 신환 환자, 달 줄 · 합계 · 아래 글은 시안 글이다', async () => {
    render(<OnceAddon kind="month" input={MONTH_INPUT} />)
    const box = await screen.findByRole('region', { name: MONTH_TITLE })
    expect(within(box).getByText(MONTH_DESC)).toBeTruthy()
    expect(chips(box).map((button) => [button.textContent, button.getAttribute('aria-pressed')])).toEqual([
      ['고른 처방 합쳐서', 'true'],
      ['체외충격파', 'false'],
      ['도수치료 30분', 'false'],
    ])
    expect(within(box).getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['달', '고른 처방 신환', '1회 신환 환자'])
    expect(bodyRows(box).map(cellsOf)).toEqual([
      ['6월', '98명', '27명 · 27.5%'],
      ['7월', '104명', '26명 · 25.0%'],
      ['8월', '96명', '28명 · 29.1%'],
      ['9월', '101명', '25명 · 24.7%'],
      ['10월', '112명', '30명 · 26.7%'],
      ['11월', '107명', '29명 · 27.1%'],
    ])
    expect(within(box).getByText('합계 · 신환 618명 중 1회 신환 환자 165명(26.6%)')).toBeTruthy()
    expect(within(box).getByText(MONTH_NOTE)).toBeTruthy()
  })

  it('AC-17707.1: 막대는 그 달 비율이고, 보는 중이 아니면 [다른 처방 보기]가 없다', async () => {
    render(<OnceAddon kind="month" input={MONTH_INPUT} />)
    const box = await screen.findByRole('region', { name: MONTH_TITLE })
    const fill = bodyRows(box)[0]!.querySelector<HTMLElement>('[data-fill]')!
    expect(fill.style.width).toBe('27.5%')
    expect(within(box).queryByRole('combobox', { name: '다른 처방 보기' })).toBeNull()
  })

  it('AC-17707.1: 아직 다 안 센 달(이번 달)은 옛 칸 그대로 집계 중 꼬리표다', async () => {
    const range = pickRange(TODAY, { kind: 'custom', unit: 'month', from: '2026-11-01', to: '2026-12-04' }, true)
    const days = [MONTHS[5]!, { ymd: '2026-12-03', to: '2026-12-04', all: [12, 9], sw: [7, 5] } satisfies Month].map((month) => day(month))
    render(<OnceAddon kind="month" input={inputOf(days, range)} />)
    const box = await screen.findByRole('region', { name: MONTH_TITLE })
    const rows = bodyRows(box)
    expect(cellsOf(rows[1]!)).toEqual(['12월 ~4일집계 중', '12명', '9명 · 75.0%'])
    expect(within(rows[0]!).queryByText('집계 중')).toBeNull()
  })
})

describe('AC-17707.2 52 덧칸 — 원장님별 기간 합계', () => {
  it('AC-17707.2: 제목 원장님별 · 설명 · 같은 칩, 머리 원장님 · 고른 처방 신환 · 1회 신환 환자, 원장님 줄은 보는 기간 합 · 차례는 그 셈(order) 그대로, 합계 줄', async () => {
    render(<OnceAddon kind="doctors" input={DOC_INPUT} order={['김원장', '이원장']} />)
    const box = await screen.findByRole('region', { name: DOC_TITLE })
    expect(within(box).getByText(DOC_DESC)).toBeTruthy()
    expect(chips(box).map((button) => button.textContent)).toEqual(['고른 처방 합쳐서', '체외충격파', '도수치료 30분'])
    expect(within(box).getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['원장님', '고른 처방 신환', '1회 신환 환자'])
    expect(bodyRows(box).map(cellsOf)).toEqual([
      ['김원장', '58명', '14명 · 24.1%'],
      ['이원장', '49명', '15명 · 30.6%'],
    ])
    expect(within(box).getByText('합계 · 신환 107명 중 1회 신환 환자 29명(27.1%)')).toBeTruthy()
  })

  it('AC-17707.2: 원장님 빼기(skip)를 하면 보이는 원장님만 줄 · 합계에 든다', async () => {
    render(<OnceAddon kind="doctors" input={DOC_INPUT} order={['김원장', '이원장']} skip={['이원장']} />)
    const box = await screen.findByRole('region', { name: DOC_TITLE })
    expect(bodyRows(box).map(cellsOf)).toEqual([['김원장', '58명', '14명 · 24.1%']])
    expect(within(box).getByText('합계 · 신환 58명 중 1회 신환 환자 14명(24.1%)')).toBeTruthy()
  })

  it('AC-17707.2: 원장님 차례(order)가 없으면 셈 차례(신환 많은 차례)다', async () => {
    render(<OnceAddon kind="doctors" input={DOC_INPUT} order={['이원장']} />)
    const box = await screen.findByRole('region', { name: DOC_TITLE })
    expect(bodyRows(box).map((row) => cellsOf(row)[0])).toEqual(['이원장', '김원장'])
  })
})

describe('AC-17707.3 덧칸 상태 · 칩 · [다른 처방 보기]', () => {
  it('AC-17707.3: 고른 처방을 읽는 중이면 읽는 중 글, 다 읽으면 표다', async () => {
    const wait = deferred<RxPick[]>()
    vi.mocked(readRxPicks).mockReturnValue(wait.promise)
    render(<OnceAddon kind="month" input={MONTH_INPUT} />)
    const box = region(MONTH_TITLE)
    expect(within(box).getByText(READING)).toBeTruthy()
    expect(within(box).queryByRole('row')).toBeNull()
    await act(async () => wait.resolve(PICKS))
    expect(within(box).queryByText(READING)).toBeNull()
    expect(bodyRows(box)).toHaveLength(6)
  })

  it('AC-17707.3: 고른 처방이 없으면 옛 칸 빈 글이고, 그 기간 날 줄이 없으면 자료 없음 글이다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([])
    render(<OnceAddon kind="doctors" input={DOC_INPUT} order={[]} />)
    const box = region(DOC_TITLE)
    expect(await within(box).findByText(NO_PICK)).toBeTruthy()
    cleanup()
    vi.mocked(readRxPicks).mockResolvedValue(PICKS)
    render(<OnceAddon kind="month" input={inputOf([])} />)
    expect(await within(region(MONTH_TITLE)).findByText(NO_DATA)).toBeTruthy()
  })

  it('AC-17707.3: 읽기에 실패하면 옛 칸처럼 [다시 읽기]가 있고, 누르면 다시 읽는다', async () => {
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('지어낸 실패'))
    render(<OnceAddon kind="month" input={MONTH_INPUT} />)
    const box = region(MONTH_TITLE)
    fireEvent.click(await within(box).findByRole('button', { name: '다시 읽기' }))
    expect(await within(box).findByText('합계 · 신환 618명 중 1회 신환 환자 165명(26.6%)')).toBeTruthy()
    expect(readRxPicks).toHaveBeenCalledTimes(2)
  })

  it('AC-17707.3: 칩을 누르면 그 처방으로 바뀌고(머리 그 처방 신환 · 설명), [고른 처방 합쳐서]를 누르면 돌아온다', async () => {
    render(<OnceAddon kind="month" input={MONTH_INPUT} />)
    const box = await screen.findByRole('region', { name: MONTH_TITLE })
    fireEvent.click(within(box).getByRole('button', { name: '체외충격파' }))
    expect(within(box).getByRole('button', { name: '체외충격파' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(box).getAllByRole('columnheader')[1]!.textContent).toBe('그 처방 신환')
    expect(within(box).getByText(MONTH_DESC_RX)).toBeTruthy()
    expect(cellsOf(bodyRows(box)[0]!)).toEqual(['6월', '60명', '15명 · 25.0%'])
    fireEvent.click(within(box).getByRole('button', { name: '고른 처방 합쳐서' }))
    expect(within(box).getAllByRole('columnheader')[1]!.textContent).toBe('고른 처방 신환')
    expect(cellsOf(bodyRows(box)[0]!)).toEqual(['6월', '98명', '27명 · 27.5%'])
  })

  it('AC-17707.3: 52 칩도 그 처방으로 바꾼다(원장님 몫은 처방 줄 원장님 몫이 없으면 비운다)', async () => {
    render(<OnceAddon kind="doctors" input={DOC_INPUT} order={['김원장', '이원장']} />)
    const box = await screen.findByRole('region', { name: DOC_TITLE })
    fireEvent.click(within(box).getByRole('button', { name: '체외충격파' }))
    expect(within(box).getByRole('button', { name: '체외충격파' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(box).queryAllByRole('columnheader')).toHaveLength(0)
  })

  it('AC-17707.3: 관리자 보는 중이면 옛 OtherRxPick 그대로 [다른 처방 보기]가 있고, 고르면 그 처방으로 세고 칩은 모두 안 눌린다', async () => {
    render(
      <ViewingProvider viewing={VIEWING}>
        <OnceAddon kind="month" input={MONTH_INPUT} />
      </ViewingProvider>,
    )
    const box = await screen.findByRole('region', { name: MONTH_TITLE })
    const select = within(box).getByRole('combobox', { name: '다른 처방 보기' })
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['처방 고르기', '지어낸 처방 QX9 · 신환 42명'])
    expect(within(box).getByText('관리자 화면에서만 보여요. 그 병원의 처방 고르기는 바뀌지 않아요.')).toBeTruthy()
    fireEvent.change(select, { target: { value: 'QX9' } })
    expect(chips(box).every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(true)
    expect(within(box).getAllByRole('columnheader')[1]!.textContent).toBe('그 처방 신환')
  })
})
