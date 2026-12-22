'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { saveFile } from '@/components/patients/saveFile'
import type { StatsRevenue } from '@/components/stats/useStatsRevenue'
import { errorCodeOf } from '@/components/stats/useStatsWorker'
import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange, todayInKorea } from '@/lib/analytics/dates'
import { uisCapsOf, uisRevenueCodes } from '@/lib/analytics/uisCaps'
import { saveUisPlan } from '@/lib/storage/uisarang'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { DayPayload } from '@/types/payload'
import type { RevenueMonthCode } from '@/types/revenue'
import type { BoardPeriod } from '@/types/statsBoard'
import type { UisPeriodRow, UisPlan, UisRxPayload } from '@/types/uisarang'
import type { UisCaps, UisCoverage, UisMergeFileResult, UisMergeNotice, UisMergeReply } from '@/types/uisMerge'
import type { UisHapbonView } from './HapbonBox'
import type { UisMergeResult } from './rows'
import type { UisMergeView } from './UisMergeBox'

// 통계 탭 의사랑 합치기 상태(spec uis-merge design.md §6-4, TASK-16): 넣은 파일 → Worker 합치기(ask.merge) → 창 메모리 숫자를 들고
// (덮은 날이 있으면) onMerged — 통계 탭이 loads · 불러온 시각 · 날을 올려 보드 · 세 칸 · 처방별 · 주사치료 현황을 같은 길로 묻는다 →
// 저장 계획을 saveUisPlan으로 보냄 → 저장된 것이 있으면 onSaved(저장 숫자 다시 읽기). [다시 저장]은 실패한 줄만 다시 보낸다(지금 의사랑 칸과 같음).
// 합본 받기는 Worker가 만든 바이트를 받자마자 saveFile에만 넘기고 상태에는 파일 이름만 둔다(AC-11113.2). 파일 이름은 이 화면 상태에만 있다.
// 아래 순수 함수: 보드 덮개를 켤지(Worker 보드가 답하는 범위) · 매출 처방 금액 입력 바꿔 넣기(c4 두 번 더하기 막기) · 클립보드 쓰기

export type UisMergeAsk = {
  merge: (files: File[]) => Promise<UisMergeReply>
  hapbon: (now: { today: string; nowHm: string }) => Promise<{ bytes: ArrayBuffer; fileName: string }>
}
/** 창 메모리 합친 자료의 숫자(답 그대로): 덮은 날 · 처방 코드 · 합친 범위 · 처방량 기간 · (날, 코드) 건수 */
export type UisMergedNumbers = Pick<UisMergeReply, 'coverage' | 'codes' | 'range' | 'rxPeriods' | 'codeDays'>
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

/** 합친 자료가 없을 때의 덮은 날(표 · 기간 줄은 'none') */
export const NO_COVERAGE: UisCoverage = { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 0, worked: [], range: null }

const within = (day: string, range: DateRange) => compareYmd(range.from, day) <= 0 && compareYmd(day, range.to) <= 0

/** 보는 범위가 합친 범위 안에 다 듦 = Worker 보드가 답함(boardJob의 isInside와 같은 셈, AC-11109.4) */
export function boardCovers(merged: DateRange | null, view: { from: string; to: string }): boolean {
  return merged !== null && compareYmd(merged.from, view.from) <= 0 && compareYmd(view.to, merged.to) <= 0
}

/**
 * BoardSources.uis(design.md §5-2): 합친 자료가 있고 · 통계 메모리에 줄이 있고(loads > 0) · 보는 범위를 Worker 보드가 답할 때만 그 기간 caps.
 * 아니면 null — 카드는 지금 의사랑 글 그대로(AC-11110.7)
 */
export function uisBoardOf(numbers: UisMergedNumbers | null, at: { loads: number; period: BoardPeriod; lastDay: string }): { caps: UisCaps } | null {
  if (numbers === null || at.loads === 0 || !boardCovers(numbers.range, at.period.range)) return null
  return { caps: uisCapsOf({ coverage: numbers.coverage, range: at.period.range, lastDay: at.lastDay, periodName: at.period.name }).caps }
}

/**
 * 저장본으로 보는 곳(다른 PC · 관리자)의 처방 금액 입력(spec uis-helper AC-18113.1): 저장된 처방량(uis_periods)과 날 숫자의 처방 건수로
 * 이 창에서 합친 것과 같은 모양을 만든다. 저장된 처방량이 없으면 null
 */
