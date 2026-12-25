// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { createElement, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RoleProvider } from '@/components/shell/role'
import { ViewingProvider } from '@/components/shell/viewing'
import { todayInKorea } from '@/lib/analytics/dates'
import { ourClinicPhrases } from '@/lib/precheck/memo'
import { emptyState } from '@/lib/precheck/memo/autoState'
import type { Ask, BuildResult, Change, FirstEval, LastEval, MemoAutoState, MemoWarn, TuneResult } from '@/types/memoAuto'
import type { PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { claimChannel } from './claimLoad'
import { hidesDefaultBand } from './memo/AutoBand'
import { useMemoAuto } from './useMemoAuto'

// 청구 탭 [자료 불러오기]의 메모 설정 저절로 맞추기 차례(specs/memo-auto design.md 0 · 11-1절, REQ-10711).
// 저장소(lib/storage/memoAuto)와 supabase · Worker는 가짜다. 차례는 함께 쓰는 기록(log)으로 본다. 문구 · 바뀜 · 물음 글은 지어낸 것이다(환자 글자 없음)

const log = vi.hoisted(() => [] as string[])
const store = vi.hoisted(() => ({
  readMemoAuto: vi.fn(),
  resetMemoAuto: vi.fn(),
  applyPendingNow: vi.fn(),
  readFirstEntered: vi.fn(),
  saveFirstBuild: vi.fn(),
  saveTune: vi.fn(),
  revertMemoAuto: vi.fn(),
  answerMemoAsk: vi.fn(),
  markMemoAutoSeen: vi.fn(),
}))
vi.mock('@/lib/storage/memoAuto', () => store)

/** 병원 문구 줄(claim_hospital_settings의 phrases · updated_at). fail이면 읽기 오류 */
const hosp = vi.hoisted(() => ({ row: null as unknown, fail: false }))
const SB = vi.hoisted(() => ({
  from(table: string) {
    return {
      select(columns: string) {
        return {
          maybeSingle() {
            log.push(`read ${table}(${columns})`)
            return Promise.resolve(hosp.fail ? { data: null, error: { message: 'x' } } : { data: hosp.row, error: null })
          },
        }
      },
    }
  },
}))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => SB }))

const READ_PHRASES = 'read claim_hospital_settings(phrases, updated_at)'
const TODAY = todayInKorea()
const READ_AT = '2026-12-09T01:00:00+00:00'
/** 지금 병원 문구(손본 것)와 처음 만들기가 만든 문구. 저장소 · Worker가 가짜라 모양만 본다 */
const OLD = { ...ourClinicPhrases(), TPL: { ...ourClinicPhrases().TPL, sideStyle: 'ko' } }
const NEW = { ...ourClinicPhrases(), TPL: { ...ourClinicPhrases().TPL, sideStyle: 'en' } }

const change = (id: string, over: Partial<Change> = {}): Change => ({
  id,
  at: TODAY,
  who: 'auto',
  kind: 'line',
  label: '처방 문구',
  what: 'KK062 가상주사',
  before: '{좌우} 가상주사',
  after: '{좌우} {부위} 가상주사',
  ex: '예: Rt knee 가상주사',
  n: 6,
  of: 7,
  p: 5,
  edits: [{ path: '/CODEMAP/KK062/memo', before: 'a', after: 'b' }],
  ...over,
})
const ask = (id: string, over: Partial<Ask> = {}): Ask => ({
  id,
  at: '2026-12-09',
  kind: 'split',
  key: `k-${id}`,
  label: '글 모양',
  what: '좌우 표기',
  a: { text: 'Rt knee', n: 12, edits: [] },
  b: { text: '우측 무릎', n: 9, edits: [] },
  of: 21,
  ...over,
})
const FIRST: FirstEval = { at: TODAY, memos: 1240, made: 2, visits: 412, before: 128, after: 305 }
const WARN: MemoWarn = { ruleId: 'HY-11', title: 'K-L 4등급 기록·무릎 X선 근거', target: '연골주사', need: 'K-L 등급', code: 'KK090', n: 214, k: 0 }
const lastEval = (over: Partial<LastEval> = {}): LastEval => ({ at: '2026-12-09', from: '2026-12-01', to: '2026-12-09', visits: 100, same: 40, first: null, warns: [], ...over })
const st = (over: Partial<MemoAutoState> = {}): MemoAutoState => ({ ...emptyState(), updatedAt: '2026-12-09T02:00:00+00:00', ...over })

