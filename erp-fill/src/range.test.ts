// TASK-6 (spec erp-tab design.md 6-3): 여러 날 흐름(range.ts)을 가짜 부품(deps)으로 시험한다. DOM이 없다. 그날 값은 쪽지가 정하므로 묻는 부품이 없다
import { describe, expect, it } from 'vitest'
import { makeJob, without } from './__tests__/job'
import { runRange, scanRange, splitDays, type JobDays, type RangeDeps } from './range'
import {
  FALLBACK_MS,
  LOAD_TIMEOUT_MS,
  SAVE_TIMEOUT_MS,
  STABLE_MS,
  type Block,
  type FailWhy,
  type JournalState,
  type KeptCell,
  type LoadResult,
  type RunSummary,
  type SaveResult,
} from './rangeTypes'

/** 가짜 그날: 불러오기 결과(차례대로, 끝나면 마지막 값) · 멈출 일 · 되살린 입력 띠 · 마감일지 · 두 저장 결과 */
type Fake = {
  load?: LoadResult[]
  block?: Block | null
  draft?: boolean
  journal?: JournalState
  w1?: SaveResult
  w2?: SaveResult
  /** 마감 일자 칸이 그날인가(부를 때마다 차례대로, 끝나면 마지막 값. 기본 늘 true) */
  dateIs?: boolean[]
  /** 화면에서 찾지 못한 칸의 짧은 이름(기본 없음) */
  missing?: string[]
  /** 채웠지만 ERP가 넣을 수 없게 둔 칸(기본 없음) */
  kept?: KeptCell[]
}

/** all = dateIs·missingCells를 부른 것도 calls에 적는다(기본은 적지 않는다) */
function fakeDeps(days: Record<string, Fake> = {}, o: { all?: boolean } = {}) {
  const calls: string[] = []
  let current = ''
  const loads = new Map<string, number>()
  const checks = new Map<string, number>()
  const flags = { gone: false }
  /** 부품을 부를 때마다 끼어들 일(멈추기 누름·화면 떠남 흉내) */
  const hooks: Record<string, () => void> = {}
  const note = (call: string) => {
    calls.push(call)
    hooks[call]?.()
  }
  const deps: RangeDeps = {
    async setDate(date) {
      current = date
      note(`setDate ${date}`)
    },
    async waitLoaded(date) {
      note(`waitLoaded ${date}`)
      const list = days[date]?.load ?? ['ok']
      const n = loads.get(date) ?? 0
      loads.set(date, n + 1)
      return list[Math.min(n, list.length - 1)]
    },
    blocker() {
      note('blocker')
      return days[current]?.block ?? null
    },
    draftNotice() {
      note('draftNotice')
      return days[current]?.draft ?? false
    },
    readJournal() {
      note('readJournal')
      return days[current]?.journal ?? { exists: false, status: null }
    },
    dateIs(date) {
      if (o.all) note(`dateIs ${date}`)
      const list = days[date]?.dateIs ?? [true]
      const n = checks.get(date) ?? 0
      checks.set(date, n + 1)
      return list[Math.min(n, list.length - 1)]
    },
    missingCells(date) {
      if (o.all) note(`missingCells ${date}`)
      return days[date]?.missing ?? []
    },
    async fill(date) {
      note(`fill ${date}`)
      return days[date]?.kept ?? []
    },
    async save(which) {
      note(`save ${which}`)
      return days[current]?.[which] ?? 'ok'
    },
    gone: () => flags.gone,
  }
  return { deps, calls, flags, hooks }
}

const D = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06']
/** 하루를 다 채우고 저장한 차례 */
const fullDay = (date: string) => [
  `setDate ${date}`,
  `waitLoaded ${date}`,
  'blocker',
  'draftNotice',
  `fill ${date}`,
  'save w1',
  'save w2',
  `waitLoaded ${date}`,
]
const never = () => false
/** 모두 채울 날인 나눔 */
const openDays = (open: string[], over: Partial<JobDays> = {}): JobDays => ({ from: open[0], to: open[open.length - 1], open, zero: [], empty: [], ...over })

