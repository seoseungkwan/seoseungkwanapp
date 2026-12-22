'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { todayInKorea } from '@/lib/analytics/dates'
import type { LearnRule, Phrases } from '@/lib/precheck/memo'
import { learnName, whenCount, type AutoRule, type StyleChange } from '@/lib/precheck/memo/learn'
import {
  addLearnKinds,
  applyStyleChange,
  dropLearnWaits,
  noteLearnDone,
  revertLearned,
  saveDrugChoice,
  saveLearnEdit,
  saveLearned,
  undoLearnEdit,
  type LearnedChange,
  type LearnedPatch,
  type LearnedResult,
  type LearnEditResult,
  type LearnUndo,
} from '@/lib/storage/claimSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ValueKind } from '@/types/memoAuto'
import type { DrugHoleAsk, FirstLearnKind, LearnLineView, PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import type { ClaimWorker } from '../claimLoad'
import { styleLearnable, type DialogSave, type LearnDraft } from '../rows/LearnDialog'
import type { DrugPick } from '../rows/MemoDetail'

// 메모 단계의 학습 저장(claim-learn design.md 5-1·6·7절, claim-memo-tune design.md 7-1). Worker가 보낸 learnAuto·learnDraft·firstLearn·learnUsed·drugHole을 듣고 저장 함수(lib/storage/claimSettings)를 부른다.
// 환자 줄 화면(components/claim/rows)은 저장 함수를 부르지 않는다: 학습 창·처음 학습·약 단추는 고른 것만 올리고 여기가 저장한다.
// 저장한 학습·후보는 서버 병원 문구의 learned·learnWait 칸뿐이다(환자 이름·차트번호·날짜·차트 원문은 그 모양에 없다).
// 학습 쪽 저장(후보·학습·남은 확인) 뒤에는 다시 점검하지 않고 onLearning으로 새 학습 쪽을 넘긴다(위가 Worker에 learnRules, AC-9409.3).
// 모양 고침 [모든 메모에]·약 [앞으로도]는 문구가 바뀌므로 onSaved로 위(ClaimScreen)가 다시 점검한다
// 11-29 오후(claim-memo-tune design.md 11-6): learnAuto의 reverted(되돌림으로 끌 학습)는 saveLearnEdit에 싣고, autoOff(저절로 학습 끔)면 회색 띠(phase autoOff, [학습하기] = 학습 창).
// learnUsed의 dropWaits(반대 증거로 지울 후보)는 dropLearnWaits로 한 번 쓰고, 끝냄 기록과 함께 끝난 뒤 onLearning을 한 번 부른다
// memo-auto(design.md 11-3, REQ-10712): 저절로 맞추기를 켠 병원의 learnAuto는 후보(seen) 대신 ask(지금 학습할 줄)를 싣는다. 그때 띠는 ask(저장 없음) —
// [앞으로도 이렇게] = 지금 바로 학습 길(saveLearned({ add: ask }) → onLearning, 사람 적기는 저장소가 함) → askSaved, [이번만] = 저장 없이 askOnce.
// 함께 온 잇달아 고침 · 되돌림은 지금처럼 saveLearnEdit로 쓴 뒤 ask 띠로 돌아온다. valueKinds(값만 고친 줄 종류)는 띠 덧붙임에 싣는다(있을 때만)

/** 모양 고침 물음 하나의 고름(AC-9303.2): 아직 · 모든 메모에 됨 · 이 학습만 됨 · 저장 못 함 · 이번만(레벨 글자 띄어쓰기, 아무것도 저장하지 않고 닫음, claim-memo-tune AC-9402.3) */
export type StyleState = { change: StyleChange; state: 'ask' | 'all' | 'line' | 'failed' | 'skip' }
/**
 * 띠에 싣는 것: 개인정보라 학습하지 않은 줄 수 · 모양 고침 물음 · 줄 보기(그 진료 글, 화면에만) · 값만 고친 줄 수 · 잇달아 고침으로 끈 학습 이름 ·
 * 원래 글로 되돌려 끈 학습 이름(claim-memo-tune AC-9416.5, 저장 결과 reverted의 저장된 이름. 끈 것이 있을 때만 칸이 있다) ·
 * 값만 고친 줄의 칸 종류(memo-auto AC-10712.4, 있을 때만 칸이 있다)
 */
export type BandNote = { personal: number; styles: StyleState[]; lines: LearnLineView[]; valueOnly: number; off: string[]; reverted?: string[]; valueKinds?: ValueKind[] }
/**
 * 학습 띠(claim-learn AC-9301.1·AC-9301.2·AC-9301.5·AC-9301.6, claim-memo-tune AC-9403.1·AC-9403.2·AC-9404.7·AC-9406.3·AC-9408.1·AC-9415.4·AC-9416.5). 그 진료(visitKey)의 상세에만 보인다.
 * saving 저장 중 · waiting 후보로 적음 · learned 학습함 · autoOff 저절로 학습이 꺼져 학습할 줄을 학습하지 않음(회색 띠) · note 학습·후보는 없고 덧붙임만 ·
 * failed 저장 못 함 · once [이번만 고친 거예요] 됨 · saved 학습 창 [저장] 됨.
 * memo-auto(AC-10712.1~.3): ask '고친 대로 앞으로도 쓸까요?'(ask = [앞으로도 이렇게]로 학습할 줄) · askSaved [앞으로도 이렇게] 됨 · askOnce [이번만] 됨
 */
export type LearnBand =
  | ({ visitKey: string; phase: 'saving' | 'waiting' | 'learned' | 'autoOff' | 'note' | 'askSaved' | 'askOnce' } & BandNote)
  | ({ visitKey: string; phase: 'ask'; ask: AutoRule[] } & BandNote)
  | ({ visitKey: string; phase: 'failed'; code: 'E-LEARN-SAVE' | 'E-LEARN-PERSONAL' } & BandNote)
  | { visitKey: string; phase: 'once' | 'saved' }
export type LearnDialogState = { draft: LearnDraft; saving: boolean; error: 'E-LEARN-SAVE' | 'E-LEARN-PERSONAL' | null }
export type FirstLearnState = { total: number; kinds: FirstLearnKind[] }
/** '약 앞으로도' 띠(claim-memo-tune AC-9413.2~AC-9413.4): ask 물음 · saving 저장 중 · saved 저장함 · failed 저장 못 함 */
export type DrugBand = { visitKey: string; ask: DrugHoleAsk; phase: 'ask' | 'saving' | 'saved' | 'failed' }

type Listener = (data: PrecheckToScreen) => void
type LearnWorker = Pick<ClaimWorker, 'postMessage' | 'addEventListener'>

/** Worker 하나에 message 듣기 하나(ClaimChannel이 이 메시지들을 나르지 않는다). 그 위에서 화면마다 듣고 그만 듣는다 */
const hubs = new WeakMap<object, Set<Listener>>()
function listen(worker: LearnWorker, fn: Listener): () => void {
  let hub = hubs.get(worker)
  if (!hub) {
    const listeners = new Set<Listener>()
    hub = listeners
    hubs.set(worker, listeners)
    worker.addEventListener('message', (event) => {
      const data = (event as MessageEvent<PrecheckToScreen>).data
      for (const each of [...listeners]) each(data)
    })
  }
  hub.add(fn)
  return () => {
    hub.delete(fn)
  }
}

/**
 * 마지막 학습 쪽 저장의 되돌릴 재료. added·before는 학습 창 [저장]이 바꿀 것(더한 학습 번호·학습이 된 학습의 바꾸기 전 값)이다.
 * now = 바로 학습(saveLearned → revertLearned) · edit = 고침 한 번(saveLearnEdit → undoLearnEdit)
 */
type Saved = { visitKey: string; added: string[]; before: LearnRule[] } & ({ how: 'now' } | { how: 'edit'; undo: LearnUndo })
const sameStyle = (a: StyleChange, b: StyleChange) => a.field === b.field && a.from === b.from && a.to === b.to
const EMPTY_NOTE: BandNote = { personal: 0, styles: [], lines: [], valueOnly: 0, off: [] }
const noteOf = (band: LearnBand | null, visitKey: string): BandNote =>
  band && band.visitKey === visitKey && 'styles' in band
    ? {
        personal: band.personal,
        styles: band.styles,
        lines: band.lines,
        valueOnly: band.valueOnly,
        off: band.off,
        ...(band.reverted ? { reverted: band.reverted } : {}),
        ...(band.valueKinds ? { valueKinds: band.valueKinds } : {}),
      }
    : EMPTY_NOTE

/** 새 learnAuto 칸(claim-memo-tune design.md 6-1·11-4). 옛 칸(add·update·how)은 읽지 않는다: 칸이 없으면 빈 값 */
type AutoFields = {
  now?: boolean
  seen?: AutoRule[]
  misses?: string[]
  sameVisit?: string[]
  valueOnly?: number
  lines?: LearnLineView[]
  style?: StyleChange[]
  personal?: number
  reverted?: string[]
  autoOff?: boolean
  /** memo-auto(design.md 7절): 저절로 맞추기를 켠 병원의 '앞으로도 이렇게' 재료 · 값만 고친 줄 종류 */
  ask?: AutoRule[]
  valueKinds?: ValueKind[]
}
/** 고침 한 번의 저장 재료(saveLearnEdit). reverted는 끌 학습이 있을 때만 싣는다(칸이 없는 메시지는 지금 그대로) */
type EditInput = { seen: AutoRule[]; misses: string[]; sameVisit: string[]; reverted?: string[] }
const listOf = <T,>(value: readonly T[] | undefined): T[] => (Array.isArray(value) ? [...value] : [])
/** 저장된 학습 번호 → 그 학습의 저장된 이름(모르는 번호는 뺀다) */
const namesOf = (ids: readonly string[], rules: readonly LearnRule[]): string[] => ids.flatMap((id) => rules.filter((rule) => rule.id === id).map((rule) => rule.name))
/** 된 고침 한 번(saveLearnEdit)의 결과 */
type EditDone = Extract<LearnEditResult, { ok: true }>
const rulesIn = (phrases: Phrases): LearnRule[] => (Array.isArray(phrases.learned) ? phrases.learned : [])
/** 고침 한 번이 끈 학습의 띠 이름(잇달아 고침 off·되돌림 reverted, 되돌림은 있을 때만). rules에서 꺼져 있는 것만(다시 켜진 것은 뺀다) */
const offNote = (done: EditDone, rules: readonly LearnRule[]): { off: string[]; reverted?: string[] } => {
  const stillOff = (ids: readonly string[]) => namesOf(ids.filter((id) => rules.some((rule) => rule.id === id && !rule.on)), rules)
  const reverted = stillOff(listOf(done.reverted))
  return { off: stillOff(done.off), ...(reverted.length > 0 ? { reverted } : {}) }
}
/** 띠 덧붙임의 꺼짐 이름을 새로 둔다(되돌림 이름은 새 값에 있을 때만: 앞 실패 띠의 이름이 남지 않게) */
const withOffs = (note: BandNote, offs: { off: string[]; reverted?: string[] }): BandNote => ({
  personal: note.personal,
  styles: note.styles,
  lines: note.lines,
  valueOnly: note.valueOnly,
  ...offs,
  ...(note.valueKinds ? { valueKinds: note.valueKinds } : {}),
})
/**
 * 고침 한 번(되돌림·잇달아 고침)과 이어 한 바로 학습을 함께 되돌릴 재료(claim-memo-tune AC-9416.4): 손댄 학습은 먼저 손댄 때의 그 전 값, 더한 학습은 둘 다.
 * 바로 학습이 지운 같은 자리 후보는 지금 바로 학습처럼 되살리지 않는다
 */
const joinUndo = (undo: LearnUndo, now: { added: readonly string[]; before: readonly LearnRule[] }): LearnUndo => ({
  rules: [...undo.rules, ...now.before.filter((rule) => !undo.rules.some((old) => old.id === rule.id) && !undo.added.includes(rule.id))],
  added: [...undo.added, ...now.added],
  waits: undo.waits,
  waitAdded: undo.waitAdded,
})

/**
 * 모양 고침 [모든 메모에](AC-9303.2): 그 설정 칸 하나만 저장한다. 서버 값을 다시 읽어 그 칸만 바꾸는 일은 학습 저장과 같은 줄에 서는 applyStyleChange가 한다
 * (학습 저장·끝냄 기록과 겹쳐도 서로 바꾼 칸을 덮지 않는다, 다른 칸·상병 연결표는 그대로)
 */
const applyStyle = async (change: StyleChange): Promise<boolean> => (await applyStyleChange(supabaseBrowser(), change)) === 'ok'

/** 끝냄 기록을 건너뛸까(AC-9406.6): 아는 학습이 모두 오늘 쓰였고 남은 확인 0·잇달아 고침 없음이면 쓸 것이 없다. 모르는 번호가 있으면 부른다 */
function allNoted(ids: readonly string[], learned: readonly LearnRule[], today: string): boolean {
  return ids.every((id) => {
    const rule = learned.find((item) => item.id === id)
    return rule !== undefined && rule.used === today && rule.left === 0 && rule.miss === undefined
  })
}

export function useLearned({
  worker,
  onSaved,
  onLearning,
  onDrugHole,
  learned = [],
}: {
  worker: LearnWorker
  /** 문구가 바뀐 저장(모양 고침 [모든 메모에]·약 [앞으로도]): 위가 다시 점검한다 */
  onSaved(): void
  /** 학습 쪽 저장(후보·학습·남은 확인, AC-9409.3): 저장 뒤 서버 병원 문구(모르면 null — 위가 다시 읽는다). 위가 Worker에 learnRules로 넘긴다 */
  onLearning?(phrases: Phrases | null): void
  /** [약 확인] 답(drugHole)이 왔다: Worker가 그 메모를 다시 만들어 저장했으니 위가 메모를 다시 묻는다 */
  onDrugHole?(): void
  /** 지금 아는 학습 목록(끝냄 기록 건너뛰기, AC-9406.6) */
  learned?: readonly LearnRule[]
}) {
  const [band, setBand] = useState<LearnBand | null>(null)
  const [dialog, setDialog] = useState<LearnDialogState | null>(null)
  const [first, setFirst] = useState<FirstLearnState | null>(null)
  const [drugBand, setDrugBand] = useState<DrugBand | null>(null)
  const mounted = useRef(true)
  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  const onLearningRef = useRef(onLearning)
  onLearningRef.current = onLearning
  const onDrugHoleRef = useRef(onDrugHole)
  onDrugHoleRef.current = onDrugHole
  const learnedRef = useRef(learned)
  learnedRef.current = learned
  const saved = useRef<Saved | null>(null)
  /** [다시 저장]이 다시 할 일(마지막 학습 쪽 저장 또는 되돌리기) */
  const again = useRef<(() => Promise<void>) | null>(null)
  /**
   * 고침 차례(learnAuto 하나마다 하나 늘린다). 저장은 학습 저장 줄에 차례로 서서 앞 고침의 두 번째 쓰기가 새 고침보다 늦게 끝날 수 있다:
   * 그때 늦은 결과는 쓰기·onLearning만 하고 띠·되돌릴 재료·[다시 저장]은 새 고침 것을 두고 덮지 않는다
   */
  const turn = useRef(0)
  /** 학습 창 재료를 물은 진료 · 모양 고침 [이 학습만]으로 재료를 물은 진료와 그 물음 · [약 확인] 단추를 누른 진료 */
  const draftFor = useRef<string | null>(null)
  const styleFor = useRef<{ visitKey: string; change: StyleChange } | null>(null)
  const drugFor = useRef<string | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const post = useCallback((message: Extract<PrecheckFromScreen, { type: 'learnDraft' | 'firstLearn' | 'drugHole' }>) => worker.postMessage(message, []), [worker])

  /** 띠의 모양 고침 한 줄의 고름을 바꾼다(그 진료 띠일 때만) */
  const setStyle = (visitKey: string, change: StyleChange, state: StyleState['state']) =>
    setBand((now) => (now && now.visitKey === visitKey && 'styles' in now ? { ...now, styles: now.styles.map((item) => (sameStyle(item.change, change) ? { ...item, state } : item)) } : now))

  /**
   * 바로 학습(처음 학습 [고치기], claim-memo-tune AC-9403.7): 후보 없이 saveLearned. 된 뒤 되돌리기 재료를 쥔다.
   * 같은 고침에 되돌림·잇달아 고침(edit)이 함께 오면 그것부터 saveLearnEdit(seen 없음)으로 쓰고 그 뒤 바로 학습한다(AC-9416.3, design.md 11-6).
   * 둘 다 학습 저장 줄에 차례로 서고 저마다 서버 값을 다시 읽어 쓰므로 어느 쓰기도 잃지 않는다. 끄기가 먼저라(saveLearnEdit 안 차례와 같음)
   * 바로 학습이 그 자리를 다시 가르치면 다시 켜지고 꺼짐 이름에 들지 않는다(AC-9416.4). 앞 것이 됐으면 [다시 저장]은 바로 학습만 다시 한다(잇달아 고침을 두 번 세지 않게).
   * [이번만 고친 거예요]는 둘을 함께 되돌린다(joinUndo).
   * 앞 것이 됐으면 그사이 메모 칸이 닫히거나(Flow 단계를 옮김) 새 고침이 와도 바로 학습을 늘 쓴다(새 학습을 잃지 않게). 띠·되돌릴 재료·[다시 저장]은
   * 메모 칸이 열려 있고 그 뒤 새 고침이 오지 않았을 때(live)만 바꾸고, 위(ClaimScreen)는 남아 있으니 onLearning은 늘 부른다.
   * finish는 된 뒤 띠: 처음 학습 [고치기]는 learned, 고친 자리 [앞으로도 이렇게](memo-auto AC-10712.2)는 askSaved
   */
  const runNow = useCallback(async (visitKey: string, change: LearnedChange, edit?: EditInput, done?: EditDone, finish: 'learned' | 'askSaved' = 'learned') => {
    const mine = turn.current
    const live = () => mounted.current && turn.current === mine
    again.current = () => runNow(visitKey, change, edit, done, finish)
    setBand((now) => ({ visitKey, phase: 'saving', ...noteOf(now, visitKey) }))
    const sb = supabaseBrowser()
    let first = done
    if (edit && !first) {
      const result = await saveLearnEdit(sb, edit)
      if (!result.ok) {
        if (live()) setBand((now) => ({ visitKey, phase: 'failed', ...noteOf(now, visitKey), code: result.code }))
        return
      }
      first = result
      if (live()) again.current = () => runNow(visitKey, change, edit, result, finish)
    }
    const result = await saveLearned(sb, change)
    if (!result.ok) {
      // 끈 것은 저장됐다: 실패 띠에도 끈 학습 이름을 싣고, 다시 저장을 기다리지 않고 위가 서버 값을 다시 읽게 한다(AC-9409.3).
      // 앞 쓰기의 값은 그사이 끝난 다른 저장보다 옛것일 수 있어 넘기지 않는다
      const offs = first ? offNote(first, rulesIn(first.phrases)) : null
      if (live()) setBand((now) => ({ visitKey, phase: 'failed', ...(offs ? withOffs(noteOf(now, visitKey), offs) : noteOf(now, visitKey)), code: result.code }))
      if (first && !done) onLearningRef.current?.(null)
      return
    }
    if (live()) {
      again.current = null
      if (!first) {
        saved.current = { visitKey, how: 'now', added: result.added, before: result.before }
        setBand((now) => ({ visitKey, phase: finish, ...noteOf(now, visitKey) }))
      } else {
        const offs = offNote(first, rulesIn(result.phrases))
        saved.current = { visitKey, how: 'edit', undo: joinUndo(first.undo, result), added: result.added, before: result.before }
        setBand((now) => ({ visitKey, phase: finish, ...withOffs(noteOf(now, visitKey), offs) }))
      }
    }
    onLearningRef.current?.(result.phrases)
  }, [])

  /**
   * 고침 한 번(claim-memo-tune AC-9403.1·AC-9403.2·AC-9406.3·AC-9415.5·AC-9416.4): 되돌림 끄기·잇달아 고침·후보·승격을 saveLearnEdit 한 번으로 쓴다.
   * 학습이 된 줄이 있으면 '저절로 학습', 후보로 볼 줄이 있으면 '후보', 저절로 학습이 꺼져 학습하지 않았으면(autoOff) 회색 띠, 아니면 덧붙임만.
   * 잇달아 고침·되돌림으로 끈 학습은 저장된 학습의 이름으로 띠에 싣는다(같은 고침에서 다시 학습이 된 것은 저장 결과에 없다).
   * ask가 있으면(memo-auto AC-10712.5) 된 뒤 띠는 그 ask 띠다(끈 학습 이름은 그대로 싣는다)
   */
  const runEdit = useCallback(async (visitKey: string, edit: EditInput, autoOff: boolean, ask?: AutoRule[]) => {
    const mine = turn.current
    again.current = () => runEdit(visitKey, edit, autoOff, ask)
    setBand((now) => ({ visitKey, phase: 'saving', ...noteOf(now, visitKey) }))
    const result = await saveLearnEdit(supabaseBrowser(), edit)
    if (!mounted.current) return
    // 그 뒤 새 고침이 왔으면 띠·되돌릴 재료·[다시 저장]은 새 고침 것을 두고 새 학습 쪽만 넘긴다
    const live = turn.current === mine
    if (!result.ok) {
      if (live) setBand((now) => ({ visitKey, phase: 'failed', ...noteOf(now, visitKey), code: result.code }))
      return
    }
    if (live) {
      const rules = rulesIn(result.phrases)
      const off = namesOf(result.off, rules)
      const reverted = namesOf(listOf(result.reverted), rules)
      const made = new Set(result.learned)
      saved.current = { visitKey, how: 'edit', undo: result.undo, added: result.undo.added, before: result.undo.rules.filter((rule) => made.has(rule.id)) }
      again.current = null
      const offs = { off, ...(reverted.length > 0 ? { reverted } : {}) }
      if (ask) setBand((now) => ({ visitKey, phase: 'ask', ask, ...noteOf(now, visitKey), ...offs }))
      else {
        const phase = result.learned.length > 0 ? 'learned' : edit.seen.length > 0 ? 'waiting' : autoOff ? 'autoOff' : 'note'
        setBand((now) => ({ visitKey, phase, ...noteOf(now, visitKey), ...offs }))
      }
    }
    onLearningRef.current?.(result.phrases)
  }, [])

  /** [이번만 고친 거예요](AC-9301.2·AC-9403.4·AC-9407.3): 바로 학습이면 더한 학습은 지우고 바꾼 학습은 그 전으로, 고침이면 그 고침의 되돌릴 재료로 되돌린다 */
  const runOnce = useCallback(async (last: Saved) => {
    again.current = () => runOnce(last)
    const sb = supabaseBrowser()
    const result: LearnedResult = last.how === 'edit' ? await undoLearnEdit(sb, last.undo) : await revertLearned(sb, { added: last.added, before: last.before })
    if (!mounted.current) return
    if (!result.ok) {
      setBand((now) => (now && 'styles' in now ? { ...now, phase: 'failed', code: result.code } : now))
      return
    }
    saved.current = null
    again.current = null
    setBand({ visitKey: last.visitKey, phase: 'once' })
    onLearningRef.current?.(result.phrases)
  }, [])

  /**
   * 모양 고침 [이 학습만](AC-9303.2, memo-style-line AC-18602.4): 학습 창 재료에서 그 모양 고침을 한 줄(물음은 하나로 모이므로 여럿일 수 있다)을
   * 다른 줄처럼 한 번에 학습한다(조건은 그 진료 처방 코드 + 부위). 학습할 수 있는 줄이 없으면 저장하지 않고 실패다
   */
  const learnStyleLine = useCallback(async (draft: LearnDraft, change: StyleChange) => {
    const lines = draft.diffs.filter((item) => item.skip === 'style' && item.style && sameStyle(item.style, change) && styleLearnable(item))
    const when = { codes: [...draft.codes], regions: [...draft.regions], chartWords: [], withCodes: [], doctors: [] }
    // 조건이 없는 학습은 저장 쪽이 조용히 버리고 됐다고 한다(아무 메모에도 쓰이지 않음)
    if (lines.length === 0 || whenCount(when) === 0) {
      setStyle(draft.visitKey, change, 'failed')
      return
    }
    const add: Omit<LearnRule, 'id' | 'made'>[] = []
    const update: LearnedPatch[] = []
    for (const line of lines) {
      const rule = { kind: line.kind, from: line.kind === 'add' ? '' : line.from, to: line.kind === 'remove' ? '' : line.to, after: line.kind === 'add' ? line.after : '', when, on: true, left: 3 }
      // 기존 학습을 고칠 때는 이름 칸을 보내지 않아 그 학습의 지금 이름이 남는다. 새 학습만 조건 이름
      if (line.update) update.push({ ...rule, id: line.update })
      else add.push({ ...rule, name: learnName(when) })
    }
    const result = await saveLearned(supabaseBrowser(), { ...(add.length > 0 ? { add } : {}), ...(update.length > 0 ? { update } : {}) })
    if (!mounted.current) return
    setStyle(draft.visitKey, change, result.ok ? 'line' : 'failed')
    if (result.ok) onLearningRef.current?.(result.phrases)
  }, [])

  /**
   * 끝냄 한 번(AC-9406.2·AC-9406.6·AC-9407.1·AC-9416.1): 지킨 학습은 noteLearnDone으로, 반대 증거로 지울 후보는 dropLearnWaits로 각각 한 번 쓴다.
   * 쓸 것이 없으면 부르지 않고(지킨 학습이 모두 이미 오늘·0이거나 번호가 비면), 둘 다 끝난 뒤 하나라도 됐으면 onLearning(null) 한 번(AC-9409.3 길).
   * 실패해도 메모 일을 막지 않는다(다음 끝냄에 다시)
   */
  const finishDone = useCallback(async (ids: readonly string[], drops: readonly string[]) => {
    const today = todayInKorea()
    const sb = supabaseBrowser()
    const noted = ids.length > 0 && !allNoted(ids, learnedRef.current, today) ? await noteLearnDone(sb, ids, today) : null
    const dropped = drops.length > 0 ? await dropLearnWaits(sb, drops) : null
    if (mounted.current && (noted === 'ok' || dropped === 'ok')) onLearningRef.current?.(null)
  }, [])

  useEffect(
    () =>
      listen(worker, (data) => {
        if (!mounted.current) return
        switch (data.type) {
          case 'learnAuto': {
            const fields = data as AutoFields & { visitKey: string }
            const styles: StyleState[] = listOf(fields.style).map((change) => ({ change, state: 'ask' }))
            const valueKinds = listOf(fields.valueKinds)
            const note: BandNote = { personal: fields.personal ?? 0, styles, lines: listOf(fields.lines), valueOnly: fields.valueOnly ?? 0, off: [], ...(valueKinds.length > 0 ? { valueKinds } : {}) }
            const seen = listOf(fields.seen)
            const misses = listOf(fields.misses)
            const reverted = listOf(fields.reverted)
            const autoOff = fields.autoOff === true
            // 저절로 맞추기를 켠 병원(memo-auto AC-10712.1): 후보 대신 '앞으로도 이렇게' 물음. 바로 학습(처음 학습 [고치기])에는 오지 않는다
            const ask = fields.now === true ? [] : listOf(fields.ask)
            // 새 고침: 아직 끝나지 않은 앞 고침의 저장은 띠·되돌릴 재료·[다시 저장]을 덮지 않는다(쓰기는 모두 한다)
            turn.current += 1
            saved.current = null
            again.current = null
            // 쓸 것(후보·학습·잇달아 고침·되돌림)이 없으면 저장하지 않는다. 끔으로 학습하지 않은 줄만 있으면 회색 띠(AC-9415.4), 아니면 덧붙임만
            if (seen.length === 0 && misses.length === 0 && reverted.length === 0) {
              setBand(ask.length > 0 ? { visitKey: data.visitKey, phase: 'ask', ask, ...note } : { visitKey: data.visitKey, phase: autoOff ? 'autoOff' : 'note', ...note })
              return
            }
            setBand({ visitKey: data.visitKey, phase: 'saving', ...note })
            // 바로 학습은 학습할 줄이 있을 때만: 없으면 빈 쓰기·거짓 '학습했어요' 대신 고침 한 번 길로 잇달아 고침·되돌림을 쓴다(AC-9403.7).
            // 바로 학습과 함께 온 잇달아 고침·되돌림도 버리지 않고 먼저 쓴다(AC-9416.3: 처음 학습 [고치기]로 고친 진료도 되돌린 학습은 바로 끈다)
            const offs = misses.length > 0 || reverted.length > 0 ? { misses, ...(reverted.length > 0 ? { reverted } : {}) } : null
            if (fields.now === true && seen.length > 0) void runNow(data.visitKey, { add: seen }, offs ? { seen: [], sameVisit: [], ...offs } : undefined)
            else void runEdit(data.visitKey, { seen, misses, sameVisit: listOf(fields.sameVisit), ...(reverted.length > 0 ? { reverted } : {}) }, autoOff, ask.length > 0 ? ask : undefined)
            return
          }
          case 'learnDraft': {
            const style = styleFor.current
            if (style && style.visitKey === data.visitKey) {
              styleFor.current = null
              if (data.ok) void learnStyleLine(data, style.change)
              else setStyle(data.visitKey, style.change, 'failed')
              return
            }
            if (draftFor.current !== data.visitKey) return
            draftFor.current = null
            if (data.ok) setDialog({ draft: data, saving: false, error: null })
            return
          }
          case 'learnUsed':
            // 끝냄 한 번의 지킨 학습과 반대 증거로 지울 후보(design.md 6-1·11-4). how 칸이 와도 보지 않는다
            void finishDone(listOf(data.ids), listOf(data.dropWaits))
            return
          case 'firstLearn':
            setFirst({ total: data.total, kinds: data.kinds })
            return
          case 'drugHole': {
            onDrugHoleRef.current?.()
            if (drugFor.current !== data.visitKey) return
            drugFor.current = null
            const ask = data.ask
            if (data.ok && ask) setDrugBand({ visitKey: data.visitKey, ask, phase: 'ask' })
            return
          }
          default:
            return
        }
      }),
    [worker, runNow, runEdit, learnStyleLine, finishDone],
  )

  /** [다시 저장](AC-9301.6) */
  const retry = useCallback(async () => {
    await again.current?.()
  }, [])

  const once = useCallback(async () => {
    const last = saved.current
    if (last) await runOnce(last)
  }, [runOnce])

  /** [조건 바꾸기](AC-9301.2)·회색 띠의 [학습하기](claim-memo-tune AC-9415.6): 그 진료의 학습 창 재료를 묻는다. 답이 오면 dialog가 생긴다 */
  const openDialog = useCallback(
    (visitKey: string) => {
      draftFor.current = visitKey
      post({ type: 'learnDraft', visitKey })
    },
    [post],
  )
  const closeDialog = useCallback(() => {
    draftFor.current = null
    setDialog(null)
  }, [])

  /**
   * 학습 창 [저장](AC-9301.5·AC-9403.7): 방금 만든 학습을 창에서 고른 것으로 바꾼다. 더한 학습은 지우고 고른 것을 새로 더하고, 바꾼 학습은 그 번호를 고친다.
   * 새 학습만 창의 조건 이름을 쓰고, 기존 학습을 고칠 때는 그 학습의 지금 이름을 그대로 둔다(바꾸기 전 학습에서 알면 그 이름, 모르면 이름 칸을 보내지 않아 서버 값이 남는다).
   * 창에서 고르지 않은 바꾼 학습은 바꾸기 전으로 되돌린다. [모든 메모에]를 고른 모양 고침은 그 설정 칸만 저장하고 다시 점검한다(학습만이면 다시 점검하지 않는다, AC-9409.3)
   */
  const saveDialog = useCallback(async ({ rules, styles }: DialogSave) => {
    const now = dialog
    if (!now || now.saving) return
    const visitKey = now.draft.visitKey
    setDialog({ ...now, saving: true, error: null })
    const last = saved.current?.visitKey === visitKey ? saved.current : null
    const added = last?.added ?? []
    const add: Omit<LearnRule, 'id' | 'made'>[] = []
    const update: LearnedPatch[] = []
    const names = new Map((last?.before ?? []).map((old) => [old.id, old.name]))
    for (const { update: base, name, ...rule } of rules) {
      if (base === null || added.includes(base)) add.push({ ...rule, name })
      else {
        const kept = names.get(base)
        update.push({ ...rule, ...(kept === undefined ? {} : { name: kept }), id: base, left: 3 })
      }
    }
    // 되돌리기: 마지막 쓴 날·꺼진 까닭·잇달아 고침 칸을 늘 담아(없던 값이면 비운 칸) 바꾸기 전 그대로 돌린다(AC-9406.4)
    for (const old of last?.before ?? []) if (!rules.some((rule) => rule.update === old.id)) update.push({ ...old, used: old.used, off: old.off, miss: old.miss })
    let result: LearnedResult | null = null
    if (added.length > 0 || add.length > 0 || update.length > 0) result = await saveLearned(supabaseBrowser(), { remove: added, add, update })
    let styled = true
    if (!result || result.ok) for (const change of styles) styled = (await applyStyle(change)) && styled
    if (!mounted.current) return
    if (result && !result.ok) {
      setDialog({ ...now, saving: false, error: result.code })
      return
    }
    if (result) saved.current = null
    const restyled = styles.length > 0 && styled
    if (result && !restyled) onLearningRef.current?.(result.phrases)
    if (!styled) {
      setDialog({ ...now, saving: false, error: 'E-LEARN-SAVE' })
      return
    }
    setDialog(null)
    setBand({ visitKey, phase: 'saved' })
    if (restyled) onSavedRef.current()
  }, [dialog])

  /** 띠의 모양 고침 [모든 메모에](AC-9303.2·AC-9402.3): 그 설정 칸만 저장한다(학습은 만들지 않는다). 되면 다시 점검한다 */
  const styleAll = useCallback(async (index: number) => {
    const now = band && 'styles' in band ? band : null
    const item = now?.styles[index]
    if (!now || !item) return
    const ok = await applyStyle(item.change)
    if (!mounted.current) return
    setStyle(now.visitKey, item.change, ok ? 'all' : 'failed')
    if (ok) onSavedRef.current()
  }, [band])

  /** 띠의 모양 고침 [이 학습만]: 그 진료의 학습 창 재료를 물어 그 줄을 학습한다 */
  const styleLine = useCallback(
    (index: number) => {
      const now = band && 'styles' in band ? band : null
      const item = now?.styles[index]
      if (!now || !item) return
      styleFor.current = { visitKey: now.visitKey, change: item.change }
      post({ type: 'learnDraft', visitKey: now.visitKey })
    },
    [band, post],
  )

  /** 레벨 글자 띄어쓰기 물음의 [이번만](AC-9402.3, 11-29 시안 승인): 학습·후보·설정을 바꾸지 않고 그 물음만 닫는다 */
  const styleSkip = useCallback(
    (index: number) => {
      const now = band && 'styles' in band ? band : null
      const item = now?.styles[index]
      if (now && item) setStyle(now.visitKey, item.change, 'skip')
    },
    [band],
  )

  /** [약 확인: 이름]의 [넣기]·[빼기](AC-9413.2·AC-9413.3): 이 메모만 Worker가 다시 만들어 저장한다. 답(drugHole)의 물음으로 '약 앞으로도' 띠가 생긴다 */
  const drug = useCallback(
    (visitKey: string, pick: DrugPick) => {
      drugFor.current = visitKey
      setDrugBand(null)
      post({ type: 'drugHole', visitKey, drug: pick.drug, use: pick.use, procs: [...pick.procs] })
    },
    [post],
  )

  /** 약 [앞으로도]·[다시 저장](AC-9413.4): 물음의 시술마다 시술별 약 설정 그 칸만 저장하고, 되면 다시 점검한다 */
  const drugAlways = useCallback(async () => {
    const now = drugBand
    if (!now || now.phase === 'saving' || now.phase === 'saved') return
    setDrugBand({ ...now, phase: 'saving' })
    const picks = now.ask.procs.map((proc) => ({ proc: proc.key, drug: now.ask.drug, use: now.ask.use }))
    const result = await saveDrugChoice(supabaseBrowser(), picks)
    if (!mounted.current) return
    setDrugBand({ ...now, phase: result === 'ok' ? 'saved' : 'failed' })
    if (result === 'ok') onSavedRef.current()
  }, [drugBand])

  /** 약 [이번만](AC-9413.4): 띠만 닫는다 */
  const drugOnce = useCallback(() => setDrugBand(null), [])

  /** 고친 자리 [앞으로도 이렇게](memo-auto AC-10712.2): 지금 바로 학습 길(saveLearned({ add: ask }))로 학습하고 된 뒤 띠는 askSaved. 실패는 지금처럼 실패 띠 · [다시 저장] */
  const askAlways = useCallback(async () => {
    const now = band
    if (!now || now.phase !== 'ask') return
    await runNow(now.visitKey, { add: now.ask }, undefined, undefined, 'askSaved')
  }, [band, runNow])

  /** 고친 자리 [이번만](memo-auto AC-10712.3): 아무것도 더 저장하지 않고 띠만 askOnce로 */
  const askOnce = useCallback(() => {
    setBand((now) => (now && now.phase === 'ask' ? { visitKey: now.visitKey, phase: 'askOnce', ...noteOf(now, now.visitKey) } : now))
  }, [])

  /** 다른 사람을 고르면 띠는 사라진다(학습은 남는다, design.md 5-1절) */
  const clearBand = useCallback(() => {
    setBand(null)
    setDrugBand(null)
  }, [])

  /** [처음 학습](AC-9305.1): 불러온 진료의 종류를 묻는다 */
  const askFirst = useCallback(() => post({ type: 'firstLearn' }), [post])
  const closeFirst = useCallback(() => setFirst(null), [])
  /** [맞아요](AC-9305.3): 확인한 종류 열쇠를 저장한다(실패해도 이 칸에서는 확인한 것으로 센다) */
  const confirmKinds = useCallback((keys: string[]) => {
    void addLearnKinds(supabaseBrowser(), keys)
  }, [])

  return { band, dialog, first, drugBand, retry, once, openDialog, closeDialog, saveDialog, styleAll, styleLine, styleSkip, drug, drugAlways, drugOnce, clearBand, askFirst, closeFirst, confirmKinds, askAlways, askOnce }
}
