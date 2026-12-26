// @vitest-environment jsdom
import { useState } from 'react'
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeSeries } from '@/lib/consulting/fixtures'
import { buildReport } from '@/lib/consulting/report'
import type { Clinic, ConsultNotes, ReportBody, SavedReport } from '@/types/consulting'
import { ConsultingProvider } from '../provider'
import type { ConsultingStore } from '../store'
import { fakeStore, makeTask, NO_NOTES } from '../testStore'
import { ReportScreen } from './ReportScreen'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

// 보고서 화면(spec consulting REQ-13219). 숫자는 지어낸 것이다

const TODAY = '2026-12-13'
const CLINICS: Clinic[] = ['가나정형외과', '다라의원', '마바의원', '사아의원', '자차의원'].map((name, i) => ({ id: 'abcde'[i]!, name, own: i === 0, region: '부산' }))
const series = (id: string, from: string) => {
  const size = { a: 1, b: 1.1, c: 0.9, d: 1.05, e: 0.95 }[id] ?? 1
  return makeSeries({ id, from, to: addDays(TODAY, -1), day: (d) => ({ visits: Math.round(100 * size * (id === 'a' && d >= '2026-11-01' ? 0.7 : 1)), fresh: 10, revenue: 5_000_000 * size * (id === 'a' && d >= '2026-11-01' ? 0.7 : 1), cohort: 10, back7: 3, back14: 4, back30: 6 }) })
}
type Saved = Parameters<ConsultingStore['saveReport']>[0]
const draw = (notes: Partial<ConsultNotes> = {}, over: Partial<ConsultingStore> = {}) =>
  render(
    <ConsultingProvider today={TODAY} store={fakeStore({ clinics: CLINICS, today: TODAY, series, facts: (id) => makeFacts({ id }), notes: { ...NO_NOTES, tasks: [makeTask({ title: '안내 문자 보내기', due: '2026-12-20' })], ...notes }, over })}>
      <ReportScreen today={TODAY} />
    </ConsultingProvider>,
  )
const paper = () => screen.findByRole('article', { name: /경영 보고서/ })

