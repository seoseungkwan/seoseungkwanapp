'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { monthOf, monthRange } from '@/lib/analytics/dates'
import { deepEnd, toDeepDays, type Measure } from '@/lib/revenue/deep/days'
import { monthRows } from '@/lib/revenue/deep/months'
import { sumDeep } from '@/lib/revenue/deep/sum'
import type { DayPayload } from '@/types/payload'
import type { RevenueDayRow } from '@/types/revenue'
import { CheckBar, type CanCheck } from './CheckBar'
import { CrowdCard, RankCard, ThirdsCard } from './GroupCards'
import { RollCard, ShiftCard } from './Lines'
import { MonthTable } from './MonthTable'
import { fullDay, MEASURES, NOTE, Seg } from './parts'
import { TalkCard } from './TalkCard'
import type { BitCheck } from './useBitCheck'
import type { DeepDaysState } from './useDeepDays'
import { WhyCard } from './WhyCard'
import { YearCalendar } from './YearCalendar'

// 통계 탭 [깊이 보기](spec stats-deep REQ-20901 ~ REQ-20909): 저장된 날마다 숫자 25달치로 세는 칸 아홉. 위에서 고른 기간과 상관없다.
// 비트 병원은 [처방] · [하루 치료량] · [치료받은 분] · [재방문] · [환자] · [병마다 경과] · [신환 1년]을 누르면 처방 칸 여섯(rx, spec stats-deep-rx) · 하루 치료량 칸 여섯(daily, spec stats-deep-daily) · 치료받은 분 칸 여섯(treated, spec stats-deep-people) · 재방문 칸 여섯(again, spec stats-deep-again) · 환자 칸 여섯(who, spec stats-deep-who) · 병마다 경과 칸 셋(course, spec dx-course) · 신환 1년 칸 일곱(year, spec fresh-year)이 대신 보인다. 어느 쪽인지는 화면이 든다(눌러야 읽는다).
// 셈은 모두 lib/revenue/deep(순수)이고 여기는 그리기만 한다. 환자 줄은 없다(날마다 합계만)

/** 깊이 볼 것: 내원 · 매출 아홉 칸 / 처방 · 하루 치료량 · 치료받은 분 · 재방문 · 환자 여섯 칸씩 / 병마다 경과 세 칸 / 신환 1년 일곱 칸 */
export type DeepSide = 'base' | 'rx' | 'daily' | 'treated' | 'again' | 'who' | 'course' | 'year'
const SIDES: readonly { id: DeepSide; name: string }[] = [
  { id: 'base', name: '내원 · 매출' },
  { id: 'rx', name: '처방' },
  { id: 'daily', name: '하루 치료량' },
  { id: 'treated', name: '치료받은 분' },
  { id: 'again', name: '재방문' },
  { id: 'who', name: '환자' },
  { id: 'course', name: '병마다 경과' },
  { id: 'year', name: '신환 1년' },
]

export type DeepTabProps = {
  state: DeepDaysState
  sales: readonly RevenueDayRow[]
  /** 통계 날 숫자(접수 · 신환). 비트는 매출 줄이 없는 날만 메우고, 의사랑은 신환이 여기에만 있다 */
  wide: readonly DayPayload[]
  lastDay: string
  uis: boolean
  hospitalName: string
  check: BitCheck
  /** 지금 이 PC에서 비트와 맞춰 볼 수 있는가 */
  can: CanCheck
  /** 다른 불러오기가 도는 중 */
  busy: boolean
  onRetry: () => void
  onToast: (text: string) => void
  /** 처방 · 하루 치료량 · 치료받은 분 · 재방문 · 환자 · 병마다 경과 · 신환 1년 칸들. 없으면(의사랑) 단추도 없다 */
  rx?: ReactNode
  daily?: ReactNode
  treated?: ReactNode
  again?: ReactNode
  who?: ReactNode
  course?: ReactNode
  year?: ReactNode
  side?: DeepSide
  onSide?: (side: DeepSide) => void
}

