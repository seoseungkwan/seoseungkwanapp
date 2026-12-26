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
  const blank = shownOf(book).filter(({ state }) => state !== 'ok')
  const last = book.months[0]!.month
  // 하루 숫자 쪽이 옛 값이면 그 달을 다시 불러와도 안 맞는다(매출은 빈 날과 어제만 다시 읽는다) → 맞춰 보기로 하루 숫자를 고친다
  const more = blank.some(({ state }) => state === 'stale') ? ' 그래도 비어 있으면 위 [비트와 맞춰 보기]에서 그 달을 맞춰 주세요.' : ''
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className={NOTE}>{`끝난 달만 담았어요.${book.running === null ? '' : ` ${Number(book.running.slice(5))}월은 끝나면 보여요.`}`}</p>
        {blank.length > 0 && <p className="text-small text-st-warn-ink">{`비어 있는 달 ${blank.length}개는 통계에서 그 달을 다시 불러오면 보여요.${more}`}</p>}
      </div>
      <div className="grid grid-cols-1 gap-5 min-[1200px]:grid-cols-2">
        <TalkLines lines={lines} none={`${Number(last.slice(5))}월 숫자가 비어 있어 아직 보고할 내용이 없어요`} end={monthRange(last).to} hospitalName={hospitalName} onToast={onToast} />
        <AgeMovesCard book={book} onToast={onToast} />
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
