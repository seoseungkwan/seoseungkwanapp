'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useReadOnly } from '@/components/shell/viewing'
import { openRevisitPreview, type RevisitPreview } from '@/components/revisit/run/preview'
import { helloGate, runRevisit, type RevisitLane, type RevisitLaneBridge, type RunDeps, type RunOutcome } from '@/components/revisit/run/runRevisit'
import { todayInKorea } from '@/lib/analytics/dates'
import { readLink, readPing, readStatus } from '@/lib/revisit/reply'
import { loadInjectionSettings } from '@/lib/storage/injectionSettings'
import {
  claimRevisitRun,
  linkRevisit,
  listRevisitRuns,
  loadRevisitPlan,
  noteRevisitTest,
  reportRevisitRun,
  saveRevisitSchedule,
  type RevisitSchedule,
} from '@/lib/storage/revisitSync'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { RevisitPlan, RevisitRun, RevisitRxGroup, RevisitTagDraft } from '@/types/revisit'
import { openRunLane, openScreenBridge, takeScreenTurn, type ScreenTurn } from './push/lane'
import { outcomeLine, type LocalRun, type PcInfo, type RunLine } from './push/model'

// 넣기 화면 훅(spec revisit-sync design.md 3-8 useRevisitSync, TASK-15).
// - 읽기: 계획 · 최근 기록 10줄 · 처방 묶음. 30초마다 계획 · 기록을 조용히 다시 읽는다(다른 PC의 넣기도 보이게, 9절). 다시 읽기가 안 되면 있던 값을 둔다
// - 이 PC: 화면에 들어올 때 한 번 hello → revisit.status(옛 판이면 revisit.*를 부르지 않음, AC-9704.4). 보는 중이면 묻지 않는다
// - 통로는 화면 차례(bitLane.enterScreen)를 잡고 연다 — 뒤에서 도는 넣기가 쥐고 있으면 묶음 사이에서 비킬 때까지 기다린다
// - 열쇠 넣기(revisit.link, 기다리는 시간 한도 없음) · 연결 시험(revisit.ping) · 넣기 차례(runRevisit) · 처음 1년 멈추기 · 이어 넣기 · 카드 저장 · 미리 세기
// 화면 쪽은 숫자 · 참거짓 · 오류 번호만 쥔다. 차트번호 → 꼬리표 표 · 사람 줄은 Worker와 도우미 사이에서만 오간다(AC-9719.2)

export const RUNS_SHOWN = 10
export const REREAD_MS = 30_000

/** 이 화면이 통로로 하는 일 */
export type RevisitSyncBusy = 'link' | 'ping' | 'run' | 'stop'

export type RevisitSyncApi = {
  load: 'loading' | 'failed' | 'ready'
  plan: RevisitPlan | null
  runs: RevisitRun[]
  groups: RevisitRxGroup[]
  pc: PcInfo
  readOnly: boolean
  busy: RevisitSyncBusy | null
  local: LocalRun | null
  line: RunLine | null
  /** 열쇠 넣기 · 연결 시험이 멈춤 번호가 아닌 번호로 끝남 */
  actionError: string | null
  /** 남은 시간 계산용(다시 읽을 때 · 진행이 올 때 새로) */
  now: Date
  reload(): Promise<void>
  link(): Promise<void>
  ping(): Promise<void>
  runNow(): Promise<void>
  resumeFirst(): Promise<void>
  stopFirst(): Promise<void>
  saveSchedule(v: RevisitSchedule): Promise<boolean>
  countFor(rule: RevisitTagDraft): Promise<number | null>
  closePreview(): void
}

const ERROR_CODE = /^E-[A-Z0-9-]{1,40}$/
const STOP_CODES = new Set(['E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL'])
// 넣는 PC가 아니라고 나온 끝 — 이 PC를 다시 묻는다
const REPROBE = new Set<RunOutcome['state']>(['nokey', 'other-pc', 'old', 'no-helper'])

/** 번호 꼴이면 그 번호, 아니면 기본 번호(오류 글은 쥐지 않는다) */
function codeOf(x: unknown, fallback: string): string {
  const code = typeof x === 'object' && x !== null ? (x as { code?: unknown }).code : undefined
  return typeof code === 'string' && ERROR_CODE.test(code) ? code : fallback
}
const fail = (code: string) => Object.assign(new Error(code), { code })

