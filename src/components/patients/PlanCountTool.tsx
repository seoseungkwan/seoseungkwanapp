'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatCount } from '@/components/charts/format'
import { Icon } from '@/components/common/Icon'
import { addDays, compareYmd } from '@/lib/analytics/dates'
import { peopleMonths } from '@/lib/patients/expect'
import { josa } from '@/lib/calendar/josa'
import type { PlanCounts } from '@/types/patients'
import { DoctorPick } from './DoctorPick'
import { monthsOfDoctor, NO_DOCTORS, type DoctorChoice } from './doctors'
import { lateKnown } from './laterReads'
import { MissAverage } from './MissAverage'
import { NextDays } from './NextDays'
import { avgWanted, type AvgSpan } from './planAverage'
import { PlanCalendar } from './PlanCalendar'
import {
  deltaText,
  jumpsOf,
  longName,
  monthsOf,
  openDay,
  pickA,
  pickB,
  pickRel,
  PLAN_RELS,
  PLAN_UNITS,
  relFrom,
  shortName,
  spanOf,
  startPick,
  stillMissed,
  sumOf,
  turnCal,
  type PlanPick,
  type PlanSum,
} from './planCount'
import { PlanPairs } from './PlanPairs'
import { PlanPeople, type NamesLink } from './PlanPeople'
import { PlanPicker, SIDE_WORD, Swatch, UNIT_WORD } from './PlanPicker'
import { Segment } from './PlanSegment'
import { SMALL_TEXT_BUTTON } from './ReservationTool'

// 예정 인원 도구(spec plan-count REQ-14907, 시안 docs/mockups/plan-count ?s=day · week · month). 차트에 적힌 확실한 예정으로 날마다 몇 분이 오실지 본다.
// 환자 값은 오지 않는다: 자료는 날마다의 수(PlanCounts)뿐이고, 보려는 달을 want로 알리면 훅이 모자란 기록을 읽어 months를 채운다.
// 읽지 않은 달은 0이 아니라 '–'다. 먼저 온 쪽을 먼저 그린다. 오늘은 counts.today만 쓴다.
// 이름 명단(spec fu-missed)은 PlanPeople이 Worker에 따로 물어 그린다. 숫자 아래에서 [이름 명단]과 [달력 · 견주기]를 하나씩 보인다.
// 날짜 셈 · 이름은 planCount.ts, 날짜 고르기는 PlanPicker, 달력은 PlanCalendar, 견주기는 PlanPairs다

/** 도구 머리 글(시안 .sh). 잇는 쪽이 읽는 중 · 오류 자리의 머리에도 같은 글을 쓴다 */
export const PLAN_HEAD = {
  title: '예정 인원',
  desc: '원장님이 차트에 적은 다음 날짜로, 진료나 주사로 오실 분이 몇 명인지 세요. "아프면 오세요"는 세지 않아요.',
}
const READING = '비트에서 지난 기록을 읽는 중이에요'
const FAILED = '이 기간을 다 읽지 못했어요.'
const UNKNOWN = '–'

const PANES = [
  ['names', '이름 명단'],
  ['calendar', '달력 · 견주기'],
  ['avg', '안 오심 평균'],
  ['next', '다음 날짜 요일'],
] as const
type Pane = (typeof PANES)[number][0]

const PICK_ROW = 'flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2'
const PICK_NAME = 'w-15 whitespace-nowrap text-small font-semibold text-ink'
// 좁은 창에서는 이 칸만 옆으로 밀린다. 4px은 초점 고리가 잘리지 않게
const SCROLL = 'relative -mx-1 -mb-1 min-w-0 overflow-x-auto p-1'

