import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerBy, installFakeHelper, type HelperEnvelope, type HelperReplies, type HelperScript } from '@/lib/helperLink/fakeHelper.test.data'
import type { UisPullAsk, UisPullEnd, UisPullMessage } from '@/types/uisPull'
import { publishUis, type PublishAsk, type PublishDeps } from '../publish'
import { runQuietPull } from './quietPull'

// 의사랑 조용한 쪽 한 번(spec uis-helper AC-18118.2 · .3 · .6 · .8). 진짜 통로 · 저장 코드에 가짜 도우미 창구와 가짜 서버만 넣는다. 번호 · 열쇠 · 숫자는 지어낸 값이다

const server = vi.hoisted(() => ({ sent: [] as { name: string; args: Record<string, unknown> }[], settings: null as unknown, note: null as null | (() => Promise<unknown>) }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      server.sent.push({ name, args })
      if (name === 'uis_key_helper_seen' && server.note !== null) return server.note()
      if (name !== 'uis_key_settings') return { data: null, error: null }
      return server.settings === null ? { data: null, error: { code: '42501' } } : { data: server.settings, error: null }
    },
  }),
}))
vi.mock('@/lib/supabase/env', () => ({ supabaseEnv: () => ({ url: 'https://fake.example', anonKey: 'anon-fake' }) }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    throw new Error('로그인 세션을 쓰면 안 된다')
  },
}))
vi.mock('../publish', () => ({ publishUis: vi.fn() }))
const pull = vi.hoisted(() => ({ asks: [] as unknown[], after: [] as string[], end: null as unknown, close: null as unknown }))
vi.mock('@/workers/uisPullClient', () => ({
  createUisPullClient: ({ onMessage }: { onMessage: (message: UisPullMessage) => void }) => ({
    worker: () => ({ postMessage: () => undefined }),
    start: (ask: UisPullAsk) => {
      pull.asks.push(ask)
      pull.after = server.sent.map(({ name }) => name)
      if (pull.end !== null) queueMicrotask(() => onMessage({ type: 'end', result: pull.end as UisPullEnd }))
    },
    stop: () => undefined,
    index: () => undefined,
    close: pull.close as () => void,
  }),
}))

