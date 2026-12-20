// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { darkBreaks } from './darkRules'
import { Toast } from './Toast'

// 공용 알림 띠 (ui-mockb REQ-17201 AC-17201.5, design.md §4 'Toast.tsx', 시안 #toast)
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const words = (element: Element) => [...element.classList]

describe('AC-17201.5: Toast — 상태 알림 · 그림 · 2.1초 뒤 사라짐', () => {
  it('AC-17201.5: role="status" · aria-live="polite" · data-toast가 있고 글을 보인다', () => {
    render(<Toast text="저장했어요" tone="ok" onDone={() => {}} />)
    const toast = screen.getByRole('status')
    expect(toast.getAttribute('aria-live')).toBe('polite')
    expect(toast.hasAttribute('data-toast')).toBe(true)
    expect(toast.textContent).toContain('저장했어요')
  })

  it('AC-17201.5: 성공(ok)은 초록 ✓ 그림, 정보(info)는 주황 i 그림이고 그림은 data-pop으로 톡 나타난다', () => {
    const { unmount } = render(<Toast text="저장했어요" tone="ok" onDone={() => {}} />)
    const ok = screen.getByRole('status').querySelector('[data-pop]')
    expect(ok, '성공 그림').not.toBeNull()
    expect(ok!.getAttribute('data-icon')).toBe('check')
    expect(words(ok!)).toContain('text-positive')
    unmount()

    render(<Toast text="이미 넣은 자료예요" tone="info" onDone={() => {}} />)
    const info = screen.getByRole('status').querySelector('[data-pop]')
    expect(info!.getAttribute('data-icon')).toBe('info')
    expect(words(info!)).toContain('text-warning')
  })

  it('AC-17201.5: 2100ms 뒤 onDone을 한 번 부르고 띠가 사라진다(그 전에는 그대로)', () => {
    const onDone = vi.fn()
    render(<Toast text="저장했어요" tone="ok" onDone={onDone} />)
    act(() => {
      vi.advanceTimersByTime(2099)
    })
    expect(onDone).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('AC-17201.5 · AC-17210.1: 길게 읽어야 하는 실패 글은 놓는 자리가 준 시간(ms)만큼 남는다 — 옛 화면이 주던 읽을 시간을 줄이지 않는다', () => {
    const onDone = vi.fn()
    render(<Toast text="복사하지 못했어요. 다시 누르거나 숫자를 보고 직접 적어 주세요." tone="info" ms={6000} onDone={onDone} />)
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(screen.queryByRole('status')).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('AC-17201.5: 시안 모양 — 아래 34px 가운데, 13px 21px, toast-bg 바탕 · toast-edge 테두리 · 모서리 13px · 14px 500', () => {
    render(<Toast text="저장했어요" tone="ok" onDone={() => {}} />)
    const toast = screen.getByRole('status')
    expect(words(toast)).toEqual(
      expect.arrayContaining(['fixed', 'inset-x-0', 'bottom-8.5', 'mx-auto', 'w-fit', 'rounded-toast', 'border', 'border-toast-edge', 'bg-toast-bg', 'px-5.25', 'py-3.25', 'text-body', 'font-medium', 'text-ink']),
    )
    // 가운데 맞춤은 translate class가 아니다(ui-toast 키프레임의 transform과 겹치지 않게)
    expect(words(toast).filter((t) => /translate/.test(t))).toEqual([])
    expect(darkBreaks(toast.className)).toEqual([])
  })

  it('AC-17201.5: 소스는 저장소 · 네트워크 · console을 쓰지 않는다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/ui/Toast.tsx'), 'utf8')
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|console\./)
  })
})
