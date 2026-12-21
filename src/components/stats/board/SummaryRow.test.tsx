// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, BoardTabId, CardModel, Delta, ItemId } from '@/types/statsBoard'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { collectAll, type BoardData } from './collect'
import { opsData } from './fixtures/ops'
import { ptPeriod, ptSources } from './fixtures/patients'
import { PEOPLE_PERIODS, peopleSources } from './fixtures/people'
import { Q30 as RETENTION_Q30, retentionSources } from './fixtures/retention'
import { revenueSources } from './fixtures/revenue'
import { rxSources } from './fixtures/rx'
import { Q30, summarySources } from './fixtures/summary'
import { cardModel } from './models'
import { rxSummaryCell } from './models/rx'
import { boardPeriod } from './periods'
import { BOARD_TABS, SUMMARY_CELLS, cellName, itemById } from './registry'
import type { RenderValue } from './StatsBoard'
import { SummaryRow, pickValue } from './SummaryRow'

// 탭 위 4칸(spec stats-board AC-10002.7, 시안 notes.md '탭마다 위 4칸' · registry SUMMARY_CELLS, 칸 이름은 design.md §19 쉬운 말).
// 원장님 탭은 카드 50의 doc1~doc4이고 그 병원 원장님 수보다 뒤 차례 칸은 그리지 않는다(AC-10032.2).
// 숫자는 그 칸 카드 모델(cardModel)에서 다시 읽는다 — pick 'num'이면 모델 num, 아니면 모델이 내놓는 stat4 칸(이름 또는 docN·grpN 차례 이름).
// 큰 숫자 · 변화 글 모양은 카드 틀(TASK-6 format · Delta)이 renderValue로 준다. 모델은 가짜로 바꾼다(탭 모델은 Phase 2 다른 TASK)

vi.mock('./models', () => ({ cardModel: vi.fn() }))
const model = vi.mocked(cardModel)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const EMPTY_TABLE = { head: [], rows: [], lefts: [] }
const NOT_READY: CardModel = { kind: 'empty', note: { title: '', text: '준비 중' } }
const ok = (over: Partial<Extract<CardModel, { kind: 'ok' }>>): CardModel => ({
  kind: 'ok',
  num: null,
  phrase: null,
  delta: null,
  viz: null,
  alt: null,
  compare: null,
  table: EMPTY_TABLE,
  tags: [],
  ...over,
})
const won = (abs: number): Delta => ({ abs, pct: 5.1, unit: '원', rate: false, better: 'up' })

const DATA: BoardData = {
  period: boardPeriod({ key: 'q30d' }, { today: '2026-12-05', savedAt: null }),
  clinic: {
    name: '샘플정형외과의원',
    doctors: [
      { code: 'D1', name: '원장 A' },
      { code: 'D2', name: '원장 B' },
    ],
    groups: [
      { key: 'tPT', name: '물리치료', codes: ['PT101'] },
      { key: 'tDS', name: '도수치료', codes: ['DS060'] },
      { key: 'tIJ', name: '주사', codes: ['IJ201'] },
    ],
  },
  slices: {} as BoardData['slices'],
  notes: { helperOld: false, uisarang: false },
}

// 탭마다 그 탭 시험 자료(fixtures, 지어낸 숫자)를 collectAll로 모아 일곱 탭 slice를 한 판에 합친다(통계 판 확인 하네스와 같은 길).
// 처방 묶음 · 원장님은 보는 탭 시험 자료 것(처방별 줄 열쇠가 그 자료 묶음 열쇠라서), 기간은 최근 30일(11/5–12/4)
let fixtureCache: Record<BoardTabId, BoardData> | null = null
function fixtureData(tab: BoardTabId): BoardData {
  fixtureCache ??= {
    summary: collectAll(summarySources(Q30)),
    revenue: collectAll(revenueSources('q30d')),
    patients: collectAll(ptSources(ptPeriod('q30d'))),
    retention: collectAll(retentionSources(RETENTION_Q30)),
    rx: collectAll(rxSources()),
    people: collectAll(peopleSources(PEOPLE_PERIODS.q30d)),
    ops: opsData(),
  }
  const by = fixtureCache
  const slices = Object.fromEntries(BOARD_TABS.map((one) => [one.id, by[one.id].slices[one.id]])) as BoardData['slices']
  return { period: Q30, clinic: { ...by[tab].clinic, name: '샘플정형외과의원' }, slices, notes: { helperOld: false, uisarang: false } }
}

const renderValue: RenderValue = (value, place) => (
  <b data-place={place}>
    {value.num === null ? value.phrase : `${value.num.value}${value.num.unit}`}
    {value.delta === null ? '' : ` Δ${value.delta.abs}`}
  </b>
)

function useModels(map: Partial<Record<ItemId, CardModel | ((ctx: BoardCtx) => CardModel)>>) {
  model.mockImplementation((item, _data, ctx) => {
    const one = map[item.id]
    if (one === undefined) return NOT_READY
    return typeof one === 'function' ? one(ctx) : one
  })
}

function draw(tab: BoardTabId, over: { ctx?: BoardCtx; data?: BoardData } = {}) {
  const onJump = vi.fn()
  render(<SummaryRow tab={tab} data={over.data ?? DATA} ctx={over.ctx ?? ALL} renderValue={renderValue} onJump={onJump} />)
  const cells = screen.getAllByRole('button')
  return { onJump, cells, texts: cells.map((cell) => cell.textContent) }
}

// 중괄호: beforeEach가 함수를 돌려주면 vitest가 끝날 때 부르는 정리 함수로 본다
beforeEach(() => {
  model.mockReset()
})
afterEach(cleanup)

