'use client'

import { useMemo, useState } from 'react'
import { fmtMetric } from '@/lib/consulting/metrics'
import { clinicRows, sortRows, type Cell, type SituationInput, type SortKey } from '@/lib/consulting/situation'
import type { MetricId } from '@/types/consulting'
import { ChangeText, LevelBadge, Panel, StatusBadge } from '../parts/cards'
import { DataTable, type Head } from '../parts/DataTable'
import { GoLink } from '../parts/GoLink'

// 의원 전체 표(AC-13210.3). 머리를 누르면 그 칸 차례로 바뀌고, 값이 없는 의원은 늘 아래다

const COLUMNS: readonly { key: SortKey | null; name: string; num?: boolean }[] = [
  { key: 'name', name: '의원' }, { key: 'status', name: '상태' }, { key: 'revenue', name: '매출', num: true }, { key: 'visits', name: '내원', num: true }, { key: 'fresh', name: '신환', num: true },
  { key: 'back', name: '재진', num: true }, { key: 'revisit30', name: '30일 재방문율', num: true }, { key: 'laborRatio', name: '인건비율', num: true }, { key: null, name: '가장 큰 신호' },
  { key: 'lastVisit', name: '마지막 컨설팅', num: true }, { key: 'openTasks', name: '열린 과제', num: true },
]

function Figure({ id, cell }: { id: MetricId; cell: Cell }) {
  if (cell.value === null) return <span title={cell.why ?? undefined} className="text-st-muted">–</span>
  return (
    <span className="inline-flex flex-col items-end leading-tight">
      <span>{fmtMetric(id, cell.value)}</span>
      <ChangeText change={cell.change} className="text-caption" />
    </span>
  )
}

export function ClinicTable({ data, noted }: { data: SituationInput; noted: boolean }) {
  const [sort, setSort] = useState<{ key: SortKey; way: 'up' | 'down' }>({ key: 'status', way: 'down' })
  const all = useMemo(() => clinicRows(data), [data])
  const rows = useMemo(() => sortRows(all, sort.key, sort.way), [all, sort])
  const head = COLUMNS.map(({ key, name, num }): Head => ({
    name, num,
    sort: key === null ? undefined : { on: sort.key === key ? sort.way : null, onSort: () => setSort((now) => ({ key, way: now.key === key ? (now.way === 'down' ? 'up' : 'down') : key === 'name' ? 'up' : 'down' })) },
  }))
  return (
    <Panel title="의원 전체" desc="최근 4주 합계와 그 앞 4주 견줌 · 재방문율은 30일이 다 지난 신환 · 인건비율은 마지막으로 끝난 달">
      <DataTable
        caption="의원 전체"
        head={head}
        rows={rows.map((r) => ({
          key: r.clinic.id,
          cells: [
            <GoLink key="name" href="/consulting/analysis" clinicId={r.clinic.id} look="row">
              {r.clinic.name}
            </GoLink>,
            <StatusBadge key="status" status={r.status} />,
            <Figure key="revenue" id="revenue" cell={r.revenue} />,
            <Figure key="visits" id="visits" cell={r.visits} />,
            <Figure key="fresh" id="fresh" cell={r.fresh} />,
            <Figure key="back" id="back" cell={r.back} />,
            <Figure key="revisit" id="revisit30" cell={r.revisit30} />,
            <Figure key="labor" id="laborRatio" cell={r.laborRatio} />,
            r.top === null ? (
              <span key="top" className="text-st-muted">없음</span>
            ) : (
              <span key="top" className="flex items-center gap-2">
                <LevelBadge level={r.top.level} />
                {r.top.title}
              </span>
            ),
            !noted ? '–' : r.lastVisit === null ? <span key="last" className="text-st-muted">기록 없음</span> : `${Number(r.lastVisit.slice(5, 7))}월 ${Number(r.lastVisit.slice(8))}일`,
            noted ? `${r.openTasks}건` : '–',
          ],
        }))}
      />
    </Panel>
  )
}
