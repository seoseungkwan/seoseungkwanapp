import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { costMicroUsd } from '@/lib/ai/cost'
import { FREE_TEXT, MONTH, NAMES, namedArgs, TODAY } from '@/lib/ai/consulting/fixture'
import { polishInput } from '@/lib/ai/consulting/input'
import { polishSchema, polishUser, POLISH_SYSTEM } from '@/lib/ai/consulting/prompt'
import { addDays } from '@/lib/analytics/dates'
import { buildReport } from '@/lib/consulting/report'
import type { ClinicInput } from '@/types/consulting'

// 컨설팅 보고서 다듬기 흐름과 서버 읽기(spec consulting REQ-13220). Claude · DB는 모두 가짜다(실제로 부르지 않는다)
const reads = vi.hoisted(() => ({ readSeries: vi.fn(), readFacts: vi.fn(), readMonths: vi.fn(), readNotes: vi.fn() }))
vi.mock('@/lib/storage/consulting', () => ({ readSeries: reads.readSeries, readFacts: reads.readFacts, readMonths: reads.readMonths }))
vi.mock('@/lib/storage/consultingNotes', () => ({ readNotes: reads.readNotes }))

import { polish, type PolishDeps } from './generate'
import { loadArgs } from './load'

const USAGE = { inputTokens: 3000, outputTokens: 900, model: 'claude-opus-5-5' }
const ARGS = namedArgs()
const ASK = { month: MONTH, audience: 'internal' as const }
const INPUT = polishInput(buildReport({ ...ARGS, ...ASK }), [ARGS.input, ...ARGS.others])!
const line = INPUT.data.lines.find((l) => INPUT.lines.get(l.id)!.key === 'act:doctorRevisit:김가나')!
const TEXT = '차트 몇 개를 함께 보며 안내가 빠진 곳이 있는지 살펴봐요'
const ANSWER = JSON.stringify({ items: [{ id: line.id, text: TEXT, refs: line.refs }], questions: ['진료 시간이 달라졌나요?'] })

const deps = (over: Partial<PolishDeps> = {}) => ({
  load: vi.fn<PolishDeps['load']>(over.load ?? (async () => ARGS)),
  callClaude: vi.fn<PolishDeps['callClaude']>(over.callClaude ?? (async () => ({ ok: true as const, text: ANSWER, usage: USAGE }))),
  addUsage: vi.fn<PolishDeps['addUsage']>(over.addUsage ?? (async () => true)),
})

