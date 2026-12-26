'use client'

import type { ReactNode } from 'react'
import { dateWithWeekday } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { briefOf, type Brief } from '@/lib/consulting/brief'
import { fmtMetric, METRICS } from '@/lib/consulting/metrics'
import { rangeText } from '@/lib/consulting/period'
import { dayText, isLate, TASK_STATUS_NAMES } from '@/lib/consulting/timeline'
import type { ClinicInput, ConsultTask, Visit } from '@/types/consulting'
import { Kpi, KpiRow, LevelBadge, Panel, StatusBadge, SubTitle } from '../parts/cards'
import { ClinicGate } from '../parts/LoadState'
import { useConsulting } from '../provider'
import { TITLE_BUTTON } from './cells'

// 방문 전 한 장(spec consulting AC-13217.7): 고른 의원의 달라진 숫자 · 지금 신호 · 과제 · 지난 요청 · 여쭤볼 것을 한 장에. 셈은 lib/consulting/brief.
// [인쇄]는 브라우저 인쇄를 부른다(왼쪽 메뉴와 고르는 줄은 인쇄에 나오지 않는다)

type Act = { onVisit: (visit: Visit) => void; onTask: (task: ConsultTask) => void }

export const BriefView = (act: Act) => <ClinicGate>{(input) => <Sheet key={input.clinic.id} input={input} {...act} />}</ClinicGate>