describe('AC-10002.7 탭 위 4칸', () => {
  it('AC-10002.7: 칸마다 이름 · 큰 숫자 · 변화이고 숫자는 그 칸 카드 모델 값(num · stat4 칸 · 카드 안 탭의 stat4 칸)이다', () => {
    useModels({
      c1: ok({
        num: { value: 123400000, unit: '원', digits: 0 },
        delta: won(1000),
        viz: { kind: 'stat4', cells: [{ label: '하루 평균', num: { value: 4750000, unit: '원', digits: 0 }, delta: won(200) }] },
      }),
      c5: ok({ num: { value: 49940, unit: '원', digits: 0 }, delta: won(3442) }),
      c3: ok({
        viz: {
          kind: 'tabs',
          tabs: [
            { name: '금액', viz: { kind: 'donut', parts: [] } },
            {
              name: '몫',
              viz: { kind: 'stat4', cells: [{ label: '비급여', num: { value: 38.2, unit: '%', digits: 1 }, delta: { abs: 1.4, pct: null, unit: '%', rate: true, better: 'up' } }] },
            },
          ],
        },
      }),
    })
    const { texts } = draw('revenue')
    expect(screen.getByRole('group', { name: '매출 위 4칸' })).toBeTruthy()
    expect(texts).toEqual(['총매출123400000원 Δ1000', '하루 평균 매출4750000원 Δ200', '한 번 평균 진료비49940원 Δ3442', '매출 중 비급여38.2% Δ1.4'])
    // 같은 카드(c1)는 모델을 한 번만 셈한다
    expect(model.mock.calls.filter(([item]) => item.id === 'c1')).toHaveLength(1)
    expect(model).toHaveBeenCalledWith(itemById('c5'), DATA, ALL)
  })

  it('AC-10002.7: 한 줄 글(phrase)만 있는 모델은 그 글이고, 모델이 빈 자리이거나 칸이 없으면 –다', () => {
    useModels({ c19: ok({ phrase: '자료가 모자라요' }), c18: ok({ num: { value: 263, unit: '명', digits: 0 } }) })
    const { texts } = draw('patients')
    expect(texts).toEqual(['신환263명', '다녀간 환자–', '내원자료가 모자라요', '90일초진–'])
  })

  it('AC-10002.7: 원장님 · 묶음 · 달 이름 칸은 그 병원 이름으로 채우고 그 이름(또는 docN) stat4 칸 값을 쓴다', () => {
    const cell = (label: string, value: number) => ({ label, num: { value, unit: '원' as const, digits: 0 as const }, delta: null })
    useModels({
      c50: ok({ viz: { kind: 'stat4', cells: [cell('원장 A', 78100000), cell('doc2', 45300000)] } }),
      c45: ok({ viz: { kind: 'stat4', cells: [cell('물리치료', 1670), cell('도수치료', 412)] } }),
    })
    expect(draw('people').texts).toEqual(['원장 A 매출78100000원', '원장 B 매출45300000원'])
    cleanup()
    expect(draw('retention').texts.map((text) => text?.replace(/–$/, ''))).toEqual(['30일 안에 다시 온 신환', '다니는 환자', '끊긴 환자 (11월)', '한 번만 온 신환'])
  })

  it('AC-10002.7: 처방 거르기로 흐린 카드는 처방 전체 값을 흐리게 보이고 그 까닭을 단다', () => {
    const pick: BoardCtx = { ...ALL, rx: { kind: 'group', key: 'tDS' } }
    useModels({
      c1: (ctx) => ok({ num: { value: ctx.rx.kind === 'all' ? 100 : 40, unit: '원', digits: 0 } }),
      c3: (ctx) =>
        ctx.rx.kind === 'all'
          ? ok({ viz: { kind: 'stat4', cells: [{ label: '비급여', num: { value: 38.2, unit: '%', digits: 1 }, delta: null }] } })
          : { kind: 'dim', why: 'rx' },
    })
    const { cells, texts } = draw('revenue', { ctx: pick })
    expect(texts[0]).toBe('총매출40원')
    expect(texts[3]).toBe('매출 중 비급여38.2%')
    expect(cells[3]!.getAttribute('title')).toBe('처방별로 나눌 수 없는 항목')
    expect(cells[3]!.className).toContain('opacity-40')
    expect(cells[0]!.getAttribute('title')).toBeNull()
  })

  it('AC-10002.7: 칸을 누르면 그 카드로 간다(onJump(항목 id))', () => {
    useModels({})
    const { cells, onJump } = draw('summary')
    fireEvent.click(cells[0]!)
    expect(onJump).toHaveBeenCalledWith('c19')
    fireEvent.click(within(screen.getByRole('group', { name: '요약 위 4칸' })).getAllByRole('button')[3]!)
    expect(onJump).toHaveBeenLastCalledWith('c5')
  })

  it('AC-10002.7: 진료·처방 탭 위 4칸은 rxSummaryCell 값이다(치료 받은 내원 = 46 마지막 다 찬 달 몫 · 묶음 칸 = 45 그 차례 묶음 건수)', async () => {
    const real = await vi.importActual<typeof import('./models')>('./models')
    model.mockImplementation(real.cardModel)
    const data = fixtureData('rx')
    const { cells } = draw('rx', { data })
    const want = ['치료 받은 내원', 'grp1', 'grp2', 'grp3'].map((pick) => rxSummaryCell(data, ALL, pick))
    expect(want.every((one) => one !== null)).toBe(true)
    expect(cells.map((cell) => cell.querySelector('b')?.textContent)).toEqual(want.map((one) => `${one!.num.value}${one!.num.unit}${one!.delta === null ? '' : ` Δ${one!.delta.abs}`}`))
    const month = `${Number(addMonths(monthOf(data.period.today), -1).slice(5, 7))}월`
    expect(cells.map((cell) => cell.firstElementChild?.textContent)).toEqual([
      `치료 받은 내원 비율 (${month})`,
      ...data.clinic.groups.slice(0, 3).map((group) => `${group.name} 처방 건수`),
    ])
  })

  it('AC-10002.7: 진료·처방 탭에서 처방을 골라 흐린 칸(46)은 처방 전체 값을 흐리게 보인다', async () => {
    const real = await vi.importActual<typeof import('./models')>('./models')
    model.mockImplementation(real.cardModel)
    const data = fixtureData('rx')
    const pick: BoardCtx = { ...ALL, rx: { kind: 'group', key: data.clinic.groups[1]!.key } }
    const { cells } = draw('rx', { data, ctx: pick })
    const whole = rxSummaryCell(data, ALL, '치료 받은 내원')!
    expect(cells[0]!.querySelector('b')?.textContent).toBe(`${whole.num.value}%${whole.delta === null ? '' : ` Δ${whole.delta.abs}`}`)
    expect(cells[0]!.className).toContain('opacity-40')
  })

  it('AC-10002.7: 시험 자료(탭마다 fixtures)를 합친 판에서 일곱 탭 위 4칸 어디에도 – 가 없다', async () => {
    const real = await vi.importActual<typeof import('./models')>('./models')
    model.mockImplementation(real.cardModel)
    const empty: string[] = []
    for (const tab of BOARD_TABS) {
      const { cells } = draw(tab.id, { data: fixtureData(tab.id) })
      cells.forEach((cell) => {
        if (cell.querySelector('b') === null) empty.push(`${tab.name} · ${cell.firstElementChild?.textContent}`)
      })
      cleanup()
    }
    expect(empty).toEqual([])
  })

  it('AC-10002.7: pickValue — num · stat4 이름 · 차례 이름 · 없음', () => {
    const m = ok({ num: { value: 7, unit: '건', digits: 0 }, delta: null, alt: { kind: 'stat4', cells: [{ label: 'x', num: { value: 3, unit: '건', digits: 0 }, delta: null }] } })
    expect(pickValue(m, 'num', null)).toEqual({ num: { value: 7, unit: '건', digits: 0 }, phrase: null, delta: null })
    expect(pickValue(m, 'x', null)?.num?.value).toBe(3)
    expect(pickValue(m, 'grp1', 'x')?.num?.value).toBe(3)
    expect(pickValue(m, 'y', null)).toBeNull()
    expect(pickValue(NOT_READY, 'num', null)).toBeNull()
  })
})

