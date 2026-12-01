// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NEW_TAG_DRAFT } from '@/lib/revisit/tags'
import type { RevisitRxGroup, RevisitTagDraft, RevisitTagRule } from '@/types/revisit'
import { TagEditor, type TagEditorProps } from './TagEditor'

// 꼬리표 편집기 (spec revisit-sync REQ-9708 AC-9708.4·9708.5·9708.6, design.md 3-8 · 9절, 시안 ?s=tags · ?s=tags-err).
// 저장 층(revisitSync.ts)은 가짜로 바꾼다(실제 Supabase에 붙지 않는다). 맞는 분 수는 countFor 흉내로 준다(도우미 없음).
// 꼬리표 이름 · 묶음 이름은 지어낸 값이다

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
const RULES: RevisitTagRule[] = [
  { id: uuid(1), name: 'F/U', enabled: true, sort: 0, kind: 'fu', params: { split: 'all', days: 30, cond: false } },
  { id: uuid(2), name: '정기주사', enabled: true, sort: 1, kind: 'recall', params: { rule: 'all', days: 30, past: false } },
  { id: uuid(3), name: '장기미방문', enabled: true, sort: 2, kind: 'lapsed', params: { months: 6 } },
  { id: uuid(4), name: '도수', enabled: false, sort: 3, kind: 'rx', params: { group: 'grp-dosu' } },
]

const COUNT_TEXT = (n: string) => `지금 이 조건에 맞는 분 ${n}명 · 저장하면 다음 넣기 때 리비짓에 붙여요`
const COUNTING = '지금 이 조건에 맞는 분을 세는 중… · 저장하면 다음 넣기 때 리비짓에 붙여요'
const NO_COUNT = '저장하면 다음 넣기 때 리비짓에 붙여요'
const FIX_HINT = '이름을 고치면 저장할 수 있어요'
const LIMIT = '꼬리표는 10개까지예요(리비짓이 한 분께 10개까지 받아요). 쓰지 않는 꼬리표를 지우고 더해 주세요.'
const SAME = '같은 이름의 꼬리표가 이미 있어요.'
const FAILED = '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요. 오류 번호 E-REVISIT-SAVE'

const newDraft = (): RevisitTagDraft => ({ ...NEW_TAG_DRAFT, params: { ...NEW_TAG_DRAFT.params } }) as RevisitTagDraft
const draftOf = ({ id, name, enabled, kind, params }: RevisitTagRule): RevisitTagDraft =>
  JSON.parse(JSON.stringify({ id, name, enabled, kind, params })) as RevisitTagDraft

type Over = Partial<Omit<TagEditorProps, 'draft' | 'onChange'>> & { start?: RevisitTagDraft }

/** 편집기를 부른 쪽처럼 draft를 쥐고 있는 틀 */
function Harness({ start, ...props }: Omit<TagEditorProps, 'draft' | 'onChange'> & { start: RevisitTagDraft }) {
  const [draft, setDraft] = useState(start)
  return <TagEditor {...props} draft={draft} onChange={setDraft} />
}

function show(over: Over = {}) {
  const props = {
    original: null,
    rules: RULES,
    groups: GROUPS,
    countFor: vi.fn(async () => 42 as number | null),
    onSaved: vi.fn(),
    onCancel: vi.fn(),
    ...over,
  }
  const start = over.start ?? (props.original ? draftOf(props.original) : newDraft())
  const user = userEvent.setup()
  render(<Harness {...props} start={start} />)
  return { user, props }
}

const nameBox = () => screen.getByRole('textbox', { name: '꼬리표 이름' }) as HTMLInputElement
const saveButton = () => screen.getByRole('button', { name: '저장' })
const cancelButton = () => screen.getByRole('button', { name: '취소' })
const kinds = () => screen.getByRole('radiogroup', { name: '조건' })
const radio = (name: string) => within(kinds()).getByRole('radio', { name })
const describedText = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')

async function typeName(user: ReturnType<typeof userEvent.setup>, value: string) {
  await user.clear(nameBox())
  if (value !== '') await user.type(nameBox(), value)
}

