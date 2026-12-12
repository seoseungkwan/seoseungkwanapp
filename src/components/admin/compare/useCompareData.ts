'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadHospital, type CompareRaw } from '@/lib/admin/compare/load'
import { compareMonths, type CompareMonths } from '@/lib/admin/compare/months'
import { payByJob, type PayByJob, type PayLineIn, type PayMember } from '@/lib/admin/compare/pay'
import { compareSales, isUisClinic, representative, type CompareRow } from '@/lib/admin/compare/rank'
import { REGION_UNKNOWN, regionOf } from '@/lib/admin/region'
import { isMonth, isYmd } from '@/lib/analytics/dates'
import { listViewHospitals, type ViewHospital } from '@/lib/auth/adminView'
import { readCompareFirstMonth } from '@/lib/auth/adminSync'
import { readAdminRows } from '@/lib/storage/adminRows'
import { DEFAULT_PAY_ITEMS, EMPLOYMENTS, INCENTIVE_METHODS, STAFF_JOBS, type IncentiveEntry, type PayItem } from '@/types/staff'
import { oldTablesMonth } from './stats/period'
import { firstPick, hospitalsIn, pickedHospitals, type ComparePick } from './stats/Picks'
import type { CompareHospital } from './stats/types'

// 의원 비교 고르기 상태와 옛 세 표(의원 순위 · 월급 · 매출) 불러오기(spec admin-view REQ-8017 AC-8017.2, REQ-8023 AC-8023.4, compare-all REQ-12508 · REQ-12516).
// 화면을 열 때 승인된 의원 목록(listViewHospitals)과 가장 이른 달(readCompareFirstMonth)을 한 번씩 읽는다(고르기를 바꿔도 다시 안 읽음).
// 고른 의원마다(지역 안에서 빼지 않은 의원) loadHospital(readAdminRows, 의원, 달)로 세 표가 쓰는 열두 종류를 읽는다 — 한 번에 세 의원까지,
// 내 의원 먼저 + 이름 차례로, 끝난 의원부터 칸을 채운다. 달은 고른 달, 기간이 한 달이 아니면 지난달(oldTablesMonth). 같은 (의원, 달)은 화면을
// 떠나기 전까지 다시 읽지 않고, 읽지 못한 의원만 failed([다시 불러오기]로만 다시 읽는다). 표 셋의 값(매출·월급·대표 숫자)은 읽자마자 만들고 줄은 버린다.
// 통계 나란히 보기는 여기서 읽지 않는다(stats/useCompareStats) — 고르기(pick)와 의원 목록(hospitals)만 함께 쓴다.
// 읽기만 한다: 쓰기 요청·Web Worker·비트 연결이 없다. 줄 검사는 계산 함수(rank)가 지금 줄 검사로 하고, 직원·급여 줄은 여기서 가볍게 고른다.
// 의사랑 의원(spec uisarang-upload REQ-8813): 같은 읽기에 admin_uis_rows 두 종류가 들고(함수가 아직 없으면 loadHospital이 빈 목록으로 받음 — AC-8813.7),
// 읽은 뒤 clinic_emr이 uisarang이면 표 줄에 uis를 단다(이름 옆 '의사랑' 칩 · AC-8813.1). 매출·환자 수는 compareSales(AC-8813.2)

const LIMIT = 3

type Done = { state: 'done' } & Pick<CompareRow, 'uis' | 'sales' | 'pay' | 'rep'>
type Entry = { state: 'reading' } | { state: 'failed' } | Done

/** 고르기와 옛 세 표가 쓰는 값 */
export type CompareData = {
  /** loading = 의원 목록·가장 이른 달을 읽는 중, failed = 그 둘 가운데 하나를 읽지 못함(E-PAGE-FAILED) */
  status: 'loading' | 'failed' | 'ready'
  /** 고를 수 있는 달(ready일 때만) */
  months: CompareMonths | null
  pick: ComparePick
  setPick(next: ComparePick): void
  /** 승인된 의원 모두(지역을 거르기 전) — 고르기와 통계 나란히 보기가 받는다. 다시 읽기 전까지 같은 값 */
  hospitals: readonly CompareHospital[]
  /** 세 표의 달 */
  month: string
  /** 달이 아닌 기간을 골라 지난달로 셈 → 설명에 달 안내 */
  fixed: boolean
  /** 세 표의 줄 — 고른 의원 모두. 읽는 중·실패 의원은 값이 null */
  rows: CompareRow[]
  /** 지역에 의원은 있는데 하나도 안 고름 */
  noPick: boolean
  /** 고른 의원 가운데 아직 읽는 곳이 있나 */
  reading: boolean
  /** 고른 의원 가운데 읽지 못한 곳(내 의원 먼저 + 이름 차례) */
  failed: { id: string; name: string }[]
  /** 읽지 못한 의원만 다시 읽는다 */
  retryFailed(): void
  /** 의원 목록·가장 이른 달을 다시 읽는다(status failed일 때) */
  reload(): void
}

