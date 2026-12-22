// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminRowsError, readAdminRows } from '@/lib/storage/adminRows'
import { CompareRowsError, readCompareRows, readSnapshotPart } from '@/lib/storage/compareRows'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { BoardTabId } from '@/types/statsBoard'
import { comparePeriod, type Span } from './period'
import { comparePlan, stepsOf, type ReadStep } from './plan'
import { compareReady } from './source'
import { compareTab, serve, testClinic, TEST_TODAY, type FakeClinic } from './testParts'
import type { CompareHospital, HospitalState } from './types'
import { useCompareStats, type CompareReads } from './useCompareStats'

// 의원 비교 '통계 나란히 보기' 불러오기 훅(spec compare-all TASK-14, design.md §5 · §12).
// 읽기 함수 셋을 손으로 쥔 답으로 바꿔 답이 오는 차례를 시험이 정한다 — 진짜 Supabase에 붙지 않는다. 의원 이름과 숫자는 모두 지어낸 값이다

vi.mock('@/lib/storage/adminRows', async (original) => ({ ...(await original<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn() }))
vi.mock('@/lib/storage/compareRows', async (original) => ({
  ...(await original<typeof import('@/lib/storage/compareRows')>()),
  readCompareRows: vi.fn(),
  readSnapshotPart: vi.fn(),
}))
// 의원마다 몇 번 셈했는지 세려고 진짜를 감싼다
vi.mock('./source', async (original) => {
  const real = await original<typeof import('./source')>()
  return { ...real, compareReady: vi.fn(real.compareReady) }
})
const ready = vi.mocked(compareReady)

const SLOW = 300_000
const NOV: Span = { kind: 'month', month: '2026-11' }
const OCT: Span = { kind: 'month', month: '2026-10' }
const EMR = `admin_uis_rows|clinic_emr|${TEST_TODAY}|${TEST_TODAY}`
const TABS: readonly BoardTabId[] = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops']

const hospital = (id: string, name: string, own = false): CompareHospital => ({ id, name: `지어낸 ${name}의원`, own, region: '부산' })
// 내 의원이 이름으로는 맨 뒤다 — 내 의원 먼저 + 이름 차례인지 본다
const OWN = hospital('h-own', '하늘', true)
const [A, B, C, D, E] = [hospital('h-a', '가온'), hospital('h-b', '나루'), hospital('h-c', '다솜'), hospital('h-d', '라온'), hospital('h-e', '마루')]
const SIX = [D, B, OWN, E, C, A]
const ORDER = [OWN, A, B, C, D, E].map(({ id }) => id)

// ── 손으로 쥔 서버 ───────────────────────────────────────────

type Call = { id: string; step: string; pending: boolean; ok(): void; fail(error: unknown): void }
let calls: Call[]
/** true면 시험이 답할 때까지 답이 오지 않는다 */
let held: boolean
/** 한때 함께 읽던 의원 수의 가장 큰 값 */
let most: number
/** 부르자마자 실패할 읽기 */
let broken: (id: string, step: string) => unknown
let clinics: Map<string, FakeClinic>

const pendingIds = () => [...new Set(calls.filter((call) => call.pending).map((call) => call.id))]

function ask(id: string, step: ReadStep): Promise<unknown[]> {
  const clinic = clinics.get(id)
  const rows = () => (clinic ? serve(clinic, step) : step.id === EMR ? [{ emr: 'bit' }] : [])
  return new Promise<unknown[]>((resolve, reject) => {
    const call: Call = {
      id,
      step: step.id,
      pending: true,
      ok: () => {
        call.pending = false
        resolve(rows())
      },
      fail: (error) => {
        call.pending = false
        reject(error)
      },
    }
    calls.push(call)
    most = Math.max(most, pendingIds().length)
    const error = broken(id, step.id)
    if (error) call.fail(error)
    else if (!held) call.ok()
  })
}

const reads: CompareReads = {
  admin: async (kind, ids, from, to) => {
    const fn = kind === 'clinic_emr' ? 'admin_uis_rows' : 'admin_rows'
    const rows = await ask(ids[0]!, { id: `${fn}|${kind}|${from}|${to}`, fn, kind, from, to } as ReadStep)
    return rows.map((row) => ({ hospitalId: ids[0]!, row: row as Record<string, unknown> }))
  },
  compare: (kind, id, from, to) => ask(id, { id: `compare|${kind}|${from}|${to}`, fn: 'compare', kind, from, to }),
  snapshot: async (id, key, part) => (await ask(id, { id: `snapshot|${key}|${part}`, fn: 'snapshot', key, part })) as SavedSnapshotRow[],
}

const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))))
/** 그 의원이 기다리는 읽기에 답한다(답하면 이어서 부르는 것까지). only가 있으면 그 읽기만 */
async function open(id: string, only?: (step: string) => boolean) {
  for (;;) {
    const waiting = calls.filter((call) => call.pending && call.id === id && (only?.(call.step) ?? true))
    if (waiting.length === 0) return
    for (const call of waiting) call.ok()
    await tick()
  }
}
async function fail(id: string, step: string, error: unknown = new Error('가짜 실패')) {
  calls.find((call) => call.pending && call.id === id && call.step === step)!.fail(error)
  await tick()
}

