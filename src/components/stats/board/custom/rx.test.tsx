// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rxData, rxDays, rxSources, RX_PERIOD_LAST, RX_TODAY } from '@/components/stats/board/fixtures/rx'
import { pickRange } from '@/components/stats/periodPick'
import { rxPickCopyText, rxPickTotal } from '@/components/stats/rxPickView'
import { rxPickRows, type StatsInput } from '@/components/stats/view'
import { addRxPick, readRxPicks, removeRxPick } from '@/lib/storage/rxPicks'
import { readCoverage, readDays } from '@/lib/storage/stats'
import type { DayPayload } from '@/types/payload'
import type { BoardCtx, BoardGrain, CardModel, Viz } from '@/types/statsBoard'
import { DaysContext, type DaysView } from '../days/context'
import { c43Total, MODELS, type C43Data } from '../models/rx'
import { CUSTOM } from './rx'

// 진료·처방 탭 특수 부품(stats-board TASK-15): 43 처방 골라 보기(지금 처방 고르기 저장을 그대로 씀) · 48 부위 줄 + 기타 [펼치기].
// 저장은 가짜다. 숫자 · 코드 · 이름은 fixtures/rx.ts의 지어낸 값이다

vi.mock('@/lib/storage/rxPicks', () => ({
  readRxPicks: vi.fn(),
  addRxPick: vi.fn(),
  removeRxPick: vi.fn(),
  clearRxPicks: vi.fn(),
}))
// 날 줄 문맥이 있을 때 찾기 목록(useRxCatalog) · 같은 처방 재방문(useAgainDays)이 더 읽는 저장된 날 숫자. 가짜다
vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readCoverage: vi.fn(), readMonths: vi.fn(), saveStats: vi.fn() }))

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }

function customOf(id: string): Extract<Viz, { kind: 'custom' }> {
  const model: CardModel = MODELS[id]!(rxData(), ALL)
  if (model.kind !== 'ok' || model.viz?.kind !== 'custom') throw new Error(`${id} 특수 부품 아님`)
  return model.viz
}

// 날 줄 문맥(StatsScreen이 통계 판을 감쌀 때): 2026년 11월 한 달 보기(비교 10월), 날 줄은 fixtures/rx.ts의 지어낸 날 숫자
const MONTH = pickRange(RX_TODAY, { kind: 'month', unit: 'day', month: '2026-11' }, true)
const INPUT: StatsInput = { days: rxDays(), covered: [{ from: '2026-10-01', to: '2026-12-04' }], range: MONTH }
const HOSPITAL = '샘플정형외과의원'
const daysOf = (grain: BoardGrain = 'day'): DaysView => ({ input: INPUT, hospitalName: HOSPITAL, revision: 0, grain })

function draw(id: string, over: { mode?: 'stats' | 'preview' | 'report'; readOnly?: boolean; data?: unknown; days?: DaysView } = {}) {
  const viz = customOf(id)
  const Part = CUSTOM[viz.key]!
  const part = <>{Part({ data: over.data ?? viz.data, fallback: viz.fallback, ctx: ALL, mode: over.mode ?? 'stats', readOnly: over.readOnly ?? false })}</>
  return render(over.days === undefined ? part : <DaysContext.Provider value={over.days}>{part}</DaysContext.Provider>)
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })

