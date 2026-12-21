'use client'

import { ds } from '@/components/ui/classes'
import type { UisLink } from './UisDoorContext'

/** 머리 오른쪽의 도우미 상태 한 조각(승인 시안 helperTag). 이어져 있으면 눌러 자세히 본다 */
export function HelperChip({ link, onOpen }: { link: UisLink; onOpen(): void }) {
  if (link.status?.update.applying) return <span className={ds.chip.accent}>의사랑 도우미 새 판으로 바꾸는 중</span>
  switch (link.state) {
    case 'ready':
      return (
        <button type="button" onClick={onOpen} className={`${ds.chip.positive} cursor-pointer ${ds.focusRing}`}>
          <span aria-hidden="true" className="size-1.5 rounded-full bg-positive" />
          의사랑 도우미 연결됨
        </button>
      )
    case 'connecting':
    case 'asking':
      return <span className={ds.chip.neutral}>의사랑 도우미 찾는 중</span>
    case 'disconnected':
    case 'busy':
    case 'old-helper':
      return <span className={ds.chip.warning}>의사랑 도우미 잠시 기다리는 중</span>
    default:
      return <span className={ds.chip.warning}>이 PC에 의사랑 도우미 없음</span>
  }
}
