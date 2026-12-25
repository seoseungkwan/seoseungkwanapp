import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import type { ShareHead, ShareRow } from '@/types/claimShare'
import type { InputSelection, PrecheckToScreen } from '@/types/precheck'
import { createPrecheckJobs, loadStore } from './jobs'
import { loadTables } from './tables'

// 두 컴퓨터에서 같은 목록(specs/claim-share REQ-20601 · REQ-20603 · REQ-20604): 청구 Worker 둘 + 가짜 도우미 작업 파일 둘 + 가짜 서버 하나.
// 실제 비트 · 도우미 · Supabase에는 붙지 않는다. 자료는 모두 지어낸 fixtures다

const MONTH = readFileSync(fileURLToPath(new URL('../../../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8')
const DAY = { from: '2026-10-12', to: '2026-10-12' }
const TARGET = '2026-09' // 오늘(2026-11-29)의 두 달 전
const SELECT: InputSelection = { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to } as InputSelection
const P = 'm41' // 자동 메모가 있는 사람
const NONE = 'm36' // 메모 없음인 사람
const settings = () => ({ rules: { schema: 1, off: [], on: [], grade: [] }, phrases: { ...ourClinicPhrases(), learned: [] }, dxLinks: [] })

type Cells = { drafts: Record<string, string>; done: Record<string, string | boolean>; journal: Record<string, string> }
type Msg<T extends PrecheckToScreen['type']> = Extract<PrecheckToScreen, { type: T }>
type SeedLine = { v: string; p: string; d: string; m: string }
const seedLines = (perWeek = 30): SeedLine[] =>
  [0, 1, 2, 3].flatMap((week) => Array.from({ length: perWeek }, (_, n) => ({ v: `S${week}${n}`, p: `C${n * 3 + week}`, d: `${TARGET}-${String(week * 7 + 1 + (n % 7)).padStart(2, '0')}`, m: '지난 가짜 메모' })))

/** 서버: 잠긴 것만 둔다. seen에는 지나간 글 모두 */
class FakeServer {
  head: ShareHead | null = null
  items = new Map<string, ShareRow>()
  seen = ''
  start(head: ShareHead): ShareHead {
    this.seen += JSON.stringify(head)
    this.head ??= head
    return this.head
  }
  put(rows: readonly ShareRow[]) {
    this.seen += JSON.stringify(rows)
    for (const row of rows) this.items.set(row.item, row)
  }
}

class FakePc {
  /** 이 PC 도우미의 작업 파일(껐다 켜도 남는다) */
  file: Cells = { drafts: {}, done: {}, journal: {} }
  /** 비트에 든 글. 두 PC가 같은 것을 본다 */
  constructor(
    readonly server: FakeServer,
    readonly bit: Record<string, string>,
    readonly seeds: SeedLine[] = seedLines(),
  ) {}
  posts: PrecheckToScreen[] = []
  sent: { ticket: number; cmd: string; payload: string }[] = []
  memoReads: string[] = []
  kid: string | null = null
  private n = 0
  private jobs = createPrecheckJobs({ post: (m) => void this.posts.push(m), loadTables, toPort: (m) => void this.toHelper(m as never), today: () => '2026-11-29' })
  load = 0

  private toHelper(m: { ticket: number; cmd: string; payload: string }) {
    this.sent.push(m)
    if (m.cmd !== 'store.save') return
    const { month, drafts, done, visits } = JSON.parse(m.payload) as { month?: string; drafts: Cells['drafts']; done: Cells['done']; visits?: string[] }
    if (month !== undefined) {
      const mine = (key: string) => visits === undefined || visits.some((visit) => key === visit || (key.startsWith(' ') && key.slice(key.indexOf(':') + 1).split('|')[0] === visit))
      const put = <T>(old: Record<string, T>, next: Record<string, T>) => Object.fromEntries([...Object.entries(old).filter(([key]) => !mine(key)), ...Object.entries(next).filter(([key]) => mine(key))])
      this.file = { ...this.file, drafts: put(this.file.drafts, drafts), done: put(this.file.done, done) }
    }
    queueMicrotask(() => void this.jobs.fromPort({ type: 'sent', ticket: m.ticket, ok: true }))
  }
  private async stream(text: string): Promise<string> {
    const id = `s${++this.n}`
    await this.jobs.fromPort({ type: 'chunk', id, seq: 0, data: text })
    await this.jobs.fromPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') })
    return id
  }
  last<T extends PrecheckToScreen['type']>(type: T): Msg<T> {
    return this.posts.filter((m): m is Msg<T> => m.type === type).at(-1)!
  }
  screen(m: object) {
    return this.jobs.fromScreen(m)
  }

  private chartOf(key: string) {
    const raw = JSON.parse(MONTH)
    return [...raw.s83, ...raw.history].find((row: { v: string }) => row.v === key).p as string
  }
  async readStore() {
    await this.screen({ type: 'loadPart', part: 'store', id: await this.stream(JSON.stringify({ months: { '2026-10': this.file } })), load: this.load })
  }
  async readBit(reload = false) {
    const rows = Object.entries(this.bit).map(([v, m]) => ({ v, p: this.chartOf(v), d: DAY.from, m }))
    const id = await this.stream(JSON.stringify({ version: 1, period: DAY, truncated: false, invalidRows: 0, rows }))
    if (reload) await this.screen({ type: 'memoReloadStart', run: this.n })
    await this.screen({ type: 'loadPart', part: 'memos', id, load: this.load, ...(reload ? { run: this.n } : {}) })
  }
  /** 병원 열쇠 얻기: lane과 같은 차례(머리 → 물은 달 → 다시) */
  async key(): Promise<Msg<'shareKey'>> {
    let id: string | null = null
    let month: string | null = null
    for (let n = 0; n < 6; n++) {
      await this.screen({ type: 'shareKey', ask: ++this.n, head: this.server.head, target: TARGET, id, month })
      const reply = this.last('shareKey')
      id = null
      if (reply.need) {
        month = reply.need
        this.memoReads.push(month)
        id = await this.stream(JSON.stringify({ version: 1, period: { from: `${month}-01`, to: `${month}-28` }, truncated: false, invalidRows: 0, rows: month === TARGET ? this.seeds : [] }))
        continue
      }
      if (reply.start) {
        this.server.start(reply.start)
        continue
      }
      if (reply.add) this.server.head = reply.add
      this.kid = reply.kid ?? null
      return reply
    }
    throw new Error('열쇠를 못 얻음')
  }
  async pull(all = true): Promise<Msg<'sharePull'>> {
    await this.screen({ type: 'sharePull', ask: ++this.n, load: this.load, range: DAY, rows: [...this.server.items.values()], all })
    const reply = this.last('sharePull')
    if (reply.ok) await this.push(reply.push)
    return reply
  }
  async push(rows: readonly ShareRow[]) {
    if (rows.length === 0) return
    this.server.put(rows)
    await this.screen({ type: 'sharePushed', ivs: rows.map((row) => row.iv) })
  }
  /** 저장이 끝나고 스스로 올리는 것까지 기다린다 */
  async settle() {
    await rest()
    for (const m of this.posts.splice(0).filter((m): m is Msg<'sharePush'> => m.type === 'sharePush')) await this.push(m.rows)
    await rest()
  }
  async open({ share = true } = {}) {
    this.load++
    await this.screen({ type: 'loadStart', load: this.load })
    await this.screen({ type: 'storeVisits', on: true })
    let month = MONTH
    if (Object.keys(this.bit).length) {
      const raw = JSON.parse(MONTH)
      for (const row of raw.history) if (this.bit[row.v] !== undefined) row.m = this.bit[row.v]
      month = JSON.stringify(raw)
    }
    await this.screen({ type: 'month', id: await this.stream(month), load: this.load })
    await this.readBit()
    await this.readStore()
    if (share) {
      expect((await this.key()).ok).toBe(true)
      expect((await this.pull()).ok).toBe(true)
    }
    await this.screen({ type: 'check', check: this.load, load: this.load, visible: DAY, settings: settings() })
    await this.settle()
  }
  async view() {
    await this.screen({ type: 'memoView', ask: ++this.n, selection: SELECT })
    const reply = this.last('memoView')
    if (!reply.ok) throw new Error('보기 없음')
    return reply.view
  }
  /** 화면에 보이는 우리 메모와 자리: batch = 입력할 사람(완료 아님) */
  async at(key: string) {
    const { targets } = await this.view()
    const inBatch = targets.batch.find((row) => row.key === key)
    if (inBatch && !(inBatch as { done?: boolean }).done) return { where: '입력할 사람', text: inBatch.text }
    const group = targets.left.find((one) => one.rows.some((row) => row.key === key))
    return { where: inBatch ? '완료' : (group?.reason ?? '없음'), text: (inBatch ?? group?.rows.find((row) => row.key === key))?.text }
  }
  async edit(key: string, text: string) {
    await this.screen({ type: 'editMemo', visitKey: key, text })
    await this.settle()
  }
  /** [비트에 입력] 뒤 모두 완료로 끝난다 */
  async enter(only: string) {
    this.sent = []
    await this.screen({ type: 'buildInputBatch', run: ++this.n, what: 'selection', selection: SELECT })
    const call = this.sent.find((m) => m.cmd === 'bit.input')!
    const items = (JSON.parse(call.payload) as { items: { visitKey: string; memo: string }[] }).items
    const mine = items.find((item) => item.visitKey === only)
    if (mine) {
      this.bit[only] = mine.memo
      this.file.journal[only] = 'done'
    }
    const results = items.map((item) => (item.visitKey === only ? { visitKey: item.visitKey, result: '완료', reason: '' } : { visitKey: item.visitKey, result: '건너뜀', reason: '가상 까닭' }))
    const id = await this.stream(JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results }))
    await this.jobs.fromPort({ type: 'sent', ticket: call.ticket, ok: true, id })
    await this.settle()
    return mine
  }
}

