import type { SupabaseClient } from '@supabase/supabase-js'
import { isCommit, isNonce, isPublicKey } from '@/lib/phoneMemo/crypto'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { PhoneSealed, PhoneSide } from '@/types/phoneMemo'
import { isLinkId, PhoneLinkError } from './errors'

// 폰 짝 · 잠긴 글 서버 말(specs/phone-memo design.md 7절, SQL 20261223100000_phone_memo.sql). 브라우저 → Supabase RPC · RLS.
// 보내는 것은 공개 열쇠 · PC 잠금 값 · PC 한 번 값 · 짝 id · 쪽 · base64 IV · base64 잠긴 글 · 폰 이름 · 글 번호뿐이다(AC-19114.3). 보내기 전에 모양을 보고, 틀리면 부르지 않는다.
// 받은 답도 모양을 보고 하나라도 틀리면 E-PHONE-LINK다(지어내지 않는다). 오류에는 번호만 싣는다: 서버 글 · cause 없음(AC-19114.4)

export type LinkState = 'wait' | 'meet' | 'on' | 'off'
/** phone_links 한 줄에서 화면이 쓰는 칸. pcKey · pcNonce는 PC가 드러내기 전(wait · meet)에는 null(design.md 2-2) */
export type LinkRow = { state: LinkState; pcKey: string | null; pcNonce: string | null; phoneKey: string | null; signKey: string | null; label: string | null; pairedAt: string | null; pcSeen: string | null; phoneSeen: string | null }
/** PC가 연 기다리는 짝: id와 PC 잠금 값(PC 열쇠는 아직 없다) */
export type Waiting = { id: string; pcCommit: string }
export type PolledMsg = { id: number; iv: string; body: string }
export type PollReply = { state: LinkState; otherSeen: string | null; msgs: PolledMsg[] }

/** 폰이 PC 짝을 찾는 때(phone_link_join의 10분과 같다) */
export const WAIT_MS = 10 * 60_000
/** 잠긴 글 길이 한도(phone_msgs.body 제약과 같다) */
export const MAX_BODY = 2_000_000
/** 한 번 묻기에 오는 글 수 한도(phone_poll과 같다) */
export const MAX_MSGS = 50
const LABEL_MAX = 20

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const STATES: readonly LinkState[] = ['wait', 'meet', 'on', 'off']
const isState = (x: unknown): x is LinkState => STATES.includes(x as LinkState)
const IV = /^[A-Za-z0-9+/]{16}$/
const BODY = /^[A-Za-z0-9+/]+={0,2}$/
const isIv = (x: unknown): x is string => typeof x === 'string' && IV.test(x)
const isBody = (x: unknown): x is string => typeof x === 'string' && x.length >= 4 && x.length <= MAX_BODY && x.length % 4 === 0 && BODY.test(x)
const isSide = (x: unknown): x is PhoneSide => x === 'pc' || x === 'phone'
// 이름: 1~20자, 제어 글자 없음(DB 제약 [[:cntrl:]]과 같다)
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/
const isLabel = (x: unknown): x is string => typeof x === 'string' && [...x].length >= 1 && [...x].length <= LABEL_MAX && !CONTROL.test(x)
const isTime = (x: unknown): x is string => typeof x === 'string' && x.length <= 40 && !Number.isNaN(Date.parse(x))
const isKeyOrNull = (x: unknown): x is string | null => x === null || (typeof x === 'string' && isPublicKey(x))
const isNonceOrNull = (x: unknown): x is string | null => x === null || (typeof x === 'string' && isNonce(x))
const isTimeOrNull = (x: unknown): x is string | null => x === null || isTime(x)
const isMsgId = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0

const bad = () => new PhoneLinkError('E-PHONE-LINK')
/** 모양이 틀리면 부르지 않는다 */
function need(ok: boolean): void {
  if (!ok) throw bad()
}

function readRow(x: unknown): LinkRow {
  need(isObj(x))
  const row = x as Obj
  need(isState(row.state) && isKeyOrNull(row.pc_key) && isNonceOrNull(row.pc_nonce) && isKeyOrNull(row.phone_key) && isKeyOrNull(row.sign_key) && (row.phone_label === null || isLabel(row.phone_label)))
  need(isTimeOrNull(row.paired_at) && isTimeOrNull(row.pc_seen) && isTimeOrNull(row.phone_seen))
  return {
    state: row.state as LinkState,
    pcKey: row.pc_key as string | null,
    pcNonce: row.pc_nonce as string | null,
    phoneKey: row.phone_key as string | null,
    signKey: row.sign_key as string | null,
    label: row.phone_label as string | null,
    pairedAt: row.paired_at as string | null,
    pcSeen: row.pc_seen as string | null,
    phoneSeen: row.phone_seen as string | null,
  }
}

function readMsg(x: unknown): PolledMsg {
  need(isObj(x))
  const msg = x as Obj
  need(isMsgId(msg.id) && isIv(msg.iv) && isBody(msg.body))
  return { id: msg.id as number, iv: msg.iv as string, body: msg.body as string }
}

function readPoll(x: unknown): PollReply {
  need(isObj(x))
  const reply = x as Obj
  need(isState(reply.state) && isTimeOrNull(reply.other_seen) && Array.isArray(reply.msgs) && reply.msgs.length <= MAX_MSGS)
  return { state: reply.state as LinkState, otherSeen: reply.other_seen as string | null, msgs: (reply.msgs as unknown[]).map(readMsg) }
}

type Reply = { data: unknown; error: unknown }

