'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { meetingState, restoreMeeting } from '@/lib/consulting/meeting'
import { CATEGORY_NAMES, dayText, titleOf } from '@/lib/consulting/timeline'
import type { TaskCategory, Visit } from '@/types/consulting'
import { Empty, Panel, SubTitle } from '../parts/cards'
import { AreaField, DateField, SelectField, TextField, textProblem, useSave } from '../parts/fields'
import { GoLink } from '../parts/GoLink'
import { useConsulting, useKept } from '../provider'
import { newTask, newVisit } from '../work/drafts'
import { blank } from '../work/form'
import { Dialog } from '../parts/Dialog'
import { TalkElsewhere } from './TalkEditor'
import { contentOf, draftOfVisit, isDirty, withTalk, type Deck, type Draft, type Plan } from './useDeck'

// 미팅 적기(AC-13213.5): 답 · 나눈 이야기 · 요청 · 정한 일. 저장하면 방문 기록 하나(고른 조건과 함께)와 과제들이 된다.
// 기록 → 과제 차례로 저장하고 번호를 틀(useKept)이 쥐고 있어, 가운데서 실패한 뒤 다시 누르거나 저장하는 사이 다른 화면에 다녀와도 둘이 되지 않는다. 여기 글은 발표 화면에 나오지 않는다

const CATEGORIES = (Object.entries(CATEGORY_NAMES) as [TaskCategory, string][]).map(([id, name]) => ({ id, name }))
const PLAN_MAX = 10
const PAST = 6
const monthOfDay = (day: string) => `${Number(day.slice(5, 7))}월 경영 미팅`

type Props = { deck: Deck; change: (patch: Partial<Draft> | ((now: Draft) => Partial<Draft>)) => void; reset: (visit?: { draft: Draft }) => void; onOpened: () => void }

