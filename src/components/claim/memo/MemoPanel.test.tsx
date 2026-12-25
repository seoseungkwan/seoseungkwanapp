// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { BridgeError } from '@/lib/bridge/protocol'
import { errorInfo } from '@/lib/errors'
import { neutralPhrases } from '@/lib/precheck/memo'
import type { ErrorCode } from '@/types/errors'
import type { ClaimView, ClaimVisitView, InputResultView, MemoScreenView, MemoTableRow, PrecheckFromScreen, PrecheckToScreen, StuckView, TargetRow } from '@/types/precheck'
import { claimChannel } from '../claimLoad'
import { ClaimScreen } from '../ClaimScreen'
import { MemoPanel } from './MemoPanel'

// 메모 칸(REQ-018, memo-split 두 칸 보기). 가짜 통로·가짜 Worker·가짜 클립보드로 청구 화면을 처음부터 지나 메모 확인까지 간다. 이름·번호·글은 지어낸 것이다. 실제 Worker·확장·도우미·브라우저는 없다

const db = vi.hoisted(() => ({ hospital: null as unknown, failSettings: false, reads: 0, gate: null as Promise<void> | null }))
/** 메모 보기를 번호로 거절한다(Worker의 ok:false) */
type ScreenPhoneHost = NonNullable<Parameters<typeof ClaimScreen>[0]['always']>
const memoAnswer = { fail: null as ErrorCode | null, /** 다음 입력 시작을 이 번호로 거절한다(차례로 하나씩) */ refuse: [] as string[] }

/** 학습 저장 함수(claim-learn TASK-5)는 가짜다: 부른 값만 본다. 그 밖의 설정 읽기·쓰기는 진짜 함수가 아래 가짜 supabase를 쓴다 */
const learnStore = vi.hoisted(() => ({ saveLearned: vi.fn(), revertLearned: vi.fn(), saveLearnEdit: vi.fn(), undoLearnEdit: vi.fn(), noteLearnDone: vi.fn(), dropLearnWaits: vi.fn(), saveDrugChoice: vi.fn(), applyStyleChange: vi.fn(), addLearnKinds: vi.fn() }))
vi.mock('@/lib/storage/claimSettings', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/claimSettings')>()), ...learnStore }))

/** 컴퓨터끼리 맞추기(specs/claim-share)는 가짜다: 언제 부르는지와 알린 뒤의 화면만 본다. 차례는 share/lane.test.ts가 본다 */
const lane = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  const made = {
    log: [] as string[],
    editing: null as null | (() => string | null),
    state: { failed: false, version: 0 },
    sync: null as null | (() => Promise<void>),
    say(next: { failed: boolean; version: number }) {
      made.state = next
      for (const fn of listeners) fn()
    },
    share: {
      sync: (visible: { from: string }) => {
        made.log.push(`sync ${visible.from}`)
        return made.sync?.() ?? Promise.resolve()
      },
      poll: (visible: { from: string }) => void made.log.push(`poll ${visible.from}`),
      hold: (fn: () => string | null) => {
        made.editing = fn
        return () => void (made.editing = null)
      },
      subscribe: (fn: () => void) => {
        listeners.add(fn)
        return () => void listeners.delete(fn)
      },
      snapshot: () => made.state,
    },
  }
  return made
})
vi.mock('../share/lane', () => ({ shareDeps: () => ({}), claimShare: () => lane.share }))

vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
    from(table: string) {
      if (table === 'claim_hospital_settings') db.reads += 1
      const answer = () => {
        if (table === 'claim_day_counts') return { data: [], error: null, status: 200 }
        if (db.failSettings) return { data: null, error: { message: 'x' } }
        // 바뀐 규칙 판(specs/rule-auto AC-7813.1): 이 시험에서는 늘 없다
        if (table === 'rule_changes' || table === 'rule_change_marks') return { data: [], error: null }
        return table === 'claim_rule_settings' ? { data: [], error: null } : { data: db.hospital, error: null }
      }
      const read = () => (db.gate && table !== 'claim_day_counts' ? db.gate.then(answer) : Promise.resolve(answer()))
      const query = { gte: () => query, lte: () => query, eq: () => query, order: () => query, limit: () => query, maybeSingle: read, then: (ok: (value: unknown) => unknown, no: (reason: unknown) => unknown) => read().then(ok, no) }
      return { select: () => query }
    },
  }),
}))

const PERIOD = { from: '2026-10-28', to: '2026-10-29' }
const row = (key: string, over: Partial<TargetRow> = {}): TargetRow => ({ key, date: '2026-10-28', text: `우리 메모 ${key}`, hasMemo: true, unfinished: false, compare: '비트에 없음', chart: `9${key}`, name: `가상환자${key}`, rx: ['LA358'], rxNames: ['가상시술 가'], warned: false, chartLines: [{ kind: 'subj', text: `가상 증상 ${key}` }], rxRows: [{ kind: 'proc', code: 'LA358', name: '가상시술 가', short: '', qty: 1, benefit: true }], sameDay: 1, foundByPc: false, chip: '새 메모', done: false, ...over })
const tableRow = (key: string, over: Partial<MemoTableRow> = {}): MemoTableRow => ({ key, date: '2026-10-28', text: `우리 메모 ${key}`, hasMemo: true, unfinished: false, compare: '비트에 없음', chart: `9${key}`, name: `가상환자${key}`, rxNames: ['가상시술 가'], edited: false, missing: [], done: false, unsaved: false, afterEntry: false, ...over })
const memoView = (over: Partial<MemoScreenView> = {}): MemoScreenView => ({
  period: PERIOD,
  memoBlocked: null,
  noAsk: false,
  targets: { problem: null, range: PERIOD, code: null, batch: [row('a'), row('b')], left: [], chips: [{ code: 'LA358', name: '가상시술 가', count: 2 }], typedOverChip: false, replacing: 0 },
  table: [tableRow('a'), tableRow('b')],
  stuck: null,
  bit: { has: true, count: 2, period: PERIOD },
  ...over,
})
const finding = () => []
const visit = (key: string): ClaimVisitView => ({ key, chart: `9${key}`, date: '2026-10-28', name: `가상환자${key}`, findings: finding(), skippedNoHistory: 0, skippedNoDx: 0, checked: 1, memo: null, rx: ['가상시술 가'], dxNow: [], dx: { visitKey: key, missingDx: false, needsCheck: false, issues: [], recommendations: [] } })
const VIEW: ClaimView = { period: PERIOD, hasDx: true, enabledRules: 1, memoBlocked: null, totals: { checked: 2, hi: 0, mid: 0, lo: 0, patients: 0, historySkips: 0 }, groups: [], visits: [visit('a'), visit('b')] }
const REGISTERED = { steps: [{ name: 'find', ok: true }, { name: 'db', ok: true }, { name: 'registration', ok: true }], registered: true, institutionCode: '12345678' }
const inputResult = (over: Partial<InputResultView> = {}): InputResultView => ({ status: 'finished', code: null, reason: null, fields: [], done: [], check: [], skipped: [], uncounted: 0, retry: 0, entered: 0, left: 0, firstNoAsk: null, ...over })

type ScreenView = (posted: readonly PrecheckFromScreen[]) => MemoScreenView
type Listener = (event: Event) => void
function fakeWorker(screenView: ScreenView, claim: ClaimView = VIEW) {
  const listeners = new Set<Listener>()
  const posted: PrecheckFromScreen[] = []
  const emit = (data: PrecheckToScreen) => {
    for (const fn of listeners) fn({ data } as unknown as Event)
  }
  const reply = (m: PrecheckFromScreen): PrecheckToScreen | null => {
    switch (m.type) {
      case 'month':
        return { type: 'month', id: m.id, load: m.load, ok: true, visits: 2, months: ['2026-10'] }
      case 'loadPart':
        return { type: 'loadPart', part: m.part, id: m.id, load: m.load, ok: true, ...('run' in m ? { run: m.run } : {}) } as PrecheckToScreen
      case 'check':
        return { type: 'check', check: m.check, load: m.load, ok: true, view: claim, usedCopy: null }
      case 'memoView':
        return memoAnswer.fail ? { type: 'memoView', ask: m.ask, ok: false, code: memoAnswer.fail } : { type: 'memoView', ask: m.ask, ok: true, view: screenView(posted) }
      case 'buildInputBatch':
        if (memoAnswer.refuse.length > 0) return { type: 'inputStart', run: m.run, ok: false, code: memoAnswer.refuse.shift()! }
        return { type: 'inputStart', run: m.run, ok: true, count: 2, askPc: !screenView(posted).noAsk || m.what === 'byHand' }
      default:
        return null
    }
  }
  return {
    posted,
    emit,
    of: <T extends PrecheckFromScreen['type']>(type: T) => posted.filter((m) => m.type === type) as Extract<PrecheckFromScreen, { type: T }>[],
    postMessage(message: unknown) {
      const m = message as PrecheckFromScreen
      posted.push(m)
      const answer = reply(m)
      if (answer) queueMicrotask(() => emit(answer))
    },
    addEventListener(type: string, fn: Listener) {
      if (type === 'message') listeners.add(fn)
    },
  }
}

/**
 * 가짜 Worker의 완료·고친 글: 보낸 memoCopied·memoUndone·editMemo를 차례대로 얹는다(AC-3104.1·AC-3104.2·AC-2202.1 흉내).
 * memoCopied는 글이 지금 우리 메모와 같을 때만 완료로 둔다. 묶음·차례는 그대로다(복사로 완료한 사람은 자리를 지킨다, AC-3104.4)
 */
function live(view: MemoScreenView): ScreenView {
  return (posted) => {
    const all = [...view.targets.batch, ...view.targets.left.flatMap((group) => group.rows)]
    const done = new Map(all.map((item) => [item.key, item.done]))
    const text = new Map(all.map((item) => [item.key, item.text]))
    for (const m of posted) {
      if (m.type === 'memoCopied' && text.get(m.visitKey) === m.text) done.set(m.visitKey, true)
      if (m.type === 'memoUndone') done.set(m.visitKey, false)
      if (m.type === 'editMemo' && text.get(m.visitKey) !== m.text) {
        text.set(m.visitKey, m.text)
        done.set(m.visitKey, false)
      }
    }
    const fix = (item: TargetRow): TargetRow => ({ ...item, done: done.get(item.key) ?? false, text: text.get(item.key) ?? item.text })
    return { ...view, targets: { ...view.targets, batch: view.targets.batch.map(fix), left: view.targets.left.map((group) => ({ ...group, rows: group.rows.map(fix) })) } }
  }
}

const progress = { fn: null as null | ((p: { id: string; done: number; total: number }) => void) }

function bridge(over: { memos?: () => Promise<{ id: string; count: number }>; store?: (args: Record<string, unknown>) => Promise<{ id: string; count: number }> } = {}) {
  let next = 0
  const stream = vi.fn((cmd: string, args: unknown) => {
    if (cmd === 'claim.memos' && over.memos) return over.memos()
    if (cmd === 'store.load' && over.store) return over.store(args as Record<string, unknown>)
    return Promise.resolve({ id: `${cmd}-${++next}`, count: 1 })
  })
  const call = vi.fn((cmd: string) => Promise.resolve(cmd === 'bit.check' ? REGISTERED : { days: [{ date: '2026-10-28', visits: 2, memoInBit: 0 }] }))
  const onProgress = vi.fn((fn: (p: { id: string; done: number; total: number }) => void) => {
    progress.fn = fn
    return () => {
      progress.fn = null
    }
  })
  return { stream, call, onProgress }
}
/** 달 칸 store.load가 기관기호가 달라 거절된다(저장이 막힘, AC-018.17) */
const refusedStore = () => bridge({ store: (args) => (args.months ? Promise.reject(new BridgeError('E-BIT-HOSPITAL-MISMATCH')) : Promise.resolve({ id: 'copy', count: 1 })) })
const memoCalls = (link: ReturnType<typeof bridge>) => link.stream.mock.calls.filter(([cmd]) => cmd === 'claim.memos').length

async function toMemo(view: ScreenView | MemoScreenView = memoView(), link = bridge(), claim: ClaimView = VIEW, extra: { share?: 'poll' | 'once'; helperVersion?: string; onWorking?(working: boolean): void; reconnect?(): Promise<boolean>; always?: ScreenPhoneHost } = {}) {
  const worker = fakeWorker(typeof view === 'function' ? view : () => view, claim)
  const channel = claimChannel(worker)
  const made = render(<ClaimScreen channel={channel} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} {...extra} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
  await user.click(await screen.findByRole('button', { name: '다음: 메모 확인' }))
  await screen.findByRole('region', { name: '입력 방식' })
  return { worker, channel, link, user, ...made }
}
/** 점검 결과에서 가상환자b의 [메모 확인에서 고치기]를 눌러 메모 칸으로 온다(AC-3105.6). 메모 칸은 그때마다 새로 그려진다 */
async function fromCheck() {
  const claim: ClaimView = { ...VIEW, visits: [visit('a'), { ...visit('b'), memo: { visitKey: 'b', text: '우리 메모 b', edited: false, missing: [], hasMemo: true, unfinished: false } }] }
  const worker = fakeWorker(() => memoView(), claim)
  const link = bridge()
  render(<ClaimScreen channel={claimChannel(worker)} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
  await user.click(await screen.findByRole('button', { name: '경고 없음 2' }))
  await user.click(screen.getByRole('button', { name: '가상환자b' }))
  expect(screen.getByText('메모 초안')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: '메모 확인에서 고치기' }))
  const box = await screen.findByRole('textbox', { name: '가상환자b 우리 메모 고치기' })
  return { worker, link, user, box }
}
const inputButton = (n = 2) => screen.getByRole('button', { name: `비트에 입력 (${n}명)` }) as HTMLButtonElement
const lastRun = (worker: ReturnType<typeof fakeWorker>) => worker.of('buildInputBatch').at(-1)!.run
const done = async (worker: ReturnType<typeof fakeWorker>, result: InputResultView) => {
  await waitFor(() => expect(worker.of('buildInputBatch').length).toBeGreaterThan(0))
  await act(async () => worker.emit({ type: 'inputDone', run: lastRun(worker), ok: true, result }))
}
const STUCK: StuckView = { people: [{ key: 's1', state: 'known', date: '2026-10-28', month: '2026-10', name: '가상환자쓰다', chart: '9001', rxNames: ['가상시술 가'], reason: null, text: '글', sameDay: 1 }], canContinue: true, canByHand: true, big: true, loadRange: null, note: null }

// 두 칸 보기 찾기
const toolbar = () => screen.getByRole('region', { name: '입력 도구' })
const list = () => screen.getByRole('region', { name: '환자 목록' })
const detail = () => screen.getByRole('region', { name: '고른 환자 메모' })
/** 목록의 사람 줄(이름은 한 글자 끝이라 앞부분이 겹치지 않는다) */
const rowOf = (name: string) => within(list()).getByRole('button', { name: new RegExp(name) })
const personRows = () => within(list()).queryAllByRole('button').filter((button) => button.hasAttribute('aria-current'))
const rowNames = () => personRows().map((button) => button.textContent!.match(/가상환자[a-z]/)![0])
/** 오른쪽 상세 머리의 이름 */
const shown = () => within(detail()).getByRole('heading', { level: 3 }).textContent
const copyButton = () => within(detail()).getByRole('button', { name: /^(C 복사\(완료\)|C 다시 복사|복사 중…)$/ }) as HTMLButtonElement
/** 단추 줄 맨 아래 상태 줄 */
const statusLine = () => copyButton().parentElement!.lastElementChild as HTMLElement
const ourMemo = () => within(detail()).getByRole('group', { name: '우리 메모' }).querySelector('p')?.textContent
/** 오른쪽 상세의 우리 메모 칸 */
const memoBox = () => within(detail()).getByRole('group', { name: '우리 메모' })
/** 우리 메모 칸의 글을 한 번 눌러 그 자리에서 고친다(claim-memo-tune AC-9417.1, [메모 고치기] 단추 대신) */
const openMemo = (user: ReturnType<typeof userEvent.setup>) => user.click(memoBox().querySelector('p') ?? memoBox())
const pressKey = (init: { key: string; code?: string; repeat?: boolean }) => fireEvent.keyDown(document.body, init)
const settle = () => act(async () => {})

/** 가짜 클립보드: 받은 글을 적어 두고 거절하거나(fail) 답을 미룬다(hold). 예비 방법(execCommand)은 늘 안 된다 */
let clipboardSet = false
function fakeClipboard() {
  const clip = { writes: [] as string[], fail: false, hold: false, held: null as null | { ok(): void; no(): void } }
  const writeText = (text: string) => {
    clip.writes.push(text)
    if (clip.hold) {
      return new Promise<void>((resolve, reject) => {
        clip.held = { ok: () => resolve(), no: () => reject(new Error('막힘')) }
      })
    }
    return clip.fail ? Promise.reject(new Error('막힘')) : Promise.resolve()
  }
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  Object.defineProperty(document, 'execCommand', { value: () => false, configurable: true })
  clipboardSet = true
  return clip
}

beforeEach(() => {
  for (const fn of Object.values(learnStore)) fn.mockReset()
  learnStore.saveLearned.mockResolvedValue({ ok: true, phrases: {}, added: ['l0000a001'], before: [] })
  learnStore.revertLearned.mockResolvedValue({ ok: true, phrases: {}, added: [], before: [] })
  learnStore.saveLearnEdit.mockResolvedValue({ ok: true, phrases: {}, waited: 1, learned: [], off: [], undo: { rules: [], added: [], waits: [], waitAdded: ['w0000a001'] } })
  learnStore.undoLearnEdit.mockResolvedValue({ ok: true, phrases: {}, added: [], before: [] })
  learnStore.noteLearnDone.mockResolvedValue('ok')
  learnStore.dropLearnWaits.mockResolvedValue('ok')
  learnStore.saveDrugChoice.mockResolvedValue('ok')
  learnStore.applyStyleChange.mockResolvedValue('ok')
  learnStore.addLearnKinds.mockResolvedValue('ok')
  db.hospital = null
  db.failSettings = false
  db.reads = 0
  db.gate = null
  memoAnswer.fail = null
  memoAnswer.refuse = []
  progress.fn = null
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  if (clipboardSet) {
    Reflect.deleteProperty(navigator, 'clipboard')
    Reflect.deleteProperty(document, 'execCommand')
    clipboardSet = false
  }
})

describe('REQ-3101 두 칸 보기', () => {
  it('AC-3101.1·AC-4802.1: 메모 칸은 위 도구 줄과 그 아래 두 칸(왼쪽 환자 목록 | 오른쪽 고른 환자 메모)이다. 1024px 이상 나란히(왼쪽 272px)·좁으면 위아래이고, 두 칸은 각자 스크롤되며 위 끝을 잴 수 없으면 예전 높이(화면 높이 - 8.5rem)다', async () => {
    await toMemo()
    const bar = toolbar()
    const left = list()
    const right = detail()
    expect(bar.compareDocumentPosition(left) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const split = right.parentElement!
    expect(split.contains(left)).toBe(true)
    const classes = (element: Element) => element.getAttribute('class')!.split(/\s+/)
    expect(classes(split)).toEqual(expect.arrayContaining(['grid', 'lg:grid-cols-[272px_minmax(0,1fr)]', 'lg:grid-rows-[minmax(0,1fr)]', 'lg:h-[max(30rem,calc(100dvh-8.5rem))]']))
    expect(classes(split)).not.toContain('lg:grid-cols-[360px_minmax(0,1fr)]')
    expect(classes(split).filter((name) => /^grid-cols-/.test(name))).toEqual([]) // 1024px 아래는 한 줄에 하나(위아래)
    expect(classes(right)).toEqual(expect.arrayContaining(['min-h-0', 'overflow-y-auto', 'overscroll-contain']))
    expect(classes(left.parentElement!)).toEqual(expect.arrayContaining(['min-h-0', 'max-lg:max-h-[40dvh]']))
    expect(left.querySelector('.overflow-y-auto')).not.toBeNull()
    expect(rowOf('가상환자a').getAttribute('aria-current')).toBe('true')
    expect(shown()).toBe('가상환자a')
    expect(split.style.height).toBe('') // jsdom은 위 끝을 재지 못한다(모두 0): 예전 높이 class가 맡는다
  })

  it('AC-4801.1: 메모 칸 뿌리(도구 줄과 두 칸을 감싼 칸)에 data-wide-page 표시가 하나 있어 앱 틀이 1024px 이상에서 1280 폭 제한을 푼다', async () => {
    await toMemo()
    const marked = document.querySelectorAll('[data-wide-page]')
    expect(marked).toHaveLength(1)
    expect(marked[0]!.contains(toolbar())).toBe(true)
    expect(marked[0]!.contains(list())).toBe(true)
    expect(marked[0]!.contains(detail())).toBe(true)
  })

  it('AC-4803.7: 오른쪽 상세 칸은 1024px 이상 세로 flex(lg:flex lg:flex-col)이고 넘치면 예전처럼 스크롤된다(overflow-y-auto 그대로). 고른 사람 상세가 그 높이를 채운다(lg:flex-1 lg:min-h-0)', async () => {
    await toMemo()
    const classes = (element: Element) => element.getAttribute('class')!.split(/\s+/)
    const right = detail()
    expect(classes(right)).toEqual(expect.arrayContaining(['min-h-0', 'overflow-y-auto', 'overscroll-contain', 'lg:flex', 'lg:flex-col']))
    expect(right.children).toHaveLength(1)
    expect(classes(right.firstElementChild!)).toEqual(expect.arrayContaining(['lg:flex-1', 'lg:min-h-0']))
  })

  describe('AC-3101.1·AC-3101.4 한 화면 높이', () => {
    const own = (name: 'innerWidth' | 'innerHeight') => Object.getOwnPropertyDescriptor(window, name)
    const saved = { innerWidth: own('innerWidth'), innerHeight: own('innerHeight') }
    const setWindow = (width: number, height: number) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height })
    }
    /** 모든 상자의 위 끝을 top으로 잰다(jsdom은 배치를 하지 않는다) */
    const at = { top: 0 }
    beforeEach(() => {
      at.top = 0
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ x: 0, y: at.top, top: at.top, left: 0, right: 1200, bottom: at.top + 400, width: 1200, height: 400, toJSON: () => ({}) }))
      // jsdom에는 matchMedia가 없다: CSS lg(64rem, 브라우저 기본 글자 16px)를 창 너비로 판정한다
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: (query: string) => ({ media: query, matches: query === '(min-width: 64rem)' && window.innerWidth >= 64 * 16 }) })
    })
    afterEach(() => {
      vi.restoreAllMocks()
      Reflect.deleteProperty(window, 'matchMedia')
      delete (Element.prototype as Partial<Element>).scrollIntoView
      for (const name of ['innerWidth', 'innerHeight'] as const) {
        const descriptor = saved[name]
        if (descriptor) Object.defineProperty(window, name, descriptor)
        else Reflect.deleteProperty(window, name)
      }
    })

    it('AC-3101.4·AC-3105.6: 점검 결과의 [메모 확인에서 고치기]로 오면 두 칸 높이를 맞춘 뒤에 고른 줄이 보이게 목록을 움직인다(맞추기 전 높이로만 움직이면 아래쪽 줄이 목록 밖으로 숨는다)', async () => {
      setWindow(1440, 900)
      at.top = 262
      /** scrollIntoView를 부른 줄과 그때 두 칸 높이(style.height) */
      const calls: [Element, string][] = []
      Element.prototype.scrollIntoView = function (this: Element) {
        const split = this.closest('section[aria-label="환자 목록"]')!.parentElement!.parentElement!
        calls.push([this, split.style.height])
      }
      await fromCheck()
      await settle()
      expect(detail().parentElement!.style.height).toBe('622px')
      expect(calls.length).toBeGreaterThan(0)
      expect(calls.at(-1)).toEqual([rowOf('가상환자b'), '622px'])
    })

    it('AC-3101.1: 1440×900 창에서 처음 열면 두 칸 높이는 창 높이 - 두 칸 위 끝 - 16px라 두 칸 아래 끝이 창 안에 들어온다', async () => {
      setWindow(1440, 900)
      at.top = 262
      await toMemo()
      const split = detail().parentElement!
      expect(split.style.height).toBe('622px')
      expect(at.top + parseFloat(split.style.height)).toBeLessThanOrEqual(900 - 16)
    })

    it('AC-3101.1: 창 크기가 바뀌면 다시 맞춘다', async () => {
      setWindow(1440, 900)
      at.top = 262
      await toMemo()
      const split = detail().parentElement!
      setWindow(1440, 1000)
      await act(async () => {
        window.dispatchEvent(new Event('resize'))
      })
      expect(split.style.height).toBe('722px')
    })

    it('AC-3101.1: 1024px보다 좁으면 높이를 정하지 않는다(위아래로 쌓인다)', async () => {
      setWindow(800, 900)
      at.top = 262
      await toMemo()
      expect(detail().parentElement!.style.height).toBe('')
    })
  })

  it('AC-3101.5: 처음에는 [전체]가 눌려 있고, [미완료]·[완료]를 누르면 그 줄만 남는다. 고른 사람이 거기 없으면 맨 위 사람이 골라진다. 수는 고른 조건 안의 사람 수다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), row('b', { done: true })], left: [{ reason: 'done', rows: [row('c', { done: true, compare: '같음', chip: null })] }, { reason: 'nomemo', rows: [row('d', { hasMemo: false, text: '', chip: null })] }] }
    const { user } = await toMemo(view)
    const shows = within(list()).getByRole('group', { name: '완료로 골라 보기' })
    const pressed = () => within(shows).getAllByRole('button').filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent)
    expect(pressed()).toEqual(['전체 4'])
    expect(rowNames()).toEqual(['가상환자a', '가상환자b', '가상환자c', '가상환자d'])
    await user.click(within(shows).getByRole('button', { name: '완료 2' }))
    expect(pressed()).toEqual(['완료 2'])
    expect(rowNames()).toEqual(['가상환자b', '가상환자c'])
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    await user.click(within(shows).getByRole('button', { name: '미완료 2' }))
    expect(rowNames()).toEqual(['가상환자a', '가상환자d'])
    await waitFor(() => expect(shown()).toBe('가상환자a'))
  })

  it('AC-3101.5·AC-3101.8: [미완료]·[완료]를 눌러도 고른 사람이 남은 줄에 있으면 맨 위로 가지 않고 그 사람 그대로다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), row('b', { done: true }), row('c')], left: [{ reason: 'done', rows: [row('d', { done: true, compare: '같음', chip: null })] }] }
    const { user } = await toMemo(view)
    const shows = within(list()).getByRole('group', { name: '완료로 골라 보기' })
    await user.click(rowOf('가상환자d'))
    expect(shown()).toBe('가상환자d')
    await user.click(within(shows).getByRole('button', { name: '완료 2' }))
    expect(rowNames()).toEqual(['가상환자b', '가상환자d'])
    await settle()
    expect(shown()).toBe('가상환자d')
    expect(rowOf('가상환자d').getAttribute('aria-current')).toBe('true')
    expect(rowOf('가상환자b').getAttribute('aria-current')).toBe('false')
    await user.click(within(shows).getByRole('button', { name: '전체 4' }))
    await user.click(rowOf('가상환자c'))
    await user.click(within(shows).getByRole('button', { name: '미완료 2' }))
    expect(rowNames()).toEqual(['가상환자a', '가상환자c'])
    await settle()
    expect(shown()).toBe('가상환자c')
    expect(rowOf('가상환자c').getAttribute('aria-current')).toBe('true')
  })

  it('AC-3101.3·AC-3105.1: [미완료]·[완료]로 걸러도 입력할 사람 줄 번호는 거르기 전 차례 그대로이고 오른쪽 머리의 {i}와 같다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), row('b', { done: true }), row('c')], left: [{ reason: 'done', rows: [row('d', { done: true, compare: '같음', chip: null })] }] }
    const { user } = await toMemo(view)
    const shows = within(list()).getByRole('group', { name: '완료로 골라 보기' })
    const numberOf = (name: string) => rowOf(name).firstElementChild!.textContent
    const head = () => within(detail()).getByText(/^입력할 사람 \d+ \/ \d+$/).textContent
    expect(['가상환자a', '가상환자b', '가상환자c', '가상환자d'].map(numberOf)).toEqual(['1', '2', '3', ''])
    await user.click(within(shows).getByRole('button', { name: '완료 2' }))
    expect(rowNames()).toEqual(['가상환자b', '가상환자d'])
    expect(numberOf('가상환자b')).toBe('2')
    expect(numberOf('가상환자d')).toBe('')
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    expect(head()).toBe('입력할 사람 2 / 3')
    await user.click(within(shows).getByRole('button', { name: '미완료 2' }))
    expect(rowNames()).toEqual(['가상환자a', '가상환자c'])
    expect(['가상환자a', '가상환자c'].map(numberOf)).toEqual(['1', '3'])
    await user.click(rowOf('가상환자c'))
    expect(head()).toBe('입력할 사람 3 / 3')
  })

  it('AC-3101.6: [미완료] 보기에서 고른 사람을 복사(완료)해도 다른 사람으로 옮길 때까지 목록에 남고, 옮긴 뒤에는 빠진다', async () => {
    const { user } = await toMemo(live(memoView()))
    fakeClipboard()
    await user.click(within(list()).getByRole('button', { name: '미완료 2' }))
    // 마지막 사람을 복사한다: 복사하면 다음 사람으로 가므로(claim-memo-tune AC-9418.1) 머무는 사람은 보이던 목록의 마지막뿐이다
    await user.click(rowOf('가상환자b'))
    await user.click(copyButton())
    await waitFor(() => expect(rowOf('가상환자b').textContent).toContain('완료'))
    expect(rowNames()).toEqual(['가상환자a', '가상환자b'])
    expect(within(list()).getByRole('button', { name: '미완료 1' })).toBeTruthy()
    expect(shown()).toBe('가상환자b')
    pressKey({ key: 'ArrowUp' })
    await waitFor(() => expect(shown()).toBe('가상환자a'))
    expect(rowNames()).toEqual(['가상환자a'])
  })

  it('AC-3101.8: 입력 방식을 고르면 누르기 전에 다시 물어 목록과 [비트에 입력 (N명)]이 바뀐다(처방코드별을 먼저 고른다)', async () => {
    let current = memoView()
    const { user, worker } = await toMemo(() => current)
    current = memoView({ targets: { ...memoView().targets, batch: [row('z')] } })
    await user.click(screen.getByRole('radio', { name: '처방코드별' }))
    await screen.findByRole('button', { name: '비트에 입력 (1명)' })
    expect(worker.of('memoView').at(-1)?.selection).toMatchObject({ mode: 'code' })
    expect(rowNames()).toEqual(['가상환자z'])
    await waitFor(() => expect(shown()).toBe('가상환자z'))
  })

  it('AC-3101.8: 고른 조건이 바뀌어 새 목록이 와도 고른 사람이 있으면 그대로이고, 없으면 맨 위 사람이다', async () => {
    let current = memoView()
    const { user } = await toMemo(() => current)
    await user.click(rowOf('가상환자b'))
    current = memoView({ targets: { ...memoView().targets, batch: [row('z'), row('b')] } })
    await user.click(screen.getByRole('radio', { name: '처방코드별' }))
    await waitFor(() => expect(rowNames()).toEqual(['가상환자z', '가상환자b']))
    expect(shown()).toBe('가상환자b')
    expect(rowOf('가상환자b').getAttribute('aria-current')).toBe('true')
    current = memoView({ targets: { ...memoView().targets, batch: [row('y'), row('z')] } })
    await user.click(screen.getByRole('radio', { name: '날짜별' }))
    await waitFor(() => expect(rowNames()).toEqual(['가상환자y', '가상환자z']))
    await waitFor(() => expect(shown()).toBe('가상환자y'))
  })

  it('AC-3101.8: 메모 보기를 다시 받아도(저장 뒤) 고른 사람과 목록 스크롤이 그대로다', async () => {
    const { user, worker } = await toMemo()
    await user.click(rowOf('가상환자b'))
    const scroller = list().querySelector('.overflow-y-auto') as HTMLElement
    scroller.scrollTop = 40
    const asked = worker.of('memoView').length
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    await waitFor(() => expect(worker.of('memoView').length).toBeGreaterThan(asked))
    await settle()
    expect(shown()).toBe('가상환자b')
    expect(rowOf('가상환자b').getAttribute('aria-current')).toBe('true')
    expect((list().querySelector('.overflow-y-auto') as HTMLElement).scrollTop).toBe(40)
  })
})

