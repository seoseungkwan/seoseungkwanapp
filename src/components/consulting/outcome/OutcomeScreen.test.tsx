// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeSeries } from '@/lib/consulting/fixtures'
import { ConsultStoreError } from '@/lib/storage/consulting'
import type { Clinic, ConsultNotes, ConsultTask, DayRow, Saving } from '@/types/consulting'
import { ConsultingProvider, useConsulting, type Handoff } from '../provider'
import type { ConsultingStore } from '../store'
import { fakeStore, makeTask, NO_NOTES, type FakeStore } from '../testStore'
import { OutcomeScreen } from './OutcomeScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 성과관리 화면(spec consulting REQ-13218). 숫자는 지어낸 것이다.
// 우리 의원 신환이 시행(10.12) 앞 하루 10명 → 뒤 12명(20%), 다른 세 곳은 20 → 21명(5%), 작년 이맘때는 10 → 11명(10%)

const TODAY = '2026-12-13'
const START = '2026-10-12'
const CLINICS: Clinic[] = [
  { id: 'me', name: '가나정형외과', own: true, region: '부산' },
  { id: 'p1', name: '나다정형외과', own: false, region: '부산' },
  { id: 'p2', name: '라마통증의학과의원', own: false, region: '부산' },
  { id: 'p3', name: '바사의원', own: false, region: '서울' },
]
const freshOf = (id: string, d: string) => (id === 'me' ? (d >= START ? 12 : d >= '2026-01-01' ? 10 : d >= '2025-10-13' ? 11 : 10) : d >= START ? 21 : 20)
const day = (id: string) => (d: string): Partial<DayRow> => ({ visits: 100, fresh: freshOf(id, d), revenue: 5_000_000, cohort: 10, back7: 3, back14: 4, back30: 5 })
const series = (id: string, from: string) => makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => day(id)(d) as never })
const FRESH = makeTask({ id: 't1', clinicId: 'me', title: '네이버 정보 고치기', category: 'fresh', metric: 'freshPerDay', target: 14, startedOn: START, status: 'doing' })
const DONE = makeTask({ id: 't2', clinicId: 'p1', title: '접수대 안내판 바꾸기', category: 'desk', status: 'done', doneOn: '2026-11-20', verdict: 'success', verdictNote: '안내가 짧아져 줄이 줄었어요' })
const FAIL = makeTask({ id: 't3', clinicId: 'p1', title: '토요일 문자 보내기', category: 'marketing', status: 'done', doneOn: '2026-10-20', verdict: 'fail', verdictNote: '문자를 안 읽어요' })
const saving = (over: Partial<Saving> = {}): Saving => ({ taskId: 't1', clinicId: 'me', month: '2026-11', amount: 1_200_000, note: '광고비 줄임', ...over })

function Given() {
  const { picked, handoff } = useConsulting()
  return <output data-testid="given">{JSON.stringify({ picked: picked?.id, handoff })}</output>
}
const given = () => JSON.parse(screen.getByTestId('given').textContent!) as { picked: string; handoff: Handoff | null }

/** 저장하면 목록도 바뀌는 저장소 */
function setup({ tasks = [FRESH], savings = [], over = {}, ...rest }: { tasks?: ConsultTask[]; savings?: Saving[]; over?: Partial<ConsultingStore> } & Partial<Omit<FakeStore, 'over'>> = {}) {
  let notes: ConsultNotes = { ...NO_NOTES, tasks, savings }
  const saveTask = vi.fn<ConsultingStore['saveTask']>(async (draft) => {
    const row = { ...notes.tasks.find((t) => t.id === draft.id)!, ...draft } as ConsultTask
    notes = { ...notes, tasks: notes.tasks.map((t) => (t.id === row.id ? row : t)) }
    return row
  })
  const saveSaving = vi.fn<ConsultingStore['saveSaving']>(async (row) => {
    notes = { ...notes, savings: [...notes.savings.filter((s) => !(s.taskId === row.taskId && s.month === row.month)), row] }
    return row
  })
  const deleteSaving = vi.fn<ConsultingStore['deleteSaving']>(async (taskId, month) => {
    notes = { ...notes, savings: notes.savings.filter((s) => !(s.taskId === taskId && s.month === month)) }
  })
  render(
    <ConsultingProvider today={TODAY} store={fakeStore({ clinics: CLINICS, today: TODAY, series, over: { notes: async () => notes, saveTask, saveSaving, deleteSaving, ...over }, ...rest })}>
      <OutcomeScreen today={TODAY} />
      <Given />
    </ConsultingProvider>,
  )
  return { saveTask, saveSaving, deleteSaving }
}
const panel = async (name: string) => await screen.findByRole('region', { name })
const item = async (title: string) => await screen.findByRole('article', { name: title })
const kpi = async (label: string) => {
  const box = within(await panel('한눈에 보기')).getByText(label).closest<HTMLElement>('[data-track]')!
  return box.textContent!
}
const rowOf = (area: HTMLElement, name: RegExp) => {
  const found = within(area).getAllByRole('row').find((r) => name.test(r.textContent ?? ''))
  if (!found) throw new Error(`${name} 줄이 없어요`)
  return found
}
const button = (area: HTMLElement, name: string) => within(area).getByRole('button', { name })
const pickOne = () => fireEvent.click(screen.getByRole('button', { name: '고른 의원' }))

