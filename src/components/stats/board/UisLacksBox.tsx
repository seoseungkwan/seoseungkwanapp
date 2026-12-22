'use client'

import { boxMark, NoticeBox } from '@/components/uispull/parts'
import { ds } from '@/components/ui/classes'
import type { UisCaps } from '@/types/uisMerge'
import { uisLacks } from './models/uisCaps'
import { BOARD_ITEMS } from './registry'

// 통계 맨 아래 '아직 채울 수 없는 카드'(승인 시안 docs/mockups/uis-pull noDataBox). 의사랑 자료로 못 센 카드를 까닭과 함께 모아 보인다

export function UisLacksBox({ caps }: { caps: UisCaps }) {
  const { count, rows } = uisLacks(BOARD_ITEMS, caps)
  if (count === 0) return null
  return (
    <div className="mt-4.5">
      <NoticeBox
        dashed
        icon={boxMark('info')}
        title="아직 채울 수 없는 카드"
        chip={<span className={ds.chip.warning}>{`${count}개`}</span>}
        actions={<span className="text-small text-ink-2">0으로 보이지 않게 이렇게 따로 알려 드려요</span>}
      >
        <ul className="mt-2 grid list-none grid-cols-2 gap-x-8.5">
          {rows.map(({ names, why }) => (
            <li key={why} className="flex items-center justify-between gap-4 border-b border-line py-2.5">
              <b className="text-body font-semibold text-ink">{names}</b>
              <span className="text-right text-small text-ink-2">{why}</span>
            </li>
          ))}
        </ul>
      </NoticeBox>
    </div>
  )
}