describe('AC-11417.1 splitDays: 쪽지의 날 나누기', () => {
  it('AC-11417.1: 진료 0건 날은 zero, 넣을 값이 하나도 없는 날은 empty, 나머지만 ERP에서 여는 날이다. 기간은 쪽지의 첫 날 ~ 끝 날', () => {
    const nothing = without().map(() => null)
    const job = makeJob([{ date: D[0], zero: true }, D[1], { date: D[2], values: nothing }, D[3], { date: D[4], zero: true, values: nothing }])
    expect(splitDays(job.days)).toEqual({ from: D[0], to: D[4], open: [D[1], D[3]], zero: [D[0], D[4]], empty: [D[2]] })
  })

  it('AC-11417.1: 하루뿐이면 from = to이고, 값이 하나라도 있으면(0 포함) 여는 날이다', () => {
    const one = without().map((_, i) => (i === 3 ? '0' : null))
    expect(splitDays(makeJob([{ date: D[1], values: one }]).days)).toEqual({ from: D[1], to: D[1], open: [D[1]], zero: [], empty: [] })
  })
})

describe('AC-11417.1 scanRange: 살펴보기(칸을 바꾸지 않고 저장도 누르지 않음)', () => {
  it('AC-11417.1: 날마다 setDate → waitLoaded → blocker → readJournal 차례이고 fill·save·draftNotice는 부르지 않는다', async () => {
    const f = fakeDeps({}, { all: true })
    const progress: number[] = []
    const out = await scanRange(openDays(D.slice(0, 2)), f.deps, (done) => progress.push(done))
    expect(f.calls).toEqual([`setDate ${D[0]}`, `waitLoaded ${D[0]}`, 'blocker', 'readJournal', `setDate ${D[1]}`, `waitLoaded ${D[1]}`, 'blocker', 'readJournal'])
    expect(progress).toEqual([1, 2])
    expect(out).toEqual({
      scan: { from: D[0], to: D[1], fill: [D[0], D[1]], fresh: [D[0], D[1]], written: [], zero: [], empty: [], unloaded: [] },
    })
  })

  it('AC-11417.1 AC-11417.2: 새로·작성중·확정·못 불러온 날로 나누고, 진료 0건 날·값 없는 날은 열지 않고 그대로 건너뛸 날이다', async () => {
    const f = fakeDeps({
      [D[1]]: { journal: { exists: true, status: 'draft' } },
      [D[2]]: { journal: { exists: true, status: 'confirmed' } },
      [D[4]]: { load: ['timeout'] },
      [D[5]]: { load: ['error'] },
    })
    const out = await scanRange(
      { from: '2026-09-30', to: '2026-10-07', open: [D[0], D[1], D[2], D[4], D[5]], zero: ['2026-09-30', D[3]], empty: ['2026-10-07'] },
      f.deps,
      () => {},
    )
    expect(out).toEqual({
      scan: {
        from: '2026-09-30',
        to: '2026-10-07',
        fill: [D[0], D[1], D[2], D[4], D[5]],
        fresh: [D[0]],
        written: [
          { date: D[1], status: 'draft' },
          { date: D[2], status: 'confirmed' },
        ],
        zero: ['2026-09-30', D[3]],
        empty: ['2026-10-07'],
        unloaded: [D[4], D[5]],
      },
    })
    expect(f.calls.filter((c) => c.startsWith('setDate'))).toEqual([0, 1, 2, 4, 5].map((i) => `setDate ${D[i]}`))
    expect(f.calls.some((c) => c.startsWith('fill') || c.startsWith('save'))).toBe(false)
  })

  it('AC-11417.1: 열 날이 없으면 아무것도 부르지 않고 끝난다', async () => {
    const f = fakeDeps()
    const out = await scanRange({ from: D[0], to: D[1], open: [], zero: [D[0], D[1]], empty: [] }, f.deps, () => {})
    expect(out).toMatchObject({ scan: { fill: [], zero: [D[0], D[1]] } })
    expect(f.calls).toEqual([])
  })

  it('AC-11417.4: 다 불러온 뒤 멈출 일이 있으면 그 까닭으로 끝나고 다음 날로 가지 않는다', async () => {
    const f = fakeDeps({ [D[1]]: { block: { kind: 'dialog' } } })
    const out = await scanRange(openDays(D.slice(0, 3)), f.deps, () => {})
    expect(out).toEqual({ block: { kind: 'dialog' } })
    expect(f.calls.slice(4)).toEqual([`setDate ${D[1]}`, `waitLoaded ${D[1]}`, 'blocker'])
  })

  it('AC-11417.7: 화면을 떠났으면(gone) 곧바로 조용히 끝나고 더 부르지 않는다', async () => {
    const f = fakeDeps()
    f.hooks[`setDate ${D[0]}`] = () => {
      f.flags.gone = true
    }
    const out = await scanRange(openDays(D.slice(0, 2)), f.deps, () => {})
    expect(out).toEqual({ gone: true })
    expect(f.calls).toEqual([`setDate ${D[0]}`])
  })
})

