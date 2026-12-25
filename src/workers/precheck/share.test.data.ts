import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import type { ShareHead, SharePush, ShareRow } from '@/types/claimShare'
import type { InputSelection, PrecheckToScreen } from '@/types/precheck'
import { createPrecheckJobs } from './jobs'
import { loadTables } from './tables'

// 두 컴퓨터 시험 틀(specs/claim-share · specs/account-share): 청구 Worker 둘 + 가짜 도우미 작업 파일 둘 + 가짜 서버 하나.
// 실제 비트 · 도우미 · Supabase에는 붙지 않는다. 자료는 모두 지어낸 fixtures다

export const MONTH = readFileSync(fileURLToPath(new URL('../../../fixtures/precheck/fake/claim-month-memo.json', import.meta.url)), 'utf-8').replace(/^\s*\{/, '{"medicaid":[],"lineNotes":[],') // 새 도우미가 주는 두 칸(specs/dx-input)
export const DAY = { from: '2026-10-12', to: '2026-10-12' }
export const TARGET = '2026-09' // 오늘(2026-11-29)의 두 달 전
export const selectOf = ({ from, to }: typeof DAY) => ({ mode: 'date', from, to, typed: '', chip: '', kind: 'range', day: from, rangeFrom: from, rangeTo: to }) as InputSelection
export const SELECT = selectOf(DAY)
export const P = 'm41' // 자동 메모가 있는 사람
export const NONE = 'm36' // 메모 없음인 사람
export const settings = () => ({ rules: { schema: 1, off: [], on: [], grade: [] }, phrases: { ...ourClinicPhrases(), learned: [] }, dxLinks: [] })

export type Cells = { drafts: Record<string, string>; done: Record<string, string | boolean>; journal: Record<string, string> }
export type Msg<T extends PrecheckToScreen['type']> = Extract<PrecheckToScreen, { type: T }>
export type SeedLine = { v: string; p: string; d: string; m: string }
export const seedLines = (perWeek = 30): SeedLine[] =>
  [0, 1, 2, 3].flatMap((week) => Array.from({ length: perWeek }, (_, n) => ({ v: `S${week}${n}`, p: `C${n * 3 + week}`, d: `${TARGET}-${String(week * 7 + 1 + (n % 7)).padStart(2, '0')}`, m: '지난 가짜 메모' })))

/** 서버: 잠긴 것만 둔다. seen에는 지나간 글 모두. 올리는 쪽이 본 줄(prev)이 지금 줄일 때만 바꾼다(migration의 claim_share_swap) */
export class FakeServer {
  head: ShareHead | null = null
  items = new Map<string, ShareRow>()
  /** 줄마다 고친 차례 */
  at = new Map<string, number>()
  clock = 0
  seen = ''
  start(head: ShareHead): ShareHead {
    this.seen += JSON.stringify(head)
    this.head ??= head
    return this.head
  }
  /** 받은 줄의 IV */
  put(rows: readonly SharePush[]): string[] {
    this.seen += JSON.stringify(rows)
    return rows.flatMap(({ prev, ...row }) => {
      const old = this.items.get(row.item)
      if (old && old.iv !== prev) return []
      this.items.set(row.item, row)
      this.at.set(row.item, ++this.clock)
      return [row.iv]
    })
  }
  after(since: number, { from, to }: typeof DAY): ShareRow[] {
    return [...this.items.values()].filter((row) => this.at.get(row.item)! > since && row.date >= from && row.date <= to)
  }
}

export class FakePc {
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
  /** 같은 PC의 다른 쪽이 넣는 중이라 저장을 받지 않는다 */
  busy = false
  /** 여기까지 읽었다 */
  since = 0
  /** 보는 기간 */
  day = DAY
  /** 비트에서 진료일이 바뀐 진료 → 새 날짜 */
  moved: Record<string, string> = {}
  /** 못 올린 줄의 번호 */
  private missed: string[] = []
  private n = 0
  private jobs = createPrecheckJobs({ post: (m) => void this.posts.push(m), loadTables, toPort: (m) => void this.toHelper(m as never), today: () => '2026-11-29' })
  load = 0

  private toHelper(m: { ticket: number; cmd: string; payload: string }) {
    this.sent.push(m)
    if (m.cmd !== 'store.save') return
    if (this.busy) return void queueMicrotask(() => void this.jobs.fromPort({ type: 'sent', ticket: m.ticket, ok: false, code: 'E-BRIDGE-BUSY' }))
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
    const rows = Object.entries(this.bit).map(([v, m]) => ({ v, p: this.chartOf(v), d: this.moved[v] ?? DAY.from, m }))
    const id = await this.stream(JSON.stringify({ version: 1, period: this.day, truncated: false, invalidRows: 0, rows }))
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
  /** 맞추기: lane과 같은 차례(바뀐 줄 → 합치기 → 올리기, 그새 서버 줄이 바뀌어 못 올렸으면 다시). 답은 첫 답이다 */
  async pull(all = true): Promise<Msg<'sharePull'>> {
    let first: Msg<'sharePull'> | null = null
    for (let turn = 0; turn < 3; turn++) {
      const upto = this.server.clock
      const rows = this.server.after(all ? 0 : this.since, this.day)
      // 못 올린 줄이 그 기간에 없으면 번호로 읽는다(비트에서 진료일이 바뀜)
      for (const item of this.missed.splice(0)) if (!rows.some((row) => row.item === item)) rows.push(...[this.server.items.get(item)].flatMap((row) => row ?? []))
      await this.screen({ type: 'sharePull', ask: ++this.n, load: this.load, range: this.day, rows, all })
      const reply = this.last('sharePull')
      first ??= reply
      if (!reply.ok) return first
      this.since = upto
      if (await this.push(reply.push)) return first
      all = true
    }
    throw new Error('맞추기가 끝나지 않음')
  }
  async push(rows: readonly SharePush[]): Promise<boolean> {
    if (rows.length === 0) return true
    const ivs = this.server.put(rows)
    this.missed = rows.filter((row) => !ivs.includes(row.iv)).map((row) => row.item)
    await this.screen({ type: 'sharePushed', ivs, dropped: rows.map((row) => row.iv).filter((iv) => !ivs.includes(iv)) })
    return ivs.length === rows.length
  }
  /** 저장이 끝나고 스스로 올리는 것까지 기다린다 */
  async settle() {
    await rest()
    for (const m of this.posts.splice(0).filter((m): m is Msg<'sharePush'> => m.type === 'sharePush')) if (!(await this.push(m.rows))) await this.pull()
    await rest()
  }
  async open({ share = true, keepEdits = false, visits = true } = {}) {
    this.load++
    await this.screen({ type: 'loadStart', load: this.load, ...(keepEdits ? { keepEdits } : {}) })
    await this.screen({ type: 'storeVisits', on: visits })
    let month = MONTH
    if (Object.keys(this.bit).length || Object.keys(this.moved).length) {
      const raw = JSON.parse(MONTH)
      for (const [v, day] of Object.entries(this.moved)) {
        const chart = this.chartOf(v)
        for (const row of raw.s83) if (row['내원번호'] === v) row['기록날짜'] = day.replaceAll('-', '')
        for (const row of raw.s47) if (row['차트번호'] === chart && row['처방일자'] === DAY.from.replaceAll('-', '')) row['처방일자'] = day.replaceAll('-', '')
        for (const row of raw.history) if (row.v === v) row.d = day
      }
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
    await this.screen({ type: 'check', check: this.load, load: this.load, visible: this.day, settings: settings() })
    await this.settle()
  }
  async view() {
    await this.screen({ type: 'memoView', ask: ++this.n, selection: selectOf(this.day) })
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
  /** [비트에 입력] 뒤 모두 완료로 끝난다. closed면 넣는 사이 탭을 닫아 답을 못 받는다: 도우미 기록에만 완료가 남는다 */
  async enter(only: string, closed = false) {
    this.sent = []
    await this.screen({ type: 'buildInputBatch', run: ++this.n, what: 'selection', selection: selectOf(this.day) })
    const call = this.sent.find((m) => m.cmd === 'bit.input')!
    const items = (JSON.parse(call.payload) as { items: { visitKey: string; memo: string; appends?: string }[] }).items
    const mine = items.find((item) => item.visitKey === only)
    if (mine) {
      this.bit[only] = mine.appends === undefined ? mine.memo : `${mine.appends}\n${mine.memo}`
      this.file.journal[only] = 'done'
    }
    if (closed) return mine
    const results = items.map((item) => (item.visitKey === only ? { visitKey: item.visitKey, result: '완료', reason: item.appends === undefined ? '' : '붙임(기존 메모 뒤에)' } : { visitKey: item.visitKey, result: '건너뜀', reason: '가상 까닭' }))
    await this.answer(call.ticket, results)
    return mine
  }
  /** 도우미의 입력 끝 답 */
  async answer(ticket: number, results: { visitKey: string; result: string; reason: string }[]) {
    const id = await this.stream(JSON.stringify({ status: 'finished', code: null, reason: null, fields: [], noAsk: false, results }))
    await this.jobs.fromPort({ type: 'sent', ticket, ok: true, id })
    await this.settle()
  }
}

/** 잠그기 셈은 가짜 시계 밖에서 돈다: 도는 것이 없을 때까지 기다린다 */
let working = 0
export async function rest() {
  for (let quiet = 0; quiet < 3; quiet++) {
    await vi.advanceTimersByTimeAsync(3000)
    do await new Promise((resolve) => setImmediate(resolve))
    while (working > 0)
  }
}
/** 가짜 시계와 셈 세기. 시험 파일 맨 위에서 한 번 부른다 */
export function fakeClock() {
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
}

export const pair = () => {
  const server = new FakeServer()
  const bit = {}
  return { server, a: new FakePc(server, bit), b: new FakePc(server, bit) }
}