afterEach(cleanup)

describe('시행 전후', () => {
  it('AC-13218.1: 시행 전 8주와 뒤 8주 하루 평균, 바뀐 정도와 목표 달성률이 실제 숫자로 나온다', async () => {
    setup()
    const it = await item('네이버 정보 고치기')
    await waitFor(() => expect(it.textContent).toContain('작년 이맘때'))
    expect(it.textContent).toContain('가나정형외과')
    expect(it.textContent).toMatch(/시행 전 8주.*10명/)
    expect(it.textContent).toMatch(/시행 뒤 8주.*12명/)
    expect(it.textContent).toContain('▲ 20%')
    expect(it.textContent).toMatch(/목표 달성률50%/)
    expect(it.textContent).toContain('14명')
  })
  it('AC-13218.1: 시행 뒤 문 연 날이 열흘보다 적으면 아직 일러요이고 바뀐 정도를 내지 않는다', async () => {
    setup({ tasks: [{ ...FRESH, startedOn: '2026-12-05' }] })
    const it = await item('네이버 정보 고치기')
    expect(it.textContent).toContain('아직 일러요')
    expect(it.textContent).toContain('시행 뒤 숫자가 든 날이 7일이에요(10일은 있어야 견줘요).')
    expect(it.textContent!.match(/7일/g)).toHaveLength(1) // 같은 말을 두 번 하지 않는다
    expect(it.textContent).not.toMatch(/▲|▼|달성률/)
  })
  it('AC-13218.1: 기준 지표나 시행일이 없으면 까닭을 말하고 업무관리의 그 과제로 이끈다', async () => {
    setup({ tasks: [FRESH, { ...DONE, clinicId: 'me', verdict: null }] })
    const none = await panel('아직 견줄 수 없는 과제')
    const row = rowOf(none, /접수대 안내판 바꾸기/)
    expect(row.textContent).toContain('기준 지표를 고르면')
    const link = within(row).getByRole('link', { name: '업무관리에서 넣기' })
    link.addEventListener('click', (e) => e.preventDefault())
    fireEvent.click(link)
    expect(given()).toEqual({ picked: 'me', handoff: { task: 't2' } })
  })
  it('AC-13218.2: 다른 의원들의 같은 때 변화와 작년 이맘때를 함께 보이고 뺀 값을 낸다. 확정 성과라고 쓰지 않는다', async () => {
    setup()
    const it = await item('네이버 정보 고치기')
    await waitFor(() => expect(it.textContent).toMatch(/작년 이맘때▲ 10%/)) // 800일을 이어 읽어야 나온다
    expect(it.textContent).toMatch(/다른 의원 3곳▲ 5%/)
    expect(it.textContent).toMatch(/남은 차이보정▲ 15%/)
    expect(it.textContent).not.toContain('말할 수 없어요') // 접혀 있다
    fireEvent.click(button(it, '자세히'))
    expect(it.textContent).toContain('이 과제 하나로 달라졌다고는 말할 수 없어요')
    expect(it.textContent).toMatch(/한 달 166만 원쯤/)
    expect(document.body.textContent).not.toMatch(/확정|증명|덕분/)
    fireEvent.click(button(it, '접기'))
    expect(it.textContent).not.toContain('말할 수 없어요')
  })
  it('AC-13218.2: 뺀 뒤 남은 차이가 아주 작으면 좋아졌다고 하지 않고 거의 차이가 없다고 한다', async () => {
    setup({ series: (id, from) => makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => ({ visits: 100, fresh: d < START ? 100 : id === 'me' ? 106 : 105, revenue: 5_000_000 }) }) })
    const it = await item('네이버 정보 고치기')
    expect(it.textContent).toMatch(/남은 차이보정▲ 1%거의 차이가 없어요/)
    expect(it.textContent).toMatch(/바뀐 정도▲ 6% 좋아짐/)
  })
  it('AC-13218.2: 견줄 다른 의원이 세 곳보다 적으면 까닭을 말하고 작년 이맘때를 뺀다', async () => {
    setup({ clinics: CLINICS.slice(0, 3) })
    const it = await item('네이버 정보 고치기')
    await waitFor(() => expect(it.textContent).toMatch(/남은 차이보정▲ 10%/))
    expect(it.textContent).toContain('다른 의원이 2곳이에요')
  })
  it('AC-13218.2: 작년 숫자를 읽는 동안에는 없다고 하지 않고, 못 읽으면 다시 부를 수 있다', async () => {
    let tries = 0
    const read = async (ids: readonly string[], from: string) => {
      if (from < '2025-06-01' && tries++ === 0) throw new Error('끊김')
      return { ok: Object.fromEntries(ids.map((id) => [id, series(id, from)])), failed: [], code: null, missing: false }
    }
    setup({ over: { series: read } })
    const it = await item('네이버 정보 고치기')
    await waitFor(() => expect(it.textContent).toContain('작년 숫자를 읽지 못했어요'))
    fireEvent.click(button(it, '작년 숫자 다시 읽기'))
    await waitFor(() => expect(it.textContent).toMatch(/작년 이맘때▲ 10%/))
    expect(tries).toBe(2)
  })
  it('AC-13218.3: 휴진과 같은 때 시작한 다른 과제가 겹치면 무엇이 겹쳤는지 알린다', async () => {
    setup({ tasks: [FRESH, { ...FRESH, id: 't9', title: '토요일 진료 늘리기', startedOn: '2026-11-02' }], facts: (id) => makeFacts({ id, closedDates: ['2026-11-03', '2026-11-04'] }) })
    const it = await item('네이버 정보 고치기')
    expect(it.textContent).toMatch(/겹친 일.*휴진일이 시행 전 0일, 뒤 2일이에요/)
    expect(it.textContent).toContain('다른 과제 ‘토요일 진료 늘리기’를 11.2에 시작했어요')
  })
})

