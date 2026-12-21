'use client'

import { useEffect, useMemo, useState } from 'react'
import type { BoardTotals } from '@/lib/analytics/board'
import { compareYmd } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { BitSectionsView, DoctorLines, RxSplitView, StatsChecks, StatsSunapGroups } from '@/types/stats'
import { planLoad } from '../loadPlan'
import { useSavedSnapshot } from '../useSavedSnapshot'
import { readSpan, type StatsInput, type StatsRange } from '../view'
import { collectAll, type BaseLack, type BoardBase, type BoardData, type BoardSources } from './collect'
import { reportSources, spanOf, type OwnSources } from './sources'
import { boardWithAppts, type BoardAsk } from './useBoardSources'
import type { ViewBase, ViewPlan } from './viewPick'

// 비교할 쪽 자료(spec stats-compare REQ-12607, design.md §7): 그 날 · 주 · 달을 보는 쪽으로 골랐을 때 통계 탭이 보여 줄 자료를 한 번 더 모은다.
// 이 창에서 불러왔으면 같은 Worker에 그 기간으로 따로 묻고(합계 · 세 칸 · 처방별), 안 불러왔으면 그 달 저장본을 쓴다. 둘 다 없으면 합계가 없다.
// 답은 물은 때(불러온 횟수 · 기간 · 묶음)와 같을 때만 쓴다 — 앞에 고른 상대의 숫자가 섞이지 않는다(AC-12607.3)

type ReadyBit = Extract<BitSectionsView, { kind: 'ready' }>
type SectionsAsk = (ask: DateRange & { previous?: DateRange | null; sunap?: StatsSunapGroups | null; lines?: DoctorLines | null }) => Promise<BitSectionsView>
type SplitAsk = (ask: DateRange) => Promise<RxSplitView>

export type BaseAnswers = {
  /** 물은 답을 모두 받음(못 받은 답은 빈 값). 거짓이면 아직 읽는 중 */
  settled: boolean
  totals: BoardTotals | null
  /** 합계가 이 창 Worker 답이 아니라 저장본이다 */
  saved: boolean
  bit: ReadyBit | null
  checks: StatsChecks | null
  split: RxSplitView | null
  lines: DoctorLines | null
}
const NO_ANSWERS: BaseAnswers = { settled: true, totals: null, saved: false, bit: null, checks: null, split: null, lines: null }

export type BaseAsk = {
  base: ViewBase | null
  today: string
  loads: number
  board: BoardAsk | null
  sections: SectionsAsk
  split: SplitAsk
  sunapDefs: StatsSunapGroups | null
  lines: DoctorLines | null
  /** 저장본으로 그리는 화면(안 불러온 컴퓨터 · 보는 중) */
  snapOn: boolean
  /** 저장본 달마다 합계('YYYY-MM') */
  months: Partial<Record<string, BoardTotals>>
}

const orNull = <T,>(run: Promise<T>): Promise<T | null> => run.then(
  (value) => value,
  () => null,
)

type Answer = { totals: BoardTotals | null; view: BitSectionsView | null; split: RxSplitView | null }

export function useBaseAnswers({ base, today, loads, board, sections, split, sunapDefs, lines, snapOn, months }: BaseAsk): BaseAnswers {
  const from = base?.period.range.from ?? null
  const to = base?.period.range.to ?? null
  const pair = base?.pair ?? false
  const live = loads > 0 && from !== null && to !== null
  // 묶음 정의 · 만든 줄은 바뀔 때마다 새 값이라 그것까지 같은 물음의 답만 쓴다
  const ask = useMemo(() => ({ live, loads, from, to, pair, today, sunapDefs, lines, board, sections, split }), [live, loads, from, to, pair, today, sunapDefs, lines, board, sections, split])
  const [held, setHeld] = useState<{ ask: typeof ask; answer: Answer } | null>(null)
  useEffect(() => {
    if (!ask.live || ask.from === null || ask.to === null) return
    let alive = true
    const span = { from: ask.from, to: ask.to }
    void Promise.all([
      ask.board === null ? null : orNull(boardWithAppts(ask.board, { ...span, previous: null, today: ask.today })),
      ask.pair ? orNull(ask.sections({ ...span, previous: null, sunap: ask.sunapDefs, lines: ask.lines })) : null,
      ask.pair ? orNull(ask.split(span)) : null,
    ]).then(([totals, view, rx]) => {
      if (alive) setHeld({ ask, answer: { totals, view, split: rx } })
    })
    return () => {
      alive = false
    }
  }, [ask])

  // 안 불러온 컴퓨터의 달 비교: 비교할 달 저장본도 읽는다(AC-12607.2)
  const want = base?.want ?? null
  const snapWanted = snapOn && pair && want?.kind === 'key'
  const snap = useSavedSnapshot(snapWanted, want ?? { kind: 'custom' }, today)

  return useMemo((): BaseAnswers => {
    if (base === null) return NO_ANSWERS
    const monthTotals = base.want.kind === 'key' && base.want.month !== null ? (months[base.want.month] ?? null) : null
    if (live) {
      const answer = held?.ask === ask ? held.answer : null
      if (answer === null) return { ...NO_ANSWERS, settled: false }
      const totals = answer.totals ?? monthTotals
      const bit = answer.view?.kind === 'ready' ? answer.view : null
      return { settled: true, totals, saved: answer.totals === null && totals !== null, bit, checks: null, split: answer.split, lines: bit === null ? null : lines }
    }
    if (!snapWanted) return { ...NO_ANSWERS, totals: snapOn ? monthTotals : null, saved: snapOn && monthTotals !== null }
    if (snap.kind === 'reading' || snap.kind === 'off') return { ...NO_ANSWERS, settled: false }
    const ready = snap.kind === 'done' && snap.key.kind === 'ready' ? snap.key : null
    const totals = ready?.board ?? monthTotals
    return { settled: true, totals, saved: totals !== null, bit: ready?.bit ?? null, checks: ready?.checks ?? null, split: ready?.split ?? null, lines: ready?.lines ?? null }
  }, [base, live, held, ask, lines, months, snap, snapWanted, snapOn])
}

