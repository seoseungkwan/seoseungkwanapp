'use client'

import { useMemo } from 'react'
import { longDate } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import type { BenchCore } from '@/lib/consulting/benchmark'
import { wonShort } from '@/lib/consulting/metrics'
import { draftOf, roadmapOf, type RoadStep, type Stage } from '@/lib/consulting/roadmap'
import { LevelBadge, Panel, SubTitle } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { Loading } from '../parts/LoadState'
import { useConsulting } from '../provider'
import { CATEGORY_NAMES } from '@/lib/consulting/timeline'

// 30 · 60 · 90일 개선 로드맵(AC-13221.4): 이상 신호 · 약한 지표 · 남은 과제를 세 칸에. [과제로]는 새 과제의 첫 값만 넘기고 저장은 업무관리에서 사람이 한다

const STAGES: Record<Stage, string> = { check: '확인', act: '바꾸기', review: '결과 보기' }

export function RoadmapPanel({ clinicId, bench }: { clinicId: string; bench: BenchCore | null }) {
  const { today, health, notes, reading, notesFailed } = useConsulting()
  const road = useMemo(
    () => roadmapOf({ signals: health[clinicId]?.signals ?? [], bench, tasks: notes.tasks.filter((t) => t.clinicId === clinicId), today }),
    [health, clinicId, bench, notes.tasks, today],
  )
  return (
    <Panel title="30 · 60 · 90일 로드맵" desc="이상 신호 · 비슷한 의원보다 약한 지표 · 남은 과제로 짠 초안이에요. 고쳐서 과제로 옮겨 주세요">
      {reading.notes ? (
        <Loading text="적어 둔 과제를 불러오는 중이에요" />
      ) : (
        <>
          {notesFailed ? <p className="mb-4 text-small text-st-ink-2">적어 둔 과제를 읽지 못해, 이미 하고 있는 일이 겹쳐 나올 수 있어요.</p> : null}
          <div className="grid grid-cols-3 not-print:max-md:grid-cols-1 gap-8">
            {road.columns.map((c) => (
              <div key={c.days} className="min-w-0">
                <div className="mb-3 flex items-baseline gap-2">
                  <SubTitle>{c.name}</SubTitle>
                  <span className="text-small text-st-muted">{longDate(c.until)}까지</span>
                </div>
                <Steps name={c.name} steps={c.steps} clinicId={clinicId} />
              </div>
            ))}
          </div>
          {road.later.length > 0 ? (
            <div className="mt-5 border-t border-st-line pt-4">
              <div className="mb-3">
                <SubTitle>90일 뒤</SubTitle>
              </div>
              <Steps name="90일 뒤" steps={road.later} clinicId={clinicId} />
            </div>
          ) : null}
          {road.notes.length > 0 ? (
            <div className="mt-4 grid gap-1 text-small text-st-muted">
              {road.notes.map((note) => (
                <p key={note}>{note}.</p>
              ))}
            </div>
          ) : null}
        </>
      )}
    </Panel>
  )
}

function Steps({ name, steps, clinicId }: { name: string; steps: readonly RoadStep[]; clinicId: string }) {
  return (
    <ul aria-label={name} className="list-none">
      {steps.length === 0 ? <li className="text-small text-st-muted">이 칸에 할 일이 없어요</li> : null}
      {steps.map((step) => (
        <li key={step.id} className={`${ds.listLine.row.replace('items-center', 'items-stretch')} flex-col`}>
          <p className="flex flex-wrap items-center gap-2 text-small text-st-muted">
            {step.stage === null ? <span className={ds.chip.accent}>이미 과제</span> : <span className={ds.chip.neutral}>{STAGES[step.stage]}</span>}
            {step.level ? <LevelBadge level={step.level} /> : null}
            {CATEGORY_NAMES[step.category]}
          </p>
          <p className="mt-1 text-body font-medium text-st-ink">{step.title}</p>
          <p className="mt-1 text-small text-st-ink-2">{step.why}</p>
          {step.won !== null && step.won > 0 && step.stage === 'check' ? <p className="mt-1 text-small text-st-muted">한 달 {wonShort(step.won)}쯤의 차이(추정)</p> : null}
          <p className="mt-1">
            <Move step={step} clinicId={clinicId} />
          </p>
        </li>
      ))}
    </ul>
  )
}

function Move({ step, clinicId }: { step: RoadStep; clinicId: string }) {
  const draft = draftOf(step, clinicId)
  return draft === null ? (
    <GoLink href="/consulting/work" clinicId={clinicId} hand={step.taskId === null ? undefined : { task: step.taskId }} look="button">
      과제 보기
    </GoLink>
  ) : (
    <GoLink href="/consulting/work" clinicId={clinicId} hand={{ draft }} look="button">
      과제로
    </GoLink>
  )
}
