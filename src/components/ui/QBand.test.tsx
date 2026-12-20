// @vitest-environment jsdom
import { isInaccessible } from '@testing-library/dom'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ds } from './classes'
import { darkBreaks } from './darkRules'
import { QBand } from './QBand'

afterEach(cleanup)

function expectClasses(element: Element, classes: string) {
  expect([...element.classList]).toEqual(expect.arrayContaining(classes.split(' ')))
  expect(darkBreaks(element.className)).toEqual([])
}

it('AC-17108.3: 알림 띠는 Q, 질문, 칩, 본문, 오른쪽 동작 순이고 읽기 프로그램에는 Q를 숨긴다', () => {
  const { container } = render(
    <QBand
      role="status"
      question="무엇이 바뀌었나요?"
      chip={<span className={ds.chip.warning}>확인 필요</span>}
      action={<a href="#changes">내용 보기</a>}
    >
      항목 두 개가 바뀌었어요.
    </QBand>,
  )

  const band = screen.getByRole('status')
  expect(band).toBe(container.firstElementChild)
  expect(band.matches('div[data-qband]')).toBe(true)
  // 좁으면 줄을 바꾼다(예전 점검 알림 띠의 flex-wrap): 본문은 최소 256px을 받고, 모자라면 제 줄로 내려가 [글 보기]까지 다 보인다
  expectClasses(band, 'flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4')
  expect(band.classList.contains('gap-4')).toBe(false)
  const mark = within(band).getByText('Q', { selector: 'span' })
  expectClasses(mark, 'text-title font-semibold text-q-mark')
  expect(mark.getAttribute('aria-hidden')).toBe('true')
  const question = within(band).getByText('무엇이 바뀌었나요?', { selector: 'strong' })
  const body = within(band).getByText('항목 두 개가 바뀌었어요.', { selector: 'div' })
  expectClasses(question, 'text-subtitle text-ink')
  expectClasses(body, 'min-w-64 flex-1 text-body text-q-ink')
  expect(isInaccessible(question)).toBe(false)
  expect(isInaccessible(body)).toBe(false)
  const chip = within(band).getByText('확인 필요')
  expectClasses(chip, ds.chip.warning)
  const link = within(band).getByRole('link', { name: '내용 보기' })
  expect(link.getAttribute('href')).toBe('#changes')
  expect(link.closest('.ml-auto.text-q-link')).not.toBeNull()
  const order = [mark, question, chip, body, link]
  for (let i = 1; i < order.length; i++) {
    expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
})

it('AC-17108.3: 칩과 동작이 없는 안내 띠도 질문, 여러 줄 본문과 아이콘을 보인다', () => {
  const { container } = render(
    <QBand question="어디에 있나요?" icon={<svg aria-hidden="true" />}>
      <p>첫 번째 칸을 보세요.</p>
      <p>다음 칸도 살펴보세요.</p>
    </QBand>,
  )

  const band = container.firstElementChild!
  expect(band.matches('div[data-qband]')).toBe(true)
  expect(band.hasAttribute('role')).toBe(false)
  expect(band.querySelector('a, button, .text-q-link')).toBeNull()
  expect(band.querySelector('svg')).not.toBeNull()
  expect(band.querySelector('strong')?.textContent).toBe('어디에 있나요?')
  const lines = band.querySelectorAll('div.text-q-ink p')
  expect([...lines].map((line) => line.textContent)).toEqual(['첫 번째 칸을 보세요.', '다음 칸도 살펴보세요.'])
  for (const line of lines) expect(isInaccessible(line)).toBe(false)
})
