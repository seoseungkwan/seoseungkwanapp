import { ds } from '@/components/ui/classes'
import { RECORD_HEADS, recordRow, REVISIT_TEXT } from '@/lib/revisit/text'
import type { RevisitRun } from '@/types/revisit'

// 최근 기록 표(spec revisit-sync AC-9705.5 · AC-9705.6, 시안 records()). 새것부터 서버가 준 10줄, 숫자 칸 오른쪽 맞춤 · 쉼표.
// 표는 PC 폭이고 좁으면 표 칸만 옆으로 밀린다(ds.table.wrap). 오류로 끝난 줄은 앞 세 칸 + 여섯 칸 합친 칸(빨강)

const CELL = 'h-10 whitespace-nowrap border-b border-line px-3 first:pl-0'
const TH = `${CELL} font-medium text-muted`
const TD = `${CELL} text-ink`
const TD_SUB = `${CELL} text-ink-2`
const TD_NUM = `${CELL} text-right tabular-nums text-ink`
// 오류 줄 칸은 색을 주지 않는다(줄의 text-negative를 따른다)
const TD_FAIL = CELL
const TD_FAIL_NOTE = 'h-10 whitespace-nowrap border-b border-line pr-3 pl-10'

export function RunRecords({ runs, today }: { runs: readonly RevisitRun[]; today: string }) {
  return (
    <div className="grid gap-1.5">
      <h4 className="text-body font-semibold text-ink">최근 기록</h4>
      <div className={ds.table.wrap}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              {RECORD_HEADS.map((head, i) => (
                <th key={head} scope="col" className={`${TH} ${i >= 3 ? 'text-right' : 'text-left'}`}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const row = recordRow(run, today)
              if (row.fail) {
                return (
                  <tr key={run.id} className="text-negative">
                    {row.cells.map((cell, i) => (
                      <td key={i} className={TD_FAIL}>
                        {cell}
                      </td>
                    ))}
                    <td colSpan={6} className={TD_FAIL_NOTE}>
                      {row.note}
                    </td>
                  </tr>
                )
              }
              return (
                <tr key={run.id}>
                  {row.cells.map((cell, i) => (
                    <td key={i} className={i === 0 ? TD : i < 3 ? TD_SUB : TD_NUM}>
                      {cell}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-caption text-muted">{REVISIT_TEXT.recordsNote}</p>
    </div>
  )
}
