import { ds } from '@/components/ui/classes'
import { lastLine, REVISIT_TEXT, tileTexts } from '@/lib/revisit/text'
import type { RevisitCounts, RevisitRun } from '@/types/revisit'
import { Rich } from './bits'
import { failedAfter, lastOkRun } from './model'

// 마지막 넣기 줄 · 네 칸(spec revisit-sync AC-9705.1 · AC-9705.2 · AC-9705.6, 시안 tiles()). 숫자는 천 단위 쉼표(text.ts)

const TILE = 'rounded-float border px-4 py-3'

/** 마지막 넣기 줄. 없으면 '아직 넣지 않았어요.', 그 뒤 오류로 끝난 넣기가 있으면 칩 '그 뒤로 못 넣음' */
export function LastRun({ runs }: { runs: readonly RevisitRun[] }) {
  const last = lastOkRun(runs)
  if (last === null) return <p className="text-small text-ink-2">{REVISIT_TEXT.notYet}</p>
  return (
    <p className="text-small text-ink-2">
      <Rich parts={lastLine(last)} />
      {failedAfter(runs) && (
        <>
          {' '}
          <span className={`${ds.chip.negative} align-[1px]`}>{REVISIT_TEXT.failedSince}</span>
        </>
      )}
    </p>
  )
}

/** 네 칸: 보낸 분 · 넣은 분(새로) · 고친 분 · 뺀 분(노랑) */
export function RunTiles({ counts }: { counts: RevisitCounts }) {
  return (
    <div className="grid grid-cols-4 gap-3">
      {tileTexts(counts).map((tile) => (
        <div key={tile.label} className={`${TILE} ${tile.warn ? 'border-warning/30 bg-warning-soft/40' : 'border-line'}`}>
          <p className="text-caption font-medium text-muted">{tile.label}</p>
          <p className="mt-0.5 text-title font-semibold tabular-nums text-ink">
            {tile.value}
            <small className="ml-0.5 text-small font-medium text-muted">명</small>
          </p>
          <p className="mt-0.5 text-caption text-muted">{tile.sub}</p>
        </div>
      ))}
    </div>
  )
}
