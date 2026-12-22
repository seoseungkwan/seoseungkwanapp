// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoteCode } from '@/types/precheck'
import { NoteCodesPanel, type NoteCodesPanelProps } from './NoteCodesPanel'
import { useNoteCodes } from './useNoteCodes'

// 처방별 특정내역 칸(specs/dx-input REQ-18501)과 그 저장(useNoteCodes). 저장소는 가짜다. 코드 · 이름은 지어낸 것이다

const server = vi.hoisted(() => ({ list: [] as { code: string; name: string }[], fail: false }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/claimNoteCodes', () => ({
  readClaimNoteCodes: async () => {
    if (server.fail) throw new Error('x')
    return [...server.list]
  },
  saveClaimNoteCodes: async (_sb: unknown, change: (now: readonly NoteCode[]) => readonly NoteCode[]) => {
    const next = [...change(server.list)]
    if (server.fail) throw new Error('x')
    server.list = next
    return next
  },
}))
beforeEach(() => Object.assign(server, { list: [], fail: false }))
afterEach(cleanup)

const CODES: NoteCode[] = [
  { code: '도수', name: '도수치료' },
  { code: 'eb422', name: '' },
]
function show(over: Partial<NoteCodesPanelProps> = {}) {
  const on = { onPut: vi.fn(async () => null as string | null), onDrop: vi.fn(async () => null as string | null), onRetry: vi.fn() }
  render(<NoteCodesPanel codes={CODES} failed={false} suggest={[]} oldHelper={false} {...on} {...over} />)
  return on
}
const open = () => userEvent.click(screen.getByRole('button', { name: '보기 · 고치기' }))
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const type = (label: string, text: string) => fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value: text } })
const alertText = () => screen.getByRole('alert').textContent

describe('REQ-18501 처방별 특정내역', () => {
  it('AC-18501.1: 접혀 있다가 펴면 정한 처방코드와 이름이 줄마다 보이고 더하기 · 고치기 · 지우기가 있다', async () => {
    show()
    expect(screen.getByRole('region', { name: '처방별 특정내역' }).textContent).toContain('2개')
    expect(screen.queryByRole('table')).toBeNull()
    await open()
    const rows = within(screen.getByRole('table', { name: '특정내역을 넣을 처방' })).getAllByRole('row').slice(1)
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining('도수도수치료'), expect.stringContaining('eb422')])
    expect(screen.getByRole('button', { name: '처방 더하기' })).toBeTruthy()
    for (const code of ['도수', 'eb422']) for (const work of ['고치기', '지우기']) expect(screen.getByRole('button', { name: `${code} ${work}` })).toBeTruthy()
  })

  it('AC-18501.1: 처음은 빈 목록이고, 못 읽었으면 알리고 다시 읽을 수 있다', async () => {
    show({ codes: [] })
    await open()
    expect(screen.getByRole('table').textContent).toContain('아직 정한 처방이 없어요.')
    cleanup()
    const on = show({ codes: null, failed: true })
    await open()
    expect(alertText()).toContain('읽지 못했어요')
    expect(screen.queryByRole('button', { name: '처방 더하기' })).toBeNull()
    await press('다시 읽기')
    expect(on.onRetry).toHaveBeenCalledTimes(1)
  })

  it('AC-18501.2: 코드 모양이 틀리거나 대소문자만 다른 같은 코드가 있으면 저장하지 않고 까닭을 보인다. 한글 · 작은 글자 코드는 된다', async () => {
    const on = show()
    await open()
    await press('처방 더하기')
    for (const [code, why] of [['', /1~10자/], ['MM 052', /1~10자/], ['12345678901', /1~10자/], ['EB422', /이미 있는/]] as const) {
      type('처방코드', code)
      await press('저장')
      expect(alertText()).toMatch(why)
    }
    expect(on.onPut).not.toHaveBeenCalled()
    type('처방코드', ' mm052 ')
    type('이름', '가상 시술')
    await press('저장')
    expect(on.onPut).toHaveBeenCalledWith({ code: 'mm052', name: '가상 시술' }, undefined)
    await waitFor(() => expect(screen.queryByRole('textbox', { name: '처방코드' })).toBeNull())
  })

  it('AC-18501.2: 이름 칸은 30자까지다', async () => {
    show()
    await open()
    await press('처방 더하기')
    expect((screen.getByRole('textbox', { name: '이름' }) as HTMLInputElement).maxLength).toBe(30)
  })

  it('AC-18501.1: 고치기는 그 줄의 값으로 열고 옛 코드와 함께 저장하며, 저장하지 못하면 글을 두고 알린다', async () => {
    const on = show({ onPut: vi.fn(async () => '저장하지 못했어요. 잠시 뒤 다시 해 주세요.') })
    await open()
    await press('도수 고치기')
    expect((screen.getByRole('textbox', { name: '처방코드' }) as HTMLInputElement).value).toBe('도수')
    type('이름', '도수 40분')
    await press('저장')
    await waitFor(() => expect(alertText()).toContain('저장하지 못했어요'))
    expect((screen.getByRole('textbox', { name: '이름' }) as HTMLInputElement).value).toBe('도수 40분')
    expect(on.onDrop).not.toHaveBeenCalled()
  })

  it('AC-18501.1: 지우기는 한 번 더 묻고 지운다', async () => {
    const on = show()
    await open()
    await press('도수 지우기')
    expect(on.onDrop).not.toHaveBeenCalled()
    await press('취소')
    await press('도수 지우기')
    await press('도수 지우기 확인')
    expect(on.onDrop).toHaveBeenCalledWith('도수')
  })

  it("AC-18501.4: 목록에 없는 비트 특정내역 처방을 '비트에 특정내역이 있는 처방'으로 코드와 건수로 보이고 [추가]로 바로 더한다", async () => {
    const on = show({ suggest: [{ code: 'MM052', name: '가상 시술', count: 12 }, { code: 'LA247', name: '', count: 3 }] })
    await open()
    const box = within(screen.getByRole('group', { name: '비트에 특정내역이 있는 처방' }))
    expect(box.getAllByRole('listitem').map((row) => row.textContent)).toEqual([expect.stringMatching(/MM052.*가상 시술.*12건/), expect.stringMatching(/LA247.*3건/)])
    await userEvent.click(box.getByRole('button', { name: 'MM052 추가' }))
    expect(on.onPut).toHaveBeenCalledWith({ code: 'MM052', name: '가상 시술' }, undefined)
  })

  it('AC-18504.2: 도우미가 옛 판이면 목록은 정할 수 있고, 새 판이 되면 칸이 나온다고 알린다', async () => {
    show({ oldHelper: true })
    await open()
    expect(screen.getByRole('region', { name: '처방별 특정내역' }).textContent).toContain('도우미가 새 판(0.31.2)으로 바뀌면')
    expect(screen.getByRole('button', { name: '처방 더하기' })).toBeTruthy()
    cleanup()
    show({ oldForMade: true })
    await open()
    expect(screen.getByRole('region', { name: '처방별 특정내역' }).textContent).toContain('도우미가 새 판(0.31.5)으로 바뀌면 문구로 글이 만들어져요.')
  })
})

