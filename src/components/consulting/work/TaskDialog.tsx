'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { addDays, monthRange } from '@/lib/analytics/dates'
import { fmtMetric, lastWholeMonth, METRICS, metricOf } from '@/lib/consulting/metrics'
import { dayText, koreaDay, logText, withStatus } from '@/lib/consulting/timeline'
import { METRIC_IDS, type ClinicInput, type MetricId, type TaskDraft, type TaskLog } from '@/types/consulting'
import { SubTitle } from '../parts/cards'
import { Dialog } from '../parts/Dialog'
import { AreaField, DateField, NumberField, SelectField, TextField, textProblem, useSave } from '../parts/fields'
import { useConsulting } from '../provider'
import { useConfirm } from './confirm'
import { CATEGORIES, PRIORITIES, TASK_KINDS, TASK_STATUSES } from './drafts'
import { Files, useUploads } from './files'
import { blank, CHECK_FIELDS, ClinicField, dayProblem, FIRST_DAY, FormFooter, LAST_DAY } from './form'

// 문제 · 요청 · 개선 과제 창(spec consulting AC-13217.2 · AC-13217.5). 새로 적기와 고치기가 같은 창이다.
// 저장은 과제 → 적던 메모 → 파일 차례. 성과 화면이 정한 결과(verdict)는 손대지 않고 그대로 실어 보낸다

const TARGET_MAX = 1_000_000_000_000
const METRIC_OPTIONS: { id: MetricId | 'none'; name: string }[] = [{ id: 'none', name: '정하지 않음' }, ...METRIC_IDS.map((id) => ({ id, name: METRICS[id].name }))]

/** 지금 값: 최근 4주, 달로만 세는 지표는 지난달 */
function metricNow(id: MetricId, input: ClinicInput | undefined, today: string): string {
  const { plain } = METRICS[id]
  if (input === undefined) return plain
  const weeks = metricOf(id, input, { from: addDays(today, -28), to: addDays(today, -1) })
  if (weeks.value !== null) return `최근 4주 ${fmtMetric(id, weeks.value)} · ${plain}`
  const month = metricOf(id, input, monthRange(lastWholeMonth(today)))
  return month.value !== null ? `지난달 ${fmtMetric(id, month.value)} · ${plain}` : plain
}

