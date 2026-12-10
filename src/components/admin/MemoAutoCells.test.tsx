// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { MemoAutoListItem } from '@/lib/storage/memoAuto'
import type { LastEval } from '@/types/memoAuto'
import { autoCell, MemoAutoTds, pctCell, pctOf, sortRows, statusCell } from './MemoAutoCells'

// 관리자 · 가입 승인 · 승인 탭 메모 칸 셋(specs/memo-auto REQ-10714, design.md 11-5, 시안 ?s=admin).
// 글 정하기는 순수 함수, 칸 그리기는 MemoAutoTds. 숫자는 모두 지어낸 값이다(이름 · 차트번호 없음)

afterEach(cleanup)

const TODAY = '2026-12-10'
const EVAL: LastEval = { at: '2026-12-09', from: '2026-11-10', to: '2026-12-09', visits: 412, same: 305, first: null, warns: [] }
const FIRST_THIS_MONTH = { at: '2026-12-01', memos: 2105, made: 15, visits: 300, before: 93, after: 204 }
const FIRST_LAST_MONTH = { ...FIRST_THIS_MONTH, at: '2026-11-20' }
const WARN = { ruleId: 'HY-11', title: 'K-L 4등급 기록·무릎 X선 근거', target: 'KK062', need: 'K-L 등급', code: 'KK062', n: 40, k: 31 }
const item = (over: Partial<MemoAutoListItem> = {}): MemoAutoListItem => ({
  on: true,
  lastEval: EVAL,
  month: { v: 236, e: 63 },
  autoMonth: 4,
  undoneMonth: 0,
  asksOpen: 0,
  ...over,
})

describe('AC-10714.1 메모 설정 상태 칸 글', () => {
  it("AC-10714.1: 줄 없음 · last_eval 없음은 '아직 안 불러옴'(작은 글 없음) — 끈 줄이어도 아직 안 불러왔으면 이것", () => {
    expect(statusCell(undefined, TODAY)).toEqual({ text: '아직 안 불러옴', sub: '' })
    expect(statusCell(item({ lastEval: null }), TODAY)).toEqual({ text: '아직 안 불러옴', sub: '' })
    expect(statusCell(item({ lastEval: null, on: false }), TODAY)).toEqual({ text: '아직 안 불러옴', sub: '' })
  })

  it("AC-10714.1: 끈 의원은 '꺼 둠 · 손으로 맞춤'", () => {
    expect(statusCell(item({ on: false, asksOpen: 2 }), TODAY)).toEqual({ text: '꺼 둠 · 손으로 맞춤', sub: '' })
  })

  it("AC-10714.1: 처음 만든 기록 없이 few면 '메모 적음 · 처음 질문 기다림' + '지난 메모 {few}건'(세 자리 쉼표)", () => {
    expect(statusCell(item({ lastEval: { ...EVAL, few: 18 } }), TODAY)).toEqual({ text: '메모 적음 · 처음 질문 기다림', sub: '지난 메모 18건' })
    expect(statusCell(item({ lastEval: { ...EVAL, few: 1240 } }), TODAY).sub).toBe('지난 메모 1,240건')
  })

  it("AC-10714.1: 그 밖은 '저절로 맞추는 중' + 물음 · 경고 수를 ' · '로(있는 것만)", () => {
    expect(statusCell(item({ asksOpen: 1 }), TODAY)).toEqual({ text: '저절로 맞추는 중', sub: '물음 1개' })
    expect(statusCell(item({ lastEval: { ...EVAL, warns: [WARN] } }), TODAY)).toEqual({ text: '저절로 맞추는 중', sub: '경고 1개' })
    expect(statusCell(item({ asksOpen: 2, lastEval: { ...EVAL, first: FIRST_THIS_MONTH, warns: [WARN] } }), TODAY)).toEqual({
      text: '저절로 맞추는 중',
      sub: '물음 2개 · 경고 1개',
    })
  })

  it("AC-10714.1: 물음 · 경고가 없고 이번 달에 처음 만들었으면 '{MM/DD} 처음 만듦', 지난달이면 작은 글 없음", () => {
    expect(statusCell(item({ lastEval: { ...EVAL, first: FIRST_THIS_MONTH } }), TODAY)).toEqual({ text: '저절로 맞추는 중', sub: '12/01 처음 만듦' })
    expect(statusCell(item({ lastEval: { ...EVAL, first: FIRST_LAST_MONTH } }), TODAY)).toEqual({ text: '저절로 맞추는 중', sub: '' })
    expect(statusCell(item(), TODAY)).toEqual({ text: '저절로 맞추는 중', sub: '' })
  })

  it("AC-10714.1: 처음 만든 기록이 있으면 few가 있어도 '저절로 맞추는 중'", () => {
    expect(statusCell(item({ lastEval: { ...EVAL, few: 18, first: FIRST_LAST_MONTH } }), TODAY).text).toBe('저절로 맞추는 중')
  })
})

