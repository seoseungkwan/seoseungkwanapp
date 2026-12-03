// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { BitEmpty, BitLoadContext, SnapshotBoxContext, type BitLoad, type SnapshotBox } from './BitEmpty'

// 비트 전용 칸의 빈 자리 상자 (stats-tabs REQ-9104, design.md §4, 시안 docs/mockups/stats-tabs/index.html .ph).
// 상자는 받은 제목·설명을 그대로 그리고, 단추는 문맥(BitLoadContext)이 있고 load가 거짓이 아닐 때만 그린다.
// 글은 requirements.md AC-9104.2 글 그대로다(칸 파일이 정해 넘긴다). onLoad는 가짜 함수다

afterEach(cleanup)

const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const tokens = (value: string) => value.split(/\s+/).filter(Boolean)

const NOT_HERE = { title: '비트 PC에서 불러오면 보여요', text: '진료 줄은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.' }
const NOT_LOADED = { title: '이 기간은 아직 불러오지 않았어요', text: '[이 기간 불러오기]를 누르면 보여요.' }
const OLD_HELPER = {
  title: '도우미를 업데이트하면 보여요',
  text: '새 도우미가 나이·보험·동네·접수 시각·원장님을 함께 읽어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.',
}
const MONEY = '금액은 서버에 저장하지 않아서, 비트 PC에서 불러온 화면에서만 볼 수 있어요.'
const LOAD = '이 기간 불러오기'
const LOADING = '불러오는 중'

const ready = (onLoad = vi.fn()): NonNullable<BitLoad> => ({ onLoad, busy: false, loading: false })
const withLoad = (value: BitLoad, children: ReactNode) => <BitLoadContext.Provider value={value}>{children}</BitLoadContext.Provider>
const boxOf = (container: HTMLElement) => container.querySelector('[data-bit-empty]')!

