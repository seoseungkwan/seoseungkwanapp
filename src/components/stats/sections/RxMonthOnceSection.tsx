'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatCount, percentOf } from '@/components/charts/format'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useReadOnly } from '@/components/shell/viewing'
import { monthOnceView, readMonthOncePicks, type MonthOnceChoice, type MonthOnceRow, type MonthOnceTotal } from '@/components/stats/monthOnceView'
import { onceDoctorsView, otherRxOptions, type OnceDoctorsView, type OtherRxOption } from '@/components/stats/onceDoctorsView'
import { pickSetOf } from '@/components/stats/pickSet'
import { codeKey, type StatsInput } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import type { PickSet } from '@/types/monthOnce'
import type { RxPick } from '@/types/rxPicks'
import { StatsCard, todayOf } from './parts'

// '1회 신환 환자' 카드 (rx-month-once REQ-4307, design.md §3 RxMonthOnceSection, 시안 docs/mockups/rx-month-once 4판 #block).
// 환자 탭 환자 카드 바로 아래에 놓는다(의사랑 의원은 StatsSections가 같은 제목 카드에 셀 수 없음 안내만 둔다).
// 처방은 처방 탭 › 처방 골라 보기에서 고른 것이다. 맨 앞 [고른 처방 합쳐서](처음 열면 이것) + 고른 차례대로 처방 하나씩.
// 숫자는 저장된 날 줄을 monthOnceView가 달마다 더한 값이다. 막대는 그 달 신환 중 1회 신환 환자 비율(0~100%, 트랙 전체 = 100%)이고, 이번 달 막대는 옅은 색이다.
// 고르기는 이 카드가 readRxPicks()(칸 파일은 저장소를 부르지 않아 monthOnceView의 readMonthOncePicks로 받는다)로 직접 읽는다:
// 처음 그릴 때 한 번, 환자 탭이 다시 열릴 때(active 거짓→참)마다 한 번, [다시 읽기]에 한 번.
// 처방 탭 useRxPicks의 reread는 읽기 실패 때만 다시 읽어 쓰지 않는다. 마지막 읽기의 답만 쓰고, 카드가 내려간 뒤에는 상태를 바꾸지 않는다.
// 한 번 읽은 뒤에는 다시 읽는 동안·다시 읽기에 실패해도 앞서 읽은 고르기로 그린다. 보는 중(관리자)에도 같다(쓰는 것이 없다)
// 원장님별(rx-once-doctor REQ-2305·REQ-2307, 시안 docs/mockups/rx-once-doctor 1판 ?s=pt · 2판 ?s=admin): 표를 그리고 원장님(진료의 미지정 뺌)이 두 분 이상이면
// 아래 글들 다음에 '원장님별' 칸(기간 합계, onceDoctorsView)을 둔다. 관리자가 다른 의원을 보는 중이면 단추 다음에 [다른 처방 보기] select를 둔다(쓰는 것 없음, 카드 안 상태뿐).
// 원장님별 탭 카드(OnceDoctorsSection)가 같은 글·단추·고르기·읽기를 이 파일에서 내보낸 것으로 쓴다(글을 두 벌 두지 않는다)

const TITLE = '1회 신환 환자'
export const DESC_RX = '첫 내원일에 이 처방을 받은 신환 가운데 그 달 말일까지 이 처방을 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없어요'
export const DESC_ALL =
  '첫 내원일에 고른 처방 중 하나라도 받은 신환 가운데 그 달 말일까지 고른 처방을 하나도 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없고, 여러 처방을 받은 신환도 한 번만 세요'