describe('AC-10032.2 원장님 탭 위 칸: 원장님 수만큼', () => {
  const won4 = (label: string, value: number) => ({ label, num: { value, unit: '원' as const, digits: 0 as const }, delta: null })
  const DOCTORS = [
    { code: 'D1', name: '원장 A' },
    { code: 'D2', name: '원장 B' },
    { code: 'D3', name: '원장 C' },
    { code: 'D4', name: '원장 D' },
    { code: 'D5', name: '원장 E' },
  ]
  const withDoctors = (n: number): BoardData => ({ ...DATA, clinic: { ...DATA.clinic, doctors: DOCTORS.slice(0, n) } })
  const row = () => screen.getByRole('group')

  beforeEach(() => {
    useModels({
      c50: ok({ viz: { kind: 'stat4', cells: [won4('원장 A', 400), won4('원장 B', 300), won4('원장 C', 200), won4('원장 D', 100)] } }),
      c19: ok({ num: { value: 10, unit: '건', digits: 0 } }),
    })
  })

  it('AC-10032.2 · AC-10052.4: 위 칸은 카드 50의 {doc1} 매출 ~ {doc4} 매출이고 원장님이 넷이면 네 칸 모두 그린다', () => {
    expect(SUMMARY_CELLS.people.map((cell) => [cell.item, cell.pick])).toEqual([
      ['c50', 'doc1'],
      ['c50', 'doc2'],
      ['c50', 'doc3'],
      ['c50', 'doc4'],
    ])
    expect(draw('people', { data: withDoctors(4) }).texts).toEqual(['원장 A 매출400원', '원장 B 매출300원', '원장 C 매출200원', '원장 D 매출100원'])
    expect(row().className).toContain('grid-cols-4')
  })

  it('AC-10052.3: 원장님이 다섯이면 매출 큰 세 분 {이름} 매출 + 그 밖 2분 매출(나머지 매출 칸 합)이다', () => {
    expect(draw('people', { data: withDoctors(5) }).texts).toEqual(['원장 A 매출400원', '원장 B 매출300원', '원장 C 매출200원', '그 밖 2분 매출100만원'])
    expect(row().className).toContain('grid-cols-4')
  })

  it('AC-10037.7: 화면 읽기 이름은 {탭} 위 {보이는 칸 수}칸이다(원장님 둘이면 위 2칸)', () => {
    draw('people', { data: withDoctors(2) })
    expect(row().getAttribute('aria-label')).toBe('원장님 위 2칸')
    cleanup()
    draw('people', { data: withDoctors(5) })
    expect(row().getAttribute('aria-label')).toBe('원장님 위 4칸')
  })

  it('AC-10032.2: 원장님 수보다 뒤 차례 칸은 그리지 않고 남은 칸이 줄을 나눈다(셋 · 둘 · 하나)', () => {
    const names = (n: number) => SUMMARY_CELLS.people.slice(0, n).map((cell) => cellName(cell, { doctors: DOCTORS.slice(0, n).map((one) => one.name), groups: [], month: '' }))
    for (const n of [3, 2, 1]) {
      const { cells } = draw('people', { data: withDoctors(n) })
      expect(cells.map((cell) => cell.firstElementChild?.textContent), `원장님 ${n}분`).toEqual(names(n))
      expect(row().className).toContain(`grid-cols-${n}`)
      expect(row().className).not.toContain('grid-cols-4')
      cleanup()
    }
  })

  it('AC-10032.2: 원장님 목록이 비어도 적어도 한 칸(원장님 1 매출)은 그린다', () => {
    const { texts } = draw('people', { data: withDoctors(0) })
    expect(texts).toEqual(['원장님 1 매출–'])
    expect(row().className).toContain('grid-cols-1')
  })

  it('AC-10032.2: 다른 탭 위 칸은 원장님 수와 상관없이 그대로 4칸이다', () => {
    for (const tab of BOARD_TABS.filter((one) => one.id !== 'people')) {
      const { cells } = draw(tab.id, { data: withDoctors(1) })
      expect(cells, tab.name).toHaveLength(4)
      expect(row().className).toContain('grid-cols-4')
      cleanup()
    }
  })
})

