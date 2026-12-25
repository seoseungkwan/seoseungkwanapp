import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { expect, it, vi } from 'vitest'
import { contactShare } from '@/components/patients/share/lane'
import type { PatientsWorkerHandle } from '@/components/patients/usePatientsWorker'
import { putMarkRows, putMarkWraps, readMarkHead, readMarkItems, startMarkShare } from '@/lib/storage/contactShare'
import type { ContactStoreData, PatientsScreenMessage, PatientsWorkerMessage } from '@/types/patients'
import { createHandler } from '@/workers/patients/handler'

// 연락 표시 맞추기가 밖으로 내보내는 것(specs/account-share REQ-20901 · REQ-20902, ADR-113).
// 진짜 환자 Worker 일(createHandler) → 진짜 차례(share/lane) → 진짜 supabase-js(가짜 fetch)를 이어 두 컴퓨터를 돌리고, 나간 요청을 모두 본다. 환자 자료는 모두 지어낸 것이다

const text = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf-8')
const NOW = Date.parse('2026-11-03T09:00:00+09:00')
const TODAY = '2026-11-03'
const MARK = 'f'.repeat(64)
/** 종류마다 하나: F/U 연락함 · 리비짓에 넣음 */
const KEYS = ['f|V0001|900101|2026-11-04', 'r|cartilage|900102|2026-11-05']
/** 저마다 도우미에 이미 있던 옛 표시(예약 보냄 · 장기 미방문 연락함) */
const OLD = { 's|900103|202611041030': '2026-11-02', 'l|900104|2026-07-01': '2026-10-30' }
const SEEDS = [0, 1, 2, 3].flatMap((week) => Array.from({ length: 30 }, (_, n) => ({ v: `SEED${week}-${n}`, p: `CHART${n * 4 + week}`, d: `2026-09-${String(week * 7 + 1 + (n % 7)).padStart(2, '0')}`, m: '지난 가짜 메모' })))

function fakeServer() {
  const sent: { url: string; body: string }[] = []
  let head: Record<string, unknown> | null = null
  const items = new Map<string, Record<string, unknown>>()
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const body = String(init?.body ?? '')
    sent.push({ url: url.toString(), body })
    const reply = (rows: unknown) => new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })
    const at = new Date(NOW).toISOString()
    if (url.pathname.endsWith('/rpc/contact_share_start')) {
      const { p_kid, p_wraps, p_bit_mark } = JSON.parse(body)
      expect(p_bit_mark).toBe(MARK)
      head ??= { kid: p_kid, wraps: p_wraps, updated_at: at }
      return reply([head])
    }
    if (url.pathname.endsWith('/contact_share_heads')) return reply(head ? [head] : [])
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

/** 컴퓨터 하나: 도우미 파일은 저마다, 비트와 서버는 같다. passed = 화면(UI)을 지난 맞추기 메시지 */
async function computer(sb: ReturnType<typeof fakeServer>['sb'], marks: Record<string, string> = {}) {
  const disk = { contact: { v: 1, marks, recall: { from: null, readThrough: null, records: [] } } as ContactStoreData }
  const listeners = new Set<(event: Event) => void>()
  const passed: (PatientsScreenMessage | PatientsWorkerMessage)[] = []
  const handler = createHandler({
    post(message) {
      const data = message as PatientsWorkerMessage
      if (data.type.startsWith('share-')) passed.push(data)
      queueMicrotask(() => listeners.forEach((fn) => fn({ data } as unknown as Event)))
    },
  })
  handler.setPort({
    postMessage(message) {
      const { ticket, payload } = message as { ticket: number; payload: string }
      Object.assign(disk, JSON.parse(payload))
      queueMicrotask(() => handler.onPort({ type: 'sent', ticket, ok: true }))
    },
  })
  const worker: PatientsWorkerHandle = {
    postMessage(message) {
      if ((message as PatientsScreenMessage).type.startsWith('share-')) passed.push(message as PatientsScreenMessage)
      handler.onScreen(message)
    },
    addEventListener: (type, fn) => void (type === 'message' && listeners.add(fn)),
    removeEventListener: (_type, fn) => void listeners.delete(fn),
  }
  let n = 0
  function deliver(value: unknown) {
    const id = `req-${++n}`
    const data = JSON.stringify(value)
    handler.onPort({ type: 'chunk', id, seq: 0, data })
    handler.onPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(data), sha256: createHash('sha256').update(data).digest('hex') })
    return id
  }
  const share = contactShare(worker, {
    db: {
      readHead: () => readMarkHead(sb),
      start: (head, mark) => startMarkShare(sb, head, mark),
      putWraps: (head) => putMarkWraps(sb, head),
      readItems: (range, since, settled) => readMarkItems(sb, range, since, settled),
      putItems: (kid, rows) => putMarkRows(sb, kid, rows),
    },
    memos: async ({ from, to }) => deliver({ version: 1, period: { from, to }, truncated: false, invalidRows: 0, rows: SEEDS }),
    mark: async () => MARK,
    now: () => NOW,
  })
  share.listen()
  handler.onScreen({ type: 'plan', today: TODAY })
  const loaded = new Promise<void>((resolve) => listeners.add((event) => void ((event as MessageEvent<PatientsWorkerMessage>).data.type === 'stored' && resolve())))
  handler.onScreen({ type: 'stored', id: deliver({ contact: disk.contact }) })
  await loaded
  return { disk, share, passed, mark: (key: string, on: boolean) => handler.onScreen({ type: 'mark', key, on, today: TODAY }) }
}

