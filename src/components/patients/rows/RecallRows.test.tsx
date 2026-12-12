// @vitest-environment jsdom
import { cleanup, render, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import type { RecallRow } from '@/types/patients'
import { RecallRows } from './RecallRows'

// 정기 주사 환자 줄(AC-612.1, spec kakao-alimtalk AC-11321.1 · 11321.3, 시안 docs/mockups/kakao-alimtalk ?s=pick|pickon|pickdone).
// 이름·전화·차트번호는 여기서만 그린다. 줄은 props로만 받는다. 값은 모두 지어낸 것이다
afterEach(cleanup)

const EMPTY = '이 기간에 주사 날짜가 다가온 분이 없어요. 기간을 넓혀 보세요.'
const KEY = 'r|cartilage|100|2026-11-20'
const ALL = '아직 안 보낸 분 모두 고르기'

const row = (over: Partial<RecallRow> = {}): RecallRow => ({
  key: KEY,
  ruleId: 'cartilage',
  label: '연골주사',
  months: 6,
  chart: '100',
  name: '시험가',
  phone: '010-0000-0001',
  last: '2026-05-20',
  due: '2026-11-20',
  status: '16일 남음',
  evidence: '연골주사 3차 맞음',
  contacted: false,
  ...over,
})

function draw(rows: RecallRow[], over: Partial<Parameters<typeof RecallRows>[0]> = {}) {
  const onPick = vi.fn()
  const onPickAll = vi.fn()
  const onUndo = vi.fn()
  const view = render(
    <RecallRows rows={rows} picked={new Set()} onPick={onPick} onPickAll={onPickAll} onUndo={onUndo} busyKeys={new Set()} markErrors={new Map()} emptyText={EMPTY} {...over} />,
  )
  const table = within(view.getByRole('table'))
  const lines = () => table.getAllByRole('row').slice(1)
  return { ...view, onPick, onPickAll, onUndo, table, lines, cells: (at = 0) => [...lines()[at]!.querySelectorAll('td')] }
}
const box = (t: ReturnType<typeof draw>, name: string) => t.table.getByRole<HTMLInputElement>('checkbox', { name })

describe('RecallRows: 표', () => {
  it('AC-11321.1 · AC-612.1 칸은 고르기 · 종류 · 이름 · 전화 · 마지막 주사 · 다음 예정일 · 상태 · 근거 문구 · 보냄 차례다. props로 받은 값만 그린다', () => {
    const t = draw([row()])
    const heads = t.table.getAllByRole('columnheader')
    expect(heads.map((th) => th.textContent)).toEqual(['', '종류', '이름', '전화', '마지막 주사', '다음 예정일', '상태', '근거 문구', '보냄'])
    expect(within(heads[0]!).getByRole('checkbox', { name: ALL })).toBeTruthy()
    expect(t.cells().map((td) => td.textContent)).toEqual([
      '',
      '연골주사 6개월마다',
      '시험가',
      '010-0000-0001',
      '5월 20일 (수)',
      '11월 20일 (금)',
      '16일 남음',
      '연골주사 3차 맞음',
      '',
    ])
    expect(within(t.cells()[0]!).getByRole('checkbox', { name: '시험가 고르기' })).toBeTruthy()
  })

  it('AC-612.1 차트번호는 목업에 칸이 없어 그리지 않는다(글자·속성 모두)', () => {
    const t = draw([row({ chart: '987654', key: 'r|cartilage|x|2026-11-20' })])
    expect(t.container.innerHTML).not.toContain('987654')
  })

  it('AC-612.1 근거 문구는 전체를 title로 두고 넘치면 overflow-clip으로 자른다(overflow-hidden 아님, 프로젝트 규칙)', () => {
    const long = '연골주사 3차 맞고 다음에 다시 보기로 함'
    const cell = draw([row({ evidence: long })]).table.getByText(long)
    expect(cell.getAttribute('title')).toBe(long)
    const classes = cell.className.split(/\s+/)
    expect(classes).toContain('text-ellipsis')
    expect(classes).toContain('overflow-clip')
    expect(classes).not.toContain('overflow-hidden')
  })

  it('AC-612.1 상태는 Worker 글자 그대로 보이고 색만으로 나타내지 않는다: 지남 N일은 주의, 오늘은 강조, N일 남음은 글자만', () => {
    const t = draw([row({ key: 'a', status: '지남 5일' }), row({ key: 'b', status: '오늘' }), row({ key: 'c', status: '16일 남음' })])
    expect(t.table.getByText('지남 5일').className).toBe(ds.chip.warning)
    expect(t.table.getByText('오늘').className).toBe(ds.chip.accent)
    expect(t.table.getByText('16일 남음').className).not.toContain('bg-')
  })

  it('AC-612.1 전화가 없으면 "번호 없음"', () => {
    expect(draw([row({ phone: '' })]).cells()[3]!.textContent).toBe('번호 없음')
  })

  it('AC-612.4 줄이 없으면 안내 한 줄뿐이고 머리 체크는 눌리지 않는다', () => {
    const t = draw([])
    expect(t.cells()).toHaveLength(1)
    expect(t.cells()[0]!.textContent).toBe(EMPTY)
    expect(t.cells()[0]!.getAttribute('colspan')).toBe('9')
    expect(box(t, ALL).disabled).toBe(true)
  })

  it('AC-11321.1 모양은 PC 표 하나뿐이다(폰 전용 목록이 없고, 좁으면 표 칸만 옆으로 밀린다)', () => {
    const t = draw([row()])
    expect(t.queryByRole('list')).toBeNull()
    expect(t.container.innerHTML).not.toContain('max-md:hidden')
    expect(t.getByRole('table').parentElement!.className).toContain('overflow-x-auto')
  })

  it('AC-9606.5 revisit이 참인 줄은 이름 옆에 초록 칩 `리비짓에 넣음`이 있고, 거짓·없음이면 이름만이다', () => {
    const t = draw([row({ key: 'a', name: '넣은분', revisit: true }), row({ key: 'b', name: '안넣은분', revisit: false }), row({ key: 'c', name: '모름분' })])
    expect(t.cells(0)[2]!.textContent).toBe('넣은분리비짓에 넣음')
    expect(within(t.cells(0)[2]!).getByText('리비짓에 넣음').className).toBe(ds.chip.positive)
    expect([t.cells(1)[2]!.textContent, t.cells(2)[2]!.textContent]).toEqual(['안넣은분', '모름분'])
  })
})

describe('RecallRows: 고르기', () => {
  it('AC-11321.1 체크는 고른 것(picked) 그대로다. 누르면 줄 열쇠와 반대 값으로 onPick만 부른다. 고른 줄은 파란 바탕이다', async () => {
    const user = userEvent.setup()
    const t = draw([row(), row({ key: 'b', name: '고른분' })], { picked: new Set(['b']) })
    expect([box(t, '시험가 고르기').checked, box(t, '고른분 고르기').checked]).toEqual([false, true])
    expect(t.lines().map((tr) => tr.className.includes('bg-accent-soft'))).toEqual([false, true])
    await user.click(box(t, '시험가 고르기'))
    await user.click(box(t, '고른분 고르기'))
    expect(t.onPick.mock.calls).toEqual([
      [KEY, true],
      ['b', false],
    ])
    expect(t.onUndo).not.toHaveBeenCalled()
  })

  it('AC-11321.1 머리 체크는 아직 안 보낸 분이 모두 골라졌을 때만 켜지고, 누르면 모두 고르기 · 풀기다', async () => {
    const user = userEvent.setup()
    const rows = [row({ key: 'a' }), row({ key: 'b', name: '둘' }), row({ key: 'c', name: '보낸분', contacted: true, contactedOn: '2026-12-11' })]
    const t = draw(rows, { picked: new Set(['a']) })
    expect(box(t, ALL).checked).toBe(false)
    await user.click(box(t, ALL))
    expect(t.onPickAll.mock.calls).toEqual([[true]])
    cleanup()
    const u = draw(rows, { picked: new Set(['a', 'b']) })
    expect(box(u, ALL).checked).toBe(true)
    await user.click(box(u, ALL))
    expect(u.onPickAll.mock.calls).toEqual([[false]])
    cleanup()
    const v = draw([rows[2]!])
    expect([box(v, ALL).checked, box(v, ALL).disabled]).toEqual([false, true])
  })
})

describe('RecallRows: 보냄', () => {
  const SENT = row({ key: 'b', name: '보낸분', contacted: true, contactedOn: '2026-12-14' })

  it('AC-11321.3 표시한 줄은 초록 칩 `12월 14일 보냄`과 [되돌리기]이고, 누르면 그 줄 열쇠로 onUndo를 부른다', async () => {
    const user = userEvent.setup()
    const t = draw([row(), SENT])
    const cell = t.cells(1)[8]!
    expect(cell.textContent).toBe('12월 14일 보냄되돌리기')
    expect(within(cell).getByText('12월 14일 보냄').className).toBe(ds.chip.positive)
    await user.click(within(cell).getByRole('button', { name: '보낸분 보냄 되돌리기' }))
    expect(t.onUndo).toHaveBeenCalledExactlyOnceWith('b')
    expect(t.onPick).not.toHaveBeenCalled()
  })

  it('AC-11321.3 표시한 날을 모르면 `보냄`만이다', () => {
    expect(within(draw([{ ...SENT, contactedOn: undefined }]).cells()[8]!).getByText('보냄')).toBeTruthy()
  })

  it('AC-11321.3 저장 답을 기다리는 줄은 [되돌리기] 대신 `저장 중`이다', () => {
    const t = draw([SENT], { busyKeys: new Set(['b']) })
    expect(t.cells()[8]!.textContent).toBe('12월 14일 보냄저장 중')
    expect(t.table.queryByRole('button')).toBeNull()
  })

  it('AC-11321.3 저장 실패 줄은 그 줄 바로 아래에 글과 오류 번호를 보인다', () => {
    const t = draw([SENT, row({ name: '다른분' })], { markErrors: new Map([['b', 'E-STORE-FAILED']]) })
    const [first, error, second] = t.lines()
    expect(first!.textContent).toContain('보낸분')
    expect(error!.textContent).toBe('보냄을 저장하지 못했어요. 다시 눌러 주세요.오류 번호 E-STORE-FAILED')
    expect(second!.textContent).toContain('다른분')
    expect(error!.querySelectorAll('td')[1]!.getAttribute('colspan')).toBe('8')
  })
})
