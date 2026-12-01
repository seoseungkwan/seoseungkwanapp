// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import type { RevisitCounts, RevisitPlan, RevisitRun, RevisitTagRule } from '@/types/revisit'

// 설정 탭 '리비짓 넣기'(spec revisit-sync REQ-9702~9707 · REQ-9719, design.md 3-8 · 9절, TASK-15).
// 시안 docs/mockups/revisit-sync ?s=nokey|helper|first|on|err-key|err-ip|err-helper의 글 · 자리를 화면 하나로 본다.
// 저장 층 · 통로 · 넣기 차례는 가짜다(실제 Supabase · 확장 · 도우미 · 리비짓에 붙지 않음). 날짜 · 번호 · 숫자는 모두 지어낸 값이다

const store = vi.hoisted(() => ({
  loadRevisitPlan: vi.fn(),
  listRevisitRuns: vi.fn(),
  saveRevisitSchedule: vi.fn(),
  linkRevisit: vi.fn(),
  noteRevisitTest: vi.fn(),
  claimRevisitRun: vi.fn(),
  reportRevisitRun: vi.fn(),
}))
vi.mock('@/lib/storage/revisitSync', () => store)
const rx = vi.hoisted(() => ({ listStatsRxGroups: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => rx)
const lanes = vi.hoisted(() => ({ takeScreenTurn: vi.fn(), openScreenBridge: vi.fn(), openRunLane: vi.fn() }))
vi.mock('./push/lane', () => lanes)
const runner = vi.hoisted(() => ({ runRevisit: vi.fn() }))
vi.mock('@/components/revisit/run/runRevisit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/revisit/run/runRevisit')>()),
  runRevisit: runner.runRevisit,
}))
const pre = vi.hoisted(() => ({ openRevisitPreview: vi.fn() }))
vi.mock('@/components/revisit/run/preview', () => pre)

import { RevisitSync, type RevisitTagsContext } from './RevisitSync'

afterEach(cleanup)

const T = '2026-12-01'
const PC = 'a1b2c3d4e5f60718'
const OTHER = '0f0e0d0c0b0a0918'
const ZERO: RevisitCounts = { picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 }
const VIEWING: Viewing = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '가짜다른의원' }
const SOURCE = readFileSync(join(process.cwd(), 'src/components/revisit/settings/RevisitSync.tsx'), 'utf8')

const TAGS: RevisitTagRule[] = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'F/U', enabled: true, sort: 0, kind: 'lapsed', params: { months: 6 } } as RevisitTagRule,
  { id: '11111111-1111-4111-8111-111111111112', name: '정기주사', enabled: true, sort: 1, kind: 'lapsed', params: { months: 12 } } as RevisitTagRule,
  { id: '11111111-1111-4111-8111-111111111113', name: '장기미방문', enabled: true, sort: 2, kind: 'lapsed', params: { months: 6 } } as RevisitTagRule,
]

function plan(over: Partial<RevisitPlan> = {}): RevisitPlan {
  return {
    enabled: true,
    autoOn: true,
    firstOpenOn: true,
    eveningOn: true,
    eveningAt: '19:30',
    pcTag: PC,
    revisitHospital: 123,
    testedAt: '2026-12-01T08:46:00+09:00',
    stopError: null,
    stopAt: null,
    throughDay: '2026-11-30',
    firstFrom: '2025-11-29',
    firstTo: '2026-11-28',
    firstState: 'done',
    firstPausedOn: null,
    firstFinishedAt: '2026-11-28T13:10:00+09:00',
    today: T,
    tags: TAGS,
    ...over,
  }
}

let seq = 0
function run(over: Partial<RevisitRun> = {}): RevisitRun {
  seq += 1
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    kind: 'open',
    from: '2026-11-30',
    to: '2026-11-30',
    startedAt: '2026-12-01T08:46:00+09:00',
    beatAt: '2026-12-01T08:47:00+09:00',
    finishedAt: '2026-12-01T08:47:00+09:00',
    stopped: false,
    error: null,
    planned: 64,
    plannedVisit: 43,
    plannedTagOnly: 21,
    batchesTotal: 1,
    batchesDone: 1,
    counts: { ...ZERO, picked: 64, created: 9, updated: 52, noPhone: 2, rejected: 1, tagOnly: 21 },
    tagCounts: { [TAGS[0].id]: 42 },
    ...over,
  }
}

