// @vitest-environment jsdom
import { useState } from 'react'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testClinic, TEST_GROUPS, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays, addMonths, monthOf } from '@/lib/analytics/dates'
import { makeFacts, makeMonth, makeSeries } from '@/lib/consulting/fixtures'
import type { Clinic, ConsultNotes, ConsultTask, MeetingState, TaskDraft, Visit, VisitDraft } from '@/types/consulting'
import { ConsultingProvider } from '../provider'
import type { ConsultingStore } from '../store'
import { cardStore } from '../testCards'
import { fakeStore, makeTask, makeVisit, NO_NOTES } from '../testStore'
import { MeetingScreen } from './MeetingScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 원장님 미팅 화면(spec consulting REQ-13213 · REQ-13214). 숫자와 이름은 모두 지어낸 것이다

const made = testClinic('many')
const ME: Clinic = { id: made.hospital.id, name: '가나정형외과', own: true, region: '부산' }
const OTHER: Clinic = { id: 'other', name: '다라통증의학과', own: false, region: '부산' }
const LAST = addMonths(monthOf(TEST_TODAY), -1)
const groups = [...TEST_GROUPS]
const keys = groups.map((g) => groupKey(g.codes, g))
// 지난달에 내원이 줄어 신호가 생긴다
const series = (id: string, from: string) =>
  makeSeries({ id, from, to: addDays(TEST_TODAY, -1), day: (d) => ({ visits: id === ME.id && d.startsWith(LAST) ? 60 : 100, fresh: id === ME.id && d.startsWith(LAST) ? 5 : 10, revenue: id === ME.id && d.startsWith(LAST) ? 3_000_000 : 5_000_000, cohort: 10, back7: 3, back14: 4, back30: 6 }) })
const months = () =>
  Array.from({ length: 12 }, (_, i) => addMonths(LAST, -i)).map((month, i) =>
    makeMonth(
      month,
      [
        { key: 'd:DA', name: '김가나', visits: 600 - i, fresh: 60, amount: 30_000_000 },
        { key: 'd:DB', name: '이다라', visits: 400 - i, fresh: 30, amount: 20_000_000 },
        { key: 'd:DC', name: '박마바', visits: 200 - i, fresh: 10, amount: 10_000_000 },
      ],
      { mix: Object.fromEntries(keys.map((k, n) => [k, [100 * (n + 1), 1_000_000 * (n + 1)]])) },
    ),
  )
const { store: cards } = cardStore(made)

function draw(notes: Partial<ConsultNotes> = {}, over: Partial<ConsultingStore> = {}) {
  return render(
    <ConsultingProvider
      today={TEST_TODAY}
      store={fakeStore({
        clinics: [ME, OTHER], today: TEST_TODAY, series, months,
        facts: (id) => makeFacts({ id, groups, blockKey: keys[0]! }),
        notes: { ...NO_NOTES, ...notes },
        over: { cards: cards.cards, board: cards.board, ...over },
      })}
    >
      <MeetingScreen today={TEST_TODAY} />
    </ConsultingProvider>,
  )
}
const slide = (name: string, root?: HTMLElement) => (root ? within(root) : screen).findByRole('region', { name }, { timeout: 8000 })
const lastMonth = async () => {
  fireEvent.click(await screen.findByRole('button', { name: '지난달' }))
  return slide('핵심 숫자')
}
const click = (name: string | RegExp, root?: HTMLElement) => fireEvent.click((root ? within(root) : screen).getByRole('button', { name }))

/** 첫 질문의 답 칸(만난 분 다음) */
const firstAnswer = () => within(screen.getByRole('region', { name: '미팅에서 나눈 것' })).getAllByRole('textbox')[1]!

