import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MONTH, namedArgs, TODAY } from '@/lib/ai/consulting/fixture'
import { polishInput } from '@/lib/ai/consulting/input'
import { buildReport } from '@/lib/consulting/report'

// POST /api/ai/consulting — 컨설팅 보고서 다듬기(spec consulting REQ-13220, design.md §14). readMe · supabaseServer · DB 읽기 · callClaude · addUsage는 모두 가짜다
const mocks = vi.hoisted(() => ({ readMe: vi.fn(), supabaseServer: vi.fn(), callClaude: vi.fn(), addUsage: vi.fn(), loadArgs: vi.fn() }))
vi.mock('@/lib/auth/hospital.server', () => {
  class NotSignedInError extends Error {}
  class HospitalReadError extends Error {}
  return { readMe: mocks.readMe, NotSignedInError, HospitalReadError }
})
vi.mock('@/lib/supabase/server', () => ({ supabaseServer: mocks.supabaseServer }))
vi.mock('../claude', () => ({ callClaude: mocks.callClaude }))
vi.mock('../store', () => ({ addUsage: mocks.addUsage }))
vi.mock('./load', () => ({ loadArgs: mocks.loadArgs }))

import { HospitalReadError, NotSignedInError } from '@/lib/auth/hospital.server'
import * as route from './route'

const { POST } = route
const SB = { tag: 'fake-session-client' }
const ID = '0b6f2f0e-1111-4222-8333-944445555666'
const BODY = { hospitalId: ID, month: MONTH, audience: 'internal' }
const USAGE = { inputTokens: 3000, outputTokens: 900, model: 'claude-opus-5-5' }
const ADMIN = { email: 'a@b.c', isAdmin: true, hospital: { id: 'h1', status: 'approved' } }
const ARGS = namedArgs()
const INPUT = polishInput(buildReport({ ...ARGS, month: MONTH, audience: 'internal' }), [ARGS.input, ...ARGS.others])!
const line = INPUT.data.lines.find((l) => INPUT.lines.get(l.id)!.key === 'sum:revenue')!
const TEXT = line.text.replace(/이에요$/, '이었어요')

const post = (body: unknown, raw = false) =>
  new Request('http://localhost/api/ai/consulting', { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'sb-token=SECRET-COOKIE' }, body: raw ? (body as string) : JSON.stringify(body) })
const bodyOf = async (res: Response): Promise<unknown> => {
  const text = await res.text()
  return text === '' ? null : JSON.parse(text)
}

let errorSpy: ReturnType<typeof vi.spyOn>
let otherSpies: ReturnType<typeof vi.spyOn>[] = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-12T16:00:00Z')) // 한국 2026-12-13 01:00
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.readMe.mockResolvedValue(ADMIN)
  mocks.supabaseServer.mockResolvedValue(SB)
  mocks.loadArgs.mockResolvedValue(ARGS)
  mocks.callClaude.mockResolvedValue({ ok: true, text: JSON.stringify({ items: [{ id: line.id, text: TEXT, refs: line.refs }], questions: [] }), usage: USAGE })
  mocks.addUsage.mockResolvedValue(true)
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  otherSpies = (['log', 'warn', 'info', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}))
})
afterEach(() => {
  for (const spy of otherSpies) expect(spy).not.toHaveBeenCalled()
  for (const spy of otherSpies) spy.mockRestore()
  errorSpy.mockRestore()
  vi.useRealTimers()
})

