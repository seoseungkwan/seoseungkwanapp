'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { dayText, requestLines, TASK_STATUS_NAMES, titleOf, VISIT_KIND_NAMES } from '@/lib/consulting/timeline'
import type { ConsultTask, VisitDraft } from '@/types/consulting'
import { SubTitle } from '../parts/cards'
import { Dialog } from '../parts/Dialog'
import { AreaField, DateField, SelectField, TextField, textProblem, useSave } from '../parts/fields'
import { useConsulting } from '../provider'
import { useConfirm } from './confirm'
import { newTask, VISIT_KINDS, VISIT_STATUSES } from './drafts'
import { Files, useUploads } from './files'
import { blank, CHECK_FIELDS, ClinicField, closedNote, dayProblem, FIRST_DAY, FormFooter, LAST_DAY } from './form'

// 방문 · 미팅 · 전화 · 온라인 기록 창(spec consulting AC-13217.1 · AC-13217.5). 새로 적기와 고치기가 같은 창이다.
// 저장은 기록 → 파일 차례. 기록만 되고 파일이 실패하면 번호를 쥐고 있어 다시 눌러도 기록이 둘이 되지 않는다

export function VisitDialog({ start, onClose }: { start: VisitDraft; onClose: () => void }) {
  const { inputs, notes, today, save: book } = useConsulting()
  const [draft, setDraft] = useState(start)
  const [chosen, setChosen] = useState(start.id !== undefined) // 상태를 직접 골랐거나 이미 적은 기록이면 날을 바꿔도 상태를 따라 바꾸지 않는다
  const [tried, setTried] = useState(false)
  const { busy: saving, save, error } = useSave()
  const uploads = useUploads()
  const { ask, asking, confirm } = useConfirm()
  const set = (patch: Partial<VisitDraft>) => setDraft((now) => ({ ...now, ...patch }))
  const busy = saving || uploads.busy
  const { id } = draft
  const input = inputs[draft.clinicId]

  const problems = {
    clinic: draft.clinicId === '' ? '의원을 골라 주세요' : null,
    day: draft.day === '' ? '날을 적어 주세요' : (dayProblem(draft.day) ?? (draft.status === 'done' && draft.day > today ? '아직 오지 않은 날이에요. 상태를 예정으로 바꾸거나 날을 고쳐 주세요' : null)),
    next: dayProblem(draft.nextDay) ?? (draft.nextDay !== null && draft.day !== '' && draft.nextDay <= draft.day ? '방문한 날보다 뒤의 날로 적어 주세요' : null),
  }
  const wrong = Object.values(problems).some((p) => p !== null) || [draft.title, draft.attendee, draft.summary, draft.requests].some((text) => textProblem(text ?? '') !== null)
  const shown = (problem: string | null) => (tried ? problem : null)

  const persist = async () => {
    const row = await book.visit({ ...draft, title: draft.title.trim() || VISIT_KIND_NAMES[draft.kind], attendee: blank(draft.attendee), summary: blank(draft.summary), requests: blank(draft.requests) })
    set({ id: row.id })
    return row
  }
  const submit = async () => {
    setTried(true)
    if (wrong) return
    const done = await save(async () => {
      const row = await persist()
      await uploads.send({ clinicId: row.clinicId, taskId: null, visitId: row.id })
    })
    if (done) onClose()
  }
  const toTask = (line: string) => {
    setTried(true)
    if (wrong) return
    void save(async () => {
      const row = await persist()
      const title = titleOf(line)
      await book.task(newTask({ clinicId: row.clinicId, visitId: row.id, kind: 'request', title, detail: title === line ? null : line }))
    })
  }
  const remove = () =>
    ask({
      title: '방문을 지울까요?',
      text: '적은 내용과 요청 사항이 사라지고 되돌릴 수 없어요. 붙인 파일과 여기서 만든 과제는 그 의원에 그대로 남아요.',
      run: () => book.deleteVisit(id!),
      after: onClose,
    })

  const lines = requestLines(draft.requests)
  const tasks = id === undefined ? [] : notes.tasks.filter((t) => t.visitId === id)
  const taskOf = (line: string) => tasks.find((t) => t.title === titleOf(line))
  const others = tasks.filter((t) => !lines.some((line) => t.title === titleOf(line)))

  return (
    <>
      <Dialog
        title={start.id === undefined ? '방문 적기' : '방문 기록'}
        width="xl"
        busy={busy || asking}
        onClose={onClose}
        footer={<FormFooter busy={busy} error={error} hint={tried && wrong ? CHECK_FIELDS : null} onClose={onClose} onSave={() => void submit()} remove={start.id === undefined ? undefined : { name: '방문 지우기', run: remove }} />}
      >
        <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 gap-y-4">
          <div className="grid min-w-0 content-start gap-4">
            <ClinicField value={draft.clinicId} onChange={(clinicId) => set({ clinicId })} fixed={id !== undefined} error={shown(problems.clinic)} />
            <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-4">
              <SelectField label="종류" value={draft.kind} onChange={(kind) => set({ kind })} options={VISIT_KINDS} />
              <SelectField
                label="상태"
                value={draft.status}
                onChange={(status) => {
                  setChosen(true)
                  set({ status })
                }}
                options={VISIT_STATUSES}
                help={draft.status === 'planned' && draft.day !== '' && draft.day <= today && id !== undefined ? '다녀왔으면 끝남으로 바꿔 주세요' : undefined}
              />
              <DateField
                label="날"
                value={draft.day || null}
                min={FIRST_DAY}
                max={LAST_DAY}
                onChange={(day) => set({ day: day ?? '', ...(chosen || day === null ? {} : { status: day > today ? 'planned' : 'done' }) })}
                help={closedNote(draft.day, input)}
                error={shown(problems.day)}
              />
              <DateField label="다음 방문 예정" hint="없으면 비워요" value={draft.nextDay} min={FIRST_DAY} max={LAST_DAY} onChange={(nextDay) => set({ nextDay })} help={closedNote(draft.nextDay, input)} error={shown(problems.next)} />
            </div>
            <TextField label="제목" hint={`비우면 ‘${VISIT_KIND_NAMES[draft.kind]}’`} value={draft.title} max={80} onChange={(title) => set({ title })} />
            <TextField label="만난 분" value={draft.attendee ?? ''} max={60} placeholder="원장님, 실장님" onChange={(attendee) => set({ attendee })} help="역할만 적어요. 환자 이름 · 연락처는 적지 않아요" />
            <AreaField label="내용" value={draft.summary ?? ''} max={4000} rows={6} onChange={(summary) => set({ summary })} />
          </div>
          <div className="grid min-w-0 content-start gap-4">
            <AreaField label="요청 사항" hint="한 줄에 하나씩" value={draft.requests ?? ''} max={2000} rows={4} onChange={(requests) => set({ requests })} />
            {lines.length > 0 ? (
              <section aria-label="과제로 만들 요청" className="grid gap-1">
                <p className={ds.help}>과제로 만들면 이 방문도 함께 저장돼요.</p>
                <ul className="list-none divide-y divide-line">
                  {lines.map((line, i) => {
                    const made = taskOf(line)
                    return (
                      <li key={`${i}-${line}`} className="flex min-h-10 items-center gap-3 py-1 text-small text-ink">
                        <span className="min-w-0 flex-1 wrap-anywhere">{line}</span>
                        {made ? (
                          <span className={ds.chip.accent}>{`과제 있음 · ${TASK_STATUS_NAMES[made.status]}`}</span>
                        ) : (
                          <button type="button" aria-label={`${line} 과제로 만들기`} aria-busy={busy || undefined} onClick={() => toTask(line)} className={ds.button.secondarySmall}>
                            과제로 만들기
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ) : null}
            {others.length > 0 ? <OtherTasks tasks={others} today={today} /> : null}
            {draft.state ? <MeetingNotes state={draft.state} /> : null}
            <Files owner={id === undefined ? null : { clinicId: draft.clinicId, taskId: null, visitId: id }} uploads={uploads} ask={ask} />
          </div>
        </div>
      </Dialog>
      {confirm}
    </>
  )
}

const OtherTasks = ({ tasks, today }: { tasks: ConsultTask[]; today: string }) => (
  <section className="grid gap-1 border-t border-line pt-4">
    <SubTitle>이 방문에서 나온 과제</SubTitle>
    <ul className="list-none grid gap-1 text-small text-ink-2">
      {tasks.map((t) => (
        <li key={t.id}>{`${t.title} · ${TASK_STATUS_NAMES[t.status]}${t.due ? ` · ${dayText(t.due, today)}까지` : ''}`}</li>
      ))}
    </ul>
  </section>
)

/** 미팅 모드에서 남긴 것(보기만) */
const MeetingNotes = ({ state: { issues, answers } }: { state: NonNullable<VisitDraft['state']> }) =>
  issues.length + answers.length === 0 ? null : (
    <section className="grid gap-2 border-t border-line pt-4 text-small text-ink-2">
      <SubTitle>미팅에서 다룬 것</SubTitle>
      {issues.length > 0 ? (
        <ul className="list-none grid gap-1">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : null}
      {answers.length > 0 ? (
        <dl className="grid gap-2">
          {answers.map(({ ask, answer }) => (
            <div key={ask}>
              <dt className="text-muted">{ask}</dt>
              <dd className="whitespace-pre-line text-ink">{answer || '답을 적지 않았어요'}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
