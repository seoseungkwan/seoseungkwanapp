'use client'

import { useMemo, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { codeUnit, groupUnit, type RxBook } from '@/lib/revenue/deep/rx/book'
import { talkRx } from '@/lib/revenue/deep/rx/talk'
import type { RxGroup } from '@/types/rxGroups'
import { NOTE, Seg } from '../parts'
import { TalkLines } from '../TalkCard'
import { PriceCard, ShareCard, TurnoverCard } from './ListCards'
import { MoversCard } from './MoversCard'
import { RxTable } from './RxTable'
import type { DeepRx } from './useDeepRx'

// 깊이 보기 [처방](spec stats-deep-rx REQ-21101 ~ REQ-21108): 저장된 달마다 처방 합으로 세는 칸 여섯. 셈은 lib/revenue/deep/rx(순수)이고 여기는 그리기만 한다.
// 환자 줄은 없다(처방마다 건수 · 금액 합계만)

const UNITS = [
  { id: 'group', name: '묶음' },
  { id: 'code', name: '처방 하나씩' },
] as const

export type RxPaneProps = {
  rx: DeepRx
  /** 저장된 처방 묶음. 없거나 아직 못 읽었으면 null · 빈 목록 */
  groups: readonly RxGroup[] | null
  hospitalName: string
  onToast: (text: string) => void
}

type CardsProps = Omit<RxPaneProps, 'rx'> & { book: RxBook; names: ReadonlyMap<string, string> }

function Cards({ book, names, groups, hospitalName, onToast }: CardsProps) {
  const [by, setBy] = useState<(typeof UNITS)[number]['id']>('group')
  const each = useMemo(() => codeUnit(names), [names])
  const grouped = useMemo(() => (groups === null || groups.length === 0 ? null : groupUnit(groups)), [groups])
  const unit = by === 'group' && grouped !== null ? grouped : each
  const lines = useMemo(() => talkRx({ book, unit, names: each, won: formatWon }), [book, unit, each])
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {grouped !== null && <Seg label="나눌 단위" items={UNITS} value={by} onPick={setBy} />}
        <span className={NOTE}>처방 금액은 처방한 날 기준이고 할인 · 환불이 빠지지 않아 매출과 조금 달라요</span>
      </div>
      <div className="grid grid-cols-1 gap-5 min-[1100px]:grid-cols-2">
        <TalkLines lines={lines} end={book.end} hospitalName={hospitalName} onToast={onToast} />
        <ShareCard book={book} names={each} />
      </div>
      <MoversCard book={book} unit={unit} />
      <RxTable book={book} unit={unit} onToast={onToast} />
      <TurnoverCard book={book} names={each} />
      <PriceCard book={book} names={each} />
    </>
  )
}

export function RxPane({ rx: { state, book, names, retry }, ...rest }: RxPaneProps) {
  if (state === 'reading')
    return (
      <p role="status" className="py-8 text-body text-st-ink-2">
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
  if (book === null || [...book.sums.values()].every((lines) => lines.size === 0)) return <p className="py-8 text-body text-st-ink-2">아직 저장된 처방 숫자가 없어요</p>
  return <Cards book={book} names={names} {...rest} />
}
