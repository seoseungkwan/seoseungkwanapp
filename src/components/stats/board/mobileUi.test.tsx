// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import type { DayPayload } from '@/types/payload'
import type { BoardCtx, BoardItem, BoardTabId } from '@/types/statsBoard'
import { StatsScreen } from '../StatsScreen'
import { useStatsData } from '../useStatsData'
import { rangeOf } from '../view'
import type { BoardData } from './collect'
import { GroupBlock, cardDomId } from './GroupBlock'
import { PeriodHead } from './PeriodHead'
import { boardPeriod } from './periods'
import { BOARD_GROUPS, itemsOf } from './registry'
import type { CardHooks, RenderValue } from './StatsBoard'
import { SummaryRow } from './SummaryRow'

// 통계 폰 모양(spec mobile-ui REQ-18703, design.md §3). 768px 미만(max-md:)에서만 바뀐다:
// 기간 머리(PageHeadline 줄 · PeriodHead 기간 글 · 단추)는 왼쪽 정렬로 위아래 · 단추 꽉 찬 폭, 요약 숫자 줄(SummaryRow)은 2칸 이상이면 2열(1칸은 한 열 그대로),
// 묶음 카드(GroupBlock) 격자는 한 열. 768px 이상에서 보이는 클래스(max-md: 아닌 것)는 지금 원문 그대로다.
// 첫 그림만 그리는 길(mockbScreen.test와 같음)과 가짜 카드 모델을 쓴다. 숫자 · 이름은 모두 지어낸 것이다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))
vi.mock('../useStatsWorker', () => ({ useStatsWorker: () => ({ state: 'ready', helperVersion: null }) }))
vi.mock('../useStatsData', () => ({ useStatsData: vi.fn() }))
vi.mock('./models', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./models')>()),
  cardModel: vi.fn(() => ({ kind: 'empty', note: { title: '', text: '준비 중' } })),
}))

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
})

const tokens = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const split = (cls: string) => cls.split(/\s+/).filter(Boolean)
/** 768px 이상에서도 보이는 클래스(= max-md: 아닌 것) — 차례 그대로 */
const pc = (list: readonly string[]) => list.filter((one) => !one.startsWith('max-md:'))
/** 폰에서만 켜지는 클래스 */
const phone = (list: readonly string[]) => list.filter((one) => one.startsWith('max-md:'))
const hasAll = (el: Element | null | undefined, cls: string) => expect(tokens(el)).toEqual(expect.arrayContaining(split(cls)))

// ── 통계 화면 머리(StatsScreen + PageHeadline) ──
function day(date: string, patients: number, partial = false): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: date,
    partial,
    totals: { patients, newPatients: 0, returning: patients, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}
const DAYS = [day('2026-10-28', 80), day('2026-11-05', 1_200), day('2026-12-04', 34, true)]

function drawScreen() {
  vi.mocked(useStatsData).mockImplementation((choice, today) => ({
    revision: 0,
    reading: false,
    readFailed: false,
    input: { days: DAYS, covered: [], range: rangeOf(today, choice, false) },
    saved: true,
    latest: null,
    fromFile: false,
    unsaved: null,
    saving: false,
    justSaved: false,
    todayDone: false,
    coveredTo: null,
    save: vi.fn(),
    retrySave: vi.fn(),
    reread: vi.fn(),
  }))
  const root = document.body
  root.innerHTML = renderToStaticMarkup(<StatsScreen hospitalName="가상 의원" today="2026-12-05" />)
  const h1 = within(root).getByRole('heading', { level: 1 })
  const head = h1.closest('[data-rise="0"]') as HTMLElement
  const side = head.lastElementChild as HTMLElement
  return { head, side }
}

// ── 기간 머리 오른쪽 칸(PeriodHead) ──
const PERIOD = boardPeriod({ key: 'q30d' }, { today: '2026-12-05', savedAt: null })
function drawHead() {
  render(<PeriodHead period={PERIOD} canLoad loading={false} onLoad={() => {}} />)
  const range = screen.getByText('11/5–12/4')
  return { text: range.parentElement as HTMLElement, button: screen.getByRole('button', { name: '이 기간 불러오기' }) }
}

