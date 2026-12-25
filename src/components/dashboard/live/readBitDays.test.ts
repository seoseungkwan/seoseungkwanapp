import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import * as openTabs from '@/components/shell/openTabs'
import type { RxGroupDef } from '@/types/analysis'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import type { DayPayload } from '@/types/payload'
import { REVENUE_MONEY_KEYS } from '@/types/revenue'
import type { StatsLoaded, StatsLoadRequest, StatsWorkerMessage } from '@/types/stats'
import { enterBackground } from '@/components/claim/bitLane'
import { BUSY_RETRY_MS } from '@/lib/bridge/busyRetry'
import { answerBy, DIRECT_HELLO, fakeLoopback, installFakeHelper } from '@/lib/helperLink/fakeHelper.test.data'
import type { DaySales } from '@/lib/revenue/daySales'
import { requestLoad } from '@/workers/statsClient'
import { LOOKBACK_DAYS, READ_TIMEOUT_MS, readBitDays, type StatsWorkerLike } from './readBitDays'

// 비트 읽기 한 번 (design.md "### 읽기"). 진짜 connectScreenBridge·connectBridge·requestLoad에 가짜 확장(chrome.runtime)과 가짜 Worker만 넣는다.
// 자료는 모두 지어낸 값이다. 도우미 답 모양은 가짜 Worker가 받아 삼키므로 이 시험은 stats.rows 글자의 모양에 기대지 않는다
// requestLoad는 진짜를 그대로 부르는 vi.fn으로만 감싼다: 무엇을 넘겼는지 보려고(AC-3705.5). 하는 일은 바뀌지 않는다

vi.mock('@/workers/statsClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/workers/statsClient')>()
  return { ...real, requestLoad: vi.fn(real.requestLoad) }
})

const load = vi.mocked(requestLoad)

const TODAY = '2026-11-01'
const FROM = '2026-07-24' // 오늘 100일 전
const HELLO_OK = { helperVersion: '0.3.0', protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const CHECK_OK = {
  steps: [
    { name: 'find', ok: true },
    { name: 'db', ok: true },
    { name: 'registration', ok: true },
  ],
  registered: true,
  institutionCode: '12345678',
}
const FAKE_CHART = '000123'
const FAKE_CHUNK = `{"visits":[["${FAKE_CHART}","가상환자01"]]}`
const SHA = 'a'.repeat(64)
const DAY: DayPayload = {
  schemaVersion: 2,
  quality: 'valid',
  day: TODAY,
  partial: true,
  totals: { patients: 3, newPatients: 1, returning: 2, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 0, within7: null, within14: null },
}
const VIEW: StatsLoaded = {
  range: { from: FROM, to: TODAY },
  covered: { from: FROM, to: '2026-10-31' },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [],
  days: [DAY],
  report: { daily: [], monthly: [] },
}
const INCOMPLETE: StatsLoaded = { ...VIEW, quality: 'incomplete', checks: { noChart: 1, duplicate: 0, noFirst: 0 }, months: null, days: null }

/** 오늘 하루의 revenue.days 답(지어낸 금액) */
const REVENUE_DAY = {
  date: TODAY,
  visits: 3,
  newPatients: 1,
  returnVisits: 2,
  total: 300_000,
  insurer: 150_000,
  noncovered: 100_000,
  copay: 50_000,
  otherTotal: 0,
  cash: 0,
  card: 150_000,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
}
const REVENUE = { days: [REVENUE_DAY], codes: [] }

// 확장 쪽 답. 함수면 받은 요청 id로 답을 만들고, 'silent'면 답하지 않는다
type Answer = 'silent' | ((id: string) => unknown[])
type Command = 'hello' | 'bit.check' | 'stats.rows' | 'revenue.days'

const result = (data: unknown): Answer => (id) => [{ v: 1, id, type: 'result', data }]
const error = (code: string): Answer => (id) => [{ v: 1, id, type: 'error', code }]
const otherWindowHasIt: Answer = () => [{ v: 1, id: '', type: 'error', code: 'E-BRIDGE-BUSY' }]
const chunkEnd = (id: string) => [
  { v: 1, id, type: 'chunk', seq: 0, data: FAKE_CHUNK },
  { v: 1, id, type: 'end', count: 1, bytes: FAKE_CHUNK.length, sha256: SHA },
]

class FakePort implements PortLike {
  sent: { id: string; cmd: Command; args: unknown }[] = []
  disconnected = false
  /** 크롬이 이미 내준 Port인가 */
  used = false
  private messageFns: ((m: unknown) => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: () => {} }

  constructor(private script: Record<Command, Answer>) {}

  postMessage(m: unknown) {
    if (this.disconnected) throw new Error('Attempting to use a disconnected port object')
    const request = m as FakePort['sent'][number]
    this.sent.push(request)
    const answer = this.script[request.cmd]
    if (answer !== 'silent') for (const reply of answer(request.id)) this.reply(reply)
  }
  disconnect() {
    this.disconnected = true
  }
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
}

const opened: MessagePort[] = []

// 가짜 통계 Worker. 진짜처럼 load와 통로 끝(end)이 둘 다 와야 답한다. answer가 null이면 답하지 않는다
function fakeWorker(answer: (req: StatsLoadRequest) => StatsWorkerMessage | null) {
  const loads: StatsLoadRequest[] = []
  const fromBridge: Record<string, unknown>[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null as ((event: Event) => void) | null,
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    terminate: vi.fn(),
    postMessage(message: { type: string }, transfer?: Transferable[]) {
      if (message.type === 'bridge-port') {
        const port = transfer![0] as MessagePort
        opened.push(port)
        port.onmessage = (e: MessageEvent) => {
          fromBridge.push(e.data as Record<string, unknown>)
          answerIfDue()
        }
      } else {
        loads.push(message as StatsLoadRequest)
        answerIfDue()
      }
    },
  }
  function answerIfDue() {
    const load = loads[0]
    if (!load || !fromBridge.some((m) => m.type === 'end')) return
    const reply = answer(load)
    if (reply) worker.onmessage?.({ data: reply } as MessageEvent<StatsWorkerMessage>)
  }
  return { worker, loads, fromBridge, like: worker as unknown as StatsWorkerLike }
}

const loaded =
  (view: StatsLoaded) =>
  (req: StatsLoadRequest): StatsWorkerMessage => ({ type: 'loaded', streamId: req.streamId, view })

function setup(
  script: Partial<Record<Command, Answer>> = {},
  answer: (req: StatsLoadRequest) => StatsWorkerMessage | null = loaded(VIEW),
) {
  const full: Record<Command, Answer> = { hello: result(HELLO_OK), 'bit.check': result(CHECK_OK), 'stats.rows': chunkEnd, 'revenue.days': result(REVENUE), ...script }
  const port = new FakePort(full)
  // 크롬처럼 연결마다 새 Port다. 첫 Port가 port이고, '다른 창' 뒤 다시 붙으면(specs/bridge-busy) 같은 대본의 새 Port를 준다
  const ports = [port]
  const runtime: ChromeRuntimeLike = {
    connect: () => {
      if (ports.length === 1 && !port.used) return (port.used = true), port
      const next = new FakePort(full)
      ports.push(next)
      return next
    },
  }
  const fake = fakeWorker(answer)
  const createWorker = vi.fn(() => fake.like)
  const read = (timeoutMs?: number, signal?: AbortSignal) => readBitDays({ runtime, createWorker, today: TODAY, timeoutMs, signal })
  const readWithGroups = (groups: readonly RxGroupDef[] | undefined) => readBitDays({ runtime, createWorker, today: TODAY, groups })
  const commands = () => port.sent.map((request) => request.cmd)
  /** AC-601.8: 어느 길이든 통로를 닫고 Worker를 끝낸다 */
  const expectClosed = () => {
    expect(port.disconnected).toBe(true)
    expect(fake.worker.terminate).toHaveBeenCalledTimes(1)
  }
  return { ...fake, port, ports, runtime, read, readWithGroups, commands, expectClosed, createWorker }
}

/** 붙자마자 받은 '다른 창'은 다시 붙기 차례(모두 12초)를 다 쓴 뒤에야 busy다(specs/bridge-busy AC-16101.3). 그 시간을 가짜 시계로 넘긴다 */
async function pastBusyRetries<T>(start: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const out = start()
    await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS.reduce((a, b) => a + b, 0) + 1000)
    return await out
  } finally {
    vi.useRealTimers()
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  for (const port of opened.splice(0)) port.close()
})

