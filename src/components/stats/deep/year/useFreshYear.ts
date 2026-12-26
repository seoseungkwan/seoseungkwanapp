'use client'

import { addDays } from '@/lib/analytics/dates'
import { yearParts, yearSpan } from '@/lib/analytics/freshYear/span'
import { newerYear } from '@/lib/analytics/freshYear/view'
import { readFreshYear, saveFreshYear } from '@/lib/storage/freshYears'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { YearAsk, YearSaved, YearTotals } from '@/types/freshYear'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsLoaded } from '@/types/stats'
import { groupDefs } from '../../treatmentView'
import { mustBeSure, namesOf, stopWith, useCounted, useLatest, type Counted } from '../useCounted'

// 깊이 보기 [신환 1년](spec fresh-year REQ-21901 · REQ-21903): 비트 PC에서 스물네 달을 여섯 달씩 네 번 읽어 세고 저장한 합계 한 줄.
// 이어 세는 책은 통계 Worker 안에만 있고, 마지막 조각에서 합계만 나온다

export type FreshYear = Counted<YearSaved>

type Ask = {
  on: boolean
  today: string
  /** 화면의 묶음(저장된 것이 없으면 제안). 아직 못 읽었으면 null */
  groups: readonly StatsRxGroup[] | null
  /** 통계 화면의 비트 연결로 한 조각을 읽는다(메모리를 바꾸지 않는다) */
  load(ask: { range: DateRange; year: YearAsk; groups: RxGroupDef[] }): Promise<Pick<StatsLoaded, 'year' | 'quality'>>
}

export function useFreshYear({ on, today, groups, load }: Ask): FreshYear {
  const latest = useLatest(load)
  const lastDone = addDays(today, -1)
  const counted = useCounted<YearSaved>({
    on,
    groups,
    read: readFreshYear,
    run: async (mine, onStep) => {
      const span = yearSpan(lastDone)
      const parts = yearParts(span)
      const defs = groupDefs(mine)
      let totals: YearTotals | null = null
      for (const [part, range] of parts.entries()) {
        onStep(part + 1, parts.length)
        const { year, quality } = await latest.current({ range, year: { ...span, part }, groups: defs })
        if (year == null) throw stopWith('E-LIFE-NO-PAYS')
        mustBeSure(quality)
        totals = year === 'more' ? null : year
      }
      if (totals === null) throw stopWith('E-ANALYZE-FAILED')
      return saveFreshYear({ v: 1, ...totals, names: namesOf(totals.first.flatMap(({ id }) => id ?? []), mine) })
    },
  })
  return { ...counted, newer: counted.saved === null ? null : newerYear(counted.saved.body.to, lastDone) }
}