beforeEach(() => {
  store.add.mockReset().mockResolvedValue(undefined)
  store.update.mockReset().mockResolvedValue(undefined)
  store.remove.mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('AC-9708.4 이름 칸 · 세는 글 · 막는 글 넷', () => {
  it("AC-9708.4: 새 꼬리표 편집기 제목 '새 꼬리표', 이름 칸 '꼬리표 이름', 세는 글은 코드 포인트로 센 '{n} / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요'", async () => {
    const { user } = show()
    expect(screen.getByRole('group', { name: '새 꼬리표' })).toBeTruthy()
    expect(nameBox().value).toBe('')
    expect(screen.getByText('0 / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요')).toBeTruthy()
    await typeName(user, '충격파😀')
    expect(screen.getByText('4 / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요')).toBeTruthy()
  })

  it("AC-9708.4: 빈 이름이면 '꼬리표 이름을 넣어 주세요.'(그림과 함께) · 칸 aria-invalid · [저장] aria-disabled + '이름을 고치면 저장할 수 있어요'", async () => {
    const { user, props } = show()
    const error = screen.getByText('꼬리표 이름을 넣어 주세요.')
    expect(error.querySelector('svg')).not.toBeNull()
    expect(nameBox().getAttribute('aria-invalid')).toBe('true')
    expect(describedText(nameBox())).toContain('꼬리표 이름을 넣어 주세요.')
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText(FIX_HINT)).toBeTruthy()
    await user.click(saveButton())
    expect(store.add).not.toHaveBeenCalled()
    expect(props.onSaved).not.toHaveBeenCalled()
  })

  it('AC-9708.4: 빈칸 글자 · 21자 이상이면 두 막는 글이 시안 차례로 함께 나온다(시안 ?s=tags-err 22/20자)', async () => {
    const { user } = show({ original: RULES[2] })
    await typeName(user, '무릎 연골주사 6개월 지난 분 다시 연락')
    const box = document.getElementById(nameBox().getAttribute('aria-describedby') ?? '')!
    expect([...box.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      '띄어쓰기를 넣을 수 없어요. 붙여 써 주세요(예: 장기미방문).',
      '20자까지 넣을 수 있어요. 지금 22자예요.',
    ])
    for (const p of box.querySelectorAll('p')) expect(p.querySelector('svg')).not.toBeNull()
    expect(screen.getByText('22 / 20자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요')).toBeTruthy()
    expect(nameBox().getAttribute('aria-invalid')).toBe('true')
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText(FIX_HINT)).toBeTruthy()
  })

  it("AC-9708.4: 같은 이름(대소문자 무시)이면 '같은 이름의 꼬리표가 이미 있어요.', 고치는 자기 줄은 빼고 견준다", async () => {
    const { user } = show()
    await typeName(user, 'f/u')
    expect(describedText(nameBox())).toBe(SAME)
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    cleanup()
    const own = show({ original: RULES[0] })
    expect(own.props.original?.name).toBe('F/U')
    expect(nameBox().value).toBe('F/U')
    expect(nameBox().getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByText(SAME)).toBeNull()
    expect(saveButton().getAttribute('aria-disabled')).toBeNull()
  })

  it("AC-9708.6: 고치는 편집기 제목은 '‘{이름}’ 고치기'이고 이름을 바꿔도 제목은 원래 이름이다", async () => {
    const { user } = show({ original: RULES[1] })
    expect(screen.getByRole('group', { name: '‘정기주사’ 고치기' })).toBeTruthy()
    await typeName(user, '연골')
    expect(screen.getByRole('group', { name: '‘정기주사’ 고치기' })).toBeTruthy()
  })
})