// ── 요약 숫자 줄(SummaryRow) ──
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DOCTORS = [
  { code: 'D1', name: '원장 A' },
  { code: 'D2', name: '원장 B' },
  { code: 'D3', name: '원장 C' },
  { code: 'D4', name: '원장 D' },
]
const DATA: BoardData = {
  period: PERIOD,
  clinic: { name: '샘플정형외과의원', doctors: DOCTORS.slice(0, 2), groups: [] },
  slices: {} as BoardData['slices'],
  notes: { helperOld: false, uisarang: false },
}
const withDoctors = (n: number): BoardData => ({ ...DATA, clinic: { ...DATA.clinic, doctors: DOCTORS.slice(0, n) } })
const renderValue: RenderValue = (value) => <b>{value.num === null ? value.phrase : `${value.num.value}${value.num.unit}`}</b>
function drawRow(tab: BoardTabId, data: BoardData = DATA) {
  render(<SummaryRow tab={tab} data={data} ctx={ALL} renderValue={renderValue} onJump={() => {}} />)
  return screen.getByRole('group')
}

// ── 묶음 카드(GroupBlock) ──
const HOOKS: CardHooks = { onRxPick: () => {}, onJump: () => {} }
function drawGroup(id: string) {
  const group = BOARD_GROUPS.find((one) => one.id === id)!
  const items = itemsOf(group.tab).filter((one) => one.group === id)
  render(
    <GroupBlock
      group={group}
      items={items}
      folded={false}
      onFold={() => {}}
      data={DATA}
      ctx={ALL}
      renderCard={(item: BoardItem) => <article>{item.title}</article>}
      renderValue={renderValue}
      hooks={HOOKS}
    />,
  )
  // 카드 자리(id) 바로 위가 줄 격자다 — 한 줄에 여러 카드면 같은 격자
  const rows = [...new Set(items.map((item) => document.getElementById(cardDomId(item.id))!.parentElement as HTMLElement))]
  return rows
}

describe('AC-18703.1 통계 기간 머리 — 폰에서 왼쪽 정렬 위아래 · 단추 꽉 찬 폭', () => {
  it('AC-18703.1: 통계 머리 줄(PageHeadline)은 폰에서 세로로 쌓이고(max-md:flex-col) 오른쪽 칸이 줄 폭을 다 쓴다(max-md:items-stretch)', () => {
    const { head } = drawScreen()
    hasAll(head, 'max-md:flex-col max-md:items-stretch')
  })
  it('AC-18703.1: 통계 머리 줄은 폰에서 오른쪽 칸의 아이들(기간 글 · 비트 [이 기간 불러오기] · 의사랑 [자료 불러오기])을 줄 폭으로 늘린다', () => {
    const { head } = drawScreen()
    hasAll(head, 'max-md:[&>:last-child]:items-stretch')
  })

  it('AC-18703.1: 기간 글 · 비교 글 묶음은 폰에서 줄 폭을 다 쓰고 왼쪽 정렬이다(max-md:self-stretch · max-md:items-start · max-md:text-left)', () => {
    const { text } = drawHead()
    expect(text.textContent).toContain('11/5–12/4')
    hasAll(text, 'max-md:self-stretch max-md:items-start max-md:text-left')
  })

  it('AC-18703.1: [이 기간 불러오기]는 폰에서 꽉 찬 폭이다(max-md:self-stretch · max-md:w-full)', () => {
    const { button } = drawHead()
    hasAll(button, 'max-md:self-stretch max-md:w-full')
  })

  it('AC-18703.1: 통계 화면 머리 오른쪽 칸 안에서도 기간 글 묶음 · 단추가 폰 모양 클래스를 갖는다', () => {
    const { side } = drawScreen()
    const button = within(side).getByRole('button', { name: '이 기간 불러오기' })
    hasAll(button, 'max-md:self-stretch max-md:w-full')
    hasAll(within(side).getByText('11/5–12/4').parentElement, 'max-md:self-stretch max-md:items-start max-md:text-left')
  })
})

