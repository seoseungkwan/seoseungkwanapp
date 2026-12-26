import { monthShort, ratioOf, ratioText, shortWon, won } from '@/lib/cashbook/format'
import { MATERIAL_ITEM } from '@/lib/cashbook/items'
import { incomeRows, type MonthDiff } from '@/lib/cashbook/month'
import type { MonthSum } from '@/types/cashbook'
import { Change, NUM, Section, SIDE, spentOf, TABLE, TD, TH, TR, UNKNOWN } from './bits'

// '어디에 썼나' 표와 들어온 돈 나눔(specs/cashbook AC-13508.2, 시안 spent · '11월에 들어온 돈')

const share = (part: number | null, whole: number | null) => ratioText(part === null || whole === null ? null : ratioOf(part, whole))

export function CostTable({ sum, gap, prev }: { sum: MonthSum; gap: MonthDiff; prev: string }) {
  const whole = sum.salesHole === null ? sum.sales : null // 덜 찬 매출로 나눈 비율은 틀린 숫자다(AC-13506.7)
  const max = Math.max(0, ...sum.costs.map((c) => c.amount ?? 0))
  const out = spentOf(sum)
  return (
    <Section title="어디에 썼나" side={<p className={SIDE}>많이 쓴 차례</p>}>
      <table className={TABLE}>
        <thead>
          <tr>
            <th scope="col" className={TH}>
              항목
            </th>
            <th className={`${TH} w-1/5 not-print:max-md:hidden`}>
              <span className="sr-only">크기</span>
            </th>
            <th scope="col" className={`${TH} ${NUM}`}>
              금액(원)
            </th>
            <th scope="col" className={`${TH} ${NUM}`}>
              매출에서
            </th>
            <th scope="col" className={`${TH} ${NUM}`}>
              {monthShort(prev)}보다
            </th>
          </tr>
        </thead>
        <tbody>
          {sum.costs.map(({ item, amount }) => (
            <tr key={item} className={TR}>
              <th scope="row" className={`${TD} ${item === MATERIAL_ITEM ? 'font-semibold!' : ''}`}>
                {item}
              </th>
              <td className={`${TD} not-print:max-md:hidden`}>
                <span aria-hidden="true" className="block h-2 min-w-24 bg-canvas">
                  {amount === null ? null : <span className="block h-2 bg-chart-3" style={{ width: `${max === 0 ? 0 : (amount / max) * 100}%` }} />}
                </span>
              </td>
              <td className={`${TD} ${NUM}`}>{amount === null ? <span className="text-muted">아직 없음</span> : won(amount)}</td>
              <td className={`${TD} ${NUM} text-muted`}>{share(amount, whole)}</td>
              <td className={`${TD} ${NUM}`}>
                <CostChange gap={gap.costs[item] ?? null} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="[&_*]:border-b-0 [&_*]:font-semibold">
          <tr className="border-t border-line-strong">
            <th scope="row" className={TD}>
              합계
            </th>
            <td className={`${TD} not-print:max-md:hidden`} />
            <td className={`${TD} ${NUM}`}>{out === null ? UNKNOWN : won(out)}</td>
            <td className={`${TD} ${NUM}`}>{share(out, whole)}</td>
            <td className={TD} />
          </tr>
        </tfoot>
      </table>
    </Section>
  )
}

function CostChange({ gap }: { gap: number | null }) {
  if (gap === null || gap === 0) return <span className="text-muted">{gap === null ? UNKNOWN : '같음'}</span>
  return <Change gap={gap} text={shortWon(Math.abs(gap))} upIsBad />
}

export function IncomeTable({ sum }: { sum: MonthSum }) {
  return (
    <Section title={`${monthShort(sum.month)}에 들어온 돈`} className="mt-6 border-t border-line pt-5">
      <table className={TABLE}>
        <tbody>
          {incomeRows(sum).map(({ name, amount }) => (
            <tr key={name} className={TR}>
              <th scope="row" className={TD}>
                {name}
              </th>
              <td className={`${TD} ${NUM}`}>{amount === null ? UNKNOWN : won(amount)}</td>
              <td className={`${TD} ${NUM} w-20 text-muted`}>{share(amount, sum.income)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  )
}
