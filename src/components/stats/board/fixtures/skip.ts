import { collectAll, type BoardData } from '../collect'
import { collectPeople } from '../collect/people'
import { collectRetention } from '../collect/retention'
import { opsData } from './ops'
import { ptPeriod, ptSources } from './patients'
import { PEOPLE_KEYS, PEOPLE_PERIODS, PEOPLE_RX_GROUPS, peopleSources } from './people'
import { DOCTORS3, OCT_PERIOD, retentionSources } from './retention'
import { revenueSources } from './revenue'
import { rxSources } from './rx'
import { summarySources } from './summary'

// 원장님 체크 칸 시험 자료(spec stats-board AC-10044.4, design.md §28). 이름 · 숫자는 모두 지어낸 값이다.
// 원장님 셋(원장 A · 원장 B · 원장 C)으로 원장님 이름을 그리는 카드 17장(원장님 탭 15장 · 재방문 탭 34 · 39)의 자료를 모두 채우고,
// 다른 탭 조각은 그 탭 시험 자료를 그대로 실어 원장님별로 나누지 않는 카드도 숫자로 그려지게 한다.
// 원장님 탭 = 11월(원장님 탭 시험 자료를 원장님 셋으로), 재방문 탭 = 10월(재방문 시험 자료 원장님 셋 판 — 34 신환 행방 · 39 예약 지킴)

/** 원장님 셋 — 재방문 시험 자료 원장님 셋 판과 같은 코드 · 이름(39가 코드로 원장님 줄을 찾는다) */
export const SKIP_DOCTORS: { code: string; name: string }[] = DOCTORS3.map((doctor) => ({ ...doctor }))

let cache: BoardData | null = null

/** 원장님 셋 · 모든 탭 조각을 채운 BoardData(보는 기간은 원장님 탭 11월) */
export function skipBoard(): BoardData {
  if (cache !== null) return cache
  const period = PEOPLE_PERIODS.last
  const people = collectPeople(peopleSources(period, { doctors: SKIP_DOCTORS }))
  const retention = collectRetention(retentionSources(OCT_PERIOD, { third: true }))
  const others = {
    summary: collectAll(summarySources()).slices.summary,
    revenue: collectAll(revenueSources('last')).slices.revenue,
    patients: collectAll(ptSources(ptPeriod('m11'))).slices.patients,
    rx: collectAll(rxSources()).slices.rx,
    ops: opsData().slices.ops,
  }
  cache = {
    period,
    clinic: {
      name: '시험 의원',
      doctors: SKIP_DOCTORS.map((doctor) => ({ ...doctor })),
      groups: PEOPLE_RX_GROUPS.map((group) => ({ key: PEOPLE_KEYS[group.name as keyof typeof PEOPLE_KEYS], name: group.name, codes: [...group.codes] })),
    },
    slices: { ...others, people, retention },
    notes: { helperOld: false, uisarang: false },
  }
  return cache
}