beforeEach(() => {
  vi.stubGlobal('print', vi.fn())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('보고서', () => {
  it('AC-13219.1: 의원과 지난달이 골라져 있고 AI 없이 보고서가 바로 채워진다', async () => {
    draw()
    const doc = await paper()
    expect(doc.textContent).toContain('가나정형외과 2026년 11월 경영 보고서')
    for (const name of ['핵심 요약', '11월 숫자', '중요한 문제', '매출이 달라진 까닭(추정)', '더 확인할 것', '개선 방법(급한 차례)', '12월에 할 일', '지난 과제', '근거 숫자']) expect(within(doc).getByRole('heading', { name })).toBeTruthy()
    expect(doc.textContent).toContain('안내 문자 보내기')
    fireEvent.change(screen.getByLabelText('보고서 달'), { target: { value: '2026-10' } })
    expect((await paper()).textContent).toContain('2026년 10월 경영 보고서')
  })
  it('AC-21703.1, AC-21703.2: 고르는 칸 없이 보고서 하나에 의원끼리 견주기 · 추정 금액 · 예상 질문이 다 있고, 부장용 · 원장님용이라는 말이 없다', async () => {
    draw()
    const doc = await paper()
    expect(doc.textContent).toContain('다라의원')
    for (const name of ['의원끼리 견주기', '원장님 예상 질문과 답']) expect(within(doc).getByRole('heading', { name })).toBeTruthy()
    expect(within(doc).getByText('의원 경영 보고서')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '누구에게' })).toBeNull()
    expect(document.body.textContent).not.toMatch(/부장용|원장님용|원장님께 그대로/)
  })
  it('AC-21703.3: 읽는 법에 다른 의원 이름과 추정 금액이 들어 있다는 것과 빼는 법이 있다', async () => {
    draw()
    await paper()
    const how = screen.getByRole('region', { name: '읽는 법' })
    expect(how.textContent).toContain('다른 의원 이름과 어림한 금액, 예상 질문과 답도 함께 들어 있어요. 원장님께 드릴 때 빼고 싶은 줄은 [글 고치기]에서 [빼기]를 눌러 주세요.')
  })
  it('AC-21601.3: 과제 · 달 저장본 · 작년 숫자를 다 읽기 전에는 글을 고치거나 다듬지 못한다(빠진 채로 굳지 않게)', async () => {
    const lockedNow = () => [screen.getByRole<HTMLButtonElement>('button', { name: '글 고치기' }).disabled, screen.getByRole<HTMLButtonElement>('button', { name: 'AI로 다듬기' }).disabled]
    draw({}, { notes: () => new Promise(() => undefined) })
    await paper()
    expect(lockedNow()).toEqual([true, true])
    expect(document.body.textContent).toContain('적어 둔 과제를 불러오는 중이에요. 다 읽으면 보고서에 들어가고 고치거나 저장할 수 있어요.')
    cleanup()
    draw({}, { notes: () => Promise.reject(new Error('x')) })
    await paper()
    await waitFor(() => expect(document.body.textContent).toContain('적어 둔 과제를 읽지 못해 보고서에 빠져 있어요. 다시 불러온 뒤에 고치거나 저장할 수 있어요.'))
    expect(lockedNow()).toEqual([true, true])
    cleanup()
    draw({}, { months: () => new Promise(() => undefined) })
    await paper()
    expect(lockedNow()).toEqual([true, true])
    expect(document.body.textContent).toContain('달마다 저장한 통계를 불러오는 중이에요. 다 읽으면 고칠 수 있어요.')
    cleanup()
    draw()
    await paper()
    await waitFor(() => expect(lockedNow()).toEqual([false, false]))
  })
  it('AC-13219.3: 글을 고치고 줄을 뺀 뒤 저장하면 고친 그대로 남고, 근거에 없는 숫자를 적으면 알려 준다', async () => {
    const saveReport = vi.fn(async (draft: Saved): Promise<SavedReport> => ({ ...draft, id: 'r9', createdAt: '2026-12-13T01:00:00Z' }))
    draw({}, { saveReport })
    await paper()
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    const first = screen.getByLabelText('핵심 요약 1번째 글')
    fireEvent.change(first, { target: { value: '11월은 공사 때문에 환자분이 적었어요. 88% 회복했어요' } })
    expect(screen.getByText(/근거 표에 없는 숫자/).textContent).toContain('88')
    fireEvent.change(first, { target: { value: '11월은 공사 때문에 환자분이 적었어요' } })
    expect(screen.queryByText(/근거 표에 없는 숫자/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '핵심 요약 2번째 줄 빼기' }))
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(saveReport).toHaveBeenCalledTimes(1))
    const sent = saveReport.mock.calls[0]![0]
    expect(sent).toMatchObject({ clinicId: 'a', month: '2026-11', audience: 'internal', ai: false, title: '가나정형외과 2026년 11월 경영 보고서' })
    const summary = sent.body.sections.find((s) => s.id === 'summary')!
    expect(summary.items[0]!.text).toBe('11월은 공사 때문에 환자분이 적었어요')
    expect(summary.items.some((i) => i.id === 'sum:perDay')).toBe(false)
    expect(await screen.findByText('저장했어요')).toBeTruthy()
  })
  it('AC-21703.3: 줄을 빼면 그 줄만 가리키던 근거 숫자도 근거 표와 저장본에서 빠지고, 남은 번호는 그대로다', async () => {
    const saveReport = vi.fn(async (draft: Saved): Promise<SavedReport> => ({ ...draft, id: 'r9', createdAt: '2026-12-13T01:00:00Z' }))
    draw({}, { saveReport })
    await paper()
    const rows = () => within(screen.getByRole('table', { name: '보고서 글이 가리키는 숫자' })).getAllByRole('row').slice(1).map((row) => row.textContent ?? '')
    const before = rows()
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    for (;;) {
      const [out] = screen.queryAllByRole('button', { name: /^의원끼리 견주기 .*줄 빼기$/ })
      if (!out) break
      fireEvent.click(out)
    }
    for (;;) {
      const [out] = screen.queryAllByRole('button', { name: /^원장님 예상 질문과 답 .*줄 빼기$/ })
      if (!out) break
      fireEvent.click(out)
    }
    const after = rows()
    expect(after.length).toBeLessThan(before.length)
    expect(before).toEqual(expect.arrayContaining(after))
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(saveReport).toHaveBeenCalledTimes(1))
    const { sections, evidence } = saveReport.mock.calls[0]![0].body
    const used = new Set(sections.flatMap((s) => s.items.flatMap((i) => i.refs)))
    expect(evidence.map((e) => e.id).filter((id) => !used.has(id))).toEqual([])
    expect([...used].filter((id) => !evidence.some((e) => e.id === id))).toEqual([])
  })
  it('AC-21703.4: 이름과 저장한 날이 같은 보고서가 둘이면 저장한 시각까지 적는다', async () => {
    const head = { clinicId: 'a', month: '2026-11', title: '같은 보고서', ai: false }
    draw({
      reports: [
        { ...head, id: 'r1', audience: 'internal', createdAt: '2026-12-02T01:05:00Z' },
        { ...head, id: 'r2', audience: 'owner', createdAt: '2026-12-02T06:40:00Z' },
        { ...head, id: 'r3', audience: 'owner', createdAt: '2026-12-01T06:40:00Z' },
      ],
    })
    await paper()
    const lines = within(screen.getByRole('region', { name: '저장한 보고서' })).getAllByRole('listitem').map((li) => li.querySelectorAll('p')[1]!.textContent)
    expect(lines).toEqual(['12월 2일 10:05 저장', '12월 2일 15:40 저장', '12월 1일 저장'])
  })
  it('AC-13219.3: [저장했어요]는 저장한 그 달에만 보이고, 고치던 글은 다른 화면에 다녀와도 남는다', async () => {
    const saveReport = vi.fn(async (draft: Saved): Promise<SavedReport> => ({ ...draft, id: 'r9', createdAt: '2026-12-13T01:00:00Z' }))
    const Pages = () => {
      const [on, setOn] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOn((v) => !v)}>
            옮기기
          </button>
          {on ? <ReportScreen today={TODAY} /> : null}
        </>
      )
    }
    render(
      <ConsultingProvider today={TODAY} store={fakeStore({ clinics: CLINICS, today: TODAY, series, over: { saveReport } })}>
        <Pages />
      </ConsultingProvider>,
    )
    await paper()
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    fireEvent.change(screen.getByLabelText('핵심 요약 1번째 글'), { target: { value: '부장이 고친 글이에요' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    expect(await screen.findByText('저장했어요')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('보고서 달'), { target: { value: '2026-10' } })
    expect(screen.queryByText('저장했어요')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '옮기기' }))
    fireEvent.click(screen.getByRole('button', { name: '옮기기' }))
    expect((await paper()).textContent).toContain('부장이 고친 글이에요')
  })
  it('AC-13219.1, AC-13209.2: 적어 둔 과제를 아직 못 읽었으면 과제가 없다고 저장하지 않게 막고 알린다', async () => {
    draw({}, { notes: () => new Promise<ConsultNotes>(() => undefined) })
    await paper()
    expect(screen.getByText(/적어 둔 과제를 불러오는 중/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '저장' })).toHaveProperty('disabled', true)
  })
  it('AC-13219.3: 저장한 날은 한국 날짜다(아침에 저장해도 전날로 보이지 않는다)', async () => {
    draw({ reports: [{ id: 'r1', clinicId: 'a', month: '2026-11', audience: 'owner', title: '저장한 것', ai: false, createdAt: '2026-12-12T23:30:00Z' }] })
    expect((await screen.findByText(/저장한 것/)).parentElement!.textContent).toContain('12월 13일 저장')
  })
  it('AC-13219.3, AC-21703.4: 저장한 보고서(전에 원장님용으로 저장한 것도)는 그때 숫자 그대로 다시 열리고 지울 수 있다', async () => {
    const old: ReportBody = { ...buildReport({ input: { clinic: CLINICS[0]!, series: series('a', '2025-10-01'), facts: null, months: [], info: null, costs: [], today: TODAY }, others: [], tasks: [], month: '2026-09', audience: 'owner' }), title: '그때 보고서' }
    const head = { id: 'r1', clinicId: 'a', month: '2026-09', audience: 'owner' as const, title: '그때 보고서', ai: false, createdAt: '2026-10-02T01:00:00Z' }
    const deleteReport = vi.fn(async () => {})
    const report = vi.fn(async () => ({ ...head, body: { ...old, sections: [{ id: 'summary', kind: 'summary' as const, title: '핵심 요약', items: [{ id: 'x', text: '그때 적은 글', refs: [] }] }] } }))
    draw({ reports: [head, { ...head, id: 'r2', clinicId: 'b', title: '남의 보고서' }] }, { report, deleteReport })
    await paper()
    const saved = screen.getByRole('region', { name: '저장한 보고서' })
    expect(saved.textContent).not.toContain('남의 보고서')
    fireEvent.click(within(saved).getByRole('button', { name: /그때 보고서 열기/ }))
    expect(await screen.findByText('그때 적은 글')).toBeTruthy()
    expect(report).toHaveBeenCalledWith('r1')
    fireEvent.click(screen.getByRole('button', { name: '새로 만든 것 보기' }))
    expect(screen.queryByText('그때 적은 글')).toBeNull()
    fireEvent.click(within(saved).getByRole('button', { name: /그때 보고서 지우기/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '지우기' }))
    await waitFor(() => expect(deleteReport).toHaveBeenCalledWith('r1'))
  })
  it('AC-13219.4: [PDF로 저장]은 보고서만 담은 A4 인쇄 창을 열고, 줄과 그림이 쪽 사이에서 잘리지 않게 표시한다', async () => {
    let seen = ''
    vi.stubGlobal('print', vi.fn(() => (seen = `${document.title}|${document.body.className}`)))
    draw()
    const doc = await paper()
    expect(doc.closest('[data-board-preview]')).toBeTruthy()
    expect(doc.querySelectorAll('[data-board-card]').length).toBeGreaterThan(8)
    expect(doc.querySelector('.break-after-page')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    fireEvent.click(screen.getByRole('button', { name: 'PDF로 저장' }))
    await waitFor(() => expect(seen).toContain('board-print'))
    expect(seen).toContain('가나정형외과 2026년 11월 경영 보고서')
    expect(screen.queryByLabelText('핵심 요약 1번째 글')).toBeNull()
  })
})

