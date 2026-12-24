import { openSealed, seal } from '@/lib/phoneMemo/crypto'
import { readPcSay, readPhoneAsk } from '@/lib/phoneMemo/messages'
import { spanOf } from '@/lib/phoneMemo/span'
import type { PcSay, PhoneAsk, PhoneSealed } from '@/types/phoneMemo'
import type { PhoneCmd } from '@/types/precheck'

// 의사랑 이어 주는 쪽의 Worker가 하는 일(specs/phone-erp-uis design.md 5절) [환자 자료 구역]. 네트워크 · console · 저장소 없음.
// 청구 Worker(precheck)의 phoneOpen · phoneSeal과 같은 부탁 · 답이라 이어 주기(createPhoneRelay)가 그대로 쓴다. 여기에는 비트 자료가 없고
// 다루는 것은 의사랑 도우미가 만든 집계 글과 번호뿐이다. 청구메모 글은 종류와 날 · 수만 준다(이어 주기가 E-PHONE-UIS로 답한다, AC-20002.5).
// 오류는 번호만이다: 받은 글을 싣지 않는다

/** 받아 둔 의사랑 숫자를 치우라는 글. 비트 PC가 하는 일(PhoneCmd)에는 없다 */
export type ErpDrop = Extract<PhoneAsk, { k: 'erpDrop' }>
/** 이 쪽이 폰에 보내는 글 */
export type UisPhoneSay = Extract<PcSay, { k: 'erpState' | 'erpNums' | 'erpPull' | 'erpRun' | 'erpEnd' | 'error' | 'bye' }>
const SAYS: ReadonlySet<PcSay['k']> = new Set<UisPhoneSay['k']>(['erpState', 'erpNums', 'erpPull', 'erpRun', 'erpEnd', 'error', 'bye'])

export type UisPhoneJob = { ask: number; key: CryptoKey; link: string } & ({ type: 'phoneOpen'; sealed: PhoneSealed } | { type: 'phoneSeal'; what: UisPhoneSay })
export type UisPhoneReply =
  | { type: 'phoneOpen'; ask: number; ok: true; cmd: PhoneCmd | ErpDrop }
  | { type: 'phoneSeal'; ask: number; ok: true; sealed: PhoneSealed }
  | { type: UisPhoneJob['type']; ask: number; ok: false; code: 'E-PHONE-BAD' | 'E-PHONE-LINK' }

/** 푼 글 → 이어 주기가 할 일. 청구메모의 고친 글자 · 승인은 화면으로 내지 않는다 */
function cmdOf(msg: PhoneAsk): PhoneCmd | ErpDrop {
  switch (msg.k) {
    case 'ask':
      return { k: 'ask' }
    case 'list':
      return { k: 'list', ...spanOf(msg) }
    case 'edit':
      return { k: 'edit', ...spanOf(msg), ok: false, code: 'E-PHONE-UIS' }
    case 'input':
      return { k: 'input', ...spanOf(msg), count: msg.all.length }
    default:
      return msg
  }
}

export async function uisPhoneJobs(job: UisPhoneJob): Promise<UisPhoneReply> {
  const { type, ask, key, link } = job
  try {
    if (job.type === 'phoneOpen') {
      const msg = readPhoneAsk(await openSealed(key, link, 'phone', job.sealed))
      if (msg !== null) return { type: 'phoneOpen', ask, ok: true, cmd: cmdOf(msg) }
    } else {
      const say = readPcSay(job.what)
      if (say !== null && SAYS.has(say.k)) return { type: 'phoneSeal', ask, ok: true, sealed: await seal(key, link, 'pc', say) }
    }
  } catch {
    // 틀린 열쇠 · 다른 짝 · 고친 글: 번호만
  }
  return { type, ask, ok: false, code: 'E-PHONE-BAD' }
}