beforeEach(() => {
  vi.mocked(readRxPicks).mockResolvedValue([{ code: 'DS060', name: '도수치료 60분' }])
  vi.mocked(addRxPick).mockResolvedValue('added')
  vi.mocked(removeRxPick).mockResolvedValue(undefined)
  vi.mocked(readDays).mockResolvedValue(read())
  vi.mocked(readCoverage).mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('AC-10014.1 43 처방 골라 보기 특수 부품', () => {
  it('AC-10014.1: 부품 열쇠는 c43 · c48 둘이다', () => {
    expect(Object.keys(CUSTOM).sort()).toEqual(['c43', 'c48'])
    expect(customOf('c43').key).toBe('c43')
    expect(customOf('c48').key).toBe('c48')
  })

  it('AC-10014.1 · AC-10034.3: 저장된 고른 처방을 읽어 칩 · 표 줄 · 한 줄 글(고른 처방 n개 · 건수 합)을 그린다', async () => {
    draw('c43')
    expect(screen.getByText('고른 처방을 읽는 중이에요')).toBeTruthy()
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '지난 30일보다'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.textContent).toContain('DS060')
    expect(rows[0]!.textContent).toContain('도수치료 60분')
    const count = (customOf('c43').data as { rows: { code: string; count: number }[] }).rows.find((row) => row.code === 'DS060')!.count
    expect(screen.getByText(`고른 처방 1개 · ${count.toLocaleString('en-US')}건`)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'DS060 빼기' })).toBeTruthy()
  })

  it('AC-10014.1: [+ 처방 고르기]로 찾아 누르면 저장하고 칩이 생긴다', async () => {
    draw('c43')
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '+ 처방 고르기' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '처방 찾기' }), { target: { value: 'ij2' } })
    const option = screen.getByRole('button', { name: /IJ201 관절강 주사/ })
    fireEvent.click(option)
    await waitFor(() => expect(addRxPick).toHaveBeenCalledWith({ code: 'IJ201', name: '관절강 주사' }))
    expect(screen.getByRole('button', { name: 'IJ201 빼기' })).toBeTruthy()
    expect(screen.getByText(/^고른 처방 2개 · /)).toBeTruthy()
  })

  it('AC-10014.1: 찾은 처방 목록 · 부위 목록은 글머리 점이 없다(list-none)', async () => {
    draw('c43')
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '+ 처방 고르기' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '처방 찾기' }), { target: { value: 'ij2' } })
    const found = screen.getByRole('button', { name: /IJ201 관절강 주사/ }).closest('ul')!
    expect(found.className.split(/\s+/)).toContain('list-none')
    cleanup()
    draw('c48')
    fireEvent.click(screen.getByRole('button', { name: '펼치기' }))
    for (const list of document.querySelectorAll('ul, ol')) expect(list.className.split(/\s+/)).toContain('list-none')
  })

  it('AC-10014.1: 칩 [×]를 누르면 저장에서도 뺀다', async () => {
    draw('c43')
    fireEvent.click(await screen.findByRole('button', { name: 'DS060 빼기' }))
    await waitFor(() => expect(removeRxPick).toHaveBeenCalledWith('DS060'))
    expect(screen.queryByRole('button', { name: 'DS060 빼기' })).toBeNull()
    expect(screen.getByText('처방을 고르면 건수 · 신환 · 재진을 견줘요')).toBeTruthy()
  })

  it('AC-10014.1 · AC-17702.1: 이 기간에 숫자가 없는 고른 처방은 건수 0 줄이고 신환율 · 재진율 · 비교는 – 다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([{ code: 'QQ777', name: '지어낸 처방' }])
    draw('c43')
    const table = await screen.findByRole('table')
    const cells = within(within(table).getAllByRole('row')[1]!).getAllByRole('cell').map((td) => td.textContent)
    expect(cells).toEqual(['QQ777', '지어낸 처방', '0건', '0명', '0건', '–', '–', '–'])
  })

  it('AC-17601.4 · AC-17702.1: 칸이 아홉(작년 같은 달보다)이면 숫자가 없는 고른 처방 줄도 아홉 칸이고 뒤 네 칸은 – 다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([{ code: 'QQ777', name: '지어낸 처방' }])
    const viz = customOf('c43')
    const shown = viz.data as { head: string[]; rows: unknown[] }
    draw('c43', { data: { ...shown, head: [...shown.head, '작년 같은 달보다'] } })
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('columnheader')).toHaveLength(9)
    const cells = within(within(table).getAllByRole('row')[1]!).getAllByRole('cell').map((td) => td.textContent)
    expect(cells).toEqual(['QQ777', '지어낸 처방', '0건', '0명', '0건', '–', '–', '–', '–'])
  })

  it('AC-10014.1: 보기만(관리자 보는 중 · 미리 보기)이면 고르기 · 빼기 단추가 없다', async () => {
    draw('c43', { readOnly: true })
    await screen.findByRole('table')
    expect(screen.queryByRole('button', { name: '+ 처방 고르기' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'DS060 빼기' })).toBeNull()
    expect(screen.getAllByText('DS060').length).toBeGreaterThan(0)
  })

  it('AC-10014.1: 읽지 못하면 [다시 읽기]가 보이고 누르면 다시 읽는다', async () => {
    vi.mocked(readRxPicks).mockRejectedValueOnce(new Error('가짜 실패'))
    draw('c43')
    fireEvent.click(await screen.findByRole('button', { name: '다시 읽기' }))
    expect(await screen.findByRole('table')).toBeTruthy()
    expect(readRxPicks).toHaveBeenCalledTimes(2)
  })

  it('AC-10014.1 · AC-10034.3: 보고(종이)에서는 저장을 읽지 않고 많은 차례 표(fallback)를 그린다', () => {
    draw('c43', { mode: 'report' })
    expect(readRxPicks).not.toHaveBeenCalled()
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '지난 30일보다'])
    expect(within(table).getAllByRole('row')[1]!.textContent).toContain('PT01')
  })
})

