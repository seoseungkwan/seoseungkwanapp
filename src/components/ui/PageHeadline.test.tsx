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
  expectClasses(title, 'text-headline font-semibold text-ink')
  expect(title.classList.contains('text-headline-page')).toBe(false)
  expect(eyebrow.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const end = root.lastElementChild!
  expect(end.contains(screen.getByRole('button', { name: '다시 보기' }))).toBe(true)
  // 폭이 모자라면 오른쪽 칸이 아랫줄로 내려간다(머리 줄의 flex-wrap — 몸통 overflow-x: clip에 잘려 안 보이는 일이 없게). 그 안은 세로로 쌓는다(ui-mockb AC-17201.8)
  expectClasses(end, 'flex min-w-0 flex-col items-end gap-2')
  expect(end.classList.contains('shrink-0')).toBe(false)
  expect(end.contains(title)).toBe(false)
})

it('AC-17108.1: page는 작은 h1을 쓰고 윗글이 없으면 빈 줄도 만들지 않는다', () => {
  const { container } = render(<PageHeadline size="page">기록 목록</PageHeadline>)

  expect(container.firstElementChild?.getAttribute('data-rise')).toBe('0')
  expect(container.querySelector('p')).toBeNull()
  const title = screen.getByRole('heading', { level: 1, name: '기록 목록' })
  expect(title.tagName).toBe('H1')
  expectClasses(title, 'text-headline-page font-semibold text-ink')
  expect(title.classList.contains('text-headline')).toBe(false)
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

it('AC-17201.8: 작은 윗글은 data-type과 글자 수 --chars(글 길이 + 2, 적어도 4)로 한 글자씩 쳐진다', () => {
  render(
    <PageHeadline size="hero" eyebrow="작업 현황">
      이번 주 기록
    </PageHeadline>,
  )
  const eyebrow = screen.getByText('작업 현황', { selector: 'p' })
  expect(eyebrow.hasAttribute('data-type')).toBe(true)
  expect(eyebrow.style.getPropertyValue('--chars')).toBe('7')
  // 타자 칸은 제 글 폭만큼(오른쪽 커서 자리 6px), 줄을 바꾸지 않는다
  expectClasses(eyebrow, 'w-fit whitespace-nowrap pr-1.5')
})

it('AC-17201.8: 아이콘과 함께 넘긴 윗글도 글자만 세고, 짧으면 4로 둔다', () => {
  const { unmount } = render(
    <PageHeadline size="page" eyebrow={<><svg aria-hidden="true" />도구 모음</>}>
      새 기록
    </PageHeadline>,
  )
  expect(screen.getByText('도구 모음', { selector: 'p' }).style.getPropertyValue('--chars')).toBe('7')
  unmount()
  render(<PageHeadline eyebrow="표">새 기록</PageHeadline>)
  expect(screen.getByText('표', { selector: 'p' }).style.getPropertyValue('--chars')).toBe('4')
})

it('AC-17201.8: 머리말은 §1 머리말 크기(hero = text-headline, page = text-headline-page), 오른쪽 칸은 세로로 쌓여 오른쪽 끝, 아래 여백 23px', () => {
  const { container } = render(
    <PageHeadline size="hero" eyebrow="통계" aside={<><button>새로 읽기</button><span>12월 20일</span></>}>
      이번 달
    </PageHeadline>,
  )
  const root = container.firstElementChild!
  expectClasses(root, 'mb-5.75')
  expectClasses(screen.getByRole('heading', { level: 1 }), 'text-headline')
  const end = root.lastElementChild!
  expectClasses(end, 'flex-col items-end gap-2')
  expect(end.classList.contains('flex-wrap')).toBe(false)
  expect(end.classList.contains('items-center')).toBe(false)
})

it('AC-17201.8: 크기를 주지 않으면 큰 머리말(hero = text-headline)이다 — 다른 탭 기본(design.md §1 · §4). page는 넘긴 곳(예약 · 내 일정 · MediAi)만', () => {
  render(<PageHeadline>재고</PageHeadline>)
  const title = screen.getByRole('heading', { level: 1 })
  expectClasses(title, 'text-headline font-semibold text-ink')
  expect(title.classList.contains('text-headline-page')).toBe(false)
})

it('AC-18510.3: compact는 24px(text-heading-m) 한 줄이고 가운데로 맞추며 아래 여백이 없다', () => {
  const { container } = render(<PageHeadline size="compact" aside={<button>파일 올리기</button>}>점검 결과</PageHeadline>)
  const root = container.firstElementChild!
  expectClasses(screen.getByRole('heading', { level: 1 }), 'text-heading-m font-semibold text-ink')
  expectClasses(root, 'items-center')
  expect([...root.classList].some((name) => name === 'items-end' || name.startsWith('mb-'))).toBe(false)
})