/** 잠그기 셈은 가짜 시계 밖에서 돈다: 도는 것이 없을 때까지 기다린다 */
let working = 0
async function rest() {
  for (let quiet = 0; quiet < 3; quiet++) {
    await vi.advanceTimersByTimeAsync(3000)
    do await new Promise((resolve) => setImmediate(resolve))
    while (working > 0)
  }
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  for (const name of ['importKey', 'sign', 'digest', 'encrypt', 'decrypt', 'deriveBits', 'deriveKey'] as const) {
    const real = (crypto.subtle[name] as (...args: unknown[]) => Promise<unknown>).bind(crypto.subtle)
    vi.spyOn(crypto.subtle, name).mockImplementation(((...args: unknown[]) => {
      working++
      return real(...args).finally(() => void working--)
    }) as never)
  }
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const pair = () => {
  const server = new FakeServer()
  const bit = {}
  return { server, a: new FakePc(server, bit), b: new FakePc(server, bit) }
}

describe('병원 열쇠 (REQ-20601)', () => {
  it('AC-20601.3: 첫 PC가 열쇠를 만들고 다른 PC는 같은 비트 자료로 푼다. 한 탭에서는 한 번만 읽는다', async () => {
    const { server, a, b } = pair()
    expect(await a.key()).toMatchObject({ ok: true, kid: server.head!.kid })
    expect(await b.key()).toMatchObject({ ok: true, kid: server.head!.kid })
    expect([a.memoReads, b.memoReads]).toEqual([[TARGET], [TARGET]])
    await a.key()
    expect(a.memoReads).toHaveLength(1)
  })

  it('AC-20601.3: 함께 시작해 진 PC는 이긴 열쇠를 풀어 쓴다', async () => {
    const { server, a, b } = pair()
    await a.key()
    const won = server.head
    // b가 머리를 읽었을 때는 아직 없었고, 올리려는 사이 a의 것이 먼저 올라갔다
    server.head = null
    const start = server.start.bind(server)
    server.start = (head) => {
      server.head = won
      return start(head)
    }
    expect(await b.key()).toMatchObject({ ok: true, kid: won!.kid })
  })

  it('AC-20601.5: 이번 자리 달이 서버에 없으면 옛 달로 열고 새 달 자리를 더한다', async () => {
    const { server, a } = pair()
    await a.key()
    const { iv, body } = server.head!.wraps[`${TARGET}/1`]
    // 새 달로 넘어간 뒤: 서버에는 TARGET만 있고 오늘의 자리 달은 다음 달이다
    const b = new FakePc(server, {})
    b.key = async function (this: FakePc) {
      const months: Record<string, SeedLine[]> = { [TARGET]: seedLines(), '2026-10': seedLines().map((row) => ({ ...row, v: `N${row.v}`, d: row.d.replace(TARGET, '2026-10') })) }
      let id: string | null = null
      let month: string | null = null
      for (;;) {
        await this.screen({ type: 'shareKey', ask: 1, head: server.head, target: '2026-10', id, month })
        const reply = this.last('shareKey')
        id = null
        if (!reply.need) return reply
        month = reply.need
        this.memoReads.push(month)
        id = await (this as unknown as { stream(text: string): Promise<string> }).stream(JSON.stringify({ version: 1, period: { from: `${month}-01`, to: `${month}-28` }, truncated: false, invalidRows: 0, rows: months[month] }))
      }
    }
    const reply = await b.key()
    expect(reply).toMatchObject({ ok: true, kid: server.head!.kid })
    expect(b.memoReads).toEqual([TARGET, '2026-10'])
    expect(Object.keys(reply.add!.wraps)).toEqual([1, 2, 3, 4].map((n) => `${TARGET}/${n}`).concat([1, 2, 3, 4].map((n) => `2026-10/${n}`)))
    expect(reply.add!.wraps[`${TARGET}/1`]).toEqual({ iv, body })
  })

  it('AC-20601.6: 맞는 자리가 없으면 key, 쓸 수 있는 주가 없으면 few로 답하고 새 열쇠를 만들지 않는다', async () => {
    const { server, a } = pair()
    await a.key()
    const other = new FakePc(server, {}, seedLines(31))
    expect(await other.key()).toMatchObject({ ok: false, why: 'key' })
    const quiet = new FakePc(new FakeServer(), {}, seedLines(5))
    expect(await quiet.key()).toMatchObject({ ok: false, why: 'few' })
    expect(quiet.server.head).toBeNull()
    await quiet.open({ share: false })
    expect(await quiet.pull()).toMatchObject({ ok: false })
  })
})

describe('두 컴퓨터에서 같은 목록 (REQ-20604)', () => {
  it('AC-20604.1 · AC-20604.7: A가 고친 글을 넣으면 B에서도 완료이고, 메모 필요 수 · 입력 수가 같다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await b.open()
    expect((await b.at(P)).where).toBe('입력할 사람')
    await a.edit(P, '◈A에서 고친 가짜 글')
    expect((await a.enter(P))?.memo).toBe('◈A에서 고친 가짜 글')
    // B가 새로 불러온다
    await b.open()
    expect(await b.at(P)).toEqual(await a.at(P))
    expect((await b.at(P)).where).not.toBe('입력할 사람')
    expect(b.file.done[P]).toBe('◈A에서 고친 가짜 글')
    await a.open()
    const counts = (pc: FakePc) => pc.last('dayCounts')?.rows
    for (const pc of [a, b]) await pc.screen({ type: 'check', check: 90, load: pc.load, visible: DAY, settings: settings() })
    expect(counts(b)).toEqual(counts(a))
    // 서버로 간 것에는 알아볼 것이 없다: 풀린 글도, 글자만 바꾼 글(base64)도 아니다
    const plain = server.seen + [...server.items.values()].map(({ body }) => Buffer.from(body, 'base64').toString()).join()
    expect(plain).not.toMatch(/가짜|◈|"m41"/)
    expect([...server.items.values()].every(({ item }) => /^[0-9a-f]{64}$/.test(item))).toBe(true)
  })

  it('AC-20604.2: A가 고치기만 했으면 B의 우리 메모가 그 글이고 B가 넣으면 그 글이 들어간다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.open()
    expect(await b.at(P)).toEqual({ where: '입력할 사람', text: '◈A에서 고친 가짜 글' })
    expect((await b.enter(P))?.memo).toBe('◈A에서 고친 가짜 글')
    await a.pull(false)
    expect((await a.at(P)).where).not.toBe('입력할 사람')
  })

  it('AC-20604.3: 복사로 완료 · 완료 풀기 · 메모 없음에 직접 쓴 글도 B가 같게 본다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.screen({ type: 'memoCopied', visitKey: P, text: (await a.at(P)).text })
    await a.edit(NONE, '직접 쓴 가짜 글')
    await b.open()
    expect((await b.at(P)).where).not.toBe('입력할 사람')
    expect(await b.at(NONE)).toEqual({ where: '입력할 사람', text: '직접 쓴 가짜 글' })
    await a.screen({ type: 'memoUndone', visitKey: P })
    await a.edit(NONE, '')
    await b.pull(false)
    expect((await b.at(P)).where).toBe('입력할 사람')
    expect((await b.at(NONE)).where).toBe((await a.at(NONE)).where)
    expect((await b.at(NONE)).where).not.toBe('입력할 사람')
  })

  it('AC-20604.3: 특정내역 · 고른 상병도 B의 작업 파일에 그대로 온다', async () => {
    const { a, b } = pair()
    a.file = { drafts: { [` note:${P}|EB422`]: '가짜 특정내역', [` dx:${P}`]: 'M170' }, done: { [` note:${P}|EB422`]: '넣은 가짜 특정내역' }, journal: {} }
    await a.open()
    await b.open()
    expect(b.file.drafts).toMatchObject(a.file.drafts)
    expect(b.file.done).toMatchObject(a.file.done)
  })

  it('AC-20604.4 · AC-20603.3: B가 고친 사람은 B의 글이 남고 A가 그 글을 받는다. 다른 사람은 A 것을 받는다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await a.edit(NONE, 'A가 직접 쓴 가짜 글')
    await b.screen({ type: 'editMemo', visitKey: P, text: '◈B에서 고치는 가짜 글' })
    expect(await b.pull(false)).toMatchObject({ ok: true, changed: 1 })
    expect((await b.at(P)).text).toBe('◈B에서 고치는 가짜 글')
    expect((await b.at(NONE)).text).toBe('A가 직접 쓴 가짜 글')
    await b.settle()
    await a.pull(false)
    expect((await a.at(P)).text).toBe('◈B에서 고치는 가짜 글')
  })

  it('AC-20604.5: 보던 글이 다른 PC에서 바뀌었으면 아무도 넣지 않고 E-PHONE-CHANGED다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.screen({ type: 'inputPlan', what: 'selection', selection: SELECT })
    await b.readStore()
    await b.pull(false)
    b.sent = []
    await b.screen({ type: 'buildInputBatch', run: 77, what: 'selection', selection: SELECT, planned: true })
    expect(b.last('inputStart')).toMatchObject({ run: 77, ok: false, code: 'E-PHONE-CHANGED' })
    expect(b.sent.filter((m) => m.cmd === 'bit.input')).toEqual([])
  })

  it('AC-20604.4: B가 지금 고치고 있는 사람(hold)은 받지 않고 미뤘다고 답한다. 손을 떼면 받는다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await b.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    const ask = (hold?: string) => b.screen({ type: 'sharePull', ask: 900, load: b.load, range: DAY, rows: [...server.items.values()], all: false, ...(hold ? { hold } : {}) })
    await ask(P)
    expect(b.last('sharePull')).toMatchObject({ ok: true, changed: 0, held: true, push: [] })
    expect((await b.at(P)).text).not.toBe('◈A에서 고친 가짜 글')
    await ask()
    expect(b.last('sharePull')).toMatchObject({ ok: true, changed: 1 })
    expect((await b.at(P)).text).toBe('◈A에서 고친 가짜 글')
  })

  it('AC-20604.4: 보고 있는 사이 A가 넣은 사람을 B가 고치면, 비트를 다시 읽을 때까지 조회 못함이다', async () => {
    const { a, b } = pair()
    await a.open()
    await b.open()
    await a.enter(P)
    await b.pull(false)
    expect((await b.at(P)).where).not.toBe('입력할 사람')
    await b.edit(P, '◈B에서 다시 고친 가짜 글')
    expect((await b.at(P)).where).toBe('unread')
    await b.readBit(true)
    expect(await b.at(P)).toEqual({ where: '입력할 사람', text: '◈B에서 다시 고친 가짜 글' })
  })
})