const KEY = 'e'.repeat(64)
const PAIR = 'c'.repeat(64)
const SETTINGS = {
  pair: PAIR,
  rx_groups: [{ id: '10000000-0000-4000-8000-0000000000a1', name: '가짜 주사', codes: ['a1'], out_codes: [], cond: [], sort_order: 0 }],
  sunap: null,
  picks: [{ code: 'C3', name: '가짜 도수' }],
  lines: [],
  stay: [],
  stock_codes: ['D4'],
  injection_codes: null,
}
const END: UisPullEnd = { end: 'done', code: null, days: ['2026-12-20', '2026-12-21'], files: 9, left: null, gaps: { rx: [{ code: 'Z9', name: '가짜 z' }], sheets: [] }, rsv: true }
const ok = (data: unknown): HelperReplies => [{ type: 'result', data }]
const bad = (code: string): HelperReplies => [{ type: 'error', code }]
const table = (more: Record<string, HelperReplies | ((e: HelperEnvelope) => HelperReplies)> = {}): HelperScript => ({
  answer: answerBy({ hello: ok({ helperVersion: '1.1.0', protocol: 1, link: 'direct' }), 'uis.key': ok({ key: KEY }), 'uis.pair': ok({ paired: true }), 'uis.quiet.done': ok({}), ...more }),
})
const noted = () => server.sent.filter(({ name }) => name === 'uis_key_helper_seen').map(({ args }) => args)
const sentOf = (helper: ReturnType<typeof installFakeHelper>, cmd: string) => helper.last().sent.filter((e) => e.cmd === cmd).map((e) => e.args)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T11:00:00Z'))
  server.sent = []
  server.settings = SETTINGS
  server.note = null
  pull.asks = []
  pull.end = END
  pull.close = vi.fn()
  vi.mocked(publishUis).mockResolvedValue({ failed: [], cards: null })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('조용한 쪽', () => {
  it('AC-18118.2: 열쇠 → 설정 → 짝 → 지난 31일부터 오늘까지 불러와 이번 달 · 지난달 합계만 올리고 끝을 알린다', async () => {
    const helper = installFakeHelper(table())
    await runQuietPull()
    expect(helper.cmds()).toEqual(['hello', 'uis.key', 'uis.pair', 'uis.quiet.done'])
    expect(sentOf(helper, 'uis.pair')).toEqual([{ clinic: PAIR }])
    expect(pull.asks).toEqual([{ type: 'pull', span: { from: '2026-11-21', to: '2026-12-22' }, again: false, today: '2026-12-22', nowHm: '20:00', codes: expect.arrayContaining(['A1', 'C3', 'D4']), quiet: true }])
    const ask = vi.mocked(publishUis).mock.calls[0]![0] as PublishAsk
    expect(ask).toMatchObject({ span: { from: '2026-11-21', to: '2026-12-22' }, today: '2026-12-22', months: ['2026-11', '2026-12'], misses: ['가짜 z'], parts: ['days', 'quick'] })
    expect(sentOf(helper, 'uis.quiet.done')).toEqual([{ ok: true }])
    expect(helper.last().phase).toBe('closed')
    expect(pull.close).toHaveBeenCalled()
  })

  it('AC-18118.8: 설정 읽기와 저장은 열쇠 함수로만 가고, 파일 · 고른 기간 저장본은 보내지 않는다', async () => {
    installFakeHelper(table())
    vi.mocked(publishUis).mockImplementation(async (_ask, deps: PublishDeps) => {
      expect((await deps.readInputs()).rx).toHaveLength(1)
      const day = { schemaVersion: 2, quality: 'valid', day: '2026-12-21', partial: false, totals: { patients: 1, newPatients: 1, returning: 0, unknown: 0 }, rx: [], groups: [], revisit: { cohort: 0, within7: null, within14: null, within30: null, after30: null } }
      const saved = await deps.savePlan({ stats: [{ files: [0], covered: { from: '2026-12-21', to: '2026-12-21' }, days: [day as never] }], revenue: [], periods: [], refused: [] })
      expect(saved.failed).toEqual([])
      await expect(deps.saveSpans([])).rejects.toThrow()
      await expect(deps.saveBook('2026-12', new ArrayBuffer(1))).rejects.toThrow()
      return { failed: [], cards: null }
    })
    await runQuietPull()
    expect(server.sent.map(({ name, args }) => [name, args.p_part])).toEqual([['uis_key_settings', undefined], ['uis_key_helper_seen', undefined], ['uis_key_save', 'days'], ['uis_key_save', 'cover']])
    expect(server.sent.every(({ args }) => args.p_key === KEY)).toBe(true)
  })

  it('AC-20504.3: 짝까지 맞아 이어지면 불러오기 전에 도우미 판을 한 번 적는다', async () => {
    const helper = installFakeHelper(table())
    pull.end = null
    const running = runQuietPull()
    await vi.waitFor(() => expect(pull.asks).toHaveLength(1))
    expect(pull.after).toEqual(['uis_key_settings', 'uis_key_helper_seen'])
    expect(noted()).toEqual([{ p_key: KEY, p_version: '1.1.0' }])
    // 불러오기가 도중에 끊겨도 판은 이미 적혔고, 다시 적지 않는다
    helper.last().drop()
    await running
    expect(noted()).toHaveLength(1)
  })

  it('AC-20504.3: 열쇠가 없거나 서버가 거절하거나 짝이 다르거나 이어지지 않으면 판을 적지 않는다', async () => {
    const cases: Array<[HelperScript, unknown]> = [
      [table({ 'uis.key': ok({ key: '' }) }), SETTINGS],
      [table(), null],
      [table({ 'uis.pair': bad('E-UIS-OTHER-CLINIC') }), SETTINGS],
      [{ connect: 'fail' }, SETTINGS],
    ]
    for (const [script, settings] of cases) {
      server.settings = settings
      installFakeHelper(script)
      await runQuietPull()
    }
    expect(noted()).toEqual([])
  })

  it('AC-20504.3: 판 적기의 답이 안 와도 불러오기 · 올리기 · 끝 알리기를 기다리게 하지 않는다. 창은 적기가 끝난 뒤에 닫게 둔다', async () => {
    let answer: (reply: unknown) => void = () => undefined
    server.note = () => new Promise((resolve) => (answer = resolve))
    const helper = installFakeHelper(table())
    const over = vi.fn()
    const running = runQuietPull().then(over)
    await vi.waitFor(() => expect(sentOf(helper, 'uis.quiet.done')).toEqual([{ ok: true }]))
    await vi.waitFor(() => expect(helper.last().phase).toBe('closed'))
    expect(noted()).toHaveLength(1)
    expect(over).not.toHaveBeenCalled()
    answer({ data: null, error: null })
    await running
  })

  it('AC-20504.3: 판 적기가 거절되거나 끊겨도 불러오기와 올리기는 그대로 한다', async () => {
    for (const fail of [async () => ({ data: null, error: { code: '42501' } }), () => Promise.reject(new Error('끊김'))]) {
      server.note = fail
      const helper = installFakeHelper(table())
      await runQuietPull()
      expect(sentOf(helper, 'uis.quiet.done')).toEqual([{ ok: true }])
    }
    expect(noted()).toHaveLength(2)
    expect(publishUis).toHaveBeenCalledTimes(2)
  })

  it('AC-18118.2: 열쇠가 없거나 서버가 거절하거나 짝이 다르거나 다른 창이 쥐었으면 아무것도 하지 않고 닫는다', async () => {
    const cases: Array<[HelperScript, unknown]> = [
      [table({ 'uis.key': ok({ key: '' }) }), SETTINGS],
      [table(), null],
      [table({ 'uis.pair': bad('E-UIS-OTHER-CLINIC') }), SETTINGS],
      [{ connect: 'fail' }, SETTINGS],
    ]
    for (const [script, settings] of cases) {
      server.settings = settings
      const helper = installFakeHelper(script)
      await runQuietPull()
      expect(helper.last().phase).toBe('closed')
      if (script.connect === undefined) expect(helper.cmds()).not.toContain('uis.quiet.done')
    }
    expect(pull.asks).toEqual([])
    expect(publishUis).not.toHaveBeenCalled()
  })

  it('AC-18118.3: 사람이 와서 멈추면 받은 날까지만 올리고 덜 됐다고 알린다. 받은 날이 없으면 올리지 않는다', async () => {
    for (const [days, calls] of [[['2026-12-20'], 1], [[], 0]] as const) {
      vi.mocked(publishUis).mockClear()
      pull.end = { ...END, end: 'failed', code: 'E-AUTO-USER', days: [...days] }
      const helper = installFakeHelper(table())
      await runQuietPull()
      expect(publishUis).toHaveBeenCalledTimes(calls)
      expect(sentOf(helper, 'uis.quiet.done')).toEqual([{ ok: false }])
    }
  })

  it('AC-18118.2: 올리기가 하나라도 실패하면 덜 된 것이고, 도중에 도우미가 끊으면 그대로 끝난다', async () => {
    vi.mocked(publishUis).mockResolvedValueOnce({ failed: ['quick'], cards: null })
    const helper = installFakeHelper(table())
    await runQuietPull()
    expect(sentOf(helper, 'uis.quiet.done')).toEqual([{ ok: false }])

    pull.end = null
    const cut = installFakeHelper(table())
    const running = runQuietPull()
    await vi.waitFor(() => expect(pull.asks).toHaveLength(2))
    cut.last().drop()
    await running
    expect(publishUis).toHaveBeenCalledTimes(1)
    expect(pull.close).toHaveBeenCalledTimes(2)
  })
})