function Sheet({ input, onVisit, onTask }: { input: ClinicInput } & Act) {
  const { notes, health, today, reading } = useConsulting()
  const state = health[input.clinic.id] ?? null
  const brief = briefOf(input, state, notes)
  const { info } = input
  const facts = info === null ? [] : [info.manager && `담당 ${info.manager}`, info.district, info.doctors !== null && `원장님 ${info.doctors}명`, info.beds !== null && `베드 ${info.beds}개`, info.rooms !== null && `치료실 ${info.rooms}개`].filter(Boolean)
  return (
    <div data-paper="" className="flex flex-col gap-3 rounded-card p-4">
      <Panel
        title={`${input.clinic.name} 방문 전 한 장`}
        desc={`${dateWithWeekday(today)} 기준`}
        action={
          <button type="button" onClick={() => window.print()} className={`${ds.button.secondarySmall} print:hidden`}>
            인쇄
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-st-ink-2">
          {state ? <StatusBadge status={state.status} /> : null}
          <p>{whenText(brief, today)}</p>
          {brief.last ? (
            <button type="button" onClick={() => onVisit(brief.last!)} className={`${ds.button.ghostSmall} print:hidden`}>
              마지막 방문 기록 보기
            </button>
          ) : null}
        </div>
        {facts.length > 0 ? <p className="mt-1 text-small text-st-muted">{facts.join(' · ')}</p> : null}
        {info?.memo ? <p className="mt-1 whitespace-pre-line wrap-anywhere text-small text-st-ink-2">{info.memo}</p> : null}

        <Part title="달라진 숫자" desc={`${brief.basis} (${rangeText(brief.now)} · 그 앞 ${rangeText(brief.prev)})`}>
          <KpiRow cols={6}>
            {brief.numbers.map(({ id, now, prev, change }) => (
              <Kpi
                key={id}
                label={METRICS[id].name}
                value={now.value === null ? null : fmtMetric(id, now.value)}
                why={now.value === null ? now.why : undefined}
                basis={now.value === null || now.basis === 'actual' ? undefined : now.basis}
                change={change}
                sub={prev.value === null ? '견줄 앞 숫자가 없어요' : `그 앞 ${fmtMetric(id, prev.value)}`}
              />
            ))}
          </KpiRow>
        </Part>

        <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8">
          <div className="min-w-0">
            <Part title="여쭤볼 것" desc={brief.asks.length > 0 ? `${brief.asks.length}가지` : undefined}>
              {brief.asks.length === 0 ? (
                <None>지금 신호나 늦은 과제에서 나온 것은 없어요. 요즘 가장 신경 쓰이는 일이 무엇인지부터 여쭤보세요.</None>
              ) : (
                <ol className="list-none grid gap-2">
                  {brief.asks.map(({ key, text, from }, i) => (
                    <li key={key} className="flex gap-2 text-body text-st-ink">
                      <span className="shrink-0 text-st-muted tabular-nums">{i + 1}.</span>
                      <span className="min-w-0">
                        <span className="block">{text}</span>
                        <span className="block text-caption text-st-muted">{from}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Part>
            <Part title="지금 신호" desc={reading.months ? '달 저장본을 읽는 중이라 더 나올 수 있어요' : undefined}>
              {brief.signals.length === 0 ? (
                <None>기준을 넘는 신호가 없어요.</None>
              ) : (
                <ul className="list-none grid gap-2">
                  {brief.signals.map((s) => (
                    <li key={s.id} className="min-w-0 text-small">
                      <span className="flex flex-wrap items-center gap-2 text-st-ink">
                        <LevelBadge level={s.level} />
                        <span className="font-semibold">{s.title}</span>
                      </span>
                      <span className="mt-0.5 block text-st-ink-2">{s.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Part>
          </div>
          <div className="min-w-0">
            <Part title="열린 과제" desc={brief.late.length > 0 ? `늦은 것 ${brief.late.length}개 · 나머지 ${brief.open.length}개` : `${brief.open.length}개`}>
              {brief.late.length + brief.open.length === 0 ? <None>열린 과제가 없어요.</None> : <TaskList tasks={[...brief.late, ...brief.open]} today={today} onTask={onTask} />}
            </Part>
            <Part title="지난 요청" desc={brief.requests.length > 0 ? '부탁하신 것이 어떻게 됐는지 먼저 말씀드리세요' : undefined}>
              {brief.requests.length === 0 ? (
                <None>방문 기록에 적힌 요청이 없어요.</None>
              ) : (
                <ul className="list-none grid gap-1.5 text-small">
                  {brief.requests.map(({ key, day, text, task }) => (
                    <li key={key} className="flex items-start gap-2">
                      <span className="w-16 shrink-0 text-st-muted tabular-nums">{dayText(day, today)}</span>
                      <span className="min-w-0 flex-1 wrap-anywhere text-st-ink">{text}</span>
                      <span className={task === null ? ds.chip.neutral : ds.chip.accent}>{task === null ? '과제로 안 적음' : TASK_STATUS_NAMES[task.status]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Part>
            {brief.finished.length > 0 ? (
              <Part title={brief.last === null ? '최근 4주에 끝낸 과제' : '지난 방문 뒤 끝낸 과제'}>
                <TaskList tasks={brief.finished} today={today} onTask={onTask} />
              </Part>
            ) : null}
          </div>
        </div>
      </Panel>
    </div>
  )
}

function whenText({ last, next }: Brief, today: string): string {
  const past = last === null ? '아직 다녀온 적이 없는 의원이에요' : `마지막 방문 ${dayText(last.day, today)}`
  return `${past} · ${next === null ? '다음 방문은 아직 안 정했어요' : `다음 방문 ${dayText(next.day, today)}${next.planned ? '' : ' (지난 방문 때 정함)'}`}`
}

const None = ({ children }: { children: ReactNode }) => <p className="text-small text-st-muted">{children}</p>

const Part = ({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) => (
  <section className="mt-5 min-w-0 break-inside-avoid border-t border-st-line pt-4">
    <div className="flex flex-wrap items-baseline gap-x-3">
      <SubTitle>{title}</SubTitle>
      {desc ? <p className="text-small text-st-muted">{desc}</p> : null}
    </div>
    <div className="mt-2">{children}</div>
  </section>
)

const TaskList = ({ tasks, today, onTask }: { tasks: ConsultTask[]; today: string; onTask: (task: ConsultTask) => void }) => (
  <ul className="list-none grid gap-1.5 text-small">
    {tasks.map((t) => (
      <li key={t.id} className="flex flex-wrap items-center gap-2">
        <span className={isLate(t, today) ? ds.chip.negative : ds.chip.neutral}>{isLate(t, today) ? '늦음' : TASK_STATUS_NAMES[t.status]}</span>
        <button type="button" onClick={() => onTask(t)} className={`${TITLE_BUTTON} wrap-anywhere`}>
          {t.title}
        </button>
        <span className="text-st-muted">{[t.owner, t.status === 'done' && t.doneOn ? `${dayText(t.doneOn, today)} 끝냄` : t.due ? `${dayText(t.due, today)}까지` : null].filter(Boolean).join(' · ')}</span>
      </li>
    ))}
  </ul>
)
