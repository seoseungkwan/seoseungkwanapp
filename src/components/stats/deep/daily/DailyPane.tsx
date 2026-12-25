'use client'

import { useMemo, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { dailyView, periodOf, spanText, type DailyBook, type DailyPeriod } from '@/lib/revenue/deep/daily/book'
import { talkDaily } from '@/lib/revenue/deep/daily/talk'
import { codeUnit, groupUnit, isOneRx } from '@/lib/revenue/deep/rx/book'
import type { RxGroup } from '@/types/rxGroups'
import { NOTE, Seg, SELECT } from '../parts'
import { TalkLines } from '../TalkCard'
import { AverageCard } from './AverageCard'
import { DailyGridCard } from './DailyGridCard'
import { DetailCard } from './DetailCard'
import { CrowdCard, WeekdayCard } from './SpreadCards'
import type { DeepDaily } from './useDeepDaily'

// 깊이 보기 [하루 치료량](spec stats-deep-daily REQ-21301 ~ REQ-21308): 저장된 날마다 처방 건수로 세는 칸 여섯. 셈은 lib/revenue/deep/daily(순수)이고 여기는 그리기만 한다.
// 환자 줄은 없다(날마다 처방 건수 합계만)

const UNITS = [
  { id: 'group', name: '묶음' },
  { id: 'code', name: '처방 하나씩' },
] as const
const SIZES = [
  { id: '1', name: '끝난 1달' },
  { id: '3', name: '끝난 3달' },
  { id: '12', name: '끝난 12달' },
] as const
const SIZE_OF = { '1': 1, '3': 3, '12': 12 } as const
type SizeId = (typeof SIZES)[number]['id']

const LABEL = 'text-st-15 font-semibold text-st-ink'
const SAY = 'py-8 text-body text-st-ink-2'

export type DailyPaneProps = {
  daily: DeepDaily
  /** 저장된 처방 묶음. 없거나 아직 못 읽었으면 null · 빈 목록 */
  groups: readonly RxGroup[] | null
  hospitalName: string
  onToast: (text: string) => void
}

type CardsProps = Omit<DailyPaneProps, 'daily'> & { book: DailyBook; names: ReadonlyMap<string, string>; first: DailyPeriod }

/** first = 처음 보일 기간(끝난 달이 하나는 있다는 뜻) */
function Cards({ book, names, first, groups, hospitalName, onToast }: CardsProps) {
  const [by, setBy] = useState<(typeof UNITS)[number]['id']>('group')
  const [size, setSize] = useState<SizeId>('3')
  const [picked, setPicked] = useState('')
  const each = useMemo(() => codeUnit(names), [names])
  const grouped = useMemo(() => (groups === null || groups.length === 0 ? null : groupUnit(groups)), [groups])
  const unit = by === 'group' && grouped !== null ? grouped : each
  const view = useMemo(() => dailyView(book, unit), [book, unit])
  const period = useMemo(() => periodOf(book, SIZE_OF[size]) ?? first, [book, size, first])
  const row = view.rows.find(({ key }) => key === picked) ?? view.rows[0]
  const known = period.at.length > 0
  const lines = useMemo(() => (row === undefined ? [] : talkDaily(view, row.key, period)), [view, row, period])
  const lack =
    period.lack > 0
      ? `처방을 모르는 날 ${period.lack}일은 뺐어요. 작년 같은 때와는 견주지 않아요.`
      : period.before.lack > 0
        ? `작년 같은 때는 처방을 모르는 날이 ${period.before.lack}일 있어 견주지 않아요.`
        : ''
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {grouped !== null && <Seg label="나눌 단위" items={UNITS} value={by} onPick={setBy} />}
        <span className="flex items-center gap-3">
          <span aria-hidden="true" className={LABEL}>
            볼 기간
          </span>
          <Seg label="볼 기간" items={SIZES} value={size} onPick={setSize} />
        </span>
        {row !== undefined && known && (
          <label className="flex items-center gap-3">
            <span className={LABEL}>볼 치료</span>
            <select value={row.key} onChange={({ target }) => setPicked(target.value)} className={`${SELECT} max-w-72`}>
              {view.rows.map(({ key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {row !== undefined && known && <span className={NOTE}>볼 치료는 바로 아래 두 칸에 쓰여요</span>}
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-body text-st-ink-2">{`${spanText(period.months)} · 진료한 날 ${period.at.length}일`}</p>
        <p className={NOTE}>{`건수는 처방 건수예요. 한 분이 두 가지를 받으면 2건이에요.${unit.aside === null ? '' : ' 묶음에 넣지 않은 처방은 [처방 하나씩]에서 볼 수 있어요.'}`}</p>
        {known && lack !== '' && <p className="text-small text-st-warn-ink">{lack}</p>}
      </div>
      {row === undefined ? (
        <p className={SAY}>묶음에 든 처방이 아직 없어요. [처방 하나씩]을 눌러 보세요</p>
      ) : !known ? (
        <>
          <p className={SAY}>{period.lack > 0 ? '이 기간은 처방을 아는 날이 없어요. 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.' : '이 기간에는 진료한 날이 없어요'}</p>
          <DailyGridCard view={view} onToast={onToast} />
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 min-[1100px]:grid-cols-2">
            <TalkLines lines={lines} end={period.range.to} hospitalName={hospitalName} onToast={onToast} />
            <DetailCard view={view} row={row} period={period} />
          </div>
          <AverageCard view={view} period={period} onToast={onToast} />
          <WeekdayCard view={view} period={period} onToast={onToast} />
          <CrowdCard view={view} period={period} onToast={onToast} />
          <DailyGridCard view={view} onToast={onToast} />
        </>
      )}
    </>
  )
}

export function DailyPane({ daily: { state, book, names, retry }, ...rest }: DailyPaneProps) {
  const first = useMemo(() => (book === null ? null : periodOf(book, 1)), [book])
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
  if (book === null || !book.days.some(({ counts }) => [...counts.keys()].some(isOneRx))) return <p className={SAY}>아직 저장된 처방 숫자가 없어요</p>
  if (first === null) return <p className={SAY}>한 달이 끝나고 다 저장되면 보여요</p>
  return <Cards book={book} names={names} first={first} {...rest} />
}
