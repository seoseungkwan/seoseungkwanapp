// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { todayInKorea } from '@/lib/analytics/dates'
import { ourClinicPhrases, slotWords, type LearnRule } from '@/lib/precheck/memo'
import { learnLines, lineSlots, type AutoRule, type LearnDraftLine, type StyleChange } from '@/lib/precheck/memo/learn'
import type { LearnLineView, PrecheckToScreen } from '@/types/precheck'
import type { LearnDraft } from '../rows/LearnDialog'
import { useLearned } from './useLearned'

// 메모 단계의 학습 저장(claim-learn design.md 5-1·6·7절, claim-memo-tune design.md 7-1). Worker 메시지(learnAuto·learnDraft·firstLearn·learnUsed·drugHole)를 듣고 저장 함수를 부른다.
// 학습 쪽 저장(후보·학습·남은 확인)은 다시 점검하지 않고 onLearning으로 새 학습 쪽을 넘기고(AC-9409.3), 모양 고침 [모든 메모에]·약 [앞으로도]만 onSaved로 다시 점검한다.
// 저장 함수와 supabase는 가짜다. 학습·글은 지어낸 것이다

const store = vi.hoisted(() => ({
  saveLearned: vi.fn(),
  revertLearned: vi.fn(),
  saveLearnEdit: vi.fn(),
  undoLearnEdit: vi.fn(),
  noteLearnDone: vi.fn(),
  dropLearnWaits: vi.fn(),
  saveDrugChoice: vi.fn(),
  addLearnKinds: vi.fn(),
  applyStyleChange: vi.fn(),
  readHospitalSettings: vi.fn(),
  writeHospitalSettings: vi.fn(),
  startHospitalSettings: vi.fn(),
}))
vi.mock('@/lib/storage/claimSettings', () => store)
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ fake: 'sb' }) }))

type Listener = (event: Event) => void
function fakeWorker() {
  const listeners = new Set<Listener>()
  const posted: unknown[] = []
  return {
    posted,
    emit: (data: PrecheckToScreen) => act(async () => listeners.forEach((fn) => fn({ data } as unknown as Event))),
    postMessage: (message: unknown) => posted.push(message),
    addEventListener: (type: string, fn: Listener) => {
      if (type === 'message') listeners.add(fn)
    },
  }
}

const WHEN = { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] }
const AUTO: AutoRule = { name: 'LA358 · 허리', kind: 'replace', from: '{좌우} 가상시술 {레벨} 시행', to: '{좌우} {레벨} 가상시술 시행', after: '', when: WHEN, on: true, left: 3 }
const OLD: LearnRule = { ...AUTO, id: 'l0000a002', to: '옛 문장', left: 1, made: '2026-11-01' }
const STYLE: StyleChange = { field: 'sideStyle', label: '좌우 표기', from: 'Lt', to: '좌측', patch: { TPL: { ...ourClinicPhrases().TPL, sideStyle: 'ko' } } }
const LEVEL: StyleChange = { field: 'levelTight', label: '레벨 글자 띄어쓰기', from: 'L 4,5,6', to: 'L4,5,6', patch: { TPL: { ...ourClinicPhrases().TPL, levelTight: true } } }
const LINE: LearnLineView = { kind: 'replace', old: '◈Rt 가상시술 L4,5 시행', new: '◈Rt L4,5 가상시술 시행' }
const ok = (added: string[] = ['l0000a001'], before: LearnRule[] = []) => ({ ok: true, phrases: ourClinicPhrases(), added, before })
const UNDO = { rules: [], added: [], waits: [], waitAdded: ['w0000a001'] }
/** saveLearnEdit 답: 기본은 후보 하나만 둠 */
const edited = (over: Record<string, unknown> = {}) => ({ ok: true, phrases: ourClinicPhrases(), waited: 1, learned: [], off: [], undo: UNDO, ...over })
/** 새 learnAuto 모양(claim-memo-tune design.md 6-1). 옛 칸(add·update)이 있는 타입이든 없는 타입이든 맞게 바꿔 둔다 */
const auto = (over: Record<string, unknown> = {}): PrecheckToScreen =>
  ({ type: 'learnAuto', visitKey: 'v1', now: false, seen: [AUTO], misses: [], sameVisit: [], style: [], personal: 0, valueOnly: 0, lines: [], ...over }) as unknown as PrecheckToScreen
const used = (ids: string[]): PrecheckToScreen => ({ type: 'learnUsed', ids }) as unknown as PrecheckToScreen
/** 띠에 실리는 것(빈 값) */
const NOTE = { personal: 0, styles: [], lines: [], valueOnly: 0, off: [] }

/** 학습 창 재료(learnDraft 답). 줄 차이는 시험마다 바꾼다 */
const DRAFT: LearnDraft = { type: 'learnDraft', visitKey: 'v1', ok: true, diffs: [], codes: ['LA358'], withCodes: [], regions: ['lumbar'], doctors: [], forbidden: ['가상환자가'], words: slotWords(ourClinicPhrases()) }

function start(learned: LearnRule[] = []) {
  const worker = fakeWorker()
  const onSaved = vi.fn()
  const onLearning = vi.fn()
  const onDrugHole = vi.fn()
  const hook = renderHook(() => useLearned({ worker, onSaved, onLearning, onDrugHole, learned }))
  return { worker, onSaved, onLearning, onDrugHole, hook, now: () => hook.result.current }
}

beforeEach(() => {
  for (const fn of Object.values(store)) fn.mockReset()
  store.saveLearned.mockResolvedValue(ok())
  store.revertLearned.mockResolvedValue(ok([], []))
  store.saveLearnEdit.mockResolvedValue(edited())
  store.undoLearnEdit.mockResolvedValue(ok([], []))
  store.noteLearnDone.mockResolvedValue('ok')
  store.dropLearnWaits.mockResolvedValue('ok')
  store.saveDrugChoice.mockResolvedValue('ok')
  store.addLearnKinds.mockResolvedValue('ok')
  store.applyStyleChange.mockResolvedValue('ok')
  store.readHospitalSettings.mockResolvedValue({ phrases: ourClinicPhrases(), dxLinks: [] })
  store.writeHospitalSettings.mockResolvedValue(undefined)
  store.startHospitalSettings.mockResolvedValue('ok')
})
afterEach(cleanup)

