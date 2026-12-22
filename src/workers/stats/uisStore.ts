import { monthOf } from '@/lib/analytics/dates'
import type { UisMergeFileIn } from '@/lib/parsers/uisarang/merge/batch'
import { hapbonOf } from '@/lib/uispull/blob'
import type { StatsUisStoreRequest } from '@/types/uisMerge'
import { DoorError, type Door } from '../uispull/door'
import { loadIndex, loadMonth } from '../uispull/store'

// 이 PC에 둔 달 자료 읽기(specs/uis-helper AC-18109.4) [환자 자료 구역]. 달 덩이 하나 = 합치기 엔진의 합본 하나라 지금 규칙이 그대로 맞는다:
// 달끼리는 날이 겹치지 않고, 손으로 넣은 원본 엑셀이 합본을 이긴다

/** 고른 기간이 걸친 달(span null이면 가진 달 모두)을 합본으로. 하나라도 못 읽으면 던진다 — 빠진 달을 0으로 보이지 않게 */
export async function readUisStore(door: Door | null, span: StatsUisStoreRequest['span']): Promise<UisMergeFileIn[]> {
  if (door === null) throw new DoorError('E-BRIDGE-DISCONNECTED')
  const index = await loadIndex(door)
  const months = Object.keys(index?.months ?? {})
    .filter((month) => span === null || (monthOf(span.from) <= month && month <= monthOf(span.to)))
    .sort()
  const files: UisMergeFileIn[] = []
  for (const month of months) {
    const saved = await loadMonth(door, month)
    if (saved === null) throw new DoorError('E-UIS-STORE')
    const read = hapbonOf(saved)
    if (read !== null) files.push({ status: 'read', read })
  }
  return files
}
