// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { classTextsOf, darkBreaks } from '@/components/ui/darkRules'
import { PAPER_PARTS } from '@/components/ui/paperRoots'
import type { DayPayload } from '@/types/payload'
import { cardDomId } from './board/GroupBlock'
import { itemsOf } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { StatsTabBar } from './tabs/StatsTabBar'
import { useStatsData } from './useStatsData'
import { rangeOf } from './view'

// 첫 그림만 그려 저장소를 읽는 effect를 돌리지 않는다. 기간 고르기와 카드, 머리말은 실제 부품이다.
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))
vi.mock('./useStatsWorker', () => ({ useStatsWorker: () => ({ state: 'ready', helperVersion: null }) }))
vi.mock('./useStatsData', () => ({ useStatsData: vi.fn() }))

// '최근 12달'은 기간 고르기와 셈에 쓰는 이름('최근 12개월')이 다르다.
type Period = 'q30d' | 'q12m'
let initialPeriod: Period = 'q30d'
vi.mock('./board/viewPick', async (importOriginal) => {
  const real = await importOriginal<typeof import('./board/viewPick')>()
  return {
    ...real,
    get START_VIEW() {
      return real.setMany(real.START_VIEW, { key: initialPeriod })
    },
  }
})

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

const days = [day('2026-10-28', 80), day('2026-11-05', 1_200), day('2026-12-04', 34, true)]

// aria-labelledby가 참조하는 단추 이름을 문서에서 찾을 수 있어야 한다.
afterEach(() => document.body.replaceChildren())