// 원장님 체크 칸(spec stats-board AC-10044.4): 원장님 탭 위 칸 {doc1}~{doc4}는 뺀 이름을 지운 원장님 목록의 N번째이고 칸 수도 그 수까지다
describe('AC-10044.4 원장님 탭 위 칸: 뺀 원장님을 지운 목록', () => {
  const won4 = (label: string, value: number) => ({ label, num: { value, unit: '원' as const, digits: 0 as const }, delta: null })
  const FOUR = [
    { code: 'D1', name: '원장 A' },
    { code: 'D2', name: '원장 B' },
    { code: 'D3', name: '원장 C' },
    { code: 'D4', name: '원장 D' },
  ]
  const data: BoardData = { ...DATA, clinic: { ...DATA.clinic, doctors: FOUR } }
  const row = () => screen.getByRole('group')

  beforeEach(() => {
    useModels({ c50: ok({ viz: { kind: 'stat4', cells: [won4('원장 A', 400), won4('원장 C', 200), won4('원장 D', 100)] } }) })
  })

  it('AC-10044.4: 한 분을 빼면 칸 이름 · 값은 남은 원장님 차례이고 칸 수가 하나 준다', () => {
    const { texts } = draw('people', { data, ctx: { ...ALL, skip: ['원장 B'] } })
    expect(texts).toEqual(['원장 A 매출400원', '원장 C 매출200원', '원장 D 매출100원'])
    expect(row().className).toContain('grid-cols-3')
    expect(row().getAttribute('aria-label')).toBe('원장님 위 3칸')
  })

  it('AC-10044.4: 두 분을 빼면 두 칸, skip이 빈 목록이면 지금처럼 네 칸이다', () => {
    expect(draw('people', { data, ctx: { ...ALL, skip: ['원장 A', '원장 B'] } }).texts).toEqual(['원장 C 매출200원', '원장 D 매출100원'])
    cleanup()
    const all = draw('people', { data, ctx: { ...ALL, skip: [] } }).texts
    expect(all).toHaveLength(4)
    expect(all[1]).toBe('원장 B 매출–')
  })

  it('AC-10044.4: 목록에 없는 이름의 skip은 칸에 아무 영향이 없고 다른 탭 위 칸은 그대로 4칸이다', () => {
    expect(draw('people', { data, ctx: { ...ALL, skip: ['원장 Z'] } }).texts).toHaveLength(4)
    cleanup()
    const { cells } = draw('revenue', { data, ctx: { ...ALL, skip: ['원장 A', '원장 B', '원장 C'] } })
    expect(cells).toHaveLength(4)
  })
})

