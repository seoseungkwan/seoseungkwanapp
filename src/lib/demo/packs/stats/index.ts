import { addDays, addMonths, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { DemoError } from '../../store'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { sumVisits, visitsIn } from '../../world'
import { aiTables, reportAnswer } from './ai'
import { statsRows } from './raw'
import { codeTotals, dayCounts, revenueDays, revenueRules, revenueTables, saveRevenue } from './revenue'
import { INJ_GROUP, saveGroups, settingRules, settingTables } from './settings'
import { monthsReady, saveDashDays, statsRules, statsTables } from './tables'

// 체험 자료 묶음: 통계 · 대시보드 · AI 리포트(specs/demo design.md 5절).
// 통계 숫자는 모두 한 길이다: 세계의 접수 → 비트 원본 글(raw.ts) → 화면이 쓰는 진짜 셈 → 표. [자료 불러오기]도 같은 원본 글을 받는다

const fail = (code: string, text: string): never => {
  throw new DemoError(code, text)
}

/** 표의 getter를 그대로 둔 채 합친다(펼치면 그 자리에서 다 세어 버린다) */
const joined = (...parts: Record<string, Row[]>[]): Record<string, Row[]> =>
  Object.defineProperties({}, Object.assign({}, ...parts.map((part) => Object.getOwnPropertyDescriptors(part))) as PropertyDescriptorMap)

/** 비슷한 병원 가운데값: 다른 병원이 없으니 이 의원보다 조금 낮거나 높은 지어낸 값. 열쇠는 저장본 열쇠(q30d · m11 · ytd …)다 */
function peerMedians(key: unknown, w: DemoWorld): Row[] {
  const end = addDays(w.today, -1)
  const lastMonth = addMonths(monthOf(w.today), -1)
  const quick = /^q(\d+)d$/.exec(String(key))
  const ring = /^m(\d\d)$/.exec(String(key))
  const month = ring && Array.from({ length: 12 }, (_, i) => addMonths(monthOf(w.today), -i)).find((each) => each.endsWith(ring[1]!))
  const span = quick
    ? { from: addDays(end, 1 - Number(quick[1])), to: end }
    : month
      ? monthRange(month)
      : { from: key === 'ytd' ? `${w.today.slice(0, 4)}-01-01` : monthRange(addMonths(lastMonth, -11)).from, to: monthRange(lastMonth).to }
  const sum = sumVisits(visitsIn(w, span.from, span.to))
  const days = eachDay(span).filter((day) => day <= w.today && w.isOpen(day)).length
  const rows: [string, number][] = [
    ['visits', Math.round(sum.visits * 0.86)],
    ['newPatients', Math.round(sum.new * 1.08)],
    ['revenuePerVisit', sum.visits === 0 ? 0 : Math.round((sum.total / sum.visits) * 0.93)],
    ['revisit30', 68.4],
    ['onceRate', 31.2],
    ['perDay', days === 0 ? 0 : Math.round((sum.visits / days) * 8.6) / 10],
  ]
  return rows.map(([metric, median]) => ({ metric, median, n: 7 }))
}

export const pack: DemoPack = {
  tables: (w) => joined(statsTables(w), revenueTables(w, addDays(w.today, -1)), settingTables(w), aiTables(w)),
  rules: {
    ...statsRules,
    ...revenueRules,
    ...settingRules(fail),
    ai_reports: { key: ['hospital_id', 'month'] },
    ai_usage: { key: ['hospital_id', 'month'] },
  },
  rpc: {
    save_dash_days: saveDashDays,
    save_revenue_range: (args, db) => saveRevenue(args, db, fail),
    sales_code_totals: codeTotals,
    sales_day_counts: dayCounts,
    save_stats_rx_groups: ({ groups }, db) => saveGroups(groups, db, fail),
    stats_peer_medians: ({ p_key }, _db, w) => peerMedians(p_key, w),
    auto_upload_inj_group: (_args, db) => db.rows('stats_rx_groups').find(({ name }) => name === INJ_GROUP.name)?.id ?? null,
    // 저절로 올리기: 어제까지 이미 다 올라가 있다 → 할 일 없음(줄 없음)으로 답해 조용히 끝난다
    my_auto_upload_plan: () => [],
    desk_upload_plan: () => [],
  },
  bit: {
    'stats.rows': ({ from, to }, _db, w) => ({ text: statsRows(w, { from: String(from), to: String(to) }) }),
    'revenue.days': ({ from, to }, _db, w) => ({ small: revenueDays(w, { from: String(from), to: String(to) }) }),
  },
  ai: { '/api/ai/report': reportAnswer(monthsReady) },
}
