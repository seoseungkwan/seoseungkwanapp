// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DateRange } from '@/types/dates'
import type { UisIndexBlob } from '@/types/uisPull'
import { SpanDialog } from './SpanDialog'

// 기간 고르는 창(spec uis-helper AC-18112.2 · .3, 승인 시안 askSpan)

const TODAY = '2026-12-18'
const VIEW = { from: '2026-11-19', to: TODAY }
const index: UisIndexBlob = { v: 1, at: '', months: { '2026-12': { done: ['2026-12-01'], worked: ['2026-12-01'] } } }
type Count = { all: number; old: number; fresh: number }

function open(over: { view?: DateRange | null; index?: UisIndexBlob | null; count?: (span: DateRange, again: boolean) => Count } = {}) {
  const onStart = vi.fn()
  const onClose = vi.fn()
  const count = over.count ?? ((_span: DateRange, again: boolean) => (again ? { all: 26, old: 0, fresh: 26 } : { all: 26, old: 20, fresh: 6 }))
  render(<SpanDialog today={TODAY} view={over.view === undefined ? VIEW : over.view} index={over.index === undefined ? index : over.index} count={count} onStart={onStart} onClose={onClose} />)
  const dialog = screen.getByRole('dialog', { name: '어느 기간을 불러올까요?' })
  const at = (name: string) => within(dialog).getByLabelText<HTMLInputElement>(name)
  return { dialog, onStart, onClose, at, go: () => within(dialog).getByRole('button', { name: /불러오기 시작|이 기간 보기/ }) }
}

const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ')
afterEach(cleanup)

describe('AC-18112.2 기간 고르기 창', () => {
  it('AC-18112.2 통계에서는 지금 보는 기간으로 열리고 새로 받을 날 수를 알린다', () => {
    const { dialog, at, go, onStart } = open()
    expect([at('시작 날짜').value, at('끝 날짜').value]).toEqual([VIEW.from, VIEW.to])
    expect(within(dialog).getByRole('button', { name: '지금 보는 기간' }).getAttribute('aria-pressed')).toBe('true')
    expect(textOf(dialog)).toContain('11월 19일 ~ 12월 18일')
    expect(textOf(dialog)).toContain('진료한 날 26일 · 이미 불러온 날 20일은 빼고 · 새로 받을 날 6일')
    expect(textOf(dialog)).toContain('불러오는 동안에는 이 PC를 쓸 수 없어요. 매출 표는 의사랑에서 하루씩만 받을 수 있어서 기간이 길수록 오래 걸려요.')
    expect(textOf(dialog)).not.toContain('기간이 길어서 오래 걸려요')
    fireEvent.click(go())
    expect(onStart).toHaveBeenCalledExactlyOnceWith(VIEW, false)
  })

  it('AC-18112.2 대시보드에서는 빠진 날만으로, 자료가 없으면 최근 30일로 열린다', () => {
    const first = open({ view: null })
    expect(first.at('시작 날짜').value).toBe('2026-12-02')
    first.onClose()
  })

  it('AC-18112.2 자료가 하나도 없으면 최근 30일이고 다시 받기 칸이 없다', () => {
    const { at, dialog } = open({ view: null, index: null })
    expect([at('시작 날짜').value, at('끝 날짜').value]).toEqual(['2026-11-19', TODAY])
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
  })

  it('AC-18112.2 이미 불러온 날도 다시 받기를 켜면 그 수로 바뀌고 켠 채 시작한다', () => {
    const { dialog, go, onStart } = open()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /이미 불러온 날도 다시 받기/ }))
    expect(textOf(dialog)).toContain('진료한 날 26일 · 새로 받을 날 26일')
    fireEvent.click(go())
    expect(onStart).toHaveBeenCalledExactlyOnceWith(VIEW, true)
  })

  it('AC-18112.2 틀린 날짜는 까닭을 알리고 시작이 막힌다', () => {
    const { dialog, at, go } = open()
    fireEvent.change(at('끝 날짜'), { target: { value: '2026-12-19' } })
    expect(textOf(within(dialog).getByRole('alert'))).toContain('오늘(12월 18일)까지만 고를 수 있어요.')
    expect(go()).toHaveProperty('disabled', true)
  })

  it('AC-18112.2 31일이 넘으면 오래 걸린다고 알린다', () => {
    const { dialog } = open({ count: () => ({ all: 40, old: 0, fresh: 32 }) })
    expect(textOf(dialog)).toContain('기간이 길어서 오래 걸려요. 진료가 끝난 뒤에 눌러 주세요. 중간에 멈춰도 다음에 이어서 받을 수 있어요.')
  })

  it('AC-18112.2 진료한 날이 없는 기간은 시작할 수 없다', () => {
    const { dialog, go } = open({ count: () => ({ all: 0, old: 0, fresh: 0 }) })
    expect(textOf(dialog)).toContain('진료한 날이 없는 기간이에요.')
    expect(go()).toHaveProperty('disabled', true)
  })
})

describe('AC-18112.3 새로 받을 날이 없음', () => {
  it('AC-18112.3 단추가 이 기간 보기로 바뀐다', () => {
    const { dialog, go, onStart } = open({ count: () => ({ all: 26, old: 26, fresh: 0 }) })
    expect(textOf(dialog)).toContain('새로 받을 날이 없어요. 바로 볼 수 있어요.')
    expect(textOf(go())).toContain('이 기간 보기')
    fireEvent.click(go())
    expect(onStart).toHaveBeenCalledExactlyOnceWith(VIEW, false)
  })
})
