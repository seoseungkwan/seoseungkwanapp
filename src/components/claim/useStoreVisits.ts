import { useEffect } from 'react'
import { compareVersions } from '@/lib/bridge/handshake'
import { PHONE_ALWAYS_HELPER } from '@/lib/bridge/versions'
import type { BridgeState } from '@/types/bridge'
import type { ClaimChannel } from './claimLoad'

/**
 * 도우미가 진료마다 저장(store.save의 visits)을 알면 Worker에 알린다(specs/phone-always REQ-19705): 청구 탭과 늘 연결이 같은 달을 함께 고쳐도 서로 덮지 않는다.
 * Worker는 새 통로마다 모름(달 전체를 보냄)으로 돌아가므로, 다시 이어질 때마다(ready) 알린다. 옛 도우미에는 알리지 않는다
 */
export function useStoreVisits(channel: Pick<ClaimChannel, 'tell'> | null, state: BridgeState, helperVersion: string | undefined) {
  const on = state === 'ready' && helperVersion !== undefined && compareVersions(helperVersion, PHONE_ALWAYS_HELPER) >= 0
  useEffect(() => {
    if (on) channel?.tell({ type: 'storeVisits', on: true })
  }, [channel, on])
}