describe('AC-18501.3 저장', () => {
  it('AC-18501.3: 읽은 목록에 더하고, 다른 창이 그사이 같은 코드를 넣었으면 저장하지 않고 까닭을 준다', async () => {
    server.list = [{ code: '도수', name: '' }]
    const { result } = renderHook(() => useNoteCodes())
    await waitFor(() => expect(result.current.codes).toEqual([{ code: '도수', name: '' }]))
    await act(async () => expect(await result.current.put({ code: 'MM052', name: '가' })).toBeNull())
    expect(result.current.codes).toEqual([{ code: '도수', name: '' }, { code: 'MM052', name: '가' }])
    server.list = [...server.list, { code: 'la247', name: '다른 창' }]
    await act(async () => expect(await result.current.put({ code: 'LA247', name: '' })).toMatch(/이미 있는/))
    expect(server.list).toHaveLength(3)
    await act(async () => expect(await result.current.drop('도수')).toBeNull())
    expect(result.current.codes).toEqual([{ code: 'MM052', name: '가' }, { code: 'la247', name: '다른 창' }])
  })

  it('AC-18501.3: 못 읽거나 저장하지 못하면 알리고 목록은 그대로다', async () => {
    server.fail = true
    const { result } = renderHook(() => useNoteCodes())
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.codes).toBeNull()
    server.fail = false
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.codes).toEqual([]))
    expect(result.current.failed).toBe(false)
    server.fail = true
    await act(async () => expect(await result.current.put({ code: 'MM052', name: '' })).toMatch(/저장하지 못했어요/))
    expect(result.current.codes).toEqual([])
  })
})

