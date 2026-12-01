import { describe, expect, it } from 'vitest'
import type { RevisitCounts, RevisitPlan, RevisitRun, RevisitStatus } from '@/types/revisit'
import {
  failedAfter,
  firstViewOf,
  lastOkRun,
  layoutOf,
  nowState,
  outcomeLine,
  sideOf,
  tagCountsOf,
  type LocalRun,
  type PcInfo,
} from './model'

// 넣기 화면 고르기(spec revisit-sync design.md 3-8 · 9절, TASK-15). 서버 계획 · 기록 · 이 PC 답(숫자 · 참거짓 · 짧은 글자)만 받아
// 어느 화면(열쇠 아직 · 옛 판 · 이어짐), 넣는 PC(이 PC · 다른 PC), 마지막 넣기, 처음 1년 상자, [지금 넣기] 켜짐 · 옆 글, 끝 줄을 고른다.
// 날짜 · 번호 · 숫자는 모두 지어낸 값이다. 오늘 T = 2026-12-01

const T = '2026-12-01'
const PC = 'a1b2c3d4e5f60718'
const OTHER = '0f0e0d0c0b0a0918'
const ZERO: RevisitCounts = { picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 }

function plan(over: Partial<RevisitPlan> = {}): RevisitPlan {
  return {
    enabled: true,
    autoOn: true,
    firstOpenOn: true,
    eveningOn: true,
    eveningAt: '19:30',
    pcTag: PC,
    revisitHospital: 123,
    testedAt: '2026-12-01T08:46:00+09:00',
    stopError: null,
    stopAt: null,
    throughDay: '2026-11-30',
    firstFrom: '2025-11-29',
    firstTo: '2026-11-28',
    firstState: 'done',
    firstPausedOn: null,
    firstFinishedAt: '2026-11-28T13:10:00+09:00',
    today: T,
    tags: [],
    ...over,
  }
}

let seq = 0
function run(over: Partial<RevisitRun> = {}): RevisitRun {
  seq += 1
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    kind: 'open',
    from: '2026-11-30',
    to: '2026-11-30',
    startedAt: '2026-12-01T08:46:00+09:00',
    beatAt: '2026-12-01T08:47:00+09:00',
    finishedAt: '2026-12-01T08:47:00+09:00',
    stopped: false,
    error: null,
    planned: 64,
    plannedVisit: 43,
    plannedTagOnly: 21,
    batchesTotal: 1,
    batchesDone: 1,
    counts: { ...ZERO, picked: 64, created: 9, updated: 52, noPhone: 2, rejected: 1, tagOnly: 21 },
    tagCounts: {},
    ...over,
  }
}

const status = (over: Partial<RevisitStatus> = {}): RevisitStatus => ({ v: 1, hasKey: true, hospital: 123, pcTag: PC, testedAt: null, ...over })
const READY: PcInfo = { state: 'ready', status: status() }
const OLD: PcInfo = { state: 'old', helper: true, extension: false, helperVersion: '0.15.0', extensionVersion: '0.6.0' }