const PICK_NOTE = '처방은 처방 탭 › 처방 골라 보기에서 고른 것이에요.'
export const NO_PICK = '처방 탭 › 처방 골라 보기에서 처방을 고르면 여기서 볼 수 있어요.'
export const NO_DATA = '이 기간에 불러온 자료가 없어요.'
const ALL = '고른 처방 합쳐서'
const FOOT = '집계 중 = 이번 달(말일이 지나야 숫자가 굳어요). 막대는 그 달 신환 중 1회 신환 환자 비율이에요.'
export const MISSING = '이 기간 일부 날은 그 달 말일까지 다시 왔는지를 세기 전에 저장돼 비웠어요. 그 달을 다시 불러오면 보여요.'
const SET_CHANGED = '처방 고르기를 바꾼 뒤 아직 다시 불러오지 않은 날은 합쳐 본 숫자를 비웠어요. 이 기간을 다시 불러오면 보여요.'
export const OLD = '원장님 몫을 세기 전에 저장한 날이 있는 달은 비웠어요. 그 달을 다시 불러오면 보여요.'
const READING = '고른 처방을 읽는 중이에요' // RxPickerSection READING과 같은 글
export const NO_VALUE = '–'
// 원장님별 칸(rx-once-doctor ①)
const SUB_TITLE = '원장님별'
const SUB_DESC = '이 기간 합계예요. 신환은 첫 내원일에 진료한 원장님 몫으로 세요.'
// [다른 처방 보기](rx-once-doctor ③, 보는 중에만)
const OTHER = '다른 처방 보기'
const OTHER_EMPTY = '처방 고르기'
const OTHER_NOTE = '관리자 화면에서만 보여요. 그 병원의 처방 고르기는 바뀌지 않아요.'
// 고르기와 상관없이 날 줄만 보는 판단(자료 없음)에 쓰는 고른 것
const ANY: MonthOnceChoice = { kind: 'rx', code: '' }
const NO_ORDER: readonly string[] = []

// 설명 줄(시안 .desc): 첫 줄은 카드 머리 바로 아래, 처방 안내는 위 4px
export const DESC = 'text-small text-st-muted'
// 빈 상자(시안 .empty): canvas 바탕 · 테두리 없음
export const EMPTY = 'mt-3 rounded-control bg-canvas px-4 py-3 text-small text-ink-2'
// 처방 단추(시안 .picks button): 높이 32, 누른 것 accent 테두리·accent-soft 바탕·accent-strong 글·600. RxPickOnce 단추와 같은 모양(PC 화면만)
const PICK_BUTTON =
  'inline-flex h-8 cursor-pointer items-center rounded-control border px-3 text-small focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const PICK_ON = 'border-accent bg-accent-soft font-semibold text-accent-strong'
const PICK_OFF = 'border-line-strong bg-surface font-medium text-ink-2 transition hover:bg-canvas'
// 표 줄(시안 .row): 달 150 · 신환 96 · 1회 신환 환자 나머지, 사이 20, 줄 사이 선
const ROW = 'grid grid-cols-[150px_96px_minmax(0,1fr)] items-center gap-x-5 border-b border-st-line'
const HEAD_ROW = `${ROW} py-1 text-caption font-semibold text-st-muted`
const BODY_ROW = `${ROW} py-2`
export const MONTH = 'text-small text-st-ink-2'
export const TAG = 'ml-1.5 rounded-full bg-st-line px-1.5 py-px text-caption whitespace-nowrap font-semibold text-st-ink-2'
const COUNT = 'text-right text-small text-st-ink-2 tabular-nums'
const CELL = 'flex min-w-0 items-center gap-3'
// 막대 트랙(시안 .track 14px): 지금 막대 트랙과 같은 canvas 바탕
const TRACK = 'block h-3.5 min-w-0 flex-1 overflow-clip rounded-control bg-canvas'
export const FILL = 'st-move-period block h-full rounded-control'
export const FILL_DONE = 'bg-accent'
export const FILL_COUNTING = 'border border-accent bg-st-h2' // 이번 달(시안 .counting .fill.a): 옅은 바탕 + 1px accent 테두리
const VALUE = 'w-29 flex-none text-right text-small text-st-ink-2 tabular-nums'
export const NOTE = 'mt-2 text-small text-st-muted'
// 원장님별 칸(시안 .sub): 위 20px · 선 · 안 16px, 제목 15px/24px 600
const SUB = 'mt-5 border-t border-st-line pt-4'
const SUB_HEADING = 'text-st-15 leading-6 font-semibold text-st-ink'
// [다른 처방 보기](시안 .admin-pick): 위 10px, 이름표 600 · select 높이 32 · 폭 220 이상
const OTHER_BOX = 'mt-3 grid w-fit gap-1'
const OTHER_LABEL = 'inline-flex items-center gap-2 text-small font-semibold text-ink-2'
const OTHER_SELECT = `h-8 min-w-55 cursor-pointer rounded-control border border-line-strong bg-surface px-1.5 text-small font-normal text-ink transition hover:border-muted ${ds.focusRing}`

