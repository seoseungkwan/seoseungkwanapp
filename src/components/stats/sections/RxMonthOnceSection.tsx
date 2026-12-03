'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatCount, percentOf } from '@/components/charts/format'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { monthOnceView, readMonthOncePicks, type MonthOnceChoice, type MonthOnceRow, type MonthOnceTotal } from '@/components/stats/monthOnceView'
import { pickSetOf } from '@/components/stats/pickSet'
import { codeKey, type StatsInput } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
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

const TITLE = '1회 신환 환자'
const DESC_RX = '첫 내원일에 이 처방을 받은 신환 가운데 그 달 말일까지 이 처방을 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없어요'
const DESC_ALL =
  '첫 내원일에 고른 처방 중 하나라도 받은 신환 가운데 그 달 말일까지 고른 처방을 하나도 다시 안 받은 신환을 달마다 봐요. 다른 진료로 다시 온 것은 상관없고, 여러 처방을 받은 신환도 한 번만 세요'
const PICK_NOTE = '처방은 처방 탭 › 처방 골라 보기에서 고른 것이에요.'
const NO_PICK = '처방 탭 › 처방 골라 보기에서 처방을 고르면 여기서 볼 수 있어요.'
const NO_DATA = '이 기간에 불러온 자료가 없어요.'
const ALL = '고른 처방 합쳐서'
const FOOT = '집계 중 = 이번 달(말일이 지나야 숫자가 굳어요). 막대는 그 달 신환 중 1회 신환 환자 비율이에요.'
const MISSING = '이 기간 일부 날은 그 달 말일까지 다시 왔는지를 세기 전에 저장돼 비웠어요. 그 달을 다시 불러오면 보여요.'
const SET_CHANGED = '처방 고르기를 바꾼 뒤 아직 다시 불러오지 않은 날은 합쳐 본 숫자를 비웠어요. 이 기간을 다시 불러오면 보여요.'
const READING = '고른 처방을 읽는 중이에요' // RxPickerSection READING과 같은 글
const NO_VALUE = '–'
// 고르기와 상관없이 날 줄만 보는 판단(자료 없음)에 쓰는 고른 것
const ANY: MonthOnceChoice = { kind: 'rx', code: '' }

// 설명 줄(시안 .desc): 첫 줄은 카드 머리 바로 아래, 처방 안내는 위 4px
const DESC = 'text-small text-st-muted'
// 빈 상자(시안 .empty): canvas 바탕 · 테두리 없음
const EMPTY = 'mt-3 rounded-control bg-canvas px-4 py-3 text-small text-ink-2'
// 처방 단추(시안 .picks button): 높이 32, 누른 것 accent 테두리·accent-soft 바탕·accent-strong 글·600. RxPickOnce 단추와 같은 모양(PC 화면만)
const PICK_BUTTON =
  'inline-flex h-8 cursor-pointer items-center rounded-control border px-3 text-small focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const PICK_ON = 'border-accent bg-accent-soft font-semibold text-accent-strong'
const PICK_OFF = 'border-line-strong bg-surface font-medium text-ink-2 transition hover:bg-canvas'
// 표 줄(시안 .row): 달 150 · 신환 96 · 1회 신환 환자 나머지, 사이 20, 줄 사이 선
const ROW = 'grid grid-cols-[150px_96px_minmax(0,1fr)] items-center gap-x-5 border-b border-st-line'
const HEAD_ROW = `${ROW} py-1 text-caption font-semibold text-st-muted`
const BODY_ROW = `${ROW} py-2`
const MONTH = 'text-small text-st-ink-2'
const TAG = 'ml-1.5 rounded-full bg-st-line px-1.5 py-px text-caption font-semibold text-st-ink-2'
const COUNT = 'text-right text-small text-st-ink-2 tabular-nums'
const CELL = 'flex min-w-0 items-center gap-3'
// 막대 트랙(시안 .track 14px): 지금 막대 트랙과 같은 canvas 바탕
const TRACK = 'block h-3.5 min-w-0 flex-1 overflow-clip rounded-control bg-canvas'
const FILL = 'st-move-period block h-full rounded-control'
const FILL_DONE = 'bg-accent'
const FILL_COUNTING = 'border border-accent bg-st-h2' // 이번 달(시안 .counting .fill.a): 옅은 바탕 + 1px accent 테두리
const VALUE = 'w-29 flex-none text-right text-small text-st-ink-2 tabular-nums'
const NOTE = 'mt-2 text-small text-st-muted'