/** 큰 숫자 하나: 보는 쪽 수 · 차이 · 비교할 쪽 수. 모르는 쪽은 –이고 차이는 둘 다 알 때만 있다. base가 없으면 견주지 않는다(아직 안 끝난 오늘) */
function Figure({ name, swatch, a, b, base, alert = false }: { name: string; swatch?: 'visit' | 'inject'; a: number | null; b: number | null; base?: string; alert?: boolean }) {
  return (
    <div className="min-w-0 border-l border-line px-6 not-print:max-lg:px-3 first:border-l-0 first:pl-0 not-print:max-md:odd:border-l-0 not-print:max-md:odd:pl-0">
      <dt className="flex items-center gap-1.5 text-small font-medium text-ink-2">
        {swatch !== undefined && <Swatch of={swatch} />}
        {name}
      </dt>
      <dd className={`mt-0.5 whitespace-nowrap text-metric font-semibold ${alert && a !== null && a > 0 ? 'text-negative' : 'text-ink'}`}>
        {a === null ? UNKNOWN : formatCount(a)}
        {a !== null && <span className="ml-0.5 text-body font-medium text-ink-2">명</span>}
      </dd>
      {base !== undefined && (
        <dd className="mt-0.5 whitespace-nowrap not-print:max-lg:whitespace-normal text-small text-muted">
          {a !== null && b !== null && (
            <b className="mr-1.5 font-semibold text-ink">
              {deltaText(a, b)}
              {a === b ? '' : '명'}
            </b>
          )}
          {base} {b === null ? UNKNOWN : `${formatCount(b)}명`}
      </dd>
      )}
    </div>
  )
}

/** 빼고 센 치료 수와 정기 주사 수. 정기 주사를 모르면(recallOff) 0이 아니라 –이고, 켠 주사가 없으면 그 글이 없다 */
function asideText(sum: PlanSum | null, labels: readonly string[], recallOff: boolean): string {
  const people = (n: number | undefined) => (n === undefined ? UNKNOWN : formatCount(n))
  const therapy = `도수 · 충격파 같은 치료만 받으러 오실 ${people(sum?.therapy)}명은 빼고 셌어요.`
  if (labels.length === 0 && !recallOff) return therapy
  const names = labels.join(' · ') || '정기 주사'
  return `${therapy} ${names}${josa(names, '을/를')} 다시 맞을 때가 된 분은 따로 ${people(recallOff ? undefined : sum?.due)}명이에요.`
}

