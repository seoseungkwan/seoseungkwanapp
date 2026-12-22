'use client'

import { useState, type ChangeEvent, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { addDays } from '@/lib/analytics/dates'
import type { BoardPeriod } from '@/types/statsBoard'
import { FIRST_DAY, checkCustom } from '../periodPick'
import type { StatusItem } from '../tabs/statsTabs'
import { compareText, rangeText, savedStamp, type PeriodChoice, type PeriodPick } from './periods'
import { SpanPicker } from './SpanPicker'
import {
  MANY_RELS,
  SPAN_RELS,
  UNITS,
  canYear,
  cmpOf,
  grainChoices,
  hasManyRels,
  relValue,
  setCmp,
  setGrain,
  setMany,
  setRel,
  setUnit,
  sideValue,
  spanPickOf,
  unitWord,
  type SpanClock,
  type SpanUnit,
  type ViewNote,
  type ViewPick,
} from './viewPick'

// 기간 칸(spec stats-compare REQ-12603 · REQ-12604, 시안 docs/mockups/stats-compare .pbox → ui-mockb AC-17205.1 시안 B .filters 왼쪽 칸): 두 줄과 안내 줄.
// 거르기 카드 하나(화면 StatsScreen) 왼쪽에 놓여 카드 모양은 화면이 준다. 첫 줄 = 보는 쪽(얼마씩 볼까요 · 기간 또는 날짜) · 칩 · 의사랑 상태, 둘째 줄 = 비교할 쪽.
// [이 기간 불러오기]는 이 칸에 두지 않는다 — 머리말 오른쪽 주 단추(PeriodHead)가 같은 일(같은 함수)을 한다(AC-17205.1).
// 여러 날은 지금 방식(spec stats-board AC-10003.1 · AC-10003.3) 그대로이고 비교할 쪽만 [바로 앞 | 작년 같은 때]를 고른다.
// 칩: 저장본으로 그리면 `● 비트 PC 저장본 {M/D HH:MM}`(period.savedAt), 이 창에 불러온 자료면 지금 '비트 자료' 줄 글.
// 직접 고르기(비트 PC만)는 날짜 두 칸이 열리고 맞는 날짜일 때만 고른다(지금 통계 직접 날짜 검사 checkCustom 그대로)
// 상태 칸(spec uis-merge REQ-11111, design.md §6-3, 시안 docs/mockups/uis-merge pline() · .sitem): status를 주면 칩 자리 뒤에 세로 줄 + 점 + 굵은 이름 + 글 + 흐린 뒷글.
// 의사랑이면 화면이 loadedAt={null}(비트 칩 없음)과 status={uisMergeItem(...)}을 준다. 주지 않으면 지금 그림 그대로다
// 한 해 · 그래프 칸(stats-restore REQ-17704, 시안 docs/mockups/stats-restore ④): 한 해는 첫 줄 ◀ 해 ▶ 뒤에 범위 글, 둘째 줄은 앞 해 하나 · [작년].
// 한 달 · 한 해면 셋째 줄 `그래프 칸` [일별][주별][월별] + 시안 글. 한 해를 이 창에서 불러오기 전(loadedAt 없음 · 의사랑 아님)이면 안내 줄 맨 앞에 한 해 합계 안내

const MONTHS_LABEL = '저장본에 있는 달'
const PARTIAL = ' · 이번 달은 아직 세는 중' // 쉬운 말(AC-10037.5)
const LOAD_MARK = '[이 기간 불러오기]'
const GRAIN_CAP = '그래프 칸'
const GRAIN_NOTE = '한 해는 월별로 나눠요 · 한 달을 볼 때는 일별·주별을 골라요'
const YEAR_NOTE: ViewNote = { tone: 'warn', text: `한 해 합계 카드는 비트 PC에서 ${LOAD_MARK}를 누르면 보여요.` }

// 시안 B .filters .stack(사이 9px → 간격 단계 8px) · .row(사이 12px, 이름 75px 13px 600)
const BOX = 'grid min-w-0 content-start gap-2 text-small text-ink-2'
const ROW = 'flex min-h-8.75 flex-wrap items-center gap-x-3 gap-y-2'
const CAP = 'min-w-18.75 whitespace-nowrap text-small font-semibold text-ink'
const SEG_BUTTON = `${ds.seg.item} whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40`
const FIELD =
  'h-8.75 cursor-pointer rounded-input border border-line-strong bg-field px-2.5 text-small font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const CHIP = 'inline-flex h-6.5 items-center gap-1.5 whitespace-nowrap rounded-full bg-positive-soft px-3 text-small font-semibold text-positive'
// 상태 칸 점(시안 .sitem i): ok 초록 · part 노랑 · none 회색
const DOT = { ok: 'bg-positive', part: 'bg-warning', none: 'bg-faint' } as const

type Props = {
  view: ViewPick
  onView: (view: ViewPick) => void
  clock: SpanClock // 오늘 · 진료한 날(쉰 날 건너뛰기)
  period: BoardPeriod // 화면이 그리는 기간(비교할 쪽은 period.prev)
  choices: readonly PeriodChoice[] // periods.ts periodChoices
  loadedAt: string | null // 이 창에서 비트를 불러온 시각 'HH:MM'(저장본으로 그리면 쓰지 않음)
  notes?: readonly ViewNote[]
  /** 저장본을 올린 PC 이름(의사랑 의원이면 의사랑 PC) */
  savedBy?: '비트 PC' | '의사랑 PC'
  status?: StatusItem | null // 상태 칸 하나(의사랑 합친 자료). 없으면 그리지 않는다
  /** 이 칸 하나가 곧 거르기 카드일 때(불러오기 칸이 없는 화면): 카드 이름(section aria-label)과 카드 모양 class */
  card?: { label: string; className: string }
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

type SegItem = { key: string; name: string; on: boolean; disabled?: boolean; onPick: () => void }
function Segment({ label, items }: { label: string; items: readonly SegItem[] }) {
  return (
    <span role="group" aria-label={label} className={ds.seg.track}>
      {items.map(({ key, name, on, disabled = false, onPick }) => (
        <button key={key} type="button" aria-pressed={on} disabled={disabled} onClick={onPick} className={`${SEG_BUTTON} ${on ? ds.seg.on : ds.seg.off}`}>
          {name}
        </button>
      ))}
    </span>
  )
}

// 글 안 [이 기간 불러오기]는 굵게
function noteText(text: string): ReactNode {
  const at = text.indexOf(LOAD_MARK)
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <b className="font-semibold text-st-ink">{LOAD_MARK}</b>
      {text.slice(at + LOAD_MARK.length)}
    </>
  )
}

function Notes({ notes }: { notes: readonly ViewNote[] }) {
  return (
    <ul role="status" className="grid gap-0.5 border-t border-st-line pt-2">
      {notes.map(({ tone, text }) => (
        <li key={text} className="flex gap-2">
          <i aria-hidden="true" className={`mt-1.5 size-1.5 shrink-0 rounded-full ${tone === 'warn' ? 'bg-warning' : 'bg-st-line-2'}`} />
          <span>{noteText(text)}</span>
        </li>
      ))}
    </ul>
  )
}

/** 여러 날 고르기(지금 방식 그대로): 목록 · 직접 고르기 날짜 두 칸 · 범위 */
function ManyPick({ period, choices, onPick }: { period: BoardPeriod; choices: readonly PeriodChoice[]; onPick: (pick: PeriodPick) => void }) {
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

  return (
    <>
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
      <b className="font-semibold text-st-ink">{rangeText(period.range)}</b>
    </>
  )
}

const quickOf = (view: ViewPick, unit: SpanUnit, clock: SpanClock, onView: (view: ViewPick) => void): SegItem[] => {
  const a = sideValue(view, unit, 'a', clock)
  return SPAN_RELS[unit].map(({ rel, name }) => ({
    key: rel,
    name,
    on: spanPickOf(view, unit, clock).rel === rel,
    disabled: relValue(unit, a, rel, clock) === null,
    onPick: () => onView(setRel(view, unit, rel, clock)),
  }))
}

export function PeriodLine({ view, onView, clock, period, choices, loadedAt, notes = [], savedBy = '비트 PC', status = null, card }: Props) {
  const { unit } = view
  const word = unitWord(unit)
  const chip = period.savedAt !== null ? `${savedBy} 저장본 ${savedStamp(period.savedAt)}` : loadedAt !== null ? `이 창에 불러왔어요 · 오늘 ${loadedAt}` : null
  const compare = period.prev === null ? '' : compareText(period)
  const Root = card === undefined ? 'div' : 'section'
  const grains = grainChoices(view)
  // 저장본 '해' 열쇠가 없어 합계 카드는 이 창에서 불러와야 보인다(AC-17704.4)
  const shown = unit === 'year' && loadedAt === null && status === null ? [YEAR_NOTE, ...notes] : notes
  return (
    <Root aria-label={card?.label} className={card === undefined ? BOX : `${BOX} ${card.className}`}>
      <div className={ROW}>
        <span className={CAP}>보는 {word}</span>
        <Segment label="얼마씩 볼까요" items={UNITS.map((one) => ({ key: one.unit, name: one.name, on: one.unit === unit, onPick: () => onView(setUnit(view, one.unit, clock)) }))} />
        {unit === 'many' ? (
          <ManyPick period={period} choices={choices} onPick={(pick) => onView(setMany(view, pick))} />
        ) : (
          <SpanPicker key={unit} view={view} unit={unit} side="a" clock={clock} onView={onView} />
        )}
        {unit === 'year' ? <b className="font-semibold text-st-ink">{rangeText(period.range)}</b> : null}
        {chip === null ? null : <Chip text={chip} />}
        {status === null ? null : (
          <>
            <span aria-hidden="true" className="h-5 w-px bg-st-line" />
            <Status item={status} />
          </>
        )}
      </div>
      <div className={ROW}>
        <span className={CAP}>비교할 {word}</span>
        {unit === 'many' ? (
          <>
            {hasManyRels(view.pick) ? (
              <Segment
                label="비교할 기간"
                items={MANY_RELS.map(({ cmp, name }) => ({
                  key: cmp,
                  name,
                  on: cmpOf(view, clock.today) === cmp,
                  disabled: cmp === 'year' && !canYear(view.pick, clock.today),
                  onPick: () => onView(setCmp(view, cmp)),
                }))}
              />
            ) : null}
            <span>
              {compare}
              {period.partial ? PARTIAL : ''}
            </span>
          </>
        ) : (
          <>
            <SpanPicker key={unit} view={view} unit={unit} side="b" clock={clock} onView={onView} />
            <Segment label="자주 쓰는 비교" items={quickOf(view, unit, clock, onView)} />
          </>
        )}
      </div>
      {grains === null ? null : (
        <div className={ROW}>
          <span className={CAP}>{GRAIN_CAP}</span>
          <Segment label={GRAIN_CAP} items={grains.map(({ grain, name, on, disabled }) => ({ key: grain, name, on, disabled, onPick: () => onView(setGrain(view, grain)) }))} />
          <span className="text-st-muted">{GRAIN_NOTE}</span>
        </div>
      )}
      {shown.length === 0 ? null : <Notes notes={shown} />}
    </Root>
  )
}