describe('layoutOf · sideOf — 어느 화면 · 넣는 PC (AC-9703.1 · AC-9704.4 · AC-9704.7 · 9절)', () => {
  it('AC-9703.1: 서버에 넣는 PC가 없으면(pc_tag 없음 · 계획 없음) 열쇠 아직 화면이다', () => {
    expect(layoutOf(plan({ pcTag: null }), READY)).toBe('nokey')
    expect(layoutOf(plan({ pcTag: null }), { state: 'none' })).toBe('nokey')
    expect(layoutOf(plan({ pcTag: null }), { state: 'checking' })).toBe('nokey')
    expect(layoutOf(null, { state: 'none' })).toBe('nokey')
  })

  it('AC-9704.4: 열쇠 아직인데 이 PC 도우미 · 확장이 옛 판이면 옛 판 화면이다', () => {
    expect(layoutOf(plan({ pcTag: null }), OLD)).toBe('old')
    expect(layoutOf(null, OLD)).toBe('old')
  })

  it('AC-9704.7: 넣는 PC가 있으면 이 PC가 무엇이든 이어진 화면이다(옛 판 PC는 넣는 PC가 아니다 — 다른 PC)', () => {
    for (const pc of [READY, OLD, { state: 'none' } as PcInfo, { state: 'checking' } as PcInfo]) expect(layoutOf(plan(), pc)).toBe('linked')
    expect(sideOf(plan(), OLD)).toBe('other')
  })

  it('AC-9704.1 · 9절: 이 PC revisit.status의 pcTag가 서버 pc_tag와 같으면 이 PC다', () => {
    expect(sideOf(plan(), READY)).toBe('this')
  })

  it('AC-9704.7: 도우미 없음 · 열쇠 없음 · pcTag가 다르면 다른 PC다. 아직 묻는 중이면 정하지 않는다(null)', () => {
    expect(sideOf(plan(), { state: 'none' })).toBe('other')
    expect(sideOf(plan(), { state: 'ready', status: status({ hasKey: false, pcTag: null, hospital: null }) })).toBe('other')
    expect(sideOf(plan(), { state: 'ready', status: status({ pcTag: OTHER }) })).toBe('other')
    expect(sideOf(plan(), { state: 'checking' })).toBeNull()
    expect(sideOf(plan({ pcTag: null }), READY)).toBeNull()
  })
})

describe('lastOkRun · failedAfter · tagCountsOf — 마지막 넣기 (AC-9705.1 · AC-9708.1)', () => {
  it('AC-9705.1: 마지막 넣기는 새것부터 보아 끝났고 오류가 없는 첫 기록이다(넣는 중 · 오류 줄은 건너뜀)', () => {
    const live = run({ finishedAt: null })
    const failed = run({ error: 'E-REVISIT-KEY' })
    const ok = run({ kind: 'evening' })
    const older = run()
    expect(lastOkRun([live, failed, ok, older])).toBe(ok)
    expect(lastOkRun([live, failed])).toBeNull()
    expect(lastOkRun([])).toBeNull()
  })

  it('AC-9705.1: 그 뒤(더 새로) 오류로 끝난 넣기가 있으면 참이다. 마지막 넣기가 없으면 거짓이다', () => {
    const ok = run()
    expect(failedAfter([run({ error: 'E-REVISIT-IP' }), ok])).toBe(true)
    expect(failedAfter([ok, run({ error: 'E-REVISIT-IP' })])).toBe(false)
    expect(failedAfter([run({ finishedAt: null }), ok])).toBe(false)
    expect(failedAfter([run({ error: 'E-REVISIT-IP' })])).toBe(false)
  })

  it('AC-9708.1: 꼬리표 화면의 붙은 분 수는 마지막 끝난 넣기(오류 없음)의 꼬리표 id별 수다. 없으면 null', () => {
    const counts = { '11111111-1111-4111-8111-111111111111': 42 }
    expect(tagCountsOf([run({ error: 'E-REVISIT-NET', tagCounts: { x: 1 } }), run({ tagCounts: counts })])).toEqual(counts)
    expect(tagCountsOf([run({ finishedAt: null })])).toBeNull()
  })
})

