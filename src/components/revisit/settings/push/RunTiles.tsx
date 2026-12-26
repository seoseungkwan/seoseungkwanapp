import type { CSSProperties } from 'react'
import { ds } from '@/components/ui/classes'
import { lastLine, REVISIT_TEXT, tileTexts } from '@/lib/revisit/text'
import type { RevisitCounts, RevisitRun } from '@/types/revisit'
import { Rich } from './bits'
import { failedAfter, lastOkRun } from './model'

// 마지막 넣기 줄 · 네 칸(spec revisit-sync AC-9705.1 · AC-9705.2 · AC-9705.6, 시안 tiles()). 숫자는 천 단위 쉼표(text.ts)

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

/** 네 칸: 보낸 분 · 넣은 분(새로) · 고친 분 · 뺀 분(주황 테두리). 시안 B 숫자 카드(ui-mockb AC-17208.1) — 첫 칸이 대표, 차례로 떠오른다 */
export function RunTiles({ counts }: { counts: RevisitCounts }) {
  return (
    <div className="grid grid-cols-4 not-print:max-md:grid-cols-2 gap-3">
      {tileTexts(counts).map((tile, i) => (
        <div
          key={tile.label}
          data-track=""
          data-rise=""
          data-featured={i === 0 ? '' : undefined}
          style={{ '--rise-delay': `${160 + i * 83}ms` } as CSSProperties}
          className={`${ds.metric.card} ${i === 0 ? ds.metric.featured : tile.warn ? ds.edge.attention : ds.metric.plain}`}
        >
          <p className={ds.metric.label}>{tile.label}</p>
          <p className={`${ds.metric.number} ${i === 0 ? ds.metric.numberFeatured : ds.metric.numberPlain} tabular-nums`}>
            {tile.value}
            <small className={`${ds.metric.unit} text-muted`}>명</small>
          </p>
          <p className={ds.metric.sub}>{tile.sub}</p>
        </div>
      ))}
    </div>
  )
}
