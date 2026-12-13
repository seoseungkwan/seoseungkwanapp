// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { DashboardPreview } from '@/components/preview/DashboardPreview'
import { ds } from '@/components/ui/classes'
import { nestedBoxes } from '@/testing/boxes'
import { LoginAside } from './LoginAside'

// 로그인 오른쪽 칸 (login-report REQ-13105, login-numbers AC-9801.1의 소개 문장은 뺐다)

afterEach(cleanup)
const tokens = (text: string) => text.split(/\s+/).filter(Boolean)
const cards = () => within(screen.getByRole('list', { name: '함께 쓰는 기능' })).getAllByRole('listitem')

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