describe('claim-memo-tune AC-9403.1·AC-9403.2 후보와 학습', () => {
  it('AC-9403.1·AC-9409.3: learnAuto(now 아님)를 받으면 seen·misses·sameVisit를 saveLearnEdit 한 번으로 저장하고, 후보만 두었으면 띠가 후보(waiting)이며 줄 보기·값만 고침 수가 실린다. 다시 점검하지 않고 새 학습 쪽을 onLearning으로 넘긴다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(auto({ misses: ['l0000a002'], sameVisit: ['k1'], valueOnly: 1, lines: [LINE] }))
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { seen: [AUTO], misses: ['l0000a002'], sameVisit: ['k1'] })
    expect(store.saveLearned).not.toHaveBeenCalled()
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'waiting', ...NOTE, lines: [LINE], valueOnly: 1 }))
    expect(onLearning).toHaveBeenCalledWith(ourClinicPhrases())
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9403.2: 후보가 학습이 되면(saveLearnEdit의 learned 번호가 있으면) 띠가 저절로 학습이다', async () => {
    const { worker, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ waited: 0, learned: ['l0000a001'] }))
    await worker.emit(auto({ lines: [LINE] }))
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'learned', ...NOTE, lines: [LINE] }))
  })

  it('AC-9406.3: 잇달아 고침으로 끈 학습(off)은 그 학습 이름을 띠에 싣는다', async () => {
    const { worker, now } = start()
    const phrases = { ...ourClinicPhrases(), learned: [{ ...OLD, name: 'KK062 · 손목', on: false, off: 'edited' as const }] }
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases, waited: 0, off: [OLD.id] }))
    await worker.emit(auto({ seen: [], misses: [OLD.id] }))
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'note', ...NOTE, off: ['KK062 · 손목'] }))
  })

  it('AC-9403.6·AC-9301.5: 개인정보라 학습하지 않은 줄 수와 모양 고침 물음이 띠에 실린다. 후보로 볼 줄·잇달아 고침이 없으면 저장하지 않는다', async () => {
    const { worker, onLearning, now } = start()
    await worker.emit(auto({ seen: [], personal: 2, style: [STYLE], valueOnly: 3 }))
    expect(store.saveLearnEdit).not.toHaveBeenCalled()
    expect(store.saveLearned).not.toHaveBeenCalled()
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'note', ...NOTE, personal: 2, styles: [{ change: STYLE, state: 'ask' }], valueOnly: 3 })
    expect(onLearning).not.toHaveBeenCalled()
  })

  it('AC-9403.1·AC-9301.6: 저장이 실패하면 띠가 실패(E-LEARN-SAVE)이고 [다시 저장]은 같은 것을 다시 저장한다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    await worker.emit(auto({ personal: 1 }))
    await waitFor(() => expect(now().band).toMatchObject({ visitKey: 'v1', phase: 'failed', personal: 1, code: 'E-LEARN-SAVE' }))
    expect(onLearning).not.toHaveBeenCalled()
    await act(async () => now().retry())
    expect(store.saveLearnEdit).toHaveBeenCalledTimes(2)
    expect(store.saveLearnEdit.mock.calls[1]).toEqual(store.saveLearnEdit.mock.calls[0])
    await waitFor(() => expect(now().band).toMatchObject({ phase: 'waiting', personal: 1 }))
    expect(onLearning).toHaveBeenCalledTimes(1)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9403.7: now(처음 학습 [고치기])면 후보 없이 seen을 saveLearned로 바로 학습하고 띠는 저절로 학습이다(다시 점검 없음)', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(auto({ now: true, lines: [LINE] }))
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { add: [AUTO] })
    expect(store.saveLearnEdit).not.toHaveBeenCalled()
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'learned', ...NOTE, lines: [LINE] }))
    expect(onLearning).toHaveBeenCalledWith(ourClinicPhrases())
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9403.7·AC-9404.7: now(처음 학습 [고치기])여도 학습할 줄(seen)이 없으면 빈 saveLearned를 부르지 않고 고침 한 번 길(saveLearnEdit)로 잇달아 고침을 쓴다. 띠는 학습했어요가 아니라 덧붙임(값만 고침 수)이다', async () => {
    const { worker, onLearning, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ waited: 0, undo: { rules: [OLD], added: [], waits: [], waitAdded: [] } }))
    await worker.emit(auto({ now: true, seen: [], misses: [OLD.id], valueOnly: 2 }))
    expect(store.saveLearned).not.toHaveBeenCalled()
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { seen: [], misses: [OLD.id], sameVisit: [] })
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'note', ...NOTE, valueOnly: 2 }))
    expect(onLearning).toHaveBeenCalledWith(ourClinicPhrases())
  })
})

describe('AC-9403.4·AC-9407.3 [이번만 고친 거예요]', () => {
  it('AC-9403.4·AC-9407.3: 후보·학습 띠의 [이번만]은 그 고침의 되돌릴 재료로 undoLearnEdit을 부르고, 되면 띠가 이번만이며 새 학습 쪽을 onLearning으로 넘긴다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    const undo = { rules: [OLD], added: ['l0000a001'], waits: [], waitAdded: [] }
    store.saveLearnEdit.mockResolvedValueOnce(edited({ waited: 0, learned: ['l0000a001'], undo }))
    await worker.emit(auto())
    await waitFor(() => expect(now().band?.phase).toBe('learned'))
    await act(async () => now().once())
    expect(store.undoLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, undo)
    expect(store.revertLearned).not.toHaveBeenCalled()
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'once' }))
    expect(onLearning).toHaveBeenCalledTimes(2)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9403.4·AC-9301.2: 바로 학습(now)의 [이번만]은 방금 더한 학습은 지우고 바꾼 학습은 그 전으로 되돌린다(revertLearned)', async () => {
    const { worker, onSaved, onLearning, now } = start()
    store.saveLearned.mockResolvedValueOnce(ok(['l0000a001'], [OLD]))
    await worker.emit(auto({ now: true }))
    await waitFor(() => expect(now().band?.phase).toBe('learned'))
    await act(async () => now().once())
    expect(store.revertLearned).toHaveBeenCalledWith({ fake: 'sb' }, { added: ['l0000a001'], before: [OLD] })
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'once' }))
    expect(onLearning).toHaveBeenCalledTimes(2)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9403.4: 되돌리기가 실패하면 띠가 실패이고 [다시 저장]은 되돌리기를 다시 한다', async () => {
    const { worker, now } = start()
    await worker.emit(auto())
    await waitFor(() => expect(now().band?.phase).toBe('waiting'))
    store.undoLearnEdit.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    await act(async () => now().once())
    await waitFor(() => expect(now().band).toMatchObject({ phase: 'failed', code: 'E-LEARN-SAVE' }))
    await act(async () => now().retry())
    expect(store.undoLearnEdit).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'once' }))
  })
})

