'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { monthRange } from '@/lib/analytics/dates'
import { againPair, againShown, canCompare, canSee, firstMonth, freshIn, lackOf, LEAST, openText, stateOf, type AgainBook, type AgainMonth } from '@/lib/revenue/deep/again/book'
import { againItems } from '@/lib/revenue/deep/again/rx'
import { talkAgain } from '@/lib/revenue/deep/again/talk'
import type { Against } from '@/lib/revenue/deep/treated/book'
import type { AgainWindow } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import { monthText, NOTE, Seg, SELECT } from '../parts'
import { TalkLines } from '../TalkCard'
import { cantCompare } from '../treated/text'
import { MonthsCard, StepsCard, WeekdayCard } from './FreshCards'
import { AgainGridCard, RxCard } from './RxCards'
import { peopleText } from './text'
import type { DeepAgain } from './useDeepAgain'

// 깊이 보기 [재방문](spec stats-deep-again REQ-21501 ~ REQ-21508): 날마다 저장된 재방문 합계로 세는 칸 여섯. 셈은 lib/revenue/deep/again(순수)이고 여기는 그리기만 한다.
// 환자 줄은 없다(몇 분인지만)

type WinId = '7' | '14' | '30'
const WINDOWS: readonly { id: WinId; name: string }[] = [
  { id: '7', name: '7일' },
  { id: '14', name: '14일' },
  { id: '30', name: '30일' },
]
const WIN: Readonly<Record<WinId, AgainWindow>> = { '7': 7, '14': 14, '30': 30 }
const AGAINST: readonly { id: Against; name: string }[] = [
  { id: 'year', name: '작년 같은 달' },
  { id: 'month', name: '앞 달' },
]
const SCOPES = [
  { id: 'group', name: '묶음에 든 처방' },
  { id: 'all', name: '모든 처방' },
] as const
const LABEL = 'text-st-15 font-semibold text-st-ink'
const SAY = 'py-8 text-body text-st-ink-2'
const WARN = 'text-small text-st-warn-ink'

export type AgainPaneProps = {
  again: DeepAgain
  /** 저장된 통계 묶음. 없거나 아직 못 읽었으면 null · 빈 목록 */
  groups: readonly StatsRxGroup[] | null
  hospitalName: string
  onToast: (text: string) => void
}

/** 볼 달을 쓸 수 없는 까닭 */
function blankText(month: AgainMonth, win: AgainWindow): string {
  const [name, state] = [monthText(month.month), stateOf(month, win)]
  if (state === 'soon') return `${name}은 아직 ${win}일이 다 안 지났어요. ${lackOf(month, win)} 볼 수 있어요.`
  return `${name} 숫자가 비어 있어요. 통계에서 그 달을 다시 불러오면 보여요.${state === 'stale' ? ' 그래도 비어 있으면 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.' : ''}`
}

function Picker({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-3">
      <span aria-hidden="true" className={LABEL}>
        {label}
      </span>
      {children}
    </span>
  )
}

function Cards({ book, groups, hospitalName, onToast }: Omit<AgainPaneProps, 'again'> & { book: AgainBook }) {
  const [winId, setWinId] = useState<WinId>('30')
  const [against, setAgainst] = useState<Against>('year')
  const [scope, setScope] = useState<(typeof SCOPES)[number]['id']>('group')
  const [wanted, setWanted] = useState('')
  const win = WIN[winId]
  const shown = againShown(book)
  const month = shown.some((one) => one.month === wanted) ? wanted : firstMonth(book, win)
  const pair = useMemo(() => againPair(book, month, against, win), [book, month, against, win])
  const codes = useMemo(() => (groups ?? []).flatMap((group) => group.codes), [groups])
  const grouped = codes.length > 0 && scope === 'group'
  const items = useMemo(() => againItems(book, grouped ? codes : null), [book, grouped, codes])
  const lines = useMemo(() => talkAgain(book, items, pair, grouped), [book, items, pair, grouped])

  const line = freshIn(pair.month, win)
  const soon = shown.filter((one) => stateOf(one, win) === 'soon')
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Picker label="며칠 안에">
          <Seg label="며칠 안에" items={WINDOWS} value={winId} onPick={setWinId} />
        </Picker>
        <label className="flex items-center gap-3">
          <span className={LABEL}>볼 달</span>
          <select value={month} onChange={({ target }) => setWanted(target.value)} className={SELECT}>
            {shown.map((one) => (
              <option key={one.month} value={one.month}>
                {`${monthText(one.month)}${lackOf(one, win) === null ? '' : ` (${lackOf(one, win)})`}`}
              </option>
            ))}
          </select>
        </label>
        <Picker label="견줄 때">
          <Seg label="견줄 때" items={AGAINST} value={against} onPick={setAgainst} />
        </Picker>
        {codes.length > 0 && (
          <Picker label="볼 처방">
            <Seg label="볼 처방" items={SCOPES} value={scope} onPick={setScope} />
          </Picker>
        )}
      </div>
      <div className="flex flex-col gap-1">
        {line !== null && <p className="text-body text-st-ink-2">{`${monthText(month)} · 신환 ${peopleText(line.fresh)} · ${win}일 안에 다시 온 신환 ${peopleText(line.back)}`}</p>}
        <p className={NOTE}>
          {`끝난 달만 담았어요.${book.running === null ? '' : ` ${Number(book.running.slice(5))}월은 ${win}일이 다 지나는 ${openText(book.running, win)} 보여요.`} 다시 온 분은 처음 온 다음 날부터 ${win}일째까지 한 번이라도 다시 온 분이에요. 신환이나 시작한 분이 ${LEAST}명보다 적으면 한두 분에 크게 흔들려서 비율과 한 분 평균은 –로 보여요.`}
        </p>
        {soon.map((one) => (
          <p key={one.month} className={NOTE}>{`${monthText(one.month)}은 ${win}일이 다 지나는 ${lackOf(one, win)} 볼 수 있어요.`}</p>
        ))}
        {line !== null && !canCompare(pair) && <p className={WARN}>{`${cantCompare(pair)}.`}</p>}
      </div>
      {line === null ? (
        <p className={SAY}>{blankText(pair.month, win)}</p>
      ) : (
        <div className="grid grid-cols-1 gap-5 min-[1100px]:grid-cols-2">
          <TalkLines lines={lines} end={monthRange(month).to} hospitalName={hospitalName} onToast={onToast} />
          <StepsCard pair={pair} />
        </div>
      )}
      <MonthsCard book={book} win={win} against={against} onToast={onToast} />
      <WeekdayCard book={book} win={win} onToast={onToast} />
      {line !== null && <RxCard items={items} pair={pair} grouped={grouped} onToast={onToast} />}
      {/* 볼 달을 바꿔도 고른 숫자가 남게 한 자리에만 둔다(AC-21507.1) */}
      <AgainGridCard book={book} items={items} win={win} grouped={grouped} onToast={onToast} />
    </>
  )
}

export function AgainPane({ again: { state, book, retry }, ...rest }: AgainPaneProps) {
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
  if (book === null || !canSee(book)) return <p className={SAY}>아직 볼 수 있는 달이 없어요. 비트 PC에서 통계를 불러오면 보여요</p>
  return <Cards book={book} {...rest} />
}
