'use client'

import { useMemo, useState } from 'react'
import { formatCount } from '@/components/charts/format'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { monthRange } from '@/lib/analytics/dates'
import { canCompare, codeItems, pairOf, staleMonths, treatedShown, treatedView, type Against, type TreatedBook } from '@/lib/revenue/deep/treated/book'
import { talkTreated } from '@/lib/revenue/deep/treated/talk'
import { lackName } from '@/lib/revenue/deep/who/book'
import type { StatsRxGroup } from '@/types/rxGroups'
import { monthText, NOTE, Seg, SELECT } from '../parts'
import { TalkLines } from '../TalkCard'
import { groupItems } from './items'
import { FreshCard, PeopleCard, ReasonsCard } from './TableCards'
import { cantCompare } from './text'
import { TimesCard } from './TimesCard'
import { TreatedGridCard } from './TreatedGridCard'
import type { DeepTreated } from './useDeepTreated'

// 깊이 보기 [치료받은 분](spec stats-deep-people REQ-21401 ~ REQ-21408): 저장된 달 합계로 세는 칸 여섯. 셈은 lib/revenue/deep/treated(순수)이고 여기는 그리기만 한다.
// 환자 줄은 없다(치료마다 몇 분인지만)

const UNITS = [
  { id: 'group', name: '묶음' },
  { id: 'code', name: '처방 하나씩' },
] as const
const AGAINST: readonly { id: Against; name: string }[] = [
  { id: 'year', name: '작년 같은 달' },
  { id: 'month', name: '앞 달' },
]
const LABEL = 'text-st-15 font-semibold text-st-ink'
const SAY = 'py-8 text-body text-st-ink-2'
const WARN = 'text-small text-st-warn-ink'

export type TreatedPaneProps = {
  treated: DeepTreated
  /** 저장된 통계 묶음. 없거나 아직 못 읽었으면 null · 빈 목록 */
  groups: readonly StatsRxGroup[] | null
  hospitalName: string
  onToast: (text: string) => void
}

