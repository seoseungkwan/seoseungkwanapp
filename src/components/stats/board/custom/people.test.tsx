// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import type { SavedDoctorLine } from '@/types/db'
import type { BoardCtx, GoalsData, RatesData, TableModel } from '@/types/statsBoard'
import type { CustomProps } from './index'
import { CUSTOM } from './people'

// 원장님 탭 특수 부품(spec stats-board design.md §1 custom, REQ-10015): 원장님 줄 만들기(DoctorLineEditor)를 감싼 53b · 53d.
// 저장은 lib/storage/doctorLines(여기서는 가짜). 코드 · 이름은 모두 지어낸 값이다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/doctorLines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/doctorLines')>()),
  readDoctorLines: vi.fn(),
  addDoctorLine: vi.fn(),
  removeDoctorLine: vi.fn(),
}))

afterEach(cleanup)

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const SAVED: SavedDoctorLine[] = [
  { id: id(1), kind: 'fresh', name: '도수 첫날', codes: ['DS060'] },
  { id: id(2), kind: 'dose', name: '주사약 합', codes: ['INJ1'] },
]
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const TABLE: TableModel = {
  head: ['기간', '원장 A', '원장 B'],
  rows: [
    ['7일 안', '40.0% (4/10명)', '30.0% (3/10명)'],
    ['30일 안', '60.0% (6/10명)', '50.0% (5/10명)'],
  ],
  lefts: [0],
}
const DATA = { kind: 'fresh', catalog: [{ code: 'DS060', name: '도수치료 60분' }] }

function draw(key: string, over: Partial<CustomProps> = {}) {
  const Part = CUSTOM[key]!
  render(<>{Part({ data: DATA, fallback: TABLE, ctx: CTX, mode: 'stats', readOnly: false, ...over })}</>)
}

beforeEach(() => {
  vi.mocked(readDoctorLines).mockReset()
  vi.mocked(readDoctorLines).mockResolvedValue(SAVED)
})

describe('AC-10015.1 원장님 줄 만들기 부품(53b · 53d)', () => {
  it('AC-10015.1 · AC-10049.8: 원장님 탭 부품 열쇠는 넷이고 항목 id로 시작한다', () => {
    expect(Object.keys(CUSTOM).sort()).toEqual(['c53b:lines', 'c53d:lines', 'c55:rates', 'c60:goals'])
  })

  it('AC-10015.1: 통계 화면(쓰기 됨)이면 줄 만들기 상자 + 표, 만든 줄은 저장소에서 읽는다', async () => {
    draw('c53b:lines')
    expect(screen.getByRole('table')).toBeTruthy()
    expect(screen.getByText('40.0% (4/10명)')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('도수 첫날')).toBeTruthy())
    expect(screen.getByRole('textbox', { name: '코드 찾기' })).toBeTruthy()
    expect(readDoctorLines).toHaveBeenCalledTimes(1)
  })

  it('AC-10015.1: 총투여량(53d)은 투여량 줄만 보인다', async () => {
    draw('c53d:lines', { data: { ...DATA, kind: 'dose' } })
    await waitFor(() => expect(screen.getByText('주사약 합')).toBeTruthy())
    expect(screen.queryByText('도수 첫날')).toBeNull()
  })

  it.each([
    ['관리자 보는 중(읽기만)', { readOnly: true }],
    ['보고 미리 보기', { mode: 'preview' as const, readOnly: true }],
    ['받는 HTML', { mode: 'report' as const }],
  ])('AC-10015.1: %s이면 표만 그리고 저장소를 부르지 않는다', (_name, over) => {
    draw('c53b:lines', over)
    expect(screen.getByRole('table')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: '코드 찾기' })).toBeNull()
    expect(readDoctorLines).not.toHaveBeenCalled()
  })

  it('AC-10004.7: 표 칸이 null이면 – 로 그린다(NaN · undefined 글 없음)', () => {
    draw('c53b:lines', { readOnly: true, fallback: { head: ['기간', '원장 A'], rows: [['7일 안', null]], lefts: [0] } })
    expect(screen.getByText('–')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })
})

const cls = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const rowsOf = () => [...document.querySelectorAll('tbody tr')]
const tdsOf = (row: number) => [...rowsOf()[row]!.querySelectorAll('td')]

