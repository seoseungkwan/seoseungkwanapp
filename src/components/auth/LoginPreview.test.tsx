// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nestedBoxes } from '@/testing/boxes'
import { LoginPreview } from './LoginPreview'

// 로그인 오른쪽 탭 [의원 통계]·[원장님 보고 예시] (login-report REQ-13102). 시간은 가짜 시계로 민다

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms)
  })
const tab = (name: string) => screen.getByRole('tab', { name })
const panels = () => [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')]
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const currentSlide = () => [...document.querySelectorAll('section[aria-roledescription="장"]')].findIndex((s) => s.classList.contains('ln-on')) + 1

describe('AC-13102.1: 탭 줄과 칸', () => {
  it('AC-13102.1: 상자 맨 위가 탭 줄이고 [의원 통계]가 골라져 있으며, 탭과 칸이 서로 이어진다', () => {
    const { container } = render(<LoginPreview />)
    const list = screen.getByRole('tablist', { name: '미리보기 고르기' })
    expect(container.firstElementChild!.firstElementChild).toBe(list)
    expect(screen.getAllByRole('tab').map((t) => [t.textContent, t.getAttribute('aria-selected'), t.tabIndex])).toEqual([
      ['의원 통계', 'true', 0],
      ['원장님 보고 예시', 'false', -1],
    ])
    expect(panels().map((p) => p.hidden)).toEqual([false, true])
    screen.getAllByRole('tab').forEach((t, i) => {
      expect(t.getAttribute('aria-controls')).toBe(panels()[i]!.id)
      expect(panels()[i]!.getAttribute('aria-labelledby')).toBe(t.id)
    })
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-13102.5: 두 칸의 높이 클래스가 같고(420px), hidden을 이기는 display 클래스가 없다', () => {
    render(<LoginPreview />)
    for (const panel of panels()) {
      expect(tokens(panel)).toContain('h-105')
      expect(tokens(panel).filter((c) => /^(?:block|flex|grid|inline)/.test(c))).toEqual([])
    }
  })
})

describe('AC-13102.2·AC-13102.3: 바꾸기', () => {
  it('AC-13102.2: [원장님 보고 예시]를 누르면 시간을 밀지 않아도 바로 보고서가 보이고 통계 칸은 숨는다', () => {
    render(<LoginPreview />)
    fireEvent.click(tab('원장님 보고 예시'))
    expect(panels().map((p) => p.hidden)).toEqual([true, false])
    expect(screen.getByRole('heading', { name: '2026년 11월 의원 운영 보고' })).toBeTruthy()
    expect(tab('원장님 보고 예시').getAttribute('aria-selected')).toBe('true')
  })

  it('AC-13102.3: 3장을 보다 보고서를 1분 열어 두고 돌아오면 3장부터 이어진다', () => {
    render(<LoginPreview />)
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    expect(currentSlide()).toBe(3)
    tick(1000)
    fireEvent.click(tab('원장님 보고 예시'))
    tick(60000)
    fireEvent.click(tab('의원 통계'))
    expect(currentSlide()).toBe(3)
    tick(2900)
    expect(currentSlide()).toBe(3)
    tick(200)
    expect(currentSlide()).toBe(4)
  })
})

describe('AC-13102.4: 키보드', () => {
  it('AC-13102.4: →·←(돌기)·Home·End로 바로 고르고 초점도 옮긴다', () => {
    render(<LoginPreview />)
    const list = screen.getByRole('tablist')
    act(() => tab('의원 통계').focus())
    const press = (key: string, name: string) => {
      fireEvent.keyDown(list, { key })
      expect(tab(name).getAttribute('aria-selected'), key).toBe('true')
      expect(document.activeElement, key).toBe(tab(name))
      expect(screen.getAllByRole('tab').filter((t) => t.tabIndex === 0)).toEqual([tab(name)])
    }
    press('ArrowRight', '원장님 보고 예시')
    press('ArrowRight', '의원 통계')
    press('ArrowLeft', '원장님 보고 예시')
    press('Home', '의원 통계')
    press('End', '원장님 보고 예시')
  })
})
