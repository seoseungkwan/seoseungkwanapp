import { addDays } from '@/lib/analytics/dates'
import type { RecallRow } from '@/types/patients'
import { CHART, personKey } from './kakaoPick'
import { isMobile } from './revisit'

// 정기 주사 명단에서 고른 줄 → 카톡 보낼 분(spec kakao-alimtalk AC-11321.4 · 11321.5, design.md 3-7) [환자 자료 구역]. 순수 함수다.
// 한 분께 한 통: 같은 분이 여러 줄이면 예정일이 이른 줄만 남긴다. 예정일이 지났으면 지난 예정일 안내(late), 오늘부터는 주사 예정일 안내(inj)다.
// 서버로 가는 값은 items의 세 칸(차트번호 · 예정일 · 문구 id)뿐이고, 예약이 있는 분 · 이미 만든 분은 서버가 뺀다

/** 서버가 받는 가장 오래된 예정일(오늘에서 뺀 날 수, kakao_add_late) */
const OLDEST_DAYS = 730

type Person = Pick<RecallRow, 'chart' | 'name' | 'due'>
export type RecallSend = {
  /** 예정일이 지난 분 */
  late: Person[]
  /** 앞으로 오실 분(오늘 포함) */
  soon: Person[]
  /** 빠지는 분: 휴대폰이 아님(번호 없음 포함) · 차트번호가 숫자가 아님 · 예정일이 너무 오래됨 */
  noPhone: number
  noChart: number
  old: number
  items: { chart: string; day: string; template: 'late' | 'inj' }[]
}

export function recallSend(rows: readonly RecallRow[], today: string): RecallSend {
  const oldest = addDays(today, -OLDEST_DAYS)
  const all = new Set<string>()
  const first = new Map<string, RecallRow>()
  for (const row of rows) {
    const key = personKey(row.chart)
    all.add(key)
    if (row.due < oldest) continue
    const known = first.get(key)
    if (known === undefined || row.due < known.due) first.set(key, row)
  }
  const found = [...first.values()].map((row) => ({ ...row, chart: row.chart.trim() }))
  const numbered = found.filter(({ chart }) => CHART.test(chart))
  const people = numbered.filter(({ phone }) => isMobile(phone)).map(({ chart, name, due }): Person => ({ chart, name, due }))
  const late = people.filter(({ due }) => due < today)
  const soon = people.filter(({ due }) => due >= today)
  const itemsOf = (list: Person[], template: 'late' | 'inj') => list.map(({ chart, due }) => ({ chart, day: due, template }))
  return {
    late,
    soon,
    noPhone: numbered.length - people.length,
    noChart: found.length - numbered.length,
    old: all.size - found.length,
    items: [...itemsOf(late, 'late'), ...itemsOf(soon, 'inj')],
  }
}