export const rateText = (rate: number | null) => (rate === null ? NO_VALUE : `${rate.toFixed(1)}%`)

function countText(newPatients: number | null): string {
  if (newPatients === null) return NO_VALUE
  return newPatients === 0 ? '신환 0명' : `${formatCount(newPatients)}명`
}

function totalText(total: MonthOnceTotal): string {
  if (total.newPatients === null) return `합계 · 신환 ${NO_VALUE} · 1회 신환 환자 ${NO_VALUE}`
  const people = formatCount(total.newPatients)
  if (total.once === null) return `합계 · 신환 ${people}명 · 1회 신환 환자 ${NO_VALUE}`
  return `합계 · 신환 ${people}명 중 1회 신환 환자 ${formatCount(total.once)}명(${rateText(total.rate)})`
}

// 1회 신환 환자 칸: 신환 0이면 '–'만(막대 자리 없음), 모르면 빈 막대 + '–', 아니면 막대 + "{a}명 · {p}%".
// 원장님별 칸도 같은 칸이다(기간 합계라 counting 거짓 — 진한 색)
function OnceCell({ row }: { row: Pick<MonthOnceRow, 'newPatients' | 'once' | 'rate' | 'counting'> }) {
  if (row.newPatients === 0) {
    return (
      <span role="cell" className={CELL}>
        <span className={VALUE}>{NO_VALUE}</span>
      </span>
    )
  }
  const width = row.once === null || row.rate === null ? 0 : percentOf(row.rate, 100)
  return (
    <span role="cell" className={CELL}>
      <span aria-hidden="true" data-track="" className={TRACK}>
        {width > 0 && <span data-fill="" className={`${FILL} ${row.counting ? FILL_COUNTING : FILL_DONE}`} style={{ width: `${width}%` }} />}
      </span>
      <span className={VALUE}>
        {row.once === null ? (
          NO_VALUE
        ) : (
          <>
            <span className="font-semibold text-ink">{`${formatCount(row.once)}명`}</span>
            {` · ${rateText(row.rate)}`}
          </>
        )}
      </span>
    </span>
  )
}

type PicksRead = { picks: readonly RxPick[] | null; state: 'reading' | 'ready' | 'failed'; retry(): void }

// 카드 전용 고르기 읽기(design.md §3): 처음 그릴 때 · active 거짓→참 · [다시 읽기]. picks = 마지막으로 읽은 고르기(아직 없음 = null).
// waitActive면 처음 active가 참이 될 때까지 읽지 않는다(원장님별 탭 카드, rx-once-doctor AC-2306.6)
export function useMonthOncePicks(active: boolean, options: { waitActive?: boolean } = {}): PicksRead {
  const [picks, setPicks] = useState<readonly RxPick[] | null>(null)
  const [state, setState] = useState<PicksRead['state']>('reading')
  const latest = useRef(0) // 마지막 읽기 번호. 앞 읽기의 늦은 답은 버린다
  const mounted = useRef(false)
  // 앞 그림의 active(처음 = null → 처음 그릴 때 읽음). waitActive면 처음을 거짓으로 보아 참이 될 때 읽는다
  const wasActive = useRef<boolean | null>(options.waitActive ? false : null)

  const read = useCallback(() => {
    const id = latest.current + 1
    latest.current = id
    const fresh = () => mounted.current && latest.current === id
    readMonthOncePicks().then(
      (rows) => {
        if (!fresh()) return
        setPicks(rows)
        setState('ready')
      },
      () => {
        if (fresh()) setState('failed')
      },
    )
  }, [])

  const retry = useCallback(() => {
    setState('reading')
    read()
  }, [read])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // 탭 칸은 숨겨도 남아 있으므로(StatsTabPanel hidden) 다시 열릴 때마다 읽는다
  useEffect(() => {
    const before = wasActive.current
    wasActive.current = active
    if (before === null || (!before && active)) read()
  }, [active, read])

  return { picks, state, retry }
}

