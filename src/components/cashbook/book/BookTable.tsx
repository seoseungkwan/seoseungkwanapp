'use client'

import { ds } from '@/components/ui/classes'
import { monthOf } from '@/lib/analytics/dates'
import { SOURCE_TEXT } from '@/lib/cashbook/book'
import { dayName, dayTitle, won } from '@/lib/cashbook/format'
import type { BookRow, Cashbook, CashSay } from '@/types/cashbook'
import { ROW_BUTTON } from './fields'
import { useSend } from './useSend'

// 장부 표(specs/cashbook AC-13509.3, 시안 .book): 날마다 한 묶음. 매출 줄은 단추가 없고, 다른 탭에서 온 줄은 [빼기], 직접 적은 줄은 [고치기] · [지우기]

const HEAD = 'h-10 border-b border-line bg-field px-3 not-print:max-md:px-1.5 font-medium whitespace-nowrap text-ink-2'
const TH = `${HEAD} text-left`
// 폰은 두 금액 칸까지 한눈에 보이게 칸을 좁힌다(앞자리만 보이면 다른 금액으로 읽힌다, phone-text AC-21704.11)
const TD = 'h-11 px-3 not-print:max-md:px-1.5 py-2'
const ACTS = 'h-11 px-3 text-right whitespace-nowrap'
const NUM = `${TD} text-right whitespace-nowrap tabular-nums`

type BookTableProps = {
  label: string
  days: readonly { day: string; rows: BookRow[] }[]
  /** 방금 넣은 줄(잠깐 옅은 색) */
  freshId: string | undefined
  onSkip: Cashbook['toggleSkip']
  onEdit(row: BookRow): void
  onDelete(row: BookRow): void
  say: CashSay
}

export function BookTable({ label, days, freshId, onSkip, onEdit, onDelete, say }: BookTableProps) {
  const lastRow = days.at(-1)?.rows.at(-1)
  return (
    <div className={`relative ${ds.table.wrap}`}>
      <table aria-label={label} className={ds.table.table}>
        <thead>
          <tr>
            <th scope="col" className={`w-[18%] ${TH}`}>
              항목
            </th>
            <th scope="col" className={TH}>
              내용
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              들어온 돈
            </th>
            <th scope="col" className={`${HEAD} text-right`}>
              나간 돈
            </th>
            <th scope="col" className={TH}>
              어디서 왔나
            </th>
            <th scope="col" className={TH}>
              <span className="sr-only">고치기 · 지우기 · 빼기</span>
            </th>
          </tr>
        </thead>
        {days.map(({ day, rows }) => (
          <tbody key={day}>
            <tr>
              <th scope="rowgroup" colSpan={6} className="h-9 border-b border-line bg-canvas px-3 text-left font-semibold text-ink">
                {dayTitle(day)}
              </th>
            </tr>
            {rows.map((row) => {
              const off = row.skipped ? 'text-muted line-through' : ''
              const name = `${dayName(row.day)} ${row.item} ${row.text}`
              return (
                <tr key={row.key} className={`${row.lineId !== null && row.lineId === freshId ? 'bg-accent-soft' : 'hover:bg-hover'} ${row === lastRow ? '' : '*:border-b *:border-line'}`}>
                  <td className={`${TD} not-print:max-md:min-w-16 ${off || 'text-ink'}`}>
                    {row.item}
                    {row.skipped ? <span className="sr-only">뺀 줄</span> : null}
                  </td>
                  <td className={`${TD} not-print:max-md:min-w-22 wrap-anywhere ${off || 'text-ink'}`}>{row.text}</td>
                  <td className={`${NUM} ${off || 'text-ink'}`}>{row.kind === 'in' ? won(row.amount) : ''}</td>
                  <td className={`${NUM} ${off || 'text-ink'}`}>{row.kind === 'out' ? won(row.amount) : ''}</td>
                  <td className={`${TD} whitespace-nowrap ${off || 'text-muted'}`}>
                    {row.source === 'own' ? <span className={ds.chip.accent}>{SOURCE_TEXT.own}</span> : SOURCE_TEXT[row.source]}
                  </td>
                  <td className={ACTS}>
                    {row.source === 'own' ? (
                      <>
                        <button type="button" aria-label={`${name} 고치기`} onClick={() => onEdit(row)} className={ROW_BUTTON}>
                          고치기
                        </button>{' '}
                        <button type="button" aria-label={`${name} 지우기`} onClick={() => onDelete(row)} className={ROW_BUTTON}>
                          지우기
                        </button>
                      </>
                    ) : row.source === 'sales' ? null : (
                      <SkipButton row={row} name={name} onSkip={onSkip} say={say} />
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        ))}
        {days.length === 0 ? (
          <tbody>
            <tr>
              <td colSpan={6} className={`${TD} text-muted`}>
                보일 줄이 없어요.
              </td>
            </tr>
          </tbody>
        ) : null}
      </table>
    </div>
  )
}

function SkipButton({ row, name, onSkip, say }: { row: BookRow; name: string } & Pick<BookTableProps, 'onSkip' | 'say'>) {
  const { busy, send } = useSend(say)
  const act = row.skipped ? '다시 넣기' : '빼기'
  return (
    <button
      type="button"
      aria-label={`${name} ${act}`}
      aria-busy={busy || undefined}
      onClick={() => void send(() => onSkip({ month: monthOf(row.day), key: row.key }, !row.skipped), row.skipped ? '다시 넣었어요' : '장부에서 뺐어요')}
      className={ROW_BUTTON}
    >
      {act}
    </button>
  )
}
