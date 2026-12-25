// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import type { DayCount } from '@/types/bridge'
import type { ClaimView, ClaimVisitView, Finding, Grade, PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { claimChannel, type ClaimChannel } from '../claimLoad'
import { ClaimScreen } from '../ClaimScreen'
import type { ClaimHeadline } from '../flow'
import { readMemo, writeDay } from './memo'

// 청구 화면의 저절로 점검(specs/claim-morning REQ-20701 ~ 20706). 가짜 통로 · 가짜 Worker로 화면만 본다. 이름 · 차트번호는 지어낸 것이고 실제 DB에 붙지 않는다

const server = vi.hoisted(() => ({
  on: true as boolean | 'fail',
  saves: [] as boolean[],
  saveFail: false,
  hidden: [] as string[],
  /** 있으면 켜고 끄는 설정이 이것을 기다린다 */
  gate: null as Promise<void> | null,
  counts: [] as unknown[] | null,
  autoState: vi.fn(),
  institution: '12345678',
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => '/claim' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }) } }) }))
vi.mock('@/lib/storage/claimMorning', () => ({
  readMorningOn: async () => {
    await server.gate
    if (server.on === 'fail') throw new Error('x')
    return server.on
  },
  saveMorningOn: async (_sb: unknown, on: boolean) => {
    if (server.saveFail) throw new Error('x')
    server.saves.push(on)
  },
}))
vi.mock('@/lib/storage/claimRuleHide', () => ({ readHiddenRules: async () => server.hidden, saveHiddenRules: async (_sb: unknown, change: (now: readonly string[]) => readonly string[]) => change(server.hidden) }))
vi.mock('@/lib/storage/claimNoteCodes', () => ({ readClaimNoteCodes: async () => [], saveClaimNoteCodes: vi.fn() }))
vi.mock('@/lib/storage/samSettings', () => ({ readSamSettings: async () => ({ pairs: [], cuts: [] }), saveSamSettings: vi.fn() }))
vi.mock('@/lib/storage/ruleChanges', () => ({ readRuleUpdates: async () => [] }))
vi.mock('@/lib/storage/claimCounts', async (original) => ({ ...(await original<typeof import('@/lib/storage/claimCounts')>()), readDayCounts: async () => {
    if (server.counts === null) throw new Error('x')
    return server.counts
  }, upsertDayCounts: async () => undefined }))
vi.mock('@/lib/storage/claimDayCloses', () => ({ readClosedDays: async () => [], closeDays: vi.fn(), reopenDays: vi.fn() }))
vi.mock('@/lib/storage/claimSettings', async (original) => ({ ...(await original<typeof import('@/lib/storage/claimSettings')>()), readRuleSettings: async () => ({ schema: 1, off: [], on: [], grade: [] }), readHospitalSettings: async () => null, readInputMode: async () => null }))
vi.mock('@/lib/storage/memoAuto', () => ({
  readMemoAuto: server.autoState,
  resetMemoAuto: vi.fn(),
  applyPendingNow: vi.fn(),
  readFirstEntered: vi.fn(),
  saveFirstBuild: vi.fn(),
  saveTune: vi.fn(),
  revertMemoAuto: vi.fn(),
  answerMemoAsk: vi.fn(),
  markMemoAutoSeen: vi.fn(),
}))

const DAYS: DayCount[] = [
  { date: '2026-12-23', visits: 85, memoInBit: 0 },
  { date: '2026-12-24', visits: 4, memoInBit: 0 },
  { date: '2026-12-25', visits: 3, memoInBit: 0 },
]
const DAY = { from: '2026-12-24', to: '2026-12-24' }
const DONE_23 = { visit_date: '2026-12-23', visits: 85, need_memo: 2, entered: 2, needs_check: 0, skipped: 0, updated_at: '2026-12-23T10:00:00+00:00' }

