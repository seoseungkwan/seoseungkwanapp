'use client'

import { useEffect, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import type { Clinic, ConsultTask, TaskDraft, Visit, VisitDraft } from '@/types/consulting'
import { Segment } from '../parts/cards'
import { Loading, LoadState } from '../parts/LoadState'
import { ClinicPicker } from '../parts/pickers'
import { EMPTY_NOTES, useConsulting, type Handoff } from '../provider'
import { BriefView } from './BriefView'
import { CalendarView } from './CalendarView'
import { draftOf, newTask, newVisit, visitDraftOf } from './drafts'
import { InfoView } from './InfoView'
import { TaskDialog } from './TaskDialog'
import { TasksView } from './TasksView'
import { TimelineView } from './TimelineView'
import { useTaskEdits } from './useTaskEdits'
import { VisitDialog } from './VisitDialog'

// 업무관리(/consulting/work, spec consulting REQ-13217): 부장의 하루 업무 공책. 보기 다섯(달력 · 과제 · 타임라인 · 방문 전 한 장 · 의원 정보와 비용)과
// 어느 보기에서나 열리는 방문 · 과제 창. 다른 화면이 넘긴 과제 · 방문 · 새 과제 첫 값은 한 번 쓰고 비운다

type View = 'calendar' | 'tasks' | 'timeline' | 'brief' | 'info'
const VIEWS: { id: View; name: string }[] = [
  { id: 'calendar', name: '달력' },
  { id: 'tasks', name: '과제' },
  { id: 'timeline', name: '타임라인' },
  { id: 'brief', name: '방문 전 한 장' },
  { id: 'info', name: '의원 정보와 비용' },
]
type Scope = 'all' | 'one'
const SCOPES: { id: Scope; name: string }[] = [{ id: 'all', name: '전체 의원' }, { id: 'one', name: '의원 하나' }]

export function WorkScreen({ today }: { today: string }) {
  return (
    <LoadState>
      <Notebook today={today} />
    </LoadState>
  )
}

/** 적은 기록을 다 읽은 뒤에만 연다: 못 읽은 채로 열면 있는 정보 · 비용을 빈 칸으로 덮어쓸 수 있다 */
function Notebook({ today }: { today: string }) {
  const { notes, reading, picked } = useConsulting()
  if (picked === null) return null
  if (notes !== EMPTY_NOTES) return <Work today={today} picked={picked} />
  return reading.notes ? <Loading text="적어 둔 기록을 불러오는 중이에요" /> : <ErrorCard code="E-CONSULT-READ" />
}

type Sheet = { n: number } & ({ kind: 'visit'; draft: VisitDraft } | { kind: 'task'; draft: TaskDraft })

function Work({ today, picked }: { today: string; picked: Clinic }) {
  const { clinics, notes, pick, handoff, give } = useConsulting()
  const [view, setView] = useState<View>('calendar')
  const [scope, setScope] = useState<Scope>('all')
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const edits = useTaskEdits()

  const show = (next: { kind: 'visit'; draft: VisitDraft } | { kind: 'task'; draft: TaskDraft }) => setSheet((now) => ({ ...next, n: (now?.n ?? 0) + 1 }))
  const openVisit = (visit: Visit) => show({ kind: 'visit', draft: visitDraftOf(visit) })
  const openTask = (task: ConsultTask) => show({ kind: 'task', draft: draftOf(task) })

  // 넘겨받은 것은 그리는 동안 한 번만 열고, 다 쓴 것은 비운다
  const [seen, setSeen] = useState<Handoff | null>(null)
  if (handoff !== seen) {
    setSeen(handoff)
    if (handoff !== null) {
      const task = notes.tasks.find((t) => t.id === handoff.task)
      const visit = notes.visits.find((v) => v.id === handoff.visit)
      const row = handoff.draft ?? task ?? visit
      setNotice(row === undefined ? '넘어온 기록을 찾지 못했어요. 그 사이 지워졌을 수 있어요.' : null)
      if (row !== undefined) setScope(row.clinicId === picked.id ? 'one' : 'all')
      if (handoff.draft) show({ kind: 'task', draft: newTask(handoff.draft) })
      else if (task) openTask(task)
      else if (visit) openVisit(visit)
      if (handoff.draft || handoff.task) setView('tasks')
    }
  }
  useEffect(() => {
    if (handoff !== null) give(null)
  }, [handoff, give])

  const wide = view === 'calendar' || view === 'tasks' // 모든 의원을 함께 볼 수 있는 보기
  const clinicId = wide && scope === 'all' ? null : picked.id
  const forNew = clinicId ?? (clinics.length === 1 ? picked.id : '') // 전체를 보는 중이면 창에서 의원을 고른다
  const newVisitOn = (day: string, id = forNew) => show({ kind: 'visit', draft: newVisit({ day, clinicId: id }, today) })
  const addTask = (due: string | null = null) => show({ kind: 'task', draft: newTask({ clinicId: forNew, due }) })
  const go = (next: View) => {
    setNotice(null)
    setView(next)
  }
  const act = { onVisit: openVisit, onTask: openTask }
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 print:hidden">
        <Segment tabs label="보기" options={VIEWS} value={view} onPick={go} />
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => addTask()} className={ds.button.secondary}>
            과제 적기
          </button>
          <button type="button" onClick={() => newVisitOn(today)} className={ds.button.primary}>
            방문 적기
          </button>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3">
          {wide ? <Segment label="볼 의원" options={SCOPES} value={scope} onPick={setScope} /> : null}
          {clinicId !== null ? <ClinicPicker /> : null}
        </div>
      </div>
      {notice !== null ? (
        <p role="status" className="text-small text-st-ink">
          {notice}
        </p>
      ) : null}
      {view === 'calendar' ? (
        <CalendarView
          clinicId={clinicId}
          {...act}
          onNewVisit={newVisitOn}
          onNewTask={addTask}
          onBrief={(id) => {
            pick(id)
            go('brief')
          }}
        />
      ) : view === 'tasks' ? (
        <TasksView clinicId={clinicId} edits={edits} onOpen={openTask} onNew={() => addTask()} />
      ) : view === 'timeline' ? (
        <TimelineView key={picked.id} clinic={picked} {...act} />
      ) : view === 'brief' ? (
        <BriefView {...act} />
      ) : (
        <InfoView clinic={picked} />
      )}
      {sheet === null ? null : sheet.kind === 'visit' ? <VisitDialog key={sheet.n} start={sheet.draft} onClose={() => setSheet(null)} /> : <TaskDialog key={sheet.n} start={sheet.draft} onClose={() => setSheet(null)} />}
    </>
  )
}
