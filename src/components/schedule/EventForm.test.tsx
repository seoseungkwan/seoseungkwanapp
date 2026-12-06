// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankDraft, draftOf } from '@/lib/schedule/draft'
import { eventById, occOf } from '@/lib/schedule/schedule.test.data'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import type { Draft } from '@/types/schedule'
import { EventForm } from './EventForm'

// 일정 추가·고치기 칸 몸·아래 줄 (spec schedule REQ-10109 AC-10109.1~.5·.7, design.md 6절 EventForm, 승인 시안 ?s=add·edit·saving·failed).
// 통제 칸이라 시험은 draft를 쥐는 작은 틀로 감싼다. 일정·번호·메일은 모두 지어낸 값이다

const onChange = vi.fn()
const onSave = vi.fn()
const onCancel = vi.fn()

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

type Opts = { mode?: 'add' | 'edit'; repeating?: boolean; busy?: boolean; error?: ScheduleErrorKind | null }

function Harness({ initial, mode = 'add', repeating = false, busy = false, error = null }: { initial: Draft } & Opts) {
  const [draft, setDraft] = useState(initial)
  return (
    <EventForm
      draft={draft}
      mode={mode}
      repeating={repeating}
      busy={busy}
      error={error}
      onChange={(next) => {
        onChange(next)
        setDraft(next)
      }}
      onSave={onSave}
      onCancel={onCancel}
    />
  )
}

// 시안 ?s=add: 주 보기 12월 9일 (수) 14시 빈 칸
const ADD = blankDraft('2026-12-09', 14 * 60)
const open = (initial: Draft = ADD, opts: Opts = {}) => render(<Harness initial={initial} {...opts} />)
const titleBox = () => screen.getByRole('textbox', { name: '제목' }) as HTMLInputElement
const memoBox = () => screen.getByRole('textbox', { name: /^메모/ }) as HTMLTextAreaElement
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const saveButton = () => screen.getByRole('button', { name: /^(저장|저장하는 중…)$/ }) as HTMLButtonElement
const allDay = () => screen.getByRole('checkbox', { name: '하루 종일' }) as HTMLInputElement
const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/)
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
const typeAndLeave = (el: HTMLElement, value: string) => {
  type(el, value)
  fireEvent.blur(el)
}
const last = (): Draft => onChange.mock.calls.at(-1)?.[0] as Draft
const PRIVACY = '전화번호·주민번호·메일 주소는 적을 수 없어요'
// a가 문서에서 b보다 앞인가
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

