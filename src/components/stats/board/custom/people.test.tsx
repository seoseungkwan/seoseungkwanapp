// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import type { SavedDoctorLine } from '@/types/db'
import type { BoardCtx, TableModel } from '@/types/statsBoard'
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
  it('AC-10015.1: 부품 열쇠 둘은 항목 id로 시작한다', () => {
    expect(Object.keys(CUSTOM).sort()).toEqual(['c53b:lines', 'c53d:lines'])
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

describe('AC-10047.2 총 투여량 칸 두 줄', () => {
  const DOSE: TableModel = {
    head: ['원장님', 'LA358'],
    rows: [
      ['원장 A', '555.0 · 222건 · 한 번 평균 2.5'],
      ['원장 B', '0건'],
    ],
    lefts: [0],
  }

  it('AC-10047.2: 53d 칸은 첫 ` · ` 앞(양)을 굵은 윗줄, 뒤를 작은 흐린 아랫줄로 · ` · ` 없는 글과 원장님 이름은 한 줄', () => {
    draw('c53d:lines', { fallback: DOSE, mode: 'preview', readOnly: true })
    const top = screen.getByText('555.0')
    expect(top.className).toContain('block')
    expect(top.className).toContain('font-semibold')
    const sub = screen.getByText('222건 · 한 번 평균 2.5')
    expect(sub.className).toContain('block')
    expect(sub.className).toContain('text-caption')
    expect(sub.className).toContain('text-muted')
    expect(top.closest('td')).toBe(sub.closest('td'))
    expect(screen.getByText('0건').tagName).toBe('TD')
    expect(screen.getByText('원장 A').tagName).toBe('TD')
  })

  it('AC-10047.2: 53b(신환 재방문) 표는 나누지 않는다', () => {
    draw('c53b:lines', { fallback: { ...TABLE, rows: [['7일 안', '40.0% · 4/10명', '–']] }, mode: 'preview', readOnly: true })
    expect(screen.getByText('40.0% · 4/10명').tagName).toBe('TD')
  })
})
