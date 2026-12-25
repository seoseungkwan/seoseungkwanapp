import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { claimChannel, rereadStore, runClaimLoad, type ClaimStream } from '@/components/claim/claimLoad'
import { claimShare } from '@/components/claim/share/lane'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import { putShareItems, putShareWraps, readShareHead, readShareItems, readShareRows, startShare } from '@/lib/storage/claimShare'
import { createPrecheckJobs } from '@/workers/precheck/jobs'
import { loadTables } from '@/workers/precheck/tables'

// 컴퓨터끼리 맞추기가 밖으로 내보내는 것(specs/claim-share AC-20602.1 · AC-20607.1, ADR-111).
// 진짜 Worker 일(createPrecheckJobs) → 진짜 차례(share/lane) → 진짜 supabase-js(가짜 fetch)를 이어 두 컴퓨터를 돌리고, 나간 요청을 모두 본다. 환자 자료는 모두 지어낸 것이다

const text = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf-8')
const MONTH = text('../fixtures/precheck/fake/claim-month-memo.json')
const DAY = { from: '2026-10-12', to: '2026-10-12' }
const NOW = Date.parse('2026-11-29T09:00:00+09:00')
const MARK = 'f'.repeat(64)
const PATIENT = 'm41'
const EDITED = '◈다른 컴퓨터에서 고친 가짜 글'
/** 자리 달(두 달 전)의 지난 청구메모 줄: 두 PC가 같은 비트에서 읽는다 */
const SEEDS = [0, 1, 2, 3].flatMap((week) => Array.from({ length: 30 }, (_, n) => ({ v: `SEED${week}-${n}`, p: `CHART${n * 4 + week}`, d: `2026-09-${String(week * 7 + 1 + (n % 7)).padStart(2, '0')}`, m: '지난 가짜 메모' })))

type Sent = { url: string; body: string }

/** 가짜 서버: 두 표와 함수 하나 */
function fakeServer() {
  const sent: Sent[] = []
  let head: Record<string, unknown> | null = null
  const items = new Map<string, Record<string, unknown>>()
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const body = String(init?.body ?? '')
    sent.push({ url: url.toString(), body })
    const reply = (rows: unknown) => new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })
    const at = new Date(NOW).toISOString()
    if (url.pathname.endsWith('/rpc/claim_share_start')) {
      const { p_kid, p_wraps, p_bit_mark } = JSON.parse(body)
      expect(p_bit_mark).toBe(MARK)
      head ??= { kid: p_kid, wraps: p_wraps, updated_at: at }
      return reply([head])
    }
    if (url.pathname.endsWith('/claim_share_heads')) return reply(head ? [head] : [])
    if (init?.method === 'POST') {
      const taken = (JSON.parse(body) as Record<string, unknown>[]).filter((row) => !items.has(String(row.item)) || items.get(String(row.item))!.iv === row.prev)
      for (const row of taken) items.set(String(row.item), { ...row, updated_at: at })
      return reply(taken.map(({ item }) => ({ item })))
    }
    return reply([...items.values()])
  }
  const sb = createClient('https://fake.supabase.co', 'fake-anon-key', { global: { fetch: fetch as typeof globalThis.fetch }, auth: { persistSession: false, autoRefreshToken: false } })
  return { sb, sent, items }
}

/** 컴퓨터 하나: 도우미 작업 파일은 저마다, 비트와 서버는 같다 */
function computer(sb: ReturnType<typeof fakeServer>['sb']) {
  const file = { drafts: {} as Record<string, string>, done: {} as Record<string, unknown>, journal: {} }
  let listen: (event: Event) => void = () => {}
  let n = 0
  const jobs: ReturnType<typeof createPrecheckJobs> = createPrecheckJobs({
    post: (data) => listen({ data } as unknown as Event),
    loadTables,
    today: () => '2026-11-29',
    toPort: (message) => {
      const { ticket, cmd, payload } = message as { ticket: number; cmd: string; payload: string }
      if (cmd === 'store.save') Object.assign(file, (({ drafts, done }) => ({ drafts, done }))(JSON.parse(payload)))
      queueMicrotask(() => void jobs.fromPort({ type: 'sent', ticket, ok: true }))
    },
  })
  const channel = claimChannel({ postMessage: (message: unknown) => void jobs.fromScreen(message), addEventListener: (type: string, fn: (event: Event) => void) => void (type === 'message' && (listen = fn)) })
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    'claim.month': () => JSON.parse(MONTH),
    'claim.memos': ({ from, to }) => ({ version: 1, period: { from, to }, truncated: false, invalidRows: 0, rows: from === '2026-09-01' ? SEEDS : [] }),
    'store.load': ({ settings }) => (settings ? { settings: null } : { months: { '2026-10': file } }),
  }
  const stream = (async (cmd: string, args: Record<string, unknown>) => {
    const id = `${cmd}-${++n}`
    const data = JSON.stringify(answers[cmd](args))
    await jobs.fromPort({ type: 'chunk', id, seq: 0, data })
    await jobs.fromPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(data), sha256: createHash('sha256').update(data).digest('hex') })
    return { id, count: 1 }
  }) as unknown as ClaimStream
  const share = claimShare(channel, {
    db: {
      readHead: () => readShareHead(sb),
      start: (head, mark) => startShare(sb, head, mark),
      putWraps: (head) => putShareWraps(sb, head),
      readItems: (range, since, settled) => readShareItems(sb, range, since, settled),
      readRows: (items) => readShareRows(sb, items),
      putItems: (kid, rows) => putShareItems(sb, kid, rows),
    },
    stream,
    mark: async () => MARK,
    now: () => NOW,
  })
  const settings = { rules: { schema: 1 as const, off: [], on: [], grade: [] }, phrases: { ...ourClinicPhrases(), learned: [] }, dxLinks: [] }
  return {
    share,
    channel,
    reread: () => rereadStore(channel, stream, DAY),
    async open() {
      const loaded = await runClaimLoad(channel, stream, DAY)
      if (loaded.status !== 'ok') throw new Error(JSON.stringify(loaded))
      await share.sync(DAY)
      await channel.ask({ type: 'check', check: channel.nextCheck(), load: loaded.load, visible: DAY, settings })
    },
    async textOf(key: string) {
      const answer = await channel.ask<Extract<import('@/types/precheck').PrecheckToScreen, { type: 'memoView' }>>({
        type: 'memoView',
        ask: channel.nextAsk(),
        selection: { mode: 'date', from: DAY.from, to: DAY.to, typed: '', chip: '', kind: 'range', day: DAY.from, rangeFrom: DAY.from, rangeTo: DAY.to } as never,
      })
      return answer.ok ? answer.view.targets.batch.find((row) => row.key === key)?.text : undefined
    },
  }
}

