import type { SupabaseClient } from '@supabase/supabase-js'
import { isYmd } from '@/lib/analytics/dates'
import { isSealedText, readHead } from '@/lib/precheck/share/keys'
import type { ShareHead, SharePush, ShareRow } from '@/types/claimShare'
import type { DateRange } from '@/types/dates'

// 컴퓨터끼리 고친 청구메모 · 완료 표시 맞추기의 서버 읽기 · 쓰기(specs/claim-share design.md 6절, ADR-111). 브라우저 → Supabase, 권한은 RLS가 막는다.
// 잠긴 글과 알아볼 수 없는 번호만 지난다: 여기서는 풀지 못한다(열쇠는 Worker에만 있다). 보내는 몸통은 정해 둔 칸을 골라 새로 만든다.
// 곁일이라 던지지 않는다: 못 읽으면 { ok: false }, 못 올리면 올라간 것만. Supabase 문구는 옮기지 않는다.
// 읽기는 라이브러리가 몇 초씩 기다렸다 다시 묻지 않게 한다(retry(false)): 점검을 붙잡지 않고, 다음 맞추기가 다시 읽는다

/** 맞추기의 표 · 함수와 날짜 칸. 연락 표시(contactShare.ts)는 모양이 같은 다른 표를 쓴다. 이름은 부르는 자리에 글자로 둔다(체험판 시험이 앱이 부르는 이름을 글자로 모은다) */
export type ShareTables = {
  heads(sb: ShareClient): ReturnType<ShareClient['from']>
  items(sb: ShareClient): ReturnType<ShareClient['from']>
  start(sb: ShareClient, args: Record<string, unknown>): ReturnType<ShareClient['rpc']>
  day: string
}
const CLAIM: ShareTables = {
  heads: (sb) => sb.from('claim_share_heads'),
  items: (sb) => sb.from('claim_share_items'),
  start: (sb, args) => sb.rpc('claim_share_start', args),
  day: 'visit_date',
}
const HEAD_COLUMNS = 'kid,wraps,updated_at'
const columnsOf = ({ day }: ShareTables) => `item,${day},iv,body,updated_at`
/** Supabase 한 번 답의 줄 한도 */
const PAGE = 1000
const PUT = 500
/** 서버 시각은 문장이 시작한 때라, 늦게 끝난 저장을 놓치지 않게 이만큼 겹쳐 읽는다 */
const OVERLAP_MS = 5000

export type ShareClient = Pick<SupabaseClient, 'from' | 'rpc'>
type Reply = { data: unknown; error: unknown }
type Rec = Record<string, unknown>
const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)

async function ask(run: () => PromiseLike<Reply>): Promise<{ data: unknown } | null> {
  try {
    const { data, error } = await run()
    return error ? null : { data }
  } catch {
    return null
  }
}

/** 병원 열쇠 머리. at = 마지막으로 고친 때(ms) */
export type HeadRead = { ok: true; head: ShareHead | null; at: number | null } | { ok: false }
export async function readShareHead(sb: ShareClient, t = CLAIM): Promise<HeadRead> {
  const reply = await ask(() => t.heads(sb).select(HEAD_COLUMNS).limit(1).retry(false))
  if (!reply || !Array.isArray(reply.data)) return { ok: false }
  const row = (reply.data as unknown[])[0]
  if (row === undefined) return { ok: true, head: null, at: null }
  const head = readHead(row)
  const at = isRecord(row) && typeof row.updated_at === 'string' ? Date.parse(row.updated_at) : NaN
  return head && !Number.isNaN(at) ? { ok: true, head, at } : { ok: false }
}

/** 맞추기 시작(AC-20601.3): 다른 PC가 먼저 만들었으면 그 열쇠가 온다. mark = 이 PC 비트의 표시(병원에 묶인 비트가 아니면 서버가 거절한다) */
export async function startShare(sb: ShareClient, head: ShareHead, mark: string, t = CLAIM): Promise<ShareHead | null> {
  const reply = await ask(() => t.start(sb, { p_kid: head.kid, p_wraps: head.wraps, p_bit_mark: mark }))
  return reply && Array.isArray(reply.data) ? readHead(reply.data[0]) : null
}

/** 자리 더하기(AC-20601.5). 그새 열쇠가 바뀌었으면 고치지 않는다 */
export async function putShareWraps(sb: ShareClient, head: ShareHead, t = CLAIM): Promise<boolean> {
  return (await ask(() => t.heads(sb).update({ wraps: head.wraps }).eq('kid', head.kid))) !== null
}

