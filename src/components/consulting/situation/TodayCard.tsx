'use client'

import { useMemo } from 'react'
import { ds } from '@/components/ui/classes'
import { isLateTask, isOpenTask, todayList, type SituationInput, type TodayKind } from '@/lib/consulting/situation'
import { Empty, Panel } from '../parts/cards'
import { GoLink } from '../parts/GoLink'

// 오늘 할 일과 못 끝낸 과제(AC-13210.4). 누르면 그 의원을 고르고 업무관리의 그 줄로 간다

const MOST = 8
const CHIP: Record<TodayKind, { name: string; look: string }> = {
  visitToday: { name: '오늘 방문', look: ds.chip.accent },
  late: { name: '늦음', look: ds.chip.negative },
  due: { name: '오늘까지', look: ds.chip.warning },
  visitSoon: { name: '방문 예정', look: ds.chip.neutral },
  away: { name: '방문할 때', look: ds.chip.neutral },
}

export function TodayCard({ data, noted, why }: { data: SituationInput; noted: boolean; why: string }) {
  const list = useMemo(() => todayList(data), [data])
  const ids = useMemo(() => new Set(list.map((l) => l.id)), [list])
  const rest = useMemo(() => data.tasks.filter((t) => isOpenTask(t) && !isLateTask(t, data.today) && !ids.has(`task-${t.id}`)), [data, ids])
  const nameOf = (id: string) => data.clinics.find((c) => c.id === id)?.name ?? ''
  return (
    <Panel
      title="오늘 할 일"
      action={
        <GoLink href="/consulting/work" hand={undefined}>
          업무관리
        </GoLink>
      }
    >
      {!noted ? (
        <p className="text-body text-st-ink-2">{why}</p>
      ) : (
        <>
          {list.length === 0 ? <Empty title="오늘 할 일이 없어요" text="업무관리에서 방문 예정이나 과제 기한을 적으면 여기에 나와요." /> : null}
          <ul className="list-none">
            {list.slice(0, MOST).map((item) => (
              <li key={item.id} className={`${ds.listLine.row.replace('items-center', 'items-stretch')} flex-col`}>
                <p className="flex items-center gap-2 text-small text-st-muted">
                  <span className={CHIP[item.kind].look}>{CHIP[item.kind].name}</span>
                  {nameOf(item.clinicId)}
                </p>
                <p className="mt-1 text-body">
                  <GoLink href="/consulting/work" clinicId={item.clinicId} hand={item.hand ?? undefined} look="row">
                    {item.title}
                  </GoLink>
                </p>
                <p className="text-small text-st-ink-2">{item.text}</p>
              </li>
            ))}
          </ul>
          {list.length > MOST ? <p className="mt-3 text-small text-st-muted">그 밖에 {list.length - MOST}건이 더 있어요. 업무관리에서 모두 볼 수 있어요.</p> : null}
          {rest.length > 0 ? (
            <div className="mt-4 border-t border-st-line pt-4">
              <p className="text-small font-semibold text-st-ink">기한이 남은 과제 {rest.length}건</p>
              <ul className="list-none mt-2 grid gap-2">
                {rest.slice(0, 5).map((t) => (
                  <li key={t.id} className="text-small text-st-ink-2">
                    <GoLink href="/consulting/work" clinicId={t.clinicId} hand={{ task: t.id }} look="row">
                      {t.title}
                    </GoLink>
                    <span>
                      {' '}
                      · {nameOf(t.clinicId)} · {t.due === null ? '기한 없음' : `${Number(t.due.slice(5, 7))}월 ${Number(t.due.slice(8))}일까지`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  )
}