export function createPhoneServer(client: () => SupabaseClient = supabaseBrowser, now: () => number = Date.now) {
  /** 부르고 data를 준다. 끊김 · 서버 오류는 번호만 */
  async function ask(run: (sb: SupabaseClient) => PromiseLike<unknown>): Promise<unknown> {
    let reply: Reply
    try {
      reply = (await run(client())) as Reply
    } catch {
      throw bad()
    }
    if (!reply || reply.error) throw bad()
    return reply.data
  }
  const rpc = (name: string, args: Record<string, string | number>) => ask((sb) => sb.rpc(name, args))
  async function yesNo(name: string, args: Record<string, string>): Promise<boolean> {
    const data = await rpc(name, args)
    need(typeof data === 'boolean')
    return data as boolean
  }

  return {
    /** PC [폰 연결하기]: PC 잠금 값(pcCommit, 44자)만 넣고 새 기다리는 짝 id를 받는다(AC-19101.5). PC 열쇠는 보내지 않는다 */
    async open(commit: string): Promise<string> {
      need(typeof commit === 'string' && isCommit(commit))
      const id = await rpc('phone_link_open', { p_commit: commit })
      need(isLinkId(id))
      return id as string
    },
    /** 폰 [이 폰 연결]: 그 병원의 10분 안 기다리는 짝 가운데 가장 새 것. 없으면 null(화면은 E-PHONE-NO-PC, AC-19104.4) */
    async findWaiting(): Promise<Waiting | null> {
      const since = new Date(now() - WAIT_MS).toISOString()
      const data = await ask((sb) => sb.from('phone_links').select('id, pc_commit').eq('state', 'wait').gt('created_at', since).order('created_at', { ascending: false }).limit(1))
      need(Array.isArray(data))
      const rows = data as unknown[]
      if (rows.length === 0) return null
      const row = rows[0]
      need(isObj(row) && isLinkId(row.id) && typeof row.pc_commit === 'string' && isCommit(row.pc_commit))
      return { id: (row as Obj).id as string, pcCommit: (row as Obj).pc_commit as string }
    },
    /** 폰 열쇠 · 서명 열쇠 · 이름 넣기(AC-19101.6). 10분 지남 · wait 아님 · 다른 병원이면 거짓 */
    async join(id: string, phoneKey: string, signKey: string, label: string): Promise<boolean> {
      need(isLinkId(id) && isPublicKey(phoneKey) && isPublicKey(signKey) && isLabel(label))
      return yesNo('phone_link_join', { p_id: id, p_phone_key: phoneKey, p_sign_key: signKey, p_label: label })
    },
    /**
     * PC: 폰이 열쇠를 넣은(meet) 뒤 PC 열쇠 · 한 번 값을 드러낸다(AC-19101.11). 서버가 연 때의 잠금 값과 맞춰 보고,
     * meet 아님 · 이미 드러냄 · 잠금 값이 다름 · 다른 병원이면 거짓(아무것도 바뀌지 않음)
     */
    async reveal(id: string, pcKey: string, pcNonce: string): Promise<boolean> {
      need(isLinkId(id) && typeof pcKey === 'string' && isPublicKey(pcKey) && typeof pcNonce === 'string' && isNonce(pcNonce))
      return yesNo('phone_link_reveal', { p_id: id, p_pc_key: pcKey, p_pc_nonce: pcNonce })
    },
    /** 그 짝 줄(그 병원 원장만 읽힘). 없으면 null */
    async readLink(id: string): Promise<LinkRow | null> {
      need(isLinkId(id))
      const data = await ask((sb) => sb.from('phone_links').select('state, pc_key, pc_nonce, phone_key, sign_key, phone_label, paired_at, pc_seen, phone_seen').eq('id', id).maybeSingle())
      return data === null ? null : readRow(data)
    },
    /** 도우미 창 [연결] 뒤 짝 켜기(AC-19101.7) */
    async on(id: string): Promise<boolean> {
      need(isLinkId(id))
      return yesNo('phone_link_on', { p_id: id })
    },
    /** 짝 끊기(AC-19101.8). 없는 짝은 거짓 */
    async off(id: string): Promise<boolean> {
      need(isLinkId(id))
      return yesNo('phone_link_off', { p_id: id })
    },
    /** 잠긴 글 넣기(AC-19101.9) → 줄 번호. 너무 길면 E-PHONE-TOO-BIG(부르지 않음) */
    async send(link: string, side: PhoneSide, sealed: PhoneSealed): Promise<number> {
      if (typeof sealed?.body === 'string' && sealed.body.length > MAX_BODY) throw new PhoneLinkError('E-PHONE-TOO-BIG')
      need(isLinkId(link) && isSide(side) && isIv(sealed?.iv) && isBody(sealed?.body))
      const data = await rpc('phone_msg_send', { p_link: link, p_side: side, p_iv: sealed.iv, p_body: sealed.body })
      const id = typeof data === 'string' && /^[1-9][0-9]{0,15}$/.test(data) ? Number(data) : data
      need(isMsgId(id))
      return id as number
    },
    /** 묻기(AC-19101.10): 내 쪽 마지막 연락을 적고 상태 · 상대 마지막 연락 · 상대가 넣은 after 뒤 글 */
    async poll(link: string, side: PhoneSide, after: number): Promise<PollReply> {
      need(isLinkId(link) && isSide(side) && Number.isSafeInteger(after) && after >= 0)
      return readPoll(await rpc('phone_poll', { p_link: link, p_side: side, p_after: after }))
    },
  }
}
export type PhoneServer = ReturnType<typeof createPhoneServer>
