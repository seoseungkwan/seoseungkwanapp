import { pairCode, pcCommit } from '@/lib/phoneMemo/crypto'
import { PhoneLinkError } from './errors'
import type { KeyRecord, KeyRole, PcOn, PcWait, PhoneDraft, PhoneKeys, PhoneOn } from './keys'
import type { LinkRow, PhoneServer } from './server'

// 짝짓기 · 끊기의 열쇠 + 서버 순서(specs/phone-memo design.md 2-2 · 4-5 · 5-2). 서버로는 공개 열쇠 · PC 잠금 값 · PC 한 번 값 · 짝 id · 폰 이름만 간다(AC-19103.1).
// 먼저 잠그기(2-2): PC는 열 때 잠금 값만 넣고, 폰이 열쇠를 넣은 뒤에야 PC 열쇠 · 한 번 값을 드러낸다. 폰은 드러낸 값이 잠금 값과 맞을 때만 숫자를 낸다.
// 도우미 창(phone.pair) · 드러내기(phone_link_reveal)와 화면 상태는 부르는 화면이 한다

export type PairServer = Pick<PhoneServer, 'open' | 'findWaiting' | 'join' | 'readLink' | 'off'>
export type PairDeps = { keys: Pick<PhoneKeys, 'makePc' | 'waitPc' | 'makePhone' | 'load' | 'phones' | 'drop'>; server: PairServer }

/** 폰이 PC가 열쇠를 드러내기를 기다리는 한도(AC-19104.4): 넘으면 짝을 끊고 E-PHONE-NO-PC */
export const REVEAL_MS = 60_000

/** PC [폰 연결하기]: 새 열쇠 · 한 번 값 → phone_link_open(잠금 값) → 기다리는 열쇠를 둔다(카드 ②) */
export async function startPc({ keys, server }: PairDeps): Promise<PcWait> {
  const draft = await keys.makePc()
  return keys.waitPc(draft, await server.open(await pcCommit(draft.pcKey, draft.pcNonce)))
}

/** 폰이 넣은 짝: 화면 메모리에 둔다. pcCommit = 넣을 때 본 PC 잠금 값(드러낸 열쇠를 이것과 맞춰 본다) */
export type PhoneJoin = { link: string; pcCommit: string; draft: PhoneDraft }

/**
 * 폰 [이 폰 연결](AC-19104.4 · AC-19103.3): 이 병원의 앞 짝(서버 줄이 보이는 것)만 열쇠를 지우고 서버에서도 끊은 뒤, 그 병원의 10분 안 기다리는 짝에
 * 폰 공개 열쇠 · 서명 공개 열쇠 · 이름을 넣는다. 숫자는 PC가 열쇠를 드러낸 뒤 checkReveal이 낸다. 기다리는 짝이 없거나 넣기가 거절되면 E-PHONE-NO-PC
 */
export async function joinPhone({ keys, server }: PairDeps, label: string): Promise<PhoneJoin> {
  // 모두 읽은 뒤에 지운다: 뒤엣것을 읽다 실패하면 앞엣것도 그대로 둔다
  const mine: string[] = []
  for (const { link } of await keys.phones()) if ((await server.readLink(link)) !== null) mine.push(link) // 줄이 안 보이면 다른 병원의 짝(AC-20008.1)
  for (const link of mine) {
    await keys.drop('phone', link)
    // 이 브라우저 열쇠는 이미 지웠다. 서버 끊기가 실패해도 그 짝은 이 폰에서 다시 쓰이지 않는다
    await server.off(link).catch(() => false)
  }
  const draft = await keys.makePhone()
  const waiting = await server.findWaiting()
  if (!waiting) throw new PhoneLinkError('E-PHONE-NO-PC')
  if (!(await server.join(waiting.id, draft.phoneKey, draft.signKey, label))) throw new PhoneLinkError('E-PHONE-NO-PC')
  return { link: waiting.id, pcCommit: waiting.pcCommit, draft }
}

/** 드러내기를 한 번 본 결과: 아직(wait) · 짝이 끝남(off) · 맞는 PC 열쇠와 짝 숫자(code, 보일 때는 formatCode) */
export type RevealStep = { k: 'wait' } | { k: 'off' } | { k: 'code'; pcKey: string; code: string }

