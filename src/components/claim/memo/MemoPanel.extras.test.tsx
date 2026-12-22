// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MADE_NOTE_HELPER } from '@/lib/bridge/versions'
import type { ClaimView, MemoScreenView, MemoTableRow, NoteCode, PrecheckFromScreen, PrecheckToScreen, TargetRow, VisitExtra } from '@/types/precheck'
import { claimChannel } from '../claimLoad'
import { ClaimScreen } from '../ClaimScreen'

// 메모 칸의 특정내역 · 상병(specs/dx-input TASK-5): 처방별 특정내역 칸 → Worker에 목록 넘기기 → 환자 칸 → [비트에 입력] 옆 수. 가짜 Worker · 가짜 저장소다. 이름 · 글은 지어낸 것이다

const server = vi.hoisted(() => ({ codes: [] as { code: string; name: string }[], hidden: [] as string[] }))
vi.mock('@/lib/storage/claimNoteCodes', () => ({
  readClaimNoteCodes: async () => server.codes,
  saveClaimNoteCodes: async (_sb: unknown, change: (now: readonly NoteCode[]) => readonly NoteCode[]) => (server.codes = [...change(server.codes)]),
}))
vi.mock('@/lib/storage/claimRuleHide', () => ({ readHiddenRules: async () => server.hidden, saveHiddenRules: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
    from(table: string) {
      const answer = () => ({ data: ['claim_day_counts', 'rule_changes', 'rule_change_marks', 'claim_rule_settings'].includes(table) ? [] : null, error: null, status: 200 })
      const query = { gte: () => query, lte: () => query, eq: () => query, order: () => query, limit: () => query, maybeSingle: async () => answer(), then: (ok: (value: unknown) => unknown, no: (why: unknown) => unknown) => Promise.resolve(answer()).then(ok, no) }
      return { select: () => query }
    },
  }),
}))
beforeEach(() => Object.assign(server, { codes: [{ code: '도수', name: '도수치료' }], hidden: ['DX-09'] }))
afterEach(cleanup)

const PERIOD = { from: '2026-10-28', to: '2026-10-29' }
const EXTRA: VisitExtra = { medicaid: false, notes: [{ code: '도수', name: '도수치료', text: '' }], picks: [{ code: 'M5456', name: '요통', n: 4, on: false }] }
const row = (key: string, over: Partial<TargetRow> = {}): TargetRow => ({
  key, date: '2026-10-28', text: `우리 메모 ${key}`, hasMemo: true, unfinished: false, compare: '비트에 없음', chart: `9${key}`, name: `가상환자${key}`, rx: [], rxNames: [], warned: false,
  sameDay: 1, foundByPc: false, chip: '새 메모', done: false, chartLines: [], rxRows: [], extra: EXTRA, ...over,
})
const tableRow = (key: string): MemoTableRow => ({ key, date: '2026-10-28', text: `우리 메모 ${key}`, hasMemo: true, unfinished: false, compare: '비트에 없음', chart: `9${key}`, name: `가상환자${key}`, rxNames: [], edited: false, missing: [], done: false, unsaved: false, afterEntry: false })
const memoView = (over: Partial<MemoScreenView> = {}, targets: Partial<MemoScreenView['targets']> = {}): MemoScreenView => ({
  period: PERIOD, memoBlocked: null, noAsk: false,
  targets: { problem: null, range: PERIOD, code: null, batch: [row('a')], left: [], chips: [], typedOverChip: false, replacing: 0, extras: { notes: 0, dx: 0, only: [] }, ...targets },
  table: [tableRow('a')], stuck: null, bit: { has: true, count: 1, period: PERIOD }, noteSuggest: [], ...over,
})
const VIEW: ClaimView = {
  period: PERIOD, hasDx: true, enabledRules: 1, memoBlocked: null, totals: { checked: 1, hi: 0, mid: 0, lo: 0, patients: 0, historySkips: 0 }, groups: [],
  visits: [{ key: 'a', chart: '9a', date: '2026-10-28', name: '가상환자a', findings: [], skippedNoHistory: 0, skippedNoDx: 0, checked: 1, memo: null, rx: [], dxNow: [], dx: { visitKey: 'a', missingDx: false, needsCheck: false, issues: [], recommendations: [] } }],
}

