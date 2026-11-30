import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { PatientsStorageError } from './messageTemplates'
import { loadRevisitSettings, saveRevisitDefaults, saveRevisitEnabled } from './revisitSettings'

// 리비짓 설정 읽기·저장 (specs/patients-excel design.md 3-4, AC-9603.7·AC-9607.3·AC-9608.1).
// 실제 Supabase에 붙지 않는다. 어떤 표·칸·몸통으로 불렀는지만 기록한다. 값은 모두 지어낸 것이다

type Call = { table: string; op: string; columns?: string; body?: unknown; options?: unknown; single?: boolean }
type Reply = { data?: unknown; error?: unknown; status?: number }

// contactCounts.test.ts와 같은 가짜: select·upsert·maybeSingle만 있다(거르기 eq 등을 부르면 터진다)
function fakeSb(reply: Reply | Error = { data: null, error: null, status: 200 }) {
  const calls: Call[] = []
  const sb = {
    from(table: string) {
      const call: Call = { table, op: '' }
      const builder = {
        select(columns: string) {
          call.op = 'select'
          call.columns = columns
          return builder
        },
        upsert(body: unknown, options: unknown) {
          call.op = 'upsert'
          call.body = body
          call.options = options
          return builder
        },
        maybeSingle() {
          call.single = true
          return builder
        },
        then(resolve: (value: Reply) => unknown, reject: (reason: unknown) => unknown) {
          calls.push(call)
          return (reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)).then(resolve, reject)
        },
      }
      return builder
    },
  }
  return { sb: sb as unknown as SupabaseClient, calls }
}

const SECRET = 'secret detail'
const RAW = `relation "public.revisit_settings" does not exist (${SECRET})`

const throwingSb = {
  from() {
    throw new Error(RAW)
  },
} as unknown as SupabaseClient

// 진짜 postgrest-js에 가짜 fetch만 넣는다. 가짜 클라이언트가 실제 요청 모양과 어긋나지 않는지 본다
function realClient(fakeFetch: typeof fetch) {
  return createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fakeFetch },
  })
}

// 실패하면 정해 둔 오류 번호이고, DB가 준 원래 글은 메시지에 없다
async function expectCode(run: Promise<unknown>, code: string) {
  const caught = await run.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(caught).toBeInstanceOf(PatientsStorageError)
  expect((caught as PatientsStorageError).code).toBe(code)
  expect((caught as PatientsStorageError).message).not.toContain(SECRET)
  expect(String(caught)).not.toContain(SECRET)
}

// 화면이 넘길 처음 넣는 값(lib/patients/revisit RevisitDefaults 모양, 지어낸 값)
const DEFAULTS = {
  status: '예약 예정',
  itemInjection: '주사',
  itemFollowup: '진료',
  itemRecall: '',
  time: '14:30',
  staff: '김예시',
  memo: '',
  url: 'https://re-visit.kr/example/hospital/calendar',
}