// 원장님 다섯 분부터 위 칸(spec stats-board AC-10052.3 · AC-10052.4, design.md §32 '화면', 시안 board-many-doctors 정한 것 12):
// 보이는 원장님(병원 원장님 − 체크로 뺀 분 − 진료의 미지정)이 다섯 이상이면 카드 50 원장님 매출 칸 가운데 큰 세 분 + 그 밖 {k}분 매출(합 · 변화 합)
describe('AC-10052.3 원장님 다섯 분부터 위 칸: 큰 세 분 + 그 밖', () => {
  // 지어낸 원장님 이름(시안 board-many-doctors와 같은 지어낸 이름)
  const TEN = ['김하늘', '이바다', '박구름', '최노을', '정새벽', '한아침', '윤바람', '서이슬', '조달빛', '황보다온누리']
  const doctorsOf = (names: readonly string[]) => names.map((name, i) => ({ code: `D${i + 1}`, name }))
  const withNames = (names: readonly string[]): BoardData => ({ ...DATA, clinic: { ...DATA.clinic, doctors: doctorsOf(names) } })
  const manDelta = (abs: number): Delta => ({ abs, pct: 1, unit: '만원', rate: false, better: 'up' })
  /** 원장님 매출 칸(만원). abs null = 변화 없음 */
  const cell = (label: string, value: number, abs: number | null) => ({ label, num: { value, unit: '만원' as const, digits: 0 as const }, delta: abs === null ? null : manDelta(abs) })
  const row = () => screen.getByRole('group')

  function drawTop(data: BoardData, ctx: BoardCtx = ALL) {
    const onJump = vi.fn()
    const seen = vi.fn<RenderValue>(renderValue)
    render(<SummaryRow tab="people" data={data} ctx={ctx} renderValue={seen} onJump={onJump} />)
    const cells = screen.getAllByRole('button')
    return {
      onJump,
      cells,
      names: cells.map((one) => one.firstElementChild?.textContent),
      texts: cells.map((one) => one.textContent),
      values: seen.mock.calls.map(([value]) => value),
    }
  }

  it('AC-10052.3: 다섯 분 — 값 큰 차례(같으면 병원 원장님 차례) 세 칸 + 그 밖 2분 매출 = 나머지 값 합 · 변화 합 · 비율(0 쪽 버림)', () => {
    useModels({
      c50: ok({ alt: { kind: 'stat4', cells: [cell('김하늘', 300, 30), cell('이바다', 500, 50), cell('박구름', 100, -15), cell('최노을', 500, 0), cell('정새벽', 200, -20)] } }),
    })
    const { names, texts, values } = drawTop(withNames(TEN.slice(0, 5)))
    expect(names).toEqual(['이바다 매출', '최노을 매출', '김하늘 매출', '그 밖 2분 매출'])
    expect(texts).toEqual(['이바다 매출500만원 Δ50', '최노을 매출500만원 Δ0', '김하늘 매출300만원 Δ30', '그 밖 2분 매출300만원 Δ-35'])
    // 앞 기간 합 = (200 + 20) + (100 + 15) = 335, 비율 = −35 ÷ 335 × 100 = −10.447… → −10.4(0 쪽 버림)
    expect(values[3]).toEqual({ num: { value: 300, unit: '만원', digits: 0 }, phrase: null, delta: { abs: -35, pct: -10.4, unit: '만원', rate: false, better: 'up' } })
    // 앞 세 칸은 카드 50 칸 값 · 변화 그대로
    expect(values[0]).toEqual({ num: { value: 500, unit: '만원', digits: 0 }, phrase: null, delta: manDelta(50) })
    expect(row().className).toContain('grid-cols-4')
    expect(row().getAttribute('aria-label')).toBe('원장님 위 4칸')
  })

  it('AC-10052.3: 열 분 — 큰 세 분 + 그 밖 7분 매출(일곱 분 값 합 · 변화 합 · 비율)', () => {
    useModels({ c50: ok({ viz: { kind: 'stat4', cells: TEN.map((name, i) => cell(name, (i + 1) * 100, 10)) } }) })
    const { names, values } = drawTop(withNames(TEN))
    expect(names).toEqual(['황보다온누리 매출', '조달빛 매출', '서이슬 매출', '그 밖 7분 매출'])
    // 나머지 일곱 = 100 ~ 700 → 합 2800, 변화 합 70, 앞 기간 합 2730 → 70 ÷ 2730 × 100 = 2.56… → 2.5
    expect(values[3]).toEqual({ num: { value: 2800, unit: '만원', digits: 0 }, phrase: null, delta: { abs: 70, pct: 2.5, unit: '만원', rate: false, better: 'up' } })
  })

  it('AC-10052.3: 그 밖 칸들 가운데 변화가 없는(null) 칸이 하나라도 있으면 넷째 변화는 없고, 앞 기간 합이 0이면 비율이 없다', () => {
    useModels({ c50: ok({ alt: { kind: 'stat4', cells: [cell('김하늘', 900, 1), cell('이바다', 800, 1), cell('박구름', 700, 1), cell('최노을', 20, 5), cell('정새벽', 10, null)] } }) })
    expect(drawTop(withNames(TEN.slice(0, 5))).values[3]).toEqual({ num: { value: 30, unit: '만원', digits: 0 }, phrase: null, delta: null })
    cleanup()
    useModels({ c50: ok({ alt: { kind: 'stat4', cells: [cell('김하늘', 900, 1), cell('이바다', 800, 1), cell('박구름', 700, 1), cell('최노을', 20, 20), cell('정새벽', 10, 10)] } }) })
    expect(drawTop(withNames(TEN.slice(0, 5))).values[3]!.delta).toEqual({ abs: 30, pct: null, unit: '만원', rate: false, better: 'up' })
  })

  it('AC-10052.3: 매출 칸이 있는 원장님이 둘이면 그 둘이 값 차례로 앞, 셋째는 매출 칸 없는 원장님 병원 차례 – · 그 밖 k = 보이는 수 − 3', () => {
    useModels({ c50: ok({ alt: { kind: 'stat4', cells: [cell('박구름', 50, 5), cell('김하늘', 80, 8)] } }) })
    const five = drawTop(withNames(TEN.slice(0, 5)))
    expect(five.texts).toEqual(['김하늘 매출80만원 Δ8', '박구름 매출50만원 Δ5', '이바다 매출–', '그 밖 2분 매출–'])
    cleanup()
    const ten = drawTop(withNames(TEN))
    expect(ten.texts).toEqual(['김하늘 매출80만원 Δ8', '박구름 매출50만원 Δ5', '이바다 매출–', '그 밖 7분 매출–'])
  })

  it('AC-10052.3: 카드 50에 원장님 매출 칸(stat4)이 없으면 병원 차례 앞 세 분 + 그 밖 모두 –다', () => {
    useModels({ c50: ok({ phrase: '내원 김하늘 10건' }) })
    expect(drawTop(withNames(TEN)).texts).toEqual(['김하늘 매출–', '이바다 매출–', '박구름 매출–', '그 밖 7분 매출–'])
    cleanup()
    useModels({})
    expect(drawTop(withNames(TEN.slice(0, 6))).texts).toEqual(['김하늘 매출–', '이바다 매출–', '박구름 매출–', '그 밖 3분 매출–'])
  })

  it('AC-10052.3: 진료의 미지정은 보이는 원장님으로 세지 않는다(넷 + 미지정이면 지금 네 칸, 다섯 + 미지정이면 그 밖 2분 · 미지정 칸 값은 앞 세 칸에 들지 않음)', () => {
    useModels({
      c50: ok({ alt: { kind: 'stat4', cells: [cell('진료의 미지정', 9999, 1), cell('김하늘', 300, 3), cell('이바다', 200, 2), cell('박구름', 100, 1), cell('최노을', 50, 5), cell('정새벽', 40, 4)] } }),
    })
    const four = drawTop(withNames([...TEN.slice(0, 4), '진료의 미지정']))
    expect(four.names).toEqual(['김하늘 매출', '이바다 매출', '박구름 매출', '최노을 매출'])
    cleanup()
    const five = drawTop(withNames([...TEN.slice(0, 5), '진료의 미지정']))
    expect(five.texts).toEqual(['김하늘 매출300만원 Δ3', '이바다 매출200만원 Δ2', '박구름 매출100만원 Δ1', '그 밖 2분 매출90만원 Δ9'])
  })

  it('AC-10052.3 · AC-10052.4: 체크로 빼서 보이는 원장님이 네 분이 되면 지금 {doc1}~{doc4}(남은 원장님 병원 차례)다', () => {
    useModels({ c50: ok({ alt: { kind: 'stat4', cells: [cell('김하늘', 100, 1), cell('이바다', 500, 5), cell('박구름', 300, 3), cell('최노을', 200, 2), cell('정새벽', 400, 4)] } }) })
    const { texts } = drawTop(withNames(TEN.slice(0, 5)), { ...ALL, skip: ['이바다'] })
    expect(texts).toEqual(['김하늘 매출100만원 Δ1', '박구름 매출300만원 Δ3', '최노을 매출200만원 Δ2', '정새벽 매출400만원 Δ4'])
    cleanup()
    // 열 분에서 다섯 분을 빼면 남은 다섯 분으로 큰 세 분 + 그 밖 2분(뺀 분 값은 그 밖 합에 들지 않음)
    useModels({ c50: ok({ viz: { kind: 'stat4', cells: TEN.map((name, i) => cell(name, (i + 1) * 100, 10)) } }) })
    const shown = drawTop(withNames(TEN), { ...ALL, skip: TEN.slice(5) })
    expect(shown.names).toEqual(['정새벽 매출', '최노을 매출', '박구름 매출', '그 밖 2분 매출'])
    expect(shown.values[3]!.num).toEqual({ value: 300, unit: '만원', digits: 0 })
  })

  it('AC-10052.3: 칸을 누르면 모두 카드 50으로 간다', () => {
    useModels({ c50: ok({ alt: { kind: 'stat4', cells: TEN.map((name, i) => cell(name, (i + 1) * 100, 10)) } }) })
    const { cells, onJump } = drawTop(withNames(TEN))
    cells.forEach((one) => fireEvent.click(one))
    expect(onJump.mock.calls).toEqual([['c50'], ['c50'], ['c50'], ['c50']])
  })

  it('AC-10052.3: 처방 거르기로 흐린 카드 50이면 처방 전체 값으로 정하고 네 칸 모두 흐리게 그 까닭을 단다(지금 규칙 그대로)', () => {
    useModels({
      c50: (ctx) =>
        ctx.rx.kind === 'all' ? ok({ alt: { kind: 'stat4', cells: TEN.map((name, i) => cell(name, (i + 1) * 100, 10)) } }) : { kind: 'dim', why: 'rx' },
    })
    const { cells, names } = drawTop(withNames(TEN), { ...ALL, rx: { kind: 'group', key: 'tDS' } })
    expect(names).toEqual(['황보다온누리 매출', '조달빛 매출', '서이슬 매출', '그 밖 7분 매출'])
    expect(cells.every((one) => one.className.includes('opacity-40') && one.getAttribute('title') === '처방별로 나눌 수 없는 항목')).toBe(true)
  })
})