describe('다듬기 흐름(polish)', () => {
  it('AC-13220.1: 서버가 읽은 자료로 화면과 같은 보고서를 다시 지어, 이름을 지운 <data>만 보낸다', async () => {
    const d = deps()
    expect(await polish(ASK, d)).toEqual({ ok: true, items: [{ id: 'act:doctorRevisit:김가나', text: TEXT }], questions: ['진료 시간이 달라졌나요?'] })
    expect(d.callClaude).toHaveBeenCalledTimes(1)
    const [request] = d.callClaude.mock.calls[0]!
    expect(request).toMatchObject({ system: POLISH_SYSTEM, user: polishUser(INPUT.data), schema: polishSchema() })
  })
  it.each(['internal', 'owner'] as const)('AC-13220.2: 자유 글 칸마다 심은 표식과 이름이 Claude로 가는 요청(%s) 어디에도 없다', async (audience) => {
    const d = deps()
    await polish({ ...ASK, audience }, d)
    const sent = JSON.stringify(d.callClaude.mock.calls)
    expect(sent.length).toBeGreaterThan(500)
    for (const word of [...NAMES, ...FREE_TEXT, '표식']) expect(sent, word).not.toContain(word)
  })
  it('AC-13220.5: 쓴 양과 값을 한 번 더한다. 더하지 못해도 다듬은 글은 돌려준다', async () => {
    const d = deps()
    await polish(ASK, d)
    expect(d.addUsage).toHaveBeenCalledTimes(1)
    expect(d.addUsage).toHaveBeenCalledWith({ ...USAGE, costMicroUsd: costMicroUsd(USAGE) })
    for (const addUsage of [vi.fn(async () => false), vi.fn(async () => Promise.reject(new Error('db')))]) expect((await polish(ASK, deps({ addUsage }))).ok).toBe(true)
  })
  it('AC-13220.3: 답이 모양에 안 맞으면 버리고 E-AI-FAILED, 쓴 양은 더한다', async () => {
    const d = deps({ callClaude: vi.fn(async () => ({ ok: true as const, text: '{"items":[]}', usage: USAGE })) })
    expect(await polish(ASK, d)).toEqual({ ok: false, code: 'E-AI-FAILED' })
    expect(d.addUsage).toHaveBeenCalledTimes(1)
  })
  it.each(['E-AI-BUSY', 'E-AI-LIMIT', 'E-AI-FAILED'] as const)('AC-13220.4: Claude 실패(%s)는 그 번호로, 쓴 양이 있을 때만 더한다', async (code) => {
    const free = deps({ callClaude: vi.fn(async () => ({ ok: false as const, code, usage: null })) })
    expect(await polish(ASK, free)).toEqual({ ok: false, code })
    expect(free.addUsage).not.toHaveBeenCalled()
    const paid = deps({ callClaude: vi.fn(async () => ({ ok: false as const, code, usage: USAGE })) })
    expect(await polish(ASK, paid)).toEqual({ ok: false, code })
    expect(paid.addUsage).toHaveBeenCalledTimes(1)
  })
  it('AC-13220.4: 자료를 못 읽으면 E-AI-FAILED, 의원이나 그 달 숫자가 없으면 E-AI-NO-DATA이고 Claude를 부르지 않는다', async () => {
    const broken = deps({ load: vi.fn(async () => Promise.reject(new Error('db'))) })
    expect(await polish(ASK, broken)).toEqual({ ok: false, code: 'E-AI-FAILED' })
    const gone = deps({ load: vi.fn(async () => null) })
    expect(await polish(ASK, gone)).toEqual({ ok: false, code: 'E-AI-NO-DATA' })
    const bare = deps({ load: vi.fn(async () => ({ ...ARGS, input: { ...ARGS.input, months: [], series: { ...ARGS.input.series, days: [], appts: [], lastDay: null } } })) })
    expect(await polish(ASK, bare)).toEqual({ ok: false, code: 'E-AI-NO-DATA' })
    for (const d of [broken, gone, bare]) expect(d.callClaude).not.toHaveBeenCalled()
  })
})

// ── 서버 읽기 ────────────────────────────────────────────────

const ALL: ClinicInput[] = [ARGS.input, ...ARGS.others]
const HOSPITALS = ALL.map(({ clinic }) => ({ hospital_id: clinic.id, name: clinic.name, address: '부산광역시 어딘가', region_set: false, region: null, is_me: clinic.own }))
const client = (reply: unknown = { data: HOSPITALS, error: null }) => ({ rpc: vi.fn(async () => reply), from: vi.fn() })
const asClient = (c: ReturnType<typeof client>) => c as unknown as SupabaseClient
const some = <T,>(pick: (input: ClinicInput) => T, skip: readonly string[] = []) => (_: unknown, ids: readonly string[]) => {
  const list = ALL.filter((i) => ids.includes(i.clinic.id) && !skip.includes(i.clinic.id))
  return Promise.resolve({ ok: Object.fromEntries(list.map((i) => [i.clinic.id, pick(i)])), failed: skip, code: null, missing: false })
}

