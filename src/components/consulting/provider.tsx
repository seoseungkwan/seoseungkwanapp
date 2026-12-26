'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { quickRanges } from '@/lib/consulting/period'
import { healthOf } from '@/lib/consulting/signals'
import { lastVisitOf } from '@/lib/consulting/timeline'
import type { ConsultRead } from '@/lib/storage/consulting'
import type { ReportDraft, ScenarioDraft } from '@/lib/storage/consultingNotes'
import type { Clinic, ClinicFacts, ClinicInfo, ClinicInput, ClinicSeries, Compare, ConsultFile, ConsultNotes, CostRow, Health, MonthBoard, Saving, TaskDraft, VisitDraft } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import type { ConsultingBadge } from './ConsultingNav'
import { serverStore, type ConsultingStore } from './store'

// 컨설팅 화면 아홉이 함께 쓰는 자료(spec consulting REQ-13209, design.md §16). consulting/layout.tsx의 틀 안에 한 번만 있어
// 화면을 옮겨도 고른 의원 · 기간 · 읽은 숫자가 그대로다. 처음에 의원 목록 → 430일 숫자 · 의원 정보 → 열두 달 저장본 · 기록을 읽고,
// 긴 기간(800일)과 한 의원 것(저장본 · 주사 · 예약 줄)은 처음 볼 때만 읽는다. 실패는 기억하지 않고 [다시 불러오기]가 실패한 것만 부른다.
// 기록은 저장이 된 뒤에만 목록을 바꾸고, 바뀜 기록처럼 DB가 만드는 줄이 있어 서버 것을 한 번 더 읽는다

const BASE_DAYS = 430 // 1년 전 같은 때 + 앞 4주 · 8주
const LONG_DAYS = 799 // 오늘까지 800일(함수가 받는 가장 긴 기간)
const FACT_MONTHS = 23
const DUE_SOON = 3

export const EMPTY_NOTES: ConsultNotes = { infos: [], costs: [], visits: [], tasks: [], logs: [], savings: [], files: [], scenarios: [], reports: [] }

type ById<T> = Readonly<Record<string, T>>
type Held = { series: ById<ClinicSeries>; facts: ById<ClinicFacts>; months: ById<MonthBoard[]> }
export type Period = { range: DateRange; compare: Compare }
export type LongState = 'loading' | 'ready' | 'failed'
/** 다른 화면에 넘기는 것: 볼 과제 · 볼 방문 · 새로 적을 과제의 첫 값. 받은 화면이 쓰고 give(null)로 비운다 */
export type Handoff = { task?: string; visit?: string; draft?: Partial<TaskDraft> & Pick<TaskDraft, 'clinicId' | 'title'> }
type Status = 'loading' | 'ready' | 'failed' | 'missing'

export type Consulting = {
  today: string
  store: ConsultingStore
  /** loading = 첫 숫자를 읽는 중 · failed = 하나도 못 읽음 · missing = 읽기 함수가 DB에 없음(SQL 전) */
  status: Status
  clinics: Clinic[]
  /** 숫자를 읽은 의원만 있다 */
  inputs: ById<ClinicInput>
  health: ById<Health>
  /** 아직 읽는 것. months · notes는 숫자가 보인 뒤에도 이어질 수 있다 */
  reading: { numbers: boolean; months: boolean; notes: boolean }
  /** 숫자를 못 읽은 의원 */
  failed: string[]
  monthsFailed: string[]
  notesFailed: boolean
  /** 못 읽은 것만 다시 */
  retry: () => void
  notes: ConsultNotes
  picked: Clinic | null
  pick: (id: string) => void
  period: Period
  setPeriod: (period: Period) => void
  long: ById<LongState>
  /** 긴 기간을 읽는다(한 번만). 답: 읽었는지. inputs는 그 바로 뒤 그림에서 긴 것으로 바뀐다 */
  needLong: (id: string) => Promise<boolean>
  save: ReturnType<typeof makeSave>
  badge: ConsultingBadge
  handoff: Handoff | null
  give: (hand: Handoff | null) => void
  memory: Map<string, Promise<unknown>>
  /** 화면을 옮겨도 남는 적던 글(useKept) */
  kept: Kept
}