describe('AC-10714.2 이번 달 고친 메모 · 저절로 바뀐 것 칸 글', () => {
  it("AC-10714.2: '{p}%'(버림) + '진료 {v}번 중 {e}번', 30% 밑은 주황 아님", () => {
    expect(pctCell(item())).toEqual({ text: '26%', sub: '진료 236번 중 63번', hi: false })
    expect(pctOf(item())).toBe(26)
    expect(pctCell(item({ month: { v: 1240, e: 31 } }))).toEqual({ text: '2%', sub: '진료 1,240번 중 31번', hi: false })
  })

  it("AC-10714.2: 30% 이상이면 주황 + '! {p}%'(딱 30%도)", () => {
    expect(pctCell(item({ month: { v: 188, e: 78 } }))).toEqual({ text: '! 41%', sub: '진료 188번 중 78번', hi: true })
    expect(pctCell(item({ month: { v: 100, e: 30 } }))).toEqual({ text: '! 30%', sub: '진료 100번 중 30번', hi: true })
    expect(pctCell(item({ month: { v: 1000, e: 299 } })).hi).toBe(false) // 29.9% → 29
  })

  it("AC-10714.2: 이번 달 숫자가 없으면(줄 없음 · 달 숫자 없음 · 진료 0번) '—' — 끈 의원도 숫자가 있으면 보인다", () => {
    for (const none of [undefined, item({ month: null }), item({ month: { v: 0, e: 0 } })]) {
      expect(pctCell(none)).toEqual({ text: '—', sub: '', hi: false })
      expect(pctOf(none)).toBeNull()
    }
    expect(pctCell(item({ on: false, month: { v: 612, e: 27 } }))).toEqual({ text: '4%', sub: '진료 612번 중 27번', hi: false })
  })

  it("AC-10714.2: '저절로 바뀐 것'은 '{autoMonth}개' + 되돌림 '되돌림 {n}', 없고 이번 달 처음 만들었으면 '처음 만듦'", () => {
    expect(autoCell(item(), TODAY)).toEqual({ text: '4개', sub: '' })
    expect(autoCell(item({ undoneMonth: 1 }), TODAY)).toEqual({ text: '4개', sub: '되돌림 1' })
    expect(autoCell(item({ autoMonth: 15, lastEval: { ...EVAL, first: FIRST_THIS_MONTH } }), TODAY)).toEqual({ text: '15개', sub: '처음 만듦' })
    expect(autoCell(item({ autoMonth: 15, undoneMonth: 2, lastEval: { ...EVAL, first: FIRST_THIS_MONTH } }), TODAY)).toEqual({ text: '15개', sub: '되돌림 2' })
    expect(autoCell(item({ lastEval: { ...EVAL, first: FIRST_LAST_MONTH } }), TODAY)).toEqual({ text: '4개', sub: '' })
    expect(autoCell(item({ autoMonth: 0 }), TODAY)).toEqual({ text: '0개', sub: '' })
  })

  it("AC-10714.2: 끈 의원 · 줄 없음은 '저절로 바뀐 것'이 '—'", () => {
    expect(autoCell(item({ on: false }), TODAY)).toEqual({ text: '—', sub: '' })
    expect(autoCell(undefined, TODAY)).toEqual({ text: '—', sub: '' })
  })
})