describe('AC-11417.3 runRange: 하루씩 채우고 저장', () => {
  it('AC-11417.3: 날마다 setDate → waitLoaded → blocker → draftNotice → fill → w1 → w2 → waitLoaded, 한 번에 하나씩', async () => {
    const f = fakeDeps()
    const progress: [number, string][] = []
    const out = await runRange(D.slice(0, 2), f.deps, (saved, current) => progress.push([saved, current]), never)
    expect(f.calls).toEqual([...fullDay(D[0]), ...fullDay(D[1])])
    expect(progress).toEqual([
      [0, D[0]],
      [1, D[1]],
    ])
    expect(out).toEqual({
      run: { from: D[0], to: D[1], total: 2, saved: [D[0], D[1]], skipped: [], failed: [], kept: [], remaining: [] },
      outcome: 'end',
    })
  })

  it('AC-11417.9: 되살린 입력 띠가 있으면 칸을 바꾸지도 저장하지도 않고 건너뛰고(draft) 다음 날로 간다', async () => {
    const f = fakeDeps({ [D[0]]: { draft: true } }, { all: true })
    const out = await runRange(D.slice(0, 2), f.deps, () => {}, never)
    expect(dayCalls(f.calls, D[0])).toEqual([`setDate ${D[0]}`, `waitLoaded ${D[0]}`, 'blocker', 'draftNotice'])
    expect(dayCalls(f.calls, D[1])).toEqual(checkedDay(D[1]))
    expect(out).toMatchObject({ run: { saved: [D[1]], skipped: [{ date: D[0], why: 'draft' }], failed: [] }, outcome: 'end' })
  })

  it.each<[string, Fake, FailWhy]>([
    ['load error', { load: ['error'] }, 'load'],
    ['load timeout', { load: ['timeout'] }, 'load'],
    ['w1 error', { w1: 'error' }, 'w1Error'],
    ['w1 missing', { w1: 'missing' }, 'w1Missing'],
    ['w1 timeout', { w1: 'timeout' }, 'w1Timeout'],
    ['w2 error', { w2: 'error' }, 'w2Error'],
    ['w2 missing', { w2: 'missing' }, 'w2Missing'],
    ['w2 timeout', { w2: 'timeout' }, 'w2Timeout'],
  ])('AC-11417.5 AC-11417.11: %s 이면 그날은 저장 못 한 날(%s)이고 다음 날로 간다', async (_name, fake, why) => {
    const f = fakeDeps({ [D[0]]: fake })
    const out = await runRange(D.slice(0, 2), f.deps, () => {}, never)
    expect(out).toMatchObject({ run: { saved: [D[1]], failed: [{ date: D[0], why }], remaining: [] }, outcome: 'end' })
    expect(f.calls.slice(-8)).toEqual(fullDay(D[1]))
  })

  it('AC-11417.5: 업무일지 1 저장이 안 되면 일일 상세 저장은 누르지 않는다', async () => {
    const f = fakeDeps({ [D[0]]: { w1: 'error' } })
    await runRange(D.slice(0, 1), f.deps, () => {}, never)
    expect(f.calls.filter((c) => c.startsWith('save'))).toEqual(['save w1'])
  })

  it('AC-11417.5: 불러오지 못한 날은 멈출 일을 보지 않는다', async () => {
    const f = fakeDeps({ [D[0]]: { load: ['timeout'] } })
    await runRange(D.slice(0, 1), f.deps, () => {}, never)
    expect(f.calls).toEqual([`setDate ${D[0]}`, `waitLoaded ${D[0]}`])
  })

  it.each<[string, Fake, Block]>([
    ['ERP 창', { block: { kind: 'dialog' } }, { kind: 'dialog' }],
    ['날짜 칸 없음', { block: { kind: 'todayOnly' } }, { kind: 'todayOnly' }],
    ['저장 줄 없음', { block: { kind: 'noSaveBar' } }, { kind: 'noSaveBar' }],
    ['읽기 전용', { block: { kind: 'readOnly' } }, { kind: 'readOnly' }],
  ])('AC-11417.4: %s 이면 다음 날로 가지 않고 멈추며 그날은 남은 날 맨 앞에 남는다', async (_name, fake, block) => {
    const f = fakeDeps({ [D[1]]: fake })
    const out = await runRange(D.slice(0, 3), f.deps, () => {}, never)
    expect(out).toEqual({
      run: { from: D[0], to: D[2], total: 3, saved: [D[0]], skipped: [], failed: [], kept: [], remaining: [D[1], D[2]] },
      outcome: 'blocked',
      block,
    })
    expect(f.calls).not.toContain(`fill ${D[1]}`)
    expect(f.calls).not.toContain(`setDate ${D[2]}`)
  })

  it('AC-11417.6: [멈추기]는 날짜를 바꾸기 전에 본다 — 지금 날은 저장 확인까지 끝내고 멈추며 남은 날을 남긴다', async () => {
    const f = fakeDeps()
    let stop = false
    f.hooks[`fill ${D[0]}`] = () => {
      stop = true
    }
    const out = await runRange(D.slice(0, 3), f.deps, () => {}, () => stop)
    expect(f.calls).toEqual(fullDay(D[0]))
    expect(out).toEqual({
      run: { from: D[0], to: D[2], total: 3, saved: [D[0]], skipped: [], failed: [], kept: [], remaining: [D[1], D[2]] },
      outcome: 'stopped',
    })
  })

  it('AC-11417.6: 이어서 하기(prior)는 앞 결과에 더하고 total·기간은 처음 승인 그대로다', async () => {
    const prior: RunSummary = {
      from: '2026-09-28',
      to: D[2],
      total: 5,
      saved: ['2026-09-28'],
      skipped: [{ date: '2026-09-29', why: 'zero' }],
      failed: [{ date: '2026-09-30', why: 'w1Timeout' }],
      kept: [],
      remaining: [D[0], D[1], D[2]],
    }
    const f = fakeDeps({ [D[1]]: { draft: true }, [D[2]]: { w2: 'error' } })
    const out = await runRange(prior.remaining, f.deps, () => {}, never, prior)
    expect(out).toEqual({
      run: {
        from: '2026-09-28',
        to: D[2],
        total: 5,
        saved: ['2026-09-28', D[0]],
        skipped: [
          { date: '2026-09-29', why: 'zero' },
          { date: D[1], why: 'draft' },
        ],
        failed: [
          { date: '2026-09-30', why: 'w1Timeout' },
          { date: D[2], why: 'w2Error' },
        ],
        kept: [],
        remaining: [],
      },
      outcome: 'end',
    })
    // 앞 결과는 고치지 않는다
    expect(prior.saved).toEqual(['2026-09-28'])
    expect(prior.remaining).toEqual([D[0], D[1], D[2]])
  })

  it('AC-11417.6: 이어서 하기의 진행은 앞에서 저장한 날 수부터 센다', async () => {
    const prior: RunSummary = { from: D[0], to: D[2], total: 3, saved: [D[0]], skipped: [], failed: [], kept: [], remaining: [D[1], D[2]] }
    const progress: [number, string][] = []
    await runRange(prior.remaining, fakeDeps().deps, (saved, current) => progress.push([saved, current]), never, prior)
    expect(progress).toEqual([
      [1, D[1]],
      [2, D[2]],
    ])
  })

  it('AC-11417.7: 화면을 떠났으면(gone) 곧바로 조용히 끝나고 다음 저장을 누르지 않는다', async () => {
    const f = fakeDeps()
    f.hooks['save w1'] = () => {
      f.flags.gone = true
    }
    const out = await runRange(D.slice(0, 2), f.deps, () => {}, never)
    expect(out).toEqual({ gone: true })
    expect(f.calls.at(-1)).toBe('save w1')
  })

  it('AC-11417.7: 날짜를 바꾸기 전에도 gone을 본다', async () => {
    const f = fakeDeps()
    f.flags.gone = true
    const out = await runRange(D.slice(0, 2), f.deps, () => {}, never)
    expect(out).toEqual({ gone: true })
    expect(f.calls).toEqual([])
  })
})

