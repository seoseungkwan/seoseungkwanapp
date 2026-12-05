'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { formatCount, percentOf } from '@/components/charts/format'
import { ErrorCard } from '@/components/common/ErrorCard'
import { formatManWon } from '@/components/revenue/money'
import { WriteOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { saveGoal } from '@/lib/storage/goals'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { GOAL_COUNT_MAX, GOAL_KEYS, GOAL_REVENUE_MAX, type Goal, type GoalKey } from '@/types/goals'
import type { ItemId } from '@/types/statsBoard'
import type { GoalLine } from '../collect/summary'
import type { C101Data, C72Data, C85Data } from '../models/summary'
import type { CustomMap, CustomProps } from './index'

// 요약 탭 특수 부품(spec stats-board design.md §1 Viz 'custom' · REQ-10010 · AC-10009.4). 카드 모델이 준 data만 그린다.
// - c72: 알림 줄(통계 요약 알림 칸과 같은 ▼ · ▲ · ! 표시와 색). 통계 탭이면(onJump) 줄 전체가 그 줄 카드로 가는 단추다(AC-10027.5)
// - c85: 목표 막대(지금까지 / 목표 · 채움, 세로줄 = 이번 달이 지나간 만큼)와 월말 예상. 자료가 없는 지표는 '모자라요'를 그리지 않는다.
//   [목표 적기]는 통계 요약 GoalSection 편집을 그대로 옮겼다 — 저장은 lib/storage/goals saveGoal 하나, 저장되면 다시 읽지 않고 보낸 목표로 다시 그린다.
//   읽기만(관리자 보는 중 · 미리 보기 · 받는 HTML)이면 단추를 그리지 않는다
// - c101: 진료한 날마다 점 하나, 빠진 날은 노란 점
// data가 모르는 모양이면 아무것도 그리지 않는다(받는 HTML은 fallback 표를 쓴다)

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumOrNull = (value: unknown) => value === null || (typeof value === 'number' && Number.isFinite(value))

// ── 72 ───────────────────────────────────────────────────

const MARK = { down: '▼', up: '▲', warn: '!' } as const
const TONE = { down: 'text-negative', up: 'text-positive', warn: 'text-warning' } as const
const CALM = '평소와 비슷해요'

function isC72(data: unknown): data is C72Data {
  return (
    isRecord(data) &&
    Array.isArray(data.rows) &&
    data.rows.every((row) => isRecord(row) && typeof row.kind === 'string' && Object.hasOwn(MARK, row.kind) && typeof row.text === 'string' && typeof row.range === 'string')
  )
}

// 알림 줄 → 그 줄 카드(옛 요약 알림 갈 곳 alertJump와 같은 갈래): 예약 안 옴(!) → 운영·예약 94 종류별 예약,
// 내원 → 환자 19 일별 내원 구성, 신환 → 환자 18 신환 수, 처방 묶음 → 진료·처방 42 묶음별 추세
function alertCard(row: C72Data['rows'][number]): ItemId {
  if (row.kind === 'warn') return 'c94'
  if (row.name === '내원') return 'c19'
  if (row.name === '신환') return 'c18'
  return 'c42'
}

const ROW = 'flex items-baseline gap-2 text-body text-st-ink'
const ROW_BUTTON = `${ROW} w-full cursor-pointer rounded-control px-1 -mx-1 py-0.5 text-left transition hover:bg-st-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`

function AlertRow({ row }: { row: C72Data['rows'][number] }) {
  return (
    <>
      <span aria-hidden="true" className={`w-4 shrink-0 text-center font-semibold ${TONE[row.kind]}`}>
        {MARK[row.kind]}
      </span>
      <span className="min-w-0 flex-1">{row.text}</span>
      <span className="shrink-0 text-small text-st-muted tabular-nums">{row.range}</span>
    </>
  )
}

function Alerts({ data, onJump }: CustomProps) {
  if (!isC72(data)) return null
  if (data.rows.length === 0) return <p className="text-body text-st-ink-2">{CALM}</p>
  return (
    <ul className="flex flex-col gap-1.5">
      {data.rows.map((row, i) =>
        onJump === undefined ? (
          <li key={i} className={ROW}>
            <AlertRow row={row} />
          </li>
        ) : (
          <li key={i}>
            <button type="button" className={ROW_BUTTON} onClick={() => onJump(alertCard(row))}>
              <AlertRow row={row} />
            </button>
          </li>
        ),
      )}
    </ul>
  )
}

// ── 85 ───────────────────────────────────────────────────

const EMPTY = '이번 달 목표를 적어 두면 달성률을 보여 줘요'
const WRITE = '목표 적기'
const EDIT = '목표 고치기'
const SAVE = '저장'
const CANCEL = '취소'
const NAME: Record<GoalKey, string> = { visits: '내원', newPatients: '신환', revenue: '매출' }
const LABEL: Record<GoalKey, string> = { visits: '내원 (건)', newPatients: '신환 (명)', revenue: '매출 (만 원)' }
const COUNT_UNIT: Record<Exclude<GoalKey, 'revenue'>, string> = { visits: '건', newPatients: '명' }
const WON_PER_MAN = 10_000
const INPUT_MAX: Record<GoalKey, number> = { visits: GOAL_COUNT_MAX, newPatients: GOAL_COUNT_MAX, revenue: GOAL_REVENUE_MAX / WON_PER_MAN }
const BUTTON = `${ds.button.secondarySmall} max-md:w-full`
const PRIMARY = `${ds.button.primarySmall} max-md:w-full`
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

const badText = (key: GoalKey) => `0~${formatCount(INPUT_MAX[key])} 사이의 정수로 적어 주세요`
const amountText = (key: GoalKey, n: number) => (key === 'revenue' ? formatManWon(n) : `${formatCount(n)}${COUNT_UNIT[key]}`)
const pctOf = (value: number, goal: number) => (goal > 0 ? Math.floor((value * 100) / goal) : 100)
const earlyNote = (month: string) => `월말 예상은 ${Number(month.slice(5, 7))}/8부터 보여 줘요 (7일이 지나야 믿을 만해요)`

function isLine(value: unknown): value is GoalLine {
  if (!isRecord(value) || typeof value.key !== 'string' || !(GOAL_KEYS as readonly string[]).includes(value.key)) return false
  return ['soFar', 'goal', 'forecast', 'donePct', 'forecastPct'].every((key) => isNumOrNull(value[key]))
}

function isC85(data: unknown): data is C85Data {
  return (
    isRecord(data) &&
    (data.mode === 'pace' || data.mode === 'done') &&
    typeof data.month === 'string' &&
    MONTH.test(data.month) &&
    typeof data.early === 'boolean' &&
    typeof data.elapsed === 'number' &&
    Number.isFinite(data.elapsed) &&
    typeof data.editable === 'boolean' &&
    Array.isArray(data.lines) &&
    data.lines.every(isLine)
  )
}

type Drafts = Record<GoalKey, string>

const goalOf = (lines: readonly GoalLine[]): Goal => {
  const goal: Goal = { visits: null, newPatients: null, revenue: null }
  for (const line of lines) goal[line.key] = line.goal
  return goal
}
const draftOf = (goal: Goal): Drafts => ({
  visits: goal.visits === null ? '' : String(goal.visits),
  newPatients: goal.newPatients === null ? '' : String(goal.newPatients),
  revenue: goal.revenue === null ? '' : String(goal.revenue / WON_PER_MAN),
})

/** 적은 글 → 목표. 빈 칸 = null, 빈칸·쉼표는 무시, 0 ~ 상한 정수만. 매출은 만 원 × 10,000원(GoalSection과 같다) */
function parse(drafts: Drafts): { goal: Goal; bad: GoalKey[] } {
  const goal: Goal = { visits: null, newPatients: null, revenue: null }
  const bad: GoalKey[] = []
  for (const key of GOAL_KEYS) {
    const text = drafts[key].replace(/[\s,]/g, '')
    if (text === '') continue
    const n = /^\d+$/.test(text) ? Number(text) : Number.NaN
    if (!(n <= INPUT_MAX[key])) bad.push(key)
    else goal[key] = key === 'revenue' ? n * WON_PER_MAN : n
  }
  return { goal, bad }
}

/** 저장한 목표로 줄을 다시 셈(지금까지 · 월말 예상은 그대로, 채움만 새 목표로) */
const withGoal = (lines: readonly GoalLine[], goal: Goal): GoalLine[] =>
  lines.map((line) => {
    const target = goal[line.key]
    return {
      ...line,
      goal: target,
      donePct: target === null || line.soFar === null ? null : pctOf(line.soFar, target),
      forecastPct: target === null || line.forecast === null ? null : pctOf(line.forecast, target),
    }
  })

function Track({ pct, elapsed }: { pct: number; elapsed: number | null }) {
  return (
    <div aria-hidden="true" className="relative my-1 h-3 rounded-st-sm border border-st-line bg-st-canvas">
      <div data-part="fill" className="absolute inset-y-0 left-0 rounded-st-sm bg-accent" style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }} />
      {elapsed !== null && <div data-part="today" className="absolute -inset-y-1 w-0.5 bg-st-ink" style={{ left: `${percentOf(elapsed, 1)}%` }} />}
    </div>
  )
}