type Listener = (event: Event) => void
function fakeWorker(view: () => MemoScreenView) {
  const listeners = new Set<Listener>()
  const posted: PrecheckFromScreen[] = []
  const emit = (data: PrecheckToScreen) => listeners.forEach((fn) => fn({ data } as unknown as Event))
  const reply = (m: PrecheckFromScreen): PrecheckToScreen | null => {
    if (m.type === 'month') return { type: 'month', id: m.id, load: m.load, ok: true, visits: 1, months: ['2026-10'] }
    if (m.type === 'loadPart') return { type: 'loadPart', part: m.part, id: m.id, load: m.load, ok: true } as PrecheckToScreen
    if (m.type === 'check') return { type: 'check', check: m.check, load: m.load, ok: true, view: VIEW, usedCopy: null }
    if (m.type === 'memoView') return { type: 'memoView', ask: m.ask, ok: true, view: view() }
    if (m.type === 'notePreview') return { type: 'notePreview', ask: m.ask, who: 'this', text: '경추부 통증으로 도수치료 시행함.' }
    if (m.type === 'buildInputBatch') return { type: 'inputStart', run: m.run, ok: true, count: 1, askPc: true }
    return null
  }
  return {
    posted,
    emit,
    of: <T extends PrecheckFromScreen['type']>(type: T) => posted.filter((m) => m.type === type) as Extract<PrecheckFromScreen, { type: T }>[],
    postMessage(message: unknown) {
      posted.push(message as PrecheckFromScreen)
      const answer = reply(message as PrecheckFromScreen)
      if (answer) queueMicrotask(() => emit(answer))
    },
    addEventListener: (type: string, fn: Listener) => void (type === 'message' && listeners.add(fn)),
  }
}
async function toMemo(view: () => MemoScreenView = () => memoView(), helperVersion: string = MADE_NOTE_HELPER) {
  const worker = fakeWorker(view)
  let id = 0
  const stream = vi.fn((cmd: string) => Promise.resolve({ id: `${cmd}-${++id}`, count: 1 }))
  const call = vi.fn((cmd: string) =>
    Promise.resolve(cmd === 'bit.check' ? { steps: [], registered: true, institutionCode: '12345678' } : { days: [{ date: '2026-10-28', visits: 1, memoInBit: 0 }] }),
  )
  render(<ClaimScreen channel={claimChannel(worker)} call={call as never} stream={stream as never} onProgress={(() => () => {}) as never} helperVersion={helperVersion} />)
  await userEvent.click(await screen.findByRole('button', { name: '자료 불러오기' }))
  await userEvent.click(await screen.findByRole('button', { name: '다음: 메모 확인' }))
  await screen.findByRole('region', { name: '고른 환자 메모' })
  return worker
}
const detail = () => within(screen.getByRole('region', { name: '고른 환자 메모' }))
const inputButton = (n: number) => screen.getByRole('button', { name: `비트에 입력 (${n}명)` }) as HTMLButtonElement
/** Worker에 마지막으로 넘긴 목록 */
const told = (worker: ReturnType<typeof fakeWorker>) => worker.of('noteCodes').at(-1)

