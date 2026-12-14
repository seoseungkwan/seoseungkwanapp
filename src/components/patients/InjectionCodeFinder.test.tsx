// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FindAnswer } from '@/components/erp/settings/CodeLine'
import type { InjectionCode } from '@/types/patients'
import { InjectionCodeFinder } from './InjectionCodeFinder'

// 비트 처방코드 찾기(specs/plan-count AC-14908.3, 승인 시안 ?s=find와 design.md '기본값' 글). 코드 · 약 이름은 지어낸 값이다

const FOUND: FindAnswer = { codes: [{ code: 'FAKE20', name: '가짜플러스주 20mg' }, { code: 'FAKE3', name: null }] }
const USED = [
  { code: 'FAKE20', name: '가짜플러스주 20mg', visits: 1412 },
  { code: 'OLD1', name: '가짜옛날주', visits: 3 },
]
const NONE = '비트에 없는 코드예요.'
const FAILED = '비트에 물어보지 못했어요. 코드를 알면 그대로 넣어 주세요.'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

type Props = Parameters<typeof InjectionCodeFinder>[0]
function setup(over: Partial<Props> = {}) {
  const onPick = vi.fn<(code: InjectionCode) => void>()
  const onClose = vi.fn()
  const find = vi.fn(async (): Promise<FindAnswer> => FOUND)
  const view = (props: Partial<Props>) => <InjectionCodeFinder find={find} waiting={false} used={null} have={[]} onPick={onPick} onClose={onClose} {...over} {...props} />
  const { rerender } = render(view({}))
  return { onPick, onClose, find, update: (props: Partial<Props>) => rerender(view(props)) }
}
const input = () => screen.getByRole('textbox', { name: '코드나 약 이름으로 찾기' })
const type = (value: string) => fireEvent.change(input(), { target: { value } })
const wait = (ms = 500) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const result = (name: RegExp) => screen.getByRole('button', { name })

describe('AC-14908.3: 비트에서 찾기', () => {
  it('AC-14908.3: 열면 찾기 칸에 초점이 있고, 한 글자로는 묻지 않으며 안내가 보인다', async () => {
    const t = setup()
    expect(document.activeElement).toBe(input())
    expect(screen.getByText('코드나 약 이름을 두 글자 넘게 넣으면 우리 병원 비트에서 찾아요.')).toBeTruthy()
    type('가')
    await wait()
    expect(t.find).not.toHaveBeenCalled()
  })

  it('AC-14908.3: 두 글자면 치기를 멈춘 뒤 한 번 묻고, 찾는 중을 알린 뒤 코드 · 이름 · 지난 1년 횟수를 보인다', async () => {
    const t = setup({ used: USED })
    type('가')
    type('가짜')
    expect(screen.getByText('찾는 중이에요')).toBeTruthy()
    await wait()
    expect(t.find.mock.calls).toEqual([['가짜']])
    expect(result(/FAKE20/).textContent).toBe('FAKE20가짜플러스주 20mg지난 1년 1,412번')
    // 횟수를 모르면 비워 둔다
    expect(result(/FAKE3/).textContent).toBe('FAKE3')
    // 지금은 안 쓰는 코드라 비트 찾기에 없어도 지난 1년에 쓴 것이면 나온다
    expect(result(/OLD1/).textContent).toBe('OLD1가짜옛날주지난 1년 3번')
    expect(screen.queryByText('찾는 중이에요')).toBeNull()
  })

  it('AC-14908.3: 1년 횟수가 아직 없으면 횟수 없이 먼저 보이고, 오면 붙는다', async () => {
    const t = setup()
    type('가짜')
    await wait()
    expect(result(/FAKE20/).textContent).toBe('FAKE20가짜플러스주 20mg')
    t.update({ used: USED })
    expect(result(/FAKE20/).textContent).toContain('지난 1년 1,412번')
  })

  it('AC-14908.3: 누르면 그 코드와 이름이 들어간다(이름이 없으면 빈 글자)', async () => {
    const t = setup()
    type('가짜')
    await wait()
    fireEvent.click(result(/FAKE20/))
    fireEvent.click(result(/FAKE3/))
    expect(t.onPick.mock.calls).toEqual([[{ code: 'FAKE20', name: '가짜플러스주 20mg' }], [{ code: 'FAKE3', name: '' }]])
  })

  it('AC-14908.3: 이미 넣은 코드는 넣었다고 보이고 다시 들어가지 않는다', async () => {
    const t = setup({ have: [{ code: 'FAKE20', name: '가짜플러스주 20mg' }] })
    type('가짜')
    await wait()
    const row = result(/FAKE20/)
    expect(row.textContent).toContain('넣었어요')
    fireEvent.click(row)
    expect(t.onPick).not.toHaveBeenCalled()
  })

  it('AC-14908.3: 늦게 온 앞 질문의 답이 새 결과를 덮지 않는다', async () => {
    const answers = new Map<string, (answer: FindAnswer) => void>()
    const find = (text: string) => new Promise<FindAnswer>((resolve) => void answers.set(text, resolve))
    setup({ find })
    type('가짜')
    await wait()
    type('다른')
    await wait()
    await act(async () => answers.get('다른')!({ codes: [{ code: 'NEW1', name: '다른주' }] }))
    await act(async () => answers.get('가짜')!(FOUND))
    expect(result(/NEW1/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /FAKE20/ })).toBeNull()
  })

  it('AC-14908.3: 맞는 코드가 없으면 없다고 하고 그대로 넣기는 없다', async () => {
    setup({ find: async () => ({ codes: [] }) })
    type('없는약')
    await wait()
    expect(screen.getByText(NONE)).toBeTruthy()
    expect(screen.queryByRole('button', { name: '그대로 넣기' })).toBeNull()
  })

  it('AC-14908.3: 결과가 30개면 더 있을 수 있다고 알린다', async () => {
    setup({ find: async () => ({ codes: Array.from({ length: 30 }, (_, i) => ({ code: `FAKE${i}`, name: `가짜주${i}` })) }) })
    type('가짜')
    await wait()
    expect(screen.getAllByRole('button', { name: /FAKE/ })).toHaveLength(30)
    expect(screen.getByText('더 있어요. 글자를 더 넣어 찾아 주세요.')).toBeTruthy()
  })

  it('AC-14908.1: Esc는 찾기만 닫고 바깥으로 가지 않는다. 한글을 맞추는 중의 Esc는 두고 본다', () => {
    const outer = vi.fn()
    document.addEventListener('keydown', outer)
    const t = setup()
    fireEvent.keyDown(input(), { key: 'Escape', isComposing: true })
    expect(t.onClose).not.toHaveBeenCalled()
    outer.mockClear()
    fireEvent.keyDown(input(), { key: 'Escape' })
    expect(t.onClose).toHaveBeenCalledTimes(1)
    expect(outer).not.toHaveBeenCalled()
    document.removeEventListener('keydown', outer)
  })
})

