'use client'

import { formatWon } from '@/components/revenue/money'
import { talkYear } from '@/lib/analytics/freshYear/talk'
import { monthRange } from '@/lib/analytics/dates'
import type { YearSaved } from '@/types/freshYear'
import { CountedPane, type CountBarProps } from '../CountedPane'
import { monthText } from '../parts'
import { TalkLines } from '../TalkCard'
import type { FreshYear } from './useFreshYear'
import { BandCard, FirstCard, MonthsCard, StepsCard, TopCard, WhoCard } from './YearCards'

// 깊이 보기 [신환 1년](spec fresh-year REQ-21901 · REQ-21904 ~ REQ-21909): 비트 PC에서 세어 저장한 합계로 그리는 칸 일곱. 셈은 lib/analytics/freshYear(순수)이고 여기는 그리기만 한다

const HOW = '매출은 진료비 전체(환자분이 내신 돈 + 공단에서 받는 돈)를 수납한 날로 셌어요. 신환은 비트에서 신환으로 접수한 분이에요'
const PAIR = 'grid grid-cols-1 gap-5 min-[1100px]:grid-cols-2'

export type YearPaneProps = CountBarProps & { fresh: FreshYear; hospitalName: string; onToast: (text: string) => void }

export function YearPane({ fresh, hospitalName, onToast, ...bar }: YearPaneProps) {
  return (
    <CountedPane counted={fresh} about={({ body }: YearSaved) => `${monthText(body.from)} ~ ${monthText(body.to)} 숫자예요`} how={HOW} takes="2~3분 걸려요." until="까지" {...bar}>
      {({ body }) => (
        <>
          <div className={PAIR}>
            <TalkLines lines={talkYear(body, formatWon)} end={monthRange(body.to).to} hospitalName={hospitalName} onToast={onToast} />
            <StepsCard body={body} />
          </div>
          <div className={PAIR}>
            <BandCard body={body} />
            <TopCard body={body} />
          </div>
          <FirstCard body={body} onToast={onToast} />
          <WhoCard body={body} onToast={onToast} />
          <MonthsCard body={body} onToast={onToast} />
        </>
      )}
    </CountedPane>
  )
}