it('AC-20602.1 · AC-20604.2: 두 컴퓨터를 끝까지 이어 돌리면 B가 A의 고친 글을 보고, 밖으로 나간 요청에는 알아볼 수 있는 것이 없다', { timeout: 60_000 }, async () => {
  const server = fakeServer()
  const [a, b] = [computer(server.sb), computer(server.sb)]
  await a.open()
  a.channel.tell({ type: 'editMemo', visitKey: PATIENT, text: EDITED })
  await vi.waitFor(() => expect(server.items.size).toBe(1), { timeout: 30_000 })
  await b.open()
  expect(b.share.snapshot()).toEqual({ failed: false, version: 1 })
  expect(await b.textOf(PATIENT)).toBe(EDITED)

  const month = JSON.parse(MONTH) as { s83: Record<string, string>[]; history: { v: string; p: string }[] }
  const known = new Set([
    ...month.s83.flatMap((row) => [row['환자명'], row['차트번호'], row['내원번호']]),
    ...month.history.flatMap((row) => [row.v, row.p]),
    ...SEEDS.flatMap((row) => [row.v, row.p]),
    EDITED,
  ])
  // 잠긴 글은 아무 글자나 될 수 있어(짧은 번호가 우연히 섞임) 값 하나하나를 통째로 견주고, 모양도 본다
  const values: string[] = []
  const keys = new Set<string>()
  const walk = (x: unknown) => {
    if (typeof x === 'string') values.push(x)
    else if (Array.isArray(x)) x.forEach(walk)
    else if (typeof x === 'object' && x !== null) for (const [key, value] of Object.entries(x)) (keys.add(key), walk(value))
  }
  for (const { url, body } of server.sent) {
    for (const [key, value] of new URL(url).searchParams) (keys.add(key), values.push(value))
    if (body) walk(JSON.parse(body))
  }
  expect(values.filter((value) => known.has(value))).toEqual([])
  expect(server.sent.map(({ url, body }) => decodeURIComponent(url) + body).join('\n')).not.toMatch(/[가-힣◈]/)
  for (const row of server.items.values()) {
    expect(Object.keys(row).sort()).toEqual(['body', 'item', 'iv', 'kid', 'prev', 'updated_at', 'visit_date'])
    expect(row.item).toMatch(/^[0-9a-f]{64}$/)
    expect(Buffer.from(String(row.body), 'base64').toString()).not.toMatch(/고친|drafts|m41/)
  }
  expect([...keys].filter((key) => !/^\d{4}-\d{2}\/[1-4]$/.test(key)).sort()).toEqual(['body', 'item', 'iv', 'kid', 'limit', 'offset', 'on_conflict', 'columns', 'order', 'p_bit_mark', 'p_kid', 'p_wraps', 'prev', 'select', 'visit_date'].filter((key) => keys.has(key)).sort())
})

it('AC-20607.1: 결정 기록 · 프로젝트 규칙 · 표 목록에 적혀 있다', () => {
  expect(text('../docs/ADR.md')).toMatch(/^### ADR-111: .*\(2026-12-25/m)
  expect(text('../CLAUDE.md')).toMatch(/^- 예외 \(ADR-111\): .*`specs\/claim-share`/m)
  const tables = text('../docs/ARCHITECTURE.md')
  expect(tables).toMatch(/^\| `claim_share_heads` · `claim_share_items` \|.*20261225100000_claim_share\.sql/m)
})

it('AC-20602.1: 화면 쪽 차례(share/lane)는 풀거나 잠그는 셈을 부르지 않는다', () => {
  for (const file of ['lane', 'useClaimShare']) expect(text(`./components/claim/share/${file}.ts`)).not.toMatch(/precheck\/share|crypto\.subtle/)
})
