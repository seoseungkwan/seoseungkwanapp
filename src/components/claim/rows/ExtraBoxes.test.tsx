// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { InputResultLine, VisitExtra } from '@/types/precheck'
import { ExtraBoxes, hasExtra } from './ExtraBoxes'
import { InputResultRows } from './InputResultRows'

// 환자 상세의 특정내역 메모 · 넣을 상병 칸(specs/dx-input REQ-18502 ~ REQ-18504)과 결과 줄(AC-18509.3). 글 · 코드는 지어낸 것이다

afterEach(cleanup)

const EXTRA: VisitExtra = {
  medicaid: false,
  notes: [
    { code: '도수', name: '도수치료', text: '' },
    { code: 'eb422', name: '가상 초음파', text: '가상 글' },
  ],
  picks: [
    { code: 'M5456', name: '요통, 요추부', n: 12, on: false },
    { code: 'M75', name: '어깨병변', n: 3, more: true, on: false },
  ],
}
function show(extra: Partial<VisitExtra> = {}, over: { sameDay?: number; foundByPc?: boolean; locked?: boolean; today?: boolean } = {}) {
  const on = { onNote: vi.fn(), onPick: vi.fn(), onRemake: vi.fn() }
  const ui = (next: Partial<VisitExtra>) => <ExtraBoxes name="가상환자A" extra={{ ...EXTRA, ...next }} manual={(over.sameDay ?? 1) > 1 || over.foundByPc === true} locked={over.locked ?? false} today={over.today ?? false} {...on} />
  const { rerender } = render(ui(extra))
  return { ...on, again: (next: Partial<VisitExtra>) => rerender(ui(next)) }
}
const notes = () => within(screen.getByRole('group', { name: '특정내역 메모' }))
const picks = () => within(screen.getByRole('group', { name: '넣을 상병' }))
const box = (code: string) => notes().getByRole('textbox', { name: `${code} 특정내역 메모` }) as HTMLTextAreaElement
const check = (code: string) => picks().getByRole('checkbox', { name: new RegExp(`^${code}`) }) as HTMLInputElement

describe('REQ-18502 특정내역 메모 칸', () => {
  it('AC-18502.1: 정한 코드마다 칸이 하나씩 나오고, 코드가 없는 환자는 칸이 없다', () => {
    show()
    expect(notes().getAllByRole('textbox')).toHaveLength(2)
    expect([box('도수').value, box('eb422').value]).toEqual(['', '가상 글'])
    cleanup()
    show({ notes: [] })
    expect(screen.queryByRole('group', { name: '특정내역 메모' })).toBeNull()
  })

  it('AC-18502.2: 쓰고 칸 밖을 누르면 한 번 알리고, 그대로면 알리지 않는다. 저장된 글이 오면 그 글을 보인다', async () => {
    const on = show()
    await userEvent.type(box('도수'), '새 글')
    expect(on.onNote).not.toHaveBeenCalled()
    fireEvent.blur(box('도수'))
    expect(on.onNote.mock.calls).toEqual([['도수', '새 글']])
    fireEvent.blur(box('eb422'))
    expect(on.onNote).toHaveBeenCalledTimes(1)
    on.again({ notes: [{ code: '도수', name: '도수치료', text: '새 글' }, EXTRA.notes[1]] })
    expect(box('도수').value).toBe('새 글')
    fireEvent.blur(box('도수'))
    expect(on.onNote).toHaveBeenCalledTimes(1)
  })

  it("AC-18502.3: 비트에 있는 글을 함께 보이고, 우리 글이 비었거나 같으면 '비트에 들어 있어요', 다르면 넣지 않는다고 한다", () => {
    const there = (text: string) => show({ notes: [{ code: '도수', name: '도수치료', text, inBit: '비트 글' }] })
    for (const text of ['', '비트 글']) {
      there(text)
      expect(notes().getByText('비트에 있는 글')).toBeTruthy()
      expect(notes().getByText('비트 글', { selector: 'span' })).toBeTruthy()
      expect(notes().getByText('비트에 들어 있어요')).toBeTruthy()
      cleanup()
    }
    there('다른 글')
    expect(notes().getByText('비트에 다른 글이 있어요. 비트에 입력하면 이 글로 바뀌고, 원래 글은 이 PC 기록에 남아요.')).toBeTruthy()
    cleanup()
    show({ notes: [{ code: '도수', name: '도수치료', text: '가상 글', inBit: '비트에서 고친 글', sent: true }] })
    expect(notes().getByText('앞서 넣은 글이 비트에서 바뀌었어요. 다시 넣으려면 글을 고쳐 주세요.')).toBeTruthy()
    expect(notes().queryByText('비트에 들어 있어요')).toBeNull()
  })

  it('AC-18502.2: 저장 답이 오기 전에 이어 쓴 글은 지우지 않는다', () => {
    const draw = (text: string) => <ExtraBoxes name="가상" extra={{ medicaid: false, notes: [{ code: 'EB422', name: '', text }], picks: [] }} manual={false} today={false} locked={false} onNote={() => {}} onRemake={() => {}} onPick={() => {}} />
    const { rerender } = render(draw(''))
    const box = screen.getByRole('textbox', { name: 'EB422 특정내역 메모' }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: '첫 글' } })
    fireEvent.blur(box)
    fireEvent.change(box, { target: { value: '첫 글 이어서' } })
    rerender(draw('첫 글'))
    expect(box.value).toBe('첫 글 이어서')
  })

  it('AC-18502.4: 350자나 700바이트를 넘으면 쓰는 동안 바로 알린다', () => {
    show()
    fireEvent.change(box('도수'), { target: { value: '가'.repeat(350) } })
    expect(notes().queryByRole('alert')).toBeNull()
    for (const long of ['가'.repeat(351), 'a'.repeat(351)]) {
      fireEvent.change(box('도수'), { target: { value: long } })
      expect(notes().getByRole('alert').textContent).toMatch(/351자.*비트에 보내지 않아요/)
    }
  })

  it('AC-18509.3: 이미 넣은 글은 넣었다고 알린다. 글을 바꾸면 그 말이 사라진다', () => {
    show({ notes: [{ code: '도수', name: '도수치료', text: '넣은 글', sent: true }] })
    expect(notes().getByText('비트에 넣었어요')).toBeTruthy()
    fireEvent.change(box('도수'), { target: { value: '고친 글' } })
    expect(notes().queryByText('비트에 넣었어요')).toBeNull()
  })

  it('AC-18502.2: 비트에 입력하는 동안에는 읽기 전용이다', () => {
    const on = show({}, { locked: true })
    expect(box('도수').readOnly).toBe(true)
    expect(check('M5456').disabled).toBe(true)
    fireEvent.blur(box('eb422'))
    expect(on.onNote).not.toHaveBeenCalled()
  })
})

