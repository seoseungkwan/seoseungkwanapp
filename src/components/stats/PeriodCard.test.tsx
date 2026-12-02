// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PeriodCard } from './PeriodCard'
import { PERIOD_BUTTON, PERIOD_GROUP, PERIOD_OFF, PERIOD_ON } from './PeriodPicker'
import { lastDayOf, type StatsChoice } from './periodPick'
import { rangeOf } from './view'

// 기간 카드 (stats-tabs REQ-9105 AC-9105.1·9105.2·9105.9, design.md §5 'PeriodCard.tsx', 시안 docs/mockups/stats-tabs notes.md §4).
// 빠른 단추 넷 · 기간 골라 보기(이름 없이) · 기간 글 · 비교 글을 한 흰 카드에 그리고, 불러오기 칸(load)·안내 줄(hints)은 화면이 넣는다.
// 시험의 오늘은 2026-11-13(금)이다(통계 화면 시험과 같은 날, 기간 글 예도 그 시험에서 그대로 옮김). 날짜·글은 모두 지어낸 것이다

const TODAY = '2026-11-13'

afterEach(cleanup)

type Over = { initial?: StatsChoice; todayDone?: boolean; load?: ReactNode; hints?: ReactNode; onFiles?: (files: File[]) => void }

// 고른 것을 들고 있는 바깥(통계 화면 대신): range = rangeOf(오늘, 고른 것, 오늘 진료 끝), 끝난 날 = lastDayOf(오늘, 오늘 진료 끝)
function Harness({ over, onChoose }: { over: Over; onChoose: (choice: StatsChoice) => void }) {
  const [choice, setChoice] = useState<StatsChoice>(over.initial ?? '30d')
  const todayDone = over.todayDone ?? false
  return (
    <PeriodCard
      choice={choice}
      onChoose={(next) => {
        onChoose(next)
        setChoice(next)
      }}
      range={rangeOf(TODAY, choice, todayDone)}
      lastDay={lastDayOf(TODAY, todayDone)}
      todayDone={todayDone}
      load={over.load}
      hints={over.hints}
      onFiles={over.onFiles}
    />
  )
}

function draw(over: Over = {}) {
  const onChoose = vi.fn()
  const view = render(<Harness over={over} onChoose={onChoose} />)
  return { ...view, onChoose }
}

const card = () => screen.getByRole('region', { name: '보는 기간과 불러오기' })
const periodRow = () => screen.getByRole('group', { name: '보는 기간' })
const quickGroup = () => screen.getByRole('group', { name: '기간' })
const quickButtons = () => within(quickGroup()).getAllByRole('button')
const unitButton = (name: '일별' | '주별' | '월별') => within(screen.getByRole('group', { name: '보는 단위' })).getByRole('button', { name })
const customButton = () => screen.getByRole('button', { name: /^직접 날짜/ })
const cardText = () => card().textContent ?? ''
const classesOf = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const fileNamed = (name: string) => new File(['가짜'], name)

