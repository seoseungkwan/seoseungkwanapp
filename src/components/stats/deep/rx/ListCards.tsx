'use client'

import { useMemo } from 'react'
import { formatCount, truncatedOne } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { isWhole, type RxBook, type RxItem, type RxUnit } from '@/lib/revenue/deep/rx/book'
import { priceOf } from '@/lib/revenue/deep/rx/price'
import { shareOf, type ShareFacts } from '@/lib/revenue/deep/rx/share'
import { startedOf, stoppedOf } from '@/lib/revenue/deep/rx/turnover'
import { rateOf } from '@/lib/revenue/deep/sum'
import { DeepCard, monthText, NONE, NOTE, RowsTable, shortWon, signedRate, signedWon, wonCell, type Cell } from '../parts'

// 새로 시작한 · 안 하게 된 처방, 몰림, 한 건 값(spec stats-deep-rx REQ-21105 ~ REQ-21107). 늘 처방 하나씩 센다.
// 앞뒤 달을 빠짐없이 알 때만 말하고, 아니면 언제 보이는지 적는다. names = 처방 하나씩 볼 때의 이름

type Props = { book: RxBook; names: RxUnit }

const LISTED = 8
const PRICED = 10
const YEAR = 12
const QUARTER = 3
const BODY = 'text-body text-st-ink-2'

/** 끝난 달 n개의 첫 달 ~ 끝 달 */
function spanText(book: RxBook, count: number): string {
  const full = book.months.filter((month) => isWhole(month, book.end))
  const [to, from] = [full[0]!, full[count - 1]!]
  return `${monthText(from)} ~ ${from.slice(0, 4) === to.slice(0, 4) ? `${Number(to.slice(5))}월` : monthText(to)}`
}

function Items({ title, when, items, names }: { title: string; when: string; items: readonly RxItem[] | null; names: RxUnit }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-body font-semibold text-st-ink">{title}</h4>
      {items === null ? (
        <p className={BODY}>앞 달이 빠짐없이 저장되면 보여요</p>
      ) : items.length === 0 ? (
        <p className={BODY}>없어요</p>
      ) : (
        <>
          <RowsTable
            wrap={ds.table.wrap}
            head={['처방', when, '건수', '금액']}
            rows={items.slice(0, LISTED).map(({ key, month, count, won }) => ({ key, name: names.nameOf(key), cells: [{ text: monthText(month) }, { text: `${formatCount(count)}건` }, wonCell(won)] }))}
          />
          {items.length > LISTED && <p className={`mt-2 ${NOTE}`}>{`모두 ${items.length}가지 가운데 금액이 큰 여덟 가지예요`}</p>}
        </>
      )}
    </div>
  )
}

export function TurnoverCard({ book, names }: Props) {
  const started = useMemo(() => startedOf(book), [book])
  const stopped = useMemo(() => stoppedOf(book), [book])
  return (
    <DeepCard title="새로 시작한 처방 · 안 하게 된 처방">
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 min-[1100px]:grid-cols-2">
        <Items title="최근 여섯 달에 처음 나온 처방" when="시작한 달" items={started} names={names} />
        <Items title="석 달 넘게 한 번도 없는 처방" when="마지막 달" items={stopped} names={names} />
      </div>
      <p className={`mt-3 ${NOTE}`}>안 하게 된 처방은 그 앞 12달에 12건 이상이던 것만이고, 건수 · 금액은 그 12달 합이에요. 코드를 바꾼 처방은 양쪽에 다 나올 수 있어요.</p>
    </DeepCard>
  )
}

const rateText = (part: number, whole: number) => {
  const rate = rateOf(part, whole)
  return rate === null ? NONE : `${truncatedOne(rate)}%`
}

