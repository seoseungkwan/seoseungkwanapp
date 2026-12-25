'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { ds } from '@/components/ui/classes'
import { shownOf, type WhoBook } from '@/lib/revenue/deep/who/book'
import { ageMoves, agesTsv } from '@/lib/revenue/deep/who/people'
import { DeepCard, GapBar, monthText, NOTE, Seg, SELECT, signedPeople, TABLE_WRAP, TH_NUM } from '../parts'
import { CopyTable } from './CopyTable'

// 늘고 준 나이대(spec stats-deep-who REQ-21204): 나이 차례 그대로. 줄을 모두 더하면 환자 수 차이와 1명까지 같다

const AGAINST = [
  { id: 'year', name: '작년 같은 달' },
  { id: 'month', name: '지난달' },
] as const
const HEAD = ['환자', '차지하는 비율', '차이'] as const

function Row({ name, people, share = '', gap }: { name: string; people: string; share?: string; gap: ReactNode }) {
  return (
    <tr className={ds.table.row}>
      <th scope="row" className={`${ds.table.td} text-left font-semibold`}>
        {name}
      </th>
      <td className={ds.table.tdNum}>{people}</td>
      <td className={ds.table.tdNum}>{share}</td>
      <td className={ds.table.tdNum}>{gap}</td>
    </tr>
  )
}

export function AgeMovesCard({ book, onToast }: { book: WhoBook; onToast: (text: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null)
  const [against, setAgainst] = useState<(typeof AGAINST)[number]['id']>('year')
  const months = shownOf(book).map(({ month }) => month)
  const month = picked !== null && months.includes(picked) ? picked : months[0]!
  const view = useMemo(() => ageMoves(book, month, against), [book, month, against])
  const both = (from: number, to: number) => `${formatCount(from)}명 → ${formatCount(to)}명`
  return (
    <DeepCard
      title="늘고 준 나이대"
      action={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <select aria-label="달" value={month} onChange={(event) => setPicked(event.target.value)} className={SELECT}>
            {months.map((one) => (
              <option key={one} value={one}>
                {monthText(one)}
              </option>
            ))}
          </select>
          <Seg label="견줄 때" items={AGAINST} value={against} onPick={setAgainst} />
          {!('lack' in view) && <CopyTable text={() => agesTsv(view, month)} onToast={onToast} />}
        </span>
      }
    >
      {'lack' in view ? (
        <p className="text-body text-st-ink-2">{`${view.lack.map(monthText).join(' · ')} 숫자가 없어 견주지 않아요`}</p>
      ) : (
        <>
          <p className="mb-3 text-body font-semibold break-keep text-st-ink">{`${monthText(month)} 환자 ${formatCount(view.now)}명, ${monthText(view.other)}보다 ${signedPeople(view.now - view.before)}`}</p>
          <div className={TABLE_WRAP}>
            <table className={ds.table.table}>
              <thead>
                <tr>
                  <th scope="col" className={ds.table.th}>
                    나이대
                  </th>
                  {HEAD.map((name) => (
                    <th key={name} scope="col" className={TH_NUM}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.rows.map(({ name, from, to, fromShare, toShare }) => (
                  <Row
                    key={name}
                    name={name}
                    people={both(from, to)}
                    share={`${truncatedOne(fromShare)}% → ${truncatedOne(toShare)}%`}
                    gap={<GapBar value={to - from} max={Math.max(...view.rows.map((row) => Math.abs(row.to - row.from)))} text={signedPeople(to - from)} room="min-w-16" />}
                  />
                ))}
                <Row name="모두" people={both(view.before, view.now)} gap={<GapBar value={view.now - view.before} max={0} text={signedPeople(view.now - view.before)} room="min-w-16" />} />
              </tbody>
            </table>
          </div>
          <p className={`mt-3 ${NOTE}`}>나이는 그 달 끝 날 기준 만 나이예요.</p>
        </>
      )}
    </DeepCard>
  )
}
