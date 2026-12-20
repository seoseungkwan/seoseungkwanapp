'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { keepTabInside, useEscape } from '@/components/library/dialogBits'
import { ds } from '@/components/ui/classes'
import { canSave, deletePlan, draftProblems, savePlan, type RunPlan } from '@/lib/schedule/draft'
import type { ScheduleErrorKind } from '@/lib/storage/schedule'
import type { ChangeScope, Draft, Occurrence } from '@/types/schedule'
import { DeleteDialog } from './DeleteDialog'
import { EventDetail } from './EventDetail'
import { EventForm, look } from './EventForm'
import { CloseIcon } from './icons'
import { RepeatDialog } from './RepeatDialog'

// 오른쪽 칸 틀 + 확인 창 (spec schedule REQ-10109·REQ-10110, design.md 6절 EventDrawer, 승인 시안 ?s=add·detail·edit·repeat·repeat-del·delete·saving·failed).
// 틀: 폭 460px, role="dialog" aria-modal, 뒤 흐림, 머리 '일정 추가'|'일정 고치기'|'일정' + [닫기], Tab은 칸 안에서만, 닫히면 연 곳으로 초점.
// [취소]·[닫기]·뒤 흐림·Esc는 닫기(onClose) — 저장하는 중에는 닫히지 않고, 확인 창이 떠 있으면 Esc는 확인 창만 닫는다.
// 저장·지우기는 하지 않는다: savePlan·deletePlan으로 계획을 세워 onRun(plan)으로 넘긴다(저장은 화면 ScheduleScreen, TASK-6).
// 반복 일정이라 계획이 ask면 RepeatDialog, 반복 아닌 지우기는 DeleteDialog. onRun이 'ok'면 확인 창을 닫고 onClose를 부른다(다시 읽기·짧은 알림 plan.notice는 화면 몫).
// 실패면 칸·창은 그대로 두고 그 종류의 빨간 글(창이 떠 있으면 창 단추 위, 아니면 칸 아래 줄). 'blocked'·던짐은 failed 글

/** 칸이 여는 것: 추가·고치기(draft, 고치기는 그 회차) · 일정 보기 */
export type EventDrawerState = { kind: 'add' | 'edit'; draft: Draft; occ?: Occurrence } | { kind: 'detail'; occ: Occurrence }
/** onRun 답: 되면 'ok', 아니면 저장 함수 오류 종류 또는 개인정보 모양('blocked') */
export type RunResult = 'ok' | ScheduleErrorKind | 'blocked'

type Dialog = { kind: 'repeat'; act: 'edit' | 'delete' } | { kind: 'delete' }

type EventDrawerProps = {
  state: EventDrawerState
  onDraftChange(draft: Draft): void
  onEdit(occ: Occurrence): void
  onClose(): void
  onRun(plan: RunPlan): Promise<RunResult>
}

const TITLES = { add: '일정 추가', edit: '일정 고치기', detail: '일정' } as const

export function EventDrawer({ state, onDraftChange, onEdit, onClose, onRun }: EventDrawerProps) {
  const titleId = useId()
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ScheduleErrorKind | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)

  // 보는 것이 바뀌면(보기 → 고치기, 다른 회차) 확인 창·실패 글을 지운다
  const view = `${state.kind}:${state.occ?.key ?? ''}`
  const [seenView, setSeenView] = useState(view)
  if (seenView !== view) {
    setSeenView(view)
    setDialog(null)
    setError(null)
  }

  // 연 곳: 처음 그릴 때(자식 EventForm 제목 칸·EventDetail [고치기]의 초점 effect보다 먼저) 초점이 있던 요소.
  // dialogBits useReturnFocus는 effect에서 잡아 자식이 옮긴 칸 안 요소를 연 곳으로 기억한다 — 여기서는 그리기 때 잡는다.
  // 칸이 빠질 때(닫기·저장 됨) 그 요소가 아직 붙어 있으면 초점을 돌린다(보기 → 고치기로 바뀌어도 처음 연 곳 그대로)
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement))
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    },
    [opener],
  )
  const close = () => {
    if (!sending.current) onClose()
  }
  useEscape(close, busy || dialog !== null)

  async function run(plan: RunPlan) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    let result: RunResult
    try {
      result = await onRun(plan)
    } catch {
      result = 'failed'
    }
    sending.current = false
    setBusy(false)
    if (result === 'ok') {
      setDialog(null)
      onClose()
    } else {
      setError(result === 'blocked' ? 'failed' : result)
    }
  }

  function save() {
    if (state.kind === 'detail' || sending.current || !canSave(draftProblems(state.draft))) return
    const plan = savePlan(state.occ ?? null, state.draft)
    if (plan.kind === 'ask') openDialog({ kind: 'repeat', act: 'edit' })
    else void run(plan)
  }

  function remove() {
    if (state.kind !== 'detail' || sending.current) return
    openDialog(deletePlan(state.occ).kind === 'ask' ? { kind: 'repeat', act: 'delete' } : { kind: 'delete' })
  }

  function openDialog(next: Dialog) {
    setError(null)
    setDialog(next)
  }

  function closeDialog() {
    if (sending.current) return
    setError(null)
    setDialog(null)
  }

  function confirmRepeat(scope: ChangeScope) {
    if (state.kind === 'add' || !state.occ) return
    const plan = state.kind === 'edit' ? savePlan(state.occ, state.draft, scope) : deletePlan(state.occ, scope)
    if (plan.kind !== 'ask') void run(plan)
  }

  function confirmDelete() {
    if (state.kind !== 'detail') return
    const plan = deletePlan(state.occ)
    if (plan.kind !== 'ask') void run(plan)
  }

  const occ = state.occ
  return (
    <>
      <div data-scrim="drawer" aria-hidden="true" onClick={close} className={`fixed inset-0 z-40 ${ds.tone.scrimSoft}`} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className="fixed top-0 right-0 bottom-0 z-50 flex w-115 max-w-full flex-col border-l border-line-strong bg-surface text-body shadow-float outline-none"
      >
        <div className="flex items-center justify-between gap-2 border-b border-line py-2 pr-3 pl-5">
          <h2 id={titleId} className="text-lead font-semibold text-ink">
            {TITLES[state.kind]}
          </h2>
          <button type="button" aria-label="닫기" className={look.close} onClick={close}>
            <CloseIcon />
          </button>
        </div>
        {state.kind === 'detail' ? (
          <EventDetail key={view} occ={state.occ} onEdit={() => onEdit(state.occ)} onDelete={remove} />
        ) : (
          <EventForm
            key={view}
            draft={state.draft}
            mode={state.kind}
            repeating={state.kind === 'edit' && state.occ !== undefined && state.occ.event.repeat !== 'none'}
            busy={busy}
            error={dialog === null ? error : null}
            onChange={onDraftChange}
            onSave={save}
            onCancel={close}
          />
        )}
      </aside>
      {dialog?.kind === 'repeat' && occ && (
        <RepeatDialog occ={occ} act={dialog.act} busy={busy} error={error} onConfirm={confirmRepeat} onCancel={closeDialog} />
      )}
      {dialog?.kind === 'delete' && occ && <DeleteDialog occ={occ} busy={busy} error={error} onConfirm={confirmDelete} onCancel={closeDialog} />}
    </>
  )
}
