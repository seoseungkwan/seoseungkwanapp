// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DemoContext, useDemo } from './useDemo'

afterEach(cleanup)

function Probe() {
  return <p>{useDemo() ? '체험' : '진짜'}</p>
}

describe('AC-14002.1 useDemo', () => {
  it('AC-14002.1: 감싸지 않으면 체험이 아니다(진짜 화면은 지금 그대로)', () => {
    render(<Probe />)
    expect(screen.getByText('진짜')).toBeTruthy()
  })

  it('AC-14002.1: DemoContext가 참이면 체험이다', () => {
    render(
      <DemoContext.Provider value={true}>
        <Probe />
      </DemoContext.Provider>,
    )
    expect(screen.getByText('체험')).toBeTruthy()
  })
})