describe('REQ-18503 넣을 상병', () => {
  it('AC-18503.1: 추천 상병이 코드 · 이름 · 우리 의원이 쓴 수로 나오고 모두 꺼져 있다. 체크하면 알린다. 추천이 없어도 칸이 있어 코드를 적어 넣는다', async () => {
    const on = show()
    expect(picks().getAllByRole('checkbox').map((item) => (item as HTMLInputElement).checked)).toEqual([false, false])
    expect(picks().getAllByRole('listitem')[0].textContent).toMatch(/M5456.*요통, 요추부.*우리 의원 12번/)
    await userEvent.click(check('M5456'))
    expect(on.onPick.mock.calls).toEqual([['M5456', true]])
    on.again({ picks: [{ ...EXTRA.picks[0], on: true }] })
    expect(check('M5456').checked).toBe(true)
    await userEvent.click(check('M5456'))
    expect(on.onPick.mock.calls.at(-1)).toEqual(['M5456', false])
    cleanup()
    const none = show({ picks: [] })
    expect(picks().getByText('추천할 상병이 없어요. 넣을 상병이 있으면 코드를 적어 주세요.')).toBeTruthy()
    fireEvent.change(picks().getByRole('textbox', { name: '상병 코드' }), { target: { value: 'M17.0' } })
    fireEvent.click(picks().getByRole('button', { name: '코드 넣기' }))
    expect(none.onPick.mock.calls).toEqual([['M170', true]])
  })

  it('AC-18503.2: 세부 코드가 있는 추천은 체크할 수 없고, [코드 넣기]는 모양이 맞는 코드만 점을 빼고 더한다', async () => {
    const on = show()
    expect(check('M75').disabled).toBe(true)
    expect(picks().getAllByRole('listitem')[1].textContent).toContain('세부 코드로 넣으세요')
    const code = picks().getByRole('textbox', { name: '상병 코드' })
    for (const wrong of ['75', 'M5', 'M54.567890', '요통']) {
      fireEvent.change(code, { target: { value: wrong } })
      fireEvent.click(picks().getByRole('button', { name: '코드 넣기' }))
      expect(picks().getByRole('alert').textContent).toContain('영문 한 자')
    }
    fireEvent.change(code, { target: { value: 'm75' } })
    fireEvent.click(picks().getByRole('button', { name: '코드 넣기' }))
    expect(picks().getByRole('alert').textContent).toContain('세부 코드')
    expect(on.onPick).not.toHaveBeenCalled()
    await userEvent.clear(code)
    await userEvent.type(code, 'm75.1{Enter}')
    expect(on.onPick.mock.calls).toEqual([['M751', true]])
  })

  it('AC-18503.4: 그날 이미 있는 상병을 적으면 더해지지 않은 까닭을 알린다', async () => {
    const on = show()
    await userEvent.type(picks().getByRole('textbox', { name: '상병 코드' }), 'M170{Enter}')
    expect(on.onPick).toHaveBeenCalledWith('M170', true)
    expect(await picks().findByText(/M170.*이미 그날 상병에 있/)).toBeTruthy()
    on.again({ picks: [...EXTRA.picks, { code: 'M170', name: '', n: 0, on: true }] })
    expect(picks().queryByText(/이미 그날 상병에 있/)).toBeNull()
  })

  it("AC-18503.3: '환자에게 실제로 있는 상병일 때만 고르세요.'가 늘 보이고 8개를 고르면 더 고를 수 없다", () => {
    show()
    expect(picks().getByText('환자에게 실제로 있는 상병일 때만 고르세요.')).toBeTruthy()
    cleanup()
    const many = Array.from({ length: 9 }, (_, index) => ({ code: `M54${index}`, name: '', n: 9 - index, on: index < 8 }))
    show({ picks: many })
    expect(picks().getByText('환자에게 실제로 있는 상병일 때만 고르세요.')).toBeTruthy()
    expect([check('M540').disabled, check('M548').disabled]).toEqual([false, true])
    expect((picks().getByRole('button', { name: '코드 넣기' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('group', { name: '넣을 상병' }).textContent).toContain('8개까지')
  })

  it('AC-18509.3: 이미 넣은 상병은 체크된 채 잠기고 넣었어요로 보인다', () => {
    show({ picks: [{ ...EXTRA.picks[0], on: true, sent: true }] })
    expect([check('M5456').checked, check('M5456').disabled]).toEqual([true, true])
    expect(picks().getAllByRole('listitem')[0].textContent).toContain('넣었어요')
  })
})

describe('REQ-18504 보호환자와 같은 날 여러 진료', () => {
  it('AC-18504.1: 보호환자는 특정내역 메모 칸이 그대로 있고, 넣을 상병 칸 대신 한 줄이다. 정한 처방이 없으면 그 한 줄만 있다', () => {
    const line = '보호환자라 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.'
    show({ medicaid: true, notes: EXTRA.notes, picks: [] })
    expect(screen.getByRole('group', { name: '특정내역 메모' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: '넣을 상병' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: '상병 코드' })).toBeNull()
    expect(screen.getByText(line)).toBeTruthy()
    cleanup()
    show({ medicaid: true, notes: [], picks: [] })
    expect(screen.getByText(line)).toBeTruthy()
    expect(screen.queryAllByRole('group')).toEqual([])
  })

  it('AC-18504.2: 옛 도우미라 Worker가 주지 않으면 자리도 없다', () => {
    expect(hasExtra(undefined)).toBe(false)
    expect(hasExtra({ medicaid: false, notes: [], picks: [] })).toBe(true)
    expect(hasExtra({ medicaid: true, notes: [], picks: [] })).toBe(true)
    expect(hasExtra(EXTRA)).toBe(true)
  })

  it('AC-18503.5: 오늘 진료면 상병은 비트에서 직접 넣으라고 알린다', () => {
    show({}, { today: true })
    expect(picks().getByText('오늘 진료라 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.')).toBeTruthy()
    cleanup()
    show()
    expect(screen.queryByText(/오늘 진료라/)).toBeNull()
  })

  it('AC-18505.2: 같은 날 진료가 여럿이면 비트에서 직접 넣으라고 알린다', () => {
    show({}, { sameDay: 2 })
    expect(screen.getByText(/같은 날 진료가 여럿이라/)).toBeTruthy()
    cleanup()
    show()
    expect(screen.queryByText(/같은 날 진료가 여럿이라/)).toBeNull()
  })
})

describe('AC-18509.3 결과 줄', () => {
  const line = (extras: InputResultLine['extras']): InputResultLine => ({ key: 'A', date: '2026-11-02', month: '2026-11', name: '가상환자A', chart: '9001', result: '완료', reason: '', retry: false, extras })
  it('AC-18509.3: 사람마다 특정내역 · 상병을 넣음 · 이미 있음 · 넣지 않은 까닭으로 보인다', () => {
    render(
      <InputResultRows
        lines={[
          line([
            { kind: 'note', code: '도수', state: 'done' },
            { kind: 'dx', code: 'M5456', state: 'done' },
            { kind: 'note', code: 'eb422', state: 'already' },
            { kind: 'dx', code: 'M170', state: 'skip', reason: '상병 칸이 가득 찼습니다' },
            { kind: 'dx', code: 'M171', state: 'check', reason: '저장됐는지 모릅니다' },
            { kind: 'dx', code: 'M172', state: 'done', reason: '처방을 한 번 확인해 주세요.' },
          ]),
        ]}
      />,
    )
    const list = within(screen.getByRole('list', { name: '특정내역 · 상병' }))
    expect(list.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      '특정내역 도수 넣음',
      '상병 M5456 넣음',
      '특정내역 eb422 이미 있음',
      '상병 M170 넣지 않음: 상병 칸이 가득 찼습니다',
      '상병 M171 확인 필요: 저장됐는지 모릅니다',
      '상병 M172 넣음: 처방을 한 번 확인해 주세요.',
    ])
  })
  it('AC-18509.1: 특정내역 · 상병을 보내지 않은 사람의 줄은 그대로다', () => {
    render(<InputResultRows lines={[line(undefined)]} />)
    expect(screen.queryByRole('list', { name: '특정내역 · 상병' })).toBeNull()
  })
})

describe('REQ-18511 문구로 만든 글', () => {
  const MADE = '경추부 통증으로 도수치료 시행함.'
  const one = (over: Partial<VisitExtra['notes'][number]>) => show({ notes: [{ code: '도수', name: '도수치료', text: '', made: MADE, ...over }] })

  it('AC-18511.4: ① 만든 글이면 그렇게 말하고 고칠 수 있다. 고치는 동안에는 [문구로 다시 만들기]가 있다', () => {
    const on = one({ text: MADE, auto: true })
    expect(box('도수').value).toBe(MADE)
    expect(notes().getByText('문구로 만든 글이에요. 고칠 수 있어요.')).toBeTruthy()
    expect(notes().queryByRole('button')).toBeNull()
    fireEvent.change(box('도수'), { target: { value: `${MADE} 호전 중.` } })
    expect(notes().queryByText('문구로 만든 글이에요. 고칠 수 있어요.')).toBeNull()
    fireEvent.blur(box('도수'))
    expect(on.onNote).toHaveBeenCalledWith('도수', `${MADE} 호전 중.`)
  })

  it('AC-18511.4: ② 고친 글이면 [문구로 다시 만들기]를 눌러 되돌린다. 일부러 비운 칸도 같다', async () => {
    for (const text of ['고친 글', '']) {
      const on = one({ text })
      await userEvent.click(notes().getByRole('button', { name: '도수 문구로 다시 만들기' }))
      expect(on.onRemake).toHaveBeenCalledWith('도수')
      cleanup()
    }
  })

  it('AC-18511.4: ③ 채우지 못한 칸이 있으면 무엇을 채울지와 비트에 넣지 않는다고 말한다', () => {
    one({ text: '[부위 확인] 통증 [회차 확인]', made: '[부위 확인] 통증 [회차 확인]', auto: true })
    expect(notes().getByText('[부위 확인] · [회차 확인]을 채워 주세요. 채우기 전에는 비트에 넣지 않아요.')).toBeTruthy()
    expect(notes().queryByText('문구로 만든 글이에요. 고칠 수 있어요.')).toBeNull()
    fireEvent.change(box('도수'), { target: { value: '경추부 통증' } })
    expect(notes().queryByText(/채워 주세요/)).toBeNull()
  })

  it('AC-18511.4: ④ 비트에 이미 글이 있으면 [문구로 바꾸기]만 있고, 같은 글이거나 넣는 중이면 없다', async () => {
    const on = one({ inBit: '목 통증' })
    expect(box('도수').value).toBe('')
    expect(notes().getByText('비트에 들어 있어요')).toBeTruthy()
    await userEvent.click(notes().getByRole('button', { name: '도수 문구로 바꾸기' }))
    expect(on.onRemake).toHaveBeenCalledWith('도수')
    cleanup()
    one({ text: MADE, inBit: MADE, auto: true })
    expect(notes().queryByRole('button')).toBeNull()
    expect(notes().queryByText('문구로 만든 글이에요. 고칠 수 있어요.')).toBeNull()
    cleanup()
    // 만든 글을 넣은 뒤 고쳤으면 되돌릴 수 있다
    one({ text: '고친 글', inBit: MADE })
    expect(notes().getByRole('button', { name: '도수 문구로 다시 만들기' })).toBeTruthy()
    cleanup()
    one({ text: '', inBit: MADE })
    expect(notes().queryByRole('button')).toBeNull()
    cleanup()
    show({ notes: [{ code: '도수', name: '도수치료', text: '고친 글', made: MADE }] }, { locked: true })
    expect((notes().getByRole('button', { name: '도수 문구로 다시 만들기' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-18511.4: 문구가 없는 처방은 지금 그대로다', () => {
    show()
    expect(notes().queryByRole('button')).toBeNull()
    expect(notes().queryByText(/문구/)).toBeNull()
  })
})