// 시안 ?s=on의 기록 넷(마지막이 처음 1년)
const ON_RUNS = (): RevisitRun[] => [
  run(),
  run({ kind: 'evening', from: '2026-11-29', to: '2026-11-29', finishedAt: '2026-11-29T19:30:00+09:00', counts: { ...ZERO, created: 6, updated: 33, noPhone: 1, rejected: 1, tagOnly: 11 } }),
  run({ kind: 'evening', from: '2026-11-28', to: '2026-11-28', finishedAt: '2026-11-28T19:30:00+09:00', counts: { ...ZERO, created: 12, updated: 74, same: 1, noPhone: 1, tagOnly: 30 } }),
  run({ kind: 'first', from: '2025-11-29', to: '2026-11-28', finishedAt: '2026-11-28T13:10:00+09:00', counts: { ...ZERO, created: 5961, noPhone: 250, rejected: 3 } }),
]

const READY_HELLO = { state: 'ready', helperVersion: '0.16.0', extensionVersion: '0.6.0', helperUpdateAvailable: false }
const STATUS = { v: 1, hasKey: true, hospital: 123, pcTag: PC, testedAt: '2026-12-01T08:46:00+09:00' }

let bridge: Record<'hello' | 'call' | 'stream' | 'close', ReturnType<typeof vi.fn>>
let replies: Record<string, unknown>

beforeEach(() => {
  vi.clearAllMocks()
  replies = { 'revisit.status': STATUS }
  store.loadRevisitPlan.mockResolvedValue(plan())
  store.listRevisitRuns.mockResolvedValue(ON_RUNS())
  store.saveRevisitSchedule.mockResolvedValue(undefined)
  store.linkRevisit.mockResolvedValue(undefined)
  store.noteRevisitTest.mockResolvedValue(undefined)
  store.reportRevisitRun.mockResolvedValue(undefined)
  rx.listStatsRxGroups.mockResolvedValue([{ id: 'g1', name: '도수치료', codes: ['MM105'], out: [], cond: null, sortOrder: 0 }])
  lanes.takeScreenTurn.mockImplementation(() => ({ ready: Promise.resolve(), release: vi.fn() }))
  bridge = {
    hello: vi.fn(async () => READY_HELLO),
    call: vi.fn(async (cmd: string) => {
      const reply = replies[cmd]
      if (reply instanceof Error) throw reply
      return reply
    }),
    stream: vi.fn(),
    close: vi.fn(),
  }
  lanes.openScreenBridge.mockImplementation(() => bridge)
  lanes.openRunLane.mockImplementation(() => ({ bridge, worker: {}, yielding: () => false }))
  runner.runRevisit.mockResolvedValue({ state: 'done', run: 'r', error: null, stopped: false, counts: ZERO })
  pre.openRevisitPreview.mockReturnValue({ count: vi.fn(async () => 7), close: vi.fn() })
})

const INLINE = new Set(['B', 'KBD', 'SMALL', 'STRONG', 'EM'])
function words(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof Element)) return ''
  const inner = [...node.childNodes].map(words).join('')
  return INLINE.has(node.tagName) ? inner : ` ${inner} `
}
const text = (el: Element | null) => (el ? words(el) : '').replace(/\s+/g, ' ').trim()

/** 그리고 이 PC를 다 물을 때까지 기다린다 */
async function show(props: Parameters<typeof RevisitSync>[0] = {}, viewing: Viewing | null = null) {
  const view = render(
    <ViewingProvider viewing={viewing}>
      <RevisitSync {...props} />
    </ViewingProvider>,
  )
  await screen.findByRole('group', { name: '리비짓 넣기 안 메뉴' })
  await waitFor(() => expect(store.listRevisitRuns).toHaveBeenCalled())
  await waitFor(() => expect(screen.queryByTestId('revisit-loading')).toBeNull())
  if (viewing === null) await waitFor(() => expect(bridge.close).toHaveBeenCalled())
  return view
}
const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

