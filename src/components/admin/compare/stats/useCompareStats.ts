'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ownFirst } from '@/lib/admin/compare/sort'
import { AdminRowsError, readAdminRows } from '@/lib/storage/adminRows'
import { CompareRowsError, readCompareRows, readSnapshotPart } from '@/lib/storage/compareRows'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { BoardTabId } from '@/types/statsBoard'
import type { AnySpan, Span } from './period'
import { comparePlan, stepsOf, type ReadStep } from './plan'
import { compareReady } from './source'
import type { CompareHospital, HospitalState } from './types'

// 의원 비교 '통계 나란히 보기' 불러오기(spec compare-all REQ-12507 · REQ-12515, design.md §5 · §12).
// 고른 의원마다 지금 탭의 읽기(comparePlan)를 한다: 한 번에 세 의원까지, 내 의원 먼저 + 이름 차례, 끝난 의원부터 칸이 찬다.
// 의원 하나는 의원 종류(clinic_emr)를 먼저 읽고(의사랑이면 stepsOf가 고른, 의사랑에 있는 것만) 나머지를 함께 부른다.
// 기억: 읽기마다(의원 + step.id) 답을 화면을 닫을 때까지 들고 있다 — 탭 · 기간을 오가도 모자란 것만 부르고, 가는 중인 답도 함께 기다린다.
// 실패한 읽기는 기억하지 않는다. 자료는 지금 탭의 읽기만으로 만든다(다른 탭에서 받은 조각을 섞지 않음 → 탭을 여는 차례와 상관없이 같은 숫자).
// 늦은 답(탭 · 기간을 바꾸거나 의원을 뺀 뒤)은 기억에만 들어가고, 그 의원의 아직 시작하지 않은 읽기는 시작하지 않는다.
// 읽기 가운데 하나라도 실패하면 그 의원만 failed(반쪽 숫자를 보이지 않음), 새 함수가 서버에 없으면 missing이고 더 부르지 않는다

const LIMIT = 3
const WAIT: HospitalState = { kind: 'wait' }
const FAILED: HospitalState = { kind: 'failed' }

/** 읽기 함수 셋(시험이 답 차례를 쥐려고 바꿔 넣는다) */
export type CompareReads = { admin: typeof readAdminRows; compare: typeof readCompareRows; snapshot: typeof readSnapshotPart }
export const SERVER: CompareReads = { admin: readAdminRows, compare: readCompareRows, snapshot: readSnapshotPart }

export type CompareStats = {
  /** missing = 새 읽기 함수가 서버에 없음(SQL을 아직 실행하지 않음) */
  status: 'ready' | 'missing'
  /** 고른 의원마다 지금 탭 · 기간의 상태 */
  byId: Readonly<Record<string, HospitalState>>
  /** 아직 다 읽지 않은 의원이 있나 */
  reading: boolean
  /** 읽지 못한 의원(내 의원 먼저 + 이름 차례) */
  failed: readonly CompareHospital[]
  /** 읽지 못한 의원의 실패한 읽기만 다시 부른다 */
  retry: () => void
}

/** 지금 보는 것. list = 고른 의원(내 의원 먼저 + 이름 차례) */
type View = { list: readonly CompareHospital[]; tab: BoardTabId; span: Span; today: string }
type Rows = readonly unknown[]

const spanKey = (span: AnySpan) => (span.kind === 'month' ? span.month : span.kind === 'range' ? `${span.from}~${span.to}` : span.kind)
const periodKey = ({ span, today }: Pick<View, 'span' | 'today'>) => `${spanKey(span)}|${today}|`
const stateKey = (view: Omit<View, 'list'>, id: string) => `${periodKey(view)}${view.tab}|${id}`
const isMissing = (error: unknown) => (error instanceof CompareRowsError || error instanceof AdminRowsError) && error.missing
const isUis = (row: unknown) => typeof row === 'object' && row !== null && 'emr' in row && row.emr === 'uisarang'

/** 읽기 하나의 답(줄들). MediAi 통계 묻기(components/mediai/stats/load.ts)도 이것으로 읽는다 */
export async function ask(reads: CompareReads, id: string, step: ReadStep): Promise<Rows> {
  if (step.fn === 'snapshot') return reads.snapshot(id, step.key, step.part)
  if (step.fn === 'compare') return reads.compare(step.kind, id, step.from, step.to)
  try {
    return (await reads.admin(step.kind, [id], step.from, step.to)).flatMap((one) => (one.hospitalId === id ? [one.row] : []))
  } catch (error) {
    // 의원 종류 함수가 없는 서버는 비트 의원으로 본다(옛 세 표와 같음 — lib/admin/compare/load.ts)
    if (step.fn === 'admin_uis_rows' && isMissing(error)) return []
    throw error
  }
}

