'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ds } from '@/components/ui/classes'
import { addDays } from '@/lib/analytics/dates'
import { draftProblems, parseTime, setDates, setEnd, setStart, type TimeProblem } from '@/lib/schedule/draft'
import { COLOR_NAMES, colorVars, dateHint, hm, repeatHint, timeError, timeHint } from '@/lib/schedule/text'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import { SCHEDULE_COLORS, type Draft, type ScheduleRepeat } from '@/types/schedule'
import { CheckIcon, TickIcon } from './icons'

// 일정 추가·고치기 칸의 몸과 아래 줄 (spec schedule REQ-10109 AC-10109.1~.5·.7, design.md 6절 EventForm, 승인 시안 ?s=add·edit·saving·failed formHtml).
// 통제 칸이다: draft를 받아 onChange로 돌려준다(화면이 쥔다). 틀(머리·[닫기]·뒤 흐림)은 EventDrawer가 그리고 이 부품은 몸·아래 줄 두 칸을 그린다.
// 시간 글 칸은 자기 글을 쥐고 칸을 떠날 때(또는 Enter) parseTime으로 읽는다 — 시작을 옮기면 끝도 같은 길이로(setStart), 끝은 setEnd. 읽지 못하면 그 칸 aria-invalid + 빨간 글.
// [저장]은 제목이 비거나 시간 칸 오류면 잠긴다. 제목·메모가 개인정보 모양이면 그 칸 아래 빨간 글이고 [저장]을 눌러도 onSave를 부르지 않는다(단추는 잠그지 않음).
// 저장하는 중(busy)에는 칸·[취소]가 잠기고 [저장]은 '저장하는 중…'(aria-busy). 실패(error)는 아래 줄 단추 위 빨간 글. 폰 전용 모양은 없다(사용자 규칙 2026-11-21)

/** ds 묶음에서 폰에서만 바뀌는 클래스(max-* 앞말)를 뺀다 — 폰 전용 모양 없음 */
const pcOnly = (classes: string) =>
  classes
    .split(/\s+/)
    .filter((c) => c !== '' && !(c.startsWith('max-') && c.includes(':')))
    .join(' ')
/** 같은 속성 클래스 하나를 바꾼다(겹치면 어느 쪽이 이길지 모르므로 더하지 않고 바꾼다) */
const swap = (classes: string, from: string, to: string) =>
  classes
    .split(' ')
    .map((c) => (c === from ? to : c))
    .join(' ')

/** 일정 칸·창이 같이 쓰는 모양(승인 시안 .drawer·.dw-*·.btn·.gbtn·.dlg 값) */
export const look = {
  button: pcOnly(ds.button.secondary),
  primary: pcOnly(ds.button.primary),
  danger: pcOnly(ds.button.danger),
  // 시안 .gbtn: 32px·좌우 8px·muted
  close: swap(pcOnly(ds.button.ghostSmall), 'text-ink-2', 'text-muted'),
  // 시안 .dw-b·.dw-f
  body: 'grid flex-1 content-start gap-4 overflow-y-auto px-5 pt-4 pb-5',
  foot: 'flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3',
  fieldError: ds.fieldError,
  focusRing: ds.focusRing,
  // 시안 .dscrim·.dlg(공지사항 지우기 창과 같은 모양, 폭 400)
  dialogScrim: `fixed inset-0 z-60 ${ds.tone.scrim}`,
  dialog: `fixed top-1/2 left-1/2 z-70 grid max-h-[calc(100vh-32px)] w-100 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 gap-3 overflow-y-auto p-6 text-body outline-none ${ds.layer}`,
  dialogTitle: 'text-subtitle font-semibold wrap-anywhere text-ink',
  dialogFoot: 'mt-2 flex flex-wrap justify-end gap-2',
} as const

