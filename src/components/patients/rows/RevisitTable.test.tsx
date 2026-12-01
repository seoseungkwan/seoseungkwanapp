// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ESLint } from 'eslint'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { REVISIT_COLUMNS, type RevisitColumn } from '@/lib/patients/revisit'
import { RevisitTable, type RevisitTableRow } from './RevisitTable'

// 리비짓 캘린더용 표(spec patients-excel AC-9604.6·AC-9605.1~9605.4, 시안 revisitPanel .et). 환자 줄 울타리 안이다:
// 줄·색 판단은 props로만 받고 고침·[다음 진료일로]·×·[줄 더하기]는 콜백으로만 올린다. 이름·전화·차트번호는 모두 지어낸 값이다
afterEach(cleanup)

const cells = (over: Partial<Record<RevisitColumn, string>> = {}): Record<RevisitColumn, string> => ({
  진료상태: '예약 예정',
  이름: '김하늘',
  전화번호: '01000001101',
  주민등록번호: '',
  차트번호: '1042',
  예약일자: '2026-12-02',
  예약시간: '',
  진료항목: '주사',
  담당자: '',
  메모: '',
  ...over,
})

const row = (over: Partial<RevisitTableRow> = {}): RevisitTableRow => ({
  id: 'f|1|1042|2026-12-02',
  cells: cells(),
  note: '2주 뒤 주사 예정',
  changed: [],
  problems: [],
  offDay: false,
  notMobile: false,
  ...over,
})

function draw(rows: RevisitTableRow[], noteHead = '원장님이 쓴 말') {
  const on = { onEdit: vi.fn(), onNextOpen: vi.fn(), onRemove: vi.fn(), onAdd: vi.fn() }
  const view = render(<RevisitTable rows={rows} noteHead={noteHead} {...on} />)
  return { ...view, ...on, table: within(screen.getByRole('table')) }
}

const HEADS = ['진료상태', '이름', '전화번호', '주민등록번호', '차트번호', '예약일자', '예약시간', '진료항목', '담당자', '메모']