describe('AC-12608.5 하루 · 한 주 · 한 달로 볼 때 위 칸 ▲▼(stats-compare)', () => {
  const WAS: BoardData = { ...DATA, period: { ...DATA.period, name: '10월' } }
  const paired = (lack: 'closed' | null = null, data: BoardData | null = WAS): BoardData => ({ ...DATA, base: { data, name: '10월', nowName: '11월', lack } })
  const cell = (label: string, value: number, unit: '원' | '만원' | '%' = '만원') => ({ label, num: { value, unit, digits: unit === '%' ? (1 as const) : (0 as const) }, delta: null })
  const stat4 = (...cells: ReturnType<typeof cell>[]) => ({ kind: 'stat4' as const, cells })

  /** 카드 모델 흉내: 짝짓는 자료면 두 줄 막대로 바뀌어 stat4가 없고, base를 떼면 원래 그림이다(models/index.ts와 같은 길) */
  function useSides(item: ItemId, now: CardModel, was: CardModel, joined: CardModel = now) {
    model.mockImplementation((one, data) => (one.id !== item ? NOT_READY : data === WAS ? was : data.base === undefined ? now : joined))
  }

  it('AC-12608.5: 큰 숫자 칸은 짝지은 카드의 값 · ▲▼이고, 작은 칸은 두 쪽 칸 값의 차이다(카드가 두 줄 막대로 바뀌어도)', () => {
    const joined = ok({ num: { value: 900, unit: '만원', digits: 0 }, delta: { abs: 90, pct: 11.1, unit: '만원', rate: false, better: 'up' }, viz: { kind: 'pair', rows: [] } })
    useSides('c1', ok({ num: { value: 900, unit: '만원', digits: 0 }, alt: stat4(cell('하루 평균', 36)) }), ok({ alt: stat4(cell('하루 평균', 30)) }), joined)
    expect(draw('revenue', { data: paired() }).texts.slice(0, 2)).toEqual(['총매출900만원 Δ90', '하루 평균 매출36만원 Δ6'])
  })

  it('AC-12608.5: 원장님 칸과 그 밖 칸도 비교할 쪽 같은 원장님 칸과 견준다', () => {
    const names = ['가', '나', '다', '라', '마']
    const doctors = names.map((name, i) => ({ code: `D${i}`, name }))
    useSides('c50', ok({ viz: stat4(...names.map((name, i) => cell(name, 500 - i * 100))) }), ok({ viz: stat4(...names.map((name, i) => cell(name, 400 - i * 80))) }))
    const { texts } = draw('people', { data: { ...paired(), clinic: { ...DATA.clinic, doctors } } })
    // 그 밖 = 라(200 ← 160) + 마(100 ← 80)
    expect(texts).toEqual(['가 매출500만원 Δ100', '나 매출400만원 Δ80', '다 매출300만원 Δ60', '그 밖 2분 매출300만원 Δ60'])
  })

  it('AC-12608.5: 쉰 날과 견주거나 비교할 쪽 자료가 없으면 작은 칸 ▲▼가 없다', () => {
    const with5 = { ...cell('하루 평균', 36), delta: { abs: 5, pct: 1, unit: '만원' as const, rate: false, better: 'up' as const } }
    useSides('c1', ok({ alt: { kind: 'stat4', cells: [with5] } }), ok({ alt: stat4(cell('하루 평균', 0)) }))
    expect(draw('revenue', { data: paired('closed') }).texts[1]).toBe('하루 평균 매출36만원')
    cleanup()
    useSides('c1', ok({ alt: stat4(cell('하루 평균', 36)) }), NOT_READY)
    expect(draw('revenue', { data: paired(null, null) }).texts[1]).toBe('하루 평균 매출36만원')
  })

  it('AC-12608.5: 두 쪽 매출이 하루도 빠짐없이 저장되지 않았으면 매출 작은 칸도 ▲▼가 없다', () => {
    useSides('c1', ok({ alt: stat4(cell('하루 평균', 36)) }), ok({ alt: stat4(cell('하루 평균', 30)) }))
    const sales = (main: object | null) => ({ ...paired(), slices: { revenue: { days: { now: { noSplit: 0 }, main } } } }) as unknown as BoardData
    expect(draw('revenue', { data: sales({ now: { noSplit: 0 }, before: { noSplit: 0 } }) }).texts[1]).toBe('하루 평균 매출36만원 Δ6')
    cleanup()
    expect(draw('revenue', { data: sales(null) }).texts[1]).toBe('하루 평균 매출36만원')
  })

  it('AC-12608.5: 기간이 정해진 카드(93 지난달)의 칸은 짝짓지 않는다', () => {
    useSides('c93', ok({ alt: stat4(cell('안 온 비율', 6.4, '%')) }), ok({ alt: stat4(cell('안 온 비율', 5, '%')) }))
    expect(draw('ops', { data: paired() }).texts[1]).toMatch(/6\.4%$/)
  })

  it('AC-12608.5: 진료·처방 탭 묶음 칸은 비교할 쪽 자료의 같은 칸과 견준다', async () => {
    const real = (await vi.importActual<typeof import('./models')>('./models')).cardModel
    model.mockImplementation(real)
    // 저장된 날 건수에 비교 값이 없는 하루 자료(비교할 쪽을 골랐는데 그쪽 날이 늦게 온 때처럼)
    const side = (less: number): BoardData => {
      const data = fixtureData('rx')
      const saved = data.slices.rx.saved!
      const groups = Object.fromEntries(Object.entries(saved.groups).map(([key, line]) => [key, line === null ? null : { ...line, count: line.count - less, prev: null, yoy: null }]))
      return { ...data, slices: { ...data.slices, rx: { ...data.slices.rx, saved: { ...saved, groups } } } }
    }
    expect(draw('rx', { data: side(0) }).texts[1]).not.toContain('Δ')
    cleanup()
    const { texts } = draw('rx', { data: { ...side(0), base: { data: side(7), name: '10월', nowName: '11월', lack: null } } })
    expect(texts[1]).toMatch(/Δ7$/)
  })
})