// --- 멈추는 경우 ---

/** 하루를 다 채우고 저장한 차례(dateIs·missingCells까지 적을 때) */
const checkedDay = (date: string) => [
  `setDate ${date}`,
  `waitLoaded ${date}`,
  'blocker',
  'draftNotice',
  `dateIs ${date}`,
  `missingCells ${date}`,
  `fill ${date}`,
  `dateIs ${date}`,
  'save w1',
  `dateIs ${date}`,
  'save w2',
  `waitLoaded ${date}`,
]
/** 그날 차례(그날 setDate부터 다음 날 setDate 앞까지) */
const dayCalls = (calls: string[], date: string) => {
  const from = calls.indexOf(`setDate ${date}`)
  const next = calls.findIndex((c, i) => i > from && c.startsWith('setDate'))
  return calls.slice(from, next === -1 ? undefined : next)
}
/** 칸을 바꾸거나 저장을 누른 부름 */
const touched = (calls: string[]) => calls.filter((c) => c.startsWith('fill') || c.startsWith('save'))
/** D[0]을 저장한 뒤 D[1]에서 멈춘 결과(그날은 남은 날 맨 앞) */
const stoppedAt1 = (block: Block) => ({
  run: { from: D[0], to: D[2], total: 3, saved: [D[0]], skipped: [], failed: [], kept: [], remaining: [D[1], D[2]] },
  outcome: 'blocked',
  block,
})

