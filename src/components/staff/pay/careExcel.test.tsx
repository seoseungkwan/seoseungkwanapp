// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IncentiveBook } from '@/lib/staff/incentiveExcel'
import { careDb, payDb, renderPay } from './payTestKit'

// 인센티브 화면 [엑셀로 받기] (incentive-items AC-13807.4). 가짜 저장 층 · 2026년 11월. 내려받기는 가짜로 바꿔 만든 줄만 본다

const files = vi.hoisted(() => ({ list: [] as IncentiveBook[], fail: false }))
vi.mock('@/lib/staff/incentiveExcel', async (load) => ({
  ...(await load<typeof import('@/lib/staff/incentiveExcel')>()),
  downloadIncentiveExcel: (book: IncentiveBook) => {
    if (files.fail) throw new Error('xlsx')
    files.list.push(book)
  },
}))

beforeEach(() => {
  files.list = []
  files.fail = false
  window.history.replaceState(null, '', '/staff/pay')
})
afterEach(cleanup)

const GET = '엑셀로 받기'
const FAILED = '오류 번호 E-STAFF-EXCEL-FAILED'
const COUNTS = { 'lee-s2': 24, 'lee-s3': 31, 'park-s2': 18, 'lee-m3': 14, 'choi-m3': 3 }
const press = async (name: string, root: HTMLElement = document.body) => {
  await act(async () => {
    fireEvent.click(within(root).getByRole('button', { name }))
  })
}
const sums = (book: IncentiveBook) => book.sheets[0].rows.at(-1)!

describe('AC-13807.4: [엑셀로 받기]', () => {
  it('AC-13807.4: 화면의 사람별 합계와 같은 숫자로 그달 파일을 받고, 저장 층은 부르지 않는다', async () => {
    const { calls } = renderPay({ db: careDb(COUNTS), part: 'incentive' })
    const total = await screen.findByRole('table', { name: '사람별 합계 표' })
    const before = calls.length
    await press(GET)
    expect(files.list).toHaveLength(1)
    expect(files.list[0].fileName).toBe('2026-11 인센티브 (○○정형외과).xlsx')
    const shown = [...total.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent))
    const rows = files.list[0].sheets[0].rows
    const at = rows.findIndex((row) => row[0] === '사람별 합계') + 2
    const made = rows.slice(at, -1).map(([name, , ...nums]) => [name, ...nums.map((n) => Number(n).toLocaleString('en-US'))])
    expect(made).toEqual(shown)
    expect(calls).toHaveLength(before)
  })

  it('AC-13807.4: 막 적은 건수도 저장이 끝나기 앞에 들어간다', async () => {
    const wait = new Promise<void>(() => {}) // 저장이 끝나지 않는다
    renderPay({ db: careDb(COUNTS, { waits: new Map([['savePayLine', wait]]) }), part: 'incentive' })
    const input = (await screen.findByRole('textbox', { name: '박서연 충격파 3000타 건수' })) as HTMLInputElement
    await press(GET)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value: '10' } })
    fireEvent.blur(input)
    await press(GET)
    // 70,000원 × 8% × 10건
    expect((sums(files.list[1]).at(-1) as number) - (sums(files.list[0]).at(-1) as number)).toBe(56_000)
  })

  it('AC-13807.4: 만들지 못하면 E-STAFF-EXCEL-FAILED가 이 칸에만 보이고, 다시 되면 사라진다', async () => {
    renderPay({ db: careDb(COUNTS), part: 'incentive' })
    await screen.findByRole('table', { name: '사람별 합계 표' })
    files.fail = true
    await press(GET)
    expect(screen.getByText(FAILED)).toBeTruthy()
    const menu = screen.getByRole('group', { name: '급여 안 메뉴' })
    await press('이달 급여', menu)
    expect(screen.queryByText(FAILED)).toBeNull()
    await press('인센티브', menu)
    files.fail = false
    await press(GET)
    expect(files.list).toHaveLength(1)
    expect(screen.queryByText(FAILED)).toBeNull()
  })

  it('AC-13807.4: 치료 항목 없이 건당 · 매출 %만 있어도 받고, 아무도 없으면 단추가 없다', async () => {
    renderPay({ part: 'incentive' })
    await screen.findByRole('table', { name: '인센티브 실적 표' })
    await press(GET)
    expect(sums(files.list[0])).toEqual(['합계', null, 995_000, 995_000])
    cleanup()
    const db = payDb({ rules: [] })
    db.lines = db.lines.map((line) => ({ ...line, incentives: [] }))
    renderPay({ db, part: 'incentive' })
    await waitFor(() => expect(screen.getByRole('button', { name: '인센티브 규칙 고치기' })).toBeTruthy())
    expect(screen.queryByRole('button', { name: GET })).toBeNull()
  })
})
