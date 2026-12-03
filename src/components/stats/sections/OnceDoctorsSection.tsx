'use client'

import { useMemo, type ReactNode } from 'react'
import { formatCount, percentOf } from '@/components/charts/format'
import { onceDoctorsView, type OnceDoctorCell, type OnceDoctorsView } from '@/components/stats/onceDoctorsView'
import type { StatsInput } from '@/components/stats/view'
import { StatsCard, todayOf } from './parts'
import {
  DESC,
  DESC_ALL,
  DESC_RX,
  drawsTable,
  EMPTY,
  FILL,
  FILL_COUNTING,
  FILL_DONE,
  MISSING,
  MONTH,
  NO_DATA,
  NO_PICK,
  NO_VALUE,
  NOTE,
  OLD,
  OtherRxPick,
  PickControls,
  PicksWaiting,
  rateText,
  TAG,
  useMonthOncePicks,
  useOnceChoice,
} from './RxMonthOnceSection'

// 원장님별 탭 '원장님별 1회 신환 환자' 카드 (rx-once-doctor REQ-2306·REQ-2307, design.md §3 ②, 시안 docs/mockups/rx-once-doctor 1판 ?s=dr · 2판 ?s=admin-dr).
// 원장님별 카드 다음에 놓는다(원장님별 탭이 칸 셋일 때만 — StatsSections). 줄 = 기간 안 달 + 합계, 칸 = 원장님(onceDoctorsView 차례).
// 칸마다 막대(그 원장님 그 달 신환 중 1회 신환 환자 비율) + 굵은 "{a}명" · 비율 + 아래 작은 "신환 {n}명 중". 이번 달 막대는 옅은 색이다.
// 처방 단추·설명·상태 글·[다시 읽기]·보는 중 [다른 처방 보기]는 '1회 신환 환자' 카드(RxMonthOnceSection)와 같은 것을 쓰고 고름은 카드마다 따로다.
// 고른 처방은 원장님별 탭을 처음 열 때 한 번(그 전에는 읽지 않음), 탭이 다시 열릴 때마다 한 번, [다시 읽기]에 한 번 읽는다

const TITLE = '원장님별 1회 신환 환자'
const DR_NOTE = '신환은 첫 내원일에 진료한 원장님 몫으로 세요.'
const NO_DOCTORS = '이 기간에 원장님별로 나눌 신환이 없어요.'
const FOOT = '집계 중 = 이번 달(말일이 지나야 숫자가 굳어요). 막대는 그 원장님 신환 중 1회 신환 환자 비율이에요.'

// 표(시안 .mx): 달 150px + 원장님마다 같은 폭, 줄 사이 선. 칸 오른쪽 12px · 위아래 8px
const ROW = 'grid items-stretch border-b border-st-line'
const HEAD = 'py-1 pr-3 text-caption font-semibold text-st-muted'
const MONTH_CELL = `py-2 pr-3 ${MONTH}`
// 합계 줄(시안 .sum): 위 진한 선 · 굵은 글, 막대 없음
const TOTAL_ROW = 'grid items-stretch border-t border-st-line-2 font-semibold'
// 원장님 칸(시안 .dc): 막대 8px · 수 · 작은 글, 사이 4px
const DOCTOR_CELL = 'grid min-w-0 content-start gap-1 py-2 pr-3'
const DOCTOR_TRACK = 'block h-2 overflow-clip rounded-control bg-canvas'
const DOCTOR_VALUE = 'text-small text-st-ink-2 tabular-nums'
const DOCTOR_SUB = 'text-caption text-st-muted tabular-nums'

const subText = (newPatients: number | null) => (newPatients === null ? '신환 –' : `신환 ${formatCount(newPatients)}명 중`)

function ValueText({ cell }: { cell: OnceDoctorCell }) {
  if (cell.once === null) return <>{NO_VALUE}</>
  return (
    <>
      <span className="font-semibold text-ink">{`${formatCount(cell.once)}명`}</span>
      {` · ${rateText(cell.rate)}`}
    </>
  )
}

