'use client'

import { useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { VERDICT_NAMES } from '@/lib/consulting/outcome'
import type { ConsultTask, TaskVerdict } from '@/types/consulting'
import { Segment } from '../parts/cards'
import { Dialog } from '../parts/Dialog'
import { AreaField, textProblem, useSave } from '../parts/fields'
import { useConsulting } from '../provider'
import { VERDICTS } from './bits'

// 과제 결과 정하기(AC-13218.5): 성공 · 일부 · 실패 · 모름 + 까닭. 나머지 칸은 그대로 두고 저장한다

type Choice = TaskVerdict | 'none'

export function VerdictDialog({ task, clinic, onClose }: { task: ConsultTask; clinic: string; onClose: () => void }) {
  const { today, save } = useConsulting()
  const { busy, save: run, error } = useSave()
  const [choice, setChoice] = useState<Choice | null>(task.verdict)
  const [note, setNote] = useState(task.verdictNote ?? '')
  const [shared, setShared] = useState(task.shared)
  const [finish, setFinish] = useState(false)
  const [tried, setTried] = useState(false)
  const canShare = choice === 'success' || choice === 'partial' // 벤치마킹은 잘된 일만 보여 준다

  const submit = async () => {
    setTried(true)
    if (choice === null || textProblem(note)) return
    const ended = finish && task.status !== 'done' ? ({ status: 'done', doneOn: today } as const) : {}
    const ok = await run(() => save.task({ ...task, ...ended, verdict: choice === 'none' ? null : choice, verdictNote: note.trim() || null, shared: canShare && shared }))
    if (ok) onClose()
  }
  return (
    <Dialog
      title={task.verdict === null ? '결과 정하기' : '결과 고치기'}
      onClose={onClose}
      busy={busy}
      width="md"
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
            취소
          </button>
          <button type="button" disabled={busy} aria-busy={busy || undefined} onClick={submit} className={ds.button.primary}>
            저장
          </button>
        </>
      }
    >
      <p className="text-body text-ink-2">
        {clinic} · {task.title}
      </p>
      <div className="grid justify-items-start gap-1.5">
        <Segment<Choice>
          label="결과"
          value={choice}
          onPick={setChoice}
          options={[...VERDICTS.map((id) => ({ id, name: VERDICT_NAMES[id] })), ...(task.verdict === null ? [] : [{ id: 'none' as const, name: '아직 안 정함' }])]}
        />
        {tried && choice === null ? (
          <p role="alert" className={ds.fieldError}>
            결과를 골라 주세요
          </p>
        ) : null}
      </div>
      <AreaField label="까닭" value={note} onChange={setNote} max={1000} disabled={busy} placeholder="왜 그렇게 보았는지, 다음에는 무엇을 다르게 할지" />
      {canShare ? (
        <Check checked={shared} onChange={setShared} disabled={busy} help="벤치마킹의 ‘다른 의원에서 잘된 일’에 나와요. 의원 · 원장님 이름은 지우고 제목 · 분류 · 지표만 보이고, 까닭 글은 보이지 않아요.">
          다른 의원에 이름 없이 보여 줄 사례
        </Check>
      ) : null}
      {task.status === 'done' ? null : (
        <Check checked={finish} onChange={setFinish} disabled={busy} help="끝낸 날은 오늘로 적어요.">
          다 된 과제로 바꾸기
        </Check>
      )}
      {error}
    </Dialog>
  )
}

function Check({ checked, onChange, disabled, help, children }: { checked: boolean; onChange: (on: boolean) => void; disabled: boolean; help: string; children: ReactNode }) {
  return (
    <div>
      <label className="flex cursor-pointer items-center gap-2 text-body text-ink">
        <span className={ds.checkboxWrap}>
          <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className={ds.checkbox} />
          <svg aria-hidden="true" className={ds.checkboxMark} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
        </span>
        {children}
      </label>
      <p className={`mt-1 ml-6 ${ds.help}`}>{help}</p>
    </div>
  )
}