type Kept = { values: Map<string, unknown>; listeners: Set<() => void> }

const Context = createContext<Consulting | null>(null)

export function useConsulting(): Consulting {
  const value = useContext(Context)
  if (value === null) throw new Error('ConsultingProvider 안에서만 쓴다')
  return value
}

// ── 저장 ─────────────────────────────────────────────────

type Write = <T>(run: () => Promise<T>, patch: (notes: ConsultNotes, saved: T) => ConsultNotes) => Promise<T>
/** 같은 줄이면 그 자리에서 바꾸고 없으면 맨 앞에 */
const put = <T,>(list: readonly T[], row: T, same: (one: T) => boolean): T[] => (list.some(same) ? list.map((one) => (same(one) ? row : one)) : [row, ...list])
const without = <T extends { id: string | number }>(list: readonly T[], id: string): T[] => list.filter((one) => one.id !== id)

function makeSave(store: ConsultingStore, write: Write) {
  return {
    info: (info: ClinicInfo) => write(() => store.saveInfo(info), (n, row) => ({ ...n, infos: put(n.infos, row, (o) => o.id === row.id) })),
    cost: (cost: CostRow) => write(() => store.saveCost(cost), (n, row) => ({ ...n, costs: put(n.costs, row, (o) => o.id === row.id && o.month === row.month) })),
    deleteCost: (clinicId: string, month: string) => write(() => store.deleteCost(clinicId, month), (n) => ({ ...n, costs: n.costs.filter((o) => !(o.id === clinicId && o.month === month)) })),
    visit: (draft: VisitDraft) => write(() => store.saveVisit(draft), (n, row) => ({ ...n, visits: put(n.visits, row, (o) => o.id === row.id) })),
    deleteVisit: (id: string) => write(() => store.deleteVisit(id), (n) => ({ ...n, visits: without(n.visits, id) })),
    task: (draft: TaskDraft) => write(() => store.saveTask(draft), (n, row) => ({ ...n, tasks: put(n.tasks, row, (o) => o.id === row.id) })),
    deleteTask: (id: string) => write(() => store.deleteTask(id), (n) => ({ ...n, tasks: without(n.tasks, id) })),
    taskNote: (note: { clinicId: string; taskId: string; note: string }) => write(() => store.addTaskNote(note), (n, row) => ({ ...n, logs: put(n.logs, row, (o) => o.id === row.id) })),
    saving: (saving: Saving) => write(() => store.saveSaving(saving), (n, row) => ({ ...n, savings: put(n.savings, row, (o) => o.taskId === row.taskId && o.month === row.month) })),
    deleteSaving: (taskId: string, month: string) => write(() => store.deleteSaving(taskId, month), (n) => ({ ...n, savings: n.savings.filter((o) => !(o.taskId === taskId && o.month === month)) })),
    scenario: (draft: ScenarioDraft) => write(() => store.saveScenario(draft), (n, row) => ({ ...n, scenarios: put(n.scenarios, row, (o) => o.id === row.id) })),
    deleteScenario: (id: string) => write(() => store.deleteScenario(id), (n) => ({ ...n, scenarios: without(n.scenarios, id) })),
    report: (draft: ReportDraft) =>
      write(() => store.saveReport(draft), (n, row) => {
        // 목록에는 본문을 두지 않는다(열 때 따로 읽는다)
        const head = { id: row.id, clinicId: row.clinicId, month: row.month, audience: row.audience, title: row.title, ai: row.ai, createdAt: row.createdAt }
        return { ...n, reports: put(n.reports, head, (o) => o.id === head.id) }
      }),
    deleteReport: (id: string) => write(() => store.deleteReport(id), (n) => ({ ...n, reports: without(n.reports, id) })),
    file: (input: Parameters<ConsultingStore['uploadFile']>[0]) => write(() => store.uploadFile(input), (n, row) => ({ ...n, files: put(n.files, row, (o) => o.id === row.id) })),
    deleteFile: (file: ConsultFile) => write(() => store.deleteFile(file), (n) => ({ ...n, files: without(n.files, file.id) })),
  }
}