describe('REQ-3102 사람 옮기기', () => {
  it('AC-3102.1: 목록의 줄을 누르면 그 사람이 골라지고(aria-current) 오른쪽 상세가 그 사람으로 바뀌며 맨 위로 간다', async () => {
    const { user } = await toMemo()
    detail().scrollTop = 120
    await user.click(rowOf('가상환자b'))
    expect(rowOf('가상환자b').getAttribute('aria-current')).toBe('true')
    expect(rowOf('가상환자a').getAttribute('aria-current')).toBe('false')
    expect(shown()).toBe('가상환자b')
    expect(within(detail()).getByRole('region', { name: '증상 · 차트 원문' }).textContent).toContain('가상 증상 b')
    expect(ourMemo()).toBe('우리 메모 b')
    expect(detail().scrollTop).toBe(0)
  })

  it('AC-3102.3: ↑·↓ 키는 보이는 목록 차례대로 앞·뒤 사람으로 옮기고 페이지는 스크롤되지 않는다(preventDefault)', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'unread', rows: [row('c', { chip: null })] }] }
    await toMemo(view)
    expect(pressKey({ key: 'ArrowDown' })).toBe(false)
    expect(shown()).toBe('가상환자b')
    pressKey({ key: 'ArrowDown' })
    expect(shown()).toBe('가상환자c')
    expect(pressKey({ key: 'ArrowDown' })).toBe(false)
    expect(shown()).toBe('가상환자c')
    pressKey({ key: 'ArrowUp' })
    expect(shown()).toBe('가상환자b')
    expect(rowOf('가상환자b').getAttribute('aria-current')).toBe('true')
  })

  it('AC-3102.3: 확인 표시 알림 창이 떠 있으면 ↑·↓로 옮기지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'mark', rows: [row('m', { unfinished: true, chip: null })] }] }
    const { user } = await toMemo(view)
    await user.click(inputButton())
    expect(screen.getByRole('dialog')).toBeTruthy()
    pressKey({ key: 'ArrowDown' })
    expect(shown()).toBe('가상환자a')
  })
})

describe('AC-3102.5 처음 고를 때 비트 메모 한 번 읽기', () => {
  const pending = () => {
    const calls: { resolve(id: string): void; reject(code: string): void }[] = []
    return { calls, memos: () => new Promise<{ id: string; count: number }>((resolve, reject) => calls.push({ resolve: (id) => resolve({ id, count: 1 }), reject: (code) => reject(new BridgeError(code)) })) }
  }

  it('AC-3102.5: 화면을 열 때 맨 위 사람이 저절로 골라지는 것으로는 읽지 않고, 사람이 처음 줄을 누르면 claim.memos를 한 번 읽으며 두 번째부터는 읽지 않는다', async () => {
    const link = bridge()
    const { user } = await toMemo(memoView(), link)
    await settle()
    expect(shown()).toBe('가상환자a')
    expect(memoCalls(link)).toBe(1) // [자료 불러오기]의 claim.memos 하나뿐이다
    await user.click(rowOf('가상환자b'))
    await waitFor(() => expect(memoCalls(link)).toBe(2))
    await user.click(rowOf('가상환자a'))
    pressKey({ key: 'ArrowDown' })
    await settle()
    expect(memoCalls(link)).toBe(2)
    expect(link.stream.mock.calls.filter(([cmd]) => cmd === 'claim.month')).toHaveLength(1)
    expect(within(detail()).getAllByRole('group', { name: '비트에 저장된 청구메모' })).toHaveLength(1)
  })

  it('AC-3102.5: 처음 고르는 것이 ↓ 키여도 한 번 읽는다', async () => {
    const link = bridge()
    await toMemo(memoView(), link)
    await settle()
    expect(memoCalls(link)).toBe(1)
    pressKey({ key: 'ArrowDown' })
    await waitFor(() => expect(memoCalls(link)).toBe(2))
    expect(shown()).toBe('가상환자b')
  })

  it('AC-3102.5: 입력 중에는 처음 골라도 읽지 않는다', async () => {
    const link = bridge()
    const { user } = await toMemo(memoView(), link)
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await user.click(rowOf('가상환자b'))
    await settle()
    expect(memoCalls(link)).toBe(1)
    expect(shown()).toBe('가상환자b')
    expect(within(detail()).getByRole('group', { name: '비트에 저장된 청구메모' }).textContent).toContain('입력이 끝난 뒤')
  })

  it('AC-3102.5: 저절로 읽기가 실패해도 다시 저절로 읽지 않는다', async () => {
    const gate = pending()
    let first = true
    const memos = () => {
      if (first) {
        first = false
        return Promise.resolve({ id: 'first', count: 1 })
      }
      return gate.memos()
    }
    const link = bridge({ memos })
    const { user } = await toMemo(memoView(), link)
    await user.click(rowOf('가상환자b'))
    await waitFor(() => expect(gate.calls).toHaveLength(1))
    await act(async () => gate.calls[0].reject('E-HELPER-TIMEOUT'))
    await screen.findByRole('button', { name: '비트 메모 전체 불러오기' })
    await user.click(rowOf('가상환자a'))
    pressKey({ key: 'ArrowDown' })
    await settle()
    expect(memoCalls(link)).toBe(2)
  })

  it('AC-3102.5: 새 [자료 불러오기] 뒤 처음 고르면 다시 한 번 읽는다', async () => {
    const link = bridge()
    const { user } = await toMemo(memoView(), link)
    await user.click(rowOf('가상환자b'))
    await waitFor(() => expect(screen.getByRole('button', { name: '비트 메모 전체 다시 불러오기' })).toBeTruthy())
    await user.click(screen.getByRole('button', { name: /날짜 고르기/ }))
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await user.click(await screen.findByRole('button', { name: '다음: 메모 확인' }))
    await screen.findByRole('button', { name: '비트 메모 전체 불러오기' })
    await settle()
    const before = memoCalls(link)
    await user.click(await within(list()).findByRole('button', { name: /가상환자b/ }))
    await waitFor(() => expect(memoCalls(link)).toBe(before + 1))
  })
})

describe('REQ-3103 복사(완료)', () => {
  it('AC-3103.1: 초록 [C 복사(완료)]를 누르면 확인 창 없이 고른 사람의 우리 메모가 클립보드에 들어간다', async () => {
    const { user } = await toMemo()
    const clip = fakeClipboard()
    await user.click(rowOf('가상환자b'))
    expect(copyButton().getAttribute('aria-label')).toBe('C 복사(완료)')
    await user.click(copyButton())
    await waitFor(() => expect(clip.writes).toEqual(['우리 메모 b']))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-3103.1: C 키도 같다: 한글 자판이어도 같은 자리 키(code KeyC)이고 눌러 둔 채 반복은 무시한다', async () => {
    const { worker } = await toMemo()
    const clip = fakeClipboard()
    expect(pressKey({ key: 'ㅊ', code: 'KeyC' })).toBe(false)
    await waitFor(() => expect(clip.writes).toEqual(['우리 메모 a']))
    await waitFor(() => expect(worker.of('memoCopied')).toHaveLength(1))
    pressKey({ key: 'ㅊ', code: 'KeyC', repeat: true })
    await settle()
    expect(clip.writes).toHaveLength(1)
    expect(worker.of('memoCopied')).toHaveLength(1)
  })

  it('AC-3103.1: 고친 글이 있으면 그 글을 복사하고 같은 글을 memoCopied로 보낸다', async () => {
    const { user, worker } = await toMemo()
    const clip = fakeClipboard()
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' }), ' 더')
    await user.tab()
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'a', text: '우리 메모 a 더' }]))
    await user.click(copyButton())
    await waitFor(() => expect(clip.writes).toEqual(['우리 메모 a 더']))
    expect(worker.of('memoCopied')).toEqual([{ type: 'memoCopied', visitKey: 'a', text: '우리 메모 a 더' }])
  })

  it('AC-3103.2: 복사가 되면 Worker에 memoCopied(내원번호·글)를 보내고 메모 보기를 다시 받는다. 그 사람은 완료이고 단추는 [C 다시 복사]와 옆 [완료 풀기]이며 상태 줄은 복사했고 완료했어요다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    fakeClipboard()
    // 보이던 목록의 마지막 사람이라 옮기지 않고 머문다(claim-memo-tune AC-9418.1)
    await user.click(rowOf('가상환자b'))
    expect(within(detail()).queryByRole('button', { name: '완료 풀기' })).toBeNull()
    await user.click(copyButton())
    await waitFor(() => expect(copyButton().getAttribute('aria-label')).toBe('C 다시 복사'))
    expect(worker.of('memoCopied')).toEqual([{ type: 'memoCopied', visitKey: 'b', text: '우리 메모 b' }])
    const types = worker.posted.map((m) => m.type)
    expect(types.lastIndexOf('memoView')).toBeGreaterThan(types.indexOf('memoCopied'))
    expect(shown()).toBe('가상환자b')
    expect(rowOf('가상환자b').textContent).toContain('완료')
    expect(within(detail()).getByRole('button', { name: '완료 풀기' })).toBeTruthy()
    expect(statusLine().getAttribute('role')).toBe('status')
    expect(statusLine().textContent).toBe('복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.')
  })

  it('AC-3103.2·AC-4804.1: [완료 풀기]를 누르면 Worker에 memoUndone을 보내고 메모 보기를 다시 받아 완료가 풀린다(AC-3104.2). 상태 줄은 없어진다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    fakeClipboard()
    await user.click(copyButton())
    // 복사하면 다음 사람으로 간다(claim-memo-tune AC-9418.1): 앞 사람으로 돌아가서 푼다
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    await user.click(within(detail()).getByRole('button', { name: '↑ 앞 사람' }))
    expect(shown()).toBe('가상환자a')
    const undo = await within(detail()).findByRole('button', { name: '완료 풀기' })
    await user.click(undo)
    expect(worker.of('memoUndone')).toEqual([{ type: 'memoUndone', visitKey: 'a' }])
    await waitFor(() => expect(copyButton().getAttribute('aria-label')).toBe('C 복사(완료)'))
    expect(rowOf('가상환자a').textContent).not.toContain('완료')
    expect(within(detail()).queryByRole('button', { name: '완료 풀기' })).toBeNull()
    // AC-4804.1: 기본(ready)이면 상태 줄이 없다('누르면 우리 메모가 복사되고…' 글 없음)
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
    expect(detail().textContent).not.toContain('누르면 우리 메모가 복사되고')
  })

  it('AC-3103.3: 복사가 안 되면 Worker에 보내지 않고 완료로 바뀌지 않으며, 줄에 복사 못 함이 남고 상태 줄은 오류 알림이다. 다시 눌러 되면 복사 못 함이 지워진다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    clip.fail = true
    await user.click(copyButton())
    const alert = await within(detail()).findByRole('alert')
    expect(alert.textContent).toBe('복사하지 못했어요. 완료로 바뀌지 않았어요. 다시 눌러 주세요.')
    expect(alert.getAttribute('class')).toContain('text-negative')
    expect(worker.of('memoCopied')).toEqual([])
    expect(rowOf('가상환자a').textContent).toContain('복사 못 함')
    expect(rowOf('가상환자a').textContent).not.toContain('완료')
    expect(copyButton().getAttribute('aria-label')).toBe('C 복사(완료)')
    clip.fail = false
    await user.click(copyButton())
    await waitFor(() => expect(worker.of('memoCopied')).toHaveLength(1))
    await waitFor(() => expect(rowOf('가상환자a').textContent).not.toContain('복사 못 함'))
    expect(within(detail()).queryByRole('alert')).toBeNull()
  })

  it('AC-3103.3: 이미 완료였던 사람은 다시 복사하지 못해도 완료는 그대로라는 오류 글이고 아무것도 보내지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [], left: [{ reason: 'done', rows: [row('c', { done: true, compare: '같음', chip: null })] }] }
    const { user, worker } = await toMemo(view)
    const clip = fakeClipboard()
    clip.fail = true
    expect(copyButton().getAttribute('aria-label')).toBe('C 다시 복사')
    await user.click(copyButton())
    expect((await within(detail()).findByRole('alert')).textContent).toBe('다시 복사하지 못했어요. 완료는 그대로예요. 다시 눌러 주세요.')
    expect(worker.of('memoCopied')).toEqual([])
    expect(rowOf('가상환자c').textContent).toContain('완료')
    expect(rowOf('가상환자c').textContent).toContain('복사 못 함')
  })

  it('AC-3103.4·AC-4804.1: 복사가 오래 걸리면 단추는 복사 중…으로 막히고 C도 무시된다. 그사이 다른 사람으로 옮겨도 완료는 누른 사람에게 붙고 지금 사람은 상태 줄이 없다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    clip.hold = true
    await user.click(copyButton())
    expect(copyButton().getAttribute('aria-label')).toBe('복사 중…')
    expect(copyButton().disabled).toBe(true)
    pressKey({ key: 'c', code: 'KeyC' })
    expect(clip.writes).toEqual(['우리 메모 a'])
    await user.click(rowOf('가상환자b'))
    expect(shown()).toBe('가상환자b')
    expect(copyButton().disabled).toBe(true)
    pressKey({ key: 'c', code: 'KeyC' })
    expect(clip.writes).toEqual(['우리 메모 a'])
    await act(async () => clip.held!.ok())
    await waitFor(() => expect(worker.of('memoCopied')).toEqual([{ type: 'memoCopied', visitKey: 'a', text: '우리 메모 a' }]))
    await waitFor(() => expect(rowOf('가상환자a').textContent).toContain('완료'))
    expect(shown()).toBe('가상환자b')
    expect(rowOf('가상환자b').textContent).not.toContain('완료')
    expect(copyButton().disabled).toBe(false)
    // AC-4804.1: 기본(ready)이면 상태 줄이 없다('누르면 우리 메모가 복사되고…' 글 없음)
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
    expect(detail().textContent).not.toContain('누르면 우리 메모가 복사되고')
  })

  it('AC-3103.4: 오래 걸린 복사가 실패하면 옮긴 뒤에도 누른 사람 줄에 복사 못 함이 남고 지금 사람의 상태 줄은 그대로다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    clip.hold = true
    await user.click(copyButton())
    await user.click(rowOf('가상환자b'))
    await act(async () => clip.held!.no())
    await waitFor(() => expect(rowOf('가상환자a').textContent).toContain('복사 못 함'))
    expect(rowOf('가상환자b').textContent).not.toContain('복사 못 함')
    expect(within(detail()).queryByRole('alert')).toBeNull()
    expect(worker.of('memoCopied')).toEqual([])
  })

  it('AC-3103.6: 저장이 막혀 있으면 초록 단추·[완료 풀기]가 막히고 C도 무시되며 상태 줄은 저장이 막혀 있는 동안이다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a', { done: true }), row('b')] }
    const { worker } = await toMemo(view, refusedStore())
    const clip = fakeClipboard()
    expect(copyButton().disabled).toBe(true)
    expect((within(detail()).getByRole('button', { name: '완료 풀기' }) as HTMLButtonElement).disabled).toBe(true)
    expect(statusLine().textContent).toBe('저장이 막혀 있는 동안에는 복사할 수 없어요.')
    pressKey({ key: 'c', code: 'KeyC' })
    await settle()
    expect(clip.writes).toEqual([])
    expect(worker.of('memoCopied')).toEqual([])
  })

  it('AC-3103.6: 입력 중·확인 기다리는 중에는 초록 단추·[완료 풀기]가 막히고 C도 무시되며 상태 줄은 입력 중이다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a', { done: true }), row('b')] }
    const { user, worker } = await toMemo(view)
    const clip = fakeClipboard()
    await user.click(inputButton(1))
    await screen.findByRole('status', { name: '입력 진행' })
    expect(copyButton().disabled).toBe(true)
    expect((within(detail()).getByRole('button', { name: '완료 풀기' }) as HTMLButtonElement).disabled).toBe(true)
    expect(statusLine().textContent).toBe('입력 중에는 복사할 수 없어요.')
    pressKey({ key: 'c', code: 'KeyC' })
    await settle()
    expect(clip.writes).toEqual([])
    expect(worker.of('memoCopied')).toEqual([])
  })

  it('AC-3103.7·AC-4804.1: 다른 사람으로 옮기면 앞 사람의 잠깐 글(복사했고 완료했어요)은 지우고 새 사람의 상태(기본이면 상태 줄 없음)를 보이며, 돌아오면 완료한 환자예요다', async () => {
    const { user } = await toMemo(live(memoView()))
    fakeClipboard()
    await user.click(copyButton())
    // 복사하면 다음 사람으로 가고 그 사람의 상태 줄은 한 번만 보이는 앞 사람 복사함 글이다(claim-memo-tune AC-9418.1·AC-9418.3)
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    await waitFor(() => expect(statusLine().textContent).toBe('가상환자a 메모를 복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.'))
    await user.click(within(detail()).getByRole('button', { name: '↑ 앞 사람' }))
    expect(shown()).toBe('가상환자a')
    expect(statusLine().textContent).toBe('완료한 환자예요. 다시 복사해도 완료는 그대로예요.')
    await user.click(within(detail()).getByRole('button', { name: '↓ 다음 사람' }))
    expect(shown()).toBe('가상환자b')
    // AC-4804.1: 기본(ready)이면 상태 줄이 없다('누르면 우리 메모가 복사되고…' 글 없음). 앞 사람 복사함 글은 다시 옮기면 지운다
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
    expect(detail().textContent).not.toContain('누르면 우리 메모가 복사되고')
    expect(detail().textContent).not.toContain('메모를 복사했고 완료했어요')
  })

  it('AC-3103.7: 복사 실패는 다른 사람으로 옮겼다 돌아와도 그 사람에게 남는다', async () => {
    const { user } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    clip.fail = true
    await user.click(copyButton())
    await within(detail()).findByRole('alert')
    await user.click(rowOf('가상환자b'))
    expect(within(detail()).queryByRole('alert')).toBeNull()
    await user.click(rowOf('가상환자a'))
    expect(within(detail()).getByRole('alert').textContent).toBe('복사하지 못했어요. 완료로 바뀌지 않았어요. 다시 눌러 주세요.')
  })
})

describe('REQ-3104 완료와 [비트에 입력]', () => {
  it('AC-3104.5: [비트에 입력 (N명)]의 N과 위 요약의 그중 완료 수는 입력할 사람 묶음의 완료를 빼고·세며, 복사로 완료하면 바로 바뀐다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), row('b', { done: true }), row('c')], left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '', chip: null })] }] }
    const { user } = await toMemo(live(view))
    fakeClipboard()
    expect(toolbar().textContent).toContain('3명 입력해요 · 그중 완료 1명 · 빠지는 사람 1명')
    expect(inputButton(2)).toBeTruthy()
    await user.click(copyButton())
    await screen.findByRole('button', { name: '비트에 입력 (1명)' })
    expect(toolbar().textContent).toContain('3명 입력해요 · 그중 완료 2명 · 빠지는 사람 1명')
  })

  it('AC-3104.5: 확인 표시 알림의 [빼고 N명 입력]도 완료를 뺀 수다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), row('b', { done: true })], left: [{ reason: 'mark', rows: [row('m', { unfinished: true, chip: null })] }] }
    const { user, worker } = await toMemo(view)
    await user.click(inputButton(1))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '빼고 1명 입력' }))
    expect(worker.of('buildInputBatch')).toHaveLength(1)
  })

  it('AC-3104.6: 완료한 사람의 메모를 고쳐 칸 밖을 누르면 완료가 풀리고, 상태 줄은 주황으로 메모를 고쳐서 완료가 풀렸어요이며 복사했어요 글은 지운다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    fakeClipboard()
    await user.click(copyButton())
    // 복사하면 다음 사람으로 간다(claim-memo-tune AC-9418.1): 앞 사람으로 돌아가서 고친다
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    await user.click(within(detail()).getByRole('button', { name: '↑ 앞 사람' }))
    await waitFor(() => expect(statusLine().textContent).toBe('완료한 환자예요. 다시 복사해도 완료는 그대로예요.'))
    await openMemo(user)
    expect(statusLine().textContent).toBe('우리 메모를 고치는 중이에요. 칸 밖을 누르면 반영돼요.')
    // 고치는 동안 초록 단추는 막히지 않는다(AC-9417.5)
    expect(copyButton().disabled).toBe(false)
    await user.type(screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' }), ' 더')
    await user.tab()
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'a', text: '우리 메모 a 더' }]))
    await waitFor(() => expect(rowOf('가상환자a').textContent).not.toContain('완료'))
    expect(statusLine().textContent).toBe('!메모를 고쳐서 완료가 풀렸어요. 고친 메모를 다시 복사(완료)해 주세요.')
    expect(statusLine().getAttribute('class')).toContain('text-warning')
    expect(screen.queryByText('복사했고 완료했어요.')).toBeNull()
    expect(ourMemo()).toBe('우리 메모 a 더')
  })

  it('AC-3104.6: 글을 그대로 두고 칸 밖을 누르면 보내지 않고 완료도 상태 줄도 풀리지 않는다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    fakeClipboard()
    await user.click(copyButton())
    // 복사하면 다음 사람으로 간다(claim-memo-tune AC-9418.1): 앞 사람으로 돌아가서 연다
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    await user.click(within(detail()).getByRole('button', { name: '↑ 앞 사람' }))
    await within(detail()).findByRole('button', { name: '완료 풀기' })
    await openMemo(user)
    await user.tab()
    await settle()
    expect(worker.of('editMemo')).toEqual([])
    expect(rowOf('가상환자a').textContent).toContain('완료')
    expect(statusLine().textContent).toBe('완료한 환자예요. 다시 복사해도 완료는 그대로예요.')
  })
})

