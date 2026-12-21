import type { StatsRxGroup } from '@/types/rxGroups'
import { pickReportText, type ReportRx } from './periodPick'
import type { PickReport } from './sections/ReportSection'
import { treatmentRows } from './treatmentView'
import { summaryCells, type StatsInput } from './view'

// 보고 탭 '원장님 보고 문장'의 [고른 기간 보고] 글 (stats-restore REQ-17703 AC-17703.3, design.md §4).
// 12-05 개편 전 StatsSections(fafdaa36^)의 topRx · pickReport를 그대로 옮겼다. 순수 셈이고 글은 pickReportText가 정한다

const REPORT_RX = 2

/** 처방 묶음(처방별 추세) 준비된 줄 건수 1 · 2위 — 묶음 이름 · 건수만 */
export function topRx(input: StatsInput, groups: readonly StatsRxGroup[]): ReportRx[] {
  return treatmentRows(input, groups)
    .flatMap((row) => (row.kind === 'ready' ? [{ name: row.group.name, count: row.row.count }] : []))
    .sort((a, b) => b.count - a.count)
    .slice(0, REPORT_RX)
}

/** 고른 기간 보고. 빠른 기간(최근 7 · 30 · 90일 · 12달, range.period가 있음)은 null — 보고 칸에 [고른 기간 보고]가 없다 */
export function pickReport(input: StatsInput, groups: readonly StatsRxGroup[]): PickReport | null {
  const { range } = input
  if (range.period !== null) return null
  return { label: range.label, text: pickReportText(range, summaryCells(input), topRx(input, groups)) }
}