/** 비교할 쪽 화면 자료: 그 기간을 보는 쪽으로 골랐을 때와 같은 모으기(AC-12607.1). 원장님 차례는 두 쪽이 같게 보는 쪽 것을 쓴다 */
export function baseSources(main: BoardSources, base: ViewBase, own: OwnSources): BoardSources {
  return { ...reportSources(main, base.period, own), doctors: main.doctors }
}

/** [이 기간 불러오기]를 눌러도 두 쪽을 함께 담을 수 없게 먼지(한 번에 읽는 800일보다 떨어짐).
 *  한 달 보기의 작년 같은 달(lastYear)은 비트에서 불러오지 않으므로 재지 않는다(stats-restore AC-17701.6) */
export function tooFar(today: string, range: StatsRange, plan: Pick<ViewPlan, 'period'>): boolean {
  if (range.against !== true) return false
  const { parts, keepAt } = planLoad(today, range, 'view', spanOf(plan.period))
  const kept = parts[keepAt]!.read
  const span = readSpan({ ...range, lastYear: null })
  return compareYmd(kept.from, span.from) > 0 || compareYmd(kept.to, span.to) < 0
}

/** 비교할 쪽 값이 없는 까닭(design.md §7 'lack' 차례) */
export function lackOf(at: { closed: boolean; settled: boolean; has: boolean; far: boolean; source: 'load' | 'merge' | 'away' }): BaseLack | null {
  if (at.closed) return 'closed'
  if (!at.settled) return 'reading'
  if (at.has) return null
  return at.source === 'load' && at.far ? 'far' : at.source
}

/** 비교할 날이 쉰 날인지: 읽은 날 줄이 있으면 환자 수로, 저장이 덮은 날인데 줄이 없으면 쉰 날, 모르면 진료시간 · 12달 날 숫자로 안다 */
export function closedDay(day: string, input: Pick<StatsInput, 'days' | 'covered'> | null, open: (day: string) => boolean): boolean {
  const row = input?.days.find((one) => one.day === day)
  if (row !== undefined) return row.totals.patients === 0
  const covered = input?.covered.some(({ from, to }) => compareYmd(from, day) <= 0 && compareYmd(day, to) <= 0) === true
  return covered || !open(day)
}

/** 그 기간 안 진료한 날 수 */
export const workedDays = (days: BoardSources['days'], { from, to }: DateRange): number =>
  (days ?? []).filter((row) => row.totals.patients > 0 && compareYmd(row.day, from) >= 0 && compareYmd(row.day, to) <= 0).length

/**
 * 보는 쪽 자료에 비교할 쪽을 붙인다(하루 · 한 주 · 한 달만). 값이 없는 까닭이 있어도 날마다 저장된 숫자로 되는 카드가 있어 자료는 늘 준다.
 * 아직 읽는 중이면 자료 없이 까닭만
 */
export function withBase(data: BoardData, main: BoardSources, plan: ViewPlan, own: OwnSources, lack: BaseLack | null): BoardData {
  const { base } = plan
  if (base === null || !base.pair) return data
  const was: BoardBase = { data: lack === 'reading' ? null : collectAll(baseSources(main, base, own)), name: base.period.name, nowName: plan.period.name, lack }
  return { ...data, base: was }
}