describe('REQ-3105 오른쪽 상세', () => {
  it('AC-3105.4: 우리 메모 칸을 누르면 고른 사람의 우리 메모 칸이 그 자리에서 고치는 칸(초점)이 되고 아래 증상·처방 표가 보인다. 칸 밖으로 다른 사람 줄을 누르면 반영되고 그 클릭도 먹힌다', async () => {
    const { user, worker } = await toMemo()
    await openMemo(user)
    const box = screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' })
    expect(document.activeElement).toBe(box)
    expect(within(detail()).getByRole('group', { name: '우리 메모' }).contains(box)).toBe(true)
    expect(within(detail()).getByRole('region', { name: '증상 · 차트 원문' }).textContent).toContain('가상 증상 a')
    expect(within(detail()).getByRole('region', { name: '처방내역' }).textContent).toContain('가상시술 가')
    await user.type(box, '더')
    await user.click(rowOf('가상환자b'))
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'a', text: '우리 메모 a더' }]))
    expect(shown()).toBe('가상환자b')
    expect(screen.queryByRole('textbox', { name: /우리 메모 고치기/ })).toBeNull()
  })

  it("AC-3105.2·AC-3105.4: 글을 다 지워 '메모 없음'으로 간 사람(우리 메모는 있고 글이 빔)도 [메모 고치기]로 고치는 칸이 열리고, 글을 쓰고 칸 밖을 누르면 editMemo가 간다. 복사는 막힌 채다", async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('e', { hasMemo: true, text: '', chip: null })] }] }
    const { user, worker } = await toMemo(live(view))
    await user.click(rowOf('가상환자e'))
    expect(shown()).toBe('가상환자e')
    expect(copyButton().disabled).toBe(true)
    expect(statusLine().textContent).toBe('우리 메모가 없어 복사할 게 없어요.')
    await openMemo(user)
    const box = screen.getByRole('textbox', { name: '가상환자e 우리 메모 고치기' }) as HTMLTextAreaElement
    expect(document.activeElement).toBe(box)
    expect(box.value).toBe('')
    // 고치는 동안 초록 단추는 막히지 않는다: 누르면 고친 글로 본다(claim-memo-tune AC-9417.5)
    expect(copyButton().disabled).toBe(false)
    await user.type(box, '다시 쓴 메모 e')
    await user.tab()
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'e', text: '다시 쓴 메모 e' }]))
    expect(screen.queryByRole('textbox', { name: /우리 메모 고치기/ })).toBeNull()
    await waitFor(() => expect(ourMemo()).toBe('다시 쓴 메모 e'))
  })

  it('AC-19201.2: 메모 없는 사람(hasMemo 거짓)의 칸을 열어 쓰고 칸 밖을 누르면 editMemo가 가고 바로 복사할 수 있다. 아무것도 쓰지 않으면 보내지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '', chip: null })] }] }
    const { user, worker } = await toMemo(live(view))
    await user.click(rowOf('가상환자n'))
    expect(copyButton().disabled).toBe(true)
    await openMemo(user)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }))
    await user.tab()
    await settle()
    expect(worker.of('editMemo')).toEqual([])
    expect(copyButton().disabled).toBe(true)
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), '직접 쓴 메모 n')
    // Worker가 새 보기를 주기 전에도 복사할 수 있다: 칸을 닫은 그 그림에서 본다
    fireEvent.blur(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }))
    expect(copyButton().disabled).toBe(false)
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'n', text: '직접 쓴 메모 n' }]))
  })

  it('AC-19201.2: 메모 없는 사람의 글을 고치는 중에 [C 복사(완료)]를 누르면 쓴 글이 저장되고 복사되어 완료로 간다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '', chip: null })] }] }
    const { user, worker } = await toMemo(live(view))
    const clip = fakeClipboard()
    await user.click(rowOf('가상환자n'))
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), '직접 쓴 메모 n')
    await user.click(copyButton())
    await waitFor(() => expect(worker.of('memoCopied')).toEqual([{ type: 'memoCopied', visitKey: 'n', text: '직접 쓴 메모 n' }]))
    expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'n', text: '직접 쓴 메모 n' }])
    expect(clip.writes).toEqual(['직접 쓴 메모 n'])
  })

  it('AC-19201.2: 옛 글이 윈도우 줄바꿈이어도 열었다 그대로 닫거나 그대로 [C 복사(완료)]를 누르면 보내지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '옛 가상 글\r\n둘째 줄', chip: null })] }] }
    const { user, worker } = await toMemo(live(view))
    const clip = fakeClipboard()
    await user.click(rowOf('가상환자n'))
    await openMemo(user)
    await user.tab()
    await settle()
    expect(worker.of('editMemo')).toEqual([])
    await openMemo(user)
    await user.click(copyButton())
    await settle()
    expect(worker.of('editMemo')).toEqual([])
    expect(clip.writes).toEqual([])
    expect(copyButton().disabled).toBe(true)
  })

  it('AC-19201.3: 메모 없는 사람에게 쓴 바로 뒤 새 목록이 오기 전에 [비트에 입력]을 누르면 시작하지 않고, 새 수가 보인 뒤에 누르면 시작한다', async () => {
    const before = memoView({ noAsk: true })
    const none = row('n', { hasMemo: false, text: '', chip: null })
    before.targets = { ...before.targets, left: [{ reason: 'nomemo', rows: [none] }] }
    const after = memoView({ noAsk: true })
    after.targets = { ...after.targets, batch: [...after.targets.batch, { ...none, hasMemo: true, text: '직접 쓴 메모 n', chip: '메모 바꿈' }], replacing: 1 }
    let arrived = false
    const { user, worker } = await toMemo(() => (arrived ? after : before))
    await user.click(rowOf('가상환자n'))
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), '직접 쓴 메모 n')
    await user.click(inputButton(2))
    await settle()
    expect(worker.of('editMemo')).toHaveLength(1)
    expect(worker.of('buildInputBatch')).toEqual([])
    arrived = true
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    await user.click(await screen.findByRole('button', { name: '비트에 입력 (3명)' }))
    await waitFor(() => expect(worker.of('buildInputBatch')).toHaveLength(1))
  })

  it('AC-19201.3: 단추를 누르는 사이에 새 목록이 와서 수가 늘어도 그 한 번으로는 시작하지 않는다', async () => {
    const none = row('n', { hasMemo: false, text: '', chip: null })
    const before = memoView({ noAsk: true })
    before.targets = { ...before.targets, left: [{ reason: 'nomemo', rows: [none] }] }
    const after = memoView({ noAsk: true })
    after.targets = { ...after.targets, batch: [...after.targets.batch, { ...none, hasMemo: true, text: '직접 쓴 메모 n', chip: '새 메모' }] }
    const { user, worker } = await toMemo((posted) => (posted.some((m) => m.type === 'editMemo') ? after : before))
    await user.click(rowOf('가상환자n'))
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), '직접 쓴 메모 n')
    await user.pointer({ keys: '[MouseLeft>]', target: inputButton(2) })
    const button = await screen.findByRole('button', { name: '비트에 입력 (3명)' })
    await user.pointer({ keys: '[/MouseLeft]', target: button })
    await settle()
    expect(worker.of('buildInputBatch')).toEqual([])
    await user.click(button)
    await waitFor(() => expect(worker.of('buildInputBatch')).toHaveLength(1))
  })

  it('AC-19201.3: 완료 묶음에 있던 메모 없는 사람(옛 글이 비트 글과 같음)에게 쓴 바로 뒤도 같다', async () => {
    const view = memoView({ noAsk: true })
    view.targets = { ...view.targets, left: [{ reason: 'done', rows: [row('n', { hasMemo: false, text: '옛 가상 글', compare: '같음', done: true, chip: null })] }] }
    const { user, worker } = await toMemo(view)
    await user.click(rowOf('가상환자n'))
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), ' 고침')
    await user.click(inputButton(2))
    await settle()
    expect(worker.of('editMemo')).toHaveLength(1)
    expect(worker.of('buildInputBatch')).toEqual([])
  })

  it('AC-19201.3: 시작을 준비하는 동안(설정을 다시 읽음)에는 메모 칸이 열리지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '', chip: null })] }] }
    const { user, worker } = await toMemo(view)
    await user.click(rowOf('가상환자n'))
    let release = () => {}
    db.gate = new Promise((resolve) => {
      release = resolve
    })
    await user.click(inputButton(2))
    await openMemo(user)
    expect(screen.queryByRole('textbox', { name: '가상환자n 우리 메모 고치기' })).toBeNull()
    db.gate = null
    await act(async () => release())
    await waitFor(() => expect(worker.of('buildInputBatch')).toHaveLength(1))
  })

  it('AC-19201.2: 복사하는 사이 그 칸을 다시 열어 쓰면 복사가 끝나도 다음 사람으로 가지 않고 쓰던 글이 남는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '', chip: null }), row('o', { hasMemo: false, text: '', chip: null })] }] }
    const { user, worker } = await toMemo(live(view))
    const clip = fakeClipboard()
    clip.hold = true
    await user.click(rowOf('가상환자n'))
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), '첫 글')
    await user.click(copyButton())
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), ' 둘째')
    await act(async () => clip.held!.ok())
    expect(shown()).toContain('가상환자n')
    expect((screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }) as HTMLTextAreaElement).value).toBe('첫 글 둘째')
    await user.tab()
    await waitFor(() => expect(worker.of('editMemo').at(-1)).toMatchObject({ visitKey: 'n', text: '첫 글 둘째' }))
  })

  it('AC-19201.3: 빈칸만 쓰고 나온 사람이 있어도 [비트에 입력]은 막히지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '', chip: null })] }] }
    const { user, worker } = await toMemo(view)
    await user.click(rowOf('가상환자n'))
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자n 우리 메모 고치기' }), ' ')
    await user.click(inputButton(2))
    await waitFor(() => expect(worker.of('buildInputBatch')).toHaveLength(1))
  })

  it('AC-3105.2: 지운 글을 고치는 칸에서 빈 채로 나가면 보내지 않고 복사도 막힌 채다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'nomemo', rows: [row('e', { hasMemo: true, text: '', chip: null })] }] }
    const { user, worker } = await toMemo(live(view))
    await user.click(rowOf('가상환자e'))
    await openMemo(user)
    await user.tab()
    await settle()
    expect(worker.of('editMemo')).toEqual([])
    expect(copyButton().disabled).toBe(true)
    // 우리 메모 칸을 다시 누르면 다시 열린다(claim-memo-tune AC-9417.2)
    expect(screen.queryByRole('textbox', { name: '가상환자e 우리 메모 고치기' })).toBeNull()
    await openMemo(user)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '가상환자e 우리 메모 고치기' }))
  })

  it('AC-3105.6: 점검 결과의 [메모 확인에서 고치기]로 오면 그 사람이 골라지고 고치는 칸이 열려 초점이 있다', async () => {
    const { link, box } = await fromCheck()
    expect(document.activeElement).toBe(box)
    expect(shown()).toBe('가상환자b')
    expect(rowOf('가상환자b').getAttribute('aria-current')).toBe('true')
    expect(memoCalls(link)).toBe(1)
  })
})

describe('REQ-3106 위 도구 줄', () => {
  it('AC-3106.1: 두 칸 위 도구 줄 첫 줄에 요약·[비트 메모 전체 불러오기]·흰 [비트에 입력 (N명)]과 옆 글이 있고, 그 아래가 입력 방식 한 줄이다', async () => {
    await toMemo()
    const bar = toolbar()
    expect(bar.textContent).toContain('2명 입력해요 · 그중 완료 0명 · 빠지는 사람 0명')
    expect(within(bar).getByText('완료 0명').querySelector('svg')).not.toBeNull() // 기호는 공용 Icon(check)
    const read = within(bar).getByRole('button', { name: '비트 메모 전체 불러오기' })
    const input = within(bar).getByRole('button', { name: '비트에 입력 (2명)' })
    expect(input.getAttribute('class')!.split(/\s+/)).toContain('bg-field')
    expect(input.getAttribute('class')!.split(/\s+/)).not.toContain('bg-accent')
    expect(bar.textContent).toContain('누르면 PC 화면에 확인 창이 떠요. 거기서 [확인]을 눌러야 들어가요.')
    const mode = within(bar).getByRole('region', { name: '입력 방식' })
    expect(read.compareDocumentPosition(mode) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(input.compareDocumentPosition(mode) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-3106.4: 아래 메모 표(진료일·차트번호·환자·처방·메모·비교·상태)와 [아직 입력 안 된 것만]·[다음 8명]이 없다', async () => {
    await toMemo(memoView({ table: Array.from({ length: 10 }, (_, i) => tableRow(i === 0 ? 'a' : i === 1 ? 'b' : `t${i}`)) }))
    expect(screen.queryByRole('table', { name: '메모' })).toBeNull()
    expect(screen.queryByRole('region', { name: '메모 표' })).toBeNull()
    expect(screen.queryByRole('button', { name: '아직 입력 안 된 것만' })).toBeNull()
    expect(screen.queryByRole('button', { name: /다음 8명/ })).toBeNull()
    expect(screen.queryByRole('textbox', { name: '가상환자a 메모' })).toBeNull()
  })
})

describe('REQ-3107 지금 것은 그대로', () => {
  const ROOT = process.cwd()
  const walk = (dir: string): string[] =>
    readdirSync(join(ROOT, dir)).flatMap((name) => {
      const path = `${dir}/${name}`
      return statSync(join(ROOT, path)).isDirectory() ? walk(path) : [path]
    })

  it('AC-3107.2: 메모 표와 옛 목록(MemoTable·MemoRows) 파일과 그 시험이 없고 메모 칸은 불러오지 않는다', () => {
    for (const file of ['MemoRows.tsx', 'MemoRows.test.tsx', 'MemoTable.tsx', 'MemoTable.test.tsx']) expect(existsSync(join(ROOT, 'src/components/claim/rows', file)), file).toBe(false)
    const panel = readFileSync(join(ROOT, 'src/components/claim/memo/MemoPanel.tsx'), 'utf8')
    expect(panel).not.toMatch(/rows\/Memo(Rows|Table)/)
    expect(panel).toContain("from '../rows/MemoList'")
    expect(panel).toContain("from '../rows/MemoDetail'")
  })

  it('AC-3107.3: 클립보드는 components/claim/memo에서만 쓴다(청구 소스에서 clipboard·execCommand는 copyMemo.ts뿐이다)', () => {
    const sources = walk('src/components/claim').filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    expect(sources.filter((file) => /\b(clipboard|execCommand)\b/.test(readFileSync(join(ROOT, file), 'utf8')))).toEqual(['src/components/claim/memo/copyMemo.ts'])
    expect(readFileSync(join(ROOT, 'src/components/claim/memo/MemoPanel.tsx'), 'utf8')).toContain("import { copyText } from './copyMemo'")
  })
})

describe('AC-018.2 메모 고치기와 저장', () => {
  it('AC-018.2: 고치고 칸 밖을 누르면 Worker에 보내고, 저장 실패면 오류와 [다시 저장]을 보이며 고친 글을 그대로 둔다', async () => {
    const { user, worker } = await toMemo()
    await openMemo(user)
    await user.type(screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' }), '더')
    await user.tab()
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'a', text: '우리 메모 a더' }]))
    await act(async () => worker.emit({ type: 'memoSave', ok: false, code: 'E-STORE-FAILED', blocked: false }))
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-STORE-FAILED')
    expect(ourMemo()).toBe('우리 메모 a더')
    await user.click(screen.getByRole('button', { name: '다시 저장' }))
    expect(worker.of('memoSaveRetry')).toHaveLength(1)
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    expect(screen.queryByRole('button', { name: '다시 저장' })).toBeNull()
  })

  it('AC-014.11: 고쳤다 되돌린 글은 보내지 않고, [다시 점검]으로 자동 메모가 달라지면 새 글을 보인다', async () => {
    db.hospital = { phrases: {}, dx_links: [] }
    let current = memoView()
    const { user, worker } = await toMemo(() => current)
    await openMemo(user)
    const box = screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' })
    await user.type(box, '더')
    await user.type(box, '{Backspace}')
    await user.tab()
    expect(worker.of('editMemo')).toEqual([])
    expect(ourMemo()).toBe('우리 메모 a')
    db.hospital = { phrases: { changed: true }, dx_links: [] }
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    const recheck = await screen.findByRole('button', { name: '다시 점검' })
    current = memoView({ targets: { ...memoView().targets, batch: [row('a', { text: '새 자동 메모 a' }), row('b')] } })
    await user.click(recheck)
    await waitFor(() => expect(worker.of('check')).toHaveLength(2))
    await waitFor(() => expect(ourMemo()).toBe('새 자동 메모 a'))
  })

  it('AC-018.21: 메모 보기를 받지 못하면 준비 중에 멈추지 않고 오류와 [다시 불러오기]다', async () => {
    memoAnswer.fail = 'E-CLAIM-PARTIAL'
    const worker = fakeWorker(() => memoView())
    const link = bridge()
    render(<ClaimScreen channel={claimChannel(worker)} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await user.click(await screen.findByRole('button', { name: '다음: 메모 확인' }))
    expect((await screen.findByRole('alert')).textContent).toContain('오류 번호 E-CLAIM-PARTIAL')
    expect(screen.queryByText('메모를 준비하는 중이에요…')).toBeNull()
    memoAnswer.fail = null
    const before = worker.of('loadStart').length
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await waitFor(() => expect(worker.of('loadStart')).toHaveLength(before + 1))
  })

  it('AC-018.21: 보던 목록이 있을 때 다시 묻기가 실패하면 목록 위에 오류와 [다시 불러오기]를 보이고, 성공하면 사라진다', async () => {
    let current = memoView()
    const { user } = await toMemo(() => current)
    memoAnswer.fail = 'E-CLAIM-PARTIAL'
    await user.click(screen.getByRole('radio', { name: '처방코드별' }))
    expect((await screen.findByRole('alert')).textContent).toContain('오류 번호 E-CLAIM-PARTIAL')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(list()).toBeTruthy()
    memoAnswer.fail = null
    current = memoView()
    await user.click(screen.getByRole('radio', { name: '날짜별' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})

describe('AC-018.3 [비트에 입력]', () => {
  it('AC-018.3: 단추 옆 글: 꺼짐', async () => {
    await toMemo()
    expect(inputButton().disabled).toBe(false)
    expect(screen.getByText('누르면 PC 화면에 확인 창이 떠요. 거기서 [확인]을 눌러야 들어가요.')).toBeTruthy()
  })

  it('AC-018.3: 단추 옆 글: 꺼져 있어도 바뀌는 사람이 있으면 잇는다', async () => {
    const view = memoView()
    view.targets.replacing = 2
    await toMemo(view)
    expect(screen.getByText('누르면 PC 화면에 확인 창이 떠요. 거기서 [확인]을 눌러야 들어가요. 다른 메모 2명은 우리 메모로 바뀌고, 원래 메모는 기록에 남아요.')).toBeTruthy()
  })

  it('AC-018.3: 단추 옆 글: 켜져 있고 바뀌는 사람이 없으면 잇지 않는다', async () => {
    await toMemo(memoView({ noAsk: true }))
    expect(screen.getByText('누르면 PC 확인 창 없이 바로 시작해요.')).toBeTruthy()
  })

  it('AC-018.3: 단추 옆 글: 켜짐이고 바뀌는 사람이 있으면 잇는다', async () => {
    const view = memoView({ noAsk: true })
    view.targets.replacing = 1
    await toMemo(view)
    expect(screen.getByText('누르면 PC 확인 창 없이 바로 시작해요. 다른 메모 1명은 우리 메모로 바뀌고, 원래 메모는 기록에 남아요.')).toBeTruthy()
  })

  it('AC-018.3·AC-3107.1: 누른 뒤 확인 기다리는 중 안내와 묶음의 수가 보이고, 진행이 오면 숫자가 되며 화면에 이름이 없다. 안내 글 끝은 "…환자 목록에 보여요."다', async () => {
    const { user, worker } = await toMemo()
    await user.click(inputButton())
    const wait = await screen.findByRole('status', { name: '입력 진행' })
    expect(wait.textContent).toContain('확인 기다리는 중')
    expect(wait.textContent).toContain('PC 화면의 확인 창에서 [확인]을 눌러 주세요')
    expect(wait.textContent).toContain('[취소]를 누르거나 창을 닫거나 5분이 지나면 아무것도 넣지 않아요.')
    expect(wait.textContent).toContain('0 / 2명')
    expect(wait.textContent).toContain('다른 탭으로 옮겨도 입력은 PC에서 계속돼요. 결과는 끝난 뒤 [자료 불러오기]를 누르면 환자 목록에 보여요.')
    expect(wait.textContent).not.toContain('메모 표')
    expect(worker.of('buildInputBatch').at(-1)).toMatchObject({ what: 'selection' })
    await act(async () => progress.fn?.({ id: 'x', done: 1, total: 3 }))
    const run = screen.getByRole('status', { name: '입력 진행' })
    expect(run.textContent).toContain('입력 중')
    expect(run.textContent).toContain('1 / 3명')
    expect(run.textContent).toContain('다른 탭으로 옮겨도 입력은 PC에서 계속돼요. 결과는 끝난 뒤 [자료 불러오기]를 누르면 환자 목록에 보여요.')
    expect(run.textContent).not.toContain('가상환자')
    expect(run.textContent).not.toContain('지금:')
  })

  it('AC-018.3: 묻지 않기가 켜져 있으면 바로 입력 중이다', async () => {
    const { user } = await toMemo(memoView({ noAsk: true }))
    await user.click(inputButton())
    const run = await screen.findByRole('status', { name: '입력 진행' })
    expect(run.textContent).toContain('입력 중')
    expect(run.textContent).toContain('0 / 2명')
  })

  it('AC-018.8: 입력 중에는 방식을 바꿀 수 없다', async () => {
    const { user } = await toMemo()
    await user.click(inputButton())
    expect(await screen.findByText('입력이 끝난 뒤 입력 방식을 바꿔 주세요')).toBeTruthy()
  })

  it('AC-018.23: 0명이면 흐리고 눌러도 부르지 않고 안내를 다시 보인다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [], problem: '지금 입력할 수 있는 사람이 없어요. 아래 빠지는 이유를 확인해 주세요.', left: [{ reason: 'unread', rows: [row('a', { chip: null })] }] }
    const { user, worker } = await toMemo(view)
    const button = inputButton(0)
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await user.click(button)
    expect(worker.of('buildInputBatch')).toEqual([])
    expect(screen.getAllByText('지금 입력할 수 있는 사람이 없어요. 아래 빠지는 이유를 확인해 주세요.').length).toBeGreaterThan(0)
  })

  it.each([
    ['설정 변경 띠', { stale: true, stuck: false, blocked: false }, '[다시 점검]을 누른 뒤에 눌러 주세요.'],
    ['쓰다 멈춘 사람', { stale: false, stuck: true, blocked: false }, '쓰다 멈춘 사람을 먼저 확인해 주세요.'],
    ['기관기호 안내', { stale: false, stuck: false, blocked: true }, '저장이 막혀 있는 동안에는 입력할 수 없어요.'],
    ['셋이 겹치면 기관기호 안내', { stale: true, stuck: true, blocked: true }, '저장이 막혀 있는 동안에는 입력할 수 없어요.'],
    ['둘이 겹치면 쓰다 멈춘 사람', { stale: true, stuck: true, blocked: false }, '쓰다 멈춘 사람을 먼저 확인해 주세요.'],
  ])('AC-018.3: 막힌 까닭의 옆 글: %s', async (_, { stale, stuck, blocked }, text) => {
    db.hospital = { phrases: {}, dx_links: [] }
    const link = blocked ? refusedStore() : bridge()
    const { user } = await toMemo(memoView({ stuck: stuck ? STUCK : null }), link)
    if (stale) {
      db.hospital = { phrases: { changed: true }, dx_links: [] }
      await act(async () => {
        window.dispatchEvent(new Event('focus'))
      })
      await screen.findByRole('button', { name: '다시 점검' })
    }
    expect(within(toolbar()).getByText(text)).toBeTruthy()
    expect(inputButton().disabled).toBe(true)
    void user
  })

  it('design 6-5: [비트에 입력] 직전에 설정을 다시 읽어 바뀌었으면 보내지 않고 띠를 띄운다. [다시 점검] 뒤 다시 눌린다', async () => {
    db.hospital = { phrases: {}, dx_links: [] }
    const { user, worker } = await toMemo()
    db.hospital = { phrases: { changed: true }, dx_links: [] }
    await user.click(inputButton())
    const recheck = await screen.findByRole('button', { name: '다시 점검' })
    expect(worker.of('buildInputBatch')).toEqual([])
    expect(inputButton().disabled).toBe(true)
    await user.click(recheck)
    await waitFor(() => expect(worker.of('check')).toHaveLength(2))
    await waitFor(() => expect(screen.queryByRole('button', { name: '다시 점검' })).toBeNull())
    expect(screen.getByRole('region', { name: '입력 방식' })).toBeTruthy()
    await waitFor(() => expect(inputButton().disabled).toBe(false))
  })

  it('design 6-5: 설정 변경 띠는 화면 맨 위에 있고 메모 칸과 점검 결과 둘 다에 있다', async () => {
    db.hospital = { phrases: {}, dx_links: [] }
    const { user } = await toMemo()
    db.hospital = { phrases: { changed: true }, dx_links: [] }
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    const band = (await screen.findByRole('button', { name: '다시 점검' })).closest('[role=status]')!
    const panel = screen.getByRole('region', { name: '입력 방식' })
    expect(band.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /점검 결과/ }))
    expect(screen.getByRole('button', { name: '다시 점검' })).toBeTruthy()
  })
})

describe('AC-018.3 두 번 누르기', () => {
  it('AC-018.3: 설정을 다시 읽는 사이 또 눌러도 묶음은 한 번만 시킨다', async () => {
    const { user, worker } = await toMemo()
    let release = () => {}
    db.gate = new Promise((resolve) => {
      release = resolve
    })
    const button = inputButton()
    await user.click(button)
    await user.click(button)
    db.gate = null
    await act(async () => release())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(worker.of('buildInputBatch')).toHaveLength(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AC-018.2 저장하지 못한 글', () => {
  it('AC-018.2: 저장 실패 뒤 [자료 불러오기]를 해도 고친 글을 지키라고 Worker에 알린다', async () => {
    const { user, worker } = await toMemo()
    await act(async () => worker.emit({ type: 'memoSave', ok: false, code: 'E-STORE-FAILED', blocked: false }))
    await user.click(screen.getByRole('button', { name: /날짜 고르기/ }))
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await screen.findByRole('button', { name: '다음: 메모 확인' })
    expect(worker.of('loadStart').at(-1)).toMatchObject({ keepEdits: true })
  })

  it('AC-018.2: [멈추기]를 눌러도 고친 글을 지키라고 Worker에 알린다', async () => {
    const hold = new Promise<{ id: string; count: number }>(() => {})
    const { user, worker } = await toMemo(memoView(), (() => {
      const link = bridge()
      const original = link.stream.getMockImplementation()!
      let calls = 0
      link.stream.mockImplementation((cmd: string, args: unknown) => {
        if (cmd === 'claim.month' && ++calls === 2) return hold
        return original(cmd, args)
      })
      return link
    })())
    await user.click(screen.getByRole('button', { name: /날짜 고르기/ }))
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await user.click(await screen.findByRole('button', { name: '멈추기' }))
    expect(worker.of('loadStart').at(-1)).toMatchObject({ keepEdits: true })
  })
})

describe('AC-19705.4 늘 연결이 켜진 PC의 [비트에 입력]', () => {
  const PHONE_EDITED = '폰에서 고친 글이 있어 새로 불러왔어요. 확인하고 다시 눌러 주세요.'
  const ALWAYS: ScreenPhoneHost = { host: { on: true, phase: 'up', say: null, age: null, code: null }, code: null, act: async () => undefined }
  const stores = (worker: ReturnType<typeof fakeWorker>) => worker.of('loadPart').filter((m) => m.part === 'store').length
  /** 입력을 시작하며 Worker에 간 것의 차례 */
  const steps = (worker: ReturnType<typeof fakeWorker>, from: number) => worker.posted.slice(from).map((m) => m.type).filter((type) => type === 'inputPlan' || type === 'loadPart' || type === 'buildInputBatch')

  it('AC-19705.4: 보내기 직전에 저장된 작업을 다시 읽는다. 달라진 것이 없으면 그대로 넣는다', async () => {
    const { user, worker, link } = await toMemo(memoView(), bridge(), VIEW, { always: ALWAYS })
    const from = worker.posted.length
    const reads = link.stream.mock.calls.length
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(link.stream.mock.calls.slice(reads)).toEqual([['store.load', { months: ['2026-10'] }]])
    expect(steps(worker, from)).toEqual(['inputPlan', 'loadPart', 'buildInputBatch'])
    const [plan] = worker.of('inputPlan')
    const [batch] = worker.of('buildInputBatch')
    expect(batch).toMatchObject({ what: 'selection', planned: true })
    expect(plan).toEqual({ type: 'inputPlan', what: batch.what, selection: batch.selection })
    expect(screen.queryByText(PHONE_EDITED)).toBeNull()
  })

  it('AC-19705.4: 다시 읽는 동안 또 눌러도 한 번이다', async () => {
    let open = () => {}
    let held = false
    const link = bridge({ store: async (args) => {
      if (held && args.months) await new Promise<void>((resolve) => { open = resolve })
      return { id: `store-${Math.random()}`, count: 1 }
    } })
    const { user, worker } = await toMemo(memoView(), link, VIEW, { always: ALWAYS })
    held = true
    fireEvent.click(inputButton())
    await waitFor(() => expect(worker.of('inputPlan')).toHaveLength(1))
    await user.click(inputButton())
    fireEvent.click(inputButton())
    expect(worker.of('buildInputBatch')).toHaveLength(0)
    await act(async () => open())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(worker.of('inputPlan')).toHaveLength(1)
    expect(worker.of('buildInputBatch')).toHaveLength(1)
  })

  it('AC-19705.4: 폰에서 고친 글이 있으면 아무도 넣지 않고 새 글을 보이며 알린다. 이 화면에서 전에 고친 글이 칸에 남아 새 글을 가리지 않는다. 다시 누르면 알림을 거두고 넣는다', async () => {
    // 두 번째 store(달 칸)부터 폰에서 고친 글이다
    let base = Number.POSITIVE_INFINITY
    const view: ScreenView = (posted) => {
      const count = posted.filter((m) => m.type === 'loadPart' && m.part === 'store').length
      return count > base ? memoView({ targets: { ...memoView().targets, batch: [row('a', { text: '폰에서 고친 메모' }), row('b')] } }) : live(memoView())(posted)
    }
    const { user, worker, link } = await toMemo(view, bridge(), VIEW, { always: ALWAYS })
    await openMemo(user)
    const box = screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' })
    fireEvent.change(box, { target: { value: '이 화면에서 고친 메모' } })
    fireEvent.blur(box)
    await waitFor(() => expect(worker.of('editMemo')).toHaveLength(1))
    base = stores(worker)
    memoAnswer.refuse = ['E-PHONE-CHANGED']
    const reads = link.stream.mock.calls.length
    await user.click(inputButton())
    const band = (await screen.findByText(PHONE_EDITED)).closest('[role="status"]')
    expect(band).not.toBeNull()
    expect(ourMemo()).toBe('폰에서 고친 메모')
    expect(screen.queryByRole('status', { name: '입력 진행' })).toBeNull()
    expect(screen.queryByText(/E-PHONE-CHANGED/)).toBeNull()
    // 폰이 그새 비트에 넣은 글도 다시 읽는다: 모르는 채로 다시 누르면 고친 글이 들어가지 못한다. 읽는 동안은 누를 수 없다
    expect(link.stream.mock.calls.slice(reads).map(([cmd]) => cmd)).toEqual(['store.load', 'claim.memos'])
    await waitFor(() => expect(inputButton().disabled).toBe(false))
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(screen.queryByText(PHONE_EDITED)).toBeNull()
  })

  it('AC-19705.4: 다시 읽지 못하면 넣지 않고 불러오기 오류와 [다시 불러오기]다', async () => {
    let broken = false
    const link = bridge({ store: () => (broken ? Promise.reject(new BridgeError('E-STORE-FAILED')) : Promise.resolve({ id: `store-${Math.random()}`, count: 1 })) })
    const { user, worker } = await toMemo(memoView(), link, VIEW, { always: ALWAYS })
    broken = true
    await user.click(inputButton())
    expect(await screen.findByText(/E-STORE-FAILED/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(worker.of('buildInputBatch')).toHaveLength(0)
    expect(inputButton().disabled).toBe(false)
  })

  it('AC-19705.4: [이어서 하기]도 같은 길이다. 달라졌으면 새 글이 보이는 메모 칸으로 돌아가 알린다', async () => {
    const { user, worker } = await toMemo(memoView(), bridge(), VIEW, { always: ALWAYS })
    await user.click(inputButton())
    await done(worker, inputResult({ status: 'stopped', code: 'E-INPUT-STOPPED', left: 1 }))
    memoAnswer.refuse = ['E-PHONE-CHANGED']
    const from = worker.posted.length
    await user.click(await screen.findByRole('button', { name: '이어서 하기' }))
    expect(await screen.findByText(PHONE_EDITED)).toBeTruthy()
    expect(steps(worker, from).slice(0, 3)).toEqual(['inputPlan', 'loadPart', 'buildInputBatch'])
    expect(worker.of('buildInputBatch').at(-1)).toMatchObject({ what: 'resume', planned: true })
    expect(rowNames()).toEqual(['가상환자a', '가상환자b'])
  })

  it('AC-19705.4: 늘 연결이 꺼져 있으면 지금처럼 바로 넣는다', async () => {
    const { user, worker, link } = await toMemo(memoView(), bridge(), VIEW, { always: { ...ALWAYS, host: { ...ALWAYS.host, on: false, phase: 'off' } } })
    const reads = link.stream.mock.calls.length
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(link.stream).toHaveBeenCalledTimes(reads)
    expect(worker.of('inputPlan')).toHaveLength(0)
    expect(worker.of('buildInputBatch')[0]).not.toHaveProperty('planned')
  })
})

describe('REQ-20604 · REQ-20605 컴퓨터끼리 맞추기', () => {
  const EDITED = '다른 곳에서 고친 글이 있어 새로 불러왔어요. 확인하고 다시 눌러 주세요.'
  const APART = '다른 컴퓨터와 맞추지 못했어요. 이 컴퓨터에 저장된 것만 보여요.'
  beforeEach(() => {
    lane.log = []
    lane.sync = null
    lane.state = { failed: false, version: 0 }
  })

  it('AC-20604.1: 불러오면 저장한 작업을 받은 뒤, 점검 앞에서 맞춘다', async () => {
    let at = -1
    const link = bridge()
    lane.sync = async () => void (at = link.stream.mock.calls.length)
    const { worker } = await toMemo(memoView(), link, VIEW, { share: 'poll' })
    expect(lane.log).toEqual(['sync 2026-10-28'])
    expect(link.stream.mock.calls[at - 1]).toEqual(['store.load', { settings: true }])
    expect(worker.of('check')).toHaveLength(1)
  })

  it('AC-20604.1: 맞추는 사이 [멈추기]를 누르면 점검하지 않는다', async () => {
    let go = () => {}
    lane.sync = () => new Promise<void>((resolve) => (go = resolve))
    const worker = fakeWorker(() => memoView())
    const link = bridge()
    render(<ClaimScreen channel={claimChannel(worker)} call={link.call as never} stream={link.stream as never} share="poll" />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await waitFor(() => expect(lane.log).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: '멈추기' }))
    await act(async () => go())
    expect(worker.of('check')).toHaveLength(0)
  })

  it('AC-20604.5: [비트에 입력]은 볼 것을 적어 두고 한 번 더 맞춘 뒤 보낸다. 달라진 것이 없으면 그대로 넣는다', async () => {
    const { user, worker, link } = await toMemo(memoView(), bridge(), VIEW, { share: 'poll' })
    const reads = link.stream.mock.calls.length
    lane.sync = async () => {
      expect(worker.of('inputPlan')).toHaveLength(1)
      expect(worker.of('buildInputBatch')).toHaveLength(0)
    }
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(lane.log).toHaveLength(2)
    expect(worker.of('buildInputBatch')[0]).toMatchObject({ planned: true })
    expect(link.stream).toHaveBeenCalledTimes(reads)
  })

  it('AC-20604.5: 볼 것은 설정을 다시 읽기 전에 적는다: 그 사이 저절로 맞춰 바뀐 글도 알아챈다', async () => {
    const { user, worker } = await toMemo(memoView(), bridge(), VIEW, { share: 'poll' })
    let open = () => {}
    db.gate = new Promise((resolve) => (open = resolve))
    await user.click(inputButton())
    expect(worker.of('inputPlan')).toHaveLength(1)
    expect(lane.log).toHaveLength(1) // 불러올 때 맞춘 것뿐이다
    await act(async () => open())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(worker.of('inputPlan')).toHaveLength(1)
  })

  it('AC-20604.8: 결과 화면의 [다시 하기] 수는 다른 컴퓨터에서 넣은 사람만큼 준다. 모두 넣었으면 단추가 없다', async () => {
    let now = memoView({ retry: 2 })
    const { user, worker } = await toMemo(() => now, bridge(), VIEW, { share: 'poll' })
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    const skipped = ['a', 'b'].map((key) => ({ key, date: '2026-10-28', month: '2026-10', name: `가상환자${key}`, chart: `9${key}`, result: '건너뜀', reason: '내원일 없음', retry: true }))
    await done(worker, inputResult({ retry: 2, skipped }))
    expect(await screen.findByRole('button', { name: '다시 하기 (2명)' })).toBeTruthy()
    now = memoView({ retry: 1 })
    await act(async () => lane.say({ failed: false, version: 1 }))
    expect(await screen.findByRole('button', { name: '다시 하기 (1명)' })).toBeTruthy()
    now = memoView({ retry: 0 })
    await act(async () => lane.say({ failed: false, version: 2 }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /다시 하기 \(/ })).toBeNull())
  })

  it('AC-20604.5: 다른 컴퓨터에서 고친 사람이 있으면 아무도 넣지 않고 새 글을 보이며 알린다', async () => {
    let now = memoView()
    const { user } = await toMemo(() => now, bridge(), VIEW, { share: 'poll' })
    lane.sync = async () => {
      now = memoView({ targets: { ...memoView().targets, batch: [row('a', { text: '다른 컴퓨터에서 고친 메모' }), row('b')] } })
    }
    memoAnswer.refuse = ['E-PHONE-CHANGED']
    await user.click(inputButton())
    expect(await screen.findByText(EDITED)).toBeTruthy()
    await waitFor(() => expect(ourMemo()).toBe('다른 컴퓨터에서 고친 메모'))
    expect(screen.queryByRole('status', { name: '입력 진행' })).toBeNull()
  })

  it('AC-20604.4: 저절로 맞춰 바뀐 것이 있으면 목록을 새로 그린다. 전에 여기서 고친 글이 새 글을 가리지 않는다', async () => {
    let now = live(memoView())
    const { user, worker } = await toMemo((posted) => now(posted), bridge(), VIEW, { share: 'poll' })
    await openMemo(user)
    const box = screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' })
    // 글 칸에 손이 있는 동안에만 그 사람을 미룬다
    box.focus()
    expect(lane.editing?.()).toBe('a')
    fireEvent.change(box, { target: { value: '이 화면에서 고친 메모' } })
    fireEvent.blur(box)
    box.blur()
    expect(lane.editing?.()).toBeNull()
    await waitFor(() => expect(worker.of('editMemo')).toHaveLength(1))
    now = () => memoView({ targets: { ...memoView().targets, batch: [row('a', { text: '다른 컴퓨터에서 고친 메모' })] } })
    await act(async () => lane.say({ failed: false, version: 1 }))
    await waitFor(() => expect(rowNames()).toEqual(['가상환자a']))
    expect(ourMemo()).toBe('다른 컴퓨터에서 고친 메모')
  })

  it('AC-20604.4: 청구 탭이 보이는 동안 20초마다 맞춘다. 숨었거나 비트에 넣는 중이면 쉬고, 탭으로 돌아오면 바로 맞춘다', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const seen = vi.spyOn(document, 'visibilityState', 'get')
    try {
      const { user, unmount } = await toMemo(memoView(), bridge(), VIEW, { share: 'poll' })
      lane.log = []
      await act(async () => vi.advanceTimersByTime(20_000))
      expect(lane.log).toEqual(['poll 2026-10-28'])
      seen.mockReturnValue('hidden')
      await act(async () => vi.advanceTimersByTime(40_000))
      expect(lane.log).toHaveLength(1)
      seen.mockReturnValue('visible')
      fireEvent(document, new Event('visibilitychange'))
      expect(lane.log).toHaveLength(2)
      await user.click(inputButton())
      await screen.findByRole('status', { name: '입력 진행' })
      lane.log = []
      await act(async () => vi.advanceTimersByTime(40_000))
      expect(lane.log).toEqual([])
      unmount()
      vi.advanceTimersByTime(40_000)
      expect(lane.log).toEqual([])
    } finally {
      seen.mockRestore()
      vi.useRealTimers()
    }
  })

  it('AC-20604.6: 늘 연결의 이어 주는 쪽(once)은 불러올 때 맞추고 저절로는 맞추지 않는다', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      await toMemo(memoView(), bridge(), VIEW, { share: 'once' })
      await act(async () => vi.advanceTimersByTime(60_000))
      expect(lane.log).toEqual(['sync 2026-10-28'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('AC-20605.1: 못 맞췄으면 그렇다고 알리고 점검 · 입력은 지금처럼 된다. 다시 되면 안내가 없어진다', async () => {
    lane.state = { failed: true, version: 0 }
    const { user } = await toMemo(memoView(), bridge(), VIEW, { share: 'poll' })
    expect(screen.getByText(APART).closest('[role="status"]')).toBeTruthy()
    await act(async () => lane.say({ failed: false, version: 0 }))
    expect(screen.queryByText(APART)).toBeNull()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
  })

  it('AC-20605.3: 맞추지 않는 화면(체험판 · 관리자 보기)은 지금 그대로다', async () => {
    lane.state = { failed: true, version: 0 }
    const { user, worker } = await toMemo()
    expect(screen.queryByText(APART)).toBeNull()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(lane.log).toEqual([])
    expect(worker.of('buildInputBatch')[0]).not.toHaveProperty('planned')
  })
})

describe('AC-018.4 취소', () => {
  it('AC-018.4: 취소면 입력 방식으로 돌아가 위 띠에 안내한다', async () => {
    const { user, worker } = await toMemo()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await done(worker, inputResult({ status: 'cancelled' }))
    expect(await screen.findByText('입력하지 않았어요')).toBeTruthy()
    expect(screen.getByText('비트에는 아무것도 들어가지 않았어요.')).toBeTruthy()
    expect(screen.getByRole('region', { name: '입력 방식' })).toBeTruthy()
    expect(screen.queryByText(/묻지 않기는 켜지지 않았어요/)).toBeNull()
  })

  it('AC-018.21: 결과가 다 오지 않으면 E-CLAIM-PARTIAL과 [다시 불러오기]다', async () => {
    const { user, worker } = await toMemo()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await act(async () => worker.emit({ type: 'inputDone', run: lastRun(worker), ok: false, code: 'E-CLAIM-PARTIAL' }))
    expect((await screen.findByRole('alert')).textContent).toContain('오류 번호 E-CLAIM-PARTIAL')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
  })

  it('AC-018.4: 끝나면 입력 방식 칸과 목록이 접히고 [입력 방식으로 돌아가기]가 있다', async () => {
    const { user, worker } = await toMemo()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await done(worker, inputResult({ done: [{ key: 'a', date: '2026-10-28', month: '2026-10', name: '가상환자a', chart: '9a', result: '완료', reason: '입력', memo: '글', retry: false }] }))
    await screen.findByRole('button', { name: '입력 방식으로 돌아가기' })
    expect(screen.queryByRole('region', { name: '입력 방식' })).toBeNull()
    expect(screen.queryByRole('region', { name: '환자 목록' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '입력 방식으로 돌아가기' }))
    expect(screen.getByRole('region', { name: '입력 방식' })).toBeTruthy()
  })
})

describe('AC-018.12 확인 표시 알림', () => {
  const marked = (batch: TargetRow[]) => {
    const view = memoView()
    view.targets = { ...view.targets, batch, left: [{ reason: 'mark', rows: [row('m1', { unfinished: true, chip: null }), row('m2', { unfinished: true, chip: null })] }] }
    return view
  }

  it('AC-018.12: 누르면 몇 명·누구인지 알리고 [빼고 N명 입력]·[먼저 고치기]·[닫기]가 있다', async () => {
    const { user, worker } = await toMemo(marked([row('a')]))
    await user.click(inputButton(1))
    const dialog = screen.getByRole('dialog', { name: '메모에 확인 표시가 남은 사람이 2명 있어요' })
    expect(dialog.textContent).toContain('가상환자m1, 가상환자m2')
    expect(dialog.textContent).toContain('메모에 확인 표시가 남아 있으면 비트에 넣지 않아요. 고치면 다시 들어가요.')
    expect(worker.of('buildInputBatch')).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: '빼고 1명 입력' }))
    expect(worker.of('buildInputBatch')).toHaveLength(1)
  })

  it('AC-3107.1: [먼저 고치기]는 첫 사람을 골라 그 사람의 고치는 칸을 열고 입력하지 않는다', async () => {
    const { user, worker } = await toMemo(marked([row('a')]))
    await user.click(inputButton(1))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '먼저 고치기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(shown()).toBe('가상환자m1')
    expect(rowOf('가상환자m1').getAttribute('aria-current')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '가상환자m1 우리 메모 고치기' }))
    expect(worker.of('buildInputBatch')).toEqual([])
  })

  it('AC-018.12·AC-018.23: 남는 사람이 없으면 [빼고 N명 입력]이 없다. 8명을 넘으면 나머지는 수로 적는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [], left: [{ reason: 'mark', rows: Array.from({ length: 10 }, (_, i) => row(`m${i}`, { unfinished: true, chip: null })) }] }
    const { user } = await toMemo(view)
    await user.click(inputButton(0))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: /빼고/ })).toBeNull()
    expect(dialog.textContent).toContain('외 2명')
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '먼저 고치기' }))
  })

  it('AC-018.12: 남는 사람이 있으면 [빼고 N명 입력]에 초점이 간다', async () => {
    const { user } = await toMemo(marked([row('a')]))
    await user.click(inputButton(1))
    expect(document.activeElement).toBe(within(screen.getByRole('dialog')).getByRole('button', { name: '빼고 1명 입력' }))
  })
})