beforeEach(() => {
  vi.stubGlobal('print', vi.fn())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('발표 준비와 발표 화면', () => {
  it('AC-13213.1: [발표 화면]을 누르면 전체 화면이 열리고 화살표로 장을 넘기고 Esc로 닫는다', async () => {
    draw()
    await lastMonth()
    click('발표 화면')
    const show = screen.getByRole('dialog', { name: '발표 화면' })
    expect(within(show).getByRole('region', { name: '표지' }).textContent).toContain('가나정형외과')
    fireEvent.keyDown(show, { key: 'ArrowRight' })
    expect(within(show).getByRole('region', { name: '핵심 숫자' })).toBeTruthy()
    expect(within(show).queryByRole('region', { name: '표지' })).toBeNull()
    fireEvent.keyDown(show, { key: 'PageDown' })
    expect(within(show).getByRole('region', { name: '매출이 왜 달라졌나요' })).toBeTruthy()
    fireEvent.keyDown(show, { key: 'ArrowLeft' })
    fireEvent.keyDown(show, { key: 'ArrowLeft' })
    fireEvent.keyDown(show, { key: 'ArrowLeft' })
    expect(within(show).getByRole('region', { name: '표지' })).toBeTruthy()
    expect(within(show).getByRole('button', { name: '← 앞' })).toHaveProperty('disabled', true)
    fireEvent.keyDown(show, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '발표 화면' })).toBeNull()
  })
  it('AC-13213.1: 원장님을 고르거나 빼면 핵심 숫자와 원장님별 표가 그분들 것으로 바뀐다', async () => {
    draw()
    await lastMonth()
    expect(within(await slide('원장님별')).getAllByRole('row')).toHaveLength(4)
    click('고른 분 빼고')
    expect(screen.getByText(/한 분 이상 골라 주세요/)).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: '김가나' }))
    const numbers = await slide('핵심 숫자')
    expect(numbers.textContent).toContain('김가나 원장님을 뺀 2분 합')
    expect(numbers.textContent).toContain('3,000만')
    expect(within(await slide('원장님별')).getAllByRole('row')).toHaveLength(3)
    click('고른 분만')
    expect((await slide('핵심 숫자')).textContent).toContain('600명')
    expect(within(await slide('원장님별')).getAllByRole('row')).toHaveLength(2)
  })
  it('AC-13213.1: 치료 묶음을 고르면 치료별 장에 그것만 나온다', async () => {
    draw()
    await lastMonth()
    expect(within(await slide('치료별')).getAllByRole('row')).toHaveLength(groups.length + 1)
    fireEvent.click(screen.getByRole('checkbox', { name: groups[0]!.name }))
    expect(within(await slide('치료별')).getAllByRole('row')).toHaveLength(2)
  })
  it('AC-13213.2: 지표를 누르면 그 자리에서 자세한 표와 그림이 열리고 발표 화면에서도 같다', async () => {
    draw()
    const numbers = await lastMonth()
    expect(within(numbers).queryByRole('table')).toBeNull()
    click('하루 평균 매출 자세히', numbers)
    const detail = within(numbers).getByRole('region', { name: '하루 평균 매출 자세히' })
    expect(within(detail).getByRole('table', { name: '하루 평균 매출 견주기' }).textContent).toContain('300만')
    expect(within(detail).getByText('하루 평균 매출 열두 달')).toBeTruthy()
    click('발표 화면')
    const show = screen.getByRole('dialog', { name: '발표 화면' })
    fireEvent.keyDown(show, { key: 'ArrowRight' })
    expect(within(show).getByRole('region', { name: '하루 평균 매출 자세히' })).toBeTruthy()
  })
  it('AC-13205.3: 견준 때 숫자가 빠졌으면 매출 증감 대신 빠진 날을 적는다', async () => {
    const before = addMonths(LAST, -1)
    const hole = (id: string, from: string) => ({ ...series(id, from), days: series(id, from).days.filter((d) => d.day < `${before}-01` || d.day > `${before}-15`) })
    render(
      <ConsultingProvider today={TEST_TODAY} store={fakeStore({ clinics: [ME, OTHER], today: TEST_TODAY, series: hole, months, over: { cards: cards.cards, board: cards.board } })}>
        <MeetingScreen today={TEST_TODAY} />
      </ConsultingProvider>,
    )
    const numbers = await lastMonth()
    expect(numbers.textContent).toMatch(/숫자가 빠진 날이 견준 때 \d+일/)
    expect((await slide('매출이 왜 달라졌나요')).textContent).toContain('숫자가 안 들어온 날')
  })
  it('AC-13213.3: 문제 셋까지와 질문 · 제안이 저절로 적히고 고치거나 뺄 수 있다', async () => {
    draw()
    await lastMonth()
    const made = within(await slide('함께 볼 핵심 문제')).getAllByRole('listitem')
    expect(made.length).toBeGreaterThan(0)
    expect(made.length).toBeLessThanOrEqual(3)
    expect(screen.getAllByRole('textbox', { name: /^질문 \d/ }).length).toBeGreaterThan(0)
    fireEvent.change(screen.getByRole('textbox', { name: /^문제 1/ }), { target: { value: '공사 때문에 쉬었어요 — 사흘' } })
    expect((await slide('함께 볼 핵심 문제')).textContent).toContain('공사 때문에 쉬었어요')
    click('문제 1 빼기')
    expect(screen.queryByText('공사 때문에 쉬었어요')).toBeNull()
    click('처음 글로')
    expect(within(await slide('함께 볼 핵심 문제')).getAllByRole('listitem')).toHaveLength(made.length)
  })
  it('AC-13213.4: 발표 화면에는 다른 의원 이름과 부장용 메모가 나오지 않는다', async () => {
    draw()
    await lastMonth()
    fireEvent.change(screen.getByRole('textbox', { name: /^문제 1/ }), { target: { value: '다라보다, 다라통증의학과보다 신환이 적어요. 이다라 원장님은 그대로예요' } })
    click('미팅 적기')
    fireEvent.change(screen.getByRole('textbox', { name: /^나눈 이야기/ }), { target: { value: '속으로만 볼 이야기' } })
    fireEvent.change(firstAnswer(), { target: { value: '원장님이 하신 답' } })
    click('발표 화면')
    const show = screen.getByRole('dialog', { name: '발표 화면' })
    let all = ''
    for (let i = 0; i < 12; i++) {
      all += show.textContent
      fireEvent.keyDown(show, { key: 'ArrowRight' })
    }
    expect(all).toContain('다른 의원보다, 다른 의원보다 신환이 적어요. 이다라 원장님은 그대로예요')
    for (const word of ['다라통증', '속으로만', '원장님이 하신 답']) expect(all).not.toContain(word)
  })
  it('AC-13213.6: [PDF로 저장]은 인쇄 창을 열고 장마다 안 잘리는 칸이다', async () => {
    draw()
    await lastMonth()
    click('PDF로 저장')
    expect(window.print).toHaveBeenCalledTimes(1)
    const paper = document.querySelector('[data-board-preview]')!
    expect(paper.querySelectorAll('[data-board-card]').length).toBeGreaterThanOrEqual(6)
    expect(paper.querySelector('textarea')).toBeNull()
  })
})

