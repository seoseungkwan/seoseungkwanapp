'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, ItemSize, Viz as VizModel } from '@/types/statsBoard'
import { CUSTOM } from '../custom'
import { HBarsBlock, HeatBlock, ListBlock, ProgressBlock, Stat4Block } from './Blocks'
import { BarsChart, DonutChart, LinesChart, SparkChart, StackChart, WaterfallChart } from './Charts'
import { Table } from './Table'

// 카드 그림 하나(stats-board TASK-6, design.md §1 Viz): Viz 종류 열넷을 여기서 고른다.
// custom은 custom/index.tsx의 CUSTOM[key] 부품을 그리고, 부품이 없거나 받는 HTML(report)이면 fallback 표를 그린다.
// tabs는 카드 안 탭(전체 | 신환 …) — 고른 탭 그림만 보인다

export type VizMode = 'stats' | 'preview' | 'report'
export type VizProps = {
  viz: VizModel
  size: ItemSize
  ctx: BoardCtx
  mode: VizMode
  readOnly: boolean
  onRow?: (key: string) => void
}

const TAB_GROUP = 'inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface'
const TAB_BUTTON = 'h-7.5 cursor-pointer border-l border-line-strong px-3 text-small first:border-l-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'

function Tabs({ viz, ...rest }: Omit<VizProps, 'viz'> & { viz: Extract<VizModel, { kind: 'tabs' }> }) {
  const [pick, setPick] = useState(0)
  if (viz.tabs.length === 0) return null
  const at = Math.min(pick, viz.tabs.length - 1)
  const shown = viz.tabs[at]!
  return (
    <div>
      <div className={`${TAB_GROUP} mb-3`}>
        {viz.tabs.map((tab, i) => (
          <button key={`${i}:${tab.name}`} type="button" aria-pressed={i === at} onClick={() => setPick(i)} className={`${TAB_BUTTON} ${i === at ? ds.segment.on : ds.segment.off}`}>
            {tab.name}
          </button>
        ))}
      </div>
      <Viz key={at} viz={shown.viz} {...rest} />
    </div>
  )
}

export function Viz(props: VizProps) {
  const { viz, size, ctx, mode, readOnly, onRow } = props
  switch (viz.kind) {
    case 'spark':
      return <SparkChart viz={viz} size={size} />
    case 'bars':
      return <BarsChart viz={viz} size={size} />
    case 'lines':
      return <LinesChart viz={viz} size={size} />
    case 'stack':
      return <StackChart viz={viz} size={size} />
    case 'waterfall':
      return <WaterfallChart viz={viz} size={size} />
    case 'donut':
      return <DonutChart viz={viz} />
    case 'hbars':
      return <HBarsBlock viz={viz} />
    case 'heat':
      return <HeatBlock viz={viz} />
    case 'progress':
      return <ProgressBlock viz={viz} />
    case 'stat4':
      return <Stat4Block viz={viz} />
    case 'list':
      return <ListBlock viz={viz} />
    case 'table':
      return <Table table={viz.table} sortable={viz.sortable} expandable={viz.expandable} clickRows={viz.clickRows} ctx={ctx} onRow={onRow} />
    case 'tabs':
      return <Tabs viz={viz} size={size} ctx={ctx} mode={mode} readOnly={readOnly} onRow={onRow} />
    case 'custom': {
      const Part = mode !== 'report' && Object.hasOwn(CUSTOM, viz.key) ? CUSTOM[viz.key] : undefined
      if (Part === undefined) return <Table table={viz.fallback} sortable={false} expandable={false} clickRows={false} ctx={ctx} />
      return <Part data={viz.data} fallback={viz.fallback} ctx={ctx} mode={mode} readOnly={readOnly} />
    }
  }
}