const keyOf = (id: string, month: string) => `${id}|${month}`
const splitKey = (key: string): [string, string] => {
  const at = key.lastIndexOf('|')
  return [key.slice(0, at), key.slice(at + 1)]
}

// ── 직원·급여 줄 고르기(admin_rows 칸: 이름·연락처·계좌 없음). 모양이 틀린 줄은 뺀다(lib/storage/staff.ts 읽기와 같은 뜻의 가벼운 검사) ──

type Row = Record<string, unknown>
const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)
const isMonthText = (value: unknown): value is string => typeof value === 'string' && isMonth(value)
const isWhole = (value: unknown): value is number => Number.isSafeInteger(value)
const isMoney = (value: unknown): value is number => isWhole(value) && value >= 0
const isMoneyOrNull = (value: unknown): value is number | null => value === null || isMoney(value)
const isOneOf = <T>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value)

function memberOf(row: Row): PayMember | null {
  const { id, job, employment, hired_on: hiredOn, left_on: leftOn } = row
  if (!isFilled(id) || !isOneOf(STAFF_JOBS, job) || !isOneOf(EMPLOYMENTS, employment) || !isDay(hiredOn)) return null
  if (!(leftOn === null || isDay(leftOn))) return null
  return { id, job, employment, hiredOn, leftOn }
}

function entryOf(value: unknown): IncentiveEntry | null {
  if (!isRecord(value)) return null
  const { ruleId, name, method, unitAmount, percent, count, sales } = value
  if (!(ruleId === null || isFilled(ruleId)) || typeof name !== 'string' || !isOneOf(INCENTIVE_METHODS, method)) return null
  if (!isMoneyOrNull(unitAmount) || !(percent === null || (typeof percent === 'number' && percent >= 0 && percent <= 100))) return null
  if (!isMoneyOrNull(count) || !isMoneyOrNull(sales)) return null
  return { ruleId, name, method, unitAmount, percent, count, sales }
}

function lineOf(row: Row): PayLineIn | null {
  const { month, staff_id: staffId, amounts, incentives, adjust } = row
  if (!isMonthText(month) || !(staffId === null || isFilled(staffId)) || !isRecord(amounts) || !Array.isArray(incentives) || !isWhole(adjust)) return null
  if (!Object.values(amounts).every(isMoney)) return null
  const entries = incentives.map(entryOf)
  if (!entries.every((entry) => entry !== null)) return null
  return { month, staffId, amounts: amounts as Record<string, number>, incentives: entries as IncentiveEntry[], adjust }
}

// 급여 항목: 설정 줄이 없거나 틀리면 직원 탭과 같은 기본 항목
function itemsOf(raw: CompareRaw): PayItem[] {
  const value = raw.staff_settings[0]?.pay_items
  const fallback = () => DEFAULT_PAY_ITEMS.map((item) => ({ ...item }))
  if (!Array.isArray(value)) return fallback()
  const items: PayItem[] = []
  for (const item of value as unknown[]) {
    if (!isRecord(item)) return fallback()
    const { id, name, kind, base, removedFrom } = item
    if (!isFilled(id) || typeof name !== 'string' || !(kind === 'amount' || kind === 'incentive') || typeof base !== 'boolean') return fallback()
    if (!(removedFrom === null || isMonthText(removedFrom))) return fallback()
    items.push({ id, name, kind, base, removedFrom })
  }
  return items
}

function payOf(raw: CompareRaw, month: string): PayByJob {
  return payByJob({
    lines: raw.staff_pay.flatMap((row) => lineOf(row) ?? []),
    members: raw.staff_members.flatMap((row) => memberOf(row) ?? []),
    items: itemsOf(raw),
    month,
  })
}

/** 읽은 줄 → 표 셋의 값 */
const doneOf = (raw: CompareRaw, month: string): Done => ({
  state: 'done',
  uis: isUisClinic(raw),
  sales: compareSales(raw, month),
  pay: payOf(raw, month),
  rep: representative(raw, month),
})

