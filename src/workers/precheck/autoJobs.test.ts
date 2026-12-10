import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoEngine, ourClinicPhrases, type Phrases } from '@/lib/precheck/memo'
import { buildFirst } from '@/lib/precheck/memo/autoBuild'
import { emptyState } from '@/lib/precheck/memo/autoState'
import { tuneLoad } from '@/lib/precheck/memo/autoTune'
import type { LearnRule } from '@/lib/precheck/memo/types'
import type { BuildResult, TuneResult } from '@/types/memoAuto'
import type { ClaimMonth, Tables } from '@/types/precheck'
import { AUTO_TIME, loadForbidden, makeAutoEngine, runBuild, runTune, type AutoClock } from './autoJobs'
import { loadMonth, memoViews } from './jobs'
import { loadTables } from './tables'

// 메모 설정 저절로 맞추기의 Worker 일(specs/memo-auto design.md 7절, TASK-5): 엔진 꼴(makeAutoEngine) · 금지어 셈(loadForbidden) ·
// 처음 만들기 · 다듬기의 시간 재기와 멈춤(runBuild · runTune). 시험 자료는 가짜 달 fixtures/precheck/fake/claim-month-memo.json에 지어낸 비트 메모 두 개를 더한 것이다

// 엔진은 그대로 만들고 몇 번 만들었는지만 본다(같은 설정 · 학습만 다른 설정은 다시 만들지 않는다)
vi.mock('@/lib/precheck/memo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/precheck/memo')>()
  return { ...actual, createMemoEngine: vi.fn(actual.createMemoEngine) }
})
// 처음 만들기 · 다듬기도 그대로 돌리고, 멈춤 · 오류만 한 번씩 흉내 낸다
vi.mock('@/lib/precheck/memo/autoBuild', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/precheck/memo/autoBuild')>()
  return { ...actual, buildFirst: vi.fn(actual.buildFirst) }
})
vi.mock('@/lib/precheck/memo/autoTune', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/precheck/memo/autoTune')>()
  return { ...actual, tuneLoad: vi.fn(actual.tuneLoad) }
})

const TODAY = '2026-11-29'
const FAKE = (name: string) => readFileSync(fileURLToPath(new URL(`../../../fixtures/precheck/fake/${name}`, import.meta.url)), 'utf-8')
/** 허리 MBB 두 진료(m41 · m73)에만 비트 메모가 있는 가짜 10월 */
const MONTH: ClaimMonth = (() => {
  const raw = JSON.parse(FAKE('claim-month-memo.json')) as { history: { v: string; m: string }[] }
  for (const row of raw.history) if (row.v === 'm41' || row.v === 'm73') row.m = '◈Rt MBB L4,5 시행함'
  const loaded = loadMonth(JSON.stringify(raw))
  if (!loaded.ok) throw new Error('가짜 달을 못 읽음')
  return loaded.value
})()
const PHRASES = ourClinicPhrases()
/** 허리 MBB 줄을 바꾸는 학습(지어낸 문장) */
const R: LearnRule = {
  id: 'l0000a001',
  name: 'LA358 · 허리',
  kind: 'replace',
  from: '{좌우} MBB {레벨}',
  to: '{좌우} MBB {레벨} 시행 (C-arm guide 하에)',
  after: '',
  when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
  on: true,
  left: 3,
  made: '2026-11-01',
}
const withLearned = (rules: LearnRule[]): Phrases => ({ ...ourClinicPhrases(), learned: rules })

let TABLES: Tables
beforeEach(async () => {
  const tables = await loadTables()
  if (!tables.ok) throw new Error('표를 못 읽음')
  TABLES = tables.value
  vi.mocked(createMemoEngine).mockClear()
  vi.mocked(buildFirst).mockClear()
  vi.mocked(tuneLoad).mockClear()
})

