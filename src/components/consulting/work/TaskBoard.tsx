'use client'

import { useEffect, useRef, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { CATEGORY_NAMES, dayText, isLate, TASK_KIND_NAMES, TASK_STATUS_NAMES } from '@/lib/consulting/timeline'
import type { ConsultTask, TaskStatus } from '@/types/consulting'
import { useConsulting } from '../provider'
import { CellSelect, TITLE_BUTTON } from './cells'
import { TASK_STATUSES } from './drafts'

// 칸반(spec consulting AC-13217.2): 상태 칸 다섯. 카드를 끌어 옮기거나, 카드 아래 고르기로 바꾼다(키보드로도 됨)

const FINISHED_MAX = 20 // 끝냄 · 그만둠은 새것부터 이만큼만(쌓이면 끝없이 길어진다)

export function TaskBoard({ tasks, names, onOpen, onStatus }: { tasks: ConsultTask[]; /** 의원 이름(한 의원만 볼 때는 null) */ names: Map<string, string> | null; onOpen: (task: ConsultTask) => void; onStatus: (task: ConsultTask, status: TaskStatus) => void }) {
  const { today } = useConsulting()
  const [held, setHeld] = useState<string | null>(null) // 끌고 있는 카드
  const [over, setOver] = useState<TaskStatus | null>(null) // 지금 놓이는 칸
  const root = useRef<HTMLDivElement>(null)
  const moved = useRef<string | null>(null) // 고르기로 옮긴 카드: 다른 칸에 다시 그려지면 그 고르기에 초점을 돌려준다(키보드)
  useEffect(() => {
    if (moved.current === null) return
    root.current?.querySelector<HTMLElement>(`[data-task="${moved.current}"] select`)?.focus()
    moved.current = null
  })
  const end = () => {
    setHeld(null)
    setOver(null)
  }
  const pick = (task: ConsultTask, status: TaskStatus) => {
    moved.current = task.id
    onStatus(task, status)
  }
  return (
    <div ref={root} className="grid grid-cols-5 not-print:max-lg:grid-cols-3 not-print:max-md:grid-cols-1 items-stretch gap-3">
      {TASK_STATUSES.map(({ id: status, name }) => {
        const all = tasks.filter((t) => t.status === status)
        const shown = status === 'done' || status === 'dropped' ? all.slice(0, FINISHED_MAX) : all
        return (
          <section
            key={status}
            aria-label={`${name} ${all.length}개`}
            onDragOver={(e) => {
              if (held === null) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              setOver(status)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((now) => (now === status ? null : now))
            }}
            onDrop={(e) => {
              e.preventDefault()
              const task = tasks.find((t) => t.id === held)
              end()
              if (task) onStatus(task, status)
            }}
            className={`min-w-0 rounded-control p-2 ${over === status ? 'bg-accent-soft' : 'bg-st-canvas'}`}
          >
            <h3 className="flex items-baseline gap-2 px-1 text-small font-semibold text-st-ink">
              {name}
              <span className="font-normal text-st-muted tabular-nums">{all.length}</span>
            </h3>
            <ul className="list-none mt-2 grid min-h-24 content-start gap-2">
              {shown.map((task) => (
                <li
                  key={task.id}
                  data-task={task.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', task.title)
                    setHeld(task.id)
                  }}
                  onDragEnd={end}
                  className={`min-w-0 cursor-grab rounded-control border border-st-line bg-surface p-3 ${held === task.id ? 'opacity-40' : ''}`}
                >
                  <div className="flex flex-wrap items-center gap-1">
                    {isLate(task, today) ? <span className={ds.chip.negative}>늦음</span> : null}
                    {task.priority === 'high' ? <span className={ds.chip.warning}>중요도 높음</span> : null}
                    <span className={ds.chip.neutral}>{CATEGORY_NAMES[task.category]}</span>
                  </div>
                  <button type="button" onClick={() => onOpen(task)} className={`${TITLE_BUTTON} mt-1.5 text-body wrap-anywhere`}>
                    {task.title}
                  </button>
                  <p className="mt-1 flex flex-wrap gap-x-2 text-caption text-st-muted">
                    {[names?.get(task.clinicId), TASK_KIND_NAMES[task.kind], task.owner, task.due ? `${dayText(task.due, today)}까지` : null].filter(Boolean).map((text, i) => (
                      <span key={i}>{text}</span>
                    ))}
                  </p>
                  <CellSelect label={`${task.title} 상태`} value={task.status} options={TASK_STATUSES} onPick={(next) => pick(task, next)} className="mt-2 w-full" />
                </li>
              ))}
            </ul>
            {all.length > shown.length ? <p className="px-1 pt-2 text-caption text-st-muted">{`새로 ${TASK_STATUS_NAMES[status] === '끝냄' ? '끝낸' : '그만둔'} 것부터 ${FINISHED_MAX}개만 보여요. 나머지 ${all.length - shown.length}개는 표에서 볼 수 있어요`}</p> : null}
          </section>
        )
      })}
    </div>
  )
}