describe('AC-11417.4 runRange: 멈춤(날짜 바뀜·못 찾은 칸·저장 단추·뜻밖의 오류)', () => {
  it('AC-11417.3 AC-11417.4: 차례 — draftNotice → dateIs → missingCells → fill → dateIs → w1 → dateIs → w2 → waitLoaded', async () => {
    const f = fakeDeps({}, { all: true })
    const out = await runRange(D.slice(0, 2), f.deps, () => {}, never)
    expect(f.calls).toEqual([...checkedDay(D[0]), ...checkedDay(D[1])])
    expect(out).toMatchObject({ run: { saved: [D[0], D[1]], remaining: [] }, outcome: 'end' })
  })

  it.each<[string, boolean[], string[]]>([
    ['채우기 전', [false], []],
    ['업무일지 1 저장 전', [true, false], [`fill ${D[1]}`]],
    ['업무일지 2 저장 전', [true, true, false], [`fill ${D[1]}`, 'save w1']],
  ])('AC-11417.4: %s 마감 일자가 그날이 아니면 dateChanged로 멈추고 그날은 남은 날 맨 앞, 그 뒤 차례는 부르지 않는다', async (_at, dateIs, did) => {
    const f = fakeDeps({ [D[1]]: { dateIs } }, { all: true })
    const out = await runRange(D.slice(0, 3), f.deps, () => {}, never)
    // 업무일지 1을 이미 저장했으면 그것도 알린다(AC-11417.11)
    expect(out).toEqual(stoppedAt1(did.includes('save w1') ? { kind: 'dateChanged', w1Saved: true } : { kind: 'dateChanged' }))
    const day = dayCalls(f.calls, D[1])
    expect(touched(day)).toEqual(did)
    expect(day.at(-1)).toBe(`dateIs ${D[1]}`)
    expect(f.calls).not.toContain(`setDate ${D[2]}`)
  })

  it('AC-11417.4 AC-11417.6: dateChanged 뒤 이어서 하기는 그날부터 다시 채우고 두 저장을 한다', async () => {
    const f = fakeDeps({ [D[1]]: { dateIs: [true, true, false, true] } }, { all: true })
    const first = await runRange(D.slice(0, 3), f.deps, () => {}, never)
    expect(first).toEqual(stoppedAt1({ kind: 'dateChanged', w1Saved: true }))
    if (!('run' in first)) throw new Error('멈춤 결과가 아니다')
    const before = f.calls.length
    const again = await runRange(first.run.remaining, f.deps, () => {}, never, first.run)
    expect(f.calls.slice(before)).toEqual([...checkedDay(D[1]), ...checkedDay(D[2])])
    expect(again).toEqual({
      run: { from: D[0], to: D[2], total: 3, saved: [D[0], D[1], D[2]], skipped: [], failed: [], kept: [], remaining: [] },
      outcome: 'end',
    })
  })

  it('AC-11417.4: 화면에서 찾지 못한 칸이 있으면 그 칸 이름과 함께 cellsMissing으로 멈추고 칸을 바꾸지 않으며(fill 없음) 저장도 누르지 않는다', async () => {
    const f = fakeDeps({ [D[1]]: { missing: ['예약 경과', '예약 경과'] } }, { all: true })
    const out = await runRange(D.slice(0, 3), f.deps, () => {}, never)
    expect(out).toEqual(stoppedAt1({ kind: 'cellsMissing', places: ['예약 경과', '예약 경과'] }))
    const day = dayCalls(f.calls, D[1])
    expect(touched(day)).toEqual([])
    expect(day.at(-1)).toBe(`missingCells ${D[1]}`)
  })

  it('AC-11417.4: 저장 단추가 하나씩 있지 않으면(blocker noSaveButton) 멈추고 그날 칸을 바꾸지 않는다', async () => {
    const f = fakeDeps({ [D[1]]: { block: { kind: 'noSaveButton' } } }, { all: true })
    const out = await runRange(D.slice(0, 3), f.deps, () => {}, never)
    expect(out).toEqual(stoppedAt1({ kind: 'noSaveButton' }))
    expect(dayCalls(f.calls, D[1])).toEqual([`setDate ${D[1]}`, `waitLoaded ${D[1]}`, 'blocker'])
  })

  it('AC-11417.4: 채우기 중 부품이 던지면(뜻밖의 오류) 그때까지의 결과로 unexpected 멈춤이고 그날은 남은 날 맨 앞이다', async () => {
    const f = fakeDeps()
    f.hooks[`fill ${D[1]}`] = () => {
      throw new Error('뜻밖')
    }
    const out = await runRange(D.slice(0, 3), f.deps, () => {}, never)
    expect(out).toEqual(stoppedAt1({ kind: 'unexpected' }))
    expect(f.calls).not.toContain(`setDate ${D[2]}`)
  })

  it('AC-11417.4: 살펴보기 중 부품이 던지면 { kind: unexpected }로 끝나고 다음 날로 가지 않는다', async () => {
    const f = fakeDeps()
    f.hooks['readJournal'] = () => {
      throw new Error('뜻밖')
    }
    const out = await scanRange(openDays(D.slice(0, 2)), f.deps, () => {})
    expect(out).toEqual({ block: { kind: 'unexpected' } })
    expect(f.calls).not.toContain(`setDate ${D[1]}`)
  })

  it('AC-11417.7 AC-11417.4: 던질 때 화면을 떠났으면(gone) 아무 안내 없이 조용히 끝난다', async () => {
    for (const flow of ['run', 'scan'] as const) {
      const f = fakeDeps()
      f.hooks['blocker'] = () => {
        f.flags.gone = true
        throw new Error('뜻밖')
      }
      const out = flow === 'run' ? await runRange(D.slice(0, 2), f.deps, () => {}, never) : await scanRange(openDays(D.slice(0, 2)), f.deps, () => {})
      expect(out).toEqual({ gone: true })
    }
  })
})