describe('AC-9104.1: 빈 자리 상자 모양', () => {
  it('AC-9104.1: 점선 상자(통계 회색 바탕 · 모서리 8 · 높이 124px 이상)이고 제목·옆 글 아래 자리(위 12px)에 놓인다', () => {
    const { container } = render(withLoad(ready(), <BitEmpty {...NOT_HERE} />))
    const box = boxOf(container)
    expect(box).not.toBeNull()
    expect(box.tagName).toBe('DIV')
    expect(container.firstElementChild).toBe(box)
    expect(classes(box)).toEqual(
      expect.arrayContaining(['mt-3', 'flex', 'flex-wrap', 'items-center', 'border', 'border-dashed', 'border-st-line-2', 'bg-st-canvas', 'rounded-st-sm', 'min-h-31', 'px-6', 'py-5']),
    )
    expect(classes(box)).not.toContain('flex-col')
  })

  it('AC-9104.1: 안에 동그란 모니터 그림 · 굵은 제목 · 설명 한 줄 · 오른쪽 단추 차례다', () => {
    const { container } = render(withLoad(ready(), <BitEmpty {...NOT_HERE} />))
    const box = boxOf(container)
    const [circle, words, button] = [...box.children]
    expect(box.children).toHaveLength(3)
    expect(circle!.tagName).toBe('SPAN')
    expect(classes(circle!)).toEqual(expect.arrayContaining(['flex', 'size-10', 'shrink-0', 'items-center', 'justify-center', 'rounded-full', 'bg-surface', 'text-st-muted']))
    expect(circle!.innerHTML).toBe(renderToStaticMarkup(<Icon name="monitor" size={20} />))
    expect(words!.textContent).toBe(`${NOT_HERE.title}${NOT_HERE.text}`)
    expect(classes(words!)).toEqual(expect.arrayContaining(['min-w-0', 'grow', 'basis-65']))
    const title = screen.getByText(NOT_HERE.title)
    expect(classes(title)).toEqual(expect.arrayContaining(['text-body', 'font-semibold', 'text-st-ink']))
    const text = screen.getByText(NOT_HERE.text)
    expect(classes(text)).toEqual(expect.arrayContaining(['text-small', 'text-st-ink-2']))
    expect(classes(text)).not.toContain('font-semibold')
    expect(button!.tagName).toBe('BUTTON')
    expect(box.textContent).toBe(`${NOT_HERE.title}${NOT_HERE.text}${LOAD}`)
  })

  it('AC-9104.1: 단추는 보조 단추 `이 기간 불러오기`이고 앞에 모니터 그림이 있다', () => {
    render(withLoad(ready(), <BitEmpty {...NOT_HERE} />))
    const button = screen.getByRole('button', { name: LOAD })
    expect(button.getAttribute('type')).toBe('button')
    expect(classes(button)).toEqual(expect.arrayContaining(tokens(ds.button.secondary)))
    expect(button.innerHTML).toBe(`${renderToStaticMarkup(<Icon name="monitor" />)}${LOAD}`)
  })

  it('AC-9104.1: compact(좁은 칸 · Block 전환)는 작은 상자로 그림 없이 단추가 글 아래에 있다', () => {
    const { container } = render(withLoad(ready(), <BitEmpty {...NOT_HERE} compact />))
    const box = boxOf(container)
    expect(classes(box)).toEqual(
      expect.arrayContaining(['mt-3', 'flex', 'flex-col', 'items-start', 'border', 'border-dashed', 'border-st-line-2', 'bg-st-canvas', 'rounded-st-sm', 'px-4', 'py-3']),
    )
    expect(classes(box)).not.toContain('min-h-31')
    expect(box.querySelector('.rounded-full')).toBeNull()
    expect(box.children).toHaveLength(2)
    const [words, button] = [...box.children]
    expect(words!.textContent).toBe(`${NOT_HERE.title}${NOT_HERE.text}`)
    expect(button).toBe(screen.getByRole('button', { name: LOAD }))
    expect(classes(button!)).toEqual(expect.arrayContaining(tokens(ds.button.secondarySmall)))
    expect(button!.querySelector('svg')).not.toBeNull()
  })

  it('AC-9104.1: 상자 안에 상자(네 변 테두리 상자)가 없다', () => {
    for (const compact of [false, true]) {
      const { container, unmount } = render(withLoad(ready(), <BitEmpty {...NOT_HERE} compact={compact} />))
      const box = boxOf(container)
      const inner = [...box.querySelectorAll('div, section, ul, ol, li')].filter((el) => classes(el).includes('border'))
      expect(inner).toEqual([])
      unmount()
    }
  })
})

