import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SharePush } from '@/types/claimShare'
import { putShareItems, putShareWraps, readShareHead, readShareItems, readShareRows, startShare } from './claimShare'

// 컴퓨터끼리 맞추기 서버 저장(specs/claim-share design.md 6절). 실제 Supabase에 붙지 않는다. 잠긴 글은 아무 뜻 없는 base64다

const KID = 'AAECAwQFBgcICQoLDA0ODw=='
const SEALED = { iv: 'AAECAwQFBgcICQoL', body: 'c2VhbGVkIGJ5dGVzIHNlYWxlZCBieXRlcw==' }
const WRAPS = { '2026-10/1': SEALED }
const MARK = 'f'.repeat(64)
const rowOf = (n: number): SharePush => ({ item: String(n).padStart(64, '0'), date: '2026-12-22', ...SEALED, prev: null })
const readOf = (n: number) => ({ item: rowOf(n).item, date: '2026-12-22', ...SEALED })
const dbRow = (n: number, at = '2026-12-25T01:00:00.123456+00:00') => ({ item: rowOf(n).item, visit_date: '2026-12-22', ...SEALED, updated_at: at })

type Sent = { method: string; url: URL; body: unknown; prefer: string | null }
/** 진짜 supabase-js가 보내는 요청을 본다 */
function server(answer: (sent: Sent) => { status?: number; body?: unknown } | 'down') {
  const sent: Sent[] = []
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const one = { method: init?.method ?? 'GET', url: new URL(String(input)), body: init?.body ? JSON.parse(String(init.body)) : undefined, prefer: headers.get('prefer') }
    sent.push(one)
    const reply = answer(one)
    if (reply === 'down') throw new TypeError('secret network detail')
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { 'content-type': 'application/json' } })
  })
  return { sb: createClient('https://example.test', 'anon-key', { global: { fetch }, auth: { persistSession: false } }) as SupabaseClient, sent }
}
afterEach(() => vi.restoreAllMocks())