describe('서버 읽기(loadArgs)', () => {
  beforeEach(() => {
    reads.readSeries.mockReset().mockImplementation(some((i) => i.series))
    reads.readFacts.mockReset().mockImplementation(some((i) => i.facts))
    reads.readMonths.mockReset().mockImplementation(some((i) => i.months))
    reads.readNotes.mockReset().mockResolvedValue({ infos: ALL.flatMap((i) => i.info ?? []), costs: ALL.flatMap((i) => i.costs), visits: [], tasks: ARGS.tasks, logs: [], savings: [], files: [], scenarios: [], reports: [] })
  })

  it('AC-13220.1: 받은 세션으로 화면과 같은 범위를 읽어 화면과 같은 자료를 만든다', async () => {
    const sb = client()
    expect(await loadArgs(asClient(sb), { hospitalId: 'hosp-a', month: MONTH }, TODAY)).toEqual(ARGS)
    expect(sb.rpc).toHaveBeenCalledWith('admin_view_hospitals')
    const ids = ALL.map((i) => i.clinic.id)
    expect(reads.readSeries).toHaveBeenCalledWith(sb, ids, addDays(TODAY, -430), TODAY)
    expect(reads.readFacts).toHaveBeenCalledWith(sb, ids, '2025-01-01', '2027-01-31')
    expect(reads.readMonths).toHaveBeenCalledWith(sb, ids)
    expect(reads.readNotes).toHaveBeenCalledWith(sb)
    // 작년 같은 달이 430일 안이면 긴 기간을 따로 읽지 않는다
    expect(reads.readSeries).toHaveBeenCalledTimes(1)
  })
  it('AC-13220.1: 작년 같은 달이 430일보다 오래되면 그 의원만 800일을 읽고, 못 읽으면 처음 것을 쓴다', async () => {
    const long = { ...ARGS.input.series, from: '2024-10-05' }
    reads.readSeries.mockImplementation((sb: unknown, ids: readonly string[], from: string) => (from === addDays(TODAY, -799) ? Promise.resolve({ ok: { 'hosp-a': long }, failed: [], code: null, missing: false }) : some((i) => i.series)(sb, ids)))
    expect((await loadArgs(asClient(client()), { hospitalId: 'hosp-a', month: '2026-01' }, TODAY))!.input.series).toBe(long)
    expect(reads.readSeries).toHaveBeenCalledWith(expect.anything(), ['hosp-a'], addDays(TODAY, -799), TODAY)
    reads.readSeries.mockImplementation((sb: unknown, ids: readonly string[], from: string) => (from === addDays(TODAY, -799) ? Promise.reject(new Error('db')) : some((i) => i.series)(sb, ids)))
    expect((await loadArgs(asClient(client()), { hospitalId: 'hosp-a', month: '2026-01' }, TODAY))!.input.series).toBe(ARGS.input.series)
  })
  it('AC-13220.1: 다른 의원을 못 읽으면 빼고 짓고, 고른 의원을 못 읽으면 던진다', async () => {
    reads.readSeries.mockImplementation(some((i) => i.series, ['hosp-b']))
    expect((await loadArgs(asClient(client()), { hospitalId: 'hosp-a', month: MONTH }, TODAY))!.others.map((o) => o.clinic.id)).not.toContain('hosp-b')
    reads.readFacts.mockImplementation(some((i) => i.facts, ['hosp-a']))
    await expect(loadArgs(asClient(client()), { hospitalId: 'hosp-a', month: MONTH }, TODAY)).rejects.toThrow()
  })
  it('AC-13220.1: 승인된 의원 목록에 없는 의원은 null이고 그 의원 숫자를 읽지 않는다', async () => {
    expect(await loadArgs(asClient(client()), { hospitalId: 'zz', month: MONTH }, TODAY)).toBeNull()
    expect(reads.readSeries).not.toHaveBeenCalled()
  })
  it.each([
    ['오류', { data: null, error: { message: 'x' } }],
    ['목록 아님', { data: {}, error: null }],
    ['모양 틀린 줄', { data: [{ hospital_id: 'hosp-a' }], error: null }],
  ])('AC-13220.4: 의원 목록이 %s이면 던진다', async (_, reply) => {
    await expect(loadArgs(asClient(client(reply)), { hospitalId: 'hosp-a', month: MONTH }, TODAY)).rejects.toThrow()
  })
})