const stepsFor = (id: string) => calls.filter((call) => call.id === id).map((call) => call.step)
const asked = () => [...new Set(calls.map((call) => call.id))]
const planIds = (tab: BoardTabId, span: Span) => comparePlan(tab, span, TEST_TODAY).map((step) => step.id)
const once = () => new Set(calls.map((call) => `${call.id}|${call.step}`)).size === calls.length
const without = (list: readonly string[], known: readonly string[]) => list.filter((one) => !known.includes(one)).sort()

type Props = { hospitals: readonly CompareHospital[]; tab: BoardTabId; span: Span }
async function mount(props: Partial<Props> = {}, options: { strict?: boolean } = {}) {
  let last: Props = { hospitals: SIX, tab: 'summary', span: NOV, ...props }
  const hook = renderHook((now: Props) => useCompareStats({ ...now, today: TEST_TODAY }, reads), {
    initialProps: last,
    ...(options.strict ? { wrapper: StrictMode } : {}),
  })
  await tick()
  return {
    now: () => hook.result.current,
    kinds: () => Object.fromEntries(Object.entries(hook.result.current.byId).map(([id, state]) => [id, state.kind])),
    go: async (next: Partial<Props>) => {
      last = { ...last, ...next }
      hook.rerender(last)
      await tick()
    },
    /** 같은 틀에서 잇달아 바꿈(답이 올 틈 없이) */
    jump: (next: Partial<Props>) => {
      last = { ...last, ...next }
      hook.rerender(last)
    },
    retry: async () => {
      act(() => hook.result.current.retry())
      await tick()
    },
    unmount: hook.unmount,
  }
}
const kindsOf = (kind: HospitalState['kind'], ids: readonly string[] = ORDER) => Object.fromEntries(ids.map((id) => [id, kind]))
function readyOf(state: HospitalState | undefined) {
  if (state?.kind !== 'ready') throw new Error(`아직 다 읽지 않음: ${state?.kind}`)
  return state
}
const rangeOf = (state: HospitalState | undefined) => readyOf(state).src.period.range

beforeEach(() => {
  calls = []
  held = false
  most = 0
  broken = () => null
  clinics = new Map()
  ready.mockClear()
})
afterEach(cleanup)

