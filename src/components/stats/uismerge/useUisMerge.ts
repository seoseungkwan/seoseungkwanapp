'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { saveFile } from '@/components/patients/saveFile'
import { errorCodeOf } from '@/components/stats/useStatsWorker'
import { compareYmd, todayInKorea } from '@/lib/analytics/dates'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { saveUisPlan } from '@/lib/storage/uisarang'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { BoardPeriod } from '@/types/statsBoard'
import type { UisPlan } from '@/types/uisarang'
import type { UisCaps, UisCoverage, UisMergeFileResult, UisMergeNotice, UisMergeReply } from '@/types/uisMerge'
import type { UisHapbonView } from './HapbonBox'
import type { UisMergeResult } from './rows'
import type { UisMergedNumbers } from './savedNumbers'
import type { UisMergeView } from './UisMergeBox'

// 통계 탭 의사랑 합치기 상태(spec uis-merge design.md §6-4, TASK-16): 넣은 파일 → Worker 합치기(ask.merge) → 창 메모리 숫자를 들고
// (덮은 날이 있으면) onMerged — 통계 탭이 loads · 불러온 시각 · 날을 올려 보드 · 세 칸 · 처방별 · 주사치료 현황을 같은 길로 묻는다 →
// 저장 계획을 saveUisPlan으로 보냄 → 저장된 것이 있으면 onSaved(저장 숫자 다시 읽기). [다시 저장]은 실패한 줄만 다시 보낸다(지금 의사랑 칸과 같음).
// 합본 받기는 Worker가 만든 바이트를 받자마자 saveFile에만 넘기고 상태에는 파일 이름만 둔다(AC-11113.2). 파일 이름은 이 화면 상태에만 있다.
// 아래 순수 함수: 보드 덮개를 켤지(Worker 보드가 답하는 범위) · 클립보드 쓰기. 매출 처방 금액 입력 바꿔 넣기(c4 두 번 더하기 막기)는 savedNumbers.ts에 있다

export { NO_COVERAGE, uisRevenueShown, uisSavedNumbers, type UisMergedNumbers } from './savedNumbers'

export type UisMergeAsk = {
  merge: (files: File[]) => Promise<UisMergeReply>
  hapbon: (now: { today: string; nowHm: string }) => Promise<{ bytes: ArrayBuffer; fileName: string }>
}
export type UisMergeHook = UisMergeView & {
  /** 마지막으로 합친 숫자(합친 적이 없으면 null). 합치기가 실패하면 앞 값 그대로 */
  numbers: UisMergedNumbers | null
  /** 지금 숫자가 이 PC에 둔 자료(자료 불러오기)로만 채워졌다(spec uis-helper AC-18113.5) */
  fromStore: boolean
  /** 이 PC 자료를 통계 Worker에 넣은 답. 숫자만 들고 저장하지 않는다(불러오기가 이미 올렸다) */
  takeStore: (reply: UisMergeReply) => void
  /** 마지막으로 합친 시각 'HH:MM' */
  mergedAt: string | null
}

type Shown = {
  reading: number | null
  saving: boolean
  getting: boolean
  result: UisMergeResult | null
  error: ErrorCode | null
  hapbon: UisHapbonView
  numbers: UisMergedNumbers | null
  mergedAt: string | null
  fromStore: boolean
}
type Held = { names: string[]; files: UisMergeFileResult[]; notices: UisMergeNotice[]; coverage: UisCoverage; plan: UisPlan; failed: Set<number>; today: string }

const START: Shown = { reading: null, saving: false, getting: false, result: null, error: null, hapbon: { saved: null, error: null }, numbers: null, mergedAt: null, fromStore: false }
const NO_CODES: readonly string[] = []
const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const clockOf = (date: Date) => CLOCK.format(date)

const filesOf = (plan: UisPlan) => [...plan.stats, ...plan.revenue, ...plan.periods].flatMap((entry) => entry.files)

