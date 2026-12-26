'use client'

import { useId, useMemo, type ReactNode } from 'react'
import { formatCount, percentOf } from '@/components/charts/format'
import { monthOnceView, rateOf, type MonthOnceRow, type MonthOnceTotal } from '@/components/stats/monthOnceView'
import { onceDoctorsView, type OnceDoctorCell, type OnceDoctorsView } from '@/components/stats/onceDoctorsView'
import { todayOf } from '@/components/stats/sections/parts'
import {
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
  PicksWaiting,
  rateText,
  TAG,
  useMonthOncePicks,
  useOnceChoice,
  type OnceChoice,
} from '@/components/stats/sections/RxMonthOnceSection'
import type { StatsInput } from '@/components/stats/view'
import type { RxPick } from '@/types/rxPicks'

// 고른 처방 1회 신환 덧칸(spec stats-restore REQ-17707, design.md §7, 시안 docs/mockups/stats-restore/index.html ⑦ .addon).
// 32 '한 번만 온 신환' 카드 아래 = 달마다(kind month, monthOnceView), 52 '원장님별 1회 신환' 카드 아래 = 원장님별 기간 합(kind doctors, onceDoctorsView의 total).
// 셈 · 달 범위 · 상태 글 · 고른 처방 읽기(useMonthOncePicks) · 칩 고름(useOnceChoice) · [다른 처방 보기](OtherRxPick, 보는 중에만)는 옛 '1회 신환 환자' 칸 그대로이고,
// 제목 · 설명 · 아래 글 · 칩 모양만 시안 글이다(옛 PickButtons는 위 안내 줄 글이 달라 쓰지 않는다). 카드 모델은 열지 않고 날 줄 문맥(input)으로 센다.
// 고른 처방은 덧칸이 그려질 때마다 한 번 읽는다(탭을 바꾸면 TabBody가 다시 그려져 다시 읽음)

const MONTH_TITLE = '1회 신환 환자'
const MONTH_DESC = '첫 내원일에 고른 처방 중 하나라도 받은 신환 가운데 그 달 말일까지 고른 처방을 하나도 다시 안 받은 신환을 달마다 봐요.'
// 칩 하나(처방 하나)를 고르면 옛 DESC_RX의 앞 문장(시안 글처럼 뒤 문장을 뺌)
const MONTH_DESC_RX = '첫 내원일에 이 처방을 받은 신환 가운데 그 달 말일까지 이 처방을 다시 안 받은 신환을 달마다 봐요.'
const MONTH_NOTE = '막대는 그 달 신환 중 1회 신환 환자 비율이에요. 처방은 진료·처방 탭 › 처방 골라 보기에서 고른 것이에요.'
// 옛 RxMonthOnceSection SET_CHANGED와 같은 글(그 파일이 내보내지 않는다)
const SET_CHANGED = '처방 고르기를 바꾼 뒤 아직 다시 불러오지 않은 날은 합쳐 본 숫자를 비웠어요. 이 기간을 다시 불러오면 보여요.'
const DOC_TITLE = '원장님별'
const DOC_DESC = '이 기간 합계예요. 신환은 첫 내원일에 진료한 원장님 몫으로 세요.'
// 옛 OnceDoctorsSection NO_DOCTORS와 같은 글
const NO_DOCTORS = '이 기간에 원장님별로 나눌 신환이 없어요.'
const ALL = '고른 처방 합쳐서'
const NO_ORDER: readonly string[] = []

// 덧칸 상자(시안 .addon): 카드와 같은 바탕 · 그림자, 카드 아래 10px
const BOX = 'mt-2.5 min-w-0 rounded-st border border-transparent bg-surface px-5 pt-4 pb-5 shadow-st-card'
const HEADING = 'text-st-15 leading-6 font-semibold text-st-ink'
const DESC = 'mt-0.5 text-small text-st-muted'
// 칩(시안 .pchip): 높이 30 · 둥근 끝, 누른 것 accent 테두리 · accent-soft 바탕 · 600
const CHIP =
  'inline-flex h-7.5 cursor-pointer items-center rounded-full border px-3 text-small whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const CHIP_ON = 'border-accent bg-accent-soft font-semibold text-accent'