describe('AC-12507.2 세 의원씩, 내 의원 먼저 그다음 이름 차례', () => {
  it('AC-12507.2: 의원 여섯 곳이면 처음에 내 의원 · 이름 앞 둘만 부르고, 한 곳이 끝나면 그 칸이 차고 다음 의원을 시작한다', async () => {
    held = true
    const hook = await mount()
    expect(asked()).toEqual(ORDER.slice(0, 3))
    expect(hook.kinds()).toEqual(kindsOf('wait'))
    expect(hook.now().reading).toBe(true)

    await open('h-a')
    expect(hook.kinds()).toEqual({ ...kindsOf('wait'), 'h-a': 'ready' })
    expect(asked()).toEqual(ORDER.slice(0, 4))
    await open('h-own')
    expect(asked()).toEqual(ORDER.slice(0, 5))
    for (const id of ['h-b', 'h-c', 'h-d', 'h-e']) await open(id)
    expect(asked()).toEqual(ORDER)
    expect(hook.kinds()).toEqual(kindsOf('ready'))
    expect(hook.now()).toMatchObject({ status: 'ready', reading: false, failed: [] })
    expect(most).toBe(3)
  })

  it('AC-12507.2: 의원 하나는 clinic_emr을 먼저 부르고, 답이 오면 그 탭의 나머지(comparePlan)를 함께 부른다', async () => {
    held = true
    await mount({ hospitals: [OWN] })
    expect(stepsFor('h-own')).toEqual([EMR])
    await open('h-own', (step) => step === EMR)
    expect([...stepsFor('h-own')].sort()).toEqual([...planIds('summary', NOV)].sort())
    expect(once()).toBe(true)
  })

  it('AC-12507.2 · AC-18119.6: 의사랑 의원이면 의사랑에 있는 것만(올린 저장본 · 처방량) 부른다', async () => {
    const clinic = testClinic('uis')
    clinics.set(clinic.hospital.id, clinic)
    const hook = await mount({ hospitals: [clinic.hospital], tab: 'rx' })
    expect([...stepsFor(clinic.hospital.id)].sort()).toEqual(
      stepsOf(comparePlan('rx', NOV, TEST_TODAY), 'uisarang').map((step) => step.id).sort(),
    )
    expect(readyOf(hook.now().byId[clinic.hospital.id]).saved).toBe('uisarang')
  }, SLOW)

  it('AC-12507.2: 탭 · 기간을 바꾸고 지역을 옮기는 동안에도 함께 읽는 의원은 셋을 넘지 않는다', async () => {
    held = true
    const hook = await mount({ hospitals: [OWN, A, B] })
    await hook.go({ tab: 'revenue' })
    await hook.go({ hospitals: [C, D, E], span: OCT })
    // 앞서 시작한 세 곳의 답이 아직이라 새 의원은 기다린다
    expect(asked()).toEqual(['h-own', 'h-a', 'h-b'])
    for (const id of ['h-b', 'h-own', 'h-a', 'h-c', 'h-d', 'h-e']) {
      await open(id)
      expect(pendingIds().length).toBeLessThanOrEqual(3)
    }
    expect(asked()).toEqual(['h-own', 'h-a', 'h-b', 'h-c', 'h-d', 'h-e'])
    expect(most).toBe(3)
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-c', 'h-d', 'h-e']))
  })
})

describe('AC-12515.1 의원마다 상태', () => {
  it('AC-12515.1: 온 의원은 ready, 안 온 의원은 wait이고, 뒤에 다른 의원이 와도 앞 의원은 다시 셈하지 않는다(같은 값 그대로)', async () => {
    held = true
    const hook = await mount({ hospitals: [OWN, A, B] })
    await open('h-own')
    const first = hook.now().byId['h-own']
    expect(hook.kinds()).toEqual({ 'h-own': 'ready', 'h-a': 'wait', 'h-b': 'wait' })
    expect(hook.now().reading).toBe(true)
    await open('h-b')
    await open('h-a')
    expect(hook.now().byId['h-own']).toBe(first)
    expect(hook.now().reading).toBe(false)
    expect(ready.mock.calls.map(([one]) => one.hospital.id)).toEqual(['h-own', 'h-b', 'h-a'])
  })

  it('AC-12515.1: 화면이 다시 그려져 의원 목록 · 기간이 새 객체로 와도 다시 부르거나 다시 셈하지 않고 상태가 그대로다', async () => {
    const hook = await mount()
    const [count, before] = [calls.length, hook.now().byId]
    for (let i = 0; i < 3; i += 1) await hook.go({ hospitals: SIX.map((one) => ({ ...one })), span: { ...NOV } })
    expect(calls).toHaveLength(count)
    expect(ready).toHaveBeenCalledTimes(6)
    for (const id of ORDER) expect(hook.now().byId[id]).toBe(before[id])
  })

  it('AC-12515.1: 의원이 하나도 없으면 아무것도 부르지 않고 빈 표다', async () => {
    const hook = await mount({ hospitals: [] })
    expect(hook.now()).toMatchObject({ status: 'ready', byId: {}, reading: false, failed: [] })
    expect(calls).toEqual([])
  })

  it('AC-12515.1: React가 개발 모드에서 두 번 켜도 한 번만 부르고 끝까지 읽는다', async () => {
    const hook = await mount({}, { strict: true })
    expect(hook.kinds()).toEqual(kindsOf('ready'))
    expect(once()).toBe(true)
  })
})