describe('AC-9301.2·AC-9301.5 [조건 바꾸기]와 학습 창 저장', () => {
  it('AC-9301.2: [조건 바꾸기]는 Worker에 그 진료의 learnDraft를 묻고, 답이 오면 학습 창 재료가 된다', async () => {
    const { worker, now } = start()
    act(() => now().openDialog('v1'))
    expect(worker.posted).toEqual([{ type: 'learnDraft', visitKey: 'v1' }])
    await worker.emit({ ...DRAFT, visitKey: 'other' })
    expect(now().dialog).toBeNull()
    await worker.emit(DRAFT)
    expect(now().dialog).toEqual({ draft: DRAFT, saving: false, error: null })
    act(() => now().closeDialog())
    expect(now().dialog).toBeNull()
  })

  it('AC-9301.5·AC-9409.3: 학습 창 [저장]은 방금 바로 만든 학습을 창에서 고른 것으로 바꾼다(더한 것은 지우고 새로, 바꾼 것은 그 번호를 고침, 고르지 않은 바꾼 학습은 되돌림). 학습 쪽 저장이라 다시 점검하지 않는다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    const OTHER: LearnRule = { ...OLD, id: 'l0000a003', to: '다른 옛 문장' }
    store.saveLearned.mockResolvedValueOnce(ok(['l0000a001'], [OLD, OTHER]))
    await worker.emit(auto({ now: true }))
    await waitFor(() => expect(now().band?.phase).toBe('learned'))
    act(() => now().openDialog('v1'))
    await worker.emit(DRAFT)
    const picked = { ...AUTO, to: '{좌우} {레벨} 고친 문장', when: { ...WHEN, chartWords: ['C-arm'] } }
    store.saveLearned.mockResolvedValueOnce(ok(['l0000a004'], []))
    await act(async () => now().saveDialog({ rules: [{ ...picked, update: 'l0000a001' }, { ...picked, kind: 'remove', to: '', update: 'l0000a002' }], styles: [] }))
    expect(store.saveLearned).toHaveBeenLastCalledWith({ fake: 'sb' }, {
      remove: ['l0000a001'],
      add: [picked],
      update: [{ ...picked, kind: 'remove', to: '', id: 'l0000a002', left: 3 }, OTHER],
    })
    await waitFor(() => expect(now().dialog).toBeNull())
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'saved' })
    expect(onLearning).toHaveBeenCalledTimes(2)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9301.5·AC-9403.2: 후보가 학습이 된 띠에서 학습 창 [저장]은 그 고침이 더한 학습을 지우고, 손댄 학습 가운데 학습이 된 것만 바꾸기 전으로 돌린다(잇달아 고침만 는 학습은 그대로)', async () => {
    const { worker, now } = start()
    const MISSED: LearnRule = { ...OLD, id: 'l0000a003', to: '잇달아 고친 학습' }
    store.saveLearnEdit.mockResolvedValueOnce(edited({ waited: 0, learned: ['l0000a001', OLD.id], undo: { rules: [OLD, MISSED], added: ['l0000a001'], waits: [], waitAdded: [] } }))
    await worker.emit(auto({ misses: [MISSED.id] }))
    await waitFor(() => expect(now().band?.phase).toBe('learned'))
    act(() => now().openDialog('v1'))
    await worker.emit(DRAFT)
    await act(async () => now().saveDialog({ rules: [{ ...AUTO, update: null }], styles: [] }))
    expect(store.saveLearned).toHaveBeenLastCalledWith({ fake: 'sb' }, { remove: ['l0000a001'], add: [AUTO], update: [OLD] })
    // 되돌리기는 마지막 쓴 날·꺼진 까닭·잇달아 고침 칸을 늘 담아(없던 값이면 비운 칸) 바꾸기 전 그대로 돌린다(AC-9406.4, 11-29 두 번째 검토)
    const sent = store.saveLearned.mock.lastCall![1] as { update: Record<string, unknown>[] }
    expect(['used', 'off', 'miss'].every((key) => key in sent.update[0])).toBe(true)
  })

  it('AC-9301.5: 학습 창 [저장]으로 기존 학습을 고치면 그 학습의 지금 이름을 그대로 두고(조건 이름으로 덮지 않음), 새 학습만 조건 이름을 쓴다', async () => {
    const { worker, now } = start()
    const RENAMED: LearnRule = { ...OLD, name: '내가 지은 이름' }
    store.saveLearned.mockResolvedValueOnce(ok(['l0000a001'], [RENAMED]))
    await worker.emit(auto({ now: true }))
    await waitFor(() => expect(now().band?.phase).toBe('learned'))
    act(() => now().openDialog('v1'))
    await worker.emit(DRAFT)
    const picked = { ...AUTO, to: '{좌우} {레벨} 고친 문장', when: { ...WHEN, chartWords: ['C-arm'] } }
    const { name: _conditionName, ...kept } = picked
    store.saveLearned.mockResolvedValueOnce(ok(['l0000a004'], []))
    await act(async () => now().saveDialog({ rules: [{ ...picked, update: RENAMED.id }, { ...picked, update: null }, { ...picked, update: 'l0000a009' }], styles: [] }))
    expect(_conditionName).toBe('LA358 · 허리')
    expect(store.saveLearned).toHaveBeenLastCalledWith({ fake: 'sb' }, {
      remove: ['l0000a001'],
      add: [picked],
      update: [{ ...kept, name: '내가 지은 이름', id: RENAMED.id, left: 3 }, { ...kept, id: 'l0000a009', left: 3 }],
    })
    // 이름을 모르는 기존 학습은 이름 칸을 보내지 않는다: 서버의 지금 이름이 남는다
    const sent = store.saveLearned.mock.lastCall![1] as { update: Record<string, unknown>[] }
    expect('name' in sent.update[1]).toBe(false)
  })

  it('AC-9301.6: 학습 창 저장이 실패하면 창은 그대로이고 그 번호가 보인다', async () => {
    const { worker, now } = start()
    act(() => now().openDialog('v1'))
    await worker.emit(DRAFT)
    store.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: true })
    await act(async () => now().saveDialog({ rules: [{ ...AUTO, update: null }], styles: [] }))
    expect(now().dialog).toEqual({ draft: DRAFT, saving: false, error: 'E-LEARN-SAVE' })
  })
})

describe('AC-9303.2 모양 고침', () => {
  it('AC-9303.2·AC-9409.3: [모든 메모에]는 서버 병원 문구를 다시 읽어 그 설정 칸만 바꿔 저장하고 다시 점검하게 위에 알린다(학습은 만들지 않는다). 저장은 학습 저장과 같은 줄에 서는 applyStyleChange가 하고 설정 전체를 덮어쓰지 않는다', async () => {
    const { worker, onSaved, now } = start()
    await worker.emit(auto({ seen: [], style: [STYLE] }))
    await act(async () => now().styleAll(0))
    expect(store.saveLearned).not.toHaveBeenCalled()
    expect(store.applyStyleChange).toHaveBeenCalledWith({ fake: 'sb' }, STYLE)
    expect(store.readHospitalSettings).not.toHaveBeenCalled()
    expect(store.writeHospitalSettings).not.toHaveBeenCalled()
    expect(store.startHospitalSettings).not.toHaveBeenCalled()
    await waitFor(() => expect(now().band).toMatchObject({ styles: [{ change: STYLE, state: 'all' }] }))
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-9303.2: [모든 메모에] 저장이 실패하면 그 물음이 저장 못 함이고 위에 알리지 않는다', async () => {
    const { worker, onSaved, now } = start()
    store.applyStyleChange.mockResolvedValueOnce('failed')
    await worker.emit(auto({ seen: [], style: [STYLE] }))
    await act(async () => now().styleAll(0))
    await waitFor(() => expect(now().band).toMatchObject({ styles: [{ change: STYLE, state: 'failed' }] }))
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9402.3: 레벨 글자 띄어쓰기 물음의 [이번만]은 학습·후보·설정을 바꾸지 않고 그 물음만 닫는다. [모든 메모에]는 그 칸만 저장하고 다시 점검한다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(auto({ seen: [], style: [LEVEL] }))
    expect(store.saveLearnEdit).not.toHaveBeenCalled()
    act(() => now().styleSkip(0))
    expect(now().band).toMatchObject({ phase: 'note', styles: [{ change: LEVEL, state: 'skip' }] })
    expect(worker.posted).toEqual([])
    expect([store.saveLearned, store.applyStyleChange, store.saveLearnEdit].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0])
    expect(onSaved).not.toHaveBeenCalled()
    expect(onLearning).not.toHaveBeenCalled()
    await worker.emit(auto({ seen: [], style: [LEVEL] }))
    await act(async () => now().styleAll(0))
    expect(store.applyStyleChange).toHaveBeenCalledWith({ fake: 'sb' }, LEVEL)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-9303.2: 학습 창 [저장]에서 [모든 메모에]를 고른 모양 고침도 applyStyleChange로 그 칸만 저장하고 다시 점검한다(설정 전체를 쓰지 않는다)', async () => {
    const { worker, onSaved, now } = start()
    act(() => now().openDialog('v1'))
    await worker.emit(DRAFT)
    await act(async () => now().saveDialog({ rules: [], styles: [STYLE] }))
    expect(store.applyStyleChange).toHaveBeenCalledWith({ fake: 'sb' }, STYLE)
    expect(store.writeHospitalSettings).not.toHaveBeenCalled()
    await waitFor(() => expect(now().dialog).toBeNull())
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'saved' })
    expect(onSaved).toHaveBeenCalledTimes(1)
    store.applyStyleChange.mockResolvedValueOnce('failed')
    act(() => now().openDialog('v1'))
    await worker.emit(DRAFT)
    await act(async () => now().saveDialog({ rules: [], styles: [STYLE] }))
    expect(now().dialog).toEqual({ draft: DRAFT, saving: false, error: 'E-LEARN-SAVE' })
  })

  it('AC-9303.2·AC-9409.3: [이 학습만]은 그 진료의 학습 창 재료를 물어 그 모양 고침 줄을 다른 줄처럼 학습한다(조건은 그 진료 처방 코드 + 부위). 학습 쪽 저장이라 onLearning이다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(auto({ seen: [], style: [STYLE] }))
    act(() => now().styleLine(0))
    expect(worker.posted).toEqual([{ type: 'learnDraft', visitKey: 'v1' }])
    const styled: LearnDraftLine = { kind: 'replace', old: '◈Lt knee', new: '◈좌측 knee', before: '', from: '{좌우} {부위}', to: '좌측 {부위}', after: '', update: null, skip: 'style', style: STYLE }
    await worker.emit({ ...DRAFT, diffs: [styled] })
    await waitFor(() => expect(store.saveLearned).toHaveBeenCalledTimes(1))
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { add: [{ name: 'LA358 · 허리', kind: 'replace', from: '{좌우} {부위}', to: '좌측 {부위}', after: '', when: WHEN, on: true, left: 3 }] })
    await waitFor(() => expect(now().band).toMatchObject({ styles: [{ change: STYLE, state: 'line' }] }))
    expect(now().dialog).toBeNull()
    expect(onLearning).toHaveBeenCalledTimes(1)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9303.2·AC-9301.5: [이 학습만]이 기존 학습(같은 줄 틀·조건)을 고치면 그 학습의 지금 이름은 그대로 둔다(조건 이름을 보내지 않는다)', async () => {
    const { worker, now } = start()
    await worker.emit(auto({ seen: [], style: [STYLE] }))
    act(() => now().styleLine(0))
    const styled: LearnDraftLine = { kind: 'replace', old: '◈Lt knee', new: '◈좌측 knee', before: '', from: '{좌우} {부위}', to: '좌측 {부위}', after: '', update: 'l0000a002', skip: 'style', style: STYLE }
    await worker.emit({ ...DRAFT, diffs: [styled] })
    await waitFor(() => expect(store.saveLearned).toHaveBeenCalledTimes(1))
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { update: [{ id: 'l0000a002', kind: 'replace', from: '{좌우} {부위}', to: '좌측 {부위}', after: '', when: WHEN, on: true, left: 3 }] })
    expect('name' in (store.saveLearned.mock.lastCall![1] as { update: object[] }).update[0]).toBe(false)
  })
})

