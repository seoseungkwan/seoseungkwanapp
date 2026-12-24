import { bitMarkFor } from '@/lib/autoUpload/bitMark'
import { BridgeError } from '@/lib/bridge/protocol'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { UseBridge } from '../../useBridge'

/**
 * 이 PC에 등록한 병원의 계정인가(specs/phone-always AC-19702.4). 맞으면 null, 아니면 카드에 보일 번호.
 * 비트가 꺼졌거나 못 읽은 것은 막지 않는다: 넣을 때 도우미가 비트를 켜고(specs/bit-open), 못 켜면 그 번호가 폰에 간다.
 * 병원 견주기는 서버 함수 phone_host_mine의 답(거짓 = 그 병원에 묶인 비트가 아님)으로 한다. 관리자이면서 원장인 계정도 된다(AC-19702.9). 요양기관번호 글자는 보내지 않고 해시만 간다
 */
export async function checkHost(call: UseBridge['call']): Promise<string | null> {
  let mark: string | null
  try {
    const { registered, institutionCode, steps } = await call('bit.check', {})
    if (steps.some(({ ok, code }) => !ok && code === 'E-BIT-HOSPITAL-MISMATCH')) return 'E-BIT-HOSPITAL-MISMATCH'
    if (!registered || !institutionCode) return 'E-BIT-NOT-REGISTERED'
    mark = await bitMarkFor(crypto.subtle, institutionCode)
  } catch (error) {
    return error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED'
  }
  try {
    const { data, error } = await supabaseBrowser().rpc('phone_host_mine', { p_bit_mark: mark })
    if (error || typeof data !== 'boolean') return 'E-PHONE-LINK'
    return data ? null : 'E-AUTO-OTHER-BIT'
  } catch {
    return 'E-PHONE-LINK'
  }
}