/** 가짜 시계: 부를 때마다 times를 차례로 주고, 다 쓰면 마지막 값 */
function clockOf(times: number[], replaced: () => boolean = () => false): AutoClock {
  let i = 0
  return { now: () => times[Math.min(i++, times.length - 1)], replaced }
}
const buildInput = (patch: Record<string, unknown> = {}) => ({ month: MONTH, tables: TABLES, phrases: PHRASES as unknown, state: null as unknown, since: null as unknown, today: TODAY as unknown, ...patch })
const tuneInput = (patch: Record<string, unknown> = {}) => ({ month: MONTH, tables: TABLES, phrases: PHRASES as unknown, state: null as unknown, on: true as unknown, today: TODAY as unknown, ...patch })
const NONE: BuildResult = { kind: 'none', memos: 31, visits: 2, before: 0 }
const QUIET: TuneResult = { pending: [], asks: [], eval: { at: TODAY, from: '2026-10-01', to: '2026-10-31', visits: 2, same: 0 }, months: { '2026-10': { v: 2, e: 2 } }, warns: [] }

describe('AC-10715.1 금지어 셈 하나(loadForbidden, 지난 메모와 함께 쓴다)', () => {
  it('AC-10715.1: 이름은 앞뒤 빈칸을 떼고 2자 이상, 차트번호는 6자 이상(앞 0을 뗀 글도), 겹침 없이 나온 차례로', () => {
    const visits = [
      { name: ' 가상하나 ', chart: '000123456' },
      { name: '김', chart: '30' },
      { name: '가상하나', chart: '0012345' },
    ]
    expect(loadForbidden(visits)).toEqual(['가상하나', '000123456', '123456', '0012345'])
  })

  it('AC-10715.1: 가짜 달의 모든 진료 이름 · 차트번호가 든다', () => {
    const forbidden = loadForbidden(MONTH.visits)
    for (const visit of MONTH.visits) {
      expect(forbidden).toContain(visit.name.trim())
      expect(forbidden).toContain(visit.chart.trim())
    }
  })
})

describe('AC-10707.1 makeAutoEngine: 우리 메모 글 = 엔진 글 + 학습 덧씌우기(지금 메모 칸과 같은 셈)', () => {
  it('AC-10707.1: 학습이 없으면 메모 보기 글과 같고, 비트 메모가 있는 진료만 만든다', () => {
    const engine = makeAutoEngine(MONTH, TABLES, { today: TODAY })
    const rendered = engine.render(PHRASES)
    expect([...rendered.keys()].sort()).toEqual(['m41', 'm73'])
    const views = memoViews(MONTH, TABLES, { phrases: PHRASES })
    for (const key of ['m41', 'm73']) expect(rendered.get(key)).toBe(views.memos.find((memo) => memo.visitKey === key)!.text)
    expect(rendered.get('m73')).toBe('◈Rt MBB L4,5')
    expect(engine.origins(PHRASES, 'm73')).toEqual([{ line: '◈Rt MBB L4,5', engine: '◈Rt MBB L4,5', rule: null }])
    expect(Array.isArray(engine.facts(PHRASES, 'm73'))).toBe(true)
  })

  it('AC-10707.1: 학습이 있으면 비트 메모가 있는 진료에도 덧씌운 글 · 줄 출처를 준다(쉬는 학습은 오늘로 가린다)', () => {
    const engine = makeAutoEngine(MONTH, TABLES, { today: TODAY })
    const learned = withLearned([R])
    expect(engine.render(learned).get('m73')).toBe('◈Rt MBB L4,5 시행 (C-arm guide 하에)')
    expect(engine.origins(learned, 'm73')).toEqual([{ line: '◈Rt MBB L4,5 시행 (C-arm guide 하에)', engine: '◈Rt MBB L4,5', rule: R.id }])
    // 만든 날(2026-11-01)에서 90일이 넘은 날에는 쉬는 학습이라 엔진 글 그대로다
    const later = makeAutoEngine(MONTH, TABLES, { today: '2027-06-01' })
    expect(later.render(learned).get('m73')).toBe('◈Rt MBB L4,5')
  })

  it('AC-10707.1: 같은 설정은 다시 만들지 않고, 학습만 다른 설정은 엔진을 다시 만들지 않는다', () => {
    const engine = makeAutoEngine(MONTH, TABLES, { today: TODAY })
    const first = engine.render(PHRASES)
    expect(engine.render(PHRASES)).toBe(first)
    engine.facts(PHRASES, 'm41')
    engine.origins(PHRASES, 'm41')
    expect(createMemoEngine).toHaveBeenCalledTimes(1)
    engine.render(withLearned([R]))
    engine.render(structuredClone(PHRASES))
    expect(createMemoEngine).toHaveBeenCalledTimes(1)
    engine.render({ ...PHRASES, TPL: { ...PHRASES.TPL, lineJoin: '\n\n' } })
    expect(createMemoEngine).toHaveBeenCalledTimes(2)
  })
})

