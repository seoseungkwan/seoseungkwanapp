'use client'

import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useRef, useState } from 'react'
import { useDesk } from '@/components/shell/role'
import { useViewing } from '@/components/shell/viewing'
import { todayInKorea } from '@/lib/analytics/dates'
import { neutralPhrases } from '@/lib/precheck/memo'
import { sameValue } from '@/lib/precheck/memo/autoFields'
import { emptyState, firstDone } from '@/lib/precheck/memo/autoState'
import type { Phrases } from '@/lib/precheck/memo/types'
import { answerMemoAsk, applyPendingNow, markMemoAutoSeen, readFirstEntered, readMemoAuto, resetMemoAuto, revertMemoAuto, saveFirstBuild, saveTune, type MemoAutoResult } from '@/lib/storage/memoAuto'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { MemoAutoState } from '@/types/memoAuto'
import { askMemoAutoBuild, askMemoAutoTune, sendMemoAutoOn, type ClaimChannel } from './claimLoad'
import type { AnswerOutcome, AutoBandState, RevertOutcome } from './memo/AutoBand'

// 청구 탭 [자료 불러오기]의 메모 설정 저절로 맞추기 차례(specs/memo-auto design.md 0 · 11-1절, REQ-10711).
// beforeCheck(점검 앞): 줄 읽기(깨졌으면 다시 쓴 줄) → memoAutoOn → (켬) pending 넣기 → 병원 문구 읽기 → (켬 · 처음 만든 기록 없음) 진행 '익히기' →
//   readFirstEntered → Worker memoAutoBuild → saveFirstBuild('changed'면 다시 읽어 한 번만 다시). 그다음에야 화면이 새 병원 문구로 점검한다.
// afterCheck(점검 성공 뒤): Worker memoAutoTune → saveTune. 끈 병원은 숫자만 재고 띠가 없다. 데스크 · 관리자 보는 중이면 아무것도 하지 않는다(AC-10711.3).
// 어떤 실패도 불러오기를 막지 않는다: 줄 · 문구를 못 읽거나 만들기 · 저장이 실패하면 지금 설정으로 점검하고 다음 불러오기에 다시 한다(AC-10711.2).
// 여기 오가는 것은 Worker가 만든 틀 글 · 숫자 · 칸 고침과 병원 문구뿐이다(환자 글자 없음). 띠 단추(되돌리기 · 물음 답)가 되면 onChanged로 다시 점검한다

const HOSPITAL_TABLE = 'claim_hospital_settings'

/** 이 화면이 쓰는 것(ClaimScreen) */
export type MemoAuto = {
  /** 점검 앞(새 불러오기마다 한 번). onLearn = 처음 만들기를 시작한다(진행 줄 '지난 메모로 이 병원 쓰는 법 익히기'). 던지지 않는다 */
  beforeCheck(load: number, onLearn?: () => void): Promise<void>
  /** 그 불러오기의 첫 점검이 성공한 뒤 한 번. 던지지 않는다 */
  afterCheck(load: number): Promise<void>
  /** 숨어서 끝낸 점검을 되살릴 때(specs/claim-morning AC-20702.4): 그 띠를 본 사람이 없으므로 서버 기록 · 문구만 읽어 다시 세운다. 던지지 않는다 */
  resume(load: number): Promise<void>
  /** 메모 확인 단계 띠(AutoBand). 보일 것이 없거나 끈 병원이면 null */
  bands: AutoBandState | null
  revert(id: string): Promise<RevertOutcome>
  answer(id: string, pick: 'a' | 'b'): Promise<AnswerOutcome>
  /** 띠 [닫기]: 그 띠의 바뀜 번호를 본 것으로 적는다(실패는 삼킴) */
  close(ids: string[]): void
}

/** 그 불러오기에서 안 것: 기록 · 점검에 쓴(쓸) 병원 문구 · 처음 만들기 결과(failed면 적음 띠도 보이지 않음, AC-10711.2) */
type Session = { load: number; today: string; on: boolean; state: MemoAutoState; phrases: Phrases | null; built: 'none' | 'done' | 'failed' }
type PhrasesAt = { phrases: Phrases | null; at: string | null }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 기록 줄: 없으면 빈 기록(= 켬), 깨졌으면 resetMemoAuto로 다시 쓴 줄. 실패는 던진다 */
async function readState(sb: SupabaseClient, today: string): Promise<MemoAutoState> {
  const read = await readMemoAuto(sb)
  if (read === 'broken') return resetMemoAuto(sb, today)
  return read ?? emptyState()
}

/**
 * 병원 문구와 그 줄의 updated_at(처음 만들기 저장이 '읽은 뒤 바뀌지 않았나'를 보는 값, AC-10708.2). 줄이 없으면 둘 다 null.
 * 읽기 실패 · 모양이 틀리면 던진다. (lib/storage에 updated_at을 함께 주는 읽기가 없어 여기서 한 줄만 읽는다 — 쓰지 않는다)
 */