describe('firstViewOf — 처음 1년 상자 · 끝 줄 (AC-9706.2 · AC-9706.3 · AC-9706.5 · 9절)', () => {
  // 화면이 기록을 읽은 때(소식이 3분 안에 왔는지 견준다)
  const NOW = new Date('2026-12-01T14:13:00+09:00')
  const RUNNING = { firstState: 'running' as const, firstFrom: '2025-12-02', firstTo: T, firstFinishedAt: null }

  it('AC-9706.5: 처음 1년이 끝났으면 끝 줄 — 끝난 때는 서버 first_finished_at, 숫자는 끝난 처음 1년 기록', () => {
    const first = run({ kind: 'first', from: '2025-11-29', to: '2026-11-28', counts: { ...ZERO, created: 5961, noPhone: 250, rejected: 3 } })
    expect(firstViewOf(plan(), [run(), first], null, NOW)).toEqual({ state: 'done', finishedAt: '2026-11-28T13:10:00+09:00', counts: first.counts })
  })

  it('AC-9706.5: 처음 1년 기록이 최근 기록 밖이면 숫자 없이(counts null) 끝난 때만', () => {
    expect(firstViewOf(plan(), [run()], null, NOW)).toEqual({ state: 'done', finishedAt: '2026-11-28T13:10:00+09:00', counts: null })
  })

  it('AC-9706.2: 넣는 중이면 기간은 서버 first_from ~ first_to, 숫자는 가장 새 처음 1년 기록(보낸 수 · 미리 센 수 · 묶음 · 시작한 때)', () => {
    const first = run({
      kind: 'first',
      from: '2025-12-02',
      to: T,
      startedAt: '2026-12-01T14:02:00+09:00',
      beatAt: '2026-12-01T14:12:00+09:00',
      finishedAt: null,
      planned: 6214,
      batchesTotal: 13,
      batchesDone: 5,
      counts: { ...ZERO, picked: 2500, created: 2431, noPhone: 66, rejected: 3 },
    })
    const view = firstViewOf(plan(RUNNING), [first], null, NOW)
    expect(view).toEqual({
      state: 'running',
      from: '2025-12-02',
      to: T,
      numbers: { planned: 6214, sent: 2500, batchesDone: 5, batchesTotal: 13, startedAt: '2026-12-01T14:02:00+09:00', counts: first.counts },
      reading: false,
      stopping: false,
    })
  })

  it('AC-9706.1 · AC-9706.2: 아직 잡지 않아 서버 기간이 없으면 T − 1년 + 1일 ~ T, 숫자 없음 — 돌지 않으면 기다림, 이 화면이 막 시작했으면 읽는 중', () => {
    const p = plan({ firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null, throughDay: null })
    const local: LocalRun = { kind: 'first', startedAt: '2026-12-01T14:00:00+09:00', progress: null, stopping: false }
    expect(firstViewOf(p, [], null, NOW)).toEqual({ state: 'waiting', from: '2025-12-02', to: T, numbers: null, reading: false, stopping: false })
    expect(firstViewOf(p, [], local, NOW)).toMatchObject({ state: 'running', numbers: null, reading: true })
  })

  it('AC-9706.3 · 9절: 멈춘 날이 있고 이 화면이 넣는 중이 아니면 멈춤이다. 이 화면이 [멈추기]를 눌렀으면 멈추는 중(stopping)', () => {
    const first = run({ kind: 'first', from: '2025-12-02', to: T, finishedAt: '2026-12-01T14:30:00+09:00', stopped: true, planned: 6214, batchesTotal: 13, batchesDone: 6 })
    const p = plan({ ...RUNNING, firstPausedOn: T })
    expect(firstViewOf(p, [first], null, NOW)).toMatchObject({ state: 'paused', numbers: { batchesDone: 6 } })
    const local: LocalRun = { kind: 'first', startedAt: '2026-12-01T14:40:00+09:00', progress: null, stopping: true }
    expect(firstViewOf(p, [first], local, NOW)).toMatchObject({ state: 'running', stopping: true })
  })

  it('AC-9706.2 · 9절: 돌지 않는데 마지막 처음 1년 기록이 오류로 끝났으면 오류 멈춤(그 번호) — 오류 줄의 숫자는 상자에 쓰지 않는다(다음 잡기가 새 줄)', () => {
    const failed = run({ kind: 'first', from: '2025-12-02', to: T, finishedAt: '2026-12-01T14:05:00+09:00', error: 'E-REVISIT-NET', planned: 6214 })
    expect(firstViewOf(plan(RUNNING), [failed], null, NOW)).toEqual({
      state: 'failed',
      code: 'E-REVISIT-NET',
      from: '2025-12-02',
      to: T,
      numbers: null,
      reading: false,
      stopping: false,
    })
  })

  it('AC-9706.2 · 9절: 오류 줄보다 새 처음 1년 기록이 있으면(다시 잡음) 오류 멈춤이 아니다', () => {
    const failed = run({ kind: 'first', from: '2025-12-02', to: T, finishedAt: '2026-12-01T14:05:00+09:00', error: 'E-REVISIT-NET' })
    const again = run({ kind: 'first', from: '2025-12-02', to: T, startedAt: '2026-12-01T14:11:00+09:00', beatAt: '2026-12-01T14:12:30+09:00', finishedAt: null, planned: 6214, batchesTotal: 13, batchesDone: 0 })
    expect(firstViewOf(plan(RUNNING), [again, failed], null, NOW)).toMatchObject({ state: 'running', numbers: { planned: 6214 } })
  })

  it('AC-9706.2 · 9절: 한 번도 시작하지 못했으면(열쇠 저장 바로 뒤 잡기가 바빴음 · 처음 1년 기록 없음) 기다림', () => {
    const p = plan({ firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null })
    expect(firstViewOf(p, [run({ kind: 'manual', error: 'E-REVISIT-NET' })], null, NOW)).toMatchObject({ state: 'waiting', numbers: null })
  })

  it('AC-9706.2: 끝나지 않은 처음 1년 기록은 소식이 3분 안에 왔을 때만 넣는 중이다(다른 탭 · 다른 PC). 끊겼으면 기다림(숫자는 그 기록)', () => {
    const live = (beatAt: string) =>
      run({ kind: 'first', from: '2025-12-02', to: T, startedAt: '2026-12-01T13:40:00+09:00', beatAt, finishedAt: null, planned: 6214, batchesTotal: 13, batchesDone: 4 })
    expect(firstViewOf(plan(RUNNING), [live('2026-12-01T14:10:30+09:00')], null, NOW)).toMatchObject({ state: 'running' })
    expect(firstViewOf(plan(RUNNING), [live('2026-12-01T14:09:59+09:00')], null, NOW)).toMatchObject({ state: 'waiting', numbers: { batchesDone: 4 } })
  })

  it('AC-9706.3: 이 화면이 넣는 중이면 마지막 기록이 오류여도 넣는 중이다', () => {
    const failed = run({ kind: 'first', from: '2025-12-02', to: T, error: 'E-REVISIT-NET' })
    const local: LocalRun = { kind: 'first', startedAt: '2026-12-01T14:12:00+09:00', progress: null, stopping: false }
    expect(firstViewOf(plan(RUNNING), [failed], local, NOW)).toMatchObject({ state: 'running', reading: true })
  })
})

