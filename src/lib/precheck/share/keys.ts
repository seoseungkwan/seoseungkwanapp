import { isYmd } from '@/lib/analytics/dates'
import { fromB64, toB64 } from '@/lib/phoneMemo/crypto'
import type { ShareHead, ShareSealed, ShareWraps } from '@/types/claimShare'

// 병원 PC끼리만 아는 열쇠(specs/claim-share design.md 2절) [환자 자료 구역].
// 같은 비트를 읽는 PC는 같은 지난 청구메모 줄(내원번호 · 차트번호 · 내원일)을 받는다. 그 줄로 만든 자리 열쇠로 무작위 병원 열쇠를 잠가 서버에 둔다:
// 비트를 읽지 못하는 서버 · 화면(UI) 코드는 풀지 못하고, 사람이 짝을 짓거나 번호를 치지 않는다. 모두 이 PC 안의 WebCrypto다(네트워크 아님)

const HEAD = 'ssk-claim-share-v1'
/** 이보다 적은 주는 짐작할 수 있어 열쇠로 쓰지 않는다(AC-20601.2) */
const MIN_ROWS = 30
const WEEKS = 4
/** 서버에 두는 자리 수(DB 한도와 함께 본다). 넘으면 옛 달부터 뺀다 */
const MAX_SLOTS = 24

const SLOT = /^\d{4}-(?:0[1-9]|1[0-2])\/[1-4]$/
const KID = /^[A-Za-z0-9+/]{22}==$/

type Rec = Record<string, unknown>
const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
export const isSealedText = <T>(x: T): x is T & ShareSealed => isRecord(x) && typeof x.iv === 'string' && typeof x.body === 'string' && x.body !== '' && fromB64(x.iv)?.length === 12 && fromB64(x.body) !== null

const enc = new TextEncoder()
export const bufferOf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size))

// ── AES-GCM ──

export async function lock(key: CryptoKey, aad: string, bytes: Uint8Array): Promise<ShareSealed> {
  const iv = random(12)
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, bufferOf(bytes))
  return { iv: toB64(iv), body: toB64(new Uint8Array(body)) }
}
/** 틀린 열쇠 · 자리 · 고친 글이면 null이다. 까닭도 글도 싣지 않는다(AC-20602.2) */
export async function unlock(key: CryptoKey, aad: string, sealed: ShareSealed): Promise<Uint8Array | null> {
  const iv = fromB64(sealed.iv)
  const body = fromB64(sealed.body)
  if (!iv || !body) return null
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bufferOf(iv), additionalData: enc.encode(aad) }, key, bufferOf(body)))
  } catch {
    return null
  }
}

// ── 자리 열쇠 ──

/** 지난 청구메모 줄에서 열쇠에 쓰는 것. 메모 글은 쓰지 않는다: 나중에 고친 메모 하나로 열쇠가 달라지지 않게 */
export type SeedRow = { visit: string; chart: string; date: string }

/** 풀린 claim.memos 답 → 줄. 잘렸거나 모양이 틀린 답이면 null이다. 못 읽은 줄(너무 긴 메모 등)은 뺀다: 같은 비트면 같은 줄이 빠지고, 달라져도 그 주만 안 맞아 다른 주로 연다 */
export function readSeedRows(raw: unknown): SeedRow[] | null {
  if (!isRecord(raw) || raw.version !== 1 || raw.truncated !== false || !Array.isArray(raw.rows)) return null
  const rows: SeedRow[] = []
  for (const row of raw.rows as unknown[]) {
    if (!isRecord(row) || typeof row.v !== 'string' || typeof row.p !== 'string' || typeof row.d !== 'string') continue
    rows.push({ visit: row.v.trim(), chart: row.p.trim(), date: row.d.trim() })
  }
  return rows
}

