'use client'

import { useEffect, useMemo, useState } from 'react'
import { wonShort } from '@/lib/consulting/metrics'
import { ledgerOf, outcomesOf, VERDICT_NAMES } from '@/lib/consulting/outcome'
import type { Clinic, ConsultTask, Saving } from '@/types/consulting'
import { Empty, Kpi, MetricRow, Panel, Segment } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { Loading, LoadState, Retry } from '../parts/LoadState'
import { ClinicPicker } from '../parts/pickers'
import { EMPTY_NOTES, useConsulting, type LongState } from '../provider'
import { VERDICTS } from './bits'
import { CasesPanel, ClinicsHistory, OneHistory } from './HistoryPanels'
import { LedgerPanel } from './LedgerPanel'
import type { Act } from './OutcomeItem'
import { SavingDialog } from './SavingDialog'
import { MissingPanel, ReadyPanel, type MissingRow } from './TaskPanels'
import { VerdictDialog } from './VerdictDialog'

// 컨설팅 › 성과관리(specs/consulting REQ-13218, design.md §13): 한눈에 → 달마다 쌓인 금액 → 과제마다 시행 전후 → 사례 → 의원별 이력.
// 셈은 lib/consulting/outcome.ts가 한다. 실제 절감과 추정 효과는 끝까지 따로 두고, 달라진 숫자를 이 과제 덕이라고 쓰지 않는다

const SCOPES = [
  { id: 'all', name: '전체 의원' },
  { id: 'one', name: '고른 의원' },
] as const
type Scope = (typeof SCOPES)[number]['id']

export function OutcomeScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  const { clinics, picked, pick, notes, reading, notesFailed, retry } = useConsulting()
  const [scope, setScope] = useState<Scope>('all')
  const shown = useMemo(() => (scope === 'all' ? clinics : picked ? [picked] : []), [scope, clinics, picked])
  const onClinic = (id: string) => {
    pick(id)
    setScope('one')
  }
  return (
    <LoadState>
      <div className="flex flex-wrap items-center gap-3">
        <Segment label="보는 범위" options={SCOPES} value={scope} onPick={setScope} />
        {scope === 'one' ? <ClinicPicker /> : null}
      </div>
      {reading.notes ? (
        <Loading text="과제와 절감액을 불러오는 중이에요" />
      ) : notesFailed && notes === EMPTY_NOTES ? (
        <Panel title="한눈에 보기">
          <p className="mb-3 text-body text-st-ink-2">과제를 읽지 못했어요. 없는 것이 아니라 못 읽은 것이에요.</p>
          <Retry onRetry={retry} />
        </Panel>
      ) : (
        <Outcomes key={scope === 'all' ? 'all' : picked?.id} today={today} clinics={shown} all={scope === 'all'} onClinic={onClinic} />
      )}
    </LoadState>
  )
}

const TOGETHER = 3 // 긴 숫자를 한꺼번에 부르는 의원 수

/** 시행 전후를 볼 과제가 있는 의원만 800일 숫자를 몇 곳씩 이어 읽는다(작년 같은 때를 견주려고) */
function useLongs(ids: readonly string[]): (id: string) => LongState {
  const { long, needLong } = useConsulting()
  useEffect(() => {
    const busy = ids.filter((id) => long[id] === 'loading').length
    ids.filter((id) => long[id] === undefined).slice(0, Math.max(0, TOGETHER - busy)).forEach(needLong)
  }, [ids, long, needLong])
  return (id) => long[id] ?? 'loading'
}

type Asking = { kind: 'verdict'; task: ConsultTask } | { kind: 'saving'; task: ConsultTask | null; saving: Saving | null }

