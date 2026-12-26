'use client'

import { useMemo } from 'react'
import { againShown, freshIn, lackOf, type AgainBook, type AgainPair } from '@/lib/revenue/deep/again/book'
import { monthsTsv, monthsView, PART_NAMES, stepsOf, weekdayTsv, weekdayView } from '@/lib/revenue/deep/again/fresh'
import { spanText } from '@/lib/revenue/deep/daily/book'
import { AGAINST_NAMES, type Against } from '@/lib/revenue/deep/treated/book'
import type { AgainWindow } from '@/types/payload'
import { CopyTable } from '../CopyTable'
import { NumberTable, type NumberCell } from '../daily/NumberTable'
import { DeepCard, HIGH_TAG, LOW_TAG, monthText, NOTE } from '../parts'
import { cantCompare, shortMonth } from '../treated/text'
import { PeopleBar } from '../treated/TimesCard'
import { column, gapCell, peopleCell, peopleText, rateCell, signedCell } from './text'

// 신환 재방문 칸 셋(spec stats-deep-again): 며칠 만에 다시 왔나(REQ-21504) · 신환이 다시 왔나(REQ-21503) · 처음 온 요일마다(REQ-21505)

const SAY = 'text-body text-st-ink-2'

export function StepsCard({ pair }: { pair: AgainPair }) {
  const { month, other, otherMonth, against, win } = pair
  const [now, ago] = [freshIn(month, win), freshIn(other, win)]
  const [steps, before] = [stepsOf(now, win) ?? [], ago === null || ago.fresh === 0 ? null : stepsOf(ago, win)]
  return (
    <DeepCard title="며칠 만에 다시 왔나" desc={now === null ? undefined : `신환 ${peopleText(now.fresh)}`}>
      {now === null || now.fresh === 0 ? (
        <p className={SAY}>이 달에는 신환이 없어요</p>
      ) : (
        <>
          <ul className="flex list-none flex-col gap-4">
            {steps.map(({ name, people, share }, i) => (
              <li key={name} className="flex items-center gap-4 text-body tabular-nums not-print:max-md:flex-col not-print:max-md:items-stretch not-print:max-md:gap-1">
                <span className="w-32 shrink-0 font-semibold text-st-ink">{name}</span>
                <span className="flex min-w-0 grow flex-col gap-1">
                  <PeopleBar month={shortMonth(month.month)} people={people} share={share} now />
                  {before !== null && <PeopleBar month={shortMonth(otherMonth)} people={before[i]!.people} share={before[i]!.share} now={false} />}
                </span>
              </li>
            ))}
          </ul>
          {ago === null && <p className={`mt-4 ${NOTE}`}>{cantCompare(pair)}</p>}
          {ago?.fresh === 0 && <p className={`mt-4 ${NOTE}`}>{`${AGAINST_NAMES[against]}에는 신환이 없었어요`}</p>}
          <p className={`mt-4 ${NOTE}`}>%는 그 달 신환 가운데 비율이에요. 처음 온 다음 날을 하루째로 세고, 맨 처음 다시 온 날로 나눴어요.</p>
        </>
      )}
    </DeepCard>
  )
}

type ListProps = { book: AgainBook; win: AgainWindow; onToast: (text: string) => void }

export function MonthsCard({ book, win, against, onToast }: ListProps & { against: Against }) {
  const view = useMemo(() => monthsView(book, against, win), [book, against, win])
  const months = againShown(book)
  const tagged = (cell: NumberCell, month: string): NumberCell => ({
    text: (
      <>
        {cell.text}
        {view.high.includes(month) && <span className={HIGH_TAG}>최고</span>}
        {view.low.includes(month) && <span className={LOW_TAG}>최저</span>}
      </>
    ),
  })
  return (
    <DeepCard title="신환이 다시 왔나" desc="신환이 줄어서인지, 덜 다시 와서인지" action={<CopyTable text={() => monthsTsv(view, win)} onToast={onToast} />}>
      <NumberTable
        first="달"
        columns={[column('신환'), column('다시 온 신환', `${win}일 안`), column('다시 온 %'), column(`${AGAINST_NAMES[against]} %`), column('차이'), column('달라진 수', '다시 온 신환'), ...PART_NAMES.map((name) => column(name))]}
        rows={view.rows.map(({ month, fresh, back, rate, agoRate, gap, diff, parts }, i) => ({
          key: month,
          name: monthText(month),
          tag: lackOf(months[i]!, win) ?? undefined,
          cells: [peopleCell(fresh), peopleCell(back), tagged(rateCell(rate), month), rateCell(agoRate), gapCell(gap), signedCell(diff), ...PART_NAMES.map((_, k) => signedCell(parts === null ? null : parts[k]!))],
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>
        {`달라진 수는 ${AGAINST_NAMES[against]}보다 다시 온 신환이 몇 명 늘고 줄었는지예요. 그 옆 둘을 더하면 달라진 수와 같아요. '신환 수'는 처음 온 분이 늘고 줄어서, '다시 온 비율'은 처음 온 분 가운데 다시 온 분이 늘고 줄어서 달라진 수예요.`}
      </p>
    </DeepCard>
  )
}

export function WeekdayCard({ book, win, onToast }: ListProps) {
  const view = useMemo(() => weekdayView(book, win), [book, win])
  const { months, wanted, compared, head, rows } = view
  if (months.length === 0)
    return (
      <DeepCard title="처음 온 요일마다">
        <p className={SAY}>아직 더할 수 있는 달이 없어요</p>
      </DeepCard>
    )
  return (
    <DeepCard title="처음 온 요일마다" desc={`${spanText(months)}에 처음 온 분`} action={<CopyTable text={() => weekdayTsv(view, win)} onToast={onToast} />}>
      <NumberTable
        first="처음 온 요일"
        columns={[column('신환'), column('다시 온 신환'), column('다시 온 %'), column('앞 1년 %'), column('차이')]}
        rows={[head, ...rows].map(({ name, fresh, back, rate, agoRate, gap, mark }, i) => ({
          key: name,
          name,
          base: i === 0,
          cells: [peopleCell(fresh), peopleCell(back), { ...rateCell(rate), mark }, rateCell(agoRate), gapCell(gap)],
        }))}
      />
      <p className={`mt-3 ${NOTE}`}>
        {`처음 온 날의 요일이에요. 다시 온 날의 요일은 상관없어요. 다시 온 비율이 가장 높은 요일은 파란 글자, 가장 낮은 요일은 노란 글자예요.${months.length < wanted ? ` ${wanted}달 가운데 숫자를 아는 ${months.length}달만 더했어요.` : ''}${compared ? '' : ' 앞 1년에 숫자가 비어 있는 달이 있어 앞 1년과는 견주지 않았어요.'}`}
      </p>
    </DeepCard>
  )
}
