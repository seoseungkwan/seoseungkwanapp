'use client'

import { useState, type ChangeEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { addDays } from '@/lib/analytics/dates'
import type { BoardPeriod } from '@/types/statsBoard'
import { FIRST_DAY, checkCustom } from '../periodPick'
import type { StatusItem } from '../tabs/statsTabs'
import { compareText, rangeText, savedStamp, type PeriodChoice, type PeriodPick } from './periods'

// 기간 줄(spec stats-board AC-10003.1 · AC-10003.3, 시안 index.html .pline · notes.md '기간 줄').
// `보는 기간` · 고르기 · `{범위}` · `{비교 이름}({비교 범위})과/와 비교` · (이번 달은 집계 중) · 칩 · [이 기간 불러오기](비트 PC만).
// 칩: 저장본으로 그리면 `● 비트 PC 저장본 {M/D HH:MM}`(period.savedAt), 이 창에 불러온 자료면 지금 '비트 자료' 줄 글.
// 직접 고르기(비트 PC만)는 날짜 두 칸이 열리고 맞는 날짜일 때만 고른다(지금 통계 직접 날짜 검사 checkCustom 그대로)
// 상태 칸(spec uis-merge REQ-11111, design.md §6-3, 시안 docs/mockups/uis-merge pline() · .sitem): status를 주면 칩 자리 뒤에 세로 줄 + 점 + 굵은 이름 + 글 + 흐린 뒷글.
// 의사랑이면 화면이 loadedAt={null}(비트 칩 없음)과 status={uisMergeItem(...)}을 준다. 주지 않으면 지금 그림 그대로다

const MONTHS_LABEL = '저장본에 있는 달'
// [이 기간 불러오기](AC-10027.7): 칩 뒤, 불러오는 동안 `불러오는 중…`으로 막힌다(지금 불러오기 줄 단추와 같은 일)
const LOAD = '이 기간 불러오기'
const LOADING = '불러오는 중…'
const PARTIAL = ' · 이번 달은 아직 세는 중' // 쉬운 말(AC-10037.5)

const LINE =
  'mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-st bg-surface px-4 py-3 text-small text-st-ink-2 shadow-st-card'
const FIELD =
  'h-8 cursor-pointer rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-st-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const CHIP = 'inline-flex h-6.5 items-center gap-1.5 whitespace-nowrap rounded-full bg-positive-soft px-3 text-small font-semibold text-positive'
// 상태 칸 점(시안 .sitem i): ok 초록 · part 노랑 · none 회색
const DOT = { ok: 'bg-positive', part: 'bg-warning', none: 'bg-faint' } as const

type Props = {
  period: BoardPeriod
  choices: readonly PeriodChoice[] // periods.ts periodChoices
  onPick: (pick: PeriodPick) => void
  loadedAt: string | null // 이 창에서 비트를 불러온 시각 'HH:MM'(저장본으로 그리면 쓰지 않음)
  canLoad: boolean // 비트 PC(이 기기에서 불러올 수 있음)
  loading?: boolean
  onLoad?: () => void
  status?: StatusItem | null // 상태 칸 하나(의사랑 합친 자료). 없으면 그리지 않는다
}

function Chip({ text }: { text: string }) {
  return (
    <span className={CHIP}>
      <i aria-hidden="true" className="size-1.75 rounded-full bg-positive" />
      <span>{text}</span>
    </span>
  )
}

function Status({ item }: { item: StatusItem }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-full ${DOT[item.tone]}`} />
      <b className="font-semibold text-st-ink">{item.name}</b> {item.main}
      {item.rest === '' ? null : <span className="text-st-muted">{item.rest}</span>}
    </span>
  )
}

export function PeriodLine({ period, choices, onPick, loadedAt, canLoad, loading = false, onLoad, status = null }: Props) {
  const [custom, setCustom] = useState(period.key === 'custom')
  const [from, setFrom] = useState(period.range.from)
  const [to, setTo] = useState(period.range.to)
  const [error, setError] = useState<string | null>(null)
  const lastDay = addDays(period.today, -1)

  const quick = choices.filter((one) => one.group !== 'month')
  const months = choices.filter((one) => one.group === 'month')
  const known = choices.some((one) => one.key === period.key)
  const value = custom ? 'custom' : period.key

  const choose = (event: ChangeEvent<HTMLSelectElement>) => {
    const key = event.target.value
    if (key === 'custom') {
      setCustom(true)
      setFrom(period.range.from)
      setTo(period.range.to)
      setError(null)
      return
    }
    setCustom(false)
    setError(null)
    onPick({ key } as PeriodPick)
  }

  const pickDays = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom)
    setTo(nextTo)
    const check = checkCustom(nextFrom, nextTo, 'week', lastDay)
    if (check.kind !== 'ok') {
      setError(check.text)
      return
    }
    setError(null)
    onPick({ key: 'custom', from: nextFrom, to: nextTo })
  }

  const chip = period.savedAt !== null ? `비트 PC 저장본 ${savedStamp(period.savedAt)}` : loadedAt !== null ? `이 창에 불러왔어요 · 오늘 ${loadedAt}` : null

  return (
    <div className={LINE}>
      <span className="font-semibold text-st-ink">보는 기간</span>
      <select aria-label="보는 기간" value={value} onChange={choose} className={FIELD}>
        {known || custom ? null : <option value={period.key}>{period.name}</option>}
        {quick
          .filter((one) => one.group === 'quick')
          .map((one) => (
            <option key={one.key} value={one.key}>
              {one.name}
            </option>
          ))}
        {months.length === 0 ? null : (
          <optgroup label={MONTHS_LABEL}>
            {months.map((one) => (
              <option key={one.key} value={one.key}>
                {one.name}
              </option>
            ))}
          </optgroup>
        )}
        {quick
          .filter((one) => one.group === 'custom')
          .map((one) => (
            <option key={one.key} value={one.key}>
              {one.name}
            </option>
          ))}
      </select>
      {custom ? (
        <span className="inline-flex items-center gap-1.5">
          <input type="date" aria-label="시작 날짜" min={FIRST_DAY} max={lastDay} value={from} onChange={(event) => pickDays(event.target.value, to)} className={FIELD} />
          <span aria-hidden="true">–</span>
          <input type="date" aria-label="끝 날짜" min={FIRST_DAY} max={lastDay} value={to} onChange={(event) => pickDays(from, event.target.value)} className={FIELD} />
        </span>
      ) : null}
      {error === null ? null : (
        <p role="alert" className="text-small font-medium text-negative">
          {error}
        </p>
      )}
      <span>
        <b className="font-semibold text-st-ink">{rangeText(period.range)}</b>
        {period.prev === null ? '' : ` · ${compareText(period)}`}
        {period.partial ? PARTIAL : ''}
      </span>
      {chip === null ? null : (
        <>
          <span aria-hidden="true" className="h-5 w-px bg-st-line" />
          <Chip text={chip} />
        </>
      )}
      {status === null ? null : (
        <>
          <span aria-hidden="true" className="h-5 w-px bg-st-line" />
          <Status item={status} />
        </>
      )}
      <span className="flex-1" />
      {canLoad && onLoad !== undefined ? (
        <button
          type="button"
          aria-busy={loading ? true : undefined}
          aria-disabled={loading ? true : undefined}
          onClick={() => {
            if (!loading) onLoad()
          }}
          className={ds.button.secondarySmall}
        >
          {loading ? LOADING : LOAD}
        </button>
      ) : null}
    </div>
  )
}