/** 그 달 1~28일의 네 주 → 자리마다 32바이트. 줄이 적은 주는 없다 */
export async function slotSeeds(month: string, rows: readonly SeedRow[]): Promise<Map<string, Uint8Array>> {
  const weeks = Array.from({ length: WEEKS }, () => new Set<string>())
  for (const { visit, chart, date } of rows) {
    if (!isYmd(date) || date.slice(0, 7) !== month) continue
    weeks[Math.floor((Number(date.slice(8)) - 1) / 7)]?.add(`${visit}|${chart}|${date}`)
  }
  const seeds = new Map<string, Uint8Array>()
  for (const [index, lines] of weeks.entries()) {
    if (lines.size < MIN_ROWS) continue
    const slot = `${month}/${index + 1}`
    // sort()의 처음 차례는 UTF-16 서수라 PC의 언어 설정과 상관없다
    const text = [HEAD, slot, ...[...lines].sort()].join('\n')
    seeds.set(slot, new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))))
  }
  return seeds
}

// ── 병원 열쇠 ──

/** 병원 열쇠의 번호와 32바이트. Worker 메모리에만 있다 */
export type ShareSecret = { kid: string; raw: Uint8Array }
export const makeShareKey = (): ShareSecret => ({ kid: toB64(random(16)), raw: random(32) })

const wrapAad = (kid: string, slot: string) => `${HEAD}|wrap|${kid}|${slot}`
const slotKey = (seed: Uint8Array) => crypto.subtle.importKey('raw', bufferOf(seed), 'AES-GCM', false, ['encrypt', 'decrypt'])

/** 병원 열쇠를 자리마다 잠근다. before가 있으면 더하고, 한도를 넘으면 옛 달부터 뺀다 */
export async function wrapHead(secret: ShareSecret, seeds: ReadonlyMap<string, Uint8Array>, before: ShareWraps = {}): Promise<ShareWraps> {
  const wraps: ShareWraps = { ...before }
  for (const [slot, seed] of seeds) wraps[slot] = await lock(await slotKey(seed), wrapAad(secret.kid, slot), secret.raw)
  return Object.fromEntries(Object.entries(wraps).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-MAX_SLOTS))
}

/** 맞는 자리 하나로 병원 열쇠를 푼다(AC-20601.4). 하나도 맞지 않으면 null */
export async function openHead(head: ShareHead, seeds: ReadonlyMap<string, Uint8Array>): Promise<ShareSecret | null> {
  for (const [slot, seed] of seeds) {
    const sealed = Object.hasOwn(head.wraps, slot) ? head.wraps[slot] : undefined
    const raw = sealed && (await unlock(await slotKey(seed), wrapAad(head.kid, slot), sealed))
    if (raw?.length === 32) return { kid: head.kid, raw }
  }
  return null
}

/** 서버에서 읽은 머리. 모양을 믿지 않는다: 번호가 틀리면 null, 틀린 자리는 뺀다 */
export function readHead(value: unknown): ShareHead | null {
  if (!isRecord(value) || typeof value.kid !== 'string' || !KID.test(value.kid) || !isRecord(value.wraps)) return null
  const wraps: ShareWraps = {}
  for (const [slot, sealed] of Object.entries(value.wraps)) if (SLOT.test(slot) && isSealedText(sealed)) wraps[slot] = { iv: sealed.iv, body: sealed.body }
  return { kid: value.kid, wraps }
}

/** 병원 열쇠에서 만든 것: 글을 잠그는 열쇠와, 내원번호를 알아볼 수 없는 번호로 바꾸는 열쇠 */
export type ShareKey = { kid: string; text: CryptoKey; itemOf(visitKey: string): Promise<string> }

export async function deriveShare(secret: ShareSecret): Promise<ShareKey> {
  const base = await crypto.subtle.importKey('raw', bufferOf(secret.raw), 'HKDF', false, ['deriveKey'])
  const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(secret.kid), info: enc.encode(`${HEAD}|${info}`) })
  const text = await crypto.subtle.deriveKey(from('text'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const mac = await crypto.subtle.deriveKey(from('item'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'])
  return {
    kid: secret.kid,
    text,
    async itemOf(visitKey) {
      const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', mac, enc.encode(visitKey)))
      return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    },
  }
}
