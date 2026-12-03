import type { StatsChecks } from '@/types/stats'
import { ToneIcon } from '../tabs/StatusLine'
import { CHECK_TITLE, checkLine } from './viewTexts'

// 보는 의원 확인 필요 경고 카드 (stats-snapshot REQ-4204 AC-4204.5, design.md §4 '경고 카드', 시안 docs/mockups/stats-snapshot ?s=check .warn).
// 통계 화면이 상태 한 줄 바로 아래 · 탭 줄 위에 둔다. IncompleteCard와 같은 경고 바탕(role status)이고 아이콘은 상태 줄의 'part' 반달 그림(경고 색)이다.
// 건수가 모두 0이면 그리지 않는다. 글은 viewTexts 한 곳이다

export function SnapshotCheckCard({ checks }: { checks: StatsChecks }) {
  const line = checkLine(checks)
  if (line === null) return null
  return (
    <div role="status" className="mt-4 flex items-start gap-2 rounded-control bg-warning-soft px-4 py-3">
      <ToneIcon tone="part" />
      <div className="min-w-0">
        <p className="text-body font-semibold text-warning">{CHECK_TITLE}</p>
        <p className="mt-0.5 text-body text-ink-2">{line}</p>
      </div>
    </div>
  )
}