describe('claimShare 저장', () => {
  it('AC-20605.1: 머리를 읽는다. 없으면 null, 표가 없거나 실패면 던지지 않고 실패로 답한다', async () => {
    const at = '2026-12-20T00:00:00+00:00'
    const some = server(() => ({ body: [{ kid: KID, wraps: WRAPS, updated_at: at }] }))
    expect(await readShareHead(some.sb)).toEqual({ ok: true, head: { kid: KID, wraps: WRAPS }, at: Date.parse(at) })
    expect(some.sent[0].url.searchParams.get('select')).toBe('kid,wraps,updated_at')
    expect(await readShareHead(server(() => ({ body: [] })).sb)).toEqual({ ok: true, head: null, at: null })
    for (const reply of [{ status: 404, body: { code: 'PGRST205', message: 'secret' } }, { status: 500, body: { message: 'secret' } }, 'down' as const]) expect(await readShareHead(server(() => reply).sb)).toEqual({ ok: false })
    expect(await readShareHead(server(() => ({ body: [{ kid: 'x', wraps: 3 }] })).sb)).toEqual({ ok: false })
  })

  it('AC-20606.3: 시작은 함수로만 부르고 남은 열쇠를 돌려준다', async () => {
    const { sb, sent } = server(() => ({ body: [{ kid: KID, wraps: WRAPS, updated_at: '2026-12-25T00:00:00Z' }] }))
    expect(await startShare(sb, { kid: KID, wraps: WRAPS }, MARK)).toEqual({ kid: KID, wraps: WRAPS })
    expect(sent[0].url.pathname).toBe('/rest/v1/rpc/claim_share_start')
    expect(sent[0].body).toEqual({ p_kid: KID, p_wraps: WRAPS, p_bit_mark: MARK })
    expect(await startShare(server(() => ({ status: 403, body: { code: '42501' } })).sb, { kid: KID, wraps: WRAPS }, MARK)).toBeNull()
  })

  it('AC-20601.5: 자리를 더할 때는 같은 열쇠 번호일 때만 고친다', async () => {
    const { sb, sent } = server(() => ({ status: 204 }))
    expect(await putShareWraps(sb, { kid: KID, wraps: WRAPS })).toBe(true)
    expect(sent[0].method).toBe('PATCH')
    expect(sent[0].url.searchParams.get('kid')).toBe(`eq.${KID}`)
    expect(sent[0].body).toEqual({ wraps: WRAPS })
    expect(await putShareWraps(server(() => 'down').sb, { kid: KID, wraps: WRAPS })).toBe(false)
  })

  it('AC-20602.1: 기간의 줄을 1,000줄씩 모두 읽고 모양이 틀린 줄은 뺀다. 가장 늦은 때를 함께 준다', async () => {
    const all = [...Array.from({ length: 1000 }, (_, n) => dbRow(n)), dbRow(1000, '2026-12-25T02:00:00.5+00:00'), { ...dbRow(1001), body: 3 }]
    const { sb, sent } = server(({ url }) => {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      return { body: all.slice(offset, offset + 1000) }
    })
    const read = await readShareItems(sb, { from: '2026-12-22', to: '2026-12-23' })
    expect(read.ok && read.rows.length).toBe(1001)
    expect(read.ok && read.rows[1000]).toEqual(readOf(1000))
    expect(read.ok && read.last).toBe('2026-12-25T02:00:00.5+00:00')
    expect(sent).toHaveLength(2)
    expect(sent[0].url.searchParams.getAll('visit_date')).toEqual(['gte.2026-12-22', 'lte.2026-12-23'])
    expect(sent[0].url.searchParams.get('updated_at')).toBeNull()
  })

  it('AC-20604.4: 마지막으로 본 때보다 5초 앞부터의 줄만 읽는다. 새 줄이 없으면 그때를 그대로 준다', async () => {
    const { sb, sent } = server(() => ({ body: [] }))
    const last = '2026-12-25T01:00:10.250+00:00'
    expect(await readShareItems(sb, { from: '2026-12-22', to: '2026-12-22' }, last)).toEqual({ ok: true, rows: [], last })
    expect(sent[0].url.searchParams.get('updated_at')).toBe('gte.2026-12-25T01:00:05.250Z')
    expect(await readShareItems(server(() => 'down').sb, { from: '2026-12-22', to: '2026-12-22' })).toEqual({ ok: false })
  })

  it('AC-20604.4: 겹쳐 읽기까지 끝난 뒤에는 본 때보다 뒤의 줄만 읽는다(같은 줄을 되풀이해 받지 않게). 시각은 받은 글자 그대로다', async () => {
    const { sb, sent } = server(() => ({ body: [] }))
    const last = '2026-12-25T01:00:10.250123+00:00'
    expect(await readShareItems(sb, { from: '2026-12-22', to: '2026-12-22' }, last, true)).toEqual({ ok: true, rows: [], last })
    expect(sent[0].url.searchParams.get('updated_at')).toBe(`gt.${last}`)
  })

  it('AC-20603.9: 못 올린 줄은 날짜와 상관없이 번호로 읽는다(비트에서 진료일이 바뀐 진료). 50개씩 나눈다', async () => {
    const { sb, sent } = server(() => ({ body: [dbRow(0)] }))
    const items = Array.from({ length: 51 }, (_, n) => rowOf(n).item)
    const read = await readShareRows(sb, items)
    expect(read).toEqual({ ok: true, rows: [readOf(0), readOf(0)] })
    expect(sent).toHaveLength(2)
    expect(sent[0].url.searchParams.get('item')).toBe(`in.(${items.slice(0, 50).join(',')})`)
    expect(sent[0].url.searchParams.get('visit_date')).toBeNull()
    expect(await readShareRows(server(() => 'down').sb, items)).toEqual({ ok: false })
  })

  /** 받은 줄의 번호를 돌려주는 서버. skip은 그새 다른 PC가 바꿔 받지 않은 줄 */
  const takes = (skip: string[] = []) => server(({ body }) => ({ status: 201, body: (body as { item: string }[]).filter(({ item }) => !skip.includes(item)).map(({ item }) => ({ item })) }))

  it('AC-20602.1: 올리는 몸통은 정해 둔 여섯 칸뿐이고 500줄씩 나눈다. 다른 칸이 붙어 와도 보내지 않는다', async () => {
    const { sb, sent } = takes()
    const rows = Array.from({ length: 501 }, (_, n) => ({ ...rowOf(n), memo: '새어 나가면 안 되는 글' }))
    expect(await putShareItems(sb, KID, rows)).toEqual({ ok: true, items: rows.map((row) => row.item) })
    expect(sent.map((one) => (one.body as unknown[]).length)).toEqual([500, 1])
    expect(Object.keys((sent[0].body as object[])[0]).sort()).toEqual(['body', 'item', 'iv', 'kid', 'prev', 'visit_date'])
    expect(sent[0].url.searchParams.get('on_conflict')).toBe('hospital_id,item')
    expect(sent[0].url.searchParams.get('select')).toBe('item')
    expect(JSON.stringify(sent)).not.toContain('새어')
  })

  it('AC-20605.2: 중간에 실패하면 올라간 줄의 번호만 돌려준다', async () => {
    let n = 0
    const { sb } = server(({ body }) => (n++ === 0 ? { status: 201, body: (body as { item: string }[]).map(({ item }) => ({ item })) } : 'down'))
    const rows = Array.from({ length: 501 }, (_, i) => rowOf(i))
    expect(await putShareItems(sb, KID, rows)).toEqual({ ok: false, items: rows.slice(0, 500).map((row) => row.item) })
    expect(await putShareItems(sb, KID, [])).toEqual({ ok: true, items: [] })
  })

  it('AC-20603.9: 그새 다른 PC가 바꾼 줄은 올라가지 않은 것으로 돌려준다', async () => {
    expect(await putShareItems(takes([rowOf(1).item]).sb, KID, [rowOf(0), rowOf(1), rowOf(2)])).toEqual({ ok: true, items: [rowOf(0).item, rowOf(2).item] })
  })
})
