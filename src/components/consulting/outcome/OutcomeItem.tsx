'use client'

import { useId, useState, type ReactNode } from 'react'
import { longDate } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { diffDays } from '@/lib/analytics/dates'
import { METRICS, oneText, type Change } from '@/lib/consulting/metrics'
import { isSmall, type OutcomeDone, type TaskOutcome } from '@/lib/consulting/outcome'
import { monthsBetween } from '@/lib/consulting/period'
import type { ConsultTask } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { BasisTag, ChangeText } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { useConsulting, type LongState } from '../provider'
import { VerdictChip } from './bits'

// 과제 하나의 시행 전후(AC-13218.1 ~ .3). 다른 의원 · 작년 같은 때 변화와 겹친 일을 늘 함께 보이고, 이 과제가 그렇게 만들었다고는 쓰지 않는다

export type Act = (task: ConsultTask) => void

export function OutcomeItem({ item: { task, outcome }, clinic, long, onVerdict, onSaving }: { item: TaskOutcome; /** 전체를 볼 때만 의원 이름 */ clinic: string | null; long: LongState; onVerdict: Act; onSaving: Act }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const metric = outcome.state === 'done' ? outcome.metric : task.metric
  return (
    <article aria-label={task.title} className="border-b border-st-line py-4 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="text-st-15 leading-6 font-semibold text-st-ink">{task.title}</h3>
        {task.verdict === null ? null : <VerdictChip verdict={task.verdict} />}
        {outcome.state === 'early' ? <span className={ds.chip.neutral}>{outcome.label}</span> : null}
        <span className="text-small text-st-muted">{[clinic, metric === null ? null : METRICS[metric].name, task.startedOn === null ? null : `${longDate(task.startedOn)} 시행`].filter(Boolean).join(' · ')}</span>
        <span className="ml-auto flex items-center gap-2">
          {outcome.state === 'done' ? (
            <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((now) => !now)} className={ds.button.ghostSmall}>
              {open ? '접기' : '자세히'}
            </button>
          ) : null}
          <GoLink href="/consulting/work" clinicId={task.clinicId} hand={{ task: task.id }}>
            과제 보기
          </GoLink>
          <button type="button" onClick={() => onSaving(task)} className={ds.button.secondarySmall}>
            절감액 적기
          </button>
          <button type="button" onClick={() => onVerdict(task)} className={ds.button.secondarySmall}>
            {task.verdict === null ? '결과 정하기' : '결과 고치기'}
          </button>
        </span>
      </div>
      {outcome.state === 'early' ? <p className="mt-2 text-body text-st-ink-2">시행 뒤 {outcome.why}.</p> : null}
      {outcome.state === 'done' ? (
        <>
          <Numbers o={outcome} clinicId={task.clinicId} long={long} />
          {outcome.overlaps.length > 0 ? (
            <p className="mt-3 text-small text-st-ink-2">
              <span className={`mr-2 ${ds.chip.warning}`}>겹친 일 {outcome.overlaps.length}가지</span>
              {outcome.overlaps.map((x) => x.text).join(' · ')}
            </p>
          ) : null}
          {/* 앱 초기화에는 hidden 속성 규칙이 없어 grid와 함께 쓰면 접히지 않는다 → 펼칠 때만 그린다 */}
          {open ? (
            <div id={id} className="mt-3 grid gap-1 border-t border-st-line pt-3 text-small text-st-ink-2">
              {outcome.sentences.map((text) => (
                <p key={text}>{text}</p>
              ))}
              <p className="flex flex-wrap items-center gap-2">
                {'won' in outcome.effect ? (
                  <>
                    <BasisTag basis="estimate" />
                    {outcome.effect.text}
                  </>
                ) : (
                  outcome.effect.why
                )}
              </p>
              {outcome.notes.map((note) => (
                <p key={note} className="text-st-muted">
                  {note}
                </p>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
    </article>
  )
}

const longOf = (kind: 'weeks' | 'months', { from, to }: DateRange) => (kind === 'months' ? `${monthsBetween(from, to).length}달` : `${Math.trunc((diffDays(from, to) + 1) / 7) || 1}주`)

function Cell({ label, tag, children, sub }: { label: string; tag?: ReactNode; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-1.5 text-small text-st-muted">
        {label}
        {tag}
      </p>
      <div className="mt-1 text-st-17 leading-6 font-semibold text-st-ink tabular-nums">{children}</div>
      {sub ? <div className="mt-0.5 text-caption text-st-muted">{sub}</div> : null}
    </div>
  )
}

const NONE = <span className="text-st-muted">–</span>
const WAIT = (
  <span aria-busy="true" className="text-small font-normal text-st-muted">
    읽는 중이에요
  </span>
)

function Numbers({ o, clinicId, long }: { o: OutcomeDone; clinicId: string; long: LongState }) {
  const { needLong } = useConsulting()
  const { before, after, change, peers, lastYear, net, progress, windows } = o
  const beside = (value: number): Change => ({ kind: change.kind, value, good: null })
  // 값이 는 쪽이 좋은 지표인지 change에서 되짚어, 남은 차이의 좋고 나쁨을 정한다. 아주 작으면 어느 쪽이라고도 하지 않는다
  const small = net.minus !== null && isSmall(o.metric, net.value)
  const left: Change = { kind: change.kind, value: net.value, good: change.good === null || small || net.value === 0 ? null : change.value > 0 === net.value > 0 ? change.good : !change.good }
  const waiting = long === 'loading' && lastYear === null
  const missed = long === 'failed' && lastYear === null
  return (
    <div className="mt-3 grid grid-cols-7 not-print:max-lg:grid-cols-4 not-print:max-md:grid-cols-2 gap-x-4 not-print:max-lg:gap-y-3">
      <Cell label={`시행 전 ${longOf(windows.kind, windows.before)}`} tag={<BasisTag basis={before.basis} />} sub={`숫자가 든 날 ${before.days}일`}>
        {before.text}
      </Cell>
      <Cell label={`시행 뒤 ${longOf(windows.kind, windows.after)}`} tag={<BasisTag basis={after.basis} />} sub={`숫자가 든 날 ${after.days}일`}>
        {after.text}
      </Cell>
      <Cell label="바뀐 정도">
        <ChangeText change={change} />
      </Cell>
      <Cell label={peers ? `다른 의원 ${peers.n}곳` : '다른 의원'} sub={peers ? '같은 때 바뀐 정도의 가운데값' : o.peersWhy}>
        {peers ? <ChangeText change={beside(peers.value)} /> : NONE}
      </Cell>
      <Cell label="작년 이맘때" sub={lastYear || waiting ? null : missed ? '작년 숫자를 읽지 못했어요' : o.lastYearWhy}>
        {lastYear ? <ChangeText change={beside(lastYear.value)} /> : waiting ? WAIT : NONE}
        {missed ? (
          <button type="button" onClick={() => needLong(clinicId)} className={ds.button.ghostSmall}>
            작년 숫자 다시 읽기
          </button>
        ) : null}
      </Cell>
      <Cell
        label="남은 차이"
        tag={net.minus === null ? null : <BasisTag basis="adjusted" />}
        sub={net.minus === null ? (waiting ? null : '뺄 숫자가 없어 그대로예요') : `${small ? '거의 차이가 없어요. ' : ''}${net.minus === 'peers' ? '다른 의원' : '작년 이맘때'} 변화를 뺀 값이에요`}
      >
        {waiting && peers === null ? WAIT : <ChangeText change={left} />}
      </Cell>
      <Reached progress={progress} />
    </div>
  )
}

/** 목표 달성률: 숫자 + 가는 막대(막대는 꾸밈, 뜻은 글에 있다) */
function Reached({ progress }: { progress: OutcomeDone['progress'] }) {
  if ('why' in progress)
    return (
      <Cell label="목표 달성률" sub={progress.why}>
        {NONE}
      </Cell>
    )
  const width = `${Math.min(100, Math.max(0, progress.pct))}%`
  return (
    <Cell label="목표 달성률" sub={progress.text}>
      {oneText(progress.pct)}%
      <span aria-hidden="true" className="mt-1 block h-1.5 overflow-clip rounded-full bg-st-line">
        <span className="block h-full rounded-full bg-accent" style={{ width }} />
      </span>
    </Cell>
  )
}