describe('AC-9603.7 loadRevisitSettings', () => {
  it('AC-9603.7: revisit_settings에서 enabled·defaults 두 칸만 한 줄로 읽고 병원으로 거르지 않는다', async () => {
    const { sb, calls } = fakeSb()
    await loadRevisitSettings(sb)
    expect(calls).toEqual([{ table: 'revisit_settings', op: 'select', columns: 'enabled, defaults', single: true }])
  })

  it('AC-9603.7: 줄이 없으면 꺼짐이고 defaults는 null이다', async () => {
    const { sb } = fakeSb({ data: null, error: null, status: 200 })
    await expect(loadRevisitSettings(sb)).resolves.toEqual({ enabled: false, defaults: null })
  })

  it.each([
    ['켜짐 · 처음 넣는 값 있음', { enabled: true, defaults: { v: 1, ...DEFAULTS } }],
    ['꺼짐 · 기본값 {v:1}', { enabled: false, defaults: { v: 1 } }],
    // 모양 검사는 lib/patients(readRevisitDefaults) 몫이라 틀린 안쪽도 그대로 옮긴다
    ['켜짐 · 안쪽 모양이 틀림', { enabled: true, defaults: { v: 1, status: 5, extra: ['x'] } }],
  ])('AC-9603.7: 줄이 있으면 그대로 옮긴다(%s)', async (_name, row) => {
    const { sb } = fakeSb({ data: row, error: null, status: 200 })
    await expect(loadRevisitSettings(sb)).resolves.toEqual(row)
  })

  it('AC-9603.7: 돌려주는 값에는 enabled·defaults 두 칸만 있다(읽은 줄에 다른 칸이 섞여도)', async () => {
    const row = { enabled: true, defaults: { v: 1 }, hospital_id: 'h-1', updated_at: '2026-12-01T00:00:00+00:00' }
    const { sb } = fakeSb({ data: row, error: null, status: 200 })
    const loaded = await loadRevisitSettings(sb)
    expect(Object.keys(loaded).sort()).toEqual(['defaults', 'enabled'])
    expect(loaded).toEqual({ enabled: true, defaults: { v: 1 } })
  })

  it('AC-9603.7: 읽기 오류 답이면 꺼짐이 아니라 E-PATIENTS-SETTINGS-READ이고 DB 글을 싣지 않는다', async () => {
    const { sb } = fakeSb({ data: null, error: { message: RAW, details: SECRET }, status: 400 })
    await expectCode(loadRevisitSettings(sb), 'E-PATIENTS-SETTINGS-READ')
  })

  it('AC-9603.7: 네트워크로 터져도 E-PATIENTS-SETTINGS-READ이고 DB 글을 싣지 않는다', async () => {
    const { sb } = fakeSb(new Error(RAW))
    await expectCode(loadRevisitSettings(sb), 'E-PATIENTS-SETTINGS-READ')
  })

  it('AC-9603.7: 클라이언트가 바로 던져도 E-PATIENTS-SETTINGS-READ다', async () => {
    await expectCode(loadRevisitSettings(throwingSb), 'E-PATIENTS-SETTINGS-READ')
  })

  it('AC-9603.7: 진짜 클라이언트로도 GET 한 번, enabled·defaults만 묻고 거르기가 없으며, 줄이 없으면 꺼짐이다', async () => {
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response('[]', { status: 200 }))
    await expect(loadRevisitSettings(realClient(fakeFetch))).resolves.toEqual({ enabled: false, defaults: null })
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const [input, init] = fakeFetch.mock.calls[0] ?? []
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/v1/revisit_settings')
    expect([...url.searchParams.keys()]).toEqual(['select'])
    expect(url.searchParams.get('select')).toBe('enabled,defaults')
    expect(init?.method ?? 'GET').toBe('GET')
  })

  it('AC-9603.7: 진짜 클라이언트로 읽은 줄을 그대로 돌려준다', async () => {
    const body = JSON.stringify([{ enabled: true, defaults: { v: 1, ...DEFAULTS } }])
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response(body, { status: 200 }))
    await expect(loadRevisitSettings(realClient(fakeFetch))).resolves.toEqual({
      enabled: true,
      defaults: { v: 1, ...DEFAULTS },
    })
  })

  it('AC-9603.7: 진짜 클라이언트에서 권한 오류(42501)면 E-PATIENTS-SETTINGS-READ이고 원문이 없다', async () => {
    const body = JSON.stringify({ message: SECRET, details: SECRET, hint: SECRET, code: '42501' })
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response(body, { status: 401 }))
    await expectCode(loadRevisitSettings(realClient(fakeFetch)), 'E-PATIENTS-SETTINGS-READ')
  })
})

