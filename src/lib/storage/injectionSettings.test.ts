import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import { loadInjectionSettings, saveInjectionSettings } from './injectionSettings'
import { PatientsStorageError } from './messageTemplates'

// 정기 주사 설정 읽기 · 저장(specs/plan-count REQ-14903, design.md 6절). 진짜 postgrest-js에 가짜 fetch만 넣어 실제로 나가는 요청을 본다.
// 실제 Supabase에 붙지 않는다. 값은 모두 지어낸 것이다

const READ = 'E-PATIENTS-SETTINGS-READ'
const SAVE = 'E-PATIENTS-SETTINGS-SAVE'
const SECRET = 'secret detail'
const MINE = [{ ...INJECTION_DEFAULTS[0]!, label: '무릎주사', codes: [{ code: 'FAKE1', name: '가짜주 20mg' }] }]

function clientOf(fakeFetch: typeof fetch) {
  return createClient('http://localhost:54321', 'fake-anon-key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fakeFetch } })
}
const answering = (body: unknown, status = 200) => vi.fn<typeof fetch>(async () => new Response(body === null ? null : JSON.stringify(body), { status }))
const dbError = { message: SECRET, details: SECRET, hint: SECRET, code: '42501' }
const cut = () => vi.fn<typeof fetch>(async () => Promise.reject(new TypeError(SECRET)))
// 읽기(GET)는 끊기면 postgrest-js가 몇 초씩 다시 물어 시험에는 바로 던지는 클라이언트를 쓴다
const broken = {
  from() {
    throw new Error(SECRET)
  },
} as unknown as SupabaseClient

/** 정해 둔 오류 번호로 실패하고 DB가 준 원래 글은 메시지에 없다 */
async function expectCode(run: Promise<unknown>, code: string) {
  const caught: unknown = await run.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(caught).toBeInstanceOf(PatientsStorageError)
  expect((caught as PatientsStorageError).code).toBe(code)
  expect(String(caught)).not.toContain(SECRET)
}

describe('AC-14903.4: loadInjectionSettings', () => {
  it('AC-14903.4: injection_settings에서 items 한 칸만 한 번 읽고 병원으로 거르지 않는다', async () => {
    const fakeFetch = answering([{ items: { v: 1, items: MINE } }])
    await expect(loadInjectionSettings(clientOf(fakeFetch))).resolves.toEqual(MINE)
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const [input, init] = fakeFetch.mock.calls[0]!
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/v1/injection_settings')
    expect([...url.searchParams]).toEqual([['select', 'items']])
    expect(init?.method ?? 'GET').toBe('GET')
  })

  it('AC-14903.4: 줄이 없으면 지금 값(기본값)이다', async () => {
    await expect(loadInjectionSettings(clientOf(answering([])))).resolves.toEqual(INJECTION_DEFAULTS)
  })

  it('AC-14903.4: 주사를 모두 지워 저장한 병원은 기본값이 아니라 빈 목록이다', async () => {
    await expect(loadInjectionSettings(clientOf(answering([{ items: { v: 1, items: [] } }])))).resolves.toEqual([])
  })

  it.each([
    ['items 칸이 null', null],
    ['판 번호가 다름', { v: 2, items: MINE }],
    ['코드가 빈 주사', { v: 1, items: [{ ...MINE[0], codes: [] }] }],
  ])('AC-14903.4: 줄은 있는데 모양이 틀리면(%s) 기본값으로 바꾸지 않고 읽기 실패다', async (_, items) => {
    await expectCode(loadInjectionSettings(clientOf(answering([{ items }]))), READ)
  })

  it('AC-14903.4: 권한 오류 · 끊김이면 읽기 실패다', async () => {
    await expectCode(loadInjectionSettings(clientOf(answering(dbError, 401))), READ)
    await expectCode(loadInjectionSettings(broken), READ)
  })
})

describe('AC-14903.1 · AC-14903.4: saveInjectionSettings', () => {
  it('AC-14903.1: { items: { v: 1, items } }만 같은 병원 줄에 덮어 보낸다(병원 번호 · 시각 없음)', async () => {
    const fakeFetch = answering(null, 201)
    await expect(saveInjectionSettings(clientOf(fakeFetch), MINE)).resolves.toBeUndefined()
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const [input, init] = fakeFetch.mock.calls[0]!
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/v1/injection_settings')
    expect(url.searchParams.get('on_conflict')).toBe('hospital_id')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Prefer')).toContain('resolution=merge-duplicates')
    expect(JSON.parse(String(init?.body))).toEqual({ items: { v: 1, items: MINE } })
  })

  it('AC-14903.4: DB가 거절하거나 끊기면 저장 실패다', async () => {
    await expectCode(saveInjectionSettings(clientOf(answering(dbError, 403)), MINE), SAVE)
    await expectCode(saveInjectionSettings(clientOf(cut()), MINE), SAVE)
  })
})
