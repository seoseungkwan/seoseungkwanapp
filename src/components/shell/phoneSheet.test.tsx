// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { ShellDialog } from './ShellDialog'

// 앱 틀 창(전체 메뉴 · 계정)의 폰 모양 (specs/phone-app REQ-19303, 시안 docs/mockups/phone-app 전체 메뉴)

afterEach(() => cleanup())

const PC = `${ds.layer} fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-32px)] w-[min(490px,88%)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto px-6 pt-5.75 pb-6 text-left whitespace-normal focus:outline-none`

describe('REQ-19303 앱 틀 창은 아래에서', () => {
  const box = () => {
    render(
      <ShellDialog id="a" title="전체 메뉴" onClose={vi.fn()}>
        내용
      </ShellDialog>,
    )
    return Array.from(screen.getByRole('dialog').classList)
  }

  it('AC-19303.1: 768px 미만은 아래 메뉴 바로 위 꽉 찬 폭이고 위 모서리만 둥글며, 길면 창 안에서 밀린다', () => {
    const got = box()
    for (const cls of [
      'max-md:top-auto', 'max-md:bottom-(--phone-bar)', 'max-md:left-0', 'max-md:w-full', 'max-md:translate-x-0', 'max-md:translate-y-0',
      'max-md:rounded-b-none', 'max-md:border-x-0', 'max-md:border-b-0', 'max-md:max-h-[calc(100dvh-var(--phone-bar)-32px)]',
    ]) expect(got, cls).toContain(cls)
    expect(got).toContain('overflow-y-auto')
    expect(got).toContain('overscroll-contain')
  })

  it('AC-19303.1: 768px 이상 클래스는 하나도 바뀌지 않는다', () => {
    const got = box().filter((cls) => !cls.startsWith('max-md:') && cls !== 'overscroll-contain')
    expect([...got].sort()).toEqual([...new Set(PC.split(' '))].sort())
  })
})
