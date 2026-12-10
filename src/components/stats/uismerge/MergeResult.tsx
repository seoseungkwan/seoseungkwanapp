'use client'

import { useId } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { ErrorCode } from '@/types/errors'
import { countsText, missingRows, resultRows, type UisMergeChip, type UisMergeResult, type UisResultRow } from './rows'
import { UM_CHIP, UM_MEMORY, UM_MISSING_DESC, UM_MISSING_HEAD, UM_RETRY_SAVE, umResultHead } from './texts'

// 방금 넣은 파일 결과 · 아직 없는 파일 · 메모리 줄(spec uis-merge AC-11102.2~5 · 8, AC-11107.2, AC-11108.10, 시안 resultsHtml() · .res · .miss · .memo).
// 줄 모양은 지금 대시보드 칸 결과(components/uisarang/UisResult.tsx — 고치지 않음)를 따르고, 종류 글 · 묶음 · 칩 · 아래 카드는 rows.ts가 정한다.
// 머리 n과 셈 n은 모두 파일 수다. 번 전체 오류(E-UIS-MERGE-BIG · E-UIS-TOO-MANY · E-ANALYZE-*)면 오류 카드만 그린다.
// 아직 없는 파일은 펼친 모양에서만(showMissing), 메모리 줄은 결과가 있을 때 맨 아래

const CHIP_CLASS: Record<UisMergeChip, string> = {
  saved: ds.chip.positive,
  refused: ds.chip.negative,
  skipped: ds.chip.neutral,
  failed: ds.chip.negative,
}

function Row({ row }: { row: UisResultRow }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-b border-line px-4 py-2.5 last:border-b-0">
      <div className="min-w-0">
        <p className="text-body font-semibold text-ink [overflow-wrap:anywhere]">{row.name}</p>
        <p className="text-small text-muted">{row.kind}</p>
      </div>
      <span className={`${CHIP_CLASS[row.chip]} mt-0.5 self-start whitespace-nowrap`}>{UM_CHIP[row.chip]}</span>
      {row.below.length > 0 && (
        <div className="col-span-2 grid gap-2">
          {row.below.map((below, i) =>
            below.type === 'error' ? (
              <ErrorCard key={i} code={below.code} detail={below.detail} />
            ) : (
              <p key={i} className="text-small text-ink-2">
                {below.text}
              </p>
            ),
          )}
        </div>
      )}
    </li>
  )
}

type Props = {
  result: UisMergeResult | null
  error: ErrorCode | null
  showMissing: boolean
  busy: boolean
  retrySave: () => void
}

export function MergeResult({ result, error, showMissing, busy, retrySave }: Props) {
  const headId = useId()
  const missingId = useId()
  if (error !== null) return <ErrorCard code={error} />
  if (result === null) return null
  const rows = resultRows(result.files, result.notices, result.today)
  const missing = showMissing ? missingRows(result.files.map((file) => file.result), result.coverage, result.today) : []
  const saveFailed = result.files.some((file) => file.failed)

  return (
    <>
      <div className="min-w-0 rounded-control border border-line bg-surface">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line px-4 py-3">
          <p id={headId} className="text-body font-semibold text-ink">
            {umResultHead(result.files.length)}
          </p>
          <p className="text-small text-muted">{countsText(result.files)}</p>
        </div>
        <ul aria-labelledby={headId} className="list-none">
          {rows.map((row) => (
            <Row key={row.files[0]} row={row} />
          ))}
        </ul>
      </div>
      {saveFailed && (
        <div>
          <ErrorCard code="E-UIS-SAVE-FAILED" />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" className={ds.button.secondarySmall} disabled={busy} onClick={retrySave}>
              {UM_RETRY_SAVE}
            </button>
          </div>
        </div>
      )}
      {missing.length > 0 && (
        <div role="group" aria-labelledby={missingId} className="grid gap-1.5 rounded-control bg-warning-soft px-4 py-3">
          <p id={missingId} className="text-body font-semibold text-ink">
            {UM_MISSING_HEAD}
          </p>
          <p className="text-small text-ink-2">{UM_MISSING_DESC}</p>
          <ul className="grid list-none gap-0.5">
            {missing.map((row) => (
              <li key={row.key} className="text-small text-ink">
                {row.label} <span className="text-ink-2">· {row.dayText}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="flex items-start gap-2 text-small text-ink-2">
        <Icon name="info" size={16} className="mt-0.5 shrink-0 text-muted" />
        <span>{UM_MEMORY}</span>
      </p>
    </>
  )
}
