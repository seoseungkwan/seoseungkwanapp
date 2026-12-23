/**
 * 폰 ↔ PC 잠금 · 서명 · 짝 숫자 · 내용 해시(specs/phone-memo design.md 2절). 도우미 `Precheck.Core/Phone`과 같은 답을 낸다.
 * 모두 그 기기 안의 WebCrypto로 셈한다(네트워크 아님). 비밀 열쇠 · 잠금 열쇠는 꺼낼 수 없게 만든다(AC-19103.1).
 */
import type { PhoneSealed, PhoneSide } from '@/types/phoneMemo'

const enc = new TextEncoder()
const dec = new TextDecoder('utf-8', { fatal: true })
const subtle = () => crypto.subtle

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' } as const
const MEMO_INFO = 'ssk-phone-memo/1'
const PAIR_HEAD = 'ssk-phone-pair/2'
const COMMIT_HEAD = 'ssk-phone-commit/1'
const INPUT_HEAD = 'ssk-phone-input/1'
const ERP_HEAD = 'ssk-phone-erp/1'

/** P-256 공개 열쇠 raw 65바이트(04 ‖ X ‖ Y)의 base64 모양(DB 검사와 같다) */
export const PUBLIC_KEY = /^B[A-Za-z0-9+/]{86}=$/
export const isPublicKey = (text: string) => PUBLIC_KEY.test(text)
/** PC 잠금 값: SHA-256 32바이트의 base64(44자, DB 검사와 같다) */
export const COMMIT = /^[A-Za-z0-9+/]{43}=$/
export const isCommit = (text: string) => COMMIT.test(text)
/** PC 한 번 값: 무작위 16바이트의 base64(24자, DB · 도우미 검사와 같다) */
export const NONCE = /^[A-Za-z0-9+/]{22}==$/
export const isNonce = (text: string) => NONCE.test(text)

const B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

export function toB64(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

/** 표준 base64(패딩 있음)만 읽는다. 아니면 null */
export function fromB64(text: string): Uint8Array | null {
  if (typeof text !== 'string' || !B64.test(text)) return null
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return bytes
}

const bufferOf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', enc.encode(text)))
}
const hexOf = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
export const sha256Hex = async (text: string) => hexOf(await sha256(text))

/** 서수(UTF-16 단위) 비교: C# string.CompareOrdinal과 같다 */
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// ── 열쇠 ──

/** ECDH P-256 한 쌍(비밀 열쇠는 꺼낼 수 없다) */
export function makeEcdh(): Promise<CryptoKeyPair> {
  return subtle().generateKey(CURVE, false, ['deriveBits']) as Promise<CryptoKeyPair>
}
/** 폰 서명 ECDSA P-256 한 쌍(비밀 열쇠는 꺼낼 수 없다) */
export function makeSigner(): Promise<CryptoKeyPair> {
  return subtle().generateKey(SIGN, false, ['sign', 'verify']) as Promise<CryptoKeyPair>
}
/** 공개 열쇠의 raw base64(88자) */
export async function publicOf(key: CryptoKey): Promise<string> {
  return toB64(new Uint8Array(await subtle().exportKey('raw', key)))
}

function rawPublic(text: string): ArrayBuffer {
  const bytes = isPublicKey(text) ? fromB64(text) : null
  if (!bytes || bytes.length !== 65 || bytes[0] !== 4) throw new Error('E-PHONE-BAD')
  return bufferOf(bytes)
}

/** 내 ECDH 비밀 열쇠 + 상대 공개 열쇠 → HKDF-SHA256(salt 짝 id, info ssk-phone-memo/1) → AES-GCM 256(꺼낼 수 없음) */
export async function deriveKey(mine: CryptoKey, otherPublic: string, link: string): Promise<CryptoKey> {
  const other = await subtle().importKey('raw', rawPublic(otherPublic), CURVE, false, [])
  const bits = await subtle().deriveBits({ name: 'ECDH', public: other }, mine, 256)
  const base = await subtle().importKey('raw', bits, 'HKDF', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode(link), info: enc.encode(MEMO_INFO) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

// ── 짝 숫자 · 먼저 잠그기(2-2) ──

/**
 * PC 잠금 값: base64(SHA-256(UTF-8("ssk-phone-commit/1\n" ‖ PC 공개 열쇠 ‖ "\n" ‖ PC 한 번 값)))(44자).
 * PC는 열 때 이것만 서버에 넣고, 폰이 열쇠를 넣은 뒤에야 열쇠 · 한 번 값을 드러낸다(DB phone_link_reveal도 같은 식으로 맞춰 본다)
 */
export async function pcCommit(pcKey: string, pcNonce: string): Promise<string> {
  return toB64(await sha256([COMMIT_HEAD, pcKey, pcNonce].join('\n')))
}

/** 짝 숫자: SHA-256("ssk-phone-pair/2\n" ‖ 짝 id ‖ PC 열쇠 ‖ 폰 열쇠 ‖ 서명 열쇠 ‖ PC 한 번 값, 줄바꿈으로 이음)의 앞 4바이트(큰 끝) % 1,000,000, 6자리 */
export async function pairCode(link: string, pcKey: string, phoneKey: string, signKey: string, pcNonce: string): Promise<string> {
  const d = await sha256([PAIR_HEAD, link, pcKey, phoneKey, signKey, pcNonce].join('\n'))
  const n = ((d[0] << 24) >>> 0) + (d[1] << 16) + (d[2] << 8) + d[3]
  return String(n % 1_000_000).padStart(6, '0')
}
/** "888517" → "888 517" */
export const formatCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

// ── 잠그기(2-3) ──

const aadOf = (link: string, side: PhoneSide) => enc.encode(`${MEMO_INFO}\n${link}\n${side}`)

export async function seal(key: CryptoKey, link: string, side: PhoneSide, value: unknown): Promise<PhoneSealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aadOf(link, side) }, key, enc.encode(JSON.stringify(value)))
  return { iv: toB64(iv), body: toB64(new Uint8Array(body)) }
}