describe('AC-10707.1 runBuild: 처음 만들기의 시간 재기 · 멈춤 · 오류', () => {
  it('AC-10707.1: 끝까지 하면 ok: true와 결과이고, 금지어 · 오늘 · since · 빈 기록을 넘긴다', async () => {
    vi.mocked(buildFirst).mockResolvedValueOnce(NONE)
    const answer = await runBuild(buildInput({ since: '2026-03-02' }), clockOf([0]))
    expect(answer).toStrictEqual({ ok: true, result: NONE })
    const input = vi.mocked(buildFirst).mock.lastCall![0]
    expect(input).toMatchObject({ month: MONTH, today: TODAY, since: '2026-03-02', state: emptyState() })
    expect(input.forbidden).toEqual(loadForbidden(MONTH.visits))
    expect(input.phrases).toEqual(PHRASES)
  })

  it('AC-10707.1: 병원 문구가 null이면 기본 문구로 만든다(buildFirst에 null)', async () => {
    vi.mocked(buildFirst).mockResolvedValueOnce({ kind: 'few', memos: 2 })
    expect(await runBuild(buildInput({ phrases: null }), clockOf([0]))).toStrictEqual({ ok: true, result: { kind: 'few', memos: 2 } })
    expect(vi.mocked(buildFirst).mock.lastCall![0].phrases).toBeNull()
  })

  it(`AC-10707.1: ${AUTO_TIME.build / 1000}초를 넘으면 stop()이 참이 되고 ok: false다`, async () => {
    const seen: boolean[] = []
    vi.mocked(buildFirst).mockImplementationOnce(async (input) => {
      seen.push(input.stop(), input.stop())
      return { kind: 'stopped' }
    })
    expect(await runBuild(buildInput(), clockOf([1_000, 1_000 + AUTO_TIME.build, 1_001 + AUTO_TIME.build]))).toStrictEqual({ ok: false })
    expect(seen).toEqual([false, true])
  })

  it('AC-10707.1: 새 [자료 불러오기]가 오면(replaced) stop()이 참이 되고 ok: false다', async () => {
    let replaced = false
    const seen: boolean[] = []
    vi.mocked(buildFirst).mockImplementationOnce(async (input) => {
      seen.push(input.stop())
      replaced = true
      seen.push(input.stop())
      return { kind: 'stopped' }
    })
    expect(await runBuild(buildInput(), clockOf([0], () => replaced))).toStrictEqual({ ok: false })
    expect(seen).toEqual([false, true])
  })

  it('AC-10707.1: 결과가 나왔어도 끝날 때 시간이 넘었거나 새 불러오기가 왔으면 ok: false다', async () => {
    vi.mocked(buildFirst).mockResolvedValueOnce(NONE)
    expect(await runBuild(buildInput(), clockOf([0, AUTO_TIME.build + 1]))).toStrictEqual({ ok: false })
    let replaced = false
    vi.mocked(buildFirst).mockImplementationOnce(async () => {
      replaced = true
      return NONE
    })
    expect(await runBuild(buildInput(), clockOf([0], () => replaced))).toStrictEqual({ ok: false })
  })

  it('AC-10707.1: 만들다 오류가 나면 ok: false만이고 오류 글은 싣지 않는다', async () => {
    vi.mocked(buildFirst).mockRejectedValueOnce(new Error('가상환자01 900010 비밀 오류 글'))
    const answer = await runBuild(buildInput(), clockOf([0]))
    expect(answer).toStrictEqual({ ok: false })
  })

  it('AC-10707.1: 오늘 · 병원 문구 · 기록 · since 모양이 틀리면 부르지 않고 ok: false다', async () => {
    const bad = [{ today: '2026/11/29' }, { today: 20261129 }, { phrases: { TPL: '깨짐' } }, { state: { on: '켬' } }, { state: [] }, { since: '어제' }]
    for (const patch of bad) expect(await runBuild(buildInput(patch), clockOf([0]))).toStrictEqual({ ok: false })
    expect(buildFirst).not.toHaveBeenCalled()
  })

  it('AC-10707.1: 진짜 처음 만들기도 끝까지 돈다(가짜 달은 메모가 적어 few)', async () => {
    expect(await runBuild(buildInput(), clockOf([0]))).toStrictEqual({ ok: true, result: { kind: 'few', memos: 2 } })
  })
})