const rateText = (rate: number | null) => (rate === null ? NO_VALUE : `${rate.toFixed(1)}%`)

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

// 1회 신환 환자 칸: 신환 0이면 '–'만(막대 자리 없음), 모르면 빈 막대 + '–', 아니면 막대 + "{a}명 · {p}%"
function OnceCell({ row }: { row: MonthOnceRow }) {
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

// 카드 전용 고르기 읽기(design.md §3): 처음 그릴 때 · active 거짓→참 · [다시 읽기]. picks = 마지막으로 읽은 고르기(아직 없음 = null)
function useMonthOncePicks(active: boolean): PicksRead {
  const [picks, setPicks] = useState<readonly RxPick[] | null>(null)
  const [state, setState] = useState<PicksRead['state']>('reading')
  const latest = useRef(0) // 마지막 읽기 번호. 앞 읽기의 늦은 답은 버린다
  const mounted = useRef(false)
  const wasActive = useRef<boolean | null>(null) // 앞 그림의 active(처음 = null)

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

export function RxMonthOnceSection({ input, active }: { input: StatsInput; active: boolean }) {
  const { picks, state, retry } = useMonthOncePicks(active)
  // 누른 처방의 codeKey. null = [고른 처방 합쳐서]. 그 처방이 고르기에서 빠지면 합쳐서로 본다
  const [chosen, setChosen] = useState<string | null>(null)
  const today = todayOf(input.range)
  const range = input.range.current
  const set = useMemo(() => (picks === null ? null : pickSetOf(picks)), [picks])
  const current = picks?.find((pick) => codeKey(pick.code) === chosen) ?? null
  const choice = useMemo((): MonthOnceChoice => {
    if (current !== null) return { kind: 'rx', code: current.code }
    return set === null ? ANY : { kind: 'all', set }
  }, [current, set])
  const view = useMemo(() => monthOnceView(input.days, choice, range, today), [input.days, choice, range, today])
  const merged = current === null
  // 표를 그릴 때만 처방 설명이 바뀐다. 자료 없음·읽는 중·읽기 실패·고른 처방 없음은 합쳐서 설명이다
  const table = view.kind === 'ready' && picks !== null && picks.length > 0

  let body: ReactNode
  if (view.kind === 'none') body = <p className={EMPTY}>{NO_DATA}</p>
  else if (picks === null)
    body =
      state === 'failed' ? (
        <ErrorWithAction onAction={retry} />
      ) : (
        <p role="status" className="mt-3 flex items-center gap-1.5 text-body text-muted">
          <Icon name="clock" size={14} className="shrink-0" />
          {READING}
        </p>
      )
  else if (!table) body = <p className={EMPTY}>{NO_PICK}</p>
  else
    body = (
      <>
        <p className={`mt-1 ${DESC}`}>{PICK_NOTE}</p>
        <div role="group" aria-label="처방" className="mt-3 flex flex-wrap gap-2">
          {[null, ...picks].map((pick) => {
            const on = pick === null ? merged : pick === current
            return (
              <button
                key={pick === null ? '' : pick.code}
                type="button"
                aria-pressed={on}
                onClick={() => setChosen(pick === null ? null : codeKey(pick.code))}
                className={`${PICK_BUTTON} ${on ? PICK_ON : PICK_OFF}`}
              >
                {pick === null ? ALL : pick.name.trim() || pick.code}
              </button>
            )
          })}
        </div>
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
