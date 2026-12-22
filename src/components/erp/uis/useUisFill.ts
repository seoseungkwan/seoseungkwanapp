'use client'

import { useEffect, useState } from 'react'
import { useUisLink } from '@/components/uispull/UisDoorContext'
import { todayInKorea } from '@/lib/analytics/dates'
import { BridgeError } from '@/lib/bridge/protocol'
import { uisErrorOf } from '@/lib/bridge/uisError'
import { fillProblem, fillResult, missedDays, spanText, type FillResult } from '@/lib/erp/uisRuns'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { UisErpAuto, UisErpRun, UisState } from '@/types/uisDoor'

// ERP 마감 탭 [마감하기]의 상태(spec uis-helper REQ-18114). 도는 것 · 기록은 모두 도우미 상태(uis.state)에서 온다.
// 웹이 부탁한 채우기의 끝은 누른 뒤에 적힌 그 날들의 기록으로 센다. 안 메뉴를 오가도 남게 화면 위(UisErp)가 부른다

/** 부탁한 채우기. seen = 도는 것을 한 번이라도 봤나 */
type Asked = DateRange & { at: number; seen: boolean }

const POLL_MS = 3_000
/** 부탁한 뒤 이만큼 지나도 돌지 않으면 켜지 못한 것으로 본다 */
const START_MS = 60_000

export type FillPhase =
  | { kind: 'idle' }
  /** 이어지지 않았거나 상태를 아직 못 읽음 */
  | { kind: 'gate' }
  | { kind: 'update' }
  /** 자료 불러오기 · 코드 받기가 도는 중 */
  | { kind: 'other'; busy: 'pull' | 'codes' }
  | { kind: 'starting'; span: DateRange }
  | { kind: 'run'; run: NonNullable<UisState['erp']['run']> }
  | { kind: 'end'; span: DateRange; result: FillResult }

export type UisFillHook = {
  today: string
  phase: FillPhase
  headline: string
  runs: readonly UisErpRun[]
  auto: UisErpAuto | null
  span: DateRange
  setSpan(span: DateRange): void
  /** 기간이 틀린 까닭 */
  problem: string | null
  error: ErrorCode | null
  start(span: DateRange): Promise<void>
  stop(): Promise<void>
  openWindow(): Promise<void>
  /** 끝난 알림 · 오류를 닫는다 */
  dismiss(): void
  /** 시간표 바꾸기. 되면 null, 안 되면 번호 */
  saveAuto(auto: UisErpAuto): Promise<ErrorCode | null>
}

const NOTHING: FillResult = { kind: 'stopped', filled: 0, cells: 0, skipped: 0, failed: 0, why: null }
const codeOf = (cause: unknown): ErrorCode => (cause instanceof BridgeError ? uisErrorOf(cause.code) : 'E-UIS-PULL')

export function useUisFill(): UisFillHook {
  const { state, door, status, refresh } = useUisLink()
  const today = todayInKorea()
  const [span, setSpan] = useState<DateRange>({ from: today, to: today })
  const [asked, setAsked] = useState<Asked | null>(null)
  const [error, setError] = useState<ErrorCode | null>(null)

  const ready = state === 'ready' && door !== null
  const erp = status?.erp ?? null
  const run = erp?.run ?? null
  if (asked !== null && !asked.seen && run !== null) setAsked({ ...asked, seen: true })

  const phase = ((): FillPhase => {
    if (status?.update.applying) return { kind: 'update' }
    if (!ready || status === null || erp === null) return { kind: 'gate' }
    if (run !== null) return { kind: 'run', run }
    if (asked !== null) {
      const result = fillResult(erp.runs, asked, asked.at)
      if (result === null && !asked.seen) return { kind: 'starting', span: asked }
      return { kind: 'end', span: asked, result: result ?? NOTHING }
    }
    if (status.busy === 'erp') return { kind: 'starting', span }
    return status.busy === null ? { kind: 'idle' } : { kind: 'other', busy: status.busy }
  })()

  const starting = phase.kind === 'starting' && asked !== null
  useEffect(() => {
    if (!starting) return
    const poll = setInterval(refresh, POLL_MS)
    const giveUp = setTimeout(() => {
      setAsked(null)
      setError('E-AUTO-AGENT')
    }, START_MS)
    return () => {
      clearInterval(poll)
      clearTimeout(giveUp)
    }
  }, [starting, refresh])

  /** 답 없는 명령 하나. 되면 참 */
  const send = async (work: () => Promise<unknown>): Promise<boolean> => {
    setError(null)
    try {
      await work()
      refresh()
      return true
    } catch (cause) {
      setError(codeOf(cause))
      return false
    }
  }

  const start = async (next: DateRange) => {
    if (door === null || fillProblem(next, today) !== null) return
    const at = Date.now()
    setSpan(next)
    setAsked({ from: next.from, to: next.to, at, seen: false })
    if (!(await send(() => door.call('uis.erp.fill', { from: next.from, to: next.to })))) setAsked(null)
  }

  const missed = erp === null ? 0 : missedDays(erp.runs).length
  const headline =
    phase.kind === 'end' && phase.result.kind === 'done' && phase.result.filled > 0
      ? `${spanText(phase.span, today)}을 채웠어요.`
      : missed > 0
        ? `못 채운 날이 ${missed}일 있어요.`
        : erp !== null && erp.runs.length > 0
          ? '못 채운 날이 없어요.'
          : 'ERP 마감일지를 채워요.'

  return {
    today,
    phase,
    headline,
    runs: erp?.runs ?? [],
    auto: erp?.auto ?? null,
    span,
    setSpan,
    problem: fillProblem(span, today),
    error,
    start,
    stop: async () => void (door !== null && (await send(() => door.call('uis.erp.stop', {})))),
    openWindow: async () => void (door !== null && (await send(() => door.call('uis.erp.window', {})))),
    dismiss() {
      setAsked(null)
      setError(null)
    },
    async saveAuto(auto) {
      if (door === null) return 'E-BRIDGE-DISCONNECTED'
      try {
        await door.call('uis.erp.auto', auto)
        refresh()
        return null
      } catch (cause) {
        return codeOf(cause)
      }
    },
  }
}