it('AC-20901.1 · AC-20902.1 · AC-20902.2: 두 컴퓨터를 끝까지 이어 돌리면 같은 표시를 보고, 밖으로도 화면으로도 알아볼 수 있는 것이 지나지 않는다', { timeout: 60_000 }, async () => {
  const server = fakeServer()
  const [a, b] = [await computer(server.sb), await computer(server.sb, OLD)]
  a.share.open()
  for (const key of KEYS) a.mark(key, true)
  await vi.waitFor(() => expect(server.items.size).toBe(2), { timeout: 30_000 })
  b.share.open()
  const all = { ...OLD, [KEYS[0]]: TODAY, [KEYS[1]]: TODAY }
  await vi.waitFor(() => expect(b.disk.contact.marks).toEqual(all), { timeout: 30_000 })
  await vi.waitFor(() => expect(server.items.size).toBe(4), { timeout: 30_000 })
  a.share.poll()
  await vi.waitFor(() => expect(a.disk.contact.marks).toEqual(all), { timeout: 30_000 })
  a.mark(KEYS[0], false)
  // 푼 것도 줄로 간다. 1초쯤 모아 올라간 뒤 B가 본다
  await vi.waitFor(() => (b.share.poll(), expect(b.disk.contact.marks[KEYS[0]]).toBeUndefined()), { timeout: 30_000, interval: 300 })
  expect([a.share.failed(), b.share.failed()]).toEqual([false, false])

  const charts = [...Object.keys(OLD), ...KEYS].flatMap((key) => [key, ...key.split('|').slice(1)]).filter((part) => !/^\d{4}-\d{2}-\d{2}$/.test(part))
  const known = new Set([...charts, 'cartilage', ...SEEDS.flatMap((row) => [row.v, row.p])])
  const values: string[] = []
  const names = new Set<string>()
  const walk = (x: unknown) => {
    if (typeof x === 'string') values.push(x)
    else if (Array.isArray(x)) x.forEach(walk)
    else if (typeof x === 'object' && x !== null) for (const [key, value] of Object.entries(x)) (names.add(key), walk(value))
  }
  for (const { url, body } of server.sent) {
    for (const [key, value] of new URL(url).searchParams) (names.add(key), values.push(value))
    if (body) walk(JSON.parse(body))
  }
  const slots = [...names].filter((name) => /^\d{4}-\d{2}\/[1-4]$/.test(name))
  expect([...names].filter((name) => !slots.includes(name)).sort()).toEqual(['body', 'columns', 'item', 'iv', 'kid', 'limit', 'marked_on', 'offset', 'on_conflict', 'order', 'p_bit_mark', 'p_kid', 'p_wraps', 'prev', 'select', 'updated_at'].filter((name) => names.has(name)))
  walk([a.passed, b.passed])
  expect(values.filter((value) => known.has(value) || value.includes('|'))).toEqual([])
  expect(server.sent.map(({ url, body }) => decodeURIComponent(url) + body).join('\n')).not.toMatch(/[가-힣]/)
})

it('AC-20902.2: 화면 쪽 차례는 열쇠도 푸는 코드도 쓰지 않는다', () => {
  const dir = fileURLToPath(new URL('./components/patients/share/', import.meta.url))
  for (const name of readdirSync(dir).filter((file) => !file.includes('.test.'))) expect(text(`./components/patients/share/${name}`), name).not.toMatch(/precheck\/share|@\/workers|crypto\.subtle|localStorage|indexedDB/)
})

it('AC-20905.1: ADR-113과 이 예외 · 표 이름이 문서에 적혀 있다', () => {
  expect(text('../docs/ADR.md')).toContain('### ADR-113:')
  for (const path of ['../docs/ADR.md', '../CLAUDE.md', '../docs/ARCHITECTURE.md']) {
    expect(text(path), path).toContain('ADR-113')
    expect(text(path), path).toContain('contact_share_items')
  }
})