describe('AC-9603.7·AC-9608.1 saveRevisitEnabled', () => {
  it.each([true, false])(
    'AC-9603.7·AC-9608.1: revisit_settings에 { enabled: %s }만 onConflict hospital_id로 한 번 upsert한다',
    async (enabled) => {
      const { sb, calls } = fakeSb()
      await expect(saveRevisitEnabled(sb, enabled)).resolves.toBeUndefined()
      expect(calls).toEqual([
        { table: 'revisit_settings', op: 'upsert', body: { enabled }, options: { onConflict: 'hospital_id' } },
      ])
    },
  )

  it('AC-9603.7·AC-9608.1: 몸통에 hospital_id·updated_at·defaults가 없다(처음 넣는 값을 덮지 않는다)', async () => {
    const { sb, calls } = fakeSb()
    await saveRevisitEnabled(sb, true)
    const body = calls[0]?.body as Record<string, unknown>
    expect(Object.keys(body)).toEqual(['enabled'])
    expect(body).not.toHaveProperty('hospital_id')
    expect(body).not.toHaveProperty('updated_at')
    expect(body).not.toHaveProperty('defaults')
  })

  it('AC-9603.7·AC-9608.1: 진짜 클라이언트로도 POST 한 번, 같은 줄 덮어쓰기, enabled만 보낸다', async () => {
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }))
    await saveRevisitEnabled(realClient(fakeFetch), true)
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const [input, init] = fakeFetch.mock.calls[0] ?? []
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/v1/revisit_settings')
    expect(url.searchParams.get('on_conflict')).toBe('hospital_id')
    expect(url.searchParams.has('hospital_id')).toBe(false)
    // 줄이 있을 때 enabled 칸만 바뀌게 postgrest가 칸 목록을 몸통에서 고른다(columns 글자를 따로 보내지 않음)
    expect(url.searchParams.has('columns')).toBe(false)
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Prefer')).toContain('resolution=merge-duplicates')
    expect(JSON.parse(String(init?.body))).toEqual({ enabled: true })
  })

  it('AC-9607.3: 저장 오류 답이면 E-PATIENTS-SETTINGS-SAVE이고 DB 글을 싣지 않는다', async () => {
    const { sb } = fakeSb({ data: null, error: { message: RAW, details: SECRET }, status: 403 })
    await expectCode(saveRevisitEnabled(sb, true), 'E-PATIENTS-SETTINGS-SAVE')
  })

  it('AC-9607.3: 네트워크로 터져도 E-PATIENTS-SETTINGS-SAVE이고 DB 글을 싣지 않는다', async () => {
    const { sb } = fakeSb(new Error(RAW))
    await expectCode(saveRevisitEnabled(sb, false), 'E-PATIENTS-SETTINGS-SAVE')
  })

  it('AC-9607.3: 클라이언트가 바로 던져도 E-PATIENTS-SETTINGS-SAVE다', async () => {
    await expectCode(saveRevisitEnabled(throwingSb, true), 'E-PATIENTS-SETTINGS-SAVE')
  })

  it('AC-9607.3: 진짜 클라이언트에서 연결이 끊기면 E-PATIENTS-SETTINGS-SAVE이고 원문이 없다', async () => {
    const fakeFetch = vi.fn<typeof fetch>(async () => {
      throw new TypeError(SECRET)
    })
    await expectCode(saveRevisitEnabled(realClient(fakeFetch), true), 'E-PATIENTS-SETTINGS-SAVE')
  })
})

