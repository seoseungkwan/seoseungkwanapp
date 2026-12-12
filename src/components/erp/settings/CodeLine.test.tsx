// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeLine, type CodeLineProps, type FindAnswer, type FindRow } from './CodeLine'

// 코드 한 줄(고른 칩 · [+ 코드 넣기] · 찾기 · 직접 적기). 코드 · 이름 · 수는 모두 지어낸 값이다

// 여러 시험이 나란히 돌아 PC가 바쁠 때도 시간으로 떨어지지 않게 한다
vi.setConfig({ testTimeout: 60_000 })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const ROWS: FindRow[] = [
  { value: 'CA101', name: '씨암 유도 신경차단술', tail: '지난 1년 2,314회' },
  { value: 'CA102', name: '씨암 유도 경막외 주사', tail: '지난 1년 1,102회' },
  { value: 'MT101', name: '도수치료 30분', tail: '지난 1년 3,021회' },
]

function Line({ start = [], opened = false, spy, ...rest }: Partial<CodeLineProps> & { start?: string[]; opened?: boolean; spy?: (values: string[]) => void }) {
  const [values, setValues] = useState(start)
  const [open, setOpen] = useState(opened)
  return (
    <CodeLine
      what="code"
      label="씨암"
      source={{ kind: 'list', rows: ROWS }}
      nameOf={(value) => ROWS.find((row) => row.value === value)?.name ?? null}
      values={values}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      onChange={(next) => {
        spy?.(next)
        setValues(next)
      }}
      {...rest}
    />
  )
}

const find = () => screen.getByRole('searchbox', { name: '씨암 코드 찾기' }) as HTMLInputElement
const found = () => screen.queryAllByRole('listitem').map((li) => li.textContent)