/** 저장 실패 글(requirements.md '화면 글자' — 저장 실패 셋) */
export const SAVE_ERRORS: Readonly<Record<ScheduleErrorKind, string>> = {
  failed: '저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.',
  offline: '인터넷 연결이 끊겨 저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.',
  full: '일정이 너무 많아 더 넣지 못했어요. 지난 일정을 지운 뒤 다시 눌러 주세요.',
}
const PRIVACY = '전화번호·주민번호·메일 주소는 적을 수 없어요'
const REPEATING = '반복 일정이에요. [저장]을 누르면 이 일정만 바꿀지, 앞으로 모두 바꿀지 골라요.'
const NEED_TITLE = '제목을 적으면 저장할 수 있어요'
const TITLE_MAX = 50
const MEMO_MAX = 500
const MAX_EXTRA_DAYS = 30 // 끝 날짜 칸은 시작 + 30일까지
const REPEATS: readonly [ScheduleRepeat, string][] = [
  ['none', '안 함'],
  ['week', '매주'],
  ['month', '매달'],
]
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => hm(i * 30))

// 시안 .field·.lb·.hint·.inp·.pair·.ck·.pal·.pc·.info
const FIELD = 'grid min-w-0 content-start gap-1.5'
const LABEL = 'flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-small font-semibold text-ink'
const HINT = 'text-caption font-normal text-muted'
const INPUT_BASE =
  'w-full min-w-0 rounded-control border border-line-strong bg-surface px-2 text-body text-ink placeholder:text-muted focus-visible:border-accent focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-accent aria-invalid:border-negative disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-2'
const INPUT = `${INPUT_BASE} h-10`
const TEXTAREA = `${INPUT_BASE} block h-20 resize-y py-2 leading-5`
const PAIR = 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2'
const SEGMENT = pcOnly(ds.segment.group)
// 시안 .segg·.cbx·.pc는 잠겨도 흐려지지 않는다(커서만 바뀜) — ds 체크 상자의 막힘 흐림을 뺀다
const segmentButton = (pressed: boolean) => `${pcOnly(ds.segment.button)} ${pressed ? ds.segment.on : ds.segment.off} disabled:cursor-not-allowed`
const CHECKBOX = ds.checkbox
  .split(' ')
  .filter((c) => !c.endsWith(':opacity-40'))
  .join(' ')
const swatch = (pressed: boolean) =>
  `relative grid size-7 cursor-pointer place-items-center rounded-full border-2 border-surface p-0 ${ds.focusRing} disabled:cursor-not-allowed ${
    pressed ? 'ring-2 ring-ink' : 'ring-1 ring-line-strong'
  }`

/** 안내 한 줄 그림(시안 ICON.info, 14px) — icons.tsx 여섯 밖이라 이 칸에만 둔다 */
function InfoIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="mt-px shrink-0">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 7.2v4M8 4.8v.2" />
    </svg>
  )
}

type EventFormProps = {
  draft: Draft
  mode: 'add' | 'edit'
  /** 반복 일정 고치기(안내 한 줄) */
  repeating: boolean
  busy: boolean
  error: ScheduleErrorKind | null
  onChange(draft: Draft): void
  onSave(): void
  onCancel(): void
}