describe('미팅 적기', () => {
  it('AC-13213.5: 저장하면 고른 조건과 함께 방문 기록이 남고 정한 일은 과제가 된다', async () => {
    const saveVisit = vi.fn(async (d: VisitDraft): Promise<Visit> => makeVisit({ ...d, id: d.id ?? 'v9' }))
    const saveTask = vi.fn<(d: TaskDraft) => Promise<ConsultTask>>()
    saveTask.mockRejectedValueOnce(new Error('끊김')).mockImplementation(async (d) => makeTask({ ...d, id: 't9' }))
    draw({}, { saveVisit, saveTask })
    await lastMonth()
    click('고른 분만')
    fireEvent.click(screen.getByRole('checkbox', { name: '김가나' }))
    click('미팅 적기')
    fireEvent.change(screen.getByRole('textbox', { name: '만난 분' }), { target: { value: '원장님' } })
    fireEvent.change(firstAnswer(), { target: { value: '공사가 있었어요' } })
    click('정한 일 더하기')
    fireEvent.change(screen.getByRole('textbox', { name: '정한 일 1' }), { target: { value: '안내 문자 보내기' } })
    fireEvent.change(screen.getByLabelText('기한'), { target: { value: addDays(TEST_TODAY, 14) } })
    click('기록 저장')
    // 과제에서 끊겨도 기록은 하나다: 다시 누르면 같은 번호로 저장한다
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(1))
    fireEvent.click(await screen.findByRole('button', { name: '고친 기록 저장' }))
    expect(await screen.findByText(/과제 1개를 만들었어요/)).toBeTruthy()
    expect(saveVisit.mock.calls.map(([d]) => d.id)).toEqual([undefined, 'v9'])
    const sent = saveVisit.mock.calls[0]![0]
    expect(sent).toMatchObject({ clinicId: ME.id, kind: 'meeting', status: 'done', day: TEST_TODAY, attendee: '원장님' })
    expect(sent.state).toMatchObject({ from: `${LAST}-01`, doctors: [{ key: 'd:DA', name: '김가나' }], skipped: [] })
    expect(sent.state!.answers[0]!.answer).toBe('공사가 있었어요')
    expect(saveTask.mock.calls[1]![0]).toMatchObject({ clinicId: ME.id, visitId: 'v9', title: '안내 문자 보내기', due: addDays(TEST_TODAY, 14) })
    fireEvent.click(screen.getByRole('button', { name: '고친 기록 저장' }))
    await waitFor(() => expect(saveVisit).toHaveBeenCalledTimes(3))
    expect(saveTask).toHaveBeenCalledTimes(2)
  })
  it('AC-13213.5: 저장하는 사이 다른 화면에 다녀와도 기록이 둘이 되지 않는다', async () => {
    let finish: (visit: Visit) => void = () => undefined
    const saveVisit = vi.fn((d: VisitDraft) => new Promise<Visit>((resolve) => (finish = () => resolve(makeVisit({ ...d, id: d.id ?? 'v9' })))))
    const Pages = () => {
      const [on, setOn] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOn((v) => !v)}>
            옮기기
          </button>
          {on ? <MeetingScreen today={TEST_TODAY} /> : null}
        </>
      )
    }
    render(
      <ConsultingProvider today={TEST_TODAY} store={fakeStore({ clinics: [ME, OTHER], today: TEST_TODAY, series, months, over: { cards: cards.cards, board: cards.board, saveVisit } })}>
        <Pages />
      </ConsultingProvider>,
    )
    await lastMonth()
    click('미팅 적기')
    click('기록 저장')
    await waitFor(() => expect(saveVisit).toHaveBeenCalledTimes(1))
    click('옮기기')
    click('옮기기')
    // 아직 저장하는 중이면 다시 눌러도 보내지 않는다
    click('기록 저장')
    expect(saveVisit).toHaveBeenCalledTimes(1)
    await act(async () => finish(makeVisit()))
    fireEvent.click(await screen.findByRole('button', { name: '고친 기록 저장' }))
    await waitFor(() => expect(saveVisit).toHaveBeenCalledTimes(2))
    expect(saveVisit.mock.calls.map(([d]) => d.id)).toEqual([undefined, 'v9'])
  })
  it('AC-13213.3: 고친 발표 글은 기간마다 따로라 다른 기간 숫자 옆에 나오지 않고, 돌아오면 남아 있다', async () => {
    draw()
    await lastMonth()
    fireEvent.change(screen.getByRole('textbox', { name: /^문제 1/ }), { target: { value: '지난달에만 맞는 말' } })
    expect((await slide('함께 볼 핵심 문제')).textContent).toContain('지난달에만 맞는 말')
    fireEvent.click(screen.getByRole('button', { name: '최근 30일' }))
    await waitFor(() => expect(document.body.textContent).not.toContain('지난달에만 맞는 말'))
    expect(screen.getByText(/다른 기간에서 고친 글/)).toBeTruthy()
    await lastMonth()
    expect((await slide('함께 볼 핵심 문제')).textContent).toContain('지난달에만 맞는 말')
  })
  it('AC-13213.4: 숫자를 못 읽은 의원의 이름도 발표 화면에서 가린다', async () => {
    render(
      <ConsultingProvider today={TEST_TODAY} store={fakeStore({ clinics: [ME, OTHER], today: TEST_TODAY, series, months, broken: [OTHER.id], over: { cards: cards.cards, board: cards.board } })}>
        <MeetingScreen today={TEST_TODAY} />
      </ConsultingProvider>,
    )
    await lastMonth()
    fireEvent.change(screen.getByRole('textbox', { name: /^문제 1/ }), { target: { value: '다라통증의학과보다 적어요' } })
    expect((await slide('함께 볼 핵심 문제')).textContent).toContain('다른 의원보다 적어요')
  })
  it('AC-13213.5: 적던 미팅이 있으면 지난 미팅을 열기 전에 묻는다', async () => {
    const state: MeetingState = { v: 1, from: `${LAST}-01`, to: `${LAST}-28`, compare: 'prev', doctors: [], skipped: [], rx: [], issues: ['그때 문제'], answers: [], tips: [] }
    draw({ visits: [makeVisit({ id: 'v1', clinicId: ME.id, kind: 'meeting', title: '지난 경영 미팅', day: addDays(TEST_TODAY, -20), summary: '그때 이야기', state })] })
    await lastMonth()
    click('미팅 적기')
    const story = () => screen.getByRole('textbox', { name: /^나눈 이야기/ }) as HTMLTextAreaElement
    fireEvent.change(story(), { target: { value: '아직 저장 안 한 글' } })
    click(/미팅 열기$/)
    expect(story().value).toBe('아직 저장 안 한 글')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '지난 미팅 열기' }))
    await waitFor(() => expect(story().value).toBe('그때 이야기'))
  })
  it('AC-13213.5: 개인정보 모양이 있으면 저장하지 않는다', async () => {
    const saveVisit = vi.fn()
    draw({}, { saveVisit })
    await lastMonth()
    click('미팅 적기')
    fireEvent.change(screen.getByRole('textbox', { name: /^나눈 이야기/ }), { target: { value: '010-1234-5678로 연락' } })
    click('기록 저장')
    expect(await screen.findByText('빨간 글이 있는 칸을 고쳐 주세요.')).toBeTruthy()
    expect(saveVisit).not.toHaveBeenCalled()
  })
  it('AC-13213.5: 지난 미팅을 열면 그때 고른 원장님과 적은 말이 돌아온다', async () => {
    const state: MeetingState = { v: 1, from: `${LAST}-01`, to: `${LAST}-28`, compare: 'prev', doctors: [{ key: 'd:DB', name: '이다라' }], skipped: [], rx: [], issues: ['그때 문제'], answers: [{ ask: '그때 질문', answer: '그때 답' }], tips: ['그때 제안'] }
    draw({ visits: [makeVisit({ id: 'v1', clinicId: ME.id, kind: 'meeting', title: '지난 경영 미팅', day: addDays(TEST_TODAY, -20), summary: '그때 이야기', state })] })
    await lastMonth()
    click('미팅 적기')
    click(/미팅 열기$/)
    expect((screen.getByRole('textbox', { name: /^나눈 이야기/ }) as HTMLTextAreaElement).value).toBe('그때 이야기')
    expect((screen.getByRole('textbox', { name: /^그때 질문/ }) as HTMLTextAreaElement).value).toBe('그때 답')
    click('발표 준비')
    expect((await slide('함께 볼 핵심 문제')).textContent).toContain('그때 문제')
    expect(screen.getByRole('checkbox', { name: '이다라' })).toHaveProperty('checked', true)
  })
})