describe('AC-11413.1 코드 줄: 칩과 찾기', () => {
  it('AC-11413.1: 고르지 않았으면 그 글과 [코드 넣기]뿐이고, 누르면 찾기 칸이 열려 바로 칠 수 있다', async () => {
    const user = userEvent.setup()
    render(<Line />)
    expect(screen.getByText('고르지 않았어요')).toBeTruthy()
    expect(screen.queryByRole('searchbox')).toBeNull()
    const add = screen.getByRole('button', { name: '씨암 코드 넣기' })
    expect(add.textContent).toBe('코드 넣기')
    await user.click(add)
    expect(document.activeElement).toBe(find())
    expect(find().placeholder).toBe('코드나 이름으로 찾기')
    expect(screen.getByText('코드나 이름을 넣어 찾아요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '씨암 코드 넣기' })).toBeNull()
  })

  it('AC-11413.1: 코드(대소문자 안 가림)나 이름으로 찾아 코드 · 이름 · 꼬리 글을 보이고, 없으면 그 글이다', async () => {
    const user = userEvent.setup()
    render(<Line opened />)
    await user.type(find(), 'ca')
    expect(found()).toEqual(['CA101씨암 유도 신경차단술지난 1년 2,314회넣기', 'CA102씨암 유도 경막외 주사지난 1년 1,102회넣기'])
    await user.clear(find())
    await user.type(find(), '도수')
    expect(found()).toEqual(['MT101도수치료 30분지난 1년 3,021회넣기'])
    await user.clear(find())
    await user.type(find(), '없는말')
    expect(found()).toEqual([])
    expect(screen.getByText('맞는 코드가 없어요.')).toBeTruthy()
  })

  it('AC-11413.1·AC-11413.3: [넣기]면 칩이 되고 그 줄은 [넣었어요]로 막히며, 찾던 글자와 자리는 그대로다', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    render(<Line opened spy={spy} />)
    await user.type(find(), 'CA')
    await user.click(screen.getByRole('button', { name: 'CA101 넣기' }))
    expect(spy).toHaveBeenLastCalledWith(['CA101'])
    expect(screen.getByRole('button', { name: 'CA101 빼기' }).parentElement!.textContent).toBe('CA101씨암 유도 신경차단술')
    const done = within(screen.getAllByRole('listitem')[0]!).getByRole('button') as HTMLButtonElement
    expect(done.textContent).toBe('넣었어요')
    expect(done.disabled).toBe(true)
    expect(find().value).toBe('CA')
    expect(document.activeElement).toBe(find())
    await user.click(screen.getByRole('button', { name: 'CA101 빼기' }))
    expect(spy).toHaveBeenLastCalledWith([])
    expect(screen.getByText('고르지 않았어요')).toBeTruthy()
  })

  it('AC-11413.1: Esc면 찾기를 닫고 [코드 넣기]로 돌아간다', async () => {
    const user = userEvent.setup()
    render(<Line opened />)
    await user.type(find(), 'CA')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '씨암 코드 넣기' }))
  })

  it('AC-11413.1: 설정에 넣을 수 없는 꼴의 코드(빈칸 두 칸 · 21자)는 찾기에 나오지 않는다', async () => {
    const user = userEvent.setup()
    const rows = [...ROWS, { value: 'CA  9', name: '빈칸 두 칸', tail: '' }, { value: 'CA'.padEnd(21, '1'), name: '긴 코드', tail: '' }, { value: 'CA 7', name: '빈칸 하나', tail: '' }]
    render(<Line opened source={{ kind: 'list', rows }} />)
    await user.type(find(), 'CA')
    expect(found().map((text) => text!.slice(0, 5))).toEqual(['CA101', 'CA102', 'CA 7빈'])
  })

  it('AC-11413.1: 한 번에 30개까지 보인다', async () => {
    const user = userEvent.setup()
    const rows = Array.from({ length: 45 }, (_, i) => ({ value: `ZZ${100 + i}`, name: '지어낸 처방', tail: '' }))
    render(<Line opened source={{ kind: 'list', rows }} />)
    await user.type(find(), 'ZZ')
    expect(found()).toHaveLength(30)
  })

  it('AC-11413.1: 정한 수만큼 골랐으면 더 넣을 수 없고 그 까닭을 보인다', () => {
    const start = Array.from({ length: 20 }, (_, i) => `ZZ${100 + i}`)
    render(<Line start={start} max={20} />)
    expect(screen.queryByRole('button', { name: '씨암 코드 넣기' })).toBeNull()
    expect(screen.getByText('20개까지 고를 수 있어요')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'ZZ100 빼기' })).toBeTruthy()
  })

  it('AC-11413.1: 목록을 받는 중이면 그 글을 보이고, 치던 글자는 목록이 온 뒤에도 남는다', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Line opened source={{ kind: 'wait', text: '코드 목록을 받는 중이에요(30초쯤).' }} />)
    await user.type(find(), 'CA')
    expect(screen.getByText('코드 목록을 받는 중이에요(30초쯤).')).toBeTruthy()
    rerender(<Line opened />)
    expect(find().value).toBe('CA')
    expect(found()).toHaveLength(2)
  })
})