// 보낼 줄이 없으면 부르지 않는다. 저장은 던지지 않지만(saveUisPlan) 혹시 던지면 계획의 파일 모두 실패다
async function trySave(plan: UisPlan): Promise<Set<number>> {
  if (filesOf(plan).length === 0) return new Set()
  try {
    return new Set((await saveUisPlan(plan)).failed)
  } catch {
    return new Set(filesOf(plan))
  }
}

// 실패한 번호의 줄만 담은 계획(다시 저장)
function failedPart(plan: UisPlan, failed: ReadonlySet<number>): UisPlan {
  const hit = (entry: { files: number[] }) => entry.files.some((file) => failed.has(file))
  return { stats: plan.stats.filter(hit), revenue: plan.revenue.filter(hit), periods: plan.periods.filter(hit), refused: [] }
}

// 결과 줄: 놓은 차례 이름 · Worker 결과 · 저장 못 함(저장 실패 또는 저장 검사를 못 지난 파일)
function resultOf(hold: Held): UisMergeResult {
  return {
    files: hold.files.map((result, at) => ({ name: hold.names[at] ?? '', result, failed: hold.failed.has(at) || hold.plan.refused.includes(at) })),
    notices: hold.notices,
    coverage: hold.coverage,
    today: hold.today,
  }
}

const numbersOf = ({ coverage, codes, range, rxPeriods, codeDays }: UisMergeReply): UisMergedNumbers => ({ coverage, codes, range, rxPeriods, codeDays })

export function useUisMerge({
  ask,
  today,
  onMerged,
  onSaved,
}: {
  ask: UisMergeAsk
  /** 화면의 오늘(결과 줄 기간 글의 올해) */
  today: string
  /** 덮은 날이 있는 합치기가 끝남: 그 시각 'HH:MM' · 한국 날짜 */
  onMerged?: (at: { nowHm: string; on: string }) => void
  onSaved?: () => void
}): UisMergeHook {
  const [shown, setShown] = useState<Shown>(START)
  // 합치기 · 저장 · 합본 받기가 도는 동안 참(같은 틱에 두 번 눌러도 하나만 돈다)
  const working = useRef(false)
  const held = useRef<Held | null>(null)
  const alive = useRef(true)
  // 늘 마지막에 받은 묻기 · 알림을 부른다
  const latest = useRef({ ask, onMerged, onSaved })
  useEffect(() => {
    latest.current = { ask, onMerged, onSaved }
  })
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const show = (next: (current: Shown) => Shown) => {
    if (alive.current) setShown(next)
  }

  const numbers = shown.numbers
  const merged = numbers !== null && (numbers.range !== null || numbers.codes.length > 0)

  const take = (files: File[]) => {
    if (working.current || files.length === 0) return
    working.current = true
    const list = [...files]
    const names = list.map((file) => file.name)
    show((current) => ({ ...current, reading: list.length, result: null, error: null }))
    void (async () => {
      let reply: UisMergeReply
      try {
        reply = await latest.current.ask.merge(list)
      } catch (error) {
        working.current = false
        show((current) => ({ ...current, reading: null, error: errorCodeOf(error) }))
        return
      }
      const nowHm = clockOf(new Date())
      show((current) => ({ ...current, reading: null, saving: true, numbers: numbersOf(reply), mergedAt: nowHm, fromStore: false }))
      // 주사치료 현황 문(injCard: loads > 0 · loadedOn)은 저장을 기다리지 않고 바로 연다
      if (reply.view !== null && alive.current) latest.current.onMerged?.({ nowHm, on: todayInKorea() })
      const hold: Held = { names, files: reply.files, notices: reply.notices, coverage: reply.coverage, plan: reply.save, failed: new Set(), today }
      hold.failed = await trySave(hold.plan)
      held.current = hold
      working.current = false
      show((current) => ({ ...current, saving: false, result: resultOf(hold) }))
      if (filesOf(hold.plan).some((file) => !hold.failed.has(file)) && alive.current) latest.current.onSaved?.()
    })()
  }

  const takeStore = useCallback((reply: UisMergeReply) => {
    if (!alive.current || reply.view === null) return
    const nowHm = clockOf(new Date())
    setShown((current) => ({ ...current, numbers: numbersOf(reply), mergedAt: nowHm, fromStore: current.numbers === null || current.fromStore }))
    latest.current.onMerged?.({ nowHm, on: todayInKorea() })
  }, [])

  const retrySave = () => {
    const hold = held.current
    if (working.current || hold === null || hold.failed.size === 0) return
    working.current = true
    show((current) => ({ ...current, saving: true }))
    void (async () => {
      const before = hold.failed.size
      hold.failed = await trySave(failedPart(hold.plan, hold.failed))
      working.current = false
      show((current) => ({ ...current, saving: false, result: resultOf(hold) }))
      if (hold.failed.size < before && alive.current) latest.current.onSaved?.()
    })()
  }

  const getHapbon = () => {
    if (working.current || !merged) return
    working.current = true
    show((current) => ({ ...current, getting: true, hapbon: { saved: current.hapbon.saved, error: null } }))
    void (async () => {
      try {
        const { bytes, fileName } = await latest.current.ask.hapbon({ today: todayInKorea(), nowHm: clockOf(new Date()) })
        saveFile(bytes, fileName) // 바이트는 여기서만 쓰고 어디에도 두지 않는다
        show((current) => ({ ...current, getting: false, hapbon: { saved: fileName, error: null } }))
      } catch (error) {
        show((current) => ({ ...current, getting: false, hapbon: { saved: null, error: errorCodeOf(error) } }))
      } finally {
        working.current = false
      }
    })()
  }

  return {
    merged,
    busy: shown.reading !== null || shown.saving || shown.getting,
    reading: shown.reading,
    codes: numbers?.codes ?? NO_CODES,
    result: shown.result,
    error: shown.error,
    hapbon: shown.hapbon,
    numbers,
    mergedAt: shown.mergedAt,
    fromStore: shown.fromStore,
    take,
    takeStore,
    retrySave,
    getHapbon,
  }
}

