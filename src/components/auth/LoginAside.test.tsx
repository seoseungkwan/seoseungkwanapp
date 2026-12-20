// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DashboardPreview } from '@/components/preview/DashboardPreview'
import { ds } from '@/components/ui/classes'
import { nestedBoxes } from '@/testing/boxes'
import { LoginAside } from './LoginAside'

// 로그인 오른쪽 칸 (login-report REQ-13105, login-numbers AC-9801.1의 소개 문장은 뺐다)

afterEach(cleanup)
const tokens = (text: string) => text.split(/\s+/).filter(Boolean)
const cards = () => within(screen.getByRole('list', { name: '함께 쓰는 기능' })).getAllByRole('listitem')

describe('AC-17116.3: 미리보기와 기능 카드', () => {
  it('AC-17116.3: 미리보기 → 청구메모 → 환자 알림톡 순서로 카드가 나타난다', () => {
    render(<LoginAside />)
    const items = [screen.getByRole('tablist'), ...cards()]
    expect(items).toHaveLength(3)
    const delays = items.map((item) => item.closest('[data-rise]')?.getAttribute('data-rise') ?? '')
    for (const delay of delays) expect(delay, '카드별 data-rise').toMatch(/^[0-5]$/)
    expect(Number(delays[0])).toBeLessThan(Number(delays[1]))
    expect(Number(delays[1])).toBeLessThan(Number(delays[2]))
  })

  it('AC-17116.3: 탭을 바꿔도 지금 칸만 강조색 글자와 밑줄을 함께 쓴다', () => {
    render(<LoginAside />)
    const stats = screen.getByRole('tab', { name: '의원 통계' })
    const report = screen.getByRole('tab', { name: '원장님 보고 예시' })
    const check = (current: HTMLElement, other: HTMLElement) => {
      expect(current.getAttribute('aria-selected')).toBe('true')
      for (const token of ['text-accent', 'after:bg-accent']) {
        expect.soft(tokens(current.className)).toContain(token)
        expect(tokens(other.className)).not.toContain(token)
      }
    }
    check(stats, report)
    fireEvent.click(report)
    check(report, stats)
  })

  it('AC-17118.4: 내원 환자 선 끝의 팁은 글·자리·모서리를 지키고 ds.tone.toast를 쓴다', () => {
    render(<LoginAside />)
    const show = screen.getByRole('region', { name: '숫자로 보는 우리 의원' })
    const tip = within(show).getByText('11월 1,284명', { selector: '.ln-tip' })
    expect(tokens(tip.className)).toEqual(expect.arrayContaining([
      'absolute', 'right-0', 'bottom-3', 'rounded-control', ...tokens(ds.tone.toast),
    ]))
  })
})

describe('AC-17116.3: 숫자로 보는 우리 의원', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function show(reduce: boolean) {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] })
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query === '(prefers-reduced-motion: reduce)' }))
    render(<LoginAside />)
    return screen.getByRole('region', { name: '숫자로 보는 우리 의원' })
  }

  const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

  it('AC-17116.3: 여섯 장과 예시 숫자가 그대로이고 첫 숫자를 센 뒤 4초에 다음 장으로 간다', () => {
    const region = show(false)
    const slides = [...region.querySelectorAll('.ln-slide')]
    expect(slides.map((s) => s.getAttribute('aria-label'))).toEqual([
      '1 / 6 내원 환자', '2 / 6 신환과 재진', '3 / 6 매출', '4 / 6 처방 비중', '5 / 6 붐비는 시간', '6 / 6 재방문',
    ])
    expect(within(region).getAllByText('예시 데이터')).toHaveLength(6)
    const number = slides[0].querySelector('[data-to]')
    expect(number?.textContent).toBe('0')
    tick(720)
    expect(number?.textContent).toBe('1,284')
    tick(3280) // 첫 프레임(16ms)부터 4초를 잰다
    expect(region.querySelector('.ln-on')).toBe(slides[0])
    tick(16)
    expect(region.querySelector('.ln-on')).toBe(slides[1])
  })

  it('AC-17116.3: 움직임 줄이기면 처음부터 끝값이고 자동으로 넘기지 않으며 다음 장 단추는 동작한다', () => {
    const region = show(true)
    const current = () => region.querySelector('.ln-on')?.getAttribute('aria-label')
    expect(region.querySelector('.ln-on [data-to]')?.textContent).toBe('1,284')
    expect(within(region).queryByRole('button', { name: '멈추기' })).toBeNull()
    tick(8000)
    expect(current()).toBe('1 / 6 내원 환자')
    fireEvent.click(within(region).getByRole('button', { name: '다음 장' }))
    expect(current()).toBe('2 / 6 신환과 재진')
  })
})

describe('AC-13105.1: 탭 상자 아래 기능 카드 둘', () => {
  it('AC-13105.1: 탭 상자 바깥 바로 아래에 카드 둘 — 글과 "연동 예정" 칩, 누르는 것이 없다', () => {
    const { container } = render(<LoginAside />)
    const root = container.firstElementChild as HTMLElement
    const [preview, list] = [...root.children]
    expect(root.children).toHaveLength(2)
    expect(preview!.contains(screen.getByRole('tablist'))).toBe(true)
    expect(list).toBe(screen.getByRole('list', { name: '함께 쓰는 기능' }))
    expect(cards().map((card) => [...card.querySelectorAll('p')].map((p) => p.textContent))).toEqual([
      ['청구메모 자동입력', '내용 확인 후 차트에 입력'],
      ['환자 알림톡연동 예정', '예약 전날 내원 시간 안내'],
    ])
    expect(tokens(screen.getByText('연동 예정').className)).toEqual(expect.arrayContaining(tokens(ds.chip.neutral)))
    expect(list!.querySelectorAll('a, button')).toHaveLength(0)
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-9801.1: 슬라이드쇼는 하나이고 옛 소개 문장·대시보드 미리보기(DashboardPreview)는 없다', () => {
    render(<LoginAside />)
    expect(screen.getAllByRole('region', { name: '숫자로 보는 우리 의원' })).toHaveLength(1)
    expect(document.body.textContent).not.toContain('로그인하면 청구 사전점검과')
    expect(renderToStaticMarkup(<LoginAside />)).not.toContain(renderToStaticMarkup(<DashboardPreview />))
  })
})

describe('AC-13105.2: 바뀌어도 그대로', () => {
  it('AC-13105.2: 장을 넘기고 보고서를 열어도 카드는 같은 요소다', () => {
    render(<LoginAside />)
    const before = cards()
    fireEvent.click(screen.getByRole('button', { name: '다음 장' }))
    fireEvent.click(screen.getByRole('tab', { name: '원장님 보고 예시' }))
    expect(cards()).toEqual(before)
    before.forEach((card, i) => expect(cards()[i]).toBe(card))
  })
})
