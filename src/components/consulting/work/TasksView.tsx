'use client'

import { useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { byUrgency, CATEGORY_NAMES, isLate, isOpenTask, TASK_KIND_NAMES, TASK_STATUS_NAMES, withStatus } from '@/lib/consulting/timeline'
import type { ConsultTask, TaskCategory, TaskStatus } from '@/types/consulting'
import { Empty, Panel, Segment } from '../parts/cards'
import { ScreenTable, type Head } from '../parts/DataTable'
import { useConsulting } from '../provider'
import { CATEGORIES, PRIORITIES, TASK_STATUSES } from './drafts'
import { CellDate, CellSelect, CellText, TITLE_BUTTON } from './cells'
import { TaskBoard } from './TaskBoard'
import type { useTaskEdits } from './useTaskEdits'

// 과제 표와 칸반(spec consulting AC-13217.2): 거르기 · 그 자리에서 바꾸기. 의원 거르기는 화면 위의 '볼 의원'이 맡는다

type Look = 'table' | 'board'
const LOOKS: { id: Look; name: string }[] = [{ id: 'table', name: '표' }, { id: 'board', name: '칸반' }]
type StatusFilter = 'left' | 'all' | TaskStatus
const STATUS_FILTERS: { id: StatusFilter; name: string }[] = [{ id: 'left', name: '안 끝난 것' }, { id: 'all', name: '모두' }, ...TASK_STATUSES]
type CategoryFilter = 'all' | TaskCategory
const CATEGORY_FILTERS: { id: CategoryFilter; name: string }[] = [{ id: 'all', name: '모두' }, ...CATEGORIES]

/** 안 끝난 것 먼저(늦은 것 → 급한 차례), 끝난 것은 새로 끝낸(그만둔) 것 먼저 */
const inOrder = (today: string) => (a: ConsultTask, b: ConsultTask) =>
  Number(isOpenTask(b)) - Number(isOpenTask(a)) || Number(isLate(b, today)) - Number(isLate(a, today)) || (isOpenTask(a) ? byUrgency(a, b) : (b.doneOn ?? b.updatedAt).localeCompare(a.doneOn ?? a.updatedAt))

/** edits는 화면(WorkScreen)이 쥔다: 보기를 바꿔도 아직 저장 못 한 값이 사라지지 않게 */
export function TasksView({ clinicId, edits, onOpen, onNew }: { clinicId: string | null; edits: ReturnType<typeof useTaskEdits>; onOpen: (task: ConsultTask) => void; onNew: () => void }) {
  const { clinics, today } = useConsulting()
  const { tasks, edit, saving, failed, again, undo } = edits
  const [said, setSaid] = useState<string | null>(null)
  const [look, setLook] = useState<Look>('table')
  const [status, setStatus] = useState<StatusFilter>('left')
  const [category, setCategory] = useState<CategoryFilter>('all')
  const [late, setLate] = useState(false)
  const names = new Map(clinics.map((c) => [c.id, c.name]))
  const mine = tasks.filter((t) => clinicId === null || t.clinicId === clinicId)
  const shown = mine
    .filter((t) => (category === 'all' || t.category === category) && (!late || isLate(t, today)))
    .filter((t) => look === 'board' || status === 'all' || (status === 'left' ? isOpenTask(t) : t.status === status))
    .sort(inOrder(today))
  const toStatus = (task: ConsultTask, next: TaskStatus) => {
    if (next === task.status) return
    edit(task.id, withStatus(task, next, today))
    setSaid(`저장했어요: ‘${task.title}’ → ${TASK_STATUS_NAMES[next]}`)
  }
  const head: Head[] = ['과제', ...(clinicId === null ? ['의원'] : []), '분류', '중요도', '담당', '기한', '상태']
  const rows = shown.map((t) => ({
    key: t.id,
    cells: [
      <span key="title" className="flex max-w-100 items-center gap-2">
        <button type="button" title={t.title} onClick={() => onOpen(t)} className={`${TITLE_BUTTON} truncate`}>
          {t.title}
        </button>
        {isLate(t, today) ? <span className={ds.chip.negative}>늦음</span> : null}
      </span>,
      ...(clinicId === null ? [names.get(t.clinicId) ?? '–'] : []),
      `${TASK_KIND_NAMES[t.kind]} · ${CATEGORY_NAMES[t.category]}`,
      <CellSelect key="priority" label={`${t.title} 중요도`} value={t.priority} options={PRIORITIES} onPick={(priority) => edit(t.id, { priority })} />,
      <CellText key="owner" label={`${t.title} 담당`} value={t.owner} max={30} onSave={(owner) => edit(t.id, { owner })} />,
      <CellDate key="due" label={`${t.title} 기한`} value={t.due} onSave={(due) => edit(t.id, { due })} />,
      <CellSelect key="status" label={`${t.title} 상태`} value={t.status} options={TASK_STATUSES} onPick={(next) => toStatus(t, next)} />,
    ],
  }))
  const titles = failed === null ? '' : tasks.filter((t) => failed.ids.includes(t.id)).map((t) => `‘${t.title}’`).join(' · ')
  return (
    <Panel title="과제" desc={`${shown.length}개`} action={<Segment label="과제 모양" options={LOOKS} value={look} onPick={setLook} />}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-st-ink-2">
        {look === 'table' ? <Filter label="상태" value={status} options={STATUS_FILTERS} onPick={setStatus} /> : null}
        <Filter label="분류" value={category} options={CATEGORY_FILTERS} onPick={setCategory} />
        <label className="flex cursor-pointer items-center gap-2">
          <span className={ds.checkboxWrap}>
            <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} className={ds.checkbox} />
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={ds.checkboxMark}>
              <path d="m4 8.5 2.5 2.5 5.5-6" />
            </svg>
          </span>
          늦은 것만
        </label>
        <span role="status" className="text-st-muted">
          {failed !== null ? '' : saving ? '저장하는 중이에요' : (said ?? '')}
        </span>
      </div>
      {failed !== null ? (
        <div className="mt-3 grid gap-2">
          <p className="text-small text-st-ink">{`${titles} 바꾼 값이 아직 저장되지 않았어요. 화면에는 바꾼 값이 그대로 있어요.`}</p>
          <ErrorCard code={failed.code} />
          <div className="flex gap-2">
            <button type="button" onClick={again} className={ds.button.secondarySmall}>
              다시 저장
            </button>
            <button type="button" onClick={undo} className={ds.button.ghostSmall}>
              되돌리기
            </button>
          </div>
        </div>
      ) : null}
      <div className="mt-3">
        {mine.length === 0 ? (
          <Empty
            title="아직 적은 과제가 없어요"
            text="원장님이 부탁하신 일이나 고치기로 한 것을 적어 두면 기한과 효과를 여기서 챙길 수 있어요."
            action={
              <button type="button" onClick={onNew} className={ds.button.secondary}>
                첫 과제 적기
              </button>
            }
          />
        ) : look === 'table' ? (
          <ScreenTable caption="과제 표" head={head} rows={rows} empty="고른 조건에 맞는 과제가 없어요" />
        ) : (
          <TaskBoard tasks={shown} names={clinicId === null ? names : null} onOpen={onOpen} onStatus={toStatus} />
        )}
      </div>
    </Panel>
  )
}

function Filter<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: readonly { id: T; name: string }[]; onPick: (value: T) => void }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true">{label}</span>
      <CellSelect label={`${label}로 거르기`} value={value} options={options} onPick={onPick} />
    </span>
  )
}