describe('AC-9603.7·AC-9607.3·AC-9608.1 saveRevisitDefaults', () => {
  it('AC-9603.7·AC-9608.1: revisit_settings에 { defaults: { v: 1, …값 } }만 onConflict hospital_id로 한 번 upsert한다', async () => {
    const { sb, calls } = fakeSb()
    await expect(saveRevisitDefaults(sb, DEFAULTS)).resolves.toBeUndefined()
    expect(calls).toEqual([
      {
        table: 'revisit_settings',
        op: 'upsert',
        body: { defaults: { v: 1, ...DEFAULTS } },
        options: { onConflict: 'hospital_id' },
      },
    ])
  })

  it('AC-9603.7·AC-9608.1: 몸통에 hospital_id·updated_at·enabled가 없다(리비짓 사용을 덮지 않는다)', async () => {
    const { sb, calls } = fakeSb()
    await saveRevisitDefaults(sb, DEFAULTS)
    const body = calls[0]?.body as Record<string, unknown>
    expect(Object.keys(body)).toEqual(['defaults'])
    expect(body).not.toHaveProperty('hospital_id')
    expect(body).not.toHaveProperty('updated_at')
    expect(body).not.toHaveProperty('enabled')
  })

  it('AC-9603.7: 판 번호 v는 늘 1이다(넘어온 값에 v가 섞여 있어도 DB 제약 v = 1을 지킨다)', async () => {
    const { sb, calls } = fakeSb()
    await saveRevisitDefaults(sb, { v: '9', status: '예약 예정' })
    expect(calls[0]?.body).toEqual({ defaults: { v: 1, status: '예약 예정' } })
  })

  it('AC-9603.7: 넘어온 객체를 고치지 않는다', async () => {
    const { sb } = fakeSb()
    const given = { ...DEFAULTS }
    await saveRevisitDefaults(sb, given)
    expect(given).toEqual(DEFAULTS)
    expect(given).not.toHaveProperty('v')
  })

  it('AC-9603.7·AC-9608.1: 진짜 클라이언트로도 POST 한 번, 같은 줄 덮어쓰기, defaults만 보낸다', async () => {
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }))
    await saveRevisitDefaults(realClient(fakeFetch), DEFAULTS)
    expect(fakeFetch).toHaveBeenCalledTimes(1)
    const [input, init] = fakeFetch.mock.calls[0] ?? []
    const url = new URL(String(input))
    expect(url.pathname).toBe('/rest/v1/revisit_settings')
    expect(url.searchParams.get('on_conflict')).toBe('hospital_id')
    expect(url.searchParams.has('hospital_id')).toBe(false)
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Prefer')).toContain('resolution=merge-duplicates')
    expect(JSON.parse(String(init?.body))).toEqual({ defaults: { v: 1, ...DEFAULTS } })
  })

  it('AC-9607.3: 저장 오류 답이면 E-PATIENTS-SETTINGS-SAVE이고 DB 글을 싣지 않는다', async () => {
    const { sb } = fakeSb({ data: null, error: { message: RAW, details: SECRET }, status: 400 })
    await expectCode(saveRevisitDefaults(sb, DEFAULTS), 'E-PATIENTS-SETTINGS-SAVE')
  })

  it('AC-9607.3: 네트워크로 터져도 E-PATIENTS-SETTINGS-SAVE이고 DB 글을 싣지 않는다', async () => {
    const { sb } = fakeSb(new Error(RAW))
    await expectCode(saveRevisitDefaults(sb, DEFAULTS), 'E-PATIENTS-SETTINGS-SAVE')
  })

  it('AC-9607.3: 클라이언트가 바로 던져도 E-PATIENTS-SETTINGS-SAVE다', async () => {
    await expectCode(saveRevisitDefaults(throwingSb, DEFAULTS), 'E-PATIENTS-SETTINGS-SAVE')
  })

  it('AC-9607.3: 진짜 클라이언트에서 DB 제약(4,096바이트 등)이 거부하면 E-PATIENTS-SETTINGS-SAVE이고 원문이 없다', async () => {
    const body = JSON.stringify({ message: SECRET, details: SECRET, hint: SECRET, code: '23514' })
    const fakeFetch = vi.fn<typeof fetch>(async () => new Response(body, { status: 400 }))
    await expectCode(saveRevisitDefaults(realClient(fakeFetch), DEFAULTS), 'E-PATIENTS-SETTINGS-SAVE')
  })
})
