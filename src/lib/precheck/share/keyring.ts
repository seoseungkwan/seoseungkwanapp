import type { ShareHead } from '@/types/claimShare'
import { deriveShare, makeShareKey, openHead, readHead, readSeedRows, slotSeeds, wrapHead, type ShareKey, type ShareSecret } from './keys'

// 병원 열쇠를 여는 차례의 Worker 쪽(specs/claim-share design.md 2 · 5절) [환자 자료 구역]. 청구 Worker와 환자 Worker가 같이 쓴다(specs/account-share design.md 2절).
// 열쇠와 자리 열쇠는 이 메모리에만 있다. 화면에는 할 다음 일과 잠근 머리만 답한다

/** 열쇠를 여는 데 물어보는 달 수: 이번 자리 달과 서버에 있는 가장 새 달들 */
const OPEN_MONTHS = 3

/** 화면의 물음: 서버 머리(없으면 null) · 이번 자리 달 · 방금 받은 claim.memos 묶음과 그 달 */
export type KeyAsk = { head: unknown; target: string; id: string | null; month: string | null }
/** 화면이 할 다음 일 하나: need = 이 달 claim.memos를 달라, start = 이 머리를 서버에 새로 만들어 달라, add = 자리를 더한 머리 */
export type KeyReply = { ok: boolean; kid?: string; need?: string; start?: ShareHead; add?: ShareHead; why?: 'few' | 'key' | 'bad' }

export function createKeyring(deps: { /** 받은 claim.memos 답(못 받았으면 null) */ read(id: string): Promise<unknown>; /** 열쇠가 바뀌었다: 앞 열쇠로 안 것을 버린다 */ changed(): void }) {
  let secret: ShareSecret | null = null
  let key: ShareKey | null = null
  /** 이 탭에서 읽은 달의 자리 열쇠. 달마다 한 번만 읽는다 */
  const seeds = new Map<string, Map<string, Uint8Array>>()

  function takeKey(next: ShareSecret | null) {
    secret = next
    key = null
    deps.changed()
  }

  return {
    key: () => key,
    async answer(m: KeyAsk): Promise<KeyReply> {
      if (m.id !== null && m.month !== null) {
        const rows = readSeedRows(await deps.read(m.id))
        if (!rows) return { ok: false, why: 'bad' }
        seeds.set(m.month, await slotSeeds(m.month, rows))
      }
      if (m.head === null) {
        const mine = seeds.get(m.target)
        if (!mine) return { ok: false, need: m.target }
        if (mine.size === 0) return { ok: false, why: 'few' }
        // 다른 PC가 먼저 올렸으면 이 열쇠는 버려진다: 서버에 남은 머리로 다시 묻는다(AC-20601.3)
        const made = makeShareKey()
        const start = { kid: made.kid, wraps: await wrapHead(made, mine) }
        takeKey(made)
        return { ok: false, start }
      }
      const head = readHead(m.head)
      if (!head) return { ok: false, why: 'bad' }
      if (secret?.kid !== head.kid) {
        const months = [...new Set(Object.keys(head.wraps).map((slot) => slot.slice(0, 7)))].sort().reverse()
        const tries = months.includes(m.target) ? [m.target, ...months.filter((month) => month !== m.target)] : months
        let opened: ShareSecret | null = null
        for (const month of tries.slice(0, OPEN_MONTHS)) {
          const mine = seeds.get(month)
          if (!mine) return { ok: false, need: month }
          opened = await openHead(head, mine)
          if (opened) break
        }
        takeKey(opened)
        if (!opened) return { ok: false, why: 'key' }
      }
      const mineKey = secret
      if (!mineKey) return { ok: false, why: 'key' }
      key ??= await deriveShare(mineKey)
      if (Object.keys(head.wraps).some((slot) => slot.startsWith(`${m.target}/`))) return { ok: true, kid: head.kid }
      // 새 달로 넘어갔다: 다음에 켜는 PC가 새 달로 열 수 있게 자리를 더한다(AC-20601.5)
      const mine = seeds.get(m.target)
      if (!mine) return { ok: false, need: m.target }
      return { ok: true, kid: head.kid, ...(mine.size > 0 ? { add: { kid: head.kid, wraps: await wrapHead(mineKey, mine, head.wraps) } } : {}) }
    },
  }
}
