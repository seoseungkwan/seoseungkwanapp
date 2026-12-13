'use client'

import { useMemo } from 'react'
import { clinicMask } from '@/lib/consulting/benchmark'
import { decompose, type Decomposition, type Why } from '@/lib/consulting/decompose'
import { doctorNames } from '@/lib/consulting/journey'
import { ALL_DOCTORS, doctorTable, talkOf, treatmentTable, type DoctorTable, type SameMeasure, type Scope, type TalkNotes, type TreatRow } from '@/lib/consulting/meeting'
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
  /** null = 저절로 적은 말 그대로 */
  talk: TalkNotes | null
  look: Look
  day: string
  attendee: string
  summary: string
  requests: string
  nextDay: string | null
  plans: Plan[]
  visitId: string | null
}
export const firstDraft = (today: string): Draft => ({
  scope: ALL_DOCTORS, rx: [], talk: null,
  look: { metric: null, doctor: null, treat: null, same: { kind: 'period', dim: 'days', measure: 'revenue', fitted: true, a: '', b: '' } },
  day: today, attendee: '', summary: '', requests: '', nextDay: null, plans: [], visitId: null,
})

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
  const { today, period, inputs, health } = useConsulting()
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
  const hide = useMemo(() => clinicMask(Object.values(inputs).filter((o) => o.clinic.id !== id), '다른 의원'), [inputs, id])
  const deck: Deck = { input, today, now, prev, nowText: rangeText(now), prevText: rangeText(prev), parts, talk: draft.talk ?? auto, months, doctors, treatments, draft, long, hide }
  return {
    deck,
    change: (patch) => setDraft((old) => ({ ...old, ...(typeof patch === 'function' ? patch(old) : patch) })),
    reset: (visit) => setDraft(visit?.draft ?? firstDraft(today)),
  }
}

/** 저장한 미팅 → 다시 열 초안(기간은 부르는 쪽이 따로 돌린다) */
export const draftOfVisit = (visit: Visit, today: string, back: { scope: Scope; rx: string[]; talk: TalkNotes }): Draft => ({
  ...firstDraft(today), ...back, day: visit.day, attendee: visit.attendee ?? '', summary: visit.summary ?? '', requests: visit.requests ?? '', nextDay: visit.nextDay, visitId: visit.id,
})
