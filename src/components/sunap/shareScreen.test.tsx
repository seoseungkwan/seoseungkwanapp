// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBridge } from '@/components/claim/useBridge'
import { dayTotals } from '@/lib/sunap/ledger'
import { closeSunapDay, listSpends, loadSunapDay, loadSunapSettings, reopenSunapDay, SunapStorageError, type SunapDay } from '@/lib/storage/sunap'
import { listSunapShare, saveSunapCells, saveSunapFixed } from '@/lib/storage/sunapShare'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import type { BridgeState } from '@/types/bridge'
import type { StatsRxGroup } from '@/types/rxGroups'
import { DEFAULT_RSV_KINDS, type Ledger, type LedgerRow, type SunapFixedDay } from '@/types/sunap'
import type { SunapLedgerView } from '@/workers/sunap/messages'
import { SunapScreen } from './SunapScreen'
import type { ShareStatus, SunapShareInput } from './useSunapShare'

// 수납일지 함께 보기 화면(spec sunap-share REQ-1106·REQ-1107, design.md 2·9·10절, 시안 docs/mockups/sunap-share ?s=saved·saving·failed·other).
// 통로(useBridge)·장부 Worker 훅(useSunapWorker)·함께 보기 훅(useSunapShare)·서버 저장 함수는 흉내 낸다.
// 가짜 함께 보기 훅은 화면이 넘긴 값(day·hold·onServerDay·say)을 적어 두고, 시험이 상태(status·savedAt·others)를 바꾼다.
// 이름·차트번호·금액·날짜는 모두 지어낸 값이다(실제 비트·Supabase에 붙지 않는다)

vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => CLIENT }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn() }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/sunap')>()),
  closeSunapDay: vi.fn(),
  reopenSunapDay: vi.fn(),
  loadSunapDay: vi.fn(),
  listSpends: vi.fn(),
  addSpend: vi.fn(),
  updateSpend: vi.fn(),
  deleteSpend: vi.fn(),
  loadSunapSettings: vi.fn(),
  saveSunapSettings: vi.fn(),
}))
vi.mock('@/lib/storage/sunapShare', () => ({ listSunapShare: vi.fn(), saveSunapCells: vi.fn(), saveSunapFixed: vi.fn() }))

type FakeState = { view: SunapLedgerView | null; loading: boolean; loadedAt: Date | null; error: { op: string; code: string } | null }
const fake = vi.hoisted(() => ({
  worker: {},
  state: null as unknown,
  set: null as null | ((update: (prev: never) => unknown) => void),
  load: vi.fn(),
  edit: vi.fn(),
  close: vi.fn(),
  reopen: vi.fn(),
  merge: vi.fn(),
  shareAll: vi.fn(),
  shareDone: vi.fn(),
}))
vi.mock('./useSunapWorker', async () => {
  const React = await import('react')
  return {
    useSunapWorkerObject: () => fake.worker,
    useSunapWorker: () => {
      const [state, setState] = React.useState(() => ({ view: null, loading: false, loadedAt: null, error: null }))
      fake.state = state
      fake.set = setState as never
      return {
        ...state,
        outbox: null,
        load: fake.load,
        edit: fake.edit,
        close: fake.close,
        reopen: fake.reopen,
        merge: fake.merge,
        shareAll: fake.shareAll,
        shareDone: fake.shareDone,
      }
    },
  }
})

// 가짜 함께 보기 훅: 부른 횟수·마지막 입력·hold 기록을 적고, 상태는 시험이 share.set으로 바꾼다
type ShareView = { status: ShareStatus; savedAt: string | null; others: number }
const share = vi.hoisted(() => ({
  calls: 0,
  input: null as unknown,
  holds: [] as boolean[],
  start: { status: 'idle', savedAt: null, others: 0 } as { status: string; savedAt: string | null; others: number },
  set: null as null | ((update: (prev: never) => unknown) => void),
  save: vi.fn(),
  sync: vi.fn(),
}))
vi.mock('./useSunapShare', async () => {
  const React = await import('react')
  return {
    useSunapShare: (input: { hold: boolean }) => {
      const [state, setState] = React.useState(() => share.start)
      share.calls++
      share.input = input
      share.holds.push(input.hold)
      share.set = setState as never
      return { ...state, save: share.save, sync: share.sync }
    },
  }
})

