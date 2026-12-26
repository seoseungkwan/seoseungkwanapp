'use client'

import { useState } from 'react'
import { formatRate, truncatedOne } from '@/components/charts/format'
import { STEP_NAMES } from '@/lib/analytics/freshYear/span'
import { bandRows, firstRows, firstTsv, monthRows, monthsTsv, shareRows, sharesTsv, topRows, WHO_NAMES, yearFacts, type MonthKind, type SharePart } from '@/lib/analytics/freshYear/view'
import type { YearBody } from '@/types/freshYear'
import { peopleText, rateText } from '../again/text'
import { CopyTable } from '../CopyTable'
import { NumberTable } from '../daily/NumberTable'
import { cell, DeepCard, monthText, NONE, NOTE, RowsTable, Seg, shortWon, wonCell } from '../parts'
import { PeopleBar } from '../treated/TimesCard'

// 깊이 보기 [신환 1년] 칸 여섯(spec fresh-year REQ-21904 ~ REQ-21908). 모두 사람 수와 합계이고 환자 줄은 없다

type Body = { body: YearBody }
type WithToast = Body & { onToast: (text: string) => void }

const SAY = 'text-body text-st-ink-2'
const NOBODY = <p className={SAY}>1년이 다 지난 신환이 아직 없어요</p>
const daysText = (n: number) => `${truncatedOne(n)}일`
/** 매출 가운데 몫(%). 돌려드린 돈이 더 많으면 0보다 작을 수 있다 */
const shareText = (share: number | null) => (share === null ? NONE : `${formatRate(share / 100)}%`)
const spanOf = (from: string, to: string) => `${monthText(from)} ~ ${monthText(to)}`

export function StepsCard({ body }: Body) {
  const facts = yearFacts(body)
  return (
    <DeepCard title="신환 한 분의 1년" desc={facts === null ? undefined : `${spanOf(facts.from, facts.to)} 신환 ${peopleText(facts.n)}`}>
      {facts === null ? (
        NOBODY
      ) : (
        <>
          <RowsTable
            head={['처음 온 날부터', '한 분당 매출', '1년 매출 가운데', '한 분당 온 날']}
            rows={facts.steps.map(({ name, won, share, days }) => ({ key: name, name, cells: [wonCell(won), { text: shareText(share) }, { text: daysText(days) }] }))}
          />
          <p className={`mt-3 ${NOTE}`}>{`처음 온 날 뒤로 1년 동안 다시 안 오신 신환은 ${peopleText(facts.once.people)}(${rateText(facts.once.share)})이에요`}</p>
        </>
      )}
    </DeepCard>
  )
}

export function BandCard({ body }: Body) {
  const rows = bandRows(body)
  return (
    <DeepCard title="1년 매출이 얼마인 분이 많나" desc="처음 온 날부터 1년 동안 한 분의 매출">
      {rows.length === 0 ? (
        NOBODY
      ) : (
        <ul className="flex list-none flex-col gap-4 text-body tabular-nums">
          {rows.map(({ name, people, share }) => (
            <li key={name}>
              <PeopleBar month={name} people={people} share={share} now wide />
            </li>
          ))}
        </ul>
      )}
    </DeepCard>
  )
}

export function FirstCard({ body, onToast }: WithToast) {
  const rows = firstRows(body)
  const some = rows.length > 0
  return (
    <DeepCard title="처음 온 날 받은 치료마다 1년" desc="처음 온 날부터 1년 동안의 매출과 온 날" action={some && <CopyTable text={() => firstTsv(rows)} onToast={onToast} />}>
      {some ? (
        <>
          <RowsTable
            head={['처음 온 날 받은 치료', '신환', '한 분당 1년 매출', '한 분당 온 날', '하루만 오신 비율']}
            rows={rows.map(({ key, name, n, won, days, once }) => ({ key, name, cells: [{ text: peopleText(n) }, wonCell(won), { text: daysText(days) }, { text: rateText(once) }] }))}
          />
          <p className={`mt-3 ${NOTE}`}>한 분이 여러 치료를 받으셨으면 여러 줄에 들어가요. 그 치료를 해서 매출이 늘었다는 뜻은 아니에요. 신환이 20명 안 되는 치료는 안 보여요</p>
        </>
      ) : (
        <p className={SAY}>처음 온 날 받은 치료로 나눌 만큼 신환이 아직 모이지 않았어요</p>
      )}
    </DeepCard>
  )
}

const Part = ({ share, sum }: SharePart) => (
  <>
    <span className="font-semibold text-st-ink">{shareText(share)}</span>
    <span className="block text-small text-st-muted">{shortWon(sum)}</span>
  </>
)

export function WhoCard({ body, onToast }: WithToast) {
  const rows = shareRows(body)
  return (
    <DeepCard title="달마다 매출은 어느 분에게서 나왔나" desc="그 달 매출을 처음 오신 때로 나눴어요" action={<CopyTable text={() => sharesTsv(rows)} onToast={onToast} />}>
      <NumberTable
        first="달"
        columns={['매출', ...WHO_NAMES].map((name) => ({ key: name, name }))}
        rows={rows.map(({ key, name, sum, parts }) => ({ key, name, cells: [{ text: shortWon(sum) }, ...parts.map((part) => ({ text: <Part {...part} /> }))] }))}
      />
    </DeepCard>
  )
}

export function TopCard({ body }: Body) {
  const rows = topRows(body)
  return (
    <DeepCard title="매출이 몇 분께 몰렸나" desc={`${spanOf(body.shares[0]!.month, body.to)}에 매출이 있는 분 ${peopleText(body.top.people)}`}>
      {rows.length === 0 ? (
        <p className={SAY}>아직 매출이 있는 분이 적어서 나눌 수 없어요</p>
      ) : (
        <RowsTable
          head={['매출이 많은 분부터', '몇 분', '매출', '모두의 매출 가운데']}
          rows={rows.map(({ name, people, sum, share }) => ({ key: name, name, cells: [{ text: peopleText(people) }, wonCell(sum), { text: shareText(share) }] }))}
        />
      )}
    </DeepCard>
  )
}

const KINDS: readonly { id: MonthKind; name: string }[] = [
  { id: 'sums', name: '한 분당 매출' },
  { id: 'days', name: '한 분당 온 날' },
]

export function MonthsCard({ body, onToast }: WithToast) {
  const [kind, setKind] = useState<MonthKind>('sums')
  return (
    <DeepCard title="처음 온 달마다 성적표" desc="그 달에 처음 오신 신환 한 분당" action={<CopyTable text={() => monthsTsv(body)} onToast={onToast} />}>
      <div className="mb-4">
        <Seg label="볼 숫자" items={KINDS} value={kind} onPick={setKind} />
      </div>
      <RowsTable
        head={['처음 온 달', '신환', ...STEP_NAMES]}
        rows={monthRows(body, kind).map(({ month, name, n, cells }) => ({ key: month, name, cells: [{ text: peopleText(n) }, ...cells.map((value) => (kind === 'sums' ? wonCell(value) : cell(value, daysText)))] }))}
      />
      <p className={`mt-3 ${NOTE}`}>–는 아직 그만큼 안 지났거나 신환이 없는 달이에요</p>
    </DeepCard>
  )
}