const finding = (ruleId: string, grade: Grade): Finding => ({ visitKey: 'k', ruleId, grade, message: `${ruleId} 내용`, detail: '', basis: [] })
const visit = (key: string, name: string, findings: Finding[]): ClaimVisitView => ({
  key,
  chart: key,
  date: '2026-12-24',
  name,
  findings,
  skippedNoHistory: 0,
  skippedNoDx: 0,
  checked: 1,
  memo: { text: '가상 메모' } as ClaimVisitView['memo'],
  rx: ['도수치료'],
  dxNow: [],
  dx: { visitKey: key, missingDx: false, needsCheck: false, issues: [], recommendations: [] },
})
const viewOf = (period: { from: string; to: string }): ClaimView => ({
  period,
  hasDx: true,
  enabledRules: 251,
  memoBlocked: null,
  totals: { checked: 4, hi: 2, mid: 1, lo: 0, patients: 3, historySkips: 0 },
  groups: [
    { ruleId: 'MT-02', title: '도수치료 주 2회', domain: '물리', grade: '확인필요', visitKeys: ['v1', 'v2'], basis: [] },
    { ruleId: 'PT-01', title: '물리치료 3가지', domain: '물리', grade: '알림', visitKeys: ['v3'], basis: [] },
  ],
  visits: [visit('v1', '가상환자A', [finding('MT-02', '확인필요')]), visit('v2', '가상환자B', [finding('MT-02', '확인필요')]), visit('v3', '가상환자C', [finding('PT-01', '알림')]), visit('v4', '가상환자D', [])],
})

type Answers = { check?: (m: { check: number; load: number; visible: { from: string; to: string } }) => PrecheckToScreen | null }
function fakeWorker(answers: Answers = {}) {
  const listeners = new Set<(event: Event) => void>()
  const posted: PrecheckFromScreen[] = []
  const reply = (m: PrecheckFromScreen): PrecheckToScreen | null => {
    if (m.type === 'month') return { type: 'month', id: m.id, load: m.load, ok: true, visits: 4, months: ['2026-12'] }
    if (m.type === 'loadPart') return { type: 'loadPart', part: m.part, id: m.id, load: m.load, ok: true } as PrecheckToScreen
    if (m.type === 'check') return answers.check ? answers.check(m as never) : { type: 'check', check: m.check, load: m.load, ok: true, view: viewOf(m.visible), usedCopy: null }
    if (m.type === 'memoView') {
      const row = (key: string, done: boolean) => ({ key, done, date: DAY.from, name: '가상환자', chart: key, text: '가상 메모', rx: [], rxNames: [], missing: [], warned: false, chartLines: [], rxRows: [], hasMemo: true, compare: '비트에 없음', unfinished: false, sameDay: 1, foundByPc: false, chip: null })
      const targets = { problem: null, range: DAY, code: null, batch: [row('v1', true), row('v2', false), row('v3', false)], left: [], chips: [], typedOverChip: false, replacing: 0 }
      // 메모 칸이 그릴 때는 표를 비운다: 여기서 보는 것은 수뿐이다
      return { type: 'memoView', ask: m.ask, ok: true, view: { period: DAY, memoBlocked: null, noAsk: false, targets, table: [], stuck: null, bit: { has: false, count: 0, period: null } } } as unknown as PrecheckToScreen
    }
    return null
  }
  return {
    posted,
    of: (type: string) => posted.filter((m) => m.type === type),
    postMessage(message: unknown) {
      const m = message as PrecheckFromScreen
      posted.push(m)
      const data = reply(m)
      if (data) queueMicrotask(() => listeners.forEach((fn) => fn({ data } as unknown as Event)))
    },
    addEventListener(type: string, fn: (event: Event) => void) {
      if (type === 'message') listeners.add(fn)
    },
  }
}