describe('머리 · 안 메뉴 (AC-9702.1 · AC-9702.3)', () => {
  it('AC-9702.1: 작은 제목 · 설명 · 오른쪽 두 단추 묶음(넣기 · 꼬리표 N, aria-pressed) — 처음은 넣기', async () => {
    await show()
    expect(screen.getByRole('heading', { name: '리비짓 넣기' })).toBeTruthy()
    expect(screen.getByText('비트 PC 도우미가 그날 온 분을 이 병원 리비짓 환자 목록에 넣고, 조건에 맞는 분께 꼬리표를 붙여요.')).toBeTruthy()
    const group = screen.getByRole('group', { name: '리비짓 넣기 안 메뉴' })
    const buttons = [...group.querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['넣기', '꼬리표 3'])
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
  })

  it('AC-9702.3: 꼬리표 N을 누르면 넣기 화면 대신 tags 자리, 넣기를 누르면 돌아온다', async () => {
    await show({ tags: <p>가짜 꼬리표 화면</p> })
    await userEvent.click(screen.getByRole('button', { name: '꼬리표 3' }))
    expect(screen.getByText('가짜 꼬리표 화면')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '지금 넣기' })).toBeNull()
    expect(screen.getByRole('button', { name: '꼬리표 3' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: '넣기' }))
    expect(screen.queryByText('가짜 꼬리표 화면')).toBeNull()
    expect(screen.getByRole('button', { name: '지금 넣기' })).toBeTruthy()
  })

  it('AC-9702.3 · AC-9708.1: tags가 함수면 규칙 · 묶음 · 붙은 분 수 · 보는 중 · 저장 뒤 다시 읽기 · 미리 세기를 받는다', async () => {
    const seen: RevisitTagsContext[] = []
    await show({
      tags: (ctx) => {
        seen.push(ctx)
        return <p>꼬리표 {ctx.rules.length}</p>
      },
    })
    await userEvent.click(screen.getByRole('button', { name: '꼬리표 3' }))
    const ctx = seen.at(-1)!
    expect(ctx.rules).toEqual(TAGS)
    expect(ctx.groups).toEqual([{ id: 'g1', name: '도수치료', codes: ['MM105'] }])
    expect(ctx.counts).toEqual({ [TAGS[0].id]: 42 })
    expect(ctx.readOnly).toBe(false)
    expect(await ctx.countFor({ id: null, name: '도수', enabled: true, kind: 'lapsed', params: { months: 6 } } as never)).toBe(7)
    const reads = store.loadRevisitPlan.mock.calls.length
    ctx.onSaved()
    await waitFor(() => expect(store.loadRevisitPlan.mock.calls.length).toBeGreaterThan(reads))
  })

  it('AC-9702.3: 넣기로 돌아오면 미리 세기를 닫는다(통로를 놓음)', async () => {
    const preview = { count: vi.fn(async () => 7), close: vi.fn() }
    pre.openRevisitPreview.mockReturnValue(preview)
    let ctx!: RevisitTagsContext
    await show({ tags: (c) => ((ctx = c), null) })
    await userEvent.click(screen.getByRole('button', { name: '꼬리표 3' }))
    await ctx.countFor({ id: null } as never)
    await userEvent.click(screen.getByRole('button', { name: '넣기' }))
    expect(preview.close).toHaveBeenCalled()
  })

  it('AC-9702.3: 꼬리표 편집기가 닫히면(ctx.onEditorClose) 미리 세기를 닫고 차례를 놓는다 — 다음 편집기는 새로 연다', async () => {
    const turns: { release: ReturnType<typeof vi.fn> }[] = []
    lanes.takeScreenTurn.mockImplementation(() => {
      const turn = { ready: Promise.resolve(), release: vi.fn() }
      turns.push(turn)
      return turn
    })
    const preview = { count: vi.fn(async () => 7), close: vi.fn() }
    pre.openRevisitPreview.mockReturnValue(preview)
    let ctx!: RevisitTagsContext
    await show({ tags: (c) => ((ctx = c), null) })
    await userEvent.click(screen.getByRole('button', { name: '꼬리표 3' }))
    expect(typeof ctx.onEditorClose).toBe('function')
    await ctx.countFor({ id: null } as never)
    const opened = turns.at(-1)!
    ctx.onEditorClose()
    expect(preview.close).toHaveBeenCalledTimes(1)
    expect(opened.release).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '꼬리표 3' }).getAttribute('aria-pressed')).toBe('true')
    await ctx.countFor({ id: null } as never)
    expect(pre.openRevisitPreview).toHaveBeenCalledTimes(2)
  })
})

