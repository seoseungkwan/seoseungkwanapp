import { ds } from '@/components/ui/classes'
import type { Journey, Step } from '@/lib/consulting/journey'
import { ChangeText, Panel } from '../parts/cards'
import { missing, people, percent, WhyLine } from './parts'

// 신환이 어디서 끊기나(AC-13212.1). 단계마다 세는 사람이 달라 깔때기로 잇지 않고, 단계마다 '누구 가운데'와 그 비율만큼의 막대를 그린다

export function FlowCard({ funnel }: { funnel: Journey['funnel'] }) {
  if (missing(funnel)) return <Panel title="신환이 어디서 끊기나요"><WhyLine>{funnel.why}</WhyLine></Panel>
  return (
    <Panel title="신환이 어디서 끊기나요" desc={funnel.worst?.text}>
      <ol className="list-none grid grid-cols-4 not-print:max-lg:grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 not-print:max-lg:gap-y-5">
        {funnel.steps.map((step, i) => (
          <StepItem key={step.id} step={step} first={i === 0} worst={funnel.worst?.id === step.id} />
        ))}
      </ol>
      {funnel.skipped.map((s) => (
        <p key={s.id} className="mt-3 text-small text-st-ink-2">
          ‘{s.name}’은 셀 수 없어 뺐어요. {s.why}.
        </p>
      ))}
      <p className="mt-4 text-small text-st-muted">첫날 이 치료를 받지 않은 것은 끊긴 것으로 치지 않아요. 진찰만 받았거나 다른 치료를 받은 분이에요.</p>
    </Panel>
  )
}

function StepItem({ step, first, worst }: { step: Step; first: boolean; worst: boolean }) {
  return (
    <li className="relative min-w-0">
      {first ? null : (
        <span aria-hidden="true" className="absolute top-8 -left-6 not-print:max-lg:hidden text-st-18 text-st-muted">
          →
        </span>
      )}
      <h3 className="text-small font-medium text-st-ink-2">{step.name}</h3>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-st-22 leading-8 font-semibold text-st-ink tabular-nums">{first ? people(step.n) : percent(step.rate)}</span>
        {step.change === null ? null : <ChangeText change={{ value: step.change, kind: 'point', good: step.counted ? step.change > 0 : null }} className="text-small font-semibold" />}
      </p>
      <span aria-hidden="true" className="mt-2 block h-2 overflow-clip rounded-full bg-st-canvas">
        <i className={`block h-full ${worst ? 'bg-negative' : 'bg-accent'}`} style={{ width: `${Math.min(100, step.rate ?? 100)}%` }} />
      </span>
      <p className="mt-2 text-small text-st-ink">{step.text}</p>
      <p className="mt-1 text-caption text-st-muted">{first ? step.baseText : `누구 가운데: ${step.baseText}`}</p>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-small text-st-ink-2">
        {step.counted && step.lost !== null ? <span className="tabular-nums">끊긴 분 {people(step.lost)}</span> : null}
        {worst ? <span className={ds.chip.negative}>가장 많이 끊긴 단계</span> : null}
        {step.few ? <span className={ds.chip.neutral}>적어서 참고만</span> : null}
      </p>
    </li>
  )
}