const CLIENT = vi.hoisted(() => ({ fake: 'client' }))
const TODAY = '2026-11-16'

const base: LedgerRow = {
  chart: '',
  name: '',
  time: '09:00',
  kind: 're',
  cash: 0,
  card: 0,
  transfer: 0,
  unpaid: 0,
  health: 0,
  free: false,
  block: false,
  pt: false,
  rsv: { kind: 'none', source: 'bit', at: null },
  note: '',
  edited: [],
  doctor: null,
}
const ROWS: LedgerRow[] = [
  { ...base, chart: '10231', name: '김○○', time: '09:02', card: 15000, block: true, pt: true, rsv: { kind: 'inj', source: 'bit', at: '202611191030' } },
  { ...base, chart: '10877', name: '이○○', time: '09:05', cash: 4700, pt: true },
  { ...base, chart: '15220', name: '윤○○', time: '09:44', card: 31500, block: true, rsv: { kind: 'unknown', source: 'bit', at: '202611210930' } },
]
const ledgerOf = (day: string, closedAt: string | null = null, late = false): Ledger => ({ day, unsure: false, rows: ROWS, paid: [], closedAt, late, doctors: [] })
const TOTALS = dayTotals(ledgerOf(TODAY))
const viewOf = (ledger: Ledger): SunapLedgerView => ({ ...ledger, totals: TOTALS, doctors: null })
const FIXED: SunapFixedDay['fixed'] = { '10231': 'inj', '10877': 'none', '15220': 'unknown' }
const CLOSED_ROW: SunapDay = { day: TODAY, closedAt: '2026-11-16T09:52:00.000Z', late: false, totals: TOTALS }

const GROUPS: StatsRxGroup[] = [
  { id: 'g-block', name: '신경차단술', codes: ['MM110'], sortOrder: 0 },
  { id: 'g-pt', name: '기본 물리치료', codes: ['MM301'], sortOrder: 1 },
]

// 시안·requirements 글 그대로
const LOCK = '환자 이름은 이 PC에서 비트로만 읽고 서버에 올리지 않아요. 고친 칸은 고칠 때마다 차트번호와 함께 서버에 저장돼 병원의 다른 비트 PC에서도 보여요.'
const LOCK_BOLD = '차트번호와 함께 서버에 저장돼'
const FAILED = '고친 칸을 서버에 저장하지 못했어요. 이 PC에는 저장돼 있어요. 인터넷 연결을 확인하고 [저장]을 눌러 주세요.'
const FAILED_BOLD = '고친 칸을 서버에 저장하지 못했어요.'
const others = (n: number) => `다른 PC에서 고친 칸 ${n}개를 함께 불러왔어요. 노란 칸이 고친 칸이에요. 여기서 고쳐도 다른 PC에 그대로 보여요.`
const SAVED_TEXT = '저장했어요. 병원의 다른 비트 PC에서도 보여요.'
const UNKNOWN_BANNER =
  '예약 종류 모름 1줄 — 비트 예약은 있는데 메모에 설정한 말이 하나도 없어요. 다음 예약 칸을 눌러 직접 고르거나, [설정] → 다음 예약 종류에서 종류나 말을 더해 주세요.'

let localClosed: Record<string, { closedAt: string; late: boolean }> = {}
const bridge = vi.mocked(useBridge)

function withBridge(state: BridgeState, helperVersion?: string) {
  bridge.mockReturnValue({
    state,
    hello: helperVersion ? { state, helperVersion, extensionVersion: '0.1.0', helperUpdateAvailable: false } : null,
    helloError: null,
    helperUpdateAvailable: false,
    call: vi.fn(),
    stream: vi.fn(),
    onProgress: vi.fn(),
    close: vi.fn(),
    retry: vi.fn(),
  } as unknown as ReturnType<typeof useBridge>)
}