describe('AC-11417.10 넣지 못한 칸', () => {
  const manual: KeptCell = { place: '치료현황 도수치료', why: 'therapist' }
  const fresh: KeptCell = { place: '환자현황 신환', why: 'locked' }

  it('AC-11417.10: 저장한 날의 넣지 못한 칸만 날짜와 함께 모으고, 저장은 그대로 한다', async () => {
    const f = fakeDeps({ [D[0]]: { kept: [manual, fresh] }, [D[1]]: { kept: [manual], w2: 'error' }, [D[2]]: { kept: [manual] } })
    const out = await runRange(D.slice(0, 3), f.deps, () => {}, never)
    expect(out).toMatchObject({
      outcome: 'end',
      run: {
        saved: [D[0], D[2]],
        failed: [{ date: D[1], why: 'w2Error' }],
        kept: [
          { date: D[0], ...manual },
          { date: D[0], ...fresh },
          { date: D[2], ...manual },
        ],
      },
    })
  })

  it('AC-11417.10 AC-11417.6: 멈춘 날의 것은 넣지 않고, 이어서 하면 앞 결과에 더한다(같은 날이 두 번 들지 않음)', async () => {
    const f = fakeDeps({ [D[0]]: { kept: [manual] }, [D[1]]: { kept: [manual], dateIs: [true, true, false, true] } })
    const first = await runRange(D.slice(0, 2), f.deps, () => {}, never)
    if (!('run' in first)) throw new Error('멈춤 결과가 아니다')
    expect(first.run.kept).toEqual([{ date: D[0], ...manual }])
    const again = await runRange(first.run.remaining, f.deps, () => {}, never, first.run)
    expect(again).toMatchObject({
      outcome: 'end',
      run: {
        kept: [
          { date: D[0], ...manual },
          { date: D[1], ...manual },
        ],
      },
    })
  })
})

describe('AC-11417.3 AC-11417.5 시간', () => {
  it('AC-11417.5: 불러오기 30초·저장 쪽지 30초, 다 불러온 신호 0.4초 이어짐, 날짜 바꾸기 둘째 길 1초', () => {
    expect([LOAD_TIMEOUT_MS, SAVE_TIMEOUT_MS, STABLE_MS, FALLBACK_MS]).toEqual([30_000, 30_000, 400, 1_000])
  })
})