describe('AC-18602.4 띠의 [이 학습만]은 진짜 learnLines가 만든 재료로 저장된다', () => {
  const made = (engine: string, edited: string) => {
    const phrases = ourClinicPhrases()
    const words = slotWords(phrases)
    const origins = engine.split('\n').map((text) => ({ line: text, engine: text, rule: null }))
    return learnLines({ shown: engine, origins, edited, when: WHEN, slotsOf: (text) => lineSlots(text, words), words, phrases, rules: [], forbidden: DRAFT.forbidden })
  }
  const press = async (diffs: LearnDraftLine[], over: Partial<LearnDraft> = {}) => {
    const it = start()
    const change = diffs[0].style!
    await it.worker.emit(auto({ seen: [], style: [change] }))
    act(() => it.now().styleLine(0))
    await it.worker.emit({ ...DRAFT, diffs, ...over })
    return { ...it, change }
  }

  it('AC-18602.4: 줄 틀 · 문장이 찬 학습 하나를 저장하고 물음이 닫힌다(state line)', async () => {
    const { now, change } = await press(made('◈Lt knee 가상주사', '◈좌측 knee 가상주사'))
    await waitFor(() => expect(store.saveLearned).toHaveBeenCalledTimes(1))
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { add: [{ name: 'LA358 · 허리', kind: 'replace', from: 'Lt {부위} 가상주사', to: '좌측 {부위} 가상주사', after: '', when: WHEN, on: true, left: 3 }] })
    await waitFor(() => expect(now().band).toMatchObject({ styles: [{ change, state: 'line' }] }))
  })

  it('AC-18602.4: 같은 모양 고침을 한 줄이 여럿이면 배울 수 있는 줄을 모두 한 번에 저장한다', async () => {
    await press(made('◈가상환자가 Lt knee\n◈Lt knee 가상주사\n◈Lt shoulder 가상치료', '◈가상환자가 좌측 knee\n◈좌측 knee 가상주사\n◈좌측 shoulder 가상치료'))
    await waitFor(() => expect(store.saveLearned).toHaveBeenCalledTimes(1))
    const { add } = store.saveLearned.mock.lastCall![1] as { add: AutoRule[] }
    expect(add.map(({ from, to }) => [from, to])).toEqual([
      ['Lt {부위} 가상주사', '좌측 {부위} 가상주사'],
      ['Lt {부위} 가상치료', '좌측 {부위} 가상치료'],
    ])
  })

  it('AC-18602.4: 배울 수 있는 줄이 없으면 서버를 부르지 않고 실패 안내다', async () => {
    const { now, change } = await press(made('◈가상환자가 Lt knee', '◈가상환자가 좌측 knee'))
    expect(now().band).toMatchObject({ styles: [{ change, state: 'failed' }] })
    expect(store.saveLearned).not.toHaveBeenCalled()
  })

  it('AC-18602.4: 띄어 쓴 전화번호가 든 줄은 서버로 보내지 않고 실패 안내다', async () => {
    const { now, change } = await press(made('◈Lt knee 연락 010 0000 0000', '◈좌측 knee 연락 010 0000 0000'))
    expect(now().band).toMatchObject({ styles: [{ change, state: 'failed' }] })
    expect(store.saveLearned).not.toHaveBeenCalled()
  })

  it('AC-18602.4: 그 진료에 처방 코드 · 부위 조건이 하나도 없으면 저장됐다고 하지 않고 실패 안내다', async () => {
    const { now, change } = await press(made('◈Lt knee 가상주사', '◈좌측 knee 가상주사'), { codes: [], regions: [] })
    expect(now().band).toMatchObject({ styles: [{ change, state: 'failed' }] })
    expect(store.saveLearned).not.toHaveBeenCalled()
  })
})

describe('AC-9406.6·AC-9305 끝냄 기록과 처음 학습', () => {
  it('AC-9406.6·AC-9409.3: learnUsed를 받으면 noteLearnDone(오늘 한국 날짜)으로 한 번 쓰고(how 칸은 보지 않는다), 되면 새 학습 쪽을 읽게 onLearning(null)을 부른다. 실패해도 띠는 없다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(used(['l0000a001', 'l0000a002']))
    expect(store.noteLearnDone).toHaveBeenCalledWith({ fake: 'sb' }, ['l0000a001', 'l0000a002'], todayInKorea())
    await waitFor(() => expect(onLearning).toHaveBeenCalledWith(null))
    store.noteLearnDone.mockResolvedValueOnce('failed')
    await worker.emit({ type: 'learnUsed', ids: ['l0000a001'], how: 'edited' } as unknown as PrecheckToScreen)
    expect(store.noteLearnDone).toHaveBeenLastCalledWith({ fake: 'sb' }, ['l0000a001'], todayInKorea())
    await act(async () => {})
    expect(onLearning).toHaveBeenCalledTimes(1)
    expect(onSaved).not.toHaveBeenCalled()
    expect(now().band).toBeNull()
  })

  it('AC-9406.6: 아는 학습이 모두 오늘 쓰였고 남은 확인 0·잇달아 고침이 없으면 noteLearnDone을 부르지 않는다(하루 한 번까지). 하나라도 아니면 부른다', async () => {
    const today = todayInKorea()
    const done: LearnRule = { ...OLD, id: 'l0000a001', left: 0, used: today }
    const fresh: LearnRule = { ...OLD, id: 'l0000a002', left: 0, used: '2026-01-02' }
    const { worker } = start([done, fresh])
    await worker.emit(used([done.id, done.id]))
    expect(store.noteLearnDone).not.toHaveBeenCalled()
    await worker.emit(used([done.id, fresh.id]))
    expect(store.noteLearnDone).toHaveBeenCalledWith({ fake: 'sb' }, [done.id, fresh.id], today)
    await worker.emit(used(['l0000a00f']))
    expect(store.noteLearnDone).toHaveBeenCalledTimes(2)
    await worker.emit(used([]))
    expect(store.noteLearnDone).toHaveBeenCalledTimes(2)
  })

  it('AC-9305.1·AC-9305.3: [처음 학습]은 firstLearn을 묻고 답을 쥔다. 확인한 종류는 addLearnKinds로 저장한다', async () => {
    const { worker, now } = start()
    act(() => now().askFirst())
    expect(worker.posted).toEqual([{ type: 'firstLearn' }])
    expect(now().first).toBeNull()
    await worker.emit({ type: 'firstLearn', total: 3, kinds: [] })
    expect(now().first).toEqual({ total: 3, kinds: [] })
    act(() => now().confirmKinds(['LA358|lumbar']))
    expect(store.addLearnKinds).toHaveBeenCalledWith({ fake: 'sb' }, ['LA358|lumbar'])
  })
})

