'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import type { ErrorCode } from '@/types/errors'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { StatsLoaded } from '@/types/stats'
import { groupKey } from '../treatmentView'
import { FOR_LOAD_LIMIT_MS } from '../useStatsRxGroups'
import { errorCodeOf } from '../useStatsWorker'
import type { DeepDaysState } from './useDeepDays'

// 비트 PC에서 한 번 세어 병원마다 한 줄로 저장하는 보기([병마다 경과] spec dx-course · [신환 1년] spec fresh-year)가 함께 쓰는 길:
// 저장된 한 줄 읽기 · 셀 묶음 굳히기 · 세고 저장하기 · 막힌 까닭. 환자 줄은 통계 Worker 안에만 있고 여기는 합계만 받는다

export type Counted<S> = {
  state: DeepDaysState
  saved: S | null
  counting: boolean
  /** 나눠 읽는 가운데 몇 번째인지. 한 번에 읽으면 null */
  step: { now: number; of: number } | null
  /** 마지막으로 세다가 막힌 까닭 */
  problem: ErrorCode | null
  /** 저장된 것보다 더 새 달까지 셀 수 있으면 그 달(YYYY-MM) */
  newer: string | null
  retry(): void
  /** 비트에서 세어 저장한다. 거절하지 않는다(까닭은 problem) */
  count(): Promise<void>
}

type Ask<S> = {
  on: boolean
  /** 화면의 묶음(저장된 것이 없으면 제안). 아직 못 읽었으면 null */
  groups: readonly StatsRxGroup[] | null
  read(): Promise<S | null>
  /** 굳힌 묶음으로 세어 저장하고 저장된 것을 돌려준다. 막히면 번호를 단 오류로 거절한다 */
  run(groups: readonly StatsRxGroup[], onStep: (now: number, of: number) => void): Promise<S>
}

/** 번호를 단 오류 */
export const stopWith = (code: ErrorCode) => Object.assign(new Error(code), { code })
/** 차트번호가 없거나 겹친 접수가 있으면 저장하지 않는다 */
export function mustBeSure(quality: StatsLoaded['quality']): void {
  if (quality !== 'valid') throw stopWith('E-BIT-DATA-UNSURE')
}

/** 센 것에 나온 묶음의 이름만. 같은 처방 묶음이 둘이면 앞 이름이다(groupDefs와 같은 차례) */
export function namesOf(ids: Iterable<string>, groups: readonly StatsRxGroup[]): Record<string, string> {
  const used = new Set(ids)
  const names = new Map<string, string>()
  for (const group of [...groups].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const key = groupKey(group.codes, group)
    if (used.has(key) && !names.has(key)) names.set(key, group.name)
  }
  return Object.fromEntries(names)
}

/** 저장된 묶음을 다시 읽는다(다른 기기에서 고쳤을 수 있다). 화면 상태의 묶음은 바꾸지 않는다. 비었거나 못 읽거나 늦으면 null */
async function savedGroups(): Promise<readonly StatsRxGroup[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), FOR_LOAD_LIMIT_MS)))
  const rows = await Promise.race([listStatsRxGroups().catch(() => null), late])
  clearTimeout(timer)
  return rows === null || rows.length === 0 ? null : rows
}

/** 이 화면에서는 기간을 줄일 수 없다 */
const codeOf = (error: unknown): ErrorCode => {
  const code = errorCodeOf(error)
  return code === 'E-STATS-TOO-BIG' ? 'E-COURSE-TOO-BIG' : code
}

/** 기다리는 일이 끝난 뒤에도 지금 화면의 것을 보게 한다 */
export function useLatest<T>(value: T) {
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  })
  return latest
}

export function useCounted<S>({ on, groups, read, run }: Ask<S>): Omit<Counted<S>, 'newer'> {
  const [held, setHeld] = useState<{ state: DeepDaysState; saved: S | null } | null>(null)
  const [counting, setCounting] = useState(false)
  const [step, setStep] = useState<Counted<S>['step']>(null)
  const [problem, setProblem] = useState<ErrorCode | null>(null)
  const asked = useRef(false)
  const latest = useLatest(groups)

  const retry = useCallback(() => {
    asked.current = true
    setHeld({ state: 'reading', saved: null })
    read().then(
      (saved) => setHeld({ state: 'ready', saved }),
      () => setHeld({ state: 'failed', saved: null }),
    )
  }, [read])
  useEffect(() => {
    if (on && !asked.current) retry()
  }, [on, retry])

  async function count() {
    setCounting(true)
    setProblem(null)
    try {
      // 셈에 쓸 정의와 이름을 여기서 함께 굳힌다: 세는 동안 묶음을 고쳐도 센 것과 이름이 어긋나지 않는다(AC-21803.8 · AC-21903.8)
      const mine = (await savedGroups()) ?? latest.current
      if (mine === null) return setProblem('E-COURSE-NO-GROUPS')
      const saved = await run(mine, (now, of) => setStep({ now, of }))
      setHeld({ state: 'ready', saved })
    } catch (error) {
      setProblem(codeOf(error))
    } finally {
      setCounting(false)
      setStep(null)
    }
  }

  return { state: held?.state ?? 'reading', saved: held?.saved ?? null, counting, step, problem, retry, count }
}
