import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShareRow } from '@/types/claimShare'
import { putShareItems, putShareWraps, readShareHead, readShareItems, startShare } from './claimShare'

// 컴퓨터끼리 맞추기 서버 저장(specs/claim-share design.md 6절). 실제 Supabase에 붙지 않는다. 잠긴 글은 아무 뜻 없는 base64다

const KID = 'AAECAwQFBgcICQoLDA0ODw=='
const SEALED = { iv: 'AAECAwQFBgcICQoL', body: 'c2VhbGVkIGJ5dGVzIHNlYWxlZCBieXRlcw==' }
const WRAPS = { '2026-10/1': SEALED }
const rowOf = (n: number): ShareRow => ({ item: String(n).padStart(64, '0'), date: '2026-12-22', ...SEALED })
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
    expect(await startShare(sb, { kid: KID, wraps: WRAPS })).toEqual({ kid: KID, wraps: WRAPS })
    expect(sent[0].url.pathname).toBe('/rest/v1/rpc/claim_share_start')
    expect(sent[0].body).toEqual({ p_kid: KID, p_wraps: WRAPS })
    expect(await startShare(server(() => ({ status: 403, body: { code: '42501' } })).sb, { kid: KID, wraps: WRAPS })).toBeNull()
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
    expect(read.ok && read.rows[1000]).toEqual(rowOf(1000))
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

  it('AC-20602.1: 올리는 몸통은 정해 둔 다섯 칸뿐이고 500줄씩 나눈다. 다른 칸이 붙어 와도 보내지 않는다', async () => {
    const { sb, sent } = server(() => ({ status: 201 }))
    const rows = Array.from({ length: 501 }, (_, n) => ({ ...rowOf(n), memo: '새어 나가면 안 되는 글' }))
    expect(await putShareItems(sb, KID, rows)).toEqual(rows.map((row) => row.item))
    expect(sent.map((one) => (one.body as unknown[]).length)).toEqual([500, 1])
    expect(Object.keys((sent[0].body as object[])[0]).sort()).toEqual(['body', 'item', 'iv', 'kid', 'visit_date'])
    expect(sent[0].url.searchParams.get('on_conflict')).toBe('hospital_id,item')
    expect(JSON.stringify(sent)).not.toContain('새어')
  })

  it('AC-20605.2: 중간에 실패하면 올라간 줄의 번호만 돌려준다', async () => {
    let n = 0
    const { sb } = server(() => (n++ === 0 ? { status: 201 } : 'down'))
    const rows = Array.from({ length: 501 }, (_, i) => rowOf(i))
    expect(await putShareItems(sb, KID, rows)).toEqual(rows.slice(0, 500).map((row) => row.item))
    expect(await putShareItems(sb, KID, [])).toEqual([])
  })
})