export function RecordView({ deck, change, reset, onOpened }: Props) {
  const { draft, talk, input, today, doctors } = deck
  const { save: book, period, setPeriod } = useConsulting()
  const { busy, error, save, clear } = useSave()
  const [tried, setTried] = useState(false)
  const [done, setDone] = useState<number | null>(null) // 방금 저장한 과제 수
  const [sending, setSending] = useKept<boolean>(`meeting-sending|${input.clinic.id}`, () => false)
  const [leave, setLeave] = useState<{ name: string; go: () => void } | null>(null) // 저장 안 한 글을 버리고 할 일
  const unless = (name: string, go: () => void) => (isDirty(draft) ? setLeave({ name, go }) : go())
  const set = (patch: Partial<Draft>) => {
    setDone(null)
    clear()
    change(patch)
  }
  const plans = draft.plans.filter((p) => p.title.trim())
  const early = draft.day > today ? '아직 오지 않은 날이에요' : null
  const next = draft.nextDay !== null && draft.nextDay <= draft.day ? '미팅한 날보다 뒤의 날로 적어 주세요' : null
  const wrong = early !== null || next !== null || [draft.attendee, draft.summary, draft.requests, ...talk.issues, ...talk.asks, ...talk.answers, ...talk.tips, ...draft.plans.flatMap((p) => [p.title, p.owner])].some((t) => textProblem(t ?? '') !== null)
  const submit = async () => {
    setTried(true)
    if (wrong || sending) return
    let made = 0
    const content = contentOf(draft)
    setSending(true)
    const ok = await save(async () => {
      const row = await book.visit({
        ...newVisit({ clinicId: input.clinic.id, kind: 'meeting', status: 'done', day: draft.day, nextDay: draft.nextDay }, today),
        ...(draft.visitId ? { id: draft.visitId } : {}),
        title: monthOfDay(draft.day), attendee: blank(draft.attendee), summary: blank(draft.summary), requests: blank(draft.requests),
        state: meetingState({ period, scope: draft.scope, rx: draft.rx }, talk, doctors),
      })
      change({ visitId: row.id })
      for (const plan of plans.filter((p) => p.id === undefined)) {
        const task = await book.task(newTask({ clinicId: row.clinicId, visitId: row.id, title: plan.title, owner: blank(plan.owner), due: plan.due, category: plan.category }))
        made++
        change((now) => ({ plans: now.plans.map((p) => (p === plan || (p.id === undefined && p.title === plan.title && p.due === plan.due) ? { ...p, id: task.id } : p)) }))
      }
    })
    setSending(false)
    if (!ok) return
    change({ mark: content })
    setDone(made)
  }
  const setPlan = (at: number, patch: Partial<Plan>) => set({ plans: draft.plans.map((p, i) => (i === at ? { ...p, ...patch } : p)) })
  const addPlan = (title = '') => set({ plans: [...draft.plans, { title, owner: '', due: null, category: 'other' }] })
  const free = talk.tips.filter((t) => t.trim() && !draft.plans.some((p) => p.title === titleOf(t)))
  const full = draft.plans.length >= PLAN_MAX
  return (
    <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 items-start not-print:max-md:items-stretch gap-4">
      <Panel title="미팅에서 나눈 것" desc="여기 적은 글은 발표 화면과 PDF에 나오지 않아요">
        <TalkElsewhere deck={deck} />
        <div className="grid gap-4">
          <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 gap-4">
            <DateField label="미팅한 날" value={draft.day} max={today} onChange={(day) => set({ day: day ?? today })} error={tried ? early : null} />
            <DateField label="다음 방문 예정" hint="없으면 비워요" value={draft.nextDay} onChange={(nextDay) => set({ nextDay })} error={tried ? next : null} />
          </div>
          <TextField label="만난 분" value={draft.attendee} max={60} placeholder="원장님, 실장님" onChange={(attendee) => set({ attendee })} help="역할만 적어요. 환자 이름 · 연락처는 적지 않아요" />
          {talk.asks.map((ask, i) =>
            ask.trim() ? (
              <AreaField key={i} label={ask} hint="답" value={talk.answers[i] ?? ''} max={1000} rows={2} onChange={(answer) => set(withTalk(deck, { ...talk, answers: talk.asks.map((_, n) => (n === i ? answer : (talk.answers[n] ?? ''))) }))} />
            ) : null,
          )}
          <AreaField label="나눈 이야기" value={draft.summary} max={4000} rows={5} onChange={(summary) => set({ summary })} />
          <AreaField label="요청하신 것" hint="한 줄에 하나씩" value={draft.requests} max={2000} rows={3} onChange={(requests) => set({ requests })} />
        </div>
      </Panel>
      <div className="flex min-w-0 flex-col gap-4">
        <Panel title="정한 일" desc="저장하면 업무관리의 과제가 되고, 발표 마지막 장에도 나와요">
          <div className="grid gap-4">
            {draft.plans.map((p, i) => (
              <fieldset key={i} disabled={p.id !== undefined} className="grid gap-2 border-b border-st-line pb-4">
                <legend className="sr-only">정한 일 {i + 1}</legend>
                <TextField label={`정한 일 ${i + 1}`} value={p.title} max={80} onChange={(title) => setPlan(i, { title })} />
                <div className="grid grid-cols-3 not-print:max-md:grid-cols-1 gap-3">
                  <TextField label="담당" value={p.owner} max={30} onChange={(owner) => setPlan(i, { owner })} />
                  <DateField label="기한" value={p.due} onChange={(due) => setPlan(i, { due })} />
                  <SelectField label="분류" value={p.category} onChange={(category) => setPlan(i, { category })} options={CATEGORIES} />
                </div>
                {p.id === undefined ? (
                  <button type="button" aria-label={`정한 일 ${i + 1} 빼기`} onClick={() => set({ plans: draft.plans.filter((_, n) => n !== i) })} className={`${ds.button.ghostSmall} justify-self-end`}>
                    빼기
                  </button>
                ) : (
                  <p className={ds.help}>과제로 저장했어요. 고칠 것은 업무관리에서 고쳐 주세요.</p>
                )}
              </fieldset>
            ))}
            {full ? null : (
              <button type="button" onClick={() => addPlan()} className={`${ds.button.secondarySmall} justify-self-start`}>
                정한 일 더하기
              </button>
            )}
            {free.length > 0 && !full ? (
              <div>
                <SubTitle>제안에서 가져오기</SubTitle>
                <ul className="mt-1 grid list-none gap-1">
                  {free.map((tip) => (
                    <li key={tip} className="flex items-center gap-3 text-small text-st-ink-2">
                      <span className="min-w-0 flex-1">{tip}</span>
                      <button type="button" aria-label={`${tip} 정한 일로`} onClick={() => addPlan(titleOf(tip))} className={ds.button.ghostSmall}>
                        정한 일로
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </Panel>
        <div className="grid gap-3">
          {error}
          {tried && wrong ? <p className="text-small text-st-ink-2">빨간 글이 있는 칸을 고쳐 주세요.</p> : null}
          <div className="flex items-center gap-3">
            <button type="button" aria-busy={busy || sending || undefined} onClick={() => void submit()} className={ds.button.primary}>
              {draft.visitId ? '고친 기록 저장' : '기록 저장'}
            </button>
            {draft.visitId ? (
              <button type="button" disabled={busy || sending} onClick={() => unless('새 미팅 적기', () => reset())} className={ds.button.ghost}>
                새 미팅
              </button>
            ) : null}
            {done !== null ? (
              <p role="status" className="text-small text-st-ink-2">
                저장했어요{done > 0 ? ` · 과제 ${done}개를 만들었어요` : ''}.{' '}
                <GoLink href="/consulting/work" clinicId={input.clinic.id} look="row">
                  업무관리에서 보기
                </GoLink>
              </p>
            ) : null}
          </div>
        </div>
        <PastMeetings
          deck={deck}
          busy={busy || sending}
          onOpen={(visit) =>
            unless('지난 미팅 열기', () => {
              const back = restoreMeeting(visit.state!)
              setPeriod(back.period)
              onOpened()
              reset({ draft: draftOfVisit(visit, today, back) })
            })
          }
        />
        {leave ? (
          <Dialog
            title="저장하지 않은 글이 있어요"
            width="md"
            onClose={() => setLeave(null)}
            footer={
              <>
                <button type="button" onClick={() => setLeave(null)} className={ds.button.secondary}>
                  그대로 두기
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLeave(null)
                    leave.go()
                  }}
                  className={ds.button.danger}
                >
                  {leave.name}
                </button>
              </>
            }
          >
            <p className="text-body text-ink-2">지금 적던 미팅 글은 사라져요. 남기려면 [그대로 두기]를 누르고 먼저 저장해 주세요.</p>
          </Dialog>
        ) : null}
      </div>
    </div>
  )
}

/** 지난 미팅: 고른 기간 · 원장님 · 치료와 적은 것을 그대로 다시 연다 */
function PastMeetings({ deck: { input, today, draft }, busy, onOpen }: { deck: Deck; busy: boolean; onOpen: (visit: Visit) => void }) {
  const { notes } = useConsulting()
  const list = notes.visits.filter((v) => v.clinicId === input.clinic.id && v.state !== null && v.status === 'done').sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, PAST)
  return (
    <Panel title="지난 미팅">
      {list.length === 0 ? (
        <Empty title="저장한 미팅이 없어요" text="[기록 저장]을 누르면 고른 조건과 함께 여기에 모여요." />
      ) : (
        <ul className="list-none">
          {list.map((v) => (
            <li key={v.id} className={`${ds.listLine.row}`}>
              <div className="min-w-0 flex-1">
                <p className="text-body font-medium text-st-ink">
                  {dayText(v.day, today)} · {v.title}
                </p>
                {v.state!.issues[0] ? <p className="text-caption text-st-muted">{v.state!.issues[0]}</p> : null}
              </div>
              {v.id === draft.visitId ? (
                <span className={ds.chip.accent}>열어 둠</span>
              ) : (
                <button
                  type="button"
                  aria-label={`${dayText(v.day, today)} 미팅 열기`}
                  disabled={busy}
                  onClick={() => onOpen(v)}
                  className={ds.button.secondarySmall}
                >
                  열기
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