const MADE_CHANGES = [change('c1', { group: 'first', kind: 'shape', label: '글 모양', what: '좌우 표기' }), change('c2', { group: 'first' })]
const MADE: BuildResult = { kind: 'made', phrases: NEW, changes: MADE_CHANGES, origin: {}, memos: 1240, visits: 412, before: 128, after: 305 }
const MADE_STATE = st({ changes: MADE_CHANGES, lastEval: lastEval({ first: FIRST }) })
const TUNED: TuneResult = { pending: [], asks: [ask('a1')], eval: { at: TODAY, from: '2026-12-01', to: TODAY, visits: 412, same: 305 }, months: { [TODAY.slice(0, 7)]: { v: 412, e: 107 } }, warns: [WARN] }

type Listener = (event: Event) => void
type BuildAsk = Extract<PrecheckFromScreen, { type: 'memoAutoBuild' }>
type TuneAsk = Extract<PrecheckFromScreen, { type: 'memoAutoTune' }>
/** 가짜 Worker: 만들기 · 다듬기 물음에 reply가 정한 답(null이면 답 없음 — 시험이 emit) */
function fakeWorker() {
  const listeners = new Set<Listener>()
  const posted: PrecheckFromScreen[] = []
  const reply = {
    build: (m: BuildAsk): PrecheckToScreen | null => ({ type: 'memoAutoBuild', ask: m.ask, load: m.load, ok: true, result: MADE }),
    tune: (m: TuneAsk): PrecheckToScreen | null => ({ type: 'memoAutoTune', ask: m.ask, load: m.load, ok: true, result: TUNED }),
  }
  const emit = (data: PrecheckToScreen) => listeners.forEach((fn) => fn({ data } as unknown as Event))
  return {
    posted,
    reply,
    emit,
    of: <T extends PrecheckFromScreen['type']>(type: T) => posted.filter((m) => m.type === type) as Extract<PrecheckFromScreen, { type: T }>[],
    postMessage(message: unknown) {
      const m = message as PrecheckFromScreen
      posted.push(m)
      if (m.type !== 'loadStart') log.push(`post ${m.type}`)
      const answer = m.type === 'memoAutoBuild' ? reply.build(m) : m.type === 'memoAutoTune' ? reply.tune(m) : null
      if (answer) queueMicrotask(() => emit(answer))
    },
    addEventListener(type: string, fn: Listener) {
      if (type === 'message') listeners.add(fn)
    },
  }
}

function start(opts: { desk?: boolean; viewing?: boolean } = {}) {
  const worker = fakeWorker()
  const channel = claimChannel(worker)
  const onChanged = vi.fn(() => void log.push('recheck'))
  const onLearn = vi.fn(() => void log.push('learn'))
  const wrapper = ({ children }: { children: ReactNode }) =>
    // .ts 파일이라 JSX 대신 createElement: 자식은 셋째 인자로 넘기고 props 모양만 맞춘다
    createElement(
      RoleProvider,
      { desk: opts.desk === true } as ComponentProps<typeof RoleProvider>,
      createElement(ViewingProvider, { viewing: opts.viewing ? { hospitalId: 'h-2', name: '가상의원' } : null } as ComponentProps<typeof ViewingProvider>, children),
    )
  const hook = renderHook(() => useMemoAuto(channel, { onChanged }), { wrapper })
  const load = channel.startLoad()
  const now = () => hook.result.current
  const before = (at = load) => act(() => now().beforeCheck(at, onLearn))
  const after = (at = load) => act(() => now().afterCheck(at))
  return { worker, channel, onChanged, onLearn, hook, load, now, before, after }
}

/** 가짜 저장소 함수마다 기록을 남기고 기본 답을 준다(켠 병원 · 줄 없음 · 처음 만들기 made) */
function storeDefaults() {
  const logged = <A extends unknown[], R>(name: string, value: (...args: A) => R) => (...args: A) => {
    log.push(name)
    return value(...args)
  }
  store.readMemoAuto.mockImplementation(logged('readMemoAuto', () => Promise.resolve(null)))
  store.resetMemoAuto.mockImplementation(logged('resetMemoAuto', () => Promise.resolve(st())))
  store.applyPendingNow.mockImplementation(logged('applyPendingNow', () => Promise.resolve({ phrases: OLD, applied: [] })))
  store.readFirstEntered.mockImplementation(logged('readFirstEntered', () => Promise.resolve('2026-11-20')))
  store.saveFirstBuild.mockImplementation(logged('saveFirstBuild', () => Promise.resolve({ phrases: NEW, state: MADE_STATE })))
  store.saveTune.mockImplementation(logged('saveTune', () => Promise.resolve(st({ ...MADE_STATE, asks: TUNED.asks, lastEval: lastEval({ first: FIRST, warns: [WARN] }) }))))
  store.revertMemoAuto.mockImplementation(logged('revertMemoAuto', () => Promise.resolve({ phrases: OLD, state: st() })))
  store.answerMemoAsk.mockImplementation(logged('answerMemoAsk', () => Promise.resolve({ phrases: OLD, state: st() })))
  store.markMemoAutoSeen.mockImplementation(logged('markMemoAutoSeen', () => Promise.resolve('done')))
}