describe('같은 조건으로 비교', () => {
  it('AC-13214.1: 실제 값과 진료일수를 맞춘 값을 바꿔 보고 몇 % 달라졌는지 나온다', async () => {
    draw()
    await lastMonth()
    const same = await slide('같은 조건으로 비교')
    expect(same.textContent).toContain('진료일수를 맞춘 차이')
    expect(same.textContent).toMatch(/맞추니 이번 값이 .*%.*달라졌어요/)
    click('실제 값', same)
    expect(same.textContent).toContain('실제 차이')
    expect(same.textContent).not.toContain('맞추니')
    click('요일', same)
    click('맞춘 값', same)
    expect(within(same).getByRole('table').textContent).toContain('월')
  })
  it('AC-13214.1, AC-13214.2, AC-13214.3: 두 원장님을 같은 조건으로 견주고 하나씩 맞춘다고 적는다', async () => {
    draw()
    await lastMonth()
    const same = await slide('같은 조건으로 비교')
    click('원장님끼리', same)
    click('요일', same)
    await waitFor(() => expect(same.textContent).toContain('요일을 맞춘 차이'), { timeout: 8000 })
    for (const text of ['김가나 원장님', '이다라 원장님', '하나씩']) expect(same.textContent).toContain(text)
    // 칸이 모자라면 값을 내지 않고 까닭을 말한다(AC-13214.3)
    click('나이', same)
    expect(same.textContent).toMatch(/함께 견줄 수 있는 몫이 \d+%뿐이에요/)
    expect(same.textContent).not.toContain('맞춘 차이')
    expect(same.textContent).not.toContain('다라통증의학과')
  })
})