describe('AC-9413 약 넣기·빼기와 약 앞으로도', () => {
  const ASK = { drug: 'dexa', use: 'include' as const, procs: [{ key: 'KK090', name: 'IA' }] }

  it('AC-9413.2: drug(...)는 Worker에 그 진료의 drugHole(약·넣기/빼기·시술 키)을 보내고, 답의 ask로 약 앞으로도 띠가 생긴다. 답이 오면 메모를 다시 묻게 알린다', async () => {
    const { worker, onDrugHole, now } = start()
    act(() => now().drug('v1', { drug: 'dexa', use: 'include', procs: ['KK090'] }))
    expect(worker.posted).toEqual([{ type: 'drugHole', visitKey: 'v1', drug: 'dexa', use: 'include', procs: ['KK090'] }])
    expect(now().drugBand).toBeNull()
    await worker.emit({ type: 'drugHole', visitKey: 'v1', ok: true, ask: ASK })
    expect(now().drugBand).toEqual({ visitKey: 'v1', ask: ASK, phase: 'ask' })
    expect(onDrugHole).toHaveBeenCalledTimes(1)
  })

  it('AC-9413.2: 답이 실패(ok 거짓)이거나 물을 것이 없으면 띠가 없다', async () => {
    const { worker, onDrugHole, now } = start()
    act(() => now().drug('v1', { drug: 'dexa', use: 'exclude', procs: ['KK090'] }))
    await worker.emit({ type: 'drugHole', visitKey: 'v1', ok: false })
    expect(now().drugBand).toBeNull()
    expect(onDrugHole).toHaveBeenCalledTimes(1)
  })

  it('AC-9413.4: [앞으로도]는 물음의 시술마다 saveDrugChoice로 그 약 칸만 저장하고, 되면 저장함이며 다시 점검한다(onSaved). 학습 쪽 저장(onLearning)이 아니다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    const two = { drug: 'dexa', use: 'exclude' as const, procs: [{ key: 'LA331', name: 'SSNB' }, { key: 'KK090', name: 'IA' }] }
    act(() => now().drug('v1', { drug: 'dexa', use: 'exclude', procs: ['LA331', 'KK090'] }))
    await worker.emit({ type: 'drugHole', visitKey: 'v1', ok: true, ask: two })
    await act(async () => now().drugAlways())
    expect(store.saveDrugChoice).toHaveBeenCalledWith({ fake: 'sb' }, [
      { proc: 'LA331', drug: 'dexa', use: 'exclude' },
      { proc: 'KK090', drug: 'dexa', use: 'exclude' },
    ])
    expect(now().drugBand).toEqual({ visitKey: 'v1', ask: two, phase: 'saved' })
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(onLearning).not.toHaveBeenCalled()
  })

  it('AC-9413.4: 저장이 실패하면 실패이고 다시 점검하지 않는다. [다시 저장](drugAlways)은 같은 것을 다시 저장한다', async () => {
    const { worker, onSaved, now } = start()
    store.saveDrugChoice.mockResolvedValueOnce('failed')
    act(() => now().drug('v1', { drug: 'dexa', use: 'include', procs: ['KK090'] }))
    await worker.emit({ type: 'drugHole', visitKey: 'v1', ok: true, ask: ASK })
    await act(async () => now().drugAlways())
    expect(now().drugBand).toEqual({ visitKey: 'v1', ask: ASK, phase: 'failed' })
    expect(onSaved).not.toHaveBeenCalled()
    await act(async () => now().drugAlways())
    expect(store.saveDrugChoice).toHaveBeenCalledTimes(2)
    expect(now().drugBand?.phase).toBe('saved')
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-9413.4: [이번만]은 아무것도 저장하지 않고 띠만 닫는다. 다른 사람을 고르면 약 띠도 사라진다', async () => {
    const { worker, now } = start()
    act(() => now().drug('v1', { drug: 'dexa', use: 'include', procs: ['KK090'] }))
    await worker.emit({ type: 'drugHole', visitKey: 'v1', ok: true, ask: ASK })
    act(() => now().drugOnce())
    expect(now().drugBand).toBeNull()
    expect(store.saveDrugChoice).not.toHaveBeenCalled()
    act(() => now().drug('v1', { drug: 'dexa', use: 'include', procs: ['KK090'] }))
    await worker.emit({ type: 'drugHole', visitKey: 'v1', ok: true, ask: ASK })
    act(() => now().clearBand())
    expect(now().drugBand).toBeNull()
  })
})