describe('읽기 실패 (9절)', () => {
  it('9절: 계획 · 기록을 못 읽으면 오류 카드 E-REVISIT-READ + [다시 불러오기]', async () => {
    store.loadRevisitPlan.mockRejectedValueOnce(new Error('E-REVISIT-READ'))
    render(<RevisitSync />)
    expect((await screen.findByRole('alert')).textContent).toContain('E-REVISIT-READ')
    await userEvent.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(await screen.findByRole('button', { name: '지금 넣기' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('?s=nokey · ?s=helper — 열쇠 아직 (AC-9702.2 · AC-9703.1~9703.5)', () => {
  const NOKEY = () => plan({ pcTag: null, revisitHospital: null, testedAt: null, throughDay: null, firstFrom: null, firstTo: null, firstState: 'none', firstFinishedAt: null })

  it('AC-9703.1 · AC-9702.2 · AC-9703.5: 빨간 띠 · 바로 아래 알림 줄 · 차례 넷, 마지막 넣기 · 네 칸 · [지금 넣기] · 최근 기록 · 카드는 없다', async () => {
    store.loadRevisitPlan.mockResolvedValue(NOKEY())
    store.listRevisitRuns.mockResolvedValue([])
    const { container } = await show()
    const body = text(container)
    expect(body).toContain('아직 이어지지 않았어요 · 리비짓 열쇠를 넣어야 해요 처음 한 번만 해요 · 원장 계정으로 비트 PC에서')
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['리비짓에서 열쇠 만들기', '비트 PC에 열쇠 넣기', '꼬리표 보기', '처음 1년 넣기'])
    const band = screen.getByText('아직 이어지지 않았어요').closest('[data-band]')!
    const privacy = screen.getByText(/이 병원 리비짓으로 가요/).closest('[data-privacy]')!
    expect(band.nextElementSibling).toBe(privacy)
    for (const gone of ['마지막으로 넣은 때', '아직 넣지 않았어요.', '보낸 분', '최근 기록', '언제 · 무엇을 넣나요']) expect(body).not.toContain(gone)
    expect(screen.queryByRole('button', { name: '지금 넣기' })).toBeNull()
    expect(screen.getByRole('button', { name: '열쇠 넣기' }).getAttribute('aria-disabled')).not.toBe('true')
  })

  it('AC-9703.2 · AC-9703.3 (?s=helper): [열쇠 넣기] → revisit.link 기다림(단추 aria-disabled · 도는 그림 · 글) → 저장되면 revisit_link · 처음 1년 시작', async () => {
    store.loadRevisitPlan.mockResolvedValue(NOKEY())
    store.listRevisitRuns.mockResolvedValue([])
    let answer!: (v: unknown) => void
    bridge.call.mockImplementation(async (cmd: string) => (cmd === 'revisit.link' ? new Promise((resolve) => (answer = resolve)) : STATUS))
    const { container } = await show()
    await userEvent.click(screen.getByRole('button', { name: '열쇠 넣기' }))
    expect(await screen.findByText('비트 PC 화면에 도우미 창을 띄웠어요. 창에서 열쇠를 넣고 [저장]을 눌러 주세요.')).toBeTruthy()
    expect(screen.getByRole('button', { name: '열쇠 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(container.querySelector('.bit-read-spin')).not.toBeNull()
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null }))
    answer({ v: 1, saved: true, hospital: 123, pcTag: PC, testedAt: '2026-12-01T14:21:00+09:00' })
    await waitFor(() => expect(store.linkRevisit).toHaveBeenCalledWith(PC, 123))
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledWith(expect.anything(), { kind: 'first', manual: true }))
  })

  it('AC-9703.4: 도우미가 없으면 [열쇠 넣기]는 aria-disabled이고 옆 글은 그대로', async () => {
    store.loadRevisitPlan.mockResolvedValue(NOKEY())
    store.listRevisitRuns.mockResolvedValue([])
    bridge.hello.mockResolvedValue({ state: 'no-helper', helperUpdateAvailable: false })
    await show()
    expect(screen.getByRole('button', { name: '열쇠 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('비트 도우미가 있는 이 PC에서만 할 수 있어요')).toBeTruthy()
  })
})

describe('?s=err-helper — 옛 판 (AC-9704.4)', () => {
  it('AC-9704.4: 띠 · 노란 상자 · "아직 넣지 않았어요." · [지금 넣기] 막힘 · 카드(접힘)이고 처음 1년 · 최근 기록 · 차례는 없다. revisit.*를 부르지 않는다', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ pcTag: null, revisitHospital: null, firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null }))
    store.listRevisitRuns.mockResolvedValue([])
    bridge.hello.mockResolvedValue({ state: 'update-helper', helperVersion: '0.15.0', extensionVersion: '0.5.0', helperUpdateAvailable: true })
    const { container } = await show()
    const body = text(container)
    expect(body).toContain('안 됨 · 도우미 업데이트 필요 넣는 PC: 이 PC (비트 도우미 0.15.0)')
    expect(screen.getByRole('heading', { name: '비트 PC 도우미가 옛 판이에요' })).toBeTruthy()
    expect(body).toContain('번호 E-HELPER-OLD')
    expect(body).toContain('아직 넣지 않았어요.')
    expect(screen.getByRole('button', { name: '지금 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(body).toContain('도우미를 업데이트하고 열쇠를 넣으면 쓸 수 있어요')
    expect(container.querySelector('details')?.open).toBe(false)
    for (const gone of ['처음 1년', '최근 기록', '리비짓에서 열쇠 만들기', '이 병원 리비짓으로 가요']) expect(body).not.toContain(gone)
    expect(bridge.call).not.toHaveBeenCalled()
  })
})

describe('?s=on — 연결됨 (AC-9704.1 · AC-9705.1~9705.6 · AC-9706.5 · AC-9707.1 · AC-9702.2)', () => {
  it('시안 차례: 띠 → 마지막 넣기 줄 → 네 칸 → 처음 1년 끝 줄 → [지금 넣기] → 최근 기록 → 카드(펼침) → 알림 줄', async () => {
    const { container } = await show()
    const body = text(container)
    expect(body).toContain('연결됨 리비짓 병원 번호 123 마지막 연결 시험 12월 1일 08:46 넣는 PC: 이 PC · 열쇠는 이 PC에만 있어요 연결 시험 열쇠 바꾸기')
    expect(body).toContain('마지막으로 넣은 때 12월 1일 08:47 · 그날 처음 열 때 · 11월 30일 (월)에 온 분')
    expect(body).toContain('보낸 분 64명 그 가운데 꼬리표만 바뀐 분 21')
    expect(body).toContain('처음 1년 넣기 끝 11월 28일 (토) 13:10 · 6,214명 (새로 5,961 · 뺀 분 253)')
    expect(body).toContain('오늘 지금까지 온 분 + 꼬리표가 바뀐 분을 바로 넣어요')
    expect(screen.getAllByRole('row')).toHaveLength(5)
    const details = container.querySelector('details')!
    expect(details.open).toBe(true)
    const order = [
      screen.getByText('연결됨').closest('[data-band]')!,
      screen.getByText(/마지막으로 넣은 때/),
      screen.getByText('넣은 분 (새로)'),
      screen.getByText('처음 1년 넣기 끝'),
      screen.getByRole('button', { name: '지금 넣기' }),
      screen.getByRole('heading', { name: '최근 기록' }),
      details,
      screen.getByText(/이 병원 리비짓으로 가요/).closest('[data-privacy]')!,
    ]
    for (let i = 1; i < order.length; i += 1) expect(before(order[i - 1], order[i]), String(i)).toBe(true)
  })

  it('AC-9705.4: [지금 넣기] → 넣는 중 줄(도는 그림) → 넣었어요 줄', async () => {
    let finish!: (v: unknown) => void
    runner.runRevisit.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const { container } = await show()
    await userEvent.click(screen.getByRole('button', { name: '지금 넣기' }))
    expect(await screen.findByText('넣는 중… 비트에서 읽는 중')).toBeTruthy()
    expect(screen.getByRole('button', { name: '지금 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(container.querySelector('.bit-read-spin')).not.toBeNull()
    finish({ state: 'done', run: 'r', error: null, stopped: false, counts: { ...ZERO, created: 7, updated: 44, noPhone: 1 } })
    await waitFor(() => expect(text(container)).toMatch(/넣었어요 — \d\d:\d\d · 보낸 분 52 \(새로 7 · 고침 44 · 뺀 분 1: 휴대폰 번호 없음\)/))
  })

  it('AC-9704.5: [연결 시험] → revisit.ping → revisit_test(pc, null)', async () => {
    replies['revisit.ping'] = { v: 1, ok: true, hospital: 123, testedAt: '2026-12-01T14:21:00+09:00' }
    await show()
    await userEvent.click(screen.getByRole('button', { name: '연결 시험' }))
    await waitFor(() => expect(store.noteRevisitTest).toHaveBeenCalledWith(PC, null))
  })

  it('AC-9707.3: 카드에서 바꾸고 [저장]하면 네 값을 저장하고 저장했어요', async () => {
    await show()
    await userEvent.click(screen.getByRole('checkbox', { name: '저녁' }))
    await userEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(store.saveRevisitSchedule).toHaveBeenCalledWith({ autoOn: true, firstOpenOn: true, eveningOn: false, eveningAt: '19:30' }))
    expect(await screen.findByText('저장했어요')).toBeTruthy()
  })

  it('AC-9704.7 · 9절: 넣는 PC가 아니면 넣는 PC: 다른 PC · [연결 시험] · [열쇠 바꾸기] · [지금 넣기] aria-disabled · "넣는 PC에서 누를 수 있어요"', async () => {
    replies['revisit.status'] = { ...STATUS, pcTag: OTHER }
    const { container } = await show()
    expect(text(container)).toContain('넣는 PC: 다른 PC')
    for (const name of ['연결 시험', '열쇠 바꾸기', '지금 넣기']) expect(screen.getByRole('button', { name }).getAttribute('aria-disabled')).toBe('true')
    expect(text(container)).toContain('넣는 PC에서 누를 수 있어요')
  })
})

describe('?s=first — 처음 1년 넣는 중 (AC-9706.2 · AC-9705.2 · AC-9705.3)', () => {
  it('AC-9706.2: 띠 연결됨 · 처음 1년 넣는 중, 네 칸 · 마지막 넣기 줄 없음, 상자 · [지금 넣기] 막힘 · 처음 1년 줄 · 카드(접힘) · 알림 줄', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'running', firstFrom: '2025-12-02', firstTo: T, firstFinishedAt: null, throughDay: null }))
    store.listRevisitRuns.mockResolvedValue([
      run({
        kind: 'first',
        from: '2025-12-02',
        to: T,
        startedAt: '2026-12-01T14:02:00+09:00',
        // 다른 탭 · 다른 PC가 넣는 중 — 방금 소식이 왔다
        beatAt: new Date().toISOString(),
        finishedAt: null,
        planned: 6214,
        batchesTotal: 13,
        batchesDone: 5,
        counts: { ...ZERO, picked: 2500, created: 2431, noPhone: 66, rejected: 3 },
      }),
    ])
    const { container } = await show()
    const body = text(container)
    expect(body).toContain('연결됨 · 처음 1년 넣는 중')
    expect(screen.getByRole('heading', { name: '처음 1년 넣는 중' })).toBeTruthy()
    expect(body).toContain('2025년 12월 2일 ~ 2026년 12월 1일에 온 분 6,214명을 500명씩 넣고 있어요')
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2500')
    for (const gone of ['마지막으로 넣은 때', '넣은 분 (새로)', '아직 넣지 않았어요.']) expect(body).not.toContain(gone)
    expect(screen.getByRole('button', { name: '지금 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(body).toContain('처음 1년 넣기가 끝나면 쓸 수 있어요')
    expect(body).toContain('지난 1년 오늘 14:02 ~ 처음 1년 넣기 2,500 / 6,214')
    expect(container.querySelector('details')?.open).toBe(false)
    expect(body).toContain('이 병원 리비짓으로 가요')
    expect(screen.getByRole('button', { name: '멈추기' }).getAttribute('aria-disabled')).not.toBe('true')
  })

  it('AC-9706.3 · 9절: 멈춘 날이 있으면 멈춤 상자와 [이어 넣기]', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'running', firstFrom: '2025-12-02', firstTo: T, firstPausedOn: T, firstFinishedAt: null }))
    store.listRevisitRuns.mockResolvedValue([run({ kind: 'first', from: '2025-12-02', to: T, stopped: true, planned: 6214, batchesTotal: 13, batchesDone: 6 })])
    await show()
    expect(screen.getByRole('heading', { name: '처음 1년 넣기 멈춤' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '이어 넣기' }))
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledWith(expect.anything(), { kind: 'first', manual: true }))
  })
})

describe('처음 1년이 돌지 않을 때 — 오류 멈춤 · 기다림 (AC-9706.2 · AC-9706.3 · 9절)', () => {
  const RUNNING = { firstState: 'running' as const, firstFrom: '2025-12-02', firstTo: T, firstFinishedAt: null, throughDay: null }
  const band = (container: HTMLElement) => text(container.querySelector('[data-band]'))

  it('AC-9706.2 · AC-9706.3 · 9절: 마지막 처음 1년이 오류(멈춤 셋 밖)로 끝나면 띠 끝 · [멈추기] 없이 오류 멈춤 상자 + [이어 넣기](first, manual)', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan(RUNNING))
    store.listRevisitRuns.mockResolvedValue([
      run({ kind: 'first', from: '2025-12-02', to: T, startedAt: '2026-12-01T14:02:00+09:00', finishedAt: '2026-12-01T14:09:00+09:00', error: 'E-REVISIT-NET', planned: 6214 }),
    ])
    const { container } = await show()
    expect(band(container)).toMatch(/^연결됨 리비짓 병원 번호 123/)
    expect(band(container)).not.toContain('처음 1년 넣는 중')
    expect(screen.getByRole('heading', { name: '처음 1년 넣기 멈춤' })).toBeTruthy()
    expect(text(container)).toContain('넣지 못했어요 — 리비짓에 닿지 못함 (E-REVISIT-NET). [이어 넣기]를 누르거나 30분 뒤 저절로 이어 넣어요.')
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '이어 넣기' }))
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledWith(expect.anything(), { kind: 'first', manual: true }))
  })

  it('AC-9706.2 · 9절: 열쇠 저장 바로 뒤 잡기가 바빠 한 번도 시작하지 못했으면(first none) 기다림 상자 + [이어 넣기]', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null, throughDay: null }))
    store.listRevisitRuns.mockResolvedValue([])
    const { container } = await show()
    expect(band(container)).not.toContain('처음 1년 넣는 중')
    expect(screen.getByRole('heading', { name: '처음 1년 넣기 기다림' })).toBeTruthy()
    expect(text(container)).toContain('잠시 뒤 저절로 시작해요. 바로 하려면 [이어 넣기]를 눌러 주세요.')
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '이어 넣기' }))
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledWith(expect.anything(), { kind: 'first', manual: true }))
  })

  it('AC-9706.2 · AC-9704.7: 넣는 PC가 아니면 [이어 넣기]는 aria-disabled', async () => {
    replies['revisit.status'] = { ...STATUS, pcTag: OTHER }
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null, throughDay: null }))
    store.listRevisitRuns.mockResolvedValue([])
    await show()
    expect(screen.getByRole('button', { name: '이어 넣기' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-9706.2: 끝나지 않은 처음 1년 기록이라도 소식이 3분 넘게 끊겼으면 넣는 중이 아니다 — 띠 끝 · [멈추기] 없이 기다림(숫자는 그대로)', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan(RUNNING))
    store.listRevisitRuns.mockResolvedValue([
      run({
        kind: 'first',
        from: '2025-12-02',
        to: T,
        startedAt: '2026-12-01T14:02:00+09:00',
        beatAt: new Date(Date.now() - 4 * 60_000).toISOString(),
        finishedAt: null,
        planned: 6214,
        batchesTotal: 13,
        batchesDone: 5,
        counts: { ...ZERO, picked: 2500, created: 2431, noPhone: 66, rejected: 3 },
      }),
    ])
    const { container } = await show()
    expect(band(container)).not.toContain('처음 1년 넣는 중')
    expect(screen.getByRole('heading', { name: '처음 1년 넣기 기다림' })).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2500')
    expect(screen.queryByRole('button', { name: '멈추기' })).toBeNull()
    expect(screen.getByRole('button', { name: '이어 넣기' }).getAttribute('aria-disabled')).not.toBe('true')
  })
})