describe('AC-11413.1 목록이 없을 때: 직접 적어 넣기', () => {
  const NOTE = '비트 PC에서는 코드나 이름으로 찾아 고를 수 있어요.'
  const field = () => screen.getByRole('textbox', { name: '씨암 코드 적어 넣기' }) as HTMLInputElement

  it('AC-11413.1: 고른 코드는 보이고, 찾기 자리에 글과 적는 칸이 있다. Enter나 [넣기]로 대문자로 들어간다', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    render(<Line start={['CA101']} opened spy={spy} source={{ kind: 'type', note: NOTE }} nameOf={() => null} />)
    expect(screen.getByRole('button', { name: 'CA101 빼기' })).toBeTruthy()
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect((screen.getByRole('button', { name: '넣기' }) as HTMLButtonElement).disabled).toBe(true)
    await user.type(field(), ' us101 {Enter}')
    expect(spy).toHaveBeenLastCalledWith(['CA101', 'US101'])
    expect(field().value).toBe('')
    await user.type(field(), 'prolo c')
    await user.click(screen.getByRole('button', { name: '넣기' }))
    expect(spy).toHaveBeenLastCalledWith(['CA101', 'US101', 'PROLO C'])
    expect(document.activeElement).toBe(field())
  })

  it('AC-11413.1: 너무 긴 코드 · 이미 넣은 코드는 넣지 않고 까닭을 보인다', async () => {
    const user = userEvent.setup()
    const spy = vi.fn()
    render(<Line start={['CA101']} opened spy={spy} source={{ kind: 'type', note: NOTE }} />)
    await user.type(field(), `${'A'.repeat(21)}{Enter}`)
    expect(screen.getByRole('alert').textContent).toBe('코드는 20자까지 적을 수 있어요.')
    await user.clear(field())
    expect(screen.queryByRole('alert')).toBeNull()
    await user.type(field(), 'ca101{Enter}')
    expect(screen.getByRole('alert').textContent).toBe('이미 넣은 코드예요.')
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('AC-11413.5 도우미에 물어 찾기(closing.findCodes)', () => {
  const type = (text: string) => fireEvent.change(find(), { target: { value: text } })
  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

  it('AC-11413.5: 두 글자부터, 치기를 멈춘 지 0.4초 뒤 한 번 묻고 답을 보인다', async () => {
    vi.useFakeTimers()
    const ask = vi.fn(async (): Promise<FindAnswer> => ({ codes: [{ code: 'LA358', name: '지어낸 시술' }, { code: 'LA  1', name: null }] }))
    render(<Line opened source={{ kind: 'ask', ask, backup: ROWS }} />)
    type('L')
    expect(screen.getByText('두 글자부터 찾아요.')).toBeTruthy()
    await tick(1000)
    expect(ask).not.toHaveBeenCalled()
    type('LA')
    type(' LA3 ')
    expect(screen.getByText('찾는 중…')).toBeTruthy()
    await tick(399)
    expect(ask).not.toHaveBeenCalled()
    await tick(1)
    expect(ask.mock.calls).toEqual([['LA3']])
    expect(found()).toEqual(['LA358지어낸 시술넣기'])
  })

  it('AC-11413.5: 늦게 온 앞 질문의 답은 새 찾기 결과를 덮지 않는다', async () => {
    vi.useFakeTimers()
    const answers = new Map<string, (answer: FindAnswer) => void>()
    const ask = vi.fn((text: string) => new Promise<FindAnswer>((resolve) => void answers.set(text, resolve)))
    render(<Line opened source={{ kind: 'ask', ask, backup: null }} />)
    type('LA')
    await tick(400)
    type('MM')
    await tick(400)
    await act(async () => answers.get('MM')!({ codes: [{ code: 'MM070', name: '지어낸 물리치료' }] }))
    expect(found()).toEqual(['MM070지어낸 물리치료넣기'])
    await act(async () => answers.get('LA')!({ codes: [{ code: 'LA358', name: '지어낸 시술' }] }))
    expect(found()).toEqual(['MM070지어낸 물리치료넣기'])
  })

  it('AC-11413.5: 묻지 못하면 그 번호의 글을 보이고 지난 1년 목록에서 찾는다', async () => {
    vi.useFakeTimers()
    const ask = vi.fn(async (): Promise<FindAnswer> => ({ error: 'E-BIT-READ-FAILED' }))
    render(<Line opened source={{ kind: 'ask', ask, backup: ROWS }} />)
    type('CA')
    await tick(400)
    expect(screen.getByText(/비트 자료를 읽지 못했어요/).textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    expect(found()).toHaveLength(2)
  })

  it('AC-11413.5: 묻지 못했고 1년 목록도 없으면 글과 함께 직접 적는 칸이 있다', async () => {
    vi.useFakeTimers()
    const ask = vi.fn(async (): Promise<FindAnswer> => ({ error: 'E-HELPER-UNKNOWN-COMMAND' }))
    render(<Line opened source={{ kind: 'ask', ask, backup: null }} />)
    type('CA')
    await tick(400)
    expect(screen.getByText(/도우미를 업데이트하면 보여요/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '씨암 코드 적어 넣기' })).toBeTruthy()
  })
})