describe('AC-10049.2 원장님 줄 표는 받은 표의 split을 따라 두 줄(AC-10047.2를 대신함)', () => {
  const DOSE: TableModel = {
    head: ['원장님', 'LA358'],
    rows: [
      ['원장 A', '555.0 · 222건 · 한 번 평균 2.5'],
      ['원장 B', '0건'],
    ],
    lefts: [0],
  }
  const FRESH: TableModel = {
    head: ['원장님', '7일 안', '14일 안', '30일 안'],
    rows: [
      ['원장 A · 신환 23명', '30.4% · 23명 중 7명', '–', 12],
      ['원장 B', '–', '–', '–'],
    ],
    lefts: [0],
    split: true,
    tips: [
      [null, '원장 A 7일 안', '', null],
      [null, null, null, null],
    ],
  }

  it('AC-10049.2: 53b(신환 재방문)도 split이면 숫자 칸은 굵은 윗줄 · 작은 흐린 아랫줄(text-st-muted), 한 칸 안에 둘', () => {
    draw('c53b:lines', { fallback: FRESH, mode: 'preview', readOnly: true })
    const top = screen.getByText('30.4%')
    expect(cls(top)).toEqual(expect.arrayContaining(['block', 'font-semibold']))
    const sub = screen.getByText('23명 중 7명')
    expect(cls(sub)).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-st-muted']))
    expect(top.closest('td')).toBe(sub.closest('td'))
  })

  it('AC-10049.2: 이름 칸 윗줄은 지금 굵기 · ` · ` 없는 칸(– · 숫자 · 이름만)은 한 줄', () => {
    draw('c53b:lines', { fallback: FRESH, mode: 'preview', readOnly: true })
    const name = screen.getByText('원장 A')
    expect(cls(name)).toContain('block')
    expect(cls(name)).not.toContain('font-semibold')
    expect(cls(screen.getByText('신환 23명'))).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-st-muted']))
    const [, , dash, num] = tdsOf(0)
    expect(dash!.textContent).toBe('–')
    expect(dash!.children).toHaveLength(0)
    expect(num!.textContent).toBe('12')
    expect(num!.children).toHaveLength(0)
    expect(screen.getByText('원장 B').tagName).toBe('TD')
  })

  it('AC-10049.2: 53d(총 투여량)도 split이 없으면 한 줄이다(부품 종류로 정하지 않음)', () => {
    draw('c53d:lines', { fallback: DOSE, mode: 'preview', readOnly: true })
    expect(screen.getByText('555.0 · 222건 · 한 번 평균 2.5').tagName).toBe('TD')
  })

  it('AC-10049.2: 53d split이면 첫 ` · ` 앞은 굵은 윗줄, 뒤 나머지는 작은 흐린 아랫줄 · 0건과 원장님 이름은 한 줄', () => {
    draw('c53d:lines', { fallback: { ...DOSE, split: true }, mode: 'preview', readOnly: true })
    const top = screen.getByText('555.0')
    expect(cls(top)).toEqual(expect.arrayContaining(['block', 'font-semibold']))
    const sub = screen.getByText('222건 · 한 번 평균 2.5')
    expect(cls(sub)).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-st-muted']))
    expect(screen.getByText('0건').tagName).toBe('TD')
    expect(screen.getByText('원장 A').tagName).toBe('TD')
  })

  it('AC-10049.2: 칸은 지금처럼 줄바꿈하지 않는다(whitespace-nowrap)', () => {
    draw('c53b:lines', { fallback: FRESH, mode: 'preview', readOnly: true })
    for (const td of document.querySelectorAll('tbody td')) expect(cls(td)).toContain('whitespace-nowrap')
  })

  it('AC-10049.3: 칸 풍선(tips)은 td title, null · 빈 글은 title 없음', () => {
    draw('c53b:lines', { fallback: FRESH, mode: 'preview', readOnly: true })
    expect(rowsOf().map((tr) => [...tr.querySelectorAll('td')].map((td) => td.getAttribute('title')))).toEqual([
      [null, '원장 A 7일 안', null, null],
      [null, null, null, null],
    ])
  })
})

// ── 원장님별 신환·재진 치료율(c55:rates) · 원장님별 목표(c60:goals) 특수 부품(AC-10049.7 · AC-10049.8) ─────────

