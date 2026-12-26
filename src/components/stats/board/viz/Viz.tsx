'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, ItemSize, OnGroupPick, Viz as VizModel } from '@/types/statsBoard'
import { CUSTOM } from '../custom'
import { HBarsBlock, HeatBlock, ListBlock, ProgressBlock, Stat4Block } from './Blocks'
import { BarsChart, DonutChart, LinesChart, SparkChart, StackChart, WaterfallChart } from './Charts'
import { GroupPicker } from './GroupPicker'
import { PairBars } from './Pair'
import type { VizScale } from './scale'
import { SentencesBlock } from './Sentences'
import { Table } from './Table'

// 카드 그림 하나(stats-board TASK-6, design.md §1 Viz): Viz 종류 열여섯(쉬운 문장 sentences, REQ-10035 · 두 줄 막대 pair, stats-compare REQ-12609)을 여기서 고른다.
// custom은 custom/index.tsx의 CUSTOM[key] 부품을 그리고, 부품이 없거나 받는 HTML(report)이면 fallback 표를 그린다.
// 선택 칸 scale은 의원 비교가 의원끼리 같은 눈금으로 그릴 때만 준다(scale.ts, compare-all REQ-12514) — 안 주면 자기 자료의 눈금이다.
// tabs는 카드 안 탭(전체 | 신환 …) — 고른 탭 그림만 보인다. 탭 그림에 pick이 있고 onPick을 받으면 탭 줄 끝에 `묶음 고르기`(REQ-10053)

export type VizMode = 'stats' | 'preview' | 'report'
export type VizProps = {
  viz: VizModel
  size: ItemSize
  ctx: BoardCtx
  mode: VizMode
  readOnly: boolean
  onRow?: (key: string) => void
  /** 원장님 탭 묶음 고르기 손잡이(통계 탭 카드만, AC-10053.10) — 탭 그림(Tabs)에만 간다 */
  onPick?: OnGroupPick
  /** 같은 눈금(의원 비교만). 탭 그림은 scale.tabs에서 고른 탭 것을 쓴다 */
  scale?: VizScale | null
  /** 좁은 카드(의원 비교만): 막대 · 선 그림의 아래 이름표를 크게 · 겹치지 않게 덜 쓴다 */
  narrow?: boolean
}

// 칸마다 따로 테두리 단추 — 자리가 모자라면 다음 줄로 넘기고(사이 8px) 칸 이름은 한 줄(REQ-10030, 시안 tabs-wrap.html)
const TAB_ROW = 'mb-3 flex flex-wrap gap-2'
const TAB_BUTTON =
  'h-7.5 cursor-pointer whitespace-nowrap rounded-control border px-3 text-small focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const TAB_ON = `${ds.segment.on} border-accent`
const TAB_OFF = `${ds.segment.off} border-line-strong bg-surface`

function Tabs({ viz, onPick, scale, ...rest }: Omit<VizProps, 'viz'> & { viz: Extract<VizModel, { kind: 'tabs' }> }) {
  const [pick, setPick] = useState(0)
  if (viz.tabs.length === 0) return null
  const at = Math.min(pick, viz.tabs.length - 1)
  const shown = viz.tabs[at]!
  // 묶음 고르기(AC-10053.5 · AC-10053.7): 탭 줄 맨 오른쪽 단추, 체크를 바꾸면 첫 탭으로
  const picker =
    viz.pick !== undefined && onPick !== undefined ? (
      <GroupPicker
        pick={viz.pick}
        onPick={(card, chosen, all) => {
          setPick(0)
          onPick(card, chosen, all)
        }}
      />
    ) : null
  return (
    <div>
      <div className={picker === null ? TAB_ROW : `${TAB_ROW} items-center`}>
        {viz.tabs.map((tab, i) => (
          <button key={`${i}:${tab.name}`} type="button" aria-pressed={i === at} onClick={() => setPick(i)} className={`${TAB_BUTTON} ${i === at ? TAB_ON : TAB_OFF}`}>
            {tab.name}
          </button>
        ))}
        {picker}
      </div>
      <Viz key={at} viz={shown.viz} scale={scale?.tabs?.[at]} {...rest} />
      {shown.note !== undefined && shown.note !== '' ? <p className="mt-3 text-small text-st-muted">{shown.note}</p> : null}
    </div>
  )
}

export function Viz(props: VizProps) {
  const { viz, size, ctx, mode, readOnly, onRow, onPick, scale, narrow } = props
  switch (viz.kind) {
    case 'spark':
      return <SparkChart viz={viz} size={size} scale={scale} />
    case 'bars':
      return <BarsChart viz={viz} size={size} scale={scale} narrow={narrow} />
    case 'lines':
      return <LinesChart viz={viz} size={size} scale={scale} narrow={narrow} />
    case 'stack':
      return <StackChart viz={viz} size={size} scale={scale} narrow={narrow} />
    case 'pair':
      return <PairBars viz={viz} />
    case 'waterfall':
      return <WaterfallChart viz={viz} size={size} scale={scale} narrow={narrow} />
    case 'donut':
      return <DonutChart viz={viz} />
    case 'hbars':
      return <HBarsBlock viz={viz} scale={scale} />
    case 'heat':
      return <HeatBlock viz={viz} scale={scale} />
    case 'progress':
      return <ProgressBlock viz={viz} />
    case 'stat4':
      return <Stat4Block viz={viz} />
    case 'list':
      return <ListBlock viz={viz} />
    case 'sentences':
      return <SentencesBlock viz={viz} size={size} />
    case 'table':
      // 42 묶음 그래프(stats-restore AC-17705.1): charts는 stats 모드(통계 탭 · 의원 비교 카드)에서만 Table이 연다
      return <Table table={viz.table} sortable={viz.sortable} expandable={viz.expandable} clickRows={viz.clickRows} ctx={ctx} onRow={onRow} charts={viz.charts} mode={mode} />
    case 'tabs':
      return <Tabs viz={viz} size={size} ctx={ctx} mode={mode} readOnly={readOnly} onRow={onRow} onPick={onPick} scale={scale} narrow={narrow} />
    case 'custom': {
      const Part = mode !== 'report' && Object.hasOwn(CUSTOM, viz.key) ? CUSTOM[viz.key] : undefined
      if (Part === undefined) return <Table table={viz.fallback} sortable={false} expandable={false} clickRows={false} ctx={ctx} />
      return <Part data={viz.data} fallback={viz.fallback} ctx={ctx} mode={mode} readOnly={readOnly} />
    }
  }
}
