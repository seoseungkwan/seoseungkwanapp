'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { comparePeriod } from '@/components/admin/compare/stats/period'
import { rangeText } from '@/lib/consulting/period'
import { bottleneckOf, staffingOf, type Bottleneck } from '@/lib/consulting/staffing'
import type { ClinicInput } from '@/types/consulting'
import { STAFF_JOBS, type StaffJob } from '@/types/staff'
import { spanFor } from '../BoardCards'
import { Panel, Segment, SubTitle } from '../parts/cards'
import { Loading, Retry } from '../parts/LoadState'
import { useAsked, useConsulting } from '../provider'
import { useClinicBoard } from '../useClinicBoard'
import { Later, LIST, Notes } from './common'
import { StaffingView } from './StaffingView'

// 시간대별 사람과 막히는 곳(AC-13221.1 · AC-13221.5). 접수 · 머문 시간은 통계 저장본에서, 예약은 예약 줄에서 온다.
// 둘 다 무거워서 이 칸을 처음 볼 때만 읽는다

type Job = 'all' | StaffJob

export function HoursPanel({ input }: { input: ClinicInput }) {
  return (
    <Panel title="시간대별 사람과 막히는 곳" desc="환자가 몰리는 시간과 직원 근무 시간을 나란히 놓고 봐요">
      <Later label="시간대 자료 불러오기" text="시간대별 접수와 예약을 이 칸을 볼 때만 읽어요">
        {() => <Opened input={input} />}
      </Later>
    </Panel>
  )
}

function Opened({ input }: { input: ClinicInput }) {
  const { today, period, store } = useConsulting()
  const { clinic, facts } = input
  const [job, setJob] = useState<Job>('all')
  const { span, exact } = useMemo(() => spanFor(period.range, today), [period.range, today])
  const range = useMemo(() => comparePeriod(span, today).range, [span, today])
  const clinics = useMemo(() => [clinic], [clinic])
  const board = useClinicBoard(clinics, 'ops', span)
  const slots = useAsked(`slots|${clinic.id}|${range.from}|${range.to}`, () => store.slots(clinic.id, range.from, range.to))
  const state = board.byId[clinic.id]
  const ready = state?.kind === 'ready'
  const ops = ready ? state.data.slices.ops : null

  const staffing = useMemo(
    () => (ready ? staffingOf(input, { range, hours: ops?.heat ?? null, arrivals: ops?.visits ?? null, jobs: job === 'all' ? undefined : [job] }) : null),
    [ready, input, range, ops, job],
  )
  const waiting = slots.state === 'loading'
  const jam = useMemo(
    () => (ready && !waiting ? bottleneckOf(input, { range, hours: ops?.heat ?? null, arrivals: ops?.visits ?? null, stays: ops?.stay?.now ?? null, slots: slots.value }) : null),
    [ready, waiting, input, range, ops, slots.value],
  )
  const jobs = STAFF_JOBS.filter((one) => facts?.members.some((m) => m.job === one))

  if (state?.kind === 'failed') return <Retry onRetry={board.retry} />
  if (board.status === 'missing') return <p className="text-small text-st-ink-2">통계를 읽는 서버 함수가 아직 없어 시간대를 그리지 못해요.</p>
  if (staffing === null) return <Loading text="시간대별 접수를 읽는 중이에요" />
  return (
    <div className="grid min-w-0 gap-5">
      <Block
        title="직원 한 사람마다 환자"
        side={jobs.length > 1 ? <Segment<Job> label="직군" options={[{ id: 'all', name: '모든 직원' }, ...jobs.map((one) => ({ id: one, name: one }))]} value={job} onPick={setJob} /> : null}
      >
        {'why' in staffing ? <p className="text-body text-st-ink-2">{staffing.why}</p> : <StaffingView staffing={staffing} />}
      </Block>
      <div className="border-t border-st-line pt-5">
        <Block title="가장 막히는 시간과 자리">
          {jam === null ? <Loading text="예약을 읽는 중이에요" /> : 'why' in jam ? <p className="text-body text-st-ink-2">{jam.why}</p> : <Jam jam={jam} />}
          {slots.state === 'failed' ? (
            <div className="mt-3">
              <Retry onRetry={slots.retry} />
            </div>
          ) : null}
        </Block>
      </div>
      <Notes lines={[`${rangeText(range)} 숫자로 봤어요.${exact ? '' : ' 시간대별 접수는 저장된 기간으로만 볼 수 있어서 고른 기간과 달라요.'}`]} />
    </div>
  )
}

function Block({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <SubTitle>{title}</SubTitle>
        {side}
      </div>
      {children}
    </div>
  )
}

function Jam({ jam }: { jam: Bottleneck }) {
  return (
    <>
      {jam.worst ? <p className="text-body font-semibold text-st-ink">{jam.worst.text}</p> : null}
      <ul className={`mt-2 ${LIST} text-body text-st-ink-2`}>
        {jam.spots.map((spot) => (
          <li key={spot.id}>{spot.text}</li>
        ))}
        {jam.missing.map((one) => (
          <li key={one.id} className="text-small text-st-muted">
            {one.name}: {one.why}
          </li>
        ))}
      </ul>
      <Notes lines={jam.caveats} />
    </>
  )
}