describe('nowState — [지금 넣기] 켜짐 · 옆 글 (AC-9705.3 · 9절)', () => {
  const base = { layout: 'linked' as const, side: 'this' as const, readOnly: false, busy: false }

  it('AC-9705.3: 넣는 PC · 처음 1년 끝 · 멈춤 오류 없음이면 누를 수 있고 옆 글은 오늘 지금까지 …', () => {
    expect(nowState({ ...base, plan: plan() })).toEqual({ can: true, hint: '오늘 지금까지 온 분 + 꼬리표가 바뀐 분을 바로 넣어요' })
  })

  it('AC-9705.3: 처음 1년 넣는 중 · 도우미 옛 판 · 멈춤 오류면 막히고 그 글이다', () => {
    expect(nowState({ ...base, plan: plan({ firstState: 'running' }) })).toEqual({ can: false, hint: '처음 1년 넣기가 끝나면 쓸 수 있어요' })
    expect(nowState({ ...base, layout: 'old', plan: plan({ pcTag: null }) })).toEqual({ can: false, hint: '도우미를 업데이트하고 열쇠를 넣으면 쓸 수 있어요' })
    expect(nowState({ ...base, plan: plan({ stopError: 'E-REVISIT-KEY' }) })).toEqual({ can: false, hint: '오류를 고치면 쓸 수 있어요' })
  })

  it('9절 · AC-9704.7: 넣는 PC가 아닌 곳은 막히고 "넣는 PC에서 누를 수 있어요"(묻는 중도 같다)', () => {
    expect(nowState({ ...base, side: 'other', plan: plan() })).toEqual({ can: false, hint: '넣는 PC에서 누를 수 있어요' })
    expect(nowState({ ...base, side: null, plan: plan() })).toEqual({ can: false, hint: '넣는 PC에서 누를 수 있어요' })
  })

  it('AC-9701.3 · AC-9705.4: 보는 중이거나 다른 일(넣는 중 · 열쇠 · 시험)을 하는 중이면 글은 그대로 두고 막는다', () => {
    expect(nowState({ ...base, readOnly: true, plan: plan() })).toEqual({ can: false, hint: '오늘 지금까지 온 분 + 꼬리표가 바뀐 분을 바로 넣어요' })
    expect(nowState({ ...base, busy: true, plan: plan() }).can).toBe(false)
  })
})

