import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import type { SharePush } from '@/types/claimShare'
import { putMarkRows, putMarkWraps, readMarkHead, readMarkItems, startMarkShare } from './contactShare'

// 연락 표시 맞추기의 서버 읽기 · 쓰기(specs/account-share design.md 6절). 실제 Supabase에 붙지 않는다. 잠긴 글은 아무 뜻 없는 base64다.
// 나누기 · 실패 · 겹쳐 읽기는 claimShare와 같은 코드라 claimShare.test.ts가 본다. 여기서는 다른 표로 가는 것만 본다

const KID = 'AAECAwQFBgcICQoLDA0ODw=='
const SEALED = { iv: 'AAECAwQFBgcICQoL', body: 'c2VhbGVkIGJ5dGVzIHNlYWxlZCBieXRlcw==' }
const WRAPS = { '2026-10/1': SEALED }
const ROW: SharePush = { item: 'a'.repeat(64), date: '2026-12-22', ...SEALED, prev: null }

function server(body: unknown) {
  const sent: { method: string; url: URL; body: unknown }[] = []
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ method: init?.method ?? 'GET', url: new URL(String(input)), body: init?.body ? JSON.parse(String(init.body)) : undefined })
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return { sb: createClient('https://example.test', 'anon-key', { global: { fetch: fetch as typeof globalThis.fetch }, auth: { persistSession: false } }) as SupabaseClient, sent }
}

it('AC-20902.1: 연락 표시는 저마다의 표 · 함수로만 가고, 올리는 몸통은 정해 둔 여섯 칸뿐이다', async () => {
  const head = server([{ kid: KID, wraps: WRAPS, updated_at: '2026-12-20T00:00:00+00:00' }])
  expect(await readMarkHead(head.sb)).toMatchObject({ ok: true, head: { kid: KID, wraps: WRAPS } })
  expect(await startMarkShare(head.sb, { kid: KID, wraps: WRAPS }, 'f'.repeat(64))).toEqual({ kid: KID, wraps: WRAPS })
  await putMarkWraps(head.sb, { kid: KID, wraps: WRAPS })
  expect(head.sent.map(({ url }) => url.pathname)).toEqual(['/rest/v1/contact_share_heads', '/rest/v1/rpc/contact_share_start', '/rest/v1/contact_share_heads'])

  const items = server([{ item: ROW.item, marked_on: ROW.date, ...SEALED, updated_at: '2026-12-25T01:00:00+00:00' }])
  expect(await readMarkItems(items.sb, { from: '2026-08-27', to: '2026-12-26' })).toEqual({ ok: true, rows: [{ item: ROW.item, date: ROW.date, ...SEALED }], last: '2026-12-25T01:00:00+00:00' })
  expect(items.sent[0].url.pathname).toBe('/rest/v1/contact_share_items')
  expect(items.sent[0].url.searchParams.getAll('marked_on')).toEqual(['gte.2026-08-27', 'lte.2026-12-26'])
  expect(items.sent[0].url.searchParams.get('select')).toBe('item,marked_on,iv,body,updated_at')

  const put = server([{ item: ROW.item }])
  expect(await putMarkRows(put.sb, KID, [{ ...ROW, key: 'f|V0001|900101|2026-12-24' } as SharePush])).toEqual({ ok: true, items: [ROW.item] })
  expect(put.sent[0].body).toEqual([{ kid: KID, item: ROW.item, marked_on: ROW.date, ...SEALED, prev: null }])
})