describe('AC-12507.3 한 번 읽은 것은 화면을 닫을 때까지 다시 부르지 않는다', () => {
  it('AC-12507.3: 다른 탭으로 가면 모자란 조각만 부르고, 앞 탭으로 돌아오면 아무것도 부르지 않는다', async () => {
    const hook = await mount({ hospitals: [OWN, A] })
    const first = calls.length
    await hook.go({ tab: 'people' })
    expect([...calls.slice(first).filter((call) => call.id === 'h-own')].map((call) => call.step).sort()).toEqual(
      without(planIds('people', NOV), planIds('summary', NOV)),
    )
    const second = calls.length
    await hook.go({ tab: 'summary' })
    await hook.go({ tab: 'people' })
    expect(calls).toHaveLength(second)
    expect(once()).toBe(true)
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-own', 'h-a']))
  })

  it('AC-12507.3: 다른 기간으로 갔다 돌아와도 다시 부르지 않고, 값은 고른 기간 것이다', async () => {
    const hook = await mount({ hospitals: [OWN] })
    await hook.go({ span: OCT })
    expect(rangeOf(hook.now().byId['h-own'])).toEqual(comparePeriod(OCT, TEST_TODAY).range)
    const count = calls.length
    await hook.go({ span: NOV })
    expect(calls).toHaveLength(count)
    expect(once()).toBe(true)
    expect(rangeOf(hook.now().byId['h-own'])).toEqual(comparePeriod(NOV, TEST_TODAY).range)
  })

  it('AC-12507.3: 답이 오기 전에 탭을 바꿔도 같은 읽기를 두 번 부르지 않는다(가는 중인 답을 함께 기다림)', async () => {
    held = true
    const hook = await mount({ hospitals: [OWN] })
    await open('h-own', (step) => step === EMR)
    await hook.go({ tab: 'revenue' })
    expect(once()).toBe(true)
    expect([...stepsFor('h-own')].sort()).toEqual([...new Set([...planIds('summary', NOV), ...planIds('revenue', NOV)])].sort())
    await open('h-own')
    expect(hook.kinds()).toEqual({ 'h-own': 'ready' })
    expect(once()).toBe(true)
  })

  it('AC-12507.3: 탭을 어떤 차례로 열어도 탭마다 자료가 같다 — 그 탭이 쓰는 조각만으로 만든 것(compareTab)과 같음', async () => {
    const many = testClinic('many')
    const uis = testClinic('uis')
    for (const clinic of [many, uis]) clinics.set(clinic.hospital.id, clinic)
    const expected = new Map(TABS.map((tab) => [tab, [many, uis].map((clinic) => faceOf(compareTab(clinic, tab, NOV)))]))
    for (const order of [TABS, [...TABS].reverse()]) {
      const hook = await mount({ hospitals: [many.hospital, uis.hospital], tab: order[0]! })
      for (const tab of [...order, order[0]!]) {
        await hook.go({ tab })
        expect([many, uis].map((clinic) => faceOf(hook.now().byId[clinic.hospital.id])), tab).toEqual(expected.get(tab))
      }
      hook.unmount()
    }
  }, SLOW)

  it('AC-12507.3: 실패한 읽기는 기억하지 않는다 — 다른 탭에 갔다 돌아오면 실패한 것만 다시 부른다', async () => {
    const bad = 'snapshot|m11|board:summary'
    broken = (_id, step) => (step === bad ? new Error('가짜 실패') : null)
    const hook = await mount({ hospitals: [OWN, A] })
    expect(hook.kinds()).toEqual(kindsOf('failed', ['h-own', 'h-a']))
    broken = () => null
    await hook.go({ tab: 'revenue' })
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-own', 'h-a']))
    const count = calls.length
    await hook.go({ tab: 'summary' })
    expect(calls.slice(count).map((call) => `${call.id}|${call.step}`)).toEqual([`h-own|${bad}`, `h-a|${bad}`])
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-own', 'h-a']))
  })

  it('AC-12507.3: 화면을 닫았다 열면 처음부터 읽는다(화면 밖에 담아 두지 않음)', async () => {
    const hook = await mount({ hospitals: [OWN] })
    const count = calls.length
    hook.unmount()
    await mount({ hospitals: [OWN] })
    expect(calls).toHaveLength(count * 2)
  })
})