/** 도우미: 부른 명령을 모두 적는다. bit = 비트 연결 정상 */
function helper() {
  const state = { bit: true, linked: true, days: DAYS, month: null as null | (() => Promise<{ id: string; count: number }>), datesFail: false, sent: [] as string[] }
  let next = 0
  const stream = vi.fn((cmd: string) => {
    state.sent.push(cmd)
    if (cmd === 'claim.month' && state.month) return state.month()
    return Promise.resolve({ id: `${cmd}-${++next}`, count: 1 })
  })
  const call = vi.fn((cmd: string) => {
    state.sent.push(cmd)
    if (!state.linked) return Promise.reject(new BridgeError('E-BRIDGE-DISCONNECTED'))
    if (cmd === 'bit.check') return Promise.resolve({ steps: [{ name: 'db', ok: state.bit }], registered: true, institutionCode: server.institution })
    return state.datesFail ? Promise.reject(new BridgeError('E-BIT-DB-FAILED')) : Promise.resolve({ days: state.days })
  })
  return { state, stream, call }
}

type Shown = { worker?: ReturnType<typeof fakeWorker>; link?: ReturnType<typeof helper>; morning?: Parameters<typeof ClaimScreen>[0]['morning']; channel?: ClaimChannel; reconnect?: () => Promise<boolean> }
function show({ worker = fakeWorker(), link = helper(), morning = { mode: 'tab' }, channel = claimChannel(worker), reconnect }: Shown = {}) {
  const heads: (ClaimHeadline | null)[] = []
  const view = render(<ClaimScreen channel={channel} call={link.call as never} stream={link.stream as never} morning={morning} reconnect={reconnect} onHeadline={(head) => heads.push(head)} />)
  return { worker, link, channel, head: () => heads[heads.length - 1], ...view }
}
const doneTable = () => screen.findByRole('table', { name: '고칠 환자' })
const today = '2026-12-25'
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-25T08:41:00+09:00') })
  localStorage.clear()
  Object.assign(server, { on: true, saves: [], saveFail: false, hidden: [], gate: null, counts: [DONE_23], institution: '12345678' })
  server.autoState.mockReset().mockRejectedValue(new Error('E-MEMO-AUTO-FAILED'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('청구 탭을 열면', () => {
  it('AC-20701.2 · AC-20702.1 · AC-20705.2: 덜 끝난 어제를 저절로 한 번 불러와 점검하고, 고칠 환자 화면과 그 수를 남긴다', async () => {
    const { link, head } = show()
    await doneTable()
    expect(link.stream).toHaveBeenCalledWith('claim.month', expect.objectContaining({ to: '2026-12-24' }))
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
    await waitFor(() => expect(head()).toEqual({ kind: 'morning', state: 'done', days: '어제' }))
    expect(screen.getByRole('button', { name: /점검 결과/ }).getAttribute('aria-current')).toBe('step')
    await waitFor(() => expect(readMemo('user-1')).toEqual({ used: today, day: today, done: true, from: '2026-12-24', to: '2026-12-24', fix: 2 }))
    // 메모 넣을 사람 = 메모 확인의 입력할 사람 가운데 아직 안 넣은 사람(AC-20702.2)
    const tiles = within(screen.getByRole('list', { name: '점검한 수' })).getAllByRole('listitem')
    await waitFor(() => expect(tiles[1].textContent).toBe('메모 넣을 사람1명은 넣었어요2'))
  })

  it('AC-20701.6: 도우미에 보낸 명령은 읽기와 작업 파일뿐이다', async () => {
    const { link } = show()
    await doneTable()
    expect([...new Set(link.state.sent)].sort()).toEqual(['bit.check', 'claim.dates', 'claim.memos', 'claim.month', 'store.load'])
  })

  it('AC-20706.3 · AC-20701.2: 꺼져 있거나 설정을 못 읽거나 morning이 없으면 지금 화면 그대로다', async () => {
    for (const on of [false, 'fail'] as const) {
      server.on = on
      const { link } = show()
      await screen.findByRole('table', { name: '진료한 날짜' })
      await tick(100)
      expect(link.stream).not.toHaveBeenCalled()
      if (on === 'fail') expect(screen.queryByRole('switch')).toBeNull()
      else expect(screen.getByRole('switch', { name: '저절로 점검' }).getAttribute('aria-checked')).toBe('false')
      cleanup()
    }
    server.on = true
    const worker = fakeWorker()
    const link = helper()
    render(<ClaimScreen channel={claimChannel(worker)} call={link.call as never} stream={link.stream as never} />)
    await screen.findByRole('table', { name: '진료한 날짜' })
    await tick(100)
    expect(link.stream).not.toHaveBeenCalled()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('AC-20701.2: 덜 끝난 날이 오늘뿐이면 점검하지 않고, 남겨 둔 결과가 있으면 그 결과를 고칠 환자 모양 그대로 보인다', async () => {
    server.counts = [DONE_23, { ...DONE_23, visit_date: '2026-12-24', visits: 4 }]
    const first = show()
    await screen.findByRole('table', { name: '진료한 날짜' })
    await tick(100)
    expect(first.link.stream).not.toHaveBeenCalled()
    cleanup()

    server.counts = [DONE_23]
    const one = show()
    await doneTable()
    one.unmount()
    const two = show({ worker: one.worker, channel: one.channel })
    await doneTable()
    expect(two.link.stream).not.toHaveBeenCalled()
    await waitFor(() => expect(two.head()).toEqual({ kind: 'morning', state: 'done', days: '어제' }))
  })
})

describe('사람이 먼저 만졌거나 안 볼 규칙이 있으면', () => {
  it('AC-20701.2: 설정을 읽기 전에 사람이 기간을 골랐으면 저절로 불러오지 않는다', async () => {
    let open = () => {}
    server.gate = new Promise((done) => (open = done))
    const { link } = show()
    await screen.findByRole('table', { name: '진료한 날짜' })
    fireEvent.click(screen.getByRole('button', { name: '지난주' }))
    open()
    await screen.findByRole('switch', { name: '저절로 점검' })
    await tick(100)
    expect(link.stream).not.toHaveBeenCalled()
  })

  it('AC-20705.2 · AC-20702.7: 안 보기로 한 규칙은 빼고 센다', async () => {
    server.hidden = ['MT-02']
    show()
    await screen.findByRole('heading', { name: '고칠 환자가 없어요' })
    await waitFor(() => expect(readMemo('user-1')).toMatchObject({ done: true, fix: 0 }))
  })

  it('AC-20705.2: 사람이 그 기간을 모두 담아 다시 불러오면 숫자도 새 결과로 바뀐다', async () => {
    writeDay('user-1', today, { done: true, off: true, from: '2026-12-24', to: '2026-12-24', fix: 9 })
    show()
    await screen.findByRole('table', { name: '진료한 날짜' })
    fireEvent.click(screen.getByRole('button', { name: '자료 불러오기' }))
    await screen.findByRole('table', { name: '환자' })
    await waitFor(() => expect(readMemo('user-1').fix).toBe(2))
  })
})

describe('하는 중 · 멈추기', () => {
  it('AC-20703.1 · AC-20701.7: 단계가 보이고, [멈추기]는 날짜 고르기로 가며 그날은 더 하지 않는다', async () => {
    const link = helper()
    link.state.month = () => new Promise(() => {})
    const shown = show({ link })
    await screen.findByText('12/24 (목) 자료를 비트에서 읽는 중')
    await waitFor(() => expect(shown.head()).toEqual({ kind: 'morning', state: 'run', days: '어제' }))
    fireEvent.click(screen.getByRole('button', { name: '멈추기' }))
    await screen.findByRole('table', { name: '진료한 날짜' })
    expect(readMemo('user-1').off).toBe(true)
    cleanup()
    const again = show()
    await screen.findByRole('table', { name: '진료한 날짜' })
    await tick(100)
    expect(again.link.stream).not.toHaveBeenCalled()
  })

  it('AC-20701.7 · AC-20702.8: 사람이 [자료 불러오기]를 누르면 지금 결과 화면이 나오고 그날은 저절로 하지 않는다', async () => {
    writeDay('user-1', today, { off: true })
    show()
    await screen.findByRole('table', { name: '진료한 날짜' })
    fireEvent.click(screen.getByRole('button', { name: '자료 불러오기' }))
    await screen.findByRole('table', { name: '환자' })
    expect(screen.queryByRole('button', { name: '고칠 환자만 보기' })).toBeNull()
    cleanup()
    localStorage.clear()
    server.on = false
    show()
    await screen.findByRole('table', { name: '진료한 날짜' })
    fireEvent.click(screen.getByRole('button', { name: '자료 불러오기' }))
    await screen.findByRole('table', { name: '환자' })
    expect(readMemo('user-1').off).toBe(true)
  })

  it('AC-20701.7: 설정을 읽기 전에 사람이 [자료 불러오기]를 눌러도 그날은 저절로 하지 않는다', async () => {
    let open = () => {}
    server.gate = new Promise((done) => (open = done))
    show()
    await screen.findByRole('table', { name: '진료한 날짜' })
    fireEvent.click(screen.getByRole('button', { name: '자료 불러오기' }))
    await screen.findByRole('table', { name: '환자' })
    open()
    await waitFor(() => expect(readMemo('user-1').off).toBe(true))
  })

  it('AC-20701.4: 점검하다 화면을 떠나면 한 번 비킨 것으로 적고 그날 기록은 끝남이 아니다', async () => {
    const link = helper()
    link.state.month = () => new Promise(() => {})
    const { unmount } = show({ link })
    await screen.findByText('12/24 (목) 자료를 비트에서 읽는 중')
    unmount()
    expect(readMemo('user-1')).toEqual({ used: today, day: today, tries: 1 })
  })
})

describe('끝난 화면에서', () => {
  it('AC-20702.6: [전체 결과 보기]는 지금 결과 화면을 열고 [고칠 환자만 보기]로 돌아온다', async () => {
    const { head } = show()
    await doneTable()
    fireEvent.click(screen.getByRole('button', { name: '전체 결과 보기' }))
    await screen.findByRole('table', { name: '환자' })
    await waitFor(() => expect(head()).toEqual({ kind: 'result' }))
    fireEvent.click(screen.getByRole('button', { name: '고칠 환자만 보기' }))
    await doneTable()
  })

  it('AC-20702.5: [다시 점검]은 같은 기간을 비트에서 다시 읽고 고친 환자를 뺀다', async () => {
    let fixed = false
    const worker = fakeWorker({
      check: (m) => {
        const view = viewOf(m.visible)
        return { type: 'check', check: m.check, load: m.load, ok: true, view: fixed ? { ...view, visits: view.visits.slice(1) } : view, usedCopy: null }
      },
    })
    const { link } = show({ worker })
    await doneTable()
    fixed = true
    fireEvent.click(screen.getByRole('button', { name: '다시 점검' }))
    await waitFor(() => expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(2))
    await waitFor(() => expect(within(screen.getByRole('table', { name: '고칠 환자' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['가상환자B']))
    await waitFor(() => expect(readMemo('user-1').fix).toBe(1))
    expect(worker.of('loadStart').at(-1)).toMatchObject({ keepEdits: true, keepChoices: true })
  })

  it('AC-20702.4: [메모 확인에서 고치기]와 [다음: 메모 확인]이 메모 확인을 연다', async () => {
    const { head } = show()
    await doneTable()
    fireEvent.click(screen.getByRole('button', { name: '다음: 메모 확인' }))
    await waitFor(() => expect(head()?.kind).not.toBe('morning'))
  })

  it('AC-20706.2: 끄면 저장하고 탭 숫자를 지운다. 저장하지 못하면 그대로 두고 알린다', async () => {
    show()
    await doneTable()
    await waitFor(() => expect(readMemo('user-1').fix).toBe(2))
    const knob = () => screen.getByRole('switch', { name: '저절로 점검' })
    server.saveFail = true
    fireEvent.click(knob())
    await screen.findByText('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.')
    expect(knob().getAttribute('aria-checked')).toBe('true')
    server.saveFail = false
    fireEvent.click(knob())
    await waitFor(() => expect(knob().getAttribute('aria-checked')).toBe('false'))
    expect(server.saves).toEqual([false])
    expect(readMemo('user-1')).toEqual({ used: today, day: today })
  })

  it('AC-20702.4: 숨어서 끝낸 결과를 되살리면 메모 설정 띠를 서버 기록으로 다시 세운다', async () => {
    const one = show()
    await doneTable()
    one.unmount()
    server.autoState.mockClear()
    show({ worker: one.worker, channel: one.channel })
    await doneTable()
    await waitFor(() => expect(server.autoState).toHaveBeenCalled())
  })
})

describe('못 했을 때', () => {
  it('AC-20704.1 · AC-20704.2: 못 한 화면이 나오고, 1분마다 본 연결이 정상이면 저절로 다시 한다', async () => {
    const link = helper()
    link.state.month = () => Promise.reject(new BridgeError('E-BIT-DB-FAILED'))
    link.state.bit = false
    const { head } = show({ link })
    await screen.findByText('연결되면 저절로 다시 점검해요 · 08:41에 해 봤어요')
    await waitFor(() => expect(head()).toEqual({ kind: 'morning', state: 'off', days: '어제' }))
    expect(within(screen.getByRole('table', { name: '아직 점검 안 한 날' })).getAllByRole('row')).toHaveLength(2)
    expect(readMemo('user-1').tries).toBe(1)
    await tick(60_000)
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
    link.state.bit = true
    link.state.month = null
    await tick(60_000)
    await doneTable()
    expect(readMemo('user-1')).toMatchObject({ tries: 1, done: true })
  })

  it('AC-20704.2: 도우미가 꺼졌다 켜지면 다시 붙어 저절로 다시 한다', async () => {
    const link = helper()
    link.state.month = () => {
      link.state.linked = false
      return Promise.reject(new BridgeError('E-HELPER-MISSING'))
    }
    let up = false
    const reconnect = vi.fn(async () => (link.state.linked ||= up))
    show({ link, reconnect })
    await screen.findByText('연결되면 저절로 다시 점검해요 · 08:41에 해 봤어요')
    await tick(60_000)
    expect(reconnect).toHaveBeenCalled()
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
    up = true
    link.state.month = null
    await tick(60_000)
    await doneTable()
  })

  it('AC-20704.2 · AC-20706.3: 다시 할 때 입력 건수를 못 읽었거나 다른 컴퓨터에서 껐으면 불러오지 않는다', async () => {
    const link = helper()
    link.state.month = () => Promise.reject(new BridgeError('E-BIT-DB-FAILED'))
    show({ link })
    await screen.findByText('연결되면 저절로 다시 점검해요 · 08:41에 해 봤어요')
    server.counts = null
    await tick(60_000)
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
    server.counts = [DONE_23]
    server.on = false
    await tick(60_000)
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
  })

  it('AC-20704.2: 다섯 번 못 하면 더 하지 않고 그 글도 없다', async () => {
    writeDay('user-1', today, { tries: 4 })
    const link = helper()
    link.state.month = () => Promise.reject(new BridgeError('E-BIT-DB-FAILED'))
    show({ link })
    await screen.findByText('08:41에 해 봤어요')
    await tick(180_000)
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
  })

  it('AC-20704.1: 날짜 목록부터 못 읽어도 못 한 화면이고, [다시 점검]은 날짜부터 다시 읽는다. [날짜 고르기]는 지금 화면으로 간다', async () => {
    const link = helper()
    link.state.datesFail = true
    show({ link })
    await screen.findByText('연결되면 저절로 다시 점검해요 · 08:41에 해 봤어요')
    expect(screen.getByRole('alert').textContent).toContain('E-BIT-DB-FAILED')
    link.state.datesFail = false
    fireEvent.click(screen.getByRole('button', { name: '다시 점검' }))
    await doneTable()
    cleanup()
    localStorage.clear()
    link.state.datesFail = true
    show({ link })
    await screen.findByText('연결되면 저절로 다시 점검해요 · 08:41에 해 봤어요')
    fireEvent.click(screen.getAllByRole('button', { name: '날짜 고르기' }).at(-1)!)
    await screen.findByRole('heading', { name: '진료한 날짜' })
  })
})

describe('켜 둔 채 날이 바뀜', () => {
  it('AC-20701.8: 10분 넘게 누르지 않았으면 새 날의 점검을 하고, 쓰는 중이면 기다린다', async () => {
    const link = helper()
    show({ link })
    await doneTable()
    vi.setSystemTime(new Date('2026-12-26T08:30:00+09:00'))
    link.state.days = [...DAYS, { date: '2026-12-26', visits: 1, memoInBit: 0 }]
    server.counts = [DONE_23, { ...DONE_23, visit_date: '2026-12-24', visits: 4 }]
    fireEvent.pointerDown(document.body)
    await tick(5 * 60_000)
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
    await tick(10 * 60_000)
    await waitFor(() => expect(link.stream).toHaveBeenLastCalledWith('store.load', expect.anything()))
    expect(link.stream).toHaveBeenCalledWith('claim.month', expect.objectContaining({ to: '2026-12-25' }))
    await waitFor(() => expect(readMemo('user-1')).toMatchObject({ day: '2026-12-26', done: true, from: '2026-12-25', to: '2026-12-25' }))
  })

  it('AC-20702.4: 새 날의 점검은 앞 기간의 입력 결과를 남기지 않는다(메모 확인이 어제 결과로 열리지 않게)', async () => {
    const { worker, channel, link } = show()
    await doneTable()
    channel.keepMemo({ result: { entered: 1 } as never, bit: null })
    vi.setSystemTime(new Date('2026-12-26T08:30:00+09:00'))
    server.counts = [DONE_23, { ...DONE_23, visit_date: '2026-12-24', visits: 4 }]
    await tick(5 * 60_000)
    await waitFor(() => expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(2))
    expect(worker.of('loadStart').at(-1)).toMatchObject({ keepEdits: true })
    expect(worker.of('loadStart').at(-1)).not.toHaveProperty('keepChoices')
    expect(channel.keptMemo()?.result ?? null).toBeNull()
  })

  it('AC-20706.2: 다른 컴퓨터에서 껐으면 새 날에도 하지 않고 스위치도 꺼진다', async () => {
    const { link } = show()
    await doneTable()
    vi.setSystemTime(new Date('2026-12-26T08:30:00+09:00'))
    server.counts = [DONE_23, { ...DONE_23, visit_date: '2026-12-24', visits: 4 }]
    server.on = false
    await tick(15 * 60_000)
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
    expect(screen.getByRole('switch', { name: '저절로 점검' }).getAttribute('aria-checked')).toBe('false')
  })

  it('AC-20701.8: 새 날에 할 것이 없으면 보던 화면 그대로 둔다', async () => {
    const link = helper()
    show({ link })
    await doneTable()
    vi.setSystemTime(new Date('2026-12-26T08:30:00+09:00'))
    link.state.days = DAYS.slice(0, 2)
    server.counts = [DONE_23, { ...DONE_23, visit_date: '2026-12-24', visits: 4 }]
    await tick(15 * 60_000)
    expect(link.state.sent.filter((cmd) => cmd === 'claim.month')).toHaveLength(1)
    expect(screen.getByRole('table', { name: '고칠 환자' })).toBeTruthy()
    expect(readMemo('user-1')).toMatchObject({ day: '2026-12-26', done: true })
  })
})

describe('보이지 않게(quiet)', () => {
  const quiet = () => {
    const onEnd = vi.fn()
    return { onEnd, morning: { mode: 'quiet' as const, onEnd } }
  }

  it('AC-20701.3: 아무것도 그리지 않고 점검해 결과를 맡긴 뒤 한 번 알린다', async () => {
    const { onEnd, morning } = quiet()
    const { container, channel } = show({ morning })
    await waitFor(() => expect(channel.kept()).not.toBeNull())
    expect(container.textContent).toBe('')
    await tick(10_000)
    expect(onEnd.mock.calls).toEqual([['done']])
    expect(channel.kept()).toMatchObject({ look: 'fix', page: 'result', period: { from: '2026-12-24', to: '2026-12-24' } })
    expect(readMemo('user-1')).toMatchObject({ done: true, fix: 2 })
  })

  it('AC-20701.3: 할 날이 없으면 그날은 끝났다고 적는다. 못 하면 알리기만 한다(세는 것은 앱 틀)', async () => {
    server.counts = [DONE_23, { ...DONE_23, visit_date: '2026-12-24', visits: 4 }]
    const none = quiet()
    show({ morning: none.morning })
    await waitFor(() => expect(none.onEnd.mock.calls).toEqual([['none']]))
    expect(readMemo('user-1').done).toBe(true)
    cleanup()
    localStorage.clear()
    server.counts = [DONE_23]
    const failed = quiet()
    const link = helper()
    link.state.month = () => Promise.reject(new BridgeError('E-BIT-DB-FAILED'))
    show({ link, morning: failed.morning })
    await waitFor(() => expect(failed.onEnd.mock.calls).toEqual([['failed']]))
    expect(readMemo('user-1').tries).toBeUndefined()
  })
})

describe('숨은 점검이 비키거나 못 했을 때 사람이 고친 것', () => {
  const next = { morning: { mode: 'quiet' as const, onEnd: () => {} } }
  /** 첫날 점검을 본 뒤, 다음 날 숨은 점검이 자료를 받다가 비킨다 */
  async function interrupted() {
    const one = show()
    await doneTable()
    one.unmount()
    vi.setSystemTime(new Date('2026-12-26T08:30:00+09:00'))
    server.counts = [DONE_23, { ...DONE_23, visit_date: '2026-12-24', visits: 4 }]
    const link = helper()
    link.state.month = () => new Promise(() => {})
    const two = show({ worker: one.worker, channel: one.channel, link, ...next })
    await waitFor(() => expect(link.state.sent).toContain('claim.month'))
    two.unmount()
    return one
  }

  it('AC-20701.4: 저장하지 못한 고친 메모를 남기고, 같은 사람 · 같은 의원이면 다음 점검이 이어받는다', async () => {
    const { worker, channel } = await interrupted()
    expect(worker.of('loadStart').at(-1)).toMatchObject({ keepEdits: true })
    expect(channel.left()).toMatchObject({ owner: { user: 'user-1', institution: '12345678' } })
    const starts = worker.of('loadStart').length
    show({ worker, channel })
    await doneTable()
    expect(worker.of('loadStart').slice(starts)).toEqual([expect.objectContaining({ keepEdits: true })])
    expect(channel.left()).toBeNull()
  })

  it('AC-20701.4: 그 사이 의원이 바뀌었으면 버린 뒤에 점검한다. 맡긴 결과가 남아 있어도 같다', async () => {
    for (const cut of [true, false]) {
      server.institution = '12345678'
      vi.setSystemTime(new Date('2026-12-25T08:41:00+09:00'))
      localStorage.clear()
      server.counts = [DONE_23]
      let one
      if (cut) one = await interrupted()
      else {
        one = show()
        await doneTable()
        one.unmount()
        vi.setSystemTime(new Date('2026-12-26T08:30:00+09:00'))
      }
      const { worker, channel } = one
      const starts = worker.of('loadStart').length
      server.institution = '87654321'
      show({ worker, channel, ...next })
      await waitFor(() => expect(channel.kept()).not.toBeNull())
      await waitFor(() => expect(worker.of('loadStart').length).toBe(starts + 2))
      expect(worker.of('loadStart')[starts]).not.toHaveProperty('keepEdits')
      cleanup()
    }
  })
})
