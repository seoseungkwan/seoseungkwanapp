import type { TreatedItem } from '@/lib/revenue/deep/treated/book'
import type { StatsRxGroup } from '@/types/rxGroups'
import { groupCond, groupKey, groupOut, keptCond } from '../../treatmentView'

// 저장된 통계 묶음 → [치료받은 분]의 줄(spec stats-deep-people AC-21402.2 · AC-21402.3). 달 줄의 묶음 열쇠는 불러올 때와 같은 함수(groupKey)로 만든다

export const groupItems = (groups: readonly StatsRxGroup[]): TreatedItem[] =>
  [...groups]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((group, i) => {
      const { id, name, codes } = group
      if (codes.length === 0) return []
      // 빼는 처방 · 조건이 있으면 사람은 그 규칙으로 세고 건수는 규칙 없이 세어 바탕이 다르다
      const plain = groupOut(group).length === 0 && keptCond(codes, groupCond(group)).length === 0
      return [{ key: id ?? `new-${i}`, name, codes, group: groupKey(codes, group), plain }]
    })
