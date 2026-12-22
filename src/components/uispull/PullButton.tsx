'use client'

import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'

/** [자료 불러오기](spec uis-helper AC-18112.1). locked = 이 PC에 의사랑 도우미가 없거나 새 판으로 바뀌는 중 */
export function PullButton({ running, locked, onPress, tone = 'primary' }: { running: boolean; locked: boolean; onPress(): void; tone?: 'primary' | 'secondary' }) {
  return (
    <button type="button" className={ds.button[tone]} disabled={running || locked} onClick={onPress}>
      {running ? <ReadSpin /> : <Icon name="reload" className="shrink-0" />}
      {running ? '불러오는 중' : '자료 불러오기'}
    </button>
  )
}