describe('AC-9105.1: 기간 카드 첫 줄 — 보는 기간 하나(빠른 단추 넷 | 기간 골라 보기)', () => {
  it("AC-9105.1: 흰 카드 하나(section, 이름 '보는 기간과 불러오기') 안에 작은 글 '보는 기간'과 그 글이 이름인 group이 있다", () => {
    draw()
    expect(card().tagName).toBe('SECTION')
    const caption = within(card()).getByText('보는 기간')
    expect(caption.tagName).toBe('P')
    expect(periodRow().getAttribute('aria-labelledby')).toBe(caption.id)
    expect(card().contains(periodRow())).toBe(true)
    // 흰 카드(통계 카드와 같은 흰 바탕·모서리·그림자)
    expect(classesOf(card())).toEqual(expect.arrayContaining(['bg-surface', 'rounded-st', 'shadow-st-card']))
  })

  it("AC-9105.1: 줄 안 차례는 빠른 단추 넷(group '기간', 지금 모양 그대로) → 세로줄 → 기간 골라 보기([일별][주별][월별] · ◀ ▶ · [직접 날짜])다", () => {
    draw()
    const row = periodRow()
    expect(row.contains(quickGroup())).toBe(true)
    expect(quickButtons().map((button) => button.textContent)).toEqual(['최근 7일', '최근 30일', '최근 90일', '최근 12개월'])
    expect(quickGroup().className).toBe(PERIOD_GROUP)
    const units = screen.getByRole('group', { name: '보는 단위' })
    const stepper = screen.getByRole('group', { name: '기간 옮기기' })
    for (const el of [units, stepper, customButton()]) expect(row.contains(el)).toBe(true)
    // 세로줄은 빠른 단추 묶음 바로 뒤이고 화면 읽기에는 없다
    const line = quickGroup().nextElementSibling as HTMLElement
    expect(line.getAttribute('aria-hidden')).toBe('true')
    expect(line.compareDocumentPosition(units) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("AC-9105.1: '빠르게 보기' 글과 '기간 골라 보기' 글·그 이름의 group이 없다", () => {
    draw()
    expect(screen.queryByText('빠르게 보기')).toBeNull()
    expect(screen.queryByText('기간 골라 보기')).toBeNull()
    expect(screen.queryByRole('group', { name: '기간 골라 보기' })).toBeNull()
  })

  it('AC-9105.1: 처음은 [최근 30일]만 눌려 있고, 다른 빠른 단추를 누르면 onChoose(그 기간)이고 그것만 눌린다', () => {
    const { onChoose } = draw()
    expect(quickButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
    fireEvent.click(within(quickGroup()).getByRole('button', { name: '최근 12개월' }))
    expect(onChoose).toHaveBeenLastCalledWith('12m')
    expect(quickButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'true'])
    // 단추 모양은 PeriodPicker의 것 그대로(눌림 on · 나머지 off)
    expect(quickButtons()[3]!.className).toBe(`${PERIOD_BUTTON} ${PERIOD_ON}`)
    expect(quickButtons()[0]!.className).toBe(`${PERIOD_BUTTON} ${PERIOD_OFF}`)
  })

  it('AC-9105.1: 기간 골라 보기에서 고르면 빠른 단추가 모두 풀린다(움직임 그대로)', () => {
    const { onChoose } = draw()
    fireEvent.click(unitButton('주별'))
    expect(onChoose).toHaveBeenLastCalledWith({ kind: 'month', unit: 'week', month: '2026-10' })
    expect(quickButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false'])
    fireEvent.click(within(quickGroup()).getByRole('button', { name: '최근 30일' }))
    expect(quickButtons().map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false'])
  })
})

describe('AC-9105.2: 둘째 줄 왼쪽 — 기간 글·비교 글 그대로(통계 화면 시험의 예를 옮김)', () => {
  it('AC-9105.2·AC-514.2: 최근 30일은 기간 글 (어제까지)와 비교 하나다. 기간 글 앞부분은 굵은 진한 글이다', () => {
    draw()
    expect(cardText()).toContain('10월 14일 – 11월 12일 (어제까지)')
    expect(cardText()).toContain('비교: 9월 14일 – 10월 13일 (지난 30일)')
    const label = within(card()).getByText('10월 14일 – 11월 12일')
    expect(classesOf(label)).toEqual(expect.arrayContaining(['font-semibold', 'text-ink']))
  })

  it('AC-9105.2·AC-514.2: 최근 12개월은 (11월은 13일까지)와 작년 같은 12달이다', () => {
    draw({ initial: '12m' })
    expect(cardText()).toContain('2025년 12월 – 2026년 11월 (11월은 13일까지)')
    expect(cardText()).toContain('비교: 2024년 12월 – 2025년 11월 (작년 같은 12달)')
  })

  it('AC-9105.2·AC-1703.4: 2026년 10월 일별은 기간 글 하나와 비교 둘이고, 주별은 뒤 글만 바뀐다', () => {
    draw()
    fireEvent.click(unitButton('일별'))
    expect(cardText()).toContain('2026년 10월 1일 – 31일 · 일별')
    expect(cardText()).toContain('비교: 9월 1일 – 30일 (바로 전 달) · 2025년 10월 1일 – 31일 (작년 같은 달)')
    expect(cardText()).not.toContain('(지난 30일)')
    fireEvent.click(unitButton('주별'))
    expect(cardText()).toContain('2026년 10월 1일 – 31일 · 주별')
  })

  it('AC-9105.2·AC-1703.4: 끝나지 않은 달은 뒤에 (어제까지)이고 비교도 같은 날까지다', () => {
    draw()
    fireEvent.click(unitButton('일별'))
    fireEvent.click(screen.getByRole('button', { name: '다음 달' }))
    expect(cardText()).toContain('2026년 11월 1일 – 12일 · 일별 (어제까지)')
    expect(cardText()).toContain('비교: 10월 1일 – 12일 (바로 전 달 같은 날까지) · 2025년 11월 1일 – 12일 (작년 같은 날까지)')
  })

  it('AC-9105.2·AC-1703.4: 해는 비교 하나이고, 끝나지 않은 해는 (어제까지) · 지난 해는 뒤 글이 없다', () => {
    draw()
    fireEvent.click(unitButton('월별'))
    expect(cardText()).toContain('2026년 1월 1일 – 11월 12일 · 월별 (어제까지)')
    expect(cardText()).toContain('비교: 2025년 1월 1일 – 11월 12일 (작년 같은 날까지)')
    expect(cardText()).not.toContain('(작년 같은 날까지) ·')
    fireEvent.click(screen.getByRole('button', { name: '이전 해' }))
    expect(cardText()).toContain('2025년 1월 1일 – 12월 31일 · 월별')
    expect(cardText()).not.toContain('12월 31일 · 월별 (어제까지)')
    expect(cardText()).toContain('비교: 2024년 1월 1일 – 12월 31일 (작년)')
  })

  it('AC-9105.2·AC-1703.4: 오늘 진료 끝(todayDone)이면 끝나지 않은 기간은 (오늘까지)다', () => {
    draw({ todayDone: true })
    fireEvent.click(unitButton('월별'))
    expect(cardText()).toContain('2026년 1월 1일 – 11월 13일 · 월별 (오늘까지)')
    expect(cardText()).toContain('비교: 2025년 1월 1일 – 11월 13일 (작년 같은 날까지)')
  })

  it('AC-9105.2·AC-1703.4: 직접 날짜는 고른 날짜 그대로이고 비교 둘이다', () => {
    draw()
    fireEvent.click(customButton())
    const panel = screen.getByRole('dialog', { name: '직접 날짜 고르기' })
    fireEvent.change(within(panel).getByLabelText('시작 날짜'), { target: { value: '2026-10-03' } })
    fireEvent.change(within(panel).getByLabelText('끝 날짜'), { target: { value: '2026-11-01' } })
    fireEvent.click(within(panel).getByRole('button', { name: '주별' }))
    fireEvent.click(within(panel).getByRole('button', { name: '이 기간 보기' }))
    expect(cardText()).toContain('2026년 10월 3일 – 11월 1일 · 주별')
    expect(cardText()).toContain('비교: 9월 3일 – 10월 2일 (바로 전 30일) · 2025년 10월 3일 – 11월 1일 (작년 같은 날짜)')
    expect(cardText()).not.toContain('11월 1일 · 주별 (어제까지)')
  })

  it('AC-9105.2: 기간 글·비교 글은 첫 줄(보는 기간 group) 밖, 그 아래 둘째 줄에 있다', () => {
    draw()
    const compare = within(card()).getByText(/^비교: /)
    expect(periodRow().contains(compare)).toBe(false)
    expect(periodRow().compareDocumentPosition(compare) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-9105.2·AC-9105.3·AC-9105.4: 불러오기 칸(load)·안내 줄(hints) 자리', () => {
  it('AC-9105.3: load를 주면 둘째 줄 오른쪽(기간 글 뒤, 같은 줄)에 그대로 그린다', () => {
    draw({ load: <button type="button">가짜 불러오기 칸</button> })
    const load = within(card()).getByRole('button', { name: '가짜 불러오기 칸' })
    const compare = within(card()).getByText(/^비교: /)
    // 기간 글 묶음과 불러오기 칸은 같은 줄(형제)이고 불러오기 칸이 뒤다
    const rangeBlock = compare.parentElement as HTMLElement
    expect(rangeBlock.parentElement?.contains(load)).toBe(true)
    expect(rangeBlock.contains(load)).toBe(false)
    expect(rangeBlock.compareDocumentPosition(load) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(periodRow().contains(load)).toBe(false)
  })

  it('AC-9105.4: hints를 주면 셋째 줄(가는 선 아래)에 그리고, 둘째 줄 뒤다', () => {
    draw({ load: <span>가짜 칸</span>, hints: <p>가짜 안내 줄</p> })
    const hint = within(card()).getByText('가짜 안내 줄')
    const third = hint.parentElement as HTMLElement
    expect(classesOf(third)).toEqual(expect.arrayContaining(['border-t', 'border-st-line']))
    expect(third.contains(within(card()).getByText('가짜 칸'))).toBe(false)
    expect(within(card()).getByText(/^비교: /).compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-9105.1·AC-9111.3: load·hints를 주지 않으면(보는 중·의사랑) 불러오기 칸도 셋째 줄(가는 선)도 없고 기간 고르기는 그대로다', () => {
    draw()
    expect(card().querySelector('.border-t')).toBeNull()
    expect(within(card()).queryAllByRole('button').filter((button) => !periodRow().contains(button))).toEqual([])
    expect(quickButtons()).toHaveLength(4)
  })
})

describe('AC-9105.9: 카드 어디에 끌어다 놓아도 파일을 받는다(onFiles가 있을 때)', () => {
  it('AC-9105.9: 기간 글 위에 놓아도 onFiles(그 파일)이고 브라우저가 파일을 열지 않는다', () => {
    const onFiles = vi.fn()
    draw({ onFiles })
    const file = fileNamed('가짜환자.xlsx')
    const place = within(card()).getByText(/^비교: /)
    expect(fireEvent.dragOver(place, { dataTransfer: { files: [file] } })).toBe(false) // 기본 동작(파일 열기)을 막았다
    expect(fireEvent.drop(place, { dataTransfer: { files: [file] } })).toBe(false)
    expect(onFiles).toHaveBeenCalledTimes(1)
    expect(onFiles).toHaveBeenCalledWith([file])
  })

  it('AC-9105.9: 첫 줄(빠른 단추)·셋째 줄에 놓아도 받는다', () => {
    const onFiles = vi.fn()
    draw({ onFiles, hints: <p>가짜 안내 줄</p> })
    const a = fileNamed('가짜1.xlsx')
    const b = fileNamed('가짜2.csv')
    fireEvent.drop(quickButtons()[0]!, { dataTransfer: { files: [a] } })
    fireEvent.drop(within(card()).getByText('가짜 안내 줄'), { dataTransfer: { files: [a, b] } })
    expect(onFiles.mock.calls).toEqual([[[a]], [[a, b]]])
  })

  it('AC-9105.9: 파일 없이 놓으면(글자 끌기 등) 부르지 않는다', () => {
    const onFiles = vi.fn()
    draw({ onFiles })
    expect(fireEvent.drop(card(), { dataTransfer: { files: [] } })).toBe(false)
    expect(onFiles).not.toHaveBeenCalled()
  })

  it('AC-9105.9·AC-9111.3: onFiles가 없으면(보는 중) 받지 않는다 — 놓기를 막지도 부르지도 않는다', () => {
    draw()
    const file = fileNamed('가짜환자.xlsx')
    expect(fireEvent.dragOver(card(), { dataTransfer: { files: [file] } })).toBe(true)
    expect(fireEvent.drop(card(), { dataTransfer: { files: [file] } })).toBe(true)
  })
})