describe('AI로 다듬기', () => {
  type Reply = { status?: number; body?: unknown }
  /** 답을 시험이 정한 때에 주는 가짜 경로 */
  const server = () => {
    const waiting: ((reply: Reply) => void)[] = []
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => waiting.push(({ status = 200, body }) => done(new Response(JSON.stringify(body), { status }))))))
    return { sent: () => vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)) as unknown), give: async (reply: Reply) => act(async () => waiting.shift()!(reply)) }
  }
  const button = () => screen.getByRole('button', { name: /^(AI로 다듬기|다듬는 중이에요)$/ })
  const ANSWER = { items: [{ id: 'sum:revenue', text: '11월 매출을 살펴봤어요' }, { id: 'sum:perDay', text: '문 연 날로 나눠도 흐름이 같아요' }, { id: 'no:line', text: '모르는 줄이에요' }], questions: ['진료 시간이 달라졌나요?'] }

  it('AC-13220.1: 의원 · 달 · 종류만 보내고, 도는 동안 다시 눌러도 한 번만 부른다', async () => {
    const { sent, give } = server()
    draw()
    await paper()
    expect(screen.getByText(/의원 이름 · 원장님 이름 · 적은 메모는 보내지 않아요/)).toBeTruthy()
    fireEvent.click(button())
    expect(button().getAttribute('aria-busy')).toBe('true')
    fireEvent.click(button())
    expect(sent()).toEqual([{ hospitalId: 'a', month: '2026-11', audience: 'internal' }])
    await give({ body: ANSWER })
    expect(button().getAttribute('aria-busy')).toBeNull()
  })
  it('AC-13220.3: 글만 바뀌고 저장하면 AI 표시가 남으며, [처음 글로]로 되돌린다', async () => {
    const { give } = server()
    const saveReport = vi.fn(async (draft: Saved): Promise<SavedReport> => ({ ...draft, id: 'r9', createdAt: '2026-12-13T01:00:00Z' }))
    draw({}, { saveReport })
    const doc = await paper()
    const before = within(doc).getByRole('table').textContent
    fireEvent.click(button())
    await give({ body: ANSWER })
    expect(doc.textContent).toContain('11월 매출을 살펴봤어요')
    expect(doc.textContent).not.toContain('모르는 줄')
    expect(within(doc).getByRole('table').textContent).toBe(before)
    expect(screen.getByText(/2줄을 다듬었어요/)).toBeTruthy()
    expect(screen.getByRole('region', { name: '여쭤볼 만한 것' }).textContent).toContain('진료 시간이 달라졌나요?')
    expect(doc.textContent).not.toContain('진료 시간이 달라졌나요?')
    expect(saveReport).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(saveReport).toHaveBeenCalledTimes(1))
    expect(saveReport.mock.calls[0]![0]).toMatchObject({ ai: true, body: { ai: true } })
    fireEvent.click(screen.getByRole('button', { name: '처음 글로' }))
    expect(doc.textContent).not.toContain('11월 매출을 살펴봤어요')
    expect(screen.queryByText(/다듬었어요/)).toBeNull()
  })
  it('AC-13220.3: 사람이 고친 글은 기다리는 동안 고친 것까지 덮지 않는다', async () => {
    const { give } = server()
    draw()
    const doc = await paper()
    fireEvent.click(button())
    fireEvent.click(screen.getByRole('button', { name: '글 고치기' }))
    fireEvent.change(screen.getByLabelText('핵심 요약 1번째 글'), { target: { value: '내가 고친 첫 줄이에요' } })
    await give({ body: ANSWER })
    fireEvent.click(screen.getByRole('button', { name: '다 고쳤어요' }))
    expect(doc.textContent).toContain('내가 고친 첫 줄이에요')
    expect(doc.textContent).toContain('문 연 날로 나눠도 흐름이 같아요')
    expect(screen.getByText(/직접 고친 1줄은 그대로 뒀어요/)).toBeTruthy()
  })
  it('AC-13220.1: 기다리는 동안 달을 바꿔도 물어본 달의 보고서에만 끼운다', async () => {
    const { give } = server()
    draw()
    await paper()
    fireEvent.click(button())
    fireEvent.change(screen.getByLabelText('보고서 달'), { target: { value: '2026-10' } })
    await give({ body: ANSWER })
    expect((await paper()).textContent).not.toContain('11월 매출을 살펴봤어요')
    expect(screen.queryByText(/다듬었어요/)).toBeNull()
    fireEvent.change(screen.getByLabelText('보고서 달'), { target: { value: '2026-11' } })
    expect((await paper()).textContent).toContain('11월 매출을 살펴봤어요')
  })
  it('AC-13220.4: 실패하면 번호 카드와 다음에 할 일이 나오고 보고서는 그대로 저장할 수 있다', async () => {
    const { give } = server()
    const saveReport = vi.fn(async (draft: Saved): Promise<SavedReport> => ({ ...draft, id: 'r9', createdAt: '2026-12-13T01:00:00Z' }))
    draw({}, { saveReport })
    const doc = await paper()
    const before = doc.textContent
    fireEvent.click(button())
    await give({ status: 502, body: { code: 'E-AI-FAILED' } })
    expect(screen.getByRole('alert').textContent).toContain('E-CONSULT-AI')
    expect(screen.getByText(/보고서는 그대로라/).textContent).toContain('[AI로 다듬기]')
    expect(doc.textContent).toBe(before)
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(saveReport).toHaveBeenCalledTimes(1))
    expect(saveReport.mock.calls[0]![0].ai).toBe(false)
    fireEvent.click(button())
    expect(screen.queryByRole('alert')).toBeNull()
    await give({ body: ANSWER })
    expect(doc.textContent).toContain('11월 매출을 살펴봤어요')
  })
  it('AC-13220.3: 답은 글자로만 그린다', async () => {
    const { give } = server()
    draw()
    const doc = await paper()
    fireEvent.click(button())
    await give({ body: { items: [{ id: 'sum:revenue', text: '11월 &lt;b&gt;매출&lt;/b&gt;이에요' }], questions: [] } })
    expect(doc.querySelector('b')).toBeNull()
  })
})