const setFake = (update: (prev: FakeState) => FakeState) => act(() => fake.set!(update as never))
const viewNow = () => (fake.state as FakeState).view
const setShare = (patch: Partial<ShareView>) => act(() => share.set!(((prev: ShareView) => ({ ...prev, ...patch })) as never))
const shareInput = () => share.input as SunapShareInput

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

beforeEach(() => {
  localClosed = {}
  share.calls = 0
  share.input = null
  share.holds = []
  share.start = { status: 'idle', savedAt: null, others: 0 }
  share.save.mockReset().mockResolvedValue(undefined)
  share.sync.mockReset().mockResolvedValue(true)
  withBridge('ready', '0.8.0')
  vi.mocked(listStatsRxGroups).mockResolvedValue(GROUPS)
  vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: 'g-block', ptGroup: 'g-pt', kinds: DEFAULT_RSV_KINDS })
  vi.mocked(loadSunapDay).mockResolvedValue(null)
  vi.mocked(listSpends).mockResolvedValue([])
  vi.mocked(closeSunapDay).mockResolvedValue(undefined)
  vi.mocked(reopenSunapDay).mockResolvedValue(undefined)
  vi.mocked(saveSunapFixed).mockResolvedValue(undefined)
  fake.load.mockReset().mockImplementation((ask: { day: string }) => {
    const closed = localClosed[ask.day]
    const ledger = ledgerOf(ask.day, closed?.closedAt ?? null, closed?.late ?? false)
    fake.set!((() => ({ view: viewOf(ledger), loading: false, loadedAt: new Date('2026-11-16T09:40:00.000Z'), error: null })) as never)
  })
  fake.edit.mockReset()
  fake.close.mockReset().mockImplementation(async () => {
    const view = viewNow()!
    const closedAt = view.closedAt ?? new Date().toISOString()
    setFake((prev) => ({ ...prev, view: { ...prev.view!, closedAt } }))
    return { day: view.day, totals: TOTALS, late: view.late, fixed: FIXED }
  })
  fake.reopen.mockReset().mockImplementation(async () => {
    setFake((prev) => ({ ...prev, view: { ...prev.view!, closedAt: null } }))
    return { ok: true }
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

async function open() {
  const user = userEvent.setup()
  render(<SunapScreen initialToday={TODAY} />)
  await screen.findByRole('heading', { name: '환자 장부' })
  // 서버 숫자(마감 줄·지출)를 다 읽을 때까지
  await screen.findByRole('region', { name: '지출 목록' })
  return user
}

// 글자 전체가 같은 가장 안쪽 요소(굵은 글자처럼 안에 요소가 섞인 줄)
const fullText = (text: string) =>
  screen.getByText((_, el) => el !== null && el.textContent === text && ![...el.children].some((child) => child.textContent === text))
const queryFullText = (text: string) =>
  screen.queryByText((_, el) => el !== null && el.textContent === text && ![...el.children].some((child) => child.textContent === text))
const chip = () => screen.getByTestId('sunap-state')
const button = (name: string) => screen.queryByRole('button', { name })
const saveButton = () => screen.getByRole('button', { name: '저장' }) as HTMLButtonElement
// a가 문서에서 b보다 앞에 있다
const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const lockBox = () => fullText(LOCK).parentElement!
const STATUS_TEXT = /^(고친 칸 저장됨 · \d\d:\d\d|저장 중…|서버에 저장 못 함)$/
const shareStatuses = () => screen.queryAllByRole('status').filter((el) => STATUS_TEXT.test(el.textContent ?? ''))

describe('AC-1106.1 날짜 줄 차례와 상태 글', () => {
  it('AC-1106.1: 불러온 시각 · [비트에서 다시 불러오기] · [설정] · 상태 글 · [저장] · [마감하기] 차례다', async () => {
    share.start = { status: 'saved', savedAt: '18:52', others: 0 }
    await open()
    const order = [
      screen.getByText('비트에서 18:40 불러옴'),
      button('비트에서 다시 불러오기')!,
      button('설정')!,
      screen.getByText('고친 칸 저장됨 · 18:52'),
      button('저장')!,
      button('마감하기')!,
    ]
    for (let i = 1; i < order.length; i++) expect(before(order[i - 1]!, order[i]!)).toBe(true)
  })

  it('AC-1106.1: saved는 "고친 칸 저장됨 · HH:MM"(role=status)', async () => {
    share.start = { status: 'saved', savedAt: '18:47', others: 0 }
    await open()
    const text = screen.getByText('고친 칸 저장됨 · 18:47')
    expect(text.getAttribute('role')).toBe('status')
    expect(text.className).not.toContain('text-negative')
  })

  it('AC-1106.1: saving은 "저장 중…"(role=status)', async () => {
    share.start = { status: 'saving', savedAt: '18:47', others: 0 }
    await open()
    expect(screen.getByText('저장 중…').getAttribute('role')).toBe('status')
    expect(screen.queryByText(/고친 칸 저장됨/)).toBeNull()
  })

  it('AC-1106.1: failed는 빨강·진한 "서버에 저장 못 함"(role=status)', async () => {
    share.start = { status: 'failed', savedAt: '18:47', others: 0 }
    await open()
    const text = screen.getByText('서버에 저장 못 함')
    expect(text.getAttribute('role')).toBe('status')
    expect(text.className).toContain('text-negative')
    expect(text.className).toContain('font-semibold')
  })

  it('AC-1106.1: idle이면 상태 글이 없고 [저장]은 있다', async () => {
    await open()
    expect(shareStatuses()).toEqual([])
    expect(saveButton()).toBeTruthy()
  })

  it('AC-1106.1: 상태가 바뀌면 상태 글도 바뀐다', async () => {
    await open()
    setShare({ status: 'saving' })
    expect(screen.getByText('저장 중…')).toBeTruthy()
    setShare({ status: 'saved', savedAt: '18:53' })
    expect(screen.getByText('고친 칸 저장됨 · 18:53')).toBeTruthy()
    expect(screen.queryByText('저장 중…')).toBeNull()
  })

  it('AC-1106.1: 함께 보기 훅에 그 날·Worker 통로·마감 줄 넘기기를 준다', async () => {
    await open()
    const input = shareInput()
    expect(input.day).toBe(TODAY)
    expect(input.api.merge).toBe(fake.merge)
    expect(input.api.shareAll).toBe(fake.shareAll)
    expect(input.api.shareDone).toBe(fake.shareDone)
    expect(input.hold).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: '전날' }))
    await waitFor(() => expect(shareInput().day).toBe('2026-11-15'))
  })
})

