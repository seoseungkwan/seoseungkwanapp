// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RevisitRxGroup, RevisitTagRule } from '@/types/revisit'
import { RevisitTags, type RevisitTagsProps } from './RevisitTags'

// 꼬리표 화면 — 목록 · 더하기 · 고치기 · 지우기 확인 (spec revisit-sync REQ-9708 AC-9708.1·9708.3·9708.6·9708.7·9708.8 · AC-9702.3,
// design.md 3-8 · 9절, 시안 docs/mockups/revisit-sync ?s=tags · ?s=tags-err). 저장 층(revisitSync.ts)은 가짜로 바꾼다.
// 꼬리표 · 묶음 이름과 수는 시안의 지어낸 값이다

const store = vi.hoisted(() => ({ add: vi.fn(), update: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/storage/revisitSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/revisitSync')>()),
  addRevisitTag: store.add,
  updateRevisitTag: store.update,
  deleteRevisitTag: store.remove,
}))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))

const { RevisitStorageError } = await vi.importActual<typeof import('@/lib/storage/revisitSync')>('@/lib/storage/revisitSync')

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const GROUPS: RevisitRxGroup[] = [
  { id: 'grp-dosu', name: '도수치료', codes: ['MM101'] },
  { id: 'grp-eswt', name: '체외충격파', codes: ['MM202'] },
]
const FU: RevisitTagRule = { id: uuid(1), name: 'F/U', enabled: true, sort: 0, kind: 'fu', params: { split: 'all', days: 30, cond: false } }
const RECALL: RevisitTagRule = { id: uuid(2), name: '정기주사', enabled: true, sort: 1, kind: 'recall', params: { rule: 'all', days: 30, past: false } }
const LAPSED: RevisitTagRule = { id: uuid(3), name: '장기미방문', enabled: true, sort: 2, kind: 'lapsed', params: { months: 6 } }
const DOSU: RevisitTagRule = { id: uuid(4), name: '도수', enabled: false, sort: 3, kind: 'rx', params: { group: 'grp-dosu' } }
const BASE = [FU, RECALL, LAPSED, DOSU]
const COUNTS: Record<string, number> = { [FU.id]: 42, [RECALL.id]: 17, [LAPSED.id]: 1203, [DOSU.id]: 310 }
// 시안 ?s=tags-err의 10개
const FULL: RevisitTagRule[] = [
  ...BASE,
  { id: uuid(5), name: '충격파', enabled: true, sort: 4, kind: 'rx', params: { group: 'grp-eswt' } },
  { id: uuid(6), name: '연골주사', enabled: true, sort: 5, kind: 'recall', params: { rule: 'cartilage', days: 30, past: false } },
  { id: uuid(7), name: '비타민D', enabled: true, sort: 6, kind: 'recall', params: { rule: 'vitamin-d', days: 14, past: false } },
  { id: uuid(8), name: '주사예정', enabled: true, sort: 7, kind: 'fu', params: { split: '주사', days: 14, cond: false } },
  { id: uuid(9), name: '장기미방문1년', enabled: true, sort: 8, kind: 'lapsed', params: { months: 12 } },
  { id: uuid(10), name: '무릎주사3달', enabled: true, sort: 9, kind: 'lapsed', params: { months: 3 } },
]

const LEAD =
  '리비짓에 넣을 때 조건에 맞는 분께 꼬리표를 붙여요. 리비짓에서 꼬리표로 카톡 보낼 분을 고를 수 있어요. 조건에서 벗어난 분은 다음 넣기 때 그 꼬리표를 떼요. 꺼 둔 꼬리표는 붙이지 않아요.'