describe('AC-18119.5 43 의사랑: 날마다 처방을 모르면', () => {
  it('AC-18119.5: 날 줄 문맥이 있어도 0건짜리 그래프 · [표 복사] · 같은 처방 재방문을 그리지 않고, 묶음에 없는 처방 줄은 – 다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([
      { code: 'DS060', name: '도수치료 60분' },
      { code: 'QQ777', name: '묶음에 없는 처방' },
    ])
    draw('c43', { data: { ...(customOf('c43').data as C43Data), groupedOnly: true }, days: daysOf() })
    const table = await screen.findByRole('table')
    const cells = within(within(table).getAllByRole('row')[2]!).getAllByRole('cell').map((td) => td.textContent)
    expect(cells).toEqual(['QQ777', '묶음에 없는 처방', '–', '–', '–', '–', '–', '–'])
    expect(screen.queryByRole('button', { name: /그래프$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: '표 복사' })).toBeNull()
    expect(screen.getAllByRole('table')).toHaveLength(1)
  })
})

describe('AC-10014.5 48 부위 줄 · 기타 [펼치기]', () => {
  it('AC-10014.5: 부위 줄마다 이름 · 환자 · 매출 글을 그린다(환자 많은 차례, 기타는 끝)', () => {
    draw('c48')
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '')
    expect(items[0]).toContain('허리')
    expect(items[0]).toContain('412명 · 3,502만원')
    expect(items.at(-1)).toContain('기타')
  })

  it('AC-10014.5: 기타 [펼치기]를 누르면 코드 · N명과 그 밖 한 줄이 보이고 [접기]로 닫는다', () => {
    draw('c48')
    expect(screen.queryByText('M7966')).toBeNull()
    const open = screen.getByRole('button', { name: '펼치기' })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(open)
    const code = screen.getByText('M7966')
    expect(code.className).toContain('font-mono')
    expect(screen.getByText('12명')).toBeTruthy()
    expect(screen.getByText('R51')).toBeTruthy()
    expect(screen.getByText('그 밖 4개 코드')).toBeTruthy()
    expect(screen.getByText('9명')).toBeTruthy()
    const close = screen.getByRole('button', { name: '접기' })
    expect(close.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(close)
    expect(screen.queryByText('M7966')).toBeNull()
  })

  it('AC-10014.5: 기타에 든 코드가 없으면 [펼치기]가 없고, 보고(종이)에서도 없다', () => {
    const data = customOf('c48').data as { other: unknown[] }
    draw('c48', { data: { ...data, other: [] } })
    expect(screen.queryByRole('button', { name: '펼치기' })).toBeNull()
    cleanup()
    draw('c48', { mode: 'report' })
    expect(screen.queryByRole('button', { name: '펼치기' })).toBeNull()
  })
})

describe('AC-17501.1 숫자 칸 머리 글은 숫자와 같은 쪽', () => {
  const classesOf = (table: HTMLElement) =>
    within(table)
      .getAllByRole('columnheader')
      .map((th) => th.className.split(' '))
  function expectAligned(table: HTMLElement) {
    const heads = classesOf(table)
    expect(heads).toHaveLength(8)
    // 글 칸(코드 · 이름)은 왼쪽, 숫자 칸(건수 · 신환 · 재진 · 신환율 · 재진율 · ○○보다)은 오른쪽 — 아래 숫자 칸(tdNum)과 같은 쪽
    heads.forEach((names, i) => {
      if (i < 2) {
        expect(names, `머리 ${i}`).toContain('text-left')
        expect(names, `머리 ${i}`).not.toContain('text-right')
      } else {
        expect(names, `머리 ${i}`).toContain('text-right')
        expect(names, `머리 ${i}`).not.toContain('text-left')
      }
    })
    const cells = within(table).getAllByRole('row')[1]!.querySelectorAll('td')
    cells.forEach((td, i) => expect(td.className.split(' ').includes('text-right'), `칸 ${i}`).toBe(i >= 2))
  }

  it('AC-17501.1: 고른 처방 표의 숫자 칸 머리 글은 오른쪽 정렬이다', async () => {
    draw('c43')
    expectAligned(await screen.findByRole('table'))
  })

  it('AC-17501.1: 보고(종이) fallback 표도 같다', () => {
    draw('c43', { mode: 'report' })
    expectAligned(screen.getByRole('table'))
  })
})