async function readPhrasesAt(sb: SupabaseClient): Promise<PhrasesAt> {
  const { data, error } = await sb.from(HOSPITAL_TABLE).select('phrases, updated_at').maybeSingle()
  if (error) throw new Error('E-MEMO-AUTO-FAILED')
  if (data === null) return { phrases: null, at: null }
  if (!isRecord(data) || !isRecord(data.phrases) || typeof data.updated_at !== 'string') throw new Error('E-MEMO-AUTO-FAILED')
  return { phrases: data.phrases as Phrases, at: data.updated_at }
}

/** 병원 문구가 기본값뿐인가(줄 없음 또는 [기본 문구로 바로 시작] 값 그대로, AC-10711.5) */
const plainPhrases = (phrases: Phrases | null) => phrases === null || sameValue(phrases, neutralPhrases())

/**
 * 띠 상태(AC-10711.4~.7): 답 안 한 물음 · 경고 · 안 본 저절로 바뀜(처음 만든 묶음 · 기록 줄 밖) · 안 본 처음 만든 묶음 | 적음.
 * 이번 불러오기에 한 번 보인 줄(shown)은 그 뒤 답하거나 되돌리거나 닫아도 띠에 남는다(정했어요 · 되돌렸어요 · 닫았어요 글이 그 자리에 선다). 보일 것이 없으면 null
 */
function bandsOf(s: Session, shown: Set<string>): AutoBandState | null {
  const { state } = s
  const asks = state.asks.filter((ask) => !ask.answer || shown.has(`a:${ask.id}`))
  const warns = state.lastEval?.warns ?? []
  const autos = state.changes.filter((change) => change.who === 'auto' && change.kind !== 'reset' && (!change.seen || shown.has(`c:${change.id}`)))
  const changed = autos.filter((change) => change.group !== 'first')
  const firstChanges = autos.filter((change) => change.group === 'first')
  const firstEval = state.lastEval?.first ?? null
  const first = firstEval && firstChanges.length > 0 ? { eval: firstEval, changes: firstChanges } : null
  const fewCount = state.lastEval?.few
  const few = !firstEval && fewCount !== undefined && s.built !== 'failed' && plainPhrases(s.phrases) ? fewCount : null
  if (asks.length === 0 && warns.length === 0 && changed.length === 0 && first === null && few === null) return null
  for (const ask of asks) shown.add(`a:${ask.id}`)
  for (const change of autos) shown.add(`c:${change.id}`)
  return { asks, warns, changed, first, few }
}

/** 다음에 넣을 것 넣기(AC-10708.3) 뒤 줄을 다시 읽는다. 넣기가 실패하면 그대로(다음 불러오기에 다시), 다시 읽기만 실패하면 넣은 것을 앞에 얹은 기록 */
async function applyNow(sb: SupabaseClient, state: MemoAutoState, today: string): Promise<MemoAutoState> {
  const done = await applyPendingNow(sb, today).catch(() => 'failed' as const)
  if (done === 'failed') return state
  return readState(sb, today).catch(() => ({ ...state, pending: [], changes: [...done.applied, ...state.changes] }))
}