// ── 순수 함수 ──────────────────────────────────────────

/** 보는 범위가 합친 범위 안에 다 듦 = Worker 보드가 답함(boardJob과 같은 셈, AC-11109.4). known = 자료 불러오기로 받은 날 덩어리(있으면 그 하나에 다 들어야 함, uis-helper AC-18113.2) */
export function boardCovers(merged: DateRange | null, view: { from: string; to: string }, known?: readonly DateRange[]): boolean {
  return (known ?? (merged === null ? [] : [merged])).some((held) => compareYmd(held.from, view.from) <= 0 && compareYmd(view.to, held.to) <= 0)
}

/**
 * BoardSources.uis(design.md §5-2): 합친 자료가 있고 · 통계 메모리에 줄이 있고(loads > 0) · 보는 범위를 Worker 보드가 답할 때만 그 기간 caps.
 * 아니면 null — 카드는 지금 의사랑 글 그대로(AC-11110.7)
 */
export function uisBoardOf(numbers: UisMergedNumbers | null, at: { loads: number; period: BoardPeriod; lastDay: string }): { caps: UisCaps } | null {
  if (numbers === null || at.loads === 0 || !boardCovers(numbers.range, at.period.range, numbers.coverage.known)) return null
  return { caps: uisCapsOf({ coverage: numbers.coverage, range: at.period.range, lastDay: at.lastDay, periodName: at.period.name }).caps }
}

/** [처방 코드 복사](AC-11101.5): 클립보드가 없으면 던지고 쓰기가 거절되면 거절한다(부품이 실패 알림을 띄움) */
export function copyText(text: string): Promise<void> {
  return navigator.clipboard.writeText(text)
}