// ── stats-restore REQ-17702: 43 처방 골라 보기 나머지(합계 줄 · 아래 글 · 날 줄 문맥이 있을 때 그래프 · 같은 처방 재방문 · 받은 횟수 · 찾기 목록 · [표 복사]) ──

const TWO = [
  { code: 'DS060', name: '도수치료 60분' },
  { code: 'IJ201', name: '관절강 주사' },
]
const MEANING = '신환율 = 신환 ÷ 건수 · 재진율 = 재진 ÷ 건수'
const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1)
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell').map((td) => td.textContent)
const graphButton = (name: string) => screen.getByRole('button', { name: `${name} 그래프` })
const legendOf = (panel: HTMLElement) => within(panel).getAllByRole('listitem').map((li) => li.textContent)
const clipboardOriginal = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
function fakeClipboard(fail = false) {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {
    if (fail) throw new Error('가짜 막힘')
  })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  return writeText
}
afterEach(() => {
  if (clipboardOriginal === undefined) Reflect.deleteProperty(navigator, 'clipboard')
  else Object.defineProperty(navigator, 'clipboard', clipboardOriginal)
})

describe('AC-17702.2 합계 줄 · 아래 글', () => {
  it('AC-17702.2: 둘 이상 고르면 맨 아래 합계 줄(합계 · {n}가지 · 합 · 다시 센 비율 · 합의 증감)이 있고 표 아래 글이 있다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue(TWO)
    draw('c43')
    const table = await screen.findByRole('table')
    const rows = bodyRows(table)
    expect(rows).toHaveLength(3)
    const data = customOf('c43').data as C43Data
    const picked = TWO.map((pick) => data.rows.find((row) => row.code === pick.code)!)
    const total = c43Total(data.head, picked)!
    expect(cellsOf(rows[2]!)).toEqual(total.map((cell) => cell ?? '–'))
    expect(cellsOf(rows[2]!).slice(0, 2)).toEqual(['합계', '2가지'])
    expect(screen.getByText(MEANING)).toBeTruthy()
  })

  it('AC-17702.2: 하나만 고르면 합계 줄이 없고 아래 글은 있다', async () => {
    draw('c43')
    const table = await screen.findByRole('table')
    expect(bodyRows(table)).toHaveLength(1)
    expect(within(table).queryByText('합계')).toBeNull()
    expect(screen.getByText(MEANING)).toBeTruthy()
  })
})