// 오류 카드 + 카드 밖 단추(RxPickerSection의 같은 묶음과 같은 모양. 그 파일은 내보내지 않는다)
function ErrorWithAction({ onAction }: { onAction: () => void }) {
  return (
    <div className="mt-4">
      <ErrorCard code="E-STATS-PICK-READ-FAILED" />
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" onClick={onAction} className={ds.button.secondarySmall}>
          다시 읽기
        </button>
      </div>
    </div>
  )
}

// 고른 처방을 처음 읽는 중이면 읽는 중 글, 처음 읽기에 실패하면 오류 상자 + [다시 읽기]
export function PicksWaiting({ state, retry }: Pick<PicksRead, 'state' | 'retry'>) {
  if (state === 'failed') return <ErrorWithAction onAction={retry} />
  return (
    <p role="status" className="mt-3 flex items-center gap-1.5 text-body text-muted">
      <Icon name="clock" size={14} className="shrink-0" />
      {READING}
    </p>
  )
}

/** 카드 하나의 처방 고름(단추 + 보는 중 [다른 처방 보기]). 두 카드가 같은 규칙을 따로 쓴다(rx-once-doctor design.md '고르기 상태') */
export type OnceChoice = {
  set: PickSet | null
  choice: MonthOnceChoice
  merged: boolean // [고른 처방 합쳐서]
  current: RxPick | null // 누른 처방 단추(select로 고르면 null)
  options: readonly OtherRxOption[] // [다른 처방 보기] 목록. 보는 중이고 고르기를 읽었을 때만, 아니면 빈 목록
  other: string | null // select로 고른 처방 codeKey(지금 목록에 있을 때만)
  press(pick: RxPick | null): void
  chooseOther(code: string): void
}

// 누른 단추(chosen, codeKey · null = 합쳐서)와 select 고름(보는 중에만). select로 고르면 단추는 모두 안 눌리고, 단추를 누르면 select는 '처방 고르기'다.
// 고르기에서 빠진 단추는 합쳐서로 보고, 보는 기간 목록에서 빠진 select 고름은 풀린다(rx-once-doctor AC-2307.5). 저장하는 것은 없다
export function useOnceChoice(input: StatsInput, picks: readonly RxPick[] | null): OnceChoice {
  const readOnly = useReadOnly()
  const [chosen, setChosen] = useState<string | null>(null)
  const [otherCode, setOtherCode] = useState<string | null>(null)
  const today = todayOf(input.range)
  const range = input.range.current
  const set = useMemo(() => (picks === null ? null : pickSetOf(picks)), [picks])
  const options = useMemo(
    () => (readOnly && picks !== null ? otherRxOptions(input.days, range, today, set?.codes ?? NO_ORDER) : NO_OPTIONS),
    [readOnly, picks, input.days, range, today, set],
  )
  const other = otherCode !== null && options.some((option) => option.code === otherCode) ? otherCode : null
  // 그린 동안 목록에서 빠진 고름은 상태에서도 지운다(다시 목록에 와도 풀린 채)
  if (otherCode !== null && other === null) setOtherCode(null)
  const current = other === null ? (picks?.find((pick) => codeKey(pick.code) === chosen) ?? null) : null
  const choice = useMemo((): MonthOnceChoice => {
    if (other !== null) return { kind: 'rx', code: other }
    if (current !== null) return { kind: 'rx', code: current.code }
    return set === null ? ANY : { kind: 'all', set }
  }, [other, current, set])
  return {
    set,
    choice,
    merged: other === null && current === null,
    current,
    options,
    other,
    press: (pick) => {
      setChosen(pick === null ? null : codeKey(pick.code))
      setOtherCode(null)
    },
    chooseOther: (code) => {
      setOtherCode(code === '' ? null : code)
      setChosen(null)
    },
  }
}
const NO_OPTIONS: readonly OtherRxOption[] = []