describe('outcomeLine — [지금 넣기] · 처음 1년 끝 줄 (AC-9705.4 · 9절)', () => {
  const AT = '2026-12-01T14:21:00+09:00'
  const counts = { ...ZERO, created: 7, updated: 44, noPhone: 1 }

  it('AC-9705.4: 지금 넣기가 오류 없이 끝나면 넣었어요 줄(끝난 때 · 숫자)', () => {
    expect(outcomeLine({ state: 'done', run: 'r', error: null, stopped: false, counts }, 'manual', AT)).toEqual({ kind: 'done', at: AT, counts })
  })

  it('AC-9705.4: 오류로 끝나면 그 번호의 실패 줄 — 잡기 전 실패 · 멈춤 오류 · 열쇠 없음 · 옛 판 · 도우미 없음도 번호로', () => {
    expect(outcomeLine({ state: 'done', run: 'r', error: 'E-REVISIT-NET', stopped: false, counts }, 'manual', AT)).toEqual({ kind: 'fail', code: 'E-REVISIT-NET' })
    expect(outcomeLine({ state: 'error', code: 'E-REVISIT-SAVE' }, 'manual', AT)).toEqual({ kind: 'fail', code: 'E-REVISIT-SAVE' })
    expect(outcomeLine({ state: 'halted', code: 'E-REVISIT-IP' }, 'manual', AT)).toEqual({ kind: 'fail', code: 'E-REVISIT-IP' })
    expect(outcomeLine({ state: 'nokey' }, 'manual', AT)).toEqual({ kind: 'fail', code: 'E-REVISIT-NOKEY' })
    expect(outcomeLine({ state: 'old', helper: true, extension: false }, 'manual', AT)).toEqual({ kind: 'fail', code: 'E-HELPER-OLD' })
    expect(outcomeLine({ state: 'old', helper: false, extension: true }, 'manual', AT)).toEqual({ kind: 'fail', code: 'E-EXT-OLD' })
    expect(outcomeLine({ state: 'no-helper' }, 'manual', AT)).toEqual({ kind: 'fail', code: 'E-HELPER-MISSING' })
  })

  it('9절: 잡기를 못 하면(서버 null · 다른 창이 통로를 쥠) "지금 다른 넣기가 돌고 있어요" 줄', () => {
    expect(outcomeLine({ state: 'busy' }, 'manual', AT)).toEqual({ kind: 'busy' })
    expect(outcomeLine({ state: 'lane-busy' }, 'first', AT)).toEqual({ kind: 'busy' })
  })

  it('AC-9706.3 · AC-9706.5: 처음 1년이 끝나거나 멈추면 줄이 없다(상자 · 끝 줄이 보인다). 꺼짐 · 다른 PC · 비킴도 줄 없음', () => {
    expect(outcomeLine({ state: 'done', run: 'r', error: null, stopped: false, counts }, 'first', AT)).toBeNull()
    expect(outcomeLine({ state: 'done', run: 'r', error: null, stopped: true, counts }, 'manual', AT)).toBeNull()
    expect(outcomeLine({ state: 'off' }, 'manual', AT)).toBeNull()
    expect(outcomeLine({ state: 'other-pc' }, 'manual', AT)).toBeNull()
    expect(outcomeLine({ state: 'yielded', run: 'r' }, 'first', AT)).toBeNull()
  })
})