describe('REQ-18511 문구', () => {
  const TPL = '{한글부위} 통증으로 {처방명} 시행함.'
  const field = () => screen.getByRole('textbox', { name: '문구' }) as HTMLTextAreaElement

  it('AC-18511.1: 표에 문구가 보이고, 없으면 환자마다 직접 적는다고 한다', async () => {
    show({ codes: [{ code: '도수', name: '도수치료', tpl: TPL }, { code: 'eb422', name: '' }] })
    await open()
    expect(screen.getByRole('columnheader', { name: '문구' })).toBeTruthy()
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1).map((row) => row.textContent)
    expect(rows[0]).toContain(TPL)
    expect(rows[1]).toContain('문구 없음 · 환자마다 직접 적어요')
  })

  it('AC-18511.1: 자동 채움 단추를 누르면 글쓰기 자리에 들어가고, 저장하면 문구도 함께 간다', async () => {
    const on = show()
    await open()
    await press('도수 고치기')
    expect(field().value).toBe('')
    expect(screen.getByText('문구 (비우면 환자마다 직접 적어요)')).toBeTruthy()
    const buttons = within(screen.getByRole('group', { name: '자동 채움 넣기' })).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['{한글방향}', '{한글부위}', '{좌우}', '{부위}', '{레벨}', '{시술}', '{회차}', '{투여량}', '{골절}', '{처방명}', '{주상병}'])
    fireEvent.change(field(), { target: { value: ' 통증으로 시행함.' } })
    field().focus()
    field().setSelectionRange(0, 0)
    fireEvent.select(field())
    await press('{한글부위}')
    field().setSelectionRange(field().value.indexOf('시행'), field().value.indexOf('시행'))
    fireEvent.select(field())
    await press('{처방명}')
    expect(field().value).toBe('{한글부위} 통증으로 {처방명}시행함.')
    await press('저장')
    expect(on.onPut).toHaveBeenCalledWith({ code: '도수', name: '도수치료', tpl: '{한글부위} 통증으로 {처방명}시행함.' }, '도수')
  })

  it('AC-18511.1: 문구를 비우고 저장하면 문구 없이 간다', async () => {
    const on = show({ codes: [{ code: '도수', name: '도수치료', tpl: TPL }] })
    await open()
    await press('도수 고치기')
    expect(field().value).toBe(TPL)
    fireEvent.change(field(), { target: { value: '  ' } })
    await press('저장')
    expect(on.onPut).toHaveBeenCalledWith({ code: '도수', name: '도수치료' }, '도수')
  })

  it('AC-18511.2: 길이를 넘거나 모르는 자동 채움 · 개인정보 모양이면 저장하지 않고 까닭을 보인다', async () => {
    const on = show()
    await open()
    await press('도수 고치기')
    for (const [text, why] of [['가'.repeat(351), /350자/], ['{환자명} 통증', /자동 채움에 없는/], ['문의 010-1234-5678', /전화번호 · 주민번호 · 메일/]] as const) {
      fireEvent.change(field(), { target: { value: text } })
      await press('저장')
      expect(alertText()).toMatch(why)
    }
    expect(on.onPut).not.toHaveBeenCalled()
  })

  it('AC-18511.6: 고른 환자로 채운 글을 보이고, 다른 환자이거나 아무도 없으면 그렇게 말한다', async () => {
    const answers = [{ who: 'this', text: '경추부 통증으로 도수치료 시행함.' }, { who: 'other', text: '슬관절 통증' }, { who: 'none', text: '' }] as const
    const onPreview = vi.fn(async () => answers[Math.min(onPreview.mock.calls.length, 3) - 1])
    show({ onPreview })
    await open()
    await press('도수 고치기')
    expect(onPreview).not.toHaveBeenCalled()
    fireEvent.change(field(), { target: { value: TPL } })
    expect((await screen.findByText(/^지금 고른 환자로 보기:/)).textContent).toBe('지금 고른 환자로 보기: 경추부 통증으로 도수치료 시행함.')
    expect(onPreview).toHaveBeenLastCalledWith({ code: '도수', name: '도수치료', tpl: TPL })
    fireEvent.change(field(), { target: { value: '{한글부위} 통증' } })
    expect((await screen.findByText(/^이 처방을 한 다른 환자로 보기:/)).textContent).toBe('이 처방을 한 다른 환자로 보기: 슬관절 통증')
    fireEvent.change(field(), { target: { value: '{한글부위}' } })
    expect(await screen.findByText('불러온 기간에 이 처방을 한 환자가 없어요.')).toBeTruthy()
    fireEvent.change(field(), { target: { value: '{환자명}' } })
    await waitFor(() => expect(screen.queryByText('불러온 기간에 이 처방을 한 환자가 없어요.')).toBeNull())
    expect(onPreview).toHaveBeenCalledTimes(3)
  })

  it('AC-18511.6: 문구를 고치는 중에 다른 환자를 고르면 앞 환자의 글을 바로 치우고 새 환자로 다시 채운다', async () => {
    const on = { onPut: vi.fn(async () => null), onDrop: vi.fn(async () => null), onRetry: vi.fn() }
    const late: ((answer: { who: 'this'; text: string }) => void)[] = []
    const onPreview = vi.fn(() => new Promise<{ who: 'this'; text: string }>((resolve) => late.push(resolve)))
    const ui = (visit: string) => <NoteCodesPanel codes={CODES} failed={false} suggest={[]} oldHelper={false} previewFor={visit} onPreview={onPreview} {...on} />
    const { rerender } = render(ui('a'))
    await open()
    await press('도수 고치기')
    fireEvent.change(field(), { target: { value: TPL } })
    await waitFor(() => expect(onPreview).toHaveBeenCalledTimes(1))
    await act(async () => late[0]({ who: 'this', text: '첫 환자 글' }))
    expect(screen.getByText('첫 환자 글')).toBeTruthy()
    rerender(ui('b'))
    expect(screen.queryByText('첫 환자 글')).toBeNull()
    await waitFor(() => expect(onPreview).toHaveBeenCalledTimes(2))
    await act(async () => late[1]({ who: 'this', text: '둘째 환자 글' }))
    expect(screen.getByText('둘째 환자 글')).toBeTruthy()
  })
})