function Outcomes({ today, clinics, all, onClinic }: { today: string; clinics: readonly Clinic[]; all: boolean; onClinic: (id: string) => void }) {
  const { notes, inputs } = useConsulting()
  const [asking, setAsking] = useState<Asking | null>(null)
  const { tasks, savings } = useMemo(() => {
    const ids = new Set(clinics.map((c) => c.id))
    return { tasks: notes.tasks.filter((t) => ids.has(t.clinicId)), savings: notes.savings.filter((s) => ids.has(s.clinicId)) }
  }, [clinics, notes.tasks, notes.savings])
  // 그만둔 과제는 겹친 일로만 보고, 그 과제의 전후와 추정은 쌓지 않는다
  const items = useMemo(() => outcomesOf(tasks, inputs).filter(({ task }) => task.status !== 'dropped'), [tasks, inputs])
  const ledger = useMemo(() => ledgerOf(items, savings, today), [items, savings, today])
  const started = (t: ConsultTask) => t.metric !== null && t.startedOn !== null && t.startedOn < today
  const longKey = [...new Set(items.filter(({ task }) => started(task)).map(({ task }) => task.clinicId))].sort().join()
  const longIds = useMemo(() => (longKey === '' ? [] : longKey.split(',')), [longKey])
  const stateOf = useLongs(longIds)

  if (tasks.length === 0)
    return (
      <Panel title="한눈에 보기">
        <Empty
          title="아직 과제가 없어요"
          text="업무관리에서 과제를 만들고 기준 지표와 시행일을 적으면, 시행 전후가 저절로 견줘져요."
          action={
            <GoLink href="/consulting/work" look="button">
              업무관리
            </GoLink>
          }
        />
      </Panel>
    )

  const nameOf = (id: string) => clinics.find((c) => c.id === id)?.name ?? ''
  const names = all ? nameOf : null
  const live = tasks.filter((t) => t.status !== 'dropped')
  const onVerdict: Act = (task) => setAsking({ kind: 'verdict', task })
  const onSaving: Act = (task) => setAsking({ kind: 'saving', task, saving: null })
  const ready = items.filter(({ outcome }) => outcome.state !== 'none').sort((a, b) => ((a.task.startedOn ?? '') < (b.task.startedOn ?? '') ? 1 : -1))
  // 결과까지 정한 과제에는 지표를 더 적으라고 조르지 않는다
  const missing = live.flatMap((task): MissingRow[] => {
    if (task.verdict !== null) return []
    const outcome = items.find((i) => i.task.id === task.id)?.outcome
    if (outcome === undefined) return [{ task, why: '이 의원 숫자를 읽지 못했어요' }]
    if (outcome.state !== 'none') return []
    return [{ task, why: started(task) && stateOf(task.clinicId) === 'loading' ? '지난 숫자를 이어서 읽는 중이에요' : outcome.why }]
  })
  const verdicts = VERDICTS.map((v) => ({ v, n: tasks.filter((t) => t.verdict === v).length }))
  const effects = items.filter(({ outcome }) => outcome.state === 'done' && 'won' in outcome.effect).length
  return (
    <>
      <Panel title="한눈에 보기" desc={all ? `의원 ${clinics.length}곳` : clinics[0]?.name}>
        <MetricRow>
          <Kpi label="다 된 과제" value={`${tasks.filter((t) => t.status === 'done').length}건`} sub={`하는 중 ${tasks.filter((t) => t.status === 'doing').length}건`} />
          <Kpi label="결과를 정한 과제" value={`${verdicts.reduce((sum, x) => sum + x.n, 0)}건`} sub={verdicts.map(({ v, n }) => `${VERDICT_NAMES[v]} ${n}`).join(' · ')} />
          <Kpi
            label="실제 절감 누적"
            basis="actual"
            value={savings.length === 0 ? null : wonShort(ledger.actual)}
            why="아직 적은 절감액이 없어요"
            sub={`달마다 적은 금액 ${savings.length}번`}
            help="사람이 명세서나 장부로 확인해 달마다 적은 금액을 더한 값이에요."
          />
          <Kpi
            label="추정 효과 누적"
            basis="estimate"
            value={effects === 0 ? null : wonShort(ledger.estimate)}
            why="시행 전후를 금액으로 바꿀 수 있는 과제가 아직 없어요"
            sub={`과제 ${effects}개의 시행 전후로 어림했어요`}
            help="시행 전후의 차이에서 다른 의원이나 작년 이맘때 변화를 뺀 몫을 금액으로 바꿔 달마다 쌓은 어림값이에요. 실제 절감과 더하지 않아요."
          />
        </MetricRow>
      </Panel>
      <LedgerPanel
        ledger={ledger}
        savings={savings}
        tasks={tasks}
        nameOf={names}
        busy={longIds.some((id) => stateOf(id) === 'loading')}
        onAdd={live.length > 0 ? () => setAsking({ kind: 'saving', task: null, saving: null }) : null}
        onEdit={(saving) => setAsking({ kind: 'saving', task: null, saving })}
      />
      <ReadyPanel items={ready} nameOf={names} stateOf={stateOf} onVerdict={onVerdict} onSaving={onSaving} />
      <MissingPanel rows={missing} nameOf={names} onVerdict={onVerdict} />
      <CasesPanel tasks={tasks} items={items} nameOf={names} onVerdict={onVerdict} />
      {all ? <ClinicsHistory clinics={clinics} tasks={tasks} savings={savings} onClinic={onClinic} /> : clinics[0] ? <OneHistory clinic={clinics[0]} tasks={tasks} /> : null}
      {asking?.kind === 'verdict' ? <VerdictDialog task={asking.task} clinic={nameOf(asking.task.clinicId)} onClose={() => setAsking(null)} /> : null}
      {asking?.kind === 'saving' ? <SavingDialog tasks={live} task={asking.task} saving={asking.saving} nameOf={nameOf} onClose={() => setAsking(null)} /> : null}
    </>
  )
}