describe('AC-10714.3 이번 달 고친 메모 차례', () => {
  const ROWS = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }]
  const LIST = new Map<string, MemoAutoListItem>([
    ['a', item({ month: null })], // —
    ['b', item({ month: { v: 100, e: 10 } })], // 10
    ['c', item({ month: { v: 100, e: 41 } })], // 41
    // d: 줄 없음 → —
    ['e', item({ month: { v: 100, e: 10 } })], // 10(b와 같음 → 지금 차례)
  ])
  const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id)

  it("AC-10714.3: 높은 차례(descending)는 큰 % 먼저, 같으면 지금 차례, '—'는 맨 아래(그 안은 지금 차례)", () => {
    expect(ids(sortRows(ROWS, LIST, 'descending'))).toEqual(['c', 'b', 'e', 'a', 'd'])
  })

  it("AC-10714.3: 낮은 차례(ascending)는 작은 % 먼저, '—'는 여전히 맨 아래", () => {
    expect(ids(sortRows(ROWS, LIST, 'ascending'))).toEqual(['b', 'e', 'c', 'a', 'd'])
  })

  it("AC-10714.6: 목록을 못 읽은 의원(null)은 세 칸 모두 '—'", () => {
    expect(statusCell(null, TODAY)).toEqual({ text: '—', sub: '' })
    expect(pctCell(null)).toEqual({ text: '—', sub: '', hi: false })
    expect(autoCell(null, TODAY)).toEqual({ text: '—', sub: '' })
    expect(pctOf(null)).toBeNull()
  })

  it('AC-10714.6: 목록이 없으면(읽기 실패 null) 지금 차례 그대로, 받은 배열은 바꾸지 않는다', () => {
    const rows = [...ROWS]
    expect(ids(sortRows(rows, null, 'descending'))).toEqual(['a', 'b', 'c', 'd', 'e'])
    sortRows(rows, LIST, 'descending')
    expect(ids(rows)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
})

describe('AC-10714.1·AC-10714.2 칸 그리기(MemoAutoTds)', () => {
  const draw = (row: MemoAutoListItem | null | undefined) => {
    render(
      <table>
        <tbody>
          <tr>
            <MemoAutoTds item={row} today={TODAY} cellClass="base-cell" />
          </tr>
        </tbody>
      </table>,
    )
    return screen.getAllByRole('cell')
  }
  const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)

  it('AC-10714.1: 칸 셋(상태 · 이번 달 고친 메모 · 저절로 바뀐 것) — 칩 없이 글, 작은 글은 다음 줄 caption muted, 숫자 칸은 오른쪽 정렬', () => {
    const cells = draw(item({ asksOpen: 2, undoneMonth: 1 }))
    expect(cells).toHaveLength(3)
    expect(cells.map((c) => c.textContent)).toEqual(['저절로 맞추는 중물음 2개', '26%진료 236번 중 63번', '4개되돌림 1'])
    for (const c of cells) expect(classes(c)).toContain('base-cell')
    for (const c of cells.slice(1)) expect(classes(c)).toEqual(expect.arrayContaining(['text-right', 'tabular-nums']))
    const sub = within(cells[0]).getByText('물음 2개')
    expect(classes(sub)).toEqual(expect.arrayContaining(['block', 'text-caption', 'text-muted']))
    expect(cells[0].querySelector('[class*="chip"], .rounded-control')).toBeNull()
  })

  it("AC-10714.2: 30% 이상은 칸 바탕 주황(bg-warning-soft) + 숫자 주황 600 '! {p}%'", () => {
    const cells = draw(item({ month: { v: 188, e: 78 } }))
    expect(classes(cells[1])).toContain('bg-warning-soft')
    const value = within(cells[1]).getByText('! 41%')
    expect(classes(value)).toEqual(expect.arrayContaining(['font-semibold', 'text-warning']))
    expect(classes(cells[0])).not.toContain('bg-warning-soft')
  })

  it("AC-10714.6: 목록을 못 읽었으면(null) 세 칸 모두 muted '—'", () => {
    const cells = draw(null)
    expect(cells.map((c) => c.textContent)).toEqual(['—', '—', '—'])
    for (const c of cells) expect(classes(within(c).getByText('—'))).toContain('text-muted')
  })

  it("AC-10714.2·AC-10714.6: 숫자 없는 칸은 muted '—'(바탕 없음)", () => {
    const cells = draw(undefined)
    expect(cells.map((c) => c.textContent)).toEqual(['아직 안 불러옴', '—', '—'])
    expect(classes(within(cells[1]).getByText('—'))).toContain('text-muted')
    expect(classes(within(cells[2]).getByText('—'))).toContain('text-muted')
    expect(classes(cells[1])).not.toContain('bg-warning-soft')
  })
})