describe('AC-018.16 쓰다 멈춘 사람', () => {
  const stuck = (over: Partial<StuckView> = {}) => memoView({ stuck: { ...STUCK, ...over } })

  it('AC-018.16: 띠에 제목·수·안내와 두 단추가 있고 [비트에 입력]이 막힌다', async () => {
    await toMemo(stuck())
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect(band.textContent).toContain('1명')
    expect(band.textContent).toContain('비트에서 이 환자의 메모 칸을 직접 확인해 주세요')
    expect(band.textContent).toContain('가상환자쓰다')
    expect((within(band).getByRole('button', { name: '이어서 입력' }) as HTMLButtonElement).disabled).toBe(false)
    expect(inputButton().disabled).toBe(true)
  })

  it('AC-018.16: 두 단추의 묶음을 시킨다', async () => {
    const { user, worker } = await toMemo(stuck())
    await user.click(within(screen.getByRole('region', { name: '쓰다 멈춘 사람' })).getByRole('button', { name: '직접 확인했어요' }))
    await waitFor(() => expect(worker.of('buildInputBatch').at(-1)).toMatchObject({ what: 'byHand' }))
    await done(worker, inputResult({ status: 'cancelled' }))
    await user.click(within(await screen.findByRole('region', { name: '쓰다 멈춘 사람' })).getByRole('button', { name: '이어서 입력' }))
    await waitFor(() => expect(worker.of('buildInputBatch').at(-1)).toMatchObject({ what: 'continueStuck' }))
  })

  it('AC-018.16: [이어서 입력]이 stopped로 끝나도 두 단추가 남는다', async () => {
    const { user, worker } = await toMemo(stuck())
    await user.click(within(screen.getByRole('region', { name: '쓰다 멈춘 사람' })).getByRole('button', { name: '이어서 입력' }))
    await done(worker, inputResult({ status: 'stopped', code: 'E-INPUT-STOPPED', reason: '멈춘 까닭' }))
    const band = await screen.findByRole('region', { name: '쓰다 멈춘 사람' })
    expect(within(band).getByRole('button', { name: '이어서 입력' })).toBeTruthy()
    expect(within(band).getByRole('button', { name: '직접 확인했어요' })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('멈춘 까닭')
  })

  it('AC-018.16: 메모가 없는 사람이면 [이어서 입력]이 흐리고 [직접 확인했어요]가 파랗고 글이 있다', async () => {
    await toMemo(stuck({ canContinue: false, note: '넣을 메모가 없어 [이어서 입력]은 누를 수 없어요.', people: [{ ...STUCK.people[0], reason: 'nomemo' }] }))
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect((within(band).getByRole('button', { name: '이어서 입력' }) as HTMLButtonElement).disabled).toBe(true)
    expect(within(band).getByRole('button', { name: '직접 확인했어요' }).getAttribute('class')).toContain('bg-action')
    expect(band.textContent).toContain('넣을 메모가 없어 [이어서 입력]은 누를 수 없어요.')
    expect(band.textContent).toContain('이 진료에는 넣을 메모가 없어요.')
  })

  it('AC-018.16: 확인 표시·화면이 아는 같은 날이면 흐리고 도우미 글이다', async () => {
    const note = '이 환자는 입력에서 빠지는 사람이라 이어서 입력할 수 없습니다. 비트에서 메모 칸을 확인한 뒤 [직접 확인했어요]를 눌러 주세요.'
    await toMemo(stuck({ canContinue: false, note, people: [{ ...STUCK.people[0], reason: 'manual', sameDay: 2 }, { ...STUCK.people[0], key: 's2', reason: 'mark', text: '글 [부위 확인]' }] }))
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect(band.textContent).toContain(note)
    expect(band.textContent).toContain('직접 입력')
    expect(band.textContent).toContain('같은 날 진료 2건')
    expect(band.textContent).toContain('확인 필요')
    expect(band.textContent).toContain('[부위 확인]')
  })

  it('AC-018.16: 자료에 없는 진료는 날짜(모르면 달)와 비트에 열려 있는 환자의 안내이고 큰 글이 없다', async () => {
    await toMemo(stuck({ canContinue: false, big: false, note: '넣을 메모가 없어 [이어서 입력]은 누를 수 없어요.', people: [{ key: 'g1', state: 'noData', date: '2026-10-28', month: '2026-10', name: null, chart: null, rxNames: [], reason: null, text: '', sameDay: 1 }, { key: 'g2', state: 'noData', date: null, month: '2026-09', name: null, chart: null, rxNames: [], reason: null, text: '', sameDay: 1 }] }))
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect(band.textContent).not.toContain('비트에서 이 환자의 메모 칸을 직접 확인해 주세요')
    expect(band.textContent).toContain('10/28')
    expect(band.textContent).toContain('9월')
    expect(band.textContent).toContain('비트에 열려 있는 환자의 메모 칸을 확인해 주세요')
    expect(band.textContent).not.toContain('000000')
  })

  it('AC-018.16: 기간 밖이면 두 단추가 흐리고 [자료 불러오기]가 파랗고 그 기간을 불러온다', async () => {
    const away = { from: '2026-10-05', to: '2026-10-20' }
    const { user, worker } = await toMemo(stuck({ canContinue: false, canByHand: false, big: false, loadRange: away, people: [{ key: 'g1', state: 'outside', date: '2026-10-20', month: '2026-10', name: null, chart: null, rxNames: [], reason: null, text: '', sameDay: 1 }, { key: 'g2', state: 'outside', date: null, month: '2026-09', name: null, chart: null, rxNames: [], reason: null, text: '', sameDay: 1 }] }))
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect(band.textContent).toContain('이 날을 불러와 주세요')
    expect(band.textContent).toContain('이 달을 불러와 주세요')
    expect((within(band).getByRole('button', { name: '이어서 입력' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(band).getByRole('button', { name: '직접 확인했어요' }) as HTMLButtonElement).disabled).toBe(true)
    const load = within(band).getByRole('button', { name: '자료 불러오기' })
    expect(load.getAttribute('class')).toContain('bg-action')
    await user.click(load)
    await waitFor(() => expect(worker.of('check').at(-1)).toMatchObject({ visible: away }))
  })

  it('AC-018.16: 풀린 뒤 [비트에 입력]이 다시 눌린다', async () => {
    let current = stuck()
    const { user, worker } = await toMemo(() => current)
    expect(inputButton().disabled).toBe(true)
    await user.click(within(screen.getByRole('region', { name: '쓰다 멈춘 사람' })).getByRole('button', { name: '직접 확인했어요' }))
    current = memoView()
    await done(worker, inputResult({ status: 'finished' }))
    await user.click(await screen.findByRole('button', { name: '입력 방식으로 돌아가기' }))
    await waitFor(() => expect(inputButton().disabled).toBe(false))
    expect(screen.queryByRole('region', { name: '쓰다 멈춘 사람' })).toBeNull()
  })
})

describe('AC-018.17 기관기호 안내', () => {
  const LINES = ['등록한 기관기호가 바뀌어 이전 병원의 저장 파일이 남아 있어요', '지금은 이 PC에 저장되지 않아요. 고친 메모는 이 화면에 그대로 있어요.', '이 PC에 저장된 자료가 지금 등록한 병원(요양기관기호)과 달라요. 병원이 바뀌었으면 이 PC를 다시 등록해 주세요.', '오류 번호 E-BIT-HOSPITAL-MISMATCH']

  it('AC-018.17: store.load에서 받아도 멈추지 않고 목록과 세 줄의 글을 보이고, [다시 등록] 글과 지우는 단추가 없다', async () => {
    const { worker } = await toMemo(memoView(), refusedStore())
    const card = screen.getByRole('alert')
    for (const text of LINES) expect(card.textContent).toContain(text)
    expect(card.textContent).not.toContain('[다시 등록]')
    expect(screen.queryByRole('button', { name: /지우|처음부터/ })).toBeNull()
    expect(list()).toBeTruthy()
    expect(worker.of('storeBlock')).toEqual([{ type: 'storeBlock' }])
  })

  it('AC-018.17: 고른 사람의 고친 글이 저장되지 않았으면 우리 메모 칸 아래에 저장 안 됨을 보인다', async () => {
    await toMemo(memoView({ table: [tableRow('a', { edited: true, unsaved: true }), tableRow('b')] }), refusedStore())
    expect(within(detail()).getByText('저장 안 됨')).toBeTruthy()
  })

  it('AC-018.17: 안내가 떠 있는 동안 단추 넷([비트에 입력]·[이어서 입력]·[직접 확인했어요]·지난번 [다시 하기])이 막힌다', async () => {
    const view = memoView({ stuck: STUCK })
    view.targets = { ...view.targets, left: [{ reason: 'held', rows: [row('h')] }] }
    const { user } = await toMemo(view, refusedStore())
    await user.click(rowOf('가상환자h'))
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect((within(band).getByRole('button', { name: '이어서 입력' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(band).getByRole('button', { name: '직접 확인했어요' }) as HTMLButtonElement).disabled).toBe(true)
    expect(inputButton().disabled).toBe(true)
    expect((within(detail()).getByRole('button', { name: '다시 하기 (1명)' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-018.16·AC-018.17: 저장이 막혀 있어도 띠의 [자료 불러오기]는 눌린다(불러와야 풀린다)', async () => {
    const view = memoView({ stuck: { ...STUCK, canContinue: false, canByHand: false, big: false, loadRange: { from: '2026-10-05', to: '2026-10-20' }, people: [{ key: 'g1', state: 'outside', date: '2026-10-20', month: '2026-10', name: null, chart: null, rxNames: [], reason: null, text: '', sameDay: 1 }] } })
    await toMemo(view, refusedStore())
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect((within(band).getByRole('button', { name: '자료 불러오기' }) as HTMLButtonElement).disabled).toBe(false)
    expect((within(band).getByRole('button', { name: '이어서 입력' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(band).getByRole('button', { name: '직접 확인했어요' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-018.17: 안내가 떠 있는 동안 결과 화면의 [이어서 하기]·[다시 하기]도 막힌다', async () => {
    const { user, worker } = await toMemo()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await done(worker, inputResult({ status: 'stopped', code: 'E-INPUT-STOPPED', left: 1, retry: 1, skipped: [{ key: 'a', date: '2026-10-28', month: '2026-10', name: '가상환자a', chart: '9a', result: '건너뜀', reason: '내원일 없음', retry: true }] }))
    const resume = (await screen.findByRole('button', { name: '이어서 하기' })) as HTMLButtonElement
    expect(resume.disabled).toBe(false)
    await act(async () => worker.emit({ type: 'memoSave', ok: false, code: 'E-BIT-HOSPITAL-MISMATCH', blocked: true }))
    expect(resume.disabled).toBe(true)
    expect((screen.getByRole('button', { name: '다시 하기 (1명)' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-018.17: 안내가 떠 있는 동안 [비트에 입력]을 눌러도 확인 표시 알림([빼고 N명 입력])이 뜨지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'mark', rows: [row('m1', { unfinished: true, chip: null })] }] }
    const { user, worker } = await toMemo(view, refusedStore())
    await user.click(inputButton())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(worker.of('buildInputBatch')).toEqual([])
  })

  it('AC-018.17: [자료 불러오기]가 또 거절되면 안내가 남고 고친 메모를 지키라고 Worker에 알린다', async () => {
    const { user, worker } = await toMemo(memoView(), refusedStore())
    await user.click(screen.getByRole('button', { name: /날짜 고르기/ }))
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await screen.findByRole('button', { name: '다음: 메모 확인' })
    expect(screen.getByRole('alert').textContent).toContain('이전 병원')
    expect(worker.of('loadStart').at(-1)).toMatchObject({ keepEdits: true })
  })

  it('AC-018.17: 달 칸의 store.load가 성공하면 안내가 사라지고 단추가 돌아온다', async () => {
    let block = true
    const link = bridge({ store: (args) => (args.months && block ? Promise.reject(new BridgeError('E-BIT-HOSPITAL-MISMATCH')) : Promise.resolve({ id: `s${Math.random()}`, count: 1 })) })
    const { user } = await toMemo(memoView(), link)
    expect(inputButton().disabled).toBe(true)
    block = false
    await user.click(screen.getByRole('button', { name: /날짜 고르기/ }))
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await user.click(await screen.findByRole('button', { name: '다음: 메모 확인' }))
    await waitFor(() => expect(inputButton().disabled).toBe(false))
    expect(screen.queryByText(/이전 병원/)).toBeNull()
  })

  it('AC-018.17: store.save가 거절되면 그때부터 같은 안내다', async () => {
    const { worker } = await toMemo()
    await act(async () => worker.emit({ type: 'memoSave', ok: false, code: 'E-BIT-HOSPITAL-MISMATCH', blocked: true }))
    expect(screen.getByRole('alert').textContent).toContain('이전 병원')
    expect(inputButton().disabled).toBe(true)
    expect(screen.queryByRole('button', { name: '다시 저장' })).toBeNull()
  })

  it('AC-018.17: settings.dat의 같은 번호면 안내가 없고 [비트에 입력]이 눌린다', async () => {
    const link = bridge({ store: (args) => (args.settings ? Promise.reject(new BridgeError('E-BIT-HOSPITAL-MISMATCH')) : Promise.resolve({ id: 'store', count: 1 })) })
    await toMemo(memoView(), link)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(inputButton().disabled).toBe(false)
  })
})

describe('AC-018.18·AC-6607.4 병원 문구 없음', () => {
  it('AC-018.18·AC-6607.4: 메모·[비트에 입력]이 없고 파란 안내에 번호가 없다. 점검 결과는 그대로다', async () => {
    const view = memoView({ memoBlocked: 'E-MEMO-NO-SETTINGS', table: [] })
    view.targets = { ...view.targets, batch: [] }
    const worker = fakeWorker(() => view, { ...VIEW, memoBlocked: 'E-MEMO-NO-SETTINGS' })
    const link = bridge()
    render(<ClaimScreen channel={claimChannel(worker)} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await user.click(await screen.findByRole('button', { name: '다음: 메모 확인' }))
    const info = await screen.findByRole('status', { name: '병원 문구 없음' })
    expect(info.textContent).toContain('병원 문구가 아직 없어요')
    expect(info.textContent).toContain('설정 → 병원 문구에서 처음 질문을 하거나 기본 문구로 바로 시작해 주세요.')
    expect(info.textContent).not.toContain('오류 번호')
    expect(info.getAttribute('class')).toContain('bg-accent-soft')
    expect(screen.queryByRole('button', { name: /비트에 입력 \(/ })).toBeNull()
    expect(screen.queryByRole('table', { name: '메모' })).toBeNull()
    expect(screen.queryByRole('region', { name: '환자 목록' })).toBeNull()
    await user.click(screen.getByRole('button', { name: /점검 결과/ }))
    expect(screen.getByRole('heading', { level: 2, name: '환자' })).toBeTruthy()
  })
})

describe('AC-6607.4 잠금 칸 [설정으로 가기]', () => {
  it("AC-6607.4: 병원 문구가 없는 병원의 메모 칸 잠금 글은 E-MEMO-NO-SETTINGS 글 그대로이고 [설정으로 가기] 링크(/settings)가 있다. '처음 질문을 먼저' 글은 없다", async () => {
    const view = memoView({ memoBlocked: 'E-MEMO-NO-SETTINGS', table: [] })
    view.targets = { ...view.targets, batch: [] }
    const worker = fakeWorker(() => view, { ...VIEW, memoBlocked: 'E-MEMO-NO-SETTINGS' })
    const link = bridge()
    render(<ClaimScreen channel={claimChannel(worker)} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '자료 불러오기' }))
    await user.click(await screen.findByRole('button', { name: '다음: 메모 확인' }))
    const info = await screen.findByRole('status', { name: '병원 문구 없음' })
    expect(within(info).getByText('병원 문구가 아직 없어요')).toBeTruthy()
    expect(within(info).getByText('설정 → 병원 문구에서 처음 질문을 하거나 기본 문구로 바로 시작해 주세요.')).toBeTruthy()
    const go = within(info).getByRole('link', { name: '설정으로 가기' })
    expect(go.getAttribute('href')).toBe('/settings')
    expect(info.textContent).not.toMatch(/처음 질문을 먼저|오류 번호/)
    expect(screen.queryByRole('region', { name: '입력 방식' })).toBeNull()
  })
})

describe('AC-6611.1 뒤에 붙이기', () => {
  const diffRow = row('d', { compare: '다름', inBit: '비트 글 d', declined: true, chip: null })
  /** 가짜 Worker: [뒤에 붙이기](memoApprove 'append')를 받으면 그 사람을 입력할 사람으로 옮기고 appended(본 비트 메모)를 싣는다. [바꾸지 않기]면 다시 다른 메모 있음이다 */
  const appendView = (): ScreenView => (posted) => {
    const last = posted.filter((m): m is Extract<PrecheckFromScreen, { type: 'memoApprove' }> => m.type === 'memoApprove' && m.visitKey === 'd').at(-1)
    const base = memoView()
    if (last?.approved === 'append') {
      const moved: TargetRow = { ...diffRow, chip: '메모 바꿈', appended: '비트 글 d' }
      delete moved.declined
      return { ...base, targets: { ...base.targets, batch: [...base.targets.batch, moved], left: [] } }
    }
    return { ...base, targets: { ...base.targets, left: [{ reason: 'diff', rows: [diffRow] }] } }
  }
  const inDetail = (name: string) => within(detail()).queryByRole('button', { name }) as HTMLButtonElement | null

  it('AC-6611.1: 도우미가 0.12.0이면 [이 메모로 바꾸기] 옆에 [뒤에 붙이기]가 있고, 누르면 그 환자는 입력할 사람으로 가 표시는 메모 뒤에 붙임·단추는 [바꾸지 않기]다', async () => {
    const { user, worker } = await toMemo(appendView(), bridge(), VIEW, { helperVersion: '0.12.0' })
    await user.click(rowOf('가상환자d'))
    await waitFor(() => expect(inDetail('뒤에 붙이기')?.disabled).toBe(false))
    expect(inDetail('이 메모로 바꾸기')!.nextElementSibling).toBe(inDetail('뒤에 붙이기'))
    await user.click(inDetail('뒤에 붙이기')!)
    expect(worker.of('memoApprove').at(-1)).toEqual({ type: 'memoApprove', visitKey: 'd', approved: 'append' })
    await screen.findByRole('button', { name: '비트에 입력 (3명)' })
    await waitFor(() => expect(within(detail()).getByText('입력할 사람 3 / 3')).toBeTruthy())
    expect(shown()).toBe('가상환자d')
    expect(within(detail()).getByText('메모 뒤에 붙임')).toBeTruthy()
    expect(inDetail('뒤에 붙이기')).toBeNull()
    expect(inDetail('이 메모로 바꾸기')).toBeNull()
    await user.click(inDetail('바꾸지 않기')!)
    expect(worker.of('memoApprove').at(-1)).toEqual({ type: 'memoApprove', visitKey: 'd', approved: false })
    await screen.findByRole('button', { name: '비트에 입력 (2명)' })
  })

  it.each([['0.11.0'], ['0.12'], [undefined]])('AC-6611.1: 도우미 판이 %s(0.12.0보다 옛 판·모름)이면 [뒤에 붙이기]가 없고 [이 메모로 바꾸기]는 그대로다', async (helperVersion) => {
    const { user } = await toMemo(appendView(), bridge(), VIEW, helperVersion === undefined ? {} : { helperVersion })
    await user.click(rowOf('가상환자d'))
    await waitFor(() => expect(inDetail('이 메모로 바꾸기')?.disabled).toBe(false))
    expect(inDetail('뒤에 붙이기')).toBeNull()
  })

  it('AC-6611.1: 도우미가 0.12.0보다 새 판이어도 [뒤에 붙이기]가 있다', async () => {
    const { user } = await toMemo(appendView(), bridge(), VIEW, { helperVersion: '0.13.2' })
    await user.click(rowOf('가상환자d'))
    expect(await within(detail()).findByRole('button', { name: '뒤에 붙이기' })).toBeTruthy()
  })
})

describe('AC-018.3 다섯 단계', () => {
  it('AC-018.3: 다섯 단계가 보이고 입력 중에는 앞 단계로 갈 수 없다', async () => {
    const { user } = await toMemo()
    for (const name of [/날짜 고르기/, /점검 결과/, /메모 확인/, /비트에 입력$/, /입력 결과/]) expect(screen.getAllByRole('button', { name }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /메모 확인$/ }).getAttribute('aria-current')).toBe('step')
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    expect((screen.getByRole('button', { name: /점검 결과/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('button', { name: /비트에 입력$/ }).getAttribute('aria-current')).toBe('step')
  })
})

describe('AC-018.22 묻지 않기 띠', () => {
  it('AC-018.22: 켜져 있으면 위 띠로 알리고 끄는 단추가 없다', async () => {
    await toMemo(memoView({ noAsk: true }))
    expect(screen.getByText('묻지 않기 켜짐: PC 확인 창 없이 바로 시작해요')).toBeTruthy()
    expect(screen.getByText('[비트에 입력]을 누르면 아래 목록 그대로 들어가요. [바꾸지 않기]를 누른 사람과 확인 표시가 남은 메모는 넣지 않아요. 끄려면 청구 창을 닫았다가 다시 여세요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /청구 창|끄기/ })).toBeNull()
  })

  it('AC-018.22: 켜져 있어도 [바꾸지 않기]가 눌린다', async () => {
    const view = memoView({ noAsk: true })
    view.targets = { ...view.targets, batch: [row('d', { compare: '다름', inBit: '비트 글', replaces: '비트 글', chip: '메모 바꿈' })], replacing: 1 }
    const { user, worker } = await toMemo(view)
    await user.click(screen.getByRole('button', { name: '바꾸지 않기' }))
    expect(worker.of('memoApprove').at(-1)).toMatchObject({ visitKey: 'd', approved: false })
  })
})

describe('AC-018.24 비트 메모 읽기', () => {
  const pending = () => {
    const calls: { resolve(id: string): void; reject(code: string): void }[] = []
    return { calls, memos: () => new Promise<{ id: string; count: number }>((resolve, reject) => calls.push({ resolve: (id) => resolve({ id, count: 1 }), reject: (code) => reject(new BridgeError(code)) })) }
  }
  const slowAfterFirst = () => {
    let first = true
    const gate = pending()
    return () => {
      if (first) {
        first = false
        return Promise.resolve({ id: 'first', count: 1 })
      }
      return gate.memos()
    }
  }

  it('AC-018.24: 읽는 동안 단추 넷([비트에 입력]·[이어서 입력]·[직접 확인했어요]·지난번 [다시 하기])이 막힌다', async () => {
    const view = memoView({ stuck: STUCK })
    view.targets = { ...view.targets, left: [{ reason: 'held', rows: [row('h')] }] }
    const { user } = await toMemo(view, bridge({ memos: slowAfterFirst() }))
    await user.click(rowOf('가상환자h')) // 처음 고르면 저절로 읽는다(AC-3102.5)
    expect(screen.getByRole('button', { name: '비트 메모 불러오는 중…' })).toBeTruthy()
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect((within(band).getByRole('button', { name: '이어서 입력' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(band).getByRole('button', { name: '직접 확인했어요' }) as HTMLButtonElement).disabled).toBe(true)
    expect(inputButton().disabled).toBe(true)
    expect((within(detail()).getByRole('button', { name: '다시 하기 (1명)' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-018.24: 읽는 동안 띠의 [자료 불러오기]도 막힌다', async () => {
    const view = memoView({ stuck: { ...STUCK, canContinue: false, canByHand: false, big: false, loadRange: { from: '2026-10-05', to: '2026-10-20' }, people: [{ key: 'g1', state: 'outside', date: '2026-10-20', month: '2026-10', name: null, chart: null, rxNames: [], reason: null, text: '', sameDay: 1 }] } })
    const { user } = await toMemo(view, bridge({ memos: slowAfterFirst() }))
    await user.click(screen.getByRole('button', { name: '비트 메모 전체 불러오기' }))
    const band = screen.getByRole('region', { name: '쓰다 멈춘 사람' })
    expect((within(band).getByRole('button', { name: '자료 불러오기' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-018.24: 읽는 동안 [비트에 입력]을 눌러도 확인 표시 알림이 뜨지 않는다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, left: [{ reason: 'mark', rows: [row('m1', { unfinished: true, chip: null })] }] }
    const { user } = await toMemo(view, bridge({ memos: slowAfterFirst() }))
    await user.click(screen.getByRole('button', { name: '비트 메모 전체 불러오기' }))
    await user.click(inputButton())
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('AC-013.6 다른 탭에 다녀올 때', () => {
  it('AC-013.6: 메모 칸에서 떠났다 돌아오면 메모 칸이고 Worker의 달을 버리지 않는다', async () => {
    const { worker, channel, link, unmount } = await toMemo()
    const before = worker.of('loadStart').length
    unmount()
    expect(worker.of('loadStart')).toHaveLength(before)
    render(<ClaimScreen channel={channel} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} />)
    expect(await screen.findByRole('region', { name: '입력 방식' })).toBeTruthy()
    expect(worker.of('loadStart')).toHaveLength(before)
  })

  it.each([
    ['확인 기다리는 중', false],
    ['입력 중', true],
  ])('AC-013.6: %s에 떠나면 사람과 기관기호를 알아도 맡긴 결과가 없고 keepEdits 없는 loadStart만 가며 돌아와도 결과를 그리지 않는다', async (stage, progressed) => {
    const { worker, channel, link, unmount, user } = await toMemo()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    if (progressed) await act(async () => progress.fn?.({ id: 'x', done: 1, total: 2 }))
    expect(screen.getByRole('status', { name: '입력 진행' }).textContent).toContain(stage)
    expect(channel.kept()).not.toBeNull() // 사람과 기관기호를 알아 맡겨 둔 결과가 있었다
    const before = worker.of('loadStart').length
    const reads = link.stream.mock.calls.length
    unmount()
    expect(worker.of('loadStart')).toHaveLength(before + 1)
    expect(worker.of('loadStart').at(-1)).not.toHaveProperty('keepEdits')
    expect(link.stream.mock.calls).toHaveLength(reads) // stream 없이 loadStart만 간다
    expect(channel.kept()).toBeNull()
    expect(channel.keptMemo()).toBeNull()
    render(<ClaimScreen channel={channel} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} />)
    expect(await screen.findByRole('button', { name: '자료 불러오기' })).toBeTruthy()
    expect(screen.queryByRole('status', { name: '입력 진행' })).toBeNull()
    expect(screen.queryByRole('region', { name: '입력 방식' })).toBeNull()
    expect(screen.queryByRole('region', { name: '환자 목록' })).toBeNull()
    expect(screen.queryByText(/가상환자/)).toBeNull()
    expect(link.stream.mock.calls).toHaveLength(reads)
  })

  it('AC-013.6: 다녀와서 고칠 글이 저장되지 않았으면 다시 저장을 시킨다', async () => {
    const view = memoView({ table: [tableRow('a', { unsaved: true, edited: true }), tableRow('b')] })
    const { worker, channel, link, unmount } = await toMemo(view)
    unmount()
    const before = worker.of('memoSaveRetry').length
    render(<ClaimScreen channel={channel} call={link.call as never} stream={link.stream as never} onProgress={link.onProgress as never} />)
    await screen.findByRole('region', { name: '입력 방식' })
    await waitFor(() => expect(worker.of('memoSaveRetry').length).toBeGreaterThan(before))
  })
})

describe('AC-9314.2 입력 결과에서 날짜 목록으로', () => {
  it('AC-9314.2: 입력 결과의 [날짜 목록으로]를 누르면 날짜 단계로 가고 날짜 목록을 다시 읽는다', async () => {
    const { user, worker, link } = await toMemo()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await done(worker, inputResult({ done: [{ key: 'a', date: '2026-10-28', month: '2026-10', name: '가상환자a', chart: '9a', result: '완료', reason: '입력', memo: '글', retry: false }] }))
    const before = link.call.mock.calls.filter(([cmd]) => cmd === 'claim.dates').length
    await user.click(await screen.findByRole('button', { name: '날짜 목록으로' }))
    expect(await screen.findByRole('table', { name: '진료한 날짜' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '입력 도구' })).toBeNull()
    await waitFor(() => expect(link.call.mock.calls.filter(([cmd]) => cmd === 'claim.dates').length).toBe(before + 1))
    expect(screen.getByRole('button', { name: '날짜 고르기' }).getAttribute('aria-current')).toBe('step')
  })
})

describe('AC-9315.1 일하는 중에 도우미가 멈춤', () => {
  const STOPPED = errorInfo('E-HELPER-STOPPED')
  /** 그 자리 안내: 멈춤 글·번호와 [다시 불러오기]·[비트 PC 연결 확인] */
  const expectStopped = () => {
    const card = screen.getAllByRole('alert').find((el) => (el.textContent ?? '').includes('오류 번호 E-HELPER-STOPPED')) as HTMLElement
    expect(card, 'E-HELPER-STOPPED 안내').toBeTruthy()
    expect(card.textContent).toContain(STOPPED.what)
    expect(card.textContent).toContain(STOPPED.fix)
    expect(document.body.textContent).not.toContain('오류 번호 E-HELPER-MISSING')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결 확인' }).getAttribute('href')).toBe('/claim/setup')
  }
  /** claim.memos: 처음([자료 불러오기])은 되고, 그다음([비트 메모 전체 불러오기])은 그 번호로 거절한다 */
  const memosThenFail = (code: string) => {
    let first = true
    return () => {
      if (first) {
        first = false
        return Promise.resolve({ id: 'first', count: 1 })
      }
      return Promise.reject(new BridgeError(code))
    }
  }

  it('AC-9315.1: 입력 중에 E-HELPER-MISSING으로 끝나면 연결 화면 글 대신 E-HELPER-STOPPED 안내와 [다시 불러오기]·[비트 PC 연결 확인]이다', async () => {
    const { user, worker } = await toMemo()
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await act(async () => worker.emit({ type: 'inputDone', run: lastRun(worker), ok: false, code: 'E-HELPER-MISSING' }))
    await waitFor(() => expectStopped())
  })

  it('AC-9315.1: 비트 메모 읽기 중에 E-HELPER-MISSING이면 그 자리에 E-HELPER-STOPPED 안내와 [다시 불러오기]·[비트 PC 연결 확인]이다', async () => {
    const { user } = await toMemo(memoView(), bridge({ memos: memosThenFail('E-HELPER-MISSING') }))
    await user.click(screen.getByRole('button', { name: '비트 메모 전체 불러오기' }))
    await waitFor(() => expectStopped())
    expect(screen.getByText(/불러오지 못했어요\. 도우미가 일하는 중에 멈췄어요/)).toBeTruthy()
  })

  it('AC-9315.1: 비트 메모 읽기의 다른 번호는 지금 그대로다(멈춤 안내가 없다)', async () => {
    const { user } = await toMemo(memoView(), bridge({ memos: memosThenFail('E-BIT-READ-FAILED') }))
    await user.click(screen.getByRole('button', { name: '비트 메모 전체 불러오기' }))
    await screen.findByText(/불러오지 못했어요/)
    expect(document.body.textContent).not.toContain('E-HELPER-STOPPED')
  })

  it('AC-9315.1: 비트 메모를 읽는 동안·입력하는 동안 청구 화면은 일하는 중이라고 위로 알리고, 끝나면 거둔다', async () => {
    const onWorking = vi.fn()
    let finish: (value: { id: string; count: number }) => void = () => {}
    let first = true
    const memos = () => {
      if (first) {
        first = false
        return Promise.resolve({ id: 'first', count: 1 })
      }
      return new Promise<{ id: string; count: number }>((resolve) => {
        finish = resolve
      })
    }
    const { user, worker } = await toMemo(memoView(), bridge({ memos }), VIEW, { onWorking })
    expect(onWorking).toHaveBeenLastCalledWith(false)
    await user.click(screen.getByRole('button', { name: '비트 메모 전체 불러오기' }))
    await waitFor(() => expect(onWorking).toHaveBeenLastCalledWith(true))
    await act(async () => finish({ id: 'again', count: 1 }))
    await waitFor(() => expect(worker.of('loadPart').some((m) => m.id === 'again')).toBe(true))
    await waitFor(() => expect(onWorking).toHaveBeenLastCalledWith(false))
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await waitFor(() => expect(onWorking).toHaveBeenLastCalledWith(true))
    await done(worker, inputResult())
    await waitFor(() => expect(onWorking).toHaveBeenLastCalledWith(false))
  })

  it('AC-9315.1: 멈춤 안내의 [다시 불러오기]는 연결을 다시 맞춘 뒤(reconnect) 자료를 다시 불러온다', async () => {
    const reconnect = vi.fn(() => Promise.resolve(true))
    const { user, worker } = await toMemo(memoView(), bridge(), VIEW, { reconnect })
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    await act(async () => worker.emit({ type: 'inputDone', run: lastRun(worker), ok: false, code: 'E-HELPER-MISSING' }))
    const loads = worker.of('loadStart').length
    await user.click(await screen.findByRole('button', { name: '다시 불러오기' }))
    expect(reconnect).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(worker.of('loadStart').length).toBe(loads + 1))
  })
})

// ── 청구 메모 학습(claim-learn TASK-6, 시안 ?s=memo·learn·why·first·default·errors, notes '화면 글' 그대로) ──────────

describe('claim-learn 메모 단계', () => {
  const WHEN = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
  const AUTO = { name: 'LA358 · 허리', kind: 'replace' as const, from: '우리 메모 a', to: '우리 메모 a더', after: '', when: WHEN, on: true, left: 3 }
  /** 새 learnAuto 모양(claim-memo-tune design.md 6-1). 옛 칸(add·update)이 있는 타입이든 없는 타입이든 맞게 바꿔 둔다 */
  const learnAuto = (over: Record<string, unknown> = {}): PrecheckToScreen =>
    ({ type: 'learnAuto', visitKey: 'a', now: false, seen: [AUTO], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 0, lines: [], ...over }) as unknown as PrecheckToScreen
  const band = () => within(detail()).getByRole('region', { name: '저절로 학습' })
  const LEARNED = '학습했어요. 다음에 같은 처방·부위면 이렇게 써요. 처음 3번은 ‘확인 필요’로 보여 드려요.'
  const RULE = { ...AUTO, id: 'l0000a001', made: '2026-10-28' }
  /** 이 묶음의 고침은 후보가 학습이 된다(claim-memo-tune AC-9403.2): 저절로 학습 띠 */
  const UNDO = { rules: [], added: ['l0000a001'], waits: [], waitAdded: [] }
  beforeEach(() => {
    learnStore.saveLearnEdit.mockResolvedValue({ ok: true, phrases: { learned: [RULE] }, waited: 0, learned: ['l0000a001'], off: [], undo: UNDO })
  })

  /** 가상환자a의 메모를 고쳐 저장하고 Worker가 저절로 학습을 알린다 */
  async function editAndLearn(over: Record<string, unknown> = {}) {
    const made = await toMemo(live(memoView()))
    await openMemo(made.user)
    await made.user.type(screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' }), '더')
    await made.user.tab()
    await waitFor(() => expect(made.worker.of('editMemo')).toHaveLength(1))
    await act(async () => made.worker.emit(learnAuto(over)))
    return made
  }

  it('AC-9403.2·AC-9409.3: 고쳐 저장하면 [학습하기] 없이 Worker가 알린 고침을 saveLearnEdit로 저장하고, 후보가 학습이 되면 메모 칸 아래 저절로 학습 띠와 [이번만 고친 거예요]·[조건 바꾸기]가 보인다. 다시 점검하지 않고 새 학습을 learnRules로 Worker에 넘긴다', async () => {
    const { worker } = await editAndLearn()
    expect(screen.queryByRole('button', { name: '학습하기' })).toBeNull()
    await waitFor(() => expect(within(band()).getByText(LEARNED)).toBeTruthy())
    expect(learnStore.saveLearnEdit).toHaveBeenCalledWith(expect.anything(), { seen: [AUTO], misses: [], sameVisit: [] })
    expect(learnStore.saveLearned).not.toHaveBeenCalled()
    expect(within(band()).getByRole('button', { name: '이번만 고친 거예요' })).toBeTruthy()
    expect(within(band()).getByRole('button', { name: '조건 바꾸기' })).toBeTruthy()
    await waitFor(() => expect(worker.of('learnRules')).toEqual([{ type: 'learnRules', learned: [RULE], learnWait: [] }]))
    expect(worker.of('check')).toHaveLength(1)
  })

  it("AC-9301.5: 개인정보라 학습하지 않은 줄이 있으면 띠에 '전화번호·주민번호 같은 글이 있는 줄 {n}개는 학습하지 않았어요.'가 붙는다", async () => {
    await editAndLearn({ personal: 2 })
    await waitFor(() => expect(within(band()).getByText('전화번호·주민번호 같은 글이 있는 줄 2개는 학습하지 않았어요.')).toBeTruthy())
  })

  it('AC-9403.4·AC-9301.2: [이번만 고친 거예요]는 그 고침만 되돌리고(undoLearnEdit, 고친 메모는 그대로) 띠가 이번만 글로 바뀐다', async () => {
    const { user } = await editAndLearn()
    await user.click(await within(band()).findByRole('button', { name: '이번만 고친 거예요' }))
    expect(learnStore.undoLearnEdit).toHaveBeenCalledWith(expect.anything(), UNDO)
    expect(learnStore.revertLearned).not.toHaveBeenCalled()
    await waitFor(() => expect(within(band()).getByText('이번 고침만 저장했어요. 학습은 하지 않았어요.')).toBeTruthy())
    expect(ourMemo()).toBe('우리 메모 a더')
  })

  it("AC-9301.2·AC-9301.5: [조건 바꾸기]는 학습 창을 열고, [저장]이 되면 창이 닫히고 '학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.'다", async () => {
    const { user, worker } = await editAndLearn()
    await user.click(await within(band()).findByRole('button', { name: '조건 바꾸기' }))
    expect(worker.of('learnDraft')).toEqual([{ type: 'learnDraft', visitKey: 'a' }])
    const diff = { kind: 'replace' as const, old: '우리 메모 a', new: '우리 메모 a더', before: '', from: '우리 메모 a', to: '우리 메모 a더', after: '', update: 'l0000a001', skip: null, style: null }
    await act(async () => worker.emit({ type: 'learnDraft', visitKey: 'a', ok: true, diffs: [diff], codes: ['LA358'], withCodes: [], regions: ['lumbar'], doctors: [], forbidden: ['가상환자a', '9a'], words: { side: ['Rt'], site: ['knee'], mark: '◈' } }))
    const dialog = screen.getByRole('dialog', { name: '학습 고치기 — 다음에도 이렇게 쓸까요?' })
    learnStore.saveLearned.mockResolvedValueOnce({ ok: true, phrases: {}, added: ['l0000a005'], before: [] })
    await user.click(within(dialog).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(learnStore.saveLearned).toHaveBeenLastCalledWith(expect.anything(), { remove: ['l0000a001'], add: [{ ...AUTO }], update: [] })
    expect(within(band()).getByText('학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.')).toBeTruthy()
  })

  it("AC-9301.1·AC-9301.5: 저절로 학습 띠는 파란 띠(시안 band blue, notes '띠(파란)')이고, 학습 창 [저장] 뒤 '학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.'는 초록 성공 알림(시안 band ok)이다", async () => {
    const { user, worker } = await editAndLearn()
    const learnedLine = await within(band()).findByText(LEARNED)
    const blue = learnedLine.parentElement!.getAttribute('class') ?? ''
    expect(blue).toContain('bg-accent-soft')
    expect(blue).not.toContain('positive')
    await user.click(within(band()).getByRole('button', { name: '조건 바꾸기' }))
    const diff = { kind: 'replace' as const, old: '우리 메모 a', new: '우리 메모 a더', before: '', from: '우리 메모 a', to: '우리 메모 a더', after: '', update: 'l0000a001', skip: null, style: null }
    await act(async () => worker.emit({ type: 'learnDraft', visitKey: 'a', ok: true, diffs: [diff], codes: ['LA358'], withCodes: [], regions: ['lumbar'], doctors: [], forbidden: ['가상환자a', '9a'], words: { side: ['Rt'], site: ['knee'], mark: '◈' } }))
    learnStore.saveLearned.mockResolvedValueOnce({ ok: true, phrases: {}, added: ['l0000a005'], before: [] })
    await user.click(within(screen.getByRole('dialog', { name: '학습 고치기 — 다음에도 이렇게 쓸까요?' })).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const saved = within(band()).getByText('학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.')
    const green = (saved.getAttribute('class') ?? '').split(/\s+/)
    expect(green).toEqual(expect.arrayContaining(['bg-positive-soft', 'text-positive']))
    expect(green).not.toContain('bg-accent-soft')
  })

  it('AC-9301.6·AC-9403.1: 저절로 학습 저장이 실패하면 띠에 E-LEARN-SAVE 안내와 [다시 저장]이 있고, 누르면 다시 저장한다', async () => {
    learnStore.saveLearnEdit.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    const { user } = await editAndLearn()
    await waitFor(() => expect(within(band()).getByText('오류 번호 E-LEARN-SAVE')).toBeTruthy())
    await user.click(within(band()).getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(within(band()).getByText(LEARNED)).toBeTruthy())
    expect(learnStore.saveLearnEdit).toHaveBeenCalledTimes(2)
  })

  it('design.md 5-1: 띠는 상세가 그 진료일 때만 보이고 다른 사람을 고르면 사라진다', async () => {
    const { user } = await editAndLearn()
    await waitFor(() => expect(within(band()).getByText(LEARNED)).toBeTruthy())
    await user.click(rowOf('가상환자b'))
    expect(within(detail()).queryByRole('region', { name: '저절로 학습' })).toBeNull()
    await user.click(rowOf('가상환자a'))
    expect(within(detail()).queryByRole('region', { name: '저절로 학습' })).toBeNull()
  })

  it('AC-9303.1: 모양 고침이면 띠에 전체에 적용 물음과 [모든 메모에]·[이 학습만]이 있다', async () => {
    const style = { field: 'sideStyle' as const, label: '좌우 표기', from: 'Lt', to: '좌측', patch: {} }
    await editAndLearn({ seen: [], style: [style] })
    expect(within(band()).getByText('이 고침은 모든 메모의 좌우 표기예요. 모든 메모에서 ‘Lt’을 ‘좌측’으로 바꿀까요?')).toBeTruthy()
    expect(within(band()).getByRole('button', { name: '모든 메모에' })).toBeTruthy()
    expect(within(band()).getByRole('button', { name: '이 학습만' })).toBeTruthy()
    expect(within(band()).queryByText(LEARNED)).toBeNull()
  })

  it('AC-9406.6·AC-9409.3: learnUsed를 받으면 끝냄 기록(noteLearnDone, 오늘)을 한 번 쓰고, 다시 점검하지 않고 서버 학습을 다시 읽어 learnRules로 넘긴다', async () => {
    const { worker } = await toMemo()
    db.hospital = { phrases: { learned: [{ ...RULE, left: 2, used: todayInKorea() }] }, dx_links: [] }
    await act(async () => worker.emit({ type: 'learnUsed', ids: ['l0000a001'] } as unknown as PrecheckToScreen))
    expect(learnStore.noteLearnDone).toHaveBeenCalledWith(expect.anything(), ['l0000a001'], todayInKorea())
    await waitFor(() => expect(worker.of('learnRules')).toEqual([{ type: 'learnRules', learned: [{ ...RULE, left: 2, used: todayInKorea() }], learnWait: [] }]))
    expect(worker.of('check')).toHaveLength(1)
  })

  it('AC-9307.3·AC-9412.3: 빈칸 후보 단추를 누르면 그 빈칸을 채운 글이 [메모 고치기] 저장과 같은 길(editMemo)로 가고, 학습 셈을 하지 않게 via hole이 붙는다', async () => {
    const holed = row('h', { text: '◈[좌우 확인] 가상시술 시행', unfinished: true, holes: 1, holeChoices: [{ hole: '[좌우 확인]', choices: ['Rt', 'Lt', 'both'] }], chip: null })
    const { user, worker } = await toMemo(live(memoView({ targets: { ...memoView().targets, left: [{ reason: 'mark', rows: [holed] }] } })))
    expect(rowNames()[0]).toBe('가상환자h')
    expect(shown()).toBe('가상환자h')
    await user.click(within(within(detail()).getByRole('group', { name: '빈칸 1 [좌우 확인]' })).getByRole('button', { name: 'Rt' }))
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'h', text: '◈Rt 가상시술 시행', via: 'hole' }]))
  })

  it("AC-9310.1: 병원 문구가 없어 기본 문구로 만든 메모면 메모 단계 위에 '기본 문구' 띠와 [처음 학습]·[병원 문구 설정]이 있고 복사는 그대로 된다", async () => {
    await toMemo(memoView({ defaultPhrases: true }))
    const info = screen.getByText('아직 우리 병원 문구가 없어 기본 문구로 만들었어요. 처음 학습을 하면 우리 병원 메모 모양에 맞춰져요.').parentElement!
    expect(info.compareDocumentPosition(toolbar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(info).getByRole('button', { name: '처음 학습' })).toBeTruthy()
    expect(within(info).getByRole('link', { name: '병원 문구 설정' }).getAttribute('href')).toBe('/settings?ptab=basic')
    expect(copyButton().disabled).toBe(false)
    cleanup()
    await toMemo()
    expect(screen.queryByText(/아직 우리 병원 문구가 없어/)).toBeNull()
  })

  it("AC-9318.1: 도구 줄에 '이 기간 메모 {n}건 · 학습이 쓴 메모 {m}건 · 사람이 고친 메모 {k}건 ({p}%)'가 있고 n이 0이면 없다", async () => {
    await toMemo(memoView({ handStats: { need: 42, learned: 12, edited: 3 } }))
    expect(within(toolbar()).getByText('이 기간 메모 42건 · 학습이 쓴 메모 12건 · 사람이 고친 메모 3건 (7%)')).toBeTruthy()
    cleanup()
    await toMemo(memoView({ handStats: { need: 0, learned: 0, edited: 0 } }))
    expect(within(toolbar()).queryByText(/이 기간 메모/)).toBeNull()
  })

  it('AC-9314.1: 설정 바뀜 띠가 떠 있으면 [복사(완료)]도 막히고 [비트에 입력]과 같은 안내가 보이며 C 키로도 복사하지 않는다', async () => {
    db.hospital = { phrases: {}, dx_links: [] }
    const clip = fakeClipboard()
    await toMemo()
    db.hospital = { phrases: { changed: true }, dx_links: [] }
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    await screen.findByRole('button', { name: '다시 점검' })
    expect(copyButton().disabled).toBe(true)
    expect(statusLine().textContent).toBe('[다시 점검]을 누른 뒤에 눌러 주세요.')
    pressKey({ key: 'c', code: 'KeyC' })
    await settle()
    expect(clip.writes).toEqual([])
  })

  it('AC-9306.1: 상세 머리 [왜 이렇게?]를 누르면 메모 줄마다 출처 표가 보이고 다시 누르면 닫힌다', async () => {
    const { user } = await toMemo()
    await user.click(within(detail()).getByRole('button', { name: '왜 이렇게?' }))
    const table = within(detail()).getByRole('region', { name: '이 메모가 이렇게 나온 까닭' })
    expect(within(table).getByRole('cell', { name: '우리 메모 a' })).toBeTruthy()
    expect(within(table).getByText('출처 모름')).toBeTruthy()
    await user.click(within(detail()).getByRole('button', { name: '왜 이렇게?' }))
    expect(within(detail()).queryByRole('region', { name: '이 메모가 이렇게 나온 까닭' })).toBeNull()
  })

  const KIND = { key: 'LA358|lumbar', name: 'LA358 · 허리', count: 2, done: false, example: { visitKey: 'b', chart: ['가상 증상 b'], rx: [{ code: 'LA358', name: '가상시술 가', qty: 1 }], memo: '우리 메모 b' } }

  it('AC-9305.1·AC-9305.2: 도구 줄 [처음 학습]은 Worker에 종류를 묻고 처음 학습 칸을 보인다. [맞아요]는 그 종류 열쇠를 저장하고, [고치기]는 그 예시 진료를 골라 고치기 칸을 연다', async () => {
    const { user, worker } = await toMemo(memoView({ targets: { ...memoView().targets, batch: [row('a'), row('b'), row('c')] } }))
    await user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    expect(worker.of('firstLearn')).toEqual([{ type: 'firstLearn' }])
    await act(async () => worker.emit({ type: 'firstLearn', total: 3, kinds: [KIND, { ...KIND, key: 'KK090|knee', name: 'KK090 · 무릎', count: 1, example: { ...KIND.example, visitKey: 'c', memo: '우리 메모 c' } }] }))
    const first = screen.getByRole('region', { name: '처음 학습' })
    expect(within(first).getByRole('heading', { level: 3 }).textContent).toBe('LA358 · 허리 · 진료 2건')
    await user.click(within(first).getByRole('button', { name: '맞아요' }))
    expect(learnStore.addLearnKinds).toHaveBeenCalledWith(expect.anything(), ['LA358|lumbar'])
    expect(within(first).getByText('확인한 종류가 불러온 진료의 66%예요 (1 / 2 종류)')).toBeTruthy()
    await user.click(within(first).getByRole('button', { name: '고치기' }))
    expect(screen.queryByRole('region', { name: '처음 학습' })).toBeNull()
    expect(shown()).toBe('가상환자c')
    expect(screen.getByRole('textbox', { name: '가상환자c 우리 메모 고치기' })).toBeTruthy()
  })

  const KINDS = [KIND, { ...KIND, key: 'KK090|knee', name: 'KK090 · 무릎', count: 1, example: { ...KIND.example, visitKey: 'c', memo: '우리 메모 c' } }]
  /** 처음 학습을 열어 첫 종류(LA358 · 허리, 예시 진료 b)의 [고치기]를 누른다 */
  async function fixFirstKind() {
    const made = await toMemo(live(memoView({ targets: { ...memoView().targets, batch: [row('a'), row('b'), row('c')] } })))
    await made.user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    await act(async () => made.worker.emit({ type: 'firstLearn', total: 3, kinds: KINDS }))
    await made.user.click(within(screen.getByRole('region', { name: '처음 학습' })).getByRole('button', { name: '고치기' }))
    expect(shown()).toBe('가상환자b')
    return made
  }

  it('AC-9305.2·AC-9403.7: 처음 학습 [고치기]로 그 예시 진료를 고쳐 저장하면(바로 학습이 되게 via first) memoSave 성공 뒤 저절로 학습과 따로 그 종류를 확인함으로 저장하고(addLearnKinds), 다시 열면 그 종류는 확인함이다', async () => {
    const { user, worker } = await fixFirstKind()
    await user.type(screen.getByRole('textbox', { name: '가상환자b 우리 메모 고치기' }), ' 더')
    await user.tab()
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'b', text: '우리 메모 b 더', via: 'first' }]))
    // 저장이 되기 전·저장이 실패했을 때는 적지 않는다(Worker가 학습할 것이 없어 learnAuto가 오지 않아도 저장이 되면 적는다)
    expect(learnStore.addLearnKinds).not.toHaveBeenCalled()
    await act(async () => worker.emit({ type: 'memoSave', ok: false, code: 'E-STORE-FAILED', blocked: false }))
    expect(learnStore.addLearnKinds).not.toHaveBeenCalled()
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    expect(learnStore.addLearnKinds).toHaveBeenCalledWith(expect.anything(), ['LA358|lumbar'])
    // 다음 저장에는 다시 적지 않는다
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    expect(learnStore.addLearnKinds).toHaveBeenCalledTimes(1)
    await user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    await act(async () => worker.emit({ type: 'firstLearn', total: 3, kinds: KINDS }))
    const first = screen.getByRole('region', { name: '처음 학습' })
    expect(within(first).getByRole('heading', { level: 3 }).textContent).toBe('KK090 · 무릎 · 진료 1건')
    expect(within(first).getByText('확인한 종류가 불러온 진료의 66%예요 (1 / 2 종류)')).toBeTruthy()
  })

  it('AC-9305.2: [고치기]로 연 칸을 고치지 않고 닫으면 다른 저장이 와도 그 종류를 확인함으로 적지 않는다', async () => {
    const { user, worker } = await fixFirstKind()
    await user.tab()
    expect(worker.of('editMemo')).toEqual([])
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    expect(learnStore.addLearnKinds).not.toHaveBeenCalled()
    await user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    await act(async () => worker.emit({ type: 'firstLearn', total: 3, kinds: KINDS }))
    expect(within(screen.getByRole('region', { name: '처음 학습' })).getByRole('heading', { level: 3 }).textContent).toBe('LA358 · 허리 · 진료 2건')
  })

  it("AC-9305.4: 불러온 기간이 7일보다 짧으면 '한 달 불러오기' 글과 [지난 30일 불러오기]가 있고, 누르면 오늘−29일~오늘을 불러온 뒤 처음 학습을 연다", async () => {
    const { user, worker, link } = await toMemo()
    await user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    await act(async () => worker.emit({ type: 'firstLearn', total: 2, kinds: [KIND] }))
    const first = screen.getByRole('region', { name: '처음 학습' })
    expect(within(first).getByText('처음 학습은 한 달쯤 불러온 진료로 하면 좋아요. 지금 불러온 기간이 짧아요.')).toBeTruthy()
    await user.click(within(first).getByRole('button', { name: '지난 30일 불러오기' }))
    const today = todayInKorea()
    await waitFor(() => expect(link.stream.mock.calls.filter(([cmd]) => cmd === 'claim.memos').at(-1)?.[1]).toEqual({ from: addDays(today, -29), to: today }))
    await waitFor(() => expect(worker.of('firstLearn')).toHaveLength(2))
    await act(async () => worker.emit({ type: 'firstLearn', total: 2, kinds: [KIND] }))
    expect(within(screen.getByRole('region', { name: '처음 학습' })).queryByRole('button', { name: '지난 30일 불러오기' })).toBeNull()
  })
})

// ── first-learn-bit TASK-2(시안 ?s=shapes·same·after·cut): 처음 학습 '비트에 실제 쓴 메모'의 [이걸로] 잇기. 메모 글·코드는 지어낸 것이다 ──────────

describe('first-learn-bit [이걸로] 잇기', () => {
  const WHEN = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
  /** Worker가 보낸 학습 틀(그 진료 값은 칸으로 바뀜). 비트 메모 글 그대로가 아니다 */
  const AUTO = { name: 'LA358 · 허리', kind: 'replace' as const, from: '우리 메모 {틀}', to: '◈가상 틀 줄', after: '', when: WHEN, on: true, left: 3 }
  const BIT_TEXT = '◈가상 비트 메모 b2\n◈가상 둘째 줄'
  const SHAPES = [
    { visitKey: 'b2', text: BIT_TEXT, count: 3, here: false, same: false },
    { visitKey: 'b', text: '우리 메모 b', count: 1, here: true, same: true },
  ]
  const KIND = { key: 'LA358|lumbar', name: 'LA358 · 허리', count: 4, done: false, example: { visitKey: 'b', chart: ['가상 증상 b'], rx: [{ code: 'LA358', name: '가상시술 가', qty: 1 }], memo: '우리 메모 b' }, bit: { shapes: SHAPES, other: 0, none: 0, ours: 0 } }
  const NEXT = { key: 'KK090|knee', name: 'KK090 · 무릎', count: 1, done: false, example: { ...KIND.example, visitKey: 'c', memo: '우리 메모 c' } }
  const KINDS = [KIND, NEXT]
  /** 바로 학습(via first)의 learnAuto(claim-memo-tune AC-9403.7): now = true */
  const learnAuto = (over: Record<string, unknown> = {}): PrecheckToScreen =>
    ({ type: 'learnAuto', visitKey: 'b2', now: true, seen: [AUTO], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 0, lines: [], ...over }) as unknown as PrecheckToScreen
  const LEARNED = '학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.'
  const firstPanel = () => screen.getByRole('region', { name: '처음 학습' })
  const kindTitle = () => within(firstPanel()).getByRole('heading', { level: 3 }).textContent
  const useButtons = () => within(firstPanel()).getAllByRole('button', { name: '이걸로' }) as HTMLButtonElement[]

  /** 처음 학습을 열고 첫 종류(LA358 · 허리)에 비트 메모 모양 둘(b2 다름 · b 같음)을 싣는다 */
  async function openFirst() {
    const made = await toMemo(live(memoView({ targets: { ...memoView().targets, batch: [row('a'), row('b'), row('c')] } })))
    await made.user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    await act(async () => made.worker.emit({ type: 'firstLearn', total: 5, kinds: KINDS }))
    expect(kindTitle()).toBe('LA358 · 허리 · 진료 4건')
    return made
  }

  it('AC-9923.1: 같음이 아닌 모양의 [이걸로]는 Worker에 editMemo { 모양 visitKey, 모양 글, via first } 하나를 보내고 처음 학습 칸은 열린 채다. 메모 저장 답이 성공하면 그 종류 열쇠를 저장하고 다음 종류가 보인다', async () => {
    const { user, worker } = await openFirst()
    const before = shown()
    await user.click(useButtons()[0])
    expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'b2', text: BIT_TEXT, via: 'first' }])
    expect(kindTitle()).toBe('LA358 · 허리 · 진료 4건')
    expect(shown()).toBe(before)
    expect(learnStore.addLearnKinds).not.toHaveBeenCalled()
    // 저장이 되기 전·저장이 실패했을 때는 적지 않는다
    await act(async () => worker.emit({ type: 'memoSave', ok: false, code: 'E-STORE-FAILED', blocked: false }))
    expect(learnStore.addLearnKinds).not.toHaveBeenCalled()
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    expect(learnStore.addLearnKinds).toHaveBeenCalledWith(expect.anything(), ['LA358|lumbar'])
    expect(kindTitle()).toBe('KK090 · 무릎 · 진료 1건')
    expect(within(firstPanel()).getByText('확인한 종류가 불러온 진료의 80%예요 (1 / 2 종류)')).toBeTruthy()
    // 다음 저장에는 다시 적지 않는다
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    expect(learnStore.addLearnKinds).toHaveBeenCalledTimes(1)
  })

  it('AC-9923.2: 같음인 모양의 [이걸로]는 [맞아요]와 같다: Worker에 아무것도 보내지 않고 그 종류 열쇠를 저장하고 다음 종류가 보인다', async () => {
    const { user, worker } = await openFirst()
    const posted = worker.posted.length
    await user.click(useButtons()[1])
    expect(worker.posted.slice(posted)).toEqual([])
    expect(learnStore.addLearnKinds).toHaveBeenCalledWith(expect.anything(), ['LA358|lumbar'])
    expect(kindTitle()).toBe('KK090 · 무릎 · 진료 1건')
  })

  it('AC-9923.3: [이걸로]로 보낸 진료의 학습 띠를 처음 학습 칸 진행 막대 아래에 넘긴다 — 저장 중이면 [이걸로]가 모두 눌리지 않고, 학습하면 초록 글과 값만 고친 줄·개인정보 줄', async () => {
    let finish: (value: unknown) => void = () => {}
    learnStore.saveLearned.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { user, worker } = await openFirst()
    await user.click(useButtons()[0])
    await act(async () => worker.emit(learnAuto({ personal: 1, valueOnly: 2 })))
    expect(useButtons().map((button) => button.disabled)).toEqual([true, true])
    expect(within(firstPanel()).queryByText(LEARNED)).toBeNull()
    await act(async () => finish({ ok: true, phrases: {}, added: ['l0000a001'], before: [] }))
    const learnedLine = await within(firstPanel()).findByText(LEARNED)
    expect(learnStore.saveLearned).toHaveBeenCalledWith(expect.anything(), { add: [AUTO] })
    expect(within(firstPanel()).getByText('이 환자 값(좌우·부위·레벨·약)만 고친 줄 2개는 학습하지 않았어요.')).toBeTruthy()
    expect(within(firstPanel()).getByText('전화번호·주민번호 같은 글이 있는 줄 1개는 학습하지 않았어요.')).toBeTruthy()
    expect(within(firstPanel()).getByRole('progressbar').compareDocumentPosition(learnedLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(useButtons().map((button) => button.disabled)).toEqual([false, false])
  })

  it('AC-9923.3: 학습 저장을 못 하면 처음 학습 칸에 E-LEARN-SAVE 오류 카드와 [다시 저장]이 있고, 누르면 지금 학습 띠의 다시 저장과 같다(바로 학습을 다시 저장)', async () => {
    learnStore.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    const { user, worker } = await openFirst()
    await user.click(useButtons()[0])
    await act(async () => worker.emit(learnAuto()))
    await waitFor(() => expect(within(firstPanel()).getByText('오류 번호 E-LEARN-SAVE')).toBeTruthy())
    await user.click(within(firstPanel()).getByRole('button', { name: '다시 저장' }))
    await waitFor(() => expect(within(firstPanel()).getByText(LEARNED)).toBeTruthy())
    expect(learnStore.saveLearned).toHaveBeenCalledTimes(2)
    expect(learnStore.saveLearned).toHaveBeenLastCalledWith(expect.anything(), { add: [AUTO] })
  })

  it('AC-9923.3: 다른 진료의 학습 띠는 처음 학습 칸에 넘기지 않는다', async () => {
    const { user, worker } = await openFirst()
    await act(async () => worker.emit(learnAuto({ visitKey: 'a' })))
    await waitFor(() => expect(within(detail()).getByText('학습했어요. 다음에 같은 처방·부위면 이렇게 써요. 처음 3번은 ‘확인 필요’로 보여 드려요.')).toBeTruthy())
    expect(within(firstPanel()).queryByText(LEARNED)).toBeNull()
    await user.click(useButtons()[0])
    await settle()
    expect(within(firstPanel()).queryByText(LEARNED)).toBeNull()
    expect(useButtons().map((button) => button.disabled)).toEqual([false, false])
  })

  it('AC-9923.4: [이걸로]의 비트 메모 글은 Worker(editMemo)로만 가고, 서버로는 지금 바로 학습(학습 틀)과 종류 열쇠만 간다', async () => {
    const { user, worker } = await openFirst()
    await user.click(useButtons()[0])
    expect(worker.posted.filter((m) => JSON.stringify(m).includes('가상 비트 메모'))).toEqual([{ type: 'editMemo', visitKey: 'b2', text: BIT_TEXT, via: 'first' }])
    for (const fn of Object.values(learnStore)) expect(fn).not.toHaveBeenCalled()
    await act(async () => worker.emit(learnAuto()))
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    await waitFor(() => expect(learnStore.addLearnKinds).toHaveBeenCalledWith(expect.anything(), ['LA358|lumbar']))
    await waitFor(() => expect(learnStore.saveLearned).toHaveBeenCalledWith(expect.anything(), { add: [AUTO] }))
    const used = Object.entries(learnStore)
      .filter(([, fn]) => fn.mock.calls.length > 0)
      .map(([name]) => name)
      .sort()
    expect(used).toEqual(['addLearnKinds', 'saveLearned'])
    const sent = JSON.stringify(Object.values(learnStore).flatMap((fn) => fn.mock.calls.map((call) => call.slice(1))))
    expect(sent).not.toContain('가상 비트 메모')
    expect(sent).not.toContain('가상 둘째 줄')
  })

  // ── 2판(TASK-3): 처음 학습 띠의 끈 학습 알림·모양 고침 물음 · 입력 중 막기 · 띠 비우기 · 다시 묻기 ──────────
  const SIDE = { field: 'sideStyle' as const, label: '좌우 표기', from: 'Lt', to: '좌측', patch: {} }
  const LEVEL = { field: 'levelTight' as const, label: '레벨 글자 띄어쓰기', from: 'L 4,5,6', to: 'L4,5,6', patch: { TPL: { levelTight: true } } }
  const SIDE_Q = '이 고침은 모든 메모의 좌우 표기예요. 모든 메모에서 ‘Lt’을 ‘좌측’으로 바꿀까요?'
  const LEVEL_Q = '이 고침은 모든 메모의 레벨 글자 띄어쓰기예요. 모든 메모에서 ‘L 4,5,6’을 ‘L4,5,6’로 바꿀까요?'
  const OFF = (name: string) => `‘${name}’ 학습은 두 번 잇달아 고쳐져서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`
  const REVERTED = (name: string) => `‘${name}’ 학습은 원래 글로 되돌려 고쳐서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`
  const RULE = { ...AUTO, id: 'l0000a001', made: '2026-10-28' }

  it('AC-9923.3: [이걸로]로 보낸 진료의 학습 답이 모양 고침만(seen 0·style 1)이면 처음 학습 칸에 그 물음이 보이고, [모든 메모에]는 메모 칸 띠의 [모든 메모에](styleAll)와 같은 저장(applyStyleChange → 다시 점검)이다', async () => {
    const { user, worker } = await openFirst()
    await user.click(useButtons()[0])
    await act(async () => worker.emit(learnAuto({ seen: [], style: [SIDE] })))
    const question = await within(firstPanel()).findByText(SIDE_Q)
    expect(learnStore.saveLearned).not.toHaveBeenCalled()
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
    expect(within(firstPanel()).queryByText(LEARNED)).toBeNull()
    await user.click(within(question.parentElement!).getByRole('button', { name: '모든 메모에' }))
    expect(learnStore.applyStyleChange).toHaveBeenCalledWith(expect.anything(), SIDE)
    await waitFor(() => expect(worker.of('check')).toHaveLength(2))
    expect(screen.queryByText(SIDE_Q)).toBeNull()
  })

  it('AC-9923.3: 처음 학습 칸 물음의 [이 학습만]은 그 진료의 학습 창 재료를 묻고(learnDraft, styleLine과 같다), 레벨 글자 띄어쓰기의 [이번만]은 아무것도 저장하지 않고 그 물음만 닫는다(styleSkip과 같다)', async () => {
    const { user, worker } = await openFirst()
    await user.click(useButtons()[0])
    await act(async () => worker.emit(learnAuto({ seen: [], style: [SIDE, LEVEL] })))
    await within(firstPanel()).findByText(LEVEL_Q)
    await user.click(within(firstPanel()).getByRole('button', { name: '이번만' }))
    expect(within(firstPanel()).queryByText(LEVEL_Q)).toBeNull()
    expect(within(firstPanel()).getByText(SIDE_Q)).toBeTruthy()
    expect(learnStore.applyStyleChange).not.toHaveBeenCalled()
    expect(worker.of('learnDraft')).toEqual([])
    await user.click(within(firstPanel()).getByRole('button', { name: '이 학습만' }))
    expect(worker.of('learnDraft')).toEqual([{ type: 'learnDraft', visitKey: 'b2' }])
  })

  it('AC-9923.3: 바로 학습과 함께 잇달아 고침·되돌림으로 끈 학습이 있으면 처음 학습 칸에 학습함 다음 그 이름들의 알림이 메모 칸 띠와 같은 글로 보인다', async () => {
    const rules = [
      { ...RULE, id: 'l0000a009', name: 'KK062 · 손목', on: false, off: 'edited' },
      { ...RULE, id: 'l0000a008', name: 'KK090 · 무릎', on: false, off: 'reverted' },
    ]
    learnStore.saveLearnEdit.mockResolvedValueOnce({ ok: true, phrases: { learned: rules }, waited: 0, learned: [], off: ['l0000a009'], reverted: ['l0000a008'], undo: { rules: [], added: [], waits: [], waitAdded: [] } })
    learnStore.saveLearned.mockResolvedValueOnce({ ok: true, phrases: { learned: [...rules, { ...RULE, id: 'l0000a010' }] }, added: ['l0000a010'], before: [] })
    const { user, worker } = await openFirst()
    await user.click(useButtons()[0])
    await act(async () => worker.emit(learnAuto({ misses: ['l0000a009'], reverted: ['l0000a008'] })))
    const learnedLine = await within(firstPanel()).findByText(LEARNED)
    expect(learnStore.saveLearnEdit).toHaveBeenCalledWith(expect.anything(), { seen: [], sameVisit: [], misses: ['l0000a009'], reverted: ['l0000a008'] })
    expect([...learnedLine.parentElement!.children].map((element) => element.textContent)).toEqual([LEARNED, OFF('KK062 · 손목'), REVERTED('KK090 · 무릎')])
  })

  it('AC-9923.5: 비트에 입력하는 중(확인 기다림·입력 중)에는 처음 학습 칸의 [이걸로]가 모두 눌리지 않고 Worker에 보내지 않는다', async () => {
    const { user, worker } = await openFirst()
    await user.click(inputButton(3))
    await screen.findByRole('status', { name: '입력 진행' })
    expect(useButtons().map((button) => button.disabled)).toEqual([true, true])
    await user.click(useButtons()[0])
    expect(worker.of('editMemo')).toEqual([])
    expect(learnStore.addLearnKinds).not.toHaveBeenCalled()
    await done(worker, inputResult())
  })

  it('AC-9923.6: [이걸로] 결과 띠는 처음 학습을 다시 열거나 [그만] 뒤 다시 열면 넘기지 않는다(새로 연 칸에 지난 결과가 없다)', async () => {
    const { user, worker } = await openFirst()
    await user.click(useButtons()[0])
    await act(async () => worker.emit(learnAuto()))
    await within(firstPanel()).findByText(LEARNED)
    // 열린 채 도구 줄 [처음 학습]으로 다시 연다
    await user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    await act(async () => worker.emit({ type: 'firstLearn', total: 5, kinds: KINDS }))
    expect(within(firstPanel()).queryByText(LEARNED)).toBeNull()
    // 띠를 다시 만들고 [그만] 뒤 다시 연다
    await user.click(useButtons()[0])
    await act(async () => worker.emit(learnAuto()))
    await within(firstPanel()).findByText(LEARNED)
    await user.click(within(firstPanel()).getByRole('button', { name: '그만' }))
    expect(screen.queryByRole('region', { name: '처음 학습' })).toBeNull()
    await user.click(within(toolbar()).getByRole('button', { name: '처음 학습' }))
    await act(async () => worker.emit({ type: 'firstLearn', total: 5, kinds: KINDS }))
    expect(within(firstPanel()).queryByText(LEARNED)).toBeNull()
    expect(within(firstPanel()).queryByText(/학습하지 않았어요|껐어요|바꿀까요/)).toBeNull()
  })

  it('AC-9923.7: 처음 학습 칸이 열린 채 병원 문구(학습)가 바뀌면(바로 학습 저장 뒤) 종류를 다시 묻고, 이 칸에서 확인한 종류·건너뛴 종류는 그대로다. 닫혀 있으면 다시 묻지 않는다', async () => {
    learnStore.saveLearned.mockResolvedValueOnce({ ok: true, phrases: { learned: [RULE] }, added: ['l0000a001'], before: [] })
    const { user, worker } = await openFirst()
    expect(worker.of('firstLearn')).toHaveLength(1)
    await user.click(useButtons()[0])
    await act(async () => worker.emit({ type: 'memoSave', ok: true }))
    expect(kindTitle()).toBe('KK090 · 무릎 · 진료 1건')
    await user.click(within(firstPanel()).getByRole('button', { name: '건너뛰기' }))
    expect(within(firstPanel()).getByText('불러온 진료의 종류를 다 봤어요.')).toBeTruthy()
    await act(async () => worker.emit(learnAuto()))
    await waitFor(() => expect(worker.of('learnRules')).toHaveLength(1))
    await waitFor(() => expect(worker.of('firstLearn')).toHaveLength(2))
    await act(async () => worker.emit({ type: 'firstLearn', total: 5, kinds: KINDS }))
    expect(within(firstPanel()).getByText('불러온 진료의 종류를 다 봤어요.')).toBeTruthy()
    expect(within(firstPanel()).getByText('확인한 종류가 불러온 진료의 80%예요 (1 / 2 종류)')).toBeTruthy()
    // 닫은 뒤 학습이 또 바뀌어도 다시 묻지 않는다
    await user.click(within(firstPanel()).getByRole('button', { name: '그만' }))
    learnStore.saveLearned.mockResolvedValueOnce({ ok: true, phrases: { learned: [RULE, { ...RULE, id: 'l0000a002' }] }, added: ['l0000a002'], before: [] })
    await act(async () => worker.emit(learnAuto({ visitKey: 'a' })))
    await waitFor(() => expect(worker.of('learnRules')).toHaveLength(2))
    await settle()
    expect(worker.of('firstLearn')).toHaveLength(2)
  })
})

// ── claim-memo-tune TASK-7(시안 ?s=band·holes·drug·why, requirements.md '화면 글' 그대로) ──────────

describe('claim-memo-tune 메모 단계', () => {
  const WHEN = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
  const AUTO = { name: 'LA358 · 허리', kind: 'replace' as const, from: '우리 메모 a', to: '우리 메모 a더', after: '', when: WHEN, on: true, left: 3 }
  const RULE = { ...AUTO, id: 'l0000a001', made: '2026-10-28' }
  const WAIT = { id: 'w0000a001', name: 'LA358 · 허리', kind: 'replace' as const, from: '우리 메모 a', to: '우리 메모 a더', after: '', when: WHEN, made: '2026-10-28' }
  const learnAuto = (over: Record<string, unknown> = {}): PrecheckToScreen =>
    ({ type: 'learnAuto', visitKey: 'a', now: false, seen: [AUTO], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 0, lines: [], ...over }) as unknown as PrecheckToScreen
  const band = () => within(detail()).getByRole('region', { name: '저절로 학습' })
  const drugBand = () => within(detail()).getByRole('region', { name: '약 앞으로도' })
  const WAITING = '고친 줄을 적어 두었어요. 다른 진료에서 한 번 더 똑같이 고치면 그때부터 저절로 이렇게 써요.'
  const LINES = [
    { kind: 'replace', old: '우리 메모 a', new: '우리 메모 a더' },
    { kind: 'add', old: '', new: '◈가상 더한 줄' },
    { kind: 'remove', old: '◈가상 뺀 줄', new: '' },
  ]

  async function editAndLearn(over: Record<string, unknown> = {}) {
    const made = await toMemo(live(memoView()))
    await openMemo(made.user)
    await made.user.type(screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' }), '더')
    await made.user.tab()
    await waitFor(() => expect(made.worker.of('editMemo')).toHaveLength(1))
    await act(async () => made.worker.emit(learnAuto(over)))
    return made
  }

  it('AC-9403.1·AC-9408.1: 처음 본 고침이면 띠가 후보 글과 [이번만 고친 거예요]·[조건 바꾸기]이고, 띠 아래 줄 보기(바꿈 → · 더함: · 뺌:)가 그 진료 글 그대로 작은 글로 있다. 메모 글은 고친 그대로다', async () => {
    const { worker } = await editAndLearn({ lines: LINES })
    expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'a', text: '우리 메모 a더' }])
    const lead = await within(band()).findByText(WAITING)
    expect((lead.parentElement!.getAttribute('class') ?? '').split(/\s+/)).toContain('bg-accent-soft')
    expect(within(band()).getByRole('button', { name: '이번만 고친 거예요' })).toBeTruthy()
    expect(within(band()).getByRole('button', { name: '조건 바꾸기' })).toBeTruthy()
    const first = within(band()).getByText('우리 메모 a → 우리 메모 a더')
    expect([...first.parentElement!.children].map((line) => line.textContent)).toEqual(['우리 메모 a → 우리 메모 a더', '더함: ◈가상 더한 줄', '뺌: ◈가상 뺀 줄'])
    expect((first.parentElement!.getAttribute('class') ?? '').split(/\s+/)).toEqual(expect.arrayContaining(['text-caption', 'text-ink-2']))
    expect(within(band()).queryByText(/학습했어요/)).toBeNull()
    expect(ourMemo()).toBe('우리 메모 a더')
    expect(learnStore.saveLearnEdit).toHaveBeenCalledWith(expect.anything(), { seen: [AUTO], misses: [], sameVisit: [] })
  })

  it('AC-9404.7·AC-9406.3·AC-9403.6: 띠 차례는 후보 → 줄 보기 → 값만 고침(회색) → 개인정보(노랑) → 꺼짐(노랑) → 전체에 적용 물음이다', async () => {
    learnStore.saveLearnEdit.mockResolvedValueOnce({ ok: true, phrases: { learned: [{ ...RULE, id: 'l0000a009', name: 'KK062 · 손목', on: false, off: 'edited' }] }, waited: 1, learned: [], off: ['l0000a009'], undo: { rules: [], added: [], waits: [], waitAdded: ['w0000a001'] } })
    const style = { field: 'sideStyle' as const, label: '좌우 표기', from: 'Lt', to: '좌측', patch: {} }
    await editAndLearn({ lines: [LINES[0]], valueOnly: 2, personal: 1, misses: ['l0000a009'], style: [style] })
    await within(band()).findByText(WAITING)
    expect([...band().children].map((element) => element.textContent)).toEqual([
      `${WAITING}이번만 고친 거예요조건 바꾸기`,
      '우리 메모 a → 우리 메모 a더',
      '이 환자 값(좌우·부위·레벨·약)만 고친 줄 2개는 학습하지 않았어요.',
      '전화번호·주민번호 같은 글이 있는 줄 1개는 학습하지 않았어요.',
      '‘KK062 · 손목’ 학습은 두 번 잇달아 고쳐져서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.',
      '이 고침은 모든 메모의 좌우 표기예요. 모든 메모에서 ‘Lt’을 ‘좌측’으로 바꿀까요?모든 메모에이 학습만',
    ])
    const value = within(band()).getByText('이 환자 값(좌우·부위·레벨·약)만 고친 줄 2개는 학습하지 않았어요.')
    expect(value.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-canvas', 'text-ink-2']))
    const off = within(band()).getByText(/두 번 잇달아 고쳐져서 껐어요/)
    expect(off.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-warning-soft', 'text-warning']))
  })

  it('AC-9403.4: 후보 띠의 [이번만 고친 거예요]는 그 고침의 후보를 지우고(undoLearnEdit) 이번만 글이다. 메모 글은 그대로다', async () => {
    const { user } = await editAndLearn()
    await user.click(await within(band()).findByRole('button', { name: '이번만 고친 거예요' }))
    expect(learnStore.undoLearnEdit).toHaveBeenCalledWith(expect.anything(), { rules: [], added: [], waits: [], waitAdded: ['w0000a001'] })
    await waitFor(() => expect(within(band()).getByText('이번 고침만 저장했어요. 학습은 하지 않았어요.')).toBeTruthy())
    expect(ourMemo()).toBe('우리 메모 a더')
  })

  it('AC-9402.3: 레벨 글자 띄어쓰기 물음은 [모든 메모에]·[이번만]이고, [이번만]은 아무것도 저장하지 않고 그 물음만 닫는다. [모든 메모에]는 그 칸만 저장하고 다시 점검한다', async () => {
    const level = { field: 'levelTight' as const, label: '레벨 글자 띄어쓰기', from: 'L 4,5,6', to: 'L4,5,6', patch: { TPL: { levelTight: true } } }
    const { user, worker } = await editAndLearn({ seen: [], style: [level] })
    const question = '이 고침은 모든 메모의 레벨 글자 띄어쓰기예요. 모든 메모에서 ‘L 4,5,6’을 ‘L4,5,6’로 바꿀까요?'
    expect(within(band()).getByText(question)).toBeTruthy()
    expect(within(band()).queryByRole('button', { name: '이 학습만' })).toBeNull()
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
    await user.click(within(band()).getByRole('button', { name: '이번만' }))
    expect(within(band()).queryByText(question)).toBeNull()
    expect(learnStore.applyStyleChange).not.toHaveBeenCalled()
    expect(learnStore.saveLearned).not.toHaveBeenCalled()
    expect(worker.of('learnDraft')).toEqual([])
    await act(async () => worker.emit(learnAuto({ seen: [], style: [level] })))
    await user.click(within(band()).getByRole('button', { name: '모든 메모에' }))
    expect(learnStore.applyStyleChange).toHaveBeenCalledWith(expect.anything(), level)
    await waitFor(() => expect(worker.of('check')).toHaveLength(2))
  })

  it('AC-9409.1: [비트에 입력] 직전에 다시 읽은 병원 문구가 학습·후보만 다르면 띠 없이 입력을 시작하고, 그 앞에 새 학습·후보 목록을 learnRules로 넘긴다', async () => {
    db.hospital = { phrases: {}, dx_links: [] }
    const { user, worker } = await toMemo()
    db.hospital = { phrases: { learned: [RULE], learnWait: [WAIT] }, dx_links: [] }
    await user.click(inputButton())
    await screen.findByRole('status', { name: '입력 진행' })
    expect(worker.of('buildInputBatch')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: '다시 점검' })).toBeNull()
    expect(worker.of('learnRules')).toEqual([{ type: 'learnRules', learned: [RULE], learnWait: [WAIT] }])
    const types = worker.posted.map((message) => message.type)
    expect(types.indexOf('learnRules')).toBeLessThan(types.indexOf('buildInputBatch'))
  })

  it('AC-9409.1: 창 초점에 학습만 바뀌었으면 [복사(완료)]가 막히지 않고, learnRules 뒤에 메모를 다시 묻는다(learnRules는 답이 없다)', async () => {
    db.hospital = { phrases: {}, dx_links: [] }
    const { worker } = await toMemo()
    db.hospital = { phrases: { learned: [RULE] }, dx_links: [] }
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => expect(worker.of('learnRules')).toHaveLength(1))
    const types = () => worker.posted.map((message) => message.type)
    await waitFor(() => expect(types().lastIndexOf('memoView')).toBeGreaterThan(types().indexOf('learnRules')))
    expect(screen.queryByRole('button', { name: '다시 점검' })).toBeNull()
    expect(copyButton().disabled).toBe(false)
  })

  const DRUG = { name: 'dexa', procs: [{ key: 'KK090', name: 'IA' }] }
  const drugRow = (procs = DRUG.procs) =>
    row('h', { text: '◈IA inject of joint- Rt shoulder\n[약 확인: dexa]', unfinished: true, holes: 1, holeChoices: [{ hole: '[약 확인: dexa]', choices: [], drug: { ...DRUG, procs } }], chip: null })
  async function toDrug(procs = DRUG.procs) {
    const made = await toMemo(live(memoView({ targets: { ...memoView().targets, left: [{ reason: 'mark', rows: [drugRow(procs)] }] } })))
    expect(shown()).toBe('가상환자h')
    return made
  }
  const drugButton = (name: string) => within(within(detail()).getByRole('group', { name: '빈칸 1 [약 확인: dexa]' })).getByRole('button', { name })

  it('AC-9413.2: [넣기]는 이 메모만 다시 만들도록 Worker에 drugHole(약·넣기·시술 키)을 보내고, 답이 오면 메모를 다시 묻고 띠에 약 앞으로도 물음(넣기)과 [앞으로도]·[이번만]이 있다', async () => {
    const { user, worker } = await toDrug()
    await user.click(drugButton('넣기'))
    expect(worker.of('drugHole')).toEqual([{ type: 'drugHole', visitKey: 'h', drug: 'dexa', use: 'include', procs: ['KK090'] }])
    expect(worker.of('editMemo')).toEqual([])
    const views = worker.of('memoView').length
    await act(async () => worker.emit({ type: 'drugHole', visitKey: 'h', ok: true, ask: { drug: 'dexa', use: 'include', procs: DRUG.procs } }))
    await waitFor(() => expect(worker.of('memoView').length).toBeGreaterThan(views))
    const question = within(drugBand()).getByText('앞으로도 ‘IA’ 메모에 ‘dexa’ 약을 넣을까요?')
    expect((question.parentElement!.getAttribute('class') ?? '').split(/\s+/)).toContain('bg-accent-soft')
    expect([...question.parentElement!.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['앞으로도', '이번만'])
  })

  it('AC-9413.3: 시술이 둘인 날 [빼기]는 빈 시술 목록(그날 모든 시술)으로 drugHole을 보내고, 띠의 빼기 물음은 시술 이름을 ` · `로 잇는다', async () => {
    const two = [{ key: 'LA331', name: 'SSNB' }, { key: 'KK090', name: 'IA' }]
    const { user, worker } = await toDrug(two)
    await user.click(drugButton('빼기'))
    expect(worker.of('drugHole')).toEqual([{ type: 'drugHole', visitKey: 'h', drug: 'dexa', use: 'exclude', procs: [] }])
    await act(async () => worker.emit({ type: 'drugHole', visitKey: 'h', ok: true, ask: { drug: 'dexa', use: 'exclude', procs: two } }))
    expect(within(drugBand()).getByText('앞으로도 ‘SSNB · IA’ 메모에서 ‘dexa’ 약을 뺄까요?')).toBeTruthy()
  })

  it("AC-9413.4: [앞으로도]는 시술마다 saveDrugChoice로 저장하고 다시 점검하며 초록 '시술별 약 설정에 저장했어요. 다음에 만드는 메모부터 바뀌어요.'다", async () => {
    const { user, worker } = await toDrug()
    await user.click(drugButton('넣기'))
    await act(async () => worker.emit({ type: 'drugHole', visitKey: 'h', ok: true, ask: { drug: 'dexa', use: 'include', procs: DRUG.procs } }))
    await user.click(within(drugBand()).getByRole('button', { name: '앞으로도' }))
    expect(learnStore.saveDrugChoice).toHaveBeenCalledWith(expect.anything(), [{ proc: 'KK090', drug: 'dexa', use: 'include' }])
    const saved = await within(drugBand()).findByText('시술별 약 설정에 저장했어요. 다음에 만드는 메모부터 바뀌어요.')
    expect(saved.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-positive-soft', 'text-positive']))
    await waitFor(() => expect(worker.of('check')).toHaveLength(2))
  })

  it('AC-9413.4: 저장이 실패하면 E-SETTINGS-FAILED 안내와 [다시 저장]이고 다시 점검하지 않는다. [다시 저장]은 다시 저장한다', async () => {
    learnStore.saveDrugChoice.mockResolvedValueOnce('failed')
    const { user, worker } = await toDrug()
    await user.click(drugButton('넣기'))
    await act(async () => worker.emit({ type: 'drugHole', visitKey: 'h', ok: true, ask: { drug: 'dexa', use: 'include', procs: DRUG.procs } }))
    await user.click(within(drugBand()).getByRole('button', { name: '앞으로도' }))
    expect(await within(drugBand()).findByText('오류 번호 E-SETTINGS-FAILED')).toBeTruthy()
    expect(worker.of('check')).toHaveLength(1)
    await user.click(within(drugBand()).getByRole('button', { name: '다시 저장' }))
    await within(drugBand()).findByText('시술별 약 설정에 저장했어요. 다음에 만드는 메모부터 바뀌어요.')
    expect(learnStore.saveDrugChoice).toHaveBeenCalledTimes(2)
  })

  it('AC-9413.4: [이번만]은 아무것도 저장하지 않고 띠만 닫는다', async () => {
    const { user, worker } = await toDrug()
    await user.click(drugButton('넣기'))
    await act(async () => worker.emit({ type: 'drugHole', visitKey: 'h', ok: true, ask: { drug: 'dexa', use: 'include', procs: DRUG.procs } }))
    await user.click(within(drugBand()).getByRole('button', { name: '이번만' }))
    expect(within(detail()).queryByRole('region', { name: '약 앞으로도' })).toBeNull()
    expect(learnStore.saveDrugChoice).not.toHaveBeenCalled()
    expect(worker.of('check')).toHaveLength(1)
  })

  it("AC-9410.5: [왜 이렇게?]에서 지난 메모로 채운 줄 아래에 '지난 메모(MM-DD)로 채움: {칸}'이 있다", async () => {
    const filled = row('f', { text: '◈우측 슬관절 강내 연골주사 3회차\n◈가상 다른 줄', prevFill: [{ line: '◈우측 슬관절 강내 연골주사 3회차', date: '2026-11-19', fields: ['좌우', '회차'] }] })
    const { user } = await toMemo(memoView({ targets: { ...memoView().targets, batch: [filled, row('a')] } }))
    expect(shown()).toBe('가상환자f')
    await user.click(within(detail()).getByRole('button', { name: '왜 이렇게?' }))
    const table = within(detail()).getByRole('region', { name: '이 메모가 이렇게 나온 까닭' })
    expect(within(table).getAllByText('지난 메모(11-19)로 채움: 좌우 · 회차')).toHaveLength(1)
  })

  // 11-29 오후(REQ-9415·9416, 시안 ?s=learnoff·reverted): 저절로 학습 끔의 회색 띠·되돌림 '꺼짐' 띠·반대 증거로 후보 지우기. Worker 메시지는 TASK-8 모양으로 흉내 낸다
  const AUTO_OFF = '저절로 학습이 꺼져 있어요. 이 고침을 학습하려면 [학습하기]를 눌러 주세요.'
  const offText = (name: string) => `‘${name}’ 학습은 두 번 잇달아 고쳐져서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`
  const revertedText = (name: string) => `‘${name}’ 학습은 원래 글로 되돌려 고쳐서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`
  const classes = (element: Element | null) => (element?.getAttribute('class') ?? '').split(/\s+/)

  it('AC-9415.4·AC-9415.6: 저절로 학습을 끈 병원에서 학습할 줄이 있는 고침이면 띠는 회색 저절로 학습 꺼짐 글과 [학습하기]뿐이고(후보·저절로 학습·줄 보기·[이번만 고친 거예요] 없음) 저장하지 않는다. [학습하기]는 학습 창을 열고 [저장]은 saveLearned로 바로 학습이다', async () => {
    const { user, worker } = await editAndLearn({ seen: [], autoOff: true })
    const lead = within(band()).getByText(AUTO_OFF)
    expect(classes(lead.parentElement)).toEqual(expect.arrayContaining(['flex', 'items-center', 'bg-canvas', 'text-ink-2']))
    expect(classes(lead.parentElement)).not.toContain('bg-accent-soft')
    expect([...band().children].map((element) => element.textContent)).toEqual([`${AUTO_OFF}학습하기`])
    expect(within(band()).queryByRole('button', { name: '이번만 고친 거예요' })).toBeNull()
    expect(within(band()).queryByRole('button', { name: '조건 바꾸기' })).toBeNull()
    expect(within(band()).queryByText(WAITING)).toBeNull()
    expect(within(band()).queryByText(/학습했어요/)).toBeNull()
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
    expect(ourMemo()).toBe('우리 메모 a더')
    await user.click(within(band()).getByRole('button', { name: '학습하기' }))
    expect(worker.of('learnDraft')).toEqual([{ type: 'learnDraft', visitKey: 'a' }])
    const diff = { kind: 'replace' as const, old: '우리 메모 a', new: '우리 메모 a더', before: '', from: '우리 메모 a', to: '우리 메모 a더', after: '', update: null, skip: null, style: null }
    await act(async () => worker.emit({ type: 'learnDraft', visitKey: 'a', ok: true, diffs: [diff], codes: ['LA358'], withCodes: [], regions: ['lumbar'], doctors: [], forbidden: ['가상환자a', '9a'], words: { side: ['Rt'], site: ['knee'], mark: '◈' } }))
    await user.click(within(screen.getByRole('dialog', { name: '학습 고치기 — 다음에도 이렇게 쓸까요?' })).getByRole('button', { name: '저장' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(learnStore.saveLearned).toHaveBeenCalledTimes(1)
    const sent = learnStore.saveLearned.mock.lastCall![1] as { remove: string[]; add: unknown[]; update: unknown[] }
    expect(sent.remove).toEqual([])
    expect(sent.update).toEqual([])
    expect(sent.add).toHaveLength(1)
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
    expect(within(band()).getByText('학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.')).toBeTruthy()
  })

  it('AC-9415.5·AC-9416.5: 끔이어도 잇달아 고침·되돌림은 저장되고, 띠 차례는 회색 저절로 학습 꺼짐 → 꺼짐(잇달아 고침) → 꺼짐(되돌림)이며 둘 다 노란 띠다', async () => {
    const learned = [{ ...RULE, id: 'l0000a009', name: 'KK062 · 손목', on: false, off: 'edited' }, { ...RULE, id: 'l0000a008', name: 'KK090 · 무릎', on: false, off: 'reverted' }]
    learnStore.saveLearnEdit.mockResolvedValueOnce({ ok: true, phrases: { learned }, waited: 0, learned: [], off: ['l0000a009'], reverted: ['l0000a008'], undo: { rules: [], added: [], waits: [], waitAdded: [] } })
    await editAndLearn({ seen: [], autoOff: true, misses: ['l0000a009'], reverted: ['l0000a008'] })
    await within(band()).findByText(revertedText('KK090 · 무릎'))
    expect(learnStore.saveLearnEdit).toHaveBeenCalledWith(expect.anything(), { seen: [], misses: ['l0000a009'], sameVisit: [], reverted: ['l0000a008'] })
    expect([...band().children].map((element) => element.textContent)).toEqual([`${AUTO_OFF}학습하기`, offText('KK062 · 손목'), revertedText('KK090 · 무릎')])
    expect(classes(within(band()).getByText(revertedText('KK090 · 무릎')))).toEqual(expect.arrayContaining(['bg-warning-soft', 'text-warning']))
  })

  it('AC-9416.4·AC-9416.5: 켬에서 되돌림과 다른 줄의 후보가 함께면 띠는 후보 → 줄 보기 → 꺼짐(되돌림)이고, [이번만 고친 거예요]는 되돌림 끄기까지 고치기 전으로 돌린다(undoLearnEdit). 회색 띠는 없다', async () => {
    const undo = { rules: [{ ...RULE, id: 'l0000a008' }], added: [], waits: [], waitAdded: ['w0000a001'] }
    learnStore.saveLearnEdit.mockResolvedValueOnce({ ok: true, phrases: { learned: [{ ...RULE, id: 'l0000a008', name: 'KK090 · 무릎', on: false, off: 'reverted' }] }, waited: 1, learned: [], off: [], reverted: ['l0000a008'], undo })
    const { user } = await editAndLearn({ reverted: ['l0000a008'], lines: [LINES[1]] })
    await within(band()).findByText(revertedText('KK090 · 무릎'))
    expect(learnStore.saveLearnEdit).toHaveBeenCalledTimes(1)
    expect(learnStore.saveLearnEdit).toHaveBeenCalledWith(expect.anything(), { seen: [AUTO], misses: [], sameVisit: [], reverted: ['l0000a008'] })
    expect([...band().children].map((element) => element.textContent)).toEqual([`${WAITING}이번만 고친 거예요조건 바꾸기`, '더함: ◈가상 더한 줄', revertedText('KK090 · 무릎')])
    expect(within(band()).queryByText(AUTO_OFF)).toBeNull()
    await user.click(within(band()).getByRole('button', { name: '이번만 고친 거예요' }))
    expect(learnStore.undoLearnEdit).toHaveBeenCalledWith(expect.anything(), undo)
    await waitFor(() => expect(within(band()).getByText('이번 고침만 저장했어요. 학습은 하지 않았어요.')).toBeTruthy())
    expect(ourMemo()).toBe('우리 메모 a더')
  })

  it('AC-9415.7: 끔이어도 학습할 줄이 없는 고침(autoOff 없음)이면 회색 띠가 없고, 레벨 글자 띄어쓰기 물음만 나온다', async () => {
    const level = { field: 'levelTight' as const, label: '레벨 글자 띄어쓰기', from: 'L 4,5,6', to: 'L4,5,6', patch: { TPL: { levelTight: true } } }
    await editAndLearn({ seen: [], style: [level] })
    expect([...band().children].map((element) => element.textContent)).toEqual(['이 고침은 모든 메모의 레벨 글자 띄어쓰기예요. 모든 메모에서 ‘L 4,5,6’을 ‘L4,5,6’로 바꿀까요?모든 메모에이번만'])
    expect(within(band()).queryByRole('button', { name: '학습하기' })).toBeNull()
  })

  it('AC-9416.1: 끝냄의 learnUsed에 지울 후보(dropWaits)가 있으면 dropLearnWaits로 한 번 지우고, 다시 점검하지 않고 서버 학습·후보를 다시 읽어 learnRules로 넘긴다. 띠는 없다', async () => {
    db.hospital = { phrases: { learnWait: [WAIT] }, dx_links: [] }
    const { worker } = await toMemo()
    db.hospital = { phrases: {}, dx_links: [] }
    await act(async () => worker.emit({ type: 'learnUsed', ids: [], dropWaits: ['w0000a001'] } as unknown as PrecheckToScreen))
    expect(learnStore.dropLearnWaits).toHaveBeenCalledWith(expect.anything(), ['w0000a001'])
    expect(learnStore.noteLearnDone).not.toHaveBeenCalled()
    await waitFor(() => expect(worker.of('learnRules')).toEqual([{ type: 'learnRules', learned: [], learnWait: [] }]))
    expect(worker.of('check')).toHaveLength(1)
    expect(within(detail()).queryByRole('region', { name: '저절로 학습' })).toBeNull()
  })
})

// ── claim-memo-tune TASK-14(시안 ?s=directedit·directedit-open·copiednext, requirements.md '화면 글' 그대로): 우리 메모 바로 고치기 · 복사하면 다음 사람 ──────────

describe('claim-memo-tune 우리 메모 바로 고치기 (REQ-9417)', () => {
  const editor = (name = 'a') => screen.getByRole('textbox', { name: `가상환자${name} 우리 메모 고치기` }) as HTMLTextAreaElement
  const MARK = '!확인 표시가 남아 있어 복사할 수 없어요. 우리 메모를 눌러 표시를 지운 뒤 눌러 주세요.'

  it('AC-9417.1·AC-9417.3: 상세에 [메모 고치기] 단추가 없고, 우리 메모 칸 글을 한 번 누르면 그 자리에서 고치는 칸이 열려 초점이 있고 상태 줄은 고치는 중이다', async () => {
    const { user } = await toMemo()
    expect(within(detail()).queryByRole('button', { name: '메모 고치기' })).toBeNull()
    await openMemo(user)
    expect(document.activeElement).toBe(editor())
    expect(memoBox().contains(editor())).toBe(true)
    expect(statusLine().textContent).toBe('우리 메모를 고치는 중이에요. 칸 밖을 누르면 반영돼요.')
  })

  it('AC-9417.4·AC-9417.7: Esc를 누르면 고친 글을 반영하고(editMemo 하나) 사람은 그대로이며 초점은 우리 메모 칸이다. 그 칸에 초점이 있을 때 C는 지금처럼 복사다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    await openMemo(user)
    await user.type(editor(), ' 더')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'a', text: '우리 메모 a 더' }]))
    expect(shown()).toBe('가상환자a')
    expect(screen.queryByRole('textbox', { name: /우리 메모 고치기/ })).toBeNull()
    expect(document.activeElement).toBe(memoBox())
    await settle()
    expect(worker.of('editMemo')).toHaveLength(1)
    await user.keyboard('c')
    await waitFor(() => expect(clip.writes).toEqual(['우리 메모 a 더']))
    await waitFor(() => expect(shown()).toBe('가상환자b'))
  })

  it('AC-9417.4: 고치는 중 [↓ 다음 사람]을 누르면 먼저 반영하고 그 클릭도 먹혀 다음 사람으로 간다', async () => {
    const { user, worker } = await toMemo()
    await openMemo(user)
    await user.type(editor(), '더')
    await user.click(within(detail()).getByRole('button', { name: '↓ 다음 사람' }))
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'a', text: '우리 메모 a더' }]))
    expect(shown()).toBe('가상환자b')
    expect(screen.queryByRole('textbox', { name: /우리 메모 고치기/ })).toBeNull()
  })

  it('AC-9417.5·AC-9418.4: 고치는 칸이 열린 채 초록 [복사(완료)]를 한 번 누르면 고친 글을 반영하고 복사한 뒤 다음 사람으로 간다. Worker에는 editMemo 다음 memoCopied다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    await openMemo(user)
    expect(copyButton().disabled).toBe(false)
    await user.type(editor(), ' 더')
    await user.click(copyButton())
    await waitFor(() => expect(clip.writes).toEqual(['우리 메모 a 더']))
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    expect(worker.posted.filter((m) => m.type === 'editMemo' || m.type === 'memoCopied')).toEqual([
      { type: 'editMemo', visitKey: 'a', text: '우리 메모 a 더' },
      { type: 'memoCopied', visitKey: 'a', text: '우리 메모 a 더' },
    ])
    await waitFor(() => expect(rowOf('가상환자a').textContent).toContain('완료'))
    expect(statusLine().textContent).toBe('가상환자a 메모를 복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.')
  })

  it('AC-9417.5·AC-9418.4: 보이던 글에 확인 표시가 있어도 고치는 동안 초록 단추는 막히지 않는다. 고친 글에 표시가 남았으면 반영만 하고 복사·옮기지 않으며 상태 줄은 mark, 고친 글이 비었으면 none이다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('m', { text: '◈[부위 확인] 가상시술', unfinished: true, chip: null }), row('b')] }
    const { user, worker } = await toMemo(view)
    const clip = fakeClipboard()
    expect(copyButton().disabled).toBe(true)
    expect(statusLine().textContent).toBe(MARK)
    await openMemo(user)
    expect(copyButton().disabled).toBe(false)
    await user.type(editor('m'), ' 더')
    await user.click(copyButton())
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'm', text: '◈[부위 확인] 가상시술 더' }]))
    await settle()
    expect(clip.writes).toEqual([])
    expect(worker.of('memoCopied')).toEqual([])
    expect(shown()).toBe('가상환자m')
    expect(statusLine().textContent).toBe(MARK)
    expect(copyButton().disabled).toBe(true)
    await openMemo(user)
    await user.clear(editor('m'))
    await user.click(copyButton())
    await waitFor(() => expect(worker.of('editMemo').at(-1)).toEqual({ type: 'editMemo', visitKey: 'm', text: '' }))
    await settle()
    expect(clip.writes).toEqual([])
    expect(worker.of('memoCopied')).toEqual([])
    expect(shown()).toBe('가상환자m')
    expect(statusLine().textContent).toBe('우리 메모가 없어 복사할 게 없어요.')
  })

  it('AC-9417.5: 고친 글에서 확인 표시를 다 지우면 Worker 답 전에도 상태 줄·초록 단추가 고친 글을 따른다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('m', { text: '◈[부위 확인] 가상시술', unfinished: true, chip: null }), row('b')] }
    const { user } = await toMemo(view)
    await openMemo(user)
    await user.clear(editor('m'))
    await user.type(editor('m'), '◈knee 가상시술')
    await user.tab()
    await settle()
    expect(copyButton().disabled).toBe(false)
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
  })
})

describe('claim-memo-tune 복사하면 다음 사람 (REQ-9418)', () => {
  const NEXT = (name: string) => `${name} 메모를 복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.`
  const COPIED = '복사했고 완료했어요. 비트 메모 칸에 붙여 넣으세요.'

  it('AC-9418.1·AC-9418.3: 초록 [C 복사(완료)]·[C 다시 복사]·C 키 모두 복사가 되면 [↓ 다음 사람]처럼 다음 사람으로 가고(묶음을 넘어서도) 새 사람의 상태 줄은 앞 사람 복사함 글이다. 마지막 사람이면 머물고 copied다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), row('b', { done: true, compare: '다름', inBit: '◈가상 비트 글' })], left: [{ reason: 'unread', rows: [row('c', { chip: null }), row('d', { chip: null })] }] }
    const { user, worker } = await toMemo(live(view))
    const clip = fakeClipboard()
    await user.click(copyButton())
    await waitFor(() => expect(shown()).toBe('가상환자b'))
    expect(statusLine().textContent).toBe(NEXT('가상환자a'))
    expect(statusLine().getAttribute('role')).toBe('status')
    expect(statusLine().getAttribute('class')).toContain('text-positive')
    expect(copyButton().getAttribute('aria-label')).toBe('C 다시 복사')
    await user.click(copyButton())
    await waitFor(() => expect(shown()).toBe('가상환자c'))
    expect(statusLine().textContent).toBe(NEXT('가상환자b'))
    pressKey({ key: 'c', code: 'KeyC' })
    await waitFor(() => expect(shown()).toBe('가상환자d'))
    expect(statusLine().textContent).toBe(NEXT('가상환자c'))
    pressKey({ key: 'c', code: 'KeyC' })
    await waitFor(() => expect(statusLine().textContent).toBe(COPIED))
    expect(shown()).toBe('가상환자d')
    expect(clip.writes).toEqual(['우리 메모 a', '우리 메모 b', '우리 메모 c', '우리 메모 d'])
    expect(worker.of('memoCopied').map((m) => m.visitKey)).toEqual(['a', 'b', 'c', 'd'])
    expect(within(detail()).getByRole('button', { name: '완료 풀기' })).toBeTruthy()
  })

  it('AC-9418.1: 미완료 보기에서도 다음 사람은 누른 때 보이던 목록 차례로 정하고, 완료가 된 앞 사람은 옮긴 뒤 목록에서 빠진다', async () => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), row('b'), row('c')] }
    const { user } = await toMemo(live(view))
    fakeClipboard()
    await user.click(within(list()).getByRole('button', { name: '미완료 3' }))
    await user.click(rowOf('가상환자b'))
    await user.click(copyButton())
    await waitFor(() => expect(shown()).toBe('가상환자c'))
    await waitFor(() => expect(rowNames()).toEqual(['가상환자a', '가상환자c']))
    expect(statusLine().textContent).toBe(NEXT('가상환자b'))
  })

  it('AC-9418.2: 복사가 안 되면 옮기지 않고 그 사람에게 실패 상태 줄과 복사 못 함이다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    clip.fail = true
    await user.click(copyButton())
    expect((await within(detail()).findByRole('alert')).textContent).toBe('복사하지 못했어요. 완료로 바뀌지 않았어요. 다시 눌러 주세요.')
    expect(shown()).toBe('가상환자a')
    expect(rowOf('가상환자a').textContent).toContain('복사 못 함')
    expect(worker.of('memoCopied')).toEqual([])
  })

  it('AC-9418.3: 앞 사람 복사함 글은 그 사람의 고치는 칸을 열거나 [완료 풀기]·빈칸 단추를 누르면 지운다', async () => {
    const first = memoView()
    first.targets = { ...first.targets, batch: [row('a'), row('b', { done: true, compare: '다름', inBit: '◈가상 비트 글' })] }
    const one = await toMemo(live(first))
    fakeClipboard()
    await one.user.click(copyButton())
    await waitFor(() => expect(statusLine().textContent).toBe(NEXT('가상환자a')))
    await openMemo(one.user)
    expect(statusLine().textContent).toBe('우리 메모를 고치는 중이에요. 칸 밖을 누르면 반영돼요.')
    await one.user.tab()
    await settle()
    expect(statusLine().textContent).toBe('완료한 환자예요. 다시 복사해도 완료는 그대로예요.')
    cleanup()
    const two = await toMemo(live(first))
    fakeClipboard()
    await two.user.click(copyButton())
    await waitFor(() => expect(statusLine().textContent).toBe(NEXT('가상환자a')))
    await two.user.click(within(detail()).getByRole('button', { name: '완료 풀기' }))
    await waitFor(() => expect(copyButton().getAttribute('aria-label')).toBe('C 복사(완료)'))
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
    cleanup()
    const holed = row('h', { text: '◈[좌우 확인] 가상시술 시행', unfinished: true, holes: 1, holeChoices: [{ hole: '[좌우 확인]', choices: ['Rt', 'Lt', 'both'] }], chip: null })
    const third = memoView()
    third.targets = { ...third.targets, batch: [row('a'), holed] }
    const three = await toMemo(third)
    fakeClipboard()
    await three.user.click(copyButton())
    await waitFor(() => expect(shown()).toBe('가상환자h'))
    await three.user.click(within(within(detail()).getByRole('group', { name: '빈칸 1 [좌우 확인]' })).getByRole('button', { name: 'Rt' }))
    await waitFor(() => expect(ourMemo()).toBe('◈Rt 가상시술 시행'))
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
  })

  it('AC-9418.3: 새 사람에게 자기 상태(확인 표시·메모 없음)가 있으면 그 상태가 앞 사람 복사함 글보다 앞이다', async () => {
    const marked = memoView()
    marked.targets = { ...marked.targets, batch: [row('a')], left: [{ reason: 'mark', rows: [row('m', { unfinished: true, chip: null })] }] }
    const one = await toMemo(live(marked))
    fakeClipboard()
    await one.user.click(copyButton())
    await waitFor(() => expect(shown()).toBe('가상환자m'))
    expect(statusLine().textContent).toBe('!확인 표시가 남아 있어 복사할 수 없어요. 우리 메모를 눌러 표시를 지운 뒤 눌러 주세요.')
    cleanup()
    const empty = memoView()
    empty.targets = { ...empty.targets, batch: [row('a')], left: [{ reason: 'nomemo', rows: [row('n', { hasMemo: false, text: '', chip: null })] }] }
    const two = await toMemo(live(empty))
    fakeClipboard()
    await two.user.click(copyButton())
    await waitFor(() => expect(shown()).toBe('가상환자n'))
    expect(statusLine().textContent).toBe('우리 메모가 없어 복사할 게 없어요.')
  })

  it('AC-9418.5: 복사가 오래 걸리는 동안 다른 사람으로 옮겼다 돌아왔으면 복사가 되어도 다시 옮기지 않고 그 사람의 copied 상태 줄이다', async () => {
    const { user, worker } = await toMemo(live(memoView()))
    const clip = fakeClipboard()
    clip.hold = true
    await user.click(copyButton())
    await user.click(rowOf('가상환자b'))
    await user.click(rowOf('가상환자a'))
    expect(shown()).toBe('가상환자a')
    await act(async () => clip.held!.ok())
    await waitFor(() => expect(worker.of('memoCopied')).toEqual([{ type: 'memoCopied', visitKey: 'a', text: '우리 메모 a' }]))
    await waitFor(() => expect(statusLine().textContent).toBe(COPIED))
    expect(shown()).toBe('가상환자a')
  })
})

// claim-memo-tune 11-29 오후(시안 ?s=holeremove, design.md 13-4): 빈칸 [빼기]는 후보 단추와 같은 onFill 길이다. 줄머리 기호는 병원 문구(검사를 지난 것, 아니면 기본 문구)의 TPL.mark
describe('claim-memo-tune 빈칸 [빼기] (REQ-9419)', () => {
  const MARK = '!확인 표시가 남아 있어 복사할 수 없어요. 우리 메모를 눌러 표시를 지운 뒤 눌러 주세요.'
  const SIDE = ['Rt', 'Lt', 'both']
  const holed = (key: string, text: string, holeChoices: NonNullable<TargetRow['holeChoices']>, over: Partial<TargetRow> = {}) =>
    row(key, { text, unfinished: true, holes: holeChoices.length, holeChoices, chip: null, ...over })
  /** 맨 앞 사람(보이는 사람)이 first인 입력할 사람 묶음 */
  const firstOf = (...rows: TargetRow[]) => {
    const view = memoView()
    view.targets = { ...view.targets, batch: [...rows, row('b')] }
    return view
  }
  const removeIn = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(within(within(detail()).getByRole('group', { name })).getByRole('button', { name: '빼기' }))

  it('AC-9419.4: [빼기]를 누르면 고친 글이 후보 단추와 같은 길(editMemo 한 번, via hole)로 가고 학습 저장은 없다. 다른 확인 표시가 없으면 Worker 답 전에 초록 단추가 눌러지고 mark 상태 줄이 사라진다', async () => {
    const { user, worker } = await toMemo(firstOf(holed('m', '◈MBB L4,5 Rt\n◈[좌우 확인]', [{ hole: '[좌우 확인]', choices: SIDE }])))
    expect(shown()).toBe('가상환자m')
    expect(copyButton().disabled).toBe(true)
    expect(statusLine().textContent).toBe(MARK)
    await removeIn(user, '빈칸 1 [좌우 확인]')
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'm', text: '◈MBB L4,5 Rt', via: 'hole' }]))
    await settle()
    expect(worker.of('editMemo')).toHaveLength(1)
    expect(ourMemo()).toBe('◈MBB L4,5 Rt')
    expect(copyButton().disabled).toBe(false)
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
    expect(learnStore.saveLearned).not.toHaveBeenCalled()
  })

  it('AC-9419.4: 다른 확인 표시가 남았으면 mark 상태 줄과 막힌 초록 단추 그대로다', async () => {
    const { user, worker } = await toMemo(
      firstOf(
        holed('m', '◈[좌우 확인] 가상시술\n◈[부위 확인] 가상주사', [
          { hole: '[좌우 확인]', choices: SIDE },
          { hole: '[부위 확인]', choices: ['wrist'] },
        ]),
      ),
    )
    await removeIn(user, '빈칸 1 [좌우 확인]')
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'm', text: '◈가상시술\n◈[부위 확인] 가상주사', via: 'hole' }]))
    await settle()
    expect(ourMemo()).toBe('◈가상시술\n◈[부위 확인] 가상주사')
    expect(statusLine().textContent).toBe(MARK)
    expect(copyButton().disabled).toBe(true)
  })

  it("AC-9419.3·AC-9419.4: 메모가 그 줄 하나뿐이면 빈 글이 가고 상태 줄은 지금처럼 none('우리 메모가 없어 복사할 게 없어요.')이다", async () => {
    const { user, worker } = await toMemo(firstOf(holed('m', '◈[좌우 확인]', [{ hole: '[좌우 확인]', choices: SIDE }])))
    await removeIn(user, '빈칸 1 [좌우 확인]')
    await waitFor(() => expect(worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'm', text: '', via: 'hole' }]))
    await settle()
    expect(statusLine().textContent).toBe('우리 메모가 없어 복사할 게 없어요.')
    expect(within(memoBox()).getByText('우리 메모가 없어요.')).toBeTruthy()
    expect(copyButton().disabled).toBe(true)
  })

  it('AC-9419.4: 완료한 사람이면 다른 빈칸 단추처럼 완료가 풀리고(reopened), 앞 사람 복사함 글은 지운다', async () => {
    const done = holed('m', '◈MBB L4,5 Rt\n◈[좌우 확인]', [{ hole: '[좌우 확인]', choices: SIDE }], { done: true, compare: '다름', inBit: '◈가상 비트 글' })
    const one = await toMemo(firstOf(done))
    await removeIn(one.user, '빈칸 1 [좌우 확인]')
    await waitFor(() => expect(one.worker.of('editMemo')).toHaveLength(1))
    await settle()
    expect(statusLine().textContent).toBe('!메모를 고쳐서 완료가 풀렸어요. 고친 메모를 다시 복사(완료)해 주세요.')
    cleanup()
    const view = memoView()
    view.targets = { ...view.targets, batch: [row('a'), holed('h', '◈MBB L4,5 Rt\n◈[좌우 확인]', [{ hole: '[좌우 확인]', choices: SIDE }])] }
    const two = await toMemo(view)
    fakeClipboard()
    await two.user.click(copyButton())
    await waitFor(() => expect(shown()).toBe('가상환자h'))
    await removeIn(two.user, '빈칸 1 [좌우 확인]')
    await waitFor(() => expect(ourMemo()).toBe('◈MBB L4,5 Rt'))
    await settle()
    expect(copyButton().disabled).toBe(false)
    expect(copyButton().parentElement!.querySelector('p')).toBeNull()
  })

  it('AC-9419.3·AC-9419.4: 병원 문구의 줄머리 기호(TPL.mark)가 ●이면 ●뿐인 줄을 지운 글이 간다. 병원 문구가 검사를 지나지 못하면 기본 문구의 ◈로 본다', async () => {
    const base = neutralPhrases()
    db.hospital = { phrases: { ...base, TPL: { ...base.TPL, mark: '●' } }, dx_links: [] }
    const one = await toMemo(firstOf(holed('m', '●MBB L4,5 Rt\n●[좌우 확인]', [{ hole: '[좌우 확인]', choices: SIDE }])))
    await removeIn(one.user, '빈칸 1 [좌우 확인]')
    await waitFor(() => expect(one.worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'm', text: '●MBB L4,5 Rt', via: 'hole' }]))
    cleanup()
    db.hospital = { phrases: { TPL: { mark: '●' } }, dx_links: [] }
    const two = await toMemo(firstOf(holed('m', '●MBB L4,5 Rt\n●[좌우 확인]', [{ hole: '[좌우 확인]', choices: SIDE }])))
    await removeIn(two.user, '빈칸 1 [좌우 확인]')
    await waitFor(() => expect(two.worker.of('editMemo')).toEqual([{ type: 'editMemo', visitKey: 'm', text: '●MBB L4,5 Rt\n●', via: 'hole' }]))
  })
})