describe('AC-10707.2 runTune: 다듬기의 시간 재기 · 멈춤 · 경고 재료', () => {
  it('AC-10707.2: 끝까지 하면 ok: true와 결과이고, 켬 · 금지어 · 경고 재료(약 역할 표 · 규칙표 코드 묶음 · 규칙 이름)를 넘긴다', async () => {
    vi.mocked(tuneLoad).mockResolvedValueOnce(QUIET)
    const phrases = structuredClone(PHRASES)
    phrases.CODEMAP.A49 = { ...phrases.CODEMAP.A49, cartilage: true }
    const answer = await runTune(tuneInput({ phrases }), clockOf([0]))
    expect(answer).toStrictEqual({ ok: true, result: QUIET })
    const input = vi.mocked(tuneLoad).mock.lastCall![0]
    expect(input).toMatchObject({ month: MONTH, on: true, today: TODAY, state: emptyState() })
    expect(input.forbidden).toEqual(loadForbidden(MONTH.visits))
    expect([...input.warn!.codesOf({ role: 'cartilage' })]).toEqual(['A49'])
    expect([...input.warn!.codesOf({ group: 'la_all' })]).toContain('LA358')
    expect([...input.warn!.codesOf({ group: '없는 묶음' })]).toEqual([])
    expect(input.warn!.rules).toContainEqual({ id: 'HY-11', title: 'K-L 4등급 기록·무릎 X선 근거' })
    expect(input.warn!.rules.every((rule) => Object.keys(rule).sort().join() === 'id,title')).toBe(true)
  })

  it(`AC-10707.2: ${AUTO_TIME.tune / 1000}초를 넘으면 stop()이 참이 되고, 셈만 한 결과가 와도 ok: false다`, async () => {
    const seen: boolean[] = []
    vi.mocked(tuneLoad).mockImplementationOnce(async (input) => {
      seen.push(input.stop(), input.stop())
      return QUIET
    })
    expect(await runTune(tuneInput(), clockOf([0, AUTO_TIME.tune, AUTO_TIME.tune + 1]))).toStrictEqual({ ok: false })
    expect(seen).toEqual([false, true])
  })

  it('AC-10707.2: 새 불러오기 · 오류 · 모양이 틀린 켬이면 ok: false다', async () => {
    let replaced = false
    vi.mocked(tuneLoad).mockImplementationOnce(async (input) => {
      replaced = true
      input.stop()
      return QUIET
    })
    expect(await runTune(tuneInput(), clockOf([0], () => replaced))).toStrictEqual({ ok: false })
    vi.mocked(tuneLoad).mockRejectedValueOnce(new Error('가상환자01 비밀'))
    expect(await runTune(tuneInput(), clockOf([0]))).toStrictEqual({ ok: false })
    vi.mocked(tuneLoad).mockClear()
    expect(await runTune(tuneInput({ on: 'yes' }), clockOf([0]))).toStrictEqual({ ok: false })
    expect(await runTune(tuneInput({ today: null }), clockOf([0]))).toStrictEqual({ ok: false })
    expect(tuneLoad).not.toHaveBeenCalled()
  })

  it('AC-10707.2: 진짜 다듬기도 끝까지 돈다(증거 두 진료, 달마다 숫자)', async () => {
    const answer = await runTune(tuneInput(), clockOf([0]))
    expect(answer.ok).toBe(true)
    if (!answer.ok) return
    expect(answer.result.eval).toEqual({ at: TODAY, from: '2026-10-01', to: '2026-10-31', visits: 2, same: 0 })
    expect(answer.result.months).toEqual({ '2026-10': { v: 2, e: 2 } })
  })
})