describe('AC-9104.2: 상자 글은 받은 그대로 · 단추는 load가 거짓이면 없음', () => {
  it.each([
    ['(가) 이 기기에서 안 불러옴', NOT_HERE],
    ['(나) 이 기간 없음', NOT_LOADED],
    ['(라) 보고 문장 금액', { title: NOT_HERE.title, text: MONEY }],
  ])('AC-9104.2: %s — 제목·설명이 한 글자도 다르지 않고 단추가 있다', (_name, note) => {
    const { container } = render(withLoad(ready(), <BitEmpty {...note} />))
    expect(boxOf(container).textContent).toBe(`${note.title}${note.text}${LOAD}`)
    expect(screen.getByRole('button', { name: LOAD })).toBeTruthy()
  })

  it('AC-9104.2: (다) 옛 도우미 · 접수 없음처럼 load={false}면 문맥이 있어도 단추가 없다(글은 그대로)', () => {
    const onLoad = vi.fn()
    const { container } = render(
      withLoad(
        ready(onLoad),
        <>
          <BitEmpty {...OLD_HELPER} load={false} />
          <BitEmpty title="자료 없음" text="이 기간에 불러온 접수가 없어요." load={false} compact />
        </>,
      ),
    )
    expect(screen.queryByRole('button')).toBeNull()
    const boxes = container.querySelectorAll('[data-bit-empty]')
    expect([...boxes].map((box) => box.textContent)).toEqual([`${OLD_HELPER.title}${OLD_HELPER.text}`, '자료 없음이 기간에 불러온 접수가 없어요.'])
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('AC-9104.2: (마) 지난 기간 보고 문장처럼 load={false}면 설명만 바뀐 상자이고 단추가 없다', () => {
    const past = '지난 기간을 볼 때는 불러와도 보고 문장이 바뀌지 않아요. 최근 기간을 골라 불러오면 보여요.'
    const { container } = render(withLoad(ready(), <BitEmpty title={NOT_HERE.title} text={past} load={false} />))
    expect(boxOf(container).textContent).toBe(`${NOT_HERE.title}${past}`)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('AC-9104.2: load를 주지 않으면 참으로 본다(문맥이 있으면 단추)', () => {
    render(withLoad(ready(), <BitEmpty {...NOT_LOADED} />))
    expect(screen.getByRole('button', { name: LOAD })).toBeTruthy()
  })
})

describe('AC-9104.5: 이 기기에서 불러올 수 없음(문맥 null) → 단추 없음', () => {
  it('AC-9104.5: 문맥을 주지 않으면(기본 null) 단추가 없고 글은 그대로다', () => {
    const { container } = render(<BitEmpty {...NOT_HERE} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(boxOf(container).textContent).toBe(`${NOT_HERE.title}${NOT_HERE.text}`)
    expect(boxOf(container).querySelector('.rounded-full')).not.toBeNull()
  })

  it('AC-9104.5: 문맥 값이 null이면 load가 참이어도 단추가 없다(compact도)', () => {
    render(
      withLoad(
        null,
        <>
          <BitEmpty {...NOT_LOADED} load />
          <BitEmpty {...NOT_LOADED} load compact />
        </>,
      ),
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getAllByText(NOT_LOADED.title)).toHaveLength(2)
  })

  it('AC-9104.5: 문맥 기본값은 null이다', () => {
    let seen: BitLoad | undefined
    const Probe = () => (
      <BitLoadContext.Consumer>
        {(value) => {
          seen = value
          return null
        }}
      </BitLoadContext.Consumer>
    )
    render(<Probe />)
    expect(seen).toBeNull()
  })
})

describe('AC-9104.4: 단추를 누르면 기간 카드 [이 기간 불러오기]와 같은 일 · 일 중엔 막힘', () => {
  it('AC-9104.4: 누르면 문맥의 onLoad를 한 번 부른다(인자 없음)', () => {
    const onLoad = vi.fn()
    render(withLoad(ready(onLoad), <BitEmpty {...NOT_HERE} />))
    const button = screen.getByRole('button', { name: LOAD })
    expect(button.hasAttribute('aria-disabled')).toBe(false)
    fireEvent.click(button)
    expect(onLoad).toHaveBeenCalledTimes(1)
    expect(onLoad).toHaveBeenCalledWith()
  })

  it('AC-9104.4: compact 단추도 같은 onLoad를 부른다', () => {
    const onLoad = vi.fn()
    render(withLoad(ready(onLoad), <BitEmpty {...NOT_HERE} compact />))
    fireEvent.click(screen.getByRole('button', { name: LOAD }))
    expect(onLoad).toHaveBeenCalledTimes(1)
  })

  it('AC-9104.4: 일이 있으면(busy) aria-disabled="true"이고 눌러도 부르지 않는다(파일 읽기 같은 다른 일이면 글은 그대로)', () => {
    const onLoad = vi.fn()
    render(withLoad({ onLoad, busy: true, loading: false }, <BitEmpty {...NOT_HERE} />))
    const button = screen.getByRole('button', { name: LOAD })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('AC-9104.4: 비트 불러오기 중(loading)이면 글이 `불러오는 중`이고 막혀 있다', () => {
    const onLoad = vi.fn()
    render(withLoad({ onLoad, busy: true, loading: true }, <BitEmpty {...NOT_HERE} />))
    expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
    const button = screen.getByRole('button', { name: LOADING })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(within(button).getByText(LOADING)).toBeTruthy()
    expect(button.querySelector('svg')).not.toBeNull()
    fireEvent.click(button)
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('AC-9104.4: 여러 상자가 같은 문맥을 읽어 모두 함께 막히고 함께 풀린다', () => {
    const onLoad = vi.fn()
    const view = (value: BitLoad) => withLoad(value, <><BitEmpty {...NOT_HERE} /><BitEmpty {...NOT_LOADED} compact /></>)
    const { rerender } = render(view({ onLoad, busy: true, loading: true }))
    expect(screen.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-disabled')])).toEqual([
      [LOADING, 'true'],
      [LOADING, 'true'],
    ])
    rerender(view({ onLoad, busy: false, loading: false }))
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => [b.textContent, b.hasAttribute('aria-disabled')])).toEqual([
      [LOAD, false],
      [LOAD, false],
    ])
    fireEvent.click(buttons[1]!)
    expect(onLoad).toHaveBeenCalledTimes(1)
  })
})

// 보는 의원 저장본 상자(stats-snapshot REQ-4204 AC-4204.4, design.md §4 '빈 상자'): 통계 화면이 SnapshotBoxContext로 갈래 글을 주면
// 칸이 넘긴 제목·설명 대신 그 글을 그리고 단추가 없다. 'reading'이면 아무것도 그리지 않고, null(기본)이면 지금 그대로다. 글은 requirements.md 그대로
describe('AC-4204.4: 저장본 빈 상자 문맥(SnapshotBoxContext)', () => {
  const NONE = { title: '아직 저장된 비트 숫자가 없어요', text: '그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요.' }
  const FAIL = { title: '저장된 비트 숫자를 읽지 못했어요', text: '인터넷 연결을 확인하고 다시 열어 주세요. 오류 번호 E-STATS-READ-FAILED' }
  const withBox = (box: SnapshotBox | null, children: ReactNode) => <SnapshotBoxContext.Provider value={box}>{children}</SnapshotBoxContext.Provider>

  it('AC-4204.4: 상자 값이면 칸이 넘긴 글 대신 그 제목·설명이고, 불러오기 문맥이 있어도 단추가 없다(모양은 그대로)', () => {
    const onLoad = vi.fn()
    const { container } = render(withLoad(ready(onLoad), withBox(NONE, <BitEmpty {...NOT_HERE} />)))
    const box = boxOf(container)
    expect(box.textContent).toBe(`${NONE.title}${NONE.text}`)
    expect(screen.queryByText(NOT_HERE.title)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(box.querySelector('.rounded-full')).not.toBeNull()
    expect(classes(screen.getByText(NONE.title))).toEqual(expect.arrayContaining(['text-body', 'font-semibold', 'text-st-ink']))
    expect(classes(screen.getByText(NONE.text))).toEqual(expect.arrayContaining(['text-small', 'text-st-ink-2']))
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('AC-4204.4: 작은 상자(compact)·load={false} 상자도 글만 바뀌고 단추가 없다', () => {
    const { container } = render(
      withLoad(
        ready(),
        withBox(
          FAIL,
          <>
            <BitEmpty {...NOT_LOADED} compact />
            <BitEmpty {...OLD_HELPER} load={false} />
          </>,
        ),
      ),
    )
    const boxes = [...container.querySelectorAll('[data-bit-empty]')]
    expect(boxes.map((box) => box.textContent)).toEqual([`${FAIL.title}${FAIL.text}`, `${FAIL.title}${FAIL.text}`])
    expect(classes(boxes[0]!)).toContain('flex-col')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it("AC-4204.4: 'reading'(저장본을 읽는 중)이면 상자를 그리지 않는다", () => {
    const { container } = render(withLoad(ready(), withBox('reading', <BitEmpty {...NOT_HERE} />)))
    expect(container.innerHTML).toBe('')
  })

  it('AC-4204.4·AC-4204.6: 문맥 값이 null이거나 문맥이 없으면 지금 그대로(받은 글 · 문맥이 있으면 단추)다', () => {
    const { container, unmount } = render(withLoad(ready(), withBox(null, <BitEmpty {...NOT_HERE} />)))
    expect(boxOf(container).textContent).toBe(`${NOT_HERE.title}${NOT_HERE.text}${LOAD}`)
    unmount()
    let seen: SnapshotBox | null | undefined
    const Probe = () => (
      <SnapshotBoxContext.Consumer>
        {(value) => {
          seen = value
          return null
        }}
      </SnapshotBoxContext.Consumer>
    )
    render(<Probe />)
    expect(seen).toBeNull()
  })
})
