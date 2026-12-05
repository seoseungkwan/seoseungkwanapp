// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardPeriod } from '@/types/statsBoard'
import { PeriodLine } from './PeriodLine'
import { boardPeriod, periodChoices, type PeriodPick } from './periods'

// 기간 줄(spec stats-board AC-10003.1 · AC-10003.3, 시안 notes.md '기간 줄' · index.html .pline).
// `보는 기간` · 고르기 · `{범위}` · `{비교 이름}({비교 범위})과/와 비교` · (집계 중) · 저장본 칩 · [이 기간 불러오기](비트 PC만)

const TODAY = '2026-12-05'
const SAVED_AT = '2026-12-04T23:55:00.000Z' // 한국 시간 12/5 08:55
const at = (pick: PeriodPick, savedAt: string | null = SAVED_AT) => boardPeriod(pick, { today: TODAY, savedAt })

afterEach(cleanup)

function draw(o: { period?: BoardPeriod; canLoad?: boolean; loadedAt?: string | null; loading?: boolean } = {}) {
  const canLoad = o.canLoad ?? true
  const onPick = vi.fn()
  const onLoad = vi.fn()
  const view = render(
    <PeriodLine
      period={o.period ?? at({ key: 'q30d' })}
      choices={periodChoices({ today: TODAY, savedMonths: ['2026-10', '2026-09'], canCustom: canLoad })}
      onPick={onPick}
      loadedAt={o.loadedAt ?? null}
      canLoad={canLoad}
      loading={o.loading ?? false}
      onLoad={onLoad}
    />,
  )
  return { onPick, onLoad, line: view.container.firstElementChild as HTMLElement, select: screen.getByRole('combobox', { name: '보는 기간' }) as HTMLSelectElement }
}

