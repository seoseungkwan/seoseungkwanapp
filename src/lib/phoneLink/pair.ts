import { pairCode } from '@/lib/phoneMemo/crypto'
import { PhoneLinkError } from './errors'
import type { KeyRole, PcWait, PhoneDraft, PhoneKeys, RecordOf } from './keys'
import type { LinkRow, PhoneServer } from './server'

// 짝짓기 · 끊기의 열쇠 + 서버 순서(specs/phone-memo design.md 4-5 · 5-2). 서버로는 공개 열쇠 · 짝 id · 폰 이름만 간다(AC-19103.1).
// 도우미 창(phone.pair)과 화면 상태는 부르는 화면이 한다

export type PairServer = Pick<PhoneServer, 'open' | 'findWaiting' | 'join' | 'readLink' | 'off'>
export type PairDeps = { keys: Pick<PhoneKeys, 'makePc' | 'waitPc' | 'makePhone' | 'load' | 'drop'>; server: PairServer }

/** PC [폰 연결하기]: 새 열쇠 → phone_link_open(PC 공개 열쇠) → 기다리는 열쇠를 둔다(카드 ②) */
export async function startPc({ keys, server }: PairDeps): Promise<PcWait> {
  const draft = await keys.makePc()
  return keys.waitPc(draft, await server.open(draft.pcKey))
}

/** 폰이 넣은 짝: 화면 메모리에 두고, 짝 줄이 on이 되면 keys.finishPhone(draft, link, pcKey)로 둔다 */
export type PhoneJoin = { link: string; pcKey: string; draft: PhoneDraft; code: string }

/**
 * 폰 [이 폰 연결](AC-19104.4 · AC-19103.3): 앞 짝 열쇠를 지우고 서버에서도 끊은 뒤, 그 병원의 10분 안 기다리는 짝에
 * 폰 공개 열쇠 · 서명 공개 열쇠 · 이름을 넣고 짝 숫자(6자리, 보일 때는 formatCode)를 낸다. 기다리는 짝이 없거나 넣기가 거절되면 E-PHONE-NO-PC
 */
export async function joinPhone({ keys, server }: PairDeps, label: string): Promise<PhoneJoin> {
  const { draft, dropped } = await keys.makePhone()
  // 이 브라우저 열쇠는 이미 지웠다. 서버 끊기가 실패해도 그 짝은 이 폰에서 다시 쓰이지 않는다
  if (dropped) await server.off(dropped).catch(() => false)
  const waiting = await server.findWaiting()
  if (!waiting) throw new PhoneLinkError('E-PHONE-NO-PC')
  if (!(await server.join(waiting.id, draft.phoneKey, draft.signKey, label))) throw new PhoneLinkError('E-PHONE-NO-PC')
  return { link: waiting.id, pcKey: waiting.pcKey, draft, code: await pairCode(waiting.id, waiting.pcKey, draft.phoneKey, draft.signKey) }
}

/**
 * 청구 탭을 열 때(AC-19103.2 · AC-19112.4): 이 브라우저 짝과 서버 짝 줄을 함께 준다. 서버 상태가 off면 열쇠를 지우고 null.
 * 줄이 안 보이면(row null) 지우지 않고 그대로 준다 — 관리자 보는 중에는 RLS가 줄을 숨긴다. 서버를 못 읽으면 E-PHONE-LINK(지우지 않음)
 */
export async function checkPair<R extends KeyRole>({ keys, server }: PairDeps, role: R): Promise<{ record: RecordOf<R>; row: LinkRow | null } | null> {
  const record = await keys.load(role)
  if (!record) return null
  const row = await server.readLink(record.link)
  if (row?.state === 'off') {
    await keys.drop(role)
    return null
  }
  return { record, row }
}

/** [연결 끊기] · 취소(AC-19103.2 · AC-19106.3 · AC-19112.3): 서버 짝을 off로 하고, 서버가 실패해도 이 브라우저 열쇠는 지운다 */
export async function endPair({ keys, server }: PairDeps, role: KeyRole): Promise<void> {
  const record = await keys.load(role)
  if (!record) return
  try {
    await server.off(record.link)
  } finally {
    await keys.drop(role)
  }
}
