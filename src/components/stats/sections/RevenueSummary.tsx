'use client'

import type { RevenueCell } from '@/components/stats/revenueView'
import { goText, SUMMARY_JUMPS, type TabJump } from '@/components/stats/tabs/statsTabs'
import { StatsCard } from './parts'
import { LINK_CELL, LINK_GAP, LINK_LINE, SummaryCell } from './SummaryCell'

// 매출 요약 (bit-total REQ-6904 AC-6904.1·AC-6904.4, design.md 2절. 처음 만든 것은 first90 REQ-4408, 시안 docs/mockups/first90/redesign.html #s-sum-rev).
// 환자 요약 바로 뒤의 큰 카드: h2 "매출 요약" + 옆 글 → 칸 둘(총매출 · 건당 진료비). 스위치·꼬리표·바꿀 때 강조가 없다.
// 칸 값·글은 revenueView(revenueCells)가 센다.
// onJump(stats-tabs AC-9107.1·9107.2)를 주면 칸이 누르면 매출 탭으로 가는 단추다: 총매출 → 카드 안 탭 '매출 추이', 건당 진료비 → '건당 진료비'

const TITLE = '매출 요약'
const DESC = '총진료비 · 수납한 날 기준'
// PC 5칸 격자에 3 : 2(사이 세로 선). 768px 미만은 총매출 한 줄 아래 건당 진료비 한 줄(사이 가로 선)이다
const GRID = 'grid grid-cols-5 max-md:grid-cols-1'
const CELL: Record<RevenueCell['key'], string> = {
  total: 'col-span-3 pr-5 max-md:col-span-1 max-md:border-b max-md:border-st-line max-md:pr-0 max-md:pb-3',
  perVisit: 'col-span-2 border-l border-st-line px-5 max-md:col-span-1 max-md:border-l-0 max-md:px-0 max-md:pt-3',
}
// 누르는 칸: 3 : 2 그대로 · 칸 틈 8px · 안쪽 여백 · 건당 진료비 왼쪽 틈 안 세로 선(SummaryCell LINK_*, 시안 .scell)
const LINK_GRID = `${GRID} ${LINK_GAP}`
const LINK_CELLS: Record<RevenueCell['key'], string> = {
  total: `col-span-3 ${LINK_CELL} max-md:col-span-1`,
  perVisit: `col-span-2 ${LINK_CELL} ${LINK_LINE} max-md:col-span-1`,
}

export function RevenueSummary({ cells, onJump }: { cells: readonly RevenueCell[]; onJump?: (jump: TabJump) => void }) {
  return (
    <StatsCard title={TITLE} desc={DESC}>
      <div className={onJump ? LINK_GRID : GRID}>
        {cells.map((cell) => {
          const jump = SUMMARY_JUMPS[cell.key]
          return (
            <SummaryCell
              key={cell.key}
              label={cell.label}
              hint={cell.hint}
              value={cell.tone === 'none' ? null : cell.value}
              unit={cell.unit}
              size={cell.key === 'total' ? 'xl' : 'base'}
              lines={cell.delta === null ? [] : [{ dir: cell.delta.dir, text: cell.delta.text, tail: cell.delta.srText }]}
              neutral={cell.key === 'perVisit'}
              notes={cell.notes}
              className={onJump ? LINK_CELLS[cell.key] : `${CELL[cell.key]} rounded-st-sm`}
              go={onJump ? { text: goText(jump.tab), onGo: () => onJump(jump) } : undefined}
            />
          )
        })}
      </div>
    </StatsCard>
  )
}