describe('합쳐서 두기 (REQ-20603)', () => {
  it('AC-20603.5: 같은 것을 다시 맞추면 올리지도 저장하지도 않는다', async () => {
    const { server, a, b } = pair()
    await a.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.open()
    await a.open()
    const size = server.seen.length
    for (const pc of [a, b]) {
      pc.sent = []
      expect(await pc.pull()).toMatchObject({ ok: true, changed: 0, push: [] })
      await pc.settle()
      expect(pc.sent).toEqual([])
    }
    expect(server.seen.length).toBe(size)
  })

  it('AC-20603.4: 처음 맞출 때 완료한 PC가 이기고, 진 PC의 글은 그 PC 작업 파일에 남는다', async () => {
    const { a, b } = pair()
    a.file = { drafts: { [P]: 'A가 고쳐 넣은 가짜 글' }, done: { [P]: 'A가 고쳐 넣은 가짜 글' }, journal: { [P]: 'done' } }
    b.file = { drafts: { [P]: 'B가 고치던 가짜 글' }, done: {}, journal: {} }
    await b.open()
    await a.open()
    await b.open()
    expect(b.file.done[P]).toBe('A가 고쳐 넣은 가짜 글')
    expect(b.file.drafts[` was:${P}`]).toBe('B가 고치던 가짜 글')
    expect((await b.at(P)).where).not.toBe('입력할 사람')
  })

  it('AC-20603.6: 받은 것은 도우미에 남아 서버가 끊겨도 보이고, 맞춘 표시가 고친 메모 · 완료로 읽히지 않는다', async () => {
    const { a, b } = pair()
    await a.open()
    await a.edit(P, '◈A에서 고친 가짜 글')
    await b.open()
    const again = new FakePc(new FakeServer(), b.bit)
    again.file = b.file
    await again.open({ share: false })
    expect((await again.at(P)).text).toBe('◈A에서 고친 가짜 글')
    const read = loadStore(JSON.stringify({ months: { '2026-10': b.file } }))
    if (!read.ok || !read.value.work) throw new Error('읽지 못함')
    expect(Object.keys(b.file.drafts)).toContain(` sync:${P}`)
    expect([...read.value.work.saved.keys(), ...read.value.work.done].filter((key) => key.startsWith(' '))).toEqual([])
  })

  it('AC-20603.2 · AC-20605.2: 올리지 못한 바뀜은 다음 맞추기에 다시 올린다', async () => {
    const { server, a } = pair()
    await a.open()
    await a.screen({ type: 'editMemo', visitKey: P, text: '◈A에서 고친 가짜 글' })
    await rest()
    a.posts = [] // 스스로 올린 것은 서버에 닿지 않았다
    expect(server.items.size).toBe(0)
    const reply = await a.pull(false)
    expect(reply.ok && reply.push).toHaveLength(1)
    expect(server.items.size).toBe(1)
  })

  it('AC-20603.1: 옛 불러오기의 답 · 입력 중에는 합치지 않는다', async () => {
    const { a } = pair()
    await a.open()
    await a.screen({ type: 'sharePull', ask: 500, load: a.load - 1, range: DAY, rows: [], all: true })
    expect(a.last('sharePull')).toMatchObject({ ask: 500, ok: false })
    await a.screen({ type: 'buildInputBatch', run: 88, what: 'selection', selection: SELECT })
    await a.screen({ type: 'sharePull', ask: 501, load: a.load, range: DAY, rows: [], all: true })
    expect(a.last('sharePull')).toMatchObject({ ask: 501, ok: false })
  })
})