describe('AC-1106.2 [저장] 단추', () => {
  it('AC-1106.2: [저장]을 누르면 save()를 부른다', async () => {
    const user = await open()
    expect(saveButton().disabled).toBe(false)
    expect(saveButton().getAttribute('aria-busy')).toBeNull()
    expect(saveButton().getAttribute('aria-disabled')).toBeNull()
    await user.click(saveButton())
    expect(share.save).toHaveBeenCalledTimes(1)
  })

  it('AC-1106.2: 저장 중에는 aria-busy·aria-disabled이고 눌러도 아무것도 안 한다', async () => {
    share.start = { status: 'saving', savedAt: null, others: 0 }
    const user = await open()
    expect(saveButton().getAttribute('aria-busy')).toBe('true')
    expect(saveButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(saveButton())
    expect(share.save).not.toHaveBeenCalled()
  })

  it('AC-1106.2: 장부가 아직 없으면 누를 수 없다', async () => {
    fake.load.mockImplementation(() => {})
    render(<SunapScreen initialToday={TODAY} />)
    await screen.findByText('비트에서 장부를 읽는 중이에요')
    await waitFor(() => expect(fake.load).toHaveBeenCalled())
    expect(saveButton().disabled).toBe(true)
  })

  it('AC-1106.2: 비트를 읽는 중이면 누를 수 없다', async () => {
    await open()
    setFake((prev) => ({ ...prev, loading: true }))
    expect(saveButton().disabled).toBe(true)
  })

  it('AC-1106.2: 마감하는 중이면 누를 수 없다', async () => {
    const wait = deferred<boolean>()
    share.sync.mockReturnValueOnce(wait.promise)
    const user = await open()
    await user.click(screen.getByRole('button', { name: '마감하기' }))
    expect(saveButton().disabled).toBe(true)
    await act(async () => wait.resolve(false))
    expect(saveButton().disabled).toBe(false)
  })

  it('AC-1106.2 · AC-17208.2: 알림은 화면 아래 가운데 짧은 알림(role=status, 공용 알림 띠)으로 뜬다', async () => {
    share.save.mockImplementation(async () => shareInput().say(SAVED_TEXT))
    const user = await open()
    await user.click(saveButton())
    const notice = await screen.findByText(SAVED_TEXT)
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.hasAttribute('data-toast')).toBe(true)
    expect(notice.className).toContain('fixed')
    expect(notice.className).toContain('bottom-8.5')
    expect(notice.className).toContain('mx-auto')
  })
})

