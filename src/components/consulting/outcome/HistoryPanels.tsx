'use client'

import { longDate } from '@/components/stats/sections/parts'
import { ds } from '@/components/ui/classes'
import { METRICS, wonShort } from '@/lib/consulting/metrics'
import { VERDICT_NAMES, verdictLists, type TaskOutcome } from '@/lib/consulting/outcome'
import type { Clinic, ConsultTask, Saving, TaskVerdict } from '@/types/consulting'
import { CATEGORY_NAMES } from '@/lib/consulting/timeline'
import { ChangeText, Empty, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { LINE, useMore, VerdictChip, VERDICTS } from './bits'
import type { Act } from './OutcomeItem'

// 결과를 정한 과제(AC-13218.5): 결과별 사례와 의원별 이력

const whenOf = (t: ConsultTask) => (t.doneOn ? `${longDate(t.doneOn)} 끝` : t.startedOn ? `${longDate(t.startedOn)} 시행` : null)
type CaseProps = { tasks: readonly ConsultTask[]; items: readonly TaskOutcome[]; /** 전체를 볼 때만 의원 이름 */ nameOf: ((id: string) => string) | null; onVerdict: Act }

export function CasesPanel({ tasks, ...rest }: CaseProps) {
  const { lists } = verdictLists(tasks)
  return (
    <Panel title="성공 · 실패 사례" desc="사람이 정한 결과예요. 실패와 모름도 다음에 같은 일을 되풀이하지 않게 남겨 둬요">
      {VERDICTS.every((v) => lists[v].length === 0) ? (
        <Empty title="아직 결과를 정한 과제가 없어요" text="과제 옆 [결과 정하기]에서 성공 · 일부 · 실패 · 모름과 까닭을 적으면 여기에 모여요." />
      ) : (
        <div className="grid grid-cols-4 not-print:max-lg:grid-cols-2 not-print:max-md:grid-cols-1 gap-8">
          {VERDICTS.map((v) => (
            <Cases key={v} verdict={v} tasks={lists[v]} {...rest} />
          ))}
        </div>
      )}
    </Panel>
  )
}

function Cases({ verdict, tasks, items, nameOf, onVerdict }: CaseProps & { verdict: TaskVerdict }) {
  const { shown, more } = useMore(tasks, 5)
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-baseline gap-2">
        <SubTitle>{VERDICT_NAMES[verdict]}</SubTitle>
        <span className="text-small text-st-muted tabular-nums">{tasks.length}건</span>
      </div>
      <ul aria-label={VERDICT_NAMES[verdict]} className="list-none">
        {tasks.length === 0 ? <li className="text-small text-st-muted">아직 없어요</li> : null}
        {shown.map((t) => {
          const outcome = items.find((i) => i.task.id === t.id)?.outcome
          return (
            <li key={t.id} className={LINE}>
              <p className="text-small text-st-muted">{[nameOf?.(t.clinicId), CATEGORY_NAMES[t.category], whenOf(t)].filter(Boolean).join(' · ')}</p>
              <p className="mt-1 text-body font-medium text-st-ink">{t.title}</p>
              {outcome?.state === 'done' ? (
                <p className="mt-1 text-small text-st-ink-2">
                  {METRICS[outcome.metric].name} <ChangeText change={outcome.change} />
                </p>
              ) : null}
              {t.verdictNote ? <p className="mt-1 text-small wrap-anywhere text-st-ink-2">{t.verdictNote}</p> : null}
              <p className="mt-1 flex items-center gap-2">
                {t.shared ? <span className={ds.chip.accent}>이름 없이 보여 줌</span> : null}
                <button type="button" aria-label={`${t.title} 결과 고치기`} onClick={() => onVerdict(t)} className={ds.button.ghostSmall}>
                  고치기
                </button>
              </p>
            </li>
          )
        })}
      </ul>
      {more}
    </div>
  )
}

/** 전체를 볼 때: 의원마다 한 줄. 이름을 누르면 그 의원만 본다 */
export function ClinicsHistory({ clinics, tasks, savings, onClinic }: { clinics: readonly Clinic[]; tasks: readonly ConsultTask[]; savings: readonly Saving[]; onClinic: (id: string) => void }) {
  const rows = clinics.flatMap((clinic) => {
    const mine = tasks.filter((t) => t.clinicId === clinic.id)
    const money = savings.filter((s) => s.clinicId === clinic.id)
    const done = mine.filter((t) => t.status === 'done').length
    if (done === 0 && money.length === 0 && mine.every((t) => t.verdict === null)) return []
    const counts = VERDICTS.map((v) => mine.filter((t) => t.verdict === v).length)
    return [{ clinic, done, counts, won: money.length === 0 ? null : money.reduce((sum, s) => sum + s.amount, 0) }]
  })
  return (
    <Panel title="의원별 이력" desc="의원 이름을 누르면 그 의원만 봐요">
      <ScreenTable
        caption="의원마다 다 된 과제와 결과"
        head={['의원', { name: '다 된 과제', num: true }, ...VERDICTS.map((v) => ({ name: VERDICT_NAMES[v], num: true })), { name: '실제 절감 누적', num: true }]}
        empty="아직 다 된 과제나 결과를 정한 과제가 없어요"
        rows={rows.map(({ clinic, done, counts, won }) => ({
          key: clinic.id,
          cells: [
            <button key="name" type="button" onClick={() => onClinic(clinic.id)} className={`cursor-pointer rounded-control font-medium text-accent underline-offset-3 hover:underline ${ds.focusRing}`}>
              {clinic.name}
            </button>,
            `${done}건`,
            ...counts,
            won === null ? (
              <span key="won" title="적은 절감액이 없어요" className="text-st-muted">
                –
              </span>
            ) : (
              wonShort(won)
            ),
          ],
        }))}
      />
    </Panel>
  )
}

/** 한 의원을 볼 때: 새 것부터 차례로 */
export function OneHistory({ clinic, tasks }: { clinic: Clinic; tasks: readonly ConsultTask[] }) {
  const list = verdictLists(tasks).byClinic[clinic.id] ?? []
  const { shown, more } = useMore(list, 10)
  return (
    <Panel title="의원별 이력" desc={`${clinic.name} · 새 것부터`}>
      {list.length === 0 ? (
        <Empty title="아직 결과를 정한 과제가 없어요" />
      ) : (
        <ol className="list-none">
          {shown.map((t) => (
            <li key={t.id} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 ${LINE}`}>
              <span className="w-24 shrink-0 text-small text-st-muted">{whenOf(t) ?? '날짜 없음'}</span>
              {t.verdict === null ? null : <VerdictChip verdict={t.verdict} />}
              <span className="text-body font-medium text-st-ink">{t.title}</span>
              {t.verdictNote ? <span className="text-small text-st-ink-2">{t.verdictNote}</span> : null}
            </li>
          ))}
        </ol>
      )}
      {more}
    </Panel>
  )
}