// 처방 안내 줄 + 처방 단추 줄(시안 .picks): 맨 앞 [고른 처방 합쳐서] + 고른 차례대로 처방 하나씩(이름이 비면 코드)
export function PickButtons({ picks, pick }: { picks: readonly RxPick[]; pick: OnceChoice }) {
  return (
    <>
      <p className={`mt-1 ${DESC}`}>{PICK_NOTE}</p>
      <div role="group" aria-label="처방" className="mt-3 flex flex-wrap gap-2">
        {[null, ...picks].map((item) => {
          const on = item === null ? pick.merged : item === pick.current
          return (
            <button
              key={item === null ? '' : item.code}
              type="button"
              aria-pressed={on}
              onClick={() => pick.press(item)}
              className={`${PICK_BUTTON} ${on ? PICK_ON : PICK_OFF}`}
            >
              {item === null ? ALL : item.name.trim() || item.code}
            </button>
          )
        })}
      </div>
    </>
  )
}

// [다른 처방 보기](시안 2판 .admin-pick): 네이티브 select + 아래 안내 한 줄. 보는 중에만, 목록이 있을 때만 둔다
export function OtherRxPick({ pick }: { pick: OnceChoice }) {
  return (
    <div className={OTHER_BOX}>
      <label className={OTHER_LABEL}>
        <span>{OTHER}</span>
        <select aria-label={OTHER} value={pick.other ?? ''} onChange={(event) => pick.chooseOther(event.target.value)} className={OTHER_SELECT}>
          <option value="">{OTHER_EMPTY}</option>
          {pick.options.map((option) => (
            <option key={option.code} value={option.code}>
              {`${option.name} · 신환 ${formatCount(option.newPatients)}명`}
            </option>
          ))}
        </select>
      </label>
      <p className={DESC}>{OTHER_NOTE}</p>
    </div>
  )
}

/** 처방 단추·[다른 처방 보기] 자리. 고른 처방이 없으면 단추 없이 select만, select 목록이 없으면 그것도 없다 */
export function PickControls({ picks, pick }: { picks: readonly RxPick[]; pick: OnceChoice }) {
  return (
    <>
      {picks.length > 0 && <PickButtons picks={picks} pick={pick} />}
      {pick.options.length > 0 && <OtherRxPick pick={pick} />}
    </>
  )
}

// 표를 그리는지: 날 줄이 있고 고르기를 읽었고 고른 처방이 있거나(없으면) 보는 중 select로 처방 하나를 골랐을 때
export const drawsTable = (hasDays: boolean, picks: readonly RxPick[] | null, pick: OnceChoice) => hasDays && picks !== null && (picks.length > 0 || pick.other !== null)