describe('AC-1106.3 자물쇠 줄', () => {
  it('AC-1106.3: 글이 시안 그대로이고 "차트번호와 함께 서버에 저장돼"만 진한 글자다', async () => {
    await open()
    const line = fullText(LOCK)
    expect([...line.querySelectorAll('b')].map((b) => b.textContent)).toEqual([LOCK_BOLD])
    expect(line.querySelector('b')!.className).toContain('font-semibold')
    expect(screen.queryByText(/이 접수 PC 안에만/)).toBeNull()
  })
})

describe('AC-1106.4 서버에 저장 못 함 상자', () => {
  it('AC-1106.4: failed면 자물쇠 줄 바로 아래에 role=alert 상자(앞 문장 빨강 진한 글자)', async () => {
    share.start = { status: 'failed', savedAt: null, others: 0 }
    await open()
    const box = fullText(FAILED)
    expect(box.getAttribute('role')).toBe('alert')
    expect(lockBox().nextElementSibling).toBe(box)
    const bold = [...box.querySelectorAll('b')]
    expect(bold.map((b) => b.textContent)).toEqual([FAILED_BOLD])
    expect(bold[0]!.className).toContain('text-negative')
    expect(bold[0]!.className).toContain('font-semibold')
  })

  it('AC-1106.4: 저장이 되면 사라진다', async () => {
    share.start = { status: 'failed', savedAt: null, others: 0 }
    await open()
    expect(fullText(FAILED)).toBeTruthy()
    setShare({ status: 'saved', savedAt: '18:55' })
    expect(queryFullText(FAILED)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-1106.4: failed가 아니면 없다', async () => {
    for (const status of ['idle', 'saving', 'saved'] as const) {
      share.start = { status, savedAt: '18:50', others: 0 }
      await open()
      expect(queryFullText(FAILED)).toBeNull()
      cleanup()
    }
  })
})

describe('AC-1106.5 다른 PC에서 고친 칸 알림 줄', () => {
  it('AC-1106.5: others가 1 이상이면 자물쇠 줄 바로 아래 파란 알림 줄(앞 문장 진한 글자), 예약 종류 모름 줄은 그 뒤', async () => {
    share.start = { status: 'saved', savedAt: '18:47', others: 3 }
    await open()
    const banner = fullText(others(3))
    expect(lockBox().nextElementSibling).toBe(banner)
    expect([...banner.querySelectorAll('b')].map((b) => b.textContent)).toEqual(['다른 PC에서 고친 칸 3개를 함께 불러왔어요.'])
    expect(banner.className).toContain('bg-accent-soft')
    expect(before(banner, fullText(UNKNOWN_BANNER))).toBe(true)
  })

  it('AC-1106.5: 실패 상자가 있으면 그 다음이다', async () => {
    share.start = { status: 'failed', savedAt: null, others: 2 }
    await open()
    const box = fullText(FAILED)
    const banner = fullText(others(2))
    expect(lockBox().nextElementSibling).toBe(box)
    expect(box.nextElementSibling).toBe(banner)
    expect(before(banner, fullText(UNKNOWN_BANNER))).toBe(true)
  })

  it('AC-1106.5: 0이면 없다', async () => {
    await open()
    expect(screen.queryByText(/다른 PC에서 고친 칸/)).toBeNull()
    setShare({ others: 1 })
    expect(fullText(others(1))).toBeTruthy()
    setShare({ others: 0 })
    expect(screen.queryByText(/다른 PC에서 고친 칸/)).toBeNull()
  })

  it('AC-1106.5: 마감한 날에도 N이 있으면 보인다', async () => {
    localClosed[TODAY] = { closedAt: CLOSED_ROW.closedAt, late: false }
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED_ROW)
    share.start = { status: 'saved', savedAt: '18:47', others: 4 }
    await open()
    await waitFor(() => expect(chip().textContent).toBe('마감됨 · 18:52'))
    expect(fullText(others(4))).toBeTruthy()
  })
})

