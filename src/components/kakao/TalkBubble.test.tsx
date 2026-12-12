// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATES, fillTemplate, templateValues } from '@/lib/kakao/template'
import { TalkBubble } from './TalkBubble'

// 카톡 말풍선 미리 보기(spec kakao-alimtalk AC-11302.4 · AC-11305.4, 시안 ?s=wait 오른쪽 · ?s=tmpl '이렇게 보여요', TASK-10). 이름 · 번호는 지어낸 것이다

afterEach(cleanup)

const PRE = DEFAULT_TEMPLATES.find((t) => t.id === 'pre')!
const VALUES = templateValues({ name: '김하늘', hospital: '가나정형외과의원', tel: '0510000000', day: '2026-12-15', start: 600, kinds: '도수' })
const bubble = () => render(<TalkBubble title="김하늘님께 갈 카톡" clinic="가나정형외과의원" parts={fillTemplate(PRE.body, VALUES)} />)

describe('TalkBubble', () => {
  it('AC-11302.4: 제목 · 병원 이름 · 알림톡 도착 · 채운 글 · 밑 안내가 시안 글 그대로다', () => {
    const { container } = bubble()
    expect(screen.getByText('김하늘님께 갈 카톡')).toBeTruthy()
    expect(screen.getAllByText('가나정형외과의원').length).toBeGreaterThan(0)
    expect(screen.getByText('알림톡 도착')).toBeTruthy()
    expect(screen.getByText('노란 칠은 저절로 채워지는 칸이에요. 실제 카톡에는 칠이 없어요.')).toBeTruthy()
    expect(container.textContent).toContain('안녕하세요 김하늘님, 가나정형외과의원입니다.\n\n내일은 내원 예정일입니다.')
    expect(container.textContent).toContain('▶ 예약 일시: 12월 15일 (화) 10:00\n▶ 진료 항목: 도수')
  })

  it('AC-11302.4: 채운 칸만 노란 칠(mark)이고 줄바꿈은 그대로 보인다', () => {
    const { container } = bubble()
    const marks = [...container.querySelectorAll('mark')]
    expect(marks.map((m) => m.textContent)).toEqual(['김하늘', '가나정형외과의원', '12월 15일 (화) 10:00', '도수', '051-000-0000'])
    expect(marks[0]!.parentElement!.className).toContain('whitespace-pre-line')
  })

  it('AC-11302.4: 색은 승인된 시안의 카카오 색이다(바탕 talk-bg · 알림톡 도착 줄 talk-head · 채운 칸 talk-mark)', () => {
    const { container } = bubble()
    expect(screen.getByText('알림톡 도착').className.split(' ')).toContain('bg-talk-head')
    for (const mark of container.querySelectorAll('mark')) expect(mark.className.split(' ')).toContain('bg-talk-mark')
    expect(screen.getByText('알림톡 도착').parentElement!.parentElement!.className.split(' ')).toContain('bg-talk-bg')
  })

  it('AC-11324.5: 강조 제목과 작은 제목이 있으면 알림톡 도착 줄과 글 사이에 작은 제목 → 강조 제목 차례로 있고, 하나만 있으면 그것만이다', () => {
    const part = (text: string, filled = false) => ({ text, filled })
    const draw = (title: string, sub: string) => (
      <TalkBubble title="이렇게 보여요" clinic="가나" head={{ title: title ? [part(title), part('김하늘', true)] : [], sub: sub ? [part(sub)] : [] }} parts={[part('글')]} />
    )
    const { container, rerender } = render(draw('안내 ', '가나의원'))
    const bubbleText = () => screen.getByText('알림톡 도착').parentElement!.textContent
    expect(bubbleText()).toBe('알림톡 도착가나의원안내 김하늘글')
    expect(container.querySelector('mark')!.className.split(' ')).toContain('bg-talk-mark')
    rerender(draw('안내 ', ''))
    expect(bubbleText()).toBe('알림톡 도착안내 김하늘글')
    expect(screen.getByText('알림톡 도착').nextElementSibling!.children).toHaveLength(1)
    rerender(draw('', '가나의원'))
    expect(bubbleText()).toBe('알림톡 도착가나의원글')
  })

  it('AC-11305.4: 글은 글자로만 그린다(HTML로 풀지 않음)', () => {
    const { container } = render(<TalkBubble title="이렇게 보여요" clinic="가나" parts={[{ text: '<b>굵게</b>', filled: false }, { text: '<img src=x>', filled: true }]} />)
    expect(container.querySelector('b, img')).toBeNull()
    expect(container.textContent).toContain('<b>굵게</b><img src=x>')
  })
})
