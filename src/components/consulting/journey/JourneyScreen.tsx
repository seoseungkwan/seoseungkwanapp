'use client'

import { useMemo, useState } from 'react'
import { comparePeriod } from '@/components/admin/compare/stats/period'
import { ds } from '@/components/ui/classes'
import { addDays } from '@/lib/analytics/dates'
import { doctorNames, journeyOf } from '@/lib/consulting/journey'
import { rangeText } from '@/lib/consulting/period'
import type { ClinicInput } from '@/types/consulting'
import { spanFor } from '../BoardCards'
import { ClinicGate, Loading, LoadState, Retry } from '../parts/LoadState'
import { ClinicPicker, PeriodPicker } from '../parts/pickers'
import { useAsked, useConsulting, useLong } from '../provider'
import { useClinicBoard } from '../useClinicBoard'
import { BlockCard } from './BlockCard'
import { BookingCard } from './BookingCard'
import { CheckCard } from './CheckCard'
import { FlowCard } from './FlowCard'
import { FatesCard, MovesCard, TreatmentsCard } from './TreatCards'

// 컨설팅 › 환자 진료 과정(specs/consulting REQ-13212, design.md §10). 셈은 lib/consulting/journey.ts.
// 통계 저장본(재방문 · 처방 흐름)은 저장된 기간으로만 있어 고른 기간을 가장 가까운 저장 기간으로 바꾸고 그렇다고 적는다.
// 예약 한 건마다와 주사 저장본은 이 화면을 열 때만 읽는다. 환자 한 사람의 길은 읽지 않는다

const REBOOK_DAYS = 14

export function JourneyScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  const [doctor, setDoctor] = useState('')
  const { picked, inputs } = useConsulting()
  const months = picked ? inputs[picked.id]?.months : undefined
  const doctors = useMemo(() => [...doctorNames(months ?? [])], [months])
  const chosen = doctors.some(([key]) => key === doctor) ? doctor : ''
  return (
    <LoadState>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <ClinicPicker />
        <PeriodPicker compare={false} />
        {doctors.length > 1 ? (
          <select aria-label="원장님" value={chosen} onChange={(e) => setDoctor(e.target.value)} className={`${ds.input} w-40 cursor-pointer`}>
            <option value="">모든 원장님</option>
            {doctors.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <ClinicGate>{(input) => <Journeys key={input.clinic.id} input={input} today={today} doctor={chosen || null} />}</ClinicGate>
    </LoadState>
  )
}

function Journeys({ input, today, doctor }: { input: ClinicInput; today: string; doctor: string | null }) {
  const { period, store } = useConsulting()
  const id = input.clinic.id
  const picked = useMemo(() => spanFor(period.range, today), [period.range, today])
  const { range, prev } = useMemo(() => comparePeriod(picked.span, today), [picked.span, today])
  const clinics = useMemo(() => [input.clinic], [input.clinic])
  const stats = useClinicBoard(clinics, 'retention', picked.span)
  const inj = useAsked(`inj|${id}`, () => store.inj(id))
  // 취소 뒤 14일 안에 다시 예약했는지는 기간 끝 뒤까지 읽어야 안다
  const late = addDays(range.to, REBOOK_DAYS)
  const until = late < today ? late : today
  const slots = useAsked(`slots|${id}|${range.from}|${until}`, () => store.slots(id, range.from, until))
  const long = useLong((prev?.from ?? range.from) < input.series.from ? id : null)

  const state = stats.byId[id]
  const data = state?.kind === 'ready' ? state.data : null
  const journey = useMemo(
    () => journeyOf(input, { range, prev, retention: data?.slices.retention.totals ?? null, rx: data?.slices.rx.totals ?? null, inj: inj.value ?? [], slots: slots.value, doctor }),
    [input, range, prev, data, inj.value, slots.value, doctor],
  )
  const failed = state?.kind === 'failed' || stats.status === 'missing'
  const saved = state?.kind === 'ready' ? state.saved : null
  const notes = [
    picked.exact ? null : `치료 흐름은 저장된 기간으로만 볼 수 있어요. 고른 기간 대신 ${rangeText(range)} 숫자예요.`,
    saved === 'none' || saved === 'old' ? '이 기간 통계가 저장되어 있지 않아 치료 흐름과 원장님별 숫자가 비어 있어요. 그 의원에서 통계 탭을 한 번 열면 저장돼요.' : null,
    saved === 'uisarang' ? '의사랑을 쓰는 의원이라 치료 흐름과 주사 숫자가 없어요.' : null,
    long === 'failed' ? '오래된 날짜의 숫자를 읽지 못해 앞 기간과 견주지 못했어요.' : null,
  ].filter((note) => note !== null)
  return (
    <>
      {notes.map((note) => (
        <p key={note} className="text-small text-st-ink-2">
          {note}
        </p>
      ))}
      {failed ? <Retry onRetry={stats.retry} /> : null}
      {data === null && !failed ? (
        <Loading text="통계 저장본을 읽는 중이에요" />
      ) : (
        <>
          <FlowCard funnel={journey.funnel} />
          <div className="grid grid-cols-2 items-start gap-4">
            <MovesCard moves={journey.moves} />
            <CheckCard clinicId={id} checks={journey.checks} caveats={journey.caveats} />
          </div>
          <TreatmentsCard rows={journey.treatments} />
          <FatesCard fates={journey.fates} />
          <BookingCard bookings={journey.bookings} slots={slots} />
        </>
      )}
      <BlockCard path={journey.blockPath} asked={inj} />
    </>
  )
}