export function ShareCard({ book, names }: Props) {
  const share = useMemo(() => shareOf(book), [book])
  if (share === null)
    return (
      <DeepCard title="몇 가지 처방에 몰렸나">
        <p className={BODY}>끝난 12달이 빠짐없이 저장되면 보여요</p>
      </DeepCard>
    )
  const { now, before, five } = share
  const left = [
    { name: '끝난 12달', blind: now.blind },
    { name: '그 앞 12달', blind: before?.blind ?? 0 },
  ].flatMap(({ name, blind }) => (blind > 0 ? [`${name} ${blind}가지`] : []))
  const both = (text: (facts: ShareFacts) => string): Cell[] => (before === null ? [now] : [now, before]).map((facts) => ({ text: text(facts) }))
  return (
    <DeepCard title="몇 가지 처방에 몰렸나" desc={`${spanText(book, YEAR)} 처방 금액`}>
      <ol className="mb-4 flex list-none flex-col gap-2.5">
        {five.map(({ key, won, beforeWon }) => (
          <li key={key}>
            <span className="flex items-baseline justify-between gap-3 text-body not-print:max-md:flex-col not-print:max-md:gap-0">
              <span title={names.nameOf(key)} className="min-w-0 truncate font-semibold text-st-ink not-print:max-md:max-w-full">
                {names.nameOf(key)}
              </span>
              <span title={formatWon(won)} className="shrink-0 tabular-nums text-st-ink">
                <b className="font-semibold">{rateText(won, now.won)}</b>
                <span className="text-small text-st-muted">{` ${shortWon(won)}${before === null || beforeWon === null ? '' : ` · 앞 12달 ${rateText(beforeWon, before.won)}`}`}</span>
              </span>
            </span>
            <span aria-hidden="true" className="mt-1 block h-2 rounded-tag bg-st-h0">
              <span className="block h-2 rounded-tag bg-accent" style={{ width: `${((won / five[0]!.won) * 100).toFixed(1)}%` }} />
            </span>
          </li>
        ))}
      </ol>
      <RowsTable
        head={['몰린 정도', '끝난 12달', ...(before === null ? [] : ['그 앞 12달'])]}
        rows={[
          ...now.tops.map(({ n }) => ({ key: String(n), name: `큰 처방 ${n}가지`, cells: both((facts) => rateText(facts.tops.find((top) => top.n === n)!.won, facts.won)) })),
          { key: 'half', name: '금액 절반을 채우는 처방', cells: both(({ half }) => (half === 0 ? NONE : `${formatCount(half)}가지`)) },
          { key: 'kinds', name: '쓴 처방', cells: both(({ kinds }) => `${formatCount(kinds)}가지`) },
        ]}
      />
      {left.length > 0 && <p className={`mt-3 ${NOTE}`}>{`금액을 모르는 처방은 금액에서 뺐어요(${left.join(' · ')})`}</p>}
    </DeepCard>
  )
}

export function PriceCard({ book, names }: Props) {
  const view = useMemo(() => priceOf(book), [book])
  const lines = view?.lines ?? null
  const skipped = view === null || view.blind === 0 ? '' : `금액을 모르는 처방 ${view.blind}가지는 견주지 않았어요.`
  return (
    <DeepCard title="한 건 값이 달라진 처방" desc={lines === null ? undefined : `${spanText(book, QUARTER)}과 작년 같은 석 달`}>
      {lines === null ? (
        <p className={BODY}>작년 같은 석 달까지 빠짐없이 저장되면 보여요</p>
      ) : lines.length === 0 ? (
        <>
          <p className={BODY}>3% 넘게 달라진 처방이 없어요</p>
          {skipped !== '' && <p className={`mt-3 ${NOTE}`}>{skipped}</p>}
        </>
      ) : (
        <>
          <RowsTable
            head={['처방', '작년 한 건 값', '요즘 한 건 값', '달라진 %', '요즘 건수', '값이 달라진 몫']}
            rows={lines.slice(0, PRICED).map(({ key, from, to, pct, byPrice }) => ({
              key,
              name: names.nameOf(key),
              cells: [
                { text: formatWon(Math.floor(from.won / from.count)) },
                { text: formatWon(Math.floor(to.won / to.count)) },
                { text: `${pct > 0 ? '▲' : '▼'} ${signedRate(pct)}` },
                { text: `${formatCount(to.count)}건` },
                { text: signedWon(byPrice) },
              ],
            }))}
          />
          <p className={`mt-3 ${NOTE}`}>
            양쪽 다 30건 이상이고 3% 이상 달라진 처방이에요{lines.length > PRICED && `(모두 ${lines.length}가지 가운데 금액 몫이 큰 열 가지)`}. 한 번에 받는 양 · 일수가 달라져도 한 건 값이 달라져요. {skipped}
          </p>
        </>
      )}
    </DeepCard>
  )
}