/** 메모 칸만 바로 그린다. 머리말 알림은 ClaimScreen에 닿기 전에 검사한다. */
function panel(over: { autoBand?: ReactNode; hideDefaultBand?: boolean; onHeadline?(value: unknown): void } = {}, view: MemoScreenView = memoView({ defaultPhrases: true })) {
  const worker = fakeWorker(() => view)
  return render(
    <MemoPanel
      channel={claimChannel(worker)}
      stream={vi.fn() as never}
      load={1}
      check={1}
      visible={PERIOD}
      loadedAt="09:00"
      memoBlocked={null}
      settingsStale={false}
      storeStuck={false}
      onStoreStuck={() => {}}
      checkFresh={() => Promise.resolve(true)}
      onLoadRange={() => {}}
      onReload={() => {}}
      {...over}
    />,
  )
}

describe('청구 메모 머리말 알림', () => {
  it.each([
    { kind: 'left', expected: { kind: 'left', count: 2 } },
    { kind: 'done', expected: { kind: 'done' } },
    { kind: 'plain', expected: { kind: 'plain' } },
  ])('AC-17115.6 $kind 알림은 종류와 필요한 경우 숫자만 올린다', async ({ kind, expected }) => {
    const onHeadline = vi.fn()
    const done = kind !== 'left'
    const view = memoView({
      table: [tableRow('a', { done }), tableRow('b', { done: true }), tableRow('c', { done, date: PERIOD.to })],
    })
    view.targets.range = { from: PERIOD.from, to: PERIOD.from }
    view.targets.batch = [row('a', { done }), row('b', { done: true })]
    if (kind === 'plain') view.targets.problem = '가상 문제'
    panel({ onHeadline }, view)
    await screen.findByRole('region', { name: '입력 도구' })
    expect(inputButton(done ? 0 : 1)).toBeTruthy()
    expect(onHeadline.mock.calls.at(-1)).toStrictEqual([expected])
    for (const args of onHeadline.mock.calls) {
      expect(args).toHaveLength(1)
      const [value] = args
      expect(Reflect.ownKeys(value).sort()).toEqual(value.kind === 'left' ? ['count', 'kind'] : ['kind'])
      expect(['plain', 'done', 'left']).toContain(value.kind)
      if (value.kind === 'left') expect(value.count).toBeTypeOf('number')
    }
  })

  it('AC-17118.4 확인 표시가 남은 사람을 알리는 창 뒤에는 공통 가림막을 쓴다', async () => {
    const view = memoView()
    view.targets.left = [{ reason: 'mark', rows: [row('m', { unfinished: true, chip: null })] }]
    const { user } = await toMemo(view)
    await user.click(inputButton())
    const dialog = screen.getByRole('dialog', { name: '메모에 확인 표시가 남은 사람이 1명 있어요' })
    expect(dialog.parentElement?.classList.contains(ds.tone.scrim)).toBe(true)
  })
})

