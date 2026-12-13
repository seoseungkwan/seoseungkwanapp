'use client'

import { useState } from 'react'
import { yearMonth } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { wonShort } from '@/lib/consulting/metrics'
import type { ConsultTask, Saving } from '@/types/consulting'
import { Dialog } from '../parts/Dialog'
import { NumberField, SelectField, TextField, textProblem, useSave } from '../parts/fields'
import { useConsulting } from '../provider'

// 달마다 실제 절감액 적기 · 고치기 · 지우기(AC-13218.4). 과제와 달이 한 줄의 열쇠라, 고칠 때는 금액과 메모만 바꾼다

const LIMIT = 10_000_000_000 // DB가 받는 금액(원)
const BACK_MONTHS = 24

type Props = {
  tasks: readonly ConsultTask[]
  /** 이 과제에 새로 적기. null이면 과제부터 고른다 */
  task: ConsultTask | null
  /** 적어 둔 줄 고치기 */
  saving: Saving | null
  nameOf: (id: string) => string
  onClose: () => void
}

export function SavingDialog({ tasks, task, saving, nameOf, onClose }: Props) {
  const { today, notes, save } = useConsulting()
  const writing = useSave()
  const deleting = useSave('E-CONSULT-DELETE')
  const [taskId, setTaskId] = useState(saving?.taskId ?? task?.id ?? tasks[0]?.id ?? '')
  const [month, setMonth] = useState(saving?.month ?? addMonths(monthOf(today), -1))
  const [amount, setAmount] = useState<number | null>(saving?.amount ?? null)
  const [note, setNote] = useState(saving?.note ?? '')
  const [tried, setTried] = useState(false)
  const [asking, setAsking] = useState(false)
  const busy = writing.busy || deleting.busy
  const target = notes.tasks.find((t) => t.id === taskId) ?? null
  const already = saving === null ? notes.savings.find((s) => s.taskId === taskId && s.month === month) : undefined
  const labelOf = (t: ConsultTask) => `${nameOf(t.clinicId)} · ${t.title}`

  const submit = async () => {
    setTried(true)
    if (amount === null || target === null || textProblem(note)) return
    const ok = await writing.save(() => save.saving({ taskId, clinicId: target.clinicId, month, amount, note: note.trim() || null }))
    if (ok) onClose()
  }
  const remove = async () => {
    if (await deleting.save(() => save.deleteSaving(taskId, month))) onClose()
  }
  return (
    <Dialog
      title={saving ? '절감액 고치기' : '절감액 적기'}
      onClose={onClose}
      busy={busy}
      width="md"
      footer={
        asking ? (
          <>
            <p className="mr-auto text-small text-ink-2">지우면 되돌릴 수 없어요</p>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} className={ds.button.secondary}>
              그만두기
            </button>
            <button type="button" disabled={busy} aria-busy={busy || undefined} onClick={remove} className={ds.button.danger}>
              이 달 절감액 지우기
            </button>
          </>
        ) : (
          <>
            {saving ? (
              <button type="button" disabled={busy} onClick={() => setAsking(true)} className={`mr-auto ${ds.button.danger}`}>
                지우기
              </button>
            ) : null}
            <button type="button" disabled={busy} onClick={onClose} className={ds.button.secondary}>
              취소
            </button>
            <button type="button" disabled={busy} aria-busy={busy || undefined} onClick={submit} className={ds.button.primary}>
              저장
            </button>
          </>
        )
      }
    >
      {task === null && saving === null ? (
        <SelectField label="과제" value={taskId} onChange={setTaskId} disabled={busy} options={tasks.map((t) => ({ id: t.id, name: labelOf(t) }))} />
      ) : (
        <p className="text-body text-ink-2">{target ? labelOf(target) : ''}</p>
      )}
      {saving ? (
        <p className="text-body font-semibold text-ink">{yearMonth(month)}</p>
      ) : (
        <SelectField
          label="달"
          value={month}
          onChange={setMonth}
          disabled={busy}
          help={already ? `이 달에 적어 둔 ${wonShort(already.amount)}이 있어요. 저장하면 새 금액으로 바뀌어요` : undefined}
          options={Array.from({ length: BACK_MONTHS }, (_, i) => addMonths(monthOf(today), -i)).map((m) => ({ id: m, name: yearMonth(m) }))}
        />
      )}
      <NumberField
        label="실제로 아낀 금액"
        value={amount}
        onChange={setAmount}
        min={-LIMIT}
        max={LIMIT}
        unit="원"
        disabled={busy}
        error={tried && amount === null ? '금액을 적어 주세요' : null}
        help="명세서나 장부로 확인한 금액만 적어 주세요. 오히려 더 나갔으면 앞에 -를 붙여요"
      />
      <TextField label="메모" value={note} onChange={setNote} max={200} disabled={busy} placeholder="무엇으로 확인했는지" />
      {writing.error}
      {deleting.error}
    </Dialog>
  )
}
