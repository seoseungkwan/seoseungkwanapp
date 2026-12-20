'use client'

import { ds } from '@/components/ui/classes'
import type { TaskOutcome } from '@/lib/consulting/outcome'
import type { ConsultTask } from '@/types/consulting'
import { Empty, Panel } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { GoLink } from '../parts/GoLink'
import type { LongState } from '../provider'
import { useMore } from './bits'
import { OutcomeItem, type Act } from './OutcomeItem'

// 시행 전후를 볼 수 있는 과제 목록과, 무엇이 모자라 아직 견줄 수 없는 과제 목록(AC-13218.1)

type Names = ((id: string) => string) | null

export function ReadyPanel({ items, nameOf, stateOf, onVerdict, onSaving }: { items: readonly TaskOutcome[]; nameOf: Names; stateOf: (id: string) => LongState; onVerdict: Act; onSaving: Act }) {
  const { shown, more } = useMore(items, 8)
  return (
    <Panel title="시행 전후" desc="보통 시행 전 8주와 뒤 8주를 견줘요. 과제를 하는 동안 함께 달라진 숫자이고, 과제 하나로 달라졌다는 뜻은 아니에요">
      {items.length === 0 ? <Empty title="견줄 수 있는 과제가 아직 없어요" text="과제에 기준 지표와 시행일을 적고 열흘쯤 지나면 나와요." /> : null}
      {shown.map((item) => (
        <OutcomeItem key={item.task.id} item={item} clinic={nameOf?.(item.task.clinicId) ?? null} long={stateOf(item.task.clinicId)} onVerdict={onVerdict} onSaving={onSaving} />
      ))}
      {more}
    </Panel>
  )
}

export type MissingRow = { task: ConsultTask; why: string }
export function MissingPanel({ rows, nameOf, onVerdict }: { rows: readonly MissingRow[]; nameOf: Names; onVerdict: Act }) {
  const { shown, more } = useMore(rows, 10)
  if (rows.length === 0) return null
  return (
    <Panel title="아직 견줄 수 없는 과제" desc="무엇을 더 적으면 되는지 보고 채워 주세요">
      <ScreenTable
        caption="아직 견줄 수 없는 과제와 까닭"
        wrapText
        head={[...(nameOf ? ['의원'] : []), '과제', '까닭', { name: '하기', hidden: true }]}
        rows={shown.map(({ task, why }) => ({
          key: task.id,
          cells: [
            ...(nameOf ? [<span key="clinic" className="whitespace-nowrap">{nameOf(task.clinicId)}</span>] : []),
            task.title,
            <span key="why" className="text-small text-st-ink-2">{why}</span>,
            <span key="act" className="flex items-center justify-end gap-2 whitespace-nowrap">
              <GoLink href="/consulting/work" clinicId={task.clinicId} hand={{ task: task.id }} look="button">
                업무관리에서 넣기
              </GoLink>
              <button type="button" onClick={() => onVerdict(task)} className={ds.button.ghostSmall}>
                결과 정하기
              </button>
            </span>,
          ],
        }))}
      />
      {more}
    </Panel>
  )
}