describe('AC-17702.3 날 줄 문맥이 있으면 줄 ▸ → 그 처방 그래프', () => {
  it('AC-17702.3: 줄 끝 ▸를 누르면 그 줄 아래 그래프(제목 · [건수만] · [신환·재진 나눠 보기] · 범례 · 회색 막대 글 · [자세히])가 열리고 다시 누르면 닫힌다', async () => {
    draw('c43', { days: daysOf('day') })
    await screen.findByRole('table')
    const button = graphButton('도수치료 60분')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.textContent).toBe('▸')
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.textContent).toBe('▾')
    expect(screen.getByText('도수치료 60분 · 일별 건수')).toBeTruthy()
    const shape = screen.getByRole('group', { name: '그래프 모양' })
    expect(within(shape).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['건수만', 'true'],
      ['신환·재진 나눠 보기', 'false'],
    ])
    const panel = () => screen.getByText('도수치료 60분 · 일별 건수').closest('td')!
    expect(legendOf(panel())).toEqual(['건수', '비교 기간'])
    expect(within(panel()).getByText('회색 막대는 10월 같은 차례 날이에요. 막대가 없는 날은 쉰 날이에요.')).toBeTruthy()
    fireEvent.click(within(shape).getByRole('button', { name: '신환·재진 나눠 보기' }))
    expect(legendOf(panel())).toEqual(['신환', '재진', '비교 기간'])
    fireEvent.click(screen.getByRole('button', { name: /자세히/ }))
    expect(screen.getByRole('button', { name: /접기/ })).toBeTruthy()
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('도수치료 60분 · 일별 건수')).toBeNull()
  })

  it('AC-17702.3: 줄을 눌러도 열리고, 한 번에 한 줄만 열린다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue(TWO)
    draw('c43', { days: daysOf('day') })
    const table = await screen.findByRole('table')
    fireEvent.click(within(table).getByText('도수치료 60분'))
    expect(screen.getByText('도수치료 60분 · 일별 건수')).toBeTruthy()
    fireEvent.click(graphButton('관절강 주사'))
    expect(screen.queryByText('도수치료 60분 · 일별 건수')).toBeNull()
    expect(screen.getByText('관절강 주사 · 일별 건수')).toBeTruthy()
    expect(graphButton('도수치료 60분').getAttribute('aria-expanded')).toBe('false')
  })

  it('AC-17702.3: 그래프 칸이 주별이면 제목 · 회색 막대 글이 주이고, 기간 처음 · 끝에 걸친 주가 있으면 일부 기간 범례가 있다', async () => {
    draw('c43', { days: daysOf('week') })
    await screen.findByRole('table')
    fireEvent.click(graphButton('도수치료 60분'))
    expect(screen.getByText('도수치료 60분 · 주별 건수')).toBeTruthy()
    expect(screen.getByText('회색 막대는 10월 같은 차례 주예요.')).toBeTruthy()
    expect(legendOf(screen.getByText('도수치료 60분 · 주별 건수').closest('td')!)).toEqual(['건수', '비교 기간', '일부 기간'])
  })

  it('AC-17702.3: 그래프 칸이 월별이면 달이다', async () => {
    draw('c43', { days: daysOf('month') })
    await screen.findByRole('table')
    fireEvent.click(graphButton('도수치료 60분'))
    expect(screen.getByText('도수치료 60분 · 달별 건수')).toBeTruthy()
    expect(screen.getByText('회색 막대는 10월 같은 차례 달이에요.')).toBeTruthy()
  })
})

describe('AC-17702.4 · AC-17702.5 같은 처방 재방문 · 신환이 그 처방을 받은 횟수', () => {
  it('AC-17702.4: 날 줄 문맥이 있고 하나 이상 고르면 같은 처방 재방문 칸(설명 · 시작하고 [7일 안](처음) · [14일 안] · [30일 안])이 있다', async () => {
    draw('c43', { days: daysOf() })
    await screen.findByRole('table')
    const again = screen.getByRole('region', { name: '같은 처방 재방문' })
    expect(within(again).getByText('고른 처방을 시작한 환자가 같은 처방을 다시 받으러 왔는지 봐요')).toBeTruthy()
    expect(within(again).getByText('시작하고')).toBeTruthy()
    const wins = within(within(again).getByRole('group')).getAllByRole('button')
    expect(wins.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['7일 안', 'true'],
      ['14일 안', 'false'],
      ['30일 안', 'false'],
    ])
    fireEvent.click(wins[1]!)
    expect(within(again).getByRole('button', { name: '14일 안' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-17702.5: 그 아래 신환이 그 처방을 받은 횟수 칸(설명 · 고른 처방 단추)이 있다', async () => {
    draw('c43', { days: daysOf() })
    await screen.findByRole('table')
    const once = screen.getByRole('region', { name: '신환이 그 처방을 받은 횟수' })
    expect(within(once).getByText('첫 내원일에 이 처방을 받은 신환이, 그 날을 비트에서 불러온 때까지 이 처방을 몇 날 받았는지 달마다 봐요')).toBeTruthy()
    const again = screen.getByRole('region', { name: '같은 처방 재방문' })
    expect(again.compareDocumentPosition(once) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-17702.4: 고른 처방이 없으면 두 칸이 없다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue([])
    draw('c43', { days: daysOf() })
    await screen.findByText('처방을 고르면 건수 · 신환 · 재진을 견줘요')
    expect(screen.queryByRole('region', { name: '같은 처방 재방문' })).toBeNull()
    expect(screen.queryByRole('region', { name: '신환이 그 처방을 받은 횟수' })).toBeNull()
  })
})

describe('AC-17702.6 찾기는 최근 처방 목록에서도', () => {
  const OLD: DayPayload = { ...rxDays('2026-06-02', '2026-06-02')[0]!, rx: [{ code: 'QX500', name: '지어낸 옛 처방', patients: 2, newPatients: 0, returning: 2, type: '' }] }

  it('AC-17702.6: 찾기 칸을 열면 저장된 날 줄의 처방 목록을 읽고(읽는 중 글), 이 기간에 없는 처방도 찾아 고르면 0건 줄이다', async () => {
    let finish: (value: Read) => void = () => {}
    vi.mocked(readDays).mockImplementation(() => new Promise<Read>((resolve) => (finish = resolve)))
    draw('c43', { days: daysOf() })
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '+ 처방 고르기' }))
    await waitFor(() => expect(readDays).toHaveBeenCalledTimes(1))
    expect(screen.getByText('고른 처방을 읽는 중이에요')).toBeTruthy()
    await act(async () => finish(read([OLD])))
    expect(screen.queryByText('고른 처방을 읽는 중이에요')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: '처방 찾기' }), { target: { value: 'qx5' } })
    fireEvent.click(screen.getByRole('button', { name: /QX500 지어낸 옛 처방/ }))
    await waitFor(() => expect(addRxPick).toHaveBeenCalledWith({ code: 'QX500', name: '지어낸 옛 처방' }))
    const row = bodyRows(screen.getByRole('table')).find((tr) => tr.textContent?.includes('QX500'))!
    expect(cellsOf(row).slice(0, 5)).toEqual(['QX500', '지어낸 옛 처방', '0건', '0명', '0건'])
  })

  it('AC-17702.6: 날 줄 문맥이 없으면 이 기간 표 줄에서만 찾고 더 읽지 않는다', async () => {
    draw('c43')
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '+ 처방 고르기' }))
    fireEvent.change(screen.getByRole('searchbox', { name: '처방 찾기' }), { target: { value: 'qx5' } })
    expect(screen.queryByRole('button', { name: /QX500/ })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: '처방 찾기' }), { target: { value: 'ij2' } })
    expect(screen.getByRole('button', { name: /IJ201 관절강 주사/ })).toBeTruthy()
    expect(readDays).not.toHaveBeenCalled()
  })
})

