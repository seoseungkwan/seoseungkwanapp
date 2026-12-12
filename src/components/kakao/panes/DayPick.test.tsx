// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DayPick } from './DayPick'

// 보낼 카톡의 오실 날 고르기(spec kakao-alimtalk AC-11302.7, 시안 ?s=wait|waitday, TASK-19). 오늘 = 2026-12-14(월)

afterEach(cleanup)

const TODAY = '2026-12-14'
function setup(day = '2026-12-15', home = '2026-12-15') {
  const onPick = vi.fn()
  const view = render(<DayPick today={TODAY} day={day} home={home} onPick={onPick} logHref="/kakao?s=log" />)
  return { ...view, onPick }
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const input = () => screen.getByLabelText('오실 날') as HTMLInputElement

describe('AC-11302.7 오실 날 고르기', () => {
  it.each([
    ['2026-12-14', '12월 14일 (월)오늘'],
    ['2026-12-15', '12월 15일 (화)내일'],
    ['2026-12-17', '12월 17일 (목)'],
  ])('AC-11302.7: %s이면 날짜 칸은 %s다', (day, text) => {
    setup(day)
    expect(screen.getByRole('group', { name: '오실 날 고르기' }).textContent).toContain('오실 날')
    expect(input().closest('label')!.textContent).toBe(text)
    expect([input().type, input().value, input().min, input().max]).toEqual(['date', day, TODAY, '2027-12-15'])
  })

  it('AC-11302.7: 이전 날 · 다음 날은 하루씩이고, 오늘보다 앞 · 366일보다 뒤로는 못 간다', () => {
    const { onPick } = setup('2026-12-17')
    fireEvent.click(button('이전 날'))
    fireEvent.click(button('다음 날'))
    expect(onPick.mock.calls).toEqual([['2026-12-16'], ['2026-12-18']])
    cleanup()
    setup(TODAY)
    expect([button('이전 날').disabled, button('다음 날').disabled]).toEqual([true, false])
    cleanup()
    setup('2027-12-15')
    expect([button('이전 날').disabled, button('다음 날').disabled]).toEqual([false, true])
  })

  it('AC-11302.7: 달력에서 고른 날을 알린다. 지난 날 · 너무 먼 날 · 지운 칸은 알리지 않는다', () => {
    const { onPick } = setup()
    for (const value of ['2026-12-13', '2027-12-16', '']) fireEvent.change(input(), { target: { value } })
    expect(onPick).not.toHaveBeenCalled()
    fireEvent.change(input(), { target: { value: '2026-12-21' } })
    expect(onPick).toHaveBeenCalledExactlyOnceWith('2026-12-21')
  })

  it('AC-11302.7: 처음 날이 아닐 때만 [내일로]가 있고 누르면 고르기를 푼다(null). 처음 날이 먼 날이면 그 날짜로 적는다', () => {
    setup()
    expect(screen.queryByRole('button', { name: /로$/ })).toBeNull()
    cleanup()
    const { onPick } = setup('2026-12-17')
    fireEvent.click(button('내일로'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(null)
    cleanup()
    setup('2026-12-15', '2026-12-18')
    expect(button('12월 18일로')).toBeTruthy()
  })

  it('AC-11302.7: 오른쪽 글은 보낸 기록으로 간다', () => {
    setup()
    expect(screen.getByRole('link', { name: '지난 카톡은 보낸 기록에서 보기' }).getAttribute('href')).toBe('/kakao?s=log')
  })
})