describe('AC-12507.4 늦게 온 답', () => {
  it('AC-12507.4: 읽는 중에 기간을 바꾸면 늦은 답은 지금 표를 바꾸지 않고, 아직 시작하지 않은 앞 읽기는 시작하지 않는다', async () => {
    held = true
    const hook = await mount()
    await hook.go({ span: OCT })
    const old = without(planIds('summary', NOV), planIds('summary', OCT))
    for (const id of ORDER) await open(id)
    // 앞 기간에만 쓰는 것은 한 번도 부르지 않았다(의원 종류 답을 기다리던 중이었으므로)
    expect(calls.filter((call) => old.includes(call.step))).toEqual([])
    expect(hook.kinds()).toEqual(kindsOf('ready'))
    for (const id of ORDER) expect(rangeOf(hook.now().byId[id])).toEqual(comparePeriod(OCT, TEST_TODAY).range)
    expect(ready.mock.calls.every(([one]) => one.span === OCT)).toBe(true)
  })

  it('AC-12507.4: 앞 기간의 답이 나중에 와도 기억에만 들어가고, 돌아가면 그 답으로 바로 나온다', async () => {
    held = true
    const hook = await mount({ hospitals: [OWN] })
    await open('h-own', (step) => step === EMR)
    const old = without(planIds('summary', NOV), planIds('summary', OCT))
    await hook.go({ span: OCT })
    expect(hook.kinds()).toEqual({ 'h-own': 'wait' })

    // 지금 기간 것이 먼저 오고
    await open('h-own', (step) => !old.includes(step))
    const shown = hook.now().byId['h-own']
    expect(rangeOf(shown)).toEqual(comparePeriod(OCT, TEST_TODAY).range)
    // 앞 기간 것이 늦게 온다
    await open('h-own')
    expect(hook.now().byId['h-own']).toBe(shown)
    expect(ready).toHaveBeenCalledTimes(1)

    const count = calls.length
    await hook.go({ span: NOV })
    expect(calls).toHaveLength(count)
    expect(rangeOf(hook.now().byId['h-own'])).toEqual(comparePeriod(NOV, TEST_TODAY).range)
  })

  it('AC-12507.4: 세 곳을 읽는 중에 탭을 바꾸면 그 세 곳은 앞 답을 기다리지 않고 새 탭 것을 바로 이어 부른다(읽는 의원은 그대로 세 곳)', async () => {
    held = true
    const hook = await mount()
    const three = ORDER.slice(0, 3)
    for (const id of three) await open(id, (step) => step === EMR)
    await hook.go({ tab: 'revenue' })
    for (const id of three) expect(without(planIds('revenue', NOV), stepsFor(id))).toEqual([])
    expect(asked()).toEqual(three)
    expect(most).toBe(3)
  })

  it('AC-12507.4: 앞 기간의 답이 늦게 실패해도 지금 표는 못 읽음이 되지 않는다', async () => {
    held = true
    const hook = await mount({ hospitals: [OWN] })
    await open('h-own', (step) => step === EMR)
    await hook.go({ span: OCT })
    await fail('h-own', 'snapshot|m11|bit')
    expect(hook.kinds()).toEqual({ 'h-own': 'wait' })
    await open('h-own')
    expect(hook.kinds()).toEqual({ 'h-own': 'ready' })
    expect(hook.now().failed).toEqual([])
  })

  it('AC-12507.4: 탭을 아주 빨리 여러 번 바꿔도 마지막 탭만 나오고, 지나친 탭은 부르지 않는다', async () => {
    held = true
    const hook = await mount({ hospitals: [OWN, A] })
    for (const tab of ['revenue', 'patients', 'ops', 'summary', 'people'] as const) hook.jump({ tab })
    for (const id of ['h-own', 'h-a']) await open(id)
    for (const id of ['h-own', 'h-a']) expect([...stepsFor(id)].sort()).toEqual([...planIds('people', NOV)].sort())
    expect(ready).toHaveBeenCalledTimes(2)
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-own', 'h-a']))
  })

  it('AC-12507.4: 갔다가 답이 오기 전에 돌아오면 처음 읽던 것이 그대로 이어진다', async () => {
    held = true
    const hook = await mount({ hospitals: [OWN] })
    await open('h-own', (step) => step === EMR)
    await hook.go({ tab: 'revenue' })
    await hook.go({ tab: 'summary' })
    await open('h-own')
    expect(once()).toBe(true)
    expect(hook.kinds()).toEqual({ 'h-own': 'ready' })
    expect(ready).toHaveBeenCalledTimes(1)
  })
})