export type ItemsRead = { ok: true; rows: ShareRow[]; /** 받은 줄 가운데 가장 늦은 서버 시각. 다음에 이때부터 읽는다 */ last: string | null } | { ok: false }

/** DB 줄 → 잠긴 줄. 모양이 틀리면 null */
function rowOf(row: unknown, t: ShareTables): ShareRow | null {
  const date = isRecord(row) ? row[t.day] : undefined
  return isRecord(row) && typeof row.item === 'string' && typeof date === 'string' && isYmd(date) && isSealedText(row) ? { item: row.item, date, iv: row.iv, body: row.body } : null
}

/** 기간의 잠긴 줄. since가 있으면 그 뒤에 바뀐 줄만 읽는다(5초 겹쳐서, settled면 겹쳐 읽기까지 끝났으니 그 뒤만). 모양이 틀린 줄은 뺀다 */
export async function readShareItems(sb: ShareClient, range: DateRange, since: string | null = null, settled = false, t = CLAIM): Promise<ItemsRead> {
  const rows: ShareRow[] = []
  let last = since
  for (let from = 0; ; from += PAGE) {
    const reply = await ask(() => {
      const query = t.items(sb).select(columnsOf(t)).gte(t.day, range.from).lte(t.day, range.to)
      const fresh = since === null ? query : settled ? query.gt('updated_at', since) : query.gte('updated_at', new Date(Date.parse(since) - OVERLAP_MS).toISOString())
      return fresh.order('item', { ascending: true }).range(from, from + PAGE - 1).retry(false)
    })
    if (!reply || !Array.isArray(reply.data)) return { ok: false }
    for (const row of reply.data as unknown[]) {
      const sealed = rowOf(row, t)
      if (!sealed) continue
      rows.push(sealed)
      const at = (row as Rec).updated_at
      if (typeof at === 'string' && !Number.isNaN(Date.parse(at)) && (last === null || Date.parse(at) > Date.parse(last))) last = at
    }
    if (reply.data.length < PAGE) return { ok: true, rows, last }
  }
}

/** 번호로 읽을 때 한 번에 묻는 줄 수(주소 길이) */
const ASK = 50
/** 번호로 읽는 잠긴 줄. 못 올린 줄이 그 기간에 없을 때(비트에서 진료일이 바뀌어 서버 줄은 옛 날짜다) 쓴다(AC-20603.9) */
export async function readShareRows(sb: ShareClient, items: readonly string[], t = CLAIM): Promise<{ ok: true; rows: ShareRow[] } | { ok: false }> {
  const rows: ShareRow[] = []
  for (let from = 0; from < items.length; from += ASK) {
    const reply = await ask(() => t.items(sb).select(columnsOf(t)).in('item', items.slice(from, from + ASK)).retry(false))
    if (!reply || !Array.isArray(reply.data)) return { ok: false }
    rows.push(...(reply.data as unknown[]).flatMap((row) => rowOf(row, t) ?? []))
  }
  return { ok: true, rows }
}

/** ok = 서버가 답했다(거짓이면 끊김 · 거절). items = 올라간 줄의 번호 */
export type ItemsPut = { ok: boolean; items: string[] }
/** 잠긴 줄 올리기. 그새 다른 PC가 바꾼 줄(prev가 지금 줄이 아님)은 서버가 그대로 두고 답에서 뺀다(AC-20603.9). 중간에 끊기면 앞의 것만이고 나머지는 다음에 다시 올린다 */
export async function putShareItems(sb: ShareClient, kid: string, rows: readonly SharePush[], t = CLAIM): Promise<ItemsPut> {
  const items: string[] = []
  for (let from = 0; from < rows.length; from += PUT) {
    const part = rows.slice(from, from + PUT).map(({ item, date, iv, body, prev }) => ({ kid, item, [t.day]: date, iv, body, prev }))
    const reply = await ask(() => t.items(sb).upsert(part, { onConflict: 'hospital_id,item' }).select('item'))
    if (!reply || !Array.isArray(reply.data)) return { ok: false, items }
    for (const row of reply.data as unknown[]) if (isRecord(row) && typeof row.item === 'string') items.push(row.item)
  }
  return { ok: true, items }
}