describe('AC-1106.6 마감한 날', () => {
  it('AC-1106.6: 상태 글·[저장]·실패 상자가 없고 [마감 풀기]는 있다', async () => {
    localClosed[TODAY] = { closedAt: CLOSED_ROW.closedAt, late: false }
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED_ROW)
    share.start = { status: 'failed', savedAt: '18:40', others: 0 }
    await open()
    await waitFor(() => expect(chip().textContent).toBe('마감됨 · 18:52'))
    expect(shareStatuses()).toEqual([])
    expect(button('저장')).toBeNull()
    expect(queryFullText(FAILED)).toBeNull()
    expect(button('마감 풀기')).toBeTruthy()
    expect(button('마감하기')).toBeNull()
  })

  it('AC-1106.6: 서버에서만 마감한 날도 [저장]이 없다', async () => {
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED_ROW)
    share.start = { status: 'saved', savedAt: '18:40', others: 0 }
    await open()
    await waitFor(() => expect(chip().textContent).toBe('마감됨 · 18:52'))
    expect(button('저장')).toBeNull()
    expect(shareStatuses()).toEqual([])
  })

  it('AC-1106.6: 이 PC에만 마감으로 적힌 날(서버 올리기 실패)도 [저장]이 없다', async () => {
    localClosed[TODAY] = { closedAt: CLOSED_ROW.closedAt, late: false }
    share.start = { status: 'saved', savedAt: '18:40', others: 0 }
    await open()
    expect(button('저장')).toBeNull()
    expect(button('마감하기')).toBeTruthy()
  })
})

describe('AC-1106.7 서버 숫자 화면은 함께 보기를 쓰지 않는다', () => {
  for (const [label, state, version] of [
    ['도우미 없는 기기', 'no-extension', undefined],
    ['옛 도우미', 'ready', '0.7.0'],
  ] as const) {
    it(`AC-1106.7: ${label}는 지금 화면 그대로이고 함께 보기 훅·저장 함수를 부르지 않는다`, async () => {
      withBridge(state, version)
      render(<SunapScreen initialToday={TODAY} />)
      await screen.findByText(/환자 장부는 접수 PC에서만 보여요|도우미 새 판\(0\.8\.0\)을 깔면 장부가 보여요/)
      await act(async () => {})
      expect(share.calls).toBe(0)
      expect(button('저장')).toBeNull()
      expect(screen.getByText('이 기기에서는 마감한 날의 합계·비율만 보여요. 환자 장부는 접수 PC에서만 열려요.')).toBeTruthy()
      for (const fn of [listSunapShare, saveSunapCells, saveSunapFixed]) expect(fn).not.toHaveBeenCalled()
    })
  }
})

