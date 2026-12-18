'use client'

import { useState } from 'react'
import { formatCount } from '@/components/charts/format'
import { planMarkFrom } from '@/lib/patients/expect'
import type { DateRange } from '@/types/dates'
import type { PlanPerson } from '@/types/patients'
import { isOfDoctor, NO_DOCTORS, type DoctorChoice } from './doctors'
import { Segment } from './PlanSegment'
import { ErrorLine } from './rows/FollowupRows'
import { PlanPeopleRows } from './rows/PlanPeopleRows'
import { usePlanPeople, type NamesLink } from './usePlanPeople'

export type { NamesLink }

// 예정 인원의 이름 명단(spec fu-missed REQ-15504). 고른 기간에 진료 · 주사로 오실 분을 모두 보이고, 지난 날이 들었으면 오신 분 · 안 오신 분으로 거른다.
// 이름 · 전화는 rows/PlanPeopleRows가 props로만 그린다. 읽는 중이나 못 읽음을 빈 명단으로 보이지 않는다

const READING = '이름을 불러오고 있어요.'
const FAILED = '이름 명단을 불러오지 못했어요.'
const MARKS_BLOCKED = '연락 표시를 불러오지 못해 [연락함]을 쓸 수 없어요.'
const HELP = '늦게 오신 분은 예정한 날 뒤에 오신 분이고, 온 날을 적어요. 안 오신 분은 그 뒤로도 아직 안 오신 분이에요.'

const TOO_OLD = '석 달 넘게 지난 예정에는 [연락함]을 표시할 수 없어요.'

type Show = 'all' | 'missed' | 'late' | 'came'
const EMPTY: Record<Show, string> = { all: '이 기간에 오실 분이 없어요.', missed: '안 오신 분이 없어요.', late: '늦게 오신 분이 없어요.', came: '오신 분이 없어요.' }

export function PlanPeople({
  span,
  name,
  today,
  ready,
  error,
  retry,
  link,
  doctors = NO_DOCTORS,
}: {
  span: DateRange
  /** 보는 쪽 이름: 12월 3일 (목) */
  name: string
  today: string
  /** 명단에 쓸 달을 다 읽었는가 */
  ready: boolean
  /** 그 달들을 못 읽은 번호와 다시 읽기 */
  error: string | null
  retry(): void
  link: NamesLink
  doctors?: DoctorChoice
}) {
  const people = usePlanPeople(link, span.from, span.to, ready)
  const [show, setShow] = useState<Show>('all')
  const begun = span.from <= today
  const todayOnly = span.from === today && span.to === today
  // 오늘 하루만 볼 때는 아직 안 오신 분도 안 오신 분 쪽에 보인다. 여러 날이면 오늘은 아직 안 끝나 넣지 않는다.
  // 늦게 오신 분은 안 오신 분과 따로 본다(spec fu-late AC-15802.3). 오늘 하루면 늦게 오신 분이 생길 수 없어 단추가 없다
  const tests: Record<Exclude<Show, 'all'>, (row: PlanPerson) => boolean> = {
    missed: ({ state }) => state === 'missed' || (todayOnly && state === 'today'),
    late: ({ state }) => state === 'late',
    came: ({ state }) => state === 'came',
  }
  const picked: Show = !begun || (todayOnly && show === 'late') ? 'all' : show
  const rows = people.rows?.filter((row) => isOfDoctor(row, doctors.value)) ?? null
  const shown = rows?.filter((row) => picked === 'all' || tests[picked](row)) ?? []
  const count = (test: (row: PlanPerson) => boolean) => (rows === null ? '' : ` ${formatCount(rows.filter(test).length)}명`)
  const markFrom = planMarkFrom(today)
  const code = people.code ?? (ready ? null : error)

  return (
    <section className="mt-4 min-w-0">
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="text-subtitle font-semibold text-ink">{name} 오실 분 이름</h3>
        {begun ? (
          <Segment<Show>
            label="누구를 볼까요"
            options={[
              ['all', `전체${count(() => true)}`],
              ['missed', `${todayOnly ? '아직 안 오신 분' : '안 오신 분'}${count(tests.missed)}`],
              ...(todayOnly ? [] : [['late', `늦게 오신 분${count(tests.late)}`] as const]),
              ['came', `오신 분${count(tests.came)}`],
            ]}
            value={picked}
            onPick={setShow}
          />
        ) : (
          rows !== null && <p className="text-small font-semibold text-ink">{formatCount(rows.length)}명</p>
        )}
      </div>
      {begun && !todayOnly && (
        <p className="mt-1 text-small text-muted">
          {HELP}
          {span.from < markFrom && ` ${TOO_OLD}`}
        </p>
      )}
      {!link.view.marksLoaded && (
        <div className="mt-3">
          <ErrorLine text={MARKS_BLOCKED} code={link.storeCode ?? 'E-STORE-FAILED'} />
        </div>
      )}
      {code !== null && (
        <div role="alert" className="mt-3">
          <ErrorLine text={FAILED} code={code} onReload={people.code === null ? retry : people.retry} action="다시 읽기" />
        </div>
      )}
      {code === null && rows === null && (
        <p role="status" className="mt-3 text-small text-muted">
          {READING}
        </p>
      )}
      {code === null && rows !== null && (
        <PlanPeopleRows
          rows={shown}
          withState={begun}
          onMark={people.mark}
          busyKeys={people.busyKeys}
          markErrors={people.markErrors}
          marksBlocked={!link.view.marksLoaded}
          markFrom={markFrom}
          doctors={doctors.options}
          emptyText={rows.length === 0 ? EMPTY.all : EMPTY[picked]}
        />
      )}
    </section>
  )
}