// 11-29 오후(claim-memo-tune REQ-9415·9416, design.md 11-6): 저절로 학습 끔의 회색 띠·되돌림 끄기·반대 증거로 후보 지우기. Worker 메시지는 TASK-8 모양(reverted·autoOff·dropWaits)으로 흉내 낸다
describe('claim-memo-tune AC-9415 저절로 학습 끔과 AC-9416 되돌림·반대 증거', () => {
  const REVERTED: LearnRule = { ...OLD, id: 'l0000a008', name: 'KK090 · 무릎', on: false, off: 'reverted' }
  const usedWith = (ids: string[], dropWaits?: string[]): PrecheckToScreen => ({ type: 'learnUsed', ids, ...(dropWaits ? { dropWaits } : {}) }) as unknown as PrecheckToScreen

  it('AC-9415.4: autoOff만 온 learnAuto(학습할 줄·잇달아 고침·되돌림 없음)는 저장하지 않고 띠가 회색 저절로 학습 꺼짐(autoOff)이다. 다시 점검·onLearning도 없다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(auto({ seen: [], autoOff: true }))
    expect(store.saveLearnEdit).not.toHaveBeenCalled()
    expect(store.saveLearned).not.toHaveBeenCalled()
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'autoOff', ...NOTE })
    expect(onLearning).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9415.5·AC-9416.5: 끔이어도 잇달아 고침·되돌림은 saveLearnEdit 한 번(reverted 실음)으로 쓰고, 띠는 회색 autoOff에 잇달아 고침으로 끈 이름(off)과 되돌림으로 끈 이름(reverted, 저장된 학습 이름)이 실린다', async () => {
    const { worker, onLearning, now } = start()
    const phrases = { ...ourClinicPhrases(), learned: [{ ...OLD, name: 'KK062 · 손목', on: false, off: 'edited' as const }, REVERTED] }
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases, waited: 0, off: [OLD.id], reverted: [REVERTED.id] }))
    await worker.emit(auto({ seen: [], autoOff: true, misses: [OLD.id], reverted: [REVERTED.id] }))
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { seen: [], misses: [OLD.id], sameVisit: [], reverted: [REVERTED.id] })
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'autoOff', ...NOTE, off: ['KK062 · 손목'], reverted: ['KK090 · 무릎'] }))
    expect(onLearning).toHaveBeenCalledWith(phrases)
  })

  it('AC-9416.5: 켬에서 되돌림만 있으면 saveLearnEdit(reverted)으로 끄고 띠는 덧붙임(note)에 되돌림 이름이다(회색 띠 없음)', async () => {
    const { worker, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases: { ...ourClinicPhrases(), learned: [REVERTED] }, waited: 0, reverted: [REVERTED.id] }))
    await worker.emit(auto({ seen: [], reverted: [REVERTED.id] }))
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { seen: [], misses: [], sameVisit: [], reverted: [REVERTED.id] })
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'note', ...NOTE, reverted: ['KK090 · 무릎'] }))
  })

  it('AC-9416.4: 되돌림과 다른 줄의 후보가 함께면 한 번 쓰기(seen·reverted)이고 띠는 후보에 되돌림 이름이 붙는다. [이번만 고친 거예요]는 그 고침의 되돌릴 재료(되돌림 끄기 포함)로 undoLearnEdit이다', async () => {
    const { worker, now } = start()
    const undo = { rules: [{ ...REVERTED, on: true, off: undefined }], added: [], waits: [], waitAdded: ['w0000a001'] }
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases: { ...ourClinicPhrases(), learned: [REVERTED] }, reverted: [REVERTED.id], undo }))
    await worker.emit(auto({ reverted: [REVERTED.id], lines: [LINE] }))
    expect(store.saveLearnEdit).toHaveBeenCalledTimes(1)
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { seen: [AUTO], misses: [], sameVisit: [], reverted: [REVERTED.id] })
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'waiting', ...NOTE, lines: [LINE], reverted: ['KK090 · 무릎'] }))
    await act(async () => now().once())
    expect(store.undoLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, undo)
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'once' }))
  })

  it('AC-9416.4: 같은 고침이 그 자리를 다시 가르쳐 승격해 저장 결과에 reverted가 없으면 꺼짐(되돌림) 이름이 띠에 없다', async () => {
    const { worker, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ waited: 0, learned: [REVERTED.id] }))
    await worker.emit(auto({ reverted: [REVERTED.id] }))
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'learned', ...NOTE }))
    expect(now().band).not.toHaveProperty('reverted')
  })

  // 처음 학습 [고치기](now): 학습할 줄과 함께 되돌림·잇달아 고침이 오면 둘 다 쓴다(11-29 검토 고침). 되돌림 끄기가 먼저라 바로 학습이 그 자리를 다시 가르치면 다시 켜진다(AC-9416.4)
  const MISSED: LearnRule = { ...OLD, id: 'l0000a003', name: 'KK062 · 손목', on: false, off: 'edited' }
  const firstAuto = () => auto({ now: true, misses: [MISSED.id, REVERTED.id], reverted: [REVERTED.id], lines: [LINE] })
  const FIRST_EDIT = { seen: [], misses: [MISSED.id, REVERTED.id], sameVisit: [], reverted: [REVERTED.id] }
  const EDIT_UNDO = { rules: [{ ...MISSED, on: true, off: undefined, miss: 1 as const }, { ...REVERTED, on: true, off: undefined }], added: [], waits: [], waitAdded: [] }
  const offPhrases = { ...ourClinicPhrases(), learned: [MISSED, REVERTED] }

  it('AC-9416.3: 처음 학습 [고치기](now)에 학습할 줄과 함께 되돌림·잇달아 고침이 오면 먼저 saveLearnEdit(seen 없음·misses·reverted)으로 끄고 그 뒤 saveLearned로 바로 학습한다. 띠는 저절로 학습에 꺼짐·꺼짐(되돌림) 이름이고 onLearning은 마지막 값으로 한 번이다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases: offPhrases, waited: 0, off: [MISSED.id], reverted: [REVERTED.id], undo: EDIT_UNDO }))
    const learnedPhrases = { ...offPhrases, learned: [MISSED, REVERTED, { ...AUTO, id: 'l0000a001', made: todayInKorea() }] }
    store.saveLearned.mockResolvedValueOnce({ ok: true, phrases: learnedPhrases, added: ['l0000a001'], before: [] })
    await worker.emit(firstAuto())
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'learned', ...NOTE, lines: [LINE], off: ['KK062 · 손목'], reverted: ['KK090 · 무릎'] }))
    expect(store.saveLearnEdit).toHaveBeenCalledTimes(1)
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, FIRST_EDIT)
    expect(store.saveLearned).toHaveBeenCalledTimes(1)
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { add: [AUTO] })
    expect(store.saveLearnEdit.mock.invocationCallOrder[0]).toBeLessThan(store.saveLearned.mock.invocationCallOrder[0])
    expect(onLearning).toHaveBeenCalledTimes(1)
    expect(onLearning).toHaveBeenCalledWith(learnedPhrases)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-9416.3·AC-9416.4: 그 길에서 바로 학습이 같은 자리를 다시 가르쳐 다시 켠 학습은 꺼짐 이름에 없고, [이번만 고친 거예요]는 되돌림 끄기·잇달아 고침과 바로 학습을 함께 고치기 전으로 돌린다(undoLearnEdit 한 번)', async () => {
    const { worker, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases: offPhrases, waited: 0, off: [MISSED.id], reverted: [REVERTED.id], undo: EDIT_UNDO }))
    const relearned = { ...REVERTED, on: true, off: undefined, to: '새 문장' }
    store.saveLearned.mockResolvedValueOnce({ ok: true, phrases: { ...offPhrases, learned: [MISSED, relearned] }, added: [], before: [REVERTED, OLD] })
    await worker.emit(firstAuto())
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'learned', ...NOTE, lines: [LINE], off: ['KK062 · 손목'] }))
    await act(async () => now().once())
    expect(store.revertLearned).not.toHaveBeenCalled()
    expect(store.undoLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { rules: [...EDIT_UNDO.rules, OLD], added: [], waits: [], waitAdded: [] })
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'once' }))
  })

  it('AC-9416.3: 그 길에서 바로 학습이 실패하면 띠가 실패이고 [다시 저장]은 바로 학습만 다시 한다(되돌림·잇달아 고침은 두 번 쓰지 않는다). 끈 것은 그사이 onLearning으로 넘긴다. 앞 것이 실패하면 바로 학습을 부르지 않는다', async () => {
    const { worker, onLearning, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases: offPhrases, waited: 0, off: [MISSED.id], reverted: [REVERTED.id], undo: EDIT_UNDO }))
    store.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    store.saveLearned.mockResolvedValueOnce({ ok: true, phrases: offPhrases, added: ['l0000a001'], before: [] })
    await worker.emit(firstAuto())
    await waitFor(() => expect(now().band).toMatchObject({ phase: 'failed', code: 'E-LEARN-SAVE' }))
    expect(onLearning).toHaveBeenCalledWith(null)
    await act(async () => now().retry())
    expect(store.saveLearnEdit).toHaveBeenCalledTimes(1)
    expect(store.saveLearned).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'learned', ...NOTE, lines: [LINE], off: ['KK062 · 손목'], reverted: ['KK090 · 무릎'] }))
    cleanup()
    store.saveLearnEdit.mockReset()
    store.saveLearned.mockReset()
    store.saveLearnEdit.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    const again = start()
    await again.worker.emit(firstAuto())
    await waitFor(() => expect(again.now().band).toMatchObject({ phase: 'failed', code: 'E-LEARN-SAVE' }))
    expect(store.saveLearned).not.toHaveBeenCalled()
  })

  // 처음 학습 길의 두 쓰기 사이(11-29 다시 검토 고침): 끈 뒤에는 바로 학습을 늘 쓰고, 늦게 끝난 앞 고침은 새 고침의 띠·되돌릴 재료·[다시 저장]을 덮지 않는다
  /** 시험이 끝낼 때를 정하는 답 */
  function later() {
    let resolve: (value: unknown) => void = () => {}
    const promise = new Promise((done) => {
      resolve = done
    })
    return { promise, resolve }
  }
  const firstEdited = () => edited({ phrases: offPhrases, waited: 0, off: [MISSED.id], reverted: [REVERTED.id], undo: EDIT_UNDO })
  const learnedPhrases = { ...offPhrases, learned: [MISSED, REVERTED, { ...AUTO, id: 'l0000a001', made: todayInKorea() }] }

  it('AC-9416.3: 그 길에서 saveLearnEdit을 기다리는 사이 메모 칸이 닫혀도(Flow 단계를 옮김) 끈 뒤 saveLearned로 바로 학습을 쓴다(학습을 잃지 않는다). 위(ClaimScreen)는 남아 있으니 새 학습 쪽을 onLearning으로 넘긴다', async () => {
    const { worker, onLearning, hook } = start()
    const edit = later()
    store.saveLearnEdit.mockReturnValueOnce(edit.promise)
    store.saveLearned.mockResolvedValueOnce({ ok: true, phrases: learnedPhrases, added: ['l0000a001'], before: [] })
    await worker.emit(firstAuto())
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, FIRST_EDIT)
    hook.unmount()
    await act(async () => edit.resolve(firstEdited()))
    await waitFor(() => expect(store.saveLearned).toHaveBeenCalledTimes(1))
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { add: [AUTO] })
    await waitFor(() => expect(onLearning).toHaveBeenCalledWith(learnedPhrases))
    expect(onLearning).toHaveBeenCalledTimes(1)
  })

  it('AC-9416.4: 그 길의 바로 학습이 다음 고침(다른 진료)보다 늦게 끝나도 새 진료의 띠와 [이번만 고친 거예요] 재료를 덮지 않는다. 쓰기는 모두 하고 마지막 값은 onLearning으로 넘긴다', async () => {
    const { worker, onLearning, now } = start()
    const firstEdit = later()
    const nextEdit = later()
    const learn = later()
    store.saveLearnEdit.mockReturnValueOnce(firstEdit.promise).mockReturnValueOnce(nextEdit.promise)
    store.saveLearned.mockReturnValueOnce(learn.promise)
    await worker.emit(firstAuto())
    await worker.emit(auto({ visitKey: 'v2', lines: [LINE] }))
    await act(async () => firstEdit.resolve(firstEdited()))
    await waitFor(() => expect(store.saveLearned).toHaveBeenCalledTimes(1))
    const nextUndo = { rules: [], added: [], waits: [], waitAdded: ['w0000a009'] }
    await act(async () => nextEdit.resolve(edited({ undo: nextUndo })))
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v2', phase: 'waiting', ...NOTE, lines: [LINE] }))
    await act(async () => learn.resolve({ ok: true, phrases: learnedPhrases, added: ['l0000a001'], before: [] }))
    await waitFor(() => expect(onLearning).toHaveBeenLastCalledWith(learnedPhrases))
    expect(now().band).toEqual({ visitKey: 'v2', phase: 'waiting', ...NOTE, lines: [LINE] })
    await act(async () => now().once())
    expect(store.revertLearned).not.toHaveBeenCalled()
    expect(store.undoLearnEdit).toHaveBeenCalledTimes(1)
    expect(store.undoLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, nextUndo)
  })

  it('AC-9416.3: 그 길의 끄기가 다음 고침보다 늦게 끝나도 다음 고침의 실패 띠와 [다시 저장]을 앞 진료 일로 바꾸지 않는다(앞 진료의 바로 학습은 그래도 쓴다)', async () => {
    const { worker, now } = start()
    const firstEdit = later()
    store.saveLearnEdit.mockReturnValueOnce(firstEdit.promise).mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    await worker.emit(firstAuto())
    await worker.emit(auto({ visitKey: 'v2' }))
    await waitFor(() => expect(now().band).toMatchObject({ visitKey: 'v2', phase: 'failed', code: 'E-LEARN-SAVE' }))
    await act(async () => firstEdit.resolve(firstEdited()))
    await waitFor(() => expect(store.saveLearned).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(now().band).toMatchObject({ visitKey: 'v2', phase: 'failed', code: 'E-LEARN-SAVE' })
    await act(async () => now().retry())
    expect(store.saveLearnEdit).toHaveBeenCalledTimes(3)
    expect(store.saveLearnEdit).toHaveBeenLastCalledWith({ fake: 'sb' }, { seen: [AUTO], misses: [], sameVisit: [] })
    expect(store.saveLearned).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(now().band).toMatchObject({ visitKey: 'v2', phase: 'waiting' }))
  })

  it('AC-9416.3·AC-9416.5: 그 길에서 끄기는 됐고 바로 학습만 실패하면 실패 띠에도 이미 끈 학습 이름(꺼짐·꺼짐(되돌림))이 보이고, 위에는 앞 쓰기의 값 대신 onLearning(null)로 서버 값을 다시 읽게 한다', async () => {
    const { worker, onLearning, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(firstEdited())
    store.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    await worker.emit(firstAuto())
    await waitFor(() =>
      expect(now().band).toEqual({ visitKey: 'v1', phase: 'failed', ...NOTE, lines: [LINE], off: ['KK062 · 손목'], reverted: ['KK090 · 무릎'], code: 'E-LEARN-SAVE' }),
    )
    expect(onLearning).toHaveBeenCalledTimes(1)
    expect(onLearning).toHaveBeenCalledWith(null)
  })

  it('AC-9416.4: 그 실패 띠의 [다시 저장]으로 바로 학습이 같은 자리를 다시 가르쳐 다시 켠 학습은 실패 띠에 있던 꺼짐(되돌림) 이름이 남지 않는다', async () => {
    const { worker, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(firstEdited())
    store.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    const relearned = { ...REVERTED, on: true, off: undefined, to: '새 문장' }
    store.saveLearned.mockResolvedValueOnce({ ok: true, phrases: { ...offPhrases, learned: [MISSED, relearned] }, added: [], before: [REVERTED] })
    await worker.emit(firstAuto())
    await waitFor(() => expect(now().band).toMatchObject({ phase: 'failed', reverted: ['KK090 · 무릎'] }))
    await act(async () => now().retry())
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'learned', ...NOTE, lines: [LINE], off: ['KK062 · 손목'] }))
    expect(now().band).not.toHaveProperty('reverted')
  })

  it('AC-9415.7: autoOff 칸이 없으면 회색 띠가 아니다: 모양 물음만이면 저장 없이 덧붙임, 잇달아 고침만이면 저장 뒤 덧붙임(note)이다', async () => {
    const { worker, now } = start()
    await worker.emit(auto({ seen: [], style: [LEVEL] }))
    expect(now().band).toMatchObject({ phase: 'note' })
    store.saveLearnEdit.mockResolvedValueOnce(edited({ waited: 0 }))
    await worker.emit(auto({ seen: [], misses: [OLD.id] }))
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'note', ...NOTE }))
  })

  it('AC-9415.6: 회색 띠의 [학습하기]는 [조건 바꾸기]와 같은 학습 창이고, 학습 창 [저장]은 후보를 거치지 않고 saveLearned로 바로 학습이다(잇달아 고침을 쓴 뒤여도 지울 학습 없음)', async () => {
    const { worker, onLearning, now } = start()
    store.saveLearnEdit.mockResolvedValueOnce(edited({ waited: 0, undo: { rules: [OLD], added: [], waits: [], waitAdded: [] } }))
    await worker.emit(auto({ seen: [], autoOff: true, misses: [OLD.id] }))
    await waitFor(() => expect(now().band?.phase).toBe('autoOff'))
    act(() => now().openDialog('v1'))
    expect(worker.posted).toEqual([{ type: 'learnDraft', visitKey: 'v1' }])
    await worker.emit(DRAFT)
    expect(now().dialog).toEqual({ draft: DRAFT, saving: false, error: null })
    await act(async () => now().saveDialog({ rules: [{ ...AUTO, update: null }], styles: [] }))
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { remove: [], add: [AUTO], update: [] })
    expect(store.saveLearnEdit).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'saved' }))
    expect(onLearning).toHaveBeenCalledTimes(2)
  })

  it('AC-9416.1: learnUsed의 dropWaits는 dropLearnWaits로 한 번 쓰고(ids는 noteLearnDone), 둘 다 끝난 뒤 onLearning(null)이 한 번이다. 띠·다시 점검은 없다', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(usedWith(['l0000a001'], ['w0000a001', 'w0000a002']))
    expect(store.noteLearnDone).toHaveBeenCalledWith({ fake: 'sb' }, ['l0000a001'], todayInKorea())
    await waitFor(() => expect(store.dropLearnWaits).toHaveBeenCalledWith({ fake: 'sb' }, ['w0000a001', 'w0000a002']))
    await waitFor(() => expect(onLearning).toHaveBeenCalledWith(null))
    await act(async () => {})
    expect(onLearning).toHaveBeenCalledTimes(1)
    expect(store.dropLearnWaits).toHaveBeenCalledTimes(1)
    expect(onSaved).not.toHaveBeenCalled()
    expect(now().band).toBeNull()
  })

  it('AC-9416.1: ids가 비고 dropWaits만 있으면 noteLearnDone 없이 dropLearnWaits만 부른다. dropWaits가 없거나 비면 dropLearnWaits를 부르지 않고, 지우기가 실패하면 onLearning을 부르지 않는다', async () => {
    const { worker, onLearning } = start()
    await worker.emit(usedWith([], ['w0000a001']))
    await waitFor(() => expect(store.dropLearnWaits).toHaveBeenCalledWith({ fake: 'sb' }, ['w0000a001']))
    expect(store.noteLearnDone).not.toHaveBeenCalled()
    await waitFor(() => expect(onLearning).toHaveBeenCalledTimes(1))
    await worker.emit(usedWith(['l0000a001']))
    await worker.emit(usedWith(['l0000a001'], []))
    expect(store.dropLearnWaits).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onLearning).toHaveBeenCalledTimes(3))
    store.dropLearnWaits.mockResolvedValueOnce('failed')
    await worker.emit(usedWith([], ['w0000a002']))
    await act(async () => {})
    expect(store.dropLearnWaits).toHaveBeenCalledTimes(2)
    expect(onLearning).toHaveBeenCalledTimes(3)
  })
})

