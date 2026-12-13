'use client'

import { useState } from 'react'
import { dateWithWeekday } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { dayText, logText, requestLines, TASK_STATUS_NAMES, timelineOf, VISIT_KIND_NAMES, VISIT_STATUS_NAMES, type TimelineItem } from '@/lib/consulting/timeline'
import type { Clinic, ConsultTask, Visit } from '@/types/consulting'
import { Empty, Panel, Segment } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { useConsulting } from '../provider'
import { TITLE_BUTTON } from './cells'
import { useConfirm } from './confirm'
import { FileRow } from './files'

// 의원 타임라인(spec consulting AC-13217.3): 방문 · 과제 바뀜 · 파일 · 보고서를 최근 먼저, 날마다 묶어서. 차례는 lib/consulting/timeline이 정한다

type Kind = 'all' | TimelineItem['kind']
const KINDS: { id: Kind; name: string }[] = [{ id: 'all', name: '전체' }, { id: 'visit', name: '방문' }, { id: 'task', name: '과제' }, { id: 'file', name: '파일' }, { id: 'report', name: '보고서' }]
const PAGE = 50

type Act = { onVisit: (visit: Visit) => void; onTask: (task: ConsultTask) => void }

export function TimelineView({ clinic, onVisit, onTask }: { clinic: Clinic } & Act) {
  const { notes, today } = useConsulting()
  const [kind, setKind] = useState<Kind>('all')
  const [many, setMany] = useState(PAGE)
  const { ask, confirm } = useConfirm()
  const all = timelineOf(notes, clinic.id)
  const items = all.filter((i) => kind === 'all' || i.kind === kind)
  const shown = items.slice(0, many)
  const days = [...new Set(shown.map((i) => i.day))]
  const thisYear = today.slice(0, 4)
  return (
    <Panel title="타임라인" desc="최근 일이 위에 있어요" action={<Segment label="무엇을" options={KINDS} value={kind} onPick={setKind} />}>
      {all.length === 0 ? (
        <Empty title="아직 쌓인 기록이 없어요" text="위의 [방문 적기]나 [과제 적기]로 남기면 여기에 날짜 차례로 쌓여요." />
      ) : items.length === 0 ? (
        <p className="text-small text-st-muted">고른 종류의 기록이 없어요.</p>
      ) : (
        <ul aria-label={`${clinic.name} 타임라인`} className="list-none divide-y divide-line">
          {days.map((day) => (
            <li key={day} className="flex gap-6 py-4">
              <h3 className="w-32 shrink-0 text-small font-semibold text-st-ink tabular-nums">{`${day.startsWith(thisYear) ? '' : `${day.slice(0, 4)}년 `}${dateWithWeekday(day)}`}</h3>
              <div className="grid min-w-0 flex-1 gap-3">
                {shown
                  .filter((i) => i.day === day)
                  .map((item) => (
                    <Line key={item.key} item={item} today={today} ask={ask} onVisit={onVisit} onTask={onTask} />
                  ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > shown.length ? (
        <button type="button" onClick={() => setMany((n) => n + PAGE)} className={`${ds.button.secondarySmall} mt-4`}>
          {`더 보기 (${items.length - shown.length}개 남음)`}
        </button>
      ) : null}
      {confirm}
    </Panel>
  )
}

function Line({ item, today, ask, onVisit, onTask }: { item: TimelineItem; today: string; ask: ReturnType<typeof useConfirm>['ask'] } & Act) {
  if (item.kind === 'file') return <FileRow file={item.file} ask={ask} lead={<span className={ds.chip.neutral}>파일</span>} />
  if (item.kind === 'report')
    return (
      <p className="flex flex-wrap items-center gap-2 text-small">
        <span className={ds.chip.neutral}>보고서</span>
        <GoLink href="/consulting/report" clinicId={item.report.clinicId} look="row">
          {item.report.title}
        </GoLink>
      </p>
    )
  if (item.kind === 'task') {
    const { task, log } = item
    return (
      <div className="min-w-0 text-small">
        <p className="flex flex-wrap items-center gap-2">
          <span className={ds.chip.warning}>과제</span>
          {task === null ? (
            <span className="text-st-muted">지워진 과제</span>
          ) : (
            <button type="button" onClick={() => onTask(task)} className={TITLE_BUTTON}>
              {task.title}
            </button>
          )}
          {log.kind === 'note' || task === null ? null : <span className="text-st-muted">{`지금 ${TASK_STATUS_NAMES[task.status]}`}</span>}
        </p>
        <p className="mt-1 whitespace-pre-line wrap-anywhere text-st-ink-2">{logText(log)}</p>
      </div>
    )
  }
  const { visit } = item
  const requests = requestLines(visit.requests)
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-2">
        <span className={ds.chip.accent}>{`${VISIT_KIND_NAMES[visit.kind]}${visit.status === 'done' ? '' : ` ${VISIT_STATUS_NAMES[visit.status]}`}`}</span>
        <button type="button" onClick={() => onVisit(visit)} className={`${TITLE_BUTTON} text-body`}>
          {visit.title}
        </button>
        {visit.attendee ? <span className="text-small text-st-muted">{visit.attendee}</span> : null}
        {visit.nextDay ? <span className="text-small text-st-muted">{`다음 방문 ${dayText(visit.nextDay, today)}`}</span> : null}
      </p>
      {visit.summary ? <p className="mt-1 line-clamp-4 whitespace-pre-line wrap-anywhere text-small text-st-ink-2">{visit.summary}</p> : null}
      {requests.length > 0 ? (
        <div className="mt-1 flex gap-2 text-small">
          <span className="shrink-0 text-st-muted">요청</span>
          <ul className="list-none min-w-0 text-st-ink-2">
            {requests.map((line, i) => (
              <li key={`${i}-${line}`}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
