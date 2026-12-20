// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { darkBreaks } from './darkRules'
import { Accent, PageHeadline } from './PageHeadline'

afterEach(cleanup)

function expectClasses(element: Element, classes: string) {
  expect([...element.classList]).toEqual(expect.arrayContaining(classes.split(' ')))
  expect(darkBreaks(element.className)).toEqual([])
}

it('AC-17108.1: hero는 첫 등장 순서에 짧은 선과 윗글, 큰 제목, 오른쪽 끝 도구를 그린다', () => {
  const { container } = render(
    <PageHeadline size="hero" eyebrow="작업 현황" aside={<button>다시 보기</button>} className="mb-4">
      이번 주 기록
    </PageHeadline>,
  )

  const root = container.firstElementChild!
  expect(root.matches('div[data-rise="0"]')).toBe(true)
  expectClasses(root, 'flex flex-wrap items-end justify-between gap-x-6 gap-y-3 mb-4')
  expect(root.classList.contains('gap-6')).toBe(false)
  const eyebrow = screen.getByText('작업 현황', { selector: 'p' })
  expectClasses(eyebrow, 'flex items-center text-body font-semibold text-accent before:h-0.5 before:w-5.5 before:bg-current')
  const title = screen.getByRole('heading', { level: 1, name: '이번 주 기록' })
  expect(title.tagName).toBe('H1')
  expectClasses(title, 'text-display font-semibold text-ink')
  expect(title.classList.contains('text-display-m')).toBe(false)
  expect(eyebrow.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const end = root.lastElementChild!
  expect(end.contains(screen.getByRole('button', { name: '다시 보기' }))).toBe(true)
  // 폭이 모자라면 오른쪽 칸이 아랫줄로 내려가고 그 안 단추도 줄을 바꾼다(예전 머리 줄의 flex-wrap — 몸통 overflow-x: clip에 잘려 안 보이는 일이 없게)
  expectClasses(end, 'flex min-w-0 flex-wrap items-center gap-3')
  expect(end.classList.contains('shrink-0')).toBe(false)
  expect(end.contains(title)).toBe(false)
})

it('AC-17108.1: page는 작은 h1을 쓰고 윗글이 없으면 빈 줄도 만들지 않는다', () => {
  const { container } = render(<PageHeadline size="page">기록 목록</PageHeadline>)

  expect(container.firstElementChild?.getAttribute('data-rise')).toBe('0')
  expect(container.querySelector('p')).toBeNull()
  const title = screen.getByRole('heading', { level: 1, name: '기록 목록' })
  expect(title.tagName).toBe('H1')
  expectClasses(title, 'text-display-m font-semibold text-ink')
  expect(title.classList.contains('text-display')).toBe(false)
})

it('AC-17108.1: 윗글과 제목이 같은 문자열이면 제목만 한 번 나온다', () => {
  const { container } = render(<PageHeadline size="page" eyebrow="보관함">보관함</PageHeadline>)

  expect(container.querySelector('p')).toBeNull()
  expect(screen.getByText('보관함')).toBe(screen.getByRole('heading', { level: 1 }))
})

it('AC-17108.1: 아이콘과 글을 함께 넘긴 윗줄을 그대로 둔다', () => {
  render(
    <PageHeadline size="page" eyebrow={<><svg aria-hidden="true" />도구</>}>
      새 기록
    </PageHeadline>,
  )

  expect(screen.getByText('도구', { selector: 'p' }).querySelector('svg')).not.toBeNull()
})

it('AC-17108.2: Accent는 강조한 부분만 줄바꿈 없이 고정 폭 숫자로 보인다', () => {
  render(<h1>기록 <Accent>3,210건</Accent></h1>)

  const accent = screen.getByText('3,210건', { selector: 'span' })
  expectClasses(accent, 'text-accent whitespace-nowrap tabular-nums')
  expect(screen.getByRole('heading', { name: '기록 3,210건' }).contains(accent)).toBe(true)
})