export function EventForm({ draft, mode, repeating, busy, error, onChange, onSave, onCancel }: EventFormProps) {
  const ids = useId()
  const titleRef = useRef<HTMLInputElement>(null)

  // 시간 글 칸: 자기 글과 오류를 쥔다. 칸 밖에서 그 시각(또는 하루 종일)이 바뀌면 그 칸 글을 새 시각으로, 오류는 지운다
  const [startText, setStartText] = useState(() => hm(draft.startMin))
  const [endText, setEndText] = useState(() => hm(draft.endMin))
  const [startError, setStartError] = useState<TimeProblem | null>(null)
  const [endError, setEndError] = useState<TimeProblem | null>(null)
  const [seen, setSeen] = useState({ start: draft.startMin, end: draft.endMin, allDay: draft.allDay })
  if (seen.start !== draft.startMin || seen.end !== draft.endMin || seen.allDay !== draft.allDay) {
    const allDayChanged = seen.allDay !== draft.allDay
    if (allDayChanged || seen.start !== draft.startMin) {
      setStartText(hm(draft.startMin))
      setStartError(null)
    }
    if (allDayChanged || seen.end !== draft.endMin) {
      setEndText(hm(draft.endMin))
      setEndError(null)
    }
    setSeen({ start: draft.startMin, end: draft.endMin, allDay: draft.allDay })
  }

  useEffect(() => {
    titleRef.current?.focus()
  }, [])

  const problems = draftProblems(draft)
  const multi = draft.endDay > draft.startDay
  const timeProblem = draft.allDay ? null : (startError ?? endError)
  const ready = !problems.title && !problems.time && timeProblem === null

  function readStart() {
    const read = parseTime(startText)
    if (typeof read !== 'number') {
      setStartError(read)
      return
    }
    setStartError(null)
    const next = setStart(draft, read)
    if (next.startMin !== draft.startMin || next.endMin !== draft.endMin) onChange(next)
    else setStartText(hm(next.startMin))
  }

  function readEnd() {
    const read = parseTime(endText)
    if (typeof read !== 'number') {
      setEndError(read)
      return
    }
    const next = setEnd(draft, read)
    if (next === 'order') {
      setEndError('order')
      return
    }
    setEndError(null)
    if (read !== draft.endMin) onChange(next)
    else setEndText(hm(read))
  }

  function save() {
    if (!ready || busy || problems.privacyTitle || problems.privacyMemo) return
    onSave()
  }

  const onEnter = (read: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') read()
  }

  return (
    <>
      <div className={look.body}>
        <div className={FIELD}>
          <label htmlFor={`${ids}-title`} className={LABEL}>
            제목
          </label>
          <input
            ref={titleRef}
            id={`${ids}-title`}
            className={INPUT}
            maxLength={TITLE_MAX}
            autoComplete="off"
            placeholder="예: 업체 미팅"
            value={draft.title}
            disabled={busy}
            aria-invalid={problems.privacyTitle ? true : undefined}
            aria-describedby={problems.privacyTitle ? `${ids}-title-error` : undefined}
            onChange={(event) => onChange({ ...draft, title: event.target.value })}
          />
          {problems.privacyTitle && (
            <p id={`${ids}-title-error`} className={ds.fieldError}>
              {PRIVACY}
            </p>
          )}
        </div>

        <div className={FIELD}>
          <span id={`${ids}-date`} className={LABEL}>
            날짜
          </span>
          <div role="group" aria-labelledby={`${ids}-date`} className={PAIR}>
            <input
              type="date"
              aria-label="시작 날짜"
              className={INPUT}
              value={draft.startDay}
              disabled={busy}
              onChange={(event) => {
                if (event.target.value) onChange(setDates(draft, { start: event.target.value }))
              }}
            />
            <span aria-hidden="true" className="text-muted">
              ~
            </span>
            <input
              type="date"
              aria-label="끝 날짜"
              className={INPUT}
              value={draft.endDay}
              min={draft.startDay}
              max={addDays(draft.startDay, MAX_EXTRA_DAYS)}
              disabled={busy}
              onChange={(event) => {
                if (event.target.value) onChange(setDates(draft, { end: event.target.value }))
              }}
            />
          </div>
          <span className={HINT}>{dateHint(draft)}</span>
        </div>

        <div className="grid gap-1">
          <label className="inline-flex cursor-pointer items-center gap-2 text-body font-medium text-ink">
            <span className={ds.checkboxWrap}>
              <input
                type="checkbox"
                className={CHECKBOX}
                checked={draft.allDay}
                disabled={multi || busy}
                onChange={(event) => onChange({ ...draft, allDay: event.target.checked })}
              />
              <TickIcon className={ds.checkboxMark} />
            </span>
            하루 종일
          </label>
          {multi && <span className={HINT}>여러 날 일정은 하루 종일로만 넣어요.</span>}
        </div>

        {!draft.allDay && (
          <div className={FIELD}>
            <span id={`${ids}-time`} className={LABEL}>
              시간
            </span>
            <div role="group" aria-labelledby={`${ids}-time`} className={PAIR}>
              <input
                aria-label="시작 시간"
                className={`${INPUT} tabular-nums`}
                inputMode="numeric"
                autoComplete="off"
                list={`${ids}-times`}
                value={startText}
                disabled={busy}
                aria-invalid={startError ? true : undefined}
                aria-describedby={`${ids}-time-help`}
                onChange={(event) => setStartText(event.target.value)}
                onBlur={readStart}
                onKeyDown={onEnter(readStart)}
              />
              <span aria-hidden="true" className="text-muted">
                ~
              </span>
              <input
                aria-label="끝 시간"
                className={`${INPUT} tabular-nums`}
                inputMode="numeric"
                autoComplete="off"
                list={`${ids}-times`}
                value={endText}
                disabled={busy}
                aria-invalid={endError ? true : undefined}
                aria-describedby={`${ids}-time-help`}
                onChange={(event) => setEndText(event.target.value)}
                onBlur={readEnd}
                onKeyDown={onEnter(readEnd)}
              />
            </div>
            <datalist id={`${ids}-times`}>
              {HALF_HOURS.map((time) => (
                <option key={time} value={time} />
              ))}
            </datalist>
            <span id={`${ids}-time-help`} className={timeProblem ? ds.fieldError : HINT}>
              {timeProblem ? timeError(timeProblem) : timeHint(draft)}
            </span>
          </div>
        )}

        <div className={FIELD}>
          <span id={`${ids}-repeat`} className={LABEL}>
            반복
          </span>
          <div>
            <div role="group" aria-labelledby={`${ids}-repeat`} className={SEGMENT}>
              {REPEATS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={draft.repeat === value}
                  className={segmentButton(draft.repeat === value)}
                  disabled={busy}
                  onClick={() => onChange({ ...draft, repeat: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <span className={HINT}>{repeatHint(draft)}</span>
        </div>

        <div className={FIELD}>
          <span id={`${ids}-color`} className={LABEL}>
            색
          </span>
          <div role="group" aria-labelledby={`${ids}-color`} className="flex flex-wrap items-center gap-2">
            {SCHEDULE_COLORS.map((color) => {
              const pressed = draft.color === color
              return (
                <button
                  key={color}
                  type="button"
                  aria-pressed={pressed}
                  aria-label={COLOR_NAMES[color]}
                  title={COLOR_NAMES[color]}
                  className={swatch(pressed)}
                  style={{ background: colorVars(color).borderLeftColor }}
                  disabled={busy}
                  onClick={() => onChange({ ...draft, color })}
                >
                  {pressed && <CheckIcon className="rounded-full bg-surface text-ink" />}
                </button>
              )
            })}
            <span className="ml-1 text-small text-ink-2">{COLOR_NAMES[draft.color]}</span>
          </div>
        </div>

        <div className={FIELD}>
          <label htmlFor={`${ids}-memo`} className={LABEL}>
            메모 <span className={HINT}>선택</span>
          </label>
          <textarea
            id={`${ids}-memo`}
            className={TEXTAREA}
            maxLength={MEMO_MAX}
            placeholder="예: 가져갈 서류, 미리 볼 것"
            value={draft.memo}
            disabled={busy}
            aria-invalid={problems.privacyMemo ? true : undefined}
            aria-describedby={problems.privacyMemo ? `${ids}-memo-error` : undefined}
            onChange={(event) => onChange({ ...draft, memo: event.target.value })}
          />
          {problems.privacyMemo && (
            <p id={`${ids}-memo-error`} className={ds.fieldError}>
              {PRIVACY}
            </p>
          )}
        </div>

        {mode === 'edit' && repeating && (
          <p className="flex items-start gap-1.5 text-caption text-muted">
            <InfoIcon />
            <span>{REPEATING}</span>
          </p>
        )}
      </div>

      <div className={look.foot}>
        {problems.title && !busy && <span className="min-w-35 flex-1 text-caption text-muted">{NEED_TITLE}</span>}
        {error && (
          <p role="alert" className={`${ds.fieldError} basis-full text-right`}>
            {SAVE_ERRORS[error]}
          </p>
        )}
        <button type="button" className={look.button} disabled={busy} onClick={onCancel}>
          취소
        </button>
        <button type="button" className={look.primary} disabled={!ready} aria-busy={busy || undefined} onClick={save}>
          {busy ? '저장하는 중…' : '저장'}
        </button>
      </div>
    </>
  )
}