/** 풀어 JSON 값을 돌려준다. 틀린 열쇠 · 짝 · 쪽 · 고친 글이면 null(글은 어디에도 싣지 않는다) */
export async function openSealed(key: CryptoKey, link: string, side: PhoneSide, sealed: PhoneSealed): Promise<unknown> {
  const iv = fromB64(sealed.iv)
  const body = fromB64(sealed.body)
  if (!iv || iv.length !== 12 || !body || body.length < 16) return null
  try {
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: bufferOf(iv), additionalData: aadOf(link, side) }, key, bufferOf(body))
    return JSON.parse(dec.decode(plain)) as unknown
  } catch {
    return null
  }
}

// ── 내용 해시(2-4) ──

export type HashNote = { code: string; text: string; ifEmpty?: boolean }
/** bit.input 한 사람에서 해시에 드는 것. only면 memo는 빈 글 */
export type HashItem = { visitKey: string; only: boolean; memo: string; notes: readonly HashNote[]; dx: readonly string[]; /** 지우고 바꿀 비트 글 */ replaces?: string; /** 그 뒤에 붙일 비트 글(둘이 함께 오지 않는다) */ appends?: string }

export const itemId = (visitKey: string) => sha256Hex(visitKey)

export function canonOf(item: Omit<HashItem, 'visitKey'>): string {
  const notes = [...item.notes].sort((a, b) => ordinal(a.code, b.code)).map((note) => [note.code, note.text, note.ifEmpty ? '1' : '0'].join('\u001f')).join('\u001d')
  const dx = [...item.dx].sort(ordinal).join('\u001f')
  // 바꾸거나 붙이는 사람만 비트 글을 끝에 잇는다: 없는 사람의 값은 0.32.0과 같다(AC-19109.3, 도우미 ItemHash.Content와 같다)
  const seen = item.replaces !== undefined ? [`r\u001f${item.replaces}`] : item.appends !== undefined ? [`a\u001f${item.appends}`] : []
  return [item.only ? 'x' : 'm', item.only ? '' : item.memo, notes, dx, ...seen].join('\u001e')
}
export const contentHash = (item: Omit<HashItem, 'visitKey'>) => sha256Hex(canonOf(item))
/** "id:c" */
export async function pairOf(item: HashItem): Promise<string> {
  return `${await itemId(item.visitKey)}:${await contentHash(item)}`
}

// ── 승인 서명(2-5) ──

export type Approval = { link: string; institution: string; at: string; nonce: string; all: readonly string[] }

export async function approvalText(approval: Approval): Promise<string> {
  const digest = await sha256Hex([...approval.all].sort(ordinal).join('\n'))
  return [INPUT_HEAD, approval.link, approval.institution, approval.at, approval.nonce, digest].join('\n')
}

/** ECDSA P-256 · SHA-256, IEEE P1363(r ‖ s 64바이트) base64 */
async function signText(privateKey: CryptoKey, text: string): Promise<string> {
  const sig = await subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, enc.encode(text))
  return toB64(new Uint8Array(sig))
}
async function verifyText(signPublic: string, text: string, sig: string): Promise<boolean> {
  const bytes = fromB64(sig)
  if (!bytes || bytes.length !== 64) return false
  try {
    const key = await subtle().importKey('raw', rawPublic(signPublic), SIGN, false, ['verify'])
    return await subtle().verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bufferOf(bytes), enc.encode(text))
  } catch {
    return false
  }
}

export const signApproval = async (privateKey: CryptoKey, approval: Approval) => signText(privateKey, await approvalText(approval))
export const verifyApproval = async (signPublic: string, approval: Approval, sig: string) => verifyText(signPublic, await approvalText(approval), sig)

// ── ERP 채우기 승인(specs/phone-erp design.md 3절) ──

/** job = 폰이 본 쪽지(FillJob) JSON 글 그대로. 머리가 달라 청구메모 승인과 서로 바꿔 쓸 수 없다 */
export type ErpApproval = { link: string; institution: string; at: string; nonce: string; job: string }

export async function erpApprovalText(approval: ErpApproval): Promise<string> {
  return [ERP_HEAD, approval.link, approval.institution, approval.at, approval.nonce, await sha256Hex(approval.job)].join('\n')
}
export const signErpApproval = async (privateKey: CryptoKey, approval: ErpApproval) => signText(privateKey, await erpApprovalText(approval))
export const verifyErpApproval = async (signPublic: string, approval: ErpApproval, sig: string) => verifyText(signPublic, await erpApprovalText(approval), sig)