describe('AC-12507.5 고른 의원만 읽는다', () => {
  it('AC-12507.5: 목록에 없는 의원은 부르지 않고, 다시 넣으면 그때 읽는다. 이미 읽은 의원은 뺐다 넣어도 다시 부르지 않는다', async () => {
    const hook = await mount({ hospitals: [OWN, B] })
    expect(asked()).toEqual(['h-own', 'h-b'])
    await hook.go({ hospitals: [OWN] })
    expect(hook.kinds()).toEqual({ 'h-own': 'ready' })
    const count = calls.length
    await hook.go({ hospitals: [OWN, A, B] })
    expect([...new Set(calls.slice(count).map((call) => call.id))]).toEqual(['h-a'])
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-own', 'h-a', 'h-b']))
    expect(once()).toBe(true)
  })

  it('AC-12507.5: 차례를 기다리거나 막 시작한 의원을 빼면 남은 읽기를 시작하지 않는다', async () => {
    held = true
    const hook = await mount()
    await hook.go({ hospitals: [OWN, B] })
    for (const id of ORDER) await open(id)
    expect(asked()).toEqual(ORDER.slice(0, 3))
    expect(stepsFor('h-a')).toEqual([EMR])
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-own', 'h-b']))
    expect(ready).toHaveBeenCalledTimes(2)
  })
})

