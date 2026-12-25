'use client'

import { useMemo } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { monthRange } from '@/lib/analytics/dates'
import { shownOf, type WhoBook } from '@/lib/revenue/deep/who/book'
import { talkWho } from '@/lib/revenue/deep/who/talk'
import { NOTE } from '../parts'
import { TalkLines } from '../TalkCard'
import { AgeMovesCard } from './AgeMovesCard'
import { AgeGridCard, DoctorGridCard, TimeGridCard } from './GridCards'
import { PeopleCard } from './PeopleCard'
import type { DeepWho } from './useDeepWho'

// 깊이 보기 [환자](spec stats-deep-who REQ-21201 ~ REQ-21208): 저장된 달 합계로 세는 칸 여섯. 셈은 lib/revenue/deep/who(순수)이고 여기는 그리기만 한다.
// 환자 줄은 없다(나이대 · 요일 · 시간 · 원장님마다 수만)

export type WhoPaneProps = { who: DeepWho; hospitalName: string; onToast: (text: string) => void }

function Cards({ book, hospitalName, onToast }: Omit<WhoPaneProps, 'who'> & { book: WhoBook }) {
  const lines = useMemo(() => talkWho(book, formatWon), [book])
  const blank = shownOf(book).filter(({ state }) => state !== 'ok').length
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className={NOTE}>{`끝난 달만 담았어요.${book.running === null ? '' : ` ${Number(book.running.slice(5))}월은 끝나면 보여요.`}`}</p>
        {blank > 0 && <p className="text-small text-st-warn-ink">{`비어 있는 달 ${blank}개는 통계에서 그 달을 다시 불러오면 보여요.`}</p>}
      </div>
      <div className="grid grid-cols-1 gap-5 min-[1100px]:grid-cols-2">
        <TalkLines lines={lines} end={monthRange(book.months[0]!.month).to} hospitalName={hospitalName} onToast={onToast} />
        <AgeMovesCard book={book} />
      </div>
      <PeopleCard book={book} onToast={onToast} />
      <AgeGridCard book={book} onToast={onToast} />
      <TimeGridCard book={book} onToast={onToast} />
      <DoctorGridCard book={book} onToast={onToast} />
    </>
  )
}

export function WhoPane({ who: { state, book, retry }, ...rest }: WhoPaneProps) {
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
  if (book === null || shownOf(book).every((month) => month.state !== 'ok')) return <p className="py-8 text-body text-st-ink-2">아직 볼 수 있는 달이 없어요. 비트 PC에서 통계를 불러오면 보여요</p>
  return <Cards book={book} {...rest} />
}