describe('AC-17702.7 [표 복사]', () => {
  it('AC-17702.7: 날 줄 문맥이 있으면 표 아래 [표 복사]가 고른 처방 표 글(rxPickCopyText)을 복사하고 알림을 보인다', async () => {
    vi.mocked(readRxPicks).mockResolvedValue(TWO)
    const writeText = fakeClipboard()
    draw('c43', { days: daysOf() })
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '표 복사' }))
    const rows = rxPickRows(INPUT, TWO)
    const text = rxPickCopyText({ hospitalName: HOSPITAL, periodName: MONTH.name, range: MONTH, rows, total: rxPickTotal(rows) })
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(text))
    expect(text.startsWith(`${HOSPITAL} 처방 골라 보기`)).toBe(true)
    expect(await screen.findByText('복사했어요. 엑셀이나 메모에 붙여 넣을 수 있어요.')).toBeTruthy()
  })

  it('AC-17702.7: 복사가 안 되면 직접 복사 안내를 보인다', async () => {
    fakeClipboard(true)
    draw('c43', { days: daysOf() })
    await screen.findByRole('table')
    fireEvent.click(screen.getByRole('button', { name: '표 복사' }))
    expect(await screen.findByText('복사하지 못했어요. 표를 길게 눌러 직접 복사해 주세요.')).toBeTruthy()
  })
})

describe('AC-17702.8 날 줄 문맥이 없거나 통계 탭이 아니면 표 · 합계 줄 · 아래 글만', () => {
  for (const [why, over] of [
    ['문맥 없음(의원 비교 · 컨설팅 · MediAi)', {}],
    ['보고 미리 보기(문맥이 있어도)', { mode: 'preview' as const, days: daysOf() }],
  ] as const) {
    it(`AC-17702.8: ${why} — ▸ · 그래프 · 같은 처방 재방문 · 받은 횟수 · [표 복사]가 없다`, async () => {
      vi.mocked(readRxPicks).mockResolvedValue(TWO)
      draw('c43', over)
      const table = await screen.findByRole('table')
      expect(within(table).getAllByRole('columnheader')).toHaveLength(8)
      expect(cellsOf(bodyRows(table).at(-1)!).slice(0, 2)).toEqual(['합계', '2가지'])
      expect(screen.getByText(MEANING)).toBeTruthy()
      expect(screen.queryByRole('button', { name: /그래프$/ })).toBeNull()
      expect(screen.queryByRole('region', { name: '같은 처방 재방문' })).toBeNull()
      expect(screen.queryByRole('region', { name: '신환이 그 처방을 받은 횟수' })).toBeNull()
      expect(screen.queryByRole('button', { name: '표 복사' })).toBeNull()
    })
  }
})