const RATES: RatesData = {
  rows: [
    { name: '김하늘', total: false, fresh: { text: '27.5%', value: 27.5, tip: '김하늘 신환 11/40명' }, again: { text: '64.1%', value: 64.1, tip: '김하늘 재진 250/390건' } },
    { name: '이바다', total: false, fresh: { text: '–', value: null, tip: null }, again: { text: '130.0%', value: 130, tip: null } },
    { name: '병원 전체', total: true, fresh: { text: '31.2%', value: 31.2, tip: null }, again: { text: '58.0%', value: 58, tip: null } },
  ],
}
const RATE_FALLBACK: TableModel = {
  head: ['원장님', '신환', '재진'],
  rows: [['김하늘', '27.5%', '64.1%'], ['병원 전체', '31.2%', '58.0%']],
  lefts: [0],
}
const GOALS: GoalsData = {
  rows: [
    {
      name: '김하늘',
      visits: { text: '97.6%', tip: '420건 / 목표 430건', good: false },
      newPatients: { text: '104.0%', tip: '52명 / 목표 50명', good: true },
      revenue: { text: '–', tip: '목표 없음', good: false },
    },
    {
      name: '이바다',
      visits: { text: '–', tip: null, good: false },
      newPatients: { text: '80.0%', tip: '8명 / 목표 10명', good: false },
      revenue: { text: '100.0%', tip: '3,000만원 / 목표 3,000만원', good: true },
    },
  ],
}
const GOAL_FALLBACK: TableModel = {
  head: ['원장님', '내원', '신환', '매출'],
  rows: [['김하늘', '97.6%', '104.0%', '–']],
  lefts: [0],
}
const headsOf = () => [...document.querySelectorAll('thead th')].map((th) => th.textContent)
const MODES: [string, Partial<CustomProps>][] = [
  ['통계 화면', { mode: 'stats', readOnly: false }],
  ['보고 미리 보기', { mode: 'preview', readOnly: true }],
]

describe('AC-10049.7 c55:rates 원장님별 신환·재진 치료율 표', () => {
  const drawRates = (over: Partial<CustomProps> = {}) => draw('c55:rates', { data: RATES, fallback: RATE_FALLBACK, ...over })

  it.each(MODES)('AC-10049.7: %s — 머리 원장님 · 신환 · 재진, 줄은 받은 차례(병원 전체 맨 아래)', (_name, over) => {
    drawRates(over)
    expect(document.querySelectorAll('table')).toHaveLength(1)
    expect(headsOf()).toEqual(['원장님', '신환', '재진'])
    expect(rowsOf().map((tr) => tr.querySelector('td')!.textContent)).toEqual(['김하늘', '이바다', '병원 전체'])
    expect(tdsOf(0).map((td) => td.textContent)).toEqual(['김하늘', '27.5%', '64.1%'])
  })

  it('AC-10049.7: 값 칸은 짧은 막대(바탕 bg-st-h0 · 채움 bg-accent · 폭 = min(100, 값)%) 오른쪽에 굵은 글', () => {
    drawRates()
    const td = tdsOf(0)[1]!
    const fill = td.querySelector<HTMLElement>('.bg-accent')!
    expect(fill.style.width).toBe('27.5%')
    expect(cls(fill)).toEqual(expect.arrayContaining(['absolute', 'inset-y-0', 'left-0', 'bg-accent']))
    const track = fill.parentElement!
    expect(cls(track)).toEqual(expect.arrayContaining(['relative', 'h-2', 'min-w-7', 'flex-1', 'overflow-clip', 'bg-st-h0']))
    expect(cls(track.parentElement)).toEqual(expect.arrayContaining(['flex', 'items-center', 'gap-2']))
    const text = screen.getByText('27.5%')
    expect(cls(text)).toEqual(expect.arrayContaining(['min-w-11.5', 'text-right', 'font-semibold']))
    expect(text.parentElement).toBe(track.parentElement)
    expect(track.nextElementSibling).toBe(text)
    expect(tdsOf(1)[2]!.querySelector<HTMLElement>('.bg-accent')!.style.width).toBe('100%')
  })

  it('AC-10049.7: 값이 null이면 막대 없이 글(–)만', () => {
    drawRates()
    const td = tdsOf(1)[1]!
    expect(td.textContent).toBe('–')
    expect(td.querySelector('.bg-st-h0')).toBeNull()
    expect(td.querySelector('.bg-accent')).toBeNull()
  })

  it('AC-10049.7: 병원 전체 줄은 이름 칸 font-semibold · 막대 채움 bg-st-ink-2', () => {
    drawRates()
    const [name, fresh, again] = tdsOf(2)
    expect(cls(name)).toContain('font-semibold')
    expect(cls(tdsOf(0)[0])).not.toContain('font-semibold')
    for (const td of [fresh!, again!]) {
      const fill = td.querySelector<HTMLElement>('.bg-st-ink-2')!
      expect(fill).not.toBeNull()
      expect(td.querySelector('.bg-accent')).toBeNull()
    }
    expect(fresh!.querySelector<HTMLElement>('.bg-st-ink-2')!.style.width).toBe('31.2%')
  })

  it('AC-10049.7: 칸 풍선이 있으면 그 칸 title, 없으면 title 없음', () => {
    drawRates()
    expect(rowsOf().map((tr) => [...tr.querySelectorAll('td')].map((td) => td.getAttribute('title')))).toEqual([
      [null, '김하늘 신환 11/40명', '김하늘 재진 250/390건'],
      [null, null, null],
      [null, null, null],
    ])
  })

  it.each([
    ['null', null],
    ['줄 없음', {}],
    ['칸 모양이 아님', { rows: [{ name: '김하늘', total: false, fresh: { text: '1%' }, again: null }] }],
    ['이름이 글이 아님', { rows: [{ name: 3, total: false, fresh: { text: '1%', value: 1, tip: null }, again: { text: '1%', value: 1, tip: null } }] }],
  ])('AC-10049.7: 받은 자료가 그 모양이 아니면(%s) fallback 표를 그린다', (_name, data) => {
    drawRates({ data })
    expect(document.querySelectorAll('table')).toHaveLength(1)
    expect(headsOf()).toEqual(['원장님', '신환', '재진'])
    expect(rowsOf().map((tr) => tr.querySelector('td')!.textContent)).toEqual(['김하늘', '병원 전체'])
    expect(document.querySelector('.bg-st-h0')).toBeNull()
  })

  it('AC-10049.7: 저장소를 부르지 않는다', () => {
    drawRates()
    expect(readDoctorLines).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })
})

