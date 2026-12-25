'use client'

import { useMemo } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { lackName, type WhoBook } from '@/lib/revenue/deep/who/book'
import { peopleExtremes, peopleRows, peopleTsv, two } from '@/lib/revenue/deep/who/people'
import { DeepCard, HIGH_TAG, LACK_TAG, LOW_TAG, monthText, NONE, NOTE, signedRate, TABLE_WRAP, TH_NUM } from '../parts'
import { CopyTable } from '../CopyTable'

// 환자 한 분(spec stats-deep-who REQ-21203): 달마다 다녀간 사람 수, 한 분이 온 횟수, 한 분당 매출

const HEAD = ['환자', '작년보다 환자', '한 분이 온 횟수', '한 분당 매출', '작년보다 한 분당 매출'] as const

function Change({ rate }: { rate: number | null }) {
  if (rate === null) return NONE
  const flat = truncatedOne(rate) === '0.0'
  return <span className={flat ? '' : rate > 0 ? 'text-positive' : 'text-negative'}>{`${flat ? '' : rate > 0 ? '▲ ' : '▼ '}${signedRate(rate)}`}</span>
}

export function PeopleCard({ book, onToast }: { book: WhoBook; onToast: (text: string) => void }) {
  const rows = useMemo(() => peopleRows(book), [book])
  const marks = useMemo(() => ({ people: peopleExtremes(rows, 'people'), times: peopleExtremes(rows, 'times'), won: peopleExtremes(rows, 'won') }), [rows])
  const tag = (what: keyof typeof marks, month: string) => (
    <>
      {marks[what].high === month && <span className={HIGH_TAG}>최고</span>}
      {marks[what].low === month && <span className={LOW_TAG}>최저</span>}
    </>
  )
  return (
    <DeepCard title="환자 한 분" desc="사람이 줄었나, 덜 자주 오나, 덜 쓰나" action={<CopyTable text={() => peopleTsv(rows)} onToast={onToast} />}>
      <div className={TABLE_WRAP}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th scope="col" className={ds.table.th}>
                달
              </th>
              {HEAD.map((name) => (
                <th key={name} scope="col" className={TH_NUM}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.month} className={ds.table.row}>
                <th scope="row" className={`${ds.table.td} text-left font-semibold`}>
                  {monthText(row.month)}
                  {row.state !== 'ok' && <span className={LACK_TAG}>{lackName(row)}</span>}
                </th>
                <td className={ds.table.tdNum}>
                  {row.people === null ? NONE : `${formatCount(row.people)}명`}
                  {tag('people', row.month)}
                </td>
                <td className={ds.table.tdNum}>
                  <Change rate={row.peopleRate} />
                </td>
                <td className={ds.table.tdNum}>
                  {row.times === null ? NONE : `${two(row.times)}번`}
                  {tag('times', row.month)}
                </td>
                <td className={ds.table.tdNum}>
                  {row.won === null ? NONE : formatWon(row.won)}
                  {tag('won', row.month)}
                </td>
                <td className={ds.table.tdNum}>
                  <Change rate={row.wonRate} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`mt-3 ${NOTE}`}>환자는 그 달에 한 번이라도 온 서로 다른 사람이에요. 한 분이 온 횟수는 내원을, 한 분당 매출은 그 달 매출을 환자 수로 나눴어요.</p>
    </DeepCard>
  )
}
