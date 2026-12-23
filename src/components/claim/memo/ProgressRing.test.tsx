// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ProgressRing } from './ProgressRing'

afterEach(cleanup)
const inner = (done: number, all: number) => render(<ProgressRing done={done} all={all} />).container.querySelector('[data-ring] > b')!
const words = (element: Element) => element.className.split(/\s+/)

describe('REQ-19204 진행 고리의 수가 고리 밖으로 나오지 않는다', () => {
  it.each([
    [0, 0],
    [2, 5],
    [12, 43],
  ])('AC-19204.1: 다섯 글자까지(%i/%i)는 지금처럼 한 줄 13px이다', (done, all) => {
    const text = inner(done, all)
    expect(text.textContent).toBe(`${done}/${all}`)
    expect(text.children).toHaveLength(0)
    expect(words(text)).toEqual(expect.arrayContaining(['size-10.75', 'text-small', 'font-semibold', 'tabular-nums']))
  })

  it.each([
    [7, 1484],
    [100, 126],
    [712, 1484],
  ])('AC-19204.1: 더 길면(%i/%i) 완료 수와 전체가 가는 줄을 사이에 두고 위아래 두 줄 12px이다', (done, all) => {
    const text = inner(done, all)
    expect([...text.children].map((line) => line.textContent)).toEqual([String(done), String(all)])
    expect(words(text)).toEqual(expect.arrayContaining(['size-10.75', 'flex-col', 'text-caption', 'leading-none']))
    expect(words(text)).not.toContain('text-small')
    expect(words(text.children[1])).toContain('border-t')
  })
})
