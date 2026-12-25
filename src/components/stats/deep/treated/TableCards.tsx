'use client'

import { useMemo } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { AGAINST_NAMES, canCompare, type Pair, type TreatedView } from '@/lib/revenue/deep/treated/book'
import { freshTsv, freshView, peopleTsv, peopleView } from '@/lib/revenue/deep/treated/people'
import { REASON_NAMES, reasonsTsv, reasonView } from '@/lib/revenue/deep/treated/reasons'
import { two } from '@/lib/revenue/deep/who/people'
import { CopyTable } from '../CopyTable'
import { moreText, NumberTable, type NumberCell, type NumberColumn } from '../daily/NumberTable'
import { DeepCard, GapBar, NONE, NOTE, signedRate } from '../parts'
import { cantCompare, shortMonth } from './text'

// 치료받은 분 표 셋(spec stats-deep-people): 건수가 왜 달라졌나(REQ-21403) · 치료마다 받은 분(REQ-21404) · 신환이 처음 온 날 받은 치료(REQ-21405)

export type TreatedCardProps = { view: TreatedView; pair: Pair; onToast: (text: string) => void }

const BLANK: NumberCell = { text: '' }
const cell = (value: number | null, text: (n: number) => string): NumberCell => ({ text: value === null ? NONE : text(value) })
const people = (n: number) => `${formatCount(n)}명`
const per100 = (n: number) => `${truncatedOne(n)}명`
const items = (n: number) => `${formatCount(n)}건`
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '')
const signedItems = (n: number) => `${sign(n)}${formatCount(Math.abs(n))}건`
const strong = (value: number | null, text: (n: number) => string): NumberCell => ({ text: value === null ? NONE : <b className="font-semibold">{text(value)}</b> })
/** 같은 숫자의 두 달 칸 */
const both = (key: string, name: string, { month, otherMonth }: Pair): NumberColumn[] => [
  { key: `${key}-now`, name, notes: [{ text: shortMonth(month.month) }] },
  { key: `${key}-ago`, name, notes: [{ text: shortMonth(otherMonth) }] },
]

export function ReasonsCard({ view, pair, onToast }: TreatedCardProps) {
  const reasons = useMemo(() => reasonView(view, pair), [view, pair])
  const { rows, more, apart } = reasons
  const max = Math.max(0, ...rows.map(({ diff }) => Math.abs(diff ?? 0)))
  const can = canCompare(pair)
  const columns: NumberColumn[] = [
    { key: 'from', name: AGAINST_NAMES[pair.against], notes: [{ text: shortMonth(pair.otherMonth) }] },
    { key: 'to', name: '볼 달', notes: [{ text: shortMonth(pair.month.month) }] },
    { key: 'diff', name: '차이' },
    ...REASON_NAMES.map((name) => ({ key: name, name })),
  ]
  return (
    <DeepCard title="건수가 왜 달라졌나" desc="환자가 덜 와서인지, 덜 받아서인지, 덜 자주 받아서인지" action={can && rows.length > 0 && <CopyTable text={() => reasonsTsv(reasons, pair)} onToast={onToast} />}>
      {!can ? (
        <p className="text-body text-st-ink-2">{cantCompare(pair)}</p>
      ) : rows.length === 0 ? (
        <p className="text-body text-st-ink-2">건수를 나눌 수 있는 치료가 없어요</p>
      ) : (
        <NumberTable
          columns={columns}
          rows={rows.map(({ key, name, from, to, diff, parts }) => ({
            key,
            name,
            cells: [
              cell(from, items),
              strong(to, items),
              { text: diff === null ? NONE : <GapBar value={diff} max={max} text={signedItems(diff)} size="narrow" /> },
              ...REASON_NAMES.map((_, i) => cell(parts === null ? null : parts[i]!, signedItems)),
            ],
          }))}
        />
      )}
      {can && (
        <p className={`mt-3 ${NOTE}`}>
          {`셋을 더하면 차이와 같아요. '온 환자 수'는 병원에 온 분이 늘고 줄어서, '받은 비율'은 온 분 가운데 받은 분이 늘고 줄어서, '한 분당 건수'는 받은 분이 그 달에 더 받고 덜 받아서 달라진 건수예요.${apart > 0 ? ` 빼는 처방이나 조건이 있는 묶음 ${apart}개는 건수를 나누지 않아요.` : ''}${moreText(more)}`}
        </p>
      )}
    </DeepCard>
  )
}

function Change({ rate }: { rate: number | null }) {
  if (rate === null) return NONE
  const flat = truncatedOne(rate) === '0.0'
  return <span className={flat ? '' : rate > 0 ? 'text-positive' : 'text-negative'}>{`${flat ? '' : rate > 0 ? '▲ ' : '▼ '}${signedRate(rate)}`}</span>
}

export function PeopleCard({ view, pair, onToast }: TreatedCardProps) {
  const table = useMemo(() => peopleView(view, pair), [view, pair])
  const { head, rows, more } = table
  const each = (n: number) => `${two(n)}건`
  return (
    <DeepCard title="치료마다 받은 분" desc="받은 분이 많은 차례" action={<CopyTable text={() => peopleTsv(table, pair)} onToast={onToast} />}>
      <NumberTable
        columns={[...both('people', '받은 분', pair), { key: 'rate', name: '달라진 %' }, ...both('per100', '환자 100명 가운데', pair), ...both('each', '한 분당 건수', pair)]}
        rows={[head, ...rows].map(({ key, name, now, ago, rate }, i) => ({
          key,
          name,
          base: i === 0,
          cells: [
            strong(now.people, people),
            cell(ago.people, people),
            { text: <Change rate={rate} /> },
            ...(i === 0 ? [BLANK, BLANK, BLANK, BLANK] : [cell(now.per100, per100), cell(ago.per100, per100), cell(now.each, each), cell(ago.each, each)]),
          ],
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>{`받은 분은 그 달에 한 번이라도 받은 서로 다른 분이에요. 한 분이 여러 치료를 받으면 치료마다 한 번씩 세니, 줄을 모두 더해도 온 환자 수가 되지 않아요.${moreText(more)}`}</p>
    </DeepCard>
  )
}

export function FreshCard({ view, pair, onToast }: TreatedCardProps) {
  const table = useMemo(() => freshView(view, pair), [view, pair])
  const { head, rows, more } = table
  return (
    <DeepCard title="신환이 처음 온 날 받은 치료" desc="받은 신환이 많은 차례" action={<CopyTable text={() => freshTsv(table, pair)} onToast={onToast} />}>
      <NumberTable
        columns={[...both('fresh', '받은 신환', pair), ...both('per100', '신환 100명 가운데', pair), { key: 'gap', name: '차이' }]}
        rows={[head, ...rows].map((row, i) => ({
          key: row.key,
          name: row.name,
          base: i === 0,
          cells: [
            strong(row.now, people),
            cell(row.ago, people),
            ...(i === 0 ? [BLANK, BLANK, BLANK] : [cell(row.per100, per100), cell(row.agoPer100, per100), cell(row.gap, (gap) => `${sign(gap)}${per100(Math.abs(gap))}`)]),
          ],
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>{`신환으로 온 그날 받은 것만 세요. 다음에 와서 받은 것은 들어 있지 않아요.${moreText(more)}`}</p>
    </DeepCard>
  )
}