describe('AC-1107.1 [마감하기] 차례', () => {
  it('AC-1107.1: sync → Worker close → saveSunapFixed(그날, {late, fixed}) → closeSunapDay 차례이고 상태 칩이 마감됨이 되며 [저장]이 사라진다', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-16T09:52:00.000Z') })
    const user = await open()
    await user.click(screen.getByRole('button', { name: '마감하기' }))
    await waitFor(() => expect(closeSunapDay).toHaveBeenCalledWith(CLIENT, TODAY, TOTALS, false))
    expect(saveSunapFixed).toHaveBeenCalledWith(CLIENT, TODAY, { late: false, fixed: FIXED })
    const order = [share.sync, fake.close, vi.mocked(saveSunapFixed), vi.mocked(closeSunapDay)].map((fn) => fn.mock.invocationCallOrder[0]!)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    await waitFor(() => expect(chip().textContent).toBe('마감됨 · 18:52'))
    expect(button('저장')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-1107.1: sync()가 거짓이면 마감 숫자 상자를 보이고 Worker close·저장을 하지 않는다', async () => {
    share.sync.mockResolvedValueOnce(false)
    const user = await open()
    await user.click(screen.getByRole('button', { name: '마감하기' }))
    expect((await screen.findByRole('alert')).textContent).toContain('마감 숫자를 서버에 올리지 못했어요')
    expect(fake.close).not.toHaveBeenCalled()
    expect(saveSunapFixed).not.toHaveBeenCalled()
    expect(closeSunapDay).not.toHaveBeenCalled()
    expect(chip().textContent).toBe('마감 전')
  })

  it('AC-1107.1: saveSunapFixed가 실패하면 마감 숫자 상자를 보이고 closeSunapDay를 하지 않는다', async () => {
    vi.mocked(saveSunapFixed).mockRejectedValueOnce(new SunapStorageError('offline'))
    const user = await open()
    await user.click(screen.getByRole('button', { name: '마감하기' }))
    expect((await screen.findByRole('alert')).textContent).toContain('마감 숫자를 서버에 올리지 못했어요')
    expect(fake.close).toHaveBeenCalledTimes(1)
    expect(closeSunapDay).not.toHaveBeenCalled()
  })

  it('AC-1107.1: closeSunapDay가 실패하면 마감 숫자 상자를 보인다', async () => {
    vi.mocked(closeSunapDay).mockRejectedValueOnce(new SunapStorageError('failed'))
    const user = await open()
    await user.click(screen.getByRole('button', { name: '마감하기' }))
    expect((await screen.findByRole('alert')).textContent).toContain('마감 숫자를 서버에 올리지 못했어요')
    expect(saveSunapFixed).toHaveBeenCalledTimes(1)
  })

  it('AC-1107.1: Worker가 거절하면 오류 카드이고 서버에 올리지 않는다', async () => {
    fake.close.mockResolvedValueOnce({ code: 'E-STORE-FAILED' })
    const user = await open()
    await user.click(screen.getByRole('button', { name: '마감하기' }))
    expect(await screen.findByText('오류 번호 E-STORE-FAILED')).toBeTruthy()
    expect(saveSunapFixed).not.toHaveBeenCalled()
    expect(closeSunapDay).not.toHaveBeenCalled()
  })

  it('AC-1107.1: [마감 풀기]는 지금 차례(reopenSunapDay → Worker reopen)이고 sync·saveSunapFixed를 부르지 않는다', async () => {
    localClosed[TODAY] = { closedAt: CLOSED_ROW.closedAt, late: false }
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED_ROW)
    const user = await open()
    await waitFor(() => expect(chip().textContent).toBe('마감됨 · 18:52'))
    await user.click(screen.getByRole('button', { name: '마감 풀기' }))
    await waitFor(() => expect(fake.reopen).toHaveBeenCalledTimes(1))
    expect(vi.mocked(reopenSunapDay).mock.invocationCallOrder[0]!).toBeLessThan(fake.reopen.mock.invocationCallOrder[0]!)
    expect(share.sync).not.toHaveBeenCalled()
    expect(saveSunapFixed).not.toHaveBeenCalled()
    await waitFor(() => expect(chip().textContent).toBe('마감 전'))
    expect(button('저장')).toBeTruthy()
  })
})