describe('readBitDays', () => {
  it('진짜 Worker를 StatsWorkerLike로 넘길 수 있다(타입 시험)', () => {
    expectTypeOf<Worker>().toExtend<StatsWorkerLike>()
  })

  it('AC-20701.4(claim-morning): 읽기 앞에 같은 브라우저의 다른 창에 알린다(뒤에서 하던 점검이 비키게)', async () => {
    const said = vi.spyOn(openTabs, 'askLane')
    const leaving = new AbortController()
    const reading = setup({}, () => null).read(undefined, leaving.signal)
    expect(said).toHaveBeenCalledTimes(1)
    leaving.abort()
    await reading
    said.mockRestore()
  })

  describe('AC-601.1 차례', () => {
    it('AC-601.1: hello → bit.check → stats.rows(오늘 100일 전 ~ 오늘) 뒤 같은 id로 Worker에 load(closeToday: false)', async () => {
      const t = setup()
      await expect(t.read()).resolves.toEqual({ kind: 'days', days: [DAY] })
      expect(LOOKBACK_DAYS).toBe(100)
      expect(t.commands()).toEqual(['hello', 'bit.check', 'stats.rows'])
      const stream = t.port.sent[2]
      expect(stream.args).toEqual({ from: FROM, to: TODAY })
      expect(t.loads).toEqual([{ type: 'load', streamId: stream.id, from: FROM, to: TODAY, today: TODAY, closeToday: false, groups: [] }])
      t.expectClosed()
    })

    it('AC-18208.2: onlyToday면 비트에서 오늘 하루만, 보고 숫자를 빼고 읽는다', async () => {
      const t = setup()
      await readBitDays({ runtime: t.runtime, createWorker: t.createWorker, today: TODAY, onlyToday: true })
      const stream = t.port.sent[2]
      expect(stream.args).toEqual({ from: TODAY, to: TODAY, report: false })
      expect(t.loads).toEqual([{ type: 'load', streamId: stream.id, from: TODAY, to: TODAY, today: TODAY, closeToday: false, groups: [], report: false }])
      t.expectClosed()
    })
  })

  describe('AC-606.7 통계 탭 묶음 정의를 싣는다', () => {
    // 지어낸 열쇠·코드. 열쇠 만들기·같은 열쇠 한 번은 groupDefs(TASK-14)가 맡고, 여기서는 받은 것을 그대로 싣는지만 본다
    const GROUPS: RxGroupDef[] = [
      { id: 't00000000000000a1', codes: ['FAKE-RX-01', 'FAKE-RX-02'] },
      { id: 't00000000000000b2', codes: ['FAKE-RX-03'] },
    ]

    it('AC-606.7: groups를 주면 Worker load 요청에 그 { id, codes }가 그대로 실리고 나머지 읽기는 그대로다', async () => {
      const t = setup()
      await expect(t.readWithGroups(GROUPS)).resolves.toEqual({ kind: 'days', days: [DAY] })
      expect(t.commands()).toEqual(['hello', 'bit.check', 'stats.rows'])
      const stream = t.port.sent[2]
      expect(stream.args).toEqual({ from: FROM, to: TODAY })
      expect(t.loads).toEqual([
        {
          type: 'load',
          streamId: stream.id,
          from: FROM,
          to: TODAY,
          today: TODAY,
          closeToday: false,
          groups: [
            { id: 't00000000000000a1', codes: ['FAKE-RX-01', 'FAKE-RX-02'] },
            { id: 't00000000000000b2', codes: ['FAKE-RX-03'] },
          ],
        },
      ])
      t.expectClosed()
    })

    it.each<[string, (t: ReturnType<typeof setup>) => Promise<unknown>]>([
      ['groups 칸이 없으면', (t) => t.read()],
      ['groups가 undefined면', (t) => t.readWithGroups(undefined)],
      ['groups가 빈 목록이면', (t) => t.readWithGroups([])],
    ])('AC-606.7: %s load 요청에 groups: []를 싣는다', async (_name, run) => {
      const t = setup()
      await expect(run(t)).resolves.toEqual({ kind: 'days', days: [DAY] })
      expect(t.commands()).toEqual(['hello', 'bit.check', 'stats.rows'])
      expect(t.loads).toEqual([
        { type: 'load', streamId: t.port.sent[2].id, from: FROM, to: TODAY, today: TODAY, closeToday: false, groups: [] },
      ])
      t.expectClosed()
    })

    it('AC-606.7: 읽기를 시작한 뒤 넘긴 목록을 바꿔도 load 요청은 시작할 때의 정의 그대로다', async () => {
      const t = setup()
      const groups: RxGroupDef[] = GROUPS.map(({ id, codes }) => ({ id, codes: [...codes] }))
      const reading = t.readWithGroups(groups)
      // load는 hello·bit.check·stats.rows 답을 기다린 뒤에 간다. 그 사이에 부른 쪽이 목록을 바꾼다
      groups[0].codes.push('FAKE-RX-99')
      groups.push({ id: 't00000000000000c3', codes: ['FAKE-RX-04'] })
      await reading
      expect(t.loads).toHaveLength(1)
      expect(t.loads[0].groups).toEqual(GROUPS)
    })

    it('AC-606.7: 묶음 정의에 열쇠·코드 말고 다른 칸이 있어도 Worker로는 { id, codes }만 간다', async () => {
      const t = setup()
      const withName = [{ id: 't00000000000000a1', codes: ['FAKE-RX-01'], name: '가짜 묶음 이름' }]
      await t.readWithGroups(withName)
      expect(t.loads[0].groups).toStrictEqual([{ id: 't00000000000000a1', codes: ['FAKE-RX-01'] }])
      expect(JSON.stringify(t.loads)).not.toContain('가짜 묶음 이름')
    })
  })

  describe('AC-3705.5 빼는 처방·조건을 싣는다 (spec group-exclude, copyGroupDef)', () => {
    // 지어낸 열쇠·코드. 열쇠 만들기는 groupDefs가 맡고, 여기서는 readBitDays가 받은 정의를 copyGroupDef 사본으로 넘기는지만 본다.
    // 보는 곳은 진짜 requestLoad에 넘긴 묶음 정의다(requestLoad는 그대로 돈다). requestLoad가 그 정의를 Worker 메시지에 out·cond째
    // 옮기는 일은 TASK-9(statsClient.ts copyGroupDef)가 맡고 statsClient.test.ts가 시험한다
    const WITH_EXCLUDE: RxGroupDef[] = [
      { id: 't00000000000000d4', codes: ['FAKE-RX-01', 'FAKE-RX-02'], out: ['FAKE-RX-90'] },
      { id: 't00000000000000e5', codes: ['FAKE-RX-03'], cond: [{ code: 'FAKE-RX-03', unless: ['FAKE-RX-91', 'FAKE-RX-92'] }] },
      { id: 't00000000000000a1', codes: ['FAKE-RX-04'] },
    ]
    /** 진짜 requestLoad에 넘긴 묶음 정의(한 번만 불렸는지도 본다) */
    const loadedGroups = () => {
      expect(load).toHaveBeenCalledTimes(1)
      return load.mock.calls[0][1].groups
    }

    beforeEach(() => {
      load.mockClear()
    })

    it('AC-3705.5: 빼는 처방·조건 든 묶음은 비트 읽기 요청(requestLoad) 묶음 항목에 id·codes와 함께 out·cond가 실린다', async () => {
      const t = setup()
      await expect(t.readWithGroups(WITH_EXCLUDE)).resolves.toEqual({ kind: 'days', days: [DAY] })
      expect(loadedGroups()).toStrictEqual([
        { id: 't00000000000000d4', codes: ['FAKE-RX-01', 'FAKE-RX-02'], out: ['FAKE-RX-90'] },
        { id: 't00000000000000e5', codes: ['FAKE-RX-03'], cond: [{ code: 'FAKE-RX-03', unless: ['FAKE-RX-91', 'FAKE-RX-92'] }] },
        { id: 't00000000000000a1', codes: ['FAKE-RX-04'] },
      ])
      expect(t.commands()).toEqual(['hello', 'bit.check', 'stats.rows'])
      t.expectClosed()
    })

    it('AC-3705.5: 빼는 처방·조건이 빈 배열인 묶음 항목은 지금처럼 { id, codes }뿐이다(요청과 Worker 메시지 모두)', async () => {
      const t = setup()
      await t.readWithGroups([{ id: 't00000000000000a1', codes: ['FAKE-RX-01'], out: [], cond: [] }])
      expect(loadedGroups()).toStrictEqual([{ id: 't00000000000000a1', codes: ['FAKE-RX-01'] }])
      expect(t.loads[0].groups).toStrictEqual([{ id: 't00000000000000a1', codes: ['FAKE-RX-01'] }])
    })

    it('AC-3705.5: 조건 항목은 { code, unless }만 가고 이름 같은 다른 칸은 실리지 않는다', async () => {
      const t = setup()
      const cond = [{ code: 'FAKE-RX-03', unless: ['FAKE-RX-91'], name: '가짜 조건 이름' }]
      await t.readWithGroups([{ id: 't00000000000000e5', codes: ['FAKE-RX-03'], cond, name: '가짜 묶음 이름' } as RxGroupDef])
      expect(loadedGroups()).toStrictEqual([{ id: 't00000000000000e5', codes: ['FAKE-RX-03'], cond: [{ code: 'FAKE-RX-03', unless: ['FAKE-RX-91'] }] }])
      expect(JSON.stringify(loadedGroups())).not.toContain('가짜')
      expect(JSON.stringify(t.loads)).not.toContain('가짜')
    })

    it('AC-3705.5: 읽기를 시작한 뒤 넘긴 빼는 처방·조건을 바꿔도 요청은 시작할 때의 정의 그대로다', async () => {
      const t = setup()
      const groups = structuredClone(WITH_EXCLUDE)
      const reading = t.readWithGroups(groups)
      // requestLoad는 hello·bit.check·stats.rows 답을 기다린 뒤에 불린다. 그 사이에 부른 쪽이 목록을 바꾼다
      groups[0].out!.push('FAKE-RX-99')
      groups[1].cond![0].unless.push('FAKE-RX-99')
      groups[1].cond!.push({ code: 'FAKE-RX-03', unless: ['FAKE-RX-98'] })
      await reading
      expect(loadedGroups()).toEqual(WITH_EXCLUDE)
    })
  })

  describe('AC-601.6 준비가 안 된 곳은 읽지 않는다', () => {
    it('AC-601.6: runtime이 없으면(휴대폰·확장 없는 PC) not-ready이고 Worker도 만들지 않는다', async () => {
      const createWorker = vi.fn(() => fakeWorker(loaded(VIEW)).like)
      await expect(readBitDays({ runtime: undefined, createWorker, today: TODAY })).resolves.toEqual({ kind: 'not-ready' })
      expect(createWorker).not.toHaveBeenCalled()
    })

    it('AC-601.6: 확장에 붙지 못하면 not-ready이고 만든 Worker를 끝낸다', async () => {
      const fake = fakeWorker(loaded(VIEW))
      const runtime: ChromeRuntimeLike = {
        connect() {
          throw new Error('Could not establish connection')
        },
      }
      await expect(readBitDays({ runtime, createWorker: () => fake.like, today: TODAY })).resolves.toEqual({ kind: 'not-ready' })
      expect(fake.worker.terminate).toHaveBeenCalledTimes(1)
    })

    it('AC-601.6: 도우미가 없으면(E-HELPER-MISSING) not-ready이고 bit.check·stats.rows를 부르지 않는다', async () => {
      const t = setup({ hello: error('E-HELPER-MISSING') })
      await expect(t.read()).resolves.toEqual({ kind: 'not-ready' })
      expect(t.commands()).toEqual(['hello'])
      t.expectClosed()
    })

    it('AC-601.6: 확장 버전이 안 맞으면 not-ready이고 bit.check·stats.rows를 부르지 않는다', async () => {
      const t = setup({ hello: result({ ...HELLO_OK, extensionProtocol: 2 }) })
      await expect(t.read()).resolves.toEqual({ kind: 'not-ready' })
      expect(t.commands()).toEqual(['hello'])
      t.expectClosed()
    })

    it.each([
      ['find', 'E-BIT-NOT-FOUND'],
      ['db', 'E-BIT-DB-FAILED'],
      ['registration', 'E-BIT-HOSPITAL-MISMATCH'],
    ])('AC-601.6: bit.check의 %s 단계가 안 됨(%s)이면 not-ready이고 stats.rows를 부르지 않는다', async (name, code) => {
      const steps = CHECK_OK.steps.map((step) => (step.name === name ? { name, ok: false, code } : step))
      const t = setup({ 'bit.check': result({ ...CHECK_OK, steps }) })
      await expect(t.read()).resolves.toEqual({ kind: 'not-ready' })
      expect(t.commands()).toEqual(['hello', 'bit.check'])
      expect(t.loads).toEqual([])
      t.expectClosed()
    })

    it('AC-601.6: 세 단계가 모두 됨이어도 registered가 아니면 not-ready이고 stats.rows를 부르지 않는다', async () => {
      const { steps } = CHECK_OK
      const t = setup({ 'bit.check': result({ steps, registered: false }) })
      await expect(t.read()).resolves.toEqual({ kind: 'not-ready' })
      expect(t.commands()).toEqual(['hello', 'bit.check'])
      t.expectClosed()
    })
  })

  describe('AC-604.2 옛 도우미', () => {
    it('AC-604.2: 옛 도우미(0.1.1)면 hello에서 update-helper라 stats.rows를 보내지 않고 not-ready', async () => {
      const t = setup({ hello: result({ ...HELLO_OK, helperVersion: '0.1.1' }) })
      await expect(t.read()).resolves.toEqual({ kind: 'not-ready' })
      expect(t.commands()).toEqual(['hello'])
      expect(t.commands()).not.toContain('stats.rows')
      expect(t.loads).toEqual([])
      t.expectClosed()
    })
  })

  describe('AC-601.7 다른 창이 통로를 쓰는 중', () => {
    it('AC-601.7·AC-16101.3: hello에서 다시 붙기 차례를 다 쓰도록 busy면 E-BIT-IN-USE이고 bit.check·stats.rows를 부르지 않는다', async () => {
      const t = setup({ hello: otherWindowHasIt })
      await expect(pastBusyRetries(() => t.read())).resolves.toEqual({ kind: 'failed', code: 'E-BIT-IN-USE' })
      expect(t.ports).toHaveLength(BUSY_RETRY_MS.length + 1)
      for (const port of t.ports) expect(port.sent.map((request) => request.cmd)).toEqual(['hello'])
      expect(t.ports.every((port) => port.disconnected)).toBe(true)
      t.expectClosed()
    })

    it('AC-601.7·AC-16101.2: 처음 hello만 busy이고 다시 붙은 연결이 답하면 E-BIT-IN-USE가 아니라 끝까지 읽는다', async () => {
      let first = true
      const busyOnce: Answer = (id) => {
        if (!first) return [{ v: 1, id, type: 'result', data: HELLO_OK }]
        first = false
        return [{ v: 1, id: '', type: 'error', code: 'E-BRIDGE-BUSY' }]
      }
      const t = setup({ hello: busyOnce })
      await expect(pastBusyRetries(() => t.read())).resolves.toStrictEqual({ kind: 'days', days: [DAY] })
      expect(t.ports).toHaveLength(2)
      expect(t.ports[1].sent.map((request) => request.cmd)).toEqual(['hello', 'bit.check', 'stats.rows'])
    })

    it.each<[Command]>([['bit.check'], ['stats.rows']])('AC-601.7: %s 도중 E-BRIDGE-BUSY여도 청구 번호가 아니라 E-BIT-IN-USE다', async (cmd) => {
      const t = setup({ [cmd]: error('E-BRIDGE-BUSY') })
      await expect(t.read()).resolves.toEqual({ kind: 'failed', code: 'E-BIT-IN-USE' })
      t.expectClosed()
    })
  })

  describe('AC-601.9 일 숫자만 돌려준다', () => {
    it('AC-601.9: 답은 days뿐이고(months·report·checks 없음) 조각은 Worker 포트로만 가며 fetch가 없다', async () => {
      const fetchSpy = vi.fn()
      vi.stubGlobal('fetch', fetchSpy)
      const t = setup()
      const answer = await t.read()
      expect(answer).toStrictEqual({ kind: 'days', days: [DAY] })
      expect(t.fromBridge.map((m) => m.type)).toEqual(['chunk', 'end'])
      expect(t.fromBridge[0].data).toBe(FAKE_CHUNK)
      expect(JSON.stringify(answer)).not.toContain(FAKE_CHART)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('AC-601.11: 읽기는 됐지만 일 숫자가 빈 배열이면 빈 배열 그대로 돌려준다', async () => {
      const t = setup({}, loaded({ ...VIEW, days: [] }))
      await expect(t.read()).resolves.toEqual({ kind: 'days', days: [] })
      t.expectClosed()
    })
  })

  // 저장할 쪽(saveBitDays)에 넘기는 길. 돌려주는 답의 모양은 그대로다(위 AC-601.9)
  describe('REQ-13702 읽은 날 줄을 넘긴다(onDays)', () => {
    const readWith = (t: ReturnType<typeof setup>, onDays: (days: DayPayload[], code: string | null) => void, signal?: AbortSignal) =>
      readBitDays({ runtime: t.runtime, createWorker: t.createWorker, today: TODAY, signal, onDays })

    it('AC-13702.1: 일 숫자로 끝나면 그 날 줄과 bit.check의 요양기관번호로 한 번 부르고, 답은 그대로다', async () => {
      const onDays = vi.fn()
      await expect(readWith(setup(), onDays)).resolves.toStrictEqual({ kind: 'days', days: [DAY] })
      expect(onDays).toHaveBeenCalledExactlyOnceWith([DAY], '12345678')
    })

    it('AC-13702.1: 번호를 주지 않는 도우미면 null이다', async () => {
      const onDays = vi.fn()
      const noCode = { steps: CHECK_OK.steps, registered: true }
      await readWith(setup({ 'bit.check': result(noCode) }), onDays)
      expect(onDays).toHaveBeenCalledExactlyOnceWith([DAY], null)
    })

    it.each<[string, () => ReturnType<typeof setup>]>([
      ['확인 필요(incomplete)', () => setup({}, loaded(INCOMPLETE))],
      ['읽기 실패', () => setup({ 'stats.rows': error('E-STATS-TOO-BIG') })],
      ['등록 안 됨', () => setup({ 'bit.check': result({ ...CHECK_OK, registered: false }) })],
      ['다른 창이 쓰는 중', () => setup({ hello: otherWindowHasIt })],
    ])('AC-13702.3·AC-16101.3: %s면 부르지 않는다', async (_, make) => {
      const onDays = vi.fn()
      await pastBusyRetries(() => readWith(make(), onDays))
      expect(onDays).not.toHaveBeenCalled()
    })

    it('AC-13702.3: 읽는 중에 떠나면 부르지 않는다', async () => {
      const onDays = vi.fn()
      const leaving = new AbortController()
      const reading = readWith(setup({}, () => null), onDays, leaving.signal)
      leaving.abort()
      await expect(reading).resolves.toEqual({ kind: 'not-ready' })
      expect(onDays).not.toHaveBeenCalled()
    })
  })

  describe('REQ-18702 날 숫자 뒤에 오늘 매출 합계(onSales)', () => {
    type SalesCall = [sales: DaySales | null, code: string | null]
    /** 읽기의 답(answer)과 뒤에 오는 매출(sales)을 따로 기다린다 */
    function readSales(t: ReturnType<typeof setup>, signal?: AbortSignal) {
      const order: string[] = []
      let got: (call: SalesCall) => void
      const sales = new Promise<SalesCall>((resolve) => (got = resolve))
      const onSales = vi.fn((...call: SalesCall) => {
        order.push('매출')
        got(call)
      })
      const answer = readBitDays({ runtime: t.runtime, createWorker: t.createWorker, today: TODAY, signal, onDays: () => void order.push('날'), onSales }).then((result) => {
        order.push('답')
        return result
      })
      return { answer, sales, onSales, order }
    }

    it('AC-18702.1: 날 숫자를 읽은 뒤 같은 통로로 오늘 하루의 revenue.days를 한 번 부르고, 합계 세 숫자만 준 뒤 통로를 닫는다', async () => {
      const t = setup()
      const { answer, sales, onSales, order } = readSales(t)
      await expect(answer).resolves.toStrictEqual({ kind: 'days', days: [DAY] })
      await expect(sales).resolves.toStrictEqual([{ total: 300_000, pay: 200_000, non: 100_000 }, '12345678'])
      expect(t.commands()).toEqual(['hello', 'bit.check', 'stats.rows', 'revenue.days'])
      expect(t.port.sent[3]!.args).toMatchObject({ from: TODAY, to: TODAY })
      expect(t.ports).toHaveLength(1)
      expect(onSales).toHaveBeenCalledTimes(1)
      expect(order[0]).toBe('날')
      await vi.waitFor(() => t.expectClosed())
    })

    it('AC-18702.1: onSales를 주지 않으면 매출을 묻지 않는다', async () => {
      const t = setup()
      await t.read()
      expect(t.commands()).not.toContain('revenue.days')
    })

    it('AC-18702.2: 날 숫자의 답은 매출을 기다리지 않고, 그동안 통로는 쥐고 있다가 15초가 지나면 매출 없음으로 닫는다', async () => {
      const t = setup({ 'revenue.days': 'silent' })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { answer, sales, onSales } = readSales(t)
      await expect(answer).resolves.toEqual({ kind: 'days', days: [DAY] })
      expect(t.port.disconnected).toBe(false)
      await vi.advanceTimersByTimeAsync(14_000)
      expect(onSales).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1_500)
      await expect(sales).resolves.toEqual([null, '12345678'])
      t.expectClosed()
    })

    it.each<[string, Answer]>([
      ['비트 읽기 실패', error('E-BIT-READ-FAILED')],
      ['그 명령을 모르는 옛 도우미', error('E-BRIDGE-BAD-REQUEST')],
      ['모양이 틀린 답', result({ days: 'x' })],
      ['오늘 줄이 없는 답', result({ days: [], codes: [] })],
      ['금액을 모르는 날', result({ days: [{ ...REVENUE_DAY, ...Object.fromEntries(REVENUE_MONEY_KEYS.map((key) => [key, null])), unconfirmed: true }], codes: [] })],
    ])('AC-18702.2: %s이면 날 숫자는 그대로이고 매출만 없다', async (_, reply) => {
      const t = setup({ 'revenue.days': reply })
      const { answer, sales } = readSales(t)
      await expect(answer).resolves.toEqual({ kind: 'days', days: [DAY] })
      await expect(sales).resolves.toEqual([null, '12345678'])
      await vi.waitFor(() => t.expectClosed())
    })

    it('AC-18702.2: 매출을 읽는 동안 떠나면 통로를 그 자리에서 놓는다', async () => {
      const t = setup({ 'revenue.days': 'silent' })
      const leaving = new AbortController()
      const { answer, sales } = readSales(t, leaving.signal)
      await answer
      expect(t.port.disconnected).toBe(false)
      leaving.abort()
      t.expectClosed()
      await expect(sales).resolves.toEqual([null, '12345678'])
    })

    it('AC-18702.2: 날 숫자를 읽지 못했으면 매출도 묻지 않고 onSales를 부르지 않는다', async () => {
      const t = setup({ 'stats.rows': error('E-STATS-TOO-BIG') })
      const { answer, onSales } = readSales(t)
      await expect(answer).resolves.toEqual({ kind: 'failed', code: 'E-STATS-TOO-BIG' })
      t.expectClosed()
      expect(onSales).not.toHaveBeenCalled()
      expect(t.commands()).not.toContain('revenue.days')
    })
  })

  describe('AC-601.12 품질이 incomplete', () => {
    it('AC-601.12: days가 null이면 E-BIT-DATA-UNSURE', async () => {
      const t = setup({}, loaded(INCOMPLETE))
      await expect(t.read()).resolves.toEqual({ kind: 'failed', code: 'E-BIT-DATA-UNSURE' })
      t.expectClosed()
    })
  })

  describe('AC-601.4 읽기 실패는 번호로 끝난다', () => {
    it.each(['E-STATS-HISTORY', 'E-STATS-TOO-BIG', 'E-BIT-READ-FAILED', 'E-BIT-NOT-REGISTERED', 'E-BIT-HOSPITAL-MISMATCH'])(
      'AC-601.4: stats.rows가 %s로 끝나면 그 번호이고 Worker에 load를 보내지 않는다',
      async (code) => {
        const t = setup({ 'stats.rows': error(code) })
        await expect(t.read()).resolves.toEqual({ kind: 'failed', code })
        expect(t.loads).toEqual([])
        t.expectClosed()
      },
    )

    it.each(['E-STATS-TOO-BIG', 'E-BRIDGE-BAD-REPLY', 'E-ANALYZE-FAILED'])('AC-601.4: Worker가 %s로 끝나면 그 번호', async (code) => {
      const t = setup({}, (req) => ({ type: 'failed', streamId: req.streamId, code }))
      await expect(t.read()).resolves.toEqual({ kind: 'failed', code })
      t.expectClosed()
    })

    it('AC-601.4: hello가 오류 번호로 끝나면(모양이 틀린 답) 그 번호이고 bit.check를 부르지 않는다', async () => {
      const t = setup({ hello: result({ helperVersion: '0.2.0' }) })
      await expect(t.read()).resolves.toEqual({ kind: 'failed', code: 'E-BRIDGE-BAD-REPLY' })
      expect(t.commands()).toEqual(['hello'])
      t.expectClosed()
    })

    it('AC-601.4: bit.check가 오류 번호로 끝나면 그 번호이고 stats.rows를 부르지 않는다', async () => {
      const t = setup({ 'bit.check': error('E-BIT-READ-FAILED') })
      await expect(t.read()).resolves.toEqual({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
      expect(t.commands()).toEqual(['hello', 'bit.check'])
      t.expectClosed()
    })

    it('AC-601.4: 표에 없는 번호는 옮기지 않고 E-BIT-READ-FAILED로 바꾼다', async () => {
      const t = setup({ 'stats.rows': error('E-SOMETHING-NEW') })
      await expect(t.read()).resolves.toEqual({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
      t.expectClosed()
    })
  })

  describe('AC-601.15 읽는 중에 화면을 떠날 때', () => {
    it.each<[string, Parameters<typeof setup>[0], Parameters<typeof setup>[1], Command[], number]>([
      ['hello 답을 기다리는 중', { hello: 'silent' }, undefined, ['hello'], 0],
      ['bit.check 답을 기다리는 중', { 'bit.check': 'silent' }, undefined, ['hello', 'bit.check'], 0],
      ['stats.rows 답을 기다리는 중', { 'stats.rows': 'silent' }, undefined, ['hello', 'bit.check', 'stats.rows'], 0],
      ['Worker 답을 기다리는 중', {}, () => null, ['hello', 'bit.check', 'stats.rows'], 1],
    ])('AC-601.15: %s 취소하면 그 자리에서 통로를 닫고 바로 끝낸다', async (_name, script, answer, sent, loads) => {
      vi.useFakeTimers()
      const t = setup(script, answer)
      const leaving = new AbortController()
      let result: unknown = null
      void t.read(undefined, leaving.signal).then((r) => (result = r))
      await vi.advanceTimersByTimeAsync(10)
      expect(t.commands()).toEqual(sent)
      expect(t.loads).toHaveLength(loads)
      expect(t.port.disconnected).toBe(false)

      leaving.abort()
      // 기다리지 않고 바로 본다: 화면이 바뀌면 다음 화면이 같은 순간에 통로를 열기 때문이다
      t.expectClosed()

      await vi.advanceTimersByTimeAsync(0)
      expect(result).toEqual({ kind: 'not-ready' })
      t.expectClosed()
    })

    it('AC-601.15: 취소 뒤에 온 늦은 답으로 다음 단계를 보내지 않는다', async () => {
      vi.useFakeTimers()
      const t = setup({ hello: 'silent' })
      const leaving = new AbortController()
      void t.read(undefined, leaving.signal)
      await vi.advanceTimersByTimeAsync(10)

      leaving.abort()
      t.port.reply({ v: 1, id: t.port.sent[0].id, type: 'result', data: HELLO_OK })
      await vi.advanceTimersByTimeAsync(10)

      expect(t.commands()).toEqual(['hello'])
    })

    it('AC-601.15: 다 읽으면 취소 리스너를 뗀다', async () => {
      const t = setup()
      const leaving = new AbortController()
      const added = vi.spyOn(leaving.signal, 'addEventListener')
      const removed = vi.spyOn(leaving.signal, 'removeEventListener')

      await t.read(undefined, leaving.signal)

      expect(added).toHaveBeenCalledTimes(1)
      expect(removed).toHaveBeenCalledWith('abort', added.mock.calls[0][1])
    })

    it('AC-601.15: 이미 떠났으면 통로도 Worker도 만들지 않는다', async () => {
      const t = setup()
      const leaving = new AbortController()
      leaving.abort()

      await expect(t.read(undefined, leaving.signal)).resolves.toEqual({ kind: 'not-ready' })

      expect(t.createWorker).not.toHaveBeenCalled()
      expect(t.commands()).toEqual([])
    })

    it('AC-601.15: 다 읽은 뒤에 취소해도 답이 그대로고 Worker를 두 번 끝내지 않는다', async () => {
      const t = setup()
      const leaving = new AbortController()

      const result = await t.read(undefined, leaving.signal)
      leaving.abort()

      expect(result).toEqual({ kind: 'days', days: VIEW.days })
      t.expectClosed()
    })
  })

  describe('AC-601.10 3분 안에 끝나지 않을 때', () => {
    async function expectTimesOutAt(t: ReturnType<typeof setup>, ms: number, timeoutMs?: number) {
      vi.useFakeTimers()
      let answer: unknown = null
      void t.read(timeoutMs).then((r) => (answer = r))
      await vi.advanceTimersByTimeAsync(ms - 1)
      expect(answer).toBeNull()
      expect(t.port.disconnected).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(answer).toEqual({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
      t.expectClosed()
    }

    it('AC-601.10: 정해 둔 시간은 3분이다', () => {
      expect(READ_TIMEOUT_MS).toBe(180_000)
    })

    it.each<[Command, Command[]]>([
      ['hello', ['hello']],
      ['bit.check', ['hello', 'bit.check']],
      ['stats.rows', ['hello', 'bit.check', 'stats.rows']],
    ])('AC-601.10: %s 답이 오지 않으면 3분에 E-BIT-READ-FAILED로 끝내고 통로를 닫는다', async (cmd, sent) => {
      const t = setup({ [cmd]: 'silent' })
      await expectTimesOutAt(t, READ_TIMEOUT_MS)
      expect(t.commands()).toEqual(sent)
    })

    it('AC-601.10: Worker 답이 오지 않아도 3분에 E-BIT-READ-FAILED로 끝내고 통로를 닫는다', async () => {
      await expectTimesOutAt(setup({}, () => null), READ_TIMEOUT_MS)
    })

    it('AC-601.10: 3분은 단계마다가 아니라 읽기 전체다(stats.rows가 2분 걸리면 Worker는 1분만 기다린다)', async () => {
      vi.useFakeTimers()
      const t = setup({ 'stats.rows': 'silent' }, () => null)
      let answer: unknown = null
      void t.read().then((r) => (answer = r))
      await vi.advanceTimersByTimeAsync(120_000)
      for (const reply of chunkEnd(t.port.sent[2].id)) t.port.reply(reply)
      await vi.advanceTimersByTimeAsync(0)
      expect(t.loads).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(59_999)
      expect(answer).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(answer).toEqual({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
      t.expectClosed()
      expect(vi.getTimerCount()).toBe(0) // Worker 쪽 시계도 남은 시간만 쟀다
    })

    it('AC-601.10: timeoutMs를 주면 그 시간에 끝낸다', async () => {
      await expectTimesOutAt(setup({ hello: 'silent' }), 5_000, 5_000)
    })

    it('AC-601.10: E-ANALYZE-TIMEOUT은 그 문구("계산이 30초")를 보이지 않게 E-BIT-READ-FAILED로 바꾼다', async () => {
      const t = setup({}, (req) => ({ type: 'failed', streamId: req.streamId, code: 'E-ANALYZE-TIMEOUT' }))
      await expect(t.read()).resolves.toEqual({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
      t.expectClosed()
    })
  })

  describe('AC-601.8 끝나면 닫는다', () => {
    it('AC-601.8: 성공해도 통로를 닫고 Worker를 끝낸다', async () => {
      const t = setup()
      await t.read()
      t.expectClosed()
    })

    it('AC-601.8: 끝나면 3분 재던 시계도 남지 않는다', async () => {
      vi.useFakeTimers()
      const t = setup({ 'stats.rows': error('E-STATS-HISTORY') })
      await t.read()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('AC-601.8: Worker를 못 만들면 확장에 붙지 않고 E-BIT-READ-FAILED로 끝난다', async () => {
      const connect = vi.fn()
      const createWorker = () => {
        throw new Error('가짜: Worker 스크립트를 못 불러옴')
      }
      await expect(readBitDays({ runtime: { connect }, createWorker, today: TODAY })).resolves.toEqual({
        kind: 'failed',
        code: 'E-BIT-READ-FAILED',
      })
      expect(connect).not.toHaveBeenCalled()
    })
  })
})

// ── admin-view: 비트 통로 차례(AC-8021.8). 앱이 쓰는 bitLane 하나를 시험이 저절로 올리기처럼 잡는다 — 시험마다 놓는다 ──
describe('readBitDays: 비트 통로 차례 (admin-view AC-8021.8)', () => {
  it('AC-8021.8: 쥔 쪽이 없으면 지금처럼 바로 읽고, 읽는 동안만 통로를 쥔다(그동안 저절로 올리기는 잡지 못함)', async () => {
    const t = setup({ 'stats.rows': 'silent' })
    const reading = t.read()
    await vi.waitFor(() => expect(t.commands()).toEqual(['hello', 'bit.check', 'stats.rows']))
    expect(enterBackground(vi.fn())).toBeNull()
    for (const reply of chunkEnd(t.port.sent[2].id)) t.port.reply(reply)
    await expect(reading).resolves.toEqual({ kind: 'days', days: [DAY] })
    const release = enterBackground(vi.fn())
    expect(release).toEqual(expect.any(Function))
    release!()
  })

  it('AC-8021.8: 저절로 올리기가 쥐고 있으면 끊기를 알리고(stop 한 번) Worker·통로를 만들지 않고 기다렸다가, 놓인 뒤에 지금 차례대로 읽는다', async () => {
    const t = setup()
    const stop = vi.fn()
    const release = enterBackground(stop)!
    let answer: unknown = null
    void t.read().then((r) => (answer = r))
    await Promise.resolve()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(t.createWorker).not.toHaveBeenCalled()
    expect(t.commands()).toEqual([])

    release()
    await vi.waitFor(() => expect(answer).toEqual({ kind: 'days', days: [DAY] }))
    expect(t.commands()).toEqual(['hello', 'bit.check', 'stats.rows'])
    expect(stop).toHaveBeenCalledTimes(1)
    t.expectClosed()
    const again = enterBackground(vi.fn())
    expect(again).toEqual(expect.any(Function))
    again!()
  })

  it('AC-8021.8: 기다리는 중에 화면을 떠나면 not-ready이고 놓여도 읽지 않으며 차례에서 빠진다', async () => {
    const t = setup()
    const release = enterBackground(vi.fn())!
    const leaving = new AbortController()
    const reading = t.read(undefined, leaving.signal)
    leaving.abort()
    await expect(reading).resolves.toEqual({ kind: 'not-ready' })
    release()
    await Promise.resolve()
    expect(t.createWorker).not.toHaveBeenCalled()
    expect(t.commands()).toEqual([])
    const again = enterBackground(vi.fn())
    expect(again).toEqual(expect.any(Function))
    again!()
  })

  it('AC-8021.8: 기다리는 시간도 읽기 전체 3분 안이다(놓이지 않으면 E-BIT-READ-FAILED, 차례에서 빠짐)', async () => {
    vi.useFakeTimers()
    const t = setup()
    const release = enterBackground(vi.fn())!
    let answer: unknown = null
    void t.read().then((r) => (answer = r))
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS)
    expect(answer).toEqual({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
    expect(t.createWorker).not.toHaveBeenCalled()
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.createWorker).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    const again = enterBackground(vi.fn())
    expect(again).toEqual(expect.any(Function))
    again!()
  })

  it('AC-8021.8: 실패해도(확장에 붙지 못함) 통로 차례에서 빠진다', async () => {
    const t = setup({ hello: error('E-BRIDGE-BAD-REPLY') })
    await t.read()
    const release = enterBackground(vi.fn())
    expect(release).toEqual(expect.any(Function))
    release!()
  })
})

// 확장 없이 바로 잇기(spec helper-direct AC-10804.5): runtime이 없어도 크롬 허용이 granted면 도우미 창구(가짜 WebSocket)로 읽는다.
// 아직 안 물음(prompt)·막힘(denied)이면 창구를 열지 않는다(뒤에서 크롬 묻는 창을 띄우지 않음)
describe('readBitDays: 확장 없이 바로 잇기 (helper-direct AC-10804.5)', () => {
  it('AC-10804.5: runtime이 없고 크롬 허용이 granted면 도우미 창구로 hello → bit.check → stats.rows를 읽고 Worker에 넘긴 뒤 닫는다', async () => {
    const loopback = fakeLoopback('granted')
    try {
      const helper = installFakeHelper({
        answer: answerBy({
          hello: [{ type: 'result', data: DIRECT_HELLO }],
          'bit.check': [{ type: 'result', data: CHECK_OK }],
          'stats.rows': [
            { type: 'chunk', seq: 0, data: FAKE_CHUNK },
            { type: 'end', count: 1, bytes: FAKE_CHUNK.length, sha256: SHA },
          ],
        }),
      })
      const fake = fakeWorker(loaded(VIEW))
      await expect(readBitDays({ runtime: undefined, createWorker: () => fake.like, today: TODAY })).resolves.toEqual({ kind: 'days', days: [DAY] })
      expect(helper.cmds()).toEqual(['hello', 'bit.check', 'stats.rows'])
      expect(helper.sockets).toHaveLength(1)
      expect(helper.last().phase).toBe('closed')
      expect(fake.worker.terminate).toHaveBeenCalledTimes(1)
      expect(loopback.request).not.toHaveBeenCalled()
    } finally {
      loopback.restore()
    }
  })

  it('AC-18205.2: 여는 함수(open)를 주면(도우미가 켠 조용한 쪽) 허용을 묻지 않고 그 통로로만 읽는다', async () => {
    const loopback = fakeLoopback('prompt')
    try {
      const helper = installFakeHelper()
      const fake = fakeWorker(loaded(VIEW))
      const lane = {
        hello: vi.fn(async () => ({ state: 'ready', helperVersion: '0.30.0' })),
        call: vi.fn(async () => ({ ...CHECK_OK, registered: false })),
        stream: vi.fn(),
        close: vi.fn(),
      }
      const open = vi.fn(() => lane as never)
      await expect(readBitDays({ runtime: undefined, open, createWorker: () => fake.like, today: TODAY })).resolves.toEqual({ kind: 'not-ready' })
      expect(open.mock.calls).toEqual([[fake.like]])
      expect(lane.call.mock.calls).toEqual([['bit.check', {}]])
      expect(lane.close).toHaveBeenCalledTimes(1)
      expect(loopback.query).not.toHaveBeenCalled()
      expect(helper.sockets).toHaveLength(0)
    } finally {
      loopback.restore()
    }
  })

  it.each(['prompt', 'denied'] as const)('AC-10804.5: runtime이 없고 크롬 허용이 %s면 창구를 열지 않고 not-ready이며 Worker도 만들지 않는다', async (state) => {
    const loopback = fakeLoopback(state)
    try {
      const helper = installFakeHelper()
      const createWorker = vi.fn(() => fakeWorker(loaded(VIEW)).like)
      await expect(readBitDays({ runtime: undefined, createWorker, today: TODAY })).resolves.toEqual({ kind: 'not-ready' })
      expect(helper.sockets).toHaveLength(0)
      expect(createWorker).not.toHaveBeenCalled()
    } finally {
      loopback.restore()
    }
  })
})