describe('RevisitTable 칸 머리·글 칸 (AC-9604.6·AC-9605.1)', () => {
  it('AC-9604.6: 칸 머리는 리비짓 10칸 · 원장님이 쓴 말 (파일에 안 들어감) · 빼기(화면 읽기 글만) 차례다', () => {
    const t = draw([row()])
    const heads = t.table.getAllByRole('columnheader')
    expect(heads.map((th) => th.textContent)).toEqual([...HEADS, '원장님이 쓴 말 (파일에 안 들어감)', '빼기'])
    expect(HEADS).toEqual([...REVISIT_COLUMNS])
    expect(heads.at(-1)!.querySelector('.sr-only')?.textContent).toBe('빼기')
  })

  it('AC-9604.6: 정기 주사는 마지막 글 칸 머리가 근거 문구 (파일에 안 들어감)이다', () => {
    const t = draw([row()], '근거 문구')
    expect(t.table.getAllByRole('columnheader').map((th) => th.textContent)).toContain('근거 문구 (파일에 안 들어감)')
  })

  it('AC-9604.6: 마지막 글 칸은 그 줄의 근거 문구를 고칠 수 없게 보이고 전체를 title로 둔다', () => {
    const t = draw([row({ note: '아프면 2주 뒤 주사 다시' })])
    const cell = t.table.getByText('아프면 2주 뒤 주사 다시')
    expect(cell.tagName).toBe('TD')
    expect(cell.getAttribute('title')).toBe('아프면 2주 뒤 주사 다시')
    expect(within(cell).queryByRole('textbox')).toBeNull()
  })

  it('AC-9604.6: 표는 PC 폭(고정 칸 폭)이고 감싸개만 옆으로 밀린다', () => {
    const t = draw([row()])
    const table = screen.getByRole('table')
    expect(table.className).toMatch(/\btable-fixed\b/)
    expect(table.className).toMatch(/\bmin-w-270\b/)
    // 차트번호 7자리 이상·주민등록번호 자리 글('예: 900101-1******')·'시간 미정'이 잘리지 않는 폭
    const widths = Array.from(table.querySelectorAll('thead th')).map((th) => th.className)
    expect(widths.some((c) => /\bw-24\b/.test(c))).toBe(true)
    expect(widths.some((c) => /\bw-36\b/.test(c))).toBe(true)
    expect(table.parentElement!.className).toMatch(/\boverflow-x-auto\b/)
    // 칸 안 sr-only 이름표(absolute)가 감싸개 밖 페이지를 넓히지 않게 감싸개가 기준 상자다
    expect(table.parentElement!.className).toMatch(/\brelative\b/)
    expect(t.container.querySelector('[class*="max-md:hidden"]')).toBeNull()
  })

  it('AC-9605.1: 10칸 모두 글 칸이고 이름표는 {이름} {칸 이름}, 100자까지다', () => {
    const t = draw([row()])
    for (const head of HEADS) {
      const input = t.table.getByRole('textbox', { name: `김하늘 ${head}` }) as HTMLInputElement
      expect(input.type, head).toBe('text')
      expect(input.maxLength, head).toBe(100)
    }
    expect(t.table.getAllByRole('textbox')).toHaveLength(10)
    expect((t.table.getByRole('textbox', { name: '김하늘 예약일자' }) as HTMLInputElement).value).toBe('2026-12-02')
    expect((t.table.getByRole('textbox', { name: '김하늘 차트번호' }) as HTMLInputElement).value).toBe('1042')
  })

  it('AC-9605.1: 주민등록번호 자리 글은 `예: 900101-1******`, 예약시간은 `시간 미정`이다', () => {
    const t = draw([row()])
    expect(t.table.getByRole('textbox', { name: '김하늘 주민등록번호' }).getAttribute('placeholder')).toBe('예: 900101-1******')
    expect(t.table.getByRole('textbox', { name: '김하늘 예약시간' }).getAttribute('placeholder')).toBe('시간 미정')
  })

  it('AC-9605.1: 이름이 빈 줄(더한 줄)은 이름표가 `새 줄 {칸 이름}`이다', () => {
    const t = draw([row({ id: 'n1', cells: cells({ 이름: '' }) })])
    expect(t.table.getByRole('textbox', { name: '새 줄 진료상태' })).toBeTruthy()
    expect(t.table.getByRole('button', { name: '새 줄 줄 빼기' })).toBeTruthy()
  })

  it('AC-9605.1: 칸을 고치면 줄 id · 칸 이름 · 새 값을 올린다', () => {
    const t = draw([row()])
    fireEvent.change(t.table.getByRole('textbox', { name: '김하늘 예약시간' }), { target: { value: '14:30' } })
    expect(t.onEdit).toHaveBeenCalledWith('f|1|1042|2026-12-02', '예약시간', '14:30')
  })

  it('AC-9605.1: 고친 칸(changed)만 파란 테두리·바탕이고 다른 칸은 보통이다', () => {
    const t = draw([row({ changed: ['진료항목'] })])
    const item = t.table.getByRole('textbox', { name: '김하늘 진료항목' })
    expect(item.className).toMatch(/\bborder-accent\b/)
    expect(item.className).toMatch(/\bbg-accent-soft\b/)
    const memo = t.table.getByRole('textbox', { name: '김하늘 메모' })
    expect(memo.className).not.toMatch(/\bbg-accent-soft\b/)
    expect(memo.className).not.toMatch(/\bborder-accent\b/)
  })
})

describe('RevisitTable 노란 칸·빨간 칸 (AC-9605.3·AC-9605.4·AC-9605.6)', () => {
  it('AC-9605.3: 쉬는 날(offDay)이면 예약일자 칸이 노란 바탕·테두리이고 아래 [다음 진료일로]가 줄 id를 올린다', async () => {
    const t = draw([row({ offDay: true, cells: cells({ 예약일자: '2026-12-06' }) })])
    const date = t.table.getByRole('textbox', { name: '김하늘 예약일자' })
    expect(date.className).toMatch(/\bborder-warning\b/)
    expect(date.closest('td')!.className).toMatch(/\bbg-warning-soft\b/)
    await userEvent.setup().click(t.table.getByRole('button', { name: '다음 진료일로' }))
    expect(t.onNextOpen).toHaveBeenCalledWith('f|1|1042|2026-12-02')
  })

  it('AC-9605.3: 쉬는 날이 아니면 노란 칸·[다음 진료일로]가 없다', () => {
    const t = draw([row()])
    expect(t.table.queryByRole('button', { name: '다음 진료일로' })).toBeNull()
    expect(t.container.innerHTML).not.toMatch(/bg-warning-soft/)
  })

  it('AC-9605.4: 휴대폰이 아니면(notMobile) 전화번호 칸이 빨간 바탕·테두리이고 아래 `휴대폰 아님`이다', () => {
    const t = draw([row({ notMobile: true, cells: cells({ 전화번호: '020001105' }) })])
    const phone = t.table.getByRole('textbox', { name: '김하늘 전화번호' })
    expect(phone.getAttribute('aria-invalid')).toBe('true')
    expect(phone.className).toMatch(/\bborder-negative\b/)
    expect(phone.closest('td')!.className).toMatch(/\bbg-negative-soft\b/)
    expect(within(phone.closest('td')!).getByText('휴대폰 아님')).toBeTruthy()
  })

  it('AC-9605.4: 휴대폰이면 빨간 칸·`휴대폰 아님`이 없다', () => {
    const t = draw([row()])
    expect(t.table.queryByText('휴대폰 아님')).toBeNull()
    expect(t.table.getByRole('textbox', { name: '김하늘 전화번호' }).getAttribute('aria-invalid')).toBeNull()
  })

  it('AC-9605.6: 칸 문제(problems)인 칸은 빨간 칸(aria-invalid)이다. 고친 칸이어도 빨강이 먼저다', () => {
    const t = draw([row({ problems: ['이름', '예약시간'], changed: ['예약시간'], cells: cells({ 이름: '', 예약시간: '9시' }) })])
    const name = t.table.getByRole('textbox', { name: '새 줄 이름' })
    const time = t.table.getByRole('textbox', { name: '새 줄 예약시간' })
    for (const input of [name, time]) {
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(input.className).toMatch(/\bborder-negative\b/)
      expect(input.className).not.toMatch(/\bborder-accent\b/)
      expect(input.closest('td')!.className).toMatch(/\bbg-negative-soft\b/)
    }
    expect(t.table.getByRole('textbox', { name: '새 줄 예약일자' }).getAttribute('aria-invalid')).toBeNull()
  })
})