describe('AC-18703.2 요약 숫자 줄 — 폰 2열', () => {
  it('AC-18703.2: 요약 탭 위 4칸은 폰에서 2열(max-md:grid-cols-2)이다', () => {
    const row = drawRow('summary')
    expect(row.getAttribute('aria-label')).toBe('요약 위 4칸')
    hasAll(row, 'max-md:grid-cols-2')
  })

  it('AC-18703.2: 원장님 탭은 칸 수(2 · 3 · 4)와 상관없이 폰에서 2열이다', () => {
    for (const n of [2, 3, 4]) {
      const row = drawRow('people', withDoctors(n))
      expect(row.getAttribute('aria-label'), `원장님 ${n}분`).toBe(`원장님 위 ${n}칸`)
      // 2칸은 PC부터 2열이라 폰 클래스가 따로 없다. 3 · 4칸만 폰에서 2열로 줄인다
      hasAll(row, `grid-cols-${n}`)
      expect(phone(tokens(row)), `원장님 ${n}분`).toEqual(n === 2 ? [] : ['max-md:grid-cols-2'])
      cleanup()
    }
  })

  it('AC-18703.2: 한 칸뿐이면 폰에서도 한 열 그대로다(design.md §3 — 반쪽 빈 칸을 만들지 않음)', () => {
    const row = drawRow('people', withDoctors(1))
    expect(row.getAttribute('aria-label')).toBe('원장님 위 1칸')
    hasAll(row, 'grid-cols-1')
    expect(phone(tokens(row))).toEqual([])
  })
})

describe('AC-18703.3 묶음 카드 격자 — 폰 한 열', () => {
  it('AC-18703.3: 펼친 묶음의 카드 줄 격자는 모두 폰에서 한 열(max-md:grid-cols-1)이다', () => {
    const rows = drawGroup('s2')
    expect(rows.length).toBeGreaterThan(1)
    for (const row of rows) hasAll(row, 'max-md:grid-cols-1')
  })

  it('AC-18703.3: 매출 묶음(r2)의 카드 줄 격자도 폰에서 한 열이다', () => {
    const rows = drawGroup('r2')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) hasAll(row, 'max-md:grid-cols-1')
  })
})

describe('AC-18703.4 768px 이상은 지금 클래스 그대로', () => {
  it('AC-18703.4: 통계 머리 줄 · 오른쪽 칸의 768px 이상 클래스는 원문 그대로다', () => {
    const { head, side } = drawScreen()
    expect(pc(tokens(head))).toEqual(split('flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-5.75'))
    expect(tokens(side)).toEqual(split('flex min-w-0 flex-col items-end gap-2'))
  })

  it('AC-18703.4: 기간 글 묶음 · [이 기간 불러오기]의 768px 이상 클래스는 원문 그대로다(주 단추 ds.button.primary)', () => {
    const { text, button } = drawHead()
    expect(pc(tokens(text))).toEqual(split('flex flex-col items-end gap-0.5 text-right'))
    expect(pc(tokens(button))).toEqual(pc(split(ds.button.primary)))
    expect(button.hasAttribute('data-sheen')).toBe(true)
  })

  it('AC-18703.4: 요약 숫자 줄의 768px 이상 클래스는 칸 수만큼 격자(grid grid-cols-n gap-3.5) 그대로다', () => {
    for (const n of [1, 2, 3, 4]) {
      const row = drawRow('people', withDoctors(n))
      expect(pc(tokens(row)), `원장님 ${n}분`).toEqual(split(`grid grid-cols-${n} gap-3.5`))
      cleanup()
    }
    const row = drawRow('summary')
    expect(pc(tokens(row))).toEqual(split('grid grid-cols-4 gap-3.5'))
  })

  it('AC-18703.4: 묶음 카드 줄 격자의 768px 이상 클래스는 줄 짓기 모양(grid gap-4 grid-cols-n) 그대로다', () => {
    const rows = drawGroup('s2')
    const seen = rows.map((row) => pc(tokens(row)).join(' '))
    for (const one of seen) expect(one).toMatch(/^grid gap-4 grid-cols-[1-4]$/)
    expect(new Set(seen)).toEqual(new Set(['grid gap-4 grid-cols-3', 'grid gap-4 grid-cols-2', 'grid gap-4 grid-cols-1']))
  })
})