describe('POST /api/ai/consulting', () => {
  it('AC-13220.1: 경로는 nodejs · 120초이고 Next가 아는 이름만 내보낸다', () => {
    expect(route.runtime).toBe('nodejs')
    expect(route.maxDuration).toBe(120)
    expect(Object.keys(route).sort()).toEqual(['POST', 'maxDuration', 'runtime'])
  })
  it.each([
    ['JSON 아님', 'x', true],
    ['목록', [BODY], false],
    ['null', null, false],
    ['칸이 모자람', { hospitalId: ID, month: MONTH }, false],
    ['브라우저가 숫자를 더 보냄', { ...BODY, revenue: 1 }, false],
    ['브라우저가 보고서를 보냄', { ...BODY, report: { sections: [] } }, false],
    ['의원 번호 모양이 틀림', { ...BODY, hospitalId: 'a' }, false],
    ['달 모양이 틀림', { ...BODY, month: '2026-13' }, false],
    ['아직 오지 않은 달', { ...BODY, month: '2027-01' }, false],
    ['열두 달보다 오래된 달', { ...BODY, month: '2025-11' }, false],
    ['모르는 종류', { ...BODY, audience: 'all' }, false],
    ['너무 큰 몸통', `${' '.repeat(2000)}${JSON.stringify(BODY)}`, true],
  ])('AC-13220.1: %s이면 400이고 아무것도 읽지 않는다', async (_, body, raw) => {
    const res = await POST(post(body, raw))
    expect([res.status, await bodyOf(res)]).toEqual([400, null])
    for (const m of Object.values(mocks)) expect(m).not.toHaveBeenCalled()
    expect(errorSpy).not.toHaveBeenCalled()
  })
  it.each([
    ['로그인 안 함', () => Promise.reject(new NotSignedInError()), 401],
    ['관리자 아님', () => Promise.resolve({ ...ADMIN, isAdmin: false }), 403],
    ['승인 전', () => Promise.resolve({ ...ADMIN, hospital: { id: 'h1', status: 'pending' } }), 403],
    ['데스크', () => Promise.resolve({ ...ADMIN, desk: { hospitalId: 'h1', hospitalName: '가나' } }), 403],
    ['관리자인지 못 읽음', () => Promise.reject(new HospitalReadError()), 500],
  ])('AC-13220.1: %s이면 자료를 읽기 전에 막는다', async (_, me, status) => {
    mocks.readMe.mockImplementation(me)
    const res = await POST(post(BODY))
    expect([res.status, await bodyOf(res)]).toEqual([status, null])
    for (const m of [mocks.supabaseServer, mocks.loadArgs, mocks.callClaude]) expect(m).not.toHaveBeenCalled()
  })
  it('AC-13220.1: 관리자 세션으로 읽어 다듬은 글만 돌려준다(숫자 · 보고서 · 모델 이름 없음)', async () => {
    const res = await POST(post(BODY))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await bodyOf(res)).toEqual({ items: [{ id: 'sum:revenue', text: TEXT }], questions: [] })
    expect(mocks.loadArgs).toHaveBeenCalledWith(SB, { hospitalId: ID, month: MONTH }, TODAY)
    expect(errorSpy).not.toHaveBeenCalled()
  })
  it('AC-13220.1: 이번 달과 꼭 열두 달 앞 달까지 받는다', async () => {
    for (const month of ['2026-12', '2025-12']) {
      await POST(post({ ...BODY, month }))
      expect(mocks.loadArgs).toHaveBeenLastCalledWith(SB, { hospitalId: ID, month }, TODAY)
    }
  })
  it('AC-13220.5: 쓴 양을 같은 세션으로 ai_usage에 더한다', async () => {
    await POST(post(BODY))
    expect(mocks.addUsage).toHaveBeenCalledTimes(1)
    expect(mocks.addUsage).toHaveBeenCalledWith(SB, { ...USAGE, costMicroUsd: 3000 * 4 + 900 * 20 })
  })
  it.each([
    ['E-AI-BUSY', 503],
    ['E-AI-LIMIT', 402],
    ['E-AI-FAILED', 502],
  ] as const)('AC-13220.4: %s는 그 번호로 답하고 로그에는 경로와 번호만 남는다', async (code, status) => {
    mocks.callClaude.mockResolvedValue({ ok: false, code, usage: null })
    const res = await POST(post(BODY))
    expect([res.status, await bodyOf(res)]).toEqual([status, { code }])
    expect(errorSpy.mock.calls).toEqual([['[api/ai/consulting]', code]])
  })
  it('AC-13220.4: 읽기가 실패하거나 그 달 숫자가 없으면 번호로 답하고 Claude를 부르지 않는다', async () => {
    mocks.loadArgs.mockRejectedValue(new Error('표식 DB 글'))
    const broken = await POST(post(BODY))
    expect([broken.status, await bodyOf(broken)]).toEqual([502, { code: 'E-AI-FAILED' }])
    mocks.loadArgs.mockResolvedValue(null)
    const none = await POST(post(BODY))
    expect([none.status, await bodyOf(none)]).toEqual([404, { code: 'E-AI-NO-DATA' }])
    mocks.supabaseServer.mockRejectedValue(new Error('표식 DB 글'))
    expect((await POST(post(BODY))).status).toBe(502)
    expect(mocks.callClaude).not.toHaveBeenCalled()
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('표식')
  })
})