/** hello의 막힘 → 번호 */
function gateCode(gate: RunOutcome): string {
  if (gate.state === 'old') return gate.helper ? 'E-HELPER-OLD' : 'E-EXT-OLD'
  if (gate.state === 'no-helper') return 'E-HELPER-MISSING'
  return 'E-BRIDGE-BUSY'
}

/** 처방 묶음 — 조건 판정에 쓰는 id · 이름 · 코드만(저장된 묶음만) */
async function rxGroups(): Promise<RevisitRxGroup[]> {
  return (await listStatsRxGroups()).flatMap(({ id, name, codes }) => (id === null ? [] : [{ id, name, codes }]))
}

/** 병원이 정한 정기 주사. 못 읽으면 던진다(기본값으로 넣지 않는다, spec plan-count AC-14904.4) */
const injections = () => loadInjectionSettings(supabaseBrowser())

/** 이 PC 도우미에 묻기(통로는 부르는 쪽이 닫는다) */
async function askPc(bridge: RevisitLaneBridge): Promise<PcInfo> {
  const hello = await bridge.hello()
  const gate = helloGate(hello)
  if (gate?.state === 'old') {
    return { state: 'old', helper: gate.helper, extension: gate.extension, helperVersion: hello.helperVersion ?? null, extensionVersion: hello.extensionVersion ?? null }
  }
  if (gate !== null) return { state: 'none' }
  try {
    const status = readStatus(await bridge.call('revisit.status', {}))
    return status === null ? { state: 'none' } : { state: 'ready', status }
  } catch {
    return { state: 'none' }
  }
}