describe('AC-12515.2 한 의원 실패와 다시 불러오기', () => {
  const BAD = 'compare|group_goals|2026-12-12|2026-12-12'
  const BAD_TOO = 'snapshot|m11|bit'

  it('AC-12515.2: 읽기 하나가 실패하면 그 의원만 failed이고(반쪽으로 셈하지 않음), 다른 의원은 끝까지 읽는다', async () => {
    broken = (id, step) => (id === 'h-a' && step === BAD ? new Error('가짜 실패') : null)
    const hook = await mount()
    expect(hook.kinds()).toEqual({ ...kindsOf('ready'), 'h-a': 'failed' })
    expect(hook.now()).toMatchObject({ status: 'ready', reading: false })
    expect(hook.now().failed).toEqual([A])
    expect(ready.mock.calls.map(([one]) => one.hospital.id)).not.toContain('h-a')
  })

  it('AC-12515.2: 다시 불러오면 실패한 의원의 실패한 읽기만 다시 부르고, 다른 의원 값은 그대로다', async () => {
    broken = (id, step) => (id === 'h-a' && (step === BAD || step === BAD_TOO) ? new Error('가짜 실패') : id === 'h-c' && step === EMR ? new Error('가짜 실패') : null)
    const hook = await mount()
    expect(hook.now().failed).toEqual([A, C])
    const [count, others] = [calls.length, ['h-own', 'h-b', 'h-d', 'h-e'].map((id) => hook.now().byId[id])]
    broken = () => null
    held = true
    await hook.retry()
    expect(hook.kinds()).toEqual({ ...kindsOf('ready'), 'h-a': 'wait', 'h-c': 'wait' })
    expect(hook.now()).toMatchObject({ reading: true, failed: [] })
    await open('h-a')
    await open('h-c')
    const again = calls.slice(count)
    expect(again.filter((call) => call.id === 'h-a').map((call) => call.step).sort()).toEqual([BAD, BAD_TOO].sort())
    expect(again.filter((call) => call.id === 'h-c').map((call) => call.step).sort()).toEqual([...planIds('summary', NOV)].sort())
    expect(again.every((call) => call.id === 'h-a' || call.id === 'h-c')).toBe(true)
    expect(hook.kinds()).toEqual(kindsOf('ready'))
    expect(['h-own', 'h-b', 'h-d', 'h-e'].map((id) => hook.now().byId[id])).toEqual(others)
  })

  it('AC-12515.2: 다시 불러와도 실패하면 다시 failed이고, 실패한 곳이 많아도 세 의원씩 읽는다', async () => {
    broken = (_id, step) => (step === BAD ? new Error('가짜 실패') : null)
    const hook = await mount()
    expect(hook.now().failed.map(({ id }) => id)).toEqual(ORDER)
    broken = () => null
    held = true
    const count = calls.length
    await hook.retry()
    expect(calls.slice(count).map((call) => call.id)).toEqual(ORDER.slice(0, 3))
    await fail('h-own', BAD)
    expect(hook.kinds()).toEqual({ ...kindsOf('wait'), 'h-own': 'failed' })
    for (const id of ORDER) await open(id)
    expect(hook.kinds()).toEqual({ ...kindsOf('ready'), 'h-own': 'failed' })
    expect(hook.now().failed).toEqual([OWN])
    expect(most).toBe(3)
  })

  it('AC-12515.2: 실패한 것이 없으면 다시 불러오기는 아무것도 부르지 않는다', async () => {
    const hook = await mount()
    const count = calls.length
    await hook.retry()
    expect(calls).toHaveLength(count)
    expect(hook.kinds()).toEqual(kindsOf('ready'))
  })

  it('AC-12515.2: 받은 줄로 셈하다 오류가 나도 그 의원만 failed다', async () => {
    ready.mockImplementationOnce(() => {
      throw new Error('가짜 셈 오류')
    })
    const hook = await mount()
    expect(hook.now().failed).toEqual([OWN])
    expect(Object.values(hook.kinds()).filter((kind) => kind === 'ready')).toHaveLength(5)
  })

  it('AC-12515.2: 실패한 의원을 뺐다 다시 넣으면 다시 읽는다', async () => {
    broken = (id, step) => (id === 'h-a' && step === BAD ? new Error('가짜 실패') : null)
    const hook = await mount({ hospitals: [OWN, A] })
    await hook.go({ hospitals: [OWN] })
    expect(hook.now().failed).toEqual([])
    broken = () => null
    await hook.go({ hospitals: [OWN, A] })
    expect(hook.kinds()).toEqual(kindsOf('ready', ['h-own', 'h-a']))
  })
})