export function PlanCountTool({
  counts,
  labels,
  recallOff = false,
  head,
  names,
  onList,
  doctors = NO_DOCTORS,
}: {
  counts: PlanCounts
  /** 켠 정기 주사 이름 */
  labels: readonly string[]
  /** 정기 주사 설정이나 기록을 못 읽음: 그 수를 0이 아니라 –로 보인다 */
  recallOff?: boolean
  /** 도구 머리. 주지 않으면 PLAN_HEAD를 그린다 */
  head?: ReactNode
  /** 이름 명단이 Worker에 묻고 연락함을 저장하는 길 */
  names: NamesLink
  /** [명단 보기]: F/U 명단을 그 기간으로 연다 */
  onList(from: string, to: string): void
  /** 원장님 고르기(spec fu-doctor). 두 분이 안 되면 단추가 없다 */
  doctors?: DoctorChoice
}) {
  const { today, reading, errors } = counts
  const doctor = doctors.value
  const months = useMemo(() => monthsOfDoctor(counts.months, doctor), [counts.months, doctor])
  const [pick, setPick] = useState<PlanPick>(() => startPick('day', today))
  const [pane, setPane] = useState<Pane>('names')
  const [avgSpan, setAvgSpan] = useState<AvgSpan>('3')
  const { unit, a, b } = pick
  const spanA = spanOf(unit, a)
  const spanB = spanOf(unit, b)
  const sumA = sumOf(months, spanA)
  const sumB = sumOf(months, spanB)
  const base = shortName(unit, b, today)

  // 보려는 달이 바뀔 때만 알린다. want가 그림마다 새 함수여도 다시 부르지 않는다
  const wanted = monthsOf(pick)
  // 이름 명단은 늦게 오셨는지 보려고 그 뒤 몇 달을 더 쓴다. 숫자가 먼저 나오게 맨 뒤에 붙인다
  const nameMonths = peopleMonths(spanA.from, spanA.to, today)
  // 안 오심 평균 · 다음 날짜 요일은 그 칸을 열었을 때만 그 기간을 읽는다(spec fu-late AC-15803.5 · fu-weekday AC-15902.5)
  const avgOf = pane === 'avg' || pane === 'next' ? avgWanted(today, avgSpan) : []
  const asked = [...new Set([...wanted, ...nameMonths, ...avgOf])].join()
  const want = useRef(counts.want)
  useEffect(() => {
    want.current = counts.want
  })
  useEffect(() => {
    want.current(asked.split(','))
  }, [asked])
  // 지금 보는 달이 늦게 오신 분까지 다 왔으면 읽는 중 · 오류 글이 없다(앞서 보던 기간의 것일 수 있다, spec fu-late AC-15802.4)
  const missing = wanted.some((month) => {
    const days = months.get(month)
    return days === undefined || !lateKnown(days)
  })
  // 숫자와 이름 명단은 쓰는 달이 달라 오류도 따로 본다
  const errorOf = (of: readonly string[]) => of.map((month) => errors.get(month)).find((code) => code !== undefined) ?? null
  const error = errorOf(wanted)

  // 지난 날이 들었으면 오신 분 · 안 오신 분이 있다. 오늘 하루만이면 아직 안 끝나 견주지 않는다(spec fu-missed AC-15504.2)
  const begun = compareYmd(spanA.from, today) <= 0
  const todayOnly = spanA.from === today && spanA.to === today
  const pastB = compareYmd(spanB.from, today) < 0 ? sumB : null

  const tomorrow = addDays(today, 1)
  const ahead = compareYmd(spanA.to, tomorrow) > 0 || compareYmd(spanB.to, tomorrow) > 0

  return (
    <>
      {head ?? (
        <>
          <h2 className="text-subtitle font-semibold text-ink">{PLAN_HEAD.title}</h2>
          <p className="mt-0.5 max-w-170 text-small text-muted">{PLAN_HEAD.desc}</p>
        </>
      )}

      <div className="mt-4 grid gap-2 border-y border-line py-3 max-md:grid-cols-[minmax(0,1fr)]">
        {doctors.options.length > 0 && (
          <div className={PICK_ROW}>
            <span className={PICK_NAME}>원장님</span>
            <DoctorPick {...doctors} />
          </div>
        )}
        <div className={PICK_ROW}>
          <span className={PICK_NAME}>
            {SIDE_WORD.a} {UNIT_WORD[unit]}
          </span>
          <Segment label="얼마씩 볼까요" options={PLAN_UNITS} value={unit} onPick={(next) => setPick(startPick(next, today))} />
          <PlanPicker key={unit} side="a" pick={pick} today={today} months={months} onPick={(day) => setPick(pickA(pick, day, today))} />
          {jumpsOf(unit, today).map(([name, day]) => (
            <button key={name} type="button" aria-label={name === '지난주' || name === '지난달' ? `${name} 보기` : undefined} className={SMALL_TEXT_BUTTON} onClick={() => setPick(pickA(pick, day, today))}>
              {name}
            </button>
          ))}
        </div>
        <div className={PICK_ROW}>
          <span className={PICK_NAME}>
            {SIDE_WORD.b} {UNIT_WORD[unit]}
          </span>
          <Segment
            label="자주 쓰는 비교"
            options={PLAN_RELS[unit]}
            value={pick.rel}
            off={(rel) => relFrom(unit, a, rel, today) === null}
            onPick={(rel) => setPick(pickRel(pick, rel, today))}
          />
          <PlanPicker key={unit} side="b" pick={pick} today={today} months={months} onPick={(day) => setPick(pickB(pick, day))} />
        </div>
      </div>

      {missing && error !== null && (
        <p role="alert" className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
          <Icon name="stop" size={14} className="shrink-0 text-negative" />
          <span>{FAILED}</span>
          <span className="text-caption text-ink-2">오류 번호 {error}</span>
          <button type="button" className={SMALL_TEXT_BUTTON} onClick={() => counts.retry()}>
            다시 읽기
          </button>
        </p>
      )}
      {missing && error === null && (
        <p role="status" className="mt-4 text-small font-semibold text-ink">
          {READING}
          {reading !== null && reading.total > 0 && <span className="text-accent-strong">{` ${Math.min(reading.done + 1, reading.total)}/${reading.total}`}</span>}
        </p>
      )}

      <div className={`mt-4 ${SCROLL}`}>
        <dl className={`grid not-print:max-md:gap-y-4 ${!begun ? 'min-w-150 grid-cols-3 not-print:max-md:grid-cols-2' : todayOnly ? 'min-w-220 grid-cols-5 not-print:max-md:grid-cols-2' : 'min-w-240 grid-cols-6 not-print:max-md:grid-cols-2'} not-print:max-lg:min-w-0`}>
          <Figure name="오실 분" a={sumA && sumA.visit + sumA.inject} b={sumB && sumB.visit + sumB.inject} base={base} />
          <Figure name="진료" swatch="visit" a={sumA && sumA.visit} b={sumB && sumB.visit} base={base} />
          <Figure name="주사" swatch="inject" a={sumA && sumA.inject} b={sumB && sumB.inject} base={base} />
          {begun && <Figure name="오신 분" a={sumA && sumA.came} b={pastB && pastB.came} base={todayOnly ? undefined : base} />}
          {todayOnly && <Figure name="아직 안 오신 분" a={sumA && sumA.visit + sumA.inject - sumA.came} b={null} />}
          {/* 늦게 오신 분을 뺀 안 오신 분(spec fu-late AC-15802.1). 늦게 왔는지 모르면 – */}
          {begun && !todayOnly && <Figure name="늦게 오신 분" a={sumA?.late ?? null} b={pastB?.late ?? null} base={base} />}
          {begun && !todayOnly && <Figure name="안 오신 분" a={stillMissed(sumA)} b={stillMissed(pastB)} base={base} alert />}
        </dl>
      </div>

      <div className="mt-4 grid gap-0.5 text-small text-muted">
        {begun && !todayOnly && (
          <p>늦게 오신 분은 예정한 날 뒤에 오신 분이에요. 안 오신 분은 그 뒤로도 아직 안 오신 분이에요.</p>
        )}
        {ahead && (
          <p>
            <b className="font-semibold text-ink-2">앞으로 올 날은 더 늘어요.</b> 지금까지 원장님이 차트에 적은 예정만 센 수예요. 지난 날은 그날 아침까지 적혀 있던 예정이에요.
          </p>
        )}
        {/* 정기 주사는 원장님별로 나누지 않는다 */}
        <p>{doctor === undefined ? asideText(sumA, labels, recallOff) : asideText(sumA, [], false)}</p>
        {doctor !== undefined && <p>다음 날짜를 적은 원장님으로 나눴어요.</p>}
        {unit !== 'day' && <p>날마다 센 수를 더했어요. 두 번 오실 분은 2명으로 세요.</p>}
      </div>

      <div className="mt-6">
        <Segment<Pane> label="무엇을 볼까요" options={PANES} value={pane} onPick={setPane} />
      </div>

      <div hidden={pane !== 'names'}>
        <PlanPeople
          span={spanA}
          name={longName(unit, a, today)}
          today={today}
          ready={nameMonths.every((month) => months.has(month))}
          error={errorOf(nameMonths)}
          retry={counts.retry}
          link={names}
          doctors={doctors}
        />
      </div>
      {pane === 'avg' && (
        <MissAverage months={months} today={today} span={avgSpan} onSpan={setAvgSpan} reading={reading} error={errorOf(avgOf)} retry={counts.retry} />
      )}
      {pane === 'next' && <NextDays months={months} today={today} span={avgSpan} onSpan={setAvgSpan} reading={reading} error={errorOf(avgOf)} retry={counts.retry} />}
      <div hidden={pane !== 'calendar'} className={`mt-4 ${SCROLL}`}>
        <div className="grid min-w-220 not-print:max-lg:min-w-0 grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] not-print:max-lg:grid-cols-1 items-start gap-8">
          <PlanCalendar pick={pick} today={today} months={months} onDay={(day) => setPick(openDay(pick, day, today))} onTurn={(month) => setPick(turnCal(pick, month))} />
          <PlanPairs pick={pick} today={today} months={months} onList={onList} />
        </div>
      </div>
    </>
  )
}