// ── stats-restore TASK-14: 표 · 합계 줄 · [표 복사]가 같은 날 줄로 센다(비교 기간에만 있던 처방 · 많은 차례 밖 처방) ──

describe('AC-17702.2 · AC-17702.6 · AC-17702.7 고른 처방 표와 표 복사가 같은 숫자', () => {
  /** 지어낸 처방 줄만 든 날 줄(건수 = 재진) */
  const lineDay = (day: string, lines: readonly [string, number][]): DayPayload => ({
    ...rxDays(day, day)[0]!,
    rx: lines.map(([code, count]) => ({ code, name: `지어낸 ${code}`, patients: count, newPatients: 0, returning: count, type: '' })),
  })
  /** 11월 한 달 보기(비교 10월) 부품 자료와 같은 날 줄의 문맥 */
  const shown = (days: DayPayload[]) => {
    const model = MODELS.c43!(rxData(rxSources({ period: RX_PERIOD_LAST, days })), ALL)
    if (model.kind !== 'ok' || model.viz?.kind !== 'custom') throw new Error('c43 특수 부품 아님')
    const input: StatsInput = { days, covered: [{ from: '2026-10-01', to: '2026-12-04' }], range: MONTH }
    return { data: model.viz.data, input, days: { input, hospitalName: HOSPITAL, revision: 0, grain: 'day' } satisfies DaysView }
  }

  it('AC-17702.2 · AC-17702.7: 비교 기간에만 있던 처방을 고르면 그 줄은 0건 줄이고, 합계 줄 증감은 비교 기간 건수까지 더해 표 복사 합계와 같은 방향이다', async () => {
    // 11월엔 QA100 10건, 10월엔 QA100 5건 · QB200 15건
    const picks = [
      { code: 'QA100', name: '가' },
      { code: 'QB200', name: '나' },
    ]
    vi.mocked(readRxPicks).mockResolvedValue(picks)
    const writeText = fakeClipboard()
    const { data, input, days } = shown([lineDay('2026-10-10', [['QA100', 5], ['QB200', 15]]), lineDay('2026-11-10', [['QA100', 10]])])
    draw('c43', { data, days })
    const rows = bodyRows(await screen.findByRole('table'))
    // 날 줄 문맥이 있으면 줄 끝에 그래프 칸(▸)이 하나 더 있다
    expect(cellsOf(rows[1]!).slice(0, 8)).toEqual(['QB200', '나', '0건', '0명', '0건', '–', '–', '–'])
    expect(cellsOf(rows[2]!).slice(0, 8)).toEqual(['합계', '2가지', '10건', '0명', '10건', '0.0%', '100.0%', '▼ −50.0%'])
    // 표 복사 합계(rxPickTotal)도 줄었다
    const total = rxPickTotal(rxPickRows(input, picks))!
    expect(total.comparable).toEqual({ current: 10, previous: 20 })
    fireEvent.click(screen.getByRole('button', { name: '표 복사' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const copied = writeText.mock.calls[0]![0].split('\n').find((line) => line.startsWith('\t합계\t'))!
    expect(copied.split('\t').slice(2, 5)).toEqual(['10', '20', expect.stringMatching(/^▼/)])
  })

  it('AC-17702.6: 많은 차례 201번째 처방을 골라도 표 건수가 실제 건수이고 표 복사와 같다', async () => {
    const codes = Array.from({ length: 201 }, (_, i): [string, number] => [`QZ${String(i).padStart(3, '0')}`, 201 - i])
    vi.mocked(readRxPicks).mockResolvedValue([{ code: 'QZ200', name: '지어낸 QZ200' }])
    const writeText = fakeClipboard()
    const { data, days } = shown([lineDay('2026-11-10', codes)])
    draw('c43', { data, days })
    const rows = bodyRows(await screen.findByRole('table'))
    expect(cellsOf(rows[0]!).slice(0, 5)).toEqual(['QZ200', '지어낸 QZ200', '1건', '0명', '1건'])
    fireEvent.click(screen.getByRole('button', { name: '표 복사' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const copied = writeText.mock.calls[0]![0].split('\n').find((line) => line.startsWith('QZ200\t'))!
    expect(copied.split('\t')[2]).toBe('1')
  })
})