describe('AC-12515.3 새 함수가 서버에 없음', () => {
  const missing = (step: string) => (/^(compare|snapshot)\|/.test(step) ? new CompareRowsError({ missing: true }) : null)

  it('AC-12515.3: 첫 의원에서 알면 missing이고, 못 읽음으로 세지 않으며, 더 부르지 않는다(탭 · 기간 · 다시 불러오기에도)', async () => {
    broken = (_id, step) => missing(step)
    held = true
    const hook = await mount()
    expect(asked()).toEqual(ORDER.slice(0, 3))
    await open('h-own')
    expect(hook.now()).toMatchObject({ status: 'missing', reading: false, failed: [] })
    const count = calls.length
    // 의원 종류를 기다리던 두 곳도 이어서 부르지 않는다
    await open('h-a')
    await open('h-b')
    await hook.go({ tab: 'ops' })
    await hook.go({ span: OCT })
    await hook.retry()
    expect(calls).toHaveLength(count)
    expect(hook.now()).toMatchObject({ status: 'missing', reading: false, failed: [] })
  })

  it('AC-12515.3: 저장본 함수만 없어도 missing이고, 지금 함수(admin_rows)가 없는 것은 못 읽음이다', async () => {
    broken = (_id, step) => (step.startsWith('snapshot|') ? new CompareRowsError({ missing: true }) : null)
    expect((await mount()).now().status).toBe('missing')
    cleanup()
    broken = (_id, step) => (step.startsWith('admin_rows|') ? new AdminRowsError('없음', { missing: true }) : null)
    const hook = await mount()
    expect(hook.now().status).toBe('ready')
    expect(hook.now().failed.map(({ id }) => id)).toEqual(ORDER)
  })

  it('AC-12515.3: 의원 종류 함수(admin_uis_rows)가 없으면 비트 의원으로 보고 이어서 읽는다(옛 세 표와 같음)', async () => {
    broken = (_id, step) => (step === EMR ? new AdminRowsError('없음', { missing: true }) : null)
    const hook = await mount({ hospitals: [OWN] })
    expect(hook.kinds()).toEqual({ 'h-own': 'ready' })
    expect([...stepsFor('h-own')].sort()).toEqual([...planIds('summary', NOV)].sort())
  })
})

describe('AC-12507.3 화면이 사라진 뒤', () => {
  it('AC-12507.3: 화면을 떠나면 늦은 답이 와도 더 부르지 않고 셈하지도 상태를 바꾸지도 않는다', async () => {
    held = true
    const hook = await mount()
    await open('h-own', (step) => step === EMR)
    const [count, last] = [calls.length, hook.now()]
    hook.unmount()
    for (const id of ORDER) await open(id)
    expect(calls).toHaveLength(count)
    expect(ready).not.toHaveBeenCalled()
    expect(hook.now()).toBe(last)
  })
})

describe('AC-12507.2 읽는 길', () => {
  it('AC-12507.2: 따로 주지 않으면 지금 저장소 읽기 셋(readAdminRows · readCompareRows · readSnapshotPart)으로 읽고, 다른 의원 줄은 버린다', async () => {
    const clinic = testClinic('many')
    const { id } = clinic.hospital
    vi.mocked(readAdminRows).mockImplementation(async (kind, ids, from, to) => [
      ...(await reads.admin(kind, ids, from, to)),
      { hospitalId: 'h-other', row: { emr: 'uisarang' } },
    ])
    vi.mocked(readCompareRows).mockImplementation(reads.compare)
    vi.mocked(readSnapshotPart).mockImplementation(reads.snapshot)
    clinics.set(id, clinic)
    const list = [clinic.hospital]
    const hook = renderHook(() => useCompareStats({ hospitals: list, tab: 'summary', span: NOV, today: TEST_TODAY }))
    await tick()
    expect(faceOf(hook.result.current.byId[id])).toEqual(faceOf(compareTab(clinic, 'summary', NOV)))
    for (const [, ids] of vi.mocked(readAdminRows).mock.calls) expect(ids).toEqual([id])
  }, SLOW)
})

/** 견줄 것: 카드가 읽는 자료와 의원 상태(손잡이 함수는 빼고) */
function faceOf(state: HospitalState | undefined) {
  const { data, picks, saved, savedEnd, monthsEnd } = readyOf(state)
  return JSON.parse(JSON.stringify({ data, picks, saved, savedEnd, monthsEnd })) as unknown
}