describe('?s=err-key · ?s=err-ip — 멈춤 (AC-9704.2 · AC-9704.3 · AC-9705.1 · AC-9705.5)', () => {
  const failedFirst = () => [
    run({ error: 'E-REVISIT-KEY' }),
    ...ON_RUNS().slice(1),
  ]

  it('AC-9704.2: 빨간 띠 · 오류 상자 · 마지막 넣기 줄 + 그 뒤로 못 넣음 · 네 칸 · [지금 넣기] 막힘 · 기록 실패 줄 · 카드 접힘 · 알림 줄 없음', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ stopError: 'E-REVISIT-KEY', stopAt: '2026-12-01T08:47:00+09:00', throughDay: '2026-11-29' }))
    store.listRevisitRuns.mockResolvedValue(failedFirst())
    const { container } = await show()
    const body = text(container)
    expect(body).toContain('안 됨 · 열쇠를 받지 않음 · 08:47 리비짓 병원 번호 123 넣는 PC: 이 PC · 열쇠는 이 PC에만 있어요')
    expect(screen.getByRole('heading', { name: '리비짓이 열쇠를 받지 않았어요' })).toBeTruthy()
    expect(body).toContain('11월 29일(일)까지 온 분은 리비짓에 그대로 있어요.')
    expect(body).toContain('마지막으로 넣은 때 11월 29일 19:30 · 저녁 넣기 · 11월 29일 (일)에 온 분 그 뒤로 못 넣음')
    expect(body).toContain('넣지 못함 —열쇠를 받지 않음 (E-REVISIT-KEY)')
    expect(screen.getByRole('button', { name: '지금 넣기' }).getAttribute('aria-disabled')).toBe('true')
    expect(body).toContain('오류를 고치면 쓸 수 있어요')
    expect(container.querySelector('details')?.open).toBe(false)
    expect(body).not.toContain('이 병원 리비짓으로 가요')
    await userEvent.click(screen.getByRole('button', { name: '열쇠 다시 넣기' }))
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith('revisit.link', {}))
  })

  it('AC-9704.3: E-REVISIT-IP 띠 · 상자', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ stopError: 'E-REVISIT-IP', stopAt: '2026-12-01T08:47:00+09:00' }))
    store.listRevisitRuns.mockResolvedValue(failedFirst())
    const { container } = await show()
    expect(text(container)).toContain('안 됨 · 인터넷 주소가 막힘 · 08:47')
    expect(screen.getByRole('heading', { name: '리비짓이 이 의원 인터넷 주소(IP)를 막았어요' })).toBeTruthy()
    expect(text(container)).toContain('번호 E-REVISIT-IP')
  })
})