const hospitalOf = (one: ViewHospital): CompareHospital => ({
  id: one.hospitalId,
  name: one.name,
  own: one.mine,
  region: regionOf(one.address, one.regionSet ? one.region : undefined) ?? REGION_UNKNOWN,
})

export function useCompareData(today: string): CompareData {
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<CompareData['status']>('loading')
  const [hospitals, setHospitals] = useState<readonly CompareHospital[]>([])
  const [first, setFirst] = useState<string | null>(null)
  const [pick, setPick] = useState<ComparePick>(() => firstPick(today))
  const [entries, setEntries] = useState<ReadonlyMap<string, Entry>>(() => new Map())

  // 읽기 차례(화면 상태가 아님): 기다리는 (의원, 달), 읽는 중, 시작했거나 끝난 것(다시 읽지 않으려고), 화면이 떠 있나
  const queue = useRef<string[]>([])
  const active = useRef(new Set<string>())
  const known = useRef(new Set<string>())
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // 의원 목록 · 가장 이른 달: 화면을 열 때 한 번(reload 때만 다시)
  useEffect(() => {
    let live = true
    Promise.all([listViewHospitals(), readCompareFirstMonth()]).then(
      ([list, month]) => {
        if (!live) return
        setHospitals(list.map(hospitalOf))
        setFirst(month)
        setStatus('ready')
      },
      () => {
        if (live) setStatus('failed')
      },
    )
    return () => {
      live = false
    }
  }, [attempt])

  const put = useCallback((key: string, entry: Entry) => {
    setEntries((now) => new Map(now).set(key, entry))
  }, [])

  // 한 번에 LIMIT 곳까지. 끝나면(성공·실패) 다음 의원을 시작한다. 화면을 떠났으면 결과를 버리고 더 시작하지 않는다
  const pump = useCallback(() => {
    while (alive.current && active.current.size < LIMIT && queue.current.length > 0) {
      const key = queue.current.shift()!
      if (known.current.has(key)) continue
      known.current.add(key)
      active.current.add(key)
      put(key, { state: 'reading' })
      const [id, month] = splitKey(key)
      void (async () => {
        let entry: Entry
        try {
          entry = doneOf(await loadHospital(readAdminRows, id, month), month)
        } catch {
          entry = { state: 'failed' }
        }
        active.current.delete(key)
        if (!alive.current) return
        put(key, entry)
        pump()
      })()
    }
  }, [put])

  const { month, fixed } = oldTablesMonth(pick.span, today)
  const shown = useMemo(() => pickedHospitals(hospitals, pick), [hospitals, pick])

  // 고르기를 바꾸면 그 안에서 아직 시작하지 않은 의원만 줄을 세운다(앞서 고른 곳의 기다리던 의원은 뺀다 — 읽는 중인 것은 끝까지 읽는다)
  useEffect(() => {
    if (status !== 'ready') return
    queue.current = shown.map((one) => keyOf(one.id, month)).filter((key) => !known.current.has(key))
    pump()
  }, [status, shown, month, pump])

  const reload = useCallback(() => {
    setStatus('loading')
    setAttempt((n) => n + 1)
  }, [])

  const entryAt = (id: string) => entries.get(keyOf(id, month))
  const rows = shown.map((one): CompareRow => {
    const entry = entryAt(one.id)
    const { uis, sales, pay, rep } = entry?.state === 'done' ? entry : { uis: false, sales: null, pay: null, rep: null }
    return { ...one, uis, sales, pay, rep, ...(entry?.state === 'done' ? {} : { unread: true }) }
  })
  const failed = shown.filter((one) => entryAt(one.id)?.state === 'failed').map(({ id, name }) => ({ id, name }))

  const retryFailed = () => {
    const keys = failed.map((one) => keyOf(one.id, month))
    for (const key of keys) known.current.delete(key)
    queue.current = [...keys, ...queue.current]
    pump()
  }

  return {
    status,
    months: status === 'ready' ? compareMonths(first, today) : null,
    pick,
    setPick,
    hospitals,
    month,
    fixed,
    rows,
    noPick: shown.length === 0 && hospitalsIn(hospitals, pick.region).length > 0,
    reading: shown.some((one) => (entryAt(one.id)?.state ?? 'reading') === 'reading'),
    failed,
    retryFailed,
    reload,
  }
}