// 원장님별 칸(rx-once-doctor ①, 시안 .sub): 기간 합계 원장님 줄. 머리 줄 둘째 칸은 고른 것에 따라 바뀐다
function DoctorsPart({ view, merged }: { view: Extract<OnceDoctorsView, { kind: 'ready' }>; merged: boolean }) {
  return (
    <section className={SUB}>
      <h3 className={SUB_HEADING}>{SUB_TITLE}</h3>
      <p className={`mt-1 ${DESC}`}>{SUB_DESC}</p>
      <div role="table" className="mt-2">
        <div role="row" className={HEAD_ROW}>
          <span role="columnheader">원장님</span>
          <span role="columnheader" className="text-right">
            {merged ? '고른 처방 신환' : '그 처방 신환'}
          </span>
          <span role="columnheader">1회 신환 환자</span>
        </div>
        {view.doctors.map((name, at) => {
          const total = view.total[at]!
          return (
            <div key={name} role="row" className={BODY_ROW}>
              <span role="cell" className={MONTH}>
                {name}
              </span>
              <span role="cell" className={COUNT}>
                {total.newPatients === null ? NO_VALUE : `${formatCount(total.newPatients)}명`}
              </span>
              <OnceCell row={{ ...total, counting: false }} />
            </div>
          )
        })}
      </div>
      {view.old && <p className={NOTE}>{OLD}</p>}
    </section>
  )
}

export function RxMonthOnceSection({ input, active, order = NO_ORDER }: { input: StatsInput; active: boolean; order?: readonly string[] }) {
  const { picks, state, retry } = useMonthOncePicks(active)
  const pick = useOnceChoice(input, picks)
  const today = todayOf(input.range)
  const range = input.range.current
  const choice = pick.choice
  const view = useMemo(() => monthOnceView(input.days, choice, range, today), [input.days, choice, range, today])
  const merged = pick.merged
  // 표를 그릴 때만 처방 설명이 바뀐다. 자료 없음·읽는 중·읽기 실패·고른 처방 없음은 합쳐서 설명이다
  const table = drawsTable(view.kind === 'ready', picks, pick)
  // 원장님별 칸: 표를 그릴 때만 센다. 원장님(진료의 미지정 뺌)이 두 분 이상일 때만 그린다(AC-2305.1·AC-2305.2)
  const doctors = useMemo(() => (table ? onceDoctorsView(input.days, choice, range, today, order) : null), [table, input.days, choice, range, today, order])
  const byDoctor = doctors !== null && doctors.kind === 'ready' && doctors.doctors.filter((name) => name !== NO_DOCTOR).length >= 2 ? doctors : null

  let body: ReactNode
  if (view.kind === 'none') body = <p className={EMPTY}>{NO_DATA}</p>
  else if (picks === null) body = <PicksWaiting state={state} retry={retry} />
  else if (!table) body = pick.options.length > 0 ? <OtherRxPick pick={pick} /> : <p className={EMPTY}>{NO_PICK}</p>
  else
    body = (
      <>
        <PickControls picks={picks} pick={pick} />
        <div role="table" className="mt-2">
          <div role="row" className={HEAD_ROW}>
            <span role="columnheader">달</span>
            <span role="columnheader" className="text-right">
              {merged ? '고른 처방 신환' : '그 처방 신환'}
            </span>
            <span role="columnheader">1회 신환 환자</span>
          </div>
          {view.rows.map((row) => (
            <div key={row.month} role="row" className={BODY_ROW}>
              <span role="cell" className={MONTH}>
                {row.label}
                {row.counting && <span className={TAG}>집계 중</span>}
              </span>
              <span role="cell" className={COUNT}>
                {countText(row.newPatients)}
              </span>
              <OnceCell row={row} />
            </div>
          ))}
        </div>
        <p className="mt-3 text-small font-semibold text-st-ink">{totalText(view.total)}</p>
        <p className={NOTE}>{FOOT}</p>
        {view.missing && <p className={NOTE}>{MISSING}</p>}
        {view.setChanged && <p className={NOTE}>{SET_CHANGED}</p>}
        {byDoctor !== null && <DoctorsPart view={byDoctor} merged={merged} />}
      </>
    )

  return (
    <StatsCard title={TITLE}>
      {/* 카드 몸은 칸 사이에 선을 긋는다. 이 카드는 칸 하나라 한 덩어리로 감싼다 */}
      <div>
        <p className={DESC}>{table && !merged ? DESC_RX : DESC_ALL}</p>
        {body}
      </div>
    </StatsCard>
  )
}