describe('AC-10003.1 기간 줄 차례', () => {
  it('AC-10003.1: `보는 기간` · 고르기 · 범위 · 비교 글 · 저장본 칩 · [이 기간 불러오기] 차례다', () => {
    const { line } = draw()
    const text = line.textContent ?? ''
    const parts = ['보는 기간', '11/5–12/4', '지난 30일(10/6–11/4)과 비교', '비트 PC 저장본 12/5 08:55', '이 기간 불러오기']
    const seen = parts.map((part) => text.indexOf(part))
    expect(seen.every((at) => at >= 0)).toBe(true)
    expect([...seen].sort((a, b) => a - b)).toEqual(seen)
    expect(text).not.toContain('집계 중')
    expect(text).not.toContain('아직 세는 중')
  })

  it('AC-10003.1: 고르기 목록은 기간 목록 그대로이고 지금 기간이 골라져 있다', () => {
    const { select } = draw({ period: at({ key: 'last' }) })
    expect([...select.options].map((option) => option.textContent)).toEqual([
      '최근 7일',
      '최근 30일',
      '최근 90일',
      '최근 12달',
      '이번 달',
      '지난달',
      '올해 누적',
      '2026년 10월',
      '2026년 9월',
      '직접 고르기',
    ])
    expect(select.value).toBe('last')
    const months = select.querySelector('optgroup')!
    expect(months.label).toBe('저장본에 있는 달')
    expect([...months.querySelectorAll('option')].map((option) => option.value)).toEqual(['m2026-10', 'm2026-09'])
  })

  it('AC-10003.1 · AC-10037.5: 이번 달이면 `이번 달은 아직 세는 중`이 붙는다', () => {
    const { line } = draw({ period: at({ key: 'this' }) })
    expect(line.textContent).toContain('12/1–12/4')
    expect(line.textContent).toContain('11월(11/1–11/4)과 비교 · 이번 달은 아직 세는 중')
    expect(line.textContent).not.toContain('집계 중')
  })

  it('AC-10003.1: 다른 기간을 고르면 onPick으로 그 기간을 준다', () => {
    const { select, onPick } = draw()
    fireEvent.change(select, { target: { value: 'm2026-09' } })
    expect(onPick).toHaveBeenCalledWith({ key: 'm2026-09' })
    fireEvent.change(select, { target: { value: 'ytd' } })
    expect(onPick).toHaveBeenLastCalledWith({ key: 'ytd' })
  })

  it('AC-10003.1: 직접 고르기는 날짜 두 칸이 열리고, 맞는 날짜면 onPick(custom)이다', () => {
    const { select, onPick } = draw()
    fireEvent.change(select, { target: { value: 'custom' } })
    expect(onPick).not.toHaveBeenCalled()
    const from = screen.getByLabelText('시작 날짜') as HTMLInputElement
    const to = screen.getByLabelText('끝 날짜') as HTMLInputElement
    expect([from.value, to.value]).toEqual(['2026-11-05', '2026-12-04'])
    expect(to.max).toBe('2026-12-04')
    fireEvent.change(from, { target: { value: '2026-10-03' } })
    expect(onPick).toHaveBeenLastCalledWith({ key: 'custom', from: '2026-10-03', to: '2026-12-04' })
    fireEvent.change(to, { target: { value: '2026-09-01' } })
    expect(screen.getByRole('alert').textContent).toBe('끝 날짜가 시작 날짜보다 앞이에요.')
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  it('AC-10003.1: 직접 고른 기간이면 날짜 두 칸이 그 범위로 열려 있다', () => {
    draw({ period: at({ key: 'custom', from: '2026-10-03', to: '2026-11-12' }), canLoad: true })
    expect((screen.getByLabelText('시작 날짜') as HTMLInputElement).value).toBe('2026-10-03')
    expect((screen.getByLabelText('끝 날짜') as HTMLInputElement).value).toBe('2026-11-12')
  })

  it('AC-10003.1: [이 기간 불러오기]는 비트 PC에서만 있고 누르면 onLoad다', () => {
    const { onLoad } = draw()
    fireEvent.click(screen.getByRole('button', { name: '이 기간 불러오기' }))
    expect(onLoad).toHaveBeenCalledTimes(1)
    cleanup()
    draw({ canLoad: false })
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    expect(screen.queryByRole('option', { name: '직접 고르기' })).toBeNull()
  })

  it('AC-10003.1·AC-10027.7: 불러오는 동안 단추는 `불러오는 중…`으로 막히고(기다림 표시) 다시 눌러도 부르지 않는다', () => {
    const { onLoad } = draw({ loading: true })
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    const button = screen.getByRole('button', { name: '불러오는 중…' })
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(button.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(button)
    expect(onLoad).not.toHaveBeenCalled()
  })

  it('AC-10027.7: 단추는 저장본 칩 뒤에 있다', () => {
    draw()
    const chip = screen.getByText('비트 PC 저장본 12/5 08:55')
    const button = screen.getByRole('button', { name: '이 기간 불러오기' })
    expect(chip.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-10003.3 저장본 칩', () => {
  it('AC-10003.3: 저장본으로 그리면 칩은 `● 비트 PC 저장본 {M/D HH:MM}`(한국 시간)이다', () => {
    draw()
    const chip = screen.getByText('비트 PC 저장본 12/5 08:55')
    expect(chip.parentElement!.querySelector('[aria-hidden="true"]')).not.toBeNull() // ● 점
  })

  it('AC-10003.3: 이 기기에서 불러온 자료로 그리면 칩은 `이 창에 불러왔어요 · 오늘 {HH:MM}`이다', () => {
    draw({ period: at({ key: 'q30d' }, null), loadedAt: '15:20' })
    expect(screen.getByText('이 창에 불러왔어요 · 오늘 15:20')).toBeTruthy()
    expect(screen.queryByText(/비트 PC 저장본/)).toBeNull()
  })

  it('AC-10003.3: 저장본도 불러온 자료도 없으면 칩이 없다', () => {
    const { line } = draw({ period: at({ key: 'q30d' }, null), loadedAt: null })
    expect(line.textContent).not.toContain('저장본')
    expect(line.textContent).not.toContain('불러왔어요')
  })
})