describe('AC-14908.3: 비트에 못 물음', () => {
  it('AC-14908.3: 묻다 실패하면 까닭과 오류 번호가 보이고 적은 코드를 대문자로 그대로 넣는다', async () => {
    const t = setup({ find: async () => ({ error: 'E-BIT-READ-FAILED' }) })
    type(' fake9 ')
    await wait()
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(screen.getByText('오류 번호 E-BIT-READ-FAILED')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '그대로 넣기' }))
    expect(t.onPick.mock.calls).toEqual([[{ code: 'FAKE9', name: '' }]])
  })

  it('AC-14908.3: 도우미를 쓸 수 없으면 열 때부터 못 묻는다고 알리고, Enter로도 넣는다', () => {
    const t = setup({ find: null })
    expect(screen.getByText(FAILED)).toBeTruthy()
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(t.onPick).not.toHaveBeenCalled()
    type('F9')
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true })
    expect(t.onPick).not.toHaveBeenCalled()
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(t.onPick.mock.calls).toEqual([[{ code: 'F9', name: '' }]])
  })

  it('AC-14908.3: 도우미를 찾는 동안은 못 묻는다고 하지 않는다', () => {
    const t = setup({ find: null, waiting: true })
    type('가짜')
    expect(screen.getByText('찾는 중이에요')).toBeTruthy()
    expect(screen.queryByText(FAILED)).toBeNull()
    t.update({ waiting: false })
    expect(screen.getByText(FAILED)).toBeTruthy()
  })

  it('AC-14908.3: 코드가 아닌 글은 넣지 않고 고칠 글이 보인다. 이미 있는 코드도 또 넣지 않는다', () => {
    const t = setup({ find: null, have: [{ code: 'F9', name: '' }] })
    type('비타민')
    fireEvent.click(screen.getByRole('button', { name: '그대로 넣기' }))
    expect(screen.getByRole('alert').textContent).toBe('"비타민"은 비트 처방코드가 아니에요. 영어와 숫자로 된 코드를 넣어 주세요.')
    type('f9')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '그대로 넣기' }))
    expect(screen.getByRole('alert').textContent).toBe('이미 넣은 코드예요.')
    expect(t.onPick).not.toHaveBeenCalled()
  })
})