const CHIP_OFF = 'border-line-strong bg-surface font-medium text-ink-2 transition hover:bg-canvas'
// 표 줄(시안 .mrow): 96 · 110 · 나머지, 사이 14, 줄 사이 선
const ROW = 'grid grid-cols-[96px_110px_minmax(0,1fr)] not-print:max-lg:grid-cols-[72px_64px_minmax(0,1fr)] not-print:max-lg:gap-x-2 items-center gap-x-3.5 border-b border-st-line text-small'
const HEAD_ROW = `${ROW} h-8 font-medium text-st-muted`
const BODY_ROW = `${ROW} py-1.75`
const COUNT = 'text-right text-st-ink-2 tabular-nums'
const CELL = 'flex min-w-0 items-center gap-2.5'
const TRACK = 'block h-2.5 min-w-0 flex-1 overflow-clip rounded-full bg-st-canvas'
const VALUE = 'min-w-26 text-right whitespace-nowrap text-st-ink-2 tabular-nums'
// 합계 줄(시안 .totrow · .total): 합계 글 왼쪽 · [다른 처방 보기] 오른쪽
const TOTAL_ROW = 'mt-2.5 flex flex-wrap items-baseline justify-between gap-3'
const TOTAL = 'text-small font-semibold text-st-ink'

function countText(newPatients: number | null): string {
  if (newPatients === null) return NO_VALUE
  return newPatients === 0 ? '신환 0명' : `${formatCount(newPatients)}명`
}

// 합계 글: 옛 RxMonthOnceSection totalText와 같은 꼴
function totalText(total: MonthOnceTotal): string {
  if (total.newPatients === null) return `합계 · 신환 ${NO_VALUE} · 1회 신환 환자 ${NO_VALUE}`
  const people = formatCount(total.newPatients)
  if (total.once === null) return `합계 · 신환 ${people}명 · 1회 신환 환자 ${NO_VALUE}`
  return `합계 · 신환 ${people}명 중 1회 신환 환자 ${formatCount(total.once)}명(${rateText(total.rate)})`
}

/** 보이는 원장님 기간 합의 합(onceDoctorsView total과 같은 규칙: 모르는 칸이 있으면 모름) */
function doctorsTotal(cells: readonly OnceDoctorCell[]): MonthOnceTotal {
  const newPatients = cells.some((cell) => cell.newPatients === null) ? null : cells.reduce((all, cell) => all + cell.newPatients!, 0)
  const once =
    newPatients === null || cells.some((cell) => (cell.newPatients ?? 0) > 0 && cell.once === null) ? null : cells.reduce((all, cell) => all + (cell.once ?? 0), 0)
  return { newPatients, once, rate: rateOf(newPatients, once) }
}

// 1회 신환 환자 칸: 옛 OnceCell과 같은 규칙(신환 0이면 '–'만, 모르면 빈 막대 + '–', 아니면 막대 + "{a}명 · {p}%")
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
            <span className="font-semibold text-st-ink">{`${formatCount(row.once)}명`}</span>
            {` · ${rateText(row.rate)}`}
          </>
        )}
      </span>
    </span>
  )
}

/** 칩 줄(시안 .pchips): [고른 처방 합쳐서] + 고른 차례대로 처방 하나씩(이름이 비면 코드). 누름은 옛 칸 고름(useOnceChoice) 그대로 */
function Chips({ picks, pick }: { picks: readonly RxPick[]; pick: OnceChoice }) {
  return (
    <div role="group" aria-label="처방" className="mt-3 flex flex-wrap gap-2">
      {[null, ...picks].map((item) => {
        const on = item === null ? pick.merged : item === pick.current
        return (
          <button key={item === null ? '' : item.code} type="button" aria-pressed={on} onClick={() => pick.press(item)} className={`${CHIP} ${on ? CHIP_ON : CHIP_OFF}`}>
            {item === null ? ALL : item.name.trim() || item.code}
          </button>
        )
      })}
    </div>
  )
}

function Head({ first, merged }: { first: string; merged: boolean }) {
  return (
    <div role="row" className={HEAD_ROW}>
      <span role="columnheader">{first}</span>
      <span role="columnheader" className="text-right">
        {merged ? '고른 처방 신환' : '그 처방 신환'}
      </span>
      <span role="columnheader">1회 신환 환자</span>
    </div>
  )
}

function TotalRow({ total, pick }: { total: MonthOnceTotal; pick: OnceChoice }) {
  return (
    <div className={TOTAL_ROW}>
      <p className={TOTAL}>{totalText(total)}</p>
      {pick.options.length > 0 && <OtherRxPick pick={pick} />}
    </div>
  )
}

/** 고른 처방 읽기 · 고름 · 센 것(count, 부르는 쪽이 useMemo로 쥠) · 상태 글(옛 칸 차례: 자료 없음 → 읽는 중/실패 → 고른 처방 없음 → 표) */
function useBody<T extends { kind: 'none' | 'ready' }>(input: StatsInput, count: (choice: OnceChoice['choice']) => T) {
  const { picks, state, retry } = useMonthOncePicks(true)
  const pick = useOnceChoice(input, picks)
  const shown = useMemo(() => count(pick.choice), [count, pick.choice])
  const ready = shown.kind === 'ready'
  const table = drawsTable(ready, picks, pick)
  let wait: ReactNode = null
  if (!ready) wait = <p className={EMPTY}>{NO_DATA}</p>
  else if (picks === null) wait = <PicksWaiting state={state} retry={retry} />
  else if (!table) wait = pick.options.length > 0 ? <OtherRxPick pick={pick} /> : <p className={EMPTY}>{NO_PICK}</p>
  return { picks: picks ?? [], pick, table, wait, shown }
}