describe('AC-10109.1: 칸 글자·자리표시·차례', () => {
  it('AC-10109.1: 빈 칸을 누른 날·시각으로 채워져 열리고 이름·자리표시가 시안 그대로다(색 처음 공작, 반복 안 함)', () => {
    open()
    expect(titleBox().value).toBe('')
    expect(titleBox().placeholder).toBe('예: 업체 미팅')
    expect(field('시작 날짜').value).toBe('2026-12-09')
    expect(field('끝 날짜').value).toBe('2026-12-09')
    expect(screen.getByText('12월 9일 (수) 하루')).toBeTruthy()
    expect(allDay().checked).toBe(false)
    expect(field('시작 시간').value).toBe('14:00')
    expect(field('끝 시간').value).toBe('15:00')
    expect(screen.getByText('1시간 · 1430처럼 쳐도 돼요 · 5분 단위')).toBeTruthy()
    expect(screen.getByRole('button', { name: '안 함' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('한 번만 보여요')).toBeTruthy()
    expect(screen.getByRole('button', { name: '공작' }).getAttribute('aria-pressed')).toBe('true')
    expect(memoBox().placeholder).toBe('예: 가져갈 서류, 미리 볼 것')
    expect(screen.getByText('선택')).toBeTruthy()
  })

  it('AC-10109.1: 칸 차례는 제목 · 날짜 · 하루 종일 · 시간 · 반복 · 색 · 메모이고, 아래 줄은 [취소] [저장]이다', () => {
    const { container } = open()
    const names = ['제목', '날짜', '하루 종일', '시간', '반복', '색', '메모']
    const labels = names.map((name) => within(container).getAllByText(name)[0]!)
    for (let i = 1; i < labels.length; i++) expect(before(labels[i - 1]!, labels[i]!), names[i]).toBe(true)
    const buttons = within(container).getAllByRole('button').slice(-2)
    expect(buttons.map((b) => b.textContent)).toEqual(['취소', '저장'])
    expect(classes(buttons[1]!)).toContain('bg-accent')
  })

  it('AC-10109.1: 고치기는 draftOf 값 그대로다(하루 종일 여러 날은 시간 칸이 없다)', () => {
    open(draftOf(occOf(eventById('e5'))), { mode: 'edit' })
    expect(titleBox().value).toBe('직원 연말정산 서류 받기')
    expect(field('시작 날짜').value).toBe('2026-12-07')
    expect(field('끝 날짜').value).toBe('2026-12-09')
    expect(allDay().checked).toBe(true)
    expect(screen.queryByLabelText('시작 시간')).toBeNull()
    expect(screen.getByRole('button', { name: '바나나' }).getAttribute('aria-pressed')).toBe('true')
    expect(memoBox().value).toBe('부양가족 서류는 9일까지')
  })

  it('AC-10109.1·AC-10109.6: 반복 일정 고치기면 안내 한 줄이 칸 맨 아래에 있고, 아니면 없다', () => {
    const { unmount } = open(draftOf(occOf(eventById('e1'), '2026-12-07')), { mode: 'edit', repeating: true })
    const info = screen.getByText('반복 일정이에요. [저장]을 누르면 이 일정만 바꿀지, 앞으로 모두 바꿀지 골라요.')
    expect(before(memoBox(), info)).toBe(true)
    unmount()
    open(draftOf(occOf(eventById('e8'))), { mode: 'edit', repeating: false })
    expect(screen.queryByText(/반복 일정이에요/)).toBeNull()
  })

  it('AC-10109.3: 제목은 50자, 메모는 500자까지 받는다', () => {
    open()
    expect(titleBox().maxLength).toBe(50)
    expect(memoBox().maxLength).toBe(500)
  })
})

describe('AC-10109.2: 날짜·하루 종일·시간 칸', () => {
  it('AC-10109.2: 끝 날짜를 뒤로 고르면 여러 날 → 하루 종일이 켜지고 잠기며 도움 글이 붙고 시간 칸이 사라진다', () => {
    open()
    type(field('끝 날짜'), '2026-12-11')
    expect(last()).toMatchObject({ startDay: '2026-12-09', endDay: '2026-12-11', allDay: true })
    expect(screen.getByText('12월 9일 (수) ~ 11일 (금) · 3일')).toBeTruthy()
    expect(allDay().checked).toBe(true)
    expect(allDay().disabled).toBe(true)
    expect(screen.getByText('여러 날 일정은 하루 종일로만 넣어요.')).toBeTruthy()
    expect(screen.queryByLabelText('시작 시간')).toBeNull()
  })

  it('AC-10109.2: 시작 날짜를 옮기면 끝도 같은 길이로 옮기고, 끝 날짜 칸은 시작 ~ 시작 + 30일만 고른다', () => {
    open()
    type(field('끝 날짜'), '2026-12-11')
    type(field('시작 날짜'), '2026-12-14')
    expect(last()).toMatchObject({ startDay: '2026-12-14', endDay: '2026-12-16' })
    expect(field('끝 날짜').min).toBe('2026-12-14')
    expect(field('끝 날짜').max).toBe('2027-01-13')
  })

  it('AC-10109.2: 하루면 하루 종일 체크를 켜고 끌 수 있고, 끄면 숨은 시각이 돌아온다', () => {
    open()
    fireEvent.click(allDay())
    expect(last().allDay).toBe(true)
    expect(screen.queryByLabelText('시작 시간')).toBeNull()
    expect(screen.queryByText('여러 날 일정은 하루 종일로만 넣어요.')).toBeNull()
    fireEvent.click(allDay())
    expect(last().allDay).toBe(false)
    expect(field('시작 시간').value).toBe('14:00')
  })

  it('AC-10109.2: 시간 칸은 칸을 떠날 때 읽는다 — 1430은 14:30이고 시작을 옮기면 끝도 같은 길이로 옮긴다', () => {
    open()
    type(field('시작 시간'), '1430')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.blur(field('시작 시간'))
    expect(last()).toMatchObject({ startMin: 870, endMin: 930 })
    expect(field('시작 시간').value).toBe('14:30')
    expect(field('끝 시간').value).toBe('15:30')
    typeAndLeave(field('끝 시간'), '16:00')
    expect(last()).toMatchObject({ startMin: 870, endMin: 960 })
    expect(screen.getByText('1시간 30분 · 1430처럼 쳐도 돼요 · 5분 단위')).toBeTruthy()
  })

  it('AC-10109.2: 시간 칸 오류는 세 글이고 그 칸이 aria-invalid, [저장]은 잠긴다', () => {
    open({ ...ADD, title: '업체 미팅' })
    typeAndLeave(field('시작 시간'), 'abc')
    expect(screen.getByText('시간을 14:30처럼 적어 주세요')).toBeTruthy()
    expect(field('시작 시간').getAttribute('aria-invalid')).toBe('true')
    expect(field('끝 시간').getAttribute('aria-invalid')).toBeNull()
    expect(saveButton().disabled).toBe(true)
    expect(onChange).not.toHaveBeenCalled()

    typeAndLeave(field('시작 시간'), '14:32')
    expect(screen.getByText('5분 단위로 적어 주세요 (예: 14:30)')).toBeTruthy()

    typeAndLeave(field('시작 시간'), '14:00')
    expect(field('시작 시간').getAttribute('aria-invalid')).toBeNull()
    expect(screen.getByText('1시간 · 1430처럼 쳐도 돼요 · 5분 단위')).toBeTruthy()
    expect(saveButton().disabled).toBe(false)

    typeAndLeave(field('끝 시간'), '1300')
    expect(screen.getByText('끝 시간을 시작보다 뒤로 적어 주세요')).toBeTruthy()
    expect(field('끝 시간').getAttribute('aria-invalid')).toBe('true')
    expect(field('끝 시간').value).toBe('1300')
    expect(saveButton().disabled).toBe(true)
  })

  it('AC-10109.2: 시간 칸은 30분마다 고르기 목록(00:00~23:30)을 갖는다', () => {
    const { container } = open()
    const list = field('시작 시간').getAttribute('list')
    expect(list).toBeTruthy()
    expect(field('끝 시간').getAttribute('list')).toBe(list)
    const options = Array.from(container.querySelectorAll(`datalist[id="${list}"] option`)).map((o) => o.getAttribute('value'))
    expect(options).toHaveLength(48)
    expect(options.slice(0, 3)).toEqual(['00:00', '00:30', '01:00'])
    expect(options.at(-1)).toBe('23:30')
  })
})

describe('AC-10109.3: 반복·색·메모', () => {
  it('AC-10109.3: 반복을 고르면 aria-pressed와 도움 글이 바로 바뀐다(시간 일정은 같은 시간에)', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '매주' }))
    expect(last().repeat).toBe('week')
    expect(screen.getByRole('button', { name: '매주' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '안 함' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('매주 수요일마다 같은 시간에 보여요')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '매달' }))
    expect(screen.getByText('매달 9일마다 같은 시간에 보여요')).toBeTruthy()
  })

  it('AC-10109.3: 하루 종일 매달 31일이면 같은 시간에 없이 끝 글이 붙는다', () => {
    open({ ...blankDraft('2026-12-31', 540, true), repeat: 'month' })
    expect(screen.getByText('매달 31일마다 보여요. 31일이 없는 달은 그달 마지막 날에 보여요')).toBeTruthy()
  })

  it('AC-10109.3: 색 단추 여섯은 차례·이름·말풍선이 시안대로이고, 고르면 aria-pressed·체크 그림·옆 이름이 바뀐다', () => {
    open()
    const group = screen.getByRole('group', { name: '색' })
    const swatches = within(group).getAllByRole('button')
    expect(swatches.map((b) => b.getAttribute('aria-label'))).toEqual(['공작', '세이지', '바나나', '토마토', '포도', '흑연'])
    expect(swatches.map((b) => b.getAttribute('title'))).toEqual(['공작', '세이지', '바나나', '토마토', '포도', '흑연'])
    expect(swatches[0]!.getAttribute('style')).toContain('var(--cal-peacock)')
    expect(swatches[0]!.querySelector('svg')).toBeTruthy()
    fireEvent.click(within(group).getByRole('button', { name: '토마토' }))
    expect(last().color).toBe('tomato')
    expect(within(group).getByRole('button', { name: '토마토' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(group).getByRole('button', { name: '토마토' }).querySelector('svg')).toBeTruthy()
    expect(within(group).getByRole('button', { name: '공작' }).getAttribute('aria-pressed')).toBe('false')
    expect(within(group).getByRole('button', { name: '공작' }).querySelector('svg')).toBeNull()
    expect(within(group).getByText('토마토')).toBeTruthy()
  })

  it('AC-10109.3: 반복 묶음 이름은 반복이고 제목·메모를 치면 draft에 들어간다', () => {
    open()
    expect(within(screen.getByRole('group', { name: '반복' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['안 함', '매주', '매달'])
    type(titleBox(), '업체 미팅')
    expect(last().title).toBe('업체 미팅')
    type(memoBox(), '견적서 챙기기')
    expect(last().memo).toBe('견적서 챙기기')
  })
})

describe('AC-10109.4: [저장] 잠김·개인정보', () => {
  it('AC-10109.4: 제목이 비거나 빈칸뿐이면 [저장]이 잠기고 아래 줄에 "제목을 적으면 저장할 수 있어요"', () => {
    open()
    expect(saveButton().disabled).toBe(true)
    expect(screen.getByText('제목을 적으면 저장할 수 있어요')).toBeTruthy()
    type(titleBox(), '   ')
    expect(saveButton().disabled).toBe(true)
    type(titleBox(), '업체 미팅')
    expect(saveButton().disabled).toBe(false)
    expect(screen.queryByText('제목을 적으면 저장할 수 있어요')).toBeNull()
    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('AC-10109.4: 제목·메모가 전화·메일 모양이면 그 칸 아래 빨간 글이고 [저장]을 눌러도 보내지 않는다', () => {
    open({ ...ADD, title: '거래처 010-0000-0000' })
    const titleError = screen.getByText(PRIVACY)
    expect(classes(titleError)).toContain('text-negative')
    expect(before(titleBox(), titleError)).toBe(true)
    expect(before(titleError, field('시작 날짜'))).toBe(true)
    expect(titleBox().getAttribute('aria-invalid')).toBe('true')
    fireEvent.click(saveButton())
    expect(onSave).not.toHaveBeenCalled()

    type(titleBox(), '거래처 통화')
    expect(screen.queryByText(PRIVACY)).toBeNull()
    type(memoBox(), '메일 fake@example.com 으로 보내기')
    const memoError = screen.getByText(PRIVACY)
    expect(before(memoBox(), memoError)).toBe(true)
    expect(memoBox().getAttribute('aria-invalid')).toBe('true')
    fireEvent.click(saveButton())
    expect(onSave).not.toHaveBeenCalled()
  })

  it('AC-10109.4: [취소]는 onCancel이다', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})

describe('AC-10109.5·AC-10109.7: 저장하는 중·저장 실패', () => {
  it('AC-10109.5: 저장하는 중이면 단추가 "저장하는 중…"(aria-busy)이고 칸·[취소]가 잠기며 다시 눌러도 보내지 않는다', () => {
    open({ ...ADD, title: '보건소 서류 내기' }, { busy: true })
    const save = saveButton()
    expect(save.textContent).toBe('저장하는 중…')
    expect(save.getAttribute('aria-busy')).toBe('true')
    expect(titleBox().disabled).toBe(true)
    expect(field('시작 날짜').disabled).toBe(true)
    expect(field('시작 시간').disabled).toBe(true)
    expect(allDay().disabled).toBe(true)
    expect(memoBox().disabled).toBe(true)
    expect((screen.getByRole('button', { name: '매주' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '토마토' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '취소' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(save)
    expect(onSave).not.toHaveBeenCalled()
  })

  it.each([
    ['failed', '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.'],
    ['offline', '인터넷 연결이 끊겨 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'],
    ['full', '일정이 너무 많아 더 넣지 못했어요. 지난 일정을 지운 뒤 다시 눌러 주세요.'],
  ] as const)('AC-10109.7: 실패 %s면 단추 줄 위 빨간 글이고 적은 값은 그대로, [저장]을 다시 누를 수 있다', (kind, text) => {
    open({ ...ADD, title: '보건소 서류 내기', memo: '도장 챙기기' }, { error: kind })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe(text)
    expect(classes(alert)).toContain('text-negative')
    expect(before(alert, screen.getByRole('button', { name: '취소' }))).toBe(true)
    expect(titleBox().value).toBe('보건소 서류 내기')
    expect(memoBox().value).toBe('도장 챙기기')
    expect(saveButton().disabled).toBe(false)
    fireEvent.click(saveButton())
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('AC-10109.7: 실패가 없으면 빨간 글이 없다', () => {
    open({ ...ADD, title: '보건소 서류 내기' })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
