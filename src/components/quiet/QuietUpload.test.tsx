// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { answerBy, DIRECT_HELLO, fakeLoopback, installFakeHelper, type HelperReplies } from '@/lib/helperLink/fakeHelper.test.data'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import { REVENUE_DAY_KEYS } from '@/types/revenue'
import type { StatsLoaded } from '@/types/stats'
import { QuietUpload } from './QuietUpload'

// 조용한 쪽 처음부터 끝까지 (specs/quiet-upload REQ-18205). 진짜 통로 · runUpload · 저장 코드에 가짜 도우미 창구(WebSocket) · 가짜 Supabase · 가짜 Worker만 넣는다.
// 실제 Supabase · 비트에는 붙지 않고 번호 · 열쇠 · 숫자는 모두 지어낸 값이다
vi.setConfig({ testTimeout: 60_000 })

const server = vi.hoisted(() => ({ sent: [] as { name: string; args: Record<string, unknown> }[], settings: {} as Record<string, unknown> }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      server.sent.push({ name, args })
      const data = () => {
        if (name === 'key_upload_settings') return server.settings
        if (name === 'key_upload_plan') return [{ months: 1, through_day: null }]
        if (name === 'key_claim_upload' || name === 'key_save_dash_days') return true
        return name.includes('marks') || name === 'key_stats_coverage' ? [] : null
      }
      const query: Record<string, unknown> = {}
      for (const method of ['order', 'range']) query[method] = () => query
      query.then = (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) => Promise.resolve({ data: data(), error: null, status: 200 }).then(ok, bad)
      return query
    },
  }),
}))
vi.mock('@/lib/supabase/env', () => ({ supabaseEnv: () => ({ url: 'https://fake.example', anonKey: 'anon-fake' }) }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    throw new Error('로그인 세션을 쓰면 안 된다')
  },
}))
const { requestLoad } = vi.hoisted(() => ({ requestLoad: vi.fn() }))
vi.mock('@/workers/statsClient', () => ({ createStatsWorker: () => ({ postMessage: vi.fn(), terminate: vi.fn() }), requestLoad, requestInjWeek: vi.fn() }))

const KEY = 'f'.repeat(64)
const TODAY = todayInKorea()
const day = (ymd: string): DayPayload =>
  ({
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: ymd === TODAY,
    totals: { patients: 1, newPatients: 1, returning: 0, unknown: 0 },
    rx: [],
    groups: [],
    revisit: ymd === TODAY ? { cohort: 1, within7: null, within14: null, within30: null, after30: null } : { cohort: 0, within7: 0, within14: 0, within30: 0, after30: 0 },
  }) as DayPayload
const SETTINGS = { rx_groups: [], sunap: null, inj_group: null, picks: [], lines: [], stay: [], has_appts: true, today_fresh: false, today_new: false }
const result = (data: unknown): HelperReplies => [{ type: 'result', data }]
const check = (args: Record<string, unknown>, key: string) => result({ steps: ['find', 'db', 'registration'].map((name) => ({ name, ok: true })), registered: true, institutionCode: '19990001', ...(args.uploadKey ? { uploadKey: key } : {}) })
const SHA = 'a'.repeat(64)

const revenueDays = (args: Record<string, unknown>) => {
  const days: unknown[] = []
  for (let at = args.from as string; at <= (args.to as string); at = addDays(at, 1)) days.push(Object.fromEntries(REVENUE_DAY_KEYS.map((name) => [name, name === 'date' ? at : name === 'unconfirmed' || name === 'splitUnconfirmed' ? false : 0])))
  return result({ days, codes: [] })
}
/** 끝(done)을 알린 때 서버에 보낸 수 */
let doneAt: number[] = []
const helperWith = (key: string, revenue: (args: Record<string, unknown>) => HelperReplies = revenueDays) =>
  installFakeHelper({
    answer: answerBy({
      hello: result({ ...DIRECT_HELLO, helperVersion: '0.30.0' }),
      'bit.check': ({ args }) => {
        if (args.uploadKey === 'done') doneAt.push(server.sent.length)
        return check(args, args.uploadKey === 'read' ? key : '')
      },
      'revenue.days': ({ args }) => revenue(args),
      'stats.rows': [
        { type: 'chunk', seq: 0, data: '{}' },
        { type: 'end', count: 1, bytes: 2, sha256: SHA },
      ],
    }),
  })