const LIMIT = '꼬리표는 10개까지예요(리비짓이 한 분께 10개까지 받아요). 쓰지 않는 꼬리표를 지우고 더해 주세요.'
const ADD_HINT = '10개까지 · 이름은 띄어쓰기 없이 20자까지'
const FOOT = '꼬리표를 더하거나 바꾸면 다음 넣기 때 붙을 분이 달라진 분을 모두 다시 넣어요. 처음 꼬리표 3개(F/U · 정기주사 · 장기미방문)도 고치고 지울 수 있어요.'
const FAILED = '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요. 오류 번호 E-REVISIT-SAVE'

function show(over: Partial<RevisitTagsProps> = {}) {
  const props = {
    rules: BASE,
    groups: GROUPS,
    counts: COUNTS,
    readOnly: false,
    onSaved: vi.fn(),
    countFor: vi.fn(async () => 42 as number | null),
    onEditorClose: vi.fn(),
    ...over,
  }
  const user = userEvent.setup()
  const view = render(<RevisitTags {...props} />)
  return { user, props, view }
}

const region = () => screen.getByRole('region', { name: '꼬리표' })
const table = () => within(region()).getByRole('table')
const bodyRows = () => within(table()).getAllByRole('row').slice(1)
const switchOf = (name: string) => screen.getByRole('switch', { name: `${name} 켜기` })
const rowOf = (name: string) => switchOf(name).closest('tr') as HTMLTableRowElement
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')
const addButton = () => screen.getByRole('button', { name: '꼬리표 더하기' })
const editor = () => screen.getByRole('group', { name: /^(새 꼬리표|‘.+’ 고치기)$/ })