describe('REQ-18501 목록을 Worker에 넘기기', () => {
  it('AC-18501.5: 메모를 묻기 전에 처방코드 목록과 안 보는 규칙을 넘기고, 더한 뒤 다시 점검 없이 다시 묻는다', async () => {
    const worker = await toMemo()
    await waitFor(() => expect(told(worker)).toEqual({ type: 'noteCodes', on: true, codes: [{ code: '도수', name: '도수치료' }], hide: ['DX-09'] }))
    const order = worker.posted.map((m) => m.type)
    expect(order.indexOf('noteCodes')).toBeLessThan(order.indexOf('memoView'))
    const [checks, asks] = [worker.of('check').length, worker.of('memoView').length]

    const panel = within(screen.getByRole('region', { name: '처방별 특정내역' }))
    await userEvent.click(panel.getByRole('button', { name: '보기 · 고치기' }))
    await userEvent.click(panel.getByRole('button', { name: '처방 더하기' }))
    fireEvent.change(panel.getByRole('textbox', { name: '처방코드' }), { target: { value: 'eb422' } })
    await userEvent.click(panel.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(told(worker)?.codes).toEqual([{ code: '도수', name: '도수치료' }, { code: 'eb422', name: '' }]))
    await waitFor(() => expect(worker.of('memoView').length).toBeGreaterThan(asks))
    expect(worker.of('check')).toHaveLength(checks)
    expect(worker.posted.map((m) => m.type).lastIndexOf('noteCodes')).toBeLessThan(worker.posted.map((m) => m.type).lastIndexOf('memoView'))
  })

  it('AC-18501.4: Worker가 준 비트 특정내역 처방을 보이고 [추가]로 더한다', async () => {
    const worker = await toMemo(() => memoView({ noteSuggest: [{ code: 'MM052', name: '가상 시술', count: 7 }] }))
    const panel = within(screen.getByRole('region', { name: '처방별 특정내역' }))
    await userEvent.click(panel.getByRole('button', { name: '보기 · 고치기' }))
    await userEvent.click(panel.getByRole('button', { name: 'MM052 추가' }))
    await waitFor(() => expect(told(worker)?.codes).toContainEqual({ code: 'MM052', name: '가상 시술' }))
  })
})

describe('REQ-18502 ~ REQ-18504 환자 칸', () => {
  it('AC-18502.1 · AC-18502.2 · AC-18503.1: 우리 메모 아래에 두 칸이 나오고, 쓴 글과 고른 상병을 Worker로만 보낸 뒤 메모를 다시 묻는다', async () => {
    const worker = await toMemo()
    const box = detail().getByRole('textbox', { name: '도수 특정내역 메모' })
    const memo = detail().getByRole('group', { name: '우리 메모' })
    expect(memo.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const asks = worker.of('memoView').length
    fireEvent.change(box, { target: { value: '가상 특정내역' } })
    fireEvent.blur(box)
    expect(worker.of('noteEdit')).toEqual([{ type: 'noteEdit', visitKey: 'a', code: '도수', text: '가상 특정내역' }])
    // 도우미에 다시 붙은 바로 뒤에는 Worker가 이 기능을 꺼 둔다: 쓴 글을 버리지 않게 목록을 먼저 넘긴다
    expect(worker.posted.at(worker.posted.findIndex((m) => m.type === 'noteEdit') - 1)?.type).toBe('noteCodes')
    await userEvent.click(detail().getByRole('checkbox', { name: /^M5456/ }))
    expect(worker.of('dxPick')).toEqual([{ type: 'dxPick', visitKey: 'a', code: 'M5456', on: true }])
    await waitFor(() => expect(worker.of('memoView').length).toBeGreaterThan(asks))
  })

  it('AC-18503.5: 위쪽 [상병 · 특정내역]을 누르면 가려진 칸으로 간다. 추천이 없는 환자에게도 칸과 단추가 있다', async () => {
    await toMemo(() => memoView({}, { batch: [row('a', { extra: { medicaid: false, notes: [], picks: [] } })] }))
    const box = detail().getByRole('group', { name: '넣을 상병' })
    const moved: Element[] = []
    const before = Element.prototype.scrollIntoView
    // 낮은 화면: 칸이 제 안에서 밀린다
    const tall = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900)
    Element.prototype.scrollIntoView = function (this: Element) {
      moved.push(this)
    }
    await userEvent.click(detail().getByRole('button', { name: '상병 · 특정내역' }))
    Element.prototype.scrollIntoView = before
    tall.mockRestore()
    // 화면을 내리지 않고 눌러도 칸이 화면 안으로 들어온다
    expect(moved.some((el) => el.contains(box))).toBe(true)
    // 바로 코드를 칠 수 있다: 초점이 칸 밖이면 C가 [복사(완료)]를 누른다
    expect(document.activeElement).toBe(within(box).getByRole('textbox', { name: '상병 코드' }))
  })

  it('AC-18504.1: 보호환자도 정한 처방이 있으면 특정내역 메모 칸과 [상병 · 특정내역]이 있고, 누르면 글 칸에 초점이 간다', async () => {
    await toMemo(() => memoView({}, { batch: [row('a', { extra: { medicaid: true, notes: EXTRA.notes, picks: [] } })] }))
    expect(detail().queryByRole('group', { name: '넣을 상병' })).toBeNull()
    await userEvent.click(detail().getByRole('button', { name: '상병 · 특정내역' }))
    expect(document.activeElement).toBe(within(detail().getByRole('group', { name: '특정내역 메모' })).getByRole('textbox'))
  })

  it('AC-18504.1: 보호환자에게 정한 처방이 없으면 한 줄만 있고 단추가 없다', async () => {
    await toMemo(() => memoView({}, { batch: [row('a', { extra: { medicaid: true, notes: [], picks: [] } })] }))
    expect(detail().getByText('보호환자라 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.')).toBeTruthy()
    expect(detail().queryByRole('group', { name: '넣을 상병' })).toBeNull()
    expect(detail().queryByRole('button', { name: '상병 · 특정내역' })).toBeNull()
  })

  it('AC-18504.2: 도우미가 0.31.2보다 낮으면 Worker를 켜지 않고 두 칸이 없으며 메모 입력은 그대로다', async () => {
    const worker = await toMemo(() => memoView({ noteSuggest: undefined }, { batch: [row('a', { extra: undefined })], extras: undefined }), '0.30.0')
    expect(worker.of('noteCodes')).toEqual([])
    expect(detail().queryByRole('group', { name: '특정내역 메모' })).toBeNull()
    expect(detail().queryByRole('group', { name: '넣을 상병' })).toBeNull()
    expect(inputButton(1).disabled).toBe(false)
    expect(screen.getByRole('region', { name: '입력 도구' }).textContent).not.toContain('특정내역')
  })
})