export function uisSavedNumbers(rx: readonly UisPeriodRow<UisRxPayload>[], days: readonly DayPayload[]): UisMergedNumbers | null {
  const inside = days.map((row) => row.day).sort(compareYmd)
  if (rx.length === 0 || inside.length === 0) return null
  const range = { from: inside[0]!, to: inside[inside.length - 1]! }
  return {
    coverage: { ...NO_COVERAGE, worked: days.filter((row) => row.totals.patients > 0).map((row) => row.day), range },
    codes: [],
    range,
    rxPeriods: rx.map(({ from, to, payload }) => ({ from, to, payload })),
    codeDays: days.flatMap((row) => row.rx.map(({ code, patients }): [string, string, number] => [row.day, code, patients])),
  }
}

type RevenueShown = Pick<StatsRevenue, 'state' | 'days' | 'codes' | 'monthCodes' | 'noDayCodes'>
// 처방 단가(c9)가 보는 달 수(collect/revenue collectPrices와 같음)
const PRICE_MONTHS = 12

// collect/revenue oldMonths · revenueView oldMonthsOf와 같은 규칙: 보는 범위에 통째로 든 달 가운데 날 단위 처방 금액이 하루도 없고 달 합계가 있는 달
function oldMonthsOf(days: RevenueShown['days'], monthCodes: readonly RevenueMonthCode[], view: DateRange): Set<string> {
  const withTotals = new Set(monthCodes.map((row) => row.month))
  const dayCodes = new Set(days.filter((row) => row.dayCodes).map((row) => row.date))
  const months = new Set<string>()
  for (let month = monthOf(view.from); compareYmd(`${month}-01`, view.to) <= 0; month = addMonths(month, 1)) {
    const whole = monthRange(month)
    const inside = compareYmd(whole.from, view.from) >= 0 && compareYmd(whole.to, view.to) <= 0
    if (inside && withTotals.has(month) && !eachDay(whole).some((day) => dayCodes.has(day))) months.add(month)
  }
  return months
}

/**
 * 합친 때 매출 쪽 처방 금액 입력(design.md §5-2, AC-11110.6): codes · monthCodes를 uisRevenueCodes(보는 범위 · 마지막 끝난 날이 든 달까지 12달)로 바꾼다.
 * 의사랑 매출 날 줄은 날 단위 처방 줄 없이 저장돼(dayCodes 거짓) 그대로 두면 보는 범위에 통째로 든 달의 달 합계가 codes에 한 번 더 더해진다(c4 · c16 두 배).
 * 그래서 codes가 보는 범위를 덮을 때 합친 범위 안 날 줄을 '날 단위 처방 있음'으로 보고, 그래도 옛 달로 남는 달(그 달 매출 날 줄이 하나도 없음)은 monthCodes에서 뺀다
 */
export function uisRevenueShown(revenue: RevenueShown, numbers: UisMergedNumbers, { view, lastDay }: { view: DateRange; lastDay: string }): RevenueShown {
  const last = monthOf(lastDay)
  const months = Array.from({ length: PRICE_MONTHS }, (_, i) => addMonths(last, i - PRICE_MONTHS + 1))
  const { codes, monthCodes } = uisRevenueCodes({ rxPeriods: numbers.rxPeriods, codeDays: numbers.codeDays, range: view, months, coverage: numbers.coverage, today: addDays(lastDay, 1) })
  if (codes.length === 0) return { ...revenue, codes, monthCodes, noDayCodes: false }
  const merged = numbers.range
  const days = revenue.days.map((row) => (merged !== null && !row.dayCodes && within(row.date, merged) ? { ...row, dayCodes: true } : row))
  const shownTo = compareYmd(view.to, lastDay) <= 0 ? view.to : lastDay
  const old = oldMonthsOf(days, monthCodes, { from: view.from, to: shownTo })
  return { ...revenue, days, codes, monthCodes: monthCodes.filter((row) => !old.has(row.month)), noDayCodes: false }
}

/** [처방 코드 복사](AC-11101.5): 클립보드가 없으면 던지고 쓰기가 거절되면 거절한다(부품이 실패 알림을 띄움) */
export function copyText(text: string): Promise<void> {
  return navigator.clipboard.writeText(text)
}