function MonthAddon({ input }: { input: StatsInput }) {
  const today = todayOf(input.range)
  const range = input.range.current
  const count = useMemo(() => (choice: OnceChoice['choice']) => monthOnceView(input.days, choice, range, today), [input.days, range, today])
  const { picks, pick, table, wait, shown } = useBody(input, count)
  return (
    <Addon title={MONTH_TITLE} desc={table && !pick.merged ? MONTH_DESC_RX : MONTH_DESC}>
      {wait ??
        (shown.kind === 'ready' && (
          <>
            {picks.length > 0 && <Chips picks={picks} pick={pick} />}
            <div role="table" className="mt-2">
              <Head first="달" merged={pick.merged} />
              {shown.rows.map((row) => (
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
            <TotalRow total={shown.total} pick={pick} />
            <p className={NOTE}>{MONTH_NOTE}</p>
            {shown.missing && <p className={NOTE}>{MISSING}</p>}
            {shown.setChanged && <p className={NOTE}>{SET_CHANGED}</p>}
          </>
        ))}
    </Addon>
  )
}

function DoctorsAddon({ input, order, skip }: { input: StatsInput; order: readonly string[]; skip: readonly string[] }) {
  const today = todayOf(input.range)
  const range = input.range.current
  const count = useMemo(() => (choice: OnceChoice['choice']) => onceDoctorsView(input.days, choice, range, today, order), [input.days, range, today, order])
  const { picks, pick, wait, shown } = useBody(input, count)
  // 원장님 빼기(ctx.skip)를 하면 보이는 원장님 줄 · 그 합계만
  const lines = useMemo(() => (shown.kind === 'ready' ? doctorLines(shown, skip) : []), [shown, skip])
  return (
    <Addon title={DOC_TITLE} desc={DOC_DESC}>
      {wait ??
        (shown.kind === 'ready' && (
          <>
            {picks.length > 0 && <Chips picks={picks} pick={pick} />}
            {lines.length > 0 ? (
              <>
                <div role="table" className="mt-2">
                  <Head first="원장님" merged={pick.merged} />
                  {lines.map(({ name, total }) => (
                    <div key={name} role="row" className={BODY_ROW}>
                      <span role="cell" className={MONTH}>
                        {name}
                      </span>
                      <span role="cell" className={COUNT}>
                        {total.newPatients === null ? NO_VALUE : `${formatCount(total.newPatients)}명`}
                      </span>
                      <OnceCell row={{ ...total, counting: false }} />
                    </div>
                  ))}
                </div>
                <TotalRow total={doctorsTotal(lines.map((line) => line.total))} pick={pick} />
              </>
            ) : (
              <>
                {!shown.missing && !shown.old && <p className={EMPTY}>{NO_DOCTORS}</p>}
                {pick.options.length > 0 && <OtherRxPick pick={pick} />}
              </>
            )}
            {shown.missing && <p className={NOTE}>{MISSING}</p>}
            {shown.old && <p className={NOTE}>{OLD}</p>}
          </>
        ))}
    </Addon>
  )
}

const doctorLines = (view: Extract<OnceDoctorsView, { kind: 'ready' }>, skip: readonly string[]) =>
  view.doctors.map((name, at) => ({ name, total: view.total[at]! })).filter((line) => !skip.includes(line.name))

function Addon({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={BOX}>
      <h4 id={id} className={HEADING}>
        {title}
      </h4>
      <p className={DESC}>{desc}</p>
      {children}
    </section>
  )
}

/**
 * 32 · 52 카드 아래 덧칸. input = 날 줄 문맥의 보는 기간 날 줄, order = 병원 원장님 차례(52), skip = 원장님 체크 칸에서 뺀 원장님(52).
 * 그리는 조건(날 줄 문맥 · 처방 전체 · 모델 ok · 통계 탭)은 부르는 쪽(renderCard CardSlot)이 본다
 */
export function OnceAddon({ kind, input, order = NO_ORDER, skip = NO_ORDER }: { kind: 'month' | 'doctors'; input: StatsInput; order?: readonly string[]; skip?: readonly string[] }) {
  return kind === 'month' ? <MonthAddon input={input} /> : <DoctorsAddon input={input} order={order} skip={skip} />
}