describe('REQ-18505 [비트에 입력]', () => {
  it("AC-18505.3: 특정내역 · 상병만 넣는 사람도 세고 '특정내역 N명 · 상병 N명'을 함께 보이며, 메모 넣을 사람이 없어도 누를 수 있다", async () => {
    const worker = await toMemo(() => memoView({}, { batch: [], left: [{ reason: 'nomemo', rows: [row('a', { text: '', hasMemo: false, chip: null }), row('b', { text: '', hasMemo: false, chip: null })] }], extras: { notes: 2, dx: 1, only: ['a', 'b'] } }))
    expect(screen.getByRole('region', { name: '입력 도구' }).textContent).toContain('특정내역 2명 · 상병 1명')
    expect(inputButton(2).getAttribute('aria-disabled')).toBeNull()
    await userEvent.click(inputButton(2))
    await waitFor(() => expect(worker.of('buildInputBatch')).toHaveLength(1))
  })

  it('AC-18505.3: 메모 넣을 사람과 합쳐 세고, 넣을 특정내역 · 상병이 없으면 그 글이 없다', async () => {
    await toMemo(() => memoView({}, { extras: { notes: 1, dx: 0, only: ['z'] } }))
    expect(inputButton(2)).toBeTruthy()
    expect(screen.getByRole('region', { name: '입력 도구' }).textContent).toContain('특정내역 1명 · 상병 0명')
    cleanup()
    await toMemo()
    expect(inputButton(1)).toBeTruthy()
    expect(screen.getByRole('region', { name: '입력 도구' }).textContent).not.toContain('특정내역')
  })

  it('AC-18505.3: 확인 표시가 남은 사람에게 특정내역 · 상병만 넣으면 물음 창이 그 수를 알리고, 단추 글도 메모만 빼는 것으로 바뀐다', async () => {
    const marked = [row('b', { unfinished: true }), row('c', { unfinished: true })]
    const left = [{ reason: 'mark' as const, rows: marked }]
    const worker = await toMemo(() => memoView({}, { left, extras: { notes: 1, dx: 0, only: ['b'] } }))
    await userEvent.click(inputButton(2))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('이 가운데 1명에게는 특정내역 · 상병만 넣어요.')).toBeTruthy()
    expect(worker.of('buildInputBatch')).toHaveLength(0)
    expect(dialog.getByRole('button', { name: '메모는 빼고 2명 입력' })).toBeTruthy()
  })

  it('AC-18509.3: 결과 창에 사람마다 특정내역 · 상병 결과가 보인다', async () => {
    const worker = await toMemo()
    await userEvent.click(inputButton(1))
    await waitFor(() => expect(worker.of('buildInputBatch')).toHaveLength(1))
    const done = { key: 'a', date: '2026-10-28', month: '2026-10', name: '가상환자a', chart: '9a', result: '완료', reason: '', retry: false, extras: [{ kind: 'note' as const, code: '도수', state: 'done' as const }] }
    await act(async () =>
      worker.emit({ type: 'inputDone', run: worker.of('buildInputBatch')[0].run, ok: true, result: { status: 'finished', code: null, reason: null, fields: [], done: [done], check: [], skipped: [], uncounted: 0, retry: 0, entered: 1, left: 0, firstNoAsk: null } }),
    )
    expect(await screen.findByText('특정내역 도수 넣음')).toBeTruthy()
  })
})