describe('design.md 1절 울타리', () => {
  it('AC-9301.5: 저장은 memo/useLearned.ts가 저장 함수로만 한다(환자 줄 화면 rows/는 저장 함수를 부르지 않는다). 옛 남은 확인 바꾸기(tickLearned)는 부르지 않는다', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/claim/memo/useLearned.ts'), 'utf-8')
    expect(text).toContain("from '@/lib/storage/claimSettings'")
    expect(text).not.toMatch(/\b(localStorage|sessionStorage|indexedDB|console)\b/)
    expect(text).not.toMatch(/\btickLearned\b/)
  })
})

describe('memo-auto REQ-10712 고친 자리 단추(저절로 맞추기를 켠 병원)', () => {
  /** 저절로 맞추기를 켠 병원의 learnAuto(specs/memo-auto design.md 7절): 후보(seen) 대신 ask */
  const asked = (over: Record<string, unknown> = {}): PrecheckToScreen => auto({ seen: [], ask: [AUTO], ...over })

  it('AC-10712.1: ask가 있으면 아무것도 저장하지 않고 띠가 ask(그 학습할 줄 · 줄 보기)다. 후보 · 학습함 · 꺼짐 띠가 아니다', async () => {
    const { worker, onLearning, now } = start()
    await worker.emit(asked({ lines: [LINE], autoOff: true }))
    expect(store.saveLearnEdit).not.toHaveBeenCalled()
    expect(store.saveLearned).not.toHaveBeenCalled()
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'ask', ask: [AUTO], ...NOTE, lines: [LINE] })
    expect(onLearning).not.toHaveBeenCalled()
  })

  it('AC-10712.2: [앞으로도 이렇게]는 saveLearned({ add: ask })로 바로 학습하고 띠가 askSaved이며 새 학습 쪽을 onLearning으로 넘긴다(다시 점검 없음)', async () => {
    const { worker, onSaved, onLearning, now } = start()
    await worker.emit(asked({ lines: [LINE] }))
    await act(async () => now().askAlways())
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { add: [AUTO] })
    expect(store.saveLearnEdit).not.toHaveBeenCalled()
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'askSaved', ...NOTE, lines: [LINE] }))
    expect(onLearning).toHaveBeenCalledWith(ourClinicPhrases())
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-10712.2: 저장이 실패하면 지금처럼 E-LEARN-SAVE · E-LEARN-PERSONAL 실패 띠이고 [다시 저장]은 같은 것을 다시 저장해 askSaved가 된다', async () => {
    const { worker, onLearning, now } = start()
    await worker.emit(asked())
    store.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-PERSONAL', limit: false })
    await act(async () => now().askAlways())
    await waitFor(() => expect(now().band).toMatchObject({ visitKey: 'v1', phase: 'failed', code: 'E-LEARN-PERSONAL' }))
    expect(onLearning).not.toHaveBeenCalled()
    store.saveLearned.mockResolvedValueOnce({ ok: false, code: 'E-LEARN-SAVE', limit: false })
    await act(async () => now().retry())
    await waitFor(() => expect(now().band).toMatchObject({ phase: 'failed', code: 'E-LEARN-SAVE' }))
    await act(async () => now().retry())
    expect(store.saveLearned).toHaveBeenCalledTimes(3)
    for (const call of store.saveLearned.mock.calls) expect(call).toEqual([{ fake: 'sb' }, { add: [AUTO] }])
    await waitFor(() => expect(now().band).toMatchObject({ visitKey: 'v1', phase: 'askSaved' }))
    expect(onLearning).toHaveBeenCalledTimes(1)
  })

  it('AC-10712.3: [이번만]은 아무것도 저장하지 않고 띠가 askOnce다', async () => {
    const { worker, onLearning, now } = start()
    await worker.emit(asked({ personal: 1 }))
    act(() => now().askOnce())
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'askOnce', ...NOTE, personal: 1 })
    for (const fn of Object.values(store)) expect(fn).not.toHaveBeenCalled()
    expect(onLearning).not.toHaveBeenCalled()
  })

  it('AC-10712.3: ask 띠가 아니면 [앞으로도 이렇게] · [이번만]은 아무것도 하지 않는다', async () => {
    const { worker, now } = start()
    await worker.emit(auto({ seen: [], personal: 1 }))
    const before = now().band
    await act(async () => now().askAlways())
    act(() => now().askOnce())
    expect(store.saveLearned).not.toHaveBeenCalled()
    expect(now().band).toEqual(before)
  })

  it('AC-10712.4: valueKinds가 있으면 띠 덧붙임에 싣는다. ask 없이 valueKinds만 있으면 저장 없이 덧붙임(note) 띠다', async () => {
    const { worker, now } = start()
    await worker.emit(auto({ seen: [], valueKinds: ['좌우', '레벨'], valueOnly: 2 }))
    expect(store.saveLearnEdit).not.toHaveBeenCalled()
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'note', ...NOTE, valueOnly: 2, valueKinds: ['좌우', '레벨'] })
    await worker.emit(asked({ valueKinds: ['약'] }))
    expect(now().band).toEqual({ visitKey: 'v1', phase: 'ask', ask: [AUTO], ...NOTE, valueKinds: ['약'] })
    await act(async () => now().askAlways())
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'askSaved', ...NOTE, valueKinds: ['약'] }))
  })

  it('AC-10712.5: ask와 함께 잇달아 고침 · 되돌림이 오면 그것은 지금처럼 saveLearnEdit로 저장하고, 띠는 ask에 끈 학습 이름을 싣는다', async () => {
    const { worker, onLearning, now } = start()
    const phrases = { ...ourClinicPhrases(), learned: [{ ...OLD, name: 'KK062 · 손목', on: false, off: 'edited' as const }, { ...OLD, id: 'l0000a003', name: 'KK090 · 무릎', on: false, off: 'reverted' as const }] }
    store.saveLearnEdit.mockResolvedValueOnce(edited({ phrases, waited: 0, off: [OLD.id], reverted: ['l0000a003'] }))
    await worker.emit(asked({ misses: [OLD.id], reverted: ['l0000a003'], sameVisit: ['k1'] }))
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { seen: [], misses: [OLD.id], sameVisit: ['k1'], reverted: ['l0000a003'] })
    expect(store.saveLearned).not.toHaveBeenCalled()
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'ask', ask: [AUTO], ...NOTE, off: ['KK062 · 손목'], reverted: ['KK090 · 무릎'] }))
    expect(onLearning).toHaveBeenCalledWith(phrases)
    await act(async () => now().askAlways())
    expect(store.saveLearned).toHaveBeenCalledWith({ fake: 'sb' }, { add: [AUTO] })
    await waitFor(() => expect(now().band).toMatchObject({ phase: 'askSaved', off: ['KK062 · 손목'], reverted: ['KK090 · 무릎'] }))
  })

  it('AC-10712.5: 저절로 맞추기를 끈 병원(ask 없는 learnAuto)은 지금과 똑같이 후보를 saveLearnEdit로 저장하고 후보 띠다', async () => {
    const { worker, now } = start()
    await worker.emit(auto({ lines: [LINE] }))
    expect(store.saveLearnEdit).toHaveBeenCalledWith({ fake: 'sb' }, { seen: [AUTO], misses: [], sameVisit: [] })
    await waitFor(() => expect(now().band).toEqual({ visitKey: 'v1', phase: 'waiting', ...NOTE, lines: [LINE] }))
  })
})