describe('AC-9708.5 조건 고르기 넷과 세부', () => {
  it('AC-9708.5: radiogroup 조건에 넷이 시안 글 그대로 있고, 새 꼬리표 처음 값은 F/U 예정 · 전체 · 30일 · 조건부 빼기다', () => {
    show()
    const radios = within(kinds()).getAllByRole('radio')
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false', 'false'])
    const expected = [
      ['F/U 예정', '원장님이 차트에 쓴 다음 날짜가 다가온 분 · 환자 탭 F/U 명단과 같은 계산'],
      ['정기 주사', '연골주사 · 비타민D처럼 때마다 맞는 주사의 다음 날이 다가온 분 · 정기 주사 문자 명단과 같은 계산'],
      ['장기 미방문', '마지막 내원 뒤 오래 안 오신 분 · 장기 미방문 명단과 같은 계산(2년이 넘으면 빠져요)'],
      ['마지막 진료', '마지막 내원 때 고른 처방 묶음(통계 탭 처방 추세 묶음)의 처방이 있었던 분'],
    ]
    for (const [i, [title, desc]] of expected.entries()) {
      expect(radio(title!)).toBe(radios[i])
      expect(describedText(radios[i]!)).toBe(desc)
    }
    const split = screen.getByRole('group', { name: '구분' })
    expect(within(split).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['전체', 'true'],
      ['주사', 'false'],
      ['F/U', 'false'],
    ])
    expect(screen.getByText('다음 날짜가 오늘부터')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: '며칠 안' }) as HTMLInputElement).value).toBe('30')
    expect(screen.getByText('일 안')).toBeTruthy()
    const cond = screen.getByRole('checkbox', { name: '조건부(“아프면 오세요”) 날짜도' }) as HTMLInputElement
    expect(cond.checked).toBe(false)
  })

  it('AC-9708.5: F/U 세부를 바꾸면 그 값으로 센다(구분 · 며칠 · 조건부)', async () => {
    const { user, props } = show()
    await typeName(user, '주사예정')
    await user.click(within(screen.getByRole('group', { name: '구분' })).getByRole('button', { name: '주사' }))
    await user.click(screen.getByRole('checkbox', { name: '조건부(“아프면 오세요”) 날짜도' }))
    const days = screen.getByRole('textbox', { name: '며칠 안' })
    await user.clear(days)
    await user.type(days, '14')
    await waitFor(() => expect(screen.getByText(COUNT_TEXT('42'))).toBeTruthy())
    expect(props.countFor).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'fu', params: { split: '주사', days: 14, cond: true } }))
    await user.click(saveButton())
    expect(store.add).toHaveBeenCalledWith({ id: null, name: '주사예정', enabled: true, kind: 'fu', params: { split: '주사', days: 14, cond: true }, sort: 4 })
  })

  it('AC-9708.5: 정기 주사를 고르면 주사 전체/연골주사/비타민D · 다음 예정일이 오늘부터 [N] 일 안 · 지난 예정도', async () => {
    const { user, props } = show()
    await user.click(radio('정기 주사'))
    expect(radio('정기 주사').getAttribute('aria-checked')).toBe('true')
    expect(radio('F/U 예정').getAttribute('aria-checked')).toBe('false')
    const shot = screen.getByRole('group', { name: '주사' })
    expect(within(shot).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['전체', 'true'],
      ['연골주사', 'false'],
      ['비타민D', 'false'],
    ])
    expect(screen.getByText('다음 예정일이 오늘부터')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: '며칠 안' }) as HTMLInputElement).value).toBe('30')
    expect((screen.getByRole('checkbox', { name: '지난 예정도' }) as HTMLInputElement).checked).toBe(false)
    await user.click(within(shot).getByRole('button', { name: '비타민D' }))
    await user.click(screen.getByRole('checkbox', { name: '지난 예정도' }))
    await waitFor(() =>
      expect(props.countFor).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'recall', params: { rule: 'vitamin-d', days: 30, past: true } })),
    )
  })

  it('AC-9708.5: 장기 미방문을 고르면 마지막 내원 뒤 1달/3달/6달/1년(6달) 넘게 안 오신 분 + 2년 글', async () => {
    const { user, props } = show()
    await user.click(radio('장기 미방문'))
    const months = screen.getByRole('group', { name: '마지막 내원 뒤' })
    expect(within(months).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['1달', 'false'],
      ['3달', 'false'],
      ['6달', 'true'],
      ['1년', 'false'],
    ])
    expect(screen.getByText('넘게 안 오신 분')).toBeTruthy()
    expect(screen.getByText('2년이 넘은 분은 붙이지 않아요(장기 미방문 명단과 같아요)')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: '며칠 안' })).toBeNull()
    await user.click(within(months).getByRole('button', { name: '1년' }))
    await waitFor(() => expect(props.countFor).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'lapsed', params: { months: 12 } })))
  })

  it('AC-9708.5: 마지막 진료를 고르면 처방 묶음 고르기(통계 탭 묶음 이름, 첫 묶음) + 설명 글', async () => {
    const { user, props } = show()
    await user.click(radio('마지막 진료'))
    const select = screen.getByRole('combobox', { name: '처방 묶음' }) as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual(['도수치료', '체외충격파'])
    expect(select.value).toBe('grp-dosu')
    expect(screen.getByText('마지막 내원 때 이 묶음 처방이 있었던 분 · 묶음은 통계 탭 처방 추세에서 정해요')).toBeTruthy()
    await user.selectOptions(select, 'grp-eswt')
    await waitFor(() => expect(props.countFor).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'rx', params: { group: 'grp-eswt' } })))
  })

  it("AC-9708.5: 처방 묶음이 하나도 없으면 고르기 aria-disabled + '통계 탭 처방 추세에서 묶음을 먼저 만들어 주세요', [저장] 막힘 · 세지 않음(9절)", async () => {
    const countFor = vi.fn(async () => 42 as number | null)
    const { user } = show({ groups: [], countFor })
    await typeName(user, '충격파')
    countFor.mockClear()
    await user.click(radio('마지막 진료'))
    expect(screen.getByRole('combobox', { name: '처방 묶음' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('통계 탭 처방 추세에서 묶음을 먼저 만들어 주세요')).toBeTruthy()
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(saveButton())
    expect(store.add).not.toHaveBeenCalled()
    expect(countFor).not.toHaveBeenCalled()
  })

  it("AC-9708.5: 날 수가 범위 밖이면 '1~90일로 넣어 주세요.'(정기 주사 '1~180일로 넣어 주세요.')이고 [저장] 막힘(9절)", async () => {
    const { user } = show()
    await typeName(user, '충격파')
    const days = () => screen.getByRole('textbox', { name: '며칠 안' })
    await user.clear(days())
    await user.type(days(), '91')
    expect(screen.getByText('1~90일로 넣어 주세요.')).toBeTruthy()
    expect(days().getAttribute('aria-invalid')).toBe('true')
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(radio('정기 주사'))
    expect(screen.queryByText('1~90일로 넣어 주세요.')).toBeNull()
    await user.clear(days())
    await user.type(days(), '181')
    expect(screen.getByText('1~180일로 넣어 주세요.')).toBeTruthy()
    await user.clear(days())
    expect(screen.getByText('1~180일로 넣어 주세요.')).toBeTruthy()
    await user.type(days(), '180')
    expect(screen.queryByText('1~180일로 넣어 주세요.')).toBeNull()
    expect(saveButton().getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-9708.5: 지운 묶음을 쓰는 꼬리표를 고치면 고르기에 ‘(지운 묶음)’이 골라져 보인다', () => {
    const gone: RevisitTagRule = { id: uuid(9), name: '신경', enabled: true, sort: 5, kind: 'rx', params: { group: 'grp-gone' } }
    show({ original: gone, rules: [...RULES, gone] })
    const select = screen.getByRole('combobox', { name: '처방 묶음' }) as HTMLSelectElement
    expect(select.value).toBe('grp-gone')
    expect(select.selectedOptions[0]?.textContent).toBe('(지운 묶음)')
  })
})

describe('AC-9708.6 맞는 분 수 · 저장 · 취소', () => {
  it("AC-9708.6: 세는 동안 '지금 이 조건에 맞는 분을 세는 중…', 세면 '지금 이 조건에 맞는 분 {n}명 · 저장하면 다음 넣기 때 리비짓에 붙여요'(쉼표)", async () => {
    let finish!: (n: number | null) => void
    const countFor = vi.fn(() => new Promise<number | null>((ok) => (finish = ok)))
    const { user } = show({ original: RULES[0], countFor })
    expect(screen.getByText(COUNTING)).toBeTruthy()
    expect(countFor).toHaveBeenCalledTimes(1)
    expect(countFor).toHaveBeenCalledWith(expect.objectContaining({ id: RULES[0]!.id, kind: 'fu', params: { split: 'all', days: 30, cond: false } }))
    finish(1234)
    await waitFor(() => expect(screen.getByText(COUNT_TEXT('1,234'))).toBeTruthy())
    // 이름만 바꾸면 다시 세지 않는다
    await typeName(user, 'FU')
    expect(countFor).toHaveBeenCalledTimes(1)
    expect(screen.getByText(COUNT_TEXT('1,234'))).toBeTruthy()
  })

  it("AC-9708.6: 못 세면(null · 실패) 앞 부분 없이 '저장하면 다음 넣기 때 리비짓에 붙여요'(9절)", async () => {
    show({ countFor: vi.fn(async () => null), start: { ...newDraft(), name: '충격파' } })
    await waitFor(() => expect(screen.getByText(NO_COUNT)).toBeTruthy())
    expect(screen.queryByText(/지금 이 조건에 맞는 분/)).toBeNull()
    cleanup()
    show({ countFor: vi.fn(async () => Promise.reject(new Error('x'))), start: { ...newDraft(), name: '충격파' } })
    await waitFor(() => expect(screen.getByText(NO_COUNT)).toBeTruthy())
  })

  it('AC-9708.6: 조건을 바꾸면 새로 세고, 늦게 온 앞 답은 버린다', async () => {
    const finish: ((n: number | null) => void)[] = []
    const countFor = vi.fn(() => new Promise<number | null>((ok) => finish.push(ok)))
    const { user } = show({ countFor, start: { ...newDraft(), name: '충격파' } })
    await user.click(radio('장기 미방문'))
    expect(countFor).toHaveBeenCalledTimes(2)
    finish[1]!(230)
    await waitFor(() => expect(screen.getByText(COUNT_TEXT('230'))).toBeTruthy())
    finish[0]!(42)
    await new Promise((ok) => setTimeout(ok, 0))
    expect(screen.getByText(COUNT_TEXT('230'))).toBeTruthy()
  })

  it('AC-9708.6: 새 꼬리표 [저장] → 저장 층 addRevisitTag(편집기 값 + 맨 아래 sort) → onSaved', async () => {
    const { user, props } = show()
    await typeName(user, '충격파')
    await user.click(radio('마지막 진료'))
    await user.selectOptions(screen.getByRole('combobox', { name: '처방 묶음' }), 'grp-eswt')
    await user.click(saveButton())
    expect(store.add).toHaveBeenCalledTimes(1)
    expect(store.add).toHaveBeenCalledWith({ id: null, name: '충격파', enabled: true, kind: 'rx', params: { group: 'grp-eswt' }, sort: 4 })
    expect(store.update).not.toHaveBeenCalled()
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
  })

  it('AC-9708.6: 고치는 꼬리표 [저장] → updateRevisitTag(id, 이름 · 조건 · 세부) — 켜기는 보내지 않는다', async () => {
    const { user, props } = show({ original: RULES[2] })
    await typeName(user, '장기미방문1년')
    await user.click(within(screen.getByRole('group', { name: '마지막 내원 뒤' })).getByRole('button', { name: '1년' }))
    await user.click(saveButton())
    expect(store.update).toHaveBeenCalledTimes(1)
    expect(store.update).toHaveBeenCalledWith(RULES[2]!.id, { name: '장기미방문1년', kind: 'lapsed', params: { months: 12 } })
    expect(store.add).not.toHaveBeenCalled()
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
  })

  it('AC-9708.6: 저장하는 동안 [저장]은 aria-busy이고 두 번 눌러도 한 번만 저장한다', async () => {
    let finish!: () => void
    store.add.mockImplementation(() => new Promise<void>((ok) => (finish = ok)))
    const { user, props } = show({ start: { ...newDraft(), name: '충격파' } })
    await user.click(saveButton())
    await user.click(saveButton())
    expect(saveButton().getAttribute('aria-busy')).toBe('true')
    expect(store.add).toHaveBeenCalledTimes(1)
    finish()
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
  })

  it.each([
    ['10개 넘음', new RevisitStorageError('E-REVISIT-SAVE', 'limit'), LIMIT],
    ['같은 이름', new RevisitStorageError('E-REVISIT-SAVE', 'same'), SAME],
    ['서버 오류', new RevisitStorageError('E-REVISIT-SAVE', 'failed'), FAILED],
    ['모르는 오류', new Error('boom'), FAILED],
  ])('AC-9708.6: 저장 실패(%s)면 편집기를 두고 오류 줄(9절) — onSaved 없음, 다시 누르면 다시 저장', async (_why, error, text) => {
    store.add.mockRejectedValueOnce(error)
    const { user, props } = show({ start: { ...newDraft(), name: '충격파' } })
    await user.click(saveButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(text)
    expect(props.onSaved).not.toHaveBeenCalled()
    expect(nameBox().value).toBe('충격파')
    await user.click(saveButton())
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledTimes(1))
    expect(store.add).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-9708.6: [취소]는 onCancel만 부르고 저장 층을 부르지 않는다', async () => {
    const { user, props } = show({ original: RULES[0] })
    await typeName(user, '바꾼이름')
    await user.click(cancelButton())
    expect(props.onCancel).toHaveBeenCalledTimes(1)
    expect(store.add).not.toHaveBeenCalled()
    expect(store.update).not.toHaveBeenCalled()
    expect(props.onSaved).not.toHaveBeenCalled()
  })
})