beforeEach(() => {
  log.length = 0
  hosp.row = { phrases: OLD, updated_at: READ_AT }
  hosp.fail = false
  for (const fn of Object.values(store)) fn.mockReset()
  storeDefaults()
})
afterEach(() => cleanup())

describe('AC-10711.1 불러오기 차례(켠 병원)', () => {
  it('AC-10711.1: 줄 없음(= 켬)이면 줄 읽기 → memoAutoOn{on:true} → 병원 문구 읽기 → 진행 익히기 → readFirstEntered → memoAutoBuild → saveFirstBuild 차례이고, 그다음에야 beforeCheck가 끝난다', async () => {
    const { worker, load, before } = start()
    await before()
    expect(log).toEqual(['readMemoAuto', 'post memoAutoOn', READ_PHRASES, 'learn', 'readFirstEntered', 'post memoAutoBuild', 'saveFirstBuild'])
    expect(worker.of('memoAutoOn')).toEqual([{ type: 'memoAutoOn', on: true }])
    expect(worker.of('memoAutoBuild')).toEqual([{ type: 'memoAutoBuild', ask: expect.any(Number), load, phrases: OLD, state: emptyState(), since: '2026-11-20', today: TODAY }])
    expect(store.saveFirstBuild).toHaveBeenCalledExactlyOnceWith(SB, { readAt: READ_AT, result: MADE, state: emptyState(), today: TODAY })
  })

  it('AC-10711.1: beforeCheck는 처음 만든 것을 저장할 때까지 끝나지 않는다(새 설정으로 점검하게 — 기본 문구 메모가 먼저 보이지 않음)', async () => {
    let saved!: (value: unknown) => void
    store.saveFirstBuild.mockImplementation(() => new Promise((resolve) => (saved = resolve)))
    const { now, load } = start()
    let done = false
    let running!: Promise<void>
    act(() => {
      running = now().beforeCheck(load).then(() => void (done = true))
    })
    await act(async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve()
    })
    expect(store.saveFirstBuild).toHaveBeenCalledTimes(1)
    expect(done).toBe(false)
    await act(async () => {
      saved({ phrases: NEW, state: MADE_STATE })
      await running
    })
    expect(done).toBe(true)
  })

  it('AC-10711.1: 줄 문구가 없으면(병원 문구 줄 없음) 문구 null · 읽은 때 null로 만들고 저장한다', async () => {
    hosp.row = null
    const { worker, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')[0].phrases).toBeNull()
    expect(store.saveFirstBuild.mock.calls[0][1]).toMatchObject({ readAt: null })
  })

  it('AC-10711.1: pending이 있으면 처음 만들기 앞에 applyPendingNow로 넣고, 넣은 뒤 줄을 다시 읽어 그 기록으로 잇는다', async () => {
    const pending = [change('p1')]
    const afterApply = st({ changes: [change('p1')], lastEval: lastEval({ first: FIRST }) })
    store.readMemoAuto.mockReset()
    store.readMemoAuto
      .mockImplementationOnce(() => (log.push('readMemoAuto'), Promise.resolve(st({ pending, lastEval: lastEval({ first: FIRST }) }))))
      .mockImplementationOnce(() => (log.push('readMemoAuto'), Promise.resolve(afterApply)))
    store.applyPendingNow.mockImplementation(() => (log.push('applyPendingNow'), Promise.resolve({ phrases: NEW, applied: [change('p1')] })))
    const { now, before, after, worker } = start()
    await before()
    expect(log).toEqual(['readMemoAuto', 'post memoAutoOn', 'applyPendingNow', 'readMemoAuto', READ_PHRASES])
    expect(store.applyPendingNow).toHaveBeenCalledExactlyOnceWith(SB, TODAY)
    // 처음 만든 기록이 있어 만들지 않는다. 넣은 바뀜은 안 본 저절로 바뀜 띠에 든다
    expect(worker.of('memoAutoBuild')).toEqual([])
    expect(now().bands?.changed.map((item) => item.id)).toEqual(['p1'])
    await after()
    expect(worker.of('memoAutoTune')[0].state).toEqual(afterApply)
  })

  it('AC-10711.1: 처음 만든 기록이 있으면 만들지 않고 진행 익히기도 없다', async () => {
    store.readMemoAuto.mockResolvedValue(st({ lastEval: lastEval({ first: FIRST }) }))
    const { worker, onLearn, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toEqual([])
    expect(onLearn).not.toHaveBeenCalled()
    expect(store.readFirstEntered).not.toHaveBeenCalled()
    expect(store.saveFirstBuild).not.toHaveBeenCalled()
  })

  it("AC-10711.1: 줄이 깨졌으면('broken') resetMemoAuto로 다시 쓴 줄로 잇는다", async () => {
    store.readMemoAuto.mockImplementation(() => (log.push('readMemoAuto'), Promise.resolve('broken')))
    store.resetMemoAuto.mockImplementation(() => (log.push('resetMemoAuto'), Promise.resolve(st({ lastEval: lastEval({ first: FIRST }) }))))
    const { worker, before } = start()
    await before()
    expect(store.resetMemoAuto).toHaveBeenCalledExactlyOnceWith(SB, TODAY)
    expect(log.slice(0, 3)).toEqual(['readMemoAuto', 'resetMemoAuto', 'post memoAutoOn'])
    expect(worker.of('memoAutoOn')).toEqual([{ type: 'memoAutoOn', on: true }])
  })

  it('AC-10711.1: 점검 뒤 afterCheck는 memoAutoTune{on:true, 만든 뒤 문구 · 기록 · 오늘} → saveTune(다듬기 결과)이다', async () => {
    const { worker, load, before, after } = start()
    await before()
    log.length = 0
    await after()
    expect(log).toEqual(['post memoAutoTune', 'saveTune'])
    expect(worker.of('memoAutoTune')).toEqual([{ type: 'memoAutoTune', ask: expect.any(Number), load, phrases: NEW, state: MADE_STATE, on: true, today: TODAY }])
    expect(store.saveTune).toHaveBeenCalledExactlyOnceWith(SB, TUNED)
  })

  it('AC-10711.1·AC-10711.4: 처음 만든 것을 저장하면 띠는 처음 만듦(그 묶음 · 숫자)이고, 다듬기 뒤에는 물음 · 경고가 더해진다', async () => {
    const { now, before, after } = start()
    await before()
    expect(now().bands).toEqual({ asks: [], warns: [], changed: [], first: { eval: FIRST, changes: MADE_CHANGES }, few: null })
    expect(hidesDefaultBand(now().bands)).toBe(false)
    await after()
    expect(now().bands).toEqual({ asks: [ask('a1')], warns: [WARN], changed: [], first: { eval: FIRST, changes: MADE_CHANGES }, few: null })
  })

  it('AC-10711.5: 처음 만들기가 few이고 병원 문구가 기본값뿐(줄 없음)이면 적음 띠(메모 수)이고 기본 문구 띠를 숨긴다', async () => {
    hosp.row = null
    store.saveFirstBuild.mockResolvedValue({ phrases: null, state: st({ lastEval: lastEval({ few: 18 }) }) })
    const { worker, now, before } = start()
    worker.reply.build = (m) => ({ type: 'memoAutoBuild', ask: m.ask, load: m.load, ok: true, result: { kind: 'few', memos: 18 } })
    await before()
    expect(now().bands).toEqual({ asks: [], warns: [], changed: [], first: null, few: 18 })
    expect(hidesDefaultBand(now().bands)).toBe(true)
  })

  it('AC-10711.5: 병원 문구를 손본 병원이면 few여도 적음 띠가 없다(처음 질문으로 이끌 병원이 아님)', async () => {
    store.saveFirstBuild.mockResolvedValue({ phrases: null, state: st({ lastEval: lastEval({ few: 18 }) }) })
    const { worker, now, before } = start()
    worker.reply.build = (m) => ({ type: 'memoAutoBuild', ask: m.ask, load: m.load, ok: true, result: { kind: 'few', memos: 18 } })
    await before()
    expect(now().bands).toBeNull()
  })
})

describe('AC-20702.4 숨어서 끝낸 점검을 되살릴 때(specs/claim-morning)', () => {
  it('AC-20702.4: resume은 서버 기록 · 문구만 읽어 띠를 다시 세운다(만들기 · 넣기 · 다듬기 없음)', async () => {
    store.readMemoAuto.mockImplementation(() => (log.push('readMemoAuto'), Promise.resolve(st({ ...MADE_STATE, pending: [], asks: TUNED.asks, lastEval: lastEval({ first: FIRST, warns: [WARN] }) }))))
    const { load, now } = start()
    log.length = 0
    await act(() => now().resume(load))
    expect(now().bands).toEqual({ asks: [ask('a1')], warns: [WARN], changed: [], first: { eval: FIRST, changes: MADE_CHANGES }, few: null })
    expect(log).toEqual(['readMemoAuto', READ_PHRASES])
  })

  it('AC-20702.4: 새 불러오기가 시작됐거나 읽지 못했거나 데스크 · 보는 중이면 띠를 세우지 않는다', async () => {
    const state = st({ lastEval: lastEval({ warns: [WARN] }) })
    store.readMemoAuto.mockResolvedValue(state)
    const late = start()
    late.channel.startLoad()
    await act(() => late.now().resume(late.load))
    expect(late.now().bands).toBeNull()
    store.readMemoAuto.mockRejectedValue(new Error('x'))
    const failed = start()
    await act(() => failed.now().resume(failed.load))
    expect(failed.now().bands).toBeNull()
    store.readMemoAuto.mockResolvedValue(state)
    for (const who of [{ desk: true }, { viewing: true }]) {
      const idle = start(who)
      await act(() => idle.now().resume(idle.load))
      expect(idle.now().bands).toBeNull()
    }
  })
})

describe('AC-10711.2 실패 갈래: 지금 설정으로 점검 · 띠 없음 · 다음 불러오기에 다시', () => {
  it('AC-10711.2: 처음 만들기가 ok: false면 저장하지 않고 띠가 없으며 beforeCheck는 그대로 끝난다', async () => {
    const { worker, now, before, after } = start()
    worker.reply.build = (m) => ({ type: 'memoAutoBuild', ask: m.ask, load: m.load, ok: false })
    await before()
    expect(store.saveFirstBuild).not.toHaveBeenCalled()
    expect(now().bands).toBeNull()
    // 다듬기(숫자 재기)는 그대로 한다: 지금 설정으로
    await after()
    expect(worker.of('memoAutoTune')[0]).toMatchObject({ phrases: OLD, on: true })
  })

  it("AC-10711.2: 결과가 'stopped'이면 저장하지 않는다", async () => {
    const { worker, now, before } = start()
    worker.reply.build = (m) => ({ type: 'memoAutoBuild', ask: m.ask, load: m.load, ok: true, result: { kind: 'stopped' } })
    await before()
    expect(store.saveFirstBuild).not.toHaveBeenCalled()
    expect(now().bands).toBeNull()
  })

  it('AC-10711.2: 저장이 실패하면 띠가 없다(지난번 적음 기록이 있어도 이번에 만들기를 못 했으면 보이지 않음)', async () => {
    hosp.row = null
    store.readMemoAuto.mockResolvedValue(st({ lastEval: lastEval({ few: 18 }) }))
    store.saveFirstBuild.mockResolvedValue('failed')
    const { now, before } = start()
    await before()
    expect(store.saveFirstBuild).toHaveBeenCalledTimes(1)
    expect(now().bands).toBeNull()
  })

  it("AC-10711.2: saveFirstBuild가 'changed'면 줄 · 병원 문구를 다시 읽어 한 번만 다시 만든다", async () => {
    const NEWER = { ...OLD, memoRules: { autoLearn: false } }
    store.saveFirstBuild.mockReset()
    store.saveFirstBuild
      .mockImplementationOnce(() => {
        log.push('saveFirstBuild')
        hosp.row = { phrases: NEWER, updated_at: '2026-12-10T03:00:00+00:00' }
        return Promise.resolve('changed')
      })
      .mockImplementationOnce(() => (log.push('saveFirstBuild'), Promise.resolve({ phrases: NEW, state: MADE_STATE })))
    const { worker, now, before } = start()
    await before()
    expect(log).toEqual([
      'readMemoAuto',
      'post memoAutoOn',
      READ_PHRASES,
      'learn',
      'readFirstEntered',
      'post memoAutoBuild',
      'saveFirstBuild',
      'readMemoAuto',
      READ_PHRASES,
      'post memoAutoBuild',
      'saveFirstBuild',
    ])
    expect(worker.of('memoAutoBuild')[1].phrases).toEqual(NEWER)
    expect(store.saveFirstBuild.mock.calls[1][1]).toMatchObject({ readAt: '2026-12-10T03:00:00+00:00' })
    expect(now().bands?.first?.changes).toEqual(MADE_CHANGES)
  })

  it("AC-10711.2: 다시 만든 것도 'changed'면 거기서 멈추고(세 번째 없음) 띠가 없다", async () => {
    store.saveFirstBuild.mockResolvedValue('changed')
    const { worker, now, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toHaveLength(2)
    expect(store.saveFirstBuild).toHaveBeenCalledTimes(2)
    expect(now().bands).toBeNull()
  })

  it("AC-10711.2: 'changed' 뒤 다시 읽은 줄에 처음 만든 기록이 생겼으면(다른 PC가 만듦) 다시 만들지 않는다", async () => {
    store.saveFirstBuild.mockResolvedValue('changed')
    store.readMemoAuto.mockReset()
    store.readMemoAuto.mockResolvedValueOnce(null).mockResolvedValueOnce(MADE_STATE)
    const { worker, now, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toHaveLength(1)
    expect(now().bands?.first?.eval).toEqual(FIRST)
  })

  it('AC-10711.2: 줄 읽기가 실패하면 아무것도 보내지 않고(memoAutoOn도 없음) 점검 뒤 다듬기도 없다', async () => {
    store.readMemoAuto.mockRejectedValue(new Error('E-MEMO-AUTO-FAILED'))
    const { worker, now, before, after } = start()
    await before()
    await after()
    expect(worker.posted.filter((m) => m.type !== 'loadStart')).toEqual([])
    expect(store.saveTune).not.toHaveBeenCalled()
    expect(now().bands).toBeNull()
  })

  it('AC-10711.2: 깨진 줄을 다시 쓰지 못하면 줄 읽기 실패와 같다', async () => {
    store.readMemoAuto.mockResolvedValue('broken')
    store.resetMemoAuto.mockRejectedValue(new Error('E-MEMO-AUTO-FAILED'))
    const { worker, before, after } = start()
    await before()
    await after()
    expect(worker.posted.filter((m) => m.type !== 'loadStart')).toEqual([])
  })

  it('AC-10711.2: 병원 문구를 읽지 못하면 만들기 · 다듬기를 하지 않는다', async () => {
    hosp.fail = true
    const { worker, before, after } = start()
    await before()
    await after()
    expect(worker.of('memoAutoBuild')).toEqual([])
    expect(worker.of('memoAutoTune')).toEqual([])
  })

  it('AC-10711.2: readFirstEntered가 실패하면 이번에는 만들지 않는다(다음 불러오기에 다시)', async () => {
    store.readFirstEntered.mockRejectedValue(new Error('E-MEMO-AUTO-FAILED'))
    const { worker, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toEqual([])
    expect(store.saveFirstBuild).not.toHaveBeenCalled()
  })

  it('AC-10711.2: 넣기(applyPendingNow)가 실패해도 이어서 처음 만들기 · 점검을 한다', async () => {
    store.readMemoAuto.mockResolvedValue(st({ pending: [change('p1')] }))
    store.applyPendingNow.mockResolvedValue('failed')
    const { worker, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toHaveLength(1)
  })

  it('AC-10711.2: 다듬기가 ok: false거나 저장이 실패하면 띠는 그대로다', async () => {
    const { worker, now, before, after } = start()
    await before()
    const shown = now().bands
    worker.reply.tune = (m) => ({ type: 'memoAutoTune', ask: m.ask, load: m.load, ok: false })
    await after()
    expect(store.saveTune).not.toHaveBeenCalled()
    expect(now().bands).toEqual(shown)
    worker.reply.tune = (m) => ({ type: 'memoAutoTune', ask: m.ask, load: m.load, ok: true, result: TUNED })
    store.saveTune.mockResolvedValue('failed')
    await after()
    expect(now().bands).toEqual(shown)
  })

  it('AC-10711.2: 만드는 사이 새 불러오기가 시작됐으면 그 결과를 저장하지 않고, 옛 load의 afterCheck는 아무것도 하지 않는다', async () => {
    const { worker, channel, load, before, after } = start()
    worker.reply.build = () => null
    let running!: Promise<void>
    act(() => {
      running = before()
    })
    await act(async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve()
    })
    const asked = worker.of('memoAutoBuild')[0]
    channel.startLoad()
    await act(async () => {
      worker.emit({ type: 'memoAutoBuild', ask: asked.ask, load, ok: false })
      await running
    })
    expect(store.saveFirstBuild).not.toHaveBeenCalled()
    await after(load)
    expect(worker.of('memoAutoTune')).toEqual([])
  })
})

describe('AC-10711.3 끈 병원 · 데스크 · 보는 중', () => {
  it('AC-10711.3: 끈 병원은 memoAutoOn{on:false} · 넣기 없음(pending이 있어도) · 처음 만들기 없음, 점검 뒤 memoAutoTune{on:false} → saveTune이고 띠가 없다', async () => {
    store.readMemoAuto.mockResolvedValue(st({ on: false, pending: [change('p1')] }))
    const { worker, now, onLearn, before, after } = start()
    await before()
    expect(worker.of('memoAutoOn')).toEqual([{ type: 'memoAutoOn', on: false }])
    expect(store.applyPendingNow).not.toHaveBeenCalled()
    expect(worker.of('memoAutoBuild')).toEqual([])
    expect(onLearn).not.toHaveBeenCalled()
    expect(now().bands).toBeNull()
    await after()
    expect(worker.of('memoAutoTune')).toEqual([expect.objectContaining({ on: false, phrases: OLD })])
    expect(store.saveTune).toHaveBeenCalledTimes(1)
    expect(now().bands).toBeNull()
  })

  it.each([
    ['데스크 계정', { desk: true }],
    ['관리자가 보는 중', { viewing: true }],
  ])('AC-10711.3: %s이면 아무것도 하지 않는다(읽기 · 보내기 · 띠 없음)', async (_, opts) => {
    const { worker, now, before, after } = start(opts)
    await before()
    await after()
    expect(log).toEqual([])
    expect(worker.posted.filter((m) => m.type !== 'loadStart')).toEqual([])
    expect(now().bands).toBeNull()
  })
})

describe('AC-10711.6 · AC-10711.7 띠 단추 → 저장 → 다시 점검', () => {
  const CHANGED = change('x1', { what: 'KK062 건초내주사' })
  const OLD_FIRST = change('f9', { group: 'first', seen: true })
  const SEEN = change('x0', { seen: true })
  const RESET = change('r1', { kind: 'reset', label: '기록', what: '기록을 새로 시작함', before: '', after: '', edits: [], fixed: true })
  const HAND = change('h1', { who: 'hand', via: 'settings' })
  const OPEN = ask('a1')
  const ANSWERED = ask('a0', { answer: 'a', answered: '2026-12-08' })
  const READ = st({ changes: [CHANGED, OLD_FIRST, SEEN, RESET, HAND], asks: [OPEN, ANSWERED], lastEval: lastEval({ first: FIRST, warns: [WARN] }) })

  async function shown() {
    store.readMemoAuto.mockResolvedValue(READ)
    const made = start()
    await made.before()
    return made
  }

  it('AC-10711.6 · AC-10711.7: 띠는 답 안 한 물음 · 경고 · 안 본 저절로 바뀜(처음 만든 묶음 · 기록 줄 · 사람 바뀜 · 본 것 밖)이다', async () => {
    const { now } = await shown()
    expect(now().bands).toEqual({ asks: [OPEN], warns: [WARN], changed: [CHANGED], first: null, few: null })
  })

  it('AC-10711.6: [되돌리기]가 되면 revertMemoAuto(번호) 뒤 ok이고 다시 점검한다. 그 줄은 띠에 남는다(되돌렸어요)', async () => {
    const { now, onChanged } = await shown()
    const undone = { ...CHANGED, undone: TODAY }
    store.revertMemoAuto.mockResolvedValue({ phrases: OLD, state: { ...READ, changes: [undone, OLD_FIRST, SEEN, RESET, HAND] } })
    let outcome: unknown
    await act(async () => {
      outcome = await now().revert('x1')
    })
    expect(store.revertMemoAuto).toHaveBeenCalledExactlyOnceWith(SB, 'x1')
    expect(outcome).toBe('ok')
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(now().bands?.changed).toEqual([undone])
  })

  it.each([
    ['changed', 'changed'],
    ['done', 'done'],
    ['fixed', 'fixed'],
  ] as const)("AC-10711.6: 되돌리기가 '%s'면 그 답이고 다시 점검하지 않는다", async (answer, expected) => {
    const { now, onChanged } = await shown()
    store.revertMemoAuto.mockResolvedValue(answer)
    let outcome: unknown
    await act(async () => {
      outcome = await now().revert('x1')
    })
    expect(outcome).toBe(expected)
    expect(onChanged).not.toHaveBeenCalled()
  })

  it("AC-10711.6: 되돌리기가 실패하면(MemoAutoError) 'failed'(오류 카드)이고 다시 점검하지 않는다", async () => {
    const { now, onChanged } = await shown()
    store.revertMemoAuto.mockRejectedValue(new Error('E-MEMO-AUTO-FAILED'))
    let outcome: unknown
    await act(async () => {
      outcome = await now().revert('x1')
    })
    expect(outcome).toBe('failed')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('AC-10711.7: 물음 답이 되면 answerMemoAsk(번호, 고른 쪽) 뒤 ok이고 다시 점검한다. 답한 물음은 띠에 남는다(정했어요)', async () => {
    const { now, onChanged } = await shown()
    const picked = { ...OPEN, answer: 'b' as const, answered: TODAY }
    store.answerMemoAsk.mockResolvedValue({ phrases: OLD, state: { ...READ, asks: [picked, ANSWERED] } })
    let outcome: unknown
    await act(async () => {
      outcome = await now().answer('a1', 'b')
    })
    expect(store.answerMemoAsk).toHaveBeenCalledExactlyOnceWith(SB, 'a1', 'b')
    expect(outcome).toBe('ok')
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(now().bands?.asks).toEqual([picked])
  })

  it("AC-10711.7: 이미 답한 물음이면 'done', 실패면 'failed'이고 다시 점검하지 않는다", async () => {
    const { now, onChanged } = await shown()
    store.answerMemoAsk.mockResolvedValueOnce('done').mockRejectedValueOnce(new Error('E-MEMO-AUTO-FAILED'))
    const outcomes: unknown[] = []
    await act(async () => {
      outcomes.push(await now().answer('a1', 'a'))
      outcomes.push(await now().answer('a1', 'a'))
    })
    expect(outcomes).toEqual(['done', 'failed'])
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('AC-10711.6: [닫기]는 그 띠의 바뀜 번호를 markMemoAutoSeen으로 본 것으로 적고, 이 불러오기 동안 띠 상태는 그대로다(닫았어요 한 줄)', async () => {
    const { now, after } = await shown()
    store.saveTune.mockResolvedValue({ ...READ, changes: [{ ...CHANGED, seen: true }, OLD_FIRST, SEEN, RESET, HAND] })
    act(() => now().close(['x1']))
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve()
    })
    expect(store.markMemoAutoSeen).toHaveBeenCalledExactlyOnceWith(SB, ['x1'])
    // 다듬기 뒤 새로 읽은 줄에 본 표시가 있어도 이번 화면에서 보인 줄은 남는다
    await after()
    expect(now().bands?.changed.map((item) => item.id)).toEqual(['x1'])
  })

  it('AC-10711.6: 새 불러오기를 시작하면(beforeCheck) 띠를 비우고 다시 만든다', async () => {
    const { now, channel, onLearn } = await shown()
    store.readMemoAuto.mockResolvedValue(st({ lastEval: lastEval({ first: FIRST }) }))
    const next = channel.startLoad()
    await act(() => now().beforeCheck(next, onLearn))
    expect(now().bands).toBeNull()
  })
})

describe('AC-10718.5 처음 만들기 재료가 0번이면 다시 만들기', () => {
  it('AC-10718.5: lastEval.first가 있으나 visits 0이면 진행 익히기 · memoAutoBuild · saveFirstBuild를 다시 한다', async () => {
    store.readMemoAuto.mockResolvedValue(st({ lastEval: lastEval({ first: { ...FIRST, made: 0, visits: 0, before: 0, after: 0 } }) }))
    const { worker, onLearn, before } = start()
    await before()
    expect(onLearn).toHaveBeenCalledOnce()
    expect(worker.of('memoAutoBuild')).toHaveLength(1)
    expect(store.saveFirstBuild).toHaveBeenCalledOnce()
  })
  it("AC-10718.5: 'changed' 뒤 다시 읽은 줄의 first가 visits 0이면 그만두지 않고 다시 만든다", async () => {
    const empty = st({ lastEval: lastEval({ first: { ...FIRST, made: 0, visits: 0, before: 0, after: 0 } }) })
    store.readMemoAuto.mockResolvedValue(empty)
    store.saveFirstBuild.mockResolvedValueOnce('changed')
    const { worker, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toHaveLength(2)
  })
})

describe('AC-10719.3 처음 만들기 같음이 0이면 다시 만들기', () => {
  it('AC-10719.3: first가 visits > 0 · after 0 · made > 0이면 다시 만든다', async () => {
    store.readMemoAuto.mockResolvedValue(st({ lastEval: lastEval({ first: { ...FIRST, made: 1, after: 0 } }) }))
    const { worker, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toHaveLength(1)
  })
  it('AC-10719.3: 오늘 아무것도 못 만든 기록(made 0 · after 0 · at 오늘)이면 다시 만들지 않는다', async () => {
    store.readMemoAuto.mockResolvedValue(st({ lastEval: lastEval({ first: { ...FIRST, at: TODAY, made: 0, after: 0 } }) }))
    const { worker, before } = start()
    await before()
    expect(worker.of('memoAutoBuild')).toEqual([])
  })
})