export function useCompareStats(
  { hospitals, tab, span, today }: { hospitals: readonly CompareHospital[]; tab: BoardTabId; span: Span; today: string },
  reads: CompareReads = SERVER,
): CompareStats {
  const [shown, setShown] = useState<ReadonlyMap<string, HospitalState>>(() => new Map())
  const [missing, setMissing] = useState(false)
  const list = useMemo(() => ownFirst(hospitals), [hospitals])

  // 읽기 차례(화면 상태가 아님): 지금 보는 것(화면이 사라지면 null), 읽기마다 답, 끝난 의원(탭 · 기간마다), 읽는 중(열쇠 → 의원), 새 함수가 없음을 앎
  const now = useRef<View | null>(null)
  const memory = useRef(new Map<string, Promise<Rows>>())
  const done = useRef(new Map<string, HospitalState>())
  const running = useRef(new Map<string, string>())
  const stopped = useRef(false)

  const show = useCallback(() => setShown(new Map(done.current)), [])

  const read = useCallback(
    (id: string, step: ReadStep): Promise<Rows> => {
      const key = `${id}|${step.id}`
      const known = memory.current.get(key)
      if (known) return known
      const answer = ask(reads, id, step).catch((error: unknown) => {
        memory.current.delete(key)
        if ((step.fn === 'compare' || step.fn === 'snapshot') && isMissing(error)) {
          stopped.current = true
          if (now.current !== null) setMissing(true)
        }
        throw error
      })
      memory.current.set(key, answer)
      return answer
    },
    [reads],
  )

  /** 의원 하나를 끝까지 읽는다. 읽는 사이 보는 것이 바뀌었으면 null(받은 답은 기억에만 남음) */
  const load = useCallback(
    async (hospital: CompareHospital, view: View): Promise<HospitalState | null> => {
      const { id } = hospital
      const key = stateKey(view, id)
      const wanted = () => {
        const seen = now.current
        return !stopped.current && seen !== null && stateKey(seen, id) === key && seen.list.some((one) => one.id === id)
      }
      try {
        const steps = comparePlan(view.tab, view.span, view.today)
        const rows = new Map<ReadStep, Rows>()
        const saved = new Map<ReadStep, readonly SavedSnapshotRow[]>()
        for (const step of steps.filter((one) => one.fn === 'admin_uis_rows')) rows.set(step, await read(id, step))
        if (!wanted()) return null
        const rest = stepsOf(steps, [...rows.values()].flat().some(isUis) ? 'uisarang' : 'bit').filter((step) => !rows.has(step))
        // 다 올 때까지 기다린 뒤 정한다: [다시 불러오기]가 실패한 읽기를 빠짐없이 다시 부르게
        const answers = await Promise.allSettled(rest.map((step) => read(id, step)))
        if (!wanted()) return null
        for (const [i, answer] of answers.entries()) {
          if (answer.status === 'rejected') return FAILED
          const step = rest[i]!
          if (step.fn === 'snapshot') saved.set(step, answer.value as readonly SavedSnapshotRow[])
          else rows.set(step, answer.value)
        }
        return compareReady({ hospital, parts: { rows, saved }, span: view.span, today: view.today })
      } catch {
        return wanted() ? FAILED : null
      }
    },
    [read],
  )

  // 차례대로 시작한다. 함께 읽는 의원은 LIMIT 곳까지(탭을 바꿔 같은 의원을 이어 읽는 것은 한 곳으로 센다). 한 곳이 끝날 때마다 다음 의원으로
  const pump = useCallback(() => {
    const view = now.current
    if (view === null || stopped.current) return
    for (const hospital of view.list) {
      const key = stateKey(view, hospital.id)
      if (done.current.has(key) || running.current.has(key)) continue
      const busy = new Set(running.current.values())
      if (busy.size >= LIMIT && !busy.has(hospital.id)) return
      running.current.set(key, hospital.id)
      void load(hospital, view).then((state) => {
        running.current.delete(key)
        if (state !== null) {
          done.current.set(key, state)
          show()
        }
        pump()
      })
    }
  }, [load, show])

  useEffect(() => {
    const view: View = { list, tab, span, today }
    now.current = view
    // 셈한 값은 지금 기간 것만 든다(돌아오면 기억에 있는 줄로 다시 셈한다). 실패는 그 의원을 그 탭에서 보는 동안만 남긴다
    const kept = new Set(list.map(({ id }) => stateKey(view, id)))
    const old = [...done.current].filter(([key, state]) => !key.startsWith(periodKey(view)) || (state.kind === 'failed' && !kept.has(key)))
    for (const [key] of old) done.current.delete(key)
    if (old.length > 0) show()
    pump()
    return () => {
      now.current = null
    }
  }, [list, tab, span, today, pump, show])

  const retry = useCallback(() => {
    const failed = [...done.current].filter(([, state]) => state.kind === 'failed')
    if (failed.length === 0) return
    for (const [key] of failed) done.current.delete(key)
    show()
    pump()
  }, [pump, show])

  const byId = useMemo(() => Object.fromEntries(list.map(({ id }) => [id, shown.get(stateKey({ tab, span, today }, id)) ?? WAIT])), [list, shown, tab, span, today])
  const failed = useMemo(() => (missing ? [] : list.filter(({ id }) => byId[id]?.kind === 'failed')), [missing, list, byId])

  return {
    status: missing ? 'missing' : 'ready',
    byId,
    reading: !missing && list.some(({ id }) => byId[id]?.kind === 'wait'),
    failed,
    retry,
  }
}