const MONEY: ReadonlySet<Measure> = new Set<Measure>(['revenue', 'fee'])
const PAIR = 'grid grid-cols-1 gap-5 min-[1100px]:grid-cols-2'

export function DeepTab({ state, sales, wide, lastDay, uis, hospitalName, check, can, busy, onRetry, onToast, rx, daily, treated, again, who, course, year, side = 'base', onSide }: DeepTabProps) {
  const [picked, setPicked] = useState<Measure>('visits')
  const days = useMemo(() => {
    const visits = wide.filter(({ partial }) => !partial).map(({ day, totals }) => ({ day, visits: totals.patients, fresh: totals.newPatients }))
    return toDeepDays(sales, visits, uis).filter(({ day }) => day <= lastDay)
  }, [sales, wide, uis, lastDay])
  const end = deepEnd(days, lastDay)
  const gaps = !uis
  const rows = useMemo(() => (end === null ? [] : monthRows(days, end, gaps)), [days, end, gaps])
  const holes = useMemo(() => (end === null ? 0 : sumDeep(days, { from: monthRange(monthOf(days[0]!.day)).from, to: end }, gaps).holes), [days, end, gaps])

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
        <button type="button" onClick={onRetry} className={ds.button.secondary}>
          다시 읽기
        </button>
      </div>
    )

  // 하루 숫자가 아직 없어도 비트에서 따로 세는 두 보기는 연다(fresh-year AC-21901.1)
  const others: Partial<Record<DeepSide, ReactNode>> = end === null ? { course, year } : { rx, daily, treated, again, who, course, year }
  const sides = SIDES.filter(({ id }) => id === 'base' || others[id] !== undefined)
  const now = others[side] === undefined ? 'base' : side
  const picker = sides.length > 1 && (
    <div>
      <Seg label="깊이 볼 것" items={sides} value={now} onPick={(next) => onSide?.(next)} />
    </div>
  )
  if (end === null)
    return (
      <div className="flex flex-col gap-5">
        {picker}
        {others[now] ?? <p className="py-8 text-body text-st-ink-2">아직 저장된 숫자가 없어요</p>}
      </div>
    )

  const money = days.some(({ revenue }) => revenue !== null)
  const measures = MEASURES.filter(({ id }) => money || !MONEY.has(id))
  const measure = measures.some(({ id }) => id === picked) ? picked : 'visits'
  const view = { days, end, gaps, measure }
  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-st bg-surface px-6 py-5 shadow-st-card">
        <p className="text-body text-st-ink-2">
          <b className="font-semibold text-st-ink">{`${fullDay(end)}까지`}</b> 저장된 하루 숫자로 셌어요.
          {holes > 0 && <span className="text-st-warn-ink">{` 저장 안 된 날이 ${holes}일 있어요. 그날이 든 기간은 견주지 않아요.`}</span>}
        </p>
        {!uis && <CheckBar end={end} check={check} can={can} busy={busy} />}
      </div>
      {picker}
      {others[now] ?? (
        <>
          <div className={PAIR}>
            <TalkCard days={days} end={end} gaps={gaps} hospitalName={hospitalName} onToast={onToast} />
            <WhyCard days={days} end={end} gaps={gaps} months={rows.map(({ month }) => month)} />
          </div>
          <MonthTable rows={rows} money={money} uis={uis} onToast={onToast} />
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <span aria-hidden="true" className="text-st-15 font-semibold text-st-ink">
              볼 숫자
            </span>
            <Seg label="볼 숫자" items={measures} value={measure} onPick={setPicked} />
            <span className={NOTE}>아래 달력 · 달라진 때 · 흐름 · 많고 적었던 날이 함께 바뀌어요</span>
          </div>
          <YearCalendar {...view} />
          <div className={PAIR}>
            <ShiftCard {...view} />
            <RollCard {...view} />
          </div>
          <div className={PAIR}>
            <RankCard days={days} end={end} measure={measure} />
            <ThirdsCard days={days} end={end} money={money} />
          </div>
          <CrowdCard days={days} end={end} money={money} />
        </>
      )}
    </div>
  )
}