function draw(rows: DayPayload[] | 'reading' | 'failed', period: Period = 'q30d') {
  initialPeriod = period
  vi.mocked(useStatsData).mockImplementation((choice, today) => ({
    revision: 0,
    reading: rows === 'reading',
    readFailed: rows === 'failed',
    input: Array.isArray(rows) ? { days: rows, covered: [], range: rangeOf(today, choice, false) } : null,
    saved: Array.isArray(rows) && rows.length > 0,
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
  return root
}

// CountUp의 읽기용 끝값을 눈에 보이는 수와 두 번 합치지 않는다. 공백은 그대로 견준다.
function visibleText(element: Element) {
  const copy = element.cloneNode(true) as Element
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove())
  return copy.textContent
}

const heading = (root: HTMLElement) => within(root).getByRole('heading', { level: 1 })

function expectHero(h1: HTMLElement) {
  expect(h1.closest('[data-rise="0"]'), 'PageHeadline').not.toBeNull()
  expect([...h1.classList]).toEqual(expect.arrayContaining(['text-headline', 'font-semibold', 'text-ink']))
}

function plainHeadline(root: HTMLElement) {
  const h1 = heading(root)
  expect(h1.textContent).toBe('통계')
  expectHero(h1)
  expect(h1.closest('[data-rise="0"]')!.querySelector('p')).toBeNull()
}

describe('AC-17113 통계 머리말', () => {
  it.each([
    ['q30d', '최근 30일', '1,234'],
    ['q12m', '최근 12달', '1,314'],
  ] as const)('AC-17113.1 %s는 기간 고르기의 이름과 내원 합계를 전각 공백과 쉼표까지 그대로 보인다', (period, label, total) => {
    const root = draw(days, period)
    const picker = within(root).getByRole('combobox', { name: '보는 기간' }) as HTMLSelectElement
    expect(picker.selectedOptions[0]?.textContent).toBe(label)
    const h1 = heading(root)
    expect.soft(visibleText(h1)).toBe(`내원은 총 ${total}건이에요.`)
    expect(h1.previousElementSibling?.textContent).toBe(`통계　·　${label}`)
    expectHero(h1)
  })

  it('AC-17113.1 건까지 한 덩어리로 강조하고 CountUp은 보이는 수와 읽기용 끝값을 나눈다', () => {
    const h1 = heading(draw(days))
    const accent = h1.querySelector('span.text-accent.whitespace-nowrap.tabular-nums')
    expect(accent).not.toBeNull()
    expect(visibleText(accent!)).toBe('1,234건')
    expect(accent!.querySelector('[aria-hidden="true"]')?.textContent).toBe('1,234')
    expect(accent!.querySelector('.sr-only')?.textContent).toBe('1,234')
  })

  it('AC-17113.1 한 칸의 합이 0이면 숫자 머리말을 쓴다', () => {
    const h1 = heading(draw([day('2026-12-04', 0)]))
    expect(visibleText(h1)).toBe('내원은 총 0건이에요.')
    expect(h1.previousElementSibling?.textContent).toBe('통계　·　최근 30일')
  })

  it('AC-17113.3 처음 자료가 오기 전에는 윗글 없이 통계만 보인다', () => {
    plainHeadline(draw('reading'))
  })

  it('AC-17113.3 읽기가 끝나도 자료가 없으면 윗글 없이 통계만 보인다', () => {
    plainHeadline(draw([]))
  })

  it('AC-17113.3 비교 기간에만 자료가 있으면 윗글 없이 통계만 보인다', () => {
    plainHeadline(draw([day('2026-10-28', 80)]))
  })

  it('AC-17113.3 읽기 실패로 숫자가 없으면 통계와 다시 읽기 단추가 남는다', () => {
    const root = draw('failed')
    expect(within(root).getByRole('button', { name: '다시 읽기' })).toBeTruthy()
    plainHeadline(root)
  })

  // 시안 B(ui-mockb AC-17205.1): 기간 줄의 단추는 머리말 오른쪽 주 단추로 옮겼다 → 머리말 단추가 기간 고르기보다 앞이다
  it('AC-17113.4 · AC-17205.1 기간 줄과 불러오기 줄은 탭 앞에 있고 두 곳(머리말 · 불러오기 칸)의 이 기간 불러오기 단추가 남는다', () => {
    const root = draw(days)
    const ui = within(root)
    const picker = ui.getByRole('combobox', { name: '보는 기간' })
    const load = ui.getByRole('region', { name: '불러오기' })
    const buttons = ui.getAllByRole('button', { name: '이 기간 불러오기' })
    expect(buttons).toHaveLength(2)
    expect(within(load).getByRole('button', { name: '이 기간 불러오기' })).toBe(buttons[1])
    expect(within(load).getByRole('checkbox', { name: '오늘 진료 끝' })).toBeTruthy()
    expect(within(load).getByRole('button', { name: '더 불러오기' })).toBeTruthy()
    const order = [heading(root), buttons[0]!, picker, ui.getByRole('group', { name: '비교할 기간' }), load, ui.getByRole('tablist', { name: '통계 탭' })]
    order.slice(1).forEach((node, i) => expect(order[i]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy())
  })

  it('AC-17113.4 머리말 아래 요약 카드가 빠짐없이 기존 목록 차례로 나온다', () => {
    const root = draw(days)
    const cards = [...root.querySelectorAll('[id^="board-card-"]')]
    expect(cards.map((card) => card.id)).toEqual(itemsOf('summary').map((item) => cardDomId(item.id)))
    expect(heading(root).compareDocumentPosition(cards[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

function expectSelectedTone(tabs: HTMLElement, on: string = ds.tone.on) {
  const current = within(tabs).getByRole('tab', { selected: true })
  const active = [...current.classList].map((token) => token.replace(/^aria-selected:/, ''))
  expect(active).toEqual(expect.arrayContaining(on.split(' ')))
}

describe('AC-17118 통계의 어두운 화면', () => {
  it('AC-17118.2 밝은 울타리를 뺀 통계 폴더 전체에 뒤집히는 색 조합이 없다', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--', 'src/components/stats/'], { encoding: 'utf8' })
      .split('\0')
      .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
    expect(files).toEqual(expect.arrayContaining(['src/components/stats/StatsScreen.tsx', 'src/components/stats/board/StatsBoard.tsx', 'src/components/stats/view.ts']))
    const hits = files.flatMap((file) =>
      classTextsOf(readFileSync(file, 'utf8'), file, PAPER_PARTS).flatMap((text) => darkBreaks(text).map((why) => `${file} — ${why}`)),
    )
    expect(hits).toEqual([])
  })

  // 시안 B(ui-mockb AC-17205.5): 통계 보드 탭은 34px 알약 — 고른 탭은 알약 켜짐(ds.tabs.pill.on) 모양이다
  it('AC-17118.4 · AC-17205.5 통계 보드에서 고른 탭은 ds.tabs.pill.on 모양이다', () => {
    const tabs = within(draw(days)).getByRole('tablist', { name: '통계 탭' })
    expectSelectedTone(tabs, ds.tabs.pill.on)
  })

  it('AC-17118.4 통계 나눠 보기에서 고른 탭은 ds.tone.on 모양이다', () => {
    const root = document.body
    const tabs = [{ id: 'summary', name: '요약', dot: false }, { id: 'patients', name: '환자', dot: false }]
    root.innerHTML = renderToStaticMarkup(<StatsTabBar tabs={tabs} current="patients" onSelect={vi.fn()} />)
    expectSelectedTone(root)
  })
})