// 달 줄 원장님 칸: 신환 0명이면 "–" + "신환 0명"(막대 자리 없음) · 신환·1회를 모르면 빈 막대 + "–" · 아니면 막대 + 수
function DoctorCell({ cell, counting }: { cell: OnceDoctorCell; counting: boolean }) {
  if (cell.newPatients === 0) {
    return (
      <span role="cell" className={DOCTOR_CELL}>
        <span className={DOCTOR_VALUE}>{NO_VALUE}</span>
        <span className={DOCTOR_SUB}>신환 0명</span>
      </span>
    )
  }
  const width = cell.once === null || cell.rate === null ? 0 : percentOf(cell.rate, 100)
  return (
    <span role="cell" className={DOCTOR_CELL}>
      <span aria-hidden="true" data-track="" className={DOCTOR_TRACK}>
        {width > 0 && <span data-fill="" className={`${FILL} ${counting ? FILL_COUNTING : FILL_DONE}`} style={{ width: `${width}%` }} />}
      </span>
      <span className={DOCTOR_VALUE}>
        <ValueText cell={cell} />
      </span>
      <span className={DOCTOR_SUB}>{subText(cell.newPatients)}</span>
    </span>
  )
}

function DoctorsTable({ view }: { view: Extract<OnceDoctorsView, { kind: 'ready' }> }) {
  const columns = { gridTemplateColumns: `150px repeat(${view.doctors.length}, minmax(0, 1fr))` }
  return (
    <div role="table" className="mt-2.5">
      <div role="row" className={ROW} style={columns}>
        <span role="columnheader" className={HEAD}>
          달
        </span>
        {view.doctors.map((name) => (
          <span key={name} role="columnheader" className={HEAD}>
            {name}
          </span>
        ))}
      </div>
      {view.rows.map((row) => (
        <div key={row.month} role="row" className={ROW} style={columns}>
          <span role="cell" className={MONTH_CELL}>
            {row.label}
            {row.counting && <span className={TAG}>집계 중</span>}
          </span>
          {row.cells.map((cell, at) => (
            <DoctorCell key={view.doctors[at]} cell={cell} counting={row.counting} />
          ))}
        </div>
      ))}
      <div role="row" className={TOTAL_ROW} style={columns}>
        <span role="cell" className={`${MONTH_CELL} font-semibold`}>
          합계
        </span>
        {view.total.map((cell, at) => (
          <span key={view.doctors[at]} role="cell" className={DOCTOR_CELL}>
            <span className={DOCTOR_VALUE}>
              <ValueText cell={cell} />
            </span>
            <span className={DOCTOR_SUB}>{subText(cell.newPatients)}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

export function OnceDoctorsSection({ input, order, active }: { input: StatsInput; order: readonly string[]; active: boolean }) {
  const { picks, state, retry } = useMonthOncePicks(active, { waitActive: true })
  const pick = useOnceChoice(input, picks)
  const today = todayOf(input.range)
  const range = input.range.current
  const choice = pick.choice
  const view = useMemo(() => onceDoctorsView(input.days, choice, range, today, order), [input.days, choice, range, today, order])
  // 표를 그릴 때만 처방 설명이 바뀐다. 자료 없음·읽는 중·읽기 실패·고른 처방 없음은 합쳐서 설명이다
  const table = drawsTable(view.kind === 'ready', picks, pick)

  let body: ReactNode
  if (view.kind === 'none') body = <p className={EMPTY}>{NO_DATA}</p>
  else if (picks === null) body = <PicksWaiting state={state} retry={retry} />
  else if (!table) body = pick.options.length > 0 ? <OtherRxPick pick={pick} /> : <p className={EMPTY}>{NO_PICK}</p>
  else
    body = (
      <>
        <PickControls picks={picks} pick={pick} />
        {view.doctors.length > 0 ? (
          <>
            <DoctorsTable view={view} />
            <p className={NOTE}>{FOOT}</p>
          </>
        ) : (
          // 원장님 칸이 하나도 없음(시안에 없음, design.md '시안과 다른 곳'): 못 센 날·원장님 몫 전이 아니면 상자, 그렇지 않으면 그 글만
          !view.missing && !view.old && <p className={EMPTY}>{NO_DOCTORS}</p>
        )}
        {view.missing && <p className={NOTE}>{MISSING}</p>}
        {view.old && <p className={NOTE}>{OLD}</p>}
      </>
    )

  return (
    <StatsCard title={TITLE}>
      {/* 카드 몸은 칸 사이에 선을 긋는다. 이 카드는 칸 하나라 한 덩어리로 감싼다 */}
      <div>
        <p className={DESC}>{table && !pick.merged ? DESC_RX : DESC_ALL}</p>
        <p className={`mt-1 ${DESC}`}>{DR_NOTE}</p>
        {body}
      </div>
    </StatsCard>
  )
}