describe('AC-10049.8 c60:goals 원장님별 목표 표', () => {
  const drawGoals = (over: Partial<CustomProps> = {}) => draw('c60:goals', { data: GOALS, fallback: GOAL_FALLBACK, ...over })

  it.each(MODES)('AC-10049.8: %s — 머리 원장님 · 내원 · 신환 · 매출, 줄은 받은 차례, 값 칸은 오른쪽 맞춤 글', (_name, over) => {
    drawGoals(over)
    expect(document.querySelectorAll('table')).toHaveLength(1)
    expect(headsOf()).toEqual(['원장님', '내원', '신환', '매출'])
    expect(rowsOf().map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))).toEqual([
      ['김하늘', '97.6%', '104.0%', '–'],
      ['이바다', '–', '80.0%', '100.0%'],
    ])
    for (const td of tdsOf(0).slice(1)) expect(cls(td)).toContain('text-right')
    expect(cls(tdsOf(0)[0])).not.toContain('text-right')
  })

  it('AC-10049.8: 채움(목표 이상)이면 font-semibold text-positive(초록), 아니면 초록이 아니다', () => {
    drawGoals()
    for (const text of ['104.0%', '100.0%']) expect(cls(screen.getByText(text))).toEqual(expect.arrayContaining(['font-semibold', 'text-positive']))
    for (const text of ['97.6%', '80.0%']) {
      const el = screen.getByText(text)
      expect(cls(el)).not.toContain('text-positive')
      expect(el.querySelector('.text-positive')).toBeNull()
    }
  })

  it('AC-10049.8: 칸 풍선이 있으면 title(목표 없음 포함), 없으면 title 없음', () => {
    drawGoals()
    expect(rowsOf().map((tr) => [...tr.querySelectorAll('td')].map((td) => td.getAttribute('title')))).toEqual([
      [null, '420건 / 목표 430건', '52명 / 목표 50명', '목표 없음'],
      [null, null, '8명 / 목표 10명', '3,000만원 / 목표 3,000만원'],
    ])
  })

  it.each([
    ['null', null],
    ['줄이 배열이 아님', { rows: 'x' }],
    ['칸이 빠짐', { rows: [{ name: '김하늘', visits: { text: '1%', tip: null, good: false } }] }],
    ['good이 참거짓이 아님', { rows: [{ name: '김하늘', visits: { text: '1%', tip: null, good: 1 }, newPatients: { text: '1%', tip: null, good: false }, revenue: { text: '1%', tip: null, good: false } }] }],
  ])('AC-10049.8: 받은 자료가 그 모양이 아니면(%s) fallback 표를 그린다', (_name, data) => {
    drawGoals({ data })
    expect(document.querySelectorAll('table')).toHaveLength(1)
    expect(rowsOf().map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))).toEqual([['김하늘', '97.6%', '104.0%', '–']])
    expect(document.querySelector('.text-positive')).toBeNull()
  })

  it('AC-10049.8: 저장소를 부르지 않는다', () => {
    drawGoals()
    expect(readDoctorLines).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })
})
