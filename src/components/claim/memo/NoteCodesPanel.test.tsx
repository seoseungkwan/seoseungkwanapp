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
    expect(screen.getByRole('region', { name: '처방별 특정내역' }).textContent).toContain('도우미가 새 판(0.31.1)으로 바뀌면')
    expect(screen.getByRole('button', { name: '처방 더하기' })).toBeTruthy()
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
