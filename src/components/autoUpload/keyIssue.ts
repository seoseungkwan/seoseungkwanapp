import type { BitLane } from '@/components/claim/bitLane'
import { bitMarkFor } from '@/lib/autoUpload/bitMark'
import { compareVersions } from '@/lib/bridge/handshake'
import { QUIET_HELPER } from '@/lib/bridge/versions'
import type { HelperLane } from '@/lib/helperLink/connect'
import { noteHelperSeen } from '@/lib/storage/helperSeen'
import { hashUploadKey, issueUploadKey, newUploadKey, uploadKeyAlive } from '@/lib/storage/uploadKey'

// 올리기 열쇠를 조용히 만들어 도우미에 맡기기 (specs/quiet-upload REQ-18204, ADR-100). 저절로 올리기가 끝난 뒤 한 번 부른다.
// 이 열쇠가 있으면 그 PC 도우미가 웹앱을 안 열어도 · 로그인이 풀려도 숫자를 올린다. 화면 · 알림 · console은 없다.
// 원문은 이 함수의 메모리와 도우미에만 있다: 서버에는 SHA-256만, 브라우저 저장소에는 마지막으로 확인을 마친 날만 둔다.
// 붙은 김에 이 PC 도우미의 판도 그 병원 줄에 적는다(관리자의 '도우미' 칸, specs/helper-status AC-18402.2 · AC-18402.3). 열쇠를 모르는 옛 판도 적는다
// 누가 만들 수 있나(관리자 · 보는 중 거절)와 이 병원 비트가 맞나는 서버 함수가 본다 — 거절되면 맡기지 않는다

/** 브라우저 저장소 칸 앞부분. 칸 = `${KEY_CHECK}:${사용자 id}`, 값 = 확인을 마친 한국 날짜 */
export const KEY_CHECK = 'ssk-upload-key-check'

type CheckStorage = Pick<Storage, 'getItem' | 'setItem'>
export type GiveKeyDeps = {
  userId: string
  today: string
  open: () => HelperLane
  lane: Pick<BitLane, 'enterBackground'>
  signal?: AbortSignal
  store?: CheckStorage
}

// 저장소가 막힌 브라우저면 없는 것으로 본다(그때는 열 때마다 확인한다)
function pageStorage(): CheckStorage | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}

/** 던지지 않는다. 못 했으면 다음에 웹앱을 열 때 다시 한다 */
export async function giveUploadKey({ userId, today, open, lane, signal, store = pageStorage() }: GiveKeyDeps): Promise<void> {
  const slot = `${KEY_CHECK}:${userId}`
  let bridge: HelperLane | null = null
  let free: (() => void) | null = null
  const leave = () => {
    const was = free
    free = null
    was?.()
  }
  let stopped = false
  // 비트 화면이 오면 서버 답을 기다리는 중이라도 바로 비킨다. 차례는 enterScreen이 돌아간 뒤에 놓는다(기다리던 화면의 onFree가 그다음에 불린다)
  const stop = () => {
    if (stopped) return
    stopped = true
    bridge?.close()
    void Promise.resolve().then(leave)
  }
  try {
    if (signal?.aborted || store?.getItem(slot) === today) return
    free = lane.enterBackground(stop)
    if (free === null) return
    signal?.addEventListener('abort', stop)
    bridge = open()
    const { state, helperVersion } = await bridge.hello()
    if (!helperVersion || stopped) return
    // 웹이 쓰지 않을 만큼 낮은 판에는 아무것도 묻지 않는다
    if (state === 'update-helper') return await noteHelperSeen(helperVersion, null)
    if (state !== 'ready') return
    const old = compareVersions(helperVersion, QUIET_HELPER) < 0
    const held = await bridge.call('bit.check', old ? {} : { uploadKey: 'state' })
    if (stopped || !held.registered || !held.steps.every((step) => step.ok)) return
    const mark = await bitMarkFor(crypto.subtle, held.institutionCode)
    if (stopped) return
    await noteHelperSeen(helperVersion, mark)
    if (old || stopped) return
    if (!held.uploadKey || !(await uploadKeyAlive('bit', held.uploadKey))) {
      if (stopped) return
      const key = newUploadKey()
      const hash = await hashUploadKey(key)
      if (stopped || !(await issueUploadKey('bit', hash, mark)) || stopped) return
      const saved = await bridge.call('bit.check', { uploadKey: key })
      if (saved.uploadKey !== hash) return
    }
    if (!stopped) store?.setItem(slot, today)
  } catch {
    // 조용히 둔다
  } finally {
    signal?.removeEventListener('abort', stop)
    bridge?.close()
    leave()
  }
}