let loopback: ReturnType<typeof fakeLoopback>
let close: ReturnType<typeof vi.spyOn>
const closed = () => vi.waitFor(() => expect(close).toHaveBeenCalled(), { timeout: 30_000, interval: 10 })
const names = () => server.sent.map((call) => call.name)

beforeEach(() => {
  server.sent = []
  server.settings = { ...SETTINGS }
  doneAt = []
  loopback = fakeLoopback('prompt') // 전용 프로필은 처음이라 '아직 안 물음'이다
  close = vi.spyOn(window, 'close').mockImplementation(() => {})
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
  requestLoad.mockReset().mockImplementation(
    async (_worker: unknown, req: DateRange): Promise<StatsLoaded> => ({
      range: { from: req.from, to: req.to },
      covered: { from: req.from, to: req.to },
      quality: 'valid',
      checks: { noChart: 0, duplicate: 0, noFirst: 0 },
      months: [],
      days: [day(req.to)],
      report: { daily: [], monthly: [] },
    }),
  )
})

afterEach(() => {
  cleanup()
  loopback.restore()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (document as { visibilityState?: unknown }).visibilityState
})

describe('QuietUpload', () => {
  it('AC-18205.2·AC-18205.4: 숨어 있어도 도우미에서 열쇠를 받아 열쇠 함수로만 올리고, 오늘까지의 날 줄을 저장하고 도우미에 끝을 알린 뒤 닫는다', async () => {
    const helper = helperWith(KEY)
    const { container } = render(<QuietUpload />)
    await closed()
    expect(helper.sockets[0]!.sent.find((one) => one.cmd === 'bit.check')!.args).toEqual({ uploadKey: 'read' })
    for (const { name, args } of server.sent) {
      expect(name).toMatch(/^key_/)
      expect(args.p_key).toBe(KEY)
    }
    expect(names()).toEqual(expect.arrayContaining(['key_claim_upload', 'key_save_revenue_range', 'key_add_stats_coverage', 'key_report_upload', 'key_save_dash_days']))
    expect(names().lastIndexOf('key_report_upload')).toBeLessThan(names().indexOf('key_save_dash_days'))
    const saved = server.sent.find((call) => call.name === 'key_save_dash_days')!.args.p_rows as { day: string; partial: boolean }[]
    expect(saved.map((row) => [row.day, row.partial])).toEqual([[TODAY, true]])
    // 오늘 매출은 날 줄 뒤에 와서 오늘 줄에 합계 세 숫자만 실어 한 번 더 저장한다(dash-money AC-18702.3)
    const sales = server.sent.filter((call) => call.name === 'key_save_dash_days').map(({ args }) => (args.p_rows as { day: string; sales?: object }[]).map((row) => [row.day, row.sales && Object.keys(row.sales)]))
    expect(sales).toEqual([[[TODAY, undefined]], [[TODAY, ['total', 'pay', 'non']]]])
    expect(helper.sockets.flatMap(({ sent }) => sent).filter(({ cmd }) => cmd === 'revenue.days').at(-1)!.args).toMatchObject({ from: TODAY, to: TODAY })
    expect(doneAt).toEqual([server.sent.length]) // 서버 일을 다 한 뒤 한 번
    expect(helper.sockets.every((socket) => socket.phase === 'closed')).toBe(true)
    expect(container.textContent).toBe('')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('AC-18205.3: 열쇠를 받지 못하면(사람이 직접 연 쪽) 서버를 부르지 않고 닫기만 해 본다', async () => {
    const helper = helperWith('')
    const { container } = render(<QuietUpload />)
    await closed()
    expect(server.sent).toEqual([])
    expect(helper.cmds()).toEqual(['hello', 'bit.check'])
    expect(container.textContent).toBe('')
  })

  it('AC-18205.5: 도는 중 도우미가 끊으면 오류 번호 없이 끝을 알리고(잡음 놓기) 새로 붙지 않고 닫는다', async () => {
    let reads = 0
    const helper = helperWith(KEY, () => {
      reads += 1
      setTimeout(() => helper.last()!.drop(), 0)
      return 'hold'
    })
    render(<QuietUpload />)
    await closed()
    expect(reads).toBe(1)
    const reports = server.sent.filter((call) => call.name === 'key_report_upload')
    expect(reports.map(({ args }) => [args.p_error, args.p_done])).toEqual([[null, true]])
    expect(helper.sockets).toHaveLength(2)
    expect(names()).not.toContain('key_save_dash_days')
    expect(doneAt).toEqual([])
  })

  it('AC-18205.5: 비트 줄을 다 받고 Worker가 계산하는 중(도우미에 묻는 것이 없는 때)에 끊겨도 바로 멈추고 잡음을 놓는다', async () => {
    const helper = helperWith(KEY)
    requestLoad.mockImplementation(() => {
      setTimeout(() => helper.last()!.drop(), 0)
      return new Promise(() => {}) // 계산이 끝나지 않는다
    })
    render(<QuietUpload />)
    await closed()
    const reports = server.sent.filter((call) => call.name === 'key_report_upload')
    expect(reports.at(-1)!.args).toMatchObject({ p_error: null, p_done: true })
    expect(helper.sockets).toHaveLength(2)
    expect(names()).not.toContain('key_save_dash_days')
    expect(doneAt).toEqual([])
  })

  it('AC-18205.5: 오늘까지의 날 줄을 읽는 중에 끊겨도 멈추고 저장하지 않으며 끝을 알리지 않는다', async () => {
    const helper = helperWith(KEY)
    const upload = requestLoad.getMockImplementation()!
    requestLoad.mockImplementation((worker: unknown, req: DateRange) => {
      if (req.to !== TODAY) return upload(worker, req)
      setTimeout(() => helper.last()!.drop(), 0)
      return new Promise(() => {})
    })
    render(<QuietUpload />)
    await closed()
    expect(names()).toContain('key_report_upload')
    expect(names()).not.toContain('key_save_dash_days')
    expect(helper.sockets).toHaveLength(3)
    expect(doneAt).toEqual([])
  })

  it('AC-18205.7: 다른 PC가 오늘 줄을 60분 안에 저장했으면 올리기만 하고 오늘 줄을 위한 비트 읽기는 하지 않는다', async () => {
    server.settings = { ...SETTINGS, today_fresh: true, today_new: false }
    helperWith(KEY)
    render(<QuietUpload />)
    await closed()
    expect(names()).toContain('key_report_upload')
    expect(names()).not.toContain('key_save_dash_days')
    expect(requestLoad.mock.calls.every(([, req]) => (req as DateRange).to < TODAY)).toBe(true)
    expect(doneAt).toEqual([server.sent.length])
  })

  it('AC-18208.2: 주소에 only=today가 있으면 오늘 줄만 올리고 닫는다', async () => {
    window.history.replaceState(null, '', '/quiet?only=today')
    try {
      const helper = helperWith(KEY)
      render(<QuietUpload />)
      await closed()
      // 날 줄을 저장한 뒤 오늘 매출을 실어 오늘 줄을 한 번 더 저장한다(dash-money AC-18702.3). 다른 올리기 함수는 부르지 않는다
      const save = ['key_stats_day_marks', 'key_stats_month_marks', 'key_save_dash_days']
      expect(names()).toEqual(['key_upload_settings', 'key_helper_seen', ...save, ...save])
      // specs/helper-status AC-18402.1: 창구의 인사로 안 판을 열쇠와 함께만 적는다
      expect(server.sent.filter(({ name }) => name === 'key_helper_seen').map(({ args }) => args)).toEqual([{ p_key: KEY, p_version: expect.stringMatching(/^\d+\.\d+\.\d+$/) }])
      expect(requestLoad.mock.calls.map(([, req]) => [(req as DateRange).from, (req as DateRange).to])).toEqual([[TODAY, TODAY]])
      expect(doneAt).toEqual([server.sent.length])
      expect(helper.sockets.every((socket) => socket.phase === 'closed')).toBe(true)
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('AC-18205.2: 다시 그려도 한 번만 돈다', async () => {
    helperWith('')
    const { rerender } = render(<QuietUpload />)
    rerender(<QuietUpload />)
    await closed()
    await act(async () => {})
    expect(close).toHaveBeenCalledTimes(1)
  })
})