// ── 자료 ─────────────────────────────────────────────────

const failedRead = (ids: readonly string[]): ConsultRead<never> => ({ ok: {}, failed: [...ids], code: 'E-CONSULT-READ', missing: false })

export function ConsultingProvider({ today, store = serverStore, children }: { today: string; store?: ConsultingStore; children: ReactNode }) {
  const [clinics, setClinics] = useState<Clinic[] | null>(null)
  const [held, setHeld] = useState<Held>({ series: {}, facts: {}, months: {} })
  const [status, setStatus] = useState<Status>('loading')
  const [reading, setReading] = useState({ numbers: true, months: true, notes: true })
  const [failed, setFailed] = useState<string[]>([])
  const [monthsFailed, setMonthsFailed] = useState<string[]>([])
  const [notes, setNotes] = useState<ConsultNotes | null>(null)
  const [notesFailed, setNotesFailed] = useState(false)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [period, setPeriod] = useState<Period>(() => ({ range: quickRanges(today).find((q) => q.id === 'd30')!.range, compare: { kind: 'prev' } }))
  const [long, setLong] = useState<ById<LongState>>({})
  const [memory] = useState(() => new Map<string, Promise<unknown>>())
  const [kept] = useState((): Kept => ({ values: new Map(), listeners: new Set() }))

  const alive = useRef(true)
  const version = useRef(0) // 저장할 때마다 오른다: 저장보다 먼저 떠난 읽기 답이 새 목록을 덮지 않게
  const asked = useRef(new Map<string, Promise<boolean>>()) // 긴 기간을 이미 부른 의원

  const readNumbers = useCallback(
    async (ids: readonly string[], all: readonly string[]) => {
      setReading((now) => ({ ...now, numbers: true }))
      const month = monthOf(today)
      const [series, facts] = await Promise.all([
        store.series(ids, addDays(today, -BASE_DAYS), today).catch(() => failedRead(ids)),
        store.facts(ids, monthRange(addMonths(month, -FACT_MONTHS)).from, monthRange(addMonths(month, 1)).to).catch(() => failedRead(ids)),
      ])
      if (!alive.current) return
      const bad = ids.filter((id) => !(id in series.ok) || !(id in facts.ok))
      setHeld((now) => ({ ...now, series: { ...now.series, ...series.ok }, facts: { ...now.facts, ...facts.ok } }))
      setFailed(bad)
      setReading((now) => ({ ...now, numbers: false }))
      setStatus(bad.length < all.length || all.length === 0 ? 'ready' : series.missing || facts.missing ? 'missing' : 'failed')
    },
    [store, today],
  )
  const readMonths = useCallback(
    async (ids: readonly string[]) => {
      setReading((now) => ({ ...now, months: true }))
      const months = await store.months(ids).catch(() => failedRead(ids))
      if (!alive.current) return
      setHeld((now) => ({ ...now, months: { ...now.months, ...months.ok } }))
      setMonthsFailed(months.failed)
      setReading((now) => ({ ...now, months: false }))
    },
    [store],
  )
  const readNotes = useCallback(async () => {
    const at = version.current
    try {
      const fresh = await store.notes()
      if (!alive.current || at !== version.current) return
      setNotes(fresh)
      setNotesFailed(false)
    } catch {
      // 저장 뒤에 다시 읽다가 실패한 것이면 보이던 목록을 그대로 둔다
      if (alive.current && at === version.current) setNotesFailed(true)
    }
    if (alive.current) setReading((now) => ({ ...now, notes: false }))
  }, [store])
  const readAll = useCallback(async () => {
    setStatus('loading')
    void readNotes()
    let list: Clinic[]
    try {
      list = await store.clinics()
    } catch {
      if (alive.current) setStatus('failed')
      return
    }
    if (!alive.current) return
    const ids = list.map((c) => c.id)
    setClinics(list)
    // 달 저장본은 무거워 숫자가 보인 뒤에 읽는다
    await readNumbers(ids, ids)
    if (alive.current) await readMonths(ids)
  }, [store, readNotes, readNumbers, readMonths])

  useEffect(() => {
    alive.current = true
    void readAll()
    return () => {
      alive.current = false
    }
  }, [readAll])

  const retry = useCallback(() => {
    if (clinics === null) return void readAll()
    const ids = clinics.map((c) => c.id)
    if (failed.length > 0) {
      if (failed.length === ids.length) setStatus('loading')
      void readNumbers(failed, ids)
    }
    if (monthsFailed.length > 0) void readMonths(monthsFailed)
    if (notesFailed) {
      setReading((now) => ({ ...now, notes: true }))
      void readNotes()
    }
  }, [clinics, failed, monthsFailed, notesFailed, readAll, readNumbers, readMonths, readNotes])

  const needLong = useCallback(
    (id: string) => {
      const before = asked.current.get(id)
      if (before !== undefined) return before
      setLong((now) => ({ ...now, [id]: 'loading' }))
      const reading = store
        .series([id], addDays(today, -LONG_DAYS), today)
        .catch(() => failedRead([id]) as ConsultRead<ClinicSeries>)
        .then((answer) => {
          const series = answer.ok[id]
          if (!alive.current) return false
          if (series === undefined) asked.current.delete(id)
          else setHeld((now) => ({ ...now, series: { ...now.series, [id]: series } }))
          setLong((now) => ({ ...now, [id]: series === undefined ? 'failed' : 'ready' }))
          return series !== undefined
        })
      asked.current.set(id, reading)
      return reading
    },
    [store, today],
  )

  const save = useMemo(() => {
    const write: Write = async (run, patch) => {
      const saved = await run()
      version.current++
      if (alive.current) setNotes((now) => patch(now ?? EMPTY_NOTES, saved))
      void readNotes()
      return saved
    }
    return makeSave(store, write)
  }, [store, readNotes])

  const list = useMemo(() => clinics ?? [], [clinics])
  const book = notes ?? EMPTY_NOTES
  const inputs = useMemo(() => {
    const out: Record<string, ClinicInput> = {}
    for (const clinic of list) {
      const { series, facts } = { series: held.series[clinic.id], facts: held.facts[clinic.id] }
      if (series === undefined || facts === undefined) continue
      const costs = book.costs.filter((c) => c.id === clinic.id).sort((a, b) => (a.month < b.month ? -1 : 1))
      out[clinic.id] = { clinic, series, facts, months: held.months[clinic.id] ?? [], info: book.infos.find((i) => i.id === clinic.id) ?? null, costs, today }
    }
    return out
  }, [list, held, book.costs, book.infos, today])
  const health = useMemo(() => {
    const out: Record<string, Health> = {}
    for (const input of Object.values(inputs)) {
      const { id } = input.clinic
      const overdue = book.tasks.filter((t) => t.clinicId === id && t.priority === 'high' && t.status !== 'done' && t.status !== 'dropped' && t.due !== null && t.due < today).length
      out[id] = healthOf(input, { overdue, lastVisit: lastVisitOf(book.visits, id, today)?.day ?? null })
    }
    return out
  }, [inputs, book.tasks, book.visits, today])

  const badge = useMemo((): ConsultingBadge => {
    const last = addDays(today, DUE_SOON)
    const n = book.tasks.filter((t) => t.status !== 'done' && t.status !== 'dropped' && t.due !== null && t.due <= last).length
    return n > 0 ? { '/consulting/work': n } : {}
  }, [book.tasks, today])
  const [handoff, give] = useState<Handoff | null>(null)
  const picked = list.find((c) => c.id === pickedId) ?? list.find((c) => c.own) ?? list[0] ?? null

  const value: Consulting = {
    today, store, status, clinics: list, inputs, health, reading, failed, monthsFailed, notesFailed, retry, notes: book,
    picked, pick: setPickedId, period, setPeriod, long, needLong, save, badge, handoff, give, memory, kept,
  }
  return <Context.Provider value={value}>{children}</Context.Provider>
}