describe('AC-1107.2·AC-1107.3 다른 PC의 마감·풀기를 받는다', () => {
  it('AC-1107.2: 받은 마감 줄(onServerDay)이 오면 상태 칩이 마감됨 · 시각이 되고 장부를 고칠 수 없으며 [저장]이 사라진다', async () => {
    share.start = { status: 'saved', savedAt: '18:47', others: 0 }
    await open()
    expect(button('김○○ 카드')).toBeTruthy()
    act(() => shareInput().onServerDay(CLOSED_ROW))
    expect(chip().textContent).toBe('마감됨 · 18:52')
    expect(button('저장')).toBeNull()
    expect(screen.queryByText(/고친 칸 저장됨/)).toBeNull()
    expect(button('김○○ 카드')).toBeNull()
    expect(screen.getByText('마감한 날이라 고칠 수 없어요')).toBeTruthy()
    expect(button('마감 풀기')).toBeTruthy()
    expect(button('마감하기')).toBeNull()
    expect(screen.queryByText(/이 PC에는 마감으로 적혔지만/)).toBeNull()
  })

  it('AC-1107.2: 늦은 마감이면 "늦은 마감 · …"', async () => {
    await open()
    act(() => shareInput().onServerDay({ ...CLOSED_ROW, closedAt: '2026-11-17T01:05:00.000Z', late: true }))
    expect(chip().textContent).toBe('늦은 마감 · 11월 17일 10:05')
  })

  it('AC-1107.3: 다른 PC가 마감을 풀면(마감 줄 null) 마감 전이 되고 다시 고칠 수 있다', async () => {
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED_ROW)
    await open()
    await waitFor(() => expect(chip().textContent).toBe('마감됨 · 18:52'))
    expect(button('저장')).toBeNull()
    act(() => shareInput().onServerDay(null))
    expect(chip().textContent).toBe('마감 전')
    expect(button('김○○ 카드')).toBeTruthy()
    expect(button('저장')).toBeTruthy()
    expect(button('마감하기')).toBeTruthy()
  })

  it('AC-1107.3: 이 PC 마감 올리기가 실패해 서버가 마감 전이면, 합친 뒤 이 PC도 마감 전이다', async () => {
    localClosed[TODAY] = { closedAt: CLOSED_ROW.closedAt, late: false }
    await open()
    expect(screen.getByText('이 PC에는 마감으로 적혔지만 서버에는 아직 올라가지 않았어요. [마감하기]를 다시 눌러 주세요.')).toBeTruthy()
    // Worker merge가 서버 closedAt null을 받아 PC 마감을 푼 장부
    setFake((prev) => ({ ...prev, view: { ...prev.view!, closedAt: null } }))
    act(() => shareInput().onServerDay(null))
    expect(chip().textContent).toBe('마감 전')
    expect(screen.queryByText(/이 PC에는 마감으로 적혔지만/)).toBeNull()
    expect(button('저장')).toBeTruthy()
    expect(button('마감하기')).toBeTruthy()
  })
})

describe('AC-1107.4 마감·풀기 중에는 hold', () => {
  it('AC-1107.4: [마감하기] 동안 hold가 참이고 끝나면 거짓이다', async () => {
    const wait = deferred<boolean>()
    share.sync.mockReturnValueOnce(wait.promise)
    const user = await open()
    expect(shareInput().hold).toBe(false)
    await user.click(screen.getByRole('button', { name: '마감하기' }))
    expect(shareInput().hold).toBe(true)
    await act(async () => wait.resolve(true))
    await waitFor(() => expect(closeSunapDay).toHaveBeenCalled())
    await waitFor(() => expect(shareInput().hold).toBe(false))
  })

  it('AC-1107.4: [마감 풀기] 동안 hold가 참이다', async () => {
    localClosed[TODAY] = { closedAt: CLOSED_ROW.closedAt, late: false }
    vi.mocked(loadSunapDay).mockResolvedValue(CLOSED_ROW)
    const wait = deferred<void>()
    vi.mocked(reopenSunapDay).mockReturnValueOnce(wait.promise)
    const user = await open()
    await waitFor(() => expect(chip().textContent).toBe('마감됨 · 18:52'))
    await user.click(screen.getByRole('button', { name: '마감 풀기' }))
    expect(shareInput().hold).toBe(true)
    await act(async () => wait.resolve())
    await waitFor(() => expect(shareInput().hold).toBe(false))
    expect(share.holds).toContain(true)
  })
})