function GoalRow({ line, elapsed, early }: { line: GoalLine; elapsed: number | null; early: boolean }) {
  const unit = (n: number) => amountText(line.key, n)
  const target = line.goal!
  const head = `${line.soFar === null ? '–' : unit(line.soFar)} / 목표 ${unit(target)}${line.donePct === null ? '' : ` · ${line.donePct}%`}`
  const forecast = !early && line.forecast !== null && line.forecastPct !== null ? line.forecast : null
  const short = forecast === null ? 0 : target - forecast
  return (
    <div role="group" aria-label={NAME[line.key]} className="py-2">
      <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-body">
        <span className="font-semibold text-st-ink">{NAME[line.key]}</span>
        <span className="text-st-ink-2 tabular-nums">{head}</span>
      </p>
      <Track pct={line.donePct ?? 0} elapsed={elapsed} />
      {forecast !== null && (
        <p className="text-small text-st-ink-2 tabular-nums">
          {'이 속도면 월말 '}
          <span className="font-semibold text-st-ink">{unit(forecast)}</span>
          {` · 목표의 ${line.forecastPct}% `}
          {short > 0 ? <span className="font-semibold text-negative">{`${unit(short)} 모자라요`}</span> : <span className="font-semibold text-positive">넘길 것 같아요</span>}
        </p>
      )}
    </div>
  )
}