// ── 처음 볼 때만 읽는 것 ──────────────────────────────────────

/** 한 의원의 800일 숫자. 다 읽으면 inputs[id].series가 긴 것으로 바뀐다. 실패하면 'failed'(needLong으로 다시) */
export function useLong(id: string | null): LongState {
  const { long, needLong, inputs } = useConsulting()
  const known = id !== null && id in inputs
  useEffect(() => {
    if (id !== null && known && long[id] === undefined) void needLong(id)
  }, [id, known, long, needLong])
  return (id === null ? undefined : long[id]) ?? 'loading'
}

/** 적던 것을 틀이 떠 있는 동안 기억하는 상태: 다른 컨설팅 화면에 다녀와도 남고, 새로 고치면 사라진다.
 *  부품이 아니라 틀이 쥐므로, 저장하는 사이 화면을 옮겨도 늦게 온 결과(번호)가 남고 돌아온 화면에도 보인다 */
export function useKept<T>(key: string, first: () => T): [T, Dispatch<SetStateAction<T>>] {
  const { values, listeners } = useConsulting().kept
  const [start] = useState(first)
  const read = () => (values.has(key) ? (values.get(key) as T) : start)
  const listen = useCallback(
    (told: () => void) => {
      listeners.add(told)
      return () => void listeners.delete(told)
    },
    [listeners],
  )
  const value = useSyncExternalStore(listen, read, read)
  const set: Dispatch<SetStateAction<T>> = (next) => {
    values.set(key, typeof next === 'function' ? (next as (old: T) => T)(read()) : next)
    for (const told of [...listeners]) told()
  }
  return [value, set]
}