export function useRevisitSync(): RevisitSyncApi {
  const readOnly = useReadOnly()
  const [load, setLoad] = useState<RevisitSyncApi['load']>('loading')
  const [plan, setPlan] = useState<RevisitPlan | null>(null)
  const [runs, setRuns] = useState<RevisitRun[]>([])
  const [groups, setGroups] = useState<RevisitRxGroup[]>([])
  const [pc, setPc] = useState<PcInfo>(() => (readOnly ? { state: 'none' } : { state: 'checking' }))
  const [busy, setBusy] = useState<RevisitSyncBusy | null>(null)
  const [local, setLocal] = useState<LocalRun | null>(null)
  const [line, setLine] = useState<RunLine | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())

  const alive = useRef(true)
  const planRef = useRef<RevisitPlan | null>(null)
  const busyRef = useRef<RevisitSyncBusy | null>(null)
  const localRef = useRef<LocalRun | null>(null)
  const stopRef = useRef(false)
  const turns = useRef(new Set<ScreenTurn>())
  const preview = useRef<{ api: RevisitPreview; turn: ScreenTurn } | null>(null)

  const begin = (b: RevisitSyncBusy) => {
    busyRef.current = b
    setBusy(b)
  }
  const finish = () => {
    busyRef.current = null
    if (alive.current) setBusy(null)
  }
  const putLocal = (next: LocalRun | null) => {
    localRef.current = next
    if (alive.current) setLocal(next)
  }

  /** 화면 차례를 잡고 일하고 놓는다 */
  const withTurn = useCallback(async <T>(work: () => Promise<T>): Promise<T> => {
    const turn = takeScreenTurn()
    turns.current.add(turn)
    try {
      await turn.ready
      return await work()
    } finally {
      turn.release()
      turns.current.delete(turn)
    }
  }, [])

  /** 넣기 · 미리 세기 통로. 화면을 떠나면 비킨다 */
  const runLane = useCallback((): RevisitLane => {
    const gone = () => !alive.current
    const lane = openRunLane(gone)
    return { bridge: lane.bridge, worker: lane.worker, yielding: () => gone() || lane.yielding() }
  }, [])

  const reload = useCallback(async () => {
    try {
      const [nextPlan, nextRuns] = await Promise.all([loadRevisitPlan(), listRevisitRuns(RUNS_SHOWN)])
      if (!alive.current) return
      planRef.current = nextPlan
      setPlan(nextPlan)
      setRuns(nextRuns)
      setNow(new Date())
      setLoad('ready')
    } catch {
      if (alive.current) setLoad((was) => (was === 'ready' ? 'ready' : 'failed'))
    }
  }, [])

  const probe = useCallback(async () => {
    if (readOnly) return
    let info: PcInfo
    try {
      info = await withTurn(async () => {
        const bridge = openScreenBridge()
        try {
          return await askPc(bridge)
        } finally {
          bridge.close()
        }
      })
    } catch {
      info = { state: 'none' }
    }
    if (alive.current) setPc(info)
  }, [readOnly, withTurn])

  const closePreview = useCallback(() => {
    const open = preview.current
    preview.current = null
    if (open === null) return
    open.api.close()
    open.turn.release()
    turns.current.delete(open.turn)
  }, [])

  useEffect(() => {
    alive.current = true
    const held = turns.current
    void reload()
    rxGroups().then(
      (next) => {
        if (alive.current) setGroups(next)
      },
      () => undefined,
    )
    void probe()
    const timer = setInterval(() => void reload(), REREAD_MS)
    return () => {
      alive.current = false
      clearInterval(timer)
      closePreview()
      for (const turn of held) turn.release()
      held.clear()
    }
  }, [reload, probe, closePreview])

  const startRun = useCallback(
    async (kind: LocalRun['kind']) => {
      if (readOnly || busyRef.current !== null) return
      closePreview()
      begin('run')
      stopRef.current = false
      setLine(null)
      setActionError(null)
      putLocal({ kind, startedAt: new Date().toISOString(), progress: null, stopping: false })
      const deps: RunDeps = {
        loadPlan: loadRevisitPlan,
        claim: claimRevisitRun,
        report: reportRevisitRun,
        rxGroups,
        injections,
        openLane: runLane,
        stopRequested: () => stopRef.current,
        onProgress: (p) => {
          const was = localRef.current
          if (was === null) return
          putLocal({ ...was, progress: p })
          if (alive.current) setNow(new Date())
          // 처음 1년 상자는 서버 기록으로 그린다 — 묶음이 끝날 때마다 다시 읽는다
          if (kind === 'first' && p.phase === 'push') void reload()
        },
      }
      let outcome: RunOutcome
      try {
        outcome = await withTurn(() => runRevisit(deps, { kind, manual: true }))
      } catch (error) {
        outcome = { state: 'error', code: codeOf(error, 'E-BRIDGE-REJECTED') }
      }
      putLocal(null)
      finish()
      if (!alive.current) return
      setLine(outcomeLine(outcome, kind, new Date().toISOString()))
      await reload()
      if (REPROBE.has(outcome.state)) await probe()
    },
    [readOnly, closePreview, runLane, reload, probe, withTurn],
  )

  const runNow = useCallback(() => startRun('manual'), [startRun])
  const resumeFirst = useCallback(() => startRun('first'), [startRun])

  const link = useCallback(async () => {
    if (readOnly || busyRef.current !== null) return
    closePreview()
    begin('link')
    setActionError(null)
    let saved: { hospital: number; pcTag: string; testedAt: string } | null = null
    try {
      saved = await withTurn(async () => {
        const bridge = openScreenBridge()
        try {
          const hello = await bridge.hello()
          const gate = helloGate(hello)
          if (gate?.state === 'old') {
            if (alive.current) {
              setPc({ state: 'old', helper: gate.helper, extension: gate.extension, helperVersion: hello.helperVersion ?? null, extensionVersion: hello.extensionVersion ?? null })
            }
            return null
          }
          if (gate !== null) throw fail(gateCode(gate))
          // 도우미 창에서 사람이 [저장] · [취소]할 때까지 기다린다(창은 도우미가 10분 뒤 닫음)
          const reply = readLink(await bridge.call('revisit.link', {}))
          if (reply === null) throw fail('E-BRIDGE-BAD-REPLY')
          return reply.saved ? { hospital: reply.hospital, pcTag: reply.pcTag, testedAt: reply.testedAt } : null
        } finally {
          bridge.close()
        }
      })
      if (saved !== null) await linkRevisit(saved.pcTag, saved.hospital)
    } catch (error) {
      saved = null
      if (alive.current) setActionError(codeOf(error, 'E-BRIDGE-REJECTED'))
    } finally {
      finish()
    }
    if (saved === null || !alive.current) return
    setPc({ state: 'ready', status: { v: 1, hasKey: true, hospital: saved.hospital, pcTag: saved.pcTag, testedAt: saved.testedAt } })
    await reload()
    // 열쇠를 저장하면 처음 1년을 이 화면에서 바로 시작한다(이미 끝났으면 서버가 그대로 둠, AC-9704.6)
    if (planRef.current !== null && planRef.current.firstState !== 'done') await startRun('first')
  }, [readOnly, closePreview, withTurn, reload, startRun])

  const ping = useCallback(async () => {
    const pcTag = planRef.current?.pcTag ?? null
    if (readOnly || busyRef.current !== null || pcTag === null) return
    closePreview()
    begin('ping')
    setActionError(null)
    let code: string | null = null
    let note = true
    try {
      await withTurn(async () => {
        const bridge = openScreenBridge()
        try {
          const gate = helloGate(await bridge.hello())
          if (gate !== null) {
            note = false
            throw fail(gateCode(gate))
          }
          if (readPing(await bridge.call('revisit.ping', {})) === null) throw fail('E-BRIDGE-BAD-REPLY')
        } finally {
          bridge.close()
        }
      })
    } catch (error) {
      code = codeOf(error, 'E-BRIDGE-REJECTED')
      // 통로 번호(도우미 없음 · 끊김 · 거절)는 연결 시험 기록으로 적지 않는다
      if (!code.startsWith('E-REVISIT-')) note = false
    }
    if (note) {
      try {
        await noteRevisitTest(pcTag, code)
      } catch {
        code ??= 'E-REVISIT-SAVE'
      }
    }
    finish()
    if (!alive.current) return
    setActionError(code !== null && !STOP_CODES.has(code) ? code : null)
    await reload()
  }, [readOnly, closePreview, withTurn, reload])

  const stopFirst = useCallback(async () => {
    if (readOnly) return
    const mine = localRef.current
    if (mine?.kind === 'first') {
      // 지금 묶음 답을 받은 뒤 멈춘다(넣기 차례가 stopped로 끝 보고)
      stopRef.current = true
      putLocal({ ...mine, stopping: true })
      return
    }
    if (busyRef.current !== null) return
    closePreview()
    begin('stop')
    try {
      // 화면 차례를 잡으면 뒤에서 도는 처음 1년이 묶음 사이에서 비킨다(끝 보고 없이) → 그 기록을 멈춤으로 끝낸다
      await withTurn(async () => {
        const live = (await listRevisitRuns(RUNS_SHOWN)).find((r) => r.kind === 'first' && r.finishedAt === null)
        if (live) await reportRevisitRun({ run: live.id, done: true, stopped: true, error: null, counts: {} })
      })
    } catch (error) {
      if (alive.current) setActionError(codeOf(error, 'E-REVISIT-SAVE'))
    } finally {
      finish()
    }
    if (alive.current) await reload()
  }, [readOnly, closePreview, withTurn, reload])

  const saveSchedule = useCallback(
    async (v: RevisitSchedule) => {
      if (readOnly) return false
      try {
        await saveRevisitSchedule(v)
      } catch {
        return false
      }
      if (alive.current) {
        setPlan((was) => {
          const next = was === null ? was : { ...was, ...v }
          planRef.current = next
          return next
        })
      }
      return true
    },
    [readOnly],
  )

  const countFor = useCallback(
    async (rule: RevisitTagDraft) => {
      if (readOnly || busyRef.current !== null) return null
      let open = preview.current
      if (open === null) {
        const turn = takeScreenTurn()
        turns.current.add(turn)
        const api = openRevisitPreview({ openLane: runLane, rxGroups, injections, today: () => planRef.current?.today ?? todayInKorea() })
        open = { api, turn }
        preview.current = open
      }
      await open.turn.ready
      if (preview.current !== open) return null
      return open.api.count(rule)
    },
    [readOnly, runLane],
  )

  return {
    load,
    plan,
    runs,
    groups,
    pc,
    readOnly,
    busy,
    local,
    line,
    actionError,
    now,
    reload,
    link,
    ping,
    runNow,
    resumeFirst,
    stopFirst,
    saveSchedule,
    countFor,
    closePreview,
  }
}