function Cards({ book, groups, hospitalName, onToast }: Omit<TreatedPaneProps, 'treated'> & { book: TreatedBook }) {
  const [by, setBy] = useState<(typeof UNITS)[number]['id']>('group')
  const [against, setAgainst] = useState<Against>('year')
  const [wanted, setWanted] = useState('')
  const [picked, setPicked] = useState('')
  const grouped = useMemo(() => (groups === null || groups.length === 0 ? null : groupItems(groups)), [groups])
  const each = useMemo(() => codeItems(book), [book])
  const byGroup = by === 'group' && grouped !== null
  const view = useMemo(() => treatedView(book, byGroup ? grouped : each), [book, byGroup, grouped, each])
  const shown = treatedShown(book)
  const month = (shown.find((one) => one.month === wanted) ?? shown[0]!).month
  const pair = useMemo(() => pairOf(book, month, against), [book, month, against])
  const item = view.items.find(({ key }) => key === picked) ?? view.items[0]
  const lines = useMemo(() => (item === undefined ? [] : talkTreated(view, item, pair)), [view, item, pair])

  const usable = pair.month.state === 'ok'
  const stale = useMemo(() => (byGroup ? staleMonths(view, pair.other) : { months: 0, maybeZero: false }), [byGroup, view, pair])
  const noCounts = [pair.month, pair.other].flatMap((one) => (one !== null && one.state === 'ok' && one.counts === null ? [monthText(one.month)] : []))
  const ready = item !== undefined && usable
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {grouped !== null && <Seg label="나눌 단위" items={UNITS} value={by} onPick={setBy} />}
        <label className="flex items-center gap-3">
          <span className={LABEL}>볼 달</span>
          <select value={month} onChange={({ target }) => setWanted(target.value)} className={SELECT}>
            {shown.map((one) => (
              <option key={one.month} value={one.month}>
                {`${monthText(one.month)}${one.state === 'ok' ? '' : ` (${lackName(one)})`}`}
              </option>
            ))}
          </select>
        </label>
        <span className="flex items-center gap-3">
          <span aria-hidden="true" className={LABEL}>
            견줄 때
          </span>
          <Seg label="견줄 때" items={AGAINST} value={against} onPick={setAgainst} />
        </span>
        {ready && (
          <label className="flex items-center gap-3">
            <span className={LABEL}>볼 치료</span>
            <select value={item.key} onChange={({ target }) => setPicked(target.value)} className={`${SELECT} max-w-72`}>
              {view.items.map(({ key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {ready && <span className={NOTE}>볼 치료는 바로 아래 두 칸에 쓰여요</span>}
      </div>
      <div className="flex flex-col gap-1">
        {usable && <p className="text-body text-st-ink-2">{`${monthText(month)} · 온 환자 ${formatCount(pair.month.people!)}명 · 신환 ${formatCount(pair.month.fresh!)}명`}</p>}
        <p className={NOTE}>{`끝난 달만 담았어요.${book.running === null ? '' : ` ${Number(book.running.slice(5))}월은 끝나면 보여요.`} 받은 분은 그 달에 한 번이라도 받은 서로 다른 분이에요.`}</p>
        {usable && !canCompare(pair) && <p className={WARN}>{`${cantCompare(pair)}.`}</p>}
        {noCounts.length > 0 && <p className={WARN}>{`${noCounts.join(' · ')}은 처방을 모르는 날이 있어 건수를 셀 수 없어요. 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.`}</p>}
        {stale.months > 0 && (
          <p className={WARN}>
            {stale.maybeZero
              ? `이 묶음대로 세어 둔 숫자가 없는 달 ${stale.months}개는 –로 보여요. 통계에서 그 달을 다시 불러오면 채워지지만, 빼는 처방이나 조건이 있는 묶음은 받은 분이 없는 달도 –예요.`
              : `묶음을 바꾼 뒤 다시 불러오지 않은 달 ${stale.months}개는 –로 보여요. 통계에서 그 달을 다시 불러오면 채워져요.`}
          </p>
        )}
      </div>
      {item === undefined ? (
        <p className={SAY}>{byGroup ? '묶음에 든 처방을 받은 분이 아직 없어요. [처방 하나씩]을 눌러 보세요' : '아직 저장된 처방 숫자가 없어요'}</p>
      ) : (
        <>
          {usable ? (
            <>
              <div className="grid grid-cols-1 gap-5 min-[1100px]:grid-cols-2">
                <TalkLines lines={lines} none="이 달은 이 치료의 숫자가 비어 있어 보고할 내용이 없어요" end={monthRange(month).to} hospitalName={hospitalName} onToast={onToast} />
                <TimesCard item={item} pair={pair} />
              </div>
              <ReasonsCard view={view} pair={pair} onToast={onToast} />
              <PeopleCard view={view} pair={pair} onToast={onToast} />
              <FreshCard view={view} pair={pair} onToast={onToast} />
            </>
          ) : (
            <p className={SAY}>{`${monthText(month)} 숫자가 비어 있어요. 통계에서 그 달을 다시 불러오면 보여요.${pair.month.state === 'stale' ? ' 그래도 비어 있으면 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.' : ''}`}</p>
          )}
          {/* 볼 달을 바꿔도 고른 숫자가 남게 한 자리에만 둔다(AC-21407.1) */}
          <TreatedGridCard view={view} onToast={onToast} />
        </>
      )}
    </>
  )
}

export function TreatedPane({ treated: { state, book, retry }, ...rest }: TreatedPaneProps) {
  if (state === 'reading')
    return (
      <p role="status" className={SAY}>
        읽는 중이에요
      </p>
    )
  if (state === 'failed')
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorCard code="E-STATS-READ-FAILED" />
        <button type="button" onClick={retry} className={ds.button.secondary}>
          다시 읽기
        </button>
      </div>
    )
  if (book === null || treatedShown(book).every((month) => month.state !== 'ok')) return <p className={SAY}>아직 볼 수 있는 달이 없어요. 비트 PC에서 통계를 불러오면 보여요</p>
  return <Cards book={book} {...rest} />
}
