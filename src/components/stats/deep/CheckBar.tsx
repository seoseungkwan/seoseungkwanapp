'use client'

import { useState } from 'react'
import { formatCount } from '@/components/charts/format'
import { ErrorCard } from '@/components/common/ErrorCard'
import { formatWon } from '@/components/revenue/money'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { CheckChange, CheckDay } from '@/lib/revenue/deep/check'
import { monthPart } from '@/lib/revenue/deep/days'
import { dayText } from '@/lib/revenue/deep/talk'
import type { DateRange } from '@/types/dates'
import { dayName, fullDay, monthText, NOTE, SELECT } from './parts'
import type { BitCheck, CheckView } from './useBitCheck'

// 비트와 맞춰 보기 줄(spec stats-deep REQ-20908): 기간 고르기 · 단추 · 결과. 맞춰 보지 못한 날을 같다고 말하지 않는다.
// 연결이 끊겨 단추가 사라져도(can 'no') 마지막 결과는 남는다

const LONG = [
  { id: '13', name: '최근 13달', back: 12 },
  { id: '25', name: '최근 25달', back: 24 },
] as const
const MONTHS = 25
const COUNT_UNITS: Readonly<Record<string, string>> = { 내원: '건', 신환: '명', 재진: '건' }

function rangeOf(pick: string, end: string): DateRange {
  const long = LONG.find(({ id }) => id === pick)
  return long === undefined ? monthPart(pick, end) : { from: monthRange(addMonths(monthOf(end), -long.back)).from, to: end }
}

function changeText({ name, from, to, rx }: CheckChange): string {
  if (rx !== undefined) return `${name} ${rx === 'fill' ? '모름 → ' : ''}${formatCount(to ?? 0)}가지`
  const unit = COUNT_UNITS[name]
  const text = (value: number | null) => (value === null ? '모름' : unit === undefined ? formatWon(value) : `${formatCount(value)}${unit}`)
  return `${name} ${text(from)} → ${text(to)}`
}

type Done = Extract<CheckView, { kind: 'done' }>

/** '2026년 12월 1일부터 12월 24일까지'. 해가 다르면 둘 다 해를 적는다 */
const spanText = ({ from, to }: DateRange) => `${fullDay(from)}부터 ${from.slice(0, 4) === to.slice(0, 4) ? dayText(to) : fullDay(to)}까지`

/** 맞춰 본 결과 한 줄. 멈췄으면 어디까지 봤는지부터 */
function resultText({ range, checkedFrom, days, diffs, left, unread, unsure, stop }: Done): string {
  const fixed = diffs.length
  const rest = [
    left > 0 && `${left}일은 비트와 다른데 고친 것을 확인하지 못했어요. 다시 눌러 주세요.`,
    unread.length > 0 && `비트가 답하지 않은 날이 ${unread.length}일 있어요.`,
    unsure.length > 0 && `비트에서 숫자를 확인하지 못한 날이 ${unsure.length}일 있어 그날은 견주지 않았어요.`,
  ].filter((text) => text !== false)
  const head = () => {
    if (checkedFrom === null || days === 0) return '맞춰 본 날이 아직 없어요.'
    if (stop !== null) return `${spanText({ from: checkedFrom, to: range.to })} ${days}일만 맞춰 봤어요.${fixed === 0 ? '' : ` 그 가운데 ${fixed}일은 달라서 비트 값으로 고쳤어요.`}`
    if (fixed > 0) return `${days}일 가운데 ${fixed}일이 달라서 비트 값으로 고쳤어요.`
    return rest.length === 0 ? `${days}일 모두 비트와 똑같아요` : `${days}일은 비트와 똑같아요.`
  }
  return [head(), ...rest].join(' ')
}

function FixedDays({ diffs }: { diffs: readonly CheckDay[] }) {
  if (diffs.length === 0) return null
  return (
    <ul aria-label="고친 날" className="mt-2 flex max-h-60 list-none flex-col gap-1.5 overflow-y-auto text-small tabular-nums">
      {diffs.map(({ day, missing, changes }) => (
        <li key={day} className="flex gap-3">
          <span className="w-40 shrink-0 font-semibold text-st-ink">{`${day.slice(0, 4)}년 ${dayName(day)}`}</span>
          <span className="text-st-ink-2">{missing ? '저장된 적이 없어 새로 넣었어요' : changes.map(changeText).join(' · ')}</span>
        </li>
      ))}
    </ul>
  )
}

function Result({ view }: { view: Done }) {
  const { stop } = view
  return (
    <div className="mt-3 border-t border-st-line pt-3">
      {stop !== null && 'code' in stop && (
        <div className="mb-2">
          <ErrorCard code={stop.code} />
        </div>
      )}
      {stop !== null && 'stranger' in stop && (
        <p role="alert" className="mb-2 text-body font-semibold text-st-warn-ink">{`저장된 숫자와 ${stop.stranger}일이 달라서 고치지 않았어요. 이 PC의 비트가 이 의원 것인지 먼저 봐 주세요.`}</p>
      )}
      <p role="status" className="text-body font-semibold text-st-ink">
        {resultText(view)} <span className="text-small font-normal text-st-muted">{`${spanText(view.range)} · ${view.at}에 맞춰 봄`}</span>
      </p>
      <FixedDays diffs={view.diffs} />
    </div>
  )
}

/** 지금 맞춰 볼 수 있는가. wait = 병원 정보(비트인지 의사랑인지)를 아직 모름 */
export type CanCheck = 'yes' | 'wait' | 'no'

export function CheckBar({ end, check, can, busy }: { end: string; check: BitCheck; can: CanCheck; busy: boolean }) {
  const month = monthOf(end)
  const [pick, setPick] = useState<string | null>(null)
  const { view } = check
  const running = view?.kind === 'running'
  const chosen = pick ?? month
  const stuck = busy || can !== 'yes'
  return (
    <>
      {can === 'no' ? (
        <p className={`mt-1 ${NOTE}`}>비트 PC에서 열면 비트와 맞춰 볼 수 있어요</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select aria-label="맞춰 볼 기간" value={chosen} disabled={stuck} onChange={(event) => setPick(event.target.value)} className={SELECT}>
            {LONG.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            {Array.from({ length: MONTHS }, (_, i) => addMonths(month, -i)).map((one) => (
              <option key={one} value={one}>
                {monthText(one)}
              </option>
            ))}
          </select>
          <button type="button" disabled={stuck && !running} aria-busy={running || undefined} onClick={() => (stuck ? undefined : void check.check(rangeOf(chosen, end)))} className={ds.button.primarySmall}>
            {running ? `비트와 맞춰 보는 중 ${view.done + 1}/${view.total}` : '비트와 맞춰 보기'}
          </button>
          <span className={NOTE}>{can === 'wait' ? '병원 정보를 아직 읽지 못해 맞춰 볼 수 없어요.' : '비트를 다시 읽어 저장된 내원 · 매출 · 처방과 하루씩 견주고, 다르면 비트 값으로 고쳐요.'}</span>
        </div>
      )}
      {view?.kind === 'done' && <Result view={view} />}
    </>
  )
}
