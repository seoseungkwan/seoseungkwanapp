// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withoutFolds } from '@/components/ui/folds.test.data'
import type { SaveResult } from '@/types/cashbook'
import { AskDelete } from './AskDelete'
import { Kpis } from './Kpis'
import { Segment } from './Segment'
import { Tip } from './Tip'
import { WonInput } from './WonInput'

// 수입지출 공용 부품 다섯(specs/cashbook design.md §6, 시안 docs/mockups/cashbook의 .segg · .kpis · .tip · 지우기 창). 다음 화면들이 같이 쓴다

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const TITLE = '월세 항목을 지울까요?'
const TEXT = '이번 달부터 장부에 안 들어가요. 지난달까지 기록은 남아요.'
const CHECK = '지난달까지 들어간 것도 모두 지우기'
const FAILED = '지우지 못했어요. 다시 눌러 주세요'
const dialog = () => screen.getByRole('alertdialog', { name: TITLE })
const button = (name: string) => within(dialog()).getByRole('button', { name })

describe('AskDelete — 지우기 묻기 (AC-13510.3)', () => {
  it('AC-13510.3: 한 번 묻는 창(alertdialog)에 제목 · 글 · [취소] · [지우기]가 있고 초점은 [취소]다. check가 없으면 체크 칸이 없다', () => {
    const onDelete = vi.fn(async (): Promise<SaveResult> => 'ok')
    render(<AskDelete title={TITLE} text={TEXT} onClose={vi.fn()} onDelete={onDelete} />)
    expect(dialog().getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(dialog().getAttribute('aria-describedby') as string)?.textContent).toBe(TEXT)
    expect(within(dialog()).getAllByRole('button').map((b) => b.textContent)).toEqual(['취소', '지우기'])
    expect(document.activeElement).toBe(button('취소'))
    expect(within(dialog()).queryByRole('checkbox')).toBeNull()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('AC-13510.3: [지우기]를 누르면 한 번 지우고 되면 창을 닫는다(체크 칸이 없으면 false)', async () => {
    const onDelete = vi.fn(async (): Promise<SaveResult> => 'ok')
    const onClose = vi.fn()
    render(<AskDelete title={TITLE} text={TEXT} onClose={onClose} onDelete={onDelete} />)
    await userEvent.setup().click(button('지우기'))
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(false)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-13510.3: check 글이 있으면 꺼진 체크 칸이 있고, 고르면 onDelete에 true가 간다', async () => {
    const user = userEvent.setup()
    const onDelete = vi.fn(async (): Promise<SaveResult> => 'ok')
    render(<AskDelete title={TITLE} text={TEXT} check={CHECK} onClose={vi.fn()} onDelete={onDelete} />)
    const box = within(dialog()).getByRole<HTMLInputElement>('checkbox', { name: CHECK })
    expect(box.checked).toBe(false)
    await user.click(screen.getByText(CHECK)) // 글을 눌러도 켜진다
    expect(box.checked).toBe(true)
    await user.click(button('지우기'))
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('AC-13510.3: 지우는 중에는 단추가 기다림(aria-busy)이고 두 번 눌러도 한 번만 지우며, [취소] · Esc로 닫히지 않는다', async () => {
    const wait = deferred<SaveResult>()
    const onDelete = vi.fn(() => wait.promise)
    const onClose = vi.fn()
    render(<AskDelete title={TITLE} text={TEXT} check={CHECK} onClose={onClose} onDelete={onDelete} />)
    const yes = button('지우기')
    act(() => {
      yes.click()
      yes.click() // 다시 그리기 전에 또 누름
    })
    fireEvent.click(yes)
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(yes.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(button('취소'))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => wait.resolve('ok'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each<[string, () => Promise<SaveResult>]>([
    ["'failed'", async () => 'failed'],
    ["'blocked'", async () => 'blocked'],
    ['던진 오류', async () => Promise.reject(new Error('x'))],
  ])('AC-13510.3: 지우기에 실패하면(%s) 창을 닫지 않고 실패 글을 보이며, 다시 누를 수 있다', async (_, fail) => {
    const user = userEvent.setup()
    const onDelete = vi.fn<(checked: boolean) => Promise<SaveResult>>().mockImplementationOnce(fail).mockResolvedValue('ok')
    const onClose = vi.fn()
    render(<AskDelete title={TITLE} text={TEXT} check={CHECK} onClose={onClose} onDelete={onDelete} />)
    await user.click(within(dialog()).getByRole('checkbox', { name: CHECK }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(button('지우기'))
    expect(onClose).not.toHaveBeenCalled()
    expect(within(dialog()).getByRole('alert').textContent).toBe(FAILED)
    expect(button('지우기').hasAttribute('aria-busy')).toBe(false)
    expect(within(dialog()).getByRole<HTMLInputElement>('checkbox', { name: CHECK }).checked).toBe(true) // 고른 것은 그대로
    await user.click(button('지우기'))
    expect(onDelete).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-13510.3: [취소] · Esc는 지우지 않고 닫고, 바깥을 눌러도 닫히지 않는다', async () => {
    const user = userEvent.setup()
    const onDelete = vi.fn(async (): Promise<SaveResult> => 'ok')
    const onClose = vi.fn()
    render(<AskDelete title={TITLE} text={TEXT} onClose={onClose} onDelete={onDelete} />)
    await user.click(document.querySelector('[data-scrim]') as HTMLElement)
    expect(onClose).not.toHaveBeenCalled()
    await user.click(button('취소'))
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('AC-13510.3: Tab은 창 안에서만 돌고, 닫히면 연 단추로 초점이 돌아간다', async () => {
    const user = userEvent.setup()
    function Page() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            항목 지우기
          </button>
          {open ? <AskDelete title={TITLE} text={TEXT} onClose={() => setOpen(false)} onDelete={async () => 'ok'} /> : null}
        </>
      )
    }
    render(<Page />)
    await user.click(screen.getByRole('button', { name: '항목 지우기' }))
    await user.tab()
    expect(document.activeElement).toBe(button('지우기'))
    await user.tab()
    expect(document.activeElement).toBe(button('취소'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '항목 지우기' }))
  })
})

describe('WonInput — 금액 칸 (design §6)', () => {
  function Won({ start = null, max, onValue }: { start?: number | null; max?: number; onValue?: (value: number | null) => void }) {
    const [value, setValue] = useState<number | null>(start)
    return (
      <WonInput
        id="sum"
        aria-label="금액"
        placeholder="0"
        value={value}
        max={max}
        onChange={(next) => {
          onValue?.(next)
          setValue(next)
        }}
      />
    )
  }
  const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: '금액' })

  it('AC-13509.1 바탕: 숫자만 받고 천 단위 쉼표로 보이며, 올리는 값은 쉼표 없는 정수다. 다 지우면 null', async () => {
    const user = userEvent.setup()
    const onValue = vi.fn()
    render(<Won onValue={onValue} />)
    expect(field().value).toBe('')
    expect(field().id).toBe('sum')
    expect(field().placeholder).toBe('0')
    expect(field().inputMode).toBe('numeric')
    await user.type(field(), '1234567')
    expect(field().value).toBe('1,234,567')
    expect(onValue).toHaveBeenLastCalledWith(1_234_567)
    await user.clear(field())
    expect(field().value).toBe('')
    expect(onValue).toHaveBeenLastCalledWith(null)
  })

  it('AC-13509.1 바탕: 글자 · 빼기 · 소수점은 안 들어가고(붙여 넣어도 다른 금액으로 바뀌지 않음), "14,000,000원"처럼 쉼표 · 원이 붙은 금액은 읽는다', async () => {
    const user = userEvent.setup()
    const onValue = vi.fn()
    render(<Won start={500} onValue={onValue} />)
    expect(field().value).toBe('500')
    await user.type(field(), 'a가-.')
    expect(field().value).toBe('500')
    for (const text of ['-5000', '3.5', '1만']) {
      fireEvent.change(field(), { target: { value: text } })
      expect(field().value, text).toBe('500')
    }
    expect(onValue).not.toHaveBeenCalled()
    fireEvent.change(field(), { target: { value: ' 14,000,000원 ' } })
    expect(field().value).toBe('14,000,000')
    expect(onValue).toHaveBeenCalledExactlyOnceWith(14_000_000)
  })

  it('AC-13509.1 바탕: max를 넘는 숫자는 안 들어간다(max가 없으면 100억까지)', async () => {
    const user = userEvent.setup()
    render(<Won max={999} />)
    await user.type(field(), '1000')
    expect(field().value).toBe('100')
    cleanup()
    render(<Won start={1_000_000_000} />)
    await user.type(field(), '0')
    expect(field().value).toBe('10,000,000,000')
    await user.type(field(), '0')
    expect(field().value).toBe('10,000,000,000')
  })

  it('AC-13509.2 바탕: 가운데를 고쳐도 커서가 끝으로 튀지 않는다(쉼표가 새로 생겨도 이어서 적힌다)', async () => {
    const user = userEvent.setup()
    render(<Won start={1234} />)
    await user.type(field(), '99', { initialSelectionStart: 1, initialSelectionEnd: 1 })
    expect(field().value).toBe('199,234')
  })

  it('막힘(disabled)과 다른 입력 속성이 그대로 간다', () => {
    const onChange = vi.fn()
    render(<WonInput aria-label="금액" value={14_000_000} onChange={onChange} disabled aria-invalid aria-describedby="why" />)
    expect(field().disabled).toBe(true)
    expect(field().value).toBe('14,000,000')
    expect(field().getAttribute('aria-invalid')).toBe('true')
    expect(field().getAttribute('aria-describedby')).toBe('why')
  })
})

describe('Segment — 붙은 단추 (시안 .segg)', () => {
  it('AC-13508.1 바탕: 이름 있는 묶음(role=group)이고 고른 단추만 aria-pressed=true이며, 누르면 그 값을 올린다', async () => {
    const onChange = vi.fn<(value: 'home' | 'book') => void>()
    const options = [
      { value: 'home', name: '한눈에' },
      { value: 'book', name: '장부' },
    ] as const
    render(<Segment label="수입지출 안쪽 메뉴" options={options} value="home" onChange={onChange} />)
    const group = screen.getByRole('group', { name: '수입지출 안쪽 메뉴' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-pressed'), b.getAttribute('type')])).toEqual([
      ['한눈에', 'true', 'button'],
      ['장부', 'false', 'button'],
    ])
    await userEvent.setup().click(buttons[1]!)
    expect(onChange).toHaveBeenCalledExactlyOnceWith('book')
  })
})

describe('Tip — 그래프 말풍선 (시안 .tip)', () => {
  // jsdom은 폭을 셈하지 않는다 → 부모 600, 말풍선 200으로 흉내
  const widths = () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200)
  }
  const ROWS = [
    { name: '들어온 돈', value: '1억 5,320만원', tone: 'in' },
    { name: '나간 돈', value: '1억 2,000만원', tone: 'out' },
    { name: '남은 돈', value: '3,320만원' },
  ] as const

  it('AC-13508.5 바탕: 제목과 줄(이름 · 값)이 있고, 들어온 돈 · 나간 돈 줄에만 그 색 네모가 있다', () => {
    render(
      <div>
        <Tip x={300} title="2026년 11월" rows={ROWS} />
      </div>,
    )
    const tip = screen.getByRole('tooltip')
    expect(tip.textContent).toBe('2026년 11월들어온 돈1억 5,320만원나간 돈1억 2,000만원남은 돈3,320만원')
    const marks = [...tip.querySelectorAll('[aria-hidden="true"]')]
    expect(marks).toHaveLength(2)
    expect(marks[0]!.className).toContain('bg-accent')
    expect(marks[1]!.className).toContain('bg-warning')
  })

  it.each([
    [300, '200px'],
    [10, '0px'],
    [590, '400px'],
  ])('AC-13508.5 바탕: x=%i이면 왼쪽 자리는 %s — 가운데를 맞추되 부모 양 끝에서 넘치지 않는다', (x, left) => {
    widths()
    render(
      <div>
        <Tip x={x} title="2026년 11월" rows={ROWS} />
      </div>,
    )
    expect(screen.getByRole('tooltip').style.left).toBe(left)
  })

  it('AC-13508.5 바탕: 다른 달로 옮기면 자리도 따라간다', () => {
    widths()
    const at = (x: number) => (
      <div>
        <Tip x={x} title="2026년 11월" rows={ROWS} />
      </div>
    )
    const { rerender } = render(at(300))
    rerender(at(400))
    expect(screen.getByRole('tooltip').style.left).toBe('300px')
  })
})

describe('Kpis — 위 칸 넷 또는 셋 (시안 .kpis)', () => {
  const ITEMS = [
    { name: '들어온 돈', value: '1억 5,320만', unit: '원', note: <span>▲ 320만원</span> },
    { name: '나간 돈', value: '1억 2,000만', unit: '원', note: '10월과 같아요' },
    { name: '남은 돈', value: '–', note: '급여를 적으면 보여요' },
    { name: '재료비 비율', value: '12.3', unit: '%', note: '12월 13일까지' },
  ]

  it('AC-13508.2 바탕: 이름 있는 구역에 칸마다 이름 · 값(단위) · 밑 글이 있고, 단위가 없으면 값만 있다', () => {
    render(<Kpis label="11월 숫자" items={ITEMS} />)
    const region = screen.getByRole('region', { name: '11월 숫자' })
    const cells = [...region.querySelectorAll('[data-kpi]')]
    expect(cells.map((cell) => [...cell.children].map((line) => line.textContent))).toEqual([
      ['들어온 돈', '1억 5,320만원', '▲ 320만원'],
      ['나간 돈', '1억 2,000만원', '10월과 같아요'],
      ['남은 돈', '–', '급여를 적으면 보여요'],
      ['재료비 비율', '12.3%', '12월 13일까지'],
    ])
    expect(region.querySelector('.grid-cols-4')).toBeTruthy()
  })

  it('AC-13511.1 바탕: 셋을 주면 세 칸으로 나눈다', () => {
    render(<Kpis label="11월 재료비 숫자" items={ITEMS.slice(0, 3)} />)
    const region = screen.getByRole('region', { name: '11월 재료비 숫자' })
    expect(region.querySelectorAll('[data-kpi]')).toHaveLength(3)
    expect(region.querySelector('.grid-cols-3')).toBeTruthy()
  })
})

describe('모양 규칙', () => {
  it('부품 파일에는 폰 전용 모양(max-md: · max-lg:, 접는 규칙은 빼고) · 임의 색 · overflow-hidden이 없다', () => {
    const dir = join(process.cwd(), 'src/components/cashbook/parts')
    const files = readdirSync(dir).filter((name) => name.endsWith('.tsx') && !name.endsWith('.test.tsx'))
    expect(files.sort()).toEqual(['AskDelete.tsx', 'Kpis.tsx', 'Segment.tsx', 'Tip.tsx', 'WonInput.tsx'])
    for (const name of files) expect(withoutFolds(readFileSync(join(dir, name), 'utf8')), name).not.toMatch(/max-(md|lg):|-\[#|rgba?\(|overflow-hidden/)
  })
})