function GoalForm({ goal, month, onSaved, onClose }: { goal: Goal; month: string; onSaved(goal: Goal): void; onClose(): void }) {
  const [drafts, setDrafts] = useState<Drafts>(() => draftOf(goal))
  const [bad, setBad] = useState<readonly GoalKey[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const sending = useRef(false)
  const id = useId()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    const parsed = parse(drafts)
    setBad(parsed.bad)
    if (parsed.bad.length > 0) return
    sending.current = true
    setBusy(true)
    setFailed(false)
    try {
      await saveGoal(supabaseBrowser(), month, parsed.goal)
      onSaved(parsed.goal)
      onClose()
    } catch {
      setFailed(true)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-3">
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
        {GOAL_KEYS.map((key) => {
          const wrong = bad.includes(key)
          return (
            <div key={key} className={ds.field}>
              <label htmlFor={`${id}-${key}`} className={ds.label}>
                {LABEL[key]}
              </label>
              <input
                id={`${id}-${key}`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={drafts[key]}
                aria-invalid={wrong || undefined}
                aria-describedby={wrong ? `${id}-${key}-bad` : undefined}
                onChange={(event) => setDrafts((now) => ({ ...now, [key]: event.target.value }))}
                className={`${ds.input} tabular-nums`}
              />
              {wrong && (
                <p id={`${id}-${key}-bad`} className={ds.fieldError}>
                  {badText(key)}
                </p>
              )}
            </div>
          )
        })}
      </div>
      {failed && (
        <div className="mt-3">
          <ErrorCard code="E-STATS-GOAL-SAVE-FAILED" />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" aria-busy={busy || undefined} className={PRIMARY}>
          {SAVE}
        </button>
        <button type="button" onClick={onClose} className={BUTTON}>
          {CANCEL}
        </button>
      </div>
    </form>
  )
}

function Goals({ data, mode, readOnly }: CustomProps) {
  const [saved, setSaved] = useState<{ month: string; goal: Goal } | null>(null)
  const [editing, setEditing] = useState(false)
  if (!isC85(data)) return null
  const lines = saved !== null && saved.month === data.month ? withGoal(data.lines, saved.goal) : data.lines
  const shown = lines.filter((line) => line.goal !== null)
  const pace = data.mode === 'pace'
  const canEdit = pace && data.editable && !readOnly && mode === 'stats'
  const elapsed = pace ? data.elapsed : null

  const editor = canEdit ? (
    <WriteOnly>
      {editing ? (
        <GoalForm goal={goalOf(lines)} month={data.month} onSaved={(goal) => setSaved({ month: data.month, goal })} onClose={() => setEditing(false)} />
      ) : (
        <div className="mt-3">
          <button type="button" onClick={() => setEditing(true)} className={BUTTON}>
            {shown.length === 0 ? WRITE : EDIT}
          </button>
        </div>
      )}
    </WriteOnly>
  ) : null

  if (shown.length === 0) {
    return (
      <div>
        {pace && <p className="text-body text-st-ink-2">{EMPTY}</p>}
        {editor}
      </div>
    )
  }
  return (
    <div>
      {shown.map((line) => (
        <GoalRow key={line.key} line={line} elapsed={elapsed} early={data.early} />
      ))}
      {pace && data.early && <p className="mt-2 text-small text-st-muted">{earlyNote(data.month)}</p>}
      {editor}
    </div>
  )
}

// ── 101 ──────────────────────────────────────────────────

const HAS_TEXT = { both: '다 있음', visits: '내원만 있음', revenue: '매출만 있음' } as const

function isC101(data: unknown): data is C101Data {
  return isRecord(data) && Array.isArray(data.days) && data.days.every((day) => isRecord(day) && typeof day.day === 'string' && typeof day.has === 'string' && Object.hasOwn(HAS_TEXT, day.has))
}

function Dots({ data }: CustomProps) {
  if (!isC101(data)) return null
  return (
    <div className="flex flex-wrap gap-1">
      {data.days.map((day, i) => (
        <span
          key={i}
          role="img"
          aria-label={`${day.day} ${HAS_TEXT[day.has]}`}
          title={`${day.day} ${HAS_TEXT[day.has]}`}
          className={`inline-block size-2.5 rounded-full ${day.has === 'both' ? 'bg-st-line' : 'bg-warning'}`}
        />
      ))}
    </div>
  )
}

export const CUSTOM: CustomMap = { c72: Alerts, c85: Goals, c101: Dots }
