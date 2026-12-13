'use client'

import { useMemo } from 'react'
import { clinicMask } from '@/lib/consulting/benchmark'
import { decompose, type Decomposition, type Why } from '@/lib/consulting/decompose'
import { doctorNames } from '@/lib/consulting/journey'
import { ALL_DOCTORS, doctorTable, restoreMeeting, talkOf, treatmentTable, type DoctorTable, type SameMeasure, type Scope, type TalkNotes, type TreatRow } from '@/lib/consulting/meeting'
import { pairOf, rangeText } from '@/lib/consulting/period'
import type { Dim } from '@/lib/consulting/standardize'
import type { ClinicInput, MetricId, TaskCategory, Visit } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { monthName, monthPairOf, treatmentNames, type MonthPair } from '../analysis/calc'
import { useConsulting, useKept, useLong, type LongState } from '../provider'

// 미팅 한 벌(spec consulting REQ-13213): 부장이 고른 것 · 고친 말 · 적은 것(draft)과 거기서 나온 발표 자료(deck).
// draft는 의원마다 틀이 떠 있는 동안 남고, [기록 저장]을 눌러야 서버에 남는다

export type Plan = { title: string; owner: string; due: string | null; category: TaskCategory; /** 저장된 과제 번호(다시 저장해도 둘이 되지 않게) */ id?: string }
/** 발표 장에서 연 것 · 고른 것. 미리 보기 · 발표 · 인쇄가 같은 것을 본다 */
export type Look = { metric: MetricId | null; doctor: string | null; treat: string | null; same: { kind: 'period' | 'doctors'; dim: Dim; measure: SameMeasure; fitted: boolean; a: string; b: string } }
export type Draft = {
  scope: Scope
  rx: string[]
  /** 고친 발표 글과 답: 기간(talkAt)마다 따로 — 한 기간의 글이 다른 기간 숫자 옆에 나오지 않게. 없으면 저절로 적은 말 */
  talks: Readonly<Record<string, TalkNotes>>
  look: Look
  day: string
  attendee: string
  summary: string
  requests: string
  nextDay: string | null
  plans: Plan[]
  visitId: string | null
  /** 마지막으로 저장하거나 연 때의 내용(contentOf). null = 저장한 적 없음 */
  mark: string | null
}
export const firstDraft = (today: string): Draft => ({
  scope: ALL_DOCTORS, rx: [], talks: {},
  look: { metric: null, doctor: null, treat: null, same: { kind: 'period', dim: 'days', measure: 'revenue', fitted: true, a: '', b: '' } },
  day: today, attendee: '', summary: '', requests: '', nextDay: null, plans: [], visitId: null, mark: null,
})

/** 저장할 내용만 글자로. mark와 다르면 아직 저장하지 않은 것이 있다 */
export const contentOf = (d: Draft): string => JSON.stringify([d.day, d.attendee, d.summary, d.requests, d.nextDay, d.plans.map((p) => [p.title, p.owner, p.due, p.category]), d.talks])
export const isDirty = (d: Draft): boolean =>
  d.mark !== null ? contentOf(d) !== d.mark : [d.attendee, d.summary, d.requests, ...d.plans.map((p) => p.title)].some((t) => t.trim() !== '') || d.nextDay !== null || Object.keys(d.talks).length > 0

/** 발표 글이 어느 기간 것인지의 이름. 그대로 화면에도 적는다 */
const talkKey = ({ now, prev }: { now: DateRange; prev: DateRange }): string => `${rangeText(now)}(견준 때 ${rangeText(prev)})`

export type MonthSide = { pair: MonthPair; doctors: DoctorTable; treats: TreatRow[]; nowText: string; prevText: string }
export type Deck = {
  input: ClinicInput
  today: string
  now: DateRange
  prev: DateRange
  nowText: string
  prevText: string
  parts: Decomposition | Why
  talk: TalkNotes
  /** 지금 기간의 이름(draft.talks의 열쇠) · 다른 기간에서 고친 글이 있는 기간들 */
  talkAt: string
  talkElsewhere: readonly string[]
  /** 달 저장본으로만 나뉘는 것(원장님 · 치료) */
  months: MonthSide | Why
  doctors: ReadonlyMap<string, string>
  treatments: ReadonlyMap<string, string>
  draft: Draft
  long: LongState
  /** 다른 의원 이름 가리기(발표 장의 모든 사람 글에) */
  hide: (text: string) => string
}