describe('memo-auto REQ-10711 메모 설정 띠 자리', () => {
  const DEFAULT_BAND = '아직 우리 병원 문구가 없어 기본 문구로 만들었어요. 처음 학습을 하면 우리 병원 메모 모양에 맞춰져요.'

  it('AC-10711.4: autoBand는 메모 칸 맨 위(단계 표시 아래) · 도구 줄 위에 선다', async () => {
    panel({ autoBand: <section aria-label="띠 시험">띠</section> })
    const tools = await screen.findByRole('region', { name: '입력 도구' })
    const band = screen.getByRole('region', { name: '띠 시험' })
    expect(band.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 메모 칸 맨 위 칸(data-wide-page)의 첫 요소다
    const top = tools.closest('[data-wide-page]')!
    expect(top.firstElementChild).toBe(band)
  })

  it('AC-10711.5: hideDefaultBand면 기본 문구 띠를 숨기고, 없으면 지금처럼 보인다', async () => {
    panel({ autoBand: <section aria-label="띠 시험">적음</section>, hideDefaultBand: true })
    await screen.findByRole('region', { name: '입력 도구' })
    expect(screen.queryByText(DEFAULT_BAND)).toBeNull()
    cleanup()
    panel()
    await screen.findByRole('region', { name: '입력 도구' })
    expect(screen.getByText(DEFAULT_BAND)).toBeTruthy()
  })
})

describe('memo-auto REQ-10712 고친 자리 단추', () => {
  const WHEN = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
  const ASK = { name: 'LA358 · 허리', kind: 'replace' as const, from: '우리 메모 a', to: '우리 메모 a더', after: '', when: WHEN, on: true, left: 3 }
  const RULE = { ...ASK, id: 'l0000a001', made: '2026-10-28' }
  const LINES = [
    { kind: 'replace', old: '우리 메모 a', new: '우리 메모 a더' },
    { kind: 'add', old: '', new: '◈가상 더한 줄' },
    { kind: 'remove', old: '◈가상 뺀 줄', new: '' },
  ]
  /** 저절로 맞추기를 켠 병원의 learnAuto(design.md 7절): 후보 대신 ask */
  const learnAuto = (over: Record<string, unknown> = {}): PrecheckToScreen =>
    ({ type: 'learnAuto', visitKey: 'a', now: false, seen: [], ask: [ASK], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 0, lines: LINES, ...over }) as unknown as PrecheckToScreen
  const band = () => within(detail()).getByRole('region', { name: '저절로 학습' })
  const QUESTION = '고친 대로 앞으로도 쓸까요?'
  const SAVED = '앞으로 이렇게 써요. 다음 환자 메모부터 바뀌어요. 설정 › 병원 문구 › 저절로 바뀐 것에서 되돌릴 수 있어요.'
  const ONCE = '이번 고침만 저장했어요. 같은 고침이 여러 번 모이면 그때 반영돼요.'

  async function editAndAsk(over: Record<string, unknown> = {}) {
    const made = await toMemo(live(memoView()))
    await openMemo(made.user)
    await made.user.type(screen.getByRole('textbox', { name: '가상환자a 우리 메모 고치기' }), '더')
    await made.user.tab()
    await waitFor(() => expect(made.worker.of('editMemo')).toHaveLength(1))
    await act(async () => made.worker.emit(learnAuto(over)))
    return made
  }

  it("AC-10712.1: ask가 오면 학습 띠 자리에 파란 줄 '고친 대로 앞으로도 쓸까요?' + [앞으로도 이렇게](주 단추) [이번만], 줄 보기(바꿈: · 더함: · 뺌:), 작은 글이다. 후보 · 학습함 · 꺼짐 글은 없다", async () => {
    await editAndAsk({ autoOff: true })
    const question = await within(band()).findByText(QUESTION)
    expect((question.parentElement!.getAttribute('class') ?? '').split(/\s+/)).toContain('bg-accent-soft')
    const always = within(band()).getByRole('button', { name: '앞으로도 이렇게' })
    expect(always.className.split(/\s+/)).toContain('bg-action')
    expect(within(band()).getByRole('button', { name: '이번만' }).className.split(/\s+/)).toContain('bg-field')
    const first = within(band()).getByText('바꿈: 우리 메모 a → 우리 메모 a더')
    expect([...first.parentElement!.children].map((line) => line.textContent)).toEqual(['바꿈: 우리 메모 a → 우리 메모 a더', '더함: ◈가상 더한 줄', '뺌: ◈가상 뺀 줄'])
    expect(within(band()).getByText('안 누르면, 같은 고침이 여러 번 모일 때 저절로 반영돼요.')).toBeTruthy()
    expect(band().textContent).not.toContain('고친 줄을 적어 두었어요')
    expect(band().textContent).not.toContain('학습했어요')
    expect(band().textContent).not.toContain('저절로 학습이 꺼져 있어요')
    expect(within(band()).queryByRole('button', { name: '이번만 고친 거예요' })).toBeNull()
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
    expect(learnStore.saveLearned).not.toHaveBeenCalled()
  })

  it('AC-10712.2: [앞으로도 이렇게]는 saveLearned({ add: ask })로 바로 학습하고 초록 글을 보이며, 새 학습을 learnRules로 Worker에 넘긴다(다시 점검 없음)', async () => {
    learnStore.saveLearned.mockResolvedValueOnce({ ok: true, phrases: { learned: [RULE] }, added: ['l0000a001'], before: [] })
    const { user, worker } = await editAndAsk()
    await user.click(await within(band()).findByRole('button', { name: '앞으로도 이렇게' }))
    expect(learnStore.saveLearned).toHaveBeenCalledWith(expect.anything(), { add: [ASK] })
    const saved = await within(band()).findByText(SAVED)
    expect(saved.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-positive-soft', 'text-positive']))
    expect(within(band()).queryByText(QUESTION)).toBeNull()
    await waitFor(() => expect(worker.of('learnRules')).toEqual([{ type: 'learnRules', learned: [RULE], learnWait: [] }]))
    expect(worker.of('check')).toHaveLength(1)
  })

  it('AC-10712.2: 저장이 실패하면 지금처럼 오류 카드와 [다시 저장]이고, 누르면 다시 저장해 초록 글이 된다', async () => {
    learnStore.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-PERSONAL', limit: false })
    const { user } = await editAndAsk()
    await user.click(await within(band()).findByRole('button', { name: '앞으로도 이렇게' }))
    await waitFor(() => expect(within(band()).getByText('오류 번호 E-LEARN-PERSONAL')).toBeTruthy())
    await user.click(within(band()).getByRole('button', { name: '다시 저장' }))
    await within(band()).findByText(SAVED)
    expect(learnStore.saveLearned).toHaveBeenCalledTimes(2)
  })

  it('AC-10712.3: [이번만]은 아무것도 더 저장하지 않고 회색 글이다', async () => {
    const { user } = await editAndAsk()
    await user.click(await within(band()).findByRole('button', { name: '이번만' }))
    const once = within(band()).getByText(ONCE)
    expect(once.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-canvas', 'text-ink-2']))
    expect(within(band()).queryByText(QUESTION)).toBeNull()
    expect(learnStore.saveLearned).not.toHaveBeenCalled()
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
  })

  it("AC-10712.4: valueKinds가 있으면 단추 없이 회색 '이 환자만 다른 {종류}{라|이라} 배우지 않아요.'이고, ask 없이 valueKinds만 있으면 이 줄만 보인다", async () => {
    await editAndAsk({ ask: [], lines: [], valueKinds: ['좌우', '레벨'], valueOnly: 2 })
    const line = await within(band()).findByText('이 환자만 다른 좌우·레벨이라 배우지 않아요.')
    expect(line.className.split(/\s+/)).toEqual(expect.arrayContaining(['bg-canvas', 'text-ink-2']))
    expect([...band().children].map((element) => element.textContent)).toEqual(['이 환자만 다른 좌우·레벨이라 배우지 않아요.'])
    expect(within(band()).queryByRole('button')).toBeNull()
    expect(learnStore.saveLearnEdit).not.toHaveBeenCalled()
  })

  it('AC-10712.4: ask와 valueKinds가 함께 오면 물음 줄과 값만 고침 줄이 함께 보인다(받침 없는 마지막 종류는 라)', async () => {
    await editAndAsk({ valueKinds: ['부위'] })
    await within(band()).findByText(QUESTION)
    expect(within(band()).getByText('이 환자만 다른 부위라 배우지 않아요.')).toBeTruthy()
  })

  it('AC-10712.5: ask와 함께 잇달아 고침이 오면 지금처럼 저장하고 지금 글(두 번 잇달아 고쳐져서 껐어요)을 물음 띠와 함께 보인다', async () => {
    learnStore.saveLearnEdit.mockResolvedValueOnce({ ok: true, phrases: { learned: [{ ...RULE, id: 'l0000a009', name: 'KK062 · 손목', on: false, off: 'edited' }] }, waited: 0, learned: [], off: ['l0000a009'], undo: { rules: [], added: [], waits: [], waitAdded: [] } })
    await editAndAsk({ misses: ['l0000a009'] })
    await within(band()).findByText(QUESTION)
    expect(learnStore.saveLearnEdit).toHaveBeenCalledWith(expect.anything(), { seen: [], misses: ['l0000a009'], sameVisit: [] })
    expect(within(band()).getByText('‘KK062 · 손목’ 학습은 두 번 잇달아 고쳐져서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.')).toBeTruthy()
  })

  it('AC-10712.5: 저절로 맞추기를 끈 병원(ask 없는 learnAuto)의 학습 띠는 지금 그대로 후보 글과 [이번만 고친 거예요] · [조건 바꾸기]다', async () => {
    await editAndAsk({ ask: undefined, seen: [ASK] })
    await within(band()).findByText('고친 줄을 적어 두었어요. 다른 진료에서 한 번 더 똑같이 고치면 그때부터 저절로 이렇게 써요.')
    expect(within(band()).getByRole('button', { name: '이번만 고친 거예요' })).toBeTruthy()
    expect(within(band()).queryByText(QUESTION)).toBeNull()
    expect(within(band()).getByText('우리 메모 a → 우리 메모 a더')).toBeTruthy()
  })
})

// 시안 B 메모 확인 위 칸(ui-mockb AC-17207.4, 시안 .review-top): 화면은 data-* 표시와 숫자 변수(--from · --to)만 달고 움직임 · 빛은 globals.css가 돌린다
describe('ui-mockb AC-17207.4 메모 확인 위 칸', () => {
  const ringOf = () => toolbar().querySelector('[data-ring]') as HTMLElement
  const both = (done: boolean) => {
    const view = memoView()
    view.targets.batch = [row('a', { done: true }), row('b', { done })]
    return view
  }

  it('AC-17207.4: 위 칸은 강조 바탕 카드이고 동그라미 진행(data-ring: 완료 수 / 전체, --to 0~1)과 지금 단추들 · 입력 방식이 있다', async () => {
    panel({}, both(false))
    const tools = await screen.findByRole('region', { name: '입력 도구' })
    expect(tools.hasAttribute('data-featured')).toBe(true)
    expect(tools.className.split(/\s+/)).toEqual(expect.arrayContaining(ds.panel.split(' ')))
    const ring = ringOf()
    expect(ring.textContent).toBe('1/2')
    expect(ring.style.getPropertyValue('--to')).toBe('0.5')
    expect(ring.style.getPropertyValue('--from')).toBe('0')
    expect(ring.style.borderRadius).toBe('')
    expect(ring.className.split(/\s+/)).toEqual(expect.arrayContaining(['size-13.25']))
    for (const name of ['비트 메모 전체 불러오기', '처음 학습', '비트에 입력 (1명)']) expect(within(tools).getByRole('button', { name })).toBeTruthy()
    expect(within(tools).getByRole('region', { name: '입력 방식' })).toBeTruthy()
    expect(tools.hasAttribute('data-done')).toBe(false)
    // 고리 왼쪽, 단추는 그 뒤(시안 차례)
    expect(ring.compareDocumentPosition(within(tools).getByRole('button', { name: '처음 학습' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 거르기 나눔 단추(전체 · 미완료 · 완료)는 위 칸 바로 아래 목록 머리(환자 줄 울타리 안 그대로)
    const seg = within(list()).getByRole('group', { name: '완료로 골라 보기' })
    expect(within(seg).getAllByRole('button').map((button) => button.textContent)).toEqual(['전체 2', '미완료 1', '완료 1'])
  })

  it('AC-17207.4: 모두 완료면 위 칸에 data-done 빛이 붙고 고리는 가득(2/2, --to 1)이다', async () => {
    panel({}, both(true))
    const tools = await screen.findByRole('region', { name: '입력 도구' })
    expect(tools.hasAttribute('data-done')).toBe(true)
    expect(ringOf().textContent).toBe('2/2')
    expect(ringOf().style.getPropertyValue('--to')).toBe('1')
  })

  it('AC-17207.4: 한 사람이 완료가 되면 그 줄에 data-checked · ✓ data-verify가 붙고, 고리는 앞 값(--from)에서 새 값(--to)으로 다시 채워진다', async () => {
    const { user } = await toMemo(live(memoView()))
    fakeClipboard()
    const before = ringOf()
    expect(before.textContent).toBe('0/2')
    expect(rowOf('가상환자a').closest('li')!.hasAttribute('data-checked')).toBe(false)
    await user.click(copyButton())
    await waitFor(() => expect(rowOf('가상환자a').closest('li')!.hasAttribute('data-checked')).toBe(true))
    expect(within(rowOf('가상환자a')).getByText('완료').querySelector('[data-verify] svg')).not.toBeNull()
    expect(rowOf('가상환자b').closest('li')!.hasAttribute('data-checked')).toBe(false)
    const after = ringOf()
    expect(after.textContent).toBe('1/2')
    expect(after.style.getPropertyValue('--from')).toBe('0')
    expect(after.style.getPropertyValue('--to')).toBe('0.5')
    expect(after).not.toBe(before) // 새로 그려 움직임을 다시 튼다
    expect(toolbar().hasAttribute('data-done')).toBe(false)
  })

  it('AC-17207.4: 처음부터 완료인 줄은 메모 칸을 열 때 움직이지 않는다(data-checked · data-verify 없음, 완료 꼬리표는 그대로)', async () => {
    panel({}, both(false))
    await screen.findByRole('region', { name: '입력 도구' })
    const a = rowOf('가상환자a')
    expect(a.closest('li')!.hasAttribute('data-checked')).toBe(false)
    expect(a.querySelector('[data-verify]')).toBeNull()
    expect(within(a).getByText('완료')).toBeTruthy()
  })

  it('AC-17207.4: 완료한 줄은 보기를 [미완료] → [전체]로 바꿔 돌아와도 다시 움직이지 않는다(보기 왕복은 완료가 "된" 것이 아니다)', async () => {
    const { user } = await toMemo(live(memoView()))
    fakeClipboard()
    await user.click(copyButton())
    await waitFor(() => expect(rowOf('가상환자a').closest('li')!.hasAttribute('data-checked')).toBe(true))
    const seg = () => within(list()).getByRole('group', { name: '완료로 골라 보기' })
    await user.click(within(seg()).getByRole('button', { name: /^미완료/ }))
    await waitFor(() => expect(within(list()).queryByRole('button', { name: /가상환자a/ })).toBeNull())
    await user.click(within(seg()).getByRole('button', { name: /^전체/ }))
    const a = await waitFor(() => rowOf('가상환자a'))
    expect(a.closest('li')!.hasAttribute('data-checked')).toBe(false)
    expect(a.querySelector('[data-verify]')).toBeNull()
    expect(within(a).getByText('완료')).toBeTruthy()
  })
})