/**
 * 폰이 [이 폰 연결] 뒤 시계마다(AC-19104.4): 짝 줄을 읽어 PC가 드러낸 열쇠 · 한 번 값의 잠금 값이 넣을 때 본 값과 같으면 숫자를 낸다.
 * 다르면(가운데 서버가 바꿈) 짝을 off로 하고 폰 열쇠를 지우고 E-PHONE-BAD. since부터 60초 안에 드러내지 않으면 같은 정리 뒤 E-PHONE-NO-PC.
 * 60초 안에 서버를 못 읽으면 E-PHONE-LINK(끊지 않음, 다음 시계에 다시 본다)
 */
export async function checkReveal({ keys, server }: PairDeps, joined: PhoneJoin, since: number, now: number): Promise<RevealStep> {
  const late = now - since >= REVEAL_MS
  let row: LinkRow | null = null
  try {
    row = await server.readLink(joined.link)
  } catch (error) {
    if (!late) throw error
  }
  if (row?.state === 'off') return { k: 'off' }
  if (row?.pcKey && row.pcNonce) {
    if ((await pcCommit(row.pcKey, row.pcNonce)) === joined.pcCommit) {
      return { k: 'code', pcKey: row.pcKey, code: await pairCode(joined.link, row.pcKey, joined.draft.phoneKey, joined.draft.signKey, row.pcNonce) }
    }
    return giveUp({ keys, server }, joined.link, 'E-PHONE-BAD')
  }
  if (!late) return { k: 'wait' }
  return giveUp({ keys, server }, joined.link, 'E-PHONE-NO-PC')
}

/** 짝을 끊고(서버가 실패해도) 폰 열쇠를 지운 뒤 그 번호로 던진다 */
async function giveUp({ keys, server }: PairDeps, link: string, code: 'E-PHONE-BAD' | 'E-PHONE-NO-PC'): Promise<never> {
  await server.off(link).catch(() => false)
  await keys.drop('phone', link).catch(() => undefined)
  throw new PhoneLinkError(code)
}

/**
 * 화면을 열 때(AC-19103.2 · AC-19112.4): 이 브라우저의 짝과 서버 짝 줄을 함께 준다. PC는 짝 id로, 폰은 가진 짝 가운데 이 병원 것(서버 줄이 보이는 것)을 준다(AC-20008.2).
 * 서버 상태가 off면 그 열쇠를 지운다. 줄이 안 보이면(row null) 지우지 않는다 — 다른 병원의 짝이거나, 관리자 보는 중에는 RLS가 줄을 숨긴다.
 * 서버를 못 읽으면 E-PHONE-LINK(지우지 않음)
 */
export async function checkPair(deps: PairDeps, role: 'phone'): Promise<{ record: PhoneOn; row: LinkRow } | null>
export async function checkPair(deps: PairDeps, role: 'pc', link: string): Promise<{ record: PcWait | PcOn; row: LinkRow | null } | null>
export async function checkPair({ keys, server }: PairDeps, role: KeyRole, link = ''): Promise<{ record: KeyRecord; row: LinkRow | null } | null> {
  if (role === 'pc') {
    const record = await keys.load('pc', link)
    if (!record) return null
    const row = await server.readLink(link)
    if (row?.state !== 'off') return { record, row }
    await keys.drop('pc', link)
    return null
  }
  for (const record of await keys.phones()) {
    const row = await server.readLink(record.link)
    if (row === null) continue
    if (row.state !== 'off') return { record, row }
    await keys.drop('phone', record.link)
  }
  return null
}

/** [연결 끊기] · 취소(AC-19103.2 · AC-19106.3 · AC-19112.3): 서버 짝을 off로 하고, 서버가 실패해도 이 브라우저 열쇠는 지운다 */
export async function endPair({ keys, server }: PairDeps, role: KeyRole, link: string): Promise<void> {
  if (!(await keys.load(role, link))) return
  try {
    await server.off(link)
  } finally {
    await keys.drop(role, link)
  }
}