export function useMemoAuto(channel: ClaimChannel, options: { onChanged?(): void } = {}): MemoAuto {
  const desk = useDesk()
  const viewing = useViewing() !== null
  /** 데스크 · 보는 중: 아무것도 하지 않는다. 부르는 쪽 콜백이 바뀌지 않게 ref로 본다 */
  const idle = useRef(false)
  idle.current = desk || viewing
  const onChanged = useRef(options.onChanged)
  onChanged.current = options.onChanged
  const session = useRef<Session | null>(null)
  const shown = useRef(new Set<string>())
  const [bands, setBands] = useState<AutoBandState | null>(null)

  /** 그 불러오기가 아직 마지막이면 띠를 새 기록으로 다시 만든다. 끈 병원은 띠가 없다 */
  const show = useCallback((s: Session) => {
    if (session.current !== s) return
    setBands(s.on ? bandsOf(s, shown.current) : null)
  }, [])

  /** 처음 만들기(AC-10711.1 · .2): 만들기 → 저장('changed'면 줄 · 문구를 다시 읽어 한 번만 다시). 결과는 s에 적는다 */
  const buildFirst = useCallback(
    async (sb: SupabaseClient, s: Session, held: PhrasesAt, replaced: () => boolean) => {
      s.built = 'failed'
      let since: string | null
      try {
        since = await readFirstEntered(sb)
      } catch {
        return
      }
      let readAt = held.at
      for (let attempt = 0; attempt < 2; attempt++) {
        const answer = await askMemoAutoBuild(channel, { load: s.load, phrases: s.phrases, state: s.state, since, today: s.today })
        if (replaced() || !answer.ok || answer.result.kind === 'stopped') return
        const saved = await saveFirstBuild(sb, { readAt, result: answer.result, state: s.state, today: s.today }).catch(() => 'failed' as const)
        if (saved === 'failed') return
        if (saved !== 'changed') {
          s.state = saved.state
          if (saved.phrases) s.phrases = saved.phrases
          s.built = 'done'
          return
        }
        if (attempt > 0) return
        // 그 사이 다른 PC가 병원 문구를 고쳤다: 새 줄 · 새 문구로 한 번만 다시 만든다. 다른 PC가 이미 만들었으면 그만
        try {
          s.state = await readState(sb, s.today)
          const again = await readPhrasesAt(sb)
          s.phrases = again.phrases
          readAt = again.at
        } catch {
          return
        }
        if (firstDone(s.state, s.today)) {
          s.built = 'done'
          return
        }
      }
    },
    [channel],
  )

  const beforeCheck = useCallback(
    async (load: number, onLearn?: () => void) => {
      session.current = null
      shown.current = new Set()
      setBands(null)
      if (idle.current) return
      const replaced = () => channel.lastLoad() !== load
      const today = todayInKorea()
      let sb: SupabaseClient
      let state: MemoAutoState
      try {
        sb = supabaseBrowser()
        state = await readState(sb, today)
      } catch {
        return // 줄을 못 읽으면(SQL 넣기 전 포함) 저절로 맞추기 없이 지금처럼 점검한다
      }
      if (replaced()) return
      sendMemoAutoOn(channel, state.on) // 새 loadStart가 Worker 표시를 지우므로 불러올 때마다 알린다
      if (state.on && state.pending.length > 0) state = await applyNow(sb, state, today)
      let held: PhrasesAt
      try {
        held = await readPhrasesAt(sb)
      } catch {
        return
      }
      if (replaced()) return
      const s: Session = { load, today, on: state.on, state, phrases: held.phrases, built: 'none' }
      if (s.on && !firstDone(state, today)) {
        onLearn?.()
        await buildFirst(sb, s, held, replaced)
      }
      if (replaced()) return
      session.current = s
      show(s)
    },
    [channel, buildFirst, show],
  )

  const afterCheck = useCallback(
    async (load: number) => {
      const s = session.current
      if (!s || s.load !== load || channel.lastLoad() !== load) return
      const answer = await askMemoAutoTune(channel, { load, phrases: s.phrases, state: s.state, on: s.on, today: s.today })
      if (!answer.ok || session.current !== s) return
      let saved: MemoAutoState | 'failed'
      try {
        saved = await saveTune(supabaseBrowser(), answer.result)
      } catch {
        return
      }
      if (saved === 'failed') return
      s.state = saved
      show(s)
    },
    [channel, show],
  )

  const resume = useCallback(
    async (load: number) => {
      if (idle.current) return
      const today = todayInKorea()
      try {
        const sb = supabaseBrowser()
        const state = await readState(sb, today)
        const { phrases } = await readPhrasesAt(sb)
        if (channel.lastLoad() !== load || session.current) return
        const s: Session = { load, today, on: state.on, state, phrases, built: 'none' }
        session.current = s
        show(s)
      } catch {
        // 못 읽으면 띠 없이 둔다: 다음 불러오기에 다시 만든다
      }
    },
    [channel, show],
  )

  /** 단추가 쓴 새 병원 문구 · 기록을 받아 띠를 고치고 다시 점검한다 */
  const take = useCallback(
    (result: MemoAutoResult) => {
      const s = session.current
      if (s) {
        s.state = result.state
        s.phrases = result.phrases
        show(s)
      }
      onChanged.current?.()
    },
    [show],
  )

  const revert = useCallback(
    async (id: string): Promise<RevertOutcome> => {
      try {
        const result = await revertMemoAuto(supabaseBrowser(), id)
        if (typeof result === 'string') return result
        take(result)
        return 'ok'
      } catch {
        return 'failed'
      }
    },
    [take],
  )

  const answer = useCallback(
    async (id: string, pick: 'a' | 'b'): Promise<AnswerOutcome> => {
      try {
        const result = await answerMemoAsk(supabaseBrowser(), id, pick)
        if (result === 'done') return 'done'
        take(result)
        return 'ok'
      } catch {
        return 'failed'
      }
    },
    [take],
  )

  const close = useCallback((ids: string[]) => {
    void Promise.resolve()
      .then(() => markMemoAutoSeen(supabaseBrowser(), ids))
      .catch(() => undefined)
  }, [])

  return { beforeCheck, afterCheck, resume, bands, revert, answer, close }
}