const monthsText = (months: readonly string[]) => (months.length === 1 ? monthName(months[0]) : `${monthName(months[0])} ~ ${Number(months[months.length - 1].slice(5))}월`)

export function useDeck(input: ClinicInput): { deck: Deck; change: (patch: Partial<Draft> | ((now: Draft) => Partial<Draft>)) => void; reset: (visit?: { draft: Draft }) => void } {
  const { today, period, clinics, health } = useConsulting()
  const { id } = input.clinic
  const [draft, setDraft] = useKept<Draft>(`meeting|${id}`, () => firstDraft(today))
  const { now, prev } = useMemo(() => pairOf(period.range, period.compare, today), [period, today])
  const long = useLong(prev.from < input.series.from ? id : null)
  const parts = useMemo(() => decompose(input, now, prev), [input, now, prev])
  const signals = health[id]?.signals
  const auto = useMemo((): TalkNotes => ({ ...talkOf(signals ?? [], parts), answers: [] }), [signals, parts])
  const doctors = useMemo(() => doctorNames(input.months), [input.months])
  const treatments = useMemo(() => treatmentNames(input.facts), [input.facts])
  const months = useMemo((): MonthSide | Why => {
    const pair = monthPairOf(input, now, prev, period.compare.kind)
    if ('why' in pair) return pair
    return { pair, doctors: doctorTable(pair.now, pair.prev, draft.scope), treats: treatmentTable(pair.now, pair.prev, treatments, draft.rx), nowText: monthsText(pair.nowMonths), prevText: monthsText(pair.prevMonths) }
  }, [input, now, prev, period.compare.kind, draft.scope, draft.rx, treatments])
  const hide = useMemo(() => clinicMask(clinics.filter((c) => c.id !== id).map((clinic) => ({ clinic })), '다른 의원'), [clinics, id]) // 숫자를 못 읽은 의원까지
  const talkAt = talkKey({ now, prev })
  const deck: Deck = {
    input, today, now, prev, nowText: rangeText(now), prevText: rangeText(prev), parts, talk: draft.talks[talkAt] ?? auto, talkAt, talkElsewhere: Object.keys(draft.talks).filter((k) => k !== talkAt), months, doctors, treatments, draft, long, hide,
  }
  return {
    deck,
    change: (patch) => setDraft((old) => ({ ...old, ...(typeof patch === 'function' ? patch(old) : patch) })),
    reset: (visit) => setDraft(visit?.draft ?? firstDraft(today)),
  }
}

/** 지금 기간의 발표 글을 바꾼다. null = 저절로 적은 말로 */
export const withTalk = ({ draft, talkAt }: Pick<Deck, 'draft' | 'talkAt'>, talk: TalkNotes | null): Pick<Draft, 'talks'> => ({
  talks: Object.fromEntries([...Object.entries(draft.talks).filter(([k]) => k !== talkAt), ...(talk === null ? [] : [[talkAt, talk] as const])]),
})

/** 저장한 미팅 → 다시 열 초안(기간은 부르는 쪽이 따로 돌린다) */
export function draftOfVisit(visit: Visit, today: string, { period, scope, rx, talk }: ReturnType<typeof restoreMeeting>): Draft {
  const draft: Draft = {
    ...firstDraft(today), scope, rx: [...rx], talks: { [talkKey(pairOf(period.range, period.compare, today))]: talk },
    day: visit.day, attendee: visit.attendee ?? '', summary: visit.summary ?? '', requests: visit.requests ?? '', nextDay: visit.nextDay, visitId: visit.id,
  }
  return { ...draft, mark: contentOf(draft) }
}