describe('REQ-18511 특정내역 문구', () => {
  const MADE = '경추부 통증으로 도수치료 시행함.'
  const TPL = '{한글부위} 통증으로 {처방명} 시행함.'
  const withNote = (over: Partial<VisitExtra['notes'][number]>) => () => memoView({}, { batch: [row('a', { extra: { ...EXTRA, notes: [{ code: '도수', name: '도수치료', text: '', made: MADE, ...over }] } })] })

  it('AC-18511.5: 도우미가 0.31.5보다 낮으면 문구를 Worker에 주지 않는다(글을 만들지 않음). 칸은 그대로 있다', async () => {
    const worker = await toMemo()
    const panel = within(screen.getByRole('region', { name: '처방별 특정내역' }))
    await userEvent.click(panel.getByRole('button', { name: '보기 · 고치기' }))
    expect(panel.queryByText(/문구로 글이 만들어져요/)).toBeNull()
    cleanup()
    const old = await toMemo(undefined, '0.31.4')
    const put = async (w: typeof worker) => {
      const region = within(screen.getByRole('region', { name: '처방별 특정내역' }))
      await userEvent.click(region.getByRole('button', { name: '보기 · 고치기' }))
      expect(region.getByText(/도우미가 새 판\(0\.31\.5\)으로 바뀌면 문구로 글이 만들어져요/)).toBeTruthy()
      await userEvent.click(region.getByRole('button', { name: '도수 고치기' }))
      fireEvent.change(region.getByRole('textbox', { name: '문구' }), { target: { value: TPL } })
      await userEvent.click(region.getByRole('button', { name: '저장' }))
      await waitFor(() => expect(region.queryByRole('textbox', { name: '문구' })).toBeNull())
      return told(w)?.codes
    }
    expect(await put(old)).toEqual([{ code: '도수', name: '도수치료' }])
    expect(detail().getByRole('group', { name: '특정내역 메모' })).toBeTruthy()
  })

  it('AC-18511.4: [문구로 다시 만들기]는 Worker로만 가고 메모를 다시 묻는다', async () => {
    const worker = await toMemo(withNote({ text: '고친 글' }))
    const asks = worker.of('memoView').length
    await userEvent.click(detail().getByRole('button', { name: '도수 문구로 다시 만들기' }))
    expect(worker.of('noteRemake')).toEqual([{ type: 'noteRemake', visitKey: 'a', code: '도수' }])
    expect(worker.posted.at(worker.posted.findIndex((m) => m.type === 'noteRemake') - 1)?.type).toBe('noteCodes')
    await waitFor(() => expect(worker.of('memoView').length).toBeGreaterThan(asks))
  })

  it('AC-18511.1 AC-18511.6: 문구를 적으면 고른 환자로 채운 글을 Worker에 묻고, 저장하면 목록에 실려 간다', async () => {
    const worker = await toMemo()
    const panel = within(screen.getByRole('region', { name: '처방별 특정내역' }))
    await userEvent.click(panel.getByRole('button', { name: '보기 · 고치기' }))
    await userEvent.click(panel.getByRole('button', { name: '도수 고치기' }))
    fireEvent.change(panel.getByRole('textbox', { name: '문구' }), { target: { value: TPL } })
    expect(await panel.findByText(MADE)).toBeTruthy()
    expect(worker.of('notePreview')).toEqual([{ type: 'notePreview', ask: expect.any(Number), visitKey: 'a', code: '도수', name: '도수치료', tpl: TPL }])
    await userEvent.click(panel.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(told(worker)?.codes).toEqual([{ code: '도수', name: '도수치료', tpl: TPL }]))
  })
})