describe('RevisitTable 줄 더하기·빼기 (AC-9605.2)', () => {
  it('AC-9605.2: 줄마다 × 단추(`{이름} 줄 빼기`)가 그 줄 id를 올린다', async () => {
    const t = draw([row(), row({ id: 'f|2|2213|2026-12-03', cells: cells({ 이름: '박서준' }) })])
    await userEvent.setup().click(t.table.getByRole('button', { name: '박서준 줄 빼기' }))
    expect(t.onRemove).toHaveBeenCalledWith('f|2|2213|2026-12-03')
  })

  it('AC-9605.2: 표 맨 아래 [줄 더하기]가 onAdd를 부른다', async () => {
    const t = draw([row()])
    const add = t.table.getByRole('button', { name: '줄 더하기' })
    expect(t.table.getAllByRole('row').at(-1)!.contains(add)).toBe(true)
    await userEvent.setup().click(add)
    expect(t.onAdd).toHaveBeenCalledTimes(1)
  })

  it('AC-9605.2: 줄 차례는 받은 차례 그대로다', () => {
    const t = draw([row({ id: 'a', cells: cells({ 이름: '가' }) }), row({ id: 'b', cells: cells({ 이름: '나' }) }), row({ id: 'n1', cells: cells({ 이름: '' }) })])
    const names = t.table.getAllByRole('textbox').filter((input) => input.getAttribute('aria-label')!.endsWith(' 이름')).map((input) => (input as HTMLInputElement).value)
    expect(names).toEqual(['가', '나', ''])
  })
})

// ── 울타리(AC-9608.2): 새 환자 줄 파일 둘은 eslint 환자 줄 울타리를 그대로 지난다 ──
// jsdom에서는 import.meta.url이 file: 주소가 아니다. 시험은 저장소 뿌리에서 돈다(Icon.test.tsx와 같다)
const ROOT = process.cwd()
const FENCED = ['src/components/patients/rows/RevisitTable.tsx', 'src/components/patients/rows/RevisitUndecided.tsx']

describe('AC-9608.2 rows/Revisit*.tsx — 환자 줄 울타리', () => {
  it(
    'AC-9608.2: 두 파일은 eslint(환자 줄 울타리)에 걸리는 것이 없고, 같은 자리의 네트워크·console·저장소·supabase는 막힌다',
    async () => {
      const eslint = new ESLint({ cwd: ROOT })
      const results = await eslint.lintFiles(FENCED)
      expect(results).toHaveLength(2)
      expect(results.flatMap((r) => r.messages.map((m) => `${r.filePath}:${m.line} ${m.ruleId} ${m.message}`))).toEqual([])
      for (const filePath of FENCED) {
        const [result] = await eslint.lintText("fetch('x')\nconsole.log(1)\nlocalStorage.getItem('k')\nimport { supabaseBrowser } from '@/lib/supabase/browser'\n", { filePath })
        const rules = result!.messages.filter((m) => m.severity === 2).map((m) => m.ruleId)
        expect(rules, filePath).toEqual(expect.arrayContaining(['no-restricted-globals', 'no-console', 'no-restricted-imports']))
      }
    },
    120_000,
  )
})
