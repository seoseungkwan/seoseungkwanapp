'use client'

import { useId, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { monthOf } from '@/lib/analytics/dates'
import { activeFixed, endFixed, payDayText, type ActiveFixed } from '@/lib/cashbook/fixed'
import { monthName, won } from '@/lib/cashbook/format'
import type { Cashbook, CashData, CashFixed, CashSay } from '@/types/cashbook'
import { ROW_BUTTON } from '../book/fields'
import { DELETED } from '../book/useSend'
import { AskDelete } from '../parts/AskDelete'
import { FixedDialog } from './FixedDialog'

// 달마다 나가는 돈 화면(specs/cashbook REQ-13510, design.md §6 · §9, 시안 docs/mockups/cashbook의 fixed()):
// 왼쪽은 지금 쓰는 항목 표와 합계, 오른쪽은 다른 탭에서 저절로 들어오는 것 네 가지다

const AUTO = [
  { name: '매출', text: '통계에 저장된 날마다 매출', when: '날마다' },
  { name: '직원 급여', text: '직원 탭 [급여]에 적은 금액 + 병원 부담분', when: '급여를 저장하면' },
  { name: '재료비', text: '재고 탭에서 넣은 거래명세서 금액', when: '입고를 저장하면' },
  { name: '자잘한 지출', text: '수납일지에 적은 그날 지출', when: '날마다' },
]

const HEAD = 'h-10 border-b border-line bg-field px-3 font-medium whitespace-nowrap text-ink-2'
const TH = `${HEAD} text-left`
const TD = 'h-11 px-3 py-2'
const ACTS = 'h-11 pl-3 text-right whitespace-nowrap'
const SUM = 'h-11 border-t border-line-strong px-3 font-semibold text-ink'

type FixedViewProps = { data: CashData; month: string; today: string; book: Cashbook; say: CashSay }

export function FixedView({ data, month, today, book, say }: FixedViewProps) {
  const listId = useId()
  const autoId = useId()
  const [open, setOpen] = useState<{ act: 'edit'; row: ActiveFixed | null } | { act: 'delete'; fixed: CashFixed } | null>(null)
  const thisMonth = monthOf(today)
  const rows = activeFixed(data.fixed, thisMonth)

  async function remove(fixed: CashFixed, everything: boolean) {
    const ended = everything ? 'delete' : endFixed(fixed, thisMonth)
    if (ended === 'delete') return book.deleteFixed(fixed.id)
    const { id, ...input } = ended.fixed
    return book.saveFixed(input, id)
  }

  return (
    <div className="grid grid-cols-[minmax(0,7fr)_minmax(0,5fr)] not-print:max-md:grid-cols-1 gap-x-12 gap-y-8">
      <section aria-labelledby={listId} className="min-w-0">
        <div className="mb-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <h2 id={listId} className="text-subtitle font-semibold text-ink">
              달마다 나가는 돈
            </h2>
            <p className="text-small text-muted">한 번 적어 두면 매달 저절로 장부에 들어가요. 금액이 바뀌면 그 달부터 바꿔요.</p>
          </div>
          <button type="button" onClick={() => setOpen({ act: 'edit', row: null })} className={ds.button.secondarySmall}>
            항목 더하기
          </button>
        </div>
        {/* 오른쪽 4px은 끝 단추의 초점 고리 자리 */}
        <div className={`relative -mr-1 pr-1 ${ds.table.wrap}`}>
          <table aria-labelledby={listId} className={ds.table.table}>
            <thead>
              <tr>
                <th scope="col" className={TH}>
                  항목
                </th>
                <th scope="col" className={`${HEAD} text-right`}>
                  한 달 금액(원)
                </th>
                <th scope="col" className={TH}>
                  나가는 날
                </th>
                <th scope="col" className={TH}>
                  언제부터
                </th>
                <th scope="col" className={TH}>
                  메모
                </th>
                <th scope="col" className={TH}>
                  <span className="sr-only">고치기 · 지우기</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const { fixed, step, next } = row
                return (
                  <tr key={fixed.id} className="*:border-b *:border-line hover:bg-hover last:*:border-b-0">
                    <td className={`${TD} not-print:max-md:min-w-24 text-ink`}>{fixed.name}</td>
                    <td className={`${TD} text-right whitespace-nowrap tabular-nums text-ink`}>{won(step.amount)}</td>
                    <td className={`${TD} whitespace-nowrap text-ink`}>{payDayText(fixed.payDay)}</td>
                    <td className={`${TD} text-muted`}>
                      <p className="whitespace-nowrap">{monthName(step.from)}</p>
                      {next === null ? null : <p className="min-w-24">{`${monthName(next.from)}부터 ${won(next.amount)}원`}</p>}
                    </td>
                    <td className={`${TD} min-w-24 wrap-anywhere text-muted`}>{fixed.memo}</td>
                    <td className={ACTS}>
                      <button type="button" aria-label={`${fixed.name} 고치기`} onClick={() => setOpen({ act: 'edit', row })} className={ROW_BUTTON}>
                        고치기
                      </button>{' '}
                      <button type="button" aria-label={`${fixed.name} 지우기`} onClick={() => setOpen({ act: 'delete', fixed })} className={ROW_BUTTON}>
                        지우기
                      </button>
                    </td>
                  </tr>
                )
              })}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className={`${TD} text-muted`}>
                    아직 적은 항목이 없어요. [항목 더하기]를 눌러 월세부터 적어 주세요.
                  </td>
                </tr>
              ) : null}
            </tbody>
            {rows.length === 0 ? null : (
              <tfoot>
                <tr>
                  <td className={SUM}>합계</td>
                  <td className={`${SUM} text-right whitespace-nowrap tabular-nums`}>{won(rows.reduce((sum, { step }) => sum + step.amount, 0))}</td>
                  <td colSpan={4} className={SUM} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p className="mt-2 text-small text-muted">4대보험 병원 부담분을 직원 탭에 적었으면 여기에는 빼고 적어요.</p>
      </section>

      <section aria-labelledby={autoId} className="min-w-0">
        <div className="mb-2">
          <h2 id={autoId} className="text-subtitle font-semibold text-ink">
            저절로 들어오는 것
          </h2>
          <p className="text-small text-muted">다른 탭에 이미 적은 돈은 다시 적지 않아요.</p>
        </div>
        <ul className="list-none">
          {AUTO.map(({ name, text, when }) => (
            <li key={name} className="flex items-center gap-3 border-b border-line py-3 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="text-body font-semibold text-ink">{name}</p>
                <p className="text-small text-muted">{text}</p>
              </div>
              <span className="shrink-0 text-body text-muted">{when}</span>
            </li>
          ))}
        </ul>
      </section>

      {open?.act === 'edit' ? <FixedDialog row={open.row} month={month} today={today} book={book} say={say} onClose={() => setOpen(null)} /> : null}
      {open?.act === 'delete' ? (
        <AskDelete
          title={`${open.fixed.name} 항목을 지울까요?`}
          text="이번 달부터 장부에 안 들어가요. 지난달까지 들어간 기록은 그대로 남아요."
          check="지난달까지 들어간 것도 모두 지우기"
          onClose={() => setOpen(null)}
          onDelete={async (everything) => {
            const result = await remove(open.fixed, everything)
            if (result === 'ok') say(DELETED)
            return result
          }}
        />
      ) : null}
    </div>
  )
}
