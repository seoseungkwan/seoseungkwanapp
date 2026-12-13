import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { polishReport } from './aiClient'

// 브라우저에서 보고서 다듬기 경로 부르기(spec consulting REQ-13220). fetch는 가짜다

const ASK = { hospitalId: 'h1', month: '2026-11', audience: 'internal' as const }
const GOOD = { items: [{ id: 'sum:revenue', text: '11월 매출이에요' }], questions: ['진료 시간이 달라졌나요?'] }
const reply = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body === null ? null : JSON.stringify(body), { status })))
const sent = () => vi.mocked(fetch).mock.calls[0] as [string, RequestInit]

afterEach(() => vi.unstubAllGlobals())

describe('보고서 다듬기 부르기(polishReport)', () => {
  it('AC-13220.1: 의원 · 달 · 종류 셋만 같은 origin 경로로 보낸다(화면에 있던 다른 값은 싣지 않는다)', async () => {
    reply(GOOD)
    expect(await polishReport({ ...ASK, report: { secret: 1 } } as typeof ASK)).toEqual({ kind: 'ok', ...GOOD })
    const [path, init] = sent()
    expect(path).toBe('/api/ai/consulting')
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', cache: 'no-store' })
    expect(JSON.parse(init.body as string)).toEqual(ASK)
  })
  it('AC-13220.1: 컨설팅 화면 폴더에서 fetch는 이 파일 한 자리뿐이다', () => {
    const root = 'src/components/consulting'
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    expect(files.filter((f) => /\bfetch\s*\(/.test(readFileSync(join(root, f), 'utf8'))).map((f) => f.replaceAll('\\', '/'))).toEqual(['report/aiClient.ts'])
  })
  it.each([
    ['items 없음', { questions: [] }],
    ['items가 목록이 아님', { items: {}, questions: [] }],
    ['글이 글자가 아님', { items: [{ id: 'a', text: 5 }], questions: [] }],
    ['300자 넘음', { items: [{ id: 'a', text: '가'.repeat(301) }], questions: [] }],
    ['HTML', { items: [{ id: 'a', text: '<img src=x>' }], questions: [] }],
    ['질문이 글자가 아님', { items: [], questions: [1] }],
    ['질문이 넷', { items: [], questions: ['가?', '나?', '다?', '라?'] }],
    ['null', null],
  ])('AC-13220.3: 답 모양이 틀리면(%s) 쓰지 않고 E-AI-FAILED', async (_, body) => {
    reply(body)
    expect(await polishReport(ASK)).toEqual({ kind: 'error', code: 'E-AI-FAILED' })
  })
  it.each([
    [503, { code: 'E-AI-BUSY' }, 'E-AI-BUSY'],
    [402, { code: 'E-AI-LIMIT' }, 'E-AI-LIMIT'],
    [404, { code: 'E-AI-NO-DATA' }, 'E-AI-NO-DATA'],
    [502, { code: 'E-AI-FAILED' }, 'E-AI-FAILED'],
    [502, { code: 'E-WHAT', message: '표식' }, 'E-AI-FAILED'],
    [403, null, 'E-AI-FAILED'],
    [500, null, 'E-AI-FAILED'],
  ])('AC-13220.4: 상태 %i 답은 정해 둔 번호로만 돌려준다', async (status, body, code) => {
    reply(body, status)
    expect(await polishReport(ASK)).toEqual({ kind: 'error', code })
  })
  it('AC-13220.4: 연결이 끊기거나 너무 오래 걸리면 던지지 않고 E-AI-BUSY', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('표식'))))
    expect(await polishReport(ASK)).toEqual({ kind: 'error', code: 'E-AI-BUSY' })
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn((_: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(new Error('끊김'))))))
    const waiting = polishReport(ASK)
    await vi.advanceTimersByTimeAsync(130_000)
    expect(await waiting).toEqual({ kind: 'error', code: 'E-AI-BUSY' })
    vi.useRealTimers()
  })
})
