// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import { EMPTY_OWN, NEW_ITEM } from '@/lib/audit/own'
import type { AuditOwn, OwnItem } from '@/types/auditOwn'
import type { AuditClient, AuditMonthState, AuditView, PurchaseResult } from '@/types/audit'

const mocks = vi.hoisted(() => ({ open: vi.fn(), create: vi.fn(), save: vi.fn(), settings: vi.fn(), updates: vi.fn(), readOnly: vi.fn(() => false) }))
vi.mock('@/lib/helperLink/connect', () => ({ openHelper: mocks.open }))
vi.mock('@/workers/auditClient', () => ({ createAuditClient: mocks.create }))
vi.mock('@/components/patients/saveFile', () => ({ saveFile: mocks.save }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/claimSettings', () => ({ readRuleSettings: mocks.settings }))
vi.mock('@/lib/storage/ruleChanges', () => ({ readRuleUpdates: mocks.updates }))
vi.mock('@/components/shell/viewing', () => ({ useReadOnly: mocks.readOnly }))
import { useAudit } from './useAudit'

const TODAY = '2026-12-17'
const SIX = ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08', '2026-07']
const SETTINGS = { off: ['IJ-01'], on: [], grade: [] }
const KEY = 'IJ-08|가상0001|2026-11-03'

type Fake = AuditClient & { lose(): void; closed: boolean; scans: Map<string, AuditMonthState> }
/** 흉내 Worker: 받은 달만 기억해 그 달만 보기로 준다 */
function fakeClient(onLost: () => void): Fake {
  const scans = new Map<string, AuditMonthState>()
  const files: AuditView['purchase']['files'] = []
  const fake: Fake = {
    scans,
    closed: false,
    lose: onLost,
    worker: () => ({}) as Worker,
    month: vi.fn(async (month: string) => {
      scans.set(month, 'done')
      return { visits: 10 }
    }),
    mark: vi.fn(async (month: string, state: 'empty' | 'failed') => {
      scans.set(month, state)
      return null
    }),
    view: vi.fn(
      async (months: string[]): Promise<AuditView> => ({
        months: months.filter((month) => scans.has(month)).map((month) => ({ month, state: scans.get(month)!, visits: scans.get(month) === 'done' ? 10 : 0 })),
        ran: [],
        groups: [],
        drugs: [],
        purchase: { files: [...files], months: files.length > 0 ? ['2026-11'] : [], loose: 0 },
      }),
    ),
    purchase: vi.fn(async (file: File): Promise<PurchaseResult> => {
      files.push({ name: file.name, from: '2026-11-01', to: '2026-11-30' })
      return { state: 'ok', lines: 3, unread: 0, from: '2026-11-01', to: '2026-11-30', overlap: false }
    }),
    clearPurchase: vi.fn(async () => {
      files.length = 0
      return null
    }),
    gone: vi.fn(async () => []),
    names: vi.fn(async () => ({ MM131: '가상 처방' })),
    clear: vi.fn(async () => null),
    excel: vi.fn(async () => new ArrayBuffer(8)),
    close: vi.fn(() => {
      fake.closed = true
    }),
  }
  return fake
}

const clients: Fake[] = []
const lanes: ReturnType<typeof makeLane>[] = []
/** visits: 달 → 진료 수(없으면 3). stream: 달마다의 답을 시험이 정한다 */
let visits: Record<string, number> = {}
let stream: (month: string) => Promise<void> = async () => undefined
function makeLane() {
  return {
    hello: vi.fn(async () => ({ state: 'ready' })),
    call: vi.fn(async (_: string, args: { from: string; to: string }) => {
      const days: { date: string; visits: number; memoInBit: number }[] = []
      for (let month = args.from.slice(0, 7); month <= args.to.slice(0, 7); ) {
        const count = visits[month] ?? 3
        if (count > 0) days.push({ date: `${month}-01`, visits: count, memoInBit: 0 })
        const [year, number] = month.split('-').map(Number)
        month = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`
      }
      return { days }
    }),
    stream: vi.fn(async (_: string, args: { from: string; to: string }) => {
      const month = args.to.slice(0, 7)
      await stream(month)
      return { id: `s-${month}`, count: 1 }
    }),
    close: vi.fn(),
  }
}
const read = () => lanes.flatMap((lane) => lane.stream.mock.calls.map(([, args]) => args.to.slice(0, 7)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:40:00Z`) })
  clients.length = 0
  lanes.length = 0
  visits = {}
  stream = async () => undefined
  for (const mock of Object.values(mocks)) mock.mockReset()
  mocks.readOnly.mockReturnValue(false)
  mocks.settings.mockResolvedValue(SETTINGS)
  mocks.updates.mockResolvedValue([])
  mocks.create.mockImplementation((onLost: () => void) => {
    const made = fakeClient(onLost)
    clients.push(made)
    return made
  })
  mocks.open.mockImplementation(() => {
    const made = makeLane()
    lanes.push(made)
    return made
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const item = (id: string): OwnItem => ({ ...NEW_ITEM, id, codes: [{ code: 'MM131', name: '' }], name: id })
const ownOf = (value: AuditOwn | null) => ({ value, latest: async () => value })
const open = () => renderHook(() => useAudit(ownOf(EMPTY_OWN))).result
const openOwn = (value: AuditOwn | null) => renderHook((now: AuditOwn | null) => useAudit(ownOf(now)), { initialProps: value })
async function scanAll(audit: ReturnType<typeof open>) {
  act(() => audit.current.start())
  await waitFor(() => expect(audit.current.scan).toBeNull())
}
/** 그 달을 읽다가 멈춰 있게 한다. 돌려주는 함수를 부르면 답이 온다 */
function hold(at: string) {
  let go = () => undefined as void
  stream = (month) => (month === at ? new Promise((resolve) => (go = () => resolve())) : Promise.resolve())
  return () => go()
}

describe('살펴보기', () => {
  it('AC-15302.1 · AC-15302.4: 처음 값 6달을 오늘이 든 달부터 옛 달 차례로 읽는다. 통로는 하나이고 다 읽으면 닫는다', async () => {
    const audit = open()
    expect(audit.current).toMatchObject({ today: TODAY, period: { back: 6 }, months: SIX, left: SIX, view: null, seenAt: null })
    expect(mocks.open).not.toHaveBeenCalled()
    await scanAll(audit)
    expect(read()).toEqual(SIX)
    expect(lanes).toHaveLength(1)
    expect(lanes[0].close).toHaveBeenCalledTimes(1)
    expect(clients[0].month).toHaveBeenNthCalledWith(1, '2026-12', { from: '2026-12-01', to: TODAY }, 's-2026-12', { settings: SETTINGS, updates: [], own: [] })
    expect(clients[0].month).toHaveBeenNthCalledWith(2, '2026-11', { from: '2026-11-01', to: '2026-11-30' }, 's-2026-11', { settings: SETTINGS, updates: [], own: [] })
    expect(lanes[0].stream).toHaveBeenNthCalledWith(1, 'claim.month', { from: '2026-11-17', to: TODAY })
    expect(audit.current).toMatchObject({ left: [], code: null, basic: false, seenAt: expect.any(Number) })
    expect(audit.current.view?.months.map(({ month }) => month)).toEqual(SIX)
  })

  it('AC-15302.1: 읽은 달 수를 보이고, 남은 시간은 한 달을 읽은 뒤부터 나온다', async () => {
    const audit = open()
    let go = () => undefined as void
    stream = () => new Promise((resolve) => (go = () => resolve()))
    act(() => audit.current.start())
    await waitFor(() => expect(audit.current.scan).toEqual({ month: '2026-12', done: 0, total: 6, leftMs: null }))
    await waitFor(() => expect(lanes[0].stream).toHaveBeenCalledTimes(1))
    vi.setSystemTime(Date.now() + 60_000)
    act(() => go())
    await waitFor(() => expect(audit.current.scan).toEqual({ month: '2026-11', done: 1, total: 6, leftMs: 5 * 60_000 }))
    act(() => audit.current.stop())
  })

  it('AC-15302.1: 조사 기간을 밖에서 정하면 그 달들만 읽고, 앞서 읽은 달은 다시 읽지 않는다', async () => {
    const audit = open()
    await scanAll(audit)
    act(() => audit.current.setPeriod({ from: '2026-05', to: '2026-08' }))
    expect(audit.current.months).toEqual(['2026-08', '2026-07', '2026-06', '2026-05'])
    expect(audit.current.left).toEqual(['2026-06', '2026-05'])
    await waitFor(() => expect(audit.current.view?.months.map(({ month }) => month)).toEqual(['2026-08', '2026-07']))
    await scanAll(audit)
    expect(read()).toEqual([...SIX, '2026-06', '2026-05'])
  })

  it('AC-15302.2: 진료가 0건인 달은 읽지 않고 진료 없음으로 둔다', async () => {
    visits = { '2026-11': 0, '2026-09': 0 }
    const audit = open()
    await scanAll(audit)
    expect(read()).toEqual(['2026-12', '2026-10', '2026-08', '2026-07'])
    expect(clients[0].mark).toHaveBeenCalledWith('2026-11', 'empty')
    expect(audit.current.left).toEqual([])
    expect(audit.current.view?.months.filter(({ state }) => state === 'empty').map(({ month }) => month)).toEqual(['2026-11', '2026-09'])
  })

  it('AC-15302.3: [멈추기]를 누르면 읽은 달은 남고, 이어서 누르면 남은 달만 읽는다. 늦게 온 답은 버린다', async () => {
    const audit = open()
    const go = hold('2026-10')
    act(() => audit.current.start())
    await waitFor(() => expect(read()).toEqual(['2026-12', '2026-11', '2026-10']))
    act(() => audit.current.stop())
    expect(audit.current.scan).toBeNull()
    expect(lanes[0].close).toHaveBeenCalled()
    await act(async () => go())
    expect(clients[0].month).toHaveBeenCalledTimes(2)
    expect(clients[0].closed).toBe(false)
    expect(audit.current).toMatchObject({ left: SIX.slice(2), code: null })
    expect(audit.current.view?.months.map(({ month }) => month)).toEqual(['2026-12', '2026-11'])
    stream = async () => undefined
    await scanAll(audit)
    expect(read()).toEqual(['2026-12', '2026-11', '2026-10', ...SIX.slice(2)])
    expect(audit.current.left).toEqual([])
  })

  it('AC-15302.3: 통로가 끊기면 번호를 알리고 읽은 달은 남는다', async () => {
    const audit = open()
    stream = async (month) => {
      if (month === '2026-11') throw new BridgeError('E-BRIDGE-DISCONNECTED')
    }
    await scanAll(audit)
    expect(audit.current).toMatchObject({ code: 'E-BRIDGE-DISCONNECTED', left: SIX.slice(1) })
    expect(audit.current.view?.months).toHaveLength(1)
  })

  it('AC-15302.3: 한 달의 자료만 틀리면 그 달을 못 읽음으로 두고 다음 달로 간다. 이어서 누르면 그 달만 다시 읽는다', async () => {
    const audit = open()
    stream = async (month) => {
      if (month === '2026-11') throw new BridgeError('E-CLAIM-PARTIAL')
    }
    await scanAll(audit)
    expect(clients[0].mark).toHaveBeenCalledWith('2026-11', 'failed')
    expect(audit.current).toMatchObject({ code: null, left: ['2026-11'] })
    stream = async () => undefined
    await scanAll(audit)
    expect(read().slice(6)).toEqual(['2026-11'])
    expect(audit.current.left).toEqual([])
  })

  it('AC-15302.3: 점검 Worker가 죽으면 읽은 달 · 올린 엑셀 · 표시를 비우고 처음부터 하라고 알린다', async () => {
    const audit = open()
    await scanAll(audit)
    act(() => audit.current.mark(KEY, 'wrong'))
    await act(async () => audit.current.addFiles([new File(['가상'], '가상입고.xlsx')]))
    await waitFor(() => expect(audit.current.purchase?.files).toHaveLength(1))
    act(() => clients[0].lose())
    expect(audit.current).toMatchObject({ code: 'E-AUDIT-FAILED', lost: true, view: null, purchase: null, left: SIX, seenAt: null })
    expect(audit.current.marks.size).toBe(0)
    expect(audit.current.upload.notes).toEqual([])
    expect(clients[0].closed).toBe(true)
    await scanAll(audit)
    expect(clients[1].month).toHaveBeenCalledTimes(6)
    expect(audit.current).toMatchObject({ code: null, lost: false })
  })

  it('AC-15302.3: Worker가 살아 있는 실패는 번호만 알리고, 읽은 달과 표시를 지우지 않는다', async () => {
    const audit = open()
    act(() => audit.current.mark(KEY, 'wrong'))
    const fine = vi.mocked(clients[0].month).getMockImplementation()!
    vi.mocked(clients[0].month).mockImplementation(async (month, ...rest) => {
      if (month === '2026-11') throw Object.assign(new Error('x'), { code: 'E-AUDIT-FAILED' })
      return fine(month, ...rest)
    })
    await scanAll(audit)
    expect(audit.current).toMatchObject({ code: 'E-AUDIT-FAILED', lost: false, left: SIX.slice(1) })
    expect(audit.current.view?.months).toHaveLength(1)
    expect(audit.current.marks.size).toBe(1)
    expect(clients).toHaveLength(1)
  })

  it('AC-15302.3: 읽는 중에 Worker가 죽어도 통로를 닫고 멈춘다', async () => {
    const audit = open()
    hold('2026-11')
    act(() => audit.current.start())
    await waitFor(() => expect(read()).toHaveLength(2))
    act(() => clients[0].lose())
    await waitFor(() => expect(audit.current).toMatchObject({ scan: null, code: 'E-AUDIT-FAILED', left: SIX }))
    expect(lanes[0].close).toHaveBeenCalled()
  })

  it('AC-15302.4: 화면을 떠나면 통로와 Worker를 놓는다', async () => {
    const hook = renderHook(() => useAudit(ownOf(EMPTY_OWN)))
    hold('2026-12')
    act(() => hook.result.current.start())
    await waitFor(() => expect(read()).toHaveLength(1))
    hook.unmount()
    expect(lanes[0].close).toHaveBeenCalled()
    expect(clients.every((client) => client.closed)).toBe(true)
  })

  it.each(['E-HELPER-MISSING', 'E-HELPER-OLD', 'E-BRIDGE-BUSY'])('AC-15302.6: %s면 번호를 알리고, 앞서 본 결과와 엑셀 올리기는 그대로 쓴다', async (code) => {
    const audit = open()
    await scanAll(audit)
    mocks.open.mockImplementation(() => {
      const made = makeLane()
      made.hello.mockResolvedValue({ state: code === 'E-HELPER-MISSING' ? 'no-helper' : 'busy' })
      made.call.mockRejectedValue(new BridgeError(code))
      lanes.push(made)
      return made
    })
    await scanAll(audit)
    expect(audit.current).toMatchObject({ code, left: [] })
    expect(audit.current.view?.months).toHaveLength(6)
    await act(async () => audit.current.addFiles([new File(['가상'], '가상입고.xlsx')]))
    await waitFor(() => expect(audit.current.purchase?.files).toHaveLength(1))
  })

  it('AC-15302.6: 다른 의원을 보는 중에는 이 PC의 비트를 읽지 않는다', () => {
    mocks.readOnly.mockReturnValue(true)
    const audit = open()
    act(() => audit.current.start())
    expect(audit.current).toMatchObject({ readOnly: true, scan: null })
    expect(mocks.open).not.toHaveBeenCalled()
  })

  it('AC-15303.2: 규칙 설정을 못 읽으면 기본 규칙으로 살펴보고 그렇게 알린다', async () => {
    mocks.settings.mockRejectedValue(new Error('offline'))
    const audit = open()
    await scanAll(audit)
    expect(audit.current.basic).toBe(true)
    expect(clients[0].month).toHaveBeenNthCalledWith(1, '2026-12', expect.anything(), 's-2026-12', { settings: { off: [], on: [], grade: [] }, updates: [], own: [] })
  })
})

describe('표시 · 엑셀 · 산 약', () => {
  it('AC-15303.4: 표시는 누르면 켜지고 다시 누르면 꺼진다', () => {
    const audit = open()
    act(() => audit.current.mark(KEY, 'wrong'))
    expect(audit.current.marks.get(KEY)).toBe('wrong')
    act(() => audit.current.mark(KEY, 'ok'))
    expect(audit.current.marks.get(KEY)).toBe('ok')
    act(() => audit.current.mark(KEY, 'ok'))
    expect(audit.current.marks.size).toBe(0)
  })

  it('AC-15303.4 · AC-15304.1: 다시 살펴본 달에 이제 안 걸리는 줄의 표시는 빠지고, 빠진 잘못 청구 수를 알린다', async () => {
    const audit = open()
    await scanAll(audit)
    const [still, fixed, fine, other] = [KEY, 'IJ-08|가상0002|2026-11-05', 'IJ-08|가상0003|2026-11-06', 'IJ-08|가상0004|2026-10-06']
    act(() => [still, fixed, other].forEach((key) => audit.current.mark(key, 'wrong')))
    act(() => audit.current.mark(fine, 'ok'))
    expect(clients[0].gone).not.toHaveBeenCalled()
    vi.mocked(clients[0].gone).mockImplementation(async (_, keys) => keys.filter((key) => key === fixed || key === fine))
    // 10월은 이번에 못 읽었다: 걸렸는지 모르니 표시를 그대로 둔다
    stream = async (month) => {
      if (month === '2026-10') throw new BridgeError('E-CLAIM-PARTIAL')
    }
    await scanAll(audit)
    expect(clients[0].gone).toHaveBeenCalledTimes(1)
    expect(clients[0].gone).toHaveBeenCalledWith('2026-11', [still, fixed, fine])
    expect([...audit.current.marks.keys()]).toEqual([still, other])
    expect(audit.current.dropped).toBe(1)
    stream = async () => undefined
    await scanAll(audit)
    expect(audit.current.dropped).toBe(0)
  })

  it('AC-15303.5 · AC-15304.3: 살펴본 달과 표시를 넘겨 엑셀을 만들고 그 PC에 받는다', async () => {
    const audit = open()
    await scanAll(audit)
    act(() => audit.current.mark(KEY, 'wrong'))
    await act(async () => audit.current.excel('risk'))
    expect(clients[0].excel).toHaveBeenLastCalledWith({ what: 'risk', months: SIX, marks: [[KEY, 'wrong']], own: [] })
    expect(mocks.save).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), `실사대비-위험한곳-${TODAY}.xlsx`)
    await act(async () => audit.current.excel('wrong'))
    expect(clients[0].excel).toHaveBeenLastCalledWith({ what: 'wrong', months: SIX, marks: [[KEY, 'wrong']], own: [] })
    expect(mocks.save).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), `자진신고-세부내역-${TODAY}.xlsx`)
  })

  it('AC-15305.6: 주사약 엑셀에는 견준 달과 사람이 적은 값을 넘긴다', async () => {
    const audit = open()
    await scanAll(audit)
    await act(async () => audit.current.addFiles([new File(['가상'], '가상입고.xlsx')]))
    act(() => audit.current.setInput('12345678', { start: 5, pack: 10 }))
    expect(audit.current.inputs.get('12345678')).toEqual({ start: 5, pack: 10 })
    await act(async () => audit.current.excel('drug'))
    expect(clients[0].excel).toHaveBeenLastCalledWith({ what: 'drug', months: ['2026-11'], inputs: [['12345678', { start: 5, pack: 10 }]] })
    expect(mocks.save).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), `실사대비-주사약-${TODAY}.xlsx`)
  })

  it('AC-15303.5: 엑셀을 못 만들면 번호만 알리고 본 결과는 남는다', async () => {
    const audit = open()
    await scanAll(audit)
    vi.mocked(clients[0].excel).mockRejectedValue(new BridgeError('E-AUDIT-FAILED'))
    await act(async () => audit.current.excel('risk'))
    expect(audit.current).toMatchObject({ excelCode: 'E-AUDIT-FAILED', saving: false, left: [] })
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('AC-15305.2: 못 여는 파일은 까닭을 보이고 앞서 올린 것은 남으며, 뒤 파일은 마저 읽는다', async () => {
    const audit = open()
    await act(async () => audit.current.addFiles([new File(['가상'], '가상1.xlsx')]))
    vi.mocked(clients[0].purchase).mockRejectedValueOnce(new BridgeError('E-AUDIT-FILE'))
    await act(async () => audit.current.addFiles([new File(['x'], '못읽음.pdf'), new File(['가상'], '가상2.xlsx')]))
    await waitFor(() => expect(audit.current.upload.busy).toBe(false))
    expect(audit.current.upload.notes).toEqual([
      { name: '못읽음.pdf', state: 'bad', code: 'E-AUDIT-FILE' },
      { name: '가상2.xlsx', state: 'ok', lines: 3, unread: 0, from: '2026-11-01', to: '2026-11-30', overlap: false },
    ])
    expect(audit.current.purchase?.files.map(({ name }) => name)).toEqual(['가상1.xlsx', '가상2.xlsx'])
    expect(audit.current.code).toBeNull()
  })

  it('AC-15305.2: 칸을 못 찾은 파일은 사람이 고른 칸으로 다시 읽는다', async () => {
    const audit = open()
    const file = new File(['가상'], '가상입고.csv')
    const asked: PurchaseResult = { state: 'pick', unread: 0, sheet: 0, header: 2, heads: ['가', '나'], found: { name: 0 } }
    vi.mocked(clients[0].purchase).mockResolvedValueOnce(asked)
    await act(async () => audit.current.addFiles([file]))
    expect(audit.current.upload.ask).toEqual({ name: '가상입고.csv', result: asked })
    const pick = { sheet: 0, header: 2, cols: { name: 0, qty: 1 }, month: '2026-11' }
    await act(async () => audit.current.choose(pick))
    expect(clients[0].purchase).toHaveBeenLastCalledWith(file, pick)
    expect(audit.current.upload).toMatchObject({ ask: null, notes: [{ name: '가상입고.csv', state: 'ok' }] })
  })

  it('AC-15305.5: 날짜가 일부만 겹쳐 가를 수 없는 파일은 받지 않았다고 알린다. 모두 비울 수 있다', async () => {
    const audit = open()
    await act(async () => audit.current.addFiles([new File(['가상'], '가상1.xlsx')]))
    vi.mocked(clients[0].purchase).mockResolvedValueOnce({ state: 'clash', from: '2026-11-01', to: '2026-11-30' })
    await act(async () => audit.current.addFiles([new File(['가상'], '가상2.xlsx')]))
    expect(audit.current.upload.notes).toEqual([{ name: '가상2.xlsx', state: 'clash', from: '2026-11-01', to: '2026-11-30' }])
    await act(async () => audit.current.clearFiles())
    expect(audit.current.purchase?.files).toEqual([])
    expect(audit.current.upload.notes).toEqual([])
  })
})

describe('더한 항목(specs/audit-own)', () => {
  const A = { ...EMPTY_OWN, items: [item('own-a1')] }
  const AB = { ...EMPTY_OWN, items: [item('own-a1'), item('own-b1')] }
  const finish = async (hook: ReturnType<typeof openOwn>) => {
    act(() => hook.result.current.start())
    await waitFor(() => expect(hook.result.current.scan).toBeNull())
  }

  it('AC-15602.1 · AC-15606.3: 더한 항목을 실어 살펴보고, 못 읽었으면 빼고 살펴본다', async () => {
    const hook = openOwn(A)
    await finish(hook)
    expect(clients[0].month).toHaveBeenCalledWith('2026-12', expect.anything(), 's-2026-12', { settings: SETTINGS, updates: [], own: A.items })
    expect(clients[0].view).toHaveBeenLastCalledWith(SIX, A.items)
    const failed = openOwn(null)
    await finish(failed)
    expect(clients[1].month).toHaveBeenCalledWith('2026-12', expect.anything(), 's-2026-12', { settings: SETTINGS, updates: [], own: [] })
    expect(failed.result.current).toMatchObject({ code: null, left: [] })
  })

  it('AC-15603.1: 살펴본 뒤 항목을 더하거나 이름을 고치면 다시 읽지 않고 보기만 다시 받는다', async () => {
    const hook = openOwn(A)
    expect(clients[0].view).not.toHaveBeenCalled()
    await finish(hook)
    const reads = read().length
    hook.rerender(AB)
    await waitFor(() => expect(clients[0].view).toHaveBeenLastCalledWith(SIX, AB.items))
    expect(read()).toHaveLength(reads)
    expect(hook.result.current.left).toEqual([])
  })

  it('AC-15603.3: 남은 달이 있으면 남은 달과 함께, 이 항목 없이 읽은 달도 다시 읽는다', async () => {
    const hook = openOwn(A)
    const go = hold('2026-10')
    act(() => hook.result.current.start())
    await waitFor(() => expect(read()).toEqual(['2026-12', '2026-11', '2026-10']))
    act(() => hook.result.current.stop())
    await act(async () => go())
    stream = async () => undefined
    hook.rerender(AB)
    await finish(hook)
    expect(read().slice(3)).toEqual(SIX)
    expect(clients[0].month).toHaveBeenLastCalledWith('2026-07', expect.anything(), 's-2026-07', { settings: SETTINGS, updates: [], own: AB.items })
    // 빠진 항목이 없으면 남은 달만 읽는다
    act(() => hook.result.current.setPeriod({ from: '2026-06', to: '2026-12' }))
    await finish(hook)
    expect(read().slice(9)).toEqual(['2026-06'])
  })

  it('AC-15601.4: 항목을 빼거나 조건을 바꾸면 그 항목의 표시도 빠지고 다른 표시는 남는다', async () => {
    const hook = openOwn(AB)
    act(() => {
      hook.result.current.mark(KEY, 'wrong')
      hook.result.current.mark('own-a1|가상0001|2026-11-03', 'wrong')
      hook.result.current.mark('own-b1|가상0001|2026-11-03', 'ok')
    })
    hook.rerender(null) // 아직 못 읽은 것은 뺀 것이 아니다
    expect(hook.result.current.marks.size).toBe(3)
    hook.rerender({ ...EMPTY_OWN, items: [item('own-b1'), item('own-c1')] })
    await waitFor(() => expect([...hook.result.current.marks.keys()]).toEqual([KEY, 'own-b1|가상0001|2026-11-03']))
  })

  it('AC-15603.4 · AC-15601.2: 엑셀에 지금 항목을 함께 넘기고, 처방 이름은 Worker에서 받는다(못 받으면 빈 표)', async () => {
    const hook = openOwn(A)
    await finish(hook)
    await act(async () => hook.result.current.excel('wrong'))
    expect(clients[0].excel).toHaveBeenCalledWith({ what: 'wrong', months: SIX, marks: [], own: A.items })
    expect(await hook.result.current.rxNames()).toEqual({ MM131: '가상 처방' })
    vi.mocked(clients[0].names).mockRejectedValueOnce(new Error('x'))
    expect(await hook.result.current.rxNames()).toEqual({})
  })
})