describe('절감액', () => {
  it('AC-13218.4: 실제 절감과 추정 효과가 따로 쌓이고 더한 값이 없다. 그림은 채운 막대와 점선 막대로 가른다', async () => {
    setup({ savings: [saving({ month: '2026-10', amount: 800_000 }), saving()] })
    expect(await kpi('실제 절감 누적')).toMatch(/실제.*200만 원/)
    expect(await kpi('추정 효과 누적')).toMatch(/추정.*339만 원/) // 166만 × (20/31 + 1 + 12/31)
    expect(document.body.textContent).not.toContain('539만')
    const money = await panel('달마다 쌓인 금액')
    const [actual, estimate] = ['actual', 'estimate'].map((kind) => within(money).getAllByTestId(`bar-${kind}`))
    expect([actual.length, estimate.length]).toEqual([3, 3]) // 10 · 11 · 12월
    expect(actual[2].className).not.toContain('border-dashed')
    expect(estimate[2].className).toContain('border-dashed')
    expect(parseFloat(actual[2].style.height)).toBeGreaterThan(parseFloat(actual[0].style.height))
    expect(money.textContent).toMatch(/채운 막대.*실제 절감/)
    expect(money.textContent).toMatch(/점선 막대.*추정 효과/)
    fireEvent.click(button(money, '달마다 숫자 보기'))
    const november = rowOf(within(money).getByRole('table', { name: '달마다 쌓인 실제 절감과 추정 효과' }), /2026년 11월/)
    expect(within(november).getAllByRole('cell').map((c) => c.textContent)).toEqual(['2026년 11월', '120만 원', '200만 원', '166만 원', '274만 원'])
  })
  it('AC-13218.4: 과제에서 달 · 금액 · 메모를 적으면 그 값으로 저장하고 누적이 바뀐다', async () => {
    const { saveSaving } = setup()
    fireEvent.click(button(await item('네이버 정보 고치기'), '절감액 적기'))
    const dialog = screen.getByRole('dialog', { name: '절감액 적기' })
    fireEvent.change(within(dialog).getByLabelText('달'), { target: { value: '2026-11' } })
    fireEvent.change(within(dialog).getByLabelText(/실제로 아낀 금액/), { target: { value: '1,500,000' } })
    fireEvent.change(within(dialog).getByLabelText('메모'), { target: { value: '광고비 줄임' } })
    fireEvent.click(button(dialog, '저장'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(saveSaving).toHaveBeenCalledWith({ taskId: 't1', clinicId: 'me', month: '2026-11', amount: 1_500_000, note: '광고비 줄임' })
    await waitFor(async () => expect(await kpi('실제 절감 누적')).toContain('150만 원'))
  })
  it('AC-13218.4: 저장이 실패하면 적은 글이 그대로 있고, 금액이 비었거나 개인정보 모양이면 보내지 않는다', async () => {
    const saveSaving = vi.fn(async () => Promise.reject(new ConsultStoreError('E-CONSULT-SAVE')))
    setup({ over: { saveSaving } })
    fireEvent.click(button(await item('네이버 정보 고치기'), '절감액 적기'))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(button(dialog, '저장'))
    expect(dialog.textContent).toContain('금액을 적어 주세요')
    const note = within(dialog).getByLabelText('메모') as HTMLInputElement
    fireEvent.change(within(dialog).getByLabelText(/실제로 아낀 금액/), { target: { value: '500000' } })
    fireEvent.change(note, { target: { value: '010-1234-5678' } })
    fireEvent.click(button(dialog, '저장'))
    expect(saveSaving).not.toHaveBeenCalled()
    fireEvent.change(note, { target: { value: '소모품 줄임' } })
    fireEvent.click(button(dialog, '저장'))
    await waitFor(() => expect(dialog.textContent).toContain('저장하지 못했어요'))
    expect(note.value).toBe('소모품 줄임')
    expect((within(dialog).getByLabelText(/실제로 아낀 금액/) as HTMLInputElement).value).toBe('500,000')
  })
  it('AC-13218.4: 적어 둔 절감액을 고치고 지울 수 있다(지우기는 한 번 더 묻는다)', async () => {
    const { saveSaving, deleteSaving } = setup({ savings: [saving()] })
    const list = within(await panel('달마다 쌓인 금액')).getByRole('table', { name: '적어 둔 절감액' })
    fireEvent.click(button(rowOf(list, /2026년 11월/), '고치기'))
    let dialog = screen.getByRole('dialog', { name: '절감액 고치기' })
    expect((within(dialog).getByLabelText('메모') as HTMLInputElement).value).toBe('광고비 줄임')
    fireEvent.change(within(dialog).getByLabelText(/실제로 아낀 금액/), { target: { value: '900000' } })
    fireEvent.click(button(dialog, '저장'))
    await waitFor(() => expect(saveSaving).toHaveBeenCalledWith(saving({ amount: 900_000 })))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(button(rowOf(screen.getByRole('table', { name: '적어 둔 절감액' }), /2026년 11월/), '고치기'))
    dialog = screen.getByRole('dialog')
    fireEvent.click(button(dialog, '지우기'))
    expect(deleteSaving).not.toHaveBeenCalled()
    fireEvent.click(button(dialog, '이 달 절감액 지우기'))
    await waitFor(() => expect(deleteSaving).toHaveBeenCalledWith('t1', '2026-11'))
    await waitFor(() => expect(screen.queryByRole('table', { name: '적어 둔 절감액' })).toBeNull())
  })
})

describe('결과와 사례', () => {
  it('AC-13218.5: 결과 · 까닭 · 이름 없이 보여 줄 사례를 정하면 과제의 나머지 칸은 그대로 저장되고 사례 목록에 나온다', async () => {
    const { saveTask } = setup({ tasks: [FRESH] })
    fireEvent.click(button(await item('네이버 정보 고치기'), '결과 정하기'))
    const dialog = screen.getByRole('dialog', { name: '결과 정하기' })
    fireEvent.click(button(dialog, '성공'))
    fireEvent.change(within(dialog).getByLabelText('까닭'), { target: { value: '사진을 바꾸니 전화가 늘었어요' } })
    fireEvent.click(within(dialog).getByLabelText(/이름 없이 보여 줄 사례/))
    fireEvent.click(within(dialog).getByLabelText(/다 된 과제로 바꾸기/))
    fireEvent.click(button(dialog, '저장'))
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(1))
    expect(saveTask.mock.calls[0][0]).toMatchObject({ id: 't1', clinicId: 'me', title: '네이버 정보 고치기', metric: 'freshPerDay', target: 14, startedOn: START, verdict: 'success', verdictNote: '사진을 바꾸니 전화가 늘었어요', shared: true, status: 'done', doneOn: TODAY })
    const cases = await panel('성공 · 실패 사례')
    await waitFor(() => expect(within(cases).getByRole('list', { name: '성공' }).textContent).toContain('사진을 바꾸니 전화가 늘었어요'))
    expect(await kpi('다 된 과제')).toContain('1건')
  })
  it('AC-13218.5: 결과를 고르지 않으면 저장하지 않고, 저장이 실패하면 적은 까닭이 남는다. 실패한 과제는 사례로 나눌 수 없다', async () => {
    const saveTask = vi.fn(async () => Promise.reject(new ConsultStoreError('E-CONSULT-SAVE')))
    setup({ over: { saveTask } })
    fireEvent.click(button(await item('네이버 정보 고치기'), '결과 정하기'))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(button(dialog, '저장'))
    expect(dialog.textContent).toContain('결과를 골라 주세요')
    expect(saveTask).not.toHaveBeenCalled()
    fireEvent.click(button(dialog, '성공'))
    fireEvent.click(within(dialog).getByLabelText(/이름 없이 보여 줄 사례/))
    fireEvent.click(button(dialog, '실패'))
    expect(within(dialog).queryByLabelText(/이름 없이 보여 줄 사례/)).toBeNull()
    const note = within(dialog).getByLabelText('까닭') as HTMLTextAreaElement
    fireEvent.change(note, { target: { value: '바쁜 때라 못 했어요' } })
    fireEvent.click(button(dialog, '저장'))
    await waitFor(() => expect(dialog.textContent).toContain('저장하지 못했어요'))
    expect(saveTask).toHaveBeenCalledWith(expect.objectContaining({ verdict: 'fail', shared: false, status: 'doing', doneOn: null }))
    expect(note.value).toBe('바쁜 때라 못 했어요')
  })
  it('AC-13218.5: 전체에서는 결과별 사례와 의원별 이력이, 고른 의원에서는 그 의원 것만 나온다', async () => {
    setup({ tasks: [FRESH, DONE, FAIL], savings: [saving(), saving({ taskId: 't2', clinicId: 'p1', amount: 300_000 })] })
    const cases = await panel('성공 · 실패 사례')
    await waitFor(() => expect(within(cases).getByRole('list', { name: '성공' }).textContent).toMatch(/나다정형외과.*접수대 안내판 바꾸기.*안내가 짧아져/))
    expect(within(cases).getByRole('list', { name: '실패' }).textContent).toMatch(/토요일 문자 보내기.*문자를 안 읽어요/)
    expect(await kpi('다 된 과제')).toContain('2건')
    expect(await kpi('결과를 정한 과제')).toMatch(/성공 1 · 일부 0 · 실패 1 · 모름 0/)
    expect(await kpi('실제 절감 누적')).toContain('150만 원')
    const history = await panel('의원별 이력')
    const cells = within(rowOf(history, /나다정형외과/)).getAllByRole('cell').map((c) => c.textContent)
    expect(cells.slice(1)).toEqual(['2건', '1', '0', '1', '0', '30만 원'])
    pickOne()
    expect(await kpi('실제 절감 누적')).toContain('120만 원')
    expect(await kpi('다 된 과제')).toContain('0건')
    expect(screen.queryByText('접수대 안내판 바꾸기')).toBeNull()
  })
  it('AC-13218.5: 의원별 이력에서 의원을 누르면 그 의원만 보는 모양으로 바뀐다', async () => {
    setup({ tasks: [FRESH, DONE, FAIL] })
    const history = await panel('의원별 이력')
    fireEvent.click(await waitFor(() => button(history, '나다정형외과')))
    expect(given().picked).toBe('p1')
    expect(screen.getByRole('button', { name: '고른 의원' }).getAttribute('aria-pressed')).toBe('true')
    expect((await panel('의원별 이력')).textContent).toMatch(/접수대 안내판 바꾸기.*토요일 문자 보내기/)
    expect(screen.queryByRole('article', { name: '네이버 정보 고치기' })).toBeNull()
  })
})

describe('자료가 없을 때', () => {
  it('AC-13218.4: 기록을 읽지 못했으면 0이라 하지 않고 다시 부르게 한다', async () => {
    setup({ over: { notes: () => Promise.reject(new Error('끊김')) } })
    const all = await panel('한눈에 보기')
    await waitFor(() => expect(all.textContent).toContain('과제를 읽지 못했어요'))
    expect(all.textContent).not.toMatch(/0건|0원/)
    expect(screen.queryByRole('region', { name: '달마다 쌓인 금액' })).toBeNull()
  })
  it('AC-13218.1: 과제가 하나도 없으면 업무관리에서 만들게 이끈다', async () => {
    setup({ tasks: [] })
    const empty = await screen.findByText('아직 과제가 없어요')
    expect(within(empty.parentElement!).getByRole('link', { name: '업무관리' }).getAttribute('href')).toBe('/consulting/work')
  })
})