describe('AC-17701.1 · AC-17701.2 요약 위 4칸 둘째 줄 — 작년 같은 때보다(stats-restore)', () => {
  // 한 달 보기 11월 ↔ 10월(작년 같은 날들 2025-11). 하루 · 한 주 · 한 달로 볼 때처럼 비교할 쪽 자료(base)도 단다
  const MONTH: BoardData = {
    ...DATA,
    period: {
      ...DATA.period,
      key: 'm2026-11',
      name: '11월',
      span: 'month',
      range: { from: '2026-11-01', to: '2026-11-30' },
      prev: { from: '2026-10-01', to: '2026-10-31' },
      prevName: '10월',
      yoy: { from: '2025-11-01', to: '2025-11-30' },
      partial: false,
    },
  }
  const PAIRED: BoardData = { ...MONTH, base: { data: { ...MONTH, period: { ...MONTH.period, name: '10월', prev: null, yoy: null } }, name: '10월', nowName: '11월', lack: null } }
  const change = (abs: number, pct: number | null, unit: '건' | '명' | '원'): Delta => ({ abs, pct, unit, rate: false, better: 'up' })
  const tile = (value: number, unit: '건' | '명' | '원', prev: Delta, yoy: Delta) => (ctx: BoardCtx) => ok({ num: { value, unit, digits: 0 }, delta: ctx.cmp === 'yoy' ? yoy : prev })
  const useFour = (yoys: Partial<Record<'c19' | 'c18' | 'c1' | 'c5', Delta>> = {}) =>
    useModels({
      c19: tile(2256, '건', change(-189, -7.7, '건'), yoys.c19 === undefined ? change(169, 8.1, '건') : yoys.c19),
      c18: tile(232, '명', change(-9, -3.7, '명'), yoys.c18 === undefined ? change(11, 4.97, '명') : yoys.c18),
      c1: tile(99780905, '원', change(-9951590, -9.0, '원'), yoys.c1 === undefined ? change(6000000, 6.4, '원') : yoys.c1),
      c5: tile(44229, '원', change(-651, -1.4, '원'), yoys.c5 === undefined ? change(-719, -1.68, '원') : yoys.c5),
    })
  const FIRST = ['내원2256건 Δ-189', '신환232명 Δ-9', '총매출99780905원 Δ-9951590', '한 번 평균 진료비44229원 Δ-651']

  it('AC-17701.1: 요약 탭 · 한 달을 바로 앞과 견줄 때 네 칸 모두 지금 줄 아래 작년 같은 때보다 %(소수 첫째 버림)를 단다', () => {
    useFour()
    const { texts } = draw('summary', { data: PAIRED })
    expect(texts).toEqual([
      `${FIRST[0]}작년 같은 때보다 ▲ +8.1%`,
      `${FIRST[1]}작년 같은 때보다 ▲ +4.9%`,
      `${FIRST[2]}작년 같은 때보다 ▲ +6.4%`,
      `${FIRST[3]}작년 같은 때보다 ▼ −1.6%`,
    ])
    // 둘째 줄 = 그 칸 카드를 cmp 'yoy'로 한 번 더 만든 것
    for (const id of ['c19', 'c18', 'c1', 'c5'] as const) expect(model).toHaveBeenCalledWith(itemById(id), expect.anything(), { ...ALL, cmp: 'yoy' })
  })

  it('AC-17701.1: 늘면 좋아진 색 · 줄면 나빠진 색, 같으면(버려서 0) – 0%이고 화살표가 없다', () => {
    useFour({ c18: change(0, 0.04, '명') })
    const { cells, texts } = draw('summary', { data: MONTH })
    expect(within(cells[0]!).getByText('▲ +8.1%').className).toContain('text-positive')
    expect(within(cells[3]!).getByText('▼ −1.6%').className).toContain('text-negative')
    expect(texts[1]).toBe(`${FIRST[1]}작년 같은 때보다 – 0%`)
    expect(within(cells[1]!).getByText('– 0%').className).toContain('text-st-ink-2')
  })

  it('AC-17701.2: 작년 %가 없는 칸(작년 값 0 · 작년 날 숫자 없음)은 둘째 줄이 없다', () => {
    useFour({ c18: change(232, null, '명'), c5: null })
    const { texts } = draw('summary', { data: PAIRED })
    expect(texts).toEqual([`${FIRST[0]}작년 같은 때보다 ▲ +8.1%`, FIRST[1], `${FIRST[2]}작년 같은 때보다 ▲ +6.4%`, FIRST[3]])
  })

  it('AC-17701.2: 두 비교 조건이 아니면(여러 날 · 하루 · 한 주 · 비교할 달이 작년 같은 달 · 원장님 고름 · 작년과 견줌) 둘째 줄이 없다', () => {
    useFour()
    const none: [string, BoardData, BoardCtx][] = [
      ['여러 날 최근 30일', DATA, ALL],
      ['하루', { ...MONTH, period: { ...MONTH.period, key: 'custom', span: 'day', yoy: null } }, ALL],
      ['한 주', { ...MONTH, period: { ...MONTH.period, key: 'custom', span: 'week', yoy: null } }, ALL],
      ['비교할 달이 작년 같은 달', { ...MONTH, period: { ...MONTH.period, prev: { from: '2025-11-01', to: '2025-11-30' }, prevName: '2025년 11월' } }, ALL],
      ['원장님 고름', PAIRED, { ...ALL, doc: 'D1' }],
      ['작년과 견줌', PAIRED, { ...ALL, cmp: 'yoy' }],
    ]
    for (const [what, data, ctx] of none) {
      const { texts } = draw('summary', { data, ctx })
      expect(texts.some((text) => text?.includes('작년 같은 때보다')), what).toBe(false)
      cleanup()
    }
  })

  it('AC-17701.2: 요약 탭이 아닌 탭의 위 칸에는 둘째 줄이 없다', () => {
    useFour()
    for (const tab of ['revenue', 'patients'] as const) {
      const { texts } = draw(tab, { data: PAIRED })
      expect(texts.some((text) => text?.includes('작년 같은 때보다')), tab).toBe(false)
      cleanup()
    }
  })

  it('AC-17701.3: 3이 두 비교 표로 바뀌어도 매출 탭 위 칸 매출 중 비급여는 그 값 · 변화 그대로다', async () => {
    const real = (await vi.importActual<typeof import('./models')>('./models')).cardModel
    model.mockImplementation(real)
    const base = collectAll(revenueSources('last'))
    const rev = base.slices.revenue
    const days = rev.days!
    const split = (covered: number, noncovered: number, other: number) => ({ covered, insurer: Math.floor(covered * 0.7), selfPay: covered - Math.floor(covered * 0.7), noncovered, other, splitTotal: covered + noncovered + other })
    const now = { ...days.now, split: split(76_300_000, 18_400_000, 5_300_000), noSplit: 0 }
    const data: BoardData = {
      ...base,
      slices: {
        ...base.slices,
        revenue: {
          ...rev,
          days: { ...days, now, main: { ...days.main!, now, before: { ...days.main!.before, split: split(77_200_000, 17_200_000, 5_600_000), noSplit: 0 } }, yoy: { now, before: { ...now, split: split(78_000_000, 16_300_000, 5_700_000) } } },
        },
      },
    }
    expect(real(itemById('c3')!, data, ALL)).toMatchObject({ kind: 'ok', viz: { kind: 'table' } })
    expect(draw('revenue', { data }).texts[3]).toBe('매출 중 비급여18.4% Δ1.2')
  })
})
