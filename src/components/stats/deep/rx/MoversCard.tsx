'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { formatCount } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { monthOf } from '@/lib/analytics/dates'
import type { RxBook, RxSum, RxUnit } from '@/lib/revenue/deep/rx/book'
import { moverRanges, moversOf, type Change, type Move, type MoversView } from '@/lib/revenue/deep/rx/movers'
import { valueOf } from '@/lib/revenue/deep/rx/table'
import { DeepCard, monthText, NONE, NOTE, periodText, Seg, SELECT, signedWon, TABLE_WRAP, TH_NUM } from '../parts'

// 늘고 준 처방(spec stats-deep-rx REQ-21103): 금액 차이를 건수가 달라진 몫과 한 건 값이 달라진 몫으로. 보이는 줄 + 그 밖 = 실제 차이

const MONTHS = 13
const AGAINST = [
  { id: 'year', name: '작년 같은 달' },
  { id: 'month', name: '지난달' },
] as const
const TAG = 'ml-1.5 inline-flex h-5 items-center rounded-full bg-st-h0 px-1.5 text-caption font-medium whitespace-nowrap text-st-muted'
const HEAD = ['건수', '한 건 값', '건수가 달라진 몫', '한 건 값이 달라진 몫', '금액 차이'] as const
const tone = (won: number) => (won === 0 ? '' : won > 0 ? 'text-positive' : 'text-negative')

const priceText = (sum: RxSum) => {
  const price = valueOf(sum, null, 'price')
  return price === null ? NONE : formatWon(price)
}

/** 가운데 0에서 좌우로 뻗는 막대 + 부호 붙은 금액 */
function Gap({ won, max }: { won: number; max: number }) {
  const width = `${max === 0 ? 0 : ((Math.abs(won) / max) * 100).toFixed(1)}%`
  return (
    <span className="flex items-center justify-end gap-3">
      {max > 0 && (
        <span aria-hidden="true" className="grid h-2.5 w-36 grid-cols-2">
          <span className="flex justify-end border-r border-st-line-2">{won < 0 && <span className="h-2.5 rounded-tag bg-negative" style={{ width }} />}</span>
          <span className="flex">{won > 0 && <span className="h-2.5 rounded-tag bg-positive" style={{ width }} />}</span>
        </span>
      )}
      <span className={`min-w-28 font-semibold ${tone(won)}`}>{signedWon(won)}</span>
    </span>
  )
}

function Row({ name, count = '', price = '', change, max = 0, strong = false }: { name: ReactNode; count?: string; price?: string; change: Change; max?: number; strong?: boolean }) {
  const td = strong ? `${ds.table.tdNum} font-semibold` : ds.table.tdNum
  return (
    <tr className={ds.table.row}>
      <th scope="row" className={`${ds.table.td} text-left font-semibold`}>
        {name}
      </th>
      <td className={td}>{count}</td>
      <td className={td}>{price}</td>
      <td className={td}>{signedWon(change.byCount)}</td>
      <td className={td}>{signedWon(change.byPrice)}</td>
      <td className={td}>
        <Gap won={change.won} max={max} />
      </td>
    </tr>
  )
}

function Section({ title, moves, unit, max }: { title: string; moves: readonly Move[]; unit: RxUnit; max: number }) {
  if (moves.length === 0) return null
  return (
    <tbody>
      <tr>
        <th scope="rowgroup" colSpan={HEAD.length + 1} className="h-9 border-b border-line bg-st-h0 px-6 text-left text-small font-semibold text-st-ink-2">
          {title}
        </th>
      </tr>
      {moves.map((move) => (
        <Row
          key={move.key}
          name={
            <>
              {unit.nameOf(move.key)}
              {move.from.count === 0 && <span className={TAG}>앞에는 없음</span>}
              {move.to.count === 0 && <span className={TAG}>이번엔 없음</span>}
            </>
          }
          count={`${formatCount(move.from.count)}건 → ${formatCount(move.to.count)}건`}
          price={`${priceText(move.from)} → ${priceText(move.to)}`}
          change={move}
          max={max}
        />
      ))}
    </tbody>
  )
}

function MoversTable({ view, unit, what }: { view: MoversView; unit: RxUnit; what: string }) {
  const max = Math.max(0, ...[...view.up, ...view.down].map(({ won }) => Math.abs(won)))
  return (
    <div className={TABLE_WRAP}>
      <table className={ds.table.table}>
        <thead>
          <tr>
            <th scope="col" className={ds.table.th}>
              {what}
            </th>
            {HEAD.map((name) => (
              <th key={name} scope="col" className={TH_NUM}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <Section title={`많이 늘어난 ${what}`} moves={view.up} unit={unit} max={max} />
        <Section title={`많이 줄어든 ${what}`} moves={view.down} unit={unit} max={max} />
        <tbody className="border-t border-line-strong">
          {view.rest.kinds > 0 && <Row name={`그 밖 ${view.rest.kinds}가지`} change={view.rest} />}
          <Row name="모두" change={view.total} strong />
        </tbody>
      </table>
    </div>
  )
}

export function MoversCard({ book, unit }: { book: RxBook; unit: RxUnit }) {
  const [picked, setPicked] = useState<string | null>(null)
  const [against, setAgainst] = useState<(typeof AGAINST)[number]['id']>('year')
  const months = book.months.slice(0, MONTHS)
  const month = picked !== null && months.includes(picked) ? picked : monthOf(book.end)
  const ranges = useMemo(() => moverRanges(month, against, book.end), [month, against, book.end])
  const view = useMemo(() => moversOf(book, ranges, unit), [book, ranges, unit])
  const grouped = unit.by === 'group'
  const what = grouped ? '묶음' : '처방'
  return (
    <DeepCard
      title="늘고 준 처방"
      desc="건수 때문인지 한 건 값 때문인지"
      action={
        <span className="flex items-center gap-2">
          <select aria-label="달" value={month} onChange={(event) => setPicked(event.target.value)} className={SELECT}>
            {months.map((one) => (
              <option key={one} value={one}>
                {monthText(one)}
              </option>
            ))}
          </select>
          <Seg label="견줄 때" items={AGAINST} value={against} onPick={setAgainst} />
        </span>
      }
    >
      {'lack' in view ? (
        <p className="text-body text-st-ink-2">
          {view.absent
            ? `${monthText(monthOf(ranges.before.from))}은 저장된 숫자가 없어 견주지 않아요`
            : `${periodText(ranges.now)} · ${periodText(ranges.before)}에 처방을 모르는 날이 ${view.lack}일 있어 견주지 않아요`}
        </p>
      ) : (
        <>
          <p className="mb-3 text-body font-semibold break-keep text-st-ink">{`${periodText(ranges.now)} 처방 금액 ${formatWon(view.now)}, ${periodText(ranges.before)}보다 ${signedWon(view.now - view.before)}`}</p>
          <MoversTable view={view} unit={unit} what={what} />
          <p className={`mt-3 ${NOTE}`}>
            {view.blind > 0 && `금액을 모르는 처방 ${view.blind}가지는 빼고 견줬어요. `}
            줄마다 두 몫을 더하면 금액 차이이고, 모든 줄을 더하면 처방 금액 차이와 1원까지 같아요.
            {grouped && ' 묶음 안에서 비싼 처방이 늘어도 한 건 값이 달라진 몫에 들어가요.'}
          </p>
        </>
      )}
    </DeepCard>
  )
}