export function TaskDialog({ start, onClose }: { start: TaskDraft; onClose: () => void }) {
  const { inputs, notes, today, save: book } = useConsulting()
  const [draft, setDraft] = useState(start)
  const [memo, setMemo] = useState('')
  const [tried, setTried] = useState(false)
  const { busy: saving, save, error } = useSave()
  const uploads = useUploads()
  const { ask, asking, confirm } = useConfirm()
  const set = (patch: Partial<TaskDraft>) => setDraft((now) => ({ ...now, ...patch }))
  const busy = saving || uploads.busy
  const { id, metric } = draft

  const problems = {
    clinic: draft.clinicId === '' ? '의원을 골라 주세요' : null,
    title: draft.title.trim() === '' ? '제목을 적어 주세요' : null,
    due: dayProblem(draft.due),
    started: dayProblem(draft.startedOn),
    done: draft.status !== 'done' ? null : draft.doneOn === null ? '끝낸 날을 적어 주세요' : (dayProblem(draft.doneOn) ?? (draft.doneOn > today ? '아직 오지 않은 날이에요' : null)),
  }
  const wrong = Object.values(problems).some((p) => p !== null) || [draft.title, draft.detail, draft.owner, memo].some((text) => textProblem(text ?? '') !== null)
  const shown = (problem: string | null) => (tried ? problem : null)

  const addMemo = async (clinicId: string, taskId: string) => {
    const note = blank(memo)
    if (note === null || textProblem(note) !== null) return
    await book.taskNote({ clinicId, taskId, note })
    setMemo('')
  }
  const submit = async () => {
    setTried(true)
    if (wrong) return
    const done = await save(async () => {
      const row = await book.task({ ...draft, title: draft.title.trim(), detail: blank(draft.detail), owner: blank(draft.owner) })
      set({ id: row.id })
      await addMemo(row.clinicId, row.id)
      await uploads.send({ clinicId: row.clinicId, taskId: row.id, visitId: null })
    })
    if (done) onClose()
  }
  const remove = () =>
    ask({
      title: '과제를 지울까요?',
      text: '바뀜 기록과 적어 둔 절감액도 함께 사라지고 되돌릴 수 없어요. 안 하기로 한 과제라면 지우지 말고 상태를 ‘그만둠’으로 바꾸면 기록이 남아요.',
      run: () => book.deleteTask(id!),
      after: onClose,
    })

  return (
    <>
      <Dialog
        title={start.id === undefined ? '과제 적기' : '과제'}
        width="xl"
        busy={busy || asking}
        onClose={onClose}
        footer={<FormFooter busy={busy} error={error} hint={tried && wrong ? CHECK_FIELDS : null} onClose={onClose} onSave={() => void submit()} remove={start.id === undefined ? undefined : { name: '과제 지우기', run: remove }} />}
      >
        <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 gap-y-4">
          <div className="grid min-w-0 content-start gap-4">
            <ClinicField value={draft.clinicId} onChange={(clinicId) => set({ clinicId })} fixed={id !== undefined || draft.visitId !== null} error={shown(problems.clinic)} />
            <TextField label="제목" value={draft.title} max={80} onChange={(title) => set({ title })} error={shown(problems.title)} />
            <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-4">
              <SelectField label="종류" value={draft.kind} onChange={(kind) => set({ kind })} options={TASK_KINDS} />
              <SelectField label="분류" value={draft.category} onChange={(category) => set({ category })} options={CATEGORIES} />
              <SelectField label="상태" value={draft.status} onChange={(status) => setDraft((now) => ({ ...now, ...withStatus(now, status, today) }))} options={TASK_STATUSES} />
              <SelectField label="중요도" value={draft.priority} onChange={(priority) => set({ priority })} options={PRIORITIES} />
              <DateField label="기한" hint="없으면 비워요" value={draft.due} min={FIRST_DAY} max={LAST_DAY} onChange={(due) => set({ due })} error={shown(problems.due)} />
              {draft.status === 'done' ? <DateField label="끝낸 날" value={draft.doneOn} min={FIRST_DAY} max={today} onChange={(doneOn) => set({ doneOn })} error={shown(problems.done)} /> : null}
              <TextField label="담당" hint="이름이나 직책" value={draft.owner ?? ''} max={30} onChange={(owner) => set({ owner })} />
            </div>
            <AreaField label="내용" value={draft.detail ?? ''} max={2000} rows={5} onChange={(detail) => set({ detail })} />
          </div>
          <div className="grid min-w-0 content-start gap-4">
            <SelectField
              label="기준 지표"
              hint="이 숫자로 효과를 봐요"
              value={metric ?? 'none'}
              onChange={(next) => set({ metric: next === 'none' ? null : next, target: null })}
              options={METRIC_OPTIONS}
              help={metric === null ? '고르면 성과 화면에서 시행일 앞뒤 숫자를 견줘요' : metricNow(metric, inputs[draft.clinicId], today)}
            />
            <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-4">
              <NumberField
                key={metric ?? 'none'}
                label="목표"
                hint="없으면 비워요"
                value={draft.target}
                max={TARGET_MAX}
                unit={metric === null ? undefined : METRICS[metric].unit}
                decimal={metric !== null && METRICS[metric].unit !== '원'}
                disabled={metric === null}
                onChange={(target) => set({ target })}
              />
              <DateField label="시행일" hint="바꾸기 시작한 날" value={draft.startedOn} min={FIRST_DAY} max={LAST_DAY} onChange={(startedOn) => set({ startedOn })} error={shown(problems.started)} />
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-small text-ink">
              <span className={`${ds.checkboxWrap} mt-0.5`}>
                <input type="checkbox" checked={draft.shared} onChange={(e) => set({ shared: e.target.checked })} className={ds.checkbox} />
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={ds.checkboxMark}>
                  <path d="m4 8.5 2.5 2.5 5.5-6" />
                </svg>
              </span>
              다른 의원에 의원 이름 없이 사례로 보여 줘요
            </label>
            <Files owner={id === undefined ? null : { clinicId: draft.clinicId, taskId: id, visitId: null }} uploads={uploads} ask={ask} />
            <TaskLogs logs={notes.logs.filter((log) => log.taskId === id)} memo={memo} setMemo={setMemo} onAdd={id === undefined ? null : () => void save(() => addMemo(draft.clinicId, id))} busy={busy} today={today} />
          </div>
        </div>
      </Dialog>
      {confirm}
    </>
  )
}

/** 바뀜 기록(최근 먼저)과 메모 더하기. onAdd가 null이면 아직 저장 안 한 과제 */
function TaskLogs({ logs, memo, setMemo, onAdd, busy, today }: { logs: TaskLog[]; memo: string; setMemo: (memo: string) => void; onAdd: (() => void) | null; busy: boolean; today: string }) {
  const sorted = [...logs].sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)
  return (
    <section className="grid min-w-0 gap-2 border-t border-line pt-4">
      <SubTitle>바뀜 기록</SubTitle>
      <AreaField label="메모 더하기" hint="진행한 일 · 들은 말" value={memo} max={1000} rows={2} onChange={setMemo} help={onAdd === null ? '저장할 때 함께 남아요' : undefined} />
      {onAdd === null ? null : (
        <button type="button" disabled={blank(memo) === null} aria-busy={busy || undefined} onClick={onAdd} className={`${ds.button.secondarySmall} justify-self-start`}>
          메모 남기기
        </button>
      )}
      {sorted.length > 0 ? (
        <ul aria-label="바뀜 기록" className="list-none divide-y divide-line text-small">
          {sorted.map((log) => (
            <li key={log.id} className="flex gap-3 py-1.5">
              <span className="w-20 shrink-0 text-muted tabular-nums">{dayText(koreaDay(log.at), today)}</span>
              <span className={`min-w-0 flex-1 whitespace-pre-line wrap-anywhere ${log.kind === 'note' ? 'text-ink' : 'text-ink-2'}`}>{logText(log)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