describe('보는 중 · 환자 값 · PC 모양 (AC-9701.3 · AC-9719.2 · AC-9705.6)', () => {
  it('AC-9701.3: 보는 중이면 이 PC를 묻지 않고 넣기의 단추 · 체크 상자 · 입력 칸이 모두 aria-disabled(안 메뉴는 그대로)', async () => {
    const { container } = await show({}, VIEWING)
    expect(lanes.takeScreenTurn).not.toHaveBeenCalled()
    const menu = screen.getByRole('group', { name: '리비짓 넣기 안 메뉴' })
    const controls = [...container.querySelectorAll('button, input')].filter((el) => !menu.contains(el) && !el.closest('summary'))
    expect(controls.length).toBeGreaterThan(5)
    for (const el of controls) expect(el.getAttribute('aria-disabled'), el.outerHTML.slice(0, 80)).toBe('true')
    await userEvent.click(screen.getByRole('button', { name: '지금 넣기' }))
    expect(runner.runRevisit).not.toHaveBeenCalled()
  })

  it('AC-9719.2: 화면은 브라우저 저장소에 쓰지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    await show()
    await userEvent.click(screen.getByRole('button', { name: '지금 넣기' }))
    expect(setItem).not.toHaveBeenCalled()
    expect(SOURCE).not.toMatch(/localStorage|sessionStorage|indexedDB|console\./)
  })

  it('AC-9705.6: 휴대폰 전용 모양을 만들지 않는다(max-md: · sm: · md: 없음)', () => {
    expect(SOURCE).not.toMatch(/\b(?:max-md|max-sm|sm|md):/)
  })
})