beforeEach(() => {
  store.add.mockReset().mockResolvedValue(undefined)
  store.update.mockReset().mockResolvedValue(undefined)
  store.remove.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('AC-9708.1 꼬리표 목록', () => {
  it("AC-9708.1: 머리 '꼬리표' + '{N} / 10개', 설명(셋째 문장 굵게), 표 머리 켜기 | 꼬리표 | 조건 | 마지막 넣기 때 붙은 분 | (화면 읽기 글 고치기 · 지우기)", () => {
    show()
    expect(within(region()).getByRole('heading', { name: '꼬리표' })).toBeTruthy()
    expect(within(region()).getByText((_, el) => el?.textContent === '4 / 10개' && el.tagName === 'SPAN')).toBeTruthy()
    expect(screen.queryByText('다 찼어요')).toBeNull()
    const lead = within(region()).getByText((_, el) => el?.tagName === 'P' && el.textContent === LEAD)
    expect(lead.querySelector('b, strong')?.textContent).toBe('조건에서 벗어난 분은 다음 넣기 때 그 꼬리표를 떼요.')
    const heads = within(table()).getAllByRole('columnheader')
    expect(heads.map((th) => th.textContent)).toEqual(['켜기', '꼬리표', '조건', '마지막 넣기 때 붙은 분', '고치기 · 지우기'])
    expect(heads[4]!.querySelector('.sr-only')?.textContent).toBe('고치기 · 지우기')
  })

  it("AC-9708.1: 10개면 칩 '다 찼어요'(시안 ?s=tags-err)", () => {
    show({ rules: FULL })
    expect(within(region()).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '10 / 10개 다 찼어요')).toBeTruthy()
    expect(screen.getByText('다 찼어요')).toBeTruthy()
    expect(bodyRows()).toHaveLength(10)
  })

  it('AC-9708.1: 줄마다 스위치({이름} 켜기) · 이름 · 시안 조건 글 · 붙은 분 {n}명(꺼진 꼬리표는 꺼짐) · [고치기] [지우기]', () => {
    show()
    const rows = bodyRows()
    expect(rows).toHaveLength(4)
    const read = (row: HTMLElement) => cellsOf(row).map((td) => td.textContent)
    expect(read(rows[0]!)).toEqual(['', 'F/U', 'F/U 예정 · 구분 전체 · 다음 날짜가 30일 안', '42명', '고치기지우기'])
    expect(read(rows[1]!)).toEqual(['', '정기주사', '정기 주사 · 연골주사 · 비타민D · 다음 예정일이 30일 안', '17명', '고치기지우기'])
    expect(read(rows[2]!)).toEqual(['', '장기미방문', '장기 미방문 · 마지막 내원 뒤 6달 넘음', '1,203명', '고치기지우기'])
    expect(read(rows[3]!)).toEqual(['', '도수', '마지막 진료 · 처방 묶음 ‘도수치료’', '꺼짐', '고치기지우기'])
    expect(switchOf('F/U').getAttribute('aria-checked')).toBe('true')
    expect(switchOf('도수').getAttribute('aria-checked')).toBe('false')
    for (const row of rows) {
      expect(within(row).getByRole('button', { name: '고치기' })).toBeTruthy()
      expect(within(row).getByRole('button', { name: '지우기' })).toBeTruthy()
    }
  })

  it("AC-9708.1: 줄은 sort 차례, 같은 sort는 받은 차례(만든 때). 붙은 분 수가 없으면 '—', 지운 묶음은 ‘(지운 묶음)’(9절)", () => {
    const later: RevisitTagRule = { id: uuid(11), name: '신경', enabled: true, sort: 2, kind: 'rx', params: { group: 'grp-gone' } }
    show({ rules: [DOSU, LAPSED, FU, later, RECALL], counts: { [FU.id]: 42 } })
    expect(bodyRows().map((row) => cellsOf(row)[1]!.textContent)).toEqual(['F/U', '정기주사', '장기미방문', '신경', '도수'])
    expect(cellsOf(rowOf('정기주사'))[3]!.textContent).toBe('—')
    expect(cellsOf(rowOf('신경'))[2]!.textContent).toBe('마지막 진료 · 처방 묶음 ‘(지운 묶음)’')
    expect(cellsOf(rowOf('도수'))[3]!.textContent).toBe('꺼짐')
  })

  it('AC-9702.3: 꼬리표 화면만 그린다(넣기 화면 글 · 단추가 없다)', () => {
    show()
    expect(screen.queryByText('리비짓 넣기')).toBeNull()
    expect(screen.queryByRole('button', { name: '지금 넣기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '넣기' })).toBeNull()
    expect(region()).toBeTruthy()
  })

  it('AC-9708.8: 표 아래 글이 시안 그대로다', () => {
    show()
    const foot = within(region()).getByText(FOOT)
    expect(foot.tagName).toBe('P')
    expect(table().compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-9708.7 켜기 스위치', () => {
  it('AC-9708.7: 스위치를 바꾸면 바로 enabled만 저장하고(updateRevisitTag(id, {enabled})) 되면 onSaved', async () => {
    const { user, props } = show()
    await user.click(switchOf('F/U'))
    expect(switchOf('F/U').getAttribute('aria-checked')).toBe('false')
    expect(store.update).toHaveBeenCalledTimes(1)
    expect(store.update).toHaveBeenCalledWith(FU.id, { enabled: false })
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
    expect(cellsOf(rowOf('F/U'))[3]!.textContent).toBe('꺼짐')
    await user.click(switchOf('도수'))
    expect(store.update).toHaveBeenLastCalledWith(DOSU.id, { enabled: true })
    expect(switchOf('도수').getAttribute('aria-checked')).toBe('true')
  })

  it('AC-9708.7: 스위치 저장이 실패하면 되돌리고 저장 실패 줄(9절), onSaved 없음', async () => {
    store.update.mockRejectedValueOnce(new RevisitStorageError('E-REVISIT-SAVE'))
    const { user, props } = show()
    await user.click(switchOf('장기미방문'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(FAILED)
    expect(switchOf('장기미방문').getAttribute('aria-checked')).toBe('true')
    expect(props.onSaved).not.toHaveBeenCalled()
  })

  it('AC-9708.7: 저장 뒤 다시 읽은 표가 오면 그 값을 그린다', async () => {
    const { user, view, props } = show()
    await user.click(switchOf('F/U'))
    await waitFor(() => expect(props.onSaved).toHaveBeenCalled())
    view.rerender(<RevisitTags {...props} rules={[{ ...FU, enabled: false }, RECALL, LAPSED, DOSU]} />)
    expect(switchOf('F/U').getAttribute('aria-checked')).toBe('false')
    view.rerender(<RevisitTags {...props} rules={[{ ...FU, enabled: true }, RECALL, LAPSED, DOSU]} />)
    expect(switchOf('F/U').getAttribute('aria-checked')).toBe('true')
  })
})

describe('AC-9708.3 꼬리표 더하기', () => {
  it("AC-9708.3: [꼬리표 더하기](더하기 그림) 옆 글 '10개까지 · 이름은 띄어쓰기 없이 20자까지'", () => {
    show()
    expect(addButton().querySelector('svg')).not.toBeNull()
    expect(addButton().getAttribute('aria-disabled')).toBeNull()
    expect(screen.getByText(ADD_HINT)).toBeTruthy()
    expect(screen.queryByText(LIMIT)).toBeNull()
  })

  it("AC-9708.3: 누르면 표 맨 아래 새 줄(스위치 '새 꼬리표 켜기' · 이름 '새 꼬리표' · 칩 '새로 더하는 중')과 편집기 '새 꼬리표', 연 동안 [꼬리표 더하기] 막힘", async () => {
    const { user, props } = show()
    await user.click(addButton())
    const rows = bodyRows()
    const fresh = screen.getByRole('switch', { name: '새 꼬리표 켜기' }).closest('tr')!
    expect(rows.indexOf(fresh)).toBe(4)
    expect(screen.getByRole('switch', { name: '새 꼬리표 켜기' }).getAttribute('aria-checked')).toBe('true')
    expect(within(fresh).getByText('새 꼬리표')).toBeTruthy()
    expect(within(fresh).getByText('새로 더하는 중')).toBeTruthy()
    expect(editor().getAttribute('aria-label') ?? editor().textContent).toBeTruthy()
    expect(screen.getByRole('group', { name: '새 꼬리표' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '꼬리표 이름' }))
    expect(addButton().getAttribute('aria-disabled')).toBe('true')
    await user.type(screen.getByRole('textbox', { name: '꼬리표 이름' }), '충격파')
    expect(within(fresh).getByText('충격파')).toBeTruthy()
    // 새 줄 스위치는 저장 전 편집기 값만 바꾼다
    await user.click(screen.getByRole('switch', { name: '새 꼬리표 켜기' }))
    expect(screen.getByRole('switch', { name: '새 꼬리표 켜기' }).getAttribute('aria-checked')).toBe('false')
    expect(store.update).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '저장' }))
    expect(store.add).toHaveBeenCalledWith({ id: null, name: '충격파', enabled: false, kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 4 })
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('group', { name: '새 꼬리표' })).toBeNull()
    expect(screen.queryByRole('switch', { name: '새 꼬리표 켜기' })).toBeNull()
    expect(addButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-9708.3: 10개면 [꼬리표 더하기]는 aria-disabled이고 옆 글이 10개 글, 눌러도 편집기가 열리지 않는다', async () => {
    const { user } = show({ rules: FULL })
    expect(addButton().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText(LIMIT)).toBeTruthy()
    expect(screen.queryByText(ADD_HINT)).toBeNull()
    await user.click(addButton())
    expect(screen.queryByRole('group', { name: '새 꼬리표' })).toBeNull()
  })

  it('AC-9708.3: 고치는 편집기를 연 동안에도 [꼬리표 더하기]는 aria-disabled다', async () => {
    const { user } = show()
    await user.click(within(rowOf('정기주사')).getByRole('button', { name: '고치기' }))
    expect(addButton().getAttribute('aria-disabled')).toBe('true')
  })
})

describe('AC-9708.6 고치기 · 취소', () => {
  it("AC-9708.6: [고치기]면 그 줄 끝 칸 '고치는 중' + 그 아래 편집기 '‘{이름}’ 고치기', 저장되면 닫고 onSaved(다시 읽기)", async () => {
    const { user, props } = show()
    await user.click(within(rowOf('장기미방문')).getByRole('button', { name: '고치기' }))
    const row = rowOf('장기미방문')
    expect(cellsOf(row)[4]!.textContent).toBe('고치는 중')
    expect(within(row).queryByRole('button', { name: '고치기' })).toBeNull()
    const form = screen.getByRole('group', { name: '‘장기미방문’ 고치기' })
    expect(bodyRows().indexOf(form.closest('tr')!)).toBe(bodyRows().indexOf(row) + 1)
    expect((within(form).getByRole('textbox', { name: '꼬리표 이름' }) as HTMLInputElement).value).toBe('장기미방문')
    await user.click(within(within(form).getByRole('group', { name: '마지막 내원 뒤' })).getByRole('button', { name: '3달' }))
    await user.click(within(form).getByRole('button', { name: '저장' }))
    expect(store.update).toHaveBeenCalledWith(LAPSED.id, { name: '장기미방문', kind: 'lapsed', params: { months: 3 } })
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('group', { name: '‘장기미방문’ 고치기' })).toBeNull()
    expect(props.onEditorClose).toHaveBeenCalledTimes(1)
  })

  it('AC-9708.6: [취소]는 바꾼 것을 버리고 저장하지 않는다', async () => {
    const { user, props } = show()
    await user.click(within(rowOf('F/U')).getByRole('button', { name: '고치기' }))
    const name = screen.getByRole('textbox', { name: '꼬리표 이름' })
    await user.clear(name)
    await user.type(name, '바꾼이름')
    await user.click(screen.getByRole('button', { name: '취소' }))
    expect(screen.queryByRole('group', { name: '‘F/U’ 고치기' })).toBeNull()
    expect(cellsOf(rowOf('F/U'))[1]!.textContent).toBe('F/U')
    expect(store.update).not.toHaveBeenCalled()
    expect(props.onSaved).not.toHaveBeenCalled()
    expect(props.onEditorClose).toHaveBeenCalledTimes(1)
    await user.click(within(rowOf('F/U')).getByRole('button', { name: '고치기' }))
    expect((screen.getByRole('textbox', { name: '꼬리표 이름' }) as HTMLInputElement).value).toBe('F/U')
  })

  it('AC-9708.6: 편집기 맞는 분 수는 countFor로 센다', async () => {
    const countFor = vi.fn(async () => 288 as number | null)
    const { user } = show({ countFor })
    await user.click(within(rowOf('도수')).getByRole('button', { name: '고치기' }))
    await waitFor(() => expect(screen.getByText('지금 이 조건에 맞는 분 288명 · 저장하면 다음 넣기 때 리비짓에 붙여요')).toBeTruthy())
    expect(countFor).toHaveBeenCalledWith(expect.objectContaining({ id: DOSU.id, kind: 'rx', params: { group: 'grp-dosu' } }))
  })
})

describe('AC-9708.7 지우기 확인 줄', () => {
  it("AC-9708.7: [지우기]면 그 줄이 확인 줄('‘{이름}’ 꼬리표를 지울까요?' 굵게 + 떼는 글 + [지우기] [취소])로 바뀌고 [취소]면 돌아온다", async () => {
    const { user } = show()
    await user.click(within(rowOf('장기미방문')).getByRole('button', { name: '지우기' }))
    expect(screen.queryByRole('switch', { name: '장기미방문 켜기' })).toBeNull()
    const ask = screen.getByText('‘장기미방문’ 꼬리표를 지울까요?')
    expect(['B', 'STRONG']).toContain(ask.tagName)
    const row = ask.closest('tr')!
    expect(bodyRows().indexOf(row)).toBe(2)
    expect(within(row).getByText('다음 넣기 때 리비짓에서 이 꼬리표가 붙은 1,203명의 꼬리표를 떼요. 리비짓의 환자는 그대로예요.')).toBeTruthy()
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['지우기', '취소'])
    await user.click(within(row).getByRole('button', { name: '취소' }))
    expect(switchOf('장기미방문')).toBeTruthy()
    expect(store.remove).not.toHaveBeenCalled()
  })

  it('AC-9708.7: 확인 줄 [지우기]면 deleteRevisitTag(id) → 줄이 빠지고 onSaved', async () => {
    const { user, props } = show()
    await user.click(within(rowOf('도수')).getByRole('button', { name: '지우기' }))
    const row = screen.getByText('‘도수’ 꼬리표를 지울까요?').closest('tr')!
    expect(within(row).getByText('다음 넣기 때 리비짓에서 이 꼬리표가 붙은 310명의 꼬리표를 떼요. 리비짓의 환자는 그대로예요.')).toBeTruthy()
    await user.click(within(row).getByRole('button', { name: '지우기' }))
    expect(store.remove).toHaveBeenCalledWith(DOSU.id)
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('‘도수’ 꼬리표를 지울까요?')).toBeNull()
    expect(screen.queryByRole('switch', { name: '도수 켜기' })).toBeNull()
    expect(bodyRows()).toHaveLength(3)
  })

  it('AC-9708.7: 지우기가 실패하면 줄을 두고 저장 실패 줄(9절), onSaved 없음', async () => {
    store.remove.mockRejectedValueOnce(new RevisitStorageError('E-REVISIT-SAVE'))
    const { user, props } = show()
    await user.click(within(rowOf('F/U')).getByRole('button', { name: '지우기' }))
    await user.click(within(screen.getByText('‘F/U’ 꼬리표를 지울까요?').closest('tr')!).getByRole('button', { name: '지우기' }))
    expect((await screen.findByRole('alert')).textContent).toBe(FAILED)
    expect(switchOf('F/U')).toBeTruthy()
    expect(props.onSaved).not.toHaveBeenCalled()
  })

  it('AC-9708.7: 붙은 분 수가 없는 꼬리표의 확인 줄은 0명이다', async () => {
    const { user } = show({ counts: {} })
    await user.click(within(rowOf('F/U')).getByRole('button', { name: '지우기' }))
    expect(screen.getByText('다음 넣기 때 리비짓에서 이 꼬리표가 붙은 0명의 꼬리표를 떼요. 리비짓의 환자는 그대로예요.')).toBeTruthy()
  })
})

describe('AC-9708.3·AC-9708.7 보는 중 읽기만', () => {
  it('AC-9708.3·AC-9708.7: readOnly면 스위치 · [고치기] · [지우기] · [꼬리표 더하기]가 aria-disabled이고 눌러도 저장 · 편집기 · 세기가 없다', async () => {
    const { user, props } = show({ readOnly: true })
    const controls = [...screen.getAllByRole('switch'), ...within(table()).getAllByRole('button'), addButton()]
    expect(controls.length).toBe(4 + 8 + 1)
    for (const control of controls) expect(control.getAttribute('aria-disabled'), control.textContent ?? '').toBe('true')
    for (const control of controls) await user.click(control)
    expect(switchOf('F/U').getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('group', { name: /새 꼬리표|고치기$/ })).toBeNull()
    expect(screen.queryByText(/꼬리표를 지울까요/)).toBeNull()
    expect(store.update).not.toHaveBeenCalled()
    expect(store.add).not.toHaveBeenCalled()
    expect(store.remove).not.toHaveBeenCalled()
    expect(props.countFor).not.toHaveBeenCalled()
    expect(props.onSaved).not.toHaveBeenCalled()
  })
})