/** 적어 둔 기록(방문 · 과제 · 비용)을 읽었는가. 못 읽은 것을 '없음 · 모름'이라 하지 않으려고 본다 */
export function useNotesState(): 'loading' | 'failed' | 'ready' {
  const { notes, reading } = useConsulting()
  return notes !== EMPTY_NOTES ? 'ready' : reading.notes ? 'loading' : 'failed'
}

export type Asked<T> = ({ state: 'loading'; value: null } | { state: 'failed'; value: null } | { state: 'ready'; value: T }) & { retry: () => void }

/** 열쇠마다 한 번만 부르고 틀이 떠 있는 동안 기억한다(같은 열쇠 = 같은 답). 실패는 기억하지 않는다. key null = 부르지 않음 */
export function useAsked<T>(key: string | null, run: () => Promise<T>): Asked<T> {
  const { memory } = useConsulting()
  const [answer, setAnswer] = useState<{ key: string; state: 'ready'; value: T } | { key: string; state: 'failed'; value: null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const latest = useRef(run)
  useEffect(() => {
    latest.current = run
  })
  useEffect(() => {
    if (key === null) return
    let live = true
    let promise = memory.get(key) as Promise<T> | undefined
    if (promise === undefined) {
      promise = latest.current()
      memory.set(key, promise)
      promise.catch(() => memory.delete(key))
    }
    promise.then(
      (value) => live && setAnswer({ key, state: 'ready', value }),
      () => live && setAnswer({ key, state: 'failed', value: null }),
    )
    return () => {
      live = false
    }
  }, [key, attempt, memory])
  const retry = useCallback(() => {
    setAnswer(null)
    setAttempt((n) => n + 1)
  }, [])
  if (answer === null || answer.key !== key) return { state: 'loading', value: null, retry }
  return answer.state === 'ready' ? { state: 'ready', value: answer.value, retry } : { state: 'failed', value: null, retry }
}
