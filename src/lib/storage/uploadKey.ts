import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { plainClient } from './keyClient'

// 올리기 열쇠 만들기 · 발급 (specs/quiet-upload REQ-18204, ADR-100). 로그인한 원장 · 데스크의 브라우저가 부른다.
// 열쇠 원문은 도우미에만 맡기고 서버에는 SHA-256만 보낸다. 누가 발급할 수 있나 · 한도 · 비트 표시 견주기는 정의자 함수가 한다
// (supabase/quietUpload.rls.test.ts가 증명). 의사랑 올리기도 종류 'uis'로 같은 함수를 쓴다.
// claimUploadKey만 로그인하지 않은 조용한 쪽이 부른다(REQ-18207): 비트 안의 지난 날 숫자로 그 병원임을 보인다

export type UploadKeyKind = 'bit' | 'uis'
type Deps = { client?: Pick<SupabaseClient, 'rpc'> }

const hexOf = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

/** 무작위 32바이트의 16진수 64자 */
export function newUploadKey(): string {
  return hexOf(crypto.getRandomValues(new Uint8Array(32)))
}

/** 서버 · 도우미와 같은 셈: 열쇠 글자(UTF-8)의 SHA-256 16진수 */
export async function hashUploadKey(key: string): Promise<string> {
  return hexOf(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))))
}

// 답은 참거짓뿐이다. 거절 · 끊김 · 다른 모양은 던진다(서버 글은 옮기지 않는다)
async function ask(name: string, args: Record<string, unknown>, deps?: Deps): Promise<boolean> {
  const reply = await Promise.resolve((deps?.client ?? supabaseBrowser()).rpc(name, args)).catch(() => null)
  if (reply === null || reply.error || typeof reply.data !== 'boolean') throw new Error('올리기 열쇠를 확인하지 못함')
  return reply.data
}

/** 내 병원의 살아 있는 열쇠인가 */
export function uploadKeyAlive(kind: UploadKeyKind, hash: string, deps?: Deps): Promise<boolean> {
  return ask('upload_key_alive', { p_kind: kind, p_key_hash: hash }, deps)
}

/** 발급. 이 비트가 그 병원에 묶인 비트가 아니면 false. 의사랑은 bitMark가 null이다 */
export function issueUploadKey(kind: UploadKeyKind, hash: string, bitMark: string | null, deps?: Deps): Promise<boolean> {
  return ask('issue_upload_key', { p_kind: kind, p_key_hash: hash, p_bit_mark: bitMark }, deps)
}

/** 지난 날 하루의 비트 숫자(집계). 정할 수 없는 값은 null */
export type ClaimDay = { day: string; visits: number | null; new_patients: number | null; total: number | null }

/** 로그인 없이 첫 열쇠: 이 비트의 지난 날 숫자가 서버에 저장된 그 병원 숫자와 맞으면 true. 모르겠으면 false(까닭은 오지 않는다) */
export function claimUploadKey(bitMark: string, hash: string, days: readonly ClaimDay[], deps?: Deps): Promise<boolean> {
  return ask('claim_upload_key', { p_bit_mark: bitMark, p_key_hash: hash, p_days: days }, { client: deps?.client ?? plainClient() })
}
